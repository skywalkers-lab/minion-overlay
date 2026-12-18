import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CircuitRegistry, emptyUser, parseCircuit, validateCorners, type CircuitFile } from '../src/logic/circuits.ts';
import { CIRCUIT_PRESETS } from '../src/logic/circuitPresetData.ts';
import { presetCorners } from '../src/logic/circuitPresets.ts';
import { TrackMapDirector } from '../src/logic/trackMap.ts';
import { corner, sessionState } from './trackFixtures.ts';

const fixture = (name: string): CircuitFile => {
  const { circuit } = parseCircuit(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8')));
  return circuit!;
};

/**
 * 배운 중심선에서 정점 ±2칸(약 ±30m) 안에 그 방향으로 꺾이는 칸(1.5° 넘게, 완만한 스즈카 T7도)이 있는지.
 * 붙은 시케인(스즈카 16–17)은 지도 정점이 한 칸쯤 어긋나 한 점의 부호로는 판정할 수 없다
 */
function worldHas(c: CircuitFile, apex: number, dir: string): boolean {
  const o = c.learned!, N = o.bins;
  const X = o.sx.map((v, i) => v / Math.max(1, o.n[i]!)), Z = o.sz.map((v, i) => v / Math.max(1, o.n[i]!));
  const h = X.map((_, i) => Math.atan2(Z[(i + 1) % N]! - Z[i]!, X[(i + 1) % N]! - X[i]!));
  const i0 = Math.floor((apex / c.trackLength) * N);
  for (let k = -2; k <= 2; k++) {
    const i = (i0 + k + N) % N; let d = h[(i + 1) % N]! - h[i]!; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) > 1.5 * Math.PI / 180 && (d > 0 ? 'RIGHT' : 'LEFT') === dir) return true;
  }
  return false;
}

test('공식 지도 기본값: 25개 서킷 모두 번호가 주행 순서대로, 구간이 트랙 안, 겹침 없음', () => {
  const ids = Object.keys(CIRCUIT_PRESETS).map(Number);
  assert.equal(ids.length, 25);
  for (const id of ids) {
    const p = CIRCUIT_PRESETS[id]!;
    const L = 5000;
    const cs = presetCorners(p, L);
    assert.ok(cs.length >= 10, `${p.map} 코너 ${cs.length}개`);
    assert.equal(cs[0]!.number, '1', p.map);
    const issues = validateCorners(cs, L);
    assert.deepEqual(issues.filter((i) => i.level === 'error' || /주행 순서|두 번/.test(i.message)), [], p.map);
    assert.equal(p.shape.length, 512, p.map);
    for (const [a, b] of p.zones) assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1, p.map);
    assert.ok(p.sectors[0] > 0.15 && p.sectors[0] < p.sectors[1] && p.sectors[1] < 0.9, `${p.map} 섹터 ${p.sectors}`);
  }
});

test('공식 지도 기본값: 스즈카·상하이 배운 트랙에 맞추면 출발선 차이를 찾고, 코너 방향이 실제 곡률과 같다', () => {
  for (const [name, n, lo, hi] of [['circuit-13-suzuka', 18, 0, 30], ['circuit-2-shanghai', 16, -60, -20]] as const) {
    const c = fixture(name);
    const reg = new CircuitRegistry(); reg.importCircuit(c);
    const cs = reg.corners(c.trackId);
    assert.equal(cs.length, n, name);
    assert.ok(cs.every((x) => x.source === 'preset'));
    assert.deepEqual(cs.map((x) => x.number), Array.from({ length: n }, (_, i) => String(i + 1)));
    const shiftM = reg.presetShift(c.trackId)! * c.trackLength;
    assert.ok(shiftM >= lo && shiftM <= hi, `${name} 출발선 차이 ${shiftM.toFixed(1)}m`);
    // 방향은 코너 방향 데이터 값 (지도에서 읽은 방향보다 먼저). 실제 배운 곡률에도 그 방향 꺾임이 정점 근처에 있다
    for (const x of cs) assert.ok(worldHas(c, x.apex, x.dir), `${name} T${x.number} ${x.dir}`);
    // 곡률 자동 감지도 같은 방향 규칙 (T1 오른쪽)
    const auto = new TrackMapDirector(reg).detectCorners(c.learned!, c.trackLength)!;
    assert.equal(auto[0]!.dir, 'RIGHT', `${name} 자동 T1`);
    assert.ok(reg.cornersVerified(c.trackId));
    assert.ok(reg.drs(c.trackId).length >= 2, '직선 모드 구간');
  }
});

test('공식 지도 기본값: 사용자 코너·구간이 있으면 그것이 먼저, 지도 없는 트랙은 자동 후보', () => {
  const c = fixture('circuit-13-suzuka');
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  reg.setUser(13, { ...emptyUser(), corners: [corner('a', '1', 300, 350, 400)], drs: [{ id: 'd', detection: null, start: 100, end: 900 }] });
  assert.deepEqual(reg.corners(13).map((x) => x.id), ['a']);
  assert.deepEqual(reg.drs(13).map((z) => z.id), ['d']);
  // 역방향 레이아웃(39)은 지도가 없다
  const d = new TrackMapDirector(reg);
  const st = sessionState(39, 5000);
  reg.ensure(39, 5000);
  assert.equal(reg.preset(39), null);
  assert.deepEqual(d.circuitCorners(st), []);
  assert.equal(reg.cornersVerified(39), false);
});

test('지도 방향: 월드 z가 화면 아래쪽 (스즈카 1코너가 출발선 오른쪽 아래)', () => {
  const c = fixture('circuit-13-suzuka');
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  const g = new TrackMapDirector(reg).geometryOf(c.learned!, c.trackLength)!;
  const start = g.at(0), t1 = g.at(reg.corners(13)[0]!.apex);
  // 공식 지도: 출발선에서 오른쪽 아래로 내려가 1코너
  assert.ok(t1.x > start.x && t1.y > start.y, `start ${JSON.stringify(start)} t1 ${JSON.stringify(t1)}`);
});

test('예전 지도 좌표(y = -z)에 맞춘 트래커 맞춤값은 읽을 때 같은 화면이 되게 바뀐다', async () => {
  const { trackerXf } = await import('../src/logic/trackMap.ts');
  const c = fixture('circuit-13-suzuka');
  const raw = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'circuit-13-suzuka.json'), 'utf8'));
  for (const old of [{ x: 1136.65, y: 599.93, scale: 1.5364, rot: 131, mirror: true }, { x: 900, y: 500, scale: 0.8, rot: 20, mirror: false }]) {
    const { circuit } = parseCircuit({ ...raw, user: { ...raw.user, tracker: old, frame: undefined } });
    const now = circuit!.user.tracker!;
    assert.equal(circuit!.user.frame, 2);
    const a = trackerXf(old), b = trackerXf(now);
    for (const p of [{ x: 100, y: 200 }, { x: 800, y: 650 }, { x: 500, y: 500 }]) {
      const o = a({ x: p.x, y: 1000 - p.y }), n = b(p); // 예전 지도 = 위아래 뒤집힘
      assert.ok(Math.abs(o.x - n.x) < 0.2 && Math.abs(o.y - n.y) < 0.2, `${JSON.stringify(old)} ${JSON.stringify(o)} vs ${JSON.stringify(n)}`);
    }
  }
  // 새로 저장한 값은 다시 바꾸지 않는다
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  reg.setUser(13, { ...c.user, tracker: { x: 1, y: 2, scale: 1, rot: 10, mirror: false } });
  const again = parseCircuit(JSON.parse(JSON.stringify(reg.get(13)))).circuit!;
  assert.deepEqual(again.user.tracker, { x: 1, y: 2, scale: 1, rot: 10, mirror: false });
});
