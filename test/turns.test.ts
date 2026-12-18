import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TrackMapDirector, resetTrackOutlines } from '../src/logic/trackMap.ts';

/** 경로 함수 → 랩 거리마다 차 한 대씩 넣어 윤곽을 배운다 */
function learnTrack(d: TrackMapDirector, pts: { x: number; z: number }[], L: number) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const st: any = { session: { trackId: 99, trackLength: L }, cars: [{ motion: { worldPositionX: pts[i]!.x, worldPositionZ: pts[i]!.z }, lap: { lapDistance: (i / n) * L, pitStatus: 0, resultStatus: 2 } }] };
    d.learn(st);
  }
}

test('TURN 번호: 배운 윤곽에서 코너를 찾아 출발선부터 번호, 시케인은 두 코너, 방향', () => {
  resetTrackOutlines();
  // 경기장 모양: 직선 1000m → 180° (반지름 100) → 직선 → (중간에 시케인) → 180°.
  // 진행 방향 각이 늘어나는 쪽(+)은 게임 월드 (x, z)에서 오른쪽이다 (z가 위에서 본 화면 아래쪽: 실제 스즈카·상하이 T1 오른쪽으로 확인)
  const pts: { x: number; z: number }[] = [];
  const step = 2;
  let x = 0, z = 0, h = 0; // h: 진행 방향 (라디안, x축 기준)
  const go = (len: number, ang: number) => { const n = Math.round(len / step); for (let i = 0; i < n; i++) { pts.push({ x, z }); h += ang / n; x += Math.cos(h - ang / n / 2) * step; z += Math.sin(h - ang / n / 2) * step; } };
  go(1000, 0); go(Math.PI * 100, Math.PI); go(300, 0); go(Math.PI / 6 * 60, -Math.PI / 6); go(20, 0); go(Math.PI / 3 * 60, Math.PI / 3); go(20, 0); go(Math.PI / 6 * 60, -Math.PI / 6); go(1000 - 300 - 40 - 4 * 60 * Math.sin(Math.PI / 6) * 0 - 20, 0); go(Math.PI * 100, Math.PI);
  const L = pts.length * step;
  const d = new TrackMapDirector();
  learnTrack(d, pts, L);
  const st: any = { session: { trackId: 99, trackLength: L } };
  const cs = d.corners(st)!;
  assert.deepEqual(cs.map((c) => c.dir), ['right', 'left', 'right', 'left', 'right']);
  assert.deepEqual(cs.map((c) => c.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(d.turnAt(st, 900), { number: 1, dir: 'right' }); // 코너 100m 앞
  assert.equal(d.turnAt(st, 500), null);
});
