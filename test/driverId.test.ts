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
