import { liveSectorStatuses } from './lapTimer.ts';
/**
 * 실시간 계기 그래픽: 라이브 스피드 박스, 헤일로 HUD.
 *
 * 기준 차량: 운영자 강조 → 관전 중인 차 → 플레이어 차.
 * - 라이브 스피드(중계 1-6): 기준 차가 풀 스로틀로 LIVE_SPEED.minKmh 이상을 armMs 동안 유지하면 뜬다.
 *   브레이크를 밟거나 속도가 떨어지면 사라진다(최소 minShowMs는 유지). 헤일로 HUD가 켜져 있으면 띄우지 않는다.
 *   뜬 지 nameAfterMs 뒤 헤더가 드라이버 이름으로 바뀐다.
 * - 헤일로 HUD(중계 2장): 게임은 카메라 위치를 알려 주지 않으므로 운영자가 온보드라고 켤 때만 그린다.
 * 시간은 sessionTime 기준.
 */
import type { CarState, RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import type { CarGaugeVM, HaloLowerVM, HaloTurnVM, HaloPairDriverVM, HaloVM, LiveSpeedVM, OnboardStyle } from '../viewmodel/types.ts';
import { displaySurname, driverCode } from './format.ts';

export const LIVE_SPEED = {
  minKmh: 280,
  armMs: 1000,
  minShowMs: 3000,
  dropKmh: 240,
  nameAfterMs: 2500,
  /** 이 시간 안에 다시 뜨지 않게 (같은 직선에서 깜빡임 방지) */
  cooldownMs: 25000,
} as const;

/** ERS 저장 최대 (J). 명세에 최대값이 없어 규정값으로 나눈다 (estimated) */
export const ERS_MAX_J = 4_000_000;
/** 랩당 MGU-K 회수 최대 (J). 규정값으로 나눈다 (estimated) */
export const ERS_HARVEST_MAX_J = 2_000_000;

export function focusCarIndex(state: RaceState, highlight: number | null): number | null {
  if (highlight !== null) return highlight;
  const s = state.session;
  if (s && s.isSpectating && s.spectatorCarIndex < 255) return s.spectatorCarIndex;
  if (state.playerCarIndex < 255) return state.playerCarIndex;
  return null;
}

export function gaugeOf(car: CarState): CarGaugeVM | null {
  const t = car.telemetry;
  if (!t || !car.participant) return null;
  const ersJ = car.status?.ersStoreEnergy ?? 0;
  const st = car.status;
  const t2 = car.telemetry2;
  return {
    carIndex: car.index,
    name: displaySurname(car.participant.name),
    teamColor: teamInfo(car.participant.teamId).color,
    speedKmh: t.speed,
    speedMph: Math.round(t.speed * 0.621371),
    throttle: clamp01(t.throttle),
    brake: clamp01(t.brake),
    gear: t.gear,
    rpm: t.engineRPM,
    ers: ersJ > 0 ? clamp01(ersJ / ERS_MAX_J) : null,
    recharge: st && st.ersHarvestedThisLapMGUK !== undefined ? clamp01(st.ersHarvestedThisLapMGUK / ERS_HARVEST_MAX_J) : null,
    deploy: st && (st.ersDeployLimit ?? 0) > 0 ? clamp01(1 - (st.ersDeployedThisLap ?? 0) / st.ersDeployLimit!) : null,
    aero: t2 && t2.regulations2026 ? (t2.activeAeroMode === 1 ? 'straight' : 'corner') : null,
    overtake: t2 && t2.regulations2026 ? (t2.overtakeActive ? 'active' : t2.overtakeAvailable ? 'available' : 'none') : null,
  };
}

/** 헤일로 이름판: 자기 순위·성, 한 칸 앞 순위 드라이버 성 (FP3 1392s '3 ANTONELLI' 위 'LECLERC', 3620s '10 BORTOLETO' 위 '9 HADJAR') */
export function haloOf(state: RaceState, car: CarState, gauge: CarGaugeVM): HaloVM {
  const pos = car.lap?.carPosition ?? 0;
  const ahead = pos > 1 ? state.cars.find((c) => c.participant && c.lap?.carPosition === pos - 1) : undefined;
  const behind = pos > 0 ? state.cars.find((c) => c.participant && c.lap?.carPosition === pos + 1 && (c.lap.resultStatus ?? 2) <= 3) : undefined;
  const bGap = behind?.lap?.deltaToCarInFrontInMS ?? 0;
  return {
    id: `halo:${gauge.carIndex}`,
    gauge,
    position: pos > 0 ? pos : null,
    aheadName: ahead?.participant ? displaySurname(ahead.participant.name) : null,
    pair: {
      ahead: ahead ? pairDriver(ahead) : null,
      me: pairDriver(car),
      gap: ahead && (car.lap?.deltaToCarInFrontInMS ?? 0) > 0 ? `-${(car.lap!.deltaToCarInFrontInMS / 1000).toFixed(3)}` : null,
      behind: behind ? pairDriver(behind) : null,
      behindGap: behind && bGap > 0 ? `+${(bGap / 1000).toFixed(3)}` : null,
    },
  };
}

/** 헤일로 아래쪽 호 (사용자 디자인 그림 2): AERO 막대, 트랙 윤곽, 선두와 간격, 구간 진행, 지금 구간 시간 */
const ERS_MODES = ['none', 'medium', 'hotlap', 'overtake'] as const;
export function haloLowerOf(state: RaceState, car: CarState, gauge: CarGaugeVM, trackPath: string | null): HaloLowerVM {
  const lap = car.lap; const s = state.session;
  const sector = Math.max(0, Math.min(2, lap?.sector ?? 0));
  let frac = 0;
  if (lap && s && s.trackLength > 0) {
    const b = [0, s.sector2LapDistanceStart > 0 ? s.sector2LapDistanceStart : s.trackLength / 3, s.sector3LapDistanceStart > 0 ? s.sector3LapDistanceStart : (s.trackLength * 2) / 3, s.trackLength];
    const d = Math.max(0, Math.min(s.trackLength, lap.lapDistance));
    frac = clamp01((d - b[sector]!) / Math.max(1, b[sector + 1]! - b[sector]!));
  }
  let sectorTime: string | null = null;
  // 섹터별 시간 (사용자 2026-12-17 그림): 끝낸 구간은 그 구간 시간, 지금 구간은 달리는 시간, 아직 안 간 구간은 비움.
  // 새 랩 첫 SECTOR_HOLD_SEC 초는 방금 끝낸 랩의 세 구간을 그대로 둔다 (S3가 결승선을 넘자마자 사라지지 않게)
  const sectorTimes: (string | null)[] = [null, null, null];
  if (lap) {
    const done = (sector >= 1 ? lap.sector1TimeInMS : 0) + (sector >= 2 ? lap.sector2TimeInMS : 0);
    const ms = Math.max(0, lap.currentLapTimeInMS - done);
    sectorTime = fmtSector(ms);
    const lf = car.timing?.lastFinished;
    if (sector === 0 && lf && lf.s1 > 0 && lf.s2 > 0 && lf.s3 > 0 && state.sessionTime - lf.sessionTime < SECTOR_HOLD_SEC && lf.lapNum === lap.currentLapNum - 1) {
      sectorTimes[0] = fmtSector(lf.s1); sectorTimes[1] = fmtSector(lf.s2); sectorTimes[2] = fmtSector(lf.s3);
    } else {
      if (sector >= 1 && lap.sector1TimeInMS > 0) sectorTimes[0] = fmtSector(lap.sector1TimeInMS);
      if (sector >= 2 && lap.sector2TimeInMS > 0) sectorTimes[1] = fmtSector(lap.sector2TimeInMS);
      sectorTimes[sector] = sectorTime;
    }
  }
  const lead = lap?.deltaToRaceLeaderInMS ?? 0;
  return {
    aero: gauge.ers,
    ersMode: ERS_MODES[car.status?.ersDeployMode ?? -1] ?? null,
    gapToLeader: lap && lap.carPosition > 1 && lead > 0 ? `+${(lead / 1000).toFixed(3)}s` : lap?.carPosition === 1 ? 'LEADER' : null,
    sector,
    sectorFrac: frac,
    sectorTime,
    sectorTimes,
    drs: isDrsEra(state, car) ? { allowed: (car.status?.drsAllowed ?? 0) === 1, open: (car.telemetry?.drs ?? 0) === 1 } : null,
    straightMode: !isDrsEra(state, car) && gauge.aero === 'straight',
    trackPath,
  };
}

/** 2025 규정 차인가: UDP 형식 2025, 또는 2026 시즌 팩이 2025 규정 세션이라고 알려 줄 때 (Car Telemetry 2 m_regulations2026 = 0) */
export function isDrsEra(state: RaceState, car: CarState): boolean {
  if (state.packetFormat === 2025) return true;
  return !!car.telemetry2 && !car.telemetry2.regulations2026;
}

/** 헤일로 섹터 시간 표시 유지 (새 랩 시작 뒤 앞 랩 세 구간을 보여 주는 시간, estimated) */
export const SECTOR_HOLD_SEC = 5;
function fmtSector(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return sec >= 60 ? `${Math.floor(sec / 60)}:${(sec % 60).toFixed(3).padStart(6, '0')}` : sec.toFixed(3);
}

function pairDriver(car: CarState): HaloPairDriverVM {
  const team = teamInfo(car.participant?.teamId);
  return { position: car.lap?.carPosition ?? 0, code: car.participant ? driverCode(car.participant.name) : '???', teamKey: team.key, teamColor: team.color };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

export class OnboardDirector {
  private armedSince: number | null = null;
  private shownSince: number | null = null;
  private shownCar: number | null = null;
  private hiddenAt = -Infinity;
  private count = 0;
  private sessionUID: bigint | null = null;
  private trends = new Map<string, { v: number; t: 'closing' | 'growing' | null; at: number }>();
  /** 속도 박스 준비(armedSince)를 시작한 차: 관전 대상이 바뀌면 처음부터 다시 잰다 */
  private armedCar: number | null = null;
  private now = 0;

  /** 간격이 바뀔 때마다 줄었는지(closing)·벌어졌는지(growing). 다음 변화까지 그 색 유지 (AE Live Gap과 같은 방식) */
  private trend(key: string, ms: number): 'closing' | 'growing' | null {
    if (!(ms > 0)) return null;
    const o = this.trends.get(key);
    // 2초 넘게 안 본 차(다른 차를 보다가 돌아옴)는 예전 값과 비교하지 않고 새로 시작 (2026-12-16 하단 점검)
    if (!o || this.now - o.at > 2) { this.trends.set(key, { v: ms, t: null, at: this.now }); return null; }
    o.at = this.now;
    if (Math.abs(ms - o.v) >= 1) { o.t = ms < o.v ? 'closing' : 'growing'; o.v = ms; }
    return o.t;
  }

  build(state: RaceState, highlight: number | null, onboard: boolean, style?: OnboardStyle, trackPath?: () => string | null,
    turnAt?: (carIndex: number) => HaloTurnVM | null,
    mini?: (carIndex: number) => ('p' | 'g' | 'y' | null)[] | null): { liveSpeed: LiveSpeedVM | null; halo: HaloVM | null } {
    if (state.sessionUID !== this.sessionUID) {
      this.sessionUID = state.sessionUID;
      this.armedSince = this.shownSince = this.shownCar = null; this.trends.clear();
      this.hiddenAt = -Infinity;
    }
    const idx = focusCarIndex(state, highlight);
    const car = idx !== null ? state.cars[idx] : undefined;
    const gauge = car ? gaugeOf(car) : null;
    const now = state.sessionTime;
    this.now = now;
    if (idx !== this.armedCar) { this.armedSince = null; this.armedCar = idx; }

    // 온보드 계기: 헤일로 캠이면 원형 헤일로 HUD, T캠(롤후프 위)이면 오른쪽 아래 이름 속도 박스.
    // 게임은 카메라를 알려 주지 않으므로 운영자가 고른다. 기본은 헤일로 HUD (브라질 FP3·레이스).
    // 브라질 FP2처럼 연습에서 속도 박스만 쓰려면 style 'box'.
    if (gauge && onboard && style === 'box') {
      this.hide(now);
      return { liveSpeed: { id: `onb:${gauge.carIndex}`, gauge, header: 'name', variant: 'onboard' }, halo: null };
    }
    if (!gauge || onboard) {
      this.hide(now);
      const halo = gauge && onboard && car ? haloOf(state, car, gauge) : null;
      if (halo && car?.lap && turnAt) halo.turn = turnAt(car.index);
      if (halo && car?.lap) halo.pair.gapTrend = halo.pair.gap ? this.trend(`a:${car.index}`, car.lap.deltaToCarInFrontInMS) : null;
      if (halo && car?.lap) {
        const pos = car.lap.carPosition; const b = state.cars.find((c) => c.participant && c.lap?.carPosition === pos + 1);
        halo.pair.behindTrend = halo.pair.behindGap && b?.lap ? this.trend(`b:${car.index}`, b.lap.deltaToCarInFrontInMS) : null;
      }
      if (halo && car && gauge && style === 'halo2') {
        halo.lower = haloLowerOf(state, car, gauge, trackPath?.() ?? null); halo.lower.mini = mini?.(car.index) ?? null;
        halo.lower.gapTrend = car.lap && car.lap.carPosition > 1 ? this.trend(`l:${car.index}`, car.lap.deltaToRaceLeaderInMS) : null;
        halo.lower.sectorStatus = liveSectorStatuses(state, car.index);
      }
      return { liveSpeed: null, halo };
    }
    if (this.shownCar !== null && this.shownCar !== gauge.carIndex) this.hide(now);

    if (this.shownSince === null) {
      const fast = gauge.speedKmh >= LIVE_SPEED.minKmh && gauge.throttle >= 0.95;
      if (!fast) this.armedSince = null;
      else if (this.armedSince === null) this.armedSince = now;
      const ready = this.armedSince !== null && (now - this.armedSince) * 1000 >= LIVE_SPEED.armMs;
      if (ready && (now - this.hiddenAt) * 1000 >= LIVE_SPEED.cooldownMs) {
        this.shownSince = now;
        this.shownCar = gauge.carIndex;
        this.count++;
      }
    } else {
      const shownMs = (now - this.shownSince) * 1000;
      const slowing = gauge.brake > 0.2 || gauge.speedKmh < LIVE_SPEED.dropKmh;
      if (slowing && shownMs >= LIVE_SPEED.minShowMs) this.hide(now);
    }
    if (this.shownSince === null) return { liveSpeed: null, halo: null };
    const shownMs = (now - this.shownSince) * 1000;
    return {
      liveSpeed: { id: `ls:${this.count}`, gauge, header: shownMs >= LIVE_SPEED.nameAfterMs ? 'name' : 'live' },
      halo: null,
    };
  }

  private hide(now: number): void {
    if (this.shownSince !== null) this.hiddenAt = now;
    this.shownSince = null;
    this.shownCar = null;
    this.armedSince = null;
  }
}
