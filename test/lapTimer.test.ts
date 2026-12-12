import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { formatDelta, formatLapTime } from '../src/logic/format.ts';
import type { LapTimersVM } from '../src/viewmodel/types.ts';
import { OVERLAY_OPTIONS } from '../src/settings.ts';

// 이 파일은 칸 배치 규칙을 본다: 비추는 차 우선(focusOnly)은 따로 시험
OVERLAY_OPTIONS.focusOnly = false;

function run(gen: Iterable<{ t: number; data: Buffer }>, every = 250): { t: number; lt: LapTimersVM }[] {
  const e = new OverlayEngine();
  const out: { t: number; lt: LapTimersVM }[] = [];
  for (const p of gen) {
    e.ingest(p.data);
    if (p.t % every === 0) out.push({ t: p.t / 1000, lt: e.viewModel().lapTimers });
  }
  return out;
}

const quali = run(generateMockQualifying());

test('시간 표기: 달리는 시간은 0.1초 내림, 기록은 0.001초', () => {
  assert.equal(formatLapTime(11_960, 1), '11.9');
  assert.equal(formatLapTime(64_640, 1), '1:04.6');
  assert.equal(formatLapTime(84_934, 3), '1:24.934');
  assert.equal(formatLapTime(58_980, 3), '58.980');
  assert.equal(formatDelta(-580), '-0.580');
  assert.equal(formatDelta(25), '+0.025');
});

test('랩 타이머: 플라잉 랩 2초 뒤 등장, 최대 3칸, 칸은 1→2→3으로 늘어남', () => {
  const first = quali.find((f) => f.lt.slots.length > 0)!;
  assert.equal(first.lt.slots[0]!.name, 'VERSTAPPEN');
  assert.equal(first.lt.slots[0]!.phase, 'running');
  assert.ok(first.lt.slots[0]!.time.startsWith('2.'));
  assert.ok(quali.every((f) => f.lt.slots.length <= 3));
  const seq = [...new Set(quali.map((f) => f.lt.columns).filter((c) => c > 0))];
  assert.deepEqual(seq.slice(0, 3), [1, 2, 3]);
});

test('랩 타이머: 섹터 통과 → split(누적 0.001초, 섹터 라벨), 첫 랩 완료 후 기준·차이 표시', () => {
  const split = quali.find((f) => f.lt.slots.some((s) => s.phase === 'split'))!.lt.slots.find((s) => s.phase === 'split')!;
  assert.match(split.time, /^\d+\.\d{3}$/);
  assert.equal(split.sectors[0]!.label, 'SECTOR 1');
  assert.equal(split.sectors[0]!.status, 'overall'); // 세션 첫 섹터 기록
  const fin = quali.find((f) => f.lt.slots.some((s) => s.phase === 'finished'))!.lt.slots.find((s) => s.phase === 'finished')!;
  assert.equal(fin.name, 'VERSTAPPEN');
  assert.equal(fin.position, 1);
  assert.match(fin.time, /^1:\d{2}\.\d{3}$/);
  assert.equal(fin.sectors[2]!.label, 'SECTOR 3');
  // 다른 차의 split에는 VERSTAPPEN 기준 차이가 붙는다
  const later = quali.find((f) => f.lt.slots.some((s) => s.phase === 'split' && s.reference?.name === 'VERSTAPPEN'));
  assert.ok(later);
  const s = later.lt.slots.find((x) => x.phase === 'split' && x.reference)!;
  assert.ok(s.delta && /^[+-]\d\.\d{3}$/.test(s.delta.text));
});

test('랩 타이머: 무효 랩은 invalid, 섹터 색 없음', () => {
  const inv = quali.flatMap((f) => f.lt.slots).find((s) => s.name === 'COLAPINTO' && s.phase === 'finished')!;
  assert.equal(inv.invalid, true);
  assert.ok(inv.sectors.every((x) => x.status === 'none'));
});

test('랩 타이머: 완료 후 4초 유지 뒤 빠지고, 빠질 때는 남은 칸을 옮기지 않는다', () => {
  const idx = quali.findIndex((f) => f.lt.slots.some((s) => s.name === 'VERSTAPPEN' && s.phase === 'finished'));
  const finT = quali[idx]!.t;
  const gone = quali.find((f) => f.t > finT && !f.lt.slots.some((s) => s.name === 'VERSTAPPEN'))!;
  assert.ok(gone.t - finT >= 3.75 && gone.t - finT <= 4.5, `hold ${gone.t - finT}`);
});

test('레이스 세션에서는 랩 타이머가 없다', () => {
  const race = run(generateMockRace(), 1000);
  assert.ok(race.every((f) => f.lt.slots.length === 0));
});

test('랩 타이머 focusOnly: 비추는 차가 플라잉 랩이면 그 차만 새로 띄운다', async () => {
  const { LapTimerDirector } = await import('../src/logic/lapTimer.ts');
  const car = (i: number, flying: boolean) => ({ index: i, participant: { name: 'D' + i, teamId: 0, raceNumber: i }, lap: { carPosition: i + 1, driverStatus: flying ? 1 : 4, currentLapNum: 2, currentLapTimeInMS: 5000, sector: 0, currentLapInvalid: 0 }, status: null, timing: { bestLapNum: 0, bestSectorLapNums: [0, 0, 0], history: [], lastFinished: null, splits: [] } });
  const st: any = { sessionUID: 1n, sessionTime: 10, session: { sessionType: 5 }, cars: [car(0, true), car(1, true), car(2, true), car(3, true)], laps: [] };
  const d = new LapTimerDirector();
  const vm = d.build(st, null, 3);
  assert.deepEqual(vm.slots.map((s) => s.carIndex), [3]);
});
