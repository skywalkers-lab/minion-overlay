/**
 * 레이스 이벤트 명세와 처리 (docs/studio/RACE_EVENTS.md).
 *
 * 사건 하나를 등록하면 순위·통계·깃발·벌점처럼 딸린 데이터가 함께 바뀐다. 무엇을 바꿀지는 effects 스위치로 하나씩 정한다.
 * 처리 함수는 순수하다: 같은 상태에 같은 이벤트를 넣으면 늘 같은 결과이고, 기록은 이벤트 id로 한 번만 들어간다.
 * 그래서 타임라인을 앞뒤로 옮기거나 리플레이해도 통계가 두 번 세어지지 않는다.
 */
import type { FieldKey, SessionFieldKey } from './fields.ts';
import type { EntryId } from './roster.ts';
import { classify, isOut, moveTo, pushLap, reorder, setCell, setSessionCell, type GapBasis, type PenaltyKind, type RaceStore } from './store.ts';
import { flicksToMs, type Flicks } from './time.ts';
import { cell, numOf, strOf, type Scalar, type ValueSource } from './values.ts';

export type RaceEventType =
  | 'overtake' | 'positionChange' | 'positionReturned'
  | 'pitEntry' | 'pitStop' | 'pitExit' | 'tyreChange'
  | 'retirement' | 'fastestLap' | 'trackLimits' | 'investigation' | 'warning' | 'penalty'
  | 'yellowFlag' | 'doubleYellowFlag' | 'greenFlag' | 'safetyCar' | 'virtualSafetyCar' | 'redFlag' | 'sessionRestart'
  | 'drsEnabled' | 'drsDisabled' | 'lapChange' | 'driverFocus' | 'raceFinish' | 'custom';

export type EffectKey =
  | 'classification' | 'stats' | 'animation' | 'endBattle' | 'voidOvertake'
  | 'countStop' | 'tyre' | 'moveToBack' | 'penaltyTotal' | 'clearInvestigation' | 'countWarning'
  | 'recordLap' | 'mapHighlight' | 'driverLaps' | 'tyreAge' | 'finishAll' | 'chequered' | 'clearFlags';

export interface EventData {
  /** 바뀐 뒤 순위 (Position Change) */
  position?: number;
  /** 순위가 바뀐 직후 두 차의 간격 (ms) */
  gapAfterMs?: number;
  tyre?: string;
  tyreAge?: number;
  stationaryMs?: number;
  laneMs?: number;
  lapMs?: number;
  lap?: number;
  reason?: string;
  seconds?: number;
  penaltyKind?: PenaltyKind;
  sectors?: (1 | 2 | 3)[];
  /** 마샬 구간 번호 (0부터) */
  zones?: number[];
  /** 사고 위치. 사용자가 직접 정했을 때만 (트랙 위치 %) */
  incidentPos?: number;
  incidentLabel?: string;
  /** SC·VSC: 나옴 / 들어가는 중 / 끝 */
  phase?: 'deployed' | 'ending' | 'end';
  title?: string;
  detail?: string;
  /** Custom Event가 쓰는 값들 */
  writes?: { entryId: EntryId | null; field: string; v: Scalar | null }[];
}

export interface EventSource { kind: 'manual' | 'auto' | 'imported' | 'live'; ref?: string }

export interface RaceEvent {
  id: string;
  type: RaceEventType;
  t: Flicks;
  /** 이어지는 사건(깃발·조사)의 끝. null = 순간이거나 다른 이벤트가 끝낼 때까지 */
  end: Flicks | null;
  /** 같은 시각·같은 종류일 때의 처리 순서 (작은 것 먼저) */
  seq: number;
  /** 관련 드라이버 (추월한 차, 피트에 들어간 차, 벌점 받은 차 …) */
  primary: EntryId | null;
  /** 대상 차량 (추월당한 차, 순위를 돌려받은 차 …) */
  secondary: EntryId | null;
  cause: string;
  /** 빠진 키는 명세의 기본값 */
  effects: Partial<Record<EffectKey, boolean>>;
  data: EventData;
  source: EventSource;
  note: string;
}

// ───────── 명세 ─────────

export interface EffectSpec { key: EffectKey; ko: string; en: string; def: boolean }
export interface DataSpec {
  key: keyof EventData;
  ko: string;
  en: string;
  kind: 'gap' | 'lapTime' | 'int' | 'num' | 'text' | 'enum' | 'tyre' | 'sectors' | 'zones' | 'trackPos';
  required?: boolean;
  min?: number;
  max?: number;
  unit?: string;
  options?: { v: string; ko: string; en: string }[];
  def?: Scalar;
}
type Need = 'required' | 'optional' | 'none';
export interface EventSpec {
  type: RaceEventType;
  ko: string;
  en: string;
  group: 'position' | 'pit' | 'stewards' | 'flag' | 'session' | 'other';
  primary: Need;
  secondary: Need;
  primaryKo?: string;
  primaryEn?: string;
  secondaryKo?: string;
  secondaryEn?: string;
  /** 끝 시각을 둘 수 있는 사건 */
  lasting?: boolean;
  /** 같은 시각에 겹쳤을 때 처리 순서. 작은 것 먼저 */
  rank: number;
  effects: EffectSpec[];
  data: DataSpec[];
}

const E = (key: EffectKey, ko: string, en: string, def = true): EffectSpec => ({ key, ko, en, def });
const F = (key: keyof EventData, ko: string, en: string, kind: DataSpec['kind'], rest: Partial<DataSpec> = {}): DataSpec => ({ key, ko, en, kind, ...rest });
const REASON = F('reason', '사유', 'Reason', 'text');
const GAP_AFTER = F('gapAfterMs', '직후 간격', 'Gap after', 'gap', { min: 0 });
const ZONES = [F('sectors', '섹터', 'Sectors', 'sectors'), F('zones', '마샬 구간', 'Marshal zones', 'zones'), F('incidentPos', '사고 위치', 'Incident position', 'trackPos', { min: 0, max: 100, unit: '%' }), F('incidentLabel', '사고 표시 글자', 'Incident label', 'text')];
const PHASES = [{ v: 'deployed', ko: '나옴', en: 'Deployed' }, { v: 'ending', ko: '들어가는 중', en: 'Ending' }, { v: 'end', ko: '끝', en: 'End' }];

export const EVENT_SPECS: readonly EventSpec[] = [
  { type: 'overtake', ko: '추월', en: 'Overtake', group: 'position', primary: 'required', secondary: 'required', primaryKo: '추월한 차', primaryEn: 'Overtaking', secondaryKo: '추월당한 차', secondaryEn: 'Overtaken', rank: 60,
    effects: [E('classification', '순위표 바꾸기', 'Update classification'), E('stats', '추월 횟수 세기', 'Count in statistics'), E('animation', '순위 이동 애니메이션', 'Animate position change'), E('endBattle', '두 차의 배틀 그래픽 끝내기', 'End battle graphics')], data: [GAP_AFTER] },
  { type: 'positionChange', ko: '순위 변경', en: 'Position Change', group: 'position', primary: 'required', secondary: 'none', rank: 62,
    effects: [E('animation', '순위 이동 애니메이션', 'Animate position change')], data: [F('position', '바뀐 순위', 'New position', 'int', { required: true, min: 1, max: 99 }), REASON] },
  { type: 'positionReturned', ko: '순위 반환', en: 'Position Returned', group: 'position', primary: 'required', secondary: 'required', primaryKo: '돌려준 차', primaryEn: 'Gave back', secondaryKo: '돌려받은 차', secondaryEn: 'Got back', rank: 61,
    effects: [E('voidOvertake', '앞선 추월을 통계에서 빼기', 'Void the earlier overtake', false), E('animation', '순위 이동 애니메이션', 'Animate position change')], data: [GAP_AFTER, REASON] },
  { type: 'pitEntry', ko: '피트 진입', en: 'Pit Entry', group: 'pit', primary: 'required', secondary: 'none', rank: 40, effects: [], data: [] },
  { type: 'pitStop', ko: '피트 정차', en: 'Pit Stop', group: 'pit', primary: 'required', secondary: 'none', rank: 41,
    effects: [E('countStop', '피트스톱 횟수 세기', 'Count pit stop'), E('tyre', '타이어 바꾸기', 'Change tyres')],
    data: [F('stationaryMs', '정차 시간', 'Stationary time', 'lapTime', { min: 0 }), F('tyre', '새 타이어', 'New tyre', 'tyre'), F('tyreAge', '새 타이어 사용 랩', 'New tyre age', 'int', { min: 0, max: 200 })] },
  { type: 'pitExit', ko: '피트 출구', en: 'Pit Exit', group: 'pit', primary: 'required', secondary: 'none', rank: 43, effects: [], data: [F('laneMs', '피트레인 시간', 'Pit lane time', 'lapTime', { min: 0 })] },
  { type: 'tyreChange', ko: '타이어 교체', en: 'Tyre Change', group: 'pit', primary: 'required', secondary: 'none', rank: 42, effects: [], data: [F('tyre', '새 타이어', 'New tyre', 'tyre', { required: true }), F('tyreAge', '사용 랩', 'Tyre age', 'int', { min: 0, max: 200, def: 0 })] },
  { type: 'retirement', ko: '리타이어', en: 'Retirement', group: 'session', primary: 'required', secondary: 'none', rank: 50, effects: [], data: [REASON] },
  { type: 'fastestLap', ko: '패스티스트 랩', en: 'Fastest Lap', group: 'session', primary: 'required', secondary: 'none', rank: 70, effects: [E('recordLap', '그 차의 직전·최고 랩에 기록', 'Write to last/best lap')], data: [F('lapMs', '랩타임', 'Lap time', 'lapTime', { min: 1 })] },
  { type: 'trackLimits', ko: '트랙 리미트', en: 'Track Limits', group: 'stewards', primary: 'required', secondary: 'none', rank: 71, effects: [E('countWarning', '경고 횟수 세기', 'Count as warning', false)], data: [REASON] },
  { type: 'investigation', ko: '조사', en: 'Investigation', group: 'stewards', primary: 'required', secondary: 'optional', primaryKo: '조사 대상', primaryEn: 'Under investigation', secondaryKo: '함께 얽힌 차', secondaryEn: 'Also involved', lasting: true, rank: 73, effects: [], data: [REASON] },
  { type: 'warning', ko: '경고', en: 'Warning', group: 'stewards', primary: 'required', secondary: 'none', rank: 72, effects: [E('countWarning', '경고 횟수 세기', 'Count warning'), E('clearInvestigation', '조사 표시 끝내기', 'Clear investigation')], data: [REASON] },
  { type: 'penalty', ko: '페널티', en: 'Penalty', group: 'stewards', primary: 'required', secondary: 'none', rank: 74,
    effects: [E('penaltyTotal', '벌점 더하기', 'Add to penalty total'), E('clearInvestigation', '조사 표시 끝내기', 'Clear investigation')],
    data: [F('penaltyKind', '종류', 'Kind', 'enum', { def: 'time', options: [{ v: 'time', ko: '시간', en: 'Time' }, { v: 'driveThrough', ko: '드라이브스루', en: 'Drive-through' }, { v: 'stopGo', ko: '스톱앤고', en: 'Stop & go' }, { v: 'grid', ko: '그리드', en: 'Grid' }, { v: 'reprimand', ko: '견책', en: 'Reprimand' }, { v: 'dsq', ko: '실격', en: 'Disqualified' }] }),
      F('seconds', '초', 'Seconds', 'num', { min: 0, max: 999, unit: 's' }), REASON] },
  { type: 'yellowFlag', ko: '옐로 플래그', en: 'Yellow Flag', group: 'flag', primary: 'optional', secondary: 'none', primaryKo: '관련 차량', primaryEn: 'Car involved', lasting: true, rank: 24, effects: [E('mapHighlight', '트랙맵에 구간 표시', 'Highlight on track map')], data: ZONES },
  { type: 'doubleYellowFlag', ko: '더블 옐로 플래그', en: 'Double Yellow Flag', group: 'flag', primary: 'optional', secondary: 'none', primaryKo: '관련 차량', primaryEn: 'Car involved', lasting: true, rank: 25, effects: [E('mapHighlight', '트랙맵에 구간 표시', 'Highlight on track map')], data: ZONES },
  { type: 'greenFlag', ko: '그린 플래그', en: 'Green Flag', group: 'flag', primary: 'none', secondary: 'none', rank: 23, effects: [], data: [F('sectors', '섹터 (비우면 전체)', 'Sectors (empty = all)', 'sectors'), F('zones', '마샬 구간 (비우면 전체)', 'Marshal zones (empty = all)', 'zones')] },
  { type: 'safetyCar', ko: '세이프티카', en: 'Safety Car', group: 'flag', primary: 'none', secondary: 'none', lasting: true, rank: 21, effects: [], data: [F('phase', '단계', 'Phase', 'enum', { def: 'deployed', options: PHASES })] },
  { type: 'virtualSafetyCar', ko: '버추얼 세이프티카', en: 'Virtual Safety Car', group: 'flag', primary: 'none', secondary: 'none', lasting: true, rank: 22, effects: [], data: [F('phase', '단계', 'Phase', 'enum', { def: 'deployed', options: PHASES })] },
  { type: 'redFlag', ko: '레드 플래그', en: 'Red Flag', group: 'flag', primary: 'none', secondary: 'none', lasting: true, rank: 20, effects: [], data: [REASON] },
  { type: 'sessionRestart', ko: '세션 재개', en: 'Session Restart', group: 'session', primary: 'none', secondary: 'none', rank: 10, effects: [E('clearFlags', '깃발·세이프티카 모두 끝내기', 'Clear flags and safety car')], data: [] },
  { type: 'drsEnabled', ko: 'DRS 허용', en: 'DRS Enabled', group: 'session', primary: 'none', secondary: 'none', rank: 26, effects: [], data: [] },
  { type: 'drsDisabled', ko: 'DRS 금지', en: 'DRS Disabled', group: 'session', primary: 'none', secondary: 'none', rank: 27, effects: [], data: [] },
  { type: 'lapChange', ko: '랩 변경', en: 'Lap Change', group: 'session', primary: 'none', secondary: 'none', rank: 30,
    effects: [E('driverLaps', '드라이버 랩도 같이 올리기', 'Advance driver laps'), E('tyreAge', '타이어 사용 랩도 같이 올리기', 'Advance tyre age')], data: [F('lap', '랩', 'Lap', 'int', { required: true, min: 0, max: 999 })] },
  { type: 'driverFocus', ko: '드라이버 선택', en: 'Driver Focus', group: 'other', primary: 'required', secondary: 'none', rank: 90, effects: [], data: [] },
  { type: 'raceFinish', ko: '레이스 종료', en: 'Race Finish', group: 'session', primary: 'optional', secondary: 'none', primaryKo: '결승선을 통과한 차 (비우면 전체)', primaryEn: 'Car crossing the line (empty = all)', rank: 80, effects: [E('chequered', '체커기', 'Chequered flag')], data: [] },
  { type: 'custom', ko: '사용자 이벤트', en: 'Custom Event', group: 'other', primary: 'optional', secondary: 'optional', rank: 95, lasting: true, effects: [], data: [F('title', '제목', 'Title', 'text'), F('detail', '내용', 'Detail', 'text')] },
];

const SPEC = new Map(EVENT_SPECS.map((s) => [s.type, s]));
export const eventSpec = (t: RaceEventType): EventSpec => SPEC.get(t)!;
export const isEventType = (v: unknown): v is RaceEventType => typeof v === 'string' && SPEC.has(v as RaceEventType);

/** effects에서 켜져 있는지 (안 정했으면 명세 기본값) */
export function effectOn(ev: Pick<RaceEvent, 'type' | 'effects'>, k: EffectKey): boolean {
  return ev.effects[k] ?? eventSpec(ev.type).effects.find((x) => x.key === k)?.def ?? false;
}

export function newEvent(id: string, type: RaceEventType, t: Flicks, p: Partial<RaceEvent> = {}): RaceEvent {
  const data: EventData = {};
  for (const d of eventSpec(type).data) if (d.def !== undefined) (data as Record<string, unknown>)[d.key] = d.def;
  return { id, type, t, end: null, seq: 0, primary: null, secondary: null, cause: '', effects: {}, source: { kind: 'manual' }, note: '', ...p, data: { ...data, ...p.data } };
}

/** 저장하기 전 검사: 무엇이 빠졌는지 (빈 배열 = 문제없음) */
export function checkEvent(ev: RaceEvent, entries: ReadonlySet<EntryId>): string[] {
  const sp = eventSpec(ev.type);
  const out: string[] = [];
  const who = (need: Need, id: EntryId | null, label: string) => {
    if (need === 'required' && !id) out.push(`${label}을(를) 골라 주세요`);
    if (id && !entries.has(id)) out.push(`${label}이(가) 로스터에 없습니다`);
  };
  who(sp.primary, ev.primary, sp.primaryKo ?? '드라이버');
  who(sp.secondary, ev.secondary, sp.secondaryKo ?? '대상 차량');
  if (ev.primary && ev.primary === ev.secondary) out.push('같은 차를 두 번 골랐습니다');
  for (const d of sp.data) if (d.required && (ev.data[d.key] === undefined || ev.data[d.key] === null || ev.data[d.key] === '')) out.push(`${d.ko}을(를) 넣어 주세요`);
  if (ev.end !== null && ev.end <= ev.t) out.push('끝 시각이 시작보다 뒤여야 합니다');
  return out;
}

/**
 * 처리 순서: 시각 → (끝나는 사건 먼저) → 종류별 rank → seq → id.
 * 같은 시각의 키프레임은 이벤트 뒤에 온다 (직접 정한 값이 이긴다, Studio compile.ts).
 */
export function compareEventOps(a: { t: Flicks; ending: boolean; ev: RaceEvent }, b: { t: Flicks; ending: boolean; ev: RaceEvent }): number {
  return a.t - b.t || Number(b.ending) - Number(a.ending) || eventSpec(a.ev.type).rank - eventSpec(b.ev.type).rank || a.ev.seq - b.ev.seq || (a.ev.id < b.ev.id ? -1 : a.ev.id > b.ev.id ? 1 : 0);
}

export interface ApplyOptions {
  basis: GapBasis;
  /** 잠긴 칸(키프레임 Hold)은 이벤트가 바꾸지 않는다 */
  locked?: (e: EntryId | null, k: FieldKey | SessionFieldKey) => boolean;
  /** 이벤트 값의 출처 표시 */
  source?: ValueSource;
}

/** 이벤트 시작을 상태에 반영한다 */
export function applyEvent(s0: RaceStore, ev: RaceEvent, o: ApplyOptions): RaceStore {
  const src: ValueSource = o.source ?? (ev.source.kind === 'imported' ? 'imported' : ev.source.kind === 'live' ? 'live' : 'manual');
  const t = ev.t, d = ev.data;
  const on = (k: EffectKey) => effectOn(ev, k);
  let s = s0;
  const put = (e: EntryId | null, k: FieldKey, v: Scalar | null, as: ValueSource = src) => { if (e && !o.locked?.(e, k)) s = setCell(s, e, k, cell(v, as, t)); };
  const ses = (k: SessionFieldKey, v: Scalar | null) => { if (!o.locked?.(null, k)) s = setSessionCell(s, k, cell(v, src, t)); };
  const add = (e: EntryId, k: FieldKey, n: number) => put(e, k, (numOf(s.states[e]?.[k]) ?? 0) + n);
  const A = ev.primary && s.states[ev.primary] ? ev.primary : null;
  const B = ev.secondary && s.states[ev.secondary] ? ev.secondary : null;
  const order = (next: EntryId[], gapAfter: { entryId: EntryId; ms: number } | null = null) => { if (!o.locked?.(null, 'position')) s = reorder(s, next, { t, s: src, basis: o.basis, gapAfter }); };

  switch (ev.type) {
    case 'overtake': {
      if (!A || !B) return s;
      if (on('classification')) {
        const cls = classify(s);
        // 이미 앞에 있으면 순서를 건드리지 않는다 (같은 이벤트를 여러 번 넣어도 결과가 같다)
        if (cls.indexOf(A) > cls.indexOf(B)) order(moveTo(cls, A, cls.indexOf(B) + 1), d.gapAfterMs === undefined ? null : { entryId: B, ms: d.gapAfterMs });
      }
      if (on('stats') && !s.overtakes.some((x) => x.id === ev.id)) s = { ...s, overtakes: [...s.overtakes, { id: ev.id, t, by: A, on: B, cause: ev.cause }] };
      return s;
    }
    case 'positionChange': {
      if (A && typeof d.position === 'number') order(moveTo(classify(s), A, d.position));
      return s;
    }
    case 'positionReturned': {
      if (!A || !B) return s;
      const cls = classify(s);
      if (cls.indexOf(A) < cls.indexOf(B)) order(moveTo(cls, A, cls.indexOf(B) + 1), d.gapAfterMs === undefined ? null : { entryId: A, ms: d.gapAfterMs });
      if (on('voidOvertake')) {
        // 가장 최근의 'A가 B를 추월' 하나만 무효로
        let i = -1;
        s.overtakes.forEach((x, k) => { if (x.by === A && x.on === B && !x.voidedBy) i = k; });
        if (i >= 0) s = { ...s, overtakes: s.overtakes.map((x, k) => (k === i ? { ...x, voidedBy: ev.id } : x)) };
      }
      return s;
    }
    case 'pitEntry': {
      if (!A) return s;
      put(A, 'pitStatus', 'lane');
      if (!openStop(s, A)) s = { ...s, pitStops: [...s.pitStops, { id: ev.id, entryId: A, inAt: t, stopAt: null, outAt: null, stationaryMs: null, laneMs: null, fromTyre: strOf(s.states[A]?.tyre), toTyre: null, lap: lapOf(s, A) }] };
      return s;
    }
    case 'pitStop': {
      if (!A) return s;
      const from = strOf(s.states[A]?.tyre);
      put(A, 'pitStatus', 'box');
      if (on('countStop')) add(A, 'pitStops', 1);
      const fresh = on('tyre') && !!d.tyre;
      if (fresh) { put(A, 'tyre', d.tyre!); put(A, 'tyreAge', d.tyreAge ?? 0); }
      const open = openStop(s, A);
      const patch = { stopAt: t, stationaryMs: d.stationaryMs ?? null, toTyre: fresh ? d.tyre! : null };
      s = open ? { ...s, pitStops: s.pitStops.map((p) => (p === open ? { ...p, ...patch } : p)) }
        : { ...s, pitStops: [...s.pitStops, { id: ev.id, entryId: A, inAt: null, outAt: null, laneMs: null, fromTyre: from, lap: lapOf(s, A), ...patch }] };
      return s;
    }
    case 'pitExit': {
      if (!A) return s;
      put(A, 'pitStatus', 'track');
      const open = openStop(s, A);
      if (open) s = { ...s, pitStops: s.pitStops.map((p) => (p === open ? { ...p, outAt: t, laneMs: d.laneMs ?? (p.inAt !== null ? Math.round(flicksToMs(t - p.inAt)) : null) } : p)) };
      return s;
    }
    case 'tyreChange': {
      if (A && d.tyre) { put(A, 'tyre', d.tyre); put(A, 'tyreAge', d.tyreAge ?? 0); }
      return s;
    }
    case 'retirement': {
      // 순서는 그대로 두고 상태만 바꾼다: 표시 순위(classify)가 빠진 차를 맨 아래로 내린다. 추월로 세지 않는다
      if (A) { put(A, 'status', 'retired'); if (strOf(s.states[A]?.pitStatus) !== null) put(A, 'pitStatus', 'track'); }
      return s;
    }
    case 'fastestLap': {
      if (!A) return s;
      ses('fastestLapEntry', A);
      if (d.lapMs !== undefined) {
        ses('fastestLapMs', d.lapMs);
        if (on('recordLap')) { put(A, 'lastLap', d.lapMs); put(A, 'bestLap', d.lapMs); s = pushLap(s, A, { lap: lapOf(s, A), ms: d.lapMs, s1: null, s2: null, s3: null, valid: true, s: src, t }); }
      }
      return s;
    }
    case 'trackLimits': if (A && on('countWarning')) add(A, 'warnings', 1); return s;
    case 'investigation': put(A, 'investigation', 'investigating'); put(B, 'investigation', 'investigating'); return s;
    case 'warning': {
      if (!A) return s;
      if (on('countWarning')) add(A, 'warnings', 1);
      if (on('clearInvestigation') && strOf(s.states[A]?.investigation) === 'investigating') put(A, 'investigation', 'none');
      return s;
    }
    case 'penalty': {
      if (!A) return s;
      const kind = d.penaltyKind ?? 'time';
      if (on('penaltyTotal')) {
        if (kind === 'time' && d.seconds) add(A, 'penalty', d.seconds);
        if (kind === 'driveThrough') add(A, 'driveThrough', 1);
        if (kind === 'stopGo') add(A, 'stopGo', 1);
        if (kind === 'dsq') put(A, 'status', 'dsq');
      }
      if (on('clearInvestigation') && strOf(s.states[A]?.investigation) === 'investigating') put(A, 'investigation', 'none');
      if (!s.penalties.some((p) => p.id === ev.id)) s = { ...s, penalties: [...s.penalties, { id: ev.id, entryId: A, kind, seconds: d.seconds ?? null, reason: d.reason ?? '', t }] };
      return s;
    }
    case 'yellowFlag': case 'doubleYellowFlag': {
      const flag = ev.type === 'yellowFlag' ? 'yellow' as const : 'doubleYellow' as const;
      const zs = [
        ...(d.sectors ?? []).map((n) => ({ id: `${ev.id}:s${n}`, flag, sector: n, zone: null, eventId: ev.id, since: t })),
        ...(d.zones ?? []).map((n) => ({ id: `${ev.id}:z${n}`, flag, sector: null, zone: n, eventId: ev.id, since: t })),
      ];
      // 구간을 안 정했으면 위치를 모르는 깃발 하나 (지도에는 안 그리고 순위표 띠만)
      if (!zs.length) zs.push({ id: `${ev.id}:all`, flag, sector: null as never, zone: null, eventId: ev.id, since: t });
      s = { ...s, zones: [...s.zones.filter((z) => z.eventId !== ev.id), ...zs] };
      if (d.incidentPos !== undefined) s = { ...s, incidents: [...s.incidents.filter((x) => x.id !== ev.id), { id: ev.id, entryId: A, pos: d.incidentPos, label: d.incidentLabel ?? '', since: t }] };
      return s;
    }
    case 'greenFlag': {
      const some = (d.sectors?.length ?? 0) + (d.zones?.length ?? 0) > 0;
      const gone = (z: RaceStore['zones'][number]) => !some || (z.sector !== null && !!d.sectors?.includes(z.sector)) || (z.zone !== null && !!d.zones?.includes(z.zone));
      const left = s.zones.filter((z) => !gone(z));
      const live = new Set(left.map((z) => z.eventId));
      s = { ...s, zones: left, incidents: s.incidents.filter((i) => live.has(i.id)) };
      if (!left.length) ses('flag', 'green');
      return s;
    }
    case 'safetyCar': case 'virtualSafetyCar': {
      const k = ev.type === 'safetyCar' ? 'sc' : 'vsc';
      ses('safetyCar', d.phase === 'end' ? 'none' : d.phase === 'ending' ? `${k}Ending` : k);
      return s;
    }
    case 'redFlag': ses('flag', 'red'); return s;
    case 'sessionRestart': {
      if (on('clearFlags')) { ses('flag', 'green'); ses('safetyCar', 'none'); s = { ...s, zones: [], incidents: [] }; }
      return s;
    }
    case 'drsEnabled': ses('drs', 1); return s;
    case 'drsDisabled': ses('drs', 0); return s;
    case 'lapChange': {
      if (d.lap === undefined) return s;
      const from = numOf(s.session.currentLap);
      const step = from === null ? 0 : d.lap - from;
      ses('currentLap', d.lap);
      for (const e of s.order) {
        const c = s.states[e]!;
        if (isOut(c)) continue;
        // 직접 정한 드라이버 랩은 바뀐 만큼 같이 옮긴다 (안 정했으면 세션 랩에서 계산되므로 그대로 둔다)
        if (on('driverLaps') && numOf(c.lap) !== null && step) put(e, 'lap', Math.max(0, numOf(c.lap)! + step), 'calculated');
        if (on('tyreAge') && numOf(c.tyreAge) !== null && step > 0) put(e, 'tyreAge', numOf(c.tyreAge)! + step, 'calculated');
      }
      return s;
    }
    case 'driverFocus': if (A) ses('focus', A); return s;
    case 'raceFinish': {
      if (on('chequered')) ses('flag', 'chequered');
      for (const e of A ? [A] : s.order) if (!isOut(s.states[e])) put(e, 'status', 'finished');
      return s;
    }
    case 'custom': {
      for (const w of d.writes ?? []) {
        if (w.entryId === null) ses(w.field as SessionFieldKey, w.v);
        else if (w.field === 'position') { if (s.states[w.entryId] && typeof w.v === 'number') order(moveTo(classify(s), w.entryId, w.v)); }
        else if (s.states[w.entryId]) put(w.entryId, w.field as FieldKey, w.v);
      }
      if (d.title || d.detail) s = { ...s, messages: [...s.messages.filter((m) => m.id !== ev.id), { id: ev.id, t, title: d.title ?? '', detail: d.detail ?? '' }] };
      return s;
    }
  }
}

/** 이어지는 사건의 끝을 반영한다. 그사이 다른 이벤트가 바꿨으면 건드리지 않는다 */
export function endEvent(s0: RaceStore, ev: RaceEvent, o: ApplyOptions): RaceStore {
  if (ev.end === null) return s0;
  const t = ev.end;
  const src: ValueSource = o.source ?? 'manual';
  let s = s0;
  const put = (e: EntryId | null, k: FieldKey, v: Scalar) => { if (e && s.states[e] && !o.locked?.(e, k)) s = setCell(s, e, k, cell(v, src, t)); };
  const ses = (k: SessionFieldKey, v: Scalar) => { if (!o.locked?.(null, k)) s = setSessionCell(s, k, cell(v, src, t)); };
  /** 이 이벤트가 쓴 값이 아직 그대로일 때만 */
  const mine = (c: { t?: number } | undefined) => c?.t === ev.t;
  switch (ev.type) {
    case 'yellowFlag': case 'doubleYellowFlag': {
      const left = s.zones.filter((z) => z.eventId !== ev.id);
      const had = left.length !== s.zones.length;
      s = { ...s, zones: left, incidents: s.incidents.filter((i) => i.id !== ev.id) };
      if (had && !left.length && strOf(s.session.flag) !== 'red') ses('flag', 'green');
      return s;
    }
    case 'safetyCar': case 'virtualSafetyCar': if (mine(s.session.safetyCar)) ses('safetyCar', 'none'); return s;
    case 'redFlag': if (mine(s.session.flag)) ses('flag', 'none'); return s;
    case 'investigation':
      for (const e of [ev.primary, ev.secondary]) if (e && mine(s.states[e]?.investigation)) put(e, 'investigation', 'none');
      return s;
    case 'custom': return { ...s, messages: s.messages.filter((m) => m.id !== ev.id) };
    default: return s;
  }
}

function openStop(s: RaceStore, e: EntryId): RaceStore['pitStops'][number] | null {
  for (let i = s.pitStops.length - 1; i >= 0; i--) { const p = s.pitStops[i]!; if (p.entryId === e) return p.outAt === null ? p : null; }
  return null;
}

function lapOf(s: RaceStore, e: EntryId): number | null {
  const own = numOf(s.states[e]?.lap), race = numOf(s.session.currentLap);
  return own ?? (race === null ? null : Math.max(0, race - (numOf(s.states[e]?.lapsDown) ?? 0)));
}
