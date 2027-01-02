/**
 * 원본 상태(RaceStore) + 로스터 → 화면과 편집기가 읽는 공통 Race State.
 *
 * 계산 규칙 (모르면 비워 둔다, 추정하지 않는다):
 * - 간격: 기준(gap 또는 interval) 하나가 원본이고 다른 하나를 계산한다. 같은 랩이고 두 값이 모두 있을 때만
 * - 직전 랩: 섹터 1–3이 모두 있으면 합. 최고 랩: 기록 이력과 직접 넣은 값 중 가장 빠른 것
 * - 현재 랩: 세션 랩 − 뒤진 랩 수. 트랙 위치: 총 주행 거리 ÷ 트랙 길이
 * 직접 넣은 값이 있으면 언제나 그 값이 이긴다.
 */
import { DRIVER_FIELDS, SESSION_FIELDS, type FieldKey, type SessionFieldKey } from './fields.ts';
import type { EntryId, Participant, Team, TeamId } from './roster.ts';
import { bestLapOf, classify, isOut, type DriverCells, type GapBasis, type Incident, type LapEntry, type OvertakeRecord, type PenaltyRecord, type PitStopRecord, type RaceMessage, type RaceStore, type SessionCells, type ZoneState } from './store.ts';
export { bestLapOf } from './store.ts';
import { flicksToMs, type Flicks } from './time.ts';
import { cell, isExplicit, numOf, strOf, type Cell } from './values.ts';

export type ProviderKind = 'live' | 'manual' | 'timeline' | 'replay' | 'external';

export interface CircuitInfo {
  /** 게임 명세의 트랙 번호. 그 밖의 서킷은 1000 이상 */
  trackId: number;
  name: string;
  city: string;
  /** ISO 두 글자 */
  country: string;
  /** m. 모르면 0 */
  length: number;
  sector2: number;
  sector3: number;
}

export interface EventInfo {
  championshipId: string | null;
  championship: string;
  series: string;
  season: string;
  round: string;
  /** 경기 이름 (예: KOREAN GRAND PRIX) */
  event: string;
}

export interface BattleState { entries: readonly EntryId[]; gapMs: number | null; sourceId: string | null }

export interface CommonRaceState {
  readonly schema: 1;
  readonly provider: ProviderKind;
  /** 제공자 시계 (flicks): 실시간 = 게임 시각, 수동 = 경기 시계, 타임라인 = 재생 위치 */
  readonly now: Flicks;
  readonly championship: EventInfo;
  readonly circuit: CircuitInfo | null;
  readonly participants: Readonly<Record<EntryId, Participant>>;
  readonly teams: Readonly<Record<TeamId, Team>>;
  readonly session: SessionCells;
  /** 순위 순서 (리타이어는 맨 아래) */
  readonly classification: readonly EntryId[];
  readonly driverStates: Readonly<Record<EntryId, DriverCells>>;
  readonly laps: Readonly<Record<EntryId, readonly LapEntry[]>>;
  readonly pitStops: readonly PitStopRecord[];
  readonly penalties: readonly PenaltyRecord[];
  readonly overtakes: readonly OvertakeRecord[];
  readonly raceControl: readonly RaceMessage[];
  readonly marshalZones: readonly ZoneState[];
  readonly incidents: readonly Incident[];
  readonly focusedDriver: EntryId | null;
  readonly battleState: BattleState | null;
  /** 지금 화면에 나가는 그래픽 (그래픽 id → 표시 여부) */
  readonly graphicVisibility: Readonly<Record<string, boolean>>;
}

export interface RaceContext {
  provider: ProviderKind;
  event: EventInfo;
  circuit: CircuitInfo | null;
  participants: readonly Participant[];
  teams: readonly Team[];
  basis: GapBasis;
  /** 두 시각 사이에 흐른 경기 시간 (ms). 없으면 공급자 시계 그대로. Studio에서 Scene 재생 속도가 다르면 타임라인 시간과 다르다 */
  elapsed?: (from: Flicks, to: Flicks) => number;
}

const CLOCK_DRIVER = DRIVER_FIELDS.filter((f) => f.clock).map((f) => [f.key, f.clock!] as const);
const CLOCK_SESSION = SESSION_FIELDS.filter((f) => f.clock).map((f) => [f.key, f.clock!] as const);

/** 시계 항목: 값을 쓴 시각부터 흐른 만큼 더하거나 뺀다. 단위는 랩 시간 = ms, 세션 시계 = 초 */
function run(c: Cell | undefined, dir: 1 | -1, now: Flicks, ms: boolean, frozen: boolean, elapsed: (a: Flicks, b: Flicks) => number): Cell | undefined {
  const v = numOf(c);
  if (v === null || frozen || c!.t === undefined || now <= c!.t) return c;
  const d = elapsed(c!.t, now) / (ms ? 1 : 1000);
  return { v: Math.max(0, v + dir * d), s: 'calculated', t: c!.t };
}

/** 두 차의 간격을 같은 랩 기준으로 비교할 수 있는지 */
function sameLap(a: DriverCells, b: DriverCells): boolean {
  return (numOf(a.lapsDown) ?? 0) === (numOf(b.lapsDown) ?? 0);
}

/** hold = 시계를 멈춰 둔 칸인지 (키프레임 Hold) */
export type FrozenCheck = (e: EntryId | null, k: FieldKey | SessionFieldKey) => boolean;

export function deriveState(s: RaceStore, ctx: RaceContext, now: Flicks, frozen: FrozenCheck = () => false): CommonRaceState {
  const classification = classify(s);
  const elapsed = ctx.elapsed ?? ((a: Flicks, b: Flicks) => flicksToMs(b - a));
  const session: Partial<Record<SessionFieldKey, Cell>> = { ...s.session };
  for (const [k, dir] of CLOCK_SESSION) { const c = run(session[k], dir, now, false, frozen(null, k), elapsed); if (c) session[k] = c; }
  const raceLap = numOf(session.currentLap);
  const L = ctx.circuit?.length ?? 0;
  // 추월 횟수 = 직접 넣은 값 + 그 값을 넣은 뒤의 추월 기록 (기록은 이벤트 id로 한 번씩만 들어 있다)
  const count = (e: EntryId, side: 'by' | 'on', c: Cell | undefined): Cell | undefined => {
    const from = numOf(c) === null ? -Infinity : c!.t ?? -Infinity;
    let n = 0;
    for (const o of s.overtakes) if (o[side] === e && !o.voidedBy && o.t > from) n++;
    return n ? cell((numOf(c) ?? 0) + n, 'calculated') : c;
  };

  const driverStates: Record<EntryId, DriverCells> = {};
  const work: Partial<Record<FieldKey, Cell>>[] = classification.map((e, i) => {
    const c: Partial<Record<FieldKey, Cell>> = { ...s.states[e] };
    c.position = { v: i + 1, s: s.orderCell.s === 'unavailable' ? 'calculated' : s.orderCell.s };
    for (const [k, dir] of CLOCK_DRIVER) { const r = run(c[k], dir, now, true, frozen(e, k), elapsed); if (r) c[k] = r; }
    // 직전 랩: 섹터 세 개가 모두 있고, 직접 넣은 직전 랩보다 나중에 들어왔으면 합
    const secs = [c.s1, c.s2, c.s3].map(numOf);
    if (secs.every((x) => x !== null)) {
      const t = Math.max(...[c.s1, c.s2, c.s3].map((x) => x!.t ?? -1));
      if (!isExplicit(c.lastLap) || t > (c.lastLap!.t ?? -1)) c.lastLap = cell(secs[0]! + secs[1]! + secs[2]!, 'calculated', t < 0 ? undefined : t);
    }
    const best = bestLapOf(c, s.laps[e], c.lastLap);
    if (best) c.bestLap = best;
    if (numOf(c.lap) === null && raceLap !== null && !isOut(c)) c.lap = cell(Math.max(0, raceLap - (numOf(c.lapsDown) ?? 0)), 'calculated');
    if (numOf(c.trackPos) === null && L > 0 && numOf(c.distance) !== null) c.trackPos = cell(((numOf(c.distance)! % L) / L) * 100, c.distance!.s === 'interpolated' ? 'interpolated' : 'calculated');
    const mk = count(e, 'by', c.overtakesMade), lk = count(e, 'on', c.overtakesLost);
    if (mk) c.overtakesMade = mk;
    if (lk) c.overtakesLost = lk;
    return c;
  });

  // 간격: 기준이 아닌 쪽만 계산한다. 직접 넣은 값은 건드리지 않는다
  const lerped = (...c: (Cell | undefined)[]) => (c.some((x) => x?.s === 'interpolated') ? 'interpolated' as const : 'calculated' as const);
  work.forEach((c, i) => {
    if (i === 0) { if (!isExplicit(c.gap)) c.gap = cell(0, 'calculated'); return; }
    if (isOut(c)) return;
    const p = work[i - 1]!;
    if (ctx.basis === 'gap') {
      if (isExplicit(c.interval)) return;
      const g = numOf(c.gap), pg = i === 1 ? 0 : numOf(p.gap);
      const ok = g !== null && pg !== null && g >= pg && sameLap(c, p) && !isOut(p);
      if (ok) c.interval = cell(g - pg, lerped(c.gap, p.gap)); else delete c.interval;
    } else {
      if (isExplicit(c.gap)) return;
      const iv = numOf(c.interval), pg = i === 1 ? 0 : numOf(p.gap);
      const ok = iv !== null && pg !== null && (numOf(c.lapsDown) ?? 0) === 0 && (numOf(p.lapsDown) ?? 0) === 0;
      if (ok) c.gap = cell(pg + iv, lerped(c.interval, p.gap)); else delete c.gap;
    }
  });
  classification.forEach((e, i) => { driverStates[e] = work[i]!; });

  return {
    schema: 1, provider: ctx.provider, now, championship: ctx.event, circuit: ctx.circuit,
    participants: Object.fromEntries(ctx.participants.map((p) => [p.entryId, p])),
    teams: Object.fromEntries(ctx.teams.map((t) => [t.id, t])),
    session, classification, driverStates, laps: s.laps, pitStops: s.pitStops, penalties: s.penalties, overtakes: s.overtakes,
    raceControl: s.messages, marshalZones: s.zones, incidents: s.incidents,
    focusedDriver: (() => { const f = strOf(session.focus); return f && s.states[f] ? f : null; })(),
    battleState: null, graphicVisibility: {},
  };
}

// ───────── 묶음으로 읽기 ─────────

type Val<T> = { value: T | null; source: Cell['s'] };
const V = <T>(c: Cell | undefined): Val<T> => ({ value: (c?.v ?? null) as T | null, source: c?.s ?? 'unavailable' });

export function lapTimesOf(r: CommonRaceState, e: EntryId) {
  const c = r.driverStates[e] ?? {};
  return { current: V<number>(c.lapTime), last: V<number>(c.lastLap), best: V<number>(c.bestLap), history: r.laps[e] ?? [] };
}
export function sectorTimesOf(r: CommonRaceState, e: EntryId) {
  const c = r.driverStates[e] ?? {};
  return [V<number>(c.s1), V<number>(c.s2), V<number>(c.s3)] as const;
}
export function tyreStateOf(r: CommonRaceState, e: EntryId) {
  const c = r.driverStates[e] ?? {};
  return { compound: V<string>(c.tyre), age: V<number>(c.tyreAge), start: V<string>(c.startTyre), stops: V<number>(c.pitStops) };
}
export function trackPositionOf(r: CommonRaceState, e: EntryId): Val<number> { return V<number>(r.driverStates[e]?.trackPos); }
export function telemetryOf(r: CommonRaceState, e: EntryId) {
  const c = r.driverStates[e] ?? {};
  return { speed: V<number>(c.speed), gear: V<number>(c.gear), rpm: V<number>(c.rpm), ers: V<number>(c.ers), throttle: V<number>(c.throttle), brake: V<number>(c.brake), aero: V<number>(c.aero), overtakeMode: V<number>(c.overtakeMode), ersMode: V<number>(c.ersMode) };
}

/** 세션 최고 기록: 기록이 있는 차들 가운데 가장 빠른 랩·섹터 (없으면 null) */
export function sessionBest(r: CommonRaceState): { lap: { entryId: EntryId; ms: number } | null; sectors: [number | null, number | null, number | null] } {
  let lap: { entryId: EntryId; ms: number } | null = null;
  const sectors: [number | null, number | null, number | null] = [null, null, null];
  const low = (i: 0 | 1 | 2, v: number | null) => { if (v !== null && (sectors[i] === null || v < sectors[i]!)) sectors[i] = v; };
  for (const e of r.classification) {
    const c = r.driverStates[e]!;
    const b = numOf(c.bestLap);
    if (b !== null && (!lap || b < lap.ms)) lap = { entryId: e, ms: b };
    low(0, numOf(c.s1)); low(1, numOf(c.s2)); low(2, numOf(c.s3));
    for (const l of r.laps[e] ?? []) { low(0, l.s1); low(1, l.s2); low(2, l.s3); }
  }
  return { lap, sectors };
}

/** 그리드에서 얻거나 잃은 자리. 실제 추월 횟수(overtakesMade)와는 다른 값이다 */
export function placesGained(r: CommonRaceState, e: EntryId): number | null {
  const c = r.driverStates[e];
  const g = numOf(c?.grid), p = numOf(c?.position);
  return g === null || p === null ? null : g - p;
}
