/**
 * 경기 상태 원본 (RaceStore)과 그것을 바꾸는 기본 동작.
 *
 * 모두 순수 함수다: 입력을 고치지 않고 새 값을 돌려주며, 안 바뀐 부분은 그대로 나눠 쓴다.
 * 그래서 Studio는 시각마다의 누적 상태를 그대로 쌓아 두고(스냅샷) 아무 시점이나 바로 꺼낼 수 있다.
 * 계산 값(간격 차이, 최고 기록, 순위 번호)은 여기 저장하지 않고 derive.ts가 볼 때마다 만든다.
 */
import { isTimed, type FieldKey, type SessionFieldKey } from './fields.ts';
import type { EntryId } from './roster.ts';
import type { Flicks } from './time.ts';
import { cell, isExplicit, numOf, strOf, NONE, type Cell, type Scalar, type ValueSource } from './values.ts';

export type DriverCells = Readonly<Partial<Record<FieldKey, Cell>>>;
export type SessionCells = Readonly<Partial<Record<SessionFieldKey, Cell>>>;

export interface LapEntry {
  readonly lap: number | null;
  readonly ms: number | null;
  readonly s1: number | null;
  readonly s2: number | null;
  readonly s3: number | null;
  readonly valid: boolean;
  readonly s: ValueSource;
  readonly t: Flicks;
}

/** 트랙 위 추월 기록. 피트·리타이어·순위 반환·정정으로 바뀐 순위는 여기 들어오지 않는다 */
export interface OvertakeRecord {
  /** 만든 이벤트 id. 같은 이벤트는 한 번만 들어간다 */
  readonly id: string;
  readonly t: Flicks;
  readonly by: EntryId;
  readonly on: EntryId;
  readonly cause: string;
  /** 순위를 돌려줘서 무효가 된 추월 (통계에서 뺀다) */
  readonly voidedBy?: string;
}

export interface PitStopRecord {
  readonly id: string;
  readonly entryId: EntryId;
  readonly inAt: Flicks | null;
  readonly stopAt: Flicks | null;
  readonly outAt: Flicks | null;
  readonly stationaryMs: number | null;
  readonly laneMs: number | null;
  readonly fromTyre: string | null;
  readonly toTyre: string | null;
  readonly lap: number | null;
}

export type PenaltyKind = 'time' | 'driveThrough' | 'stopGo' | 'grid' | 'reprimand' | 'dsq';
export interface PenaltyRecord {
  readonly id: string;
  readonly entryId: EntryId;
  readonly kind: PenaltyKind;
  readonly seconds: number | null;
  readonly reason: string;
  readonly t: Flicks;
}

export interface ZoneState {
  readonly id: string;
  readonly flag: 'yellow' | 'doubleYellow';
  /** 섹터로 지정했으면 1–3 */
  readonly sector: 1 | 2 | 3 | null;
  /** 마샬 구간 번호(0부터)로 지정했으면 */
  readonly zone: number | null;
  /** 만든 이벤트 */
  readonly eventId: string;
  readonly since: Flicks;
}

/** 사고 표시. 사용자가 위치를 직접 정했을 때만 생긴다 (깃발 구간만으로 사고 지점을 정하지 않는다) */
export interface Incident {
  readonly id: string;
  readonly entryId: EntryId | null;
  /** 트랙 위치 0–100 % */
  readonly pos: number;
  readonly label: string;
  readonly since: Flicks;
}

export interface RaceMessage {
  readonly id: string;
  readonly t: Flicks;
  readonly title: string;
  readonly detail: string;
}

export interface RaceStore {
  readonly session: SessionCells;
  /** 실제 경기 순위 순서. 리타이어한 차도 마지막 자리 그대로 들어 있다 */
  readonly order: readonly EntryId[];
  readonly orderCell: { readonly s: ValueSource; readonly t?: Flicks };
  readonly states: Readonly<Record<EntryId, DriverCells>>;
  readonly laps: Readonly<Record<EntryId, readonly LapEntry[]>>;
  readonly overtakes: readonly OvertakeRecord[];
  readonly pitStops: readonly PitStopRecord[];
  readonly penalties: readonly PenaltyRecord[];
  readonly zones: readonly ZoneState[];
  readonly incidents: readonly Incident[];
  readonly messages: readonly RaceMessage[];
}

export function emptyStore(entries: readonly EntryId[] = []): RaceStore {
  return { session: {}, order: [...entries], orderCell: { s: 'unavailable' }, states: Object.fromEntries(entries.map((e) => [e, {}])), laps: {}, overtakes: [], pitStops: [], penalties: [], zones: [], incidents: [], messages: [] };
}

export const OUT_STATUS: ReadonlySet<Scalar> = new Set(['retired', 'dsq', 'dns', 'nc']);
export const isOut = (c: DriverCells | undefined): boolean => OUT_STATUS.has(c?.status?.v ?? 'active');

/** 한 차의 최고 랩: 직접 넣은 값과 유효한 기록 이력 중 가장 빠른 것 */
export function bestLapOf(cells: DriverCells, laps: readonly LapEntry[] | undefined, last: Cell | undefined): Cell | undefined {
  const given = isExplicit(cells.bestLap) ? numOf(cells.bestLap) : null;
  let best = Infinity;
  for (const l of laps ?? []) if (l.valid && l.ms !== null && l.ms < best) best = l.ms;
  const lv = numOf(last);
  if (lv !== null && lv < best) best = lv;
  if (given !== null && given <= best) return cells.bestLap;
  return Number.isFinite(best) ? cell(best, 'calculated') : cells.bestLap;
}

/**
 * 표시 순위: 달리는 차가 먼저, 빠진 차가 그 아래 (기존 순위표 규칙과 같다).
 * 연습·퀄리에서 순위를 직접 정하지 않았으면 최고 랩 순서로 세운다 (기록이 없는 차는 뒤에 원래 순서로).
 */
export function classify(s: RaceStore): EntryId[] {
  const run: EntryId[] = [], out: EntryId[] = [];
  for (const e of s.order) (isOut(s.states[e]) ? out : run).push(e);
  if (s.orderCell.s === 'unavailable' && isTimed(numOf(s.session.sessionType))) {
    const best = new Map(run.map((e) => [e, numOf(bestLapOf(s.states[e] ?? {}, s.laps[e], s.states[e]?.lastLap)) ?? Infinity]));
    run.sort((a, b) => (best.get(a)! === best.get(b)! ? 0 : best.get(a)! - best.get(b)!));
  }
  return [...run, ...out];
}

export function setCell(s: RaceStore, e: EntryId, k: FieldKey, c: Cell): RaceStore {
  const prev = s.states[e];
  if (!prev) return s; // 로스터에 없는 차
  return { ...s, states: { ...s.states, [e]: { ...prev, [k]: c } } };
}

export function setSessionCell(s: RaceStore, k: SessionFieldKey, c: Cell): RaceStore {
  return { ...s, session: { ...s.session, [k]: c } };
}

/** 겹치거나 빠진 차가 없게 정리한 순서 (order에 없는 차는 뒤에 원래 순서로 붙인다) */
export function completeOrder(order: readonly EntryId[], all: readonly EntryId[]): EntryId[] {
  const known = new Set(all), seen = new Set<EntryId>();
  const out: EntryId[] = [];
  for (const e of [...order, ...all]) if (known.has(e) && !seen.has(e)) { seen.add(e); out.push(e); }
  return out;
}

/** e를 pos(1부터) 자리로. 나머지는 한 칸씩 밀려 중복 순위가 생기지 않는다 */
export function moveTo(order: readonly EntryId[], e: EntryId, pos: number): EntryId[] {
  const rest = order.filter((x) => x !== e);
  if (rest.length === order.length) return [...order];
  rest.splice(Math.max(0, Math.min(rest.length, Math.round(pos) - 1)), 0, e);
  return rest;
}

export type GapBasis = 'gap' | 'interval';

export interface ReorderOptions {
  t?: Flicks;
  s: ValueSource;
  basis: GapBasis;
  /** 순위가 바뀐 직후 간격을 아는 차 (추월당한 차가 추월한 차와 벌어진 시간). 모르면 비워 두고, 그 칸은 '없음'이 된다 */
  gapAfter?: { entryId: EntryId; ms: number } | null;
}

/**
 * 순서를 통째로 바꾼다 (한 번에: 중간에 순위가 겹치는 순간이 없다).
 *
 * 간격 값은 '누구와의 차이인지'가 바뀌면 더는 맞지 않으므로 함께 정리한다:
 * - 새 선두의 격차는 0 (정의)
 * - 선두였다가 밀린 차의 격차는 알 수 없다 → gapAfter가 없으면 '없음'
 * - 기준이 Interval이면, 바꾸기 전 간격을 더해 만든 거리로 새 앞차와의 차이를 다시 계산한다. 음수가 나오면 '없음'
 */
export function reorder(s: RaceStore, next: readonly EntryId[], o: ReorderOptions): RaceStore {
  const before = classify(s);
  const order = completeOrder(next, s.order);
  let out: RaceStore = { ...s, order, orderCell: { s: o.s, ...(o.t === undefined ? {} : { t: o.t }) } };
  const after = classify(out);
  if (before.every((e, i) => e === after[i])) return out;
  const aheadOf = (list: readonly EntryId[]) => new Map(list.map((e, i) => [e, i > 0 ? list[i - 1]! : null]));
  const wasAhead = aheadOf(before), nowAhead = aheadOf(after);
  const states: Record<EntryId, DriverCells> = { ...out.states };
  const put = (e: EntryId, k: FieldKey, c: Cell) => { states[e] = { ...states[e], [k]: c }; };
  const at = o.t;
  // 선두부터 쌓은 거리 (Interval 기준일 때만). 중간에 모르는 간격이 있으면 그 뒤는 모두 모름
  const cum = new Map<EntryId, number | null>();
  if (o.basis === 'interval') {
    let acc: number | null = 0;
    before.forEach((e, i) => {
      if (i > 0) { const iv = numOf(s.states[e]?.interval); acc = acc === null || iv === null || (numOf(s.states[e]?.lapsDown) ?? 0) > 0 ? null : acc + iv; }
      cum.set(e, acc);
    });
  }
  const leader = after[0], was = before[0];
  for (const e of after) {
    const ga = o.gapAfter && o.gapAfter.entryId === e ? o.gapAfter.ms : null;
    if (e === leader) {
      if (e !== was) { put(e, 'gap', cell(0, 'calculated', at)); put(e, 'interval', NONE_AT(at)); put(e, 'lapsDown', cell(0, 'calculated', at)); }
      continue;
    }
    const changed = wasAhead.get(e) !== nowAhead.get(e);
    if (o.basis === 'gap') {
      const ahead = nowAhead.get(e)!;
      const ag = ahead === leader ? 0 : numOf(states[ahead]?.gap);
      if (ga !== null && ag !== null) put(e, 'gap', cell(ag + ga, o.s, at));
      else if (e === was) put(e, 'gap', NONE_AT(at));
      if (changed && isExplicit(s.states[e]?.interval)) put(e, 'interval', ga !== null ? cell(ga, o.s, at) : NONE_AT(at));
    } else if (changed) {
      const a = cum.get(nowAhead.get(e)!), m = cum.get(e);
      const d = a !== null && a !== undefined && m !== null && m !== undefined ? m - a : null;
      put(e, 'interval', ga !== null ? cell(ga, o.s, at) : d !== null && d >= 0 ? cell(d, 'calculated', at) : NONE_AT(at));
      if (e === was || isExplicit(s.states[e]?.gap)) put(e, 'gap', NONE_AT(at));
    }
  }
  out = { ...out, states };
  return out;
}

const NONE_AT = (t: Flicks | undefined): Cell => (t === undefined ? NONE : { v: null, s: 'unavailable', t });

/** 끝낸 랩을 이력에 넣는다. 같은 시각의 같은 기록은 한 번만 */
export function pushLap(s: RaceStore, e: EntryId, lap: LapEntry): RaceStore {
  const list = s.laps[e] ?? [];
  if (list.some((x) => x.t === lap.t && x.ms === lap.ms)) return s;
  return { ...s, laps: { ...s.laps, [e]: [...list, lap] } };
}

/**
 * 편집기·키프레임·외부 데이터가 값 하나를 쓸 때 쓰는 입구. 값에 딸린 변화도 함께 처리한다:
 * 순위 → 전체 순서를 한 번에 / 직전 랩 → 기록 이력에 추가.
 */
export function writeValue(s: RaceStore, e: EntryId, k: FieldKey, v: Scalar | null, src: ValueSource, basis: GapBasis, t?: Flicks): RaceStore {
  if (!s.states[e]) return s;
  if (k === 'position') return typeof v === 'number' ? reorder(s, moveTo(classify(s), e, v), { s: src, basis, ...(t === undefined ? {} : { t }) }) : s;
  let out = setCell(s, e, k, cell(v, src, t));
  if (k === 'lastLap' && typeof v === 'number') {
    const st = s.states[e]!;
    const cur = numOf(st.lap) ?? numOf(s.session.currentLap);
    const secs = [numOf(st.s1), numOf(st.s2), numOf(st.s3)] as const;
    // 섹터 합이 이 랩과 맞을 때만 섹터도 같이 남긴다 (다른 랩의 섹터를 섞지 않는다)
    const same = secs.every((x) => x !== null) && Math.abs(secs[0]! + secs[1]! + secs[2]! - v) <= 2;
    out = pushLap(out, e, { lap: cur !== null && cur > 0 ? cur - 1 : null, ms: v, s1: same ? secs[0] : null, s2: same ? secs[1] : null, s3: same ? secs[2] : null, valid: true, s: src, t: t ?? 0 });
  }
  return out;
}

/** 지금 이 차의 상태 글자 (없으면 주행 중) */
export const statusOf = (c: DriverCells | undefined): string => strOf(c?.status) ?? 'active';
