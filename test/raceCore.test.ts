import assert from 'node:assert/strict';
import test from 'node:test';
import { FLICKS, formatTimecode, frameToTime, parseTime, rate, rateFromFps, secToFlicks, snapToFrame, timeToFrame } from '../src/race/time.ts';
import { fieldDef, formatField, parseField, checkValue } from '../src/race/fields.ts';
import { checkRoster, entriesFrom, newChampionship, newDriver, newTeam, participantsOf, snapshotRoster, type Championship } from '../src/race/roster.ts';
import { classify, emptyStore, moveTo, reorder, setSessionCell, writeValue, type RaceStore } from '../src/race/store.ts';
import { deriveState, placesGained, sessionBest, type RaceContext } from '../src/race/derive.ts';
import { applyEvent, checkEvent, endEvent, newEvent, compareEventOps, EVENT_SPECS, type RaceEvent } from '../src/race/events.ts';
import { cell } from '../src/race/values.ts';

const sec = secToFlicks;
const ids = ['e1', 'e2', 'e3', 'e4'];
const ctx = (p: Partial<RaceContext> = {}): RaceContext => ({ provider: 'timeline', event: { championshipId: null, championship: '', series: '', season: '', round: '', event: '' }, circuit: null, participants: [], teams: [], basis: 'interval', ...p });
const write = (s: RaceStore, e: string, k: Parameters<typeof writeValue>[2], v: number | string | null, t = 0, basis: 'gap' | 'interval' = 'interval') => writeValue(s, e, k, v, 'manual', basis, t);

test('시간: 분수 프레임레이트도 1시간 뒤까지 프레임 번호와 시각이 정확히 오간다', () => {
  for (const r of [rate(24000, 1001), rate(30000, 1001), rate(60000, 1001), rate(25, 1), rate(50, 1), rate(60, 1), rate(120, 1)]) {
    for (const n of [0, 1, 2, 999, 86_400, 215_999, 431_999]) {
      const t = frameToTime(n, r);
      assert.equal(Number.isInteger(t), true);
      assert.equal(timeToFrame(t, r), n);
      assert.equal(snapToFrame(t + 3, r), t);
    }
  }
  assert.deepEqual(rateFromFps(59.94), { num: 60000, den: 1001 });
  assert.deepEqual(rateFromFps(23.976), { num: 24000, den: 1001 });
  assert.equal(parseTime('00:18.250', rate(60, 1)), 18.25 * FLICKS);
  assert.equal(parseTime('1:02:03.5', rate(60, 1)), 3723.5 * FLICKS);
  assert.equal(formatTimecode(sec(18.25), rate(60, 1)), '00:00:18:15');
  assert.equal(parseTime('00:00:18:15', rate(60, 1)), sec(18.25));
});

test('항목: 표기를 읽고 다시 쓰면 같은 값, 범위 밖과 모르는 글자는 거절', () => {
  const ok = (k: Parameters<typeof fieldDef>[0], text: string) => { const r = parseField(fieldDef(k), text); assert.equal(r.ok, true, `${k} ${text}`); return r.ok ? r.writes : []; };
  assert.deepEqual(ok('lastLap', '1:24.934'), [{ key: 'lastLap', v: 84_934 }]);
  assert.deepEqual(ok('interval', '+0.842'), [{ key: 'interval', v: 842 }]);
  assert.deepEqual(ok('gap', '+1 LAP'), [{ key: 'gap', v: null }, { key: 'lapsDown', v: 1 }]);
  assert.deepEqual(ok('tyre', 'soft'), [{ key: 'tyre', v: 'S' }]);
  assert.equal(ok('speed', '0')[0]!.v, 0); // 0은 '없음'이 아니라 0
  assert.equal(ok('speed', '')[0]!.v, null);
  assert.equal(parseField(fieldDef('throttle'), '140').ok, false);
  assert.equal(parseField(fieldDef('tyre'), 'rubber').ok, false);
  assert.equal(formatField(fieldDef('lastLap'), 84_934, 'en'), '1:24.934');
  assert.equal(checkValue(fieldDef('gear'), 2.5), undefined);
});

test('로스터: 잘못된 팀 참조·중복 번호·중복 id를 찾고, 스냅샷은 나중에 고쳐도 그대로다', () => {
  const teams = [newTeam({ id: 'red', name: 'Red' }), newTeam({ id: 'red', name: 'Red 2' })];
  const drivers = [newDriver({ id: 'a', lastName: 'Kim', number: 7, teamId: 'red' }), newDriver({ id: 'b', lastName: 'Lee', number: 7, teamId: 'blue' })];
  const msg = checkRoster(teams, drivers).map((x) => `${x.level}:${x.where}:${x.field}`);
  assert.ok(msg.some((m) => m.startsWith('error:') && m.includes('id')), msg.join('\n'));
  assert.ok(msg.some((m) => m.includes('teamId')), msg.join('\n'));
  assert.ok(msg.some((m) => m.includes('number')), msg.join('\n'));

  const c: Championship = { ...newChampionship('c1', 'League', '2027-01-01T00:00:00Z'), teams: [newTeam({ id: 'red', name: 'Red' })], drivers: [newDriver({ id: 'a', firstName: 'Min', lastName: 'Kim', number: 7, teamId: 'red' }), newDriver({ id: 'r', lastName: 'Park', number: 99, role: 'reserve', teamId: 'red' })] };
  const snap = snapshotRoster(c, entriesFrom(c, 1), '2027-01-02T00:00:00Z');
  c.drivers[0]!.lastName = 'Changed'; c.teams[0]!.name = 'Changed';
  assert.equal(participantsOf(snap)[0]!.lastName, 'Kim');
  assert.equal(snap.teams[0]!.name, 'Red');
  // 리저브 출전: 차(entryId)는 그대로, 사람(driverId)만 바뀐다
  const e = snap.entries[0]!;
  const sub = participantsOf({ ...snap, entries: [{ ...e, driverId: 'r', number: 7 }] })[0]!;
  assert.equal(sub.entryId, e.id); assert.equal(sub.driverId, 'r'); assert.equal(sub.number, 7);
});

test('순위: 어떤 이동을 해도 겹치거나 빠진 순위가 없다', () => {
  let s = emptyStore(ids);
  let seed = 7; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  for (let i = 0; i < 500; i++) {
    s = write(s, ids[rnd(4)]!, 'position', 1 + rnd(4), i);
    if (i % 50 === 0) s = write(s, ids[rnd(4)]!, 'status', rnd(2) ? 'retired' : 'active', i);
    const v = deriveState(s, ctx(), i);
    assert.deepEqual([...v.classification].sort(), ids);
    assert.deepEqual(v.classification.map((e) => v.driverStates[e]!.position!.v), [1, 2, 3, 4]);
  }
  assert.deepEqual(moveTo(ids, 'e4', 1), ['e4', 'e1', 'e2', 'e3']);
  assert.deepEqual(moveTo(ids, 'e1', 99), ['e2', 'e3', 'e4', 'e1']);
});

test('간격: 기준 하나에서 다른 쪽을 계산하고, 계산할 수 없으면 만들어 내지 않는다', () => {
  let s = emptyStore(ids);
  s = write(s, 'e2', 'interval', 842); s = write(s, 'e3', 'interval', 1200); s = write(s, 'e4', 'interval', 300);
  let v = deriveState(s, ctx(), 0);
  assert.deepEqual(ids.map((e) => v.driverStates[e]!.gap?.v ?? null), [0, 842, 2042, 2342]);
  assert.equal(v.driverStates.e3!.gap!.s, 'calculated');
  // 모르는 간격이 끼면 그 뒤는 모두 모름
  s = write(s, 'e3', 'interval', null);
  v = deriveState(s, ctx(), 0);
  assert.equal(v.driverStates.e3!.gap, undefined); assert.equal(v.driverStates.e4!.gap, undefined);
  // 랩다운
  s = write(s, 'e3', 'interval', 1200); s = write(s, 'e4', 'lapsDown', 1);
  assert.equal(deriveState(s, ctx(), 0).driverStates.e4!.gap, undefined);
  // Gap 기준
  let g = emptyStore(ids);
  g = write(g, 'e2', 'gap', 842, 0, 'gap'); g = write(g, 'e3', 'gap', 2042, 0, 'gap');
  const vg = deriveState(g, ctx({ basis: 'gap' }), 0);
  assert.equal(vg.driverStates.e2!.interval!.v, 842); assert.equal(vg.driverStates.e3!.interval!.v, 1200); assert.equal(vg.driverStates.e4!.interval, undefined);
});

test('랩타임: 섹터 합, 이력의 최고, 세션 최고', () => {
  let s = emptyStore(ids);
  s = write(s, 'e1', 's1', 28_100, 1); s = write(s, 'e1', 's2', 30_200, 1);
  assert.equal(deriveState(s, ctx(), 1).driverStates.e1!.lastLap, undefined);
  s = write(s, 'e1', 's3', 26_634, 1);
  let v = deriveState(s, ctx(), 1);
  assert.equal(v.driverStates.e1!.lastLap!.v, 84_934); assert.equal(v.driverStates.e1!.lastLap!.s, 'calculated');
  s = write(s, 'e2', 'lastLap', 85_500, 1); s = write(s, 'e2', 'lastLap', 84_001, 2); s = write(s, 'e2', 'lastLap', 86_000, 3);
  v = deriveState(s, ctx(), 3);
  assert.equal(v.driverStates.e2!.lastLap!.v, 86_000); assert.equal(v.driverStates.e2!.bestLap!.v, 84_001);
  assert.deepEqual(sessionBest(v).lap, { entryId: 'e2', ms: 84_001 });
  assert.equal(v.laps.e2!.length, 3);
});

test('없는 값은 비어 있고 0과 구분된다', () => {
  let s = emptyStore(ids);
  assert.equal(deriveState(s, ctx(), 0).driverStates.e2!.speed, undefined);
  s = write(s, 'e2', 'speed', 0);
  assert.deepEqual({ ...deriveState(s, ctx(), 0).driverStates.e2!.speed }, { v: 0, s: 'manual', t: 0 });
  s = write(s, 'e2', 'speed', null);
  assert.equal(deriveState(s, ctx(), 0).driverStates.e2!.speed!.v, null);
  assert.equal(deriveState(s, ctx(), 0).driverStates.e2!.speed!.s, 'unavailable');
});

const over = (id: string, t: number, a: string, b: string, p: Partial<RaceEvent> = {}) => newEvent(id, 'overtake', sec(t), { primary: a, secondary: b, ...p });
const O = { basis: 'interval' as const };

test('추월: 순위가 바뀌고 횟수는 한 번만, 같은 이벤트를 다시 넣어도 그대로', () => {
  let s = emptyStore(ids);
  s = write(s, 'e2', 'interval', 218); s = write(s, 'e3', 'interval', 3000);
  const ev = over('x1', 18.25, 'e2', 'e1', { data: { gapAfterMs: 150 } });
  s = applyEvent(s, ev, O);
  const again = applyEvent(s, ev, O);
  for (const st of [s, again]) {
    const v = deriveState(st, ctx(), sec(20));
    assert.deepEqual(v.classification, ['e2', 'e1', 'e3', 'e4']);
    assert.equal(v.driverStates.e2!.overtakesMade!.v, 1); assert.equal(v.driverStates.e1!.overtakesLost!.v, 1);
    assert.equal(v.driverStates.e2!.overtakesLost, undefined);
    assert.equal(v.driverStates.e1!.interval!.v, 150);
    assert.equal(v.driverStates.e2!.gap!.v, 0);
    assert.equal(v.driverStates.e3!.interval!.v, 3218); // 218 + 3000 − 0 → 새 앞차(e1)와의 차이는 알 수 없게 되지 않고 누적 거리로 계산된다
  }
  // 통계만 끄기
  const t = applyEvent(emptyStore(ids), over('x2', 1, 'e2', 'e1', { effects: { stats: false } }), O);
  assert.equal(t.overtakes.length, 0); assert.deepEqual(classify(t), ['e2', 'e1', 'e3', 'e4']);
});

test('추월이 아닌 순위 변화(피트·리타이어·정정·반환)는 추월로 세지 않는다', () => {
  let s = emptyStore(ids);
  s = applyEvent(s, newEvent('a', 'retirement', 1, { primary: 'e1' }), O);
  s = applyEvent(s, newEvent('b', 'positionChange', 2, { primary: 'e4', data: { position: 1 } }), O);
  s = write(s, 'e3', 'position', 1, 3);
  let v = deriveState(s, ctx(), 5);
  assert.equal(s.overtakes.length, 0);
  assert.deepEqual(v.classification, ['e3', 'e4', 'e2', 'e1']);
  // 추월한 뒤 돌려주면 통계에서 뺄 수 있다
  s = applyEvent(s, over('o', 6, 'e4', 'e3'), O);
  s = applyEvent(s, newEvent('r', 'positionReturned', 7, { primary: 'e4', secondary: 'e3', effects: { voidOvertake: true } }), O);
  v = deriveState(s, ctx(), 8);
  assert.deepEqual(v.classification.slice(0, 2), ['e3', 'e4']);
  assert.equal(v.driverStates.e4!.overtakesMade, undefined);
  // 획득한 순위와 추월 횟수는 다르다
  s = write(s, 'e3', 'grid', 9, 9);
  assert.equal(placesGained(deriveState(s, ctx(), 9), 'e3'), 8);
});

test('직접 넣은 추월 횟수에는 그 뒤의 추월만 더한다', () => {
  let s = emptyStore(ids);
  s = applyEvent(s, over('o1', 1, 'e2', 'e1'), O);
  s = write(s, 'e2', 'overtakesMade', 5, sec(2));
  assert.equal(deriveState(s, ctx(), sec(3)).driverStates.e2!.overtakesMade!.v, 5);
  s = applyEvent(s, over('o2', 4, 'e1', 'e2'), O); s = applyEvent(s, over('o3', 5, 'e2', 'e1'), O);
  assert.equal(deriveState(s, ctx(), sec(6)).driverStates.e2!.overtakesMade!.v, 6);
});

test('조사 → 페널티, 피트스톱, 깃발', () => {
  let s = emptyStore(ids);
  s = applyEvent(s, newEvent('i', 'investigation', sec(30), { primary: 'e3' }), O);
  assert.equal(s.states.e3!.investigation!.v, 'investigating');
  s = applyEvent(s, newEvent('p', 'penalty', sec(35), { primary: 'e3', data: { seconds: 5 } }), O);
  assert.equal(s.states.e3!.investigation!.v, 'none'); assert.equal(s.states.e3!.penalty!.v, 5); assert.equal(s.penalties.length, 1);

  s = write(s, 'e2', 'tyre', 'M', sec(36)); s = write(s, 'e2', 'tyreAge', 14, sec(36));
  s = applyEvent(s, newEvent('pi', 'pitEntry', sec(40), { primary: 'e2' }), O);
  s = applyEvent(s, newEvent('ps', 'pitStop', sec(48), { primary: 'e2', data: { stationaryMs: 2400, tyre: 'H' } }), O);
  s = applyEvent(s, newEvent('pe', 'pitExit', sec(61), { primary: 'e2' }), O);
  assert.deepEqual({ ...s.pitStops[0] }, { id: 'pi', entryId: 'e2', inAt: sec(40), stopAt: sec(48), outAt: sec(61), stationaryMs: 2400, laneMs: 21_000, fromTyre: 'M', toTyre: 'H', lap: null });
  assert.equal(s.states.e2!.pitStops!.v, 1); assert.equal(s.states.e2!.tyre!.v, 'H'); assert.equal(s.states.e2!.tyreAge!.v, 0); assert.equal(s.states.e2!.pitStatus!.v, 'track');

  const y = newEvent('y', 'yellowFlag', sec(70), { end: sec(80), data: { sectors: [2] } });
  s = applyEvent(s, y, O);
  assert.equal(s.zones.length, 1); assert.equal(s.incidents.length, 0); // 사고 위치를 정하지 않으면 표시하지 않는다
  s = endEvent(s, y, O);
  assert.equal(s.zones.length, 0); assert.equal(s.session.flag!.v, 'green');
});

test('이벤트 검사와 같은 시각의 처리 순서', () => {
  const set = new Set(ids);
  assert.ok(checkEvent(newEvent('q', 'overtake', 0, { primary: 'e1' }), set).length > 0);
  assert.ok(checkEvent(newEvent('q', 'overtake', 0, { primary: 'e1', secondary: 'e1' }), set).length > 0);
  assert.deepEqual(checkEvent(over('q', 0, 'e2', 'e1'), set), []);
  assert.equal(EVENT_SPECS.length, 26);
  assert.equal(new Set(EVENT_SPECS.map((e) => e.rank)).size, 26); // 순서가 겹치는 종류가 없다
  const at = (ev: RaceEvent, ending = false) => ({ t: ending ? ev.end! : ev.t, ending, ev });
  const list = [at(newEvent('z', 'penalty', 5, { primary: 'e1' })), at(newEvent('a', 'overtake', 5, { primary: 'e1', secondary: 'e2' })), at(newEvent('b', 'redFlag', 5)), at(newEvent('c', 'yellowFlag', 1, { end: 5 }), true)].sort(compareEventOps);
  assert.deepEqual(list.map((x) => x.ev.id), ['c', 'b', 'a', 'z']);
});

test('시계 항목은 흐르고, 세우면 멈춘다', () => {
  let s = setSessionCell(emptyStore(ids), 'timeLeft', cell(600, 'manual', sec(10)));
  s = write(s, 'e1', 'lapTime', 1000, sec(10));
  const v = deriveState(s, ctx(), sec(25));
  assert.equal(v.session.timeLeft!.v, 585); assert.equal(v.driverStates.e1!.lapTime!.v, 16_000);
  const f = deriveState(s, ctx(), sec(25), () => true);
  assert.equal(f.session.timeLeft!.v, 600); assert.equal(f.driverStates.e1!.lapTime!.v, 1000);
});

test('순서를 통째로 바꿔도 원래 객체는 그대로다 (스냅샷을 나눠 쓴다)', () => {
  const a = write(emptyStore(ids), 'e2', 'interval', 500);
  const before = JSON.stringify(a);
  reorder(a, ['e4', 'e3', 'e2', 'e1'], { s: 'manual', basis: 'interval', t: 5 });
  applyEvent(a, over('k', 1, 'e2', 'e1'), O);
  assert.equal(JSON.stringify(a), before);
});
