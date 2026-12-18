import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTower, defaultTowerControls } from '../src/logic/tower.ts';
import { GapRefresh } from '../src/logic/gapRefresh.ts';
import { encodeLapData, encodeParticipants, encodeSession } from '../src/mock/encode.ts';
import { ResultStatus } from '../src/parser/constants.ts';
import { feed, newState } from './helpers.ts';

const participants = encodeParticipants([
  { name: 'VERSTAPPEN', teamId: 478, raceNumber: 3 },
  { name: 'RUSSELL', teamId: 476, raceNumber: 63 },
  { name: 'ALBON', teamId: 479, raceNumber: 23 },
]);
const session = encodeSession({ totalLaps: 50, trackLength: 5250, sessionType: 15, trackId: 31, safetyCarStatus: 0 }); // 25구간 × 210m

function lap(verDist: number, verGap: number, albDist: number, albGap: number, swap = false) {
  return encodeLapData([
    { carPosition: swap ? 3 : 2, currentLapNum: 10, lapDistance: verDist, deltaToCarInFrontInMS: verGap, totalDistance: 50_000 + verDist, resultStatus: ResultStatus.Active },
    { carPosition: 1, currentLapNum: 10, lapDistance: 1500, totalDistance: 51_500, resultStatus: ResultStatus.Active },
    { carPosition: swap ? 2 : 3, currentLapNum: 10, lapDistance: albDist, deltaToCarInFrontInMS: albGap, totalDistance: 50_000 + albDist, resultStatus: ResultStatus.Active },
  ]);
}
const gaps = (t: ReturnType<typeof buildTower>) => t.rows.map((r) => r.value.kind === 'gap' ? r.value.text : '-');

test('간격: 같은 계측 구간 안에서는 값을 붙잡고, 구간을 넘으면 새로 쓴다', () => {
  const g = new GapRefresh();
  const s = newState();
  feed(s, session, participants, lap(1000, 2200, 700, 500));
  let t = buildTower(s, defaultTowerControls); g.apply(s, t);
  assert.deepEqual(gaps(t), ['-', '+2.2', '+0.5']);
  // 같은 구간 (1000 → 1040, 840 경계는 이미 지남, 다음 경계 1050): 값이 바뀌어도 그대로
  feed(s, lap(1040, 2350, 720, 380));
  t = buildTower(s, defaultTowerControls); g.apply(s, t);
  assert.deepEqual(gaps(t), ['-', '+2.2', '+0.5']);
  // VER만 1050 경계를 넘음 → VER만 새 값
  feed(s, lap(1060, 2350, 730, 380));
  t = buildTower(s, defaultTowerControls); g.apply(s, t);
  assert.deepEqual(gaps(t), ['-', '+2.4', '+0.5']);
});

test('간격: 앞차가 바뀌면 (추월) 바로 새 값', () => {
  const g = new GapRefresh();
  const s = newState();
  feed(s, session, participants, lap(1000, 2200, 700, 500));
  g.apply(s, buildTower(s, defaultTowerControls));
  feed(s, lap(1001, 300, 1002, 1900, true));
  const t = buildTower(s, defaultTowerControls); g.apply(s, t);
  assert.deepEqual(t.rows.map((r) => r.code), ['RUS', 'ALB', 'VER']);
  assert.deepEqual(gaps(t), ['-', '+1.9', '+0.3']);
});
