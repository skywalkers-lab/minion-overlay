import { BinaryReader } from './reader.ts';
import { CAR_COUNT, ERS_DEPLOY_LIMIT_2025, HEADER_SIZE, PACKET_FORMAT_2025, PacketId, SUPPORTED_FORMATS, packetSizes } from './constants.ts';
import type {
  CarStatusData,
  CarTelemetryData,
  CarTelemetry2Data,
  CarTelemetry2Packet,
  CarMotionData,
  MotionPacket,
  CarTelemetryPacket,
  CarStatusPacket,
  EventDetails,
  EventPacket,
  LapData,
  LapDataPacket,
  ParsedPacket,
  PacketHeader,
  ParticipantData,
  ParticipantsPacket,
  SessionHistoryPacket,
  SessionPacket,
} from './types.ts';

export class PacketParseError extends Error {}

/** 분(minute) 파트와 ms 파트로 나뉜 시간을 ms로 합친다. (명세의 *MSPart / *MinutesPart 쌍) */
function minutesMs(r: BinaryReader): number {
  const ms = r.u16();
  const minutes = r.u8();
  return minutes * 60_000 + ms;
}

function carsOf(header: PacketHeader): number {
  return CAR_COUNT[header.packetFormat] ?? 24;
}

export function parseHeader(r: BinaryReader): PacketHeader {
  return {
    packetFormat: r.u16(),
    gameYear: r.u8(),
    gameMajorVersion: r.u8(),
    gameMinorVersion: r.u8(),
    packetVersion: r.u8(),
    packetId: r.u8(),
    sessionUID: r.u64(),
    sessionTime: r.f32(),
    frameIdentifier: r.u32(),
    overallFrameIdentifier: r.u32(),
    playerCarIndex: r.u8(),
    secondaryPlayerCarIndex: r.u8(),
  };
}

function parseSession(r: BinaryReader, header: PacketHeader): SessionPacket {
  const weather = r.u8();
  const trackTemperature = r.i8();
  const airTemperature = r.i8();
  const totalLaps = r.u8();
  const trackLength = r.u16();
  const sessionType = r.u8();
  const trackId = r.i8();
  const formula = r.u8();
  const sessionTimeLeft = r.u16();
  const sessionDuration = r.u16();
  const pitSpeedLimit = r.u8();
  const gamePaused = r.u8();
  const isSpectating = r.u8();
  const spectatorCarIndex = r.u8();
  r.u8(); // m_sliProNativeSupport
  const numMarshalZones = r.u8();
  const zones = [];
  for (let i = 0; i < 21; i++) {
    const zoneStart = r.f32();
    const zoneFlag = r.i8();
    if (i < numMarshalZones) zones.push({ zoneStart, zoneFlag });
  }
  const safetyCarStatus = r.u8();
  const networkGame = r.u8();
  r.u8(); // m_numWeatherForecastSamples
  r.skip(64 * 8); // m_weatherForecastSamples[64]
  r.u8(); // m_forecastAccuracy
  r.u8(); // m_aiDifficulty
  r.skip(4 * 3); // season/weekend/session link identifiers
  const pitStopWindowIdealLap = r.u8();
  const pitStopWindowLatestLap = r.u8();
  const pitStopRejoinPosition = r.u8();
  r.skip(11); // steering assist .. ruleSet
  r.u32(); // m_timeOfDay
  r.u8(); // m_sessionLength
  r.skip(4); // speed/temperature units
  const numSafetyCarPeriods = r.u8();
  const numVirtualSafetyCarPeriods = r.u8();
  const numRedFlagPeriods = r.u8();
  r.skip(24); // m_equalCarPerformance .. m_affectsLicenceLevelMP
  r.u8(); // m_numSessionsInWeekend
  r.skip(12); // m_weekendStructure[12]
  const sector2LapDistanceStart = r.f32();
  const sector3LapDistanceStart = r.f32();
  if (header.packetFormat !== PACKET_FORMAT_2025) parseSession2026Tail(r);
  return {
    header,
    weather,
    trackTemperature,
    airTemperature,
    totalLaps,
    trackLength,
    sessionType,
    trackId,
    formula,
    sessionTimeLeft,
    sessionDuration,
    pitSpeedLimit,
    gamePaused,
    isSpectating,
    spectatorCarIndex,
    marshalZones: zones,
    safetyCarStatus,
    networkGame,
    pitStopWindowIdealLap,
    pitStopWindowLatestLap,
    pitStopRejoinPosition,
    numSafetyCarPeriods,
    numVirtualSafetyCarPeriods,
    numRedFlagPeriods,
    sector2LapDistanceStart,
    sector3LapDistanceStart,
  };
}

/** 2026 시즌 팩에만 있는 Session 꼬리: 액티브 에어로·DRS 구역, 출발 반응 시간, 보조 설정 */
function parseSession2026Tail(r: BinaryReader): void {
  r.u8(); // m_activeAeroTrackStatus
  r.u8();
  r.skip(8 * 8); // m_activeAeroZonesFull[8]
  r.u8();
  r.skip(8 * 8); // m_activeAeroZonesPartial[8]
  r.u8();
  r.skip(4 * 8); // m_drsZones[4]
  r.f32(); // m_startReactionTime
  r.skip(5); // ABS, TC, hi-vis, colour blind, rewind prompt
}

function parseLapDataEntry(r: BinaryReader): LapData {
  return {
    lastLapTimeInMS: r.u32(),
    currentLapTimeInMS: r.u32(),
    sector1TimeInMS: minutesMs(r),
    sector2TimeInMS: minutesMs(r),
    deltaToCarInFrontInMS: minutesMs(r),
    deltaToRaceLeaderInMS: minutesMs(r),
    lapDistance: r.f32(),
    totalDistance: r.f32(),
    safetyCarDelta: r.f32(),
    carPosition: r.u8(),
    currentLapNum: r.u8(),
    pitStatus: r.u8(),
    numPitStops: r.u8(),
    sector: r.u8(),
    currentLapInvalid: r.u8(),
    penalties: r.u8(),
    totalWarnings: r.u8(),
    cornerCuttingWarnings: r.u8(),
    numUnservedDriveThroughPens: r.u8(),
    numUnservedStopGoPens: r.u8(),
    gridPosition: r.u8(),
    driverStatus: r.u8(),
    resultStatus: r.u8(),
    pitLaneTimerActive: r.u8(),
    pitLaneTimeInLaneInMS: r.u16(),
    pitStopTimerInMS: r.u16(),
    pitStopShouldServePen: r.u8(),
    speedTrapFastestSpeed: r.f32(),
    speedTrapFastestLap: r.u8(),
  };
}

function parseLapData(r: BinaryReader, header: PacketHeader): LapDataPacket {
  const lapData: LapData[] = [];
  for (let i = 0; i < carsOf(header); i++) lapData.push(parseLapDataEntry(r));
  return { header, lapData, timeTrialPBCarIdx: r.u8(), timeTrialRivalCarIdx: r.u8() };
}

function parseParticipant(r: BinaryReader, fmt: number): ParticipantData {
  const id = fmt === PACKET_FORMAT_2025 ? () => r.u8() : () => r.u16();
  const p = {
    aiControlled: r.u8(),
    driverId: id(),
    networkId: id(),
    teamId: id(),
    myTeam: r.u8(),
    raceNumber: r.u8(),
    nationality: r.u8(),
    name: r.cstring(32),
    yourTelemetry: r.u8(),
    showOnlineNames: r.u8(),
    techLevel: r.u16(),
    platform: r.u8(),
    numColours: r.u8(),
    liveryColours: [] as ParticipantData['liveryColours'],
  };
  for (let i = 0; i < 4; i++) {
    const c = { red: r.u8(), green: r.u8(), blue: r.u8() };
    if (i < p.numColours) p.liveryColours.push(c);
  }
  return p;
}

function parseParticipants(r: BinaryReader, header: PacketHeader): ParticipantsPacket {
  const numActiveCars = r.u8();
  const participants: ParticipantData[] = [];
  for (let i = 0; i < carsOf(header); i++) participants.push(parseParticipant(r, header.packetFormat));
  return { header, numActiveCars, participants };
}

function parseCarStatusEntry(r: BinaryReader, fmt: number): CarStatusData {
  r.u8(); // m_tractionControl
  r.u8(); // m_antiLockBrakes
  r.u8(); // m_fuelMix
  r.u8(); // m_frontBrakeBias
  const pitLimiterStatus = r.u8();
  r.skip(4 * 3); // fuel in tank, capacity, remaining laps
  r.skip(2 * 2); // max/idle RPM
  r.u8(); // m_maxGears
  const drsAllowed = r.u8();
  r.u16(); // m_drsActivationDistance
  const actualTyreCompound = r.u8();
  const visualTyreCompound = r.u8();
  const tyresAgeLaps = r.u8();
  const vehicleFiaFlags = r.i8();
  r.skip(4 * 2); // engine power ICE, MGU-K
  const ersStoreEnergy = r.f32();
  const ersDeployMode = r.u8(); // 0 none, 1 medium, 2 hotlap, 3 overtake
  const ersHarvestedThisLapMGUK = r.f32();
  const ersHarvestedThisLapMGUH = r.f32();
  // 2026: m_ersHarvestedLimitPerLap 자리. 2025 패킷에는 없어서 규정 한도(4 MJ)를 쓴다
  const ersDeployLimit = fmt === PACKET_FORMAT_2025 ? ERS_DEPLOY_LIMIT_2025 : r.f32();
  const ersDeployedThisLap = r.f32();
  r.u8(); // m_networkPaused
  return { ersStoreEnergy, ersDeployMode, ersHarvestedThisLapMGUK, ersHarvestedThisLapMGUH, ersDeployLimit, ersDeployedThisLap, pitLimiterStatus, drsAllowed, actualTyreCompound, visualTyreCompound, tyresAgeLaps, vehicleFiaFlags };
}

function parseCarTelemetryEntry(r: BinaryReader, fmt: number): CarTelemetryData {
  const speed = r.u16();
  const throttle = r.f32();
  const steer = r.f32();
  const brake = r.f32();
  r.u8(); // m_clutch
  const gear = r.i8();
  const engineRPM = r.u16();
  const drs = r.u8();
  const revLightsPercent = r.u8();
  r.u16(); // m_revLightsBitValue
  r.skip(2 * 4); // brakes temperature
  r.skip(4 + 4); // tyre surface / inner temperature
  if (fmt === PACKET_FORMAT_2025) r.u16(); else r.u8(); // engine temperature
  r.skip(4 * 4); // tyre pressure
  const surfaceType = [r.u8(), r.u8(), r.u8(), r.u8()]; // RL, RR, FL, FR
  return { speed, throttle, steer, brake, gear, engineRPM, drs, revLightsPercent, surfaceType };
}

function parseCarTelemetry(r: BinaryReader, header: PacketHeader): CarTelemetryPacket {
  const carTelemetryData: CarTelemetryData[] = [];
  for (let i = 0; i < carsOf(header); i++) carTelemetryData.push(parseCarTelemetryEntry(r, header.packetFormat));
  r.u8(); // m_mfdPanelIndex
  r.u8(); // m_mfdPanelIndexSecondaryPlayer
  r.i8(); // m_suggestedGear
  return { header, carTelemetryData };
}

function parseMotion(r: BinaryReader, header: PacketHeader): MotionPacket {
  const carMotionData: CarMotionData[] = [];
  const gForceBytes = header.packetFormat === PACKET_FORMAT_2025 ? 3 * 4 : 3 * 2; // 2025 float, 2026 int16
  for (let i = 0; i < carsOf(header); i++) {
    const worldPositionX = r.f32();
    const worldPositionY = r.f32();
    const worldPositionZ = r.f32();
    r.skip(3 * 4); // world velocity
    r.skip(6 * 2); // forward·right direction (int16)
    r.skip(gForceBytes); // g-force
    const yaw = r.f32();
    r.skip(2 * 4); // pitch, roll
    carMotionData.push({ worldPositionX, worldPositionY, worldPositionZ, yaw });
  }
  return { header, carMotionData };
}

function parseCarTelemetry2(r: BinaryReader, header: PacketHeader): CarTelemetry2Packet {
  const carTelemetry2Data: CarTelemetry2Data[] = [];
  for (let i = 0; i < carsOf(header); i++) {
    const activeAeroMode = r.u8();
    const activeAeroAvailable = r.u8();
    r.u16(); // m_activeAeroActivationDistance
    const overtakeAvailable = r.u8();
    const overtakeActive = r.u8();
    r.u16(); // m_overtakeActivationDistance
    const regulations2026 = r.u8();
    r.u8(); // m_drivingWrongWay
    carTelemetry2Data.push({ activeAeroMode, activeAeroAvailable, overtakeAvailable, overtakeActive, regulations2026 });
  }
  return { header, carTelemetry2Data };
}

function parseCarStatus(r: BinaryReader, header: PacketHeader): CarStatusPacket {
  const carStatusData: CarStatusData[] = [];
  for (let i = 0; i < carsOf(header); i++) carStatusData.push(parseCarStatusEntry(r, header.packetFormat));
  return { header, carStatusData };
}

function parseSessionHistory(r: BinaryReader, header: PacketHeader): SessionHistoryPacket {
  const carIdx = r.u8();
  const numLaps = r.u8();
  const numTyreStints = r.u8();
  const bestLapTimeLapNum = r.u8();
  const bestSector1LapNum = r.u8();
  const bestSector2LapNum = r.u8();
  const bestSector3LapNum = r.u8();
  const lapHistoryData = [];
  for (let i = 0; i < 100; i++) {
    const lap = {
      lapTimeInMS: r.u32(),
      sector1TimeInMS: minutesMs(r),
      sector2TimeInMS: minutesMs(r),
      sector3TimeInMS: minutesMs(r),
      lapValidBitFlags: r.u8(),
    };
    if (i < numLaps) lapHistoryData.push(lap);
  }
  const tyreStintsHistoryData = [];
  for (let i = 0; i < 8; i++) {
    const stint = { endLap: r.u8(), tyreActualCompound: r.u8(), tyreVisualCompound: r.u8() };
    if (i < numTyreStints) tyreStintsHistoryData.push(stint);
  }
  return {
    header,
    carIdx,
    numLaps,
    numTyreStints,
    bestLapTimeLapNum,
    bestSector1LapNum,
    bestSector2LapNum,
    bestSector3LapNum,
    lapHistoryData,
    tyreStintsHistoryData,
  };
}

function parseEventDetails(code: string, r: BinaryReader, fmt: number): EventDetails {
  switch (code) {
    case 'SSTA':
    case 'SEND':
    case 'DRSE':
    case 'CHQF':
    case 'LGOT':
    case 'RDFL':
    case 'PMDI':
    case 'OVEN':
    case 'OVDI':
      return { code };
    case 'FTLP':
      return { code, vehicleIdx: r.u8(), lapTime: r.f32() };
    case 'RTMT':
      return { code, vehicleIdx: r.u8(), reason: r.u8() };
    case 'DRSD':
      return { code, reason: r.u8() };
    case 'TMPT':
      return { code, vehicleIdx: r.u8() };
    case 'RCWN':
      return { code, vehicleIdx: r.u8() };
    case 'PENA':
      return {
        code,
        penaltyType: r.u8(),
        infringementType: r.u8(),
        vehicleIdx: r.u8(),
        otherVehicleIdx: r.u8(),
        time: r.u8(),
        lapNum: r.u8(),
        placesGained: r.u8(),
      };
    case 'SPTP':
      return {
        code,
        vehicleIdx: r.u8(),
        speed: r.f32(),
        isOverallFastestInSession: r.u8(),
        isDriverFastestInSession: r.u8(),
        fastestVehicleIdxInSession: r.u8(),
        fastestSpeedInSession: r.f32(),
      };
    case 'STLG':
      return { code, numLights: r.u8() };
    case 'DTSV':
      return { code, vehicleIdx: r.u8() };
    case 'SGSV':
      return { code, vehicleIdx: r.u8(), stopTime: r.f32() };
    case 'FLBK':
      return { code, flashbackFrameIdentifier: r.u32(), flashbackSessionTime: r.f32() };
    case 'BUTN':
      return { code, buttonStatus: r.u32() };
    case 'OVTK':
      return { code, overtakingVehicleIdx: r.u8(), beingOvertakenVehicleIdx: r.u8() };
    case 'SCAR':
      return { code, safetyCarType: r.u8(), eventType: r.u8() };
    case 'COLL':
      // 2025 COLL에는 severity가 없다 (0으로 둔다)
      return { code, vehicle1Idx: r.u8(), vehicle2Idx: r.u8(), severity: fmt === PACKET_FORMAT_2025 ? 0 : r.u8() };
    case 'PMEN':
      return { code, reason: r.u8() };
    default:
      return { code: 'UNKNOWN', raw: code };
  }
}

function parseEvent(r: BinaryReader, header: PacketHeader): EventPacket {
  const code = r.bytes(4).toString('ascii');
  return { header, event: parseEventDetails(code, r, header.packetFormat) };
}

/**
 * UDP 데이터그램 하나를 해석한다.
 * - 오버레이가 사용하지 않는 패킷 ID는 null을 돌려준다.
 * - 포맷은 2026(시즌 팩)과 2025(F1 25 기본)를 받는다. 다른 포맷이나 형식별 명세 크기와 다르면
 *   PacketParseError를 던진다. 추측해서 읽지 않는다.
 */
export function parsePacket(buf: Buffer): ParsedPacket | null {
  if (buf.length < HEADER_SIZE) throw new PacketParseError(`packet too short: ${buf.length} bytes`);
  const r = new BinaryReader(buf);
  const header = parseHeader(r);
  if (!(SUPPORTED_FORMATS as readonly number[]).includes(header.packetFormat)) {
    throw new PacketParseError(`unsupported packetFormat ${header.packetFormat} (expected ${SUPPORTED_FORMATS.join(' or ')})`);
  }
  const sizes = packetSizes(header.packetFormat);
  const expected = sizes[header.packetId as keyof typeof sizes];
  if (expected === undefined) return null;
  if (buf.length !== expected) {
    throw new PacketParseError(`packet ${header.packetId}: size ${buf.length} != spec ${expected}`);
  }
  let parsed: ParsedPacket | null;
  switch (header.packetId) {
    case PacketId.Motion:
      parsed = { kind: 'motion', packet: parseMotion(r, header) };
      break;
    case PacketId.Session:
      parsed = { kind: 'session', packet: parseSession(r, header) };
      break;
    case PacketId.LapData:
      parsed = { kind: 'lapData', packet: parseLapData(r, header) };
      break;
    case PacketId.Event:
      parsed = { kind: 'event', packet: parseEvent(r, header) };
      // 이벤트 세부 정보는 union이므로 남은 바이트를 건너뛴다
      r.skip(expected - r.position);
      break;
    case PacketId.Participants:
      parsed = { kind: 'participants', packet: parseParticipants(r, header) };
      break;
    case PacketId.CarTelemetry:
      parsed = { kind: 'carTelemetry', packet: parseCarTelemetry(r, header) };
      break;
    case PacketId.CarTelemetry2:
      parsed = { kind: 'carTelemetry2', packet: parseCarTelemetry2(r, header) };
      break;
    case PacketId.CarStatus:
      parsed = { kind: 'carStatus', packet: parseCarStatus(r, header) };
      break;
    case PacketId.SessionHistory:
      parsed = { kind: 'sessionHistory', packet: parseSessionHistory(r, header) };
      break;
    default:
      return null;
  }
  // 구조체 정의를 끝까지 읽었을 때 명세 크기와 정확히 일치해야 한다 (필드 누락/오프셋 오류 검출)
  if (r.position !== expected) {
    throw new PacketParseError(`packet ${header.packetId}: parsed ${r.position} bytes, spec ${expected}`);
  }
  return parsed;
}
