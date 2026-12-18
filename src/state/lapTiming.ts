/**
 * 랩·섹터 타이밍 상태. 하단 랩 타이머(퀄리파잉) 그래픽의 재료.
 *
 * - history: Session History 패킷의 랩 기록 (received). 섹터 색 판정과 비교 기준(P1 랩)에 쓴다.
 * - live: LapData가 바뀌는 순간을 잡아 만든 "이번 랩" 진행 기록. 섹터 통과, 랩 완료 시각(sessionTime).
 *   LapData 값 자체는 received이고, 통과 "시각"은 패킷을 받은 시각이므로 최대 1패킷 간격 늦을 수 있다.
 */
import type { LapData, SessionHistoryPacket } from '../parser/types.ts';

export const DriverStatus = { InGarage: 0, FlyingLap: 1, InLap: 2, OutLap: 3, OnTrack: 4 } as const;

export interface LapRecord {
  lapNum: number;
  lapMs: number;
  s1: number;
  s2: number;
  s3: number;
  valid: boolean;
}

export interface SectorSplit {
  /** 통과한 섹터 번호 (1 또는 2) */
  sector: 1 | 2;
  /** 랩 시작부터 이 섹터 끝까지 누적 시간 */
  cumulativeMs: number;
  /** 이 섹터 단독 시간 */
  sectorMs: number;
  sessionTime: number;
}

export interface FinishedLap {
  lapNum: number;
  lapMs: number;
  s1: number;
  s2: number;
  s3: number;
  valid: boolean;
  /** 이 랩을 플라잉 랩(driverStatus=1)으로 달렸는지 */
  flying: boolean;
  sessionTime: number;
}

export interface CarTiming {
  history: LapRecord[];
  /** 게임이 알려 준 최고 랩·섹터의 랩 번호 (Session History, received). 0이면 없음 */
  bestLapNum: number;
  bestSectorLapNums: [number, number, number];
  /** 지금 달리는 랩 번호와 그 랩의 섹터 통과 기록 */
  currentLapNum: number;
  splits: SectorSplit[];
  /** 플라잉 랩을 시작한(그렇게 처음 관측한) 시각 */
  flyingSince: number | null;
  lastFinished: FinishedLap | null;
}

export function emptyTiming(): CarTiming {
  return { history: [], bestLapNum: 0, bestSectorLapNums: [0, 0, 0], currentLapNum: 0, splits: [], flyingSince: null, lastFinished: null };
}

/** LapData 한 대분이 들어올 때, 이전 값과 비교해 섹터 통과·랩 완료를 기록한다 */
export function updateTimingFromLap(t: CarTiming, prev: LapData | null, next: LapData, sessionTime: number): void {
  if (prev && next.currentLapNum > prev.currentLapNum && prev.currentLapNum > 0) {
    const s1 = prev.sector1TimeInMS;
    const s2 = prev.sector2TimeInMS;
    const lapMs = next.lastLapTimeInMS;
    t.lastFinished = {
      lapNum: prev.currentLapNum,
      lapMs,
      s1,
      s2,
      s3: s1 > 0 && s2 > 0 && lapMs > 0 ? lapMs - s1 - s2 : 0,
      valid: prev.currentLapInvalid === 0,
      flying: prev.driverStatus === DriverStatus.FlyingLap,
      sessionTime,
    };
    t.splits = [];
  }
  if (next.currentLapNum !== t.currentLapNum) {
    t.currentLapNum = next.currentLapNum;
    t.splits = [];
  }
  // 랩 번호가 그대로인데 랩 시계가 0 근처로 돌아갔으면(피트 출발·플래시백 등) 앞 랩 섹터가 남지 않게 비운다.
  // (2026-12-13 게임 퀄리: 플라잉 랩 39초에 이미 S1·S2가 칠해져 있었음)
  if (prev && next.currentLapNum === prev.currentLapNum && next.currentLapTimeInMS + 1000 < prev.currentLapTimeInMS) t.splits = [];
  if (prev && next.currentLapNum === prev.currentLapNum && next.sector > prev.sector) {
    if (prev.sector === 0 && next.sector >= 1 && next.sector1TimeInMS > 0) {
      t.splits.push({ sector: 1, cumulativeMs: next.sector1TimeInMS, sectorMs: next.sector1TimeInMS, sessionTime });
    }
    if (prev.sector <= 1 && next.sector === 2 && next.sector2TimeInMS > 0) {
      const s1 = next.sector1TimeInMS;
      t.splits.push({ sector: 2, cumulativeMs: s1 + next.sector2TimeInMS, sectorMs: next.sector2TimeInMS, sessionTime });
    }
  }
  const flying = next.driverStatus === DriverStatus.FlyingLap;
  if (flying && t.flyingSince === null) t.flyingSince = sessionTime;
  if (!flying) t.flyingSince = null;
}

export function updateTimingFromHistory(t: CarTiming, h: SessionHistoryPacket): void {
  t.history = h.lapHistoryData.map((l, i) => ({
    lapNum: i + 1,
    lapMs: l.lapTimeInMS,
    s1: l.sector1TimeInMS,
    s2: l.sector2TimeInMS,
    s3: l.sector3TimeInMS,
    valid: (l.lapValidBitFlags & 0x01) !== 0,
  }));
  t.bestLapNum = h.bestLapTimeLapNum;
  t.bestSectorLapNums = [h.bestSector1LapNum, h.bestSector2LapNum, h.bestSector3LapNum];
}

/**
 * 개인 최고 랩. 게임이 정한 bestLapTimeLapNum을 그대로 쓴다 (아웃 랩·인 랩을 우리가 구분할 필요 없음).
 */
export function bestLap(t: CarTiming): LapRecord | null {
  const l = t.bestLapNum > 0 ? t.history[t.bestLapNum - 1] : undefined;
  return l && l.lapMs > 0 ? l : null;
}

/** 섹터별 개인 최고 (게임의 bestSectorNLapNum 기준). 없으면 Infinity */
export function bestSectors(t: CarTiming): [number, number, number] {
  const keys = ['s1', 's2', 's3'] as const;
  return keys.map((k, i) => {
    const n = t.bestSectorLapNums[i]!;
    const v = n > 0 ? t.history[n - 1]?.[k] ?? 0 : 0;
    return v > 0 ? v : Infinity;
  }) as [number, number, number];
}
