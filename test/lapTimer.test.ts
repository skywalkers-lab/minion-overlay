import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { generateMockRace } from '../src/mock/scenario.ts';
import { OverlayEngine } from '../src/engine.ts';
import { formatDelta, formatLapTime } from '../src/logic/format.ts';
import type { LapTimersVM } from '../src/viewmodel/types.ts';
import { OVERLAY_OPTIONS } from '../src/settings.ts';
import { LAP_TIMER_POLICY } from '../src/logic/lapTimerPolicy.ts';

// 이 파일은 칸 배치 규칙을 본다: 비추는 차 우선(focusOnly)은 따로 시험.
// 여러 차를 칸에 채우는 예전 규칙은 2026-12-16부터 frequent 모드 (기본 broadcast 모드는 test/lapTimerDirector.test.ts)
OVERLAY_OPTIONS.focusOnly = false;
LAP_TIMER_POLICY.mode = 'frequent';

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

test('랩 타이머: 연속 랩으로 계속 떠 있는 차(플레이어 등)는 방금 플라잉 랩을 시작한 차에게 칸을 내준다', async () => {
  const { LapTimerDirector } = await import('../src/logic/lapTimer.ts');
  const car = (i: number, lapMs: number, lapNum = 2) => ({ index: i, participant: { name: 'D' + i, teamId: 0, raceNumber: i }, lap: { carPosition: i + 1, driverStatus: 1, currentLapNum: lapNum, currentLapTimeInMS: lapMs, sector: 0, currentLapInvalid: 0 }, status: null, timing: { bestLapNum: 0, bestSectorLapNums: [0, 0, 0], history: [], lastFinished: null as any, splits: [] } });
  const d = new LapTimerDirector();
  // 연습 3칸: 0번(플레이어)·1번이 달리는 중, 5번은 첫 플라잉 랩으로 셋째 칸을 계속 차지 (첫 랩은 안 잘린다)
  const c5 = (ms: number) => car(5, ms, 1);
  const arr = (...cs: any[]) => { const o: any[] = []; for (const c of cs) o[c.index] = c; for (let i = 0; i < o.length; i++) o[i] ??= { index: i, participant: null, lap: null, status: null, timing: { bestLapNum: 0, bestSectorLapNums: [0, 0, 0], history: [], lastFinished: null, splits: [] } }; return o; }; // 엔진처럼 배열 자리 = 차 번호
  let st: any = { sessionUID: 1n, sessionTime: 10, session: { sessionType: 1 }, cars: arr(car(0, 5000), car(1, 5000), c5(5000)) };
  assert.deepEqual(d.build(st, null, 0).slots.map((s) => s.carIndex), [0, 1, 5]);
  // 0번이 랩을 마치고 4초 뒤 다음 랩으로 다시 들어옴 (연속 랩)
  st = { ...st, sessionTime: 100, cars: arr(car(0, 1000, 3), car(1, 95000), c5(95000)) };
  st.cars[0].timing.lastFinished = { lapNum: 2, lapMs: 90000, s1: 30000, s2: 30000, s3: 30000, valid: true, flying: true, sessionTime: 99 };
  d.build(st, null, 0);
  st = { ...st, sessionTime: 104 }; st.cars[1].lap.driverStatus = 2; // 1번은 인 랩
  st.cars = arr(car(0, 5000, 3), { ...st.cars[1] }, c5(99000)); st.cars[0].timing.lastFinished = { lapNum: 2, lapMs: 90000, s1: 30000, s2: 30000, s3: 30000, valid: true, flying: true, sessionTime: 99 };
  assert.deepEqual(d.build(st, null, 0).slots.map((s) => s.carIndex).sort(), [0, 5]);
  // 2번이 플라잉 랩 시작 → 빈 칸에. 3번도 시작했지만 칸이 없고 0번은 아직 20초 안
  st = { ...st, sessionTime: 110, cars: arr(car(0, 11000, 3), st.cars[1], car(2, 3000), car(3, 3000), c5(105000)) };
  st.cars[0].timing.lastFinished = { lapNum: 2, lapMs: 90000, s1: 30000, s2: 30000, s3: 30000, valid: true, flying: true, sessionTime: 99 };
  assert.deepEqual(d.build(st, null, 0).slots.map((s) => s.carIndex).sort(), [0, 2, 5]);
  // 25초 뒤 4번이 막 시작 → 연속 랩 0번 칸을 내준다
  st = { ...st, sessionTime: 130, cars: arr(car(0, 31000, 3), st.cars[1], car(2, 23000), car(3, 23000), car(4, 3000), c5(125000)) };
  st.cars[0].timing.lastFinished = { lapNum: 2, lapMs: 90000, s1: 30000, s2: 30000, s3: 30000, valid: true, flying: true, sessionTime: 99 };
  assert.deepEqual(d.build(st, null, 0).slots.map((s) => s.carIndex).sort(), [2, 4, 5]);
});

test('랩 타이머: 보라 섹터 첫 기록은 그 섹터까지 시간, 그 뒤 보라는 이전 최고보다 줄어든 시간', async () => {
  const { LapTimerDirector } = await import('../src/logic/lapTimer.ts');
  const mk = (sectorMs: number, t: number, best: number | null) => ({
    sessionUID: 1n, sessionTime: t, session: { sessionType: 1 },
    cars: [{ index: 0, participant: { name: 'D0', teamId: 0, raceNumber: 1 }, lap: { carPosition: 1, driverStatus: 1, currentLapNum: 3, currentLapTimeInMS: sectorMs + 500, sector: 1, currentLapInvalid: 0 }, status: null,
      timing: { bestLapNum: best ? 1 : 0, bestSectorLapNums: best ? [1, 1, 1] : [0, 0, 0], history: best ? [{ lapNum: 1, lapMs: 90000, s1: best, s2: 30000, s3: 30000, valid: true }] : [],
        lastFinished: best ? { lapNum: 2, lapMs: 90000, s1: best, s2: 30000, s3: 30000, valid: true, flying: true, sessionTime: t - 40 } : null,
        splits: [{ sector: 1, sectorMs, cumulativeMs: sectorMs, sessionTime: t - 0.2 }] } }],
  });
  let d = new LapTimerDirector();
  let s = d.build(mk(29500, 50, null) as any, null).slots[0]!;
  assert.deepEqual([s.phase, s.time, s.delta?.tone], ['split', '29.500', 'overall']);
  d = new LapTimerDirector();
  s = d.build(mk(29500, 150, 30000) as any, null).slots[0]!;
  assert.deepEqual([s.phase, s.time, s.delta?.tone], ['split', '-0.500', 'overall']);
});

test('랩 타이머: 아직 안 끝낸 구간(지금 구간과 그 뒤)은 색이 없다', () => {
  for (const f of quali) for (const s of f.lt.slots) {
    if (s.phase === 'finished') continue;
    const act = s.sectors.findIndex((x) => x.active);
    s.sectors.forEach((x, i) => { if (i >= act) assert.equal(x.status, 'none', `${f.t}s ${s.name} S${i + 1}`); });
  }
});

test('랩 타이머 Q1: 경계 순위까지 기록이 차면 탈락권 차의 기준은 1위가 아닌 탈락 경계 기록', () => {
  const p1Names = new Set(['VERSTAPPEN', 'RUSSELL']);
  const cut = quali.some((f) => f.lt.slots.some((s) => s.reference && !p1Names.has(s.reference.name)));
  assert.ok(cut);
});

test('퀄리 랩 타이머 칸 순서 = 랩 진행 순 (1:21을 달리는 차가 0:54보다 왼쪽)', () => {
  const sec = (t: string) => { const [m, s] = t.includes(':') ? t.split(':') : ['0', t]; return Number(m) * 60 + Number(s); };
  let checked = 0;
  for (const f of quali) {
    const running = f.lt.slots.filter((s) => s.phase === 'running').sort((a, b) => a.column - b.column);
    for (let i = 1; i < running.length; i++) {
      assert.ok(sec(running[i - 1]!.time) >= sec(running[i]!.time) - 0.05, `${f.t}s: ${running.map((r) => `${r.column}:${r.time}`).join(' ')}`);
      checked++;
    }
  }
  assert.ok(checked > 0);
});
