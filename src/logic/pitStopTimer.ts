/**
 * 피트 스톱 타이머 (멕시코 레이스 실측, 2026-12-10 스캔).
 * 레이스 중 누군가 피트 레인에 들어가면 화면 오른쪽 아래에 작은 박스가 뜬다:
 *   윗줄  [순위] [팀 로고] 성 (대문자), 아래에 팀 색 선
 *   아랫줄 "IN PIT" + 피트 레인 경과 시간 (0.1초, 계속 올라감; 멕시코 VER 1.7 → 11.7 → 21.7)
 *   정차가 끝나면 "STOP / TIME" 두 줄 + 정차 시간을 팀 색으로 stopShowMs 동안 (PIA 5.2 주황, HAM 2.5 빨강)
 *   레인을 나가면 피트 레인 총 시간을 0.001초까지 (PER 28.905) holdMs 동안 보여주고 사라진다.
 * 여러 대가 들어가면 최대 maxStack개를 세로로 쌓는다 (사용자 요청 2026-12-12): 새로 들어온 차가 맨 아래,
 * 먼저 있던 타이머는 위로 올라간다. 리타이어·실격 등 레이스에서 빠진 차는 피트 상태가 남아 있어도 띄우지 않는다
 * (게임 녹화에서 아웃된 차에 0.0이 계속 떠 있던 것).
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import type { PitStopTimerVM } from '../viewmodel/types.ts';
import { PitStatus, ResultStatus } from '../parser/constants.ts';
import { teamInfo } from '../shared/teams.ts';
import { displaySurname } from './format.ts';

export const PIT_STOP_TIMER = {
  /** 레인을 나간 뒤 마지막 값을 보여주는 시간 */
  holdMs: 3000,
  /** 정차가 끝난 뒤 STOP TIME을 보여주는 시간 */
  stopShowMs: 4000,
  /** 동시에 쌓는 최대 개수 */
  maxStack: 4,
  /** 새 타이머끼리 최소 간격 (여러 대가 한꺼번에 들어와도 하나씩 차례로; 사용자 2026-12-12 '와다다다') */
  admitGapMs: 700,
  /** 꽉 찼을 때, 레인을 나가 마지막 값을 보여 주는 칸은 이만큼은 보여 준 뒤에야 비운다 */
  minHoldBeforeEvictMs: 1500,
} as const;

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

function inLane(car: CarState | undefined): boolean {
  if (!car?.lap || !car.participant) return false;
  const rs = car.lap.resultStatus;
  if (rs !== undefined && rs !== ResultStatus.Active) return false;
  // 차고에 세워 둔 차(리타이어 처리 전 등): 피트 상태만 남고 레인 타이머는 꺼져 0 → 0.0이 계속 뜨던 것
  if (car.lap.pitLaneTimerActive !== 1 && !(car.lap.pitLaneTimeInLaneInMS > 0)) return false;
  return car.lap.pitStatus !== PitStatus.None || car.lap.pitLaneTimerActive === 1;
}

const tenths = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);

/** 차 한 대의 이번 피트 (레인에 들어와서 나간 뒤 holdMs까지) */
class PitEntry {
  private stopped = false; // 이번 피트에서 박스(정차)에 들어갔는가
  private stopEndedAt: number | null = null;
  private stopMs = 0;
  private laneMs = 0;
  private last: Omit<PitStopTimerVM, 'id'> | null = null;
  leftAt: number | null = null;
  /** 레인 안에서 차가 멈춘 시각 (게임이 pitStatus 2·pitStopTimerInMS를 안 줄 때 대비) */
  private stillSince: number | null = null;

  constructor(readonly carIndex: number, readonly id: string, readonly since: number) {}

  /** null = 끝남 (지울 것) */
  build(state: RaceState): PitStopTimerVM | null {
    const now = state.sessionTime;
    const car = state.cars[this.carIndex];
    if (!inLane(car)) {
      if (!this.last) return null;
      // 리타이어로 빠졌으면 마지막 값을 남기지 않는다
      const rs = car?.lap?.resultStatus;
      if (rs !== undefined && rs !== ResultStatus.Active) return null;
      if (this.leftAt === null) this.leftAt = now; // 방금 나감
      if (now >= this.leftAt && (now - this.leftAt) * 1000 < PIT_STOP_TIMER.holdMs) {
        return { id: this.id, ...this.last, ...(this.last.label === 'IN PIT' ? { time: (this.laneMs / 1000).toFixed(3) } : {}) };
      }
      return null;
    }
    this.leftAt = null;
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
    return { id: this.id, ...vm };
  }
}

export class PitStopTimerDirector {
  private entries: PitEntry[] = [];
  private seq = 0;
  private lastAdmit = -Infinity;

  /**
   * 위에서 아래로 (먼저 들어온 차 → 새로 들어온 차). 없으면 null.
   * focus: 비추는 차 (설정 focusOnly). 칸이 꽉 찼을 때 그 차는 밀려나지 않고, 들어오면 자리를 먼저 얻는다.
   */
  build(state: RaceState, focus: number | null = null): PitStopTimerVM[] | null {
    if (!isRace(state)) { this.entries = []; return null; }
    const now = state.sessionTime;
    if (now < this.lastAdmit) this.lastAdmit = -Infinity; // 리플레이 되감기
    const out: PitStopTimerVM[] = [];
    const keep: PitEntry[] = [];
    for (const e of this.entries) {
      const vm = e.build(state);
      if (vm) { keep.push(e); out.push(vm); }
    }
    this.entries = keep;

    // 새로 레인에 들어온 차 (같은 프레임이면 순위 순)
    const have = new Set(this.entries.filter((e) => e.leftAt === null).map((e) => e.carIndex));
    const fresh = state.cars
      .filter((c) => inLane(c) && !have.has(c.index) && (c.lap?.carPosition ?? 0) > 0)
      .sort((a, b) => (a.index === focus ? -1 : b.index === focus ? 1 : a.lap!.carPosition - b.lap!.carPosition));
    for (const c of fresh) {
      if ((now - this.lastAdmit) * 1000 < PIT_STOP_TIMER.admitGapMs) break; // 다음 차는 조금 뒤에
      // 같은 차가 레인을 나간 뒤 보여주던 값이 남아 있으면 지우고 새로
      const old = this.entries.findIndex((e) => e.carIndex === c.index);
      if (old >= 0) { this.entries.splice(old, 1); out.splice(old, 1); }
      if (this.entries.length >= PIT_STOP_TIMER.maxStack) {
        // 이미 나간 차(마지막 값 표시 중) → 가장 오래된 차 순으로 비운다. 비추는 차는 남긴다.
        // 마지막 값은 minHoldBeforeEvictMs 동안은 보여 준다 (곧바로 비우면 칸이 깜빡이며 바뀐다)
        const evictable = (e: PitEntry) => e.leftAt !== null && (now - e.leftAt) * 1000 >= PIT_STOP_TIMER.minHoldBeforeEvictMs;
        let drop = this.entries.findIndex((e) => evictable(e) && e.carIndex !== focus);
        if (drop < 0 && c.index === focus) drop = this.entries.findIndex((e) => e.carIndex !== focus);
        if (drop < 0) continue; // 꽉 차면 새 차는 기다린다
        this.entries.splice(drop, 1); out.splice(drop, 1);
      }
      const e = new PitEntry(c.index, `pst:${++this.seq}`, now);
      const vm = e.build(state);
      if (!vm) continue;
      this.entries.push(e); out.push(vm);
      this.lastAdmit = now;
    }
    return out.length ? out : null;
  }
}
