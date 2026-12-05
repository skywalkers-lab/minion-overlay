/**
 * 레이스 이벤트 그래픽: NEW RACE LEADER, FIA 페널티 배너, N LAPS TO GO, 타워 선두 배틀 모드.
 *
 * 중계 관찰(graphics_analysis.md 4장)을 규칙으로 옮겼다.
 * - 새 선두: 레이스 2랩 이후 1위 차가 바뀌면 leaderDelayMs 뒤에 상단 배너 leaderHoldMs.
 * - 페널티: PENA 이벤트 중 실제 처벌(타임·드라이브 스루·스톱 앤 고·그리드·실격)만.
 *   penaltyShortMs 동안 짧은 배너, 이어서 penaltyLongMs 동안 두 줄 확장.
 * - 상단 배너는 하나씩 차례로 (큐).
 * - LAPS TO GO: 선두가 남은 랩 10·5·3·2랩째, 마지막 랩에 들어선 순간부터 lapsToGoHoldMs.
 * - 배틀: 2위가 1초 안에 battleArmMs 이상 붙으면 켜고, 1.5초 넘게 battleArmMs 이상 벌어지면 끈다.
 *   3위도 2위와 1초 안이면 셋으로. 세이프티카·VSC·포메이션 랩에는 끈다.
 * 시간은 sessionTime 기준.
 */
import { SafetyCarStatus } from '../parser/constants.ts';
import type { RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import { firstName } from '../shared/drivers.ts';
import type { LapsToGoVM, TopBannerVM, TowerBattleVM } from '../viewmodel/types.ts';
import { displaySurname } from './format.ts';
import { ordinal } from './quali.ts';

export const RACE_GRAPHICS = {
  leaderDelayMs: 3000,
  leaderHoldMs: 6000,
  penaltyShortMs: 6000,
  penaltyLongMs: 6000,
  lapsToGoHoldMs: 8000,
  lapsToGoAt: [10, 5, 3, 2] as readonly number[],
  battleOnMs: 1000,
  battleOffMs: 1500,
  battleArmMs: 3000,
} as const;

const PenaltyType = { DriveThrough: 0, StopGo: 1, Grid: 2, Time: 4, Disqualified: 6 } as const;

/** 중계 문구에 맞춘 주요 위반 사유. 나머지는 명세 문구를 대문자로 */
const INFRINGEMENTS: Record<number, string> = {
  0: 'BLOCKING', 1: 'DRIVING THE WRONG WAY', 2: 'REVERSING OFF THE START LINE',
  3: 'CAUSING A COLLISION', 4: 'CAUSING A COLLISION', 5: 'FAILING TO GIVE BACK A POSITION', 6: 'FAILING TO GIVE BACK POSITIONS',
  7: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 8: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 9: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE',
  10: 'CROSSING THE PIT EXIT LINE', 11: 'IGNORING BLUE FLAGS', 12: 'IGNORING YELLOW FLAGS', 13: 'IGNORING A DRIVE THROUGH',
  17: 'SPEEDING IN THE PIT LANE', 19: 'TYRE REGULATIONS', 20: 'TOO MANY PENALTIES', 21: 'MULTIPLE WARNINGS',
  27: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 28: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 29: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE',
  33: 'BLOCKING THE PIT LANE', 34: 'FALSE START', 35: 'COLLISION WITH THE SAFETY CAR', 36: 'OVERTAKING UNDER SAFETY CAR',
  37: 'EXCEEDING SAFETY CAR PACE', 38: 'EXCEEDING VSC PACE', 45: 'UNSERVED STOP GO PENALTY', 46: 'UNSERVED DRIVE THROUGH PENALTY',
  52: 'ILLEGAL TIME GAIN', 53: 'MANDATORY PIT STOP',
};

export function penaltyText(type: number, time: number): string | null {
  switch (type) {
    case PenaltyType.Time: return `${time} SECOND TIME PENALTY`;
    case PenaltyType.DriveThrough: return 'DRIVE THROUGH PENALTY';
    case PenaltyType.StopGo: return time > 0 ? `${time} SECOND STOP & GO PENALTY` : 'STOP & GO PENALTY';
    case PenaltyType.Grid: return `${time} PLACE GRID PENALTY`;
    case PenaltyType.Disqualified: return 'DISQUALIFIED';
    default: return null; // 경고, 랩 무효 등은 배너로 띄우지 않는다
  }
}

export function infringementText(type: number): string {
  return INFRINGEMENTS[type] ?? 'INFRINGEMENT';
}

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

type Queued =
  | { kind: 'leader'; carIndex: number; due: number }
  | { kind: 'penalty'; carIndex: number; due: number; penalty: string; infringement: string };

export class RaceGraphicsDirector {
  private sessionUID: bigint | null = null;
  private leader: number | null = null;
  private seen = new WeakSet<object>();
  private primed = false;
  private queue: Queued[] = [];
  private current: (Queued & { since: number; seq: number }) | null = null;
  private seq = 0;
  private leaderLap = 0;
  private lapsToGo: { vm: LapsToGoVM; since: number } | null = null;
  private battleOn = false;
  private battleSince: number | null = null;

  build(state: RaceState): { topBanner: TopBannerVM | null; lapsToGo: LapsToGoVM | null; battle: TowerBattleVM | null } {
    if (state.sessionUID !== this.sessionUID) {
      this.sessionUID = state.sessionUID;
      this.leader = null;
      this.seen = new WeakSet();
      this.primed = false;
      this.queue = [];
      this.current = null;
      this.leaderLap = 0;
      this.lapsToGo = null;
      this.battleOn = false;
      this.battleSince = null;
    }
    if (!isRace(state)) return { topBanner: null, lapsToGo: null, battle: null };
    const now = state.sessionTime;
    const order = state.cars
      .filter((c) => c.lap && c.participant && c.lap.carPosition > 0 && c.lap.resultStatus >= 2 && c.lap.resultStatus <= 3)
      .sort((a, b) => a.lap!.carPosition - b.lap!.carPosition);
    const lead = order[0];

    // --- 새 선두 ---
    if (lead) {
      if (this.leader !== null && lead.index !== this.leader && lead.lap!.currentLapNum >= 2) {
        this.queue = this.queue.filter((q) => q.kind !== 'leader');
        this.queue.push({ kind: 'leader', carIndex: lead.index, due: now + RACE_GRAPHICS.leaderDelayMs / 1000 });
      }
      this.leader = lead.index;
    }

    // --- 페널티 이벤트 ---
    const events = state.events;
    // 처음 붙을 때 이미 지난 이벤트로는 배너를 띄우지 않는다
    if (!this.primed) { for (const e of events) this.seen.add(e); this.primed = true; }
    for (const e of events) {
      if (this.seen.has(e)) continue;
      this.seen.add(e);
      const d = e.event;
      if (d.code === 'PENA') {
        const text = penaltyText(d.penaltyType, d.time);
        if (text) this.queue.push({ kind: 'penalty', carIndex: d.vehicleIdx, due: e.sessionTime, penalty: text, infringement: infringementText(d.infringementType) });
      }
    }

    // --- 배너 차례 ---
    if (this.current) {
      const hold = this.current.kind === 'leader' ? RACE_GRAPHICS.leaderHoldMs : RACE_GRAPHICS.penaltyShortMs + RACE_GRAPHICS.penaltyLongMs;
      if ((now - this.current.since) * 1000 >= hold) this.current = null;
    }
    if (!this.current) {
      const i = this.queue.findIndex((q) => q.due <= now);
      if (i >= 0) {
        const q = this.queue.splice(i, 1)[0]!;
        this.current = { ...q, since: now, seq: ++this.seq };
      }
    }

    // --- LAPS TO GO ---
    const total = state.session?.totalLaps ?? 0;
    if (lead && total > 0) {
      const lap = lead.lap!.currentLapNum;
      if (lap > this.leaderLap) {
        if (this.leaderLap > 0) {
          const remaining = total - lap + 1;
          if (remaining === 1) this.lapsToGo = { vm: { id: `ltg:${lap}`, text: 'FINAL LAP', laps: null }, since: now };
          else if (RACE_GRAPHICS.lapsToGoAt.includes(remaining)) this.lapsToGo = { vm: { id: `ltg:${lap}`, text: `${remaining} LAPS TO GO`, laps: remaining }, since: now };
        }
        this.leaderLap = lap;
      }
    }
    if (this.lapsToGo && (now - this.lapsToGo.since) * 1000 >= RACE_GRAPHICS.lapsToGoHoldMs) this.lapsToGo = null;

    return { topBanner: this.bannerVM(state, now), lapsToGo: this.lapsToGo?.vm ?? null, battle: this.battle(state, order, now) };
  }

  private bannerVM(state: RaceState, now: number): TopBannerVM | null {
    const c = this.current;
    if (!c) return null;
    const car = state.cars[c.carIndex];
    if (!car?.participant) return null;
    const last = displaySurname(car.participant.name);
    const team = teamInfo(car.participant.teamId);
    if (c.kind === 'leader') {
      return { kind: 'leader', id: `leader:${c.seq}`, name: last, teamColor: team.color, raceNumber: car.participant.raceNumber };
    }
    return {
      kind: 'penalty',
      id: `pen:${c.seq}`,
      penalty: c.penalty,
      firstName: firstName(car.participant.name, last),
      lastName: last,
      teamKey: team.key,
      teamColor: team.color,
      expanded: (now - c.since) * 1000 >= RACE_GRAPHICS.penaltyShortMs,
      line1: `FIA STEWARDS: ${c.penalty}`,
      line2: `${last} – ${c.infringement}`,
    };
  }

  private battle(state: RaceState, order: RaceState['cars'], now: number): TowerBattleVM | null {
    const sc = state.session?.safetyCarStatus ?? 0;
    const p2 = order[1];
    const lead = order[0];
    const usable = sc === SafetyCarStatus.None && lead && p2 && lead.lap!.currentLapNum >= 2 && !state.redFlag.active;
    const gap2 = usable ? p2.lap!.deltaToCarInFrontInMS : Infinity;
    const want = this.battleOn ? gap2 <= RACE_GRAPHICS.battleOffMs : gap2 <= RACE_GRAPHICS.battleOnMs;
    if (!usable) {
      this.battleOn = false;
      this.battleSince = null;
    } else if (want !== this.battleOn) {
      if (this.battleSince === null) this.battleSince = now;
      if ((now - this.battleSince) * 1000 >= RACE_GRAPHICS.battleArmMs) {
        this.battleOn = want;
        this.battleSince = null;
      }
    } else {
      this.battleSince = null;
    }
    if (!this.battleOn || !lead || !p2) return null;
    const p3 = order[2];
    const three = p3 && p3.lap!.deltaToCarInFrontInMS <= RACE_GRAPHICS.battleOnMs;
    const cars = three ? [lead, p2, p3] : [lead, p2];
    const gaps = cars.slice(1).map((c) => `+${(c.lap!.deltaToCarInFrontInMS / 1000).toFixed(3)}`);
    const colors = cars.slice(1).map((c) => teamInfo(c.participant!.teamId).color);
    return { title: `BATTLE FOR ${ordinal(1)}`, count: cars.length, gaps, colors };
  }
}
