import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { parseControl } from '../src/server/server.ts';
import { Recorder, readRecording } from '../src/replay/recording.ts';
import { generateMockRace } from '../src/mock/scenario.ts';

test('제어 메시지 검증', () => {
  assert.deepEqual(parseControl('{"type":"setTowerMode","mode":"pitStops"}'), { type: 'setTowerMode', mode: 'pitStops' });
  assert.deepEqual(parseControl('{"type":"highlight","carIndex":3}'), { type: 'highlight', carIndex: 3 });
  assert.deepEqual(parseControl('{"type":"highlight","carIndex":null}'), { type: 'highlight', carIndex: null });
  assert.equal(parseControl('{"type":"setTowerMode","mode":"bogus"}'), null);
  assert.equal(parseControl('{"type":"highlight","carIndex":99}'), null);
  assert.equal(parseControl('not json'), null);
});

test('녹화 파일 쓰기/읽기 왕복', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'f1rec-')), 'm.f1rec');
  const src = [...generateMockRace({ totalLaps: 1 })];
  const rec = new Recorder(file);
  for (const p of src) rec.write(p.data, p.t);
  rec.close();
  const back = readRecording(file);
  assert.equal(back.length, src.length);
  assert.ok(back.every((p, i) => p.elapsedMs === src[i]!.t && p.data.equals(src[i]!.data)));
});
