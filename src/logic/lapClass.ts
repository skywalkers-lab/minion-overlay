/**
 * 랩 상태 분류 (2026-12-16 'Broadcast Director — Practice & Qualifying Lap Timer' 4장).
 *
 * UDP가 직접 알려 주는 상태와 우리가 추정한 상태를 나눈다 (source).
 * - udp: GARAGE(driverStatus 0), OUT_LAP(3), IN_LAP(2 또는 pitStatus>0), FLYING_LAP(1), INVALID_LAP(1 + currentLapInvalid)
 * - inferred: PUSH_LAP(런의 첫 플라잉 랩 또는 끝낸 구간이 개인 최고 페이스), COOLDOWN_LAP(driverStatus 4 '트랙 위' 또는
 *   끝낸 구간이 개인 최고보다 7% 넘게 느림), LONG_RUN(연습에서 같은 런의 3번째 플라잉 랩부터, 직전 랩이 개인 최고보다 1% 넘게 느림)
 * - COMPLETED_LAP: 플라잉 랩을 막 끝낸 직후(1초) / UNKNOWN: 랩 데이터 없음·리타이어·실격 등
 * 확실하지 않으면 FLYING_LAP 또는 UNKNOWN으로 둔다 (보수적).
 */
import type { CarState } from '../state/raceState.ts';
import { bestLap, bestSectors, DriverStatus } from '../state/lapTiming.ts';

export type LapClass = 'GARAGE' | 'OUT_LAP' | 'FLYING_LAP' | 'PUSH_LAP' | 'COOLDOWN_LAP' | 'LONG_RUN' | 'IN_LAP' | 'INVALID_LAP' | 'COMPLETED_LAP' | 'UNKNOWN';

export interface LapClassResult {
  cls: LapClass;
  source: 'udp' | 'inferred';
  /** 이번 런(아웃 랩 이후)의 몇 번째 플라잉 랩인지. 런 시작을 못 봤으면 처음 본 플라잉 랩부터 센다. 플라잉 랩이 아니면 0 */
  runLap: number;
  why: string;
}

export const LAP_CLASS = {
  /** 롱런: 직전 랩이 개인 최고보다 이 비율 넘게 느리면 */
  longRunSlower: 0.01,
  longRunFromLap: 3,
  /** 쿨다운 추정: 이번 랩 끝낸 구간이 개인 최고 구간보다 이 비율 넘게 느리면 */
  cooldownSlower: 0.07,
  completedMs: 1000,
} as const;

/** 차마다 런(아웃 랩 이후 연속 플라잉 랩)을 센다 */
export class RunTracker {
  private runs = new Map<number, { lastLap: number; count: number }>();
  reset(): void { this.runs.clear(); }
  update(car: CarState): number {
    const lap = car.lap;
    if (!lap) return 0;
    const r = this.runs.get(car.index) ?? { lastLap: -1, count: 0 };
    if (lap.driverStatus === DriverStatus.FlyingLap) {
      if (lap.currentLapNum !== r.lastLap) { r.count++; r.lastLap = lap.currentLapNum; }
    } else if (lap.driverStatus === DriverStatus.OutLap || lap.driverStatus === DriverStatus.InGarage || lap.driverStatus === DriverStatus.InLap || lap.pitStatus > 0) {
      r.count = 0; r.lastLap = -1;
    }
    this.runs.set(car.index, r);
    return lap.driverStatus === DriverStatus.FlyingLap ? r.count : 0;
  }
}

/** 이번 랩 시작 뒤 끝낸 구간 (지금 구간보다 앞) */
export function lapSplits(car: CarState, now: number) {
  const lap = car.lap;
  if (!lap) return [];
  const start = now - lap.currentLapTimeInMS / 1000 - 0.5;
  return car.timing.splits.filter((p) => p.sector <= lap.sector && p.sessionTime >= start);
}

export function classifyLap(car: CarState, now: number, runLap: number, practice: boolean): LapClassResult {
  const lap = car.lap;
  if (!lap || !car.participant) return { cls: 'UNKNOWN', source: 'udp', runLap: 0, why: 'no lap data' };
  if (lap.resultStatus !== undefined && lap.resultStatus >= 4) return { cls: 'UNKNOWN', source: 'udp', runLap: 0, why: `resultStatus ${lap.resultStatus}` };
  const f = car.timing.lastFinished;
  if (f && f.flying && (now - f.sessionTime) * 1000 < LAP_CLASS.completedMs && lap.driverStatus !== DriverStatus.FlyingLap) return { cls: 'COMPLETED_LAP', source: 'udp', runLap: 0, why: 'lap just finished' };
  switch (lap.driverStatus) {
    case DriverStatus.InGarage: return { cls: 'GARAGE', source: 'udp', runLap: 0, why: 'driverStatus 0' };
    case DriverStatus.OutLap: return { cls: 'OUT_LAP', source: 'udp', runLap: 0, why: 'driverStatus 3' };
    case DriverStatus.InLap: return { cls: 'IN_LAP', source: 'udp', runLap: 0, why: 'driverStatus 2' };
    case DriverStatus.OnTrack: return { cls: 'COOLDOWN_LAP', source: 'inferred', runLap: 0, why: 'driverStatus 4 (on track, not flying)' };
  }
  if (lap.driverStatus !== DriverStatus.FlyingLap) return { cls: 'UNKNOWN', source: 'udp', runLap: 0, why: `driverStatus ${lap.driverStatus}` };
  if (lap.pitStatus > 0) return { cls: 'IN_LAP', source: 'udp', runLap, why: 'pit lane' };
  if (lap.currentLapInvalid) return { cls: 'INVALID_LAP', source: 'udp', runLap, why: 'currentLapInvalid' };
  const pbSec = bestSectors(car.timing);
  const splits = lapSplits(car, now);
  const slow = splits.find((p) => Number.isFinite(pbSec[p.sector - 1]!) && p.sectorMs > pbSec[p.sector - 1]! * (1 + LAP_CLASS.cooldownSlower));
  if (slow) return { cls: 'COOLDOWN_LAP', source: 'inferred', runLap, why: `S${slow.sector} ${(slow.sectorMs / pbSec[slow.sector - 1]! * 100 - 100).toFixed(1)}% off PB` };
  const pb = bestLap(car.timing);
  const onPace = splits.length > 0 && pb !== null && splits.every((p) => p.sectorMs <= pbSec[p.sector - 1]! * 1.003);
  if (practice && runLap >= LAP_CLASS.longRunFromLap && pb && f && f.flying && f.lapMs > pb.lapMs * (1 + LAP_CLASS.longRunSlower) && !onPace) {
    return { cls: 'LONG_RUN', source: 'inferred', runLap, why: `run lap ${runLap}, last ${(f.lapMs / pb.lapMs * 100 - 100).toFixed(1)}% off PB` };
  }
  if (runLap === 1) return { cls: 'PUSH_LAP', source: 'inferred', runLap, why: 'first flying lap of the run' };
  if (onPace) return { cls: 'PUSH_LAP', source: 'inferred', runLap, why: 'sectors on PB pace' };
  return { cls: 'FLYING_LAP', source: 'udp', runLap, why: 'driverStatus 1' };
}
