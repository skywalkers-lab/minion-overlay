/**
 * 피트 스톱 타이머 (멕시코 레이스 실측, 2026-12-10 스캔).
 * 레이스 중 누군가 피트 레인에 들어가면 화면 오른쪽 아래에 작은 박스가 뜬다:
 *   윗줄  [순위] [팀 로고] 성 (대문자), 아래에 팀 색 선
 *   아랫줄 "IN PIT" + 피트 레인 경과 시간 (0.1초, 계속 올라감) → 정차 중·정차 뒤에는 "STOP" + 정차 시간
 * 여러 대가 동시에 들어가면 순위가 가장 높은 차를 고른다. 보여주던 차가 레인에 있는 동안은 바꾸지 않는다.
 * 레인을 나가면 마지막 값을 holdMs 동안 보여주고 사라진다.
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import type { PitStopTimerVM } from '../viewmodel/types.ts';
import { PitStatus } from '../parser/constants.ts';
import { teamInfo } from '../shared/teams.ts';
import { displaySurname } from './format.ts';

export const PIT_STOP_TIMER = {
  /** 레인을 나간 뒤 마지막 값을 보여주는 시간 */
  holdMs: 3000,
} as const;

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

function inLane(car: CarState | undefined): boolean {
  return !!car?.lap && (car.lap.pitStatus !== PitStatus.None || car.lap.pitLaneTimerActive === 1);
}

const tenths = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);

export class PitStopTimerDirector {
  private carIndex: number | null = null;
  private seq = 0;
  private stopped = false; // 이번 피트에서 박스(정차)에 들어갔는가
  private last: Omit<PitStopTimerVM, 'id'> | null = null;
  private leftAt: number | null = null;

  build(state: RaceState): PitStopTimerVM | null {
    if (!isRace(state)) { this.reset(); return null; }
    const now = state.sessionTime;
    let car = this.carIndex !== null ? state.cars[this.carIndex] : undefined;

    if (!inLane(car)) {
      // 지금 레인에 있는 차 중 가장 앞선 차
      const next = state.cars
        .filter((c) => inLane(c) && c.participant && (c.lap?.carPosition ?? 0) > 0)
        .sort((a, b) => a.lap!.carPosition - b.lap!.carPosition)[0];
      const holding = this.leftAt !== null && now >= this.leftAt && (now - this.leftAt) * 1000 < PIT_STOP_TIMER.holdMs;
      if (car && this.last && this.leftAt === null) this.leftAt = now; // 방금 나감
      if (next && !(holding && this.last)) {
        this.carIndex = next.index; this.seq++; this.stopped = false; this.leftAt = null; this.last = null;
        car = next;
      } else if (this.last && this.leftAt !== null && now >= this.leftAt && (now - this.leftAt) * 1000 < PIT_STOP_TIMER.holdMs) {
        return { id: `pst:${this.seq}`, ...this.last };
      } else {
        this.reset();
        return null;
      }
    }

    const lap = car!.lap!;
    if (lap.pitStatus === PitStatus.InPitArea || lap.pitStopTimerInMS > 0) this.stopped = true;
    const team = teamInfo(car!.participant?.teamId);
    const vm: Omit<PitStopTimerVM, 'id'> = {
      position: lap.carPosition,
      lastName: displaySurname(car!.participant?.name ?? '').toUpperCase(),
      teamKey: team.key,
      teamColor: team.color,
      label: this.stopped ? 'STOP' : 'IN PIT',
      time: this.stopped ? tenths(lap.pitStopTimerInMS) : tenths(lap.pitLaneTimeInLaneInMS),
    };
    this.last = vm;
    return { id: `pst:${this.seq}`, ...vm };
  }

  private reset(): void {
    this.carIndex = null; this.last = null; this.leftAt = null; this.stopped = false;
  }
}
