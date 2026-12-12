/** F1 25 2026 Season Pack UDP 명세 상수 (Data Output from F1 25: 2026 Season Pack v1.2) */

export const PACKET_FORMAT = 2026;
export const MAX_CARS = 24;
export const HEADER_SIZE = 29;

export const PacketId = {
  Motion: 0,
  Session: 1,
  LapData: 2,
  Event: 3,
  Participants: 4,
  CarSetups: 5,
  CarTelemetry: 6,
  CarStatus: 7,
  FinalClassification: 8,
  LobbyInfo: 9,
  CarDamage: 10,
  SessionHistory: 11,
  TyreSets: 12,
  MotionEx: 13,
  TimeTrial: 14,
  LapPositions: 15,
  CarTelemetry2: 16,
} as const;
export type PacketIdValue = (typeof PacketId)[keyof typeof PacketId];

/** 명세에 적힌 패킷 크기 (바이트). 파서가 크기를 검증하는 데 사용한다. */
export const PacketSize: Partial<Record<PacketIdValue, number>> = {
  [PacketId.Motion]: 1325,
  [PacketId.Session]: 926,
  [PacketId.LapData]: 1399,
  [PacketId.Event]: 45,
  [PacketId.Participants]: 1470,
  [PacketId.CarTelemetry]: 1448,
  [PacketId.CarTelemetry2]: 269,
  [PacketId.CarStatus]: 1445,
  [PacketId.SessionHistory]: 1460,
};

/** Session.m_safetyCarStatus */
export const SafetyCarStatus = { None: 0, Full: 1, Virtual: 2, FormationLap: 3 } as const;

/** MarshalZone.m_zoneFlag */
export const ZoneFlag = { Unknown: -1, None: 0, Green: 1, Blue: 2, Yellow: 3 } as const;

/** LapData.m_resultStatus */
export const ResultStatus = {
  Invalid: 0,
  Inactive: 1,
  Active: 2,
  Finished: 3,
  DidNotFinish: 4,
  Disqualified: 5,
  NotClassified: 6,
  Retired: 7,
} as const;

/** LapData.m_pitStatus */
export const PitStatus = { None: 0, Pitting: 1, InPitArea: 2 } as const;

/** 시각 타이어 컴파운드 (F1 Modern). CarStatus.m_visualTyreCompound */
export const VisualCompound = { Soft: 16, Medium: 17, Hard: 18, Inter: 7, Wet: 8 } as const;

/** Event.SafetyCar.eventType */
export const SafetyCarEventType = { Deployed: 0, Returning: 1, Returned: 2 } as const;

/** Session types (부록) */
export const SessionType = { Unknown: 0, Race: 15, Race2: 16, Race3: 17 } as const;
