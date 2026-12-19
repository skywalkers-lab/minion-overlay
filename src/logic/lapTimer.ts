/**
 * 하단 랩 타이머 (퀄리파잉·연습) 로직.
 *
 * 중계 관찰(graphics_analysis.md 1장)을 규칙으로 옮겼다.
 * - 플라잉 랩(driverStatus=1)이 시작되고 APPEAR_AFTER_MS 지난 차량이 후보 (중계도 라인 통과 2~7초 뒤에 뜸)
 * - 최대 3칸. 빈 칸이 있으면 후보를 추가: 강조 드라이버 → 현재 순위 순
 * - 새 슬롯이 들어올 때만 남은 슬롯을 0번 칸부터 다시 채운다 (빠질 때는 빈칸 유지)
 * - 섹터 통과 후 SPLIT_HOLD_MS 동안 섹터 누적 시간 + 기준 대비 차이, 이후 달리는 시간 + 기준 랩
 * - 랩 완료 후 FINISH_HOLD_MS 동안 최종 기록·순위를 보여 주고 빠진다
 * - 기준(reference)은 세션 최고 랩 (Session History 기준)
 *
 * 2026-12-16 방송 연출 (Broadcast Director, docs/feedback/2026-12-16-laptimer.md): 기본(broadcast) 모드에서는
 * 위 규칙이 '어떤 랩을 띄울지'를 정하지 않는다. 비추는 차의 랩만, 방송 중요도 점수(lapTimerPolicy.ts)가 기준을 넘을 때
 * 띄우고, 쿨타임·관전 전환·무효 랩·결과 유지 시간을 따른다. 예전 동작(플라잉 랩 차를 3칸까지)은 frequent 모드로 남겼다.
 *
 * 슬롯 목록을 기억해야 해서 클래스로 둔다. 시간은 모두 sessionTime 기준이라 재생 배속과 무관하다.
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import { bestLapRanking, eliminationCutoff, isPoleStage, qualiStage } from './quali.ts';
import { bestLap, bestSectors, DriverStatus, type LapRecord } from '../state/lapTiming.ts';
import { teamInfo } from '../shared/teams.ts';
import type { LapTimerSectorVM, LapTimerSlotVM, LapTimersVM, SectorStatus } from '../viewmodel/types.ts';
import { displaySurname, formatDelta, formatLapTime, tyreLetter } from './format.ts';
import { classifyLap, lapSplits, RunTracker, type LapClass, type LapClassResult } from './lapClass.ts';
import { EDITORIAL_WEIGHTS as W, LAP_TIMER_POLICY, MODE_THRESHOLD, SESSION_END_MS, type LapTimerExposure, type LapTimerMode } from './lapTimerPolicy.ts';

export const LAP_TIMER = {
  maxSlots: 3,
  /** 연습은 한두 명만 (브라질 FP2·FP3 실측, 2026-12-12 FP1 게임 녹화 비교) */
  practiceMaxSlots: 3, // 사용자 2026-12-12: 한 번에 3개까지
  appearAfterMs: 2000,
  splitHoldMs: 4000,
  /** 퀄리 섹터 표시 유지 (카타르 퀄리 NORRIS S2 1314초: 약 5.0초) */
  qualiSplitHoldMs: 5000,
  finishHoldMs: 4000,
  /** 칸이 꽉 찼을 때 방금 플라잉 랩을 시작한 차가 이만큼 떠 있던 칸을 밀어낸다 (사용자 요청 2026-12-12) */
  replaceAfterMs: 20000,
  /** '방금 시작'으로 보는 플라잉 랩 경과 시간 */
  freshLapMs: 8000,
} as const;

/** 랩 타이머를 쓰는 세션: 연습(1~4), 퀄리(5~9), 스프린트 슛아웃(10~14), 타임 트라이얼(18) */
export function isTimedSession(sessionType: number | undefined): boolean {
  return sessionType !== undefined && ((sessionType >= 1 && sessionType <= 14) || sessionType === 18);
}

/** 연습 세션(1~4). 중계(브라질 FP2) 실측: 순위를 늘 보이고, 섹터 통과 때 차이를 크게, 카드 두 장을 붙여 놓는다 */
export function isPracticeSession(sessionType: number | undefined): boolean {
  return sessionType !== undefined && sessionType >= 1 && sessionType <= 4;
}

/** 랩을 마친 뒤 최종 기록을 보여 주는 시간 (결과 카드가 이 뒤에 뜬다). frequent 모드는 예전 값 */
export function lapTimerHoldMs(sessionType: number | undefined): number {
  if (LAP_TIMER_POLICY.mode === 'frequent') return LAP_TIMER.finishHoldMs;
  return (isPracticeSession(sessionType) ? LAP_TIMER_POLICY.practice : LAP_TIMER_POLICY.quali).resultHoldDurationMs;
}

/** 랩 타이머 생애주기 (스펙 8장). HIDDEN·CANDIDATE·COOLDOWN은 차 단위(diag), 나머지는 칸 단위 */
export type LapTimerLifecycle = 'HIDDEN' | 'CANDIDATE' | 'ENTERING' | 'LIVE_TIMING' | 'SECTOR_UPDATE' | 'LAP_COMPLETED' | 'RESULT_HOLD' | 'INVALIDATED' | 'EXITING' | 'COOLDOWN';

/** 랩 타이머가 따라가는 화면 기준 차. 관전 중인데 카메라 대상을 모르면(255) 플레이어로 대신하지 않고 null */
export function lapTimerFocus(state: RaceState, highlight: number | null): { focus: number | null; unknownCamera: boolean } {
  if (highlight !== null) return { focus: highlight, unknownCamera: false };
  const s = state.session;
  if (s && s.isSpectating) return s.spectatorCarIndex < 255 ? { focus: s.spectatorCarIndex, unknownCamera: false } : { focus: null, unknownCamera: true };
  return { focus: state.playerCarIndex < 255 ? state.playerCarIndex : null, unknownCamera: false };
}

export interface EditorialScore { score: number; reasons: string[]; important: boolean }

interface Slot {
  carIndex: number;
  lapNum: number;
  column: number;
  /** 랩 완료 시각. null이면 달리는 중 */
  finishedAt: number | null;
  /** 칸에 들어온 시각 */
  since: number;
  /** 이 랩을 시작한 시각 (now − 현재 랩 시간). 빨리 시작한 차 = 랩을 더 많이 돈 차가 왼쪽 칸 */
  lapStart: number;
  /** 같은 차가 바로 앞 랩에도 칸에 있었던 횟수 (연속 랩). 1 이상이면 새 차에게 칸을 내줄 수 있다 */
  streak: number;
  /** Q1·Q2: 랩을 시작할 때 탈락권(또는 기록 없음)이었으면 기준을 1위 대신 탈락 경계(마지막 진출 순위) 기록으로 */
  chaseCut: boolean;
  /** 어떻게 들어왔는지: editorial(점수) / frequent(예전 규칙) / player(HUD) / manual(운영자 강조) */
  via?: 'editorial' | 'frequent' | 'player' | 'manual';
  /** 들어올 때 랩 분류 (플레이어 HUD의 아웃·인 랩 칸은 랩이 바뀌면 바로 빠진다) */
  cls?: LapClass;
  /** 랩이 무효가 된 시각 (INVALIDATED). invalidLapHoldDurationMs 뒤 빠진다 */
  invalidAt?: number | null;
  score?: number;
  reasons?: string[];
}

type ExitReason = 'result' | 'invalid' | 'abandon' | 'switch' | 'off' | 'retired';

interface Reference {
  carIndex: number;
  lap: LapRecord;
}

function sessionReference(state: RaceState): Reference | null {
  let ref: Reference | null = null;
  for (const car of state.cars) {
    const b = bestLap(car.timing);
    if (b && (!ref || b.lapMs < ref.lap.lapMs)) ref = { carIndex: car.index, lap: b };
  }
  return ref;
}

/** Q1·Q2 탈락 경계: 진출 마지막 순위(cutoff)와 최고 랩 순위. 경계 순위까지 기록이 다 차지 않았으면 null */
function cutContext(state: RaceState): { cutoff: number; ranking: ReturnType<typeof bestLapRanking> } | null {
  const stage = qualiStage(state.session?.sessionType);
  if (stage !== 1 && stage !== 2) return null;
  const listed = state.cars.filter((c) => c.participant && c.lap && c.lap.carPosition > 0).length;
  const cutoff = eliminationCutoff(stage, listed);
  if (cutoff === null) return null;
  const ranking = bestLapRanking(state);
  return ranking.length >= cutoff ? { cutoff, ranking } : null;
}

/** 탈락권 차의 목표: 자기를 뺀 순위에서 경계 순위(예: 22대 Q1이면 16위)의 최고 랩 (사용자 2026-12-13) */
function cutReference(cut: { cutoff: number; ranking: ReturnType<typeof bestLapRanking> }, self: number): Reference | null {
  const t = cut.ranking.filter((r) => r.carIndex !== self)[cut.cutoff - 1];
  return t ? { carIndex: t.carIndex, lap: t.lap } : null;
}

function sessionBestSectors(state: RaceState): [number, number, number] {
  const out: [number, number, number] = [Infinity, Infinity, Infinity];
  for (const car of state.cars) {
    const b = bestSectors(car.timing);
    for (let i = 0; i < 3; i++) out[i] = Math.min(out[i]!, b[i]!);
  }
  return out;
}

/**
 * 섹터 통과 시점 기준 세션 최고: 완료 랩 기록 + 그 전에 다른 차가 이번 랩에서 낸 섹터 기록.
 * (달리는 중인 다른 차의 섹터도 보라색 판정에 들어간다. 뒤에 더 빠른 기록이 나와도 이미 정해진 색은 바뀌지 않는다)
 */
function bestSectorAt(state: RaceState, history: [number, number, number], sector: 1 | 2, at: number, self: number): number {
  let best = history[sector - 1]!;
  for (const car of state.cars) {
    if (car.index === self) continue;
    for (const sp of car.timing.splits) {
      if (sp.sector === sector && sp.sessionTime < at) best = Math.min(best, sp.sectorMs);
    }
  }
  return best;
}

/**
 * 이번 랩에서 실제로 끝낸 구간의 기록만 (지금 달리는 구간보다 앞이고, 이번 랩 시작 뒤에 찍힌 것).
 * 앞 랩(아웃 랩) 기록이 남아 플라잉 랩 처음부터 색이 칠해지던 문제 방지.
 */
function currentSplit(car: CarState, sector: number, now: number) {
  const lap = car.lap;
  if (!lap || sector > lap.sector) return undefined;
  const lapStart = now - lap.currentLapTimeInMS / 1000 - 0.5;
  return car.timing.splits.find((p) => p.sector === sector && p.sessionTime >= lapStart);
}

function sectorStatus(ms: number, overall: number, personal: number): SectorStatus {
  if (ms <= 0) return 'none';
  if (ms <= overall) return 'overall';
  if (ms <= personal) return 'pb';
  return 'slower';
}

export class LapTimerDirector {
  private slots: Slot[] = [];
  private sessionUID: bigint | null = null;
  /** 플라잉 랩(유효)으로 낸 섹터별 세션 최고. 게임의 최고 섹터는 아웃 랩 섹터도 셀 수 있어 보라 '첫 기록' 판정은 이걸로 한다 */
  private flyBest: [number, number, number] = [Infinity, Infinity, Infinity];
  private flySeen = new Map<number, number>();
  /** 칸에서 빠진 차: 빠진 시각, 연속 횟수 */
  private ended = new Map<number, { at: number; streak: number }>();
  private runs = new RunTracker();
  /** 마지막으로 '자연스럽게'(결과 유지 끝·무효·포기) 빠진 시각. 관전 전환으로 빠진 것은 전체 쿨타임에 안 친다 */
  private lastExitAt = -Infinity;
  private lastFocus: number | null | undefined = undefined;
  private switchAt = -Infinity;
  /** 관전 전환으로 빠진 칸 id → 빠진 시각 (렌더러 빠른 퇴장) */
  private fastExit = new Map<string, number>();
  /** 운영자 조작: 'hide' = 다시 'auto'까지 모두 숨김, 'show' = 지금 기준 차를 점수·쿨타임 없이 */
  private manual: 'auto' | 'hide' | 'show' = 'auto';
  private blockedSeen = new Set<string>();
  private stats = { shown: 0, blockedCooldown: 0, cooldownBlockedImportant: 0, switchExits: 0, invalidExits: 0, resultExits: 0, abandonExits: 0 };
  private lastCandidates: { carIndex: number; lapNum: number; cls: LapClass; source: string; why: string; score: number; reasons: string[]; important: boolean; state: LapTimerLifecycle; blocked?: string }[] = [];
  private lastMode: LapTimerMode = LAP_TIMER_POLICY.mode;

  /** 운영자 강제 표시·숨김 (ControlMessage 'lapTimer') */
  control(action: 'auto' | 'hide' | 'show'): void { this.manual = action; }

  build(state: RaceState, highlightCarIndex: number | null, focusOnly: number | null = null, focusOnlyOpt = true, bottomBusyUntil = -Infinity): LapTimersVM {
    if (state.sessionUID !== this.sessionUID) {
      this.slots = [];
      this.sessionUID = state.sessionUID;
      this.flyBest = [Infinity, Infinity, Infinity]; this.flySeen.clear(); this.ended.clear();
      this.runs.reset(); this.lastExitAt = -Infinity; this.lastFocus = undefined; this.fastExit.clear(); this.blockedSeen.clear();
      if (this.manual === 'show') this.manual = 'auto';
    }
    if (!isTimedSession(state.session?.sessionType)) {
      this.slots = [];
      return { columns: 0, slots: [], layout: 'quali' };
    }
    const practice = isPracticeSession(state.session?.sessionType);
    const pol = practice ? LAP_TIMER_POLICY.practice : LAP_TIMER_POLICY.quali;
    const mode = LAP_TIMER_POLICY.mode;
    const now = state.sessionTime;
    for (const car of state.cars) {
      const f = car.timing?.lastFinished;
      if (!f || this.flySeen.get(car.index) === f.sessionTime) continue;
      this.flySeen.set(car.index, f.sessionTime);
      if (!f.flying || !f.valid) continue;
      [f.s1, f.s2, f.s3].forEach((ms, i) => { if (ms > 0) this.flyBest[i] = Math.min(this.flyBest[i]!, ms); });
    }
    const runLaps = new Map<number, number>();
    for (const car of state.cars) if (car.lap) runLaps.set(car.index, this.runs.update(car));
    if (mode !== this.lastMode) { this.endAll(now, 'off'); this.lastMode = mode; }
    if (!pol.enabled || mode === 'off' || this.manual === 'hide') {
      this.endAll(now, 'off');
      this.lastCandidates = [];
      return { columns: 0, slots: [], layout: practice ? 'practice' : 'quali' };
    }
    const editorial = mode !== 'frequent';
    const { focus, unknownCamera } = lapTimerFocus(state, highlightCarIndex);
    // 관전 대상이 바뀌면 이전 차의 랩 타이머(시간·이름·섹터·차이)를 바로 내린다 (BUG-001과 같은 원칙)
    if (this.lastFocus !== undefined && focus !== this.lastFocus) {
      this.switchAt = now;
      if (editorial && mode !== 'player') {
        for (const sl of [...this.slots]) {
          if (sl.carIndex === focus || (mode === 'broadcast' || mode === 'conservative') && !focusOnlyOpt && sl.via === 'editorial' && sl.carIndex !== this.lastFocus) continue;
          this.endSlot(sl, now, 'switch');
        }
      }
      if (this.manual === 'show') this.manual = 'auto';
    }
    this.lastFocus = focus;
    for (const [id, at] of this.fastExit) if (now - at > 2 || now < at) this.fastExit.delete(id);

    this.expire(state, now, pol, mode);
    const ref = sessionReference(state);
    const overall = sessionBestSectors(state);
    const cut = cutContext(state);
    if (!editorial) this.admit(state, highlightCarIndex, practice, focusOnly, now);
    else this.admitEditorial(state, { bottomBusyUntil, highlight: highlightCarIndex, focus, unknownCamera, practice, pol, mode, now, focusOnly: focusOnlyOpt, runLaps, ref, overall, cut });

    const slots = this.slots.map((s) => {
      const v = this.slotVM(state, s, s.chaseCut && cut ? cutReference(cut, s.carIndex) ?? ref : ref, overall, now, practice);
      if (v) v.lifecycle = s.invalidAt != null ? 'INVALIDATED' : s.finishedAt !== null ? (now - s.finishedAt < 0.5 ? 'LAP_COMPLETED' : 'RESULT_HOLD') : now - s.since < 0.4 ? 'ENTERING' : v.phase === 'split' ? 'SECTOR_UPDATE' : 'LIVE_TIMING';
      return v;
    }).filter((s): s is LapTimerSlotVM => s !== null);
    const columns = slots.reduce((m, s) => Math.max(m, s.column + 1), 0);
    const vm: LapTimersVM = { columns, slots, layout: practice ? 'practice' : 'quali' };
    if (this.fastExit.size) { vm.fastExit = [...this.fastExit.keys()]; vm.fastExitMs = pol.spectatorSwitchExitDurationMs; }
    return vm;
  }

  /** /api/diag: 모드, 칸별 생애주기, 후보 점수와 막힌 이유, 누적 횟수 */
  diag(): Record<string, unknown> {
    return {
      mode: LAP_TIMER_POLICY.mode, manual: this.manual,
      slots: this.slots.map((s) => ({ car: s.carIndex, lap: s.lapNum, via: s.via ?? 'frequent', score: s.score ?? null, reasons: s.reasons ?? [], invalid: s.invalidAt != null })),
      candidates: this.lastCandidates,
      ...this.stats,
    };
  }

  private endSlot(s: Slot, now: number, why: ExitReason): void {
    const i = this.slots.indexOf(s);
    if (i < 0) return;
    this.slots.splice(i, 1);
    this.ended.set(s.carIndex, { at: now, streak: s.streak });
    if (why === 'switch') { this.fastExit.set(`${s.carIndex}:${s.lapNum}`, now); this.stats.switchExits++; return; }
    if (why === 'invalid') this.stats.invalidExits++;
    if (why === 'result') this.stats.resultExits++;
    if (why === 'abandon' || why === 'retired') this.stats.abandonExits++;
    if (why !== 'off') this.lastExitAt = now;
  }

  private endAll(now: number, why: ExitReason): void {
    for (const s of [...this.slots]) this.endSlot(s, now, why);
  }

  private expire(state: RaceState, now: number, pol: LapTimerExposure, mode: LapTimerMode): void {
    const hold = mode === 'frequent' ? LAP_TIMER.finishHoldMs : pol.resultHoldDurationMs;
    for (const s of [...this.slots]) {
      const car = state.cars[s.carIndex];
      if (!car?.lap) { this.endSlot(s, now, 'abandon'); continue; }
      if (car.lap.resultStatus >= 4) { this.endSlot(s, now, 'retired'); continue; }
      const t = car.timing;
      if (s.finishedAt === null) {
        const timedLap = s.cls === undefined || s.cls === 'FLYING_LAP' || s.cls === 'PUSH_LAP' || s.cls === 'LONG_RUN' || s.cls === 'INVALID_LAP';
        // 플레이어 HUD의 아웃·인 랩 칸: 랩이나 상태가 바뀌면 바로 (다음 플라잉 랩 칸이 들어온다)
        if (!timedLap) {
          if (car.lap.currentLapNum !== s.lapNum || car.lap.driverStatus === DriverStatus.FlyingLap || car.lap.driverStatus === DriverStatus.InGarage) this.endSlot(s, now, 'abandon');
          continue;
        }
        // 이번 랩을 마쳤으면 완료 상태로
        if (t.lastFinished && t.lastFinished.lapNum === s.lapNum) {
          s.finishedAt = t.lastFinished.sessionTime;
        } else if (car.lap.currentLapNum !== s.lapNum || car.lap.driverStatus !== DriverStatus.FlyingLap) {
          this.endSlot(s, now, 'abandon'); // 플라잉 랩 포기 (피트 진입·레드 플래그 등)
          continue;
        } else if (mode !== 'frequent' && mode !== 'player' && s.via !== 'manual' && car.lap.currentLapInvalid) {
          // 무효가 된 랩: INVALID를 잠깐 보여 주고 내린다 (랩 끝까지 끌지 않음)
          s.invalidAt ??= now;
          if ((now - s.invalidAt) * 1000 >= pol.invalidLapHoldDurationMs) { this.endSlot(s, now, 'invalid'); continue; }
        }
      }
      if (s.finishedAt !== null && (now - s.finishedAt) * 1000 >= hold) this.endSlot(s, now, 'result');
    }
  }

  /** 방송 중요도 점수 (스펙 6장). predicted = 진행 중 구간 기록으로 본 예측, 확정은 랩 완료 때 */
  score(state: RaceState, car: CarState, c: LapClassResult, o: { focus: number | null; practice: boolean; pol: LapTimerExposure; now: number; ref: Reference | null; overall: [number, number, number]; cut: ReturnType<typeof cutContext> }): EditorialScore {
    let score = 0; const reasons: string[] = []; let important = false;
    const add = (w: number, why: string) => { score += w; reasons.push(`${why} ${w > 0 ? '+' : ''}${w}`); };
    if (car.index === o.focus) add(W.focus, 'focus');
    if (c.cls === 'FLYING_LAP' || c.cls === 'PUSH_LAP' || c.cls === 'LONG_RUN') add(W.validFlying, 'valid flying');
    if (c.runLap === 1) add(W.firstAttempt, 'first attempt of run');
    const splits = lapSplits(car, o.now);
    const last = splits[splits.length - 1];
    const cum = (l: LapRecord, sector: number) => (sector === 1 ? l.s1 : l.s1 + l.s2);
    const pb = bestLap(car.timing);
    if (last && pb && cum(pb, last.sector) > 0 && last.cumulativeMs <= cum(pb, last.sector)) add(W.pbPossible, 'PB possible (predicted)');
    if (last && o.ref && cum(o.ref.lap, last.sector) > 0 && last.cumulativeMs <= cum(o.ref.lap, last.sector)) {
      add(W.sessionBestPossible, isPoleStage(state.session?.sessionType) ? 'pole possible (predicted)' : 'session best possible (predicted)');
      important = true;
    }
    const personal = bestSectors(car.timing);
    let purple = false, green = false;
    for (const sp of splits) {
      const st = sectorStatus(sp.sectorMs, bestSectorAt(state, o.overall, sp.sector, sp.sessionTime, car.index), personal[sp.sector - 1]!);
      if (st === 'overall') purple = true; else if (st === 'pb') green = true;
    }
    if (purple) add(W.purpleSector, 'purple sector'); else if (green) add(W.greenSector, 'green sector');
    if (o.cut) {
      const rank = o.cut.ranking.findIndex((r) => r.carIndex === car.index);
      // 탈락권이거나(기록 없음 포함) 경계 바로 안쪽 두 자리
      if (rank < 0 || rank >= o.cut.cutoff - 2) { add(W.eliminationZone, rank < 0 ? 'elimination zone (no time)' : `elimination zone (P${rank + 1}, cut P${o.cut.cutoff})`); important = true; }
    }
    const left = state.session?.sessionTimeLeft;
    if (!o.practice && left !== undefined && left * 1000 <= SESSION_END_MS) { add(W.sessionEnd, left <= 0 ? 'final lap after chequered flag' : 'session end'); important = true; }
    const e = this.ended.get(car.index);
    if (e && (o.now - e.at) * 1000 < o.pol.sameDriverCooldownMs) add(W.sameDriverRecent, 'same driver recently shown');
    if (c.cls === 'LONG_RUN') add(W.longRun, 'long run');
    return { score, reasons, important };
  }

  /**
   * 방송 연출 모드의 등장 (broadcast / conservative / player / manual).
   * - player: 플레이어 차를 매 랩 (아웃·인 랩은 설정에 따라). 관전과 무관
   * - manual 또는 운영자 강조·'show': 그 차를 점수·쿨타임 없이 (달리는 랩이 있을 때만: 없는 데이터는 만들지 않는다)
   * - broadcast/conservative: 비추는 차(focusOnly 끄면 다른 차도)의 플라잉 랩 중 점수가 기준 이상인 것.
   *   관전 대상을 모르면 아무것도. 무효 랩·아웃·인·쿨다운·차고는 새로 띄우지 않는다
   */
  private admitEditorial(state: RaceState, o: { bottomBusyUntil: number; highlight: number | null; focus: number | null; unknownCamera: boolean; practice: boolean; pol: LapTimerExposure; mode: LapTimerMode; now: number; focusOnly: boolean; runLaps: Map<number, number>; ref: Reference | null; overall: [number, number, number]; cut: ReturnType<typeof cutContext> }): void {
    const { now, pol, mode, practice } = o;
    const shown = new Set(this.slots.map((s) => s.carIndex));
    const cands: typeof this.lastCandidates = [];
    const place = (car: CarState, c: LapClassResult, via: Slot['via'], sc?: EditorialScore) => {
      let col = -1;
      if (practice) { const used = new Set(this.slots.map((x) => x.column)); col = 0; while (used.has(col)) col++; }
      const slot = this.newSlot(car.index, car.lap!.currentLapNum, col, now, state);
      slot.via = via; slot.cls = c.cls; slot.score = sc?.score; slot.reasons = sc?.reasons; slot.invalidAt = null;
      this.slots.push(slot);
      shown.add(car.index);
      this.stats.shown++;
      if (!practice) this.reorder();
    };
    const timedCls = (c: LapClassResult) => c.cls === 'FLYING_LAP' || c.cls === 'PUSH_LAP' || c.cls === 'LONG_RUN' || c.cls === 'INVALID_LAP';
    const classOf = (car: CarState) => classifyLap(car, now, o.runLaps.get(car.index) ?? 0, practice);

    if (mode === 'player') {
      const car = state.cars[state.playerCarIndex];
      if (!car?.lap || shown.has(car.index)) return;
      const c = classOf(car);
      const ok = timedCls(c) ? car.lap.currentLapTimeInMS >= LAP_TIMER.appearAfterMs : (c.cls === 'OUT_LAP' && pol.showOutLapTimer) || (c.cls === 'IN_LAP' && pol.showInLapTimer);
      if (ok) place(car, c, 'player');
      return;
    }
    // 운영자: 강조한 차(또는 'show' = 지금 기준 차)는 점수·쿨타임 없이. 달리는 랩이 아니면 띄우지 않는다
    const forced = o.highlight !== null && (pol.manualOverride || mode === 'manual') ? o.highlight : this.manual === 'show' ? o.focus : null;
    if (forced !== null && !shown.has(forced)) {
      const car = state.cars[forced];
      if (car?.lap) {
        const c = classOf(car);
        if (timedCls(c) && car.lap.currentLapTimeInMS >= LAP_TIMER.appearAfterMs) place(car, c, 'manual');
      }
    }
    if (mode === 'manual') { this.lastCandidates = []; return; }
    if (o.unknownCamera && o.highlight === null) { this.lastCandidates = []; return; }
    const threshold = MODE_THRESHOLD[mode] ?? 75;
    const max = o.focusOnly ? 1 : practice ? LAP_TIMER.practiceMaxSlots : LAP_TIMER.maxSlots;
    const pool = o.focusOnly ? (o.focus !== null && state.cars[o.focus] ? [state.cars[o.focus]!] : []) : state.cars;
    const ranked: { car: CarState; c: LapClassResult; sc: EditorialScore }[] = [];
    for (const car of pool) {
      if (!car.lap || !car.participant) continue;
      const c = classOf(car);
      const isShown = shown.has(car.index);
      if (c.cls !== 'FLYING_LAP' && c.cls !== 'PUSH_LAP' && c.cls !== 'LONG_RUN') {
        if (car.index === o.focus) cands.push({ carIndex: car.index, lapNum: car.lap.currentLapNum, cls: c.cls, source: c.source, why: c.why, score: 0, reasons: [], important: false, state: isShown ? 'LIVE_TIMING' : 'HIDDEN' });
        continue;
      }
      if (c.cls === 'LONG_RUN' && !pol.showLongRunTimer) {
        if (car.index === o.focus) cands.push({ carIndex: car.index, lapNum: car.lap.currentLapNum, cls: c.cls, source: c.source, why: c.why, score: 0, reasons: ['long run timers off'], important: false, state: isShown ? 'LIVE_TIMING' : 'HIDDEN' });
        continue;
      }
      if (isShown || car.lap.currentLapTimeInMS < LAP_TIMER.appearAfterMs) continue;
      const sc = this.score(state, car, c, o);
      const entry = { carIndex: car.index, lapNum: car.lap.currentLapNum, cls: c.cls, source: c.source, why: c.why, score: sc.score, reasons: sc.reasons, important: sc.important, state: 'CANDIDATE' as LapTimerLifecycle };
      if (car.index === o.focus || sc.score >= threshold) cands.push(entry);
      if (sc.score < threshold) { entry.state = 'HIDDEN'; continue; }
      ranked.push({ car, c, sc });
    }
    ranked.sort((a, b) => b.sc.score - a.sc.score);
    const sinceExit = (now - this.lastExitAt) * 1000;
    const switched = this.switchAt > this.lastExitAt;
    for (const r of ranked) {
      const entry = cands.find((x) => x.carIndex === r.car.index)!;
      const key = `${r.car.index}:${r.car.lap!.currentLapNum}`;
      const bypass = r.sc.important && pol.allowPriorityOverride;
      let blocked: string | null = null;
      if (this.slots.length >= max) blocked = 'no free slot';
      else if (now < o.bottomBusyUntil) blocked = 'bottom slot busy (driver ID)';
      else if (sinceExit < pol.minimumHiddenDurationMs && !switched) blocked = 'minimum hidden time';
      else if (sinceExit < pol.globalCooldownMs && !switched && !bypass) blocked = 'global cooldown';
      else {
        const e = this.ended.get(r.car.index);
        if (e && (now - e.at) * 1000 < pol.sameDriverCooldownMs && !bypass) blocked = 'same driver cooldown';
      }
      if (blocked) {
        entry.state = 'COOLDOWN'; entry.blocked = blocked;
        if (!this.blockedSeen.has(key) && blocked !== 'no free slot' && !blocked.startsWith('bottom')) {
          this.blockedSeen.add(key); this.stats.blockedCooldown++;
          if (r.sc.important) this.stats.cooldownBlockedImportant++;
        }
        continue;
      }
      entry.state = 'ENTERING';
      place(r.car, r.c, 'editorial', r.sc);
    }
    this.lastCandidates = cands;
  }

  /** 퀄리 칸 순서 = 랩 진행 순 (사용자 요청 2026-12-19: 1:21을 달리는 차가 0:54보다 왼쪽). 랩 시간은 같은 속도로 늘어서 달리는 동안 순서가 바뀌지 않는다 */
  private reorder(): void {
    this.slots.sort((a, b) => a.lapStart - b.lapStart);
    this.slots.forEach((s, i) => (s.column = i));
  }

  private newSlot(carIndex: number, lapNum: number, column: number, now: number, state?: RaceState): Slot {
    const cut = state ? cutContext(state) : null;
    const chaseCut = cut !== null && !cut.ranking.slice(0, cut.cutoff).some((r) => r.carIndex === carIndex);
    const e = this.ended.get(carIndex);
    // 앞 랩 칸이 빠진 지 얼마 안 됐으면 연속 랩 (아웃 랩을 끼면 2분 가까이 비므로 60초 안만)
    const streak = e && now - e.at < 60 ? e.streak + 1 : 0;
    const ms = state?.cars[carIndex]?.lap?.currentLapTimeInMS;
    const lapStart = typeof ms === 'number' && ms > 0 ? now - ms / 1000 : now;
    return { carIndex, lapNum, column, finishedAt: null, since: now, lapStart, streak, chaseCut };
  }

  /**
   * 새 플라잉 랩 차를 칸에 넣는다 (사용자 요청 2026-12-12: 아웃 랩을 마치고 플라잉 랩을 막 시작한 차를 보여 주고,
   * 플레이어·비추는 차가 칸을 계속 차지하지 않게).
   * - 후보는 플라잉 랩을 막 시작한 차부터 (강조 차가 있으면 맨 앞)
   * - 빈 칸이 없으면 연속 랩으로 계속 떠 있는 칸(replaceAfterMs 넘게, 가장 오래된 것) 순으로 내준다.
   *   달리는 첫 랩은 끊지 않는다. 후보가 방금 시작한 차일 때만
   * - 비추는 차(focus)는 다른 후보와 같은 규칙. 같은 차의 연속 랩은 다른 새 차가 있으면 뒤로 밀린다
   */
  private admit(state: RaceState, highlight: number | null, practice = false, focus: number | null = null, now = state.sessionTime): void {
    void focus;
    const max = practice ? LAP_TIMER.practiceMaxSlots : LAP_TIMER.maxSlots;
    const shown = new Set(this.slots.map((s) => s.carIndex));
    const candidates = state.cars.filter(
      (c): c is CarState & { lap: NonNullable<CarState['lap']> } =>
        c.lap !== null &&
        c.participant !== null &&
        !shown.has(c.index) &&
        c.lap.driverStatus === DriverStatus.FlyingLap &&
        c.lap.currentLapTimeInMS >= LAP_TIMER.appearAfterMs,
    );
    if (candidates.length === 0) return;
    candidates.sort((a, b) => {
      if (a.index === highlight) return -1;
      if (b.index === highlight) return 1;
      return a.lap.currentLapTimeInMS - b.lap.currentLapTimeInMS || (a.lap.carPosition || 99) - (b.lap.carPosition || 99);
    });
    let added = false;
    for (const c of candidates) {
      if (this.slots.length >= max) {
        const fresh = c.lap.currentLapTimeInMS < LAP_TIMER.freshLapMs || c.index === highlight;
        if (!fresh) break;
        // 끝난 칸은 기록을 finishHoldMs 동안 다 보여 주고 스스로 빠진다 (그사이 후보는 기다림)
        let drop = -1;
        {
          let oldest = -1;
          this.slots.forEach((s, i) => {
            if (s.carIndex === highlight || s.finishedAt !== null || s.streak < 1 || (now - s.since) * 1000 < LAP_TIMER.replaceAfterMs) return;
            if (oldest < 0 || s.since < this.slots[oldest]!.since) oldest = i;
          });
          drop = oldest;
        }
        if (drop < 0) break;
        const col = this.slots[drop]!.column;
        this.slots.splice(drop, 1);
        // 연습은 칸 자리가 그대로라 빠진 칸에 넣는다. 퀄리는 아래에서 다시 채운다
        this.slots.push(this.newSlot(c.index, c.lap.currentLapNum, practice ? col : -1, now, state));
        added = true;
        continue;
      }
      let col = -1;
      if (practice) { const used = new Set(this.slots.map((x) => x.column)); col = 0; while (used.has(col)) col++; }
      this.slots.push(this.newSlot(c.index, c.lap.currentLapNum, col, now, state));
      added = true;
    }
    // 퀄리: 새 슬롯이 들어올 때 기존 슬롯을 앞 칸부터 다시 채운다 (카타르 slot3_reflow)
    if (added && !practice) this.reorder();
  }

  private slotVM(state: RaceState, s: Slot, ref: Reference | null, overall: [number, number, number], now: number, practice = false): LapTimerSlotVM | null {
    const car = state.cars[s.carIndex];
    if (!car?.lap || !car.participant) return null;
    const t = car.timing;
    const personal = bestSectors(t);
    const team = teamInfo(car.participant.teamId);
    const refVM = ref ? { name: displaySurname(state.cars[ref.carIndex]?.participant?.name ?? '') } : null;
    const tyre = car.status ? tyreLetter(car.status.visualTyreCompound) : null;
    const base = {
      id: `${s.carIndex}:${s.lapNum}`,
      carIndex: s.carIndex,
      column: s.column,
      name: displaySurname(car.participant.name),
      teamColor: team.color,
      teamKey: team.key,
      tyre: tyre === '?' ? null : tyre,
    };

    if (s.finishedAt !== null && t.lastFinished) {
      const f = t.lastFinished;
      const secs = [f.s1, f.s2, f.s3];
      const sectors: LapTimerSectorVM[] = secs.map((ms, i) => ({
        label: i === 2 ? 'SECTOR 3' : `S${i + 1}`,
        status: f.valid ? sectorStatus(ms, overall[i]!, personal[i]!) : 'none',
        active: false,
      }));
      const isRefSelf = ref?.carIndex === s.carIndex && ref.lap.lapNum === f.lapNum;
      const delta = ref && !isRefSelf && f.valid ? f.lapMs - ref.lap.lapMs : null;
      return {
        ...base,
        phase: 'finished',
        time: formatLapTime(f.lapMs, 3),
        delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0 },
        reference: null,
        position: car.lap.carPosition || null,
        invalid: !f.valid,
        sectors,
        record: !f.valid ? null : isRefSelf ? 'session' : t.bestLapNum === f.lapNum ? 'pb' : null,
      };
    }

    const lap = car.lap;
    const sectorIdx = Math.min(2, Math.max(0, lap.sector));
    const lastSplit = currentSplit(car, 2, now) ?? currentSplit(car, 1, now) ?? null;
    const inSplit = lastSplit !== null && (now - lastSplit.sessionTime) * 1000 < (practice ? LAP_TIMER.splitHoldMs : LAP_TIMER.qualiSplitHoldMs);
    const invalid = lap.currentLapInvalid !== 0;
    const sectors: LapTimerSectorVM[] = [0, 1, 2].map((i) => {
      const split = currentSplit(car, i + 1, now);
      return {
        label: inSplit && lastSplit!.sector === i + 1 ? `SECTOR ${i + 1}` : `S${i + 1}`,
        status: split && !invalid ? sectorStatus(split.sectorMs, bestSectorAt(state, overall, split.sector, split.sessionTime, s.carIndex), personal[i]!) : 'none',
        active: i === sectorIdx,
      };
    });

    if (inSplit && lastSplit) {
      const refCum = ref ? (lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2) : 0;
      const cumDelta = ref && refCum > 0 ? lastSplit.cumulativeMs - refCum : null;
      // 연습: 큰 숫자 자리에 방금 섹터와 세션 최고(보라) 섹터의 차이. 색은 섹터 판정 그대로
      // (보라 = 세션 최고, 초록 = 개인 최고, 노랑 = 개인 기록보다 느림). 초록이어도 보라와의 차이 +0.000을 보여 준다
      const purple = bestSectorAt(state, overall, lastSplit.sector, lastSplit.sessionTime, s.carIndex);
      const secDelta = Number.isFinite(purple) && purple > 0 && !invalid ? lastSplit.sectorMs - purple : null;
      const tone = sectors[lastSplit.sector - 1]!.status;
      // 퀄리: 기준(세션 1위) 기록이 있으면 큰 숫자 자리에 그 1위의 같은 섹터까지 누적과의 차이를 보여 준다.
      // 색은 빠르면 초록, 느리면 노랑이고 섹터 판정(보라 등)과는 따로 간다 (카타르 NORRIS S1 1290초: 보라 섹터에 초록 -0.079).
      // 기준이 아직 없으면 그 섹터까지의 누적 시간(흰색) (카타르 ALONSO S1 457초: 31.424)
      // 보라 섹터 (사용자 요청 2026-12-12, 연습·퀄리 공통): 그 섹터의 첫 기록이면 그 섹터까지의 시간을 보라색으로,
      // 이미 기록이 있었으면 이전 세션 최고보다 얼마나 줄었는지(-0.123)를 보라색으로
      if (tone === 'overall') {
        let prev = this.flyBest[lastSplit.sector - 1]!;
        for (const o of state.cars) {
          if (o.index === s.carIndex || o.lap?.driverStatus !== DriverStatus.FlyingLap) continue;
          for (const sp of o.timing.splits) if (sp.sector === lastSplit.sector && sp.sessionTime < lastSplit.sessionTime) prev = Math.min(prev, sp.sectorMs);
        }
        const gain = Number.isFinite(prev) ? lastSplit.sectorMs - prev : null;
        return {
          ...base,
          phase: 'split',
          time: gain === null ? formatLapTime(lastSplit.cumulativeMs, 3) : formatDelta(gain),
          delta: { text: gain === null ? formatLapTime(lastSplit.cumulativeMs, 3) : formatDelta(gain), faster: true, tone: 'overall' },
          bigDelta: true,
          reference: ref && refVM && (ref ? (lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2) : 0) > 0 ? { time: formatLapTime(lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2, 3), name: refVM.name } : null,
          position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
          invalid,
          sectors,
        };
      }
      const bigDelta = practice ? secDelta !== null : cumDelta !== null && !invalid;
      const delta = practice ? (bigDelta ? secDelta : cumDelta) : cumDelta;
      return {
        ...base,
        phase: 'split',
        time: bigDelta ? formatDelta(delta!) : formatLapTime(lastSplit.cumulativeMs, 3),
        delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0, ...(practice && bigDelta && tone !== 'none' ? { tone } : {}) },
        bigDelta,
        reference: ref && refVM && refCum > 0 ? { time: formatLapTime(refCum, 3), name: refVM.name } : null,
        position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
        invalid,
        sectors,
      };
    }

    return {
      ...base,
      phase: 'running',
      time: formatLapTime(lap.currentLapTimeInMS, 1),
      delta: null,
      // 기준 열 = 지금 달리는 섹터 끝의 목표 (세션 최고 랩의 누적 구간: S1 / S1+S2 / 랩). 중계 FP2 실측.
      // 퀄리는 첫 섹터를 지난 뒤부터, 연습은 처음부터 보여 준다
      reference: ref && refVM && (practice || lastSplit !== null) ? { time: formatLapTime(sectorIdx === 0 ? ref.lap.s1 : sectorIdx === 1 ? ref.lap.s1 + ref.lap.s2 : ref.lap.lapMs, 3), name: refVM.name } : null,
      position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
      invalid,
      sectors,
    };
  }
}

/**
 * 헤일로 아래 호 오른쪽 SECTOR 1·2·3 색 (사용자 2026-12-12: 랩 타이머와 같은 규칙).
 * 이번 랩에서 끝낸 구간은 보라(세션 최고)·초록(개인 최고)·노랑(느림). 랩을 막 끝냈으면(showFinishedMs 동안,
 * 아직 이번 랩 구간을 하나도 안 끝냄) 끝난 랩의 세 구간을 그대로 보여 준다. 무효 랩은 색 없음.
 */
export function liveSectorStatuses(state: RaceState, carIndex: number, showFinishedMs = 5000): SectorStatus[] {
  const car = state.cars[carIndex];
  if (!car?.lap) return ['none', 'none', 'none'];
  const t = car.timing; const overall = sessionBestSectors(state); const personal = bestSectors(t);
  const f = t.lastFinished;
  if (f && t.splits.length === 0 && (state.sessionTime - f.sessionTime) * 1000 < showFinishedMs) {
    return [f.s1, f.s2, f.s3].map((ms, i) => (f.valid ? sectorStatus(ms, overall[i]!, personal[i]!) : 'none'));
  }
  const invalid = car.lap.currentLapInvalid !== 0;
  return [0, 1, 2].map((i) => {
    const split = currentSplit(car, i + 1, state.sessionTime);
    return split && !invalid ? sectorStatus(split.sectorMs, bestSectorAt(state, overall, split.sector, split.sessionTime, carIndex), personal[i]!) : 'none';
  });
}
