import { sanitizeDrivers, setDriverTable, type DriverEntry } from './logic/driverTable.ts';
import { DEFAULT_CHAMPIONSHIP, sanitizeChampionship, type ChampionshipSetting } from './logic/championship.ts';
/**
 * 사용자 설정 (설정 창에서 바꾼다). 에셋 폴더의 settings.json 에 저장되고, 바뀌면 바로 엔진·렌더러에 반영된다.
 * 에셋 폴더는 .gitignore 되어 있어 저장소에는 올라가지 않는다.
 */
import type { UdpForwardSetting } from './udp/forward.ts';
import { DEFAULT_UDP_PORT, isUdpPort } from './udp/receiver.ts';
import { DEFAULT_RUNDOWN, sanitizeRundown, type RundownEntry } from './logic/rundown.ts';
import { LAP_TIMER_FIELDS, LAP_TIMER_MODES, LAP_TIMER_POLICY, LAP_TIMER_PRESETS, type LapTimerExposure, type LapTimerMode } from './logic/lapTimerPolicy.ts';
import { TRACK_STYLE, TRACK_STYLE_DEFAULT, sanitizeStyle, type TrackStyle } from './logic/trackStyle.ts';
import fs from 'node:fs';
import path from 'node:path';
import { STEWARDS } from './logic/raceGraphics.ts';
import { SC_PIT_LOSS_OPTS } from './logic/scPitLoss.ts';
import { TEAMS } from './shared/teams.ts';
import { BATTLE_POLICY, CUSTOM_DEFAULT, policyFor, type BattleFrequency, type BattlePolicy } from './logic/battlePolicy.ts';

export interface OverlaySettings {
  /** 타워 머리 글자 */
  text: {
    /** F1 로고 옆 두 줄 (기본 'FIA Formula 1' / 'World Championship') */
    fiaLine1: string;
    fiaLine2: string;
    /** ™ 표시 */
    trademark: boolean;
    /** 방송 로고 그림이 없을 때 쓰는 글자 로고 */
    wordmark: string;
    wordmarkSub: string;
  };
  graphics: {
    /** 페널티 연출: 조사 중 → 결과 */
    stewards: boolean;
    verdictSec: number;
    collisionWindowSec: number;
    /** 세이프티카 중 'PIT STOPS +12s' 박스 */
    scPitLoss: boolean;
  };
  /** 팀 색 덮어쓰기 (teamKey → #RRGGBB). 비우면 기본 색 */
  /** 드라이버 이름·번호·약자 표 (driverTable.ts) */
  drivers: DriverEntry[];
  /** 리그 순위 (LIVE DRIVERS' CHAMPIONSHIP) */
  championship: ChampionshipSetting;
  teamColors: Record<string, string>;
  /** 팀 이름 바꾸기 (2026-12-17 사용자): name = 순위표·짧은 이름, card = 카드 팀 줄·컨스트럭터 순위의 긴 이름. 비우면 기본 */
  teamNames: Record<string, { name?: string; card?: string }>;
  /** 그래픽 묶음별 표시·위치·크기 (1920×1080 기준 px) */
  layout: Record<string, LayoutItem>;
  /** 그래픽별 모양 선택 */
  options: OverlayOptions;
  /** 그래픽별로 어느 세션에서 띄울지 (SESSION_GRAPHICS id → 연습·예선·레이스) */
  sessions: Record<string, SessionShow>;
  network: NetworkSetting;
}

export interface NetworkSetting {
  /** 게임 텔레메트리(UDP)를 받는 포트. 게임 설정의 UDP Port와 같아야 한다 (src/udp/receiver.ts) */
  udpPort: number;
}

export type SessionKind = 'practice' | 'quali' | 'race';
export type SessionShow = Record<SessionKind, boolean>;

/**
 * 세션별로 띄울 그래픽. fields = OverlayVM 키. 기본값은 실제 중계 기준:
 * 랩 타이머·결과 카드·베스트 섹터는 연습·예선(카타르 퀄리, 브라질 FP2·FP3), 배틀·피트·LAPS TO GO는 레이스(라스베이거스·멕시코·중국).
 */
export const SESSION_GRAPHICS: { id: string; label: string; fields: string[]; def: SessionShow }[] = [
  { id: 'lapTimer', label: '랩 타이머', fields: ['lapTimers'], def: { practice: true, quali: true, race: false } },
  { id: 'resultCard', label: '랩 결과 카드', fields: ['resultCard'], def: { practice: true, quali: true, race: false } },
  { id: 'sectorFlag', label: '베스트 섹터 플래그', fields: ['sectorFlag'], def: { practice: true, quali: true, race: false } },
  { id: 'fastestSectors', label: 'FASTEST SECTORS', fields: ['fastestSectors'], def: { practice: true, quali: true, race: false } },
  { id: 'battle', label: '배틀 카드·배터리 막대·배틀 예고', fields: ['battleCard', 'batteryDuel', 'battleForecast'], def: { practice: false, quali: false, race: true } },
  { id: 'pitStopTimer', label: '피트박스 타이머·SC 피트 손실', fields: ['pitStopTimer', 'scPitLoss'], def: { practice: false, quali: false, race: true } },
  { id: 'pitWindow', label: 'PIT WINDOW', fields: ['pitWindow'], def: { practice: false, quali: false, race: true } },
  { id: 'lapsToGo', label: 'LAPS TO GO', fields: ['lapsToGo'], def: { practice: false, quali: false, race: true } },
  { id: 'timeNotice', label: '런다운 남은 시간 알림 (N MINUTES TO GO)', fields: ['timeNotice'], def: { practice: true, quali: true, race: true } },
  { id: 'lastLap', label: 'LAST LAP 비교 카드', fields: ['lastLap'], def: { practice: false, quali: false, race: true } },
  { id: 'championship', label: '리그 순위 카드', fields: ['championship'], def: { practice: false, quali: false, race: true } },
  { id: 'driverId', label: '드라이버 소개 자막', fields: ['driverId'], def: { practice: true, quali: true, race: true } },
  { id: 'telemetry', label: '텔레메트리 HUD (헤일로·속도 상자)', fields: ['halo', 'liveSpeed'], def: { practice: true, quali: true, race: true } },
  { id: 'topBanner', label: '상단 알림 배너', fields: ['topBanner'], def: { practice: true, quali: true, race: true } },
  { id: 'teamRadio', label: '팀 라디오', fields: ['teamRadio'], def: { practice: true, quali: true, race: true } },
  { id: 'trackMap', label: '트랙맵', fields: ['trackMap'], def: { practice: true, quali: true, race: true } },
  { id: 'speedTrap', label: '스피드 트랩', fields: ['speedTrap'], def: { practice: true, quali: true, race: true } },
  { id: 'sessionInfo', label: '세션 정보', fields: ['sessionInfo'], def: { practice: true, quali: true, race: true } },
];

/** 엔진이 읽는 세션별 표시 (applySettings 가 바꾼다) */
export const SESSION_SHOW: Record<string, SessionShow> = Object.fromEntries(SESSION_GRAPHICS.map((g) => [g.id, { ...g.def }]));

/** 게임 sessionType → 연습·예선·레이스 (0 = 모름 → null) */
export function sessionKind(t: number | undefined): SessionKind | null {
  if (t === undefined || t === 0) return null;
  if (t >= 1 && t <= 4) return 'practice';
  if (t >= 15 && t <= 17) return 'race';
  return 'quali';
}

export interface LayoutItem { on: boolean; x: number; y: number; scale: number }

export interface OverlayOptions {
  /** 연습 주행 랩 타이머: 예선처럼 가운데 칸들 / 오른쪽 붙임 (브라질 FP2) */
  practiceLapTimer: 'columns' | 'right';
  /** 온보드 켤 때 기본 계기 */
  onboardStyle: 'halo' | 'halo2' | 'box';
  /** 배틀 아래쪽 그래픽: 배터리 막대 / 중국 GP 카드 / 예전 배틀 카드 */
  duelStyle: 'battery' | 'china' | 'classic';
  /** 리더·카드 사진을 얼마나 위쪽(상반신)으로 자를지. 1 = 그대로 */
  photoBust: number;
  /** 아래쪽 그래픽은 비추는 차(관전 차·플레이어 차) 위주: 배틀은 그 차가 낀 것만, 피트 타이머는 그 차만, 랩 타이머는 그 차가 플라잉 랩이면 다른 차를 새로 띄우지 않음 */
  focusOnly: boolean;
  /** 배틀 그래픽 빈도 (베타 피드백 2026-12-16). 기존 설정 파일에 없으면 normal */
  battleFrequency: BattleFrequency;
  /** CUSTOM일 때 쓰는 값 (ms) */
  battleCustom: BattleCustom;
  /** 연습·예선 하단 랩 타이머 표시 모드 (2026-12-16 방송 연출). 기존 설정 파일에 없으면 broadcast */
  lapTimerMode: LapTimerMode;
  /** 세션 종류별 노출 설정 (쿨타임·유지 시간 등) */
  lapTimerPractice: LapTimerExposure;
  lapTimerQuali: LapTimerExposure;
  /** 트랙맵·헤일로 코너·마샬 구간 전역 표시 설정 (서킷별 덮어쓰기는 circuits/<id>.json) */
  trackMapStyle: TrackStyle;
  /** 런다운 (방송 진행표): 정해진 때에 띄울 그래픽 (src/logic/rundown.ts) */
  rundown: RundownEntry[];
  /** 받은 게임 UDP를 다른 프로그램(SimHub 등)으로 그대로 전달 (src/udp/forward.ts) */
  udpForward: UdpForwardSetting;
  /** 오른쪽 위 방송사 로고 (F1 TV 중계 실측 자리). brand/channel-logo.png를 올리면 그 그림이 우선 */
  channelLogo: ChannelLogo;
}

export const CHANNEL_LOGOS = ['off', 'f1tv', 'f1', 'espn', 'espnWhite', 'sky'] as const;
export type ChannelLogo = (typeof CHANNEL_LOGOS)[number];

export type BattleCustom = Pick<BattlePolicy, 'detectGapMs' | 'detectHoldMs' | 'exitGapMs' | 'exitHoldMs' | 'displayMs' | 'globalCooldownMs' | 'sameCooldownMs' | 'duelMaxMs' | 'duelPairCooldownMs'>;
/** CUSTOM 칸: 설정 창이 이 목록으로 입력칸을 만든다 (min/max ms) */
export const BATTLE_CUSTOM_FIELDS: { key: keyof BattleCustom; label: string; min: number; max: number; step: number }[] = [
  { key: 'detectGapMs', label: '배틀 감지 간격', min: 200, max: 3000, step: 100 },
  { key: 'detectHoldMs', label: '감지 유지 시간', min: 0, max: 20000, step: 500 },
  { key: 'exitGapMs', label: '배틀 종료 간격', min: 300, max: 5000, step: 100 },
  { key: 'exitHoldMs', label: '종료 유지 시간', min: 0, max: 20000, step: 500 },
  { key: 'displayMs', label: '타워 배틀 최대 표시 (0 = 끝날 때까지)', min: 0, max: 120000, step: 1000 },
  { key: 'globalCooldownMs', label: '전체 쿨타임', min: 0, max: 600000, step: 1000 },
  { key: 'sameCooldownMs', label: '같은 배틀 쿨타임', min: 0, max: 1200000, step: 1000 },
  { key: 'duelMaxMs', label: '배터리 카드 최대 표시', min: 5000, max: 120000, step: 1000 },
  { key: 'duelPairCooldownMs', label: '배터리 카드 같은 쌍 쿨타임', min: 0, max: 600000, step: 1000 },
];
const customOf = (p: BattlePolicy): BattleCustom => Object.fromEntries(BATTLE_CUSTOM_FIELDS.map((f) => [f.key, p[f.key]])) as BattleCustom;

/** 설정 창 '배치'에서 옮길 수 있는 그래픽 묶음. sel = 렌더러의 요소 id */
export const LAYOUT_GROUPS: { id: string; label: string; sel: string[]; box: [number, number, number, number] }[] = [
  { id: 'tower', label: '순위표', sel: ['tower'], box: [92, 44, 245, 990] },
  { id: 'lapTimer', label: '랩 타이머·결과 카드', sel: ['lapTimers', 'resultCard'], box: [388, 880, 1144, 150] },
  { id: 'banners', label: '알림 배너 (리더·페널티·패스티스트 랩·섹터)', sel: ['topBanner', 'sectorFlag'], box: [380, 30, 1160, 110] },
  { id: 'lapsToGo', label: 'LAPS TO GO', sel: ['lapsToGo'], box: [796, 45, 329, 63] }, // 실제 위치 (화면 가운데). 예전 값 1540은 오른쪽이라 배치 화면 표시가 실제와 달랐다
  { id: 'pitTimer', label: '피트박스 타이머·SC 피트 손실', sel: ['pitStopTimer', 'scPitLoss'], box: [1583, 495, 247, 538] },
  // 헤일로와 속도 상자는 따로 옮긴다: 한 묶음일 때 헤일로를 내리면 속도 상자도 같이 내려가 MPH 줄이 화면 밖으로 잘렸다 (게임 녹화 2건, 약 127px)
  { id: 'telemetry', label: '헤일로 HUD', sel: ['halo'], box: [700, 300, 780, 460] },
  { id: 'liveSpeed', label: 'LIVE SPEED 상자', sel: ['liveSpeed'], box: [1586, 752, 244, 214] },
  { id: 'battle', label: '배틀 카드·배터리 막대', sel: ['battleCard', 'batteryDuel', 'batteryBar', 'battleForecast'], box: [438, 900, 1050, 140] },
  { id: 'lastLap', label: 'LAST LAP 비교 카드', sel: ['lastLap'], box: [457, 862, 1008, 173] },
  { id: 'championship', label: '리그 순위 카드', sel: ['championship'], box: [525, 860, 871, 175] },
  { id: 'driverId', label: '드라이버 소개 자막', sel: ['driverId'], box: [587, 901, 403, 133] },
  { id: 'trackMap', label: '트랙맵', sel: ['trackMap'], box: [1460, 190, 385, 255] },
  { id: 'corner', label: '코너 표시기 (TURN 번호)', sel: ['cornerLabel'], box: [1652, 980, 116, 40] },
  { id: 'teamRadio', label: '팀 라디오', sel: ['teamRadio'], box: [1584, 464, 255, 336] },
  { id: 'info', label: '정보 카드 (피트 창·섹터 최고·스피드 트랩·세션 정보)', sel: ['pitWindow', 'fastestSectors', 'speedTrap', 'sessionInfo'], box: [560, 260, 800, 500] },
];

/** 엔진이 읽는 모양 선택 (applySettings 가 바꾼다) */
/** 엔진이 읽는 설정 일부 (applySettings가 바꾼다) */
export const CURRENT_SETTINGS: { championship: ChampionshipSetting; network: NetworkSetting } = { championship: DEFAULT_CHAMPIONSHIP, network: { udpPort: DEFAULT_UDP_PORT } };
export const OVERLAY_OPTIONS: OverlayOptions = { practiceLapTimer: 'columns', onboardStyle: 'halo', duelStyle: 'battery', photoBust: 0.9, focusOnly: true, battleFrequency: 'normal', battleCustom: customOf(CUSTOM_DEFAULT), lapTimerMode: 'broadcast', lapTimerPractice: { ...LAP_TIMER_PRESETS.practice }, lapTimerQuali: { ...LAP_TIMER_PRESETS.quali }, trackMapStyle: { ...TRACK_STYLE_DEFAULT }, rundown: DEFAULT_RUNDOWN.map((e) => ({ ...e })), udpForward: { on: false, targets: '127.0.0.1:20778' }, channelLogo: 'f1tv' };

export const DEFAULT_SETTINGS: OverlaySettings = {
  text: { fiaLine1: 'FIA Formula 1', fiaLine2: 'World Championship', trademark: true, wordmark: 'MINION', wordmarkSub: 'RACE OVERLAY' },
  graphics: { stewards: true, verdictSec: 20, collisionWindowSec: 10, scPitLoss: true },
  teamColors: {},
  teamNames: {},
  drivers: [],
  championship: DEFAULT_CHAMPIONSHIP,
  layout: Object.fromEntries(LAYOUT_GROUPS.map((g) => [g.id, { on: true, x: 0, y: 0, scale: 1 }])),
  options: { ...OVERLAY_OPTIONS, battleCustom: { ...OVERLAY_OPTIONS.battleCustom }, lapTimerPractice: { ...LAP_TIMER_PRESETS.practice }, lapTimerQuali: { ...LAP_TIMER_PRESETS.quali }, trackMapStyle: { ...TRACK_STYLE_DEFAULT }, rundown: DEFAULT_RUNDOWN.map((e) => ({ ...e })), udpForward: { on: false, targets: '127.0.0.1:20778' }, channelLogo: 'f1tv' },
  sessions: Object.fromEntries(SESSION_GRAPHICS.map((g) => [g.id, { ...g.def }])),
  network: { udpPort: DEFAULT_UDP_PORT },
};

const DEFAULT_TEAM_COLORS: Record<string, string> = Object.fromEntries(Object.values(TEAMS).map((t) => [t.key, t.color]));
const DEFAULT_TEAM_NAMES: Record<string, { name: string; card: string | undefined }> = Object.fromEntries(Object.values(TEAMS).map((t) => [t.key, { name: t.name, card: t.cardName }]));

const str = (v: unknown, def: string, max = 40) => (typeof v === 'string' ? v.slice(0, max) : def);
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
const pick = <T extends string>(v: unknown, def: T, ok: readonly T[]): T => (ok.includes(v as T) ? (v as T) : def);
const num = (v: unknown, def: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

function exposureOf(raw: unknown, def: LapTimerExposure): LapTimerExposure {
  const c = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out = { ...def } as Record<string, number | boolean>;
  for (const f of LAP_TIMER_FIELDS) {
    out[f.key] = f.kind === 'bool' ? bool(c[f.key], def[f.key] as boolean) : Math.round(num(c[f.key], def[f.key] as number, f.min!, f.max!));
  }
  return out as unknown as LapTimerExposure;
}

/** 아무 JSON이나 받아 형식에 맞는 설정으로 고친다 (모르는 값은 버리고, 빠진 값은 기본값) */
export function sanitizeSettings(raw: unknown): OverlaySettings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, any>;
  const t = (r.text ?? {}) as Record<string, unknown>;
  const g = (r.graphics ?? {}) as Record<string, unknown>;
  const o = (r.options ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const teamColors: Record<string, string> = {};
  if (typeof r.teamColors === 'object' && r.teamColors !== null) {
    for (const [k, v] of Object.entries(r.teamColors as Record<string, unknown>)) {
      if (k in DEFAULT_TEAM_COLORS && typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) teamColors[k] = v.toUpperCase();
    }
  }
  const teamNames: Record<string, { name?: string; card?: string }> = {};
  if (typeof r.teamNames === 'object' && r.teamNames !== null) {
    const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) : '');
    for (const [k, v] of Object.entries(r.teamNames as Record<string, unknown>)) {
      if (!(k in DEFAULT_TEAM_NAMES) || typeof v !== 'object' || v === null) continue;
      const name = clean((v as Record<string, unknown>).name), card = clean((v as Record<string, unknown>).card);
      if (name || card) teamNames[k] = { ...(name ? { name } : {}), ...(card ? { card } : {}) };
    }
  }
  return {
    text: {
      fiaLine1: str(t.fiaLine1, d.text.fiaLine1),
      fiaLine2: str(t.fiaLine2, d.text.fiaLine2),
      trademark: bool(t.trademark, d.text.trademark),
      wordmark: str(t.wordmark, d.text.wordmark, 16),
      wordmarkSub: str(t.wordmarkSub, d.text.wordmarkSub, 24),
    },
    graphics: {
      stewards: bool(g.stewards, d.graphics.stewards),
      verdictSec: num(g.verdictSec, d.graphics.verdictSec, 3, 120),
      collisionWindowSec: num(g.collisionWindowSec, d.graphics.collisionWindowSec, 1, 60),
      scPitLoss: bool(g.scPitLoss, d.graphics.scPitLoss),
    },
    teamColors,
    teamNames,
    drivers: sanitizeDrivers(r.drivers),
    championship: sanitizeChampionship(r.championship),
    layout: Object.fromEntries(LAYOUT_GROUPS.map((gr) => {
      const it = ((r.layout ?? {}) as Record<string, any>)[gr.id] ?? {};
      return [gr.id, { on: bool(it.on, true), x: Math.round(num(it.x, 0, -1920, 1920)), y: Math.round(num(it.y, 0, -1080, 1080)), scale: Math.round(num(it.scale, 1, 0.4, 2) * 100) / 100 }];
    })),
    options: {
      practiceLapTimer: pick(o.practiceLapTimer, d.options.practiceLapTimer, ['columns', 'right'] as const),
      onboardStyle: pick(o.onboardStyle, d.options.onboardStyle, ['halo', 'halo2', 'box'] as const),
      duelStyle: pick(o.duelStyle, d.options.duelStyle, ['battery', 'china', 'classic'] as const),
      photoBust: Math.round(num(o.photoBust, d.options.photoBust, 0.5, 1.2) * 100) / 100,
      focusOnly: bool(o.focusOnly, d.options.focusOnly),
      battleFrequency: pick(o.battleFrequency, d.options.battleFrequency, ['off', 'low', 'normal', 'high', 'custom'] as const),
      battleCustom: (() => {
        const c = (typeof o.battleCustom === 'object' && o.battleCustom !== null ? o.battleCustom : {}) as Record<string, unknown>;
        const out = Object.fromEntries(BATTLE_CUSTOM_FIELDS.map((f) => [f.key, Math.round(num(c[f.key], d.options.battleCustom[f.key], f.min, f.max))])) as BattleCustom;
        if (out.exitGapMs < out.detectGapMs) out.exitGapMs = out.detectGapMs; // 히스테리시스: 종료 간격은 감지 간격 이상
        return out;
      })(),
      lapTimerMode: pick(o.lapTimerMode, d.options.lapTimerMode, LAP_TIMER_MODES),
      lapTimerPractice: exposureOf(o.lapTimerPractice, LAP_TIMER_PRESETS.practice),
      lapTimerQuali: exposureOf(o.lapTimerQuali, LAP_TIMER_PRESETS.quali),
      // 2026-12-17 실측으로 기본값이 바뀌어 키 이름을 새로 (예전 trackStyle 값은 읽지 않음)
      trackMapStyle: sanitizeStyle(o.trackMapStyle, false),
      rundown: sanitizeRundown(o.rundown),
      channelLogo: pick(o.channelLogo, d.options.channelLogo, CHANNEL_LOGOS),
      udpForward: (() => { const u = (typeof o.udpForward === 'object' && o.udpForward !== null ? o.udpForward : {}) as Record<string, unknown>; return { on: bool(u.on, false), targets: str(u.targets, d.options.udpForward.targets, 200) }; })(),
    },
    sessions: Object.fromEntries(SESSION_GRAPHICS.map((gr) => {
      const it = ((r.sessions ?? {}) as Record<string, any>)[gr.id] ?? {};
      return [gr.id, { practice: bool(it.practice, gr.def.practice), quali: bool(it.quali, gr.def.quali), race: bool(it.race, gr.def.race) }];
    })),
    network: { udpPort: isUdpPort(r.network?.udpPort) ? r.network.udpPort : d.network.udpPort },
  };
}

export function settingsFile(assetsDir: string): string {
  return path.join(assetsDir, 'settings.json');
}

export function loadSettings(assetsDir: string): OverlaySettings {
  try {
    return sanitizeSettings(JSON.parse(fs.readFileSync(settingsFile(assetsDir), 'utf8')));
  } catch {
    return sanitizeSettings({});
  }
}

export function saveSettings(assetsDir: string, s: OverlaySettings): void {
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(settingsFile(assetsDir), JSON.stringify(s, null, 2));
}

/** 엔진 쪽 값에 반영한다 (렌더러 쪽 글자는 서버가 'settings' 메시지로 보낸다) */
export function applySettings(s: OverlaySettings): void {
  STEWARDS.enabled = s.graphics.stewards;
  STEWARDS.verdictMs = s.graphics.verdictSec * 1000;
  STEWARDS.collisionPenaltyWindowMs = s.graphics.collisionWindowSec * 1000;
  SC_PIT_LOSS_OPTS.enabled = s.graphics.scPitLoss;
  Object.assign(OVERLAY_OPTIONS, s.options);
  setDriverTable(s.drivers);
  CURRENT_SETTINGS.championship = s.championship;
  CURRENT_SETTINGS.network = { ...s.network };
  Object.assign(BATTLE_POLICY, policyFor(s.options.battleFrequency, s.options.battleCustom));
  LAP_TIMER_POLICY.mode = s.options.lapTimerMode;
  LAP_TIMER_POLICY.practice = { ...s.options.lapTimerPractice };
  LAP_TIMER_POLICY.quali = { ...s.options.lapTimerQuali };
  Object.assign(TRACK_STYLE, s.options.trackMapStyle);
  for (const g of SESSION_GRAPHICS) SESSION_SHOW[g.id] = { ...(s.sessions[g.id] ?? g.def) };
  for (const [key, def] of Object.entries(DEFAULT_TEAM_COLORS)) {
    const t = TEAMS[key];
    if (t) t.color = s.teamColors[key] ?? def;
  }
  for (const [key, def] of Object.entries(DEFAULT_TEAM_NAMES)) {
    const t = TEAMS[key]; if (!t) continue;
    const o = s.teamNames[key];
    t.name = o?.name ?? def.name;
    // 짧은 이름만 바꾸면 카드에도 그 이름을 쓴다 (기본 긴 이름이 옛 이름으로 남지 않게)
    t.cardName = o?.card ?? (o?.name ? undefined : def.card);
    t.custom = !!(o?.name || o?.card);
  }
}

export function defaultTeamNames(): Record<string, { name: string; card: string | undefined }> {
  return Object.fromEntries(Object.entries(DEFAULT_TEAM_NAMES).map(([k, v]) => [k, { ...v }]));
}

export function defaultTeamColors(): Record<string, string> {
  return { ...DEFAULT_TEAM_COLORS };
}
