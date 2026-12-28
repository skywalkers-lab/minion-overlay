import { test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { parseTargets, UdpForwarder } from '../src/udp/forward.js';
import { sanitizeSettings } from '../src/settings.js';

test('parseTargets: 형식, localhost, 중복, 고리, 최대 4곳', () => {
  const r = parseTargets('127.0.0.1:20778, localhost:20778; 10.0.0.2:20777 bad 1.2.3.4:80 127.0.0.1:20777', 20777);
  assert.deepEqual(r.targets, [{ host: '127.0.0.1', port: 20778 }, { host: '10.0.0.2', port: 20777 }]);
  assert.equal(r.errors.length, 3);
  const many = parseTargets('1.1.1.1:2001,1.1.1.1:2002,1.1.1.1:2003,1.1.1.1:2004,1.1.1.1:2005');
  assert.equal(many.targets.length, 4);
  assert.equal(many.errors.length, 1);
});

test('설정 정리: 기본 꺼짐, 잘못된 값은 기본으로', () => {
  const s = sanitizeSettings({ options: { udpForward: { on: 'yes', targets: 5 } } } as never);
  assert.equal(s.options.udpForward.on, false);
  assert.equal(typeof s.options.udpForward.targets, 'string');
});

test('UdpForwarder: 받은 패킷을 그대로 보낸다', async () => {
  const sink = dgram.createSocket('udp4');
  await new Promise<void>((r) => sink.bind(0, '127.0.0.1', () => r()));
  const port = (sink.address() as { port: number }).port;
  const got = new Promise<Buffer>((r) => sink.once('message', (m) => r(m)));
  const f = new UdpForwarder();
  f.configure({ on: true, targets: `127.0.0.1:${port}` }, 20777);
  f.forward(Buffer.from([1, 2, 3, 4]));
  assert.deepEqual([...(await got)], [1, 2, 3, 4]);
  f.configure({ on: false, targets: `127.0.0.1:${port}` }, 20777);
  assert.deepEqual(f.stats.targets, []);
  f.close(); sink.close();
});
