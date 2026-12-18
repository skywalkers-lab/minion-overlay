import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';

test('스피드 트랩: SPTP로 모은 차별 최고 속도 상위 5, 운영자가 띄우면 10초', () => {
  const e = new OverlayEngine();
  let shown: ReturnType<OverlayEngine['viewModel']>['speedTrap'] = null;
  let t0 = 0, last = 0;
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t === 300_000) { e.control({ type: 'speedTrap', on: true }); t0 = e.state.sessionTime; }
    if (p.t >= 300_000 && p.t % 500 === 0) { const v = e.viewModel().speedTrap; if (v) { shown ??= v; last = e.state.sessionTime; } }
    if (p.t > 330_000) break;
  }
  assert.ok(shown);
  assert.equal(shown!.rows.length, 5);
  const k = shown!.rows.map((r) => Number(r.kph));
  assert.deepEqual(k, [...k].sort((a, b) => b - a));
  assert.equal(shown!.rows[0]!.mph, (k[0]! * 0.621371).toFixed(1));
  assert.ok(last - t0 <= 10.1 && last - t0 >= 9);
});
