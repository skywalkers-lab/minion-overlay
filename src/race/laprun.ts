/**
 * 랩 타이머가 읽는 '이번 랩' 계산.
 *
 * 실시간 오버레이의 랩 타이머는 UDP가 바뀌는 순간을 지켜보며 상태를 쌓는다(logic/lapTimer.ts). 타임라인은 어느 시점으로든 건너뛰므로
 * 여기서는 그 시점의 값과 기록된 시각만으로 같은 화면을 만든다. 표기 규칙(섹터 색, 기준 기록, 차이)은 lapTimer.ts와 같다.
 */
import { formatDelta, formatLapTime } from '../logic/format.ts';
import { LAP_TIMER } from '../logic/lapTimer.ts';
import type { LapTimerSlotVM, SectorStatus } from '../viewmodel/types.ts';
import type { CommonRaceState } from './derive.ts';
import type { EntryId } from './roster.ts';
import type { LapEntry } from './store.ts';
import type { Flicks } from './time.ts';
import { numOf, type Cell } from './values.ts';

export type Elapsed = (from: Flicks, to: Flicks) => number;

export interface LapRun {
  /** 랩마다 달라지는 값 (같은 랩 동안 칸이 다시 등장하지 않게) */
  lapKey: string;
  phase: 'running' | 'split' | 'finished';
  /** running = 지금 랩 시간, split = 그 섹터까지 누적, finished = 랩타임 (ms) */
  ms: number;
  /** 이번 랩에서 끝낸 섹터 */
  secs: [number | null, number | null, number | null];
  split: 1 | 2 | null;
  valid: boolean;
  /** 기록 이력에 이미 들어 있는 랩이면 그 기록 (기준·최고를 고를 때 자기 자신을 구분한다) */
  entry: LapEntry | null;
}

const cellAt = (c: Cell | undefined): number => c?.t ?? -Infinity;

/** 경기 데이터에서 이번 랩을 읽는다. 보여 줄 시간이 하나도 없으면 null */
export function lapRunOf(r: CommonRaceState, e: EntryId, elapsed: Elapsed, splitHoldMs: number, resultHoldMs: number): LapRun | null {
  const c = r.driverStates[e];
  if (!c) return null;
  const laps = (r.laps[e] ?? []).filter((l) => l.ms !== null);
  const done = laps[laps.length - 1] ?? null;
  const clock = numOf(c.lapTime);
  const clockAt = clock === null ? -Infinity : cellAt(c.lapTime);
  const clock0 = clock === null ? 0 : clock - (Number.isFinite(clockAt) ? Math.max(0, elapsed(clockAt, r.now)) : 0);
  // 이 섹터 기록이 지금 달리는 랩의 것인지: 지난 랩이 끝난 뒤에 적혔고, 랩 시계를 새로 맞춘 뒤이거나 그때 이미 지나 있던 시간
  const mine = (x: Cell | undefined): number | null => {
    const v = numOf(x);
    if (v === null || (done && cellAt(x) <= done.t)) return null;
    return clock === null || cellAt(x) >= clockAt || v <= clock0 + 1 ? v : null;
  };
  const s1 = mine(c.s1), s2 = s1 === null ? null : mine(c.s2);
  if (done && s1 === null) {
    const since = elapsed(done.t, r.now);
    if (since >= 0 && (since < resultHoldMs || clock === null || clockAt < done.t)) {
      return { lapKey: `f${done.t}`, phase: 'finished', ms: done.ms!, secs: [done.s1, done.s2, done.s3], split: null, valid: done.valid, entry: done };
    }
  }
  const key = `r${done ? done.t : clockAt}`;
  const at = s2 !== null ? cellAt(c.s2) : s1 !== null ? cellAt(c.s1) : null;
  if (at !== null && (clock === null || elapsed(at, r.now) < splitHoldMs)) return { lapKey: key, phase: 'split', ms: s1! + (s2 ?? 0), secs: [s1, s2, null], split: s2 !== null ? 2 : 1, valid: true, entry: null };
  if (clock === null) return null;
  return { lapKey: key, phase: 'running', ms: clock, secs: [s1, s2, null], split: null, valid: true, entry: null };
}

/** 클립에 직접 적은 기록으로 이번 랩을 만든다. age = 클립이 시작한 뒤 지난 시간 */
export function lapRunTyped(age: number, p: { startMs: number; s1: number | null; s2: number | null; lapMs: number | null }, splitHoldMs: number): LapRun {
  const t = p.startMs + age;
  const c1 = p.s1, c2 = p.s1 !== null && p.s2 !== null ? p.s1 + p.s2 : null;
  const base = { lapKey: 'c', valid: true, entry: null };
  if (p.lapMs !== null && t >= p.lapMs) {
    const s3 = c2 !== null && p.lapMs > c2 ? p.lapMs - c2 : null;
    return { ...base, phase: 'finished', ms: p.lapMs, secs: [p.s1, p.s2, s3], split: null };
  }
  const secs: LapRun['secs'] = [c1 !== null && t >= c1 ? p.s1 : null, c2 !== null && t >= c2 ? p.s2 : null, null];
  if (secs[1] !== null && t - c2! < splitHoldMs) return { ...base, phase: 'split', ms: c2!, secs, split: 2 };
  if (secs[0] !== null && secs[1] === null && t - c1! < splitHoldMs) return { ...base, phase: 'split', ms: c1!, secs, split: 1 };
  return { ...base, phase: 'running', ms: t, secs, split: null };
}

/** 세션 최고 랩 (비교 기준). 섹터 기록이 없는 랩이면 s1·s2는 null */
export interface RefLap { entryId: EntryId; ms: number; s1: number | null; s2: number | null; entry: LapEntry | null }
export function referenceLap(r: CommonRaceState): RefLap | null {
  let best: RefLap | null = null;
  for (const e of r.classification) {
    for (const l of r.laps[e] ?? []) if (l.valid && l.ms !== null && (!best || l.ms < best.ms)) best = { entryId: e, ms: l.ms, s1: l.s1, s2: l.s2, entry: l };
    const typed = numOf(r.driverStates[e]?.bestLap);
    if (typed !== null && (!best || typed < best.ms)) best = { entryId: e, ms: typed, s1: null, s2: null, entry: null };
  }
  return best;
}

/** 이번 랩을 빼고 낸 섹터 최고: [세션, 개인]. 기록이 없으면 Infinity */
export function bestSectorsFor(r: CommonRaceState, e: EntryId, run: LapRun | null): { session: [number, number, number]; own: [number, number, number] } {
  const session: [number, number, number] = [Infinity, Infinity, Infinity], own: [number, number, number] = [Infinity, Infinity, Infinity];
  for (const x of r.classification) {
    const see = (i: 0 | 1 | 2, v: number | null) => { if (v === null) return; session[i] = Math.min(session[i], v); if (x === e) own[i] = Math.min(own[i], v); };
    for (const l of r.laps[x] ?? []) if (l.valid && (!run || l !== run.entry)) { see(0, l.s1); see(1, l.s2); see(2, l.s3); }
    if (x !== e) { const c = r.driverStates[x]!; see(0, numOf(c.s1)); see(1, numOf(c.s2)); see(2, numOf(c.s3)); }
  }
  return { session, own };
}

const statusOf = (v: number | null, session: number, own: number): SectorStatus => (v === null ? 'none' : v <= session ? 'overall' : v <= own ? 'pb' : 'slower');

/** 이번 랩에서 끝낸 섹터의 색 */
export function sectorStatuses(r: CommonRaceState, e: EntryId, run: LapRun): SectorStatus[] {
  const b = bestSectorsFor(r, e, run);
  return run.secs.map((v, i) => (run.valid ? statusOf(v, b.session[i]!, b.own[i]!) : 'none'));
}

export type SlotBase = Pick<LapTimerSlotVM, 'id' | 'carIndex' | 'column' | 'name' | 'teamColor' | 'teamKey' | 'tyre' | 'position'>;

/** lapTimer.ts의 slotVM과 같은 표기 */
export function lapSlotVM(r: CommonRaceState, e: EntryId, run: LapRun, base: SlotBase, practice: boolean, nameOf: (e: EntryId) => string): LapTimerSlotVM {
  const ref = referenceLap(r);
  const best = bestSectorsFor(r, e, run);
  const status = run.secs.map((v, i) => (run.valid ? statusOf(v, best.session[i]!, best.own[i]!) : 'none'));
  const invalid = !run.valid;
  if (run.phase === 'finished') {
    const self = ref !== null && ref.entryId === e && (ref.entry ? ref.entry === run.entry : ref.ms === run.ms);
    const beats = self || ref === null || run.ms < ref.ms;
    const own = Math.min(...(r.laps[e] ?? []).filter((l) => l !== run.entry && l.valid && l.ms !== null).map((l) => l.ms!), Infinity);
    const delta = run.valid && ref && !beats ? run.ms - ref.ms : null;
    return {
      ...base, phase: 'finished', time: formatLapTime(run.ms, 3), delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0 }, reference: null, invalid,
      sectors: [0, 1, 2].map((i) => ({ label: i === 2 ? 'SECTOR 3' : `S${i + 1}`, status: status[i]!, active: false })),
      record: invalid ? null : beats ? 'session' : run.ms <= own ? 'pb' : null,
    };
  }
  const idx = run.secs[1] !== null ? 2 : run.secs[0] !== null ? 1 : 0;
  const cum = (i: number): number | null => (!ref ? null : i === 0 ? ref.s1 : i === 1 ? (ref.s1 !== null && ref.s2 !== null ? ref.s1 + ref.s2 : null) : ref.ms);
  const sectors = [0, 1, 2].map((i) => ({ label: run.split === i + 1 ? `SECTOR ${i + 1}` : `S${i + 1}`, status: status[i]!, active: i === idx }));
  const reference = (i: number) => { const t = cum(i); return ref && t !== null ? { time: formatLapTime(t, 3), name: nameOf(ref.entryId) } : null; };
  if (run.phase === 'split') {
    const i = run.split! - 1, sec = run.secs[i]!, purple = best.session[i]!;
    const rc = cum(i);
    if (status[i] === 'overall') {
      const text = Number.isFinite(purple) ? formatDelta(sec - purple) : formatLapTime(run.ms, 3);
      return { ...base, phase: 'split', time: text, delta: { text, faster: true, tone: 'overall' }, bigDelta: true, reference: reference(i), invalid, sectors };
    }
    const cumDelta = rc !== null ? run.ms - rc : null;
    const secDelta = practice && Number.isFinite(purple) && !invalid ? sec - purple : null;
    const big = practice ? secDelta !== null : cumDelta !== null && !invalid;
    const delta = practice && big ? secDelta : cumDelta;
    const tone = status[i]!;
    return {
      ...base, phase: 'split', time: big ? formatDelta(delta!) : formatLapTime(run.ms, 3),
      delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0, ...(practice && big && tone !== 'none' ? { tone } : {}) },
      bigDelta: big, reference: reference(i), invalid, sectors,
    };
  }
  return { ...base, phase: 'running', time: formatLapTime(run.ms, 1), delta: null, reference: practice || idx > 0 ? reference(idx) : null, invalid, sectors };
}

export const splitHold = (practice: boolean): number => (practice ? LAP_TIMER.splitHoldMs : LAP_TIMER.qualiSplitHoldMs);
