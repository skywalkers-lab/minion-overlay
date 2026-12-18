/**
 * 미니섹터 (사용자 2026-12-12: "각 섹터별로 구간을 나눠서 거기서 퍼플 옐로 그린을 따지는 거야").
 *
 * 섹터 1·2·3을 각각 같은 거리로 PER_SECTOR 칸씩 나누고, 차가 칸 경계를 지나는 시각을
 * LapData(lapDistance, currentLapTimeInMS) 두 샘플 사이에서 직선으로 끼워 넣어 구한다 (estimated: 패킷 간격만큼 오차).
 * 칸 시간 색: 세션 전체 최고보다 빠르면 퍼플, 자기 최고보다 빠르면 그린, 아니면 옐로.
 * 연습·퀄리는 플라잉 랩만 색을 매기고 최고 기록에 넣는다 (아웃랩·인랩은 회색). 레이스는 모든 랩.
 * 무효 랩은 색은 보여주되 최고 기록에는 넣지 않는다.
 */
import type { RaceState } from '../state/raceState.ts';
import { DriverStatus } from '../state/lapTiming.ts';
import { isTimedSession } from './lapTimer.ts';

export const MINI_SECTORS = { perSector: 6 } // 그림 2 점선: 섹터마다 6칸 (사용자 2026-12-12) as const;
export type MiniColor = 'p' | 'g' | 'y' | null;

interface CarMini {
  lapNum: number;
  /** 지난 샘플 */
  lastD: number;
  lastT: number;
  /** 다음에 지날 경계 번호 (1..N), 직전 경계를 지난 랩 시간 */
  next: number;
  prevCrossT: number;
  colors: MiniColor[];
  best: number[];
  counts: boolean;
}

export class MiniSectorTracker {
  private cars = new Map<number, CarMini>();
  private overall: number[] = [];
  private sessionUID: bigint | null = null;

  /** 칸 경계 거리 (0, …, trackLength). 길이를 모르면 null */
  bounds(state: RaceState): number[] | null {
    const s = state.session; if (!s || !(s.trackLength > 0)) return null;
    const L = s.trackLength;
    const b = [0, s.sector2LapDistanceStart > 0 ? s.sector2LapDistanceStart : L / 3, s.sector3LapDistanceStart > 0 ? s.sector3LapDistanceStart : (2 * L) / 3, L];
    const out: number[] = [];
    for (let k = 0; k < 3; k++) for (let i = 0; i < MINI_SECTORS.perSector; i++) out.push(b[k]! + ((b[k + 1]! - b[k]!) * i) / MINI_SECTORS.perSector);
    out.push(L);
    return out;
  }

  update(state: RaceState): void {
    if (state.sessionUID !== this.sessionUID) { this.sessionUID = state.sessionUID; this.cars.clear(); this.overall = []; }
    const B = this.bounds(state); if (!B) return;
    const n = B.length - 1;
    const race = !isTimedSession(state.session?.sessionType);
    for (const car of state.cars) {
      const lap = car.lap; if (!lap || !car.participant) continue;
      let m = this.cars.get(car.index);
      const d = lap.lapDistance, t = lap.currentLapTimeInMS;
      if (!m) { m = { lapNum: lap.currentLapNum, lastD: d, lastT: t, next: 1, prevCrossT: 0, colors: new Array(n).fill(null), best: new Array(n).fill(Infinity), counts: false }; this.cars.set(car.index, m); }
      if (lap.currentLapNum !== m.lapNum) {
        // 새 랩: 마지막 칸(결승선까지)은 지난 랩 시간으로 마무리
        if (lap.currentLapNum === m.lapNum + 1 && m.next === n && m.counts && car.timing.lastFinished?.lapNum === m.lapNum) {
          this.cross(m, n - 1, car.timing.lastFinished.lapMs, car.timing.lastFinished.valid);
        }
        m.lapNum = lap.currentLapNum; m.next = 1; m.prevCrossT = 0; m.colors = new Array(n).fill(null);
        m.lastD = d; m.lastT = t;
      }
      m.counts = race || lap.driverStatus === DriverStatus.FlyingLap;
      if (d < m.lastD - 50 || t < m.lastT) { // 플래시백·되감기: 지금 위치부터 다시
        m.next = Math.max(1, B.findIndex((x) => x > d)); m.prevCrossT = t; m.colors.fill(null, m.next - 1);
      } else if (d >= 0) {
        while (m.next < n && d >= B[m.next]!) {
          const x = B[m.next]!;
          const ct = d > m.lastD ? m.lastT + ((x - m.lastD) / (d - m.lastD)) * (t - m.lastT) : t;
          if (m.counts && m.prevCrossT >= 0) this.cross(m, m.next - 1, ct, lap.currentLapInvalid === 0);
          m.prevCrossT = ct; m.next++;
        }
      }
      m.lastD = d; m.lastT = t;
    }
  }

  private cross(m: CarMini, k: number, crossT: number, valid: boolean): void {
    const ms = crossT - m.prevCrossT;
    if (!(ms > 0)) return;
    const ov = this.overall[k] ?? Infinity;
    m.colors[k] = ms < ov ? 'p' : ms < m.best[k]! ? 'g' : 'y';
    if (valid) { if (ms < m.best[k]!) m.best[k] = ms; if (ms < ov) this.overall[k] = ms; }
    else if (m.colors[k] !== 'y') m.colors[k] = 'y';
  }

  /** 이번 랩 칸 색 (차 번호). 모르면 null */
  colors(carIndex: number): MiniColor[] | null {
    const m = this.cars.get(carIndex);
    return m ? [...m.colors] : null;
  }
}
