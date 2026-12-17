/**
 * Mock Telemetry: 퀄리파잉 세션 (하단 랩 타이머 검증용).
 *
 * 시나리오
 *  - 22대, 트랙 4000m, sessionType 5 (Q1)
 *  - 차량마다 STAGGER초 간격으로 차고를 나와 아웃 랩 → 플라잉 랩 → 인 랩 → 차고
 *  - 플라잉 랩은 섹터별로 차량 속도 + 난수, 섹터 경계 35% / 70%
 *  - 인덱스 8 차량은 플라잉 랩 중 트랙 리밋으로 랩 무효
 *  - 랩을 마치면 그 차량의 Session History를 바로 보낸다 (그 외에는 차량을 돌아가며 보냄)
 */
import { CAR_COUNT, MAX_CARS } from '../parser/constants.ts';
import type { LapData } from '../parser/types.ts';
import { DriverStatus } from '../state/lapTiming.ts';
import {
  encodeCarStatus,
  encodeCarTelemetry,
  encodeMotion,
  encodeCarTelemetry2,
  type CarTelemetryInput,
  encodeLapData,
  encodeParticipants,
  encodeSession,
  encodeSessionHistory,
  type LapHistoryInput,
} from './encode.ts';

import { MOCK_GRID, mockTrackPoint, rng, type MockPacket } from './scenario.ts';

export interface MockQualiOptions {
  /** 세션 종류 (기본 5 = Q1, 연습은 2 = FP2) */
  sessionType?: number;
  seed?: number;
  tickMs?: number;
  trackLength?: number;
  /** 기준 플라잉 랩 (초) */
  lapTime?: number;
  /** 차량 출발 간격 (초) */
  stagger?: number;
  invalidCar?: number;
  /** UDP 형식 (기본 2026). 2025면 F1 25 기본 게임: 22대, CarTelemetry2 없음, 직선에서 DRS */
  format?: number;
}

type Phase = 'garage' | 'out' | 'flying' | 'in' | 'done';

interface QCar {
  idx: number;
  pace: number;
  start: number; // 차고 출발 시각 (s)
  phase: Phase;
  lapNum: number;
  lapDist: number;
  lapStartT: number;
  sector: number;
  s1: number;
  s2: number;
  invalid: boolean;
  lastLapMs: number;
  laps: LapHistoryInput[];
  bestMs: number;
  /** 이번 랩 섹터별 속도 배율 */
  sectorPace: [number, number, number];
}

/**
 * 가짜 트랙 속도 프로필 (랩 비율 x → km/h). 직선 3개(최고 ~322km/h)와 코너들.
 * 실제 차량 진행 속도와는 따로 노는 표시용 값이다.
 */
function speedProfile(x: number): number {
  const straights = [[0.02, 0.2], [0.38, 0.55], [0.74, 0.92]] as const;
  let v = 95;
  for (const [a, b] of straights) {
    if (x >= a && x <= b) {
      const p = (x - a) / (b - a);
      // 가속은 길게, 감속(브레이킹)은 짧게
      const up = Math.min(1, p / 0.8);
      const down = p > 0.88 ? (1 - p) / 0.12 : 1;
      v = Math.max(v, 95 + 227 * Math.sqrt(up) * down);
    }
  }
  return v;
}

export function mockTelemetry(x: number, phaseFactor: number): CarTelemetryInput {
  const v = speedProfile(x) * phaseFactor;
  const dv = speedProfile((x + 0.004) % 1) - speedProfile(x);
  const brake = dv < -6 ? Math.min(1, -dv / 40) : 0;
  const throttle = brake > 0 ? 0 : dv > 0.5 ? 1 : 0.55;
  const gear = Math.max(1, Math.min(8, Math.ceil(v / 42)));
  return { speed: v, throttle, brake, gear, engineRPM: 9000 + (v % 42) * 60 };
}

export function* generateMockQualifying(opts: MockQualiOptions = {}): Generator<MockPacket> {
  const rand = rng(opts.seed ?? 11);
  const tick = opts.tickMs ?? 50;
  const L = opts.trackLength ?? 4000;
  const flyLap = opts.lapTime ?? 72;
  const stagger = opts.stagger ?? 9;
  const invalidCar = opts.invalidCar ?? 8;
  const uid = 0x0a11n;
  const s2Start = L * 0.35;
  const s3Start = L * 0.7;
  const format = opts.format ?? 2026;
  const is2025 = format === 2025;
  // 2025 형식: 22대, 팀 ID는 F1 25 기본 게임 번호(0–9; 2026 팩 476–486을 옮긴다)
  const grid = MOCK_GRID.slice(0, CAR_COUNT[format] ?? MOCK_GRID.length)
    .map((p) => (is2025 && p.teamId >= 476 ? { ...p, teamId: Math.min(p.teamId - 476, 9) } : p));
  const n = grid.length;

  const cars: QCar[] = grid.map((_, i) => ({
    idx: i,
    pace: 1 + (rand() - 0.5) * 0.02 - i * 0.0004,
    start: 5 + i * stagger,
    phase: 'garage',
    lapNum: 0,
    lapDist: 0,
    lapStartT: 0,
    sector: 0,
    s1: 0,
    s2: 0,
    invalid: false,
    lastLapMs: 0,
    laps: [],
    bestMs: Infinity,
    sectorPace: [1, 1, 1],
  }));

  const header = (t: number) => ({ sessionUID: uid, sessionTime: t / 1000, format });
  // 2025: DRS 구간 = 직선(풀 스로틀 200km/h 이상), 플라잉 랩에서만 연다
  const drsOpen = (c: QCar): boolean => {
    const tel = mockTelemetry((c.lapDist / L) % 1, 1);
    return c.phase === 'flying' && tel.throttle === 1 && tel.speed > 200;
  };
  const end = (5 + (n - 1) * stagger + flyLap * 3.3) * 1000;
  let lastSession = -1e9;
  let lastParticipants = -1e9;
  let lastStatus = -1e9;
  let historyCursor = 0;

  const speedFor = (c: QCar): number => {
    const base = L / flyLap;
    if (c.phase === 'out' || c.phase === 'in') return base * 0.72;
    return base * c.pace * c.sectorPace[c.sector]!;
  };

  for (let t = 0; t <= end; t += tick) {
    const ts = t / 1000;
    const finishedNow: QCar[] = [];

    for (const c of cars) {
      if (c.phase === 'garage' && ts >= c.start) {
        c.phase = 'out';
        c.lapNum = 1;
        c.lapDist = 0;
        c.lapStartT = ts;
        c.sector = 0;
      }
      if (c.phase === 'garage' || c.phase === 'done') continue;
      c.lapDist += speedFor(c) * (tick / 1000);
      const lapMs = Math.round((ts - c.lapStartT) * 1000);
      if (c.sector === 0 && c.lapDist >= s2Start) { c.sector = 1; c.s1 = lapMs; }
      if (c.sector === 1 && c.lapDist >= s3Start) { c.sector = 2; c.s2 = lapMs - c.s1; }
      if (c.phase === 'flying' && c.idx === invalidCar && c.lapDist > L * 0.5) c.invalid = true;
      if (c.lapDist >= L) {
        // 아웃 랩·인 랩은 기록용이 아니므로 무효로 둔다 (게임의 최고 랩 번호 계산과 맞춤)
        const valid = !c.invalid && c.phase === 'flying';
        c.laps.push({ lapMs, s1: c.s1, s2: c.s2, s3: lapMs - c.s1 - c.s2, valid });
        if (c.phase === 'flying' && valid) c.bestMs = Math.min(c.bestMs, lapMs);
        c.lastLapMs = lapMs;
        finishedNow.push(c);
        const next: Phase = c.phase === 'out' ? 'flying' : c.phase === 'flying' ? 'in' : 'done';
        c.phase = next;
        if (next === 'done') continue;
        c.lapNum += 1;
        c.lapDist -= L;
        c.lapStartT = ts;
        c.sector = 0;
        c.s1 = 0;
        c.s2 = 0;
        c.invalid = false;
        c.sectorPace = [1 + (rand() - 0.5) * 0.012, 1 + (rand() - 0.5) * 0.012, 1 + (rand() - 0.5) * 0.012];
      }
    }

    // 순위: 유효 플라잉 랩 기록 순, 기록 없는 차는 인덱스 순
    const order = [...cars].sort((a, b) => a.bestMs - b.bestMs || a.idx - b.idx);
    const posOf = new Map(order.map((c, i) => [c.idx, i + 1]));

    if (t - lastSession >= 500) {
      lastSession = t;
      yield {
        t,
        data: encodeSession({
          ...header(t), totalLaps: 0, trackLength: L, sessionType: opts.sessionType ?? 5, trackId: 31, safetyCarStatus: 0,
          marshalZones: [0, 0.12, 0.25, 0.38, 0.5, 0.63, 0.76, 0.88].map((zoneStart) => ({ zoneStart, zoneFlag: 0 })), sector2LapDistanceStart: s2Start, sector3LapDistanceStart: s3Start,
          sessionTimeLeft: Math.max(0, Math.round(18 * 60 - ts)),
          sessionDuration: 18 * 60,
        }),
      };
    }
    if (t - lastParticipants >= 5000) {
      lastParticipants = t;
      yield { t, data: encodeParticipants(grid, header(t)) };
    }
    if (t - lastStatus >= 500) {
      lastStatus = t;
      yield { t, data: encodeCarStatus(cars.map((c) => ({ visualTyreCompound: 16, actualTyreCompound: 16, ersStoreEnergy: 4e6 * (0.35 + 0.3 * Math.sin(ts / 9 + c.idx)), ersDeployMode: Math.floor(ts / 6 + c.idx) % 4,
        ersHarvestedThisLapMGUK: 2e6 * (0.5 + 0.45 * Math.sin(ts / 11 + c.idx)), ersDeployLimit: 4e6, ersDeployedThisLap: 4e6 * (0.5 + 0.45 * Math.sin(ts / 13 + c.idx * 2)),
        drsAllowed: is2025 && c.phase === 'flying' ? 1 : 0 })), header(t)) };
    }

    const lap: Partial<LapData>[] = cars.map((c) => {
      const status =
        c.phase === 'garage' || c.phase === 'done' ? DriverStatus.InGarage
        : c.phase === 'out' ? DriverStatus.OutLap
        : c.phase === 'in' ? DriverStatus.InLap
        : DriverStatus.FlyingLap;
      const running = c.phase !== 'garage' && c.phase !== 'done';
      return {
        carPosition: posOf.get(c.idx)!,
        currentLapNum: Math.max(1, c.lapNum),
        lastLapTimeInMS: c.lastLapMs,
        currentLapTimeInMS: running ? Math.round((ts - c.lapStartT) * 1000) : 0,
        sector1TimeInMS: c.sector >= 1 ? c.s1 : 0,
        sector2TimeInMS: c.sector >= 2 ? c.s2 : 0,
        sector: c.sector,
        lapDistance: c.lapDist,
        totalDistance: (c.lapNum - 1) * L + c.lapDist,
        currentLapInvalid: c.invalid ? 1 : 0,
        driverStatus: status,
        resultStatus: 2,
        gridPosition: c.idx + 1,
      };
    });
    yield { t, data: encodeLapData(lap, header(t)) };
    // 트랙맵·헤일로 코너용 월드 좌표 (차고 차는 0,0 = 지도에 안 그림)
    yield { t, data: encodeMotion(cars.map((c) => (c.phase === 'garage' || c.phase === 'done' ? { x: 0, z: 0 } : mockTrackPoint(((c.lapDist / L) % 1 + 1) % 1))), header(t)) };
    yield {
      t,
      data: encodeCarTelemetry(
        cars.map((c) => (c.phase === 'garage' || c.phase === 'done' ? { speed: 0, throttle: 0, brake: 0, gear: 0 }
          : { ...mockTelemetry((c.lapDist / L) % 1, c.phase === 'flying' ? 1 : 0.8), drs: is2025 && drsOpen(c) ? 1 : 0 })),
        header(t),
      ),
    };
    // 2026: 직선에서는 액티브 에어로 직선 모드, 플라잉 랩 첫 직선에서 오버테이크 사용 (2025 형식에는 이 패킷이 없다)
    if (!is2025) yield {
      t,
      data: encodeCarTelemetry2(
        cars.map((c) => {
          const x = (c.lapDist / L) % 1;
          const tel = mockTelemetry(x, 1);
          const straight = tel.throttle === 1 && tel.speed > 200;
          return { activeAeroMode: straight ? 1 : 0, overtakeAvailable: c.phase === 'flying' ? 1 : 0, overtakeActive: c.phase === 'flying' && x > 0.4 && x < 0.55 ? 1 : 0 };
        }),
        header(t),
      ),
    };

    const historyFor = (c: QCar) => {
      const bestBy = (key: 'lapMs' | 's1' | 's2' | 's3') => {
        let best = 0;
        c.laps.forEach((l, i) => { if (l.valid !== false && (best === 0 || l[key] < c.laps[best - 1]![key])) best = i + 1; });
        return best;
      };
      return encodeSessionHistory({
        ...header(t), carIdx: c.idx, stints: [{ endLap: 255, visual: 16 }], laps: c.laps,
        bestLapTimeLapNum: bestBy('lapMs'), bestSector1LapNum: bestBy('s1'), bestSector2LapNum: bestBy('s2'), bestSector3LapNum: bestBy('s3'),
      });
    };
    for (const c of finishedNow) yield { t, data: historyFor(c) };
    if (t % 200 === 0) {
      const c = cars[historyCursor % Math.min(n, MAX_CARS)]!;
      historyCursor++;
      yield { t, data: historyFor(c) };
    }
  }
}
