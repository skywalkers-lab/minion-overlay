import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { UdpReceiver } from '../src/udp/receiver.ts';
import { UdpForwarder } from '../src/udp/forward.ts';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/settings.ts';
import { OverlayEngine } from '../src/engine.ts';
import { startServer } from '../src/server/server.ts';
import { createZip } from '../src/server/zip.ts';

function bound(opts: { port?: number; host?: string; reuseAddr?: boolean } = {}): Promise<dgram.Socket> {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: opts.reuseAddr ?? false });
  return new Promise((resolve, reject) => { s.once('error', reject); s.bind(opts.port ?? 0, opts.host, () => resolve(s)); });
}
const portOf = (s: dgram.Socket) => (s.address() as AddressInfo).port;
const closed = (s: dgram.Socket) => new Promise<void>((r) => s.close(() => r()));
/** 비어 있는 서로 다른 포트 n개 */
async function freePorts(n: number): Promise<number[]> {
  const all = await Promise.all(Array.from({ length: n }, () => bound()));
  const ports = all.map(portOf);
  await Promise.all(all.map(closed));
  return ports;
}
const freePort = async () => (await freePorts(1))[0]!;
async function until(ok: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('시간 초과'); await new Promise((r) => setTimeout(r, 10)); }
}
async function sendTo(port: number, byte: number): Promise<void> {
  const s = dgram.createSocket('udp4');
  await new Promise<void>((resolve, reject) => s.send(Buffer.from([byte]), port, '127.0.0.1', (e) => (e ? reject(e) : resolve())));
  await closed(s);
}

test('수신 포트 설정: 기본 20777, 범위 밖·숫자가 아닌 값은 기본으로', () => {
  assert.equal(DEFAULT_SETTINGS.network.udpPort, 20777);
  const port = (v: unknown) => sanitizeSettings({ network: { udpPort: v } }).network.udpPort;
  assert.equal(port(20888), 20888);
  assert.equal(port(1024), 1024);
  assert.equal(port(65535), 65535);
  for (const bad of [1023, 65536, 20777.5, '20888', null, undefined, NaN]) assert.equal(port(bad), 20777, String(bad));
  assert.equal(sanitizeSettings({}).network.udpPort, 20777);
});

test('UdpReceiver: 포트를 바꾸면 새 포트로 받고 옛 포트는 놓는다', async () => {
  const got: number[] = [];
  const r = new UdpReceiver((b) => got.push(b[0]!));
  const [a, b] = await freePorts(2) as [number, number];
  try {
    await r.setPort(a);
    await sendTo(a, 1);
    await until(() => got.includes(1));
    assert.equal(r.status().port, a);
    assert.notEqual(r.status().lastPacketAgoMs, null);

    await r.setPort(b);
    assert.equal(r.status().port, b);
    assert.equal(r.status().lastPacketAgoMs, null, '새 포트로는 아직 받은 것이 없다');
    await sendTo(b, 2);
    await until(() => got.includes(2));
    await closed(await bound({ port: a })); // 옛 포트가 비어 있어야 열린다
  } finally { r.close(); }
});

test('UdpReceiver: 다른 프로그램이 같은 포트를 같이 쓰면 inUse로 알린다', async () => {
  const other = await bound({ host: '127.0.0.1', reuseAddr: true });
  const r = new UdpReceiver(() => {});
  try {
    await r.setPort(portOf(other));
    assert.equal(r.status().port, portOf(other));
    assert.equal(r.status().inUse, true);
    await r.setPort(await freePort());
    assert.equal(r.status().inUse, false);
  } finally { r.close(); await closed(other); }
});

// Windows는 같이 쓰기로 열면 이미 쓰는 포트도 열릴 수 있어 (위의 inUse 경우) 실패를 만들 수 없다
test('UdpReceiver: 새 포트를 열지 못하면 받던 포트로 계속 받고 오류를 알린다', { skip: process.platform === 'win32' }, async () => {
  const other = await bound();
  const got: number[] = [];
  const r = new UdpReceiver((b) => got.push(b[0]!));
  const a = await freePort();
  try {
    await r.setPort(a);
    await r.setPort(portOf(other));
    const st = r.status();
    assert.equal(st.port, a);
    assert.equal(st.wanted, portOf(other));
    assert.equal(st.error, 'EADDRINUSE');
    await sendTo(a, 7);
    await until(() => got.includes(7));
    await r.setPort(a);
    assert.equal(r.status().error, null);
  } finally { r.close(); await closed(other); }
});

test('UdpReceiver: --udp-port로 고정하면 설정이 바뀌어도 그 포트', async () => {
  const fixed = await freePort();
  const r = new UdpReceiver(() => {}, fixed);
  try {
    await r.setPort(await freePort());
    assert.equal(r.status().port, fixed);
    assert.equal(r.status().fixed, true);
  } finally { r.close(); }
});

test('UdpForwarder: 수신 포트가 바뀌면 자기 자신으로 가는 고리를 다시 거른다', () => {
  const f = new UdpForwarder();
  const s = { on: true, targets: '127.0.0.1:20778, 127.0.0.1:20779' };
  f.configure(s, 20777);
  assert.deepEqual(f.stats.targets, ['127.0.0.1:20778', '127.0.0.1:20779']);
  f.configure(s, 20778);
  assert.deepEqual(f.stats.targets, ['127.0.0.1:20779']);
  f.close();
});

test('설정 저장 API: 수신 포트를 바꾸면 다시 켜지 않아도 그 포트로 받고, 묶음을 가져와도 이 PC의 포트는 그대로', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minion-udp-'));
  const engine = new OverlayEngine();
  const [a, b] = await freePorts(2) as [number, number];
  const r = new UdpReceiver(() => {});
  engine.receiver = r;
  const server = startServer(engine, 0, dir);
  await new Promise<void>((resolve) => (server.listening ? resolve() : server.once('listening', () => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const W = { 'X-Minion': '1' };
  const put = (udpPort: number) => fetch(`${base}/api/settings`, { method: 'PUT', headers: W, body: JSON.stringify({ network: { udpPort } }) });
  try {
    await r.setPort(a);
    assert.equal((await put(b)).status, 200);
    const st = await (await fetch(`${base}/api/udp`)).json() as { udp: { port: number; error: string | null } };
    assert.equal(st.udp.port, b);
    assert.equal(st.udp.error, null);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).network.udpPort, b);

    const pack = createZip([{ name: 'settings.json', data: Buffer.from(JSON.stringify({ text: { wordmark: 'PACK' }, network: { udpPort: a } })) }]);
    assert.equal((await fetch(`${base}/api/pack`, { method: 'POST', headers: W, body: new Uint8Array(pack) })).status, 200);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    assert.equal(saved.text.wordmark, 'PACK');
    assert.equal(saved.network.udpPort, b);
    assert.equal(r.status().port, b);
  } finally {
    r.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
