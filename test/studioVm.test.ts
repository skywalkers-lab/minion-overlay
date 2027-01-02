import test from 'node:test';
import assert from 'node:assert/strict';
import { OverlayBuilder, type BuildContext } from '../src/race/vm.ts';
import { RosterBridge } from '../src/race/legacy.ts';
import { ManualProvider, emptyManual } from '../src/race/providers.ts';
import { WallClock } from '../src/race/clock.ts';
import { GRAPHICS, isReady, type GraphicId } from '../src/race/graphics/registry.ts';
import { emptyLearned, newCircuit } from '../src/logic/circuits.ts';
import { D, entryIds, graphic, roster } from './studioHelpers.ts';

const CTX: BuildContext = { rules: 'aero2026' };

function setup(n = 6, sessionType = 15) {
  let t = 0;
  const ro = roster(n);
  const m = new ManualProvider({ ...emptyManual(), roster: ro, basis: 'interval', event: { championshipId: null, championship: '테스트 리그', series: 'MINION LEAGUE', season: '2027', round: '3', event: 'Korean Grand Prix' } }, new WallClock(() => t));
  const ids = entryIds(ro);
  const b = new OverlayBuilder(ro);
  b.install();
  m.write([{ e: null, k: 'sessionType', v: sessionType }]);
  const vm = (...items: ReturnType<typeof graphic>[]) => b.build(m.state(), items, CTX);
  return { m, b, ids, vm, ro, at: (ms: number) => { t = ms; }, w: (e: string | null, k: string, v: number | string | null) => assert.equal(m.write([{ e, k, v }]), null) };
}
test.after(() => RosterBridge.uninstall());

test('순위표: 모르는 간격·타이어는 빈칸, 0은 0으로 나온다', () => {
  const { vm, ids, w } = setup();
  const row = (r: ReturnType<typeof vm>) => r.vm.tower.rows;
  let r = vm(graphic('timingTower', { props: { mode: 'interval' } }));
  assert.equal(r.vm.tower.visible, true);
  assert.deepEqual(row(r).map((x) => x.position), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(row(r).map((x) => x.code), ['AST', 'BIR', 'CED', 'DAH', 'ELM', 'FER']);
  assert.ok(row(r).slice(1).every((x) => x.value.kind === 'none' && x.tyre === null), '값을 안 넣었으면 빈칸');
  w(ids[1]!, 'interval', 842); w(ids[2]!, 'interval', 0); w(ids[2]!, 'tyre', 'M');
  r = vm(graphic('timingTower', { props: { mode: 'interval' } }));
  assert.deepEqual(row(r)[1]!.value, { kind: 'gap', text: '+0.8', seconds: 0.842 });
  assert.equal((row(r)[2]!.value as { text: string }).text, '+0.0', '0초는 값이 있는 것');
  assert.equal(row(r)[3]!.value.kind, 'none');
  r = vm(graphic('timingTower', { props: { mode: 'leader' } }));
  assert.equal((row(r)[2]!.value as { text: string }).text, '+0.8', '간격을 더한 선두와의 격차');
  assert.equal(row(r)[3]!.value.kind, 'none', '중간이 비면 그 뒤는 모른다');
  r = vm(graphic('timingTower', { props: { mode: 'currentTyre' } }));
  assert.deepEqual(row(r).map((x) => x.value.kind), ['none', 'none', 'tyre', 'none', 'none', 'none']);
  r = vm(graphic('timingTower', { props: { mode: 'pitStops' } }));
  assert.ok(row(r).every((x) => x.value.kind === 'none'), '피트스톱 수를 모르면 0이라고 쓰지 않는다');
  w(ids[0]!, 'pitStops', 0);
  r = vm(graphic('timingTower', { props: { mode: 'pitStops' } }));
  assert.equal(row(r)[0]!.value.kind, 'count');
});

test('순위표: 랩다운·리타이어·DNS·22대가 넘는 참가', () => {
  const { vm, ids, w } = setup();
  w(ids[3]!, 'lapsDown', 1); w(ids[4]!, 'status', 'retired'); w(ids[5]!, 'status', 'dns');
  const r = vm(graphic('timingTower', { props: { mode: 'interval' } })).vm.tower.rows;
  assert.deepEqual(r[3]!.value, { kind: 'lapped', text: '+1 Lap', laps: 1 });
  assert.equal(r[4]!.outLabel, 'Out');
  assert.equal(r[5]!.outLabel, 'DNS');
  const big = setup(30);
  let t = big.vm(graphic('timingTower')).vm.tower.rows;
  assert.equal(t.length, 22);
  assert.equal(t[21]!.position, 22);
  big.w(null, 'focus', big.ids[27]!);
  t = big.vm(graphic('timingTower', { props: { overflow: 'follow', rows: 10 } })).vm.tower.rows;
  assert.equal(t.length, 10);
  assert.equal(t[0]!.position, 1, '선두는 남는다');
  assert.ok(t.some((x) => x.position === 28), '비추는 차가 보인다');
  const one = setup(30);
  one.w(one.ids[29]!, 'interval', 500);
  const bt = one.vm(graphic('timingTower', { props: { mode: 'interval', overflow: 'top' } }), graphic('towerBattle', { bind: D(one.ids[29]!), bind2: { kind: 'ahead' } }));
  assert.equal(bt.vm.tower.battle, null, '화면 밖 줄의 배틀은 안 뜬다');
});

test('깃발·세이프티카 띠: 상태에서 자동, 클립으로 강제', () => {
  const { vm, w, m, ids, at } = setup();
  const tower = graphic('timingTower');
  assert.equal(vm(tower).vm.tower.status, null);
  w(null, 'safetyCar', 'sc');
  assert.equal(vm(tower).vm.tower.status!.kind, 'safetyCar');
  w(null, 'safetyCar', 'vscEnding');
  assert.deepEqual([vm(tower).vm.tower.status!.kind, vm(tower).vm.tower.status!.sublabel], ['vscEnding', 'ENDING']);
  w(null, 'flag', 'red');
  assert.equal(vm(tower).vm.tower.status!.kind, 'redFlag', '레드 플래그가 가장 먼저');
  w(null, 'safetyCar', 'none'); w(null, 'flag', 'none');
  m.fire({ id: 'y1', type: 'yellowFlag', end: null, primary: null, secondary: null, cause: '', effects: {}, data: { sectors: [2, 3] }, source: 'manual', note: '' } as never);
  const y = vm(tower).vm.tower.status!;
  assert.deepEqual([y.kind, y.label, y.sublabel], ['yellowFlag', 'YELLOW FLAG', 'SECTOR 2 · SECTOR 3']);
  assert.equal(vm(tower, graphic('safetyCarBand')).vm.tower.status!.kind, 'safetyCar', '클립이 이긴다');
  w(ids[1]!, 'interval', 400);
  const hid = vm(tower, graphic('towerBattle', { id: 'bt', bind: { kind: 'position', n: 2 }, bind2: { kind: 'ahead' } }));
  assert.equal(hid.vm.tower.battle, null);
  assert.equal(hid.issues.bt!.code, 'statusBand');
  m.fire({ id: 'g1', type: 'greenFlag', end: null, primary: null, secondary: null, cause: '', effects: {}, data: {}, source: 'manual', note: '' } as never);
  assert.equal(vm(tower).vm.tower.status!.kind, 'greenFlag');
  at(5000);
  assert.equal(vm(tower).vm.tower.status, null, '4초 뒤에는 사라진다');
});

test('배틀: 추월로 순위가 바뀌면 앞뒤·간격·배터리가 함께 바뀐다', () => {
  const { vm, ids, w, m } = setup();
  const [a, b] = ids as [string, string];
  w(b, 'interval', 218); w(a, 'ers', 0); w(b, 'ers', 64);
  const tower = graphic('timingTower', { props: { mode: 'interval' } });
  const battle = graphic('towerBattle', { bind: D(a), bind2: D(b) }), duel = graphic('batteryDuel', { bind: D(a), bind2: D(b) }), card = graphic('battleCard', { bind: D(a), bind2: D(b) });
  let r = vm(tower, battle, duel, card).vm;
  assert.deepEqual([r.tower.battle!.from, r.tower.battle!.count, r.tower.battle!.gaps], [0, 2, ['+0.218']]);
  assert.equal(r.tower.modeTitle, 'BATTLE FOR 1ST');
  assert.deepEqual(r.batteryDuel!.cars.map((c) => [c.lastName, c.battery]), [['ASTER', 0], ['BIRCH', 64]], '배터리 0%는 0이지 없음이 아니다');
  const before = r.batteryDuel!.id;
  m.fire({ id: 'o1', type: 'overtake', end: null, primary: b, secondary: a, cause: '', effects: {}, data: { gapMs: 300 }, source: 'manual', note: '' } as never);
  r = vm(tower, battle, duel, card).vm;
  assert.deepEqual(r.batteryDuel!.cars.map((c) => [c.position, c.lastName, c.battery]), [[1, 'BIRCH', 64], [2, 'ASTER', 0]]);
  assert.notEqual(r.batteryDuel!.id, before, '앞뒤가 바뀌면 카드도 새로 들어온다');
  assert.deepEqual(r.battleCard!.cars.map((c) => c.lastName), ['BIRCH', 'ASTER']);
  // 붙어 있지 않으면 순위표 배틀은 숨기고 이유를 알린다
  m.write([{ e: a, k: 'position', v: 4 }]);
  const far = vm(tower, graphic('towerBattle', { id: 'x', bind: D(a), bind2: D(b) }));
  assert.equal(far.vm.tower.battle, null);
  assert.deepEqual(far.issues.x, { code: 'notAdjacent', hidden: true });
});

test('대상 연결: P1 그래픽과 드라이버 그래픽은 추월 뒤 다른 차를 가리킨다', () => {
  const { vm, ids, w, m } = setup();
  const p1 = graphic('driverId', { bind: { kind: 'position', n: 1 }, props: { info: 'number' } });
  const fixed = { ...p1, id: 'fixed', bind: D(ids[0]!) };
  assert.equal(vm(p1).vm.driverId!.lastName, 'ASTER');
  m.fire({ id: 'o1', type: 'overtake', end: null, primary: ids[1]!, secondary: ids[0]!, cause: '', effects: {}, data: {}, source: 'manual', note: '' } as never);
  const now = vm(p1).vm.driverId!, stay = vm(fixed).vm.driverId!;
  assert.deepEqual([now.lastName, now.position, now.teamColor], ['BIRCH', 1, vm(fixed).vm.driverId!.teamColor]);
  assert.deepEqual([stay.lastName, stay.position], ['ASTER', 2]);
  // 비추는 차
  w(null, 'focus', ids[4]!);
  const f = vm(graphic('driverId', { bind: { kind: 'focus' }, props: { info: 'number' } })).vm.driverId!;
  assert.deepEqual([f.lastName, f.position, (f.info as { raceNumber: number }).raceNumber], ['ELM', 5, 5]);
  w(null, 'focus', null);
  const none = vm(graphic('driverId', { id: 'n', bind: { kind: 'focus' } }));
  assert.equal(none.vm.driverId, null);
  assert.equal(none.issues.n!.code, 'noDriver');
});

test('같은 자리의 그래픽은 위쪽 하나만, 데이터가 없어 못 그리면 아래 것이 보인다', () => {
  const { vm, ids } = setup();
  const low = graphic('raceControl', { id: 'low', props: { title: 'Track limits' }, z: 0 });
  const top = graphic('fastestLap', { id: 'top', bind: D(ids[2]!), z: 5 });
  const r = vm(low, top);
  assert.equal(r.vm.topBanner!.kind, 'raceControl', '패스티스트 랩은 기록이 없어 못 그린다');
  assert.equal(r.issues.top!.code, 'noData');
  const typed = graphic('fastestLap', { id: 'top', bind: D(ids[2]!), z: 5, props: { ms: 78123 } });
  const q = vm(low, typed);
  assert.deepEqual([q.vm.topBanner!.kind, (q.vm.topBanner as { time: string }).time], ['fastestLap', '1:18.123']);
  assert.equal(q.issues.low!.code, 'covered');
});

test('레이스 컨트롤 문구: 조사·페널티·경고', () => {
  const { vm, ids, w } = setup();
  w(null, 'currentLap', 12);
  const inv = vm(graphic('investigation', { bind: D(ids[1]!), bind2: D(ids[0]!), props: { reason: 'Forcing another driver off the track' } })).vm.topBanner as { title: string; detail: string; tab: string };
  assert.deepEqual([inv.title, inv.detail, inv.tab], ['BIRCH, ASTER INCIDENT', 'LAP 12 - FORCING ANOTHER DRIVER OFF THE TRACK - UNDER INVESTIGATION', 'investigation']);
  const pen = (age: number) => vm(graphic('penalty', { bind: D(ids[1]!), age, props: { seconds: 5, reason: 'Causing a collision' } })).vm.topBanner as { expanded: boolean; line1: string; line2: string; penalty: string };
  assert.deepEqual([pen(0).expanded, pen(6000).expanded, pen(0).penalty, pen(0).line1, pen(0).line2], [false, true, '5 SECOND TIME PENALTY', 'FIA STEWARDS: 5 SECOND TIME PENALTY', 'BIRCH - CAUSING A COLLISION']);
  const warn = vm(graphic('warning', { bind: D(ids[3]!) })).vm.topBanner as { title: string };
  assert.equal(warn.title, 'BLACK AND WHITE FLAG FOR CAR 4 (DAH)');
});

test('랩 타이머: 경기 데이터와 클립에 적은 기록', () => {
  const { vm, ids, w, m, at } = setup(6, 5);
  const e = ids[0]!;
  w(ids[1]!, 's1', 20000); w(ids[1]!, 's2', 30000); w(ids[1]!, 's3', 25000);
  const clip = (age: number) => vm(graphic('lapTimer', { id: 'lt', bind: D(e), age, props: { source: 'clip', startMs: 18000, s1: 19900, s2: 30100, lapMs: 74500 } })).vm.lapTimers.slots[0]!;
  assert.deepEqual([clip(0).phase, clip(0).time], ['running', '18.0']);
  assert.deepEqual([clip(2000).phase, clip(2000).sectors[0]!.status], ['split', 'overall'], '세션 최고 섹터');
  assert.equal(clip(40000).time, '58.0');
  const end = clip(60000);
  assert.deepEqual([end.phase, end.time, end.record], ['finished', '1:14.500', 'session']);
  // 경기 데이터: 시계는 멈춰 있으면 그대로, 돌면 흐른다
  w(e, 'lapTime', 5000);
  const data = () => vm(graphic('lapTimer', { id: 'lt', bind: D(e) })).vm.lapTimers.slots[0]!;
  assert.equal(data().time, '5.0');
  m.setRunning(true); at(2500);
  assert.equal(data().time, '7.5');
  const r = vm(graphic('lapTimer', { id: 'none', bind: D(ids[3]!) }));
  assert.equal(r.vm.lapTimers.slots.length, 0);
  assert.equal(r.issues.none!.code, 'noData', '기록이 없으면 0초를 그리지 않는다');
});

test('피트 타이머: 들어와서 멈추고 나갈 때까지', () => {
  const { vm, ids, m, at } = setup();
  const e = ids[2]!, g = () => vm(graphic('pitStopTimer', { id: 'p', bind: D(e) }));
  const fire = (id: string, type: string, data: object = {}) => m.fire({ id, type, end: null, primary: e, secondary: null, cause: '', effects: {}, data, source: 'manual', note: '' } as never);
  m.setRunning(true);
  assert.equal(g().vm.pitStopTimer, null);
  fire('p1', 'pitEntry'); at(3000);
  assert.deepEqual([g().vm.pitStopTimer![0]!.label, g().vm.pitStopTimer![0]!.time], ['IN PIT', '3.0']);
  fire('p2', 'pitStop', { stationaryMs: 2400, toTyre: 'H' }); at(5000);
  assert.equal(g().vm.pitStopTimer![0]!.label, 'IN PIT');
  at(5600);
  assert.deepEqual([g().vm.pitStopTimer![0]!.label, g().vm.pitStopTimer![0]!.time], ['STOP TIME', '2.4']);
  at(21500); fire('p3', 'pitExit');
  assert.deepEqual([g().vm.pitStopTimer![0]!.label, g().vm.pitStopTimer![0]!.time], ['IN PIT', '21.500']);
  at(25000);
  assert.equal(g().vm.pitStopTimer, null);
  assert.equal(g().issues.p!.code, 'ended');
});

test('헤일로: 모르는 계기는 비우고, 배터리 0%와 없음을 구분한다', () => {
  const { vm, ids, w } = setup();
  const e = ids[1]!, h = (style = 'halo') => vm(graphic('halo', { id: 'h', bind: D(e), props: { style } }));
  assert.equal(h().vm.halo, null);
  assert.equal(h().issues.h!.code, 'noData');
  w(e, 'speed', 312);
  const a = h().vm.halo!;
  assert.deepEqual([a.gauge.speedKmh, a.gauge.ers, a.gauge.missing], [312, null, ['throttle', 'brake', 'gear', 'rpm']]);
  assert.deepEqual([a.pair.gap, a.pair.ahead?.code, a.pair.behindGap], [null, 'AST', null], '모르는 간격은 쓰지 않는다');
  w(e, 'ers', 0); w(e, 'interval', 842);
  assert.deepEqual([h().vm.halo!.gauge.ers, h().vm.halo!.pair.gap], [0, '-0.842']);
  assert.equal(h('halo2').vm.halo!.lower!.gapToLeader, '+0.842s');
  // 라이브 스피드도 속도가 없으면 안 뜬다
  const s = vm(graphic('liveSpeed', { id: 's', bind: D(ids[4]!) }));
  assert.equal(s.vm.liveSpeed, null);
});

test('챔피언십: 점수가 있는 드라이버만, 지금 순위의 점수를 더한다', () => {
  const { vm, ids, m } = setup();
  const t = vm(graphic('champTower', { props: { live: true } })).vm.tower.champ!;
  assert.deepEqual(t.rows.slice(0, 3).map((x) => [x.name, x.points]), [['ASTER', '125'], ['BIRCH', '108'], ['CEDAR', '95']]);
  assert.equal(vm(graphic('champTower', { props: { table: 'constructors' } })).vm.tower.champ!.rows[0]!.points, '190');
  m.write([{ e: ids[2]!, k: 'position', v: 1 }]);
  const c = vm(graphic('championshipCard', { bind: D(ids[2]!) })).vm.championship!;
  assert.deepEqual(c.lines, ['CEDAR', 'STAYS', '3RD IN THE', 'CHAMPIONSHIP'].map((x) => x.replace('3RD', '3rd')));
  assert.equal(c.rows.find((x) => x.focus)!.total, '105');
});

test('사용자 글자: 경기 데이터 자리표와 빠진 값 알림', () => {
  const { vm, ids, w } = setup();
  const g = (text: string) => vm(graphic('customText', { id: 't', bind: D(ids[1]!), props: { text, bg: 'team' } }));
  assert.equal(g('P{pos} {name} {interval}').vm.texts![0]!.text, 'P2 BIRCH ');
  assert.equal(g('{interval}').vm.texts!.length, 0);
  w(ids[1]!, 'interval', 1250);
  assert.equal(g('{name} {interval}').vm.texts![0]!.text, 'BIRCH +1.250');
});

test('지도: 서킷 모양이 있으면 차·깃발 구간을, 사고는 정한 자리에만', () => {
  const { b, m, ids, w } = setup();
  const g = () => b.build(m.state(), [graphic('trackMap', { id: 'map', bind: D(ids[0]!) })], CTX);
  assert.equal(g().issues.map!.code, 'noMap');
  const c = newCircuit(1200, 5000), l = (c.learned = emptyLearned());
  for (let i = 0; i < l.bins; i++) { const a = (i / l.bins) * Math.PI * 2; l.sx[i] = 800 * Math.cos(a); l.sz[i] = 500 * Math.sin(a) + 120 * Math.sin(3 * a); l.n[i] = 1; }
  l.sector2 = 1700; l.sector3 = 3300;
  b.setCircuit(c);
  m.setContext({ circuit: { trackId: 1200, name: 'Test', city: 'Seoul', country: 'kr', length: 5000, sector2: 1700, sector3: 3300 } });
  ids.forEach((e, i) => w(e, 'trackPos', 90 - i * 10));
  let map = g().vm.trackMap!;
  assert.equal(map.cars.length, 6);
  assert.equal(JSON.stringify(g().vm.trackMap), JSON.stringify(map), '같은 상태면 같은 지도');
  m.fire({ id: 'y', type: 'yellowFlag', end: null, primary: ids[3]!, secondary: null, cause: '', effects: {}, data: { sectors: [2] }, source: 'manual', note: '' } as never);
  map = g().vm.trackMap!;
  const json = JSON.stringify(map);
  assert.ok(json.includes('YELLOW'), '깃발 구간');
  assert.equal((map as unknown as { incidents?: unknown[] }).incidents?.length ?? 0, 0, '깃발만으로 사고 지점을 정하지 않는다');
  m.fire({ id: 'y2', type: 'yellowFlag', end: null, primary: ids[3]!, secondary: null, cause: '', effects: {}, data: { sectors: [2], incidentPos: 47 }, source: 'manual', note: '' } as never);
  assert.equal((g().vm.trackMap as unknown as { incidents: unknown[] }).incidents.length, 1);
});

test('모든 완성 그래픽은 데이터가 하나도 없을 때도 오류 없이 이유를 말한다', () => {
  const { b, m } = setup();
  for (const g of GRAPHICS) {
    if (!isReady(g.id)) continue;
    const out = b.build(m.state(), [graphic('timingTower'), graphic(g.id as GraphicId, { id: 'x', bind: g.targets > 0 ? { kind: 'position', n: 2 } : null, bind2: g.targets > 1 ? { kind: 'ahead' } : null })], CTX);
    assert.ok(out.shown.includes('x') || out.issues.x, g.id);
    assert.ok(!/NaN|Infinity|undefined|90000|86400|1440/.test(JSON.stringify(out.vm)), `${g.id}: 모르는 값이 새어 나옴 ${JSON.stringify(out.vm).match(/.{40}(NaN|Infinity|undefined|90000|86400|1440).{20}/)?.[0]}`);
  }
});
