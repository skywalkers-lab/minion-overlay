/**
 * 파서 출력 타입. 필드 이름은 명세의 m_ 접두사를 뺀 camelCase를 사용한다.
 * 여기 있는 값은 모두 게임이 보낸 "수신된" 값이다. 계산/추정 값은 상위 계층에서 만든다.
 */

export interface PacketHeader {
  packetFormat: number;
  gameYear: number;
  gameMajorVersion: number;
  gameMinorVersion: number;
  packetVersion: number;
  packetId: number;
  sessionUID: bigint;
  sessionTime: number;
  frameIdentifier: number;
  overallFrameIdentifier: number;
  playerCarIndex: number;
  secondaryPlayerCarIndex: number;
}

export interface MarshalZone {
  zoneStart: number;
  zoneFlag: number;
}

/** Session 패킷 중 오버레이에 필요한 필드만 담는다. 나머지는 크기 계산을 위해 건너뛴다. */
export interface SessionPacket {
  header: PacketHeader;
  weather: number;
  trackTemperature: number;
  airTemperature: number;
  totalLaps: number;
  trackLength: number;
  sessionType: number;
  trackId: number;
  formula: number;
  sessionTimeLeft: number;
  sessionDuration: number;
  pitSpeedLimit: number;
  gamePaused: number;
  isSpectating: number;
  spectatorCarIndex: number;
  marshalZones: MarshalZone[];
  safetyCarStatus: number;
  networkGame: number;
  pitStopWindowIdealLap: number;
  pitStopWindowLatestLap: number;
  pitStopRejoinPosition: number;
  numSafetyCarPeriods: number;
  numVirtualSafetyCarPeriods: number;
  numRedFlagPeriods: number;
  sector2LapDistanceStart: number;
  sector3LapDistanceStart: number;
}

export interface LapData {
  lastLapTimeInMS: number;
  currentLapTimeInMS: number;
  sector1TimeInMS: number;
  sector2TimeInMS: number;
  deltaToCarInFrontInMS: number;
  deltaToRaceLeaderInMS: number;
  lapDistance: number;
  totalDistance: number;
  safetyCarDelta: number;
  carPosition: number;
  currentLapNum: number;
  pitStatus: number;
  numPitStops: number;
  sector: number;
  currentLapInvalid: number;
  penalties: number;
  totalWarnings: number;
  cornerCuttingWarnings: number;
  numUnservedDriveThroughPens: number;
  numUnservedStopGoPens: number;
  gridPosition: number;
  driverStatus: number;
  resultStatus: number;
  pitLaneTimerActive: number;
  pitLaneTimeInLaneInMS: number;
  pitStopTimerInMS: number;
  pitStopShouldServePen: number;
  speedTrapFastestSpeed: number;
  speedTrapFastestLap: number;
}

export interface LapDataPacket {
  header: PacketHeader;
  lapData: LapData[];
  timeTrialPBCarIdx: number;
  timeTrialRivalCarIdx: number;
}

export interface LiveryColour {
  red: number;
  green: number;
  blue: number;
}

export interface ParticipantData {
  aiControlled: number;
  driverId: number;
  networkId: number;
  teamId: number;
  myTeam: number;
  raceNumber: number;
  nationality: number;
  name: string;
  yourTelemetry: number;
  showOnlineNames: number;
  techLevel: number;
  platform: number;
  numColours: number;
  liveryColours: LiveryColour[];
}

export interface ParticipantsPacket {
  header: PacketHeader;
  numActiveCars: number;
  participants: ParticipantData[];
}

/** Car Status 중 오버레이에 쓰는 필드 */
export interface CarTelemetryData {
  /** km/h */
  speed: number;
  /** 0..1 */
  throttle: number;
  steer: number;
  /** 0..1 */
  brake: number;
  /** 1-8, N=0, R=-1 */
  gear: number;
  engineRPM: number;
  drs: number;
  revLightsPercent: number;
  /** 바퀴별 노면 (0 아스팔트, 1 연석, 2 콘크리트, 3 바위, 4 자갈, 5 진흙, 6 모래, 7 잔디, 8 물, 9 자갈길, 10 금속, 11 홈 파인 노면) */
  surfaceType?: number[];
}

export interface CarTelemetryPacket {
  header: PacketHeader;
  carTelemetryData: CarTelemetryData[];
}

/** 2026 규정용 추가 텔레메트리 (Car Telemetry 2) */
export interface CarTelemetry2Data {
  /** 0 = 코너 모드, 1 = 직선 모드 */
  activeAeroMode: number;
  activeAeroAvailable: number;
  overtakeAvailable: number;
  overtakeActive: number;
  regulations2026: number;
}

/** Motion 패킷 차 한 대 (54바이트). 트랙 지도에 위치만 쓴다 */
export interface CarMotionData {
  worldPositionX: number;
  worldPositionY: number;
  worldPositionZ: number;
  yaw: number;
}
export interface MotionPacket {
  header: PacketHeader;
  carMotionData: CarMotionData[];
}

export interface CarTelemetry2Packet {
  header: PacketHeader;
  carTelemetry2Data: CarTelemetry2Data[];
}

export interface CarStatusData {
  /** ERS 저장 에너지 (J). 멀티플레이에서 상대가 Restricted면 0 */
  ersStoreEnergy: number;
  /** ERS 배치 모드: 0 none, 1 medium, 2 hotlap, 3 overtake */
  ersDeployMode?: number;
  /** 이번 랩 회수량 (J), MGU-K / MGU-H */
  ersHarvestedThisLapMGUK?: number;
  ersHarvestedThisLapMGUH?: number;
  /** 랩당 배치 한도 (J). 0이면 모름 */
  ersDeployLimit?: number;
  /** 이번 랩 배치량 (J) */
  ersDeployedThisLap?: number;
  pitLimiterStatus: number;
  drsAllowed: number;
  actualTyreCompound: number;
  visualTyreCompound: number;
  tyresAgeLaps: number;
  vehicleFiaFlags: number;
}

export interface CarStatusPacket {
  header: PacketHeader;
  carStatusData: CarStatusData[];
}

export interface LapHistoryData {
  lapTimeInMS: number;
  sector1TimeInMS: number;
  sector2TimeInMS: number;
  sector3TimeInMS: number;
  lapValidBitFlags: number;
}

export interface TyreStintHistoryData {
  endLap: number;
  tyreActualCompound: number;
  tyreVisualCompound: number;
}

export interface SessionHistoryPacket {
  header: PacketHeader;
  carIdx: number;
  numLaps: number;
  numTyreStints: number;
  bestLapTimeLapNum: number;
  bestSector1LapNum: number;
  bestSector2LapNum: number;
  bestSector3LapNum: number;
  lapHistoryData: LapHistoryData[];
  tyreStintsHistoryData: TyreStintHistoryData[];
}

export type EventDetails =
  | { code: 'SSTA' }
  | { code: 'SEND' }
  | { code: 'FTLP'; vehicleIdx: number; lapTime: number }
  | { code: 'RTMT'; vehicleIdx: number; reason: number }
  | { code: 'DRSE' }
  | { code: 'DRSD'; reason: number }
  | { code: 'TMPT'; vehicleIdx: number }
  | { code: 'CHQF' }
  | { code: 'RCWN'; vehicleIdx: number }
  | {
      code: 'PENA';
      penaltyType: number;
      infringementType: number;
      vehicleIdx: number;
      otherVehicleIdx: number;
      time: number;
      lapNum: number;
      placesGained: number;
    }
  | {
      code: 'SPTP';
      vehicleIdx: number;
      speed: number;
      isOverallFastestInSession: number;
      isDriverFastestInSession: number;
      fastestVehicleIdxInSession: number;
      fastestSpeedInSession: number;
    }
  | { code: 'STLG'; numLights: number }
  | { code: 'LGOT' }
  | { code: 'DTSV'; vehicleIdx: number }
  | { code: 'SGSV'; vehicleIdx: number; stopTime: number }
  | { code: 'FLBK'; flashbackFrameIdentifier: number; flashbackSessionTime: number }
  | { code: 'BUTN'; buttonStatus: number }
  | { code: 'RDFL' }
  | { code: 'OVTK'; overtakingVehicleIdx: number; beingOvertakenVehicleIdx: number }
  | { code: 'SCAR'; safetyCarType: number; eventType: number }
  | { code: 'COLL'; vehicle1Idx: number; vehicle2Idx: number; severity: number }
  | { code: 'PMEN'; reason: number }
  | { code: 'PMDI' }
  | { code: 'OVEN' }
  | { code: 'OVDI' }
  | { code: 'UNKNOWN'; raw: string };

export interface EventPacket {
  header: PacketHeader;
  event: EventDetails;
}

export type ParsedPacket =
  | { kind: 'session'; packet: SessionPacket }
  | { kind: 'motion'; packet: MotionPacket }
  | { kind: 'lapData'; packet: LapDataPacket }
  | { kind: 'event'; packet: EventPacket }
  | { kind: 'participants'; packet: ParticipantsPacket }
  | { kind: 'carStatus'; packet: CarStatusPacket }
  | { kind: 'carTelemetry'; packet: CarTelemetryPacket }
  | { kind: 'carTelemetry2'; packet: CarTelemetry2Packet }
  | { kind: 'sessionHistory'; packet: SessionHistoryPacket };
