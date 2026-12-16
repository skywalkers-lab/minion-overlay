/**
 * 연습·예선 하단 랩 타이머 방송 연출 (2026-12-16 'Broadcast Director — Practice & Qualifying Lap Timer') TEST-001~016.
 * 대본은 test/lapSim.ts, 전후 측정 대본은 scripts/laptimer-metrics.ts와 같다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OverlayEngine } from '../src/engine.ts';
import { LAP_TIMER_POLICY, LAP_TIMER_PRESETS, type LapTimerMode } from '../src/logic/lapTimerPolicy.ts';
import { OVERLAY_OPTIONS, sanitizeSettings } from '../src/settings.ts';
import { classifyLap } from '../src/logic/lapClass.ts';
import { runLapSim, qualiRun, type LapSimOptions, type Seg } from './lapSim.ts';
import { measure, PRACTICE, QUALI } from '../scripts/laptimer-metrics.ts';
import { generateMockRace } from '../src/mock/scenario.ts';
import type { LapTimersVM, OverlayVM } from '../src/viewmodel/types.ts';

interface Frame { t: number; lt: LapTimersVM; vm: OverlayVM }

function drive(o: LapSimOptions, seconds: number, opt: { step?: number; mode?: LapTimerMode; at?: (t: number, e: OverlayEngine) => void } = {}): { frames: Frame[]; e: OverlayEngine } {
  const prev = LAP_TIMER_POLICY.mode;
  LAP_TIMER_POLICY.mode = opt.mode ?? 'broadcast';
  const e = new OverlayEngine();
  const frames: Frame[] = [];
  try {
    for (const { t, state } of runLapSim(o, seconds, opt.step ?? 0.1)) {
      (e as unknown as { state: unknown }).state = state;
      opt.at?.(t, e);
      const vm = e.viewModel();
      frames.push({ t, lt: vm.lapTimers, vm });
    }
  } finally { LAP_TIMER_POLICY.mode = prev; }
  return { frames, e };
}
const ids = (fr: Frame[], car?: number) => new Set(fr.flatMap((f) => f.lt.slots.filter((s) => car === undefined || s.carIndex === car).map((s) => s.id)));
const resetPolicy = () => { LAP_TIMER_POLICY.practice = { ...LAP_TIMER_PRESETS.practice }; LAP_TIMER_POLICY.quali = { ...LAP_TIMER_PRESETS.quali }; OVERLAY_OPTIONS.focusOnly = true; };

// 예선 기본 대본: 0번 차 아웃(0~121.5) → 플라잉(121.5~211.5) → 쿨다운 → 인
const ONE: LapSimOptions = { sessionType: 5, duration: 1200, plans: { 0: qualiRun(1.0) }, player: 255, spectate: () => 0 };

test('TEST-001 연습 롱런: 플레이어가 12랩을 연달아 달려도 런의 첫 푸시 랩과 PB 랩만 (매 랩 아님)', () => {
  resetPolicy();
  const m = measure(PRACTICE, 0.2);
  assert.equal(m.focusFlyingLaps, 12);
  assert.equal(m.importantShowRate, 1);
  assert.equal(m.unimportantFocusShows, 0, 'long-run laps shown');
  assert.ok(m.focusFlyingShownRatio <= 0.25, `${m.focusFlyingShownRatio}`);
  assert.equal(m.sameDriverRepeats60s, 0);
});

test('TEST-002 아웃 랩·인 랩·차고·쿨다운 랩은 방송 모드에서 띄우지 않는다', () => {
  resetPolicy();
  const m = measure(PRACTICE, 0.2);
  assert.equal(m.outInFalseShows, 0);
  const { frames } = drive(ONE, 600, { step: 0.2 });
  for (const f of frames) for (const s of f.lt.slots) assert.equal(s.id, '0:2', `${f.t}`); // 2번째 랩(플라잉)만
  assert.ok(!frames.some((f) => f.t < 123 && f.lt.slots.length), 'out lap shown');
});

test('TEST-003 예선: 비추는 차의 유효 플라잉 랩(런의 첫 시도)은 뜬다 — 대본의 중요 랩 100%', () => {
  resetPolicy();
  const m = measure(QUALI, 0.2);
  assert.equal(m.importantLaps, 9);
  assert.equal(m.importantShowRate, 1);
  assert.equal(m.cooldownBlockedImportant, 0);
});

test('TEST-004 관전 중에는 플레이어 차로 대신하지 않는다 (플레이어 차가 플라잉 랩이어도)', () => {
  resetPolicy();
  const o: LapSimOptions = { sessionType: 5, duration: 1200, plans: { 0: qualiRun(1.0), 1: qualiRun(1.01) }, player: 0, spectate: () => 1, startAt: { 1: 400 } };
  const { frames } = drive(o, 360, { step: 0.2 });
  assert.equal(ids(frames, 0).size, 0, 'player car shown while spectating car 1');
});

test('TEST-005 관전 카메라 대상을 모르면(255) 아무것도 띄우지 않는다', () => {
  resetPolicy();
  const { frames, e } = drive({ ...ONE, spectate: () => null }, 300, { step: 0.2 });
  assert.equal(ids(frames).size, 0);
  assert.deepEqual((e.stats().lapTimer as { candidates: unknown[] }).candidates, []);
});

test('TEST-006·007 관전 A→B: A의 시계·이름·섹터는 같은 프레임에 내리고, B는 랩 도중부터 이어서 (0부터 다시 세지 않음)', () => {
  resetPolicy();
  const o: LapSimOptions = { sessionType: 5, duration: 1200, plans: { 0: qualiRun(1.0), 1: qualiRun(1.0) }, startAt: { 1: 20 }, player: 255, spectate: (t) => (t < 170 ? 0 : 1) };
  const { frames } = drive(o, 260);
  const before = frames.find((f) => f.t === 169.9)!;
  assert.ok(before.lt.slots.some((s) => s.carIndex === 0));
  const at = frames.find((f) => f.t === 170)!;
  assert.ok(!at.lt.slots.some((s) => s.carIndex === 0), 'stale A');
  assert.ok(at.lt.fastExit?.includes('0:2'));
  assert.equal(at.lt.fastExitMs, 200);
  const b = frames.find((f) => f.lt.slots.some((s) => s.carIndex === 1))!;
  assert.ok(b.t - 170 < 0.15, `B appeared after ${b.t - 170}s`);
  // B는 141.5초에 플라잉 랩 시작 → 170초에는 약 28초 (렌더러가 받는 시간 문자열)
  const s = b.lt.slots.find((x) => x.carIndex === 1)!;
  assert.match(s.time, /^28\.\d$/);
  assert.ok(frames.every((f) => f.t < 170 || !f.lt.slots.some((x) => x.carIndex === 0)));
});

test('TEST-008 무효 랩: 새 후보에서 빠지고, 떠 있던 랩이 무효가 되면 INVALID를 잠깐 보여 준 뒤 퇴장', () => {
  resetPolicy();
  const o: LapSimOptions = { ...ONE, plans: { 0: qualiRun(1.0, { invalid: true }) } };
  const { frames } = drive(o, 240);
  const inv = frames.filter((f) => f.lt.slots.some((s) => s.lifecycle === 'INVALIDATED'));
  assert.ok(inv.length > 0);
  const first = inv[0]!.t, gone = frames.find((f) => f.t > first && f.lt.slots.length === 0)!.t;
  assert.ok(Math.abs(gone - first - 3) < 0.15, `invalid hold ${gone - first}`);
  assert.ok(inv[0]!.lt.slots[0]!.invalid);
  // 이미 무효인 랩에 관전을 옮기면 띄우지 않는다
  const late: LapSimOptions = { sessionType: 5, duration: 1200, plans: { 0: qualiRun(1.0), 1: qualiRun(1.0, { invalid: true }) }, player: 255, spectate: (t) => (t < 180 ? 0 : 1) };
  const r = drive(late, 240);
  assert.equal(ids(r.frames, 1).size, 0);
});

test('TEST-009 결과 유지: 랩을 마치면 예선 5초(연습 4초) 최종 기록을 보여 주고 퇴장, 세션 최고는 record=session', () => {
  resetPolicy();
  const { frames } = drive(ONE, 240);
  const fin = frames.filter((f) => f.lt.slots.some((s) => s.phase === 'finished'));
  const span = fin[fin.length - 1]!.t - fin[0]!.t + 0.1;
  assert.ok(Math.abs(span - 5) < 0.15, `hold ${span}`);
  assert.equal(fin[0]!.lt.slots[0]!.record, 'session');
  const prac = drive({ ...ONE, sessionType: 2 }, 240).frames.filter((f) => f.lt.slots.some((s) => s.phase === 'finished'));
  assert.ok(Math.abs(prac[prac.length - 1]!.t - prac[0]!.t + 0.1 - 4) < 0.15);
});

test('TEST-010 같은 드라이버 쿨타임: 연속 랩은 막고, 세션 최고 페이스 랩은 쿨타임을 건너뛴다(도중 등장)', () => {
  resetPolicy();
  const plan: Seg[] = [{ k: 'out' }, { k: 'fly', pace: 1.0 }, { k: 'fly', pace: 1.03 }, { k: 'fly', pace: 0.98, sec: [0.97, 1, 1] }, { k: 'in' }];
  const { frames, e } = drive({ sessionType: 2, duration: 3600, plans: { 0: plan }, player: 0 }, 420);
  // 랩 2(첫 푸시) 표시, 랩 3(느림, 같은 드라이버 쿨타임) 없음, 랩 4(세션 최고 페이스) S1 뒤 등장
  assert.deepEqual([...ids(frames)].sort(), ['0:2', '0:4']);
  const l4 = frames.find((f) => f.lt.slots.some((s) => s.id === '0:4'))!;
  const lapT = l4.vm.lapTimers.slots[0]!;
  assert.notEqual(lapT.phase, 'running', 'lap 4 should enter at the S1 split (purple / session best possible)');
  const d = e.stats().lapTimer as { slots: { reasons: string[] }[] };
  assert.ok(d.slots.length === 0 || d.slots[0]!.reasons.some((r) => r.startsWith('same driver')));
});

test('TEST-011 전체 쿨타임: 중요 랩은 건너뛰고(allowPriorityOverride), 끄면 막힌 횟수가 진단에 남는다', () => {
  // 0번(비추는 차) 랩이 211.5초에 끝나고 216.5초에 내려감. 1번(다른 차)은 213초에 플라잉 랩 시작, S1 보라 + 세션 막판
  const o: LapSimOptions = { sessionType: 5, duration: 250, plans: { 0: qualiRun(1.0), 1: qualiRun(1.0, { sec: [0.95, 1, 1] }) }, startAt: { 1: 91.5 }, player: 255, spectate: () => 0 };
  for (const override of [true, false]) {
    resetPolicy();
    OVERLAY_OPTIONS.focusOnly = false;
    LAP_TIMER_POLICY.quali = { ...LAP_TIMER_PRESETS.quali, globalCooldownMs: 60000, allowPriorityOverride: override };
    const { frames, e } = drive(o, 300);
    // 0번이 216.5초에 내려감 → 전체 쿨타임 60초 (276.5초까지)
    const shown = ids(frames.filter((f) => f.t < 276), 1).size > 0;
    assert.equal(shown, override, `override=${override}`);
    const d = e.stats().lapTimer as { cooldownBlockedImportant: number };
    assert.equal(d.cooldownBlockedImportant > 0, !override);
  }
  resetPolicy();
});

test('TEST-012 Q1 탈락 경계는 참가 대수로 계산 (20대 → 15위까지 진출), 탈락권 차는 중요 랩', () => {
  resetPolicy();
  const plans: Record<number, Seg[]> = {}; const startAt: Record<number, number> = {};
  for (let i = 0; i < 20; i++) { plans[i] = [...qualiRun(1.0 + i * 0.003), { k: 'garage', sec: 60 }, ...qualiRun(0.99 + i * 0.003)]; startAt[i] = i * 5; }
  const o: LapSimOptions = { sessionType: 5, duration: 3000, cars: 20, plans, startAt, player: 255, spectate: () => 19 };
  let reasons: string[] = [];
  drive(o, 240, { step: 0.2, at: (_t, e) => { const d = e.stats().lapTimer as { slots: { car: number; lap: number; reasons: string[] }[] }; const s = d.slots.find((x) => x.car === 19); if (s && !reasons.length) reasons = s.reasons; } });
  assert.ok(reasons.some((r) => /elimination zone \(P\d+, cut P15\)/.test(r)), reasons.join(','));
});

test('TEST-013 체커기: 남은 시간 0이 돼도 달리던 플라잉 랩은 끝까지 재고 결과를 보여 준다', () => {
  resetPolicy();
  const { frames } = drive({ ...ONE, duration: 180 }, 240);
  assert.ok(frames.some((f) => f.t > 180 && f.t < 211 && f.lt.slots.some((s) => s.phase !== 'finished')));
  assert.ok(frames.some((f) => f.t > 211.5 && f.lt.slots.some((s) => s.phase === 'finished')));
});

test('TEST-014 생애주기: ENTERING → LIVE_TIMING → SECTOR_UPDATE → LAP_COMPLETED → RESULT_HOLD, 같은 랩 동안 id 하나(등장 애니메이션 한 번)', () => {
  resetPolicy();
  const { frames } = drive(ONE, 240);
  const seq: string[] = [];
  for (const f of frames) for (const s of f.lt.slots) if (seq[seq.length - 1] !== s.lifecycle) seq.push(s.lifecycle!);
  assert.deepEqual(seq, ['ENTERING', 'LIVE_TIMING', 'SECTOR_UPDATE', 'LIVE_TIMING', 'SECTOR_UPDATE', 'LIVE_TIMING', 'LAP_COMPLETED', 'RESULT_HOLD']);
  assert.equal(ids(frames).size, 1);
  // 랩 도중 시간이 끊기지 않는다 (고정 시간으로 내리지 않음)
  const live = frames.filter((f) => f.t > 124 && f.t < 211);
  assert.ok(live.every((f) => f.lt.slots.length === 1));
});

test('TEST-015 모드: OFF 없음 / PLAYER 매 랩 / MANUAL 강조 차만 / FREQUENT 예전 규칙 / 운영자 hide·show', () => {
  resetPolicy();
  const run2: Seg[] = [{ k: 'out' }, { k: 'fly', pace: 1.0 }, { k: 'fly', pace: 1.02 }, { k: 'fly', pace: 1.02 }, { k: 'in' }];
  const p: LapSimOptions = { sessionType: 2, duration: 3600, plans: { 0: run2, 1: qualiRun(1.01) }, startAt: { 1: 10 }, player: 0 };
  assert.equal(ids(drive(p, 420, { mode: 'off', step: 0.2 }).frames).size, 0);
  assert.deepEqual([...ids(drive(p, 420, { mode: 'player', step: 0.2 }).frames, 0)].sort(), ['0:2', '0:3', '0:4']);
  assert.deepEqual([...ids(drive(p, 420, { mode: 'broadcast', step: 0.2 }).frames)].sort(), ['0:2']);
  // FREQUENT: 비추는 차와 상관없이 플라잉 랩 차를 칸에 (예전 동작)
  OVERLAY_OPTIONS.focusOnly = false;
  assert.ok(ids(drive(p, 420, { mode: 'frequent', step: 0.2 }).frames, 1).size > 0);
  resetPolicy();
  // MANUAL: 강조한 차만 (1번), 플레이어 0번은 안 뜸
  const man = drive(p, 420, { mode: 'manual', step: 0.2, at: (t, e) => { if (t === 0) e.control({ type: 'highlight', carIndex: 1 }); } });
  assert.deepEqual([...ids(man.frames)], ['1:2']);
  // 운영자 hide: 그 뒤로 없음, auto로 돌아오면 다시 점수대로
  const hid = drive(p, 420, { step: 0.2, at: (t, e) => { if (t === 0) e.control({ type: 'lapTimer', action: 'hide' }); } });
  assert.equal(ids(hid.frames).size, 0);
  // 운영자 show: 롱런 랩(점수 미달)도 지금 비추는 차를 바로
  const sh = drive(p, 420, { step: 0.2, at: (t, e) => { if (t === 260) e.control({ type: 'lapTimer', action: 'show' }); } });
  assert.ok(ids(sh.frames, 0).has('0:4'), [...ids(sh.frames)].join(','));
});

test('TEST-016 레이스 세션은 어떤 모드에서도 랩 타이머 없음 + 예전 settings.json은 broadcast 기본값', () => {
  resetPolicy();
  for (const mode of ['broadcast', 'frequent', 'player'] as LapTimerMode[]) {
    LAP_TIMER_POLICY.mode = mode;
    const e = new OverlayEngine();
    let n = 0;
    for (const p of generateMockRace()) { e.ingest(p.data); if (p.t % 2000 === 0) n += e.viewModel().lapTimers.slots.length; if (p.t > 300_000) break; }
    assert.equal(n, 0, mode);
  }
  LAP_TIMER_POLICY.mode = 'broadcast';
  const s = sanitizeSettings({ options: { focusOnly: true } });
  assert.equal(s.options.lapTimerMode, 'broadcast');
  assert.deepEqual(s.options.lapTimerPractice, LAP_TIMER_PRESETS.practice);
  assert.deepEqual(s.options.lapTimerQuali, LAP_TIMER_PRESETS.quali);
  const bad = sanitizeSettings({ options: { lapTimerMode: 'nope', lapTimerQuali: { globalCooldownMs: -5, enabled: 'x' } } });
  assert.equal(bad.options.lapTimerMode, 'broadcast');
  assert.equal(bad.options.lapTimerQuali.globalCooldownMs, 0);
  assert.equal(bad.options.lapTimerQuali.enabled, true);
});

test('랩 분류: UDP 직접값과 추정값을 나눈다', () => {
  const car = (driverStatus: number, extra: Record<string, unknown> = {}) => ({ index: 0, participant: { name: 'X' }, lap: { driverStatus, pitStatus: 0, resultStatus: 2, currentLapInvalid: 0, currentLapNum: 5, currentLapTimeInMS: 10000, sector: 0, ...extra }, timing: { history: [], bestLapNum: 0, bestSectorLapNums: [0, 0, 0], splits: [], lastFinished: null } }) as never;
  assert.deepEqual([classifyLap(car(0), 100, 0, false).cls, classifyLap(car(0), 100, 0, false).source], ['GARAGE', 'udp']);
  assert.equal(classifyLap(car(3), 100, 0, false).cls, 'OUT_LAP');
  assert.equal(classifyLap(car(2), 100, 0, false).cls, 'IN_LAP');
  assert.deepEqual([classifyLap(car(4), 100, 0, false).cls, classifyLap(car(4), 100, 0, false).source], ['COOLDOWN_LAP', 'inferred']);
  assert.equal(classifyLap(car(1, { currentLapInvalid: 1 }), 100, 2, false).cls, 'INVALID_LAP');
  assert.deepEqual([classifyLap(car(1), 100, 1, false).cls, classifyLap(car(1), 100, 1, false).source], ['PUSH_LAP', 'inferred']);
  assert.deepEqual([classifyLap(car(1), 100, 2, false).cls, classifyLap(car(1), 100, 2, false).source], ['FLYING_LAP', 'udp']);
  assert.equal(classifyLap(car(1, { resultStatus: 7 }), 100, 2, false).cls, 'UNKNOWN');
});
