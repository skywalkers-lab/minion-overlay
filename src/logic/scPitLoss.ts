/**
 * 'PIT STOPS +12s TIME LOST UNDER SC / VSC' 박스 (멕시코 레이스 7랩, 1050–1060초 실측).
 * 세이프티카·VSC가 나오고 showDelayMs 뒤 오른쪽 아래(피트 스톱 타이머 자리, 1585–1830 × 749–946)에 holdMs 동안.
 * 값은 지금 피트에 들어가면 잃는 시간. 게임은 이 값을 주지 않으므로 이번 세션 피트 레인 시간(LapData
 * pitLaneTimeInLaneInMS) 중앙값 × laneShare로 추정하고, 아직 기록이 없으면 defaultLossS(멕시코 실제 값 12초).
 * 피트 스톱 타이머가 떠 있으면 그동안 미룬다 (같은 자리).
 */
import type { RaceState } from '../state/raceState.ts';
import type { ScPitLossVM } from '../viewmodel/types.ts';
import { PitStatus } from '../parser/constants.ts';

export const SC_PIT_LOSS = {
  showDelayMs: 10000,
  holdMs: 20000,
  /** 추정: 세이프티카 중 피트 손실 ≈ 피트 레인 시간의 이 비율 (멕시코 레인 ≈27초 → 12초) */
  laneShare: 0.45,
  defaultLossS: 12,
} as const;

/** 설정 창에서 바꾸는 값 (src/settings.ts) */
export const SC_PIT_LOSS_OPTS = { enabled: true };

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

export class ScPitLossDirector {
  private sessionUID: bigint | null = null;
  private lastSc = 0;
  private due: number | null = null;
  private shownAt: number | null = null;
  private seq = 0;
  private value = '';
  private lanes: number[] = [];
  private inLane = new Map<number, number>();

  build(state: RaceState, slotBusy: boolean): ScPitLossVM | null {
    if (state.sessionUID !== this.sessionUID) {
      this.sessionUID = state.sessionUID; this.lastSc = 0; this.due = null; this.shownAt = null; this.lanes = []; this.inLane.clear();
    }
    if (!isRace(state) || !SC_PIT_LOSS_OPTS.enabled) return null;
    const now = state.sessionTime;
    // 피트 레인 시간 기록 (레인을 나가는 순간의 마지막 값)
    for (const c of state.cars) {
      if (!c.lap) continue;
      const inside = c.lap.pitStatus !== PitStatus.None || c.lap.pitLaneTimerActive === 1;
      if (inside) this.inLane.set(c.index, c.lap.pitLaneTimeInLaneInMS);
      else if (this.inLane.has(c.index)) {
        const ms = this.inLane.get(c.index)!; this.inLane.delete(c.index);
        if (ms > 5000 && ms < 90000) this.lanes.push(ms);
      }
    }
    const sc = state.session?.safetyCarStatus ?? 0;
    const deployed = sc === 1 || sc === 2; // 1 = 풀 세이프티카, 2 = VSC
    if (deployed && !(this.lastSc === 1 || this.lastSc === 2)) { this.due = now + SC_PIT_LOSS.showDelayMs / 1000; this.shownAt = null; }
    if (!deployed) { this.due = null; this.shownAt = null; }
    this.lastSc = sc;

    if (this.shownAt === null && this.due !== null && now >= this.due && !slotBusy) {
      this.shownAt = now; this.due = null; this.seq++;
      this.value = `+${this.estimateS()}s`;
    }
    if (this.shownAt !== null) {
      if ((now - this.shownAt) * 1000 >= SC_PIT_LOSS.holdMs || slotBusy) { this.shownAt = null; return null; }
      return { id: `scpl:${this.seq}`, value: this.value };
    }
    return null;
  }

  private estimateS(): number {
    if (!this.lanes.length) return SC_PIT_LOSS.defaultLossS;
    const s = [...this.lanes].sort((a, b) => a - b);
    const med = s[Math.floor(s.length / 2)]!;
    return Math.max(1, Math.round((med / 1000) * SC_PIT_LOSS.laneShare));
  }
}
