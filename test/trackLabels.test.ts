import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { OverlayEngine } from '../src/engine.ts';
import { parseControl, startServer } from '../src/server/server.ts';
import { CIRCUIT_PRESETS } from '../src/logic/circuitPresetData.ts';
import { presetCorners } from '../src/logic/circuitPresets.ts';
import { TRACK_STYLE, TRACK_STYLE_DEFAULT } from '../src/logic/trackStyle.ts';
import { cornerHalfPx, labelWidthPx } from '../src/logic/trackLabels.ts';
import { learn, learnedDirector, placeCar, sessionState, stadium, type Track } from './trackFixtures.ts';

/** 공식 지도 모양으로 만든 트랙 (길이 L m) */
function presetTrack(id: number, L = 5200): Track {
  const s = CIRCUIT_PRESETS[id]!.shape, M = s.length / 2;
  const P = (i: number) => ({ x: s[(i % M) * 2]!, z: s[(i % M) * 2 + 1]! });
  let per = 0;
  for (let i = 0; i < M; i++) per += Math.hypot(P(i + 1).x - P(i).x, P(i + 1).z - P(i).z);
  const k = L / per, pts: Track['pts'] = [];
  for (let i = 0; i < M; i++) for (let j = 0; j < 10; j++) { const a = P(i), b = P(i + 1); pts.push({ x: (a.x + (b.x - a.x) * j / 10) * k, z: (a.z + (b.z - a.z) * j / 10) * k }); }
  return { pts, L };
}
function setup(id: number, labels: 'priority' | 'all' = 'priority') {
  const t = presetTrack(id);
  const { dir, reg } = learnedDirector(t, id);
  dir.trigger(true);
  const c = reg.get(id)!;
  c.user.corners = presetCorners(CIRCUIT_PRESETS[id]!, t.L).map((x) => ({ ...x, source: 'user' as const }));
  c.user.style = { labels };
  return { t, dir, reg, st: sessionState(id, t.L) };
}

test('트랙맵 이름표: 지도 상자 밖으로 나가지 않고, 서로 겹치지 않고, 자리가 튀지 않는다 (20대 행렬)', () => {
  for (const id of [2, 10, 13]) for (const labels of ['priority', 'all'] as const) {
    const { t, dir, st } = setup(id, labels);
    const last = new Map<number, { dx: number; dy: number; f: number }>();
    let moves = 0, frames = 0;
    for (let f = 0; f < 200; f++) {
      st.sessionTime = 100 + f / 10; st.sessionPacketAt = st.sessionTime;
      for (let i = 0; i < 20; i++) placeCar(st, t, i, (f / 10) * 62 - i * 70 + t.L);
      const vm = dir.build(st, 4, null, { battle: [1, 2] })!;
      const u = vm.upp!, b = vm.fit!, H = 27 * u;
      const L = vm.cars.filter((c) => c.label);
      assert.ok(L.some((c) => c.focus), '비추는 차는 늘 보인다');
      for (const c of L) {
        const q = c.label!;
        assert.ok(q.x - q.w / 2 >= b.x - 1.5 && q.x + q.w / 2 <= b.x + b.w + 1.5 && q.y - H / 2 >= b.y - 1.5 && q.y + H / 2 <= b.y + b.h + 1.5, `${id} ${c.code} 지도 밖`);
        for (const o of L) if (o !== c) assert.ok(Math.abs(o.label!.x - q.x) >= (o.label!.w + q.w) / 2 - 2 || Math.abs(o.label!.y - q.y) >= H - 2, `${id} 이름표 겹침`);
        const p = last.get(c.carIndex), dx = (q.x - c.x) / u, dy = (q.y - c.y) / u;
        frames++;
        if (p && p.f === f - 1 && Math.hypot(p.dx - dx, p.dy - dy) > 12) moves++;
        last.set(c.carIndex, { dx, dy, f });
      }
    }
    assert.ok(moves / (frames / 10) < 0.35, `${id} ${labels}: 이름표 하나가 초당 ${(moves / (frames / 10)).toFixed(2)}번 옮겨 다님`);
  }
});

test('코너 번호: 지도 안에 있고 도로에 덮이지 않는다. TURN 1은 글자 폭까지 비운다', () => {
  for (const id of [0, 4, 11, 12, 13]) {
    const { t, dir, st } = setup(id);
    placeCar(st, t, 0, 10);
    const vm = dir.build(st, 0)!;
    const u = vm.upp!, pts = vm.path.split(' ').map((s) => s.split(',').map(Number));
    for (const c of vm.corners!) {
      const h = cornerHalfPx({ label: c.label, prefix: c.prefix ?? null, name: null }, 13);
      assert.ok(c.lx - h.hw * u >= vm.fit!.x - 1 && c.lx + h.hw * u <= vm.fit!.x + vm.fit!.w + 1, `${id} T${c.label} 지도 밖`);
      const on = pts.filter((p) => Math.abs(p[0]! - c.lx) < h.hw * u && Math.abs(p[1]! - c.ly) < h.hh * u).length;
      assert.equal(on, 0, `${id} T${c.label} 도로와 겹침`);
    }
  }
});

test('코너 번호: 끌어 놓은 자리는 그대로, 이름표가 덮은 번호는 숨김 목록에', () => {
  const { t, dir, reg, st } = setup(13);
  placeCar(st, t, 0, 10);
  const c5 = reg.get(13)!.user.corners!.find((c) => c.number === '5')!;
  c5.labelOffset = { dx: 40, dy: -25 };
  const v = dir.build(st, 0)!.corners!.find((c) => c.label === '5')!;
  assert.ok(Math.abs(v.lx - (v.bx! + 40)) <= 1 && Math.abs(v.ly - (v.by! - 25)) <= 1);
  for (let d = 0; d < t.L; d += 50) {
    st.sessionTime += 5; st.sessionPacketAt = st.sessionTime;
    placeCar(st, t, 0, d);
    const vm = dir.build(st, 0)!, q = vm.cars[0]!.label!, u = vm.upp!;
    for (const c of vm.corners!) if (Math.abs(c.lx - q.x) < q.w / 2 - 2 && Math.abs(c.ly - q.y) < 13 * u) assert.ok(vm.coveredCorners!.includes(c.id), `T${c.label}`);
  }
});

test('이름표 상자 폭: 세 글자 평균이 중계 실측 80px 근처', () => {
  const w = ['VER', 'NOR', 'PIA', 'RUS', 'LEC', 'HAM', 'ALB', 'SAI'].map((c) => labelWidthPx(c, 24));
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) / w.length - 80) < 3);
});

test('코너 번호 켜기/끄기: 뒤집기·지정, 설정에 저장, 서킷별 값이 있어도 바로 바뀐다', async () => {
  assert.deepEqual(parseControl('{"type":"trackMapCorners"}'), { type: 'trackMapCorners' });
  assert.deepEqual(parseControl('{"type":"trackMapCorners","on":false}'), { type: 'trackMapCorners', on: false });
  assert.equal(parseControl('{"type":"trackMapCorners","on":1}'), null);
  const assets = fs.mkdtempSync(path.join(os.tmpdir(), 'tmc-'));
  const e = new OverlayEngine();
  const server = startServer(e, 0, assets);
  await new Promise((r) => server.once('listening', r));
  const ws = new WebSocket(`ws://127.0.0.1:${(server.address() as { port: number }).port}/ws`);
  try {
    const t = stadium();
    learn(e.trackMapDirector, t, 97);
    e.state.session = sessionState(97, t.L).session;
    e.circuits.get(97)!.user.style = { showCorners: true, rotation: 30 };
    e.trackMapDirector.trigger(true);
    await new Promise((r) => ws.once('open', r));
    const press = async (msg: object, want: boolean) => {
      ws.send(JSON.stringify(msg));
      for (let i = 0; i < 100 && TRACK_STYLE.showCorners !== want; i++) await new Promise((r) => setTimeout(r, 10));
      assert.equal(e.trackMapDirector.build(e.state, null)!.style!.showCorners, want);
      assert.equal(JSON.parse(fs.readFileSync(path.join(assets, 'settings.json'), 'utf8')).options.trackMapStyle.showCorners, want);
    };
    await press({ type: 'trackMapCorners' }, false);
    assert.deepEqual(e.circuits.get(97)!.user.style, { rotation: 30 }, '다른 서킷별 값은 그대로');
    await press({ type: 'trackMapCorners' }, true);
    await press({ type: 'trackMapCorners', on: false }, false);
  } finally {
    ws.terminate();
    server.closeAllConnections(); server.close();
    Object.assign(TRACK_STYLE, TRACK_STYLE_DEFAULT);
  }
});
