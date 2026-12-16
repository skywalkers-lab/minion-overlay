import test from 'node:test';
import assert from 'node:assert/strict';
import { DriverIdDirector, DRIVER_ID } from '../src/logic/driverId.ts';

const state = (t: number): any => ({
  sessionTime: t,
  cars: [{ participant: { name: 'ANTONELLI', teamId: 0 }, lap: { carPosition: 1 } }, { participant: { name: 'VERSTAPPEN', teamId: 2 }, lap: { carPosition: 2 } }],
});

test('driver ID: shows for showMs whenever the focused car changes (highlight, spectator camera, player), not under halo', () => {
  const d = new DriverIdDirector();
  const settle = DRIVER_ID.settleMs / 1000;
  assert.equal(d.build(state(10), null, false), null);
  assert.equal(d.build(state(10), 0, false), null, '관전 대상이 settleMs 동안 그대로여야 뜬다');
  const v = d.build(state(10 + settle), 0, false);
  assert.equal(v?.lastName, 'ANTONELLI');
  assert.equal(v?.position, 1);
  assert.equal(d.build(state(10 + settle + DRIVER_ID.showMs / 1000 - 0.1), 0, false)?.id, v?.id);
  assert.equal(d.build(state(10 + settle + DRIVER_ID.showMs / 1000 + 0.1), 0, false), null);
  assert.equal(d.build(state(20), 1, false), null);
  const w = d.build(state(20 + settle), 1, false);
  assert.equal(w?.lastName, 'VERSTAPPEN');
  assert.notEqual(w?.id, v?.id);
  assert.equal(d.build(state(20.5 + settle), 1, true), null);
});

test('driver ID info: leader / race story / two-driver gap card to car ahead / number outside races', async () => {
  const { driverIdInfo } = await import('../src/logic/driverId.ts');
  const car = (i: number, pos: number, grid: number, gap: number) => ({ participant: { name: ['OCON', 'SAINZ', 'NORRIS', 'LECLERC'][i], teamId: i, raceNumber: 10 + i }, lap: { carPosition: pos, gridPosition: grid, currentLapNum: 5, deltaToCarInFrontInMS: gap }, status: { visualTyreCompound: 18, tyresAgeLaps: 7 } });
  const st: any = { session: { sessionType: 15 }, cars: [car(0, 1, 1, 0), car(1, 3, 3, 129), car(2, 2, 2, 900), car(3, 4, 8, 400)] };
  assert.deepEqual(driverIdInfo(st, 0), { kind: 'leader' });
  const g = driverIdInfo(st, 1) as any;
  assert.equal(g.kind, 'duel'); assert.equal(g.value, '+0.129'); assert.equal(g.ahead.lastName, 'NORRIS'); assert.equal(g.ahead.position, 2);
  assert.deepEqual(driverIdInfo(st, 3), { kind: 'story', started: '8TH', now: '4TH', raceNumber: 13 });
  st.session.sessionType = 6; // Q2: 폴 카드는 마지막 단계에서만
  assert.deepEqual(driverIdInfo(st, 1), { kind: 'number', raceNumber: 11 });
  assert.deepEqual(driverIdInfo(st, 0), { kind: 'number', raceNumber: 10 });
});

test('driver ID info: pole card in qualifying, live gap trend colour', async () => {
  const { driverIdInfo, DriverIdDirector } = await import('../src/logic/driverId.ts');
  const st: any = { sessionTime: 0, session: { sessionType: 7 }, cars: [
    { index: 0, participant: { name: 'NORRIS', teamId: 8, raceNumber: 4 }, lap: { carPosition: 1, gridPosition: 0, currentLapNum: 3, deltaToCarInFrontInMS: 0 }, status: { visualTyreCompound: 16, tyresAgeLaps: 2 }, timing: { bestLapNum: 1, history: [{ lapMs: 75096 }] } },
  ] };
  assert.deepEqual(driverIdInfo(st, 0), { kind: 'pole', time: '1:15.096', tyre: 'SOFT' });
  const race: any = { sessionTime: 0, session: { sessionType: 15 }, cars: [
    { participant: { name: 'PIASTRI', teamId: 8, raceNumber: 81 }, lap: { carPosition: 2, gridPosition: 2, currentLapNum: 5, deltaToCarInFrontInMS: 500 }, status: null, timing: { bestLapNum: 0, history: [] } },
    { participant: { name: 'VERSTAPPEN', teamId: 2, raceNumber: 1 }, lap: { carPosition: 3, gridPosition: 3, currentLapNum: 5, deltaToCarInFrontInMS: 1113 }, status: null, timing: { bestLapNum: 0, history: [] } },
  ] };
  const d = new DriverIdDirector();
  assert.equal(d.build(race, 1, false), null); // settleMs
  race.sessionTime = 1;
  assert.equal((d.build(race, 1, false)!.info as any).trend, null);
  race.sessionTime = 1.5; race.cars[1].lap.deltaToCarInFrontInMS = 1001;
  assert.equal((d.build(race, 1, false)!.info as any).trend, 'down');
  race.sessionTime = 2; race.cars[1].lap.deltaToCarInFrontInMS = 1097;
  assert.equal((d.build(race, 1, false)!.info as any).trend, 'up');
});
