import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PitStopTimerDirector, PIT_STOP_TIMER } from '../src/logic/pitStopTimer.ts';
import { createRaceState } from '../src/state/raceState.ts';

/** 기존 한 대 테스트: 쌓인 목록의 첫 칸 */
class One { d = new PitStopTimerDirector(); build(s: any) { return this.d.build(s)?.[0] ?? null; } }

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

test('pit stop timer: lane time, STOP TIME after the stop, final lane time with 3 decimals, then gone (Mexico)', () => {
  const d = new One();
  assert.equal(d.build(state(10, [{ pos: 1, pit: 0, lane: 0, stop: 0 }])), null);
  let vm = d.build(state(11, [{ pos: 1, pit: 1, lane: 9000, stop: 0 }]))!;
  assert.deepEqual([vm.label, vm.time], ['IN PIT', '9.0']);
  vm = d.build(state(12, [{ pos: 1, pit: 2, lane: 10000, stop: 1200 }]))!;
  assert.deepEqual([vm.label, vm.time], ['IN PIT', '10.0']);
  vm = d.build(state(14, [{ pos: 1, pit: 1, lane: 12000, stop: 2500 }]))!;
  assert.deepEqual([vm.label, vm.time], ['STOP TIME', '2.5']);
  vm = d.build(state(14 + PIT_STOP_TIMER.stopShowMs / 1000 + 0.5, [{ pos: 1, pit: 1, lane: 28905, stop: 2500 }]))!;
  assert.deepEqual([vm.label, vm.time], ['IN PIT', '28.9']);
  const held = d.build(state(19, [{ pos: 1, pit: 0, lane: 0, stop: 0 }]))!;
  assert.deepEqual([held.label, held.time, held.id], ['IN PIT', '28.905', vm.id]);
  assert.equal(d.build(state(19 + PIT_STOP_TIMER.holdMs / 1000 + 0.1, [{ pos: 1, pit: 0, lane: 0, stop: 0 }])), null);
});

test('pit stop timer: picks the highest-placed car in the lane and sticks with it', () => {
  const d = new One();
  let vm = d.build(state(10, [{ pos: 5, pit: 1, lane: 1000, stop: 0 }, { pos: 9, pit: 1, lane: 2000, stop: 0 }]))!;
  assert.equal(vm.position, 5);
  vm = d.build(state(11, [{ pos: 5, pit: 1, lane: 2000, stop: 0 }, { pos: 2, pit: 1, lane: 100, stop: 0 }]))!;
  assert.equal(vm.position, 5);
});

test('pit stop timer: game leaves pitStatus at 1 and pitStopTimerInMS at 0 → stop measured from speed', () => {
  const d = new One();
  const at = (t: number, lane: number, speed: number) => {
    const s = state(t, [{ pos: 3, pit: 1, lane, stop: 0 }]);
    s.cars[0].telemetry = { speed };
    return d.build(s)!;
  };
  at(10, 5000, 80);
  at(11, 6000, 0);
  at(12, 7000, 0);
  at(13.3, 8300, 0);
  let vm = at(13.4, 8400, 15);
  assert.deepEqual([vm.label, vm.time], ['STOP TIME', '2.3']);
  vm = at(15, 10000, 70);
  assert.equal(vm.label, 'STOP TIME');
});

test('pit stop timer: stacks up to 4, newest at the bottom; full stack waits for a free slot', () => {
  const d = new PitStopTimerDirector();
  const cars = [9, 3, 7, 1, 5].map((pos) => ({ pos, pit: 0, lane: 0, stop: 0 }));
  const go = (t: number, inLane: number[]) => d.build(state(t, cars.map((c, i) => inLane.includes(i) ? { ...c, pit: 1, lane: 1000 } : c)));
  assert.deepEqual(go(10, [0])!.map((v) => v.position), [9]);
  assert.deepEqual(go(11, [0, 1])!.map((v) => v.position), [9, 3]); // 새 차는 아래
  // 같은 순간에 둘이 들어오면 순위 순으로, 한 번에 하나씩 (admitGapMs)
  assert.deepEqual(go(12, [0, 1, 2, 3])!.map((v) => v.position), [9, 3, 1]);
  assert.deepEqual(go(12.3, [0, 1, 2, 3])!.map((v) => v.position), [9, 3, 1]);
  assert.deepEqual(go(12.8, [0, 1, 2, 3])!.map((v) => v.position), [9, 3, 1, 7]);
  assert.deepEqual(go(13, [0, 1, 2, 3, 4])!.map((v) => v.position), [9, 3, 1, 7]); // 5번째는 대기
  // 첫 차가 레인을 나감 → 최종 값을 잠깐(minHoldBeforeEvictMs) 보여 준 뒤 그 칸을 내준다
  assert.deepEqual(go(14, [1, 2, 3, 4])!.map((x) => x.position), [9, 3, 1, 7]);
  const v = go(14 + PIT_STOP_TIMER.minHoldBeforeEvictMs / 1000 + 0.1, [1, 2, 3, 4])!;
  assert.deepEqual(v.map((x) => x.position), [3, 1, 7, 5]);
});

test('pit stop timer: retired car with pit status left over is not shown (in-game 0.0 bug)', () => {
  const d = new PitStopTimerDirector();
  const s = state(10, [{ pos: 18, pit: 2, lane: 0, stop: 0 }, { pos: 4, pit: 1, lane: 3000, stop: 0 }]);
  s.cars[0].lap.resultStatus = 7; // Retired
  s.cars[1].lap.resultStatus = 2;
  assert.deepEqual(d.build(s)!.map((v) => v.position), [4]);
  // 레인 안에서 리타이어하면 바로 사라진다
  const s2 = state(11, [{ pos: 4, pit: 1, lane: 4000, stop: 0 }]);
  s2.cars[0].lap.resultStatus = 7;
  const d2 = new PitStopTimerDirector();
  d2.build(state(10, [{ pos: 4, pit: 1, lane: 3000, stop: 0 }]));
  assert.equal(d2.build(s2), null);
});
