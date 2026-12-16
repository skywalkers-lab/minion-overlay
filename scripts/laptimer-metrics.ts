/**
 * 연습·예선 하단 랩 타이머 측정 (2026-12-16 'Broadcast Director — Practice & Qualifying Lap Timer').
 *   npx tsx scripts/laptimer-metrics.ts [mode]
 * 실제 엔진(OverlayEngine.viewModel)에 test/lapSim.ts 대본을 넣고 프레임마다 lapTimers 슬롯을 센다.
 *
 * 대본
 * - PRACTICE (FP2, 30분, 직접 주행): 플레이어(0번)가 아웃 → 푸시 → 롱런 10랩 → 인, 차고, 다시 아웃 → PB 시도 → 쿨다운 → 인.
 *   다른 차 12대가 짧은 런. 관전 아님.
 * - QUALI (Q1, 18분, 관전): 22대가 두 번씩 아웃 → 플라잉 → 쿨다운 → 인. 관전 대상이 바뀌고(랩 도중 포함),
 *   30초는 카메라 대상을 모름(255). 마지막 런은 체커기 뒤에 랩을 마친다.
 *
 * 중요 랩(정답) 정의: 랩 중간 시점에 화면 기준 차(관전 차, 관전이 아니면 플레이어)였던 차의 유효 플라잉 랩 중
 *   - 예선: 모두 (한 런에 한 번뿐인 기록 시도)
 *   - 연습: 런의 첫 플라잉 랩, 또는 개인 최고·세션 최고가 된 랩
 */
import { OverlayEngine } from '../src/engine.ts';
import { OVERLAY_OPTIONS, applySettings, sanitizeSettings } from '../src/settings.ts';
import { practiceRun, qualiRun, runLapSim, type LapSimOptions, type Seg } from '../test/lapSim.ts';

export const PRACTICE: LapSimOptions = (() => {
  const plans: Record<number, Seg[]> = {
    0: [{ k: 'garage', sec: 60 }, ...practiceRun(1.0, 10), { k: 'garage', sec: 120 }, { k: 'out' }, { k: 'fly', pace: 0.992 }, { k: 'cool' }, { k: 'in' }],
  };
  const startAt: Record<number, number> = {};
  for (let i = 1; i <= 12; i++) {
    plans[i] = [...practiceRun(1.0 + i * 0.002, 2 + (i % 3)), { k: 'garage', sec: 240 + i * 10 }, ...practiceRun(0.996 + i * 0.002, 1)];
    startAt[i] = 20 + i * 45;
  }
  return { sessionType: 2, duration: 1800, plans, startAt, player: 0 };
})();

export const QUALI_SPECTATE: [number, number | null][] = [[0, 3], [250, 5], [300, null], [330, 12], [450, 14], [480, 20], [620, 0], [800, 6], [900, 12], [1000, 18], [1060, 21]];
export const QUALI: LapSimOptions = (() => {
  const plans: Record<number, Seg[]> = {};
  const startAt: Record<number, number> = {};
  for (let i = 0; i < 22; i++) {
    plans[i] = [...qualiRun(1.0 + i * 0.003, i === 8 ? { invalid: true } : {}), { k: 'garage', sec: 114 - i }, ...qualiRun(0.995 + i * 0.003)];
    startAt[i] = 10 + i * 18;
  }
  return {
    sessionType: 5, duration: 1080, plans, startAt, player: 255,
    spectate: (t) => { let c: number | null = 3; for (const [at, car] of QUALI_SPECTATE) if (t >= at) c = car; return c; },
  };
})();

export interface LapTimerMetrics {
  appearances: number;
  perDriverMax: number;
  focusFlyingLaps: number;
  focusFlyingShownRatio: number;
  exposure: number;
  sameDriverRepeats60s: number;
  importantLaps: number;
  importantShowRate: number;
  unimportantFocusShows: number;
  outInFalseShows: number;
  staleAfterSwitchMaxS: number;
  wrongDriverFrames: number;
  unknownCameraFrames: number;
  resultHoldAvgS: number;
  cooldownBlockedImportant: number;
  driverIdCutByLapTimer: number;
}

export function measure(o: LapSimOptions, frameStep = 0.1): LapTimerMetrics {
  const e = new OverlayEngine();
  const seen = new Map<string, { car: number; lap: number; first: number; last: number; finFirst: number | null; finLast: number }>();
  let frames = 0, busy = 0, wrong = 0, unknownCam = 0, outIn = 0, idPrev = false, idCut = 0;
  let lastFocus: number | null | undefined, changeAt = -1, prevFocus: number | null = null, staleMax = 0;
  const focusAtMid = new Map<string, number | null>();
  let sim: ReturnType<typeof runLapSim> extends Generator<infer Y> ? Y : never;
  let last: typeof sim | null = null;
  for (const step of runLapSim(o, o.duration + 240, frameStep)) {
    last = step;
    const { t, state } = step;
    (e as unknown as { state: unknown }).state = state;
    const vm = e.viewModel();
    frames++;
    const focus = vm.context?.focus ?? null;
    const spectatingUnknown = !!state.session?.isSpectating && state.session.spectatorCarIndex === 255;
    if (lastFocus !== undefined && focus !== lastFocus) { changeAt = t; prevFocus = lastFocus ?? null; }
    lastFocus = focus;
    const slots = vm.lapTimers.slots;
    if (slots.length) busy++;
    if (spectatingUnknown && slots.length) unknownCam++;
    if (slots.some((s) => s.carIndex !== focus)) wrong++;
    if (changeAt >= 0 && prevFocus !== null && slots.some((s) => s.carIndex === prevFocus)) staleMax = Math.max(staleMax, t - changeAt);
    for (const s of slots) {
      const [car, lap] = s.id.split(':').map(Number) as [number, number];
      const r = seen.get(s.id) ?? { car, lap, first: t, last: t, finFirst: null, finLast: 0 };
      r.last = t;
      if (s.phase === 'finished') { r.finFirst ??= t; r.finLast = t; }
      seen.set(s.id, r);
      const l = state.cars[car]?.lap;
      if (l && l.currentLapNum === lap && (l.driverStatus === 0 || l.driverStatus === 2 || l.driverStatus === 3)) outIn++;
    }
    if (idPrev && !vm.driverId && slots.length) idCut++;
    idPrev = !!vm.driverId;
    // 랩 중간 시점의 화면 기준 차 기록
    for (let ci = 0; ci < step.sim.lines.length; ci++) {
      const en = step.sim.entryAt(ci, t);
      if (en.k !== 'fly') continue;
      const key = `${ci}:${en.lapNum}`;
      if (!focusAtMid.has(key) && t >= en.start + en.dur / 2) focusAtMid.set(key, focus);
    }
  }
  // 중요 랩 정답
  const lines = last!.sim.lines;
  let important = 0, importantShown = 0, focusFly = 0, focusShown = 0, unimportantShown = 0;
  let sessionBest = Infinity;
  const pb = new Map<number, number>();
  const flyLaps = lines.flatMap((l, ci) => l.filter((x) => x.k === 'fly').map((x) => ({ ci, x }))).sort((a, b) => (a.x.start + a.x.dur) - (b.x.start + b.x.dur));
  for (const { ci, x } of flyLaps) {
    const key = `${ci}:${x.lapNum}`;
    const ms = x.dur;
    const prev = lines[ci]![lines[ci]!.indexOf(x) - 1];
    const runFirst = prev?.k === 'out';
    const isPb = !x.invalid && ms < (pb.get(ci) ?? Infinity);
    const isSb = !x.invalid && ms < sessionBest;
    if (!x.invalid) { pb.set(ci, Math.min(pb.get(ci) ?? Infinity, ms)); sessionBest = Math.min(sessionBest, ms); }
    if (x.start > o.duration + 240) continue;
    const f = focusAtMid.get(key);
    if (f !== ci) continue;
    focusFly++;
    const shown = seen.has(key);
    if (shown) focusShown++;
    const imp = !x.invalid && (o.sessionType >= 5 ? true : runFirst || isPb || isSb);
    if (imp) { important++; if (shown) importantShown++; } else if (shown) unimportantShown++;
  }
  const recs = [...seen.values()].sort((a, b) => a.first - b.first);
  const per = new Map<number, number>();
  let repeats = 0;
  const lastEnd = new Map<number, number>();
  for (const r of recs) {
    per.set(r.car, (per.get(r.car) ?? 0) + 1);
    const le = lastEnd.get(r.car);
    if (le !== undefined && r.first - le < 60) repeats++;
    lastEnd.set(r.car, r.last);
  }
  const holds = recs.filter((r) => r.finFirst !== null).map((r) => r.finLast - r.finFirst! + frameStep);
  const diag = (e as unknown as { lapTimers: { diag?: () => { cooldownBlockedImportant?: number } } }).lapTimers.diag?.();
  return {
    appearances: recs.length,
    perDriverMax: Math.max(0, ...per.values()),
    focusFlyingLaps: focusFly,
    focusFlyingShownRatio: +(focusShown / Math.max(1, focusFly)).toFixed(2),
    exposure: +(busy / frames).toFixed(3),
    sameDriverRepeats60s: repeats,
    importantLaps: important,
    importantShowRate: +(importantShown / Math.max(1, important)).toFixed(2),
    unimportantFocusShows: unimportantShown,
    outInFalseShows: outIn,
    staleAfterSwitchMaxS: +staleMax.toFixed(1),
    wrongDriverFrames: wrong,
    unknownCameraFrames: unknownCam,
    resultHoldAvgS: holds.length ? +(holds.reduce((a, b) => a + b, 0) / holds.length).toFixed(2) : 0,
    cooldownBlockedImportant: diag?.cooldownBlockedImportant ?? 0,
    driverIdCutByLapTimer: idCut,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const mode = process.argv[2];
  if (mode) applySettings(sanitizeSettings({ options: { ...OVERLAY_OPTIONS, lapTimerMode: mode } }));
  console.log(JSON.stringify({ mode: mode ?? 'default', practice: measure(PRACTICE), quali: measure(QUALI) }, null, 2));
}
