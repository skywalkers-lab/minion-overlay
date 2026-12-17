import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareCells, LastLapDirector, LAST_LAP } from '../src/logic/lastLap.ts';
import type { RaceState } from '../src/state/raceState.ts';

test('LAST LAP 칸: 느린 쪽은 기록, 빠른 쪽은 차이 (아부다비 17랩 RUSSELL·PIASTRI)', () => {
  const [a, b] = compareCells({ lapNum: 17, s1: 18370, s2: 37846, s3: 33717, lapMs: 89933 }, { lapNum: 17, s1: 18250, s2: 37589, s3: 33908, lapMs: 89747 });
  assert.deepEqual(a.map((c) => c.text), ['18.370', '37.846', '-0.191', '1:29.933']);
  assert.deepEqual(b.map((c) => c.text), ['-0.120', '-0.257', '33.908', '-0.186']);
  assert.deepEqual(b.map((c) => c.kind), ['faster', 'faster', 'time', 'faster']);
});

function race(t: number, gapMs: number, lapB = 5, bAt = t - 1): RaceState {
  const car = (index: number, pos: number, lap: number, at: number, ms: number) => ({
    index, participant: { name: `D${index}`, teamId: 0 }, status: { visualTyreCompound: 16 },
    lap: { carPosition: pos, resultStatus: 2, pitStatus: 0, deltaToCarInFrontInMS: pos === 2 ? gapMs : 0 },
    timing: { lastFinished: { lapNum: lap, lapMs: ms, s1: 30000, s2: 30000, s3: ms - 60000, valid: true, flying: false, sessionTime: at } },
  });
  return { sessionUID: 1n, sessionTime: t, session: { sessionType: 15 }, cars: [car(0, 1, 5, t - 2, 90000), car(1, 2, lapB, bAt, 90300)] } as unknown as RaceState;
}

test('LAST LAP 카드: 붙은 두 차가 같은 랩을 막 끝냈을 때 한 번, 유지 뒤 내려가고 같은 쌍은 쿨타임', () => {
  const d = new LastLapDirector();
  assert.equal(d.build(race(100, 2500), 1, false), null, '간격이 멀면 없음');
  assert.equal(d.build(race(100, 800, 4), 1, false), null, '랩이 다르면 없음');
  assert.equal(d.build(race(100, 800), 1, true), null, '하단이 바쁘면 없음');
  const vm = d.build(race(100, 800), 1, false)!;
  assert.equal(vm.lap, 5);
  assert.equal(vm.rows[0]!.position, 1);
  assert.equal(vm.rows[1]!.cells[3]!.text, '1:30.300');
  assert.equal(vm.rows[0]!.cells[3]!.text, '-0.300');
  assert.ok(d.build(race(105, 800), 1, false));
  assert.equal(d.build(race(100 + LAST_LAP.holdMs / 1000 + 0.1, 800), 1, false), null);
  assert.equal(d.build(race(200, 800, 6, 199), 1, false), null, '같은 쌍 쿨타임');
});
