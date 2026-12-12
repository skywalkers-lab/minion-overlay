/**
 * 피트 스톱 타이머 (멕시코 레이스 실측, 2026-12-10 스캔).
 * 레이스 중 누군가 피트 레인에 들어가면 화면 오른쪽 아래에 작은 박스가 뜬다:
 *   윗줄  [순위] [팀 로고] 성 (대문자), 아래에 팀 색 선
 *   아랫줄 "IN PIT" + 피트 레인 경과 시간 (0.1초, 계속 올라감; 멕시코 VER 1.7 → 11.7 → 21.7)
 *   정차가 끝나면 "STOP / TIME" 두 줄 + 정차 시간을 팀 색으로 stopShowMs 동안 (PIA 5.2 주황, HAM 2.5 빨강)
 *   레인을 나가면 피트 레인 총 시간을 0.001초까지 (PER 28.905) holdMs 동안 보여주고 사라진다.
 * 여러 대가 동시에 들어가면 순위가 가장 높은 차를 고른다. 보여주던 차가 레인에 있는 동안은 바꾸지 않는다.
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import type { PitStopTimerVM } from '../viewmodel/types.ts';
import { PitStatus } from '../parser/constants.ts';
import { teamInfo } from '../shared/teams.ts';
import { displaySurname } from './format.ts';

export const PIT_STOP_TIMER = {
  /** 레인을 나간 뒤 마지막 값을 보여주는 시간 */
  holdMs: 3000,
  /** 정차가 끝난 뒤 STOP TIME을 보여주는 시간 */
  stopShowMs: 4000,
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
  private stopEndedAt: number | null = null;
  private stopMs = 0;
  private laneMs = 0;
  private last: Omit<PitStopTimerVM, 'id'> | null = null;
  private leftAt: number | null = null;
  /** 레인 안에서 차가 멈춘 시각 (게임이 pitStatus 2·pitStopTimerInMS를 안 줄 때 대비) */
  private stillSince: number | null = null;

  /** focus: 비추는 차만 (설정 focusOnly). null이면 레인에 있는 가장 앞선 차 */
  build(state: RaceState, focus: number | null = null): PitStopTimerVM | null {
    if (!isRace(state)) { this.reset(); return null; }
    const now = state.sessionTime;
    let car = this.carIndex !== null ? state.cars[this.carIndex] : undefined;

    if (!inLane(car)) {
      // 지금 레인에 있는 차 중 가장 앞선 차
      const next = state.cars
        .filter((c) => inLane(c) && c.participant && (c.lap?.carPosition ?? 0) > 0 && (focus === null || c.index === focus))
        .sort((a, b) => a.lap!.carPosition - b.lap!.carPosition)[0];
      const holding = this.leftAt !== null && now >= this.leftAt && (now - this.leftAt) * 1000 < PIT_STOP_TIMER.holdMs;
      if (car && this.last && this.leftAt === null) this.leftAt = now; // 방금 나감
      if (next && !(holding && this.last)) {
        this.carIndex = next.index; this.seq++; this.stillSince = null; this.stopped = false; this.stopEndedAt = null; this.stopMs = 0; this.leftAt = null; this.last = null;
        car = next;
      } else if (this.last && this.leftAt !== null && now >= this.leftAt && (now - this.leftAt) * 1000 < PIT_STOP_TIMER.holdMs) {
        return { id: `pst:${this.seq}`, ...this.last, ...(this.last.label === 'IN PIT' ? { time: (this.laneMs / 1000).toFixed(3) } : {}) };
      } else {
        this.reset();
        return null;
      }
    }

    const lap = car!.lap!;
    // 정차 판정: 게임의 pitStatus 2(박스) 또는 레인 안에서 속도 2km/h 미만. F1 25는 차에 따라 pitStatus가
    // 1에 머물거나 pitStopTimerInMS가 0으로 남는 일이 있어, 멈춘 시간을 직접 잰 값도 같이 쓴다.
    const speed = car!.telemetry?.speed;
    const still = speed !== undefined && speed < 2 && lap.pitLaneTimeInLaneInMS > 0;
    if (still) { if (this.stillSince === null) this.stillSince = now; }
    const measured = this.stillSince !== null ? (now - this.stillSince) * 1000 : 0;
    if (!still && this.stillSince !== null && !this.stopped) this.stillSince = null;
    const inBox = lap.pitStatus === PitStatus.InPitArea || (still && measured >= 500);
    if (inBox) { this.stopped = true; this.stopMs = Math.max(lap.pitStopTimerInMS, measured); }
    else if (this.stopped && this.stopEndedAt === null) { this.stopEndedAt = now; if (lap.pitStopTimerInMS > 0) this.stopMs = lap.pitStopTimerInMS; this.stillSince = null; }
    const showStop = this.stopEndedAt !== null && now >= this.stopEndedAt && (now - this.stopEndedAt) * 1000 < PIT_STOP_TIMER.stopShowMs;
    const team = teamInfo(car!.participant?.teamId);
    const vm: Omit<PitStopTimerVM, 'id'> = {
      position: lap.carPosition,
      lastName: displaySurname(car!.participant?.name ?? '').toUpperCase(),
      teamKey: team.key,
      teamColor: team.color,
      label: showStop ? 'STOP TIME' : 'IN PIT',
      time: showStop ? tenths(this.stopMs) : tenths(lap.pitLaneTimeInLaneInMS),
    };
    this.last = vm;
    this.laneMs = lap.pitLaneTimeInLaneInMS;
    return { id: `pst:${this.seq}`, ...vm };
  }

  private reset(): void {
    this.carIndex = null; this.last = null; this.leftAt = null; this.stopped = false; this.stopEndedAt = null; this.stopMs = 0; this.stillSince = null;
  }
}
