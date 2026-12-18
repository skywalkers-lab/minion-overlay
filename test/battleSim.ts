/**
 * 배틀 그래픽 시뮬레이터 (베타 피드백 2026-12-16 UX-001 / BUG-001).
 * UDP 패킷 없이 RaceState를 직접 만들어 간격·관전 대상을 대본대로 움직인다.
 * 테스트(test/battleExposure.test.ts)와 전후 측정 스크립트(scripts/battle-metrics.ts)가 같이 쓴다.
 */
import { createRaceState, type RaceState } from '../src/state/raceState.ts';

export const SIM_NAMES = ['VERSTAPPEN', 'RUSSELL', 'NORRIS', 'HADJAR', 'LINDBLAD', 'ANTONELLI', 'LAWSON', 'GASLY', 'LECLERC', 'HAMILTON',
  'PIASTRI', 'ALONSO', 'STROLL', 'SAINZ', 'ALBON', 'OCON', 'BEARMAN', 'HULKENBERG', 'BORTOLETO', 'COLAPINTO', 'PEREZ', 'BOTTAS'];
const TEAMS = [478, 476, 484, 478, 482, 476, 482, 481, 475, 475, 484, 477, 477, 483, 483, 479, 479, 485, 485, 481, 486, 486];

/** 간격 대본: (뒤차 순위 index, 시각 초) → 앞차와 간격(초). null이면 기본 2.5초 */
export type GapScript = (behindIdx: number, t: number) => number | null;

export interface SimOptions {
  cars?: number;
  totalLaps?: number;
  lapSec?: number;
  gaps: GapScript;
  /** 시각 → 순위 순서(차 index 배열). 없으면 0..n-1 고정 */
  order?: (t: number) => number[];
  /** 시각 → 관전 대상 차 index */
  spectate?: (t: number) => number | null;
}

/** 대본의 t초 시점 상태를 만든다 (같은 state 객체를 계속 고쳐 쓴다) */
export function simState(state: RaceState | null, o: SimOptions, t: number): RaceState {
  const n = o.cars ?? 22;
  const s = state ?? createRaceState();
  s.sessionUID = 1n;
  s.sessionTime = t;
  const lapSec = o.lapSec ?? 90;
  const lap = Math.min(o.totalLaps ?? 50, 2 + Math.floor(t / lapSec));
  const spec = o.spectate?.(t) ?? null;
  s.session = { sessionType: 15, safetyCarStatus: 0, totalLaps: o.totalLaps ?? 50, isSpectating: spec !== null ? 1 : 0, spectatorCarIndex: spec ?? 255, trackLength: 5000, trackId: 31, marshalZones: [], numMarshalZones: 0, weather: 0, sessionTimeLeft: 3000, sessionDuration: 7200, pitSpeedLimit: 80, weatherForecastSamples: [] } as unknown as RaceState['session'];
  s.playerCarIndex = 255;
  const order = o.order?.(t) ?? Array.from({ length: n }, (_, i) => i);
  order.forEach((ci, pos) => {
    const car = s.cars[ci]!;
    car.participant ??= { name: SIM_NAMES[ci % SIM_NAMES.length]!, teamId: TEAMS[ci % TEAMS.length]!, raceNumber: ci + 1 } as unknown as NonNullable<typeof car.participant>;
    const gap = pos === 0 ? 0 : o.gaps(pos, t) ?? 2.5;
    car.lap = {
      carPosition: pos + 1, gridPosition: pos + 1, resultStatus: 2, currentLapNum: lap, pitStatus: 0, driverStatus: 4,
      deltaToCarInFrontInMS: Math.round(gap * 1000), deltaToRaceLeaderInMS: 0, lapDistance: ((t % lapSec) / lapSec) * 5000,
      currentLapInvalid: 0, numPitStops: 0, penalties: 0, sector: 0,
    } as unknown as NonNullable<typeof car.lap>;
    car.status = { ersStoreEnergy: 2_000_000 + ((ci * 377_000 + Math.round(t * 10_000)) % 2_000_000), visualTyreCompound: 16, actualTyreCompound: 16, tyresAgeLaps: lap } as unknown as NonNullable<typeof car.status>;
  });
  return s;
}

/** 0.1초 간격으로 대본을 돌린다 */
export function* runSim(o: SimOptions, seconds: number, step = 0.1): Generator<{ t: number; state: RaceState }> {
  let s: RaceState | null = null;
  for (let i = 0; i * step <= seconds; i++) {
    const t = Math.round(i * step * 1000) / 1000;
    s = simState(s, o, t);
    yield { t, state: s };
  }
}
