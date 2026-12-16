/**
 * 연습·예선 하단 랩 타이머 방송 연출 정책 (2026-12-16 'Broadcast Director — Practice & Qualifying Lap Timer').
 *
 * 배틀 노출 정책(battlePolicy.ts)과 같은 생각: '플라잉 랩이다'가 곧 '그래픽을 띄운다'가 아니다.
 * 랩마다 방송 중요도 점수를 매기고(EDITORIAL_WEIGHTS), 모드의 기준 점수를 넘을 때만 띄운다.
 * 노출 쿨타임은 세션 종류별 프리셋(PRACTICE / QUALI)이고 설정 창 '랩 타이머' 페이지에서 바꾼다.
 */

/**
 * off: 자동 표시 없음 / conservative: 아주 중요한 랩만 / broadcast(기본): 비추는 차의 의미 있는 랩 /
 * frequent: 예전 동작(플라잉 랩을 시작한 차를 최대 3칸까지) / player: 플레이어 차를 매 랩 HUD처럼 /
 * manual: 운영자가 강조한 차만
 */
export type LapTimerMode = 'off' | 'conservative' | 'broadcast' | 'frequent' | 'player' | 'manual';
export const LAP_TIMER_MODES: LapTimerMode[] = ['off', 'conservative', 'broadcast', 'frequent', 'player', 'manual'];

export interface LapTimerExposure {
  /** 이 세션 종류에서 랩 타이머를 쓰는지 (practiceLapTimerEnabled / qualifyingLapTimerEnabled) */
  enabled: boolean;
  /** 같은 드라이버를 다시 띄우기까지 (이 안에서는 중요 랩만, 점수 -30) */
  sameDriverCooldownMs: number;
  /** 랩 타이머가 내려간 뒤 다른 랩 타이머를 띄우기까지 (중요 랩은 건너뜀) */
  globalCooldownMs: number;
  /** 내려간 뒤 최소한 비워 두는 시간 (중요 랩도 기다림) */
  minimumHiddenDurationMs: number;
  /** 랩을 마친 뒤 최종 기록을 보여 주는 시간 */
  resultHoldDurationMs: number;
  /** 랩이 무효가 된 뒤 INVALID 표시를 보여 주고 내려가기까지 */
  invalidLapHoldDurationMs: number;
  /** 관전 대상이 바뀔 때 이전 차 랩 타이머가 사라지는 시간 (렌더러 빠른 퇴장) */
  spectatorSwitchExitDurationMs: number;
  /** 중요 랩(세션 최고 가능·탈락권·세션 막판·폴 경쟁)이 쿨타임을 건너뛸 수 있는지 */
  allowPriorityOverride: boolean;
  /** 플레이어 HUD 모드에서 아웃 랩·인 랩도 시계를 보여 줄지. 방송 모드에서는 쓰지 않는다 */
  showOutLapTimer: boolean;
  showInLapTimer: boolean;
  /** 롱런 랩도 후보로 둘지 (false면 롱런으로 추정된 랩은 자동으로 띄우지 않음) */
  showLongRunTimer: boolean;
  /** 운영자 강조(디버그 페이지 '강조')가 점수·쿨타임과 상관없이 띄우는지 */
  manualOverride: boolean;
}

export const LAP_TIMER_PRESETS: { practice: LapTimerExposure; quali: LapTimerExposure } = {
  practice: { enabled: true, sameDriverCooldownMs: 90000, globalCooldownMs: 15000, minimumHiddenDurationMs: 1000, resultHoldDurationMs: 4000, invalidLapHoldDurationMs: 2000, spectatorSwitchExitDurationMs: 200, allowPriorityOverride: true, showOutLapTimer: false, showInLapTimer: false, showLongRunTimer: false, manualOverride: true },
  quali: { enabled: true, sameDriverCooldownMs: 20000, globalCooldownMs: 3000, minimumHiddenDurationMs: 1000, resultHoldDurationMs: 5000, invalidLapHoldDurationMs: 3000, spectatorSwitchExitDurationMs: 200, allowPriorityOverride: true, showOutLapTimer: false, showInLapTimer: false, showLongRunTimer: false, manualOverride: true },
};

/** 설정 창이 입력칸을 만드는 목록 (ms 칸은 min/max) */
export const LAP_TIMER_FIELDS: { key: keyof LapTimerExposure; label: string; kind: 'bool' | 'ms'; min?: number; max?: number }[] = [
  { key: 'enabled', label: '이 세션에서 랩 타이머 사용', kind: 'bool' },
  { key: 'sameDriverCooldownMs', label: '같은 드라이버 쿨타임', kind: 'ms', min: 0, max: 600000 },
  { key: 'globalCooldownMs', label: '전체 쿨타임', kind: 'ms', min: 0, max: 300000 },
  { key: 'minimumHiddenDurationMs', label: '최소 비움 시간', kind: 'ms', min: 0, max: 30000 },
  { key: 'resultHoldDurationMs', label: '최종 기록 유지', kind: 'ms', min: 1000, max: 20000 },
  { key: 'invalidLapHoldDurationMs', label: '무효 랩 표시 후 퇴장', kind: 'ms', min: 500, max: 20000 },
  { key: 'spectatorSwitchExitDurationMs', label: '관전 전환 시 퇴장 시간', kind: 'ms', min: 0, max: 2000 },
  { key: 'allowPriorityOverride', label: '중요 랩은 쿨타임 무시', kind: 'bool' },
  { key: 'showOutLapTimer', label: '아웃 랩 시계 (플레이어 HUD)', kind: 'bool' },
  { key: 'showInLapTimer', label: '인 랩 시계 (플레이어 HUD)', kind: 'bool' },
  { key: 'showLongRunTimer', label: '롱런 랩도 후보', kind: 'bool' },
  { key: 'manualOverride', label: '운영자 강조는 바로 표시', kind: 'bool' },
];

/** 방송 중요도 가중치 (스펙 6장 초기값) */
export const EDITORIAL_WEIGHTS = {
  focus: 40,
  validFlying: 20,
  sessionBestPossible: 40,
  eliminationZone: 30,
  pbPossible: 15,
  firstAttempt: 20,
  sessionEnd: 30,
  purpleSector: 25,
  greenSector: 10,
  sameDriverRecent: -30,
  longRun: -50,
} as const;

/** 모드별 기준 점수. broadcast: 비추는 차의 유효 플라잉 랩(60)에 한 가지 이유(첫 시도·PB 가능·보라 섹터·탈락권·막판 등)가 더해져야 */
export const MODE_THRESHOLD: Partial<Record<LapTimerMode, number>> = { conservative: 95, broadcast: 75 };

/** 예선 막판: 남은 시간이 이 안이면 (또는 체커기 뒤 마지막 랩) */
export const SESSION_END_MS = 120000;

/** 엔진이 읽는 현재 정책 (applySettings가 바꾼다) */
export const LAP_TIMER_POLICY: { mode: LapTimerMode; practice: LapTimerExposure; quali: LapTimerExposure } = {
  mode: 'broadcast',
  practice: { ...LAP_TIMER_PRESETS.practice },
  quali: { ...LAP_TIMER_PRESETS.quali },
};
