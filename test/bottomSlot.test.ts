/**
 * 하단 가운데 자리 점검 (2026-12-16, 베타 피드백 후속): 드라이버 소개 ↔ 배터리 카드·배틀 예고·배틀 카드.
 * 실제 엔진(OverlayEngine.viewModel)에 시뮬레이터 상태를 넣어 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OverlayEngine } from '../src/engine.ts';
import { DRIVER_ID } from '../src/logic/driverId.ts';
import { runSim, type SimOptions } from './battleSim.ts';
import { measureBottom } from '../scripts/bottom-metrics.ts';

type F = { t: number; id: string | null; idCar: number | null; duel: string | null };
function run(o: SimOptions, seconds: number): F[] {
  const e = new OverlayEngine();
  const out: F[] = [];
  for (const { t, state } of runSim(o, seconds)) {
    (e as unknown as { state: unknown }).state = state;
    const vm = e.viewModel();
    out.push({ t, id: vm.driverId?.id ?? null, idCar: vm.driverId ? Number(vm.driverId.id.split(':')[0]) : null, duel: vm.batteryDuel?.id ?? null });
  }
  return out;
}
const spans = (f: F[], k: 'id' | 'duel') => {
  const out: { key: string; from: number; to: number }[] = [];
  let cur: { key: string; from: number; to: number } | null = null;
  for (const x of f) { const v = x[k]; if (v && (!cur || cur.key !== v)) { cur = { key: v, from: x.t, to: x.t }; out.push(cur); } else if (v && cur) cur.to = x.t; if (!v) cur = null; }
  return out;
};

test('하단: 10분 대본에서 깜빡임(1.5초 미만 표시)·같은 프레임 교체(하드 컷)가 없다', () => {
  const m = measureBottom(600);
  assert.equal(m.flashes, 0);
  assert.equal(m.hardCuts, 0);
  assert.equal(m.wrongIdFrames, 0);
});

test('하단: 관전 차가 배틀 중이어도 드라이버 소개는 끝까지(7초) 보이고, 배터리 카드는 그 뒤에', () => {
  const f = run({ gaps: (i) => (i === 5 ? 0.5 : null), spectate: () => 5 }, 30);
  const id = spans(f, 'id'), duel = spans(f, 'duel');
  assert.equal(id.length, 1);
  assert.ok(id[0]!.to - id[0]!.from >= DRIVER_ID.showMs / 1000 - 0.2, `소개 ${id[0]!.to - id[0]!.from}s`);
  assert.ok(duel.length >= 1 && duel[0]!.from > id[0]!.to, '배터리 카드는 소개 뒤');
  assert.ok(f.every((x) => !(x.id && x.duel)), '한 번에 하나');
});

test('하단: 1초 간격으로 관전 차를 넘기면 마지막 차만 소개한다', () => {
  const f = run({ gaps: () => null, spectate: (t) => (t < 10 ? 3 : t < 10.5 ? 8 : t < 11 ? 12 : 14) }, 25);
  const cars = [...new Set(f.filter((x) => x.idCar !== null && x.t >= 10).map((x) => x.idCar))];
  assert.deepEqual(cars, [14]);
});

test('하단: 같은 차로 금방(45초 안) 돌아오면 다시 소개하지 않고, 오래 지나면 다시 한다', () => {
  const f = run({ gaps: () => null, spectate: (t) => (t < 15 ? 3 : t < 25 ? 8 : t < 40 ? 3 : t < 70 ? 8 : 3) }, 90);
  const shows = spans(f, 'id').map((s) => Number(s.key.split(':')[0]));
  assert.deepEqual(shows, [3, 8, 3]); // 25초 차3 복귀는 건너뜀, 70초 복귀(마지막 소개 55초 뒤)는 다시
});

test('하단: 아래쪽이 4초 넘게 막혀 있으면 지난 소개를 늦게 띄우지 않는다', () => {
  // 차5로 바꾸는 순간 이미 차10 배틀 카드가 떠 있음 (focusOnly라 바꾸면 내려가지만, 차5도 배틀 중이라 곧 차5 카드)
  const f = run({ gaps: (i) => (i === 5 || i === 10 ? 0.5 : null), spectate: (t) => (t < 20 ? 10 : 5) }, 40);
  const late = spans(f, 'id').filter((s) => s.key.startsWith('5:') && s.from > 20 + (DRIVER_ID.settleMs + DRIVER_ID.maxWaitMs) / 1000 + 0.2);
  assert.equal(late.length, 0);
});
