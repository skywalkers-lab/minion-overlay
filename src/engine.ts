import { EventEmitter } from 'node:events';
import { parsePacket, PacketParseError } from './parser/packets.ts';
import { applyPacket, createRaceState, type RaceState } from './state/raceState.ts';
import { buildTower, defaultTowerControls, WarningTracker, PitPhaseTracker, QualiCarryTracker, FeatureEventTracker, type TowerControls } from './logic/tower.ts';
import { LapTimerDirector } from './logic/lapTimer.ts';
import { QualiGraphicsDirector } from './logic/qualiGraphics.ts';
import { OVERLAY_OPTIONS, SESSION_GRAPHICS, SESSION_SHOW, sessionKind } from './settings.ts';
import { DriverIdDirector } from './logic/driverId.ts';
import { OnboardDirector, focusCarIndex } from './logic/onboard.ts';
import type { OnboardStyle } from './viewmodel/types.ts';
import { TeamRadioDirector } from './logic/teamRadio.ts';
import { PitWindowDirector } from './logic/pitWindow.ts';
import { PitStopTimerDirector } from './logic/pitStopTimer.ts';
import { ScPitLossDirector } from './logic/scPitLoss.ts';
import { FastestSectorsDirector } from './logic/fastestSectors.ts';
import { SpeedTrapDirector } from './logic/speedTrap.ts';
import { SessionInfoDirector } from './logic/sessionInfo.ts';
import { TrackMapDirector } from './logic/trackMap.ts';
import { MiniSectorTracker } from './logic/miniSectors.ts';
import { RaceGraphicsDirector } from './logic/raceGraphics.ts';
import { SpectatorContext } from './logic/battlePolicy.ts';
import type { OverlayVM, TowerModeSetting } from './viewmodel/types.ts';

export type ControlMessage =
  | { type: 'setTowerMode'; mode: TowerModeSetting }
  | { type: 'highlight'; carIndex: number | null }
  | { type: 'onboard'; on: boolean; style?: OnboardStyle }
  | { type: 'towerVisible'; on: boolean }
  | { type: 'teamRadio'; carIndex: number | null; quote: string | null }
  | { type: 'pitWindow'; on: boolean }
  | { type: 'fastestSectors'; on: boolean }
  | { type: 'speedTrap'; on: boolean }
  | { type: 'sessionInfo'; on: boolean }
  | { type: 'trackMap'; on: boolean }
  /** 하단 랩 타이머 운영자 조작: auto(점수대로) / hide(모두 숨김) / show(지금 비추는 차를 바로) */
  | { type: 'lapTimer'; action: 'auto' | 'hide' | 'show' };

/**
 * 계층을 잇는 엔진: 바이트 → 파서 → 상태 → 로직 → View Model.
 * 'vm' 이벤트로 View Model을 내보낸다 (최대 maxHz 빈도).
 */
export class OverlayEngine extends EventEmitter<{ vm: [OverlayVM]; parseError: [Error] }> {
  readonly state: RaceState = createRaceState();
  controls: TowerControls = { ...defaultTowerControls };
  private readonly lapTimers = new LapTimerDirector();
  private readonly quali = new QualiGraphicsDirector();
  private readonly onboard = new OnboardDirector();
  private readonly driverId = new DriverIdDirector();
  private onboardStyle: OnboardStyle | null = null;
  private readonly radio = new TeamRadioDirector();
  private readonly pitWindow = new PitWindowDirector();
  private readonly pitStopTimer = new PitStopTimerDirector();
  private readonly scPitLoss = new ScPitLossDirector();
  private readonly warnings = new WarningTracker();
  private readonly pitPhase = new PitPhaseTracker();
  private readonly qualiCarry = new QualiCarryTracker();
  private readonly featureEvents = new FeatureEventTracker();
  private readonly speedTrap = new SpeedTrapDirector();
  private readonly sessionInfo = new SessionInfoDirector();
  private readonly trackMap = new TrackMapDirector();
  private readonly miniSectors = new MiniSectorTracker();
  private readonly sectors = new FastestSectorsDirector();
  private readonly race = new RaceGraphicsDirector();
  /** 관전 컨텍스트 (BUG-001): 기준 차가 바뀔 때마다 version이 오른다 */
  private spectator = new SpectatorContext();
  /** 서버 실행마다 다른 값: 렌더러가 다른 실행의 VM과 version을 섞어 비교하지 않게 */
  private readonly instance = Math.random().toString(36).slice(2, 8);
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  parseErrors = 0;

  constructor(private readonly maxHz = 30) {
    super();
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), 1000 / this.maxHz);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private packets = 0;
  private lastPacketAt = 0;

  /** 진단용 (설정 창 '진단 정보') */
  stats(): { packets: number; parseErrors: number; lastPacketAgoMs: number | null; session: unknown; battle: unknown; lapTimer: unknown } {
    const s = this.state as unknown as Record<string, any>;
    return {
      packets: this.packets,
      parseErrors: this.parseErrors,
      lastPacketAgoMs: this.lastPacketAt ? Date.now() - this.lastPacketAt : null,
      session: s.session ? { type: s.session.sessionType ?? null, trackId: s.session.trackId ?? null, totalLaps: s.session.totalLaps ?? null } : null,
      battle: this.race.diag,
      lapTimer: this.lapTimers.diag(),
    };
  }

  ingest(buf: Buffer): void {
    this.packets++;
    this.lastPacketAt = Date.now();
    try {
      const parsed = parsePacket(buf);
      if (!parsed) return;
      applyPacket(this.state, parsed);
      if (parsed.kind === 'motion') this.trackMap.learn(this.state); // 지도를 안 띄워도 트랙 모양은 계속 배운다
      this.dirty = true;
    } catch (err) {
      this.parseErrors++;
      if (err instanceof PacketParseError) this.emit('parseError', err);
      else throw err;
    }
  }

  control(msg: ControlMessage): void {
    if (msg.type === 'setTowerMode') this.controls.mode = msg.mode;
    if (msg.type === 'highlight') this.controls.highlightCarIndex = msg.carIndex;
    if (msg.type === 'onboard') { this.controls.onboard = msg.on; if (msg.style) this.onboardStyle = msg.style; }
    if (msg.type === 'towerVisible') this.controls.towerHidden = !msg.on;
    if (msg.type === 'teamRadio') this.radio.trigger(msg.carIndex, msg.quote);
    if (msg.type === 'pitWindow') this.pitWindow.trigger(msg.on);
    if (msg.type === 'fastestSectors') this.sectors.trigger(msg.on);
    if (msg.type === 'speedTrap') this.speedTrap.trigger(msg.on);
    if (msg.type === 'sessionInfo') this.sessionInfo.trigger(msg.on);
    if (msg.type === 'trackMap') this.trackMap.trigger(msg.on);
    if (msg.type === 'lapTimer') this.lapTimers.control(msg.action);
    this.dirty = true;
  }

  /** 코너 표시기: 비추는 차가 트랙 위(피트 레인·차고 아님)에서 코너 근처일 때 */
  private cornerLabel(focus: number | null): { number: number } | null {
    const lap = focus !== null ? this.state.cars[focus]?.lap : null;
    if (!lap || lap.pitStatus !== 0 || lap.driverStatus === 0 || lap.resultStatus !== 2) return null;
    const n = this.trackMap.cornerAt(this.state, lap.lapDistance);
    return n === null ? null : { number: n };
  }

  viewModel(): OverlayVM {
    const hl = this.controls.highlightCarIndex;
    const focus = focusCarIndex(this.state, hl);
    // 비추는 차 위주 (사용자 2026-12-12: 관전·1인칭 모두 관련 없는 정보가 아래에 뜨면 정신없다)
    const only = OVERLAY_OPTIONS.focusOnly ? focus : null;
    const ctx = this.spectator.update(focus, this.state.sessionTime, this.state.sessionUID);
    const { battle, ...race } = this.race.build(this.state, focus, OVERLAY_OPTIONS.duelStyle !== 'classic', only !== null, ctx);
    this.miniSectors.update(this.state);
    const tower = buildTower(this.state, this.controls, this.warnings.update(this.state), this.pitPhase.update(this.state), this.race.stewardsState(this.state.sessionTime), this.qualiCarry.update(this.state), this.featureEvents.update(this.state));
    // 배틀 모드는 간격 표시(INTERVAL/LEADER/auto)일 때만 타워에 얹는다
    if (battle && (tower.mode === 'interval' || tower.mode === 'leader') && !tower.status) {
      tower.battle = battle;
      if (battle.from === 0) tower.modeTitle = battle.title; // 중간 배틀은 타워 안에 제목 줄
      tower.feature = null; // 선두 배틀 칸과 겹치지 않게
    }
    const style = this.onboardStyle ?? OVERLAY_OPTIONS.onboardStyle;
    // 아래쪽 가운데는 한 자리 (2026-12-16 하단 점검): 배틀 그래픽·랩 타이머가 쓰고 있으면 드라이버 소개는 기다렸다가(최대 4초) 뜨고,
    // 소개가 떠 있는 동안에는 배틀 그래픽이 끝날 때까지 기다린다 (예전에는 소개가 1.5초 만에 배터리 카드로 잘렸다)
    // 드라이버 소개가 이미 떠 있으면 방송 연출 랩 타이머는 그게 끝난 뒤(+1초)에 들어온다 (같은 자리를 자르지 않게)
    const idBusy = this.driverId.endsAt();
    const lapTimers = this.lapTimers.build(this.state, hl, only, OVERLAY_OPTIONS.focusOnly, idBusy === null ? -Infinity : idBusy + 1);
    const bottomBusy = !!(race.battleCard || race.batteryDuel || race.battleForecast || lapTimers.slots.length > 0);
    const driverId = this.driverId.build(this.state, focus, !!this.controls.onboard && style !== 'box', bottomBusy);
    const idEnd = this.driverId.endsAt();
    if (driverId && idEnd !== null) this.race.reserveBottom(idEnd + 1);
    const vm: OverlayVM = {
      sessionTime: this.state.sessionTime,
      context: { instance: this.instance, version: ctx.version, focus: ctx.focus },
      tower,
      corner: this.cornerLabel(focus),
      lapTimers,
      driverId,
      ...this.quali.build(this.state, hl ?? focus, only !== null),
      ...this.onboard.build(this.state, hl, this.controls.onboard ?? false, style, () => this.trackMap.outlinePath(this.state), (d) => this.trackMap.turnAt(this.state, d), (i) => this.miniSectors.colors(i)),
      ...race,
      teamRadio: this.radio.build(this.state),
      pitWindow: this.pitWindow.build(this.state),
      pitStopTimer: null,
      scPitLoss: null,
      fastestSectors: this.sectors.build(this.state),
      speedTrap: this.speedTrap.build(this.state),
      sessionInfo: this.sessionInfo.build(this.state),
      trackMap: this.trackMap.build(this.state, hl),
    };
    vm.pitStopTimer = this.pitStopTimer.build(this.state, only);
    vm.scPitLoss = this.scPitLoss.build(this.state, !!vm.pitStopTimer?.length);
    // 세션별 표시 설정 (설정 앱 '세션별 그래픽'): 꺼진 세션에서는 그 그래픽을 비운다
    const kind = sessionKind(this.state.session?.sessionType);
    if (kind) {
      const out = vm as unknown as Record<string, unknown>;
      for (const g of SESSION_GRAPHICS) {
        if (SESSION_SHOW[g.id]?.[kind] !== false) continue;
        for (const f of g.fields) out[f] = f === 'lapTimers' ? { ...vm.lapTimers, slots: [] } : null;
      }
    }
    // 드라이버 소개 자막은 아래쪽 가운데가 비어 있을 때만 (배틀 카드·랩 타이머와 같은 자리)
    if (vm.battleCard || vm.batteryDuel || vm.battleForecast || vm.lapTimers.slots.length > 0) { vm.driverId = null; vm.sessionInfo = null; }
    // 오른쪽 아래도 한 번에 하나 (몬자 레이스 게임 녹화 f_00229: 피트 타이머와 LIVE SPEED가 겹침). 피트 타이머·SC 손실 박스가 먼저
    if (vm.pitStopTimer || vm.scPitLoss) vm.liveSpeed = null;
    return vm;
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.emit('vm', this.viewModel());
  }
}
