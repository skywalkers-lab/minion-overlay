import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { newer } = require('../desktop/updater.cjs');

test('앱 업데이트: 버전 비교', () => {
  assert.equal(newer('v0.2.0', '0.1.0'), true);
  assert.equal(newer('0.10.0', '0.9.9'), true);
  assert.equal(newer('0.1.0', '0.1.0'), false);
  assert.equal(newer('v0.1.0', '0.2.0'), false);
  assert.equal(newer('1.0.0-beta', '0.9.0'), true);
});
