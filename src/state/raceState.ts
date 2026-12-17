import { mapParticipant } from '../logic/driverTable.ts';
import { MAX_CARS, ResultStatus, SafetyCarEventType, SafetyCarStatus } from '../parser/constants.ts';
import type {
  CarMotionData,
  CarStatusData,
  CarTelemetryData,
  CarTelemetry2Data,
  EventDetails,
  LapData,
  ParsedPacket,
  ParticipantData,
  SessionPacket,
} from '../parser/types.ts';
import { emptyTiming, updateTimingFromHistory, updateTimingFromLap, type CarTiming } from './lapTiming.ts';

/** 값의 출처. received = 게임이 보낸 값 그대로, estimated = 우리 로직이 추정한 값 */
export type Source = 'received' | 'estimated';

export interface StartingTyre {
  visualCompound: number;
  /** received: Session History 첫 스틴트 / estimated: 레이스 시작 무렵 Car Status에서 처음 관측한 값 */
  source: Source;
}

export interface CarState {
  index: number;
  lap: LapData | null;
  participant: ParticipantData | null;
  status: CarStatusData | null;
  startingTyre: StartingTyre | null;
  /** RTMT 이벤트로 받은 리타이어 사유 (명세 Retirement.reason) */
  retirementReason: number | null;
  /** 랩·섹터 타이밍 (하단 랩 타이머) */
  timing: CarTiming;
  /** 차량 텔레메트리 (속도·페달). 라이브 스피드·헤일로 HUD */
  telemetry: CarTelemetryData | null;
  /** 2026 액티브 에어로·오버테이크 */
  telemetry2: CarTelemetry2Data | null;
  /** 월드 좌표 (Motion 패킷). 트랙 지도 */
  motion: CarMotionData | null;
  /** 마지막 Motion 패킷 sessionTime (트랙맵: 오래된 좌표는 그리지 않는다) */
  motionAt: number | null;
}

/**
 * SCAR 이벤트로 받은 세이프티카 단계. 'returned'는 SC가 들어갔지만
 * Session 패킷(2Hz)의 m_safetyCarStatus가 아직 0이 되기 전의 짧은 구간이다.
 */
export type SafetyCarPhase = 'deployed' | 'returning' | 'returned' | null;

export interface RedFlagState {
  active: boolean;
  /**
   * 명세에는 레드 플래그 "시작" 이벤트(RDFL)만 있고 해제 신호가 없다.
   * 그래서 해제 시점은 추정이다 (KNOWN_ISSUES.md 참고).
   */
  clearedBy: 'LGOT' | 'SSTA' | null;
}

export interface LoggedEvent {
  sessionTime: number;
  event: EventDetails;
}

export interface RaceState {
  sessionUID: bigint | null;
  sessionTime: number;
  /** 받은 UDP 형식 (헤더 m_packetFormat): 2026 시즌 팩 또는 2025 (DRS 시대) */
  packetFormat: number;
  session: SessionPacket | null;
  numActiveCars: number;
  cars: CarState[];
  safetyCarPhase: SafetyCarPhase;
  /** 풀 세이프티카가 시작된 sessionTime (아니면 null) */
  safetyCarSince: number | null;
  redFlag: RedFlagState;
  /** 최근 이벤트 (최대 EVENT_LOG_LIMIT개). 2단계 이벤트 그래픽에서 사용 */
  events: LoggedEvent[];
  /** 헤더의 플레이어 차량 인덱스 (255 = 관전 등) */
  playerCarIndex: number;
  /** 세션 최고 랩 보유 차 (FTLP 이벤트) */
  fastestLap: { carIndex: number; lapTime: number; sessionTime: number } | null;
  /** 차별 스피드 트랩 최고 속도 km/h (SPTP 이벤트) */
  speedTraps: Map<number, { speed: number; sessionTime: number }>;
  /** 마지막 Session 패킷 sessionTime (마샬 구간 깃발이 오래됐는지 판단) */
  sessionPacketAt: number | null;
  /** 마지막 Session 패킷 overallFrameIdentifier (늦게 도착한 옛 패킷 무시) */
  sessionPacketFrame: number | null;
  /** 플래시백 (같은 세션에서 sessionTime이 뒤로 감): count가 오르면 로직들이 그 뒤 기록·대기열을 버린다 */
  flashback: { count: number; from: number | null; to: number | null };
}

const EVENT_LOG_LIMIT = 100;
export const FLASHBACK_MIN_S = 1;

/** 플래시백으로 시계가 to로 돌아갔다: 그 뒤 시각의 이벤트·섹터 통과·랩 완료·기록을 버린다 */
export function rewindState(state: RaceState, from: number, to: number): void {
  state.flashback = { count: state.flashback.count + 1, from, to };
  state.events = state.events.filter((e) => e.sessionTime <= to);
  if (state.fastestLap && state.fastestLap.sessionTime > to) state.fastestLap = null;
  for (const [ci, v] of [...state.speedTraps]) if (v.sessionTime > to) state.speedTraps.delete(ci);
  if (state.safetyCarSince !== null && state.safetyCarSince > to) state.safetyCarSince = null;
  for (const car of state.cars) {
    const t = car.timing;
    t.splits = t.splits.filter((sp) => sp.sessionTime <= to);
    if (t.lastFinished && t.lastFinished.sessionTime > to) t.lastFinished = null;
    if (t.flyingSince !== null && t.flyingSince > to) t.flyingSince = null;
    if (car.motionAt !== null && car.motionAt > to) car.motionAt = null;
  }
}

function emptyCar(index: number): CarState {
  return { index, lap: null, participant: null, status: null, startingTyre: null, retirementReason: null, timing: emptyTiming(), telemetry: null, telemetry2: null, motion: null, motionAt: null };
}

export function createRaceState(): RaceState {
  return {
    sessionUID: null,
    sessionTime: 0,
    packetFormat: 2026,
    session: null,
    numActiveCars: 0,
    cars: Array.from({ length: MAX_CARS }, (_, i) => emptyCar(i)),
    safetyCarPhase: null,
    safetyCarSince: null,
    redFlag: { active: false, clearedBy: null },
    events: [],
    playerCarIndex: 255,
    fastestLap: null,
    speedTraps: new Map(),
    sessionPacketAt: null,
    sessionPacketFrame: null,
    flashback: { count: 0, from: null, to: null },
  };
}

/** 레이스 시작 무렵(포메이션 랩 또는 1랩)인지. 시작 타이어 추정 관측 구간으로 쓴다. */
function isRaceStartWindow(state: RaceState): boolean {
  if (state.session?.safetyCarStatus === SafetyCarStatus.FormationLap) return true;
  return state.cars.some((c) => c.lap !== null && c.lap.currentLapNum <= 1 && c.lap.resultStatus === ResultStatus.Active);
}

/**
 * 파싱된 패킷 하나를 상태에 반영한다. 순수 함수가 아니라 state를 직접 갱신한다.
 * 세션 UID가 바뀌면 상태를 초기화한다.
 */
export function applyPacket(state: RaceState, parsed: ParsedPacket): void {
  const header = parsed.packet.header;
  if (state.sessionUID !== header.sessionUID) {
    Object.assign(state, createRaceState());
    state.sessionUID = header.sessionUID;
  }
  // 플래시백: 같은 세션에서 시계가 1초 넘게 뒤로 가면, 그 시각 뒤에 생긴 기록을 지운다 (패킷 순서가 조금 섞이는 것은 1초 안)
  if (header.sessionTime < state.sessionTime - FLASHBACK_MIN_S) rewindState(state, state.sessionTime, header.sessionTime);
  state.sessionTime = header.sessionTime;
  state.packetFormat = header.packetFormat;
  state.playerCarIndex = header.playerCarIndex;

  switch (parsed.kind) {
    case 'session': {
      // 순서가 뒤바뀐 옛 Session 패킷(전체 프레임 번호가 더 작음)은 버린다. 플래시백은 overallFrameIdentifier가 줄지 않아 영향 없음
      const fr = header.overallFrameIdentifier;
      if (state.sessionPacketFrame !== null && fr > 0 && fr < state.sessionPacketFrame) break;
      state.sessionPacketFrame = fr > 0 ? fr : state.sessionPacketFrame;
      state.sessionPacketAt = header.sessionTime;
      state.session = parsed.packet;
      if (parsed.packet.safetyCarStatus === SafetyCarStatus.None) state.safetyCarPhase = null;
      if (parsed.packet.safetyCarStatus !== SafetyCarStatus.Full) state.safetyCarSince = null;
      else if (state.safetyCarSince === null) state.safetyCarSince = header.sessionTime;
      break;
    }
    case 'lapData': {
      parsed.packet.lapData.forEach((lap, i) => {
        const car = state.cars[i];
        if (!car) return;
        updateTimingFromLap(car.timing, car.lap, lap, header.sessionTime);
        // 순위가 바뀌는 순간 게임은 몇 프레임 동안 간격을 0으로 보낸다 → 타워·배틀 칸에 +0.000이 떴다 (몬자 레이스 게임 녹화).
        // 2위 이하가 0을 받으면 직전 값을 유지한다.
        if (car.lap && lap.carPosition > 1) {
          if (lap.deltaToCarInFrontInMS === 0 && car.lap.deltaToCarInFrontInMS > 0) lap.deltaToCarInFrontInMS = car.lap.deltaToCarInFrontInMS;
          if (lap.deltaToRaceLeaderInMS === 0 && car.lap.deltaToRaceLeaderInMS > 0) lap.deltaToRaceLeaderInMS = car.lap.deltaToRaceLeaderInMS;
        }
        car.lap = lap;
      });
      break;
    }
    case 'participants': {
      state.numActiveCars = parsed.packet.numActiveCars;
      parsed.packet.participants.forEach((p, i) => {
        const car = state.cars[i];
        if (car) car.participant = mapParticipant(p);
      });
      break;
    }
    case 'carTelemetry': {
      parsed.packet.carTelemetryData.forEach((d, i) => {
        const car = state.cars[i];
        if (car) car.telemetry = d;
      });
      break;
    }
    case 'motion': {
      parsed.packet.carMotionData.forEach((d, i) => {
        const car = state.cars[i];
        if (car) { car.motion = d; car.motionAt = header.sessionTime; }
      });
      break;
    }
    case 'carTelemetry2': {
      parsed.packet.carTelemetry2Data.forEach((d, i) => {
        const car = state.cars[i];
        if (car) car.telemetry2 = d;
      });
      break;
    }
    case 'carStatus': {
      const startWindow = isRaceStartWindow(state);
      parsed.packet.carStatusData.forEach((s, i) => {
        const car = state.cars[i];
        if (!car) return;
        car.status = s;
        if (startWindow && car.startingTyre === null && s.visualTyreCompound !== 0) {
          car.startingTyre = { visualCompound: s.visualTyreCompound, source: 'estimated' };
        }
      });
      break;
    }
    case 'sessionHistory': {
      const car = state.cars[parsed.packet.carIdx];
      if (car) updateTimingFromHistory(car.timing, parsed.packet);
      const first = parsed.packet.tyreStintsHistoryData[0];
      if (car && first && first.tyreVisualCompound !== 0) {
        car.startingTyre = { visualCompound: first.tyreVisualCompound, source: 'received' };
      }
      break;
    }
    case 'event': {
      applyEvent(state, parsed.packet.event, header.sessionTime);
      state.events.push({ sessionTime: header.sessionTime, event: parsed.packet.event });
      if (state.events.length > EVENT_LOG_LIMIT) state.events.shift();
      break;
    }
  }
}

function applyEvent(state: RaceState, e: EventDetails, sessionTime: number): void {
  switch (e.code) {
    case 'FTLP':
      if (e.lapTime > 0) state.fastestLap = { carIndex: e.vehicleIdx, lapTime: e.lapTime, sessionTime };
      break;
    case 'SPTP': {
      const prev = state.speedTraps.get(e.vehicleIdx);
      if (e.speed > 0 && (!prev || e.speed > prev.speed)) state.speedTraps.set(e.vehicleIdx, { speed: e.speed, sessionTime });
      break;
    }
    case 'SCAR':
      if (e.eventType === SafetyCarEventType.Deployed) state.safetyCarPhase = 'deployed';
      else if (e.eventType === SafetyCarEventType.Returning) state.safetyCarPhase = 'returning';
      else state.safetyCarPhase = 'returned'; // 2 = Returned, 3 = Resume Race
      break;
    case 'RDFL':
      state.redFlag = { active: true, clearedBy: null };
      break;
    case 'LGOT':
    case 'SSTA':
      if (state.redFlag.active) state.redFlag = { active: false, clearedBy: e.code };
      break;
    case 'RTMT': {
      const car = state.cars[e.vehicleIdx];
      if (car) car.retirementReason = e.reason;
      break;
    }
    default:
      break;
  }
}
