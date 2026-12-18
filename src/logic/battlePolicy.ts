/**
 * 배틀 그래픽 노출 정책 + 관전 컨텍스트 (베타 피드백 2026-12-16, docs/feedback/2026-12-16-beta.md).
 *
 * 배틀 '감지'와 화면 '노출'을 나눈다: 두 차가 붙어 있다는 사실이 곧 새 그래픽 재생은 아니다.
 * 감지는 간격 히스테리시스(붙음 detectGap / 떨어짐 exitGap, 각자 유지 시간)로 하고,
 * 노출은 최대 표시 시간, 전체 쿨타임, 같은 배틀 쿨타임, 중요도(선두·마지막 랩·추월)로 정한다.
 * 설정 창 '배틀 카드' 페이지의 빈도(OFF/LOW/NORMAL/HIGH/CUSTOM)가 이 값을 고른다 (settings.ts applySettings).
 */

export type BattleFrequency = 'off' | 'low' | 'normal' | 'high' | 'custom';

export interface BattlePolicy {
  /** false면 타워 BATTLE FOR, 배터리 카드, 배틀 카드, 배틀 예고를 모두 띄우지 않는다 */
  enabled: boolean;
  /** 이 간격 안으로 detectHoldMs 동안 붙어 있으면 배틀로 본다 */
  detectGapMs: number;
  detectHoldMs: number;
  /** 이 간격을 넘어 exitHoldMs 동안 떨어져 있으면 배틀 끝 */
  exitGapMs: number;
  exitHoldMs: number;
  /** 타워 배틀 최대 표시 시간 (0 = 배틀이 끝날 때까지) */
  displayMs: number;
  /** 타워 배틀이 내려간 뒤 다른 배틀을 띄우기까지 */
  globalCooldownMs: number;
  /** 같은 두 차의 배틀을 다시 띄우기까지 */
  sameCooldownMs: number;
  /** 중요 배틀(선두·마지막 2랩·추월 직후)이 쿨타임을 건너뛸 수 있는지. 'lead' = 선두 배틀만 */
  priorityBypass: boolean | 'lead';
  /** 배터리 카드 최대 표시 시간, 같은 쌍 쿨타임 */
  duelMaxMs: number;
  duelPairCooldownMs: number;
}

export const BATTLE_PRESETS: Record<Exclude<BattleFrequency, 'custom'>, BattlePolicy> = {
  off: { enabled: false, detectGapMs: 1000, detectHoldMs: 2000, exitGapMs: 1500, exitHoldMs: 3000, displayMs: 0, globalCooldownMs: 0, sameCooldownMs: 0, priorityBypass: false, duelMaxMs: 0, duelPairCooldownMs: 0 },
  /** 타워 간격 읽기 우선: 짧게, 드물게. 쿨타임은 선두 배틀만 건너뛴다 */
  low: { enabled: true, detectGapMs: 1000, detectHoldMs: 4000, exitGapMs: 1500, exitHoldMs: 3000, displayMs: 8000, globalCooldownMs: 120000, sameCooldownMs: 300000, priorityBypass: 'lead', duelMaxMs: 15000, duelPairCooldownMs: 120000 },
  /**
   * 기본. 타워 배틀은 등장·퇴장 애니메이션(각 약 1.2초)을 빼고도 읽을 시간이 남도록 12초.
   * 쿨타임 20초·같은 배틀 45초로 측정하니 분당 2회 등장(같은 배틀 반복 16회/10분)이라 늘렸다 (scripts/battle-metrics.ts)
   */
  normal: { enabled: true, detectGapMs: 1000, detectHoldMs: 2000, exitGapMs: 1500, exitHoldMs: 3000, displayMs: 12000, globalCooldownMs: 60000, sameCooldownMs: 180000, priorityBypass: true, duelMaxMs: 25000, duelPairCooldownMs: 60000 },
  /** 예전 동작: 배틀이 이어지는 동안 계속 */
  high: { enabled: true, detectGapMs: 1000, detectHoldMs: 3000, exitGapMs: 1500, exitHoldMs: 3000, displayMs: 0, globalCooldownMs: 0, sameCooldownMs: 0, priorityBypass: true, duelMaxMs: 45000, duelPairCooldownMs: 30000 },
};

/** CUSTOM 기본값 = 피드백 문서의 초기 테스트 프리셋 */
export const CUSTOM_DEFAULT: BattlePolicy = { ...BATTLE_PRESETS.normal, detectHoldMs: 2000, displayMs: 5000, globalCooldownMs: 15000, sameCooldownMs: 30000 };

/** 엔진이 읽는 현재 정책 (applySettings가 바꾼다) */
export const BATTLE_POLICY: BattlePolicy = { ...BATTLE_PRESETS.normal };

export function policyFor(freq: BattleFrequency, custom?: Partial<BattlePolicy>): BattlePolicy {
  return freq === 'custom' ? { ...CUSTOM_DEFAULT, ...(custom ?? {}), enabled: true } : { ...BATTLE_PRESETS[freq] };
}

/**
 * 관전 컨텍스트: 화면 기준 차(강조 > 관전 > 플레이어)가 바뀔 때마다 version이 오른다.
 * 기준 차에 딸린 그래픽은 자기가 만들어진 version을 기억하고, 다르면 바로 내리거나 다시 고른다.
 * 차 구분은 이름·순위가 아니라 게임 차 index(세션 안에서 고정)로 한다.
 */
export interface SpectatorCtx {
  focus: number | null;
  previous: number | null;
  version: number;
  /** sessionTime (초) */
  changedAt: number;
  sessionUID: bigint | null;
}

export class SpectatorContext {
  private ctx: SpectatorCtx = { focus: null, previous: null, version: 0, changedAt: 0, sessionUID: null };
  update(focus: number | null, sessionTime: number, sessionUID: bigint | null): SpectatorCtx {
    if (sessionUID !== this.ctx.sessionUID) {
      // 새 세션 (재시작 포함): 이전 세션의 기준 차를 이어 쓰지 않는다
      this.ctx = { focus, previous: null, version: this.ctx.version + 1, changedAt: sessionTime, sessionUID };
    } else if (focus !== this.ctx.focus) {
      this.ctx = { focus, previous: this.ctx.focus, version: this.ctx.version + 1, changedAt: sessionTime, sessionUID };
    }
    return this.ctx;
  }
  get current(): SpectatorCtx { return this.ctx; }
}
