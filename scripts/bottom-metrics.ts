/**
 * 하단 가운데 그래픽 측정 (2026-12-16, 베타 피드백 후속): 드라이버 소개·배터리 카드·배틀 예고·배틀 카드·세션 정보가
 * 한 자리를 어떻게 나눠 쓰는지 실제 엔진(OverlayEngine.viewModel)으로 본다.
 *   npx tsx scripts/bottom-metrics.ts
 * 대본: battle-metrics.ts와 같은 간격에, 관전 전환을 더 자주(가끔 같은 차로 되돌아오기, 1초 간격 연속 전환 포함).
 */
import { OverlayEngine } from '../src/engine.ts';
import { runSim, type SimOptions } from '../test/battleSim.ts';
import { METRIC_SCRIPT } from './battle-metrics.ts';

export const BOTTOM_SCRIPT: SimOptions = {
  gaps: METRIC_SCRIPT.gaps,
  // 관전: 0 차5 → 25 차8 → 40 차5 → 70 차10 → 71 차12 → 72 차14 → 73 차10 → 140 차15 → 200 차3 → 230 차5 → 300 차10 → 360 차15 → 420 차0 → 480 차5 → 540 차18
  spectate: (t) => {
    const plan: [number, number][] = [[0, 5], [25, 8], [40, 5], [70, 10], [71, 12], [72, 14], [73, 10], [140, 15], [200, 3], [230, 5], [300, 10], [360, 15], [420, 0], [480, 5], [540, 18]];
    let c = 5; for (const [at, car] of plan) if (t >= at) c = car; return c;
  },
};

export interface BottomMetrics {
  shows: Record<string, number>;
  flashes: number;
  hardCuts: number;
  occupancy: number;
  idPerFocusChange: number;
  wrongIdFrames: number;
  idMissedAfterChange: number;
}

export function measureBottom(seconds = 600, o: SimOptions = BOTTOM_SCRIPT): BottomMetrics {
  const e = new OverlayEngine();
  const shows: Record<string, number> = {};
  let prev: string | null = null, prevKind: string | null = null, shownAt = 0, flashes = 0, hardCuts = 0, busy = 0, frames = 0, wrongId = 0;
  let lastFocus: number | null = null, focusChanges = 0, idShows = 0;
  const changeAt: number[] = []; const idAt: number[] = [];
  for (const { t, state } of runSim(o, seconds)) {
    (e as unknown as { state: unknown }).state = state;
    const vm = e.viewModel();
    frames++;
    const focus = vm.context?.focus ?? null;
    if (focus !== lastFocus) { if (lastFocus !== null) { focusChanges++; changeAt.push(t); } lastFocus = focus; }
    const items: [string, string | undefined][] = [
      ['driverId', vm.driverId?.id], ['batteryDuel', vm.batteryDuel?.id], ['battleForecast', vm.battleForecast?.id], ['battleCard', vm.battleCard?.id], ['sessionInfo', vm.sessionInfo ? 'si' : undefined],
    ];
    const cur = items.find(([, id]) => id) ?? null;
    const key = cur ? `${cur[0]}:${cur[1]}` : null;
    if (key) busy++;
    if (key !== prev) {
      if (prev && (t - shownAt) < 1.5) flashes++;
      if (prev && key && prevKind !== cur![0]) hardCuts++; // 앞 그래픽이 내려가자마자(같은 프레임) 다른 종류가 들어옴
      if (key) { shows[cur![0]] = (shows[cur![0]] ?? 0) + 1; shownAt = t; if (cur![0] === 'driverId') { idShows++; idAt.push(t); } }
      prev = key; prevKind = cur ? cur[0] : null;
    }
    if (vm.driverId && focus !== null && !vm.driverId.id.startsWith(`${focus}:`)) wrongId++;
  }
  const missed = changeAt.filter((c, i) => !idAt.some((a) => a >= c && a < (changeAt[i + 1] ?? Infinity))).length;
  return { shows, flashes, hardCuts, occupancy: +(busy / frames).toFixed(3), idPerFocusChange: +(idShows / Math.max(1, focusChanges)).toFixed(2), wrongIdFrames: wrongId, idMissedAfterChange: missed };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(measureBottom(), null, 2));
