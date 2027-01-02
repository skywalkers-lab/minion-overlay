/**
 * 시간 공급자. 모드마다 시간의 기준이 다르다:
 * - 실시간(Live): 게임 시각(sessionTime). 게임이 멈추면 같이 멈춘다
 * - 수동(Manual): 실제 시계. 경기 시계(남은 시간·경기 시간)는 따로 세우고 돌릴 수 있다
 * - 편집(Studio): 타임라인 위치. 실제 시간과 무관하고, 같은 위치면 늘 같은 값이다
 */
import { msToFlicks, secToFlicks, type Flicks } from './time.ts';

export interface TimeSource {
  readonly kind: 'telemetry' | 'wall' | 'timeline';
  now(): Flicks;
}

export class TelemetryClock implements TimeSource {
  readonly kind = 'telemetry';
  private readonly sec: () => number;
  constructor(sec: () => number) { this.sec = sec; }
  now(): Flicks { return secToFlicks(this.sec()); }
}

/** 실제 시계. 멈추고 이어 갈 수 있다 */
export class WallClock implements TimeSource {
  readonly kind = 'wall';
  private base: Flicks = 0;
  private at: number | null = null;
  private readonly ms: () => number;
  constructor(ms: () => number = () => performance.now()) { this.ms = ms; }
  get running(): boolean { return this.at !== null; }
  now(): Flicks { return this.at === null ? this.base : this.base + msToFlicks(this.ms() - this.at); }
  start(): void { if (this.at === null) this.at = this.ms(); }
  pause(): void { this.base = this.now(); this.at = null; }
  set(t: Flicks): void { this.base = t; if (this.at !== null) this.at = this.ms(); }
}

/** 타임라인 위치. 재생기·내보내기가 정해 준다 */
export class TimelineClock implements TimeSource {
  readonly kind = 'timeline';
  private t: Flicks = 0;
  now(): Flicks { return this.t; }
  set(t: Flicks): void { this.t = t; }
}
