/**
 * 런다운 (방송 진행표). VymaxCore SessionAutomation·MfdSchedule에서 '정해진 때에 정해진 그래픽' 생각만 빌려 우리 식으로 만들었다.
 *
 * - 항목 = 무엇(그래픽)을, 언제(세션 시작 n초 / 선두 n랩 / 남은 n랩 / 지난 n분 / 남은 n분), 얼마나(초), 어느 세션에서.
 * - 문턱을 '넘는 순간'에만 한 번 (중간에 붙으면 이미 지난 항목은 건너뛴다: 처음 본 값으로 기준만 잡는다).
 * - 운영자 조작이 이긴다: 최근 manualHoldMs 안에 그 그래픽을 손으로 켜거나 껐으면 그 항목은 건너뛰고,
 *   런다운이 켠 뒤 운영자가 다시 만졌으면 끝날 때 끄지 않는다 (타워 모드는 되돌리지 않는다).
 * - 남은 시간 알림(timeNotice)은 'N MINUTES TO GO' 빨간 태그. 실제 중계 실측 없음 (LAPS TO GO 모양을 빌림).
 */
import type { RaceState } from '../state/raceState.ts';
import type { LapsToGoVM, TowerModeSetting } from '../viewmodel/types.ts';
import type { SessionKind } from '../settings.ts';

export const RUNDOWN_GRAPHICS = ['timeNotice', 'sessionInfo', 'speedTrap', 'trackMap', 'pitWindow', 'fastestSectors', 'towerMode', 'championship'] as const;
export type RundownGraphic = (typeof RUNDOWN_GRAPHICS)[number];
export const RUNDOWN_WHEN = ['start', 'lap', 'lapsLeft', 'elapsed', 'remaining'] as const;
export type RundownWhen = (typeof RUNDOWN_WHEN)[number];

export interface RundownEntry {
  id: string;
  on: boolean;
  graphic: RundownGraphic;
  /** start = 세션 시작 뒤 value초, lap = 선두가 value랩째 시작, lapsLeft = 남은 value랩, elapsed = 지난 value분, remaining = 남은 value분 */
  when: RundownWhen;
  value: number;
  /** 띄워 둘 초 (그래픽 자체 유지 시간이 더 짧으면 그쪽이 먼저 끝난다) */
  durationSec: number;
  practice: boolean;
  quali: boolean;
  race: boolean;
  /** graphic = towerMode 일 때 바꿀 모드 */
  mode?: TowerModeSetting;
}

export const RUNDOWN = {
  /** 운영자가 이 안에 손댄 그래픽은 런다운이 건드리지 않는다 */
  manualHoldMs: 60000,
  timeNoticeHoldMs: 8000,
};

/** 기본 런다운: 시간제 세션(연습·예선) 남은 10·5·3분 알림 */
export const DEFAULT_RUNDOWN: RundownEntry[] = [10, 5, 3].map((m) => ({
  id: `tn${m}`, on: true, graphic: 'timeNotice', when: 'remaining', value: m, durationSec: 8, practice: true, quali: true, race: false,
}));

export type RundownAction =
  | { graphic: Exclude<RundownGraphic, 'towerMode' | 'timeNotice'>; on: boolean }
  | { graphic: 'towerMode'; mode: TowerModeSetting };

interface Active { entry: RundownEntry; startedAt: number; endsAt: number; prevMode?: TowerModeSetting }

export interface RundownDiag {
  session: SessionKind | null;
  active: { id: string; graphic: string; leftSec: number }[];
  fired: { id: string; at: number; skipped?: 'manual' }[];
  next: { id: string; graphic: string; when: string; value: number }[];
}

export class RundownDirector {
  private uid: bigint | null = null;
  /** 지난 틱에 본 값 (문턱 넘김 판정): start초, 선두 랩, 남은 랩, 지난 분, 남은 분 */
  private prev: Partial<Record<RundownWhen, number>> = {};
  private done = new Set<string>();
  private active: Active[] = [];
  private notice: { vm: LapsToGoVM; until: number } | null = null;
  private seq = 0;
  private startAt: number | null = null;
  /** 그래픽 → 운영자가 마지막으로 만진 sessionTime */
  private manualAt = new Map<string, number>();
  readonly diag: RundownDiag = { session: null, active: [], fired: [], next: [] };

  /** 운영자 조작을 기록한다 (engine.control) */
  noteManual(graphic: RundownGraphic, now: number): void { this.manualAt.set(graphic, now); }

  private manualSince(g: RundownGraphic, t: number): boolean { return (this.manualAt.get(g) ?? -Infinity) >= t; }

  /** 남은 시간 알림 VM (상단 가운데 LAPS TO GO 자리) */
  timeNotice(): LapsToGoVM | null { return this.notice?.vm ?? null; }

  /**
   * 한 틱. 할 일(켜기·끄기·타워 모드)을 돌려준다. curMode = 지금 타워 모드 (되돌릴 때 쓴다).
   */
  update(state: RaceState, kind: SessionKind | null, entries: readonly RundownEntry[], curMode: TowerModeSetting): RundownAction[] {
    const now = state.sessionTime;
    const out: RundownAction[] = [];
    if (state.sessionUID !== this.uid) {
      this.uid = state.sessionUID; this.prev = {}; this.done.clear(); this.active = []; this.notice = null; this.startAt = null; this.manualAt.clear();
      this.diag.fired = [];
    }
    this.diag.session = kind;
    const s = state.session;
    const lead = state.cars.find((c) => c.lap && c.participant && c.lap.carPosition === 1);
    if (this.startAt === null && s && state.numActiveCars > 0) this.startAt = now;
    const cur: Partial<Record<RundownWhen, number>> = {};
    if (this.startAt !== null) cur.start = now - this.startAt;
    if (lead) cur.lap = lead.lap!.currentLapNum;
    if (lead && s && s.totalLaps > 0) cur.lapsLeft = s.totalLaps - lead.lap!.currentLapNum + 1;
    // 시간제 세션만 (레이스는 sessionTimeLeft가 최대 시간이라 의미가 없다)
    if (s && kind !== 'race' && s.sessionDuration > 0 && s.sessionTimeLeft > 0) {
      cur.elapsed = (s.sessionDuration - s.sessionTimeLeft) / 60;
      cur.remaining = s.sessionTimeLeft / 60;
    }

    // 끝난 것 정리
    for (const a of [...this.active]) {
      if (now < a.endsAt && now >= a.startedAt) continue;
      this.active = this.active.filter((x) => x !== a);
      const g = a.entry.graphic;
      if (g === 'timeNotice') continue;
      if (this.manualSince(g, a.startedAt)) continue; // 그 사이 운영자가 만졌다
      if (g === 'towerMode') { if (a.prevMode && curMode === a.entry.mode) out.push({ graphic: 'towerMode', mode: a.prevMode }); }
      else out.push({ graphic: g, on: false });
    }
    if (this.notice && (now >= this.notice.until || now < this.notice.until - RUNDOWN.timeNoticeHoldMs / 1000 - 1)) this.notice = null;

    const next: RundownDiag['next'] = [];
    for (const e of entries) {
      if (!e.on || !kind || !e[kind] || this.done.has(e.id)) continue;
      const v = cur[e.when], p = this.prev[e.when];
      if (v === undefined) continue;
      // 넘는 방향: 남은 값은 줄어들며 넘고, 나머지는 늘어나며 넘는다. 처음 본 틱(p 없음)은 기준만
      const down = e.when === 'remaining' || e.when === 'lapsLeft';
      const crossed = p !== undefined && (down ? p > e.value && v <= e.value : p < e.value && v >= e.value);
      const passed = down ? v <= e.value : v >= e.value;
      if (!crossed) {
        if (p === undefined && passed) this.done.add(e.id); // 붙었을 때 이미 지남
        else next.push({ id: e.id, graphic: e.graphic, when: e.when, value: e.value });
        continue;
      }
      this.done.add(e.id);
      const t0 = now - RUNDOWN.manualHoldMs / 1000;
      if (e.graphic !== 'timeNotice' && this.manualSince(e.graphic, t0)) { this.log(e.id, now, 'manual'); continue; }
      this.log(e.id, now);
      const dur = Math.max(1, e.durationSec);
      if (e.graphic === 'timeNotice') {
        const m = Math.round(e.value);
        const text = e.when === 'lapsLeft' ? (m <= 1 ? 'FINAL LAP' : `${m} LAPS TO GO`) : `${m} ${m === 1 ? 'MINUTE' : 'MINUTES'} TO GO`;
        this.notice = { vm: { id: `rd:${e.id}:${++this.seq}`, text, laps: text === 'FINAL LAP' ? null : m }, until: now + Math.min(dur, 30) };
        continue;
      }
      // 같은 그래픽이 이미 런다운으로 떠 있으면 시간만 다시
      this.active = this.active.filter((a) => a.entry.graphic !== e.graphic);
      const a: Active = { entry: e, startedAt: now, endsAt: now + dur };
      if (e.graphic === 'towerMode') {
        if (!e.mode) continue;
        a.prevMode = curMode;
        out.push({ graphic: 'towerMode', mode: e.mode });
      } else out.push({ graphic: e.graphic, on: true });
      this.active.push(a);
    }
    this.prev = cur;
    this.diag.active = this.active.map((a) => ({ id: a.entry.id, graphic: a.entry.graphic, leftSec: Math.max(0, Math.round(a.endsAt - now)) }));
    if (this.notice) this.diag.active.push({ id: this.notice.vm.id, graphic: 'timeNotice', leftSec: Math.max(0, Math.round(this.notice.until - now)) });
    this.diag.next = next.slice(0, 12);
    return out;
  }

  private log(id: string, at: number, skipped?: 'manual'): void {
    this.diag.fired.push({ id, at: Math.round(at), ...(skipped ? { skipped } : {}) });
    if (this.diag.fired.length > 30) this.diag.fired.shift();
  }
}

const NUM = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const MODES: readonly string[] = ['auto', 'interval', 'leader', 'currentTyre', 'startingTyres', 'gainedLost', 'pitStops', 'names', 'qualifying'];

/** 설정 파일에서 읽은 런다운을 형식에 맞게 (모르는 값은 버림, 최대 40개) */
export function sanitizeRundown(raw: unknown): RundownEntry[] {
  if (!Array.isArray(raw)) return DEFAULT_RUNDOWN.map((e) => ({ ...e }));
  const out: RundownEntry[] = [];
  const ids = new Set<string>();
  for (const r of raw.slice(0, 40)) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    if (!RUNDOWN_GRAPHICS.includes(o.graphic as RundownGraphic) || !RUNDOWN_WHEN.includes(o.when as RundownWhen)) continue;
    let id = typeof o.id === 'string' && /^[\w-]{1,24}$/.test(o.id) ? o.id : `r${out.length + 1}`;
    while (ids.has(id)) id += 'x';
    ids.add(id);
    const e: RundownEntry = {
      id, on: o.on !== false, graphic: o.graphic as RundownGraphic, when: o.when as RundownWhen,
      value: Math.round(NUM(o.value, 1, 0, 600) * 10) / 10, durationSec: Math.round(NUM(o.durationSec, 10, 1, 600)),
      practice: o.practice === true, quali: o.quali === true, race: o.race === true,
    };
    if (e.graphic === 'towerMode') e.mode = (MODES.includes(o.mode as string) ? o.mode : 'currentTyre') as TowerModeSetting;
    out.push(e);
  }
  return out;
}
