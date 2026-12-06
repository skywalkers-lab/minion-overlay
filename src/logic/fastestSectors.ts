/**
 * FASTEST SECTORS 패널 (AE 렌더 Fastest_Sector.mp4). 연습·퀄리에서 섹터별 세션 최고 기록과 보유자.
 * 운영자가 띄운다 (디버그 화면, Ctrl+Alt+S). 처음엔 "SECTOR n" 태그만, expandAfterMs 뒤 시간·이름으로 펼쳐진다.
 * 기록은 각 차의 Session History 개인 최고 섹터(게임 값) 중 가장 빠른 것.
 */
import type { RaceState } from '../state/raceState.ts';
import { bestSectors } from '../state/lapTiming.ts';
import { teamInfo } from '../shared/teams.ts';
import type { FastestSectorsVM } from '../viewmodel/types.ts';
import { displaySurname, formatLapTime } from './format.ts';
import { isTimedSession } from './lapTimer.ts';

export const FASTEST_SECTORS = {
  expandAfterMs: 1400,
  holdMs: 7000,
} as const;

export class FastestSectorsDirector {
  private since: number | null = null;
  private on = false;
  private seq = 0;

  trigger(on: boolean): void {
    this.on = on;
    this.since = null;
    if (on) this.seq++;
  }

  build(state: RaceState): FastestSectorsVM | null {
    if (!this.on) return null;
    if (!isTimedSession(state.session?.sessionType)) return null;
    const now = state.sessionTime;
    if (this.since === null || now < this.since) this.since = now;
    const age = (now - this.since) * 1000;
    if (age >= FASTEST_SECTORS.holdMs) { this.on = false; this.since = null; return null; }
    const best: ({ ms: number; carIndex: number } | null)[] = [null, null, null];
    for (const car of state.cars) {
      if (!car.participant) continue;
      const b = bestSectors(car.timing);
      for (let i = 0; i < 3; i++) {
        const ms = b[i]!;
        if (Number.isFinite(ms) && (!best[i] || ms < best[i]!.ms)) best[i] = { ms, carIndex: car.index };
      }
    }
    return {
      id: `fs:${this.seq}`,
      expanded: age >= FASTEST_SECTORS.expandAfterMs,
      rows: best.map((b, i) => {
        const p = b ? state.cars[b.carIndex]!.participant! : null;
        const team = p ? teamInfo(p.teamId) : null;
        return {
          sector: (i + 1) as 1 | 2 | 3,
          time: b ? formatLapTime(b.ms) : null,
          lastName: p ? displaySurname(p.name) : null,
          raceNumber: p ? p.raceNumber : null,
          teamColor: team ? team.color : null,
        };
      }),
    };
  }
}
