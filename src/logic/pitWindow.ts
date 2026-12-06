/**
 * PIT WINDOW 카드 (AE 렌더 "pit window.gif").
 * 게임 Session 패킷의 m_pitStopWindowIdealLap ~ m_pitStopWindowLatestLap 은 플레이어 차량 기준 값이다.
 * - 레이스 중, 플레이어가 아직 피트인하지 않았고 현재 랩이 (이상 랩 - autoLeadLaps)에 닿으면 자동으로 한 번 띄운다.
 * - 운영자가 수동으로 띄우거나 내릴 수 있다 (디버그 화면, Ctrl+Alt+P).
 * - holdMs 뒤 사라진다. 시간은 sessionTime 기준.
 */
import type { RaceState } from '../state/raceState.ts';
import type { PitWindowVM, TyreLabel } from '../viewmodel/types.ts';
import { VisualCompound } from '../parser/constants.ts';

export const PIT_WINDOW = {
  holdMs: 9000,
  /** 이상 랩 몇 랩 전에 자동 표시할지 */
  autoLeadLaps: 2,
} as const;

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

export function tyreLabel(visual: number | undefined): TyreLabel | null {
  switch (visual) {
    case VisualCompound.Soft: return 'SOFT';
    case VisualCompound.Medium: return 'MEDIUM';
    case VisualCompound.Hard: return 'HARD';
    case VisualCompound.Inter: return 'INTER';
    case VisualCompound.Wet: return 'WET';
    default: return null;
  }
}

export class PitWindowDirector {
  private since: number | null = null;
  private manual: boolean | null = null; // true=수동 표시 요청, false=수동으로 내림
  private shownFor = ''; // 자동 표시한 창 (ideal-latest), 같은 창은 한 번만
  private seq = 0;

  trigger(on: boolean): void {
    this.manual = on;
    this.since = null;
    if (on) this.seq++;
  }

  build(state: RaceState): PitWindowVM | null {
    const s = state.session;
    const idx = state.playerCarIndex;
    const car = idx < 255 ? state.cars[idx] : undefined;
    const ideal = s?.pitStopWindowIdealLap ?? 0;
    const latest = s?.pitStopWindowLatestLap ?? 0;
    if (!s || !isRace(state) || !car?.lap || ideal <= 0) { if (this.manual === false) this.manual = null; return null; }
    const now = state.sessionTime;
    const key = `${ideal}-${latest}`;

    if (this.manual === false) { this.manual = null; this.since = null; return null; }
    const autoDue = car.lap.numPitStops === 0 && car.lap.currentLapNum >= ideal - PIT_WINDOW.autoLeadLaps && car.lap.currentLapNum <= Math.max(ideal, latest) && this.shownFor !== key;
    if (this.since === null && (this.manual === true || autoDue)) {
      this.since = now;
      if (this.manual !== true) this.seq++;
      this.shownFor = key;
      this.manual = null;
    }
    if (this.since === null) return null;
    if (now < this.since || (now - this.since) * 1000 >= PIT_WINDOW.holdMs) { this.since = null; return null; }
    return {
      id: `pw:${this.seq}`,
      fromLap: ideal,
      toLap: Math.max(ideal, latest),
      tyre: tyreLabel(car.status?.visualTyreCompound),
    };
  }
}
