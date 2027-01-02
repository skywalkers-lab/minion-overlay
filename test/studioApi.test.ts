/** MINION Studio 서버 주소: 모드, 챔피언십, 서킷, 수동 모드 조작, 편집 화면 코드 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { OverlayEngine } from '../src/engine.ts';
import { closedCurve, closedLength, outlineFrom } from '../src/race/outline.ts';
import { startServer } from '../src/server/server.ts';
import { league } from './studioHelpers.ts';

async function boot(dir: string) {
  const engine = new OverlayEngine();
  const server = startServer(engine, 0, path.join(dir, 'assets'), { studioDir: path.join(dir, 'studio'), remember: true });
  await new Promise<void>((r) => server.once('listening', () => r()));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = async (method: string, url: string, body?: unknown, headers: Record<string, string> = { 'X-Minion': '1' }) => {
    const r = await fetch(base + url, { method, headers, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) }) });
    const text = await r.text();
    let v: any = text;
    try { v = JSON.parse(text); } catch { /* 글자 */ }
    return { status: r.status, type: r.headers.get('content-type') ?? '', v };
  };
  const stop = () => new Promise<void>((done) => { server.closeAllConnections(); (server as http.Server).close(() => done()); });
  return { engine, call, stop };
}
const temp = (t: { after(fn: () => void): void }) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-api-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('챔피언십 저장 → 수동 모드 준비 → 값·순위·사건 → 다시 켜도 그대로', async (t) => {
  const dir = temp(t);
  let s = await boot(dir);
  const c = (await s.call('POST', '/api/championships', { name: '리그' })).v.championship;
  const saved = await s.call('PUT', `/api/championships/${c.id}`, { championship: { ...league(6), id: c.id, rev: c.rev } });
  assert.equal(saved.status, 200);
  // 다른 창에서 먼저 고친 경우
  assert.equal((await s.call('PUT', `/api/championships/${c.id}`, { championship: { ...league(6), id: c.id, rev: c.rev } })).status, 409);
  // 수동 모드가 아니면 조작할 수 없다
  assert.equal((await s.call('POST', '/api/manual/op', { op: 'undo' })).status, 409);
  assert.equal((await s.call('PUT', '/api/mode', { mode: 'manual' })).v.mode, 'manual');
  const op = (b: object) => s.call('POST', '/api/manual/op', b);
  const ids: string[] = (await op({ op: 'configure', championshipId: c.id, event: { event: 'TEST GP' } })).v.view.roster.entries.map((e: { id: string }) => e.id);
  assert.equal(ids.length, 6);
  await op({ op: 'write', cells: [{ e: ids[1], k: 'interval', v: 842 }, { e: null, k: 'totalLaps', v: 30 }] });
  // 한 칸이라도 틀리면 아무것도 쓰지 않는다
  const bad = await op({ op: 'write', cells: [{ e: ids[2], k: 'lastLap', v: 84000 }, { e: ids[2], k: 'tyre', v: 'X' }] });
  assert.equal(bad.status, 400);
  const over = (await op({ op: 'event', type: 'overtake', primary: ids[1], secondary: ids[0] })).v.view;
  assert.deepEqual(over.state.classification.slice(0, 2), [ids[1], ids[0]]);
  assert.equal(over.state.driverStates[ids[1]!].overtakesMade.v, 1);
  assert.equal(over.state.driverStates[ids[2]!].lastLap?.v ?? null, null);
  await s.stop();
  s = await boot(dir);
  const again = await s.call('GET', '/api/manual');
  assert.equal(again.status, 200, '마지막 모드로 다시 시작');
  assert.deepEqual(again.v.view.state.classification.slice(0, 2), [ids[1], ids[0]]);
  await s.stop();
});

test('다른 사이트가 보낸 요청은 받지 않는다', async (t) => {
  const s = await boot(temp(t));
  assert.equal((await s.call('PUT', '/api/mode', { mode: 'manual' }, {})).status, 403);
  assert.equal((await s.call('GET', '/api/mode')).v.mode, 'live');
  await s.stop();
});

test('내 서킷: 그린 선이 트랙 길이에 맞는 지도가 되고 파일로 남는다', async (t) => {
  const dir = temp(t);
  let s = await boot(dir);
  const points = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 0, y: 200 }];
  const made = await s.call('POST', '/api/studio/circuits', { name: '우리 서킷', city: '용인', country: 'KR', length: 4500, sector2: 0.35, sector3: 0.7, zones: 12, drawing: { points, image: null, width: 800, height: 600 } });
  assert.equal(made.status, 200);
  const id = made.v.circuit.circuit.trackId;
  assert.equal(id, 1000);
  assert.equal(made.v.circuit.circuit.learned.sector2, 1575);
  assert.equal((await s.call('POST', '/api/studio/circuits', { name: '', length: 4500 })).status, 400);
  assert.equal((await s.call('PUT', '/api/studio/circuits/3', { name: 'x', length: 4500 })).status, 400, '게임 서킷은 여기서 못 고친다');
  await s.stop();
  s = await boot(dir);
  const back = await s.call('GET', `/api/studio/circuits/${id}`);
  assert.equal(back.v.info.name, '우리 서킷'); assert.equal(back.v.info.country, 'kr'); assert.equal(back.v.custom.drawing.points.length, 4);
  assert.ok((await s.call('GET', '/api/studio/circuits')).v.circuits[0].outline);
  await s.stop();
});

test('그린 선의 계산: 길이를 맞추고 첫 점이 출발선', () => {
  const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  const o = outlineFrom(sq, 4000)!;
  assert.equal(o.x.length, 360);
  const L = closedLength(o.x.map((x, i) => ({ x, y: o.y[i]! })));
  assert.ok(Math.abs(L - 4000) < 15, String(L));
  const c = closedCurve(sq), k = 4000 / closedLength(c);
  // 첫 칸은 첫 점 바로 다음, 마지막 칸은 바로 앞
  const near = (i: number) => Math.hypot(o.x[i]! - o.x[0]!, o.y[i]! - o.y[0]!);
  assert.ok(near(359) < 4000 / 360 + 1 && k > 1);
  assert.equal(outlineFrom(sq.slice(0, 2), 4000), null);
});

test('편집 화면: 페이지와 묶은 코드', async (t) => {
  const s = await boot(temp(t));
  const page = await s.call('GET', '/studio/');
  assert.equal(page.status, 200); assert.match(page.type, /html/); assert.match(page.v, /app\.js/);
  const js = await s.call('GET', '/studio/app.js');
  assert.equal(js.status, 200); assert.match(js.type, /javascript/); assert.ok(js.v.length > 50_000);
  assert.equal((await s.call('GET', '/studio/nothing.js')).status, 404);
  await s.stop();
});
