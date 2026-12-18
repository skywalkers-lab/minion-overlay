/**
 * LAST LAP 비교 카드 (2026 아부다비 208·497초 실측, lastlap_sectors_T2075): 하단 가운데,
 * 'LAST LAP | SECTOR 1 | SECTOR 2 | SECTOR 3 | LAP n', 두 줄 = 붙어 달리는 두 차 (앞차 위).
 * 칸마다 느린 쪽은 기록(흰), 빠른 쪽은 차이 '-0.120'(초록). 오른쪽 끝 타이어 글자.
 *
 * 비교 카드 데이터: 차마다 끝낸 랩(CarTiming.lastFinished: s1·s2·s3·랩)을 같은 랩 번호끼리 맞춘다.
 * - 레이스만. 기준 차(강조·관전·플레이어)와 바로 앞차, 앞차와 간격 maxGapMs 안일 때.
 *   기준 차가 없으면 1·2위.
 * - 두 차가 같은 랩을 끝내고 (뒤차가 끝낸 뒤 freshMs 안) 그 랩 섹터 기록이 모두 있을 때 holdMs.
 * - 같은 쌍 pairCooldownMs, 아무 카드든 gapMs. 하단 가운데가 바쁘면 띄우지 않는다 (엔진이 판단).
 * 유지 시간·간격은 추정값 (영상에서 등장·퇴장 시각을 아직 못 잼).
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import type { LastLapCompareVM, LastLapCellVM } from '../viewmodel/types.ts';
import { displaySurname, formatLapTime, tyreLetter } from './format.ts';
import { teamInfo } from '../shared/teams.ts';

export const LAST_LAP = {
  maxGapMs: 1500,
  freshMs: 4000,
  holdMs: 8000,
  pairCooldownMs: 180000,
  gapMs: 60000,
  /** 2랩부터 (1랩은 출발이라 비교가 의미 없음) */
  minLap: 2,
};

export interface LapSplits { lapNum: number; s1: number; s2: number; s3: number; lapMs: number }

/** 두 차의 같은 랩 기록 → 칸 4개씩 (느린 쪽 기록, 빠른 쪽 차이) */
export function compareCells(a: LapSplits, b: LapSplits): [LastLapCellVM[], LastLapCellVM[]] {
  const va = [a.s1, a.s2, a.s3, a.lapMs], vb = [b.s1, b.s2, b.s3, b.lapMs];
  const A: LastLapCellVM[] = [], B: LastLapCellVM[] = [];
  for (let i = 0; i < 4; i++) {
    const x = va[i]!, y = vb[i]!;
    const abs = (v: number): LastLapCellVM => ({ text: formatLapTime(v), kind: 'time' });
    const faster = (d: number): LastLapCellVM => ({ text: `-${(d / 1000).toFixed(3)}`, kind: 'faster' });
    if (x === y) { A.push(abs(x)); B.push(abs(y)); }
    else if (x < y) { A.push(faster(y - x)); B.push(abs(y)); }
    else { A.push(abs(x)); B.push(faster(x - y)); }
  }
  return [A, B];
}

export class LastLapDirector {
  private uid: bigint | null = null;
  private cur: { vm: LastLapCompareVM; until: number } | null = null;
  private lastAt = -Infinity;
  private cool = new Map<string, number>();
  private seen = new Set<string>();
  private seq = 0;

  /** 지금 떠 있는 카드가 끝나는 sessionTime (없으면 null) */
  endsAt(): number | null { return this.cur?.until ?? null; }

  build(state: RaceState, focus: number | null, bottomBusy: boolean): LastLapCompareVM | null {
    const now = state.sessionTime;
    if (state.sessionUID !== this.uid) { this.uid = state.sessionUID; this.cur = null; this.lastAt = -Infinity; this.cool.clear(); this.seen.clear(); }
    const t = state.session?.sessionType;
    if (!(t === 15 || t === 16 || t === 17)) return null;
    if (this.cur && (now >= this.cur.until || now < this.cur.until - LAST_LAP.holdMs / 1000 - 1)) this.cur = null;
    if (this.cur) return this.cur.vm;
    if (bottomBusy || (now - this.lastAt) * 1000 < LAST_LAP.gapMs) return null;
    const order = state.cars
      .filter((c) => c.lap && c.participant && c.lap.carPosition > 0 && c.lap.resultStatus === 2)
      .sort((a, b) => a.lap!.carPosition - b.lap!.carPosition);
    let back: CarState | undefined, front: CarState | undefined;
    if (focus !== null) {
      const i = order.findIndex((c) => c.index === focus);
      if (i > 0) { back = order[i]; front = order[i - 1]; }
    } else { front = order[0]; back = order[1]; }
    if (!front || !back) return null;
    if (back.lap!.deltaToCarInFrontInMS > LAST_LAP.maxGapMs || back.lap!.pitStatus !== 0 || front.lap!.pitStatus !== 0) return null;
    const a = front.timing?.lastFinished, b = back.timing?.lastFinished;
    if (!a || !b || a.lapNum !== b.lapNum || a.lapNum < LAST_LAP.minLap) return null;
    if ((now - b.sessionTime) * 1000 > LAST_LAP.freshMs || ![a.s1, a.s2, a.s3, a.lapMs, b.s1, b.s2, b.s3, b.lapMs].every((v) => v > 0)) return null;
    const key = `${front.index}-${back.index}`;
    const lapKey = `${key}@${a.lapNum}`;
    if (this.seen.has(lapKey) || (this.cool.get(key) ?? -Infinity) > now) return null;
    this.seen.add(lapKey);
    const [ca, cb] = compareCells(a, b);
    const row = (c: CarState, cells: LastLapCellVM[]) => {
      const team = teamInfo(c.participant!.teamId);
      const l = tyreLetter(c.status?.visualTyreCompound);
      return { position: c.lap!.carPosition, lastName: displaySurname(c.participant!.name), teamKey: team.key, teamColor: team.color, tyre: l === '?' ? null : l, cells };
    };
    const vm: LastLapCompareVM = { id: `ll:${++this.seq}`, lap: a.lapNum, rows: [row(front, ca), row(back, cb)] };
    this.cur = { vm, until: now + LAST_LAP.holdMs / 1000 };
    this.lastAt = now;
    this.cool.set(key, now + LAST_LAP.pairCooldownMs / 1000);
    return vm;
  }
}
