import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeEvent, encodeLapData, encodeParticipants, encodeSession } from '../src/mock/encode.ts';
import { ResultStatus } from '../src/parser/constants.ts';
import { OverlayEngine } from '../src/engine.ts';
import { feed, newState } from './helpers.ts';

const lap = (t: number, lapNum: number) => encodeLapData([
  { carPosition: 1, currentLapNum: lapNum, totalDistance: lapNum * 5000, resultStatus: ResultStatus.Active },
  { carPosition: 2, currentLapNum: lapNum, deltaToCarInFrontInMS: 800, totalDistance: lapNum * 5000 - 40, resultStatus: ResultStatus.Active },
], { sessionTime: t });

test('플래시백: 시계가 1초 넘게 뒤로 가면 그 뒤 이벤트·기록을 버린다', () => {
  const s = newState();
  feed(s, encodeSession({ totalLaps: 10, trackLength: 5000, sessionType: 15, trackId: 31, safetyCarStatus: 0, sessionTime: 100 }), lap(100, 3));
  feed(s, encodeEvent({ code: 'FTLP', vehicleIdx: 1, lapTime: 90.5 }, { sessionTime: 120 }), lap(130, 4));
  assert.equal(s.events.length, 1);
  assert.ok(s.fastestLap);
  feed(s, lap(130.4, 4)); // 순서 섞임 정도는 무시
  assert.equal(s.flashback.count, 0);
  feed(s, lap(110, 3));
  assert.equal(s.flashback.count, 1);
  assert.equal(s.flashback.to, 110);
  assert.equal(s.events.length, 0);
  assert.equal(s.fastestLap, null);
});

test('플래시백: 엔진이 그래픽 디렉터를 새로 만든다', () => {
  const e = new OverlayEngine();
  e.ingest(encodeSession({ totalLaps: 10, trackLength: 5000, sessionType: 15, trackId: 31, safetyCarStatus: 0, sessionTime: 100 }));
  e.ingest(encodeParticipants([{ name: 'VERSTAPPEN', teamId: 478, raceNumber: 3 }, { name: 'RUSSELL', teamId: 476, raceNumber: 63 }], { sessionTime: 100 }));
  e.ingest(lap(100, 3));
  e.viewModel();
  e.ingest(lap(140, 4));
  e.viewModel();
  e.ingest(lap(120, 3));
  e.viewModel();
  assert.equal(e.flashbackDiag.count, 1);
  assert.deepEqual(e.flashbackDiag.last, { from: 140, to: 120 });
  e.stop();
});
