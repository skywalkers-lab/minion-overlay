import type { UdpReceiver } from './udp/receiver.ts';
import { EventEmitter } from 'node:events';
import { parsePacket, PacketParseError } from './parser/packets.ts';
import { applyPacket, createRaceState, type RaceState } from './state/raceState.ts';
import { buildTower, defaultTowerControls, WarningTracker, PitPhaseTracker, QualiCarryTracker, FeatureEventTracker, type TowerControls } from './logic/tower.ts';
import { LapTimerDirector } from './logic/lapTimer.ts';
import { QualiGraphicsDirector } from './logic/qualiGraphics.ts';
import { CURRENT_SETTINGS, OVERLAY_OPTIONS, SESSION_GRAPHICS, SESSION_SHOW, sessionKind } from './settings.ts';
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
import { TrackSituationEngine, type Situation } from './logic/trackSituation.ts';
import { TRACK_STYLE, effectiveStyle } from './logic/trackStyle.ts';
import type { CircuitRegistry } from './logic/circuits.ts';
import { MiniSectorTracker } from './logic/miniSectors.ts';
import { GapRefresh } from './logic/gapRefresh.ts';
import { RaceGraphicsDirector } from './logic/raceGraphics.ts';
import { SpectatorContext } from './logic/battlePolicy.ts';
import { RundownDirector, type RundownGraphic } from './logic/rundown.ts';
import { LastLapDirector } from './logic/lastLap.ts';
import { ChampionshipDirector } from './logic/championship.ts';
import { ChampTowerDirector } from './logic/championTower.ts';

import type { OverlayVM, TowerModeSetting, TrackerVM } from './viewmodel/types.ts';
import { LiveOverrides } from './race/override.ts';
import { TRACKER } from './logic/trackMap.ts';
import { TRACK_ART } from './shared/tracks.ts';

/** 황색기 해제 뒤 GREEN FLAG / TRACK CLEAR 띠 유지 (초, 추정 — 2025 호주 장면은 키프레임이라 길이를 못 잼) */
export const GREEN_FLAG_BAND_SEC = 4;

export type ControlMessage =
  | { type: 'setTowerMode'; mode: TowerModeSetting }
  | { type: 'highlight'; carIndex: number | null }
  | { type: 'onboard'; on: boolean; style?: OnboardStyle }
  | { type: 'towerVisible'; on: boolean }
  | { type: 'teamRadio'; carIndex: number | null; quote: string | null }
  | { type: 'pitWindow'; on: boolean }
  | { type: 'fastestSectors'; on: boolean }
  | { type: 'speedTrap'; on: boolean }
  | { type: 'championship'; on: boolean }
  | { type: 'champTower'; kind: 'drivers' | 'constructors' | 'off' }
  | { type: 'sessionInfo'; on: boolean }
  | { type: 'trackMap'; on: boolean }
  /** 트랙맵 코너 번호. on이 없으면 뒤집기. 설정에 저장돼야 해서 서버(server.ts)가 처리한다 */
  | { type: 'trackMapCorners'; on?: boolean }
  /** 하단 랩 타이머 운영자 조작: auto(점수대로) / hide(모두 숨김) / show(지금 비추는 차를 바로) */
  | { type: 'lapTimer'; action: 'auto' | 'hide' | 'show' };

/** 운영 모드: 게임 실시간 / 직접 입력 / 영상 편집 (docs/studio/ARCHITECTURE.md) */
export type OperatingMode = 'live' | 'manual' | 'studio';
export const OPERATING_MODES: readonly OperatingMode[] = ['live', 'manual', 'studio'];

/** 게임 실시간이 아닌 모드에서 화면 데이터를 만드는 쪽 (ManualSession, Studio). 모드를 나가면 dispose 한다 */
export interface VmSource {
  /** 이 모드가 켜질 때 한 번 (팀·이름 표를 자기 로스터로 바꾼다) */
  activate(): void;
  viewModel(): OverlayVM;
  trackerVM(): TrackerVM | null;
  control(msg: ControlMessage): void;
  dispose(): void;
}

/**
 * 계층을 잇는 엔진: 바이트 → 파서 → 상태 → 로직 → View Model.
 * 'vm' 이벤트로 View Model을 내보낸다 (최대 maxHz 빈도).
 */
export class OverlayEngine extends EventEmitter<{ vm: [OverlayVM]; parseError: [Error]; mode: [OperatingMode] }> {
  state: RaceState = createRaceState();
  /** 사용자가 고친 값 (Hybrid Override). 비어 있으면 아래 로직은 게임 상태를 그대로 읽는다 */
  readonly overrides = new LiveOverrides();
  /** 로직이 읽는 상태 = 게임 상태 + 덮어쓴 값. viewModel()을 부를 때마다 새로 정한다 */
  private view: RaceState = this.state;
  private opMode: OperatingMode = 'live';
  private source: VmSource | null = null;
  controls: TowerControls = { ...defaultTowerControls };
  private lapTimers = new LapTimerDirector();
  private quali = new QualiGraphicsDirector();
  private onboard = new OnboardDirector();
  private driverId = new DriverIdDirector();
  private onboardStyle: OnboardStyle | null = null;
  private radio = new TeamRadioDirector();
  private pitWindow = new PitWindowDirector();
  private pitStopTimer = new PitStopTimerDirector();
  private scPitLoss = new ScPitLossDirector();
  private warnings = new WarningTracker();
  private pitPhase = new PitPhaseTracker();
  private qualiCarry = new QualiCarryTracker();
  private featureEvents = new FeatureEventTracker();
  private speedTrap = new SpeedTrapDirector();
  private sessionInfo = new SessionInfoDirector();
  private trackMap = new TrackMapDirector();
  /** 마샬 구간·중립화·사고 후보 (트랙맵·타워 황색기 띠 공통) */
  private situation = new TrackSituationEngine();
  private lastSituation: Situation | null = null;
  /** 순위표 황색기 띠를 마지막으로 본 sessionTime (해제 뒤 GREEN FLAG 띠용) */
  private yellowBandAt: number | null = null;
  private miniSectors = new MiniSectorTracker();
  gapRefresh = new GapRefresh();
  private sectors = new FastestSectorsDirector();
  private race = new RaceGraphicsDirector();
  /** 런다운 (방송 진행표): 정해진 때에 그래픽을 켜고 끈다. 운영자 조작이 이긴다 */
  private rundown = new RundownDirector();
  private lastLap = new LastLapDirector();
  private championship = new ChampionshipDirector();
  private champTower = new ChampTowerDirector();
  /** 관전 컨텍스트 (BUG-001): 기준 차가 바뀔 때마다 version이 오른다 */
  private spectator = new SpectatorContext();
  /** 서버 실행마다 다른 값: 렌더러가 다른 실행의 VM과 version을 섞어 비교하지 않게 */
  private instance = Math.random().toString(36).slice(2, 8);
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  parseErrors = 0;
  /** UDP 전달 (main.ts 라이브 모드가 넣는다, 진단용) */
  forwarder: { stats: unknown } | null = null;
  /** 게임 UDP 수신 (main.ts 라이브 모드가 넣는다). 서버가 설정의 수신 포트를 넘긴다. 목업·리플레이는 null */
  receiver: UdpReceiver | null = null;

  constructor(private readonly maxHz = 30) {
    super();
  }

  private slowTimer: NodeJS.Timeout | null = null;
  private disconnectedShown = false;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), 1000 / this.maxHz);
    // 1초마다: 패킷이 끊긴 지 5초 넘으면 깃발을 UNKNOWN으로 한 번 다시 내보내고, 배운 서킷은 가끔 파일로
    let n = 0;
    this.slowTimer = setInterval(() => {
      if (this.disconnected && !this.disconnectedShown) { this.disconnectedShown = true; this.dirty = true; }
      if (++n % 15 === 0) this.trackMap.registry.flush();
    }, 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.slowTimer) clearInterval(this.slowTimer);
    this.timer = this.slowTimer = null;
    this.trackMap.registry.flush();
  }

  /** 다음 틱에 VM을 다시 보낸다 (서킷 편집기 저장 등 패킷 밖의 변경) */
  touch(): void { this.dirty = true; }

  /** 공통 서킷 데이터 (서버가 저장 폴더를 정하고, 서킷 편집기 API가 쓴다) */
  get circuits(): CircuitRegistry { return this.trackMap.registry; }
  get trackMapDirector(): TrackMapDirector { return this.trackMap; }

  /** 마지막 패킷이 5초 넘게 전 (한 번도 안 왔으면 false: 목업·테스트에서 상태를 직접 넣는 경우) */
  get disconnected(): boolean { return this.lastPacketAt > 0 && Date.now() - this.lastPacketAt > 5000; }

  /** 트랙 상황 (마샬 구간 깃발 등). VM을 만들 때마다 한 번 */
  private updateSituation(): Situation | null {
    const s = this.view.session;
    if (!s) return (this.lastSituation = null);
    const circuit = this.trackMap.registry.get(s.trackId);
    const corners = this.trackMap.circuitCorners(this.view).filter((c) => c.dir !== 'STRAIGHT');
    const sit = this.situation.update(this.view, {
      corners, cornersVerified: this.trackMap.registry.cornersVerified(s.trackId), zoneNames: circuit?.user.zones ?? {},
      disconnected: this.disconnected, sessionPacketAt: this.view.sessionPacketAt ?? this.view.sessionTime,
    });
    this.situation.prune(this.view.sessionTime, effectiveStyle(circuit?.user.style, TRACK_STYLE).incidentMarkerDurationMs);
    return (this.lastSituation = sit);
  }

  private packets = 0;
  private lastPacketAt = 0;

  /** 진단용 (설정 창 '진단 정보') */
  stats(): { packets: number; parseErrors: number; lastPacketAgoMs: number | null; session: unknown; battle: unknown; rundown: unknown; udp: unknown; udpForward: unknown; gapRefresh: unknown; flashback: unknown; lapTimer: unknown; trackSituation: unknown } {
    const s = this.state as unknown as Record<string, any>;
    return {
      packets: this.packets,
      parseErrors: this.parseErrors,
      lastPacketAgoMs: this.lastPacketAt ? Date.now() - this.lastPacketAt : null,
      session: s.session ? { type: s.session.sessionType ?? null, trackId: s.session.trackId ?? null, totalLaps: s.session.totalLaps ?? null } : null,
      battle: this.race.diag,
      rundown: this.rundown.diag,
      udp: this.receiver?.status() ?? null,
      udpForward: this.forwarder?.stats ?? null,
      gapRefresh: this.gapRefresh.stats,
      flashback: this.flashbackDiag,
      lapTimer: this.lapTimers.diag(),
      trackSituation: this.lastSituation ? {
        stale: this.lastSituation.stale, neutral: this.lastSituation.neutral,
        zones: this.lastSituation.zones.map((z) => ({ index: z.index, start: Math.round(z.start), end: Math.round(z.end), flag: z.flag, name: z.name, nameSource: z.nameSource })),
        segments: this.lastSituation.segments.map((g) => ({ flag: g.flag, zones: g.zones, name: g.name })),
        message: this.lastSituation.message, incidents: this.lastSituation.incidents.length,
      } : null,
    };
  }

  ingest(buf: Buffer): void {
    if (this.opMode !== 'live') return; // 수동·편집 모드에서는 게임 데이터가 화면을 건드리지 않는다
    this.packets++;
    this.lastPacketAt = Date.now();
    this.disconnectedShown = false;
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

  /** 마지막으로 처리한 플래시백 번호 (state.flashback.count) */
  private flashbacksSeen = 0;
  readonly flashbackDiag = { count: 0, last: null as { from: number; to: number } | null };

  /**
   * 플래시백 (2026-12-17, VymaxCore DataEventJournal의 BranchCut 아이디어를 우리 식으로): 시계가 뒤로 가면
   * 그 뒤에 쌓인 대기열·타이머·카드는 일어나지 않은 일이 되므로 그래픽 디렉터를 새로 만든다.
   * 상태 쪽 기록(이벤트·섹터 통과·랩 완료)은 rewindState가 이미 잘랐다. 운영자 조작(타워 모드·강조·런다운·지도)은 그대로 둔다.
   */
  private checkFlashback(): void {
    const fb = this.state.flashback;
    if (fb.count === this.flashbacksSeen) return;
    this.flashbacksSeen = fb.count;
    this.flashbackDiag.count++;
    this.flashbackDiag.last = fb.from !== null && fb.to !== null ? { from: Math.round(fb.from * 10) / 10, to: Math.round(fb.to * 10) / 10 } : null;
    this.lapTimers = new LapTimerDirector();
    this.quali = new QualiGraphicsDirector();
    this.driverId = new DriverIdDirector();
    this.pitStopTimer = new PitStopTimerDirector();
    this.scPitLoss = new ScPitLossDirector();
    this.warnings = new WarningTracker();
    this.pitPhase = new PitPhaseTracker();
    this.featureEvents = new FeatureEventTracker();
    this.miniSectors = new MiniSectorTracker();
    this.race = new RaceGraphicsDirector();
    this.lastLap = new LastLapDirector();
    this.championship = new ChampionshipDirector();
    this.gapRefresh = new GapRefresh();
    this.yellowBandAt = null;
  }

  control(msg: ControlMessage): void {
    if (this.source) { this.source.control(msg); return; }
    if (this.opMode !== 'live') return;
    // 운영자 조작 기록: 런다운은 최근에 손댄 그래픽을 건드리지 않는다
    const manual: Partial<Record<ControlMessage['type'], RundownGraphic>> = { setTowerMode: 'towerMode', pitWindow: 'pitWindow', fastestSectors: 'fastestSectors', speedTrap: 'speedTrap', sessionInfo: 'sessionInfo', trackMap: 'trackMap' };
    const g = manual[msg.type];
    if (g) this.rundown.noteManual(g, this.state.sessionTime);
    this.apply(msg);
  }

  private apply(msg: ControlMessage): void {
    if (msg.type === 'setTowerMode') this.controls.mode = msg.mode;
    if (msg.type === 'highlight') this.controls.highlightCarIndex = msg.carIndex;
    if (msg.type === 'onboard') { this.controls.onboard = msg.on; if (msg.style) this.onboardStyle = msg.style; }
    if (msg.type === 'towerVisible') this.controls.towerHidden = !msg.on;
    if (msg.type === 'teamRadio') this.radio.trigger(msg.carIndex, msg.quote);
    if (msg.type === 'pitWindow') this.pitWindow.trigger(msg.on);
    if (msg.type === 'fastestSectors') this.sectors.trigger(msg.on);
    if (msg.type === 'speedTrap') this.speedTrap.trigger(msg.on);
    if (msg.type === 'championship') this.championship.trigger(msg.on);
    if (msg.type === 'champTower') this.champTower.trigger(msg.kind);
    if (msg.type === 'sessionInfo') this.sessionInfo.trigger(msg.on);
    if (msg.type === 'trackMap') this.trackMap.trigger(msg.on);
    if (msg.type === 'lapTimer') this.lapTimers.control(msg.action);
    this.dirty = true;
  }

  /** 코너 표시기: 비추는 차가 트랙 위(피트 레인·차고 아님)에서 코너 근처일 때 */
  private cornerLabel(focus: number | null): { number: string } | null {
    const lap = focus !== null ? this.view.cars[focus]?.lap : null;
    if (!lap || lap.pitStatus !== 0 || lap.driverStatus === 0 || lap.resultStatus !== 2) return null;
    const n = this.trackMap.cornerAt(this.view, lap.lapDistance);
    return n === null ? null : { number: n };
  }

  /** 런다운 한 틱: 할 일을 운영자 조작과 같은 길로 (기록은 남기지 않는다) */
  private runRundown(): void {
    const acts = this.rundown.update(this.view, sessionKind(this.view.session?.sessionType), OVERLAY_OPTIONS.rundown ?? [], this.controls.mode ?? 'auto');
    for (const a of acts) {
      if (a.graphic === 'towerMode') this.apply({ type: 'setTowerMode', mode: a.mode });
      else this.apply({ type: a.graphic, on: a.on });
    }
  }

  viewModel(): OverlayVM {
    if (this.source) return this.source.viewModel();
    this.view = this.overrides.apply(this.state);
    this.checkFlashback();
    this.runRundown();
    const hl = this.controls.highlightCarIndex;
    const focus = focusCarIndex(this.view, hl);
    // 비추는 차 위주 (사용자 2026-12-12: 관전·1인칭 모두 관련 없는 정보가 아래에 뜨면 정신없다)
    const only = OVERLAY_OPTIONS.focusOnly ? focus : null;
    const ctx = this.spectator.update(focus, this.view.sessionTime, this.view.sessionUID);
    const { battle, ...race } = this.race.build(this.view, focus, OVERLAY_OPTIONS.duelStyle !== 'classic', only !== null, ctx);
    this.miniSectors.update(this.view);
    const tower = buildTower(this.view, this.controls, this.warnings.update(this.view), this.pitPhase.update(this.view), this.race.stewardsState(this.view.sessionTime), this.qualiCarry.update(this.view), this.featureEvents.update(this.view));
    // 챔피언십 표 (포메이션 랩·세이프티카 자동, 운영자): 순위표 행 대신 그린다
    tower.champ = this.champTower.build(this.view, CURRENT_SETTINGS.championship);
    if (tower.champ) { tower.feature = null; tower.battle = null; }
    // 간격은 차마다 계측 구간을 지날 때만 새로 쓴다 (아부다비 실측: 줄마다 약 3–4초)
    this.gapRefresh.apply(this.view, tower);
    const sit = this.updateSituation();
    // 황색기 띠의 위치 문구는 트랙 상황 엔진 것 (사용자 확정 코너가 있으면 'SECTOR 2 — TURN 7', 없으면 섹터). 판정(띠를 띄울지)은 그대로
    if (tower.status?.kind === 'yellowFlag' && sit?.message && !sit.stale) tower.status = { ...tower.status, label: sit.message.label, sublabel: sit.message.sublabel };
    // 중계 문구 선택 (2026 아부다비 실측: 아래 줄 'TRACK HAZARD')
    if (tower.status?.kind === 'yellowFlag' && TRACK_STYLE.towerYellowText === 'hazard') tower.status = { ...tower.status, sublabel: 'TRACK HAZARD' };
    // 황색기가 풀리면 잠깐 GREEN FLAG / TRACK CLEAR (2025 호주 실측 #2BA919). 유지 시간은 영상에서 못 잼 → 추정 4초
    const now = this.view.sessionTime;
    if (tower.status?.kind === 'yellowFlag') this.yellowBandAt = now;
    else if (this.yellowBandAt !== null) {
      const dt = now - this.yellowBandAt;
      if (!tower.status && TRACK_STYLE.showGreenFlagTransition && !sit?.stale && dt >= 0 && dt <= GREEN_FLAG_BAND_SEC) tower.status = { kind: 'greenFlag', label: 'GREEN FLAG', sublabel: 'TRACK CLEAR', estimated: false };
      else if (tower.status || dt < 0 || dt > GREEN_FLAG_BAND_SEC) this.yellowBandAt = null;
    }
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
    const lapTimers = this.lapTimers.build(this.view, hl, only, OVERLAY_OPTIONS.focusOnly, idBusy === null ? -Infinity : idBusy + 1);
    const bottomBusy = !!(race.battleCard || race.batteryDuel || race.battleForecast || lapTimers.slots.length > 0);
    const driverId = this.driverId.build(this.view, focus, !!this.controls.onboard && style !== 'box', bottomBusy);
    const idEnd = this.driverId.endsAt();
    if (driverId && idEnd !== null) this.race.reserveBottom(idEnd + 1);
    // LAST LAP 비교 카드도 하단 가운데: 비어 있을 때만 뜨고, 떠 있는 동안(+1초) 배틀 그래픽은 기다린다
    const lastLapVm = this.lastLap.build(this.view, focus, bottomBusy || !!driverId);
    const llEnd = this.lastLap.endsAt();
    if (lastLapVm && llEnd !== null) this.race.reserveBottom(llEnd + 1);
    // 리그 순위 카드도 하단 가운데 (운영자·런다운이 띄운다). 다른 하단 그래픽이 있으면 안 뜬다
    const champ = this.championship.build(this.view, CURRENT_SETTINGS.championship, focus, bottomBusy || !!driverId || !!lastLapVm);
    const chEnd = this.championship.endsAt();
    if (champ && chEnd !== null) this.race.reserveBottom(chEnd + 1);
    const vm: OverlayVM = {
      sessionTime: this.view.sessionTime,
      context: { instance: this.instance, version: ctx.version, focus: ctx.focus },
      tower,
      corner: this.cornerLabel(focus),
      lapTimers,
      driverId,
      ...this.quali.build(this.view, hl ?? focus, only !== null),
      ...this.onboard.build(this.view, hl, this.controls.onboard ?? false, style, () => this.trackMap.outlinePath(this.view), (ci) => this.trackMap.haloTurn(this.view, ci), (i) => this.miniSectors.colors(i)),
      ...race,
      timeNotice: null,
      lastLap: lastLapVm,
      championship: champ,
      teamRadio: this.radio.build(this.view),
      pitWindow: this.pitWindow.build(this.view),
      pitStopTimer: null,
      scPitLoss: null,
      fastestSectors: this.sectors.build(this.view),
      speedTrap: this.speedTrap.build(this.view),
      sessionInfo: this.sessionInfo.build(this.view),
      trackMap: this.trackMap.build(this.view, hl, sit, { disconnected: this.disconnected, battle: tower.battle?.carIndexes ?? [] }),
    };
    vm.pitStopTimer = this.pitStopTimer.build(this.view, only);
    vm.scPitLoss = this.scPitLoss.build(this.view, !!vm.pitStopTimer?.length);
    // 런다운 남은 시간 알림: LAPS TO GO·상단 배너가 없을 때만 같은 자리에
    if (!vm.lapsToGo && !vm.topBanner) vm.timeNotice = this.rundown.timeNotice();
    // 세션별 표시 설정 (설정 앱 '세션별 그래픽'): 꺼진 세션에서는 그 그래픽을 비운다
    const kind = sessionKind(this.view.session?.sessionType);
    if (kind) {
      const out = vm as unknown as Record<string, unknown>;
      for (const g of SESSION_GRAPHICS) {
        if (SESSION_SHOW[g.id]?.[kind] !== false) continue;
        for (const f of g.fields) out[f] = f === 'lapTimers' ? { ...vm.lapTimers, slots: [] } : null;
      }
    }
    // 드라이버 소개 자막은 아래쪽 가운데가 비어 있을 때만 (배틀 카드·랩 타이머와 같은 자리)
    if (vm.battleCard || vm.batteryDuel || vm.battleForecast || vm.lapTimers.slots.length > 0) { vm.driverId = null; vm.sessionInfo = null; vm.lastLap = null; vm.championship = null; }
    if (vm.lastLap || vm.championship) vm.sessionInfo = null;
    // 오른쪽 아래도 한 번에 하나 (몬자 레이스 게임 녹화 f_00229: 피트 타이머와 LIVE SPEED가 겹침). 피트 타이머·SC 손실 박스가 먼저
    if (vm.pitStopTimer || vm.scPitLoss) vm.liveSpeed = null;
    return vm;
  }

  /** /tracker/ 전체 화면용 (서버가 그 페이지 연결에만 붙여 보낸다) */
  trackerVM(): TrackerVM | null {
    if (this.source) return this.source.trackerVM();
    const s = this.view.session;
    const c = s ? this.trackMap.registry.get(s.trackId) : null;
    const calib = c?.user.tracker ?? null;
    return {
      map: this.trackMap.build(this.view, this.controls.highlightCarIndex, this.lastSituation, { tracker: true, disconnected: this.disconnected }),
      art: s ? TRACK_ART[s.trackId] ?? null : null,
      circuitId: c?.id ?? null,
      trackId: s?.trackId ?? null,
      calibrated: !!calib,
      calib: calib ?? TRACKER.defaultCalib,
    };
  }

  flush(): void {
    if (this.source) {
      // 수동 모드는 경기 시계가 스스로 흐르므로 매 틱 보낸다. 바뀐 것이 없어도 보낸다:
      // 렌더러는 3초 동안 새 데이터가 없으면 연결이 끊긴 것으로 보고 그래픽을 내리고, 순위표 배틀·등장 단계는 다시 그려질 때 넘어간다
      this.emit('vm', this.source.viewModel());
      return;
    }
    if (this.opMode !== 'live' || !this.dirty) return;
    this.dirty = false;
    this.emit('vm', this.viewModel());
  }

  get mode(): OperatingMode { return this.opMode; }

  /**
   * 운영 모드를 바꾼다. 이전 모드가 쌓아 둔 것을 하나도 남기지 않는다:
   * 상태·타이머·대기열·관전 차·배틀·벌점 기록·운영자 조작을 모두 새로 만들고, 이전 공급자는 dispose 한다.
   * 배운 서킷(registry)과 UDP 소켓·UDP 전달은 그대로 둔다 (전달은 모드와 무관하게 이어져야 하고, 다시 실시간으로 돌아오면 바로 받는다).
   */
  setMode(mode: OperatingMode, source: VmSource | null = null): void {
    this.source?.dispose();
    this.opMode = mode;
    this.source = mode === 'manual' ? source : null;
    this.resetLive();
    this.overrides.attach(mode === 'live'); // 팀·이름 표를 이 모드의 것으로
    this.source?.activate();
    this.emit('mode', mode);
    this.touch();
  }

  /** 실시간 모드의 상태와 그래픽 로직을 처음 켰을 때처럼 만든다 */
  private resetLive(): void {
    const registry = this.trackMap.registry;
    this.state = this.view = createRaceState();
    this.controls = { ...defaultTowerControls };
    this.lapTimers = new LapTimerDirector();
    this.quali = new QualiGraphicsDirector();
    this.onboard = new OnboardDirector();
    this.driverId = new DriverIdDirector();
    this.onboardStyle = null;
    this.radio = new TeamRadioDirector();
    this.pitWindow = new PitWindowDirector();
    this.pitStopTimer = new PitStopTimerDirector();
    this.scPitLoss = new ScPitLossDirector();
    this.warnings = new WarningTracker();
    this.pitPhase = new PitPhaseTracker();
    this.qualiCarry = new QualiCarryTracker();
    this.featureEvents = new FeatureEventTracker();
    this.speedTrap = new SpeedTrapDirector();
    this.sessionInfo = new SessionInfoDirector();
    this.trackMap = new TrackMapDirector(registry);
    this.situation = new TrackSituationEngine();
    this.lastSituation = null;
    this.yellowBandAt = null;
    this.miniSectors = new MiniSectorTracker();
    this.gapRefresh = new GapRefresh();
    this.sectors = new FastestSectorsDirector();
    this.race = new RaceGraphicsDirector();
    this.rundown = new RundownDirector();
    this.lastLap = new LastLapDirector();
    this.championship = new ChampionshipDirector();
    this.champTower = new ChampTowerDirector();
    this.spectator = new SpectatorContext();
    this.instance = Math.random().toString(36).slice(2, 8); // 이전 모드의 VM과 섞이지 않게
    this.flashbacksSeen = 0;
    this.lastPacketAt = 0;
    this.disconnectedShown = false;
  }
}
