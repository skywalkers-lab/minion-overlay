import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTower, defaultTowerControls, FeatureEventTracker } from '../src/logic/tower.ts';
import { ResultStatus } from '../src/parser/constants.ts';

const NAMES = ['NORRIS', 'PIASTRI', 'LECLERC', 'HAMILTON', 'RUSSELL', 'ANTONELLI', 'VERSTAPPEN', 'HADJAR', 'ALONSO', 'STROLL', 'GASLY', 'COLAPINTO'];

function state(sessionType: number, t: number, times: (number | null)[]): any {
  return {
    sessionTime: t, sessionUID: 1n, redFlag: { active: false }, fastestLap: null, safetyCarSince: null, safetyCarPhase: null,
    session: { sessionType, sessionTimeLeft: 600, safetyCarStatus: 0, marshalZones: [], totalLaps: 0 },
    cars: NAMES.map((name, i) => ({
      index: i,
      participant: { name, teamId: 0, raceNumber: i + 1 },
      lap: { carPosition: i + 1, resultStatus: ResultStatus.Active, pitStatus: 0, driverStatus: 1, penalties: 0, numUnservedDriveThroughPens: 0, numUnservedStopGoPens: 0, totalWarnings: 0 },
      status: null,
      timing: times[i] ? { bestLapNum: 1, history: [{ lapMs: times[i] }], lastFinished: null } : { bestLapNum: 0, history: [], lastFinished: null },
    })),
  };
}
const finish = (s: any, i: number, lapMs: number, valid = true) => { s.cars[i].timing.lastFinished = { lapNum: 2, lapMs, valid, sessionTime: s.sessionTime, s1: 0, s2: 0, s3: 0, flying: true }; };

test('연습·퀄리: 방금 랩으로 1위면 행 확장 카드 (p1), 8초 뒤 사라짐', () => {
  const tr = new FeatureEventTracker();
  const times = NAMES.map((_, i) => 80_000 + i * 100);
  assert.equal(tr.update(state(1, 10, times)), null);
  // 6번째 차가 1위 기록 (게임 최고 랩은 같은 프레임에 반영)
  const t2 = [...times]; t2[5] = 79_000;
  let s = state(1, 20, t2); finish(s, 5, 79_000);
  assert.deepEqual(tr.update(s), { carIndex: 5, reason: 'p1' });
  const tower = buildTower(s, defaultTowerControls, undefined, null, undefined, null, tr.update(s));
  assert.equal(tower.feature?.reason, 'p1');
  assert.equal(tower.feature?.carIndex, 5);
  s = state(1, 29, t2); s.cars[5].timing.lastFinished = { lapNum: 2, lapMs: 79_000, valid: true, sessionTime: 20 };
  assert.equal(tr.update(s), null);
});

test('게임 최고 랩이 늦게 바뀌어도 기다렸다가 판단, 1위가 아닌 기록은 무시', () => {
  const tr = new FeatureEventTracker();
  const times = NAMES.map((_, i) => 80_000 + i * 100);
  tr.update(state(5, 10, times));
  let s = state(5, 20, times); finish(s, 3, 79_500);
  assert.equal(tr.update(s), null); // 아직 history 안 바뀜
  const t2 = [...times]; t2[3] = 79_500;
  s = state(5, 21, t2); s.cars[3].timing.lastFinished = { lapNum: 2, lapMs: 79_500, valid: true, sessionTime: 20 };
  assert.equal(tr.update(s)?.reason, 'p1');
  // 다른 차가 5위 기록 → 바뀌지 않음
  const t3 = [...t2]; t3[8] = 80_250;
  s = state(5, 23, t3); s.cars[3].timing.lastFinished = { lapNum: 2, lapMs: 79_500, valid: true, sessionTime: 20 }; finish(s, 8, 80_250);
  assert.equal(tr.update(s)?.carIndex, 3);
});

test('Q1: 탈락 구역에서 통과 마지막 자리로 올라오면 escape, 무효 랩은 무시', () => {
  const tr = new FeatureEventTracker();
  // 12대 → Q1 컷 11위. 12번째 차가 꼴찌
  const times = NAMES.map((_, i) => 80_000 + i * 100);
  tr.update(state(5, 10, times));
  let s = state(5, 20, times); finish(s, 11, 80_950, false);
  assert.equal(tr.update(s), null);
  const t2 = [...times]; t2[11] = 80_950; // 10위 기록(80_900 다음) → 11위
  s = state(5, 30, t2); finish(s, 11, 80_950);
  assert.deepEqual(tr.update(s), { carIndex: 11, reason: 'escape' });
  // 연습에서는 escape 없음
  const tr2 = new FeatureEventTracker();
  tr2.update(state(1, 10, times));
  s = state(1, 30, t2); finish(s, 11, 80_950);
  assert.equal(tr2.update(s), null);
});
