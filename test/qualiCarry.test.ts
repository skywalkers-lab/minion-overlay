import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTower, defaultTowerControls, QualiCarryTracker } from '../src/logic/tower.ts';
import { ResultStatus } from '../src/parser/constants.ts';

const NAMES = ['NORRIS', 'PIASTRI', 'LECLERC', 'HAMILTON', 'RUSSELL', 'ANTONELLI', 'VERSTAPPEN', 'HADJAR', 'ALONSO', 'STROLL', 'GASLY', 'COLAPINTO'];

function state(sessionType: number, left: number, times: (number | null)[], finished = false): any {
  return {
    sessionTime: 100, sessionUID: 1n, redFlag: { active: false }, fastestLap: null, safetyCarSince: null, safetyCarPhase: null,
    session: { sessionType, sessionTimeLeft: left, safetyCarStatus: 0, marshalZones: [], totalLaps: 0 },
    cars: NAMES.map((name, i) => ({
      index: i,
      participant: { name, teamId: 0, raceNumber: i + 1 },
      lap: { carPosition: i + 1, resultStatus: finished ? ResultStatus.Finished : ResultStatus.Active, pitStatus: 0, driverStatus: 4, penalties: 0, numUnservedDriveThroughPens: 0, numUnservedStopGoPens: 0, totalWarnings: 0 },
      status: null,
      timing: times[i] ? { bestLapNum: 1, history: [{ lapMs: times[i] }], lastFinished: null } : { bestLapNum: 0, history: [], lastFinished: null },
    })),
  };
}

test('퀄리 단계 사이: Q1 끝 풀네임 최종 순서, 기록이 비어도 유지, Q2 시작 진출자 목록, Q3 시작 헤더만', () => {
  const tr = new QualiCarryTracker();
  // Q1 진행 중: 12대 중 뒤에서부터 빠름 → carry 없음
  const times = NAMES.map((_, i) => 80_000 - i * 100);
  let s = state(5, 300, times);
  assert.equal(tr.update(s), null);
  assert.equal(buildTower(s, defaultTowerControls).mode, 'qualifying');
  // 시계 0, 모두 들어옴 → 풀네임 최종 순서
  s = state(5, 0, times, true);
  let c = tr.update(s);
  assert.equal(c?.kind, 'final');
  let t = buildTower(s, defaultTowerControls, undefined, null, undefined, c);
  assert.equal(t.mode, 'names');
  assert.equal(t.rows[0]?.displayName, 'COLAPINTO');
  assert.equal(t.rows.some((r) => r.noTime), false);
  // 결과 화면: 같은 단계인데 기록이 비었다 → 그래도 같은 순서
  s = state(5, 0, NAMES.map(() => null));
  c = tr.update(s);
  assert.equal(c?.kind, 'final');
  assert.equal(buildTower(s, defaultTowerControls, undefined, null, undefined, c).rows[0]?.displayName, 'COLAPINTO');
  // Q2 시작, 모두 차고 → 헤더만 (카타르 Q2 14:12)
  s = state(6, 900, NAMES.map(() => null));
  s.cars.forEach((car: any) => { car.lap.driverStatus = 0; });
  assert.equal(tr.update(s)?.kind, 'header');
  // 한 대가 플라잉 랩 → Q1 진출자 풀네임 목록 (12대: 컷 11, 카타르 Q2 10:52)
  s.cars[0].lap.driverStatus = 1;
  c = tr.update(s);
  assert.equal(c?.kind, 'next');
  t = buildTower(s, defaultTowerControls, undefined, null, undefined, c);
  assert.equal(t.rows.length, 11);
  assert.deepEqual(t.rows.slice(0, 2).map((r) => r.position), [1, 2]);
  assert.equal(t.rows.some((r) => r.displayName === 'NORRIS'), false);
  // 첫 기록이 나오면 보통 퀄리 타워
  const q2 = NAMES.map(() => null) as (number | null)[]; q2[3] = 79_000;
  s = state(6, 800, q2);
  assert.equal(tr.update(s), null);
  // Q2 끝 → Q3 시작 → 헤더만
  tr.update(state(6, 0, NAMES.map((_, i) => 79_000 + i), true));
  s = state(7, 600, NAMES.map(() => null));
  c = tr.update(s);
  assert.equal(c?.kind, 'header');
  t = buildTower(s, defaultTowerControls, undefined, null, undefined, c);
  assert.equal(t.visible, true);
  assert.equal(t.rows.length, 0);
});

test('퀄리 단계가 끝난 뒤 게임의 돌아가기 타이머(시계 다시 5분, 기록 일부만)에도 최종 순서와 0:00 유지', () => {
  const tr = new QualiCarryTracker();
  const times = NAMES.map((_, i) => 80_000 - i * 100);
  tr.update(state(5, 120, times));
  tr.update(state(5, 0, times)); // 시계 0, 아직 달리는 차 있음
  const partial = NAMES.map(() => null) as (number | null)[]; partial[2] = 85_000;
  const s = state(5, 162, partial); // 인게임 퀄리 900초: Q1 2:42, VER만 기록
  const c = tr.update(s);
  assert.equal(c?.kind, 'final');
  const t = buildTower(s, defaultTowerControls, undefined, null, undefined, c);
  assert.equal(t.rows[0]?.displayName, 'COLAPINTO');
  assert.equal(t.clock?.text, '0:00');
});
