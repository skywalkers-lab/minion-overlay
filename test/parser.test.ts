import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePacket, PacketParseError } from '../src/parser/packets.ts';
import {
  encodeCarStatus,
  encodeEvent,
  encodeLapData,
  encodeMotion,
  encodeParticipants,
  encodeSession,
  encodeSessionHistory,
} from '../src/mock/encode.ts';
import { SafetyCarStatus, ZoneFlag } from '../src/parser/constants.ts';

test('session packet: 명세 크기(926)와 주요 필드', () => {
  const buf = encodeSession({
    totalLaps: 50,
    trackLength: 6201,
    sessionType: 15,
    trackId: 31,
    safetyCarStatus: SafetyCarStatus.Virtual,
    marshalZones: [
      { zoneStart: 0, zoneFlag: ZoneFlag.Green },
      { zoneStart: 0.4, zoneFlag: ZoneFlag.Yellow },
    ],
    pitStopWindowIdealLap: 22,
    pitStopWindowLatestLap: 28,
    sector2LapDistanceStart: 1800.5,
    sector3LapDistanceStart: 3400.25,
  });
  assert.equal(buf.length, 926);
  const p = parsePacket(buf);
  assert.equal(p?.kind, 'session');
  if (p?.kind !== 'session') return;
  assert.equal(p.packet.totalLaps, 50);
  assert.equal(p.packet.trackLength, 6201);
  assert.equal(p.packet.trackId, 31);
  assert.equal(p.packet.safetyCarStatus, SafetyCarStatus.Virtual);
  assert.equal(p.packet.marshalZones.length, 2);
  assert.equal(p.packet.marshalZones[1]?.zoneFlag, ZoneFlag.Yellow);
  assert.ok(Math.abs((p.packet.marshalZones[1]?.zoneStart ?? 0) - 0.4) < 1e-6);
  assert.equal(p.packet.pitStopWindowIdealLap, 22);
  assert.equal(p.packet.pitStopWindowLatestLap, 28);
  assert.equal(p.packet.sector2LapDistanceStart, 1800.5);
  assert.equal(p.packet.sector3LapDistanceStart, 3400.25);
});

test('lap data packet: 24대, 분/ms 분할 시간 합치기', () => {
  const buf = encodeLapData([
    { carPosition: 2, currentLapNum: 5, deltaToCarInFrontInMS: 61_234, deltaToRaceLeaderInMS: 1_500, gridPosition: 7, numPitStops: 1, resultStatus: 2 },
  ]);
  assert.equal(buf.length, 1399);
  const p = parsePacket(buf);
  assert.equal(p?.kind, 'lapData');
  if (p?.kind !== 'lapData') return;
  assert.equal(p.packet.lapData.length, 24);
  const c = p.packet.lapData[0]!;
  assert.equal(c.carPosition, 2);
  assert.equal(c.currentLapNum, 5);
  assert.equal(c.deltaToCarInFrontInMS, 61_234);
  assert.equal(c.deltaToRaceLeaderInMS, 1_500);
  assert.equal(c.gridPosition, 7);
  assert.equal(c.numPitStops, 1);
  assert.equal(c.resultStatus, 2);
  assert.equal(c.speedTrapFastestLap, 255);
});

test('participants packet: 이름(UTF-8, null 종료), 팀, 넘버', () => {
  const buf = encodeParticipants([
    { name: 'VERSTAPPEN', teamId: 478, raceNumber: 3 },
    { name: 'HÜLKENBERG', teamId: 485, raceNumber: 27 },
  ]);
  assert.equal(buf.length, 1470);
  const p = parsePacket(buf);
  if (p?.kind !== 'participants') return assert.fail('wrong kind');
  assert.equal(p.packet.numActiveCars, 2);
  assert.equal(p.packet.participants[0]?.name, 'VERSTAPPEN');
  assert.equal(p.packet.participants[1]?.name, 'HÜLKENBERG');
  assert.equal(p.packet.participants[1]?.teamId, 485);
  assert.equal(p.packet.participants[0]?.raceNumber, 3);
});

test('car status packet: 타이어 컴파운드와 사용 랩', () => {
  const buf = encodeCarStatus([{ visualTyreCompound: 17, actualTyreCompound: 19, tyresAgeLaps: 12 }]);
  assert.equal(buf.length, 1445);
  const p = parsePacket(buf);
  if (p?.kind !== 'carStatus') return assert.fail('wrong kind');
  assert.equal(p.packet.carStatusData[0]?.visualTyreCompound, 17);
  assert.equal(p.packet.carStatusData[0]?.actualTyreCompound, 19);
  assert.equal(p.packet.carStatusData[0]?.tyresAgeLaps, 12);
});

test('car status packet: ERS 이번 랩 회수·한도·배치 (헤일로 RECHARGE/DEPLOY)', () => {
  const buf = encodeCarStatus([{ visualTyreCompound: 16, ersStoreEnergy: 3e6, ersHarvestedThisLapMGUK: 1e6, ersDeployLimit: 4e6, ersDeployedThisLap: 1e6 }]);
  assert.equal(buf.length, 1445);
  const p = parsePacket(buf);
  if (p?.kind !== 'carStatus') return assert.fail('wrong kind');
  const s = p.packet.carStatusData[0]!;
  assert.equal(s.ersStoreEnergy, 3e6);
  assert.equal(s.ersHarvestedThisLapMGUK, 1e6);
  assert.equal(s.ersDeployLimit, 4e6);
  assert.equal(s.ersDeployedThisLap, 1e6);
});

test('session history packet: 스틴트', () => {
  const buf = encodeSessionHistory({ carIdx: 4, stints: [{ endLap: 20, visual: 16 }, { endLap: 255, visual: 18 }], lapTimesMs: [99_000, 98_500] });
  assert.equal(buf.length, 1460);
  const p = parsePacket(buf);
  if (p?.kind !== 'sessionHistory') return assert.fail('wrong kind');
  assert.equal(p.packet.carIdx, 4);
  assert.deepEqual(p.packet.tyreStintsHistoryData.map((s) => s.tyreVisualCompound), [16, 18]);
  assert.deepEqual(p.packet.lapHistoryData.map((l) => l.lapTimeInMS), [99_000, 98_500]);
});

test('event packet: SCAR / RTMT / PENA', () => {
  const sc = parsePacket(encodeEvent({ code: 'SCAR', safetyCarType: 1, eventType: 1 }));
  assert.deepEqual(sc?.kind === 'event' && sc.packet.event, { code: 'SCAR', safetyCarType: 1, eventType: 1 });
  const rt = parsePacket(encodeEvent({ code: 'RTMT', vehicleIdx: 9, reason: 3 }));
  assert.deepEqual(rt?.kind === 'event' && rt.packet.event, { code: 'RTMT', vehicleIdx: 9, reason: 3 });
  const pen = parsePacket(
    encodeEvent({ code: 'PENA', penaltyType: 1, infringementType: 7, vehicleIdx: 2, otherVehicleIdx: 255, time: 10, lapNum: 12, placesGained: 0 }),
  );
  assert.equal(pen?.kind === 'event' && pen.packet.event.code, 'PENA');
});

test('사용하지 않는 패킷 ID는 null', () => {
  const buf = Buffer.alloc(1133);
  buf.writeUInt16LE(2026, 0);
  buf.writeUInt8(5, 6); // CarSetups
  assert.equal(parsePacket(buf), null);
});

test('Motion 패킷: 차별 월드 좌표 (명세 1325바이트, 차 한 대 54바이트)', () => {
  const buf = encodeMotion([{ x: 12.5, z: -40 }, { x: -3, y: 2, z: 7, yaw: 1.5 }]);
  assert.equal(buf.length, 1325);
  const p = parsePacket(buf)!;
  assert.equal(p.kind, 'motion');
  if (p.kind !== 'motion') return;
  assert.equal(p.packet.carMotionData.length, 24);
  assert.equal(p.packet.carMotionData[0]!.worldPositionX, 12.5);
  assert.equal(p.packet.carMotionData[0]!.worldPositionZ, -40);
  assert.equal(p.packet.carMotionData[1]!.worldPositionY, 2);
  assert.equal(p.packet.carMotionData[1]!.yaw, 1.5);
});

test('포맷이나 크기가 명세와 다르면 에러 (추측해서 읽지 않음)', () => {
  const buf = encodeLapData([]);
  const wrongFormat = Buffer.from(buf);
  wrongFormat.writeUInt16LE(2025, 0);
  assert.throws(() => parsePacket(wrongFormat), PacketParseError);
  assert.throws(() => parsePacket(buf.subarray(0, 1300)), PacketParseError);
  assert.throws(() => parsePacket(Buffer.alloc(10)), PacketParseError);
});
