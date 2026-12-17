import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKER, trackerXf } from '../src/logic/trackMap.ts';
import { sanitizeTracker, sanitizeUser } from '../src/logic/circuits.ts';
import { trackArtSlug, TRACK_ART, TRACK_ART_SLUGS } from '../src/shared/tracks.ts';
import { classifyAsset } from '../scripts/import-assets.ts';
import { validSlot } from '../src/server/assetCatalog.ts';
import { learnedDirector, placeCar, sessionState, stadium } from './trackFixtures.ts';

test('트래커 변환: 지도 가운데 → (x,y), 회전·뒤집기·배율', () => {
  const f = trackerXf({ x: 1000, y: 500, scale: 2, rot: 90, mirror: false });
  assert.deepEqual(f({ x: 500, y: 500 }), { x: 1000, y: 500 });
  const q = f({ x: 600, y: 500 }); // 오른쪽 100 → 90도 돌면 아래로 200
  assert.ok(Math.abs(q.x - 1000) < 0.2 && Math.abs(q.y - 700) < 0.2);
  const m = trackerXf({ x: 0, y: 0, scale: 1, rot: 0, mirror: true })({ x: 600, y: 500 });
  assert.deepEqual(m, { x: -100, y: 0 });
});

test('트래커 지도: 화면 px 좌표, viewBox 1920×1080, 맞춤 값을 따른다 (방송 지도는 그대로)', () => {
  const t = stadium();
  const { dir, reg } = learnedDirector(t, 95);
  const st = sessionState(95, t.L);
  placeCar(st, t, 0, 500);
  assert.equal(dir.build(st, null), null, '방송 지도는 꺼져 있음');
  const a = dir.build(st, null, null, { tracker: true })!;
  assert.deepEqual(a.fit, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.equal(a.upp, TRACKER.zoom);
  const pts = a.path.split(' ').map((s) => s.split(',').map(Number));
  const cx = (Math.min(...pts.map((p) => p[0]!)) + Math.max(...pts.map((p) => p[0]!))) / 2;
  assert.ok(Math.abs(cx - TRACKER.defaultCalib.x) < 2, `기본 배치 가운데 ${cx}`);
  reg.setUser(95, { ...reg.get(95)!.user, tracker: { x: 400, y: 300, scale: 0.5, rot: 0, mirror: false } });
  const b = dir.build(st, null, null, { tracker: true })!;
  const pts2 = b.path.split(' ').map((s) => s.split(',').map(Number));
  const cx2 = (Math.min(...pts2.map((p) => p[0]!)) + Math.max(...pts2.map((p) => p[0]!))) / 2;
  assert.ok(Math.abs(cx2 - 400) < 2);
  assert.notEqual(a.key, b.key, '맞춤 값이 바뀌면 정적 레이어를 다시 그림');
  // 차 점도 같은 변환 (중심선 위)
  const car = b.cars.find((c) => c.carIndex === 0)!;
  assert.ok(car.x > 0 && car.x < 800);
});

test('트래커 맞춤 값 정리, 편집기 저장은 맞춤 값을 지우지 않음(서버), 사용자 값에 들어감', () => {
  assert.equal(sanitizeTracker('x'), null);
  assert.deepEqual(sanitizeTracker({ x: 1, y: 2, scale: 99, rot: -90, mirror: 1 }), { x: 1, y: 2, scale: 10, rot: 270, mirror: false });
  const { user } = sanitizeUser({ tracker: { x: 5, y: 6, scale: 1, rot: 0, mirror: true } }, 5000);
  assert.deepEqual(user.tracker, { x: 5, y: 6, scale: 1, rot: 0, mirror: true });
});

test('트래커 배경 그림: 이름 → 칸, 폴더 가져오기, 칸 검증', () => {
  assert.equal(trackArtSlug('Abu Dhabi.png'), 'abu-dhabi');
  assert.equal(trackArtSlug('Las Vegas.PNG'), 'las-vegas');
  assert.equal(trackArtSlug('Nowhere.png'), null);
  assert.equal(classifyAsset('C:/VymaxCore/Tracker/Backgrounds/Las Vegas.png')?.target, 'tracker/las-vegas.png');
  assert.equal(classifyAsset('C:/x/Backgrounds/Unknown.png'), null);
  assert.ok(validSlot('tracker/zandvoort.png'));
  assert.ok(!validSlot('tracker/../x.png') && !validSlot('tracker/nope.png'));
  for (const v of Object.values(TRACK_ART)) assert.ok((TRACK_ART_SLUGS as readonly string[]).includes(v));
});
