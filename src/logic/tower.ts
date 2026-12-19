import { PitStatus, ResultStatus, SafetyCarStatus, ZoneFlag } from '../parser/constants.ts';
import type { CarState, RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import type { RowValue, StatusBandVM, TowerMode, TowerModeSetting, TowerFeatureVM, TowerRowVM, TowerVM, TowerBadge } from '../viewmodel/types.ts';
import { displaySurname, driverCode, formatDelta, formatGap, formatLapTime, formatLapped, tyreLabel, tyreLetter } from './format.ts';
import { isTimedSession } from './lapTimer.ts';
import { bestLapRanking, eliminationCutoff, formatClock, isPoleStage, qualiStage, sessionLabel } from './quali.ts';
import { focusCarIndex } from './onboard.ts';
import { DriverStatus } from '../state/lapTiming.ts';

export interface TowerControls {
  mode: TowerModeSetting;
  /** 강조할 차량 인덱스 (운영자가 선택) */
  highlightCarIndex: number | null;
  /** 온보드 화면이라고 운영자가 켠 상태 → 헤일로 HUD */
  onboard?: boolean;
  /** 운영자가 타워를 내린 상태 (등장·퇴장 애니메이션은 renderer가 맡는다) */
  towerHidden?: boolean;
}

export const defaultTowerControls: TowerControls = { mode: 'auto', highlightCarIndex: null, onboard: false };

const MODE_TITLES: Record<TowerMode, string | null> = {
  interval: null,
  leader: null,
  currentTyre: 'CURRENT TYRE',
  startingTyres: 'STARTING TYRES',
  gainedLost: 'GAINED / LOST',
  pitStops: 'PIT STOPS',
  names: null,
  qualifying: null,
};

const OUT_STATUSES: ReadonlySet<number> = new Set([
  ResultStatus.DidNotFinish,
  ResultStatus.Disqualified,
  ResultStatus.NotClassified,
  ResultStatus.Retired,
]);

function outLabel(resultStatus: number): string | null {
  switch (resultStatus) {
    case ResultStatus.DidNotFinish:
    case ResultStatus.Retired:
      return 'Out'; // 멕시코 f_00405: 대소문자 'Out'
    case ResultStatus.Disqualified:
      return 'DSQ';
    case ResultStatus.NotClassified:
      return 'NC';
    default:
      return null;
  }
}

/** 타워에 올릴 차량: 참가자가 있고, 결과 상태가 Invalid/Inactive가 아닌 차 (명세 FAQ 권고) */
function isListed(car: CarState): car is CarState & { lap: NonNullable<CarState['lap']>; participant: NonNullable<CarState['participant']> } {
  return (
    car.lap !== null &&
    car.participant !== null &&
    car.lap.resultStatus !== ResultStatus.Invalid &&
    car.lap.resultStatus !== ResultStatus.Inactive &&
    car.lap.carPosition > 0
  );
}

/** auto 모드 규칙: 포메이션 랩에는 STARTING TYRES, 그 외에는 INTERVAL */
/** 세이프티카 중 자동 모드 순환 (초). 실측: 풀네임 약 2랩 → 피트 스톱 1랩 → 순위 변동 1랩 */
export const SC_CYCLE = { namesS: 120, pitStopsS: 40, periodS: 200 } as const;

/**
 * 피트 스톱 국면 (멕시코 레이스 실측, 10초 스틸 f_00266–00314):
 * 첫 피트인(2760s, LEC·VER IN PIT)부터 약 2분 동안은 평소 순환(LEADER)이 이어지고, 여러 대가 들어간 뒤
 * 2890–2900s에 PIT STOPS(숫자만)가 20–30초 나온 다음 INTERVAL로 돌아갔다. CURRENT TYRE(2690–2700s)는 피트 전 순환의 일부였다.
 * 그래서: 그린 중 피트인 → 120초 기다림(평소 순환) → PIT STOPS 30초. 한 번 나오면 5분 동안은 다시 안 나온다.
 */
export const PIT_PHASE: ReadonlyArray<readonly [TowerMode | null, number]> = [
  [null, 120], ['pitStops', 30],
];
export const PIT_PHASE_COOLDOWN_S = 300;
const PIT_PHASE_LEN = PIT_PHASE.reduce((a, [, s]) => a + s, 0);

export class PitPhaseTracker {
  private since: number | null = null;
  private inLane = new Set<number>();

  /** 그린 레이스에서 차가 새로 피트 레인에 들어가면 국면을 시작한다. 지금 국면이면 그 모드를 돌려준다 */
  update(state: RaceState): TowerMode | null {
    const now = state.sessionTime;
    const green = isRaceType(state.session?.sessionType) && (state.session?.safetyCarStatus ?? 0) === SafetyCarStatus.None;
    const lead = state.cars.find((c) => c.lap?.carPosition === 1);
    const lane = new Set(state.cars.filter((c) => c.lap && c.lap.pitStatus !== PitStatus.None && c.lap.resultStatus === ResultStatus.Active).map((c) => c.index));
    const entered = [...lane].some((i) => !this.inLane.has(i));
    this.inLane = lane;
    if (this.since !== null && now < this.since) this.since = null; // 되감기
    if (green && entered && (lead?.lap?.currentLapNum ?? 0) > 1 && (this.since === null || now - this.since >= PIT_PHASE_COOLDOWN_S)) this.since = now;
    if (this.since === null || !green) return null;
    let t = now - this.since;
    if (t >= PIT_PHASE_LEN) return null;
    for (const [mode, s] of PIT_PHASE) { if (t < s) return mode; t -= s; }
    return null;
  }
}

export function resolveMode(state: RaceState, setting: TowerModeSetting, pitPhase: TowerMode | null = null): TowerMode {
  if (setting !== 'auto') return setting;
  if (isTimedSession(state.session?.sessionType)) return 'qualifying';
  if (state.session?.safetyCarStatus === SafetyCarStatus.FormationLap) return 'startingTyres';
  // 세이프티카 중 (Las Vegas 랩 19–25 실측): 간격 대신 풀네임 순서 → PIT STOPS → GAINED/LOST → 풀네임 … (재출발하면 간격으로)
  if (state.session?.safetyCarStatus === SafetyCarStatus.Full && state.safetyCarSince !== null) {
    const t = (state.sessionTime - state.safetyCarSince) % SC_CYCLE.periodS;
    return t < SC_CYCLE.namesS ? 'names' : t < SC_CYCLE.namesS + SC_CYCLE.pitStopsS ? 'pitStops' : 'gainedLost';
  }
  if (isRaceType(state.session?.sessionType)) {
    // 1랩은 풀네임 (Las Vegas 675s, VymaxCore LastNamesOnLap1)
    const lead = state.cars.find((c) => c.lap?.carPosition === 1);
    if (lead?.lap && lead.lap.currentLapNum <= 1) return 'names';
    if (pitPhase) return pitPhase;
    return rotationMode(state.sessionTime);
  }
  return 'interval';
}

/**
 * 레이스 그린 중 자동 순환 (Las Vegas 레이스 10초 스틸 612장 실측):
 * INTERVAL과 LEADER가 각각 6–7분씩 번갈아 나오고, 그 사이에 GAINED / LOST 30–40초, CURRENT TYRE 20초가 끼며,
 * 모드가 바뀔 때마다 풀네임(간격 없이 성 전체)이 약 10초 다리를 놓는다 (예: 1575 G/L → 1585 이름 → 1595 Interval).
 */
export const RACE_ROTATION: ReadonlyArray<readonly [TowerMode, number]> = [
  ['interval', 390], ['names', 10], ['gainedLost', 35], ['names', 10],
  ['leader', 390], ['names', 10], ['currentTyre', 25], ['names', 10],
];
const ROTATION_PERIOD = RACE_ROTATION.reduce((a, [, s]) => a + s, 0);

export function rotationMode(sessionTime: number): TowerMode {
  let t = ((sessionTime % ROTATION_PERIOD) + ROTATION_PERIOD) % ROTATION_PERIOD;
  for (const [mode, s] of RACE_ROTATION) {
    if (t < s) return mode;
    t -= s;
  }
  return 'interval';
}

/** 마샬 존의 시작 위치(랩 비율)를 섹터 번호로 바꾼다 (계산 값) */
function sectorOfZone(state: RaceState, zoneStart: number): number | null {
  const s = state.session;
  if (!s || s.trackLength <= 0 || s.sector2LapDistanceStart <= 0) return null;
  const d = zoneStart * s.trackLength;
  if (d < s.sector2LapDistanceStart) return 1;
  if (d < s.sector3LapDistanceStart) return 2;
  return 3;
}

export function buildStatusBand(state: RaceState): StatusBandVM | null {
  if (state.redFlag.active) {
    return { kind: 'redFlag', label: 'RED FLAG', sublabel: 'SESSION STOPPED', estimated: false }; // 멕시코 f_00433: 빨간 띠 아래 빨간 글자
  }
  const sc = state.session?.safetyCarStatus;
  const ending = state.safetyCarPhase === 'returning' || state.safetyCarPhase === 'returned';
  if (sc === SafetyCarStatus.FormationLap) {
    return { kind: 'formationLap', label: 'FORMATION LAP', sublabel: null, estimated: false };
  }
  if (sc === SafetyCarStatus.Full) {
    return ending
      ? { kind: 'safetyCarEnding', label: 'SAFETY CAR', sublabel: 'ENDING', estimated: false }
      : { kind: 'safetyCar', label: 'SAFETY CAR', sublabel: null, estimated: false };
  }
  if (sc === SafetyCarStatus.Virtual) {
    return ending
      ? { kind: 'vscEnding', label: 'VIRTUAL SAFETY CAR', sublabel: 'ENDING', estimated: false }
      : { kind: 'vsc', label: 'VIRTUAL SAFETY CAR', sublabel: null, estimated: false };
  }
  const yellow = state.session?.marshalZones.filter((z) => z.zoneFlag === ZoneFlag.Yellow) ?? [];
  if (yellow.length > 0) {
    const sectors = [...new Set(yellow.map((z) => sectorOfZone(state, z.zoneStart)).filter((n): n is number => n !== null))].sort();
    const sublabel = sectors.length > 0 ? sectors.map((n) => `SECTOR ${n}`).join(' · ') : null;
    return { kind: 'yellowFlag', label: 'YELLOW FLAG', sublabel, estimated: false };
  }
  return null;
}

/**
 * 몇 랩 뒤졌는지: 랩 번호 차이에서, 앞차가 아직 이 차보다 랩 안쪽 거리가 짧으면 1을 뺀다.
 * totalDistance는 플래시백·트랙 복귀·세션 재시작 뒤에 크게 어긋나는 일이 있어(+51 Laps) 쓰지 않는다.
 */
function lapsBehind(_state: RaceState, ahead: CarState, car: CarState): number {
  if (!ahead.lap || !car.lap) return 0;
  const laps = ahead.lap.currentLapNum - car.lap.currentLapNum - (ahead.lap.lapDistance < car.lap.lapDistance ? 1 : 0);
  return Math.max(0, laps);
}

function rowValue(state: RaceState, mode: TowerMode, car: CarState, leader: CarState | null, ahead: CarState | null): RowValue {
  const lap = car.lap!;
  switch (mode) {
    case 'interval': {
      // 1위 칸은 지금 모드 이름을 쓴다 (멕시코 중계: 간격 모드 'Interval', 리더 차이 모드 'Leader')
      if (lap.carPosition === 1) return { kind: 'text', text: 'Interval' };
      const behind = ahead ? lapsBehind(state, ahead, car) : 0;
      if (behind >= 1) return { kind: 'lapped', text: formatLapped(behind), laps: behind };
      return { kind: 'gap', text: formatGap(lap.deltaToCarInFrontInMS), seconds: lap.deltaToCarInFrontInMS / 1000 };
    }
    case 'leader': {
      if (lap.carPosition === 1) return { kind: 'text', text: 'Leader' };
      const behind = leader ? lapsBehind(state, leader, car) : 0;
      if (behind >= 1) return { kind: 'lapped', text: formatLapped(behind), laps: behind };
      return { kind: 'gap', text: formatGap(lap.deltaToRaceLeaderInMS), seconds: lap.deltaToRaceLeaderInMS / 1000 };
    }
    case 'currentTyre': {
      const letter = tyreLetter(car.status?.visualTyreCompound);
      return { kind: 'tyre', letter, label: tyreLabel(letter), ageLaps: car.status?.tyresAgeLaps ?? null, estimated: false };
    }
    case 'startingTyres': {
      const letter = tyreLetter(car.startingTyre?.visualCompound);
      return { kind: 'tyre', letter, label: tyreLabel(letter), ageLaps: null, estimated: car.startingTyre?.source === 'estimated' };
    }
    case 'gainedLost': {
      if (lap.gridPosition === 0) return { kind: 'none' };
      const places = lap.gridPosition - lap.carPosition;
      const text = places > 0 ? `▲${places}` : places < 0 ? `▼${-places}` : '–';
      return { kind: 'delta', text, places };
    }
    case 'pitStops':
      return { kind: 'count', text: String(lap.numPitStops), count: lap.numPitStops };
    case 'names':
      return { kind: 'none' };
    case 'qualifying':
      return qualifyingValue(state, car);
  }
}

/** 방금 마친 최고 랩을 값 칸에 색으로 보여 주는 시간 (FP3 1390s에 보이고 1392s엔 사라짐, ▲▼과 같은 약 3초) */
const FRESH_LAP_S = 3;

/** 퀄리 값: 아웃 랩이면 'Out Lap', 기록이 없으면 'No Time' (브라질 FP3), 1위는 최고 랩, 나머지는 1위 최고 랩 대비 (중계 표기) */
function qualifyingValue(state: RaceState, car: CarState): RowValue {
  if (car.lap?.driverStatus === DriverStatus.OutLap) return { kind: 'text', text: 'Out Lap' };
  const ranking = bestLapRanking(state);
  const mine = ranking.find((r) => r.carIndex === car.index);
  if (!mine) return car.participant ? { kind: 'text', text: 'No Time' } : { kind: 'none' };
  const top = ranking[0]!;
  const fin = car.timing?.lastFinished;
  if (fin && fin.valid && fin.lapMs === mine.lap.lapMs && state.sessionTime - fin.sessionTime >= 0 && state.sessionTime - fin.sessionTime < FRESH_LAP_S) {
    return { kind: 'text', text: formatLapTime(fin.lapMs, 3), tone: top.carIndex === car.index ? 'ob' : 'pb' };
  }
  if (top.carIndex === car.index) return { kind: 'text', text: formatLapTime(mine.lap.lapMs, 3) };
  const gap = mine.lap.lapMs - top.lap.lapMs;
  return { kind: 'gap', text: formatDelta(gap), seconds: gap / 1000 };
}

/**
 * 행 확장 카드의 대상 (중계 규칙, Qatar 퀄리·Las Vegas 레이스 스틸 확인):
 * 1. 운영자가 강조한 차 (화면에 비추는 드라이버)
 * 2. 온보드 스위치가 켜져 있으면 그 기준 차 (레이스 온보드 화면 → 타워 칸에 그 드라이버)
 * 3. 퀄리 마지막 단계(Q3·SQ3)나 단판 퀄리 시계가 0이 되면 1위 (Q3 0:00 RUSSELL 장면)
 */
export function featuredCar(state: RaceState, controls: TowerControls, event: FeatureEvent | null = null): { carIndex: number; reason: TowerFeatureVM['reason'] } | null {
  if (controls.highlightCarIndex !== null) return { carIndex: controls.highlightCarIndex, reason: 'highlight' };
  if (controls.onboard) {
    const idx = focusCarIndex(state, null);
    if (idx !== null) return { carIndex: idx, reason: 'onboard' };
  }
  if (event) return event;
  const st = state.session?.sessionType;
  if (isPoleStage(st) && state.session && state.session.sessionTimeLeft <= 0) {
    const top = bestLapRanking(state)[0];
    if (top) return { carIndex: top.carIndex, reason: 'pole' };
  }
  return null;
}

/**
 * 퀄리·연습 타워의 오른쪽 탭 (Qatar Q2·Q3, Brazil FP2 실측).
 * 시계가 0이 된 뒤 마지막 랩을 마친 차(인랩·차고·결과 확정)는 체커기, 그 전에는 피트 레인·차고에 있으면 P.
 */
function isRaceType(t: number | undefined): boolean {
  return t === 15 || t === 16 || t === 17;
}

export function sideTag(state: RaceState, car: CarState): 'pit' | 'flag' | null {
  const lap = car.lap;
  if (!lap) return null;
  const over = (state.session?.sessionTimeLeft ?? 1) <= 0;
  const done = lap.resultStatus === ResultStatus.Finished || lap.driverStatus === DriverStatus.InLap || lap.driverStatus === DriverStatus.InGarage;
  if (over && done) return 'flag';
  if (lap.pitStatus !== PitStatus.None || lap.driverStatus === DriverStatus.InGarage) return 'pit';
  return null;
}

/** 경고 배지를 띄울 시간: 경고 수가 늘어난 차에 이만큼 노란 '!' */
export const WARNING_BADGE_MS = 12000;

/** 차별 경고 수가 늘어난 시각을 기억한다 (엔진이 매 프레임 갱신) */
export class WarningTracker {
  private uid: bigint | null = null;
  private last = new Map<number, number>();
  private since = new Map<number, number>();
  update(state: RaceState): Set<number> {
    if (state.sessionUID !== this.uid) { this.uid = state.sessionUID; this.last.clear(); this.since.clear(); }
    const now = state.sessionTime;
    const out = new Set<number>();
    for (const c of state.cars) {
      if (!c.lap) continue;
      const w = c.lap.totalWarnings;
      const prev = this.last.get(c.index);
      if (prev !== undefined && w > prev) this.since.set(c.index, now);
      this.last.set(c.index, w);
      const t = this.since.get(c.index);
      if (t !== undefined && (now - t) * 1000 < WARNING_BADGE_MS) out.add(c.index);
    }
    return out;
  }
}

function badgesOf(state: RaceState, car: CarState, side: 'pit' | 'flag' | null, penalty: boolean, warned: boolean, race: boolean, investigating = false, penHidden = false): TowerBadge[] {
  const b: TowerBadge[] = [];
  if (side) b.push({ kind: side });
  if (penalty) b.push({ kind: 'penalty' });
  // 스튜어드 조사 중: 노란 '!' (09 tower_icon, #DEF660). 결과가 나오면 빨간 '!'로 바뀌거나 사라진다
  else if (investigating) b.push({ kind: 'investigation' });
  if (warned && !penalty && !investigating) b.push({ kind: 'warning' });
  if (race && state.fastestLap?.carIndex === car.index) b.push({ kind: 'fastest' });
  // 시간 벌점 초(10s) 칸은 실제 중계에 없다: 빨간 '!'만 (몬자 레이스 게임 녹화 vs 라스베이거스·멕시코)
  return b;
}

/**
 * 퀄리 단계 사이 순위표 (카타르 퀄리 실측, 2026-12-12 게임 녹화 버그):
 * - 단계가 끝나 시계 0 + 모든 차가 들어오면 그 단계 최종 순서를 풀네임으로 보여 준다.
 * - 게임은 단계가 끝나면(결과 화면·다음 단계) 랩 기록을 비워 22행이 모두 No Time이 됐다. 마지막 순서를 기억해 두고 쓴다.
 * - 다음 단계(Q2)가 시작됐는데 아직 기록이 하나도 없으면 진출한 차만 1–16 풀네임 목록. Q3 시작은 헤더만.
 */
export interface QualiCarry {
  /** 'final' = 이 단계 끝 (풀네임 최종 순서), 'next' = 다음 단계 시작 전 진출자 목록 */
  kind: 'final' | 'next' | 'header';
  order: number[];
}

export interface FeatureEvent {
  carIndex: number;
  reason: 'p1' | 'escape';
}

/**
 * 연습·퀄리에서 기록 순간 행 확장 카드 (중계 규칙, 사용자 관찰 2026-12-12 + Qatar Q2 NORRIS 장면):
 * - 방금 마친 랩으로 1위가 되면 'p1'
 * - Q1·Q2에서 탈락 구역(또는 기록 없음)에 있다가 통과 마지막 두 자리(cutoff-1, cutoff)로 올라오면 'escape'
 * 카드는 holdMs 동안. 게임의 최고 랩(Session History)이 랩 완료보다 늦게 올 수 있어 잠시 기다렸다 판단한다.
 */
export class FeatureEventTracker {
  static holdMs = 8000;
  private static waitS = 4;
  private seen = new Map<number, number>();
  private ranks = new Map<number, number>();
  private pending: { carIndex: number; lapMs: number; prevRank: number | null; t: number }[] = [];
  private current: (FeatureEvent & { until: number }) | null = null;
  private uid: unknown = null;

  update(state: RaceState): FeatureEvent | null {
    const st = state.session?.sessionType;
    if (!isTimedSession(st) || isPoleStage(st) && state.session!.sessionTimeLeft <= 0) { this.reset(); return null; }
    if (state.sessionUID !== this.uid) { this.reset(); this.uid = state.sessionUID; }
    const now = state.sessionTime;
    const ranking = bestLapRanking(state);
    const listedCount = state.cars.filter(isListed).length;
    const cutoff = eliminationCutoff(qualiStage(st), listedCount);

    for (const car of state.cars) {
      const fin = car.timing?.lastFinished;
      if (!fin || this.seen.get(car.index) === fin.sessionTime) continue;
      const first = !this.seen.has(car.index);
      this.seen.set(car.index, fin.sessionTime);
      // 처음 본 기록(중간에 켜짐)이나 무효 랩은 이벤트가 아니다
      if (first && now - fin.sessionTime > 1) continue;
      if (!fin.valid) continue;
      this.pending.push({ carIndex: car.index, lapMs: fin.lapMs, prevRank: this.ranks.get(car.index) ?? null, t: now });
    }

    const rankOf = new Map(ranking.map((r, i) => [r.carIndex, i + 1]));
    this.pending = this.pending.filter((p) => {
      if (now - p.t > FeatureEventTracker.waitS) return false;
      const r = ranking.find((x) => x.carIndex === p.carIndex);
      if (!r || r.lap.lapMs !== p.lapMs) return true; // 게임 최고 랩이 아직 안 바뀜 (또는 이 랩이 최고가 아님 → 시간 지나면 버림)
      const rank = rankOf.get(p.carIndex)!;
      let reason: FeatureEvent['reason'] | null = null;
      if (rank === 1 && p.prevRank !== 1) reason = 'p1';
      else if (cutoff !== null && rank >= cutoff - 1 && rank <= cutoff && (p.prevRank === null || p.prevRank > cutoff)) reason = 'escape';
      if (reason) this.current = { carIndex: p.carIndex, reason, until: now + FeatureEventTracker.holdMs / 1000 };
      return false;
    });

    this.ranks = rankOf;
    if (this.current && (now >= this.current.until || now < this.current.until - FeatureEventTracker.holdMs / 1000 - 1)) this.current = null;
    return this.current ? { carIndex: this.current.carIndex, reason: this.current.reason } : null;
  }

  private reset(): void {
    this.seen.clear(); this.ranks.clear(); this.pending = []; this.current = null;
  }
}

export class QualiCarryTracker {
  private stageType: number | null = null;
  private order: number[] = [];
  private prev: { stage: 1 | 2 | 3; order: number[]; cutoff: number | null } | null = null;
  /** 이 단계 시계가 0이 된 뒤 (게임은 세션이 끝나면 '돌아가기' 타이머로 시계를 다시 5분부터 세고 기록을 비운다) */
  private ended = false;
  private hitZero = false;
  private uid: unknown = null;

  update(state: RaceState): QualiCarry | null {
    const st = state.session?.sessionType;
    if (!isTimedSession(st)) return null;
    const stage = qualiStage(st);
    // 세션 재시작(새 sessionUID)은 처음부터
    if (state.sessionUID !== this.uid) { if (this.uid !== null && st === this.stageType) { this.order = []; this.ended = false; this.hitZero = false; } this.uid = state.sessionUID; }
    if (st !== this.stageType) {
      if (this.stageType !== null && this.order.length > 0) {
        const ps = qualiStage(this.stageType);
        if (ps) this.prev = { stage: ps, order: this.order, cutoff: eliminationCutoff(ps, this.order.length) };
      }
      this.stageType = st ?? null;
      this.order = [];
      this.ended = false;
      this.hitZero = false;
    }
    const left0 = state.session?.sessionTimeLeft ?? 1;
    if (left0 <= 0) this.hitZero = true;
    else if (this.hitZero) this.ended = true; // 0 뒤 시계가 다시 늘었다 = 돌아가기 타이머
    // 끝난 단계는 단계가 바뀔 때까지 마지막 순서 그대로 (인게임 퀄리 870 → 900초: Q1 0:12 → 2:42, 기록 사라짐)
    if (this.ended && this.order.length > 0) return { kind: 'final', order: this.order };
    const ranking = bestLapRanking(state).map((r) => r.carIndex);
    const left = state.session?.sessionTimeLeft ?? 1;
    if (ranking.length > 0) {
      // 기록이 있는 차 + 기록 없는 차(게임 순위 순)
      const rest = state.cars.filter(isListed).filter((c) => !ranking.includes(c.index)).sort((a, b) => a.lap.carPosition - b.lap.carPosition).map((c) => c.index);
      this.order = [...ranking, ...rest];
      if (left <= 0 && allIn(state)) { this.ended = true; return { kind: 'final', order: this.order }; }
      return null;
    }
    // 기록이 사라졌는데 이 단계 순서를 알고 있으면 (시계 0 뒤 결과 화면) 그대로 최종 순서
    if (this.order.length > 0 && left <= 0) { this.ended = true; return { kind: 'final', order: this.order }; }
    if (stage && this.prev && this.prev.stage === stage - 1) {
      // 카타르 Q2 실측 (quali s_00380–405): 15:00~11:17은 헤더만, 첫 차가 플라잉 랩에 들어간 뒤(10:52)부터
      // Q1 순서 풀네임 목록, 첫 기록이 나오면(8:47) 보통 퀄리 타워. Q3는 기록 전까지 헤더만
      const flying = state.cars.some((c) => isListed(c) && c.lap.driverStatus === DriverStatus.FlyingLap);
      if (stage === 3 || !flying) return { kind: 'header', order: [] };
      const n = this.prev.cutoff ?? this.prev.order.length;
      return { kind: 'next', order: this.prev.order.slice(0, n) };
    }
    return null;
  }
}

/** 시계 0 뒤 모든 차가 마지막 랩을 마쳤는지 (체커기 탭 조건과 같다) */
function allIn(state: RaceState): boolean {
  const running = state.cars.filter(isListed).filter((c) => !OUT_STATUSES.has(c.lap.resultStatus));
  return running.length > 0 && running.every((c) => sideTag(state, c) === 'flag');
}

export function buildTower(state: RaceState, controls: TowerControls, warned: Set<number> = new Set(), pitPhase: TowerMode | null = null,
  stewards: { investigating: Set<number>; hidden: Set<number> } = { investigating: new Set(), hidden: new Set() }, carry: QualiCarry | null = null,
  event: FeatureEvent | null = null): TowerVM {
  const useCarry = carry !== null && controls.mode === 'auto';
  const mode = useCarry ? 'names' : resolveMode(state, controls.mode, pitPhase);
  let listed = state.cars.filter(isListed);
  if (useCarry) {
    const rank = new Map(carry.order.map((ci, i) => [ci, i]));
    listed = listed.filter((c) => rank.has(c.index));
  }
  const byPos = (a: CarState & { lap: NonNullable<CarState['lap']> }, b: CarState & { lap: NonNullable<CarState['lap']> }) => a.lap.carPosition - b.lap.carPosition;
  const carryRank = useCarry ? new Map(carry.order.map((ci, i) => [ci, i])) : null;
  const running = listed.filter((c) => !OUT_STATUSES.has(c.lap.resultStatus))
    .sort(carryRank ? (a, b) => carryRank.get(a.index)! - carryRank.get(b.index)! : byPos);
  const out = listed.filter((c) => OUT_STATUSES.has(c.lap.resultStatus)).sort((a, b) => a.lap.carPosition - b.lap.carPosition);
  const leader = running.find((c) => c.lap.carPosition === 1) ?? running[0] ?? null;

  const timed = isTimedSession(state.session?.sessionType);
  const cutoff = timed ? eliminationCutoff(qualiStage(state.session?.sessionType), listed.length) : null;
  const timedSet = timed ? new Set(bestLapRanking(state).map((r) => r.carIndex)) : null;
  const feat = featuredCar(state, controls, event);
  const featCar = feat ? listed.find((c) => c.index === feat.carIndex && !OUT_STATUSES.has(c.lap.resultStatus)) : undefined;
  const rows: TowerRowVM[] = [...running, ...out].map((car, i) => {
    const isOut = OUT_STATUSES.has(car.lap.resultStatus);
    const ahead = !isOut && i > 0 ? running[i - 1] ?? null : null;
    const team = teamInfo(car.participant.teamId);
    // 스튜어드 결과가 아직 송출되지 않은 처벌은 숨긴다
    const penHidden = stewards.hidden.has(car.index);
    const pen = !isOut && !penHidden && (car.lap.penalties > 0 || car.lap.numUnservedDriveThroughPens > 0 || car.lap.numUnservedStopGoPens > 0);
    // 레이스: 체커기를 받은 차(결과 확정)도 오른쪽에 작은 체커기 (사용자 2026-12-12: 모든 세션)
    const side = isOut ? null : timed ? sideTag(state, car) : car.lap.resultStatus === ResultStatus.Finished ? 'flag' as const : null;
    // 레이스 피트 레인: 간격 대신 팀 색 'IN PIT', 타이어 글자 숨김 (VymaxCore 순위표 In pit / RaceTyres)
    const pitRow = !timed && !isOut && (mode === 'interval' || mode === 'leader') && car.lap.pitStatus !== PitStatus.None;
    return {
      carIndex: car.index,
      position: i + 1,
      ...(timedSet && !useCarry && !isOut && !timedSet.has(car.index) ? { noTime: true } : {}),
      code: driverCode(car.participant.name),
      displayName: displaySurname(car.participant.name),
      teamName: team.name,
      teamKey: team.key,
      teamColor: team.color,
      value: isOut ? { kind: 'text', text: outLabel(car.lap.resultStatus) ?? '' } : pitRow ? { kind: 'pit', text: 'IN PIT' } : rowValue(state, mode, car, leader, ahead),
      tyre: !isOut && !pitRow && (mode === 'interval' || mode === 'leader' || mode === 'qualifying') && car.status ? { letter: tyreLetter(car.status.visualTyreCompound), estimated: false } : null,
      highlighted: controls.highlightCarIndex === car.index || featCar === car,
      eliminated: cutoff !== null && i + 1 > cutoff,
      penalty: pen,
      inPit: car.lap.pitStatus !== PitStatus.None,
      sideTag: side,
      badges: isOut ? [] : badgesOf(state, car, side, pen, warned.has(car.index), !timed && isRaceType(state.session?.sessionType), stewards.investigating.has(car.index), penHidden),
      out: isOut,
      outLabel: isOut ? outLabel(car.lap.resultStatus) : null,
    };
  });

  // 탈락 구역은 그 안에 기록을 낸 차가 생긴 뒤부터 (카타르 Q1 시작 직후 14:14에는 없음; 2026-12-12 게임 녹화에서 시작부터 떠 있던 것)
  const elimLive = !useCarry && cutoff !== null && rows.slice(cutoff).some((r) => !r.noTime && !r.out);
  if (!elimLive) for (const r of rows) r.eliminated = false;
  const total = state.session?.totalLaps ?? 0;
  const lapNum = leader ? Math.min(leader.lap.currentLapNum, total || leader.lap.currentLapNum) : 0;

  // 사용자 요청 2026-12-18: 연습·퀄리가 시작됐는데 아직 아무도 피트를 안 나갔으면(전원 차고, 기록 없음) 로고 + 시계만
  const garageOnly = timed && !useCarry && listed.length > 0 && bestLapRanking(state).length === 0
    && listed.every((c) => c.lap.driverStatus === DriverStatus.InGarage);
  const headerOnly = (useCarry && carry.kind === 'header') || garageOnly;
  return {
    visible: (rows.length > 0 || headerOnly) && !controls.towerHidden,
    lap: !timed && total > 0 && lapNum > 0 ? { current: lapNum, total, text: `LAP ${lapNum} / ${total}` } : null,
    status: buildStatusBand(state),
    mode,
    modeSetting: controls.mode,
    modeTitle: MODE_TITLES[mode],
    rows: headerOnly ? [] : rows,
    feature: useCarry ? null : feat && featCar ? {
      carIndex: featCar.index,
      photoName: displaySurname(featCar.participant.name),
      raceNumber: featCar.participant.raceNumber,
      teamColor: teamInfo(featCar.participant.teamId).color,
      reason: feat.reason,
    } : null,
    clock: timed && state.session ? clockOf(state.session.sessionType, useCarry && carry.kind === 'final' ? 0 : state.session.sessionTimeLeft) : null,
    eliminationFrom: elimLive && rows.length > cutoff! ? cutoff! + 1 : null,
    battle: null,
  };
}

function clockOf(sessionType: number, timeLeft: number): { label: string; text: string } | null {
  const label = sessionLabel(sessionType);
  return label ? { label, text: formatClock(timeLeft) } : null;
}
