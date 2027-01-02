/** 운영 모드 전환, 수동 모드 세션, 모드·수동·챔피언십 API (docs/studio/ARCHITECTURE.md) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { OverlayEngine } from '../src/engine.ts';
import { generateMockRace } from '../src/mock/scenario.ts';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { startServer } from '../src/server/server.ts';
import { StudioCircuits } from '../src/studio/server/circuits.ts';
import { CircuitRegistry } from '../src/logic/circuits.ts';
import { teamInfo } from '../src/shared/teams.ts';
import { ManualSession } from '../src/studio/server/manual.ts';
import { imageType, Library } from '../src/studio/server/library.ts';
import { entryIds, league, roster } from './studioHelpers.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'studio-'));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// ───────── 모드 전환 ─────────

test('모드 전환: 이전 모드의 상태·그래픽·조작이 남지 않고, 실시간으로 돌아오면 처음 켠 것과 같다', () => {
  const race = [...generateMockRace()].filter((p) => p.t < 240_000), quali = [...generateMockQualifying()].filter((p) => p.t < 200_000);
  const used = new OverlayEngine();
  for (const [i, p] of race.entries()) { used.ingest(p.data); if (i % 20 === 0) used.viewModel(); }
  used.control({ type: 'onboard', on: true }); used.control({ type: 'setTowerMode', mode: 'pitStops' }); used.control({ type: 'highlight', carIndex: 3 }); used.control({ type: 'teamRadio', carIndex: 2, quote: 'BOX BOX' });
  assert.ok(used.viewModel().teamRadio && used.viewModel().tower.rows.length > 10);

  const session = new ManualSession({ file: null, circuits: new StudioCircuits(used.circuits, null), onChange: () => {} });
  used.setMode('manual', session);
  assert.equal(used.mode, 'manual');
  let vm = used.viewModel();
  assert.equal(vm.tower.rows.length, 0, '실시간 순위가 남지 않는다');
  for (const k of ['teamRadio', 'halo', 'battleCard', 'topBanner', 'driverId', 'trackMap'] as const) assert.ok(!vm[k], k);
  for (const p of race.slice(0, 500)) used.ingest(p.data);
  assert.equal(used.state.session, null, '수동 모드에서는 게임 데이터를 쓰지 않는다');

  used.setMode('live');
  const fresh = new OverlayEngine();
  const strip = (e: OverlayEngine) => { const { context, ...rest } = e.viewModel(); return JSON.stringify({ ...rest, v: context?.version, f: context?.focus }); };
  for (const [i, p] of quali.entries()) {
    used.ingest(p.data); fresh.ingest(p.data);
    if (i % 25 === 0) assert.equal(strip(used), strip(fresh), `패킷 ${i}`);
  }
  vm = used.viewModel();
  assert.ok(vm.tower.rows.length > 10);
  assert.ok(!vm.halo && !vm.teamRadio, '운영자 조작도 처음으로');
});

test('모드 전환: 팀·이름 표가 모드마다 따로다', () => {
  const e = new OverlayEngine();
  const before = JSON.stringify([0, 1, 2, 3].map(teamInfo));
  const s = new ManualSession({ file: null, circuits: new StudioCircuits(new CircuitRegistry(), null), onChange: () => {} });
  s.configure({ roster: roster(4) });
  assert.equal(JSON.stringify([0, 1, 2, 3].map(teamInfo)), before, '켜기 전에는 실시간 표를 건드리지 않는다');
  e.setMode('manual', s);
  s.control({ type: 'towerVisible', on: true });
  assert.deepEqual(e.viewModel().tower.rows.map((r) => r.code), ['AST', 'BIR', 'CED', 'DAH']);
  assert.equal(e.viewModel().tower.rows[0]!.teamColor, '#203040');
  e.setMode('live');
  assert.equal(JSON.stringify([0, 1, 2, 3].map(teamInfo)), before);
});

test('편집 모드에서는 방송 화면으로 아무것도 나가지 않는다', () => {
  const e = new OverlayEngine();
  let n = 0;
  e.on('vm', () => n++);
  e.setMode('studio');
  e.control({ type: 'onboard', on: true });
  e.flush(); e.touch(); e.flush();
  assert.equal(n, 0);
  assert.ok(!e.controls.onboard, '조작도 실시간 것에 쌓이지 않는다');
});

// ───────── 수동 모드 ─────────

const manual = (n = 6) => {
  const s = new ManualSession({ file: null, circuits: new StudioCircuits(new CircuitRegistry(), null), onChange: () => {} });
  const r = roster(n);
  s.configure({ roster: r });
  s.activate();
  return { s, e: entryIds(r), vm: () => s.viewModel() };
};

test('수동 모드: 이벤트 하나가 데이터와 그래픽을 함께 바꾼다', () => {
  const { s, e, vm } = manual();
  s.write([{ e: null, k: 'sessionType', v: 15 }, { e: null, k: 'currentLap', v: 12 }, { e: null, k: 'totalLaps', v: 30 }]);
  s.control({ type: 'towerVisible', on: true });
  const battle = s.take({ graphic: 'battleCard', bind: { kind: 'driver', entryId: e[1] }, bind2: { kind: 'ahead' }, duration: null });
  assert.ok(typeof battle === 'object');
  const other = s.take({ graphic: 'towerBattle', bind: { kind: 'driver', entryId: e[4] }, bind2: { kind: 'ahead' }, duration: null });
  assert.ok(typeof other === 'object');
  const r = s.fire({ type: 'overtake', primary: e[1], secondary: e[0], graphics: ['leader'] });
  assert.ok('event' in r);
  assert.deepEqual(vm().tower.rows.slice(0, 2).map((x) => x.code), ['BIR', 'AST']);
  const st = s.view().state.driverStates;
  assert.equal(st[e[1]!]!.overtakesMade!.v, 1);
  assert.equal(st[e[0]!]!.overtakesLost!.v, 1);
  const on = s.view().cues.map((c) => c.graphic);
  assert.ok(!on.includes('battleCard'), '추월한 두 차의 배틀은 끝난다');
  assert.ok(on.includes('towerBattle'), '다른 차들의 배틀은 그대로');
  assert.ok(on.includes('leaderBanner'), '고른 그래픽이 켜진다');
  s.undo();
  assert.deepEqual(vm().tower.rows.slice(0, 2).map((x) => x.code), ['AST', 'BIR']);
});

test('수동 모드: 잘못된 이벤트·그래픽·값은 아무것도 바꾸지 않고 이유를 알려 준다', () => {
  const { s, e } = manual();
  const before = JSON.stringify(s.view().state);
  assert.ok('errors' in s.fire({ type: 'overtake', primary: e[0] }));
  assert.ok('errors' in s.fire({ type: 'nope' }));
  assert.equal(typeof s.take({ graphic: 'miniTower' }), 'string', '아직 없는 그래픽은 켤 수 없다');
  assert.equal(typeof s.write([{ e: e[0]!, k: 'speed', v: 9999 }]), 'string');
  assert.equal(typeof s.write([{ e: e[0]!, k: 'gap', v: 100 }, { e: 'zzz', k: 'gap', v: 1 }]), 'string', '하나라도 틀리면 모두 취소');
  assert.equal(JSON.stringify(s.view().state), before);
  assert.equal(s.view().cues.length, 0);
});

test('수동 모드: 한 자리 그래픽은 새것이 밀어내고, 시간이 지나면 저절로 내려간다', async () => {
  const { s, e, vm } = manual();
  s.take({ graphic: 'raceControl', props: { title: 'FIRST' }, duration: null });
  s.take({ graphic: 'warning', bind: { kind: 'driver', entryId: e[2] }, props: { reason: 'TRACK LIMITS' }, duration: 0.08 });
  assert.deepEqual(s.view().cues.map((c) => c.graphic), ['warning']);
  assert.ok(vm().topBanner);
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(!vm().topBanner, '밀려난 첫 배너가 되살아나지 않는다');
  assert.equal(s.view().cues.length, 0);
});

test('수동 모드: 기존 단축키 메시지가 같은 그래픽을 켜고 끈다', () => {
  const { s, e, vm } = manual();
  s.write([{ e: null, k: 'focus', v: e[2]! }, { e: e[2]!, k: 'speed', v: 300 }]);
  s.control({ type: 'towerVisible', on: true }); s.control({ type: 'setTowerMode', mode: 'pitStops' });
  assert.equal(vm().tower.mode, 'pitStops');
  s.control({ type: 'onboard', on: true });
  assert.equal(vm().halo?.gauge.speedKmh, 300);
  s.control({ type: 'onboard', on: false });
  assert.ok(!vm().halo);
  s.control({ type: 'teamRadio', carIndex: 1, quote: 'GOOD JOB' });
  assert.ok(vm().teamRadio);
  s.control({ type: 'highlight', carIndex: 4 });
  assert.equal(s.view().state.focusedDriver, e[4]);
  s.control({ type: 'towerVisible', on: false });
  assert.equal(vm().tower.rows.length, 0);
});

test('수동 모드: 프로그램이 꺼졌다 켜져도 데이터와 켜 둔 그래픽을 이어 간다', () => {
  const dir = tmp(), file = path.join(dir, 'manual.json');
  const a = new ManualSession({ file, circuits: new StudioCircuits(new CircuitRegistry(), null), onChange: () => {} });
  const r = roster(6), e = entryIds(r);
  a.configure({ roster: r, event: { round: '3', event: '가상 그랑프리' } });
  assert.equal(a.write([{ e: null, k: 'currentLap', v: 7 }, { e: e[3]!, k: 'tyre', v: 'S' }]), null);
  a.setOrder([e[5]!, e[0]!, e[1]!, e[2]!, e[3]!, e[4]!]);
  a.take({ graphic: 'timingTower' });
  a.setRunning(true);
  a.dispose();
  const b = new ManualSession({ file, circuits: new StudioCircuits(new CircuitRegistry(), null), onChange: () => {} });
  b.activate();
  const v = b.view();
  assert.equal(v.state.session.currentLap!.v, 7);
  assert.equal(v.state.driverStates[e[3]!]!.tyre!.v, 'S');
  assert.equal(v.state.classification[0], e[5]);
  assert.equal(v.setup.event.event, '가상 그랑프리');
  assert.deepEqual(v.cues.map((c) => c.graphic), ['timingTower']);
  assert.equal(v.running, false, '꺼져 있던 동안의 시간은 모르므로 시계는 멈춘 채로');
  assert.equal(b.viewModel().tower.rows[0]!.code, 'FER');
  fs.writeFileSync(file, '{깨진');
  assert.equal(new ManualSession({ file, circuits: new StudioCircuits(new CircuitRegistry(), null), onChange: () => {} }).view().roster.entries.length, 0, '깨진 파일이면 빈 상태로 시작');
});

// ───────── 챔피언십 보관 ─────────

test('챔피언십 보관: 저장·충돌·오류·지우기, 그림은 내용으로 이름을 짓는다', () => {
  const lib = new Library(tmp());
  const c = lib.create('서울 리그');
  assert.ok(lib.get(c.id));
  const full = { ...league(4), id: c.id, rev: c.rev };
  const s1 = lib.save(c.id, full);
  assert.equal(s1.championship!.rev, 2);
  assert.equal(lib.save(c.id, full).conflict, true, '다른 창에서 먼저 저장했으면 덮지 않는다');
  const bad = structuredClone(s1.championship!); bad.drivers[1]!.id = bad.drivers[0]!.id;
  const s2 = lib.save(c.id, bad);
  assert.equal(s2.championship, null);
  assert.ok(s2.issues.some((i) => i.level === 'error'));
  assert.equal(lib.get(c.id)!.drivers.length, 4, '잘못된 것은 저장하지 않는다');
  const ref = lib.addImage(PNG)!;
  assert.match(ref, /^asset:[0-9a-f]{32}\.png$/);
  assert.equal(lib.addImage(PNG), ref);
  assert.equal(lib.addImage(Buffer.from('<html><script>1</script></html>')), null);
  assert.equal(imageType(Buffer.from('<?xml version="1.0"?>\n<!-- a -->\n<svg xmlns="http://www.w3.org/2000/svg"/>')), 'svg');
  assert.equal(lib.imageFile('../championships/x.json'), null);
  const withLogo = structuredClone(s1.championship!); withLogo.teams[0]!.logo = ref as never; withLogo.teams[1]!.logo = 'team:ferrari' as never;
  lib.save(c.id, withLogo);
  const out = lib.exportFile(c.id)!;
  assert.deepEqual(Object.keys(out.images), [ref], '에셋 폴더의 공식 로고는 공유 파일에 넣지 않는다');
  assert.ok(lib.remove(c.id));
  assert.equal(lib.get(c.id), null);
  assert.equal(fs.readdirSync(path.join(lib.dir, 'trash')).length, 1);
});

// ───────── 주소 ─────────

interface Reply { status: number; body: any; headers: http.IncomingHttpHeaders }
function client(port: number) {
  return (method: string, p: string, body?: unknown, headers: Record<string, string> = { 'X-Minion': '1' }): Promise<Reply> => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { ...headers, ...(data ? { 'Content-Length': data.length } : {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const t = Buffer.concat(chunks).toString('utf8'); let b: unknown = t; try { b = JSON.parse(t); } catch { /* 글자 그대로 */ } resolve({ status: res.statusCode!, body: b, headers: res.headers }); });
    });
    req.on('error', reject);
    req.end(data);
  });
}

test('모드·챔피언십·수동 모드 API와 모드 기억', async () => {
  const dir = tmp(), assets = path.join(dir, 'assets'), studioDir = path.join(dir, 'studio');
  fs.mkdirSync(assets);
  const boot = async (remember: boolean) => {
    const e = new OverlayEngine();
    const server = startServer(e, 0, assets, { studioDir, remember });
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as { port: number }).port;
    return { e, port, call: client(port), close: () => { server.closeAllConnections(); server.close(); } };
  };
  let s = await boot(true);
  const settingsBefore = (await s.call('GET', '/api/settings.js')).body;
  try {
    assert.equal((await s.call('GET', '/api/mode')).body.mode, 'live', '처음에는 실시간');
    assert.ok(!settingsBefore.includes('MINION_ASSETS'), '실시간에는 그림 표가 없다');
    // 쓰기 보호: 머리글 없음, 다른 이름으로 접속(DNS rebinding)
    assert.equal((await s.call('PUT', '/api/mode', { mode: 'manual' }, {})).status, 403);
    assert.equal((await s.call('GET', '/api/championships', undefined, { Host: 'evil.example' })).status, 403);
    assert.equal((await s.call('PUT', '/api/mode', { mode: 'x' })).status, 400);
    assert.equal((await s.call('POST', '/api/manual/op', { op: 'undo' })).status, 409, '수동 모드가 아니면 거절');

    const c = (await s.call('POST', '/api/championships', { name: 'Test League' })).body.championship;
    const img = (await s.call('POST', '/api/studio/images', PNG)).body;
    const L = { ...league(30), id: c.id, rev: c.rev };
    L.drivers[0]!.photo = img.ref; L.teams[0]!.logo = img.ref;
    assert.equal((await s.call('PUT', `/api/championships/${c.id}`, { championship: L })).status, 200);

    const msgs: any[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
    ws.on('message', (m) => msgs.push(JSON.parse(m.toString())));
    await new Promise((r) => ws.once('open', r));
    assert.equal((await s.call('PUT', '/api/mode', { mode: 'manual' })).body.mode, 'manual');
    ws.send(JSON.stringify({ type: 'view', view: 'manual' }));
    const conf = await s.call('POST', '/api/manual/op', { op: 'configure', championshipId: c.id, event: { event: 'Round One', evil: 1 }, basis: 'gap' });
    assert.equal(conf.status, 200);
    assert.equal(conf.body.view.roster.entries.length, 30, 'F1의 22대에 묶이지 않는다');
    const ids: string[] = conf.body.view.roster.entries.map((x: { id: string }) => x.id);
    await s.call('POST', '/api/manual/op', { op: 'take', graphic: 'timingTower' });
    await s.call('POST', '/api/manual/op', { op: 'write', cells: [{ e: ids[1], k: 'gap', v: 842 }] });
    const ext = await s.call('POST', '/api/race/external', { drivers: [{ number: 2, gap: 100 }, { number: 3, gap: 2000 }] });
    assert.equal(ext.body.ok, true);
    const view = (await s.call('GET', '/api/manual')).body.view;
    assert.equal(view.state.driverStates[ids[1]!].gap.v, 842, '손으로 고친 값은 외부 데이터가 덮지 않는다');
    assert.equal(view.state.driverStates[ids[2]!].gap.v, 2000);
    await s.call('POST', '/api/manual/op', { op: 'release', cells: [{ e: ids[1], k: 'gap' }] });
    assert.equal((await s.call('GET', '/api/manual')).body.view.state.driverStates[ids[1]!].gap.v, 100, '풀면 외부의 최신 값');
    // 30대 가운데 24번째보다 뒤의 차도 단축키 메시지로 고를 수 있다
    ws.send(JSON.stringify({ type: 'highlight', carIndex: 27 }));
    for (let i = 0; i < 100 && !msgs.some((m) => m.type === 'manual' && m.view?.state.focusedDriver === ids[27]); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(msgs.some((m) => m.type === 'manual' && m.view?.state.focusedDriver === ids[27]), '운영 창이 바뀐 상태를 받는다');
    assert.ok(msgs.some((m) => m.type === 'mode' && m.mode === 'manual'));
    assert.ok(msgs.some((m) => m.type === 'assetsChanged'), '로고 표가 바뀌면 방송 화면이 다시 읽는다');
    const js = (await s.call('GET', '/api/settings.js')).body as string;
    assert.match(js, new RegExp(`MINION_ASSETS=.*${img.ref.slice(6)}`));
    const pic = await s.call('GET', img.url);
    assert.equal(pic.headers['content-type'], 'image/png');
    assert.match(String(pic.headers['content-security-policy']), /sandbox/);
    assert.equal((await s.call('GET', '/studio/assets/..%2f..%2fstate.json')).status, 404);
    ws.terminate();
  } finally { s.close(); }

  // 다시 켜면 수동 모드로, 데이터도 그대로. mock·replay는 실시간
  await new Promise((r) => setTimeout(r, 50));
  s = await boot(true);
  try {
    assert.equal(s.e.mode, 'manual');
    assert.equal(s.e.viewModel().tower.rows.length, 22, '순위표는 실제 중계처럼 22줄까지');
    assert.equal((await s.call('GET', '/api/manual')).body.view.state.classification.length, 30);
    assert.equal((await s.call('PUT', '/api/mode', { mode: 'live' })).body.mode, 'live');
    assert.equal((await s.call('GET', '/api/settings.js')).body, settingsBefore, '실시간으로 돌아오면 설정 스크립트가 예전과 같다');
  } finally { s.close(); }
  fs.writeFileSync(path.join(studioDir, 'state.json'), '{"schema":1,"mode":"manual"}');
  s = await boot(false);
  try { assert.equal(s.e.mode, 'live'); } finally { s.close(); }
});

test('실시간 덮어쓰기 API: 로스터 연결과 값 고정, 다시 켜도 로스터는 남는다', async () => {
  const dir = tmp(), studioDir = path.join(dir, 'studio');
  const boot = async () => { const e = new OverlayEngine(); const server = startServer(e, 0, path.join(dir, 'assets'), { studioDir, remember: true }); await new Promise((r) => server.once('listening', r)); return { e, call: client((server.address() as { port: number }).port), close: () => { server.closeAllConnections(); server.close(); } }; };
  let s = await boot();
  const feed = (e: OverlayEngine, to: number) => { for (const p of generateMockRace()) { if (p.t > to) break; e.ingest(p.data); } };
  try {
    feed(s.e, 60_000);
    const plain = s.e.viewModel().tower.rows.map((r) => r.code);
    const list = (await s.call('GET', '/api/live/override')).body.table;
    assert.ok(list.length > 10);
    const c = (await s.call('POST', '/api/championships', { name: 'L' })).body.championship;
    const L = { ...league(4), id: c.id, rev: c.rev };
    L.drivers[0]!.number = list[0].number; L.drivers[1]!.number = 900; L.drivers[2]!.number = 901; L.drivers[3]!.number = 902;
    await s.call('PUT', `/api/championships/${c.id}`, { championship: L });
    const r = await s.call('POST', '/api/live/override/op', { op: 'roster', championshipId: c.id });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rows = s.e.viewModel().tower.rows;
    assert.equal(rows[0]!.code, 'AST', '번호가 같은 차의 이름이 로스터 것으로');
    assert.deepEqual(rows.slice(1).map((x) => x.code), plain.slice(1), '연결되지 않은 차는 게임 이름 그대로');
    assert.match((await s.call('GET', '/api/settings.js')).body, /"partial":true/);
    assert.equal((await s.call('POST', '/api/live/override/op', { op: 'set', key: list[1].key, k: 'pitStops', v: 7 })).status, 200);
    assert.equal((await s.call('POST', '/api/live/override/op', { op: 'set', key: list[1].key, k: 'pitStops', v: -3 })).status, 400);
    assert.equal((await s.call('GET', '/api/live/override')).body.table.find((x: { key: string }) => x.key === list[1].key).over.pitStops, 7);
  } finally { s.close(); }
  s = await boot();
  try { feed(s.e, 60_000); assert.equal(s.e.viewModel().tower.rows[0]!.code, 'AST'); await s.call('POST', '/api/live/override/op', { op: 'roster' }); assert.notEqual(s.e.viewModel().tower.rows[0]!.code, 'AST'); } finally { s.close(); }
});
