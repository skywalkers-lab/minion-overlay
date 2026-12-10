import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PitStopTimerDirector, PIT_STOP_TIMER } from '../src/logic/pitStopTimer.ts';
import { createRaceState } from '../src/state/raceState.ts';

function state(time: number, cars: Array<{ pos: number; pit: number; lane: number; stop: number }>) {
  const s = createRaceState() as any;
  s.sessionTime = time;
  s.session = { sessionType: 15 };
  s.cars = cars.map((c, i) => ({
    index: i,
    participant: { name: `DRIVER${i}`, teamId: 0, raceNumber: i + 1 },
    lap: { carPosition: c.pos, pitStatus: c.pit, pitLaneTimerActive: c.pit ? 1 : 0, pitLaneTimeInLaneInMS: c.lane, pitStopTimerInMS: c.stop },
  }));
  return s;
}

test('pit stop timer: lane time, then stop time, hold after exit, then gone', () => {
  const d = new PitStopTimerDirector();
  assert.equal(d.build(state(10, [{ pos: 1, pit: 0, lane: 0, stop: 0 }])), null);
  let vm = d.build(state(11, [{ pos: 1, pit: 1, lane: 9000, stop: 0 }]))!;
  assert.equal(vm.label, 'IN PIT');
  assert.equal(vm.time, '9.0');
  vm = d.build(state(12, [{ pos: 1, pit: 2, lane: 10000, stop: 1200 }]))!;
  assert.equal(vm.label, 'STOP');
  assert.equal(vm.time, '1.2');
  vm = d.build(state(14, [{ pos: 1, pit: 1, lane: 12000, stop: 2600 }]))!;
  assert.deepEqual([vm.label, vm.time], ['STOP', '2.6']);
  const held = d.build(state(15, [{ pos: 1, pit: 0, lane: 0, stop: 0 }]))!;
  assert.deepEqual([held.label, held.time, held.id], ['STOP', '2.6', vm.id]);
  assert.equal(d.build(state(15 + PIT_STOP_TIMER.holdMs / 1000 + 0.1, [{ pos: 1, pit: 0, lane: 0, stop: 0 }])), null);
});

test('pit stop timer: picks the highest-placed car in the lane and sticks with it', () => {
  const d = new PitStopTimerDirector();
  let vm = d.build(state(10, [{ pos: 5, pit: 1, lane: 1000, stop: 0 }, { pos: 9, pit: 1, lane: 2000, stop: 0 }]))!;
  assert.equal(vm.position, 5);
  vm = d.build(state(11, [{ pos: 5, pit: 1, lane: 2000, stop: 0 }, { pos: 2, pit: 1, lane: 100, stop: 0 }]))!;
  assert.equal(vm.position, 5);
});
