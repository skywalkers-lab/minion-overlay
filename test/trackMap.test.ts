import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { resetTrackOutlines } from '../src/logic/trackMap.ts';

test('트랙 지도: 차들의 월드 좌표로 윤곽을 배우고, 켜면 지도와 차 점', () => {
  resetTrackOutlines();
  const e = new OverlayEngine();
  e.control({ type: 'trackMap', on: true });
  let first: number | null = null;
  let vm: ReturnType<OverlayEngine['viewModel']>['trackMap'] = null;
  for (const p of generateMockRace()) {
    e.ingest(p.data);
    if (p.t % 1000 === 0) { vm = e.viewModel().trackMap; if (vm && first === null) first = p.t; }
    if (first !== null && p.t > first + 5000) break;
  }
  assert.ok(vm, '윤곽이 다 차면 지도가 나와야 한다');
  const pts = vm!.path.split(' ').map((s) => s.split(',').map(Number));
  assert.equal(pts.length, 360);
  const xs = pts.map((p) => p[0]!), ys = pts.map((p) => p[1]!);
  // 목업 트랙은 가로로 길쭉하다 (x 폭 > z 폭)
  assert.ok(Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys));
  assert.ok(Math.min(...xs) >= 59 && Math.max(...xs) <= 941);
  assert.ok(vm!.cars.length >= 18);
  // 차 점은 윤곽 가까이
  for (const c of vm!.cars) {
    const d = Math.min(...pts.map((p) => Math.hypot(p[0]! - c.x, p[1]! - c.y)));
    assert.ok(d < 15, `${c.code} ${d}`);
  }
});
