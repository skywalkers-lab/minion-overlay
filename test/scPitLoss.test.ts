import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScPitLossDirector, SC_PIT_LOSS } from '../src/logic/scPitLoss.ts';
import { createRaceState } from '../src/state/raceState.ts';

function state(time: number, sc: number, lane: { pit: number; ms: number } = { pit: 0, ms: 0 }) {
  const s = createRaceState() as any;
  s.sessionTime = time;
  s.session = { sessionType: 15, safetyCarStatus: sc };
  s.cars = [{ index: 0, lap: { carPosition: 1, pitStatus: lane.pit, pitLaneTimerActive: lane.pit ? 1 : 0, pitLaneTimeInLaneInMS: lane.ms } }];
  return s;
}

test('SC pit loss box: shows showDelayMs after SC/VSC starts, for holdMs; estimate from lane times, default 12s', () => {
  const d = new ScPitLossDirector();
  assert.equal(d.build(state(10, 0), false), null);
  assert.equal(d.build(state(11, 2), false), null); // VSC 시작
  const at = 11 + SC_PIT_LOSS.showDelayMs / 1000;
  assert.equal(d.build(state(at - 0.1, 2), false), null);
  assert.equal(d.build(state(at, 2), true), null); // 피트 스톱 타이머가 자리를 쓰는 동안은 미룸
  const vm = d.build(state(at + 1, 2), false)!;
  assert.equal(vm.value, '+12s');
  assert.equal(d.build(state(at + 1 + SC_PIT_LOSS.holdMs / 1000, 2), false), null);
  // 피트 레인 30초 기록 → 다음 세이프티카에서 +14s (30 × .45 = 13.5)
  d.build(state(200, 0, { pit: 1, ms: 30000 }), false);
  d.build(state(201, 0), false);
  d.build(state(210, 1), false);
  assert.equal(d.build(state(220, 1), false)!.value, '+14s');
});
