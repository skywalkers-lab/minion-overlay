/**
 * 배틀 그래픽 노출·관전 전환 측정 (베타 피드백 2026-12-16). 같은 대본으로 수정 전후를 비교한다.
 *   npx tsx scripts/battle-metrics.ts [frequency]     (frequency: off|low|normal|high|custom, 기본 = 설정 기본값)
 * 대본 (10분, 0.1초 간격, 22대):
 *   - 2위가 선두와 0.65~1.35초를 40초 주기로 오감 (임계값 1.0초 부근)
 *   - 6위는 5위와 0.5초로 계속 붙어 있음 (긴 배틀)
 *   - 11위는 10위와 0.7~1.5초를 25초 주기로 오감
 *   - 16위는 15위와 0.7초로 계속 붙어 있음
 *   - 관전: 0~130초 차5(6위) → 130초 차10(11위) → 300초 차15(16위) → 430초부터 5→10→15→5를 1초 간격
 *     (130·430초는 이전 차의 배터리 카드가 떠 있는 때)
 */
import { RaceGraphicsDirector } from '../src/logic/raceGraphics.ts';
import { DriverIdDirector } from '../src/logic/driverId.ts';
import { focusCarIndex } from '../src/logic/onboard.ts';
import { OVERLAY_OPTIONS } from '../src/settings.ts';
import { BATTLE_POLICY, policyFor, type BattleFrequency } from '../src/logic/battlePolicy.ts';
import { runSim, type SimOptions } from '../test/battleSim.ts';

export const METRIC_SCRIPT: SimOptions = {
  gaps: (i, t) => i === 1 ? 1.0 + 0.35 * Math.sin((2 * Math.PI * t) / 40)
    : i === 5 ? 0.5
    : i === 10 ? 1.1 + 0.4 * Math.sin((2 * Math.PI * t) / 25)
    : i === 15 ? 0.7 : null,
  spectate: (t) => t < 130 ? 5 : t < 300 ? 10 : t < 430 ? 15 : t < 431 ? 5 : t < 432 ? 10 : t < 433 ? 15 : 5,
};

export interface Metrics {
  minutes: number;
  towerAppearances: number; towerPerMin: number; towerRepeats: number; towerExposure: number; gapVisible: number;
  duelAppearances: number; duelPerMin: number; duelExposure: number;
  wrongFocusDuelFrames: number; wrongFocusTowerFrames: number; maxStaleAfterSwitchSec: number; wrongDriverIdFrames: number;
}

export function measure(seconds = 600, o: SimOptions = METRIC_SCRIPT): Metrics {
  const race = new RaceGraphicsDirector();
  const did = new DriverIdDirector();
  let prevTower: string | null = null, prevDuel: string | null = null;
  const towerKeys = new Map<string, number>();
  let tower = 0, towerOn = 0, rowsHidden = 0, duel = 0, duelOn = 0, frames = 0;
  let wrongTower = 0, wrongDuel = 0, wrongDid = 0, lastFocus: number | null = null, switchAt = 0, maxStale = 0;
  for (const { t, state } of runSim(o, seconds)) {
    frames++;
    const focus = focusCarIndex(state, null);
    if (focus !== lastFocus) { lastFocus = focus; switchAt = t; }
    const r = race.build(state, focus, true, OVERLAY_OPTIONS.focusOnly);
    const b = r.battle;
    const bk = b ? b.carIndexes.slice(0, 2).sort((x, y) => x - y).join('-') : null;
    if (bk && bk !== prevTower) { tower++; towerKeys.set(bk, (towerKeys.get(bk) ?? 0) + 1); }
    prevTower = bk;
    if (b) { towerOn++; rowsHidden += b.count; }
    // 선두 배틀이 아닌데 관전 차가 끼지 않은 배틀 = 이전 관전 차의 배틀이 남은 것
    if (b && b.from > 0 && focus !== null && !b.carIndexes.includes(focus)) { wrongTower++; maxStale = Math.max(maxStale, t - switchAt); }
    const d = r.batteryDuel;
    if (d && d.id !== prevDuel) duel++;
    prevDuel = d?.id ?? null;
    if (d) {
      duelOn++;
      const names = d.cars.map((c) => c.lastName);
      const fName = focus !== null ? state.cars[focus]?.participant?.name : null;
      if (OVERLAY_OPTIONS.focusOnly && fName && !names.includes(fName)) { wrongDuel++; maxStale = Math.max(maxStale, t - switchAt); }
    }
    const id = (r.battleCard || d || r.battleForecast) ? null : did.build(state, focus, false);
    if (id && focus !== null && !id.id.startsWith(`${focus}:`)) wrongDid++;
  }
  const minutes = seconds / 60;
  return {
    minutes,
    towerAppearances: tower, towerPerMin: +(tower / minutes).toFixed(2),
    towerRepeats: [...towerKeys.values()].reduce((s, v) => s + Math.max(0, v - 1), 0),
    towerExposure: +(towerOn / frames).toFixed(3),
    gapVisible: +(1 - rowsHidden / (frames * 22)).toFixed(3),
    duelAppearances: duel, duelPerMin: +(duel / minutes).toFixed(2), duelExposure: +(duelOn / frames).toFixed(3),
    wrongFocusDuelFrames: wrongDuel, wrongFocusTowerFrames: wrongTower, maxStaleAfterSwitchSec: +maxStale.toFixed(1), wrongDriverIdFrames: wrongDid,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = process.argv[2];
  if (f === 'before') { /* 수정 전 코드는 git stash 등으로 따로 돌린다 */ } else if (f) Object.assign(BATTLE_POLICY, policyFor(f as BattleFrequency));
  console.log(JSON.stringify(measure(), null, 2));
}
