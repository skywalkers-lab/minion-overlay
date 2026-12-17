import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TrackSituationEngine, zoneName, type SituationInput } from '../src/logic/trackSituation.ts';
import { emptyUser } from '../src/logic/circuits.ts';
import { OverlayEngine } from '../src/engine.ts';
import { TRACK_STYLE } from '../src/logic/trackStyle.ts';
import { startServer } from '../src/server/server.ts';
import { corner, learn, placeCar, sessionState, stadium } from './trackFixtures.ts';

const L = 5000;
const zonesAt = (flags: number[], starts?: number[]) => (starts ?? flags.map((_, i) => i / flags.length)).map((zoneStart, i) => ({ zoneStart, zoneFlag: flags[i]! }));
const input = (o: Partial<SituationInput> = {}): SituationInput => ({ corners: [], cornersVerified: false, zoneNames: {}, disconnected: false, sessionPacketAt: 100, ...o });
const CORNERS = [corner('t1', '1', 300, 380, 450), corner('t2', '2', 900, 950, 1000, 'RIGHT'), corner('t3', '3', 1100, 1150, 1200), corner('t4', '4', 2600, 2650, 2700, 'RIGHT')];

test('마샬 구간: 시작 순 정렬, 끝 = 다음 구간 시작, 마지막은 출발선을 넘어 첫 구간까지, 원래 인덱스 유지', () => {
  const st = sessionState(1, L, { marshalZones: zonesAt([0, 0, 0, 0], [0.5, 0, 0.75, 0.25]) });
  const s = new TrackSituationEngine().update(st, input());
  assert.deepEqual(s.zones.map((z) => [z.index, z.start, z.end]), [[1, 0, 1250], [3, 1250, 2500], [0, 2500, 3750], [2, 3750, 0]]);
  assert.ok(s.zones.every((z) => z.flag === 'NONE'));
});

test('황색기: 해당 구간만, 이웃 구간은 하나로 (출발선 넘는 것 포함), 떨어진 구간은 따로 + YELLOW FLAGS 문구', () => {
  const eng = new TrackSituationEngine();
  const st = sessionState(1, L, { marshalZones: zonesAt([3, 0, 3, 3, 0, 0, 0, 0, 0, 3]) });
  const s = eng.update(st, input());
  const y = s.segments.filter((g) => g.flag === 'YELLOW');
  assert.deepEqual(y.map((g) => g.zones), [[2, 3], [9, 0]]);
  assert.deepEqual([y[1]!.start, y[1]!.end], [4500, 500], '마지막 + 첫 구간이 출발선을 넘어 한 덩어리');
  assert.equal(s.message!.label, 'YELLOW FLAGS');
  assert.ok(!JSON.stringify(s).includes('DOUBLE'), '이중 황색기는 만들지 않음');
  // 같은 상태면 같은 문구 (다시 재생되지 않음), 발령 시각도 그대로
  st.sessionTime = 101; st.sessionPacketAt = 101;
  const s2 = eng.update(st, input({ sessionPacketAt: 101 }));
  assert.deepEqual(s2.message, s.message);
  assert.equal(s2.zones[2]!.since, 100);
});

test('위치 이름: 사용자 확정 코너면 TURN, 아니면 섹터, 사용자 이름이 먼저. 코너 사이·진입·탈출·메인 스트레이트', () => {
  const nm = (s: number, e: number, verified = true, user?: string) => zoneName(s, e, L, CORNERS, verified, [1], 0, user);
  assert.equal(nm(350, 420).name, 'TURN 1');
  assert.equal(nm(800, 1250).name, 'TURNS 2–3');
  assert.equal(nm(800, 1250).short, 'TURNS 2–3');
  assert.equal(nm(200, 320).name, 'APPROACH TO TURN 1');
  assert.equal(nm(200, 320).short, 'TURN 1');
  assert.equal(nm(420, 600).name, 'EXIT OF TURN 1');
  assert.equal(nm(1500, 2000).name, 'BETWEEN TURNS 3 AND 4');
  assert.equal(nm(1500, 2000).short, 'TURNS 3–4');
  assert.equal(nm(4800, 100).name, 'MAIN STRAIGHT');
  assert.equal(nm(350, 420, false).name, 'SECTOR 1', '자동 후보 코너는 번호로 부르지 않음');
  assert.equal(nm(350, 420, true, 'CASINO SQUARE').name, 'CASINO SQUARE');
  assert.equal(zoneName(0, 100, L, [], false, [], 4).name, 'MARSHAL ZONE 05', '섹터도 모르면 구간 번호');
  // 구간 시작이 이미 코너 안이면 그 코너가 먼저 (TURNS 6–5 같은 거꾸로 이름 방지)
  assert.equal(zoneName(1120, 2650, L, CORNERS, true, [1], 0).name, 'TURNS 3–4');
  // 엔진 메시지: 확정 코너 + 한 섹터 → 'SECTOR 1 — TURN 1'
  const st = sessionState(1, L, { marshalZones: zonesAt([0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], Array.from({ length: 20 }, (_, i) => i * 0.05)), sector2LapDistanceStart: 1700, sector3LapDistanceStart: 3400 });
  const s = new TrackSituationEngine().update(st, input({ corners: CORNERS, cornersVerified: true }));
  assert.deepEqual(s.message, { label: 'YELLOW FLAG', sublabel: 'SECTOR 1 — TURN 1' });
});

test('데이터 끊김: Session 패킷이 5초 넘게 없거나 연결이 끊기면 깃발은 UNKNOWN (오래된 황색기를 지금 것처럼 두지 않음)', () => {
  const eng = new TrackSituationEngine();
  const st = sessionState(1, L, { marshalZones: zonesAt([3, 0, 0, 0]) });
  assert.equal(eng.update(st, input()).segments.length, 1);
  st.sessionTime = 107;
  const s = eng.update(st, input({ sessionPacketAt: 100 }));
  assert.ok(s.stale && s.segments.length === 0 && s.zones.every((z) => z.flag === 'UNKNOWN') && s.message === null);
  st.sessionTime = 101;
  assert.ok(eng.update(st, input({ sessionPacketAt: 101, disconnected: true })).stale);
  // 세션이 바뀌면 처음부터 (발령 시각 이어 쓰지 않음)
  st.sessionUID = 99n; st.sessionTime = 5;
  const s3 = eng.update(st, input({ sessionPacketAt: 5 }));
  assert.equal(s3.zones[0]!.since, 5);
});

test('사고 후보: 황색 구간에서 멈춘 차만 (피트·차고 제외), 충돌 이벤트가 있으면 HIGH, 황색 구간 밖 리타이어는 위치로 안 씀', () => {
  const t = stadium();
  const st = sessionState(1, t.L, { marshalZones: zonesAt([0, 3, 0, 0]) });
  const zoneMid = t.L * 0.3;
  placeCar(st, t, 0, zoneMid); st.cars[0]!.telemetry = { speed: 5 } as never;
  placeCar(st, t, 1, zoneMid + 20, { pitStatus: 1 }); st.cars[1]!.telemetry = { speed: 0 } as never;
  placeCar(st, t, 2, zoneMid + 40); st.cars[2]!.telemetry = { speed: 3 } as never;
  st.events.push({ sessionTime: 99, event: { code: 'COLL', vehicle1Idx: 2, vehicle2Idx: 7 } as never });
  placeCar(st, t, 3, t.L * 0.8, { resultStatus: 7 }); // 황색기 없는 곳의 리타이어
  const eng = new TrackSituationEngine();
  assert.equal(eng.update(st, input()).incidents.length, 0, '멈춘 지 2초 전');
  st.sessionTime = 102.5; st.sessionPacketAt = 102.5;
  const inc = eng.update(st, input({ sessionPacketAt: 102.5 })).incidents;
  assert.deepEqual(inc.map((i) => [i.carIndex, i.kind, i.confidence, i.estimated]).sort(), [[0, 'stopped', 'MEDIUM', true], [2, 'collision', 'HIGH', true]].sort());
  assert.ok(inc.every((i) => Math.abs(i.distance - (i.carIndex === 0 ? zoneMid : zoneMid + 40)) < 1), '사고 위치 = 차의 실제 랩 거리 (구간 가운데 아님)');
  // 차가 다시 움직이면 끝남 표시
  st.cars[0]!.telemetry = { speed: 150 } as never; st.sessionTime = 104; st.sessionPacketAt = 104;
  assert.ok(eng.update(st, input({ sessionPacketAt: 104 })).incidents.find((i) => i.carIndex === 0)!.endedAt === 104);
});

test('엔진: 타워 황색기 띠 문구 = 트랙 상황 엔진 (사용자 코너 있으면 TURN), 지도는 같은 구간을 칠한다', () => {
  const e = new OverlayEngine();
  const t = stadium();
  learn(e.trackMapDirector, t, 96);
  e.circuits.setUser(96, { ...emptyUser(), style: { showFlagLocationLabels: true }, corners: [corner('a', '7', t.L * 0.27, t.L * 0.3, t.L * 0.33)] });
  Object.assign(e.state, sessionState(96, t.L, { marshalZones: zonesAt([0, 3, 0, 0, 0]), sector2LapDistanceStart: t.L * 0.2, sector3LapDistanceStart: t.L * 0.6 }));
  placeCar(e.state, t, 0, 100);
  e.control({ type: 'trackMap', on: true });
  const vm = e.viewModel();
  assert.deepEqual([vm.tower.status?.label, vm.tower.status?.sublabel], ['YELLOW FLAG', 'SECTOR 2 — TURN 7']);
  assert.equal(vm.trackMap!.flags!.length, 1);
  assert.equal(vm.trackMap!.flags![0]!.name, 'TURN 7');
});

test('타워: 황색기가 풀리면 GREEN FLAG / TRACK CLEAR 띠가 잠깐 (추정 4초), TRACK HAZARD 문구 선택, 지도는 방송 상자(385×255)에 맞춤', () => {
  const e = new OverlayEngine();
  const t = stadium();
  learn(e.trackMapDirector, t, 97);
  Object.assign(e.state, sessionState(97, t.L, { marshalZones: zonesAt([0, 3, 0, 0, 0]), sector2LapDistanceStart: t.L * 0.2, sector3LapDistanceStart: t.L * 0.6 }));
  placeCar(e.state, t, 0, 100);
  e.control({ type: 'trackMap', on: true });
  e.state.sessionTime = 100;
  const prev = TRACK_STYLE.towerYellowText;
  try {
    TRACK_STYLE.towerYellowText = 'hazard';
    assert.deepEqual([e.viewModel().tower.status?.kind, e.viewModel().tower.status?.sublabel], ['yellowFlag', 'TRACK HAZARD']);
  } finally { TRACK_STYLE.towerYellowText = prev; }
  const vm0 = e.viewModel();
  assert.ok(vm0.trackMap!.upp! > 0 && Math.abs(vm0.trackMap!.fit!.w / vm0.trackMap!.fit!.h - 385 / 255) < 0.01);
  e.state.session!.marshalZones = zonesAt([0, 1, 0, 0, 0]);
  e.state.sessionTime = 101;
  assert.deepEqual([e.viewModel().tower.status?.kind, e.viewModel().tower.status?.sublabel], ['greenFlag', 'TRACK CLEAR']);
  e.state.sessionTime = 103.9;
  assert.equal(e.viewModel().tower.status?.kind, 'greenFlag');
  e.state.sessionTime = 104.5;
  assert.equal(e.viewModel().tower.status, null);
  e.state.sessionTime = 104.8;
  assert.equal(e.viewModel().tower.status, null, '한 번 끝나면 다시 안 뜬다');
});

test('서킷 API: 목록·상세·잘못된 값은 저장 거절·저장·미리보기(저장 안 함)·되돌리기·내보내기/가져오기', async () => {
  const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'capi-'));
  const e = new OverlayEngine();
  const server = startServer(e, 0, assets);
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  const t = stadium();
  learn(e.trackMapDirector, t, 97);
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/circuits${p}`, { method, headers: { 'X-Minion': '1', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: r.status, j: await r.json() as any };
  };
  try {
    const list = await call('GET', '');
    assert.equal(list.j.circuits[0].trackId, 97);
    const det = await call('GET', '/97');
    assert.equal(det.j.ready, true);
    assert.equal(det.j.center.length, 360);
    assert.ok(det.j.autoCorners.length >= 4);
    const bad = await call('PUT', '/97', { user: { corners: [{ id: 'x', number: '1', entry: 10, apex: 9000, exit: 20 }] } });
    assert.equal(bad.status, 400);
    assert.equal(e.circuits.get(97)!.user.corners, null, '거절되면 그대로');
    const corners = det.j.autoCorners.map((c: any, i: number) => ({ ...c, number: i === 0 ? '1A' : c.number }));
    const pv = await call('POST', '/97/preview', { user: { corners }, distance: corners[0].apex });
    assert.equal(pv.j.halo.number, '1A');
    assert.equal(e.circuits.get(97)!.user.corners, null, '미리보기는 저장 안 함');
    const ok = await call('PUT', '/97', { user: { corners, style: { rotation: 30 } } });
    assert.equal(ok.status, 200);
    assert.equal(e.circuits.get(97)!.user.corners![0]!.number, '1A');
    assert.ok(fs.existsSync(path.join(assets, 'circuits', '97.json')));
    const exp = await fetch(`http://127.0.0.1:${port}/api/circuits/97/export`).then((r) => r.text());
    await call('DELETE', '/97?part=corners');
    assert.equal(e.circuits.get(97)!.user.corners, null);
    assert.equal(e.circuits.get(97)!.user.style.rotation, 30, '코너만 되돌림');
    const dry = await call('POST', '/import?dry=1', exp);
    assert.equal(dry.j.imported, 0);
    assert.equal(e.circuits.get(97)!.user.corners, null, 'dry는 검증만');
    const imp = await call('POST', '/import', exp);
    assert.equal(imp.j.imported, 1);
    assert.equal(e.circuits.get(97)!.user.corners![0]!.number, '1A');
    const remote = await fetch(`http://127.0.0.1:${port}/api/circuits/97`, { method: 'PUT', body: '{}' });
    assert.equal(remote.status, 403, 'X-Minion 머리글 없는 쓰기는 거절');
  } finally {
    await new Promise((r) => server.close(r));
    e.stop();
  }
});
void http;
