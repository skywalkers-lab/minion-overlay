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
import type { CarGaugeVM, HaloVM, LiveSpeedVM } from '../viewmodel/types.ts';
import { displaySurname } from './format.ts';
import { isPracticeSession } from './lapTimer.ts';

export const LIVE_SPEED = {
  minKmh: 280,
  armMs: 1000,
  minShowMs: 3000,
  dropKmh: 240,
  nameAfterMs: 2500,
  /** 이 시간 안에 다시 뜨지 않게 (같은 직선에서 깜빡임 방지) */
  cooldownMs: 8000,
} as const;

/** ERS 저장 최대 (J). 명세에 최대값이 없어 규정값으로 나눈다 (estimated) */
const ERS_MAX_J = 4_000_000;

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
    ers: ersJ > 0 ? clamp01(ersJ / ERS_MAX_J) : null,
    aero: t2 && t2.regulations2026 ? (t2.activeAeroMode === 1 ? 'straight' : 'corner') : null,
    overtake: t2 && t2.regulations2026 ? (t2.overtakeActive ? 'active' : t2.overtakeAvailable ? 'available' : 'none') : null,
  };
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

  build(state: RaceState, highlight: number | null, onboard: boolean): { liveSpeed: LiveSpeedVM | null; halo: HaloVM | null } {
    if (state.sessionUID !== this.sessionUID) {
      this.sessionUID = state.sessionUID;
      this.armedSince = this.shownSince = this.shownCar = null;
      this.hiddenAt = -Infinity;
    }
    const idx = focusCarIndex(state, highlight);
    const car = idx !== null ? state.cars[idx] : undefined;
    const gauge = car ? gaugeOf(car) : null;
    const now = state.sessionTime;

    // 연습 세션 온보드 (브라질 FP2): 원형 헤일로 HUD 대신 오른쪽 아래 속도 박스가 온보드 내내 떠 있다
    if (gauge && onboard && isPracticeSession(state.session?.sessionType)) {
      this.hide(now);
      return { liveSpeed: { id: `onb:${gauge.carIndex}`, gauge, header: 'name', variant: 'onboard' }, halo: null };
    }
    if (!gauge || onboard) {
      this.hide(now);
      return { liveSpeed: null, halo: gauge && onboard ? { id: `halo:${gauge.carIndex}`, gauge } : null };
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
