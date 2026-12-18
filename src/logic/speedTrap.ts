/**
 * 스피드 트랩 순위 (VymaxCore Speed Trap): 세션 스피드 트랩 상위 5명, km/h·mph.
 * - SPTP 이벤트로 모은 차별 최고 속도 (RaceState.speedTraps).
 * - 운영자가 띄우거나 내릴 수 있다 (디버그 화면, Ctrl+Alt+V). holdMs 뒤 내려간다.
 * - 레이스가 아닌 세션에서 새 세션 최고 속도가 나오면 자동으로 한 번 (autoCooldownMs 간격).
 */
import type { RaceState } from '../state/raceState.ts';
import type { SpeedTrapVM } from '../viewmodel/types.ts';
import { teamInfo } from '../shared/teams.ts';
import { displaySurname } from './format.ts';

export const SPEED_TRAP = {
  holdMs: 10000,
  rows: 5,
  autoCooldownMs: 120000,
} as const;

export class SpeedTrapDirector {
  private uid: bigint | null = null;
  private since: number | null = null;
  private manual: boolean | null = null;
  private seq = 0;
  private topSpeed = 0;
  private lastAuto = -Infinity;

  trigger(on: boolean): void {
    this.manual = on;
    this.since = null;
  }

  build(state: RaceState): SpeedTrapVM | null {
    if (state.sessionUID !== this.uid) { this.uid = state.sessionUID; this.since = null; this.topSpeed = 0; this.lastAuto = -Infinity; }
    const now = state.sessionTime;
    const ranked = [...state.speedTraps.entries()]
      .filter(([i]) => state.cars[i]?.participant)
      .sort((a, b) => b[1].speed - a[1].speed);
    const top = ranked[0]?.[1].speed ?? 0;
    const t = state.session?.sessionType ?? 0;
    const race = t === 15 || t === 16 || t === 17;
    if (top > this.topSpeed) {
      if (this.topSpeed > 0 && !race && (now - this.lastAuto) * 1000 >= SPEED_TRAP.autoCooldownMs && this.since === null) {
        this.since = now; this.seq++; this.lastAuto = now;
      }
      this.topSpeed = top;
    }
    if (this.manual === false) { this.manual = null; this.since = null; }
    if (this.manual === true) { this.manual = null; if (ranked.length) { this.since = now; this.seq++; } }
    if (this.since === null) return null;
    if ((now - this.since) * 1000 >= SPEED_TRAP.holdMs || !ranked.length) { this.since = null; return null; }
    return {
      id: `st:${this.seq}`,
      rows: ranked.slice(0, SPEED_TRAP.rows).map(([i, v], k) => {
        const p = state.cars[i]!.participant!;
        const team = teamInfo(p.teamId);
        return { rank: k + 1, lastName: displaySurname(p.name), teamKey: team.key, teamColor: team.color, kph: v.speed.toFixed(1), mph: (v.speed * 0.621371).toFixed(1) };
      }),
    };
  }
}
