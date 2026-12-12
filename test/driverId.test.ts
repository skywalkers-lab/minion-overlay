import test from 'node:test';
import assert from 'node:assert/strict';
import { DriverIdDirector, DRIVER_ID } from '../src/logic/driverId.ts';

const state = (t: number): any => ({
  sessionTime: t,
  cars: [{ participant: { name: 'ANTONELLI', teamId: 0 }, lap: { carPosition: 1 } }, { participant: { name: 'VERSTAPPEN', teamId: 2 }, lap: { carPosition: 2 } }],
});

test('driver ID: shows for showMs whenever the focused car changes (highlight, spectator camera, player), not under halo', () => {
  const d = new DriverIdDirector();
  assert.equal(d.build(state(10), null, false), null);
  const v = d.build(state(10), 0, false);
  assert.equal(v?.lastName, 'ANTONELLI');
  assert.equal(v?.position, 1);
  assert.equal(d.build(state(10 + DRIVER_ID.showMs / 1000 - 0.1), 0, false)?.id, v?.id);
  assert.equal(d.build(state(10 + DRIVER_ID.showMs / 1000 + 0.1), 0, false), null);
  const w = d.build(state(20), 1, false);
  assert.equal(w?.lastName, 'VERSTAPPEN');
  assert.notEqual(w?.id, v?.id);
  assert.equal(d.build(state(20.5), 1, true), null);
});

test('driver ID info: leader / race story / gap to car ahead / number outside races', async () => {
  const { driverIdInfo } = await import('../src/logic/driverId.ts');
  const car = (i: number, pos: number, grid: number, gap: number) => ({ participant: { name: ['OCON', 'SAINZ', 'NORRIS', 'LECLERC'][i], teamId: i, raceNumber: 10 + i }, lap: { carPosition: pos, gridPosition: grid, currentLapNum: 5, deltaToCarInFrontInMS: gap }, status: { visualTyreCompound: 18, tyresAgeLaps: 7 } });
  const st: any = { session: { sessionType: 15 }, cars: [car(0, 1, 1, 0), car(1, 3, 3, 129), car(2, 2, 2, 900), car(3, 4, 8, 400)] };
  assert.deepEqual(driverIdInfo(st, 0), { kind: 'leader' });
  const g = driverIdInfo(st, 1) as any;
  assert.equal(g.kind, 'gap'); assert.equal(g.value, '+0.129'); assert.equal(g.name, 'NORRIS');
  assert.deepEqual(driverIdInfo(st, 3), { kind: 'story', started: '8TH', now: '4TH' });
  st.session.sessionType = 13;
  assert.deepEqual(driverIdInfo(st, 1), { kind: 'number', raceNumber: 11 });
});
