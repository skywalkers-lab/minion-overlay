import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CircuitRegistry, HaloCornerTracker, parseCircuit, probeCorners, sanitizeUser, validateCorners, emptyUser } from '../src/logic/circuits.ts';
import { TrackMapDirector } from '../src/logic/trackMap.ts';
import { TRACK_STYLE, TRACK_STYLE_DEFAULT, sanitizeStyle } from '../src/logic/trackStyle.ts';
import { sanitizeSettings } from '../src/settings.ts';
import { applyPacket } from '../src/state/raceState.ts';
import { corner, figureEight, learn, learnedDirector, placeCar, sessionState, stadium } from './trackFixtures.ts';

test('서킷 데이터: 배운 형상·사용자 코너가 파일에 남고, 다시 배우기·자동 감지가 사용자 값을 덮어쓰지 않는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'circ-'));
  const t = stadium();
  const reg = new CircuitRegistry(); reg.setDir(dir);
  const d = new TrackMapDirector(reg);
  learn(d, t, 90);
  const st = sessionState(90, t.L);
  const auto = d.circuitCorners(st);
  assert.ok(auto.length >= 4 && auto.every((c) => c.source === 'auto'));
  const user = { ...emptyUser(), corners: [corner('a', '1', 1050, 1150, 1300), corner('b', '1A', 1500, 1520, 1540, 'RIGHT')] };
  reg.setUser(90, user);
  reg.flush();
  assert.ok(fs.existsSync(path.join(dir, '90.json')));
  // 새로 실행: 파일에서 배운 형상과 사용자 코너를 읽는다 (한 바퀴 안 달려도 지도)
  const reg2 = new CircuitRegistry(); reg2.setDir(dir);
  const d2 = new TrackMapDirector(reg2);
  d2.trigger(true);
  assert.ok(d2.build(st, null), '저장된 형상으로 바로 지도');
  assert.deepEqual(d2.circuitCorners(st).map((c) => c.number), ['1', '1A']);
  // 다시 배우기: 형상만 지우고 사용자 코너는 그대로
  reg2.resetLearned(90);
  assert.equal(reg2.get(90)!.learned, null);
  learn(d2, t, 90);
  assert.deepEqual(d2.circuitCorners(st).map((c) => c.id), ['a', 'b']);
});

test('코너 검증: 범위·정점·번호 중복·주행 순서·겹침, 출발선을 넘는 코너는 정상', () => {
  const L = 5000;
  assert.deepEqual(validateCorners([corner('s', '1', 4950, 10, 60)], L), [], '출발선을 넘는 코너');
  const iss = validateCorners([corner('a', '2', 100, 300, 200), corner('b', '2', 1000, 1100, 1200), corner('c', '1', 1150, 1300, 1400), corner('d', '9', 10, 20, 6000)], L);
  const msgs = iss.map((i) => `${i.level}:${i.cornerId}`);
  assert.ok(msgs.includes('error:a'), '정점이 진입~탈출 밖');
  assert.ok(msgs.includes('error:d'), '트랙 길이 밖');
  assert.ok(iss.some((i) => i.level === 'warn' && /두 번/.test(i.message)), '번호 중복');
  assert.ok(iss.some((i) => i.level === 'warn' && /주행 순서/.test(i.message)), '주행 순서');
  assert.ok(iss.some((i) => i.level === 'warn' && /겹침/.test(i.message)), '겹침');
  // 가져오기·저장은 형식이 틀린 코너를 빼고 이유를 남긴다
  const { user, issues } = sanitizeUser({ corners: [{ id: 'x', number: 3, entry: 10, apex: 20, exit: 30, dir: 'LEFT' }, { id: 'bad', entry: -5, apex: 1, exit: 2 }], style: { rotation: 999, lineColor: 'red' } }, L);
  assert.equal(user.corners!.length, 1);
  assert.equal(user.corners![0]!.number, '3');
  assert.ok(issues.some((i) => i.level === 'error'));
  assert.equal(user.style.rotation, 180, '범위 안으로');
  assert.equal(user.style.lineColor, undefined, '잘못된 색은 버림');
  assert.equal(parseCircuit({ schema: 2 }).circuit, null);
});

test('코너 찾기: 순환 거리 (출발선 넘기), 헤일로는 탈출 뒤 8m까지 유지·피트·뒤로 점프면 처음부터', () => {
  const L = 5000;
  const cs = [corner('s', '1', 4950, 10, 60), corner('b', '2', 900, 1000, 1100, 'RIGHT')];
  assert.equal(probeCorners(cs, 4990, L).current?.id, 's');
  assert.equal(probeCorners(cs, 30, L).current?.id, 's');
  const p = probeCorners(cs, 4000, L);
  assert.equal(p.current, null); assert.equal(p.next?.id, 's'); assert.equal(p.toNext, 950);
  const tr = new HaloCornerTracker();
  assert.equal(tr.update(1, 1050, L, cs, false).current?.id, 'b');
  assert.equal(tr.update(1, 1105, L, cs, false).current?.id, 'b', '탈출 5m 뒤 = 아직');
  assert.equal(tr.update(1, 1112, L, cs, false).current, null, '탈출 12m 뒤 = 끝');
  tr.update(1, 1050, L, cs, false);
  assert.equal(tr.update(1, 1050, L, cs, true).valid, false, '피트');
  tr.update(1, 1050, L, cs, false);
  assert.equal(tr.update(1, 500, L, cs, false).current, null, '뒤로 크게 (플래시백) → 다시 판정');
  tr.update(1, 1050, L, cs, false);
  assert.equal(tr.update(2, 1105, L, cs, false).current, null, '관전 차가 바뀌면 이전 차 상태를 쓰지 않음');
});

test('헤일로 TURN 칸: 트랙맵과 같은 사용자 코너, 미리 보기 거리(전역·코너별), 끈 코너·직선은 건너뜀, 표시 글자', () => {
  const t = stadium();
  const { reg, dir } = learnedDirector(t, 91);
  reg.setUser(91, { ...emptyUser(), corners: [
    corner('a', '1', 1050, 1150, 1300), corner('s', '2', 1400, 1450, 1500, 'STRAIGHT'),
    corner('b', '3', 1600, 1620, 1650, 'RIGHT_LEFT', { haloDisplayOverride: '3-4' }), corner('c', '5', 2000, 2050, 2100, 'RIGHT', { haloEnabled: false }),
    corner('d', '6', 2500, 2550, 2600, 'LEFT', { haloPreviewM: 50 }),
  ] });
  const st = sessionState(91, t.L);
  const at = (d: number) => { placeCar(st, t, 3, d); return dir.haloTurn(st, 3); };
  assert.equal(at(700), null, '코너 350m 앞 = 아직');
  assert.deepEqual([at(900)!.number, at(900)!.state, at(900)!.dir], ['1', 'approach', 'left'], '200m 안');
  assert.equal(at(1150)!.state, 'current');
  const b = at(1500)!;
  assert.deepEqual([b.number, b.dir], ['3-4', 'right_left'], '직선 코너는 건너뛰고 다음, 표시 글자 덮어쓰기');
  assert.equal(at(1900), null, 'haloEnabled=false 코너는 안 보임');
  assert.equal(at(2420), null, '코너별 미리 보기 50m');
  assert.equal(at(2460)!.number, '6');
  placeCar(st, t, 3, 1150, { pitStatus: 1 });
  assert.equal(dir.haloTurn(st, 3), null, '피트레인');
  // 지도 회전·뒤집기는 방향·번호에 영향 없음 (표시 단계에서만)
  TRACK_STYLE.rotation = 90; TRACK_STYLE.mirror = true;
  try { assert.equal(at(1150)!.dir, 'left'); } finally { TRACK_STYLE.rotation = 0; TRACK_STYLE.mirror = false; }
});

test('지도: 회전해도 종횡비 유지·상자 안, 코너 번호 위치는 판정과 따로 (labelOffset), 자동 감지 방향은 회전과 무관', () => {
  const t = stadium();
  const { reg, dir } = learnedDirector(t, 92);
  dir.trigger(true);
  const st = sessionState(92, t.L);
  const box = (path: string) => { const p = path.split(' ').map((s) => s.split(',').map(Number)); const xs = p.map((q) => q[0]!), ys = p.map((q) => q[1]!); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), min: Math.min(...xs, ...ys), max: Math.max(...xs, ...ys) }; };
  const a = box(dir.build(st, null)!.path);
  const autoDirs = dir.circuitCorners(st).map((c) => c.dir);
  assert.equal(dir.build(st, null)!.corners!.length, 0, '자동 후보 번호는 기본으로 지도에 안 나온다 (중계 = 공식 번호)');
  reg.setUser(92, { ...emptyUser(), style: { rotation: 90, showAutoCorners: true } });
  const vm = dir.build(st, null)!;
  const b = box(vm.path);
  assert.ok(Math.abs(a.w / a.h - b.h / b.w) < 0.02, '90° 돌리면 가로세로가 바뀌고 비율은 같다');
  assert.ok(b.min >= 59 && b.max <= 941);
  assert.deepEqual(dir.circuitCorners(st).map((c) => c.dir), autoDirs);
  const c0 = dir.circuitCorners(st)[0]!;
  reg.setUser(92, { ...emptyUser(), style: { rotation: 90, showAutoCorners: true }, corners: [{ ...c0, labelOffset: { dx: 40, dy: -20 }, labelPosition: 'manual' }] });
  const vm2 = dir.build(st, null)!;
  const cv = vm2.corners!.find((c) => c.id === c0.id)!;
  const cv0 = vm.corners!.find((c) => c.id === c0.id)!;
  assert.deepEqual([cv.lx - cv0.bx!, cv.ly - cv0.by!], [40, -20], '끌기 기준점(bx, by) + labelOffset');
  assert.deepEqual([cv.x, cv.y], [cv0.x, cv0.y], '정점 위치는 그대로');
});

test('입체 교차(8자): 구간 경로는 랩 거리로 그려서 교차점에서 다른 가지로 건너뛰지 않는다', () => {
  const t = figureEight();
  const { reg, dir } = learnedDirector(t, 93);
  dir.trigger(true);
  const st = sessionState(93, t.L, { marshalZones: [0, 0.2, 0.4, 0.6, 0.8].map((zoneStart, i) => ({ zoneStart, zoneFlag: i === 2 ? 3 : 0 })) });
  void reg;
  const g = dir.geometryOf(reg.get(93)!.learned!, t.L)!;
  // 랩 거리 L/2(교차점)과 0은 화면상 같은 점 근처
  const p0 = g.at(0), p1 = g.at(t.L / 2);
  assert.ok(Math.hypot(p0.x - p1.x, p0.y - p1.y) < 30, '8자 교차');
  const sit = { stale: false, neutral: null, incidents: [], message: null, zones: [], segments: [{ id: 'Y2', flag: 'YELLOW' as const, zones: [2], start: t.L * 0.4, end: t.L * 0.6, name: 'X', short: 'X', nameSource: 'zone' as const, sectors: [] }] };
  const vm = dir.build(st, null, sit)!;
  const pts = vm.flags![0]!.path.split(' ').map((s) => s.split(',').map(Number));
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i]![0]! - pts[i - 1]![0]!, pts[i]![1]! - pts[i - 1]![1]!) < 40, '연속 (건너뛰기 없음)');
  const mid = g.at(t.L * 0.5);
  assert.ok(pts.some((p) => Math.hypot(p[0]! - mid.x, p[1]! - mid.y) < 10), '교차점 쪽 가지를 지난다');
  const other = g.at(t.L * 0.25);
  assert.ok(pts.every((p) => Math.hypot(p[0]! - other.x, p[1]! - other.y) > 40), '다른 가지(0.25L)는 안 칠함');
});

test('지도 차 점: 오래된 좌표·차고 차는 그리지 않고, 이름표는 서로 겹치지 않으며 비추는 차는 늘 보인다', () => {
  const t = stadium();
  const { dir } = learnedDirector(t, 94);
  dir.trigger(true);
  const st = sessionState(94, t.L);
  for (let i = 0; i < 8; i++) placeCar(st, t, i, 200 + i * 6); // 한 줄로 붙은 8대
  placeCar(st, t, 8, 2000); st.cars[8]!.motionAt = st.sessionTime - 5; // 5초 묵은 좌표
  placeCar(st, t, 9, 2500, { driverStatus: 0 }); // 차고
  const vm = dir.build(st, 5)!;
  const ids = vm.cars.map((c) => c.carIndex);
  assert.ok(!ids.includes(8) && !ids.includes(9));
  assert.equal(vm.cars.length, 8);
  const focus = vm.cars.find((c) => c.carIndex === 5)!;
  assert.ok(focus.focus && focus.label, '비추는 차 이름표');
  const u = vm.upp!;
  const lbls = vm.cars.filter((c) => c.label).map((c) => ({ x: c.label!.x, y: c.label!.y, w: c.label!.w, h: 27 * u }));
  for (let i = 0; i < lbls.length; i++) for (let j = i + 1; j < lbls.length; j++) {
    const a = lbls[i]!, b = lbls[j]!;
    assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 1 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 1, '이름표 겹침');
  }
  // 트랙 위 차는 랩 진행률(p)로 중심선 위에 (렌더러가 진행률로 보간). 피트레인 차는 진행률 없이 월드 좌표
  const c0 = vm.cars.find((c) => c.carIndex === 0)!;
  assert.ok(Math.abs(c0.p! - 200 / t.L) < 1e-4);
  placeCar(st, t, 10, 300, { pitStatus: 1 });
  const vmPit = dir.build(st, 5)!;
  assert.equal(vmPit.cars.find((c) => c.carIndex === 10)!.p, undefined);
  st.cars[10]!.lap = null as never; st.cars[10]!.motion = null as never;
  // 같은 상황을 다시 그리면 자리가 그대로 (떨림 없음)
  const again = dir.build(st, 5)!;
  assert.deepEqual(again.cars.map((c) => c.label), vm.cars.map((c) => c.label));
});

test('지도 모드 자동: 황색기는 바로 RACE CONTROL, 풀리면 3초 이어지고 10초 지난 뒤에만 돌아간다', () => {
  const t = stadium();
  const { dir } = learnedDirector(t, 95);
  dir.trigger(true);
  const st = sessionState(95, t.L);
  const sit = (y: boolean) => ({ stale: false, neutral: null, incidents: [], message: null, zones: [], segments: y ? [{ id: 'Y', flag: 'YELLOW' as const, zones: [0], start: 0, end: 100, name: '', short: '', nameSource: 'zone' as const, sectors: [] }] : [] });
  const at = (time: number, y: boolean) => { st.sessionTime = time; return dir.build(st, null, sit(y))!.mode; };
  assert.equal(at(100, false), 'broadcast');
  assert.equal(at(101, true), 'raceControl');
  assert.equal(at(102, false), 'raceControl');
  assert.equal(at(104, true), 'raceControl');
  assert.equal(at(105, false), 'raceControl');
  assert.equal(at(109, false), 'raceControl', '3초 이어졌지만 10초 유지 전');
  assert.equal(at(112, false), 'broadcast');
});

test('설정: 예전 settings.json(트랙 설정 없음)은 기본값, 잘못된 값은 범위 안으로', () => {
  const s = sanitizeSettings({ options: { focusOnly: false } });
  assert.deepEqual(s.options.trackMapStyle, TRACK_STYLE_DEFAULT);
  const s2 = sanitizeSettings({ options: { trackMapStyle: { lineWidth: 500, labels: 'bogus', yellowZoneColor: '#ABCDEF', haloPreviewM: -3 } } });
  assert.equal(s2.options.trackMapStyle.lineWidth, 30);
  assert.equal(s2.options.trackMapStyle.labels, TRACK_STYLE_DEFAULT.labels);
  assert.equal(s2.options.trackMapStyle.yellowZoneColor, '#abcdef');
  assert.equal(s2.options.trackMapStyle.haloPreviewM, 0);
  assert.deepEqual(sanitizeStyle({ rotation: 45, nope: 1 }, true), { rotation: 45 });
});

test('Session 패킷 순서: 늦게 도착한 옛 패킷(전체 프레임 번호가 작음)은 버린다', () => {
  const st = sessionState(1, 5000);
  st.session = null; st.sessionUID = 1n;
  const pk = (frame: number, flag: number) => ({ kind: 'session', packet: { header: { sessionUID: 1n, sessionTime: frame / 60, playerCarIndex: 0, overallFrameIdentifier: frame }, safetyCarStatus: 0, marshalZones: [{ zoneStart: 0, zoneFlag: flag }] } }) as never;
  applyPacket(st, pk(100, 3));
  applyPacket(st, pk(90, 0));
  assert.equal(st.session!.marshalZones[0]!.zoneFlag, 3);
  assert.equal(st.sessionPacketAt, 100 / 60);
  applyPacket(st, pk(120, 0));
  assert.equal(st.session!.marshalZones[0]!.zoneFlag, 0);
});
