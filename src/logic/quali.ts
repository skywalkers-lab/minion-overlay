/**
 * 퀄리파잉 공통 규칙: 세션 단계, 탈락 구역, 세션 시계, 최고 랩 순위.
 */
import type { RaceState } from '../state/raceState.ts';
import { bestLap, type LapRecord } from '../state/lapTiming.ts';

/** 탈락이 있는 단계: Q1/SQ1 = 1, Q2/SQ2 = 2, Q3/SQ3 = 3. 그 외(연습, 단판 퀄리 등) null */
export function qualiStage(sessionType: number | undefined): 1 | 2 | 3 | null {
  switch (sessionType) {
    case 5: case 10: return 1;
    case 6: case 11: return 2;
    case 7: case 12: return 3;
    default: return null;
  }
}

/** 폴 포지션이 정해지는 마지막 단계 (Q3, 원샷·스프린트 슛아웃 마지막). */
export function isPoleStage(sessionType: number | undefined): boolean {
  return qualiStage(sessionType) === 3 || sessionType === 8 || sessionType === 9 || sessionType === 13 || sessionType === 14;
}

/**
 * 다음 단계로 올라가는 마지막 순위 (이 순위 다음부터 탈락 구역). 계산 값.
 * Q2 진출은 10대 고정이고, 나머지를 Q1·Q2에서 반씩 탈락시킨다 (22대 → 16, 10 / 20대 → 15, 10).
 */
export function eliminationCutoff(stage: 1 | 2 | 3 | null, carCount: number): number | null {
  if (stage === null || stage === 3 || carCount <= 10) return null;
  const perStage = Math.floor((carCount - 10) / 2);
  return stage === 1 ? carCount - perStage : 10;
}

const SESSION_LABELS: Record<number, string> = {
  1: 'P1', 2: 'P2', 3: 'P3', 4: 'PRACTICE', 5: 'Q1', 6: 'Q2', 7: 'Q3', 8: 'QUALI', 9: 'QUALI',
  10: 'SQ1', 11: 'SQ2', 12: 'SQ3', 13: 'SQ', 14: 'SQ', 18: 'TIME TRIAL',
};

export function sessionLabel(sessionType: number): string | null {
  return SESSION_LABELS[sessionType] ?? null;
}

/** 남은 시간 14:19 / 1:02:03 (Session 패킷의 sessionTimeLeft, 초) */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export interface RankedLap {
  carIndex: number;
  lap: LapRecord;
}

/** 각 차의 최고 랩(게임 기준)으로 줄 세운 목록 (계산 값) */
export function bestLapRanking(state: RaceState): RankedLap[] {
  const out: RankedLap[] = [];
  for (const car of state.cars) {
    if (!car.participant || !car.timing) continue;
    const b = bestLap(car.timing);
    if (b) out.push({ carIndex: car.index, lap: b });
  }
  return out.sort((a, b) => a.lap.lapMs - b.lap.lapMs);
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}TH`;
  return `${n}${({ 1: 'ST', 2: 'ND', 3: 'RD' } as Record<number, string>)[n % 10] ?? 'TH'}`;
}
