/**
 * 명세 구조체 그대로 패킷을 만드는 인코더.
 * Mock Telemetry와 테스트에서 "게임이 보낸 것과 같은 바이트"를 만들기 위해 사용한다.
 */
import { BinaryWriter } from '../parser/reader.ts';
import { CAR_COUNT, PACKET_FORMAT, PACKET_FORMAT_2025, PacketId, packetSizes } from '../parser/constants.ts';
import type { EventDetails, LapData, MarshalZone, ParticipantData } from '../parser/types.ts';

export interface HeaderInput {
  sessionUID?: bigint;
  sessionTime?: number;
  frameIdentifier?: number;
  playerCarIndex?: number;
  /** m_packetFormat. 기본 2026. 2025면 F1 25 기본 게임 배치(22대)로 쓴다 */
  format?: number;
}

const fmtOf = (h: HeaderInput): number => h.format ?? PACKET_FORMAT;
const carsOf = (h: HeaderInput): number => CAR_COUNT[fmtOf(h)] ?? 24;
const is2025 = (h: HeaderInput): boolean => fmtOf(h) === PACKET_FORMAT_2025;

function writeHeader(w: BinaryWriter, packetId: number, h: HeaderInput): void {
  w.u16(fmtOf(h)).u8(25).u8(1).u8(0).u8(1).u8(packetId);
  w.u64(h.sessionUID ?? 1n);
  w.f32(h.sessionTime ?? 0);
  w.u32(h.frameIdentifier ?? 0);
  w.u32(h.frameIdentifier ?? 0);
  w.u8(h.playerCarIndex ?? 0);
  w.u8(255);
}

function writeMinutesMs(w: BinaryWriter, ms: number): void {
  const minutes = Math.floor(ms / 60_000);
  w.u16(ms - minutes * 60_000);
  w.u8(minutes);
}

function size(id: number, h: HeaderInput = {}): number {
  const sizes = packetSizes(fmtOf(h));
  const s = sizes[id as keyof typeof sizes];
  if (s === undefined) throw new Error(`no size for packet ${id}`);
  return s;
}

export interface SessionInput extends HeaderInput {
  totalLaps: number;
  trackLength: number;
  sessionType: number;
  trackId: number;
  safetyCarStatus: number;
  marshalZones?: MarshalZone[];
  pitStopWindowIdealLap?: number;
  pitStopWindowLatestLap?: number;
  sector2LapDistanceStart?: number;
  sector3LapDistanceStart?: number;
  sessionTimeLeft?: number;
  sessionDuration?: number;
}

export function encodeSession(s: SessionInput): Buffer {
  const w = new BinaryWriter(size(PacketId.Session, s));
  writeHeader(w, PacketId.Session, s);
  w.u8(0).i8(30).i8(20).u8(s.totalLaps).u16(s.trackLength).u8(s.sessionType).i8(s.trackId).u8(0);
  w.u16(s.sessionTimeLeft ?? 3600).u16(s.sessionDuration ?? 7200).u8(80).u8(0).u8(0).u8(255).u8(0);
  const zones = s.marshalZones ?? [];
  w.u8(zones.length);
  for (let i = 0; i < 21; i++) {
    const z = zones[i];
    w.f32(z?.zoneStart ?? 0).i8(z?.zoneFlag ?? 0);
  }
  w.u8(s.safetyCarStatus).u8(0);
  w.u8(0).skip(64 * 8).u8(0).u8(0).skip(12);
  w.u8(s.pitStopWindowIdealLap ?? 0).u8(s.pitStopWindowLatestLap ?? 0).u8(0);
  // steering assist..ruleSet, timeOfDay, sessionLength, units, SC/VSC/RF 횟수, 설정 24개, 주말 구조
  w.skip(11).skip(4).skip(1).skip(4).skip(3).skip(24).skip(1).skip(12);
  w.f32(s.sector2LapDistanceStart ?? 0).f32(s.sector3LapDistanceStart ?? 0);
  // 나머지 필드는 0으로 둔다 (오버레이에서 사용하지 않음)
  return w.buf;
}

export function emptyLapData(): LapData {
  return {
    lastLapTimeInMS: 0,
    currentLapTimeInMS: 0,
    sector1TimeInMS: 0,
    sector2TimeInMS: 0,
    deltaToCarInFrontInMS: 0,
    deltaToRaceLeaderInMS: 0,
    lapDistance: 0,
    totalDistance: 0,
    safetyCarDelta: 0,
    carPosition: 0,
    currentLapNum: 0,
    pitStatus: 0,
    numPitStops: 0,
    sector: 0,
    currentLapInvalid: 0,
    penalties: 0,
    totalWarnings: 0,
    cornerCuttingWarnings: 0,
    numUnservedDriveThroughPens: 0,
    numUnservedStopGoPens: 0,
    gridPosition: 0,
    driverStatus: 0,
    resultStatus: 0,
    pitLaneTimerActive: 0,
    pitLaneTimeInLaneInMS: 0,
    pitStopTimerInMS: 0,
    pitStopShouldServePen: 0,
    speedTrapFastestSpeed: 0,
    speedTrapFastestLap: 255,
  };
}

export function encodeLapData(cars: Partial<LapData>[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.LapData, h));
  writeHeader(w, PacketId.LapData, h);
  for (let i = 0; i < carsOf(h); i++) {
    const d = { ...emptyLapData(), ...(cars[i] ?? {}) };
    w.u32(d.lastLapTimeInMS).u32(d.currentLapTimeInMS);
    writeMinutesMs(w, d.sector1TimeInMS);
    writeMinutesMs(w, d.sector2TimeInMS);
    writeMinutesMs(w, d.deltaToCarInFrontInMS);
    writeMinutesMs(w, d.deltaToRaceLeaderInMS);
    w.f32(d.lapDistance).f32(d.totalDistance).f32(d.safetyCarDelta);
    w.u8(d.carPosition).u8(d.currentLapNum).u8(d.pitStatus).u8(d.numPitStops).u8(d.sector);
    w.u8(d.currentLapInvalid).u8(d.penalties).u8(d.totalWarnings).u8(d.cornerCuttingWarnings);
    w.u8(d.numUnservedDriveThroughPens).u8(d.numUnservedStopGoPens).u8(d.gridPosition);
    w.u8(d.driverStatus).u8(d.resultStatus).u8(d.pitLaneTimerActive);
    w.u16(d.pitLaneTimeInLaneInMS).u16(d.pitStopTimerInMS).u8(d.pitStopShouldServePen);
    w.f32(d.speedTrapFastestSpeed).u8(d.speedTrapFastestLap);
  }
  w.u8(255).u8(255);
  return w.buf;
}

export type ParticipantInput = Pick<ParticipantData, 'name' | 'teamId' | 'raceNumber'> &
  Partial<Pick<ParticipantData, 'driverId' | 'aiControlled' | 'nationality'>>;

export function encodeParticipants(list: ParticipantInput[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.Participants, h));
  writeHeader(w, PacketId.Participants, h);
  w.u8(list.length);
  for (let i = 0; i < carsOf(h); i++) {
    const p = list[i];
    if (is2025(h)) w.u8(p?.aiControlled ?? 1).u8(p?.driverId ?? 0).u8(0).u8(p?.teamId ?? 0).u8(0);
    else w.u8(p?.aiControlled ?? 1).u16(p?.driverId ?? 0).u16(0).u16(p?.teamId ?? 0).u8(0);
    w.u8(p?.raceNumber ?? 0).u8(p?.nationality ?? 0).cstring(p?.name ?? '', 32);
    w.u8(1).u8(1).u16(0).u8(1).u8(0).skip(12);
  }
  return w.buf;
}

export interface CarStatusInput {
  visualTyreCompound: number;
  actualTyreCompound?: number;
  tyresAgeLaps?: number;
  ersStoreEnergy?: number;
  ersDeployMode?: number;
  ersHarvestedThisLapMGUK?: number;
  ersDeployLimit?: number;
  ersDeployedThisLap?: number;
  drsAllowed?: number;
}

export interface CarTelemetryInput {
  speed: number;
  throttle: number;
  brake: number;
  gear: number;
  engineRPM?: number;
  drs?: number;
}

/** Motion: 위치 x·z와 진행 방향만 채운다 */
export interface MotionInput { x: number; y?: number; z: number; yaw?: number }
export function encodeMotion(list: MotionInput[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.Motion, h));
  writeHeader(w, PacketId.Motion, h);
  for (let i = 0; i < carsOf(h); i++) {
    const c = list[i];
    w.f32(c?.x ?? 0).f32(c?.y ?? 0).f32(c?.z ?? 0);
    w.skip(3 * 4 + 6 * 2 + (is2025(h) ? 3 * 4 : 3 * 2));
    w.f32(c?.yaw ?? 0).skip(2 * 4);
  }
  return w.buf;
}

export interface CarTelemetry2Input {
  activeAeroMode: number;
  overtakeAvailable: number;
  overtakeActive: number;
}

export function encodeCarTelemetry2(list: CarTelemetry2Input[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.CarTelemetry2, h));
  writeHeader(w, PacketId.CarTelemetry2, h);
  for (let i = 0; i < carsOf(h); i++) {
    const c = list[i];
    w.u8(c?.activeAeroMode ?? 0).u8(1).u16(0).u8(c?.overtakeAvailable ?? 0).u8(c?.overtakeActive ?? 0).u16(0).u8(c ? 1 : 0).u8(0);
  }
  return w.buf;
}

export function encodeCarTelemetry(list: CarTelemetryInput[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.CarTelemetry, h));
  writeHeader(w, PacketId.CarTelemetry, h);
  for (let i = 0; i < carsOf(h); i++) {
    const c = list[i];
    w.u16(Math.round(c?.speed ?? 0)).f32(c?.throttle ?? 0).f32(0).f32(c?.brake ?? 0).u8(0).i8(c?.gear ?? 0);
    w.u16(c?.engineRPM ?? 0).u8(c?.drs ?? 0).u8(0).u16(0);
    w.skip(8).skip(8).skip(is2025(h) ? 2 : 1).skip(16).skip(4);
  }
  w.u8(255).u8(255).i8(0);
  return w.buf;
}

export function encodeCarStatus(list: CarStatusInput[], h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.CarStatus, h));
  writeHeader(w, PacketId.CarStatus, h);
  for (let i = 0; i < carsOf(h); i++) {
    const c = list[i];
    w.skip(5).skip(12).skip(4).u8(8).u8(c?.drsAllowed ?? 0).u16(0);
    w.u8(c?.actualTyreCompound ?? 0).u8(c?.visualTyreCompound ?? 0).u8(c?.tyresAgeLaps ?? 0).i8(0);
    w.skip(8).f32(c?.ersStoreEnergy ?? 0).u8(c?.ersDeployMode ?? 0).f32(c?.ersHarvestedThisLapMGUK ?? 0).f32(0);
    if (!is2025(h)) w.f32(c?.ersDeployLimit ?? 0); // 2025에는 한도 필드가 없다
    w.f32(c?.ersDeployedThisLap ?? 0).u8(0);
  }
  return w.buf;
}

export interface LapHistoryInput {
  lapMs: number;
  s1: number;
  s2: number;
  s3: number;
  /** 기본 true. false면 lapValidBitFlags = 0 */
  valid?: boolean;
}

export interface SessionHistoryInput extends HeaderInput {
  carIdx: number;
  stints: { endLap: number; visual: number; actual?: number }[];
  /** 랩타임만 (섹터 0). laps가 있으면 무시 */
  lapTimesMs?: number[];
  laps?: LapHistoryInput[];
  bestLapTimeLapNum?: number;
  bestSector1LapNum?: number;
  bestSector2LapNum?: number;
  bestSector3LapNum?: number;
}

export function encodeSessionHistory(s: SessionHistoryInput): Buffer {
  const w = new BinaryWriter(size(PacketId.SessionHistory, s));
  writeHeader(w, PacketId.SessionHistory, s);
  const laps: LapHistoryInput[] = s.laps ?? (s.lapTimesMs ?? []).map((lapMs) => ({ lapMs, s1: 0, s2: 0, s3: 0 }));
  w.u8(s.carIdx).u8(laps.length).u8(s.stints.length);
  w.u8(s.bestLapTimeLapNum ?? 0).u8(s.bestSector1LapNum ?? 0).u8(s.bestSector2LapNum ?? 0).u8(s.bestSector3LapNum ?? 0);
  for (let i = 0; i < 100; i++) {
    const l = laps[i];
    w.u32(l?.lapMs ?? 0);
    writeMinutesMs(w, l?.s1 ?? 0);
    writeMinutesMs(w, l?.s2 ?? 0);
    writeMinutesMs(w, l?.s3 ?? 0);
    w.u8(l ? (l.valid === false ? 0 : 0x0f) : 0);
  }
  for (let i = 0; i < 8; i++) {
    const st = s.stints[i];
    w.u8(st?.endLap ?? 0).u8(st?.actual ?? 0).u8(st?.visual ?? 0);
  }
  return w.buf;
}

export function encodeEvent(e: EventDetails, h: HeaderInput = {}): Buffer {
  const w = new BinaryWriter(size(PacketId.Event, h));
  writeHeader(w, PacketId.Event, h);
  const code = e.code === 'UNKNOWN' ? e.raw : e.code;
  w.buf.write(code.padEnd(4).slice(0, 4), w.position, 'ascii');
  w.skip(4);
  switch (e.code) {
    case 'FTLP': w.u8(e.vehicleIdx).f32(e.lapTime); break;
    case 'RTMT': w.u8(e.vehicleIdx).u8(e.reason); break;
    case 'DRSD': w.u8(e.reason); break;
    case 'TMPT': w.u8(e.vehicleIdx); break;
    case 'RCWN': w.u8(e.vehicleIdx); break;
    case 'PENA':
      w.u8(e.penaltyType).u8(e.infringementType).u8(e.vehicleIdx).u8(e.otherVehicleIdx);
      w.u8(e.time).u8(e.lapNum).u8(e.placesGained);
      break;
    case 'STLG': w.u8(e.numLights); break;
    case 'SCAR': w.u8(e.safetyCarType).u8(e.eventType); break;
    case 'COLL': w.u8(e.vehicle1Idx).u8(e.vehicle2Idx).u8(e.severity); break;
    case 'OVTK': w.u8(e.overtakingVehicleIdx).u8(e.beingOvertakenVehicleIdx); break;
    case 'SPTP':
      w.u8(e.vehicleIdx).f32(e.speed).u8(e.isOverallFastestInSession).u8(e.isDriverFastestInSession);
      w.u8(e.fastestVehicleIdxInSession).f32(e.fastestSpeedInSession);
      break;
    default: break;
  }
  return w.buf;
}
