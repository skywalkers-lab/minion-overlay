import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createZip, readZip } from '../src/server/zip.ts';
import { safePackPath } from '../src/server/server.ts';

test('에셋 묶음: zip 만들고 다시 읽으면 내용이 같다 (압축·무압축, 한글 이름)', () => {
  const files = [
    { name: 'settings.json', data: Buffer.from(JSON.stringify({ a: 1, b: 'x'.repeat(500) })) },
    { name: 'teams/ferrari.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
    { name: 'drivers/한글.png', data: Buffer.alloc(0) },
  ];
  const back = readZip(createZip(files));
  assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
  back.forEach((f, i) => assert.ok(f.data.equals(files[i]!.data)));
});

test('에셋 묶음: 폴더 밖·절대 경로·모르는 종류는 풀지 않는다', () => {
  const root = path.resolve('/tmp/x-assets');
  assert.equal(safePackPath(root, 'teams/ferrari.png'), path.join(root, 'teams/ferrari.png'));
  assert.equal(safePackPath(root, '../evil.png'), null);
  assert.equal(safePackPath(root, '/etc/evil.png'), null);
  assert.equal(safePackPath(root, 'C:/evil.png'), null);
  assert.equal(safePackPath(root, 'a/../../evil.png'), null);
  assert.equal(safePackPath(root, 'run.exe'), null);
  assert.equal(safePackPath(root, 'a\\..\\..\\evil.png'), null);
});
