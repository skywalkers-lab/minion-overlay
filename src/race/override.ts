/**
 * Hybrid Override: 실시간 텔레메트리에서 몇 가지만 사람이 고쳐 쓴다.
 *
 * - 로스터 연결: 순위·랩타임은 UDP에서, 이름·팀·로고·색은 챔피언십 로스터에서
 * - 값 덮어쓰기: 차마다 항목마다 값 하나를 고정. 패킷이 새로 와도 덮이지 않고, 풀면 그 순간의 최신 UDP 값으로 돌아간다
 *
 * UDP로 받은 원본(RaceState)은 절대 고치지 않는다. 덮어쓸 것이 있을 때만 복사본을 만들어 로직에 넘기고,
 * 아무것도 없으면 원본을 그대로 돌려주므로 덮어쓰기를 안 쓰는 중계는 예전과 완전히 같다.
 * 경기 값 덮어쓰기는 세션이 바뀌면 버리고(다음 경기에 지난 순위가 남지 않게), 로스터 연결은 유지한다.
 */
import { SafetyCarStatus } from '../parser/constants.ts';
import type { CarState, RaceState } from '../state/raceState.ts';
import { checkValue, fieldDef, isFieldKey, type FieldKey } from './fields.ts';
import { readLive, RosterBridge, writeLegacy, type Rules } from './legacy.ts';
import { participantsOf, type EntryId, type RosterSnapshot } from './roster.ts';
import { moveTo, type DriverCells } from './store.ts';
import type { Scalar } from './values.ts';

export type MatchRule = 'number' | 'name';
export type LiveSessionField = 'totalLaps' | 'safetyCar' | 'flag';
export const LIVE_SESSION_FIELDS: readonly LiveSessionField[] = ['totalLaps', 'safetyCar', 'flag'];

/** 실시간에서 덮어쓸 수 있는 항목 (기존 로직에 자리가 있는 것) */
export const LIVE_FIELDS: readonly FieldKey[] = ['position', 'grid', 'gap', 'interval', 'lastLap', 'bestLap', 's1', 's2', 'lap', 'tyre', 'tyreAge', 'startTyre', 'pitStops', 'pitStatus', 'status', 'penalty', 'driveThrough', 'stopGo', 'warnings', 'speed', 'gear', 'rpm', 'ers', 'throttle', 'brake'];

type RawParticipant = NonNullable<CarState['participant']> & { rawName?: string };
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** 차를 가리키는 열쇠: 게임 번호 + 게임 이름. 온라인에서 이름이 가려져 겹치면 차 번호까지 */
export function carKeys(state: RaceState): (string | null)[] {
  const base = state.cars.map((c) => { const p = c.participant as RawParticipant | null; return p && p.name ? `${p.raceNumber}:${norm(p.rawName ?? p.name)}` : null; });
  return base.map((k, i) => (k !== null && base.some((x, j) => j !== i && x === k) ? `${k}:${i}` : k));
}

export interface OverrideFile {
  schema: 1;
  /** 연결한 로스터. null이면 게임 이름·팀 그대로 */
  roster: RosterSnapshot | null;
  match: MatchRule;
  /** 자동으로 못 맞춘 차를 직접 연결 (carKey → entryId). null = 일부러 연결하지 않음 */
  links: Record<string, EntryId | null>;
  /** 값을 덮어쓴 세션 (bigint 문자열). 다른 세션이면 cells를 버린다 */
  uid: string | null;
  cells: Record<string, Partial<Record<FieldKey, Scalar>>>;
  session: Partial<Record<LiveSessionField, Scalar>>;
}

export const emptyOverride = (): OverrideFile => ({ schema: 1, roster: null, match: 'number', links: {}, uid: null, cells: {}, session: {} });

export class LiveOverrides {
  private file: OverrideFile = emptyOverride();
  private bridge: RosterBridge | null = null;
  private parts = new Map<EntryId, ReturnType<typeof participantsOf>[number]>();
  /** 값이 바뀔 때마다 오른다 */
  version = 0;
  /** 실시간 모드일 때만 팀·이름 표를 로스터 것으로 바꾼다 (다른 모드는 자기 로스터를 쓴다) */
  private attached = true;

  get config(): Readonly<OverrideFile> { return this.file; }
  get active(): boolean { return this.bridge !== null || Object.keys(this.file.cells).length > 0 || Object.keys(this.file.session).length > 0; }

  load(f: OverrideFile): void {
    this.file = structuredClone(f);
    this.setRoster(this.file.roster);
  }

  setRoster(r: RosterSnapshot | null): void {
    this.file.roster = r;
    const ps = r ? participantsOf(r) : [];
    this.bridge = r && ps.length ? new RosterBridge(ps, r.teams) : null;
    this.parts = new Map(ps.map((p) => [p.entryId, p]));
    if (this.attached) this.install();
    this.version++;
  }
  private install(): void { if (this.bridge) this.bridge.install(); else RosterBridge.uninstall(); }
  /** 모드 전환: 실시간으로 들어올 때 true, 나갈 때 false */
  attach(on: boolean): void { this.attached = on; if (on) this.install(); else RosterBridge.uninstall(); }

  setMatch(m: MatchRule): void { this.file.match = m; this.version++; }
  link(carKey: string, entryId: EntryId | null | undefined): void {
    if (entryId === undefined) delete this.file.links[carKey]; else this.file.links[carKey] = entryId;
    this.version++;
  }

  /** 값을 고정한다. 형식에 안 맞으면 이유를 돌려준다 */
  set(state: RaceState, carKey: string, k: string, v: unknown): string | null {
    if (!isFieldKey(k) || !LIVE_FIELDS.includes(k)) return '실시간에서 바꿀 수 없는 항목입니다';
    const ok = checkValue(fieldDef(k), v);
    if (ok === undefined || ok === null) return `${fieldDef(k).ko} 값이 올바르지 않습니다`;
    this.sync(state);
    (this.file.cells[carKey] ??= {})[k] = ok;
    this.file.uid = String(state.sessionUID);
    this.version++;
    return null;
  }
  /** 덮어쓰기 해제: 다음 VM부터 UDP의 최신 값 */
  release(carKey: string, k?: FieldKey): void {
    if (k === undefined) delete this.file.cells[carKey];
    else if (this.file.cells[carKey]) { delete this.file.cells[carKey]![k]; if (!Object.keys(this.file.cells[carKey]!).length) delete this.file.cells[carKey]; }
    this.version++;
  }
  setSession(state: RaceState, k: LiveSessionField, v: Scalar | null): void {
    this.sync(state);
    if (v === null) delete this.file.session[k]; else this.file.session[k] = v;
    this.file.uid = String(state.sessionUID);
    this.version++;
  }
  clearValues(): void { this.file.cells = {}; this.file.session = {}; this.version++; }

  /** 세션이 바뀌었으면 경기 값 덮어쓰기를 버린다. 버렸으면 true */
  sync(state: RaceState): boolean {
    if (this.file.uid === null || state.sessionUID === null || this.file.uid === String(state.sessionUID)) return false;
    const had = Object.keys(this.file.cells).length + Object.keys(this.file.session).length > 0;
    this.file.cells = {}; this.file.session = {}; this.file.uid = null;
    if (had) this.version++;
    return had;
  }

  /** 차마다 연결된 로스터 참가자 (없으면 null) */
  matches(state: RaceState): (EntryId | null)[] {
    const keys = carKeys(state);
    if (!this.bridge) return keys.map(() => null);
    const used = new Set<EntryId>();
    const out: (EntryId | null)[] = keys.map((k) => { const l = k !== null ? this.file.links[k] : undefined; if (l && this.parts.has(l) && !used.has(l)) { used.add(l); return l; } return null; });
    keys.forEach((k, i) => {
      if (k === null || out[i] || this.file.links[k] !== undefined) return;
      const p = state.cars[i]!.participant as RawParticipant;
      const game = norm(p.rawName ?? p.name);
      const hit = [...this.parts.values()].find((e) => !used.has(e.entryId) && (this.file.match === 'number' ? e.number !== null && e.number === p.raceNumber : [e.fullName, e.lastName, `${e.firstName} ${e.lastName}`].some((n) => norm(n) === game)));
      if (hit) { used.add(hit.entryId); out[i] = hit.entryId; }
    });
    return out;
  }

  /** 로직에 넘길 상태. 덮어쓸 것이 없으면 raw 그대로 */
  apply(raw: RaceState): RaceState {
    this.sync(raw);
    if (!this.active) return raw;
    const keys = carKeys(raw);
    const rules: Rules = raw.packetFormat === 2025 ? 'drs' : 'aero2026';
    const L = raw.session?.trackLength ?? 0;
    const link = this.matches(raw);
    let order: number[] | null = null;
    const cars = raw.cars.map((c, i) => {
      const k = keys[i] ?? null, e = link[i] ?? null, cells = k !== null ? this.file.cells[k] : undefined;
      if (!e && !cells) return c;
      const out: CarState = { ...c };
      if (e) { const p = this.bridge!.participant(this.parts.get(e)!); out.participant = { ...c.participant!, name: p.name, raceNumber: p.raceNumber || c.participant!.raceNumber, teamId: p.teamId }; }
      if (cells && c.lap) {
        out.lap = { ...c.lap };
        if (c.status) out.status = { ...c.status };
        if (c.telemetry) out.telemetry = { ...c.telemetry };
        for (const [f, v] of Object.entries(cells) as [FieldKey, Scalar][]) if (f !== 'position') writeLegacy(out, f, v, L, rules);
      }
      return out;
    });
    // 순위: 정한 자리로 옮기고 나머지를 밀어 겹치는 순위가 없게
    const wants = cars.map((c, i) => ({ i, pos: keys[i] !== null ? this.file.cells[keys[i]!]?.position : undefined, lap: c.lap })).filter((x): x is { i: number; pos: number; lap: NonNullable<CarState['lap']> } => typeof x.pos === 'number' && !!x.lap && x.lap.carPosition > 0);
    if (wants.length) {
      order = cars.map((c, i) => ({ i, p: c.lap?.carPosition ?? 0 })).filter((x) => x.p > 0).sort((a, b) => a.p - b.p).map((x) => x.i);
      for (const w of wants.sort((a, b) => a.pos - b.pos)) order = moveTo(order.map(String), String(w.i), w.pos).map(Number);
      order.forEach((i, k) => { const c = cars[i]!; if (c.lap!.carPosition !== k + 1) cars[i] = { ...c, lap: { ...c.lap!, carPosition: k + 1 } }; });
    }
    let session = raw.session, redFlag = raw.redFlag, safetyCarPhase = raw.safetyCarPhase;
    const o = this.file.session;
    if (session && typeof o.totalLaps === 'number') session = { ...session, totalLaps: o.totalLaps };
    if (session && typeof o.safetyCar === 'string') {
      const sc = o.safetyCar;
      session = { ...session, safetyCarStatus: sc.startsWith('vsc') ? SafetyCarStatus.Virtual : sc.startsWith('sc') ? SafetyCarStatus.Full : sc === 'formation' ? SafetyCarStatus.FormationLap : SafetyCarStatus.None };
      safetyCarPhase = sc.endsWith('Ending') ? 'returning' : sc === 'none' || sc === 'formation' ? null : 'deployed';
    }
    if (typeof o.flag === 'string') redFlag = { active: o.flag === 'red', clearedBy: null };
    return { ...raw, cars, session, redFlag, safetyCarPhase };
  }

  /** 편집 화면용: 차마다 지금 UDP 값과 덮어쓴 값 */
  table(raw: RaceState): { carIndex: number; key: string; game: string; number: number; entryId: EntryId | null; live: DriverCells; over: Partial<Record<FieldKey, Scalar>> }[] {
    const keys = carKeys(raw), link = this.matches(raw);
    const out = [];
    for (const c of raw.cars) {
      const k = keys[c.index], p = c.participant as RawParticipant | null;
      if (!k || !p || !c.lap || c.lap.carPosition <= 0) continue;
      out.push({ carIndex: c.index, key: k, game: p.rawName ?? p.name, number: p.raceNumber, entryId: link[c.index] ?? null, live: readLive(raw, c.index), over: { ...this.file.cells[k] } });
    }
    return out.sort((a, b) => Number(a.live.position?.v ?? 99) - Number(b.live.position?.v ?? 99));
  }
}

export function readOverride(raw: unknown, roster: RosterSnapshot | null): OverrideFile {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = emptyOverride();
  out.roster = roster;
  out.match = r.match === 'name' ? 'name' : 'number';
  for (const [k, v] of Object.entries((r.links ?? {}) as Record<string, unknown>)) if (v === null || typeof v === 'string') out.links[k] = v;
  out.uid = typeof r.uid === 'string' ? r.uid : null;
  for (const [k, c] of Object.entries((r.cells ?? {}) as Record<string, unknown>)) {
    const good: Partial<Record<FieldKey, Scalar>> = {};
    for (const [f, v] of Object.entries((c ?? {}) as Record<string, unknown>)) if (isFieldKey(f) && LIVE_FIELDS.includes(f)) { const x = checkValue(fieldDef(f), v); if (x !== undefined && x !== null) good[f] = x; }
    if (Object.keys(good).length) out.cells[k] = good;
  }
  const s = (r.session ?? {}) as Record<string, unknown>;
  for (const f of LIVE_SESSION_FIELDS) if (typeof s[f] === 'string' || typeof s[f] === 'number') out.session[f] = s[f] as Scalar;
  return out;
}
