import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CircuitRegistry, emptyUser, parseCircuit, sanitizeUser, type CircuitFile, type CornerDef } from '../src/logic/circuits.ts';
import { CIRCUIT_PRESETS } from '../src/logic/circuitPresetData.ts';
import { CORNER_DIRECTION_META, CORNER_DIRECTION_SETS } from '../src/logic/cornerDirectionData.ts';
import { applyDirectionSet, parseDirectionJson, turnDirOf, validateDirectionSets, type CornerDirectionSet } from '../src/logic/cornerDirections.ts';
import { defaultDirectionSet, directionSetByKey, resolveDirectionSet } from '../src/logic/cornerDirectionDb.ts';
import { circuitDetail } from '../src/logic/circuitPreview.ts';
import { TrackMapDirector } from '../src/logic/trackMap.ts';
import { corner, sessionState } from './trackFixtures.ts';

const root = path.join(import.meta.dirname, '..');
const rawJson = () => JSON.parse(fs.readFileSync(path.join(root, 'data', 'f1_25_corner_directions.json'), 'utf8'));
const fixture = (name: string): CircuitFile => parseCircuit(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8'))).circuit!;
const dirOf = (d: 'L' | 'R') => (d === 'L' ? 'LEFT' : 'RIGHT');

test('방향 데이터: 원본 JSON과 생성 파일이 같다 (JSON을 고쳤으면 scripts/gen-corner-directions.ts)', () => {
  const { meta, sets } = parseDirectionJson(rawJson());
  assert.deepEqual(sets, CORNER_DIRECTION_SETS);
  assert.deepEqual(meta, CORNER_DIRECTION_META);
});

test('방향 데이터: 모든 서킷이 유효 (번호 1..N, L/R, 개수, 트랙 ID 중복 없음, 역방향 = 정방향 뒤집기)', () => {
  // 원본 개수 필드까지 검사 (parse가 오류면 던진다)
  assert.doesNotThrow(() => parseDirectionJson(rawJson()));
  const issues = validateDirectionSets(CORNER_DIRECTION_SETS);
  assert.deepEqual(issues.filter((i) => i.level === 'error'), []);
  assert.equal(CORNER_DIRECTION_SETS.length, 29);
  for (const s of CORNER_DIRECTION_SETS) {
    assert.ok(s.turns.length >= 10, `${s.key} ${s.turns.length}`);
    assert.deepEqual(s.turns.map(([n]) => n), s.turns.map((_, i) => String(i + 1)), s.key);
    assert.ok(s.turns.every(([, d]) => d === 'L' || d === 'R'), s.key);
  }
  // 역방향 레이아웃은 ID도 데이터도 따로
  for (const [rev, fwd] of [[39, 7], [40, 17], [41, 26]] as const) {
    const r = defaultDirectionSet(rev)!, f = defaultDirectionSet(fwd)!;
    assert.equal(r.layout, 'reverse'); assert.equal(r.reverseOf, fwd); assert.notEqual(r.key, f.key);
    assert.equal(turnDirOf(r, '1'), turnDirOf(f, String(f.turns.length)) === 'L' ? 'R' : 'L');
  }
  // 트랙 ID가 확인되지 않은 서킷 (세팡 모드): 기본으로는 어느 ID에도 붙지 않는다
  const sepang = directionSetByKey('sepang')!;
  assert.equal(sepang.trackId, null);
  assert.ok(!CORNER_DIRECTION_SETS.some((s) => s.trackId !== null && s === sepang));
  // 일부 틀린 데이터는 잡는다
  const bad: CornerDirectionSet[] = [{ ...sepang, key: 'x-1', trackId: 3, turns: [['1', 'L'], ['3', 'R'], ['4', 'L']] }, { ...sepang, key: 'x-2', trackId: 3 }];
  const errs = validateDirectionSets(bad).filter((i) => i.level === 'error').map((i) => i.message).join('\n');
  assert.match(errs, /빈칸 없이/); assert.match(errs, /겹침/);
  assert.throws(() => parseDirectionJson({ tracks: [{ trackKey: 'abc', trackId: 1, turns: { 1: 'X' } }] }), /L\/R/);
});

test('방향 데이터: 공식 지도가 있는 25개 서킷 모두 번호가 데이터에 있고, 기본 코너 방향이 데이터 값', () => {
  for (const id of Object.keys(CIRCUIT_PRESETS).map(Number)) {
    const set = defaultDirectionSet(id);
    assert.ok(set, `트랙 ${id} 데이터 없음`);
    const reg = new CircuitRegistry();
    reg.ensure(id, 5000);
    const cs = reg.corners(id);
    assert.ok(cs.length > 0 && cs.every((c) => c.source === 'preset'));
    for (const c of cs) {
      const d = turnDirOf(set, c.number);
      assert.ok(d, `${set.key} T${c.number}가 데이터에 없음`);
      assert.equal(c.dir, dirOf(d), `${set.key} T${c.number}`);
    }
    // 주 번호는 모두 지도에 있다 (보조 번호 1A·12A 같은 것은 지도에 없을 수 있음)
    const nums = new Set(cs.map((c) => c.number));
    assert.deepEqual(set.turns.filter(([n]) => !nums.has(n)), [], set.key);
  }
});

test('방향 데이터: 지도와 달랐던 시케인 방향은 데이터 값 (스즈카 T17 왼쪽, 상하이 T11 왼쪽, 모나코 T10·T11)', () => {
  const at = (id: number, n: string) => { const reg = new CircuitRegistry(); reg.ensure(id, 5000); return reg.corners(id).find((c) => c.number === n)!; };
  assert.equal(at(13, '17').dir, 'LEFT');
  assert.equal(at(13, '17').autoDir, 'RIGHT', '지도에서 잰 방향은 참고로 남는다');
  assert.equal(at(2, '11').dir, 'LEFT');
  assert.deepEqual([at(5, '10').dir, at(5, '11').dir], ['LEFT', 'RIGHT']);
});

/** 자동 후보 n개 (정점 거리 순, 번호 1..n, 방향은 일부러 반대로) */
const autoList = (n: number, L: number): CornerDef[] => Array.from({ length: n }, (_, i) => {
  const a = ((i + 0.5) / n) * L;
  return corner(`a${i}`, String(i + 1), a - 30, a, a + 30, i % 2 ? 'LEFT' : 'RIGHT', { source: 'auto', confidence: 0.5 });
});

test('방향 데이터: 지도 없는 트랙(역방향)은 자동 후보 개수가 같을 때만 주행 순서로 번호·방향', () => {
  const set = defaultDirectionSet(39)!;
  const ok = applyDirectionSet(autoList(set.turns.length, 5000), set);
  assert.equal(ok.mode, 'order');
  assert.deepEqual(ok.corners.map((c) => [c.number, c.dir]), set.turns.map(([n, d]) => [n, dirOf(d)]));
  const no = applyDirectionSet(autoList(set.turns.length - 2, 5000), set);
  assert.equal(no.mode, 'mismatch');
  assert.deepEqual(no.count, { have: 16, want: 18 });
  assert.deepEqual(no.corners.map((c) => c.number), autoList(16, 5000).map((c) => c.number), '개수가 다르면 그대로');
  // 주 + 보조 번호 개수가 같으면 보조 번호를 주 번호 뒤에 끼운다 (헝가로링 1A, 12A)
  const hu = defaultDirectionSet(9)!;
  const both = applyDirectionSet(autoList(16, 5000), hu);
  assert.equal(both.mode, 'order');
  assert.deepEqual(both.corners.slice(0, 3).map((c) => c.number), ['1', '1A', '2']);
  assert.equal(both.corners.find((c) => c.number === '12A')!.dir, 'LEFT');
  // 레지스트리: 역방향 트랙에 자동 후보를 넣으면 트랙맵·헤일로 코너가 데이터 번호
  const reg = new CircuitRegistry();
  reg.ensure(40, 4300);
  reg.setAuto(40, autoList(10, 4300));
  assert.deepEqual(reg.corners(40).map((c) => c.number + c.dir[0]), defaultDirectionSet(40)!.turns.map(([n, d]) => n + d));
});

test('방향 데이터: 사용자 지정 매핑 (세팡 모드 ID, 쓰지 않음, 모르는 키), 사용자 코너가 먼저', () => {
  // 처음 보는 트랙 ID (세팡 모드가 보내는 값이라 가정) → 기본 없음, 매핑하면 세팡 데이터
  assert.equal(resolveDirectionSet(77, undefined), null);
  assert.equal(resolveDirectionSet(77, 'sepang')!.key, 'sepang');
  assert.equal(resolveDirectionSet(13, null), null);
  assert.equal(resolveDirectionSet(13, 'nope')!.key, 'suzuka');
  const reg = new CircuitRegistry();
  reg.ensure(77, 5500);
  reg.setAuto(77, autoList(15, 5500));
  assert.equal(reg.corners(77)[1]!.dir, 'LEFT', '매핑 전: 자동 후보 그대로');
  reg.setUser(77, { ...emptyUser(), directionSet: 'sepang' });
  assert.deepEqual(reg.corners(77).map((c) => c.dir[0]).join(''), directionSetByKey('sepang')!.turns.map(([, d]) => d).join(''));
  // 마드링: 다른 데이터로 바꿔 끼울 수 있다 (번호가 맞지 않는 코너는 지도 방향 그대로)
  reg.ensure(42, 5470);
  assert.equal(reg.directionSet(42)!.key, 'madring');
  reg.setUser(42, { ...emptyUser(), directionSet: null });
  assert.equal(reg.directionSet(42), null);
  assert.equal(reg.corners(42).find((c) => c.number === '2')!.dir, reg.corners(42).find((c) => c.number === '2')!.autoDir, '쓰지 않음 = 지도 방향');
  // 저장 검증: 모르는 키는 버린다 (= 트랙 ID 기준), null은 남긴다
  assert.equal('directionSet' in sanitizeUser({ directionSet: 'nope' }, 5000).user, false);
  assert.equal(sanitizeUser({ directionSet: null }, 5000).user.directionSet, null);
  assert.equal(sanitizeUser({ directionSet: 'sepang' }, 5000).user.directionSet, 'sepang');
  // 사용자 코너 목록이 있으면 데이터가 건드리지 않는다
  reg.ensure(13, 5800);
  reg.setUser(13, { ...emptyUser(), corners: [corner('u', '17', 100, 150, 200, 'RIGHT')] });
  assert.equal(reg.corners(13)[0]!.dir, 'RIGHT');
  // 기본값으로 초기화 = 사용자 목록을 지우면 다시 데이터 값
  reg.setUser(13, { ...reg.get(13)!.user, corners: null });
  assert.equal(reg.corners(13).find((c) => c.number === '17')!.dir, 'LEFT');
});

test('방향 데이터: 트랙맵 번호와 헤일로 TURN 칸이 같은 번호·방향 (스즈카 배운 트랙)', () => {
  const c = fixture('circuit-13-suzuka');
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  const dir = new TrackMapDirector(reg);
  const st = sessionState(13, c.trackLength);
  const vm = dir.build(st, null, null, { force: true })!;
  const cs = reg.corners(13);
  assert.equal(vm.corners!.length, cs.length);
  for (const k of cs) {
    const m = vm.corners!.find((x) => x.label === k.number)!;
    assert.ok(m, `지도 T${k.number}`);
    assert.equal(m.dir, k.dir, `지도 T${k.number}`);
  }
  // 붙은 시케인 16–17은 구간이 겹쳐 정점에서 다음 코너가 잡힐 수 있어 따로 보지 않는다
  ['1', '7', '11', '17'].forEach((n, i) => {
    const k = cs.find((x) => x.number === n)!;
    const ci = 3 + i; // 차가 바뀌면 헤일로 추적을 처음부터
    const car = st.cars[ci]!;
    car.lap = { lapDistance: k.apex, pitStatus: 0, resultStatus: 2, driverStatus: 4, carPosition: 1 } as unknown as typeof car.lap;
    const h = dir.haloTurn(st, ci)!;
    assert.equal(h.number, n);
    assert.equal(h.dir, k.dir === 'LEFT' ? 'left' : 'right', `헤일로 T${n}`);
  });
});

test('방향 데이터: 편집기 상세에 데이터 정보·바뀐 코너, 사용자 방향이 데이터와 다르면 주의', () => {
  const c = fixture('circuit-13-suzuka');
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  const d = circuitDetail(reg, 13, null)!;
  assert.equal(d.directions.key, 'suzuka');
  assert.equal(d.directions.pick, 'default');
  assert.equal(d.directions.mode, 'number');
  assert.ok(d.directions.changed.includes('17'));
  assert.equal(d.autoCorners.find((x) => x.number === '17')!.dir, 'LEFT', '편집기 기본 목록도 데이터 값');
  assert.equal(d.directions.sets.length, 29);
  reg.setUser(13, { ...reg.get(13)!.user, corners: [corner('u', '17', 100, 150, 200, 'RIGHT')] });
  assert.ok(circuitDetail(reg, 13, null)!.issues.some((i) => /T17/.test(i.message) && /데이터와 다름/.test(i.message)));
});
