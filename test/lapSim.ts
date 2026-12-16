/**
 * 연습·예선 랩 타이머 시뮬레이터 (2026-12-16 'Broadcast Director — Practice & Qualifying Lap Timer').
 * UDP 패킷 없이 RaceState를 직접 만든다. 차마다 주행 계획(차고 → 아웃 랩 → 플라잉 랩… → 쿨다운 → 인 랩)을 시간표로 바꾸고,
 * 매 틱 LapData를 만들어 실제 상태 갱신 함수(updateTimingFromLap)에 넣는다. 랩을 마치면 Session History처럼 기록을 쌓는다.
 * 테스트(test/lapTimerDirector.test.ts)와 전후 측정(scripts/laptimer-metrics.ts)이 같이 쓴다.
 */
import { createRaceState, type RaceState } from '../src/state/raceState.ts';
import { DriverStatus, updateTimingFromLap } from '../src/state/lapTiming.ts';
import { SIM_NAMES } from './battleSim.ts';

const TEAMS = [478, 476, 484, 478, 482, 476, 482, 481, 475, 475, 484, 477, 477, 483, 483, 479, 479, 485, 485, 481, 486, 486];

/** 주행 계획 한 칸 */
export type Seg =
  | { k: 'garage'; sec: number }
  | { k: 'out' }
  /** pace = 기준 랩 대비 배율, sec = 섹터별 배율(보라 섹터 등), invalid = 트랙 이탈로 무효 */
  | { k: 'fly'; pace: number; sec?: [number, number, number]; invalid?: boolean; retire?: boolean }
  | { k: 'cool' }
  | { k: 'in' };

export interface LapEntry { k: Seg['k']; start: number; dur: number; lapNum: number; pace: number; sec: [number, number, number]; invalid: boolean }

export interface LapSimOptions {
  sessionType: number;
  /** 세션 길이 (초). sessionTimeLeft가 0이 된 뒤에도 달리던 랩은 계속 (체커기) */
  duration: number;
  baseLapSec?: number;
  /** 차 index → 계획. 계획이 없는 차는 차고에 머문다 */
  plans: Record<number, Seg[]>;
  cars?: number;
  /** 플레이어 차 (255 = 없음) */
  player?: number;
  /** 시각 → 관전 대상. undefined면 관전 아님, null이면 관전 중이지만 카메라 대상 모름(255) */
  spectate?: (t: number) => number | null | undefined;
  /** 차 출발 시각 (계획 시작) */
  startAt?: Record<number, number>;
}

const FACTOR: Record<'out' | 'cool' | 'in', number> = { out: 1.35, cool: 1.4, in: 1.3 };
const SECTOR_SHARE = [0.33, 0.34, 0.33] as const;

/** 계획 → 랩 시간표 */
export function timeline(plan: Seg[], start: number, base: number): LapEntry[] {
  const out: LapEntry[] = [];
  let t = start, lapNum = 1;
  for (const s of plan) {
    if (s.k === 'garage') { out.push({ k: 'garage', start: t, dur: s.sec, lapNum, pace: 0, sec: [1, 1, 1], invalid: false }); t += s.sec; continue; }
    const pace = s.k === 'fly' ? s.pace : FACTOR[s.k];
    const sec: [number, number, number] = s.k === 'fly' && s.sec ? s.sec : [1, 1, 1];
    const parts = SECTOR_SHARE.map((sh, i) => sh * sec[i]!);
    const dur = Math.round(base * pace * parts.reduce((a, b) => a + b, 0) * 1000) / 1000;
    out.push({ k: s.k, start: t, dur, lapNum, pace, sec, invalid: s.k === 'fly' && !!s.invalid });
    t += dur; lapNum++;
  }
  // 마지막에는 차고
  out.push({ k: 'garage', start: t, dur: 1e9, lapNum, pace: 0, sec: [1, 1, 1], invalid: false });
  return out;
}

const STATUS: Record<Seg['k'], number> = { garage: DriverStatus.InGarage, out: DriverStatus.OutLap, fly: DriverStatus.FlyingLap, cool: DriverStatus.OnTrack, in: DriverStatus.InLap };

function sectorMs(e: LapEntry): [number, number, number] {
  const total = e.dur * 1000;
  const parts = SECTOR_SHARE.map((sh, i) => sh * e.sec[i]!);
  const sum = parts.reduce((a, b) => a + b, 0);
  const s1 = Math.round(total * parts[0]! / sum), s2 = Math.round(total * parts[1]! / sum);
  return [s1, s2, Math.round(total) - s1 - s2];
}

export interface LapSim {
  state: RaceState;
  lines: LapEntry[][];
  /** 차가 t초에 어느 칸에 있는지 */
  entryAt(car: number, t: number): LapEntry;
}

export function* runLapSim(o: LapSimOptions, seconds = o.duration + 240, step = 0.1): Generator<{ t: number; state: RaceState; sim: LapSim }> {
  const n = o.cars ?? 22;
  const base = o.baseLapSec ?? 90;
  const s = createRaceState();
  const lines: LapEntry[][] = [];
  for (let i = 0; i < n; i++) lines[i] = timeline(o.plans[i] ?? [], o.startAt?.[i] ?? 0, base);
  const ptr = new Array(n).fill(0);
  const entryAt = (car: number, t: number): LapEntry => {
    const l = lines[car]!;
    let p = ptr[car]!;
    while (p + 1 < l.length && l[p + 1]!.start <= t) p++;
    ptr[car] = p;
    return l[p]!;
  };
  const sim: LapSim = { state: s, lines, entryAt };
  s.sessionUID = 7n;
  for (let i = 0; i * step <= seconds; i++) {
    const t = Math.round(i * step * 1000) / 1000;
    s.sessionTime = t;
    const spec = o.spectate?.(t);
    s.session = {
      sessionType: o.sessionType, safetyCarStatus: 0, totalLaps: 0, isSpectating: spec === undefined ? 0 : 1, spectatorCarIndex: spec ?? 255,
      trackLength: 5000, trackId: 31, marshalZones: [], numMarshalZones: 0, weather: 0, sessionTimeLeft: Math.max(0, Math.round(o.duration - t)),
      sessionDuration: o.duration, pitSpeedLimit: 80, weatherForecastSamples: [], sector2LapDistanceStart: 1650, sector3LapDistanceStart: 3350,
    } as unknown as RaceState['session'];
    s.playerCarIndex = o.player ?? 255;
    // 순위 = 최고 랩 순 (기록 없는 차는 뒤, 번호 순)
    const best = (ci: number) => { const c = s.cars[ci]!; const b = c.timing.bestLapNum > 0 ? c.timing.history[c.timing.bestLapNum - 1] : undefined; return b ? b.lapMs : Infinity; };
    const order = Array.from({ length: n }, (_, ci) => ci).sort((a, b) => best(a) - best(b) || a - b);
    for (let ci = 0; ci < n; ci++) {
      const car = s.cars[ci]!;
      car.participant ??= { name: SIM_NAMES[ci % SIM_NAMES.length]!, teamId: TEAMS[ci % TEAMS.length]!, raceNumber: ci + 1, aiControlled: 1 } as unknown as NonNullable<typeof car.participant>;
      const e = entryAt(ci, t);
      const prevEntry = lines[ci]!.indexOf(e) > 0 ? lines[ci]![lines[ci]!.indexOf(e) - 1]! : null;
      const into = e.k === 'garage' ? 0 : Math.min(e.dur, t - e.start);
      const secs = sectorMs(e);
      const ms = Math.round(into * 1000);
      const sector = e.k === 'garage' ? 0 : ms < secs[0] ? 0 : ms < secs[0] + secs[1] ? 1 : 2;
      const retired = (o.plans[ci] ?? []).some((x) => x.k === 'fly' && x.retire) && e.k === 'garage' && prevEntry?.k === 'fly';
      const prevLap = car.lap;
      const next = {
        carPosition: order.indexOf(ci) + 1, gridPosition: 0, resultStatus: retired ? 7 : 2, currentLapNum: e.lapNum, pitStatus: e.k === 'garage' ? 0 : 0,
        driverStatus: STATUS[e.k], currentLapTimeInMS: e.k === 'garage' ? 0 : ms,
        lastLapTimeInMS: prevEntry && prevEntry.k !== 'garage' ? Math.round(prevEntry.dur * 1000) : car.lap?.lastLapTimeInMS ?? 0,
        sector, sector1TimeInMS: sector >= 1 ? secs[0] : 0, sector2TimeInMS: sector >= 2 ? secs[1] : 0,
        currentLapInvalid: e.invalid && into > e.dur * 0.2 ? 1 : 0, lapDistance: e.k === 'garage' ? 0 : (into / e.dur) * 5000,
        deltaToCarInFrontInMS: 0, deltaToRaceLeaderInMS: 0, numPitStops: 0, penalties: 0,
      } as unknown as NonNullable<typeof car.lap>;
      updateTimingFromLap(car.timing, prevLap, next, t);
      // 랩 완료 → Session History처럼 기록 (랩 번호 = index+1)
      if (prevLap && next.currentLapNum > prevLap.currentLapNum && prevEntry && prevEntry.k !== 'garage') {
        const [a, b, c] = sectorMs(prevEntry);
        car.timing.history[prevEntry.lapNum - 1] = { lapNum: prevEntry.lapNum, lapMs: a + b + c, s1: a, s2: b, s3: c, valid: !prevEntry.invalid };
        for (let k = 0; k < prevEntry.lapNum; k++) car.timing.history[k] ??= { lapNum: k + 1, lapMs: 0, s1: 0, s2: 0, s3: 0, valid: false };
        const h = car.timing.history;
        let bl = 0; const bs: [number, number, number] = [0, 0, 0];
        h.forEach((l, k) => {
          if (!l.valid || l.lapMs <= 0) return;
          if (!bl || l.lapMs < h[bl - 1]!.lapMs) bl = k + 1;
          (['s1', 's2', 's3'] as const).forEach((key, j) => { if (!bs[j] || l[key] < h[bs[j]! - 1]![key]) bs[j] = k + 1; });
        });
        car.timing.bestLapNum = bl; car.timing.bestSectorLapNums = bs;
      }
      car.lap = next;
      car.status = { visualTyreCompound: 16, actualTyreCompound: 16, tyresAgeLaps: 1, ersStoreEnergy: 3_000_000 } as unknown as NonNullable<typeof car.status>;
    }
    yield { t, state: s, sim };
  }
}

/** 연습 롱런: 아웃 → 첫 푸시 → n랩 롱런(느린 페이스) → 인 */
export function practiceRun(push: number, longLaps: number, longPace = 1.025): Seg[] {
  const out: Seg[] = [{ k: 'out' }, { k: 'fly', pace: push }];
  for (let i = 0; i < longLaps; i++) out.push({ k: 'fly', pace: longPace + (i % 3) * 0.002 });
  out.push({ k: 'in' });
  return out;
}

/** 예선 한 번: 아웃 → 플라잉 → 쿨다운 → 인 */
export function qualiRun(pace: number, extra: Partial<Extract<Seg, { k: 'fly' }>> = {}): Seg[] {
  return [{ k: 'out' }, { k: 'fly', pace, ...extra }, { k: 'cool' }, { k: 'in' }];
}
