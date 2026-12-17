/**
 * Mock Telemetry: 게임 없이 레이스 한 판을 흉내 낸 UDP 패킷 스트림을 만든다.
 * 같은 seed면 항상 같은 패킷이 나온다 (재현 가능한 입력).
 *
 * 시나리오 (기본값)
 *  - 22대, 트랙 5000m, 총 12랩
 *  - 포메이션 랩 (safetyCarStatus = 3) → 출발
 *  - 4랩에 세이프티카 출동, 5랩에 복귀 예고(ENDING), 6랩에 해제
 *  - 3대가 5~7랩 사이 피트 스톱 (Medium → Hard)
 *  - 인덱스 21 차량이 8랩에 리타이어
 *  - 9랩에 섹터 2 옐로 플래그 15초
 *  - 7랩: HAMILTON 5초 타임 페널티(트랙 이탈 이득), RUSSELL이 빨라져 선두 VERSTAPPEN을 쫓다가 추월 (배틀·새 선두)
 */
import { ResultStatus, SafetyCarStatus, ZoneFlag } from '../parser/constants.ts';
import type { EventDetails, LapData } from '../parser/types.ts';
import {
  encodeCarStatus,
  encodeCarTelemetry2,
  encodeMotion,
  encodeEvent,
  encodeLapData,
  encodeParticipants,
  encodeSession,
  encodeSessionHistory,
  type ParticipantInput,
} from './encode.ts';

/** 목업 피트 정차 구간 (레인 진입 후 초) */
const PIT_BOX_FROM = 9.5;
const PIT_BOX_TO = 12.0;

export const MOCK_GRID: ParticipantInput[] = [
  { name: 'VERSTAPPEN', teamId: 478, raceNumber: 3 },
  { name: 'RUSSELL', teamId: 476, raceNumber: 63 },
  { name: 'NORRIS', teamId: 484, raceNumber: 1 },
  { name: 'HADJAR', teamId: 478, raceNumber: 6 },
  { name: 'LINDBLAD', teamId: 482, raceNumber: 41 },
  { name: 'ANTONELLI', teamId: 476, raceNumber: 12 },
  { name: 'LAWSON', teamId: 482, raceNumber: 30 },
  { name: 'GASLY', teamId: 481, raceNumber: 10 },
  { name: 'COLAPINTO', teamId: 481, raceNumber: 43 },
  { name: 'LECLERC', teamId: 477, raceNumber: 16 },
  { name: 'HAMILTON', teamId: 477, raceNumber: 44 },
  { name: 'HULKENBERG', teamId: 485, raceNumber: 27 },
  { name: 'BORTOLETO', teamId: 485, raceNumber: 5 },
  { name: 'ALBON', teamId: 479, raceNumber: 23 },
  { name: 'CAMARA', teamId: 483, raceNumber: 51 },
  { name: 'PEREZ', teamId: 486, raceNumber: 11 },
  { name: 'PIASTRI', teamId: 484, raceNumber: 81 },
  { name: 'ALONSO', teamId: 480, raceNumber: 14 },
  { name: 'BOTTAS', teamId: 486, raceNumber: 77 },
  { name: 'SAINZ', teamId: 479, raceNumber: 55 },
  { name: 'STROLL', teamId: 480, raceNumber: 18 },
  { name: 'BEARMAN', teamId: 483, raceNumber: 87 },
];

export interface MockOptions {
  totalLaps?: number;
  trackLength?: number;
  /** 기준 랩타임 (초) */
  lapTime?: number;
  seed?: number;
  /** 패킷 간격 (시뮬레이션 시간, ms) */
  tickMs?: number;
  formationSeconds?: number;
}

export interface MockPacket {
  /** 시뮬레이션 시작 후 경과 ms */
  t: number;
  data: Buffer;
}

/** 결정적 난수 (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimCar {
  idx: number;
  pace: number; // 1.0 = 기준. 클수록 빠름
  dist: number; // totalDistance
  grid: number;
  visual: number;
  stints: { endLap: number; visual: number }[];
  tyreAge: number;
  pitStops: number;
  pitLap: number | null;
  pitRemaining: number; // 남은 피트 시간 (초)
  pitElapsed: number;
  retired: boolean;
  lastLapMs: number;
  lapStartT: number;
  laps: number[];
  /** 이번 랩 섹터 기록 (LAST LAP 비교 카드용, 0 = 아직) */
  secLap?: number; s1?: number; s2?: number;
}

const SOFT = 16;
const MEDIUM = 17;
const HARD = 18;

/**
 * 목업 트랙 모양: 진행률 0–1 → 월드 x·z (미터). 2026-12-16부터 실제 서킷처럼 직선·헤어핀·시케인·고속 코너가 있는
 * 가상의 레이아웃 (어느 실제 서킷도 본뜨지 않음). 제어점을 닫힌 Catmull-Rom으로 잇고, 둘레를 5000m로 맞춘 뒤 호 길이로 다시 나눈다.
 */
const MOCK_CTRL: [number, number][] = [
  [-600, 0], [-100, 0], [400, 0], [560, 20], [640, 110], [600, 220], [470, 270], [400, 340], [440, 430],
  [600, 480], [800, 500], [900, 600], [860, 720], [720, 760], [400, 700], [100, 720], [-40, 800], [-150, 770],
  [-130, 650], [-260, 560], [-500, 600], [-690, 520], [-760, 380], [-700, 250], [-770, 130], [-720, 30],
];
let mockTable: { x: number; z: number }[] | null = null;
function mockTrackTable(): { x: number; z: number }[] {
  if (mockTable) return mockTable;
  const P = MOCK_CTRL, n = P.length, dense: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n]!, p1 = P[i]!, p2 = P[(i + 1) % n]!, p3 = P[(i + 2) % n]!;
    for (let k = 0; k < 60; k++) {
      const t = k / 60, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push({ x: f(p0[0], p1[0], p2[0], p3[0]), z: f(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) cum.push(cum[i - 1]! + Math.hypot(dense[i % dense.length]!.x - dense[i - 1]!.x, dense[i % dense.length]!.z - dense[i - 1]!.z));
  const total = cum[dense.length]!, k = 5000 / total, N = 2000, out: { x: number; z: number }[] = [];
  let j = 0;
  for (let i = 0; i < N; i++) {
    const want = (i / N) * total;
    while (cum[j + 1]! < want) j++;
    const a = dense[j]!, b = dense[(j + 1) % dense.length]!, t = (want - cum[j]!) / ((cum[j + 1]! - cum[j]!) || 1);
    out.push({ x: (a.x + (b.x - a.x) * t) * k, z: (a.z + (b.z - a.z) * t) * k });
  }
  return (mockTable = out);
}
export function mockTrackPoint(f: number): { x: number; z: number } {
  const T = mockTrackTable(), N = T.length;
  const u = (((f % 1) + 1) % 1) * N, i = Math.floor(u), t = u - i;
  const a = T[i % N]!, b = T[(i + 1) % N]!;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

export function* generateMockRace(opts: MockOptions = {}): Generator<MockPacket> {
  const totalLaps = opts.totalLaps ?? 12;
  const trackLength = opts.trackLength ?? 5000;
  const lapTime = opts.lapTime ?? 90;
  const tick = opts.tickMs ?? 100;
  const formation = opts.formationSeconds ?? 20;
  const rand = rng(opts.seed ?? 7);
  const uid = 0xf125n;
  const baseSpeed = trackLength / lapTime; // m/s
  const n = MOCK_GRID.length;

  const cars: SimCar[] = MOCK_GRID.map((_, i) => {
    const visual = i === 5 || i === 6 || i === n - 1 ? MEDIUM : SOFT;
    return {
      idx: i,
      pace: 1.004 - i * 0.0006 + (rand() - 0.5) * 0.002,
      dist: -(i * 8 + 10), // 그리드 위치 (출발선 뒤)
      grid: i + 1,
      visual,
      stints: [{ endLap: 255, visual }],
      tyreAge: 0,
      pitStops: 0,
      pitLap: i === 2 ? 5 : i === 6 ? 6 : i === 10 ? 7 : null,
      pitRemaining: 0,
      pitElapsed: 0,
      retired: false,
      lastLapMs: 0,
      lapStartT: 0,
      laps: [],
    };
  });
  const retireIdx = n - 1;
  const retireLap = 8;

  let t = 0; // ms
  let scStatus: number = SafetyCarStatus.FormationLap;
  let scPhase: 'none' | 'deployed' | 'returning' = 'none';
  let yellowUntil = -1;
  let raceStarted = false;
  let finished = false;
  let lastSession = -Infinity;
  let lastParticipants = -Infinity;
  let historyCursor = 0;
  const trapBest = new Map<number, number>();
  const trapTop = { idx: 255, speed: 0 };
  const events: EventDetails[] = [];
  const penaltyIdx = 10; // HAMILTON
  let ftlpLap = 0;
  let penaltyGiven = false;

  const header = () => ({ sessionUID: uid, sessionTime: t / 1000, frameIdentifier: Math.floor(t / tick) });
  const lapOf = (c: SimCar) => Math.max(1, Math.floor(c.dist / trackLength) + 1);

  while (!finished) {
    const dt = tick / 1000;
    const leaderLap = Math.max(...cars.filter((c) => !c.retired).map(lapOf));

    // --- 레이스 진행 이벤트 ---
    if (!raceStarted && t >= formation * 1000) {
      raceStarted = true;
      scStatus = SafetyCarStatus.None;
      for (let l = 1; l <= 5; l++) events.push({ code: 'STLG', numLights: l });
      events.push({ code: 'LGOT' });
      cars.forEach((c) => (c.lapStartT = t));
    }
    if (raceStarted && scPhase === 'none' && scStatus === SafetyCarStatus.None && leaderLap === 4) {
      scStatus = SafetyCarStatus.Full;
      scPhase = 'deployed';
      events.push({ code: 'SCAR', safetyCarType: 1, eventType: 0 });
    }
    if (scPhase === 'deployed' && leaderLap === 5) {
      scPhase = 'returning';
      events.push({ code: 'SCAR', safetyCarType: 1, eventType: 1 });
    }
    if (scPhase === 'returning' && leaderLap === 6) {
      scPhase = 'none';
      scStatus = SafetyCarStatus.None;
      events.push({ code: 'SCAR', safetyCarType: 1, eventType: 2 });
    }
    if (leaderLap === 9 && yellowUntil < 0) yellowUntil = t + 15_000;
    // 최고 랩 배너용: 3랩과 8랩에 FTLP
    if ((leaderLap === 3 || leaderLap === 8) && ftlpLap !== leaderLap) {
      ftlpLap = leaderLap;
      events.push({ code: 'FTLP', vehicleIdx: leaderLap === 3 ? 2 : 1, lapTime: leaderLap === 3 ? 91.734 : 91.402 });
    }
    if (leaderLap === 7 && !penaltyGiven) {
      penaltyGiven = true;
      events.push({ code: 'PENA', penaltyType: 4, infringementType: 7, vehicleIdx: penaltyIdx, otherVehicleIdx: 255, time: 5, lapNum: 7, placesGained: 0 });
      cars[1]!.pace += 0.006; // RUSSELL 추격
    }

    // --- 차량 이동 ---
    const order = [...cars].filter((c) => !c.retired).sort((a, b) => b.dist - a.dist);
    for (const c of cars) {
      if (c.retired) continue;
      if (!raceStarted) {
        // 포메이션 랩: 그리드 간격을 유지하며 천천히 한 바퀴. 거리는 음수 구간에서 진행한다고 가정
        continue;
      }
      if (!c.retired && c.idx === retireIdx && lapOf(c) >= retireLap) {
        c.retired = true;
        events.push({ code: 'RTMT', vehicleIdx: c.idx, reason: 8 });
        continue;
      }
      let speed = baseSpeed * c.pace * (1 + (rand() - 0.5) * 0.01);
      if (scStatus === SafetyCarStatus.Full) {
        // 세이프티카: 앞차 뒤 40m까지 따라붙는다
        const pos = order.indexOf(c);
        const ahead = pos > 0 ? order[pos - 1] : undefined;
        speed = baseSpeed * 0.6;
        if (ahead && ahead.dist - c.dist > 40) speed = baseSpeed * 0.75;
      }
      if (c.pitRemaining > 0) {
        // 피트 레인 제한 속도 (m/s), 9.5–12.0초 구간은 박스에 정차
        speed = c.pitElapsed >= PIT_BOX_FROM && c.pitElapsed < PIT_BOX_TO ? 0 : 22;
        c.pitRemaining -= dt;
        c.pitElapsed += dt;
        if (c.pitRemaining <= 0) {
          c.pitStops += 1;
          c.stints[c.stints.length - 1]!.endLap = lapOf(c);
          c.visual = HARD;
          c.stints.push({ endLap: 255, visual: HARD });
          c.tyreAge = 0;
        }
      } else if (c.pitLap !== null && lapOf(c) === c.pitLap && c.pitStops === 0) {
        c.pitRemaining = 22;
        c.pitElapsed = 0;
        c.pitLap = null;
      }
      const before = lapOf(c);
      const fracBefore = (((c.dist % trackLength) + trackLength) % trackLength) / trackLength;
      c.dist += speed * dt;
      const fracAfter = (((c.dist % trackLength) + trackLength) % trackLength) / trackLength;
      // 스피드 트랩 (트랙 62% 지점, 긴 직선 끝)
      if (fracBefore < 0.62 && fracAfter >= 0.62 && c.pitRemaining <= 0) {
        const v = Math.round((338 + c.pace * 12 - 12 + (rand() - 0.5) * 6) * 10) / 10;
        const best = trapBest.get(c.idx) ?? 0;
        const overall = v > trapTop.speed;
        if (overall) { trapTop.speed = v; trapTop.idx = c.idx; }
        if (v > best) trapBest.set(c.idx, v);
        events.push({ code: 'SPTP', vehicleIdx: c.idx, speed: v, isOverallFastestInSession: overall ? 1 : 0, isDriverFastestInSession: v > best ? 1 : 0,
          fastestVehicleIdxInSession: trapTop.idx, fastestSpeedInSession: trapTop.speed });
      }
      if (lapOf(c) > before) {
        c.lastLapMs = t - c.lapStartT;
        c.laps.push(c.lastLapMs);
        c.lapStartT = t;
        c.tyreAge += 1;
      }
    }

    // --- 패킷 만들기 ---
    const running = cars.filter((c) => !c.retired).sort((a, b) => b.dist - a.dist);
    const leader = running[0]!;
    const posOf = new Map<number, number>();
    running.forEach((c, i) => posOf.set(c.idx, i + 1));
    let next = running.length + 1;
    cars.filter((c) => c.retired).forEach((c) => posOf.set(c.idx, next++));

    if (raceStarted && lapOf(leader) > totalLaps) {
      events.push({ code: 'CHQF' }, { code: 'RCWN', vehicleIdx: leader.idx });
      finished = true;
    }

    for (const e of events.splice(0)) yield { t, data: encodeEvent(e, header()) };

    if (t - lastSession >= 500) {
      lastSession = t;
      const zones = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((zoneStart) => ({
        zoneStart,
        zoneFlag: t < yellowUntil && zoneStart === 0.45 ? ZoneFlag.Yellow : ZoneFlag.Green,
      }));
      yield {
        t,
        data: encodeSession({
          ...header(),
          totalLaps,
          trackLength,
          sessionType: 15,
          trackId: 31,
          pitStopWindowIdealLap: Math.max(2, Math.round(totalLaps * 0.4)),
          pitStopWindowLatestLap: Math.max(2, Math.round(totalLaps * 0.4)) + 3,
          safetyCarStatus: scStatus,
          marshalZones: zones,
          sector2LapDistanceStart: trackLength * 0.35,
          sector3LapDistanceStart: trackLength * 0.7,
        }),
      };
    }
    if (t - lastParticipants >= 5000) {
      lastParticipants = t;
      yield { t, data: encodeParticipants(MOCK_GRID, header()) };
    }

    const lap: Partial<LapData>[] = cars.map((c) => {
      const pos = posOf.get(c.idx)!;
      const ahead = pos > 1 ? running[pos - 2] : undefined;
      const toMs = (m: number) => Math.max(0, Math.round((m / (baseSpeed * 0.98)) * 1000));
      // 섹터 기록: 이번 랩에서 섹터 2·3 시작 거리를 지난 순간의 랩 시간
      const ld = ((c.dist % trackLength) + trackLength) % trackLength, cur = raceStarted ? t - c.lapStartT : 0;
      if (c.secLap !== lapOf(c)) { c.secLap = lapOf(c); c.s1 = 0; c.s2 = 0; }
      if (raceStarted && !c.s1 && ld >= trackLength * 0.35 && ld < trackLength * 0.9) c.s1 = cur;
      if (raceStarted && c.s1 && !c.s2 && ld >= trackLength * 0.7 && ld < trackLength * 0.95) c.s2 = cur - c.s1;
      return {
        sector1TimeInMS: c.s1 ?? 0,
        sector2TimeInMS: c.s2 ?? 0,
        carPosition: pos,
        currentLapNum: raceStarted ? Math.min(lapOf(c), totalLaps) : 1,
        gridPosition: c.grid,
        totalDistance: c.dist,
        lapDistance: ((c.dist % trackLength) + trackLength) % trackLength,
        deltaToCarInFrontInMS: c.retired || !ahead ? 0 : toMs(ahead.dist - c.dist),
        deltaToRaceLeaderInMS: c.retired ? 0 : toMs(leader.dist - c.dist),
        lastLapTimeInMS: c.lastLapMs,
        currentLapTimeInMS: raceStarted ? t - c.lapStartT : 0,
        numPitStops: c.pitStops,
        pitStatus: c.pitRemaining <= 0 ? 0 : c.pitElapsed >= PIT_BOX_FROM && c.pitElapsed < PIT_BOX_TO ? 2 : 1,
        pitStopTimerInMS: c.pitRemaining > 0 && c.pitElapsed >= PIT_BOX_FROM ? Math.round((Math.min(c.pitElapsed, PIT_BOX_TO) - PIT_BOX_FROM) * 1000) : 0,
        pitLaneTimerActive: c.pitRemaining > 0 ? 1 : 0,
        pitLaneTimeInLaneInMS: c.pitRemaining > 0 ? Math.round(c.pitElapsed * 1000) : 0,
        resultStatus: c.retired ? ResultStatus.Retired : ResultStatus.Active,
        driverStatus: 4,
        penalties: penaltyGiven && c.idx === penaltyIdx ? 5 : 0,
      };
    });
    yield { t, data: encodeLapData(lap, header()) };
    yield {
      t,
      data: encodeCarStatus(
        cars.map((c) => ({ visualTyreCompound: c.visual, actualTyreCompound: c.visual === HARD ? 19 : c.visual === MEDIUM ? 18 : 17, tyresAgeLaps: c.tyreAge,
          // 배터리 배틀 카드용 ERS (중국 GP 2026처럼 20–80% 사이를 오르내림)
          ersStoreEnergy: 4e6 * (0.5 + 0.3 * Math.sin(t / 7000 + c.idx * 1.7)) })),
        header(),
      ),
    };
    // 월드 좌표 (트랙 지도): 거리 → 콩팥 모양 닫힌 곡선 위 한 점
    if (t % 100 === 0) {
      yield { t, data: encodeMotion(cars.map((c) => { const p = mockTrackPoint((((c.dist % trackLength) + trackLength) % trackLength) / trackLength); return { x: p.x, z: p.z }; }), header()) };
    }
    // 2026: 오버테이크 모드 (1초 안 뒤차는 사용 가능, 가끔 사용 중)
    yield {
      t,
      data: encodeCarTelemetry2(
        cars.map((c) => ({ activeAeroMode: 0, overtakeAvailable: c.idx % 3 === 0 ? 1 : 0, overtakeActive: c.idx % 3 === 0 && Math.floor(t / 4000) % 3 === 0 ? 1 : 0 })),
        header(),
      ),
    };
    // Session History: 명세처럼 차량을 돌아가며 한 대씩 보낸다
    const hc = cars[historyCursor % n]!;
    historyCursor++;
    if (raceStarted) {
      yield { t, data: encodeSessionHistory({ ...header(), carIdx: hc.idx, stints: hc.stints, lapTimesMs: hc.laps }) };
    }

    t += tick;
  }
  yield { t, data: encodeEvent({ code: 'SEND' }, header()) };
}
