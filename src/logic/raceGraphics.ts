/**
 * 레이스 이벤트 그래픽: NEW RACE LEADER, FIA 페널티 배너, N LAPS TO GO, 타워 선두 배틀 모드.
 *
 * 중계 관찰(graphics_analysis.md 4장)을 규칙으로 옮겼다.
 * - 새 선두: 레이스 2랩 이후 1위 차가 바뀌면 leaderDelayMs 뒤에 상단 배너 leaderHoldMs.
 * - 페널티: PENA 이벤트 중 실제 처벌(타임·드라이브 스루·스톱 앤 고·그리드·실격)만.
 *   penaltyShortMs 동안 짧은 배너, 이어서 penaltyLongMs 동안 두 줄 확장.
 * - 상단 배너는 하나씩 차례로 (큐). LAPS TO GO와 같은 자리라서 둘도 겹치지 않게 차례로.
 * - LAPS TO GO: 선두가 남은 랩 10·5·3·2랩째, 마지막 랩에 들어선 순간부터 lapsToGoHoldMs.
 * - 배틀: 감지와 노출을 나눈다 (battlePolicy.ts, 베타 피드백 2026-12-16). detectGap 안으로 detectHold 이어지면 감지,
 *   exitGap 넘게 exitHold 이어지면 끝. 띄운 배틀은 displayMs가 지나면 내리고 같은 배틀·전체 쿨타임을 둔다.
 *   3위도 2위와 1초 안이면 셋으로. 세이프티카·VSC·포메이션 랩에는 끈다.
 * - 최고 랩: FTLP 이벤트마다 상단 배너(fastestLapHoldMs). 아직 안 뜬 이전 최고 랩은 새 것으로 바꾼다.
 * - 배틀 카드: 타워 배틀이 켜지는 순간, 그리고 배틀 중 앞뒤가 바뀐 뒤 battleCardDelayMs에 하단 두 카드 battleCardHoldMs.
 * - 스튜어드 연출 (stewards): 접촉(COLL)이나 실제 처벌(PENA)이 나면 먼저 'UNDER INVESTIGATION' 배너 + 타워 노란 '!',
 *   배너가 뜬 뒤 verdictMs가 지나면 결과를 송출한다. 처벌이 있으면 페널티 배너(타워 빨간 '!'), 없으면 'NO FURTHER INVESTIGATION'.
 *   게임은 처벌을 바로 주지만, 결과가 나오기 전까지 타워의 빨간 '!'·페널티 초를 숨겨 긴장을 남긴다.
 * 시간은 sessionTime 기준.
 */
import { SafetyCarStatus } from '../parser/constants.ts';
import type { RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import { firstName } from '../shared/drivers.ts';
import type { BattleForecastVM, BattleForecastDriverVM, BatteryDuelDriverVM, BatteryDuelVM, BattleCardDriverVM, BattleCardVM, LapsToGoVM, TopBannerVM, TowerBattleVM } from '../viewmodel/types.ts';
import { ERS_MAX_J } from './onboard.ts';
import type { CarState } from '../state/raceState.ts';
import { displaySurname, formatLapTime } from './format.ts';
import { ordinal } from './quali.ts';
import { BATTLE_POLICY, SpectatorContext, type SpectatorCtx } from './battlePolicy.ts';

export const RACE_GRAPHICS = {
  leaderDelayMs: 3000,
  leaderHoldMs: 6000,
  penaltyShortMs: 6000,
  penaltyLongMs: 6000,
  lapsToGoHoldMs: 8000,
  lapsToGoAt: [10, 5, 3, 2] as readonly number[],
  battleOnMs: 1000,
  battleOffMs: 1500,
  battleArmMs: 3000,
  /** 다른 자리 배틀로 갈아타기 전 최소 유지 (몬자 게임 녹화: 2랩 BATTLE FOR 14TH가 몇 초 만에 3RD로 바뀜. 실제는 한 번 띄우면 오래 유지) */
  battleMinHoldMs: 20000,
  /** BATTLE FOR 예측 카드의 V 단계 길이 (추정값: 멕시코 10초 스틸 3540s V → 3550s BATTLE IN, 정확한 전환 시점은 미측정) */
  forecastIntroMs: 4000,
  fastestLapHoldMs: 6500,
  battleCardHoldMs: 8000,
  battleCardDelayMs: 3000,
  /** 두 카드가 내려가고 같은 배틀이 이어지면 속도 비교 카드 (Las Vegas 1036.5초 퇴장 → 1043.5초 등장) */
  speedCardDelayMs: 7000,
  /** 배터리 배틀 카드: 배틀이 열리고 나서 뜨기까지, 최대 표시 시간 (중국 GP 26초·53초) */
  duelArmMs: 1500,
  duelMaxMs: 45000,
  /** 배터리 카드는 한 번 뜨면 최소 이만큼 둔다 (간격이 잠깐 1.5초를 넘어도 깜빡이지 않게) */
  duelMinMs: 10000,
  /** 간격이 이 시간 동안 계속 벌어져 있어야 내린다 */
  duelOffHoldMs: 3000,
  /** 내려간 쌍은 이 시간 안에 다시 띄우지 않는다 (간격으로 내려감 / 최대 시간을 채움) */
  duelPairCooldownMs: 30000,
  duelDoneCooldownMs: 120000,
  /** 하단 가운데(배틀 카드·배터리 카드·배틀 예고): 하나가 내려가고 다음 것이 뜨기까지 */
  bottomGapMs: 8000,
  /** 레이스 컨트롤 메시지 (Las Vegas 1766·2551·3106초): 두 줄 7초, 한 줄 5초 */
  raceControlHoldMs: 7000,
  raceControlShortHoldMs: 5000,
  /** 같은 두 차의 접촉은 이 시간 안에 다시 알리지 않는다 */
  collisionCooldownMs: 30000,
  /**
   * 게임은 살짝 닿기만 해도 COLL을 보낸다 (2026-12-12 카타르 게임 녹화: 거의 모든 장면에 조사 배너).
   * 그래서 접촉만으로 조사 배너를 여는 것은 비추는 차가 낀 접촉뿐이고, 그것도 이 간격에 한 번.
   * 다른 접촉은 collisionPenaltyWindowMs 안에 처벌이 나올 때만 조사 → 처벌 연출로 보여준다.
   */
  collisionInvestigationGapMs: 90000,
  /** 드라이버 경고 태그 (OFF TRACK 2346초, STOPPED 2606초) */
  alertHoldMs: 4500,
  /** 네 바퀴가 모두 트랙 밖(잔디·자갈·모래 등)에 이만큼 있으면 OFF TRACK */
  offTrackMs: 600,
  offTrackCooldownMs: 30000,
  /** 다른 차 OFF TRACK 사이 최소 간격 (비추는 차는 예외). 첫 랩처럼 여러 대가 한꺼번에 나가도 배너가 줄줄이 뜨지 않게 (추정값) */
  offTrackGlobalGapMs: 15000,
  /** 큐에서 이보다 오래 기다린 경고 태그는 버린다 (이미 지난 일) */
  alertStaleMs: 8000,
  /**
   * 배틀 예고 (VymaxCore Battle Forecast: 'BATTLE FOR 3rd · BATTLE IN 4 LAPS · +4.487s').
   * 앞차와 forecastMinGapMs~forecastMaxGapMs 떨어진 차가 랩마다 forecastMinRate초 넘게 줄이고 있으면
   * 1초 안에 들어오기까지 남은 랩(forecastMaxLaps 이하, 남은 레이스 안)을 띄운다.
   */
  forecastMinGapMs: 1500,
  forecastMaxGapMs: 8000,
  forecastMinRate: 0.15,
  forecastMaxLaps: 10,
  /** 간격 변화를 볼 랩 수 (최소 2랩 기록이 있어야 계산) */
  forecastWindowLaps: 3,
  forecastHoldMs: 10000,
  /** 같은 두 차는 이 시간 안에 다시 띄우지 않는다, 아무 예고든 이 간격을 둔다 */
  forecastPairCooldownMs: 300000,
  forecastGapMs: 45000,
  /** 09 tower_icon 실측: 배너가 나오고 약 2.9초 뒤 타워 행에 노란 '!' */
  towerInvestigationDelayMs: 2900,
} as const;

/**
 * 상단 가운데 알림 사다리 (높을수록 먼저). VymaxCore TopNoticeQueue(Critical > RaceState > Penalty > Leader > Lap > Warning > Sector > Info)의
 * 순서 생각만 빌렸다. 값·TTL은 우리 추정값.
 */
export const TOP_NOTICE = {
  raceState: 6,
  stewards: 5,
  leader: 4,
  lapsToGo: 3,
  warning: 2,
  sector: 1,
  info: 0,
  /** 이 단계 이하가 떠 있을 때 */
  preemptableMax: 2,
  /** 이 단계 이상이 기다리면 끊는다 */
  preemptsFrom: 5,
  preemptMinMs: 2000,
  lapsToGoTtlMs: 30000,
  ttlMs: { leader: 20000, fastestLap: 15000, raceControlInfo: 30000 },
};

export function topNoticePriority(q: Queued): number {
  if (q.kind === 'raceControl') return q.label === 'FIA STEWARDS' || q.inv !== undefined ? TOP_NOTICE.stewards : RACE_STATE_TITLES.test(q.title) ? TOP_NOTICE.raceState : TOP_NOTICE.info;
  if (q.kind === 'penalty') return TOP_NOTICE.stewards;
  if (q.kind === 'leader') return TOP_NOTICE.leader;
  if (q.kind === 'alert') return TOP_NOTICE.warning;
  return TOP_NOTICE.sector;
}
/** 레이스 상태 문구 (세이프티카·적기 등). DRS·OVERTAKE ENABLED, 패널티 이행 같은 건 정보 단계 */
const RACE_STATE_TITLES = /SAFETY CAR|RED FLAG|VIRTUAL|SUSPENDED/;

function topNoticeTtlMs(q: Queued): number {
  if (q.kind === 'alert') return RACE_GRAPHICS.alertStaleMs;
  if (q.kind === 'leader') return TOP_NOTICE.ttlMs.leader;
  if (q.kind === 'fastestLap') return TOP_NOTICE.ttlMs.fastestLap;
  if (q.kind === 'raceControl' && topNoticePriority(q) === TOP_NOTICE.info) return TOP_NOTICE.ttlMs.raceControlInfo;
  return Infinity;
}

/** 스튜어드 연출 설정 (설정 창에서 바꾼다, src/settings.ts) */
export const STEWARDS = {
  /** 연출을 쓸지 (false면 처벌을 바로 페널티 배너로, 접촉은 'COLLISION - NOTED') */
  enabled: true,
  /** 조사 배너가 뜬 뒤 결과를 내기까지 */
  verdictMs: 20000,
  /** 접촉 뒤 이 시간 안에 두 차 중 하나가 받은 처벌은 그 조사의 결과로 본다 */
  collisionPenaltyWindowMs: 10000,
};

/** 조사 중인 사건 하나 */
interface Investigation {
  id: number;
  cars: number[];
  /** 'collision' = 접촉으로 연 조사 (처벌 없이 끝날 수 있음), 'penalty' = 처벌이 먼저 온 조사 */
  cause: 'collision' | 'penalty';
  openedAt: number;
  /** 조사 배너가 화면에 뜬 시각 */
  shownAt: number | null;
  penalties: { carIndex: number; penalty: string; infringement: string }[];
  verdictQueued: boolean;
  title: string;
  lap: number;
  what: string;
}

/** 트랙 밖 노면: 바위, 자갈, 진흙, 모래, 잔디, 물 */
const OFF_SURFACES = new Set([3, 4, 5, 6, 7, 8]);
/** RTMT 사유 중 코스에 멈춘 것: 리타이어, 치명적 손상, 기계 고장 */
const STOPPED_REASONS = new Set([1, 3, 8]);

const PenaltyType = { DriveThrough: 0, StopGo: 1, Grid: 2, Time: 4, Disqualified: 6 } as const;

/** 중계 문구에 맞춘 주요 위반 사유. 나머지는 명세 문구를 대문자로 */
const INFRINGEMENTS: Record<number, string> = {
  0: 'BLOCKING', 1: 'DRIVING THE WRONG WAY', 2: 'REVERSING OFF THE START LINE',
  3: 'CAUSING A COLLISION', 4: 'CAUSING A COLLISION', 5: 'FAILING TO GIVE BACK A POSITION', 6: 'FAILING TO GIVE BACK POSITIONS',
  7: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 8: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 9: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE',
  10: 'CROSSING THE PIT EXIT LINE', 11: 'IGNORING BLUE FLAGS', 12: 'IGNORING YELLOW FLAGS', 13: 'IGNORING A DRIVE THROUGH',
  17: 'SPEEDING IN THE PIT LANE', 19: 'TYRE REGULATIONS', 20: 'TOO MANY PENALTIES', 21: 'MULTIPLE WARNINGS',
  27: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 28: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE', 29: 'LEAVING THE TRACK AND GAINING AN ADVANTAGE',
  33: 'BLOCKING THE PIT LANE', 34: 'FALSE START', 35: 'COLLISION WITH THE SAFETY CAR', 36: 'OVERTAKING UNDER SAFETY CAR',
  37: 'EXCEEDING SAFETY CAR PACE', 38: 'EXCEEDING VSC PACE', 45: 'UNSERVED STOP GO PENALTY', 46: 'UNSERVED DRIVE THROUGH PENALTY',
  52: 'ILLEGAL TIME GAIN', 53: 'MANDATORY PIT STOP',
};

export function penaltyText(type: number, time: number): string | null {
  switch (type) {
    case PenaltyType.Time: return `${time} SECOND TIME PENALTY`;
    case PenaltyType.DriveThrough: return 'DRIVE THROUGH PENALTY';
    case PenaltyType.StopGo: return time > 0 ? `${time} SECOND STOP & GO PENALTY` : 'STOP & GO PENALTY';
    case PenaltyType.Grid: return `${time} PLACE GRID PENALTY`;
    case PenaltyType.Disqualified: return 'DISQUALIFIED';
    default: return null; // 경고, 랩 무효 등은 배너로 띄우지 않는다
  }
}

export function infringementText(type: number): string {
  return INFRINGEMENTS[type] ?? 'INFRINGEMENT';
}

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

export type Queued =
  | { kind: 'leader'; carIndex: number; due: number }
  | { kind: 'penalty'; carIndex: number; due: number; penalty: string; infringement: string; inv?: number }
  | { kind: 'fastestLap'; carIndex: number; due: number; lapTime: number }
  | { kind: 'raceControl'; carIndex: -1; due: number; label: 'RACE CONTROL' | 'FIA STEWARDS'; title: string; detail: string | null; tab: 'investigation' | 'penalty' | null; inv?: number; verdict?: boolean }
  | { kind: 'alert'; carIndex: number; due: number; alert: 'OFF TRACK' | 'STOPPED' };

export class RaceGraphicsDirector {
  private sessionUID: bigint | null = null;
  private leader: number | null = null;
  private seen = new WeakSet<object>();
  private primed = false;
  private queue: Queued[] = [];
  private current: (Queued & { since: number; seq: number }) | null = null;
  private seq = 0;
  private leaderLap = 0;
  private lapsToGo: { vm: LapsToGoVM; since: number } | null = null;
  private ltgPending: { vm: LapsToGoVM; at: number } | null = null;
  /** 상단 가운데 자리가 비는 시각 (앞 그래픽 퇴장 페이드가 끝난 뒤) */
  private slotFreeAt = 0;
  /** 타워에 떠 있는 배틀 (차 index 쌍으로 구분). origin: 관전 차 배틀인지 선두 배틀인지 */
  private tb: TowerBattleState | null = null;
  /** 띄우기 전 감지 중인 배틀 */
  private tbArm: { key: string; since: number } | null = null;
  private tbEndedAt = -Infinity;
  /** 같은 배틀 쿨타임: 쌍 → 다시 띄울 수 있는 시각 */
  private tbCool = new Map<string, number>();
  /** 쌍 → 앞차 (추월 감지), 마지막 추월 시각 */
  private pairFront = new Map<string, number>();
  private overtakeAt = new Map<string, number>();
  /** 관전 컨텍스트 version (바뀌면 기준 차 그래픽을 다시 고른다) */
  private ctxVersion = -1;
  private ownCtx = new SpectatorContext();
  /** 진단용 (설정 앱 진단 정보 / /api/diag) */
  readonly diag: BattleDiag = { tower: null, towerArm: null, towerSuppressed: null, towerCooldownLeftMs: 0, lastTowerEnd: null, duel: null, lastDuelEnd: null, context: null, contextInvalidations: 0, staleRejected: 0, towerShows: 0, duelShows: 0, topQueue: [], topCurrent: null, topPreempted: 0 };
  private duel: { key: string; cars: [number, number]; since: number; seq: number; shown: boolean; shownAt: number; offSince: number | null; origin: 'focus' | 'lead' } | null = null;
  /** 내려간 쌍 → 다시 띄울 수 있는 시각 */
  private duelCool = new Map<string, number>();
  /** 하단 가운데가 비는 시각 (앞 그래픽이 내려가고 bottomGapMs 뒤) */
  private bottomFreeAt = 0;
  private duelSeq = 0;
  private cardPair: string | null = null;
  private card: { vm: BattleCardVM; since: number; pair: [number, number] } | null = null;
  private cardDue: { pair: [number, number]; due: number; speed?: boolean } | null = null;
  private cardSeq = 0;
  private lastCollision = new Map<string, number>();
  /** 조사 배너 없이 기억만 해 둔 접촉 (처벌이 따라오면 그 접촉 제목으로 조사를 연다) */
  private quietCollisions: { cars: number[]; title: string; lap: number; at: number }[] = [];
  private lastCollisionInv = -Infinity;
  private offSince = new Map<number, number>();
  private lastOffAlert = new Map<number, number>();
  private lastOffAny = -Infinity;
  /** 차별 랩 시작 순간의 앞차 간격 기록 (배틀 예고용) */
  private gapLog = new Map<number, { lap: number; ahead: number; gap: number }[]>();
  private forecast: { vm: BattleForecastVM; since: number; pair: [number, number] } | null = null;
  private forecastLast = new Map<string, number>();
  private forecastFreeAt = 0;
  private forecastSeq = 0;
  private invs: Investigation[] = [];
  private invSeq = 0;

  build(state: RaceState, focus: number | null = null, duelMode = true, focusOnly = false, ctxIn?: SpectatorCtx): { topBanner: TopBannerVM | null; lapsToGo: LapsToGoVM | null; battle: TowerBattleVM | null; battleCard: BattleCardVM | null; batteryDuel: BatteryDuelVM | null; battleForecast: BattleForecastVM | null } {
    if (state.sessionUID !== this.sessionUID) {
      this.sessionUID = state.sessionUID;
      this.leader = null;
      this.seen = new WeakSet();
      this.primed = false;
      this.queue = [];
      this.current = null;
      this.leaderLap = 0;
      this.lapsToGo = null;
      this.ltgPending = null;
      this.slotFreeAt = 0;
      this.tb = null; this.tbArm = null; this.tbEndedAt = -Infinity; this.tbCool.clear(); this.pairFront.clear(); this.overtakeAt.clear();
      this.duel = null;
      this.duelCool.clear();
      this.bottomFreeAt = 0;
      this.cardPair = null;
      this.card = null;
      this.cardDue = null;
      this.lastCollision.clear(); this.quietCollisions = []; this.lastCollisionInv = -Infinity;
      this.offSince.clear();
      this.lastOffAlert.clear(); this.lastOffAny = -Infinity;
      this.gapLog.clear();
      this.forecast = null;
      this.forecastLast.clear();
      this.forecastFreeAt = 0;
      this.invs = [];
    }
    if (!isRace(state)) return { topBanner: null, lapsToGo: null, battle: null, battleCard: null, batteryDuel: null, battleForecast: null };
    const now = state.sessionTime;
    // 관전 컨텍스트가 바뀌었으면 (A → B) 이전 기준 차에 딸린 배틀 그래픽을 무효로 (BUG-001)
    const ctx = ctxIn ?? this.ownCtx.update(focus, now, state.sessionUID);
    this.diag.context = { focus: ctx.focus, previous: ctx.previous, version: ctx.version, changedAt: ctx.changedAt };
    const ctxChanged = ctx.version !== this.ctxVersion;
    this.ctxVersion = ctx.version;
    const order = state.cars
      .filter((c) => c.lap && c.participant && c.lap.carPosition > 0 && c.lap.resultStatus >= 2 && c.lap.resultStatus <= 3)
      .sort((a, b) => a.lap!.carPosition - b.lap!.carPosition);
    const lead = order[0];

    // --- 새 선두 ---
    if (lead) {
      if (this.leader !== null && lead.index !== this.leader && lead.lap!.currentLapNum >= 2) {
        this.queue = this.queue.filter((q) => q.kind !== 'leader');
        this.queue.push({ kind: 'leader', carIndex: lead.index, due: now + RACE_GRAPHICS.leaderDelayMs / 1000 });
      }
      this.leader = lead.index;
    }

    // --- 페널티 이벤트 ---
    const events = state.events;
    // 처음 붙을 때 이미 지난 이벤트로는 배너를 띄우지 않는다
    if (!this.primed) { for (const e of events) this.seen.add(e); this.primed = true; }
    for (const e of events) {
      if (this.seen.has(e)) continue;
      this.seen.add(e);
      const d = e.event;
      if (d.code === 'PENA') {
        const text = penaltyText(d.penaltyType, d.time);
        if (text && STEWARDS.enabled) this.penaltyToInvestigation(state, d.vehicleIdx, d.lapNum, text, infringementText(d.infringementType), e.sessionTime);
        else if (text) this.queue.push({ kind: 'penalty', carIndex: d.vehicleIdx, due: e.sessionTime, penalty: text, infringement: infringementText(d.infringementType) });
      }
      const rc = (title: string, detail: string | null = null) =>
        this.queue.push({ kind: 'raceControl', carIndex: -1, due: e.sessionTime, label: 'RACE CONTROL', title, detail, tab: null });
      const nameOf = (i: number) => { const p = state.cars[i]?.participant; return p ? displaySurname(p.name) : null; };
      if (d.code === 'COLL') {
        const a = nameOf(d.vehicle1Idx), b = nameOf(d.vehicle2Idx);
        const key = [d.vehicle1Idx, d.vehicle2Idx].sort((x, y) => x - y).join('-');
        const last = this.lastCollision.get(key) ?? -Infinity;
        if (a && b && (e.sessionTime - last) * 1000 >= RACE_GRAPHICS.collisionCooldownMs) {
          this.lastCollision.set(key, e.sessionTime);
          if (STEWARDS.enabled) {
            const lap = state.cars[d.vehicle1Idx]?.lap?.currentLapNum ?? 0;
            const cars = [d.vehicle1Idx, d.vehicle2Idx];
            const focusHit = focus !== null && cars.includes(focus);
            if (focusHit && (e.sessionTime - this.lastCollisionInv) * 1000 >= RACE_GRAPHICS.collisionInvestigationGapMs) {
              this.lastCollisionInv = e.sessionTime;
              this.openInvestigation(cars, 'collision', `${a}, ${b} INCIDENT`, lap, 'COLLISION', e.sessionTime);
            } else {
              this.quietCollisions = this.quietCollisions.filter((q) => (e.sessionTime - q.at) * 1000 <= STEWARDS.collisionPenaltyWindowMs);
              this.quietCollisions.push({ cars, title: `${a}, ${b} INCIDENT`, lap, at: e.sessionTime });
            }
          } else rc(`${a}, ${b} INCIDENT`, 'COLLISION - NOTED');
        }
      }
      if (d.code === 'OVEN') rc('OVERTAKE ENABLED');
      if (d.code === 'OVDI') rc('OVERTAKE DISABLED');
      if (d.code === 'DRSE') rc('DRS ENABLED');
      if (d.code === 'DRSD') rc('DRS DISABLED');
      if (d.code === 'SCAR' && d.safetyCarType === 1 && d.eventType === 1) rc('SAFETY CAR IN THIS LAP');
      if (d.code === 'DTSV') { const n = nameOf(d.vehicleIdx); if (n) rc(`${n} - DRIVE THROUGH PENALTY SERVED`); }
      if (d.code === 'SGSV') { const n = nameOf(d.vehicleIdx); if (n) rc(`${n} - STOP AND GO PENALTY SERVED`); }
      if (d.code === 'RTMT' && STOPPED_REASONS.has(d.reason)) this.queue.push({ kind: 'alert', carIndex: d.vehicleIdx, due: e.sessionTime, alert: 'STOPPED' });
      if (d.code === 'FTLP' && d.lapTime > 0) {
        this.queue = this.queue.filter((q) => q.kind !== 'fastestLap');
        this.queue.push({ kind: 'fastestLap', carIndex: d.vehicleIdx, due: e.sessionTime, lapTime: d.lapTime });
      }
    }

    // --- OFF TRACK: 네 바퀴가 모두 트랙 밖 ---
    for (const car of order) {
      const surf = car.telemetry?.surfaceType;
      const off = !!surf && surf.length === 4 && surf.every((x) => OFF_SURFACES.has(x)) && car.lap!.pitStatus === 0 && (car.telemetry?.speed ?? 0) > 30;
      if (!off) { this.offSince.delete(car.index); continue; }
      const since = this.offSince.get(car.index);
      if (since === undefined) { this.offSince.set(car.index, now); continue; }
      const last = this.lastOffAlert.get(car.index) ?? -Infinity;
      const globalOk = car.index === focus || (now - this.lastOffAny) * 1000 >= RACE_GRAPHICS.offTrackGlobalGapMs;
      if ((now - since) * 1000 >= RACE_GRAPHICS.offTrackMs && (now - last) * 1000 >= RACE_GRAPHICS.offTrackCooldownMs && globalOk) {
        this.lastOffAlert.set(car.index, now);
        this.lastOffAny = now;
        this.queue.push({ kind: 'alert', carIndex: car.index, due: now, alert: 'OFF TRACK' });
      }
    }

    // --- LAPS TO GO ---
    const total = state.session?.totalLaps ?? 0;
    if (lead && total > 0) {
      const lap = lead.lap!.currentLapNum;
      if (lap > this.leaderLap) {
        if (this.leaderLap > 0) {
          const remaining = total - lap + 1;
          if (remaining === 1) this.ltgPending = { vm: { id: `ltg:${lap}`, text: 'FINAL LAP', laps: null }, at: now };
          else if (RACE_GRAPHICS.lapsToGoAt.includes(remaining)) this.ltgPending = { vm: { id: `ltg:${lap}`, text: `${remaining} LAPS TO GO`, laps: remaining }, at: now };
        }
        this.leaderLap = lap;
      }
    }
    // 상단 가운데 자리를 배너와 나눠 쓴다 (아래 '배너 차례'에서 우선순위로 고른다)
    if (this.lapsToGo && (now - this.lapsToGo.since) * 1000 >= RACE_GRAPHICS.lapsToGoHoldMs) { this.lapsToGo = null; this.slotFreeAt = now + 0.4; }

    // --- 스튜어드 결과 ---
    for (const inv of this.invs) {
      if (inv.verdictQueued || inv.shownAt === null) continue;
      if ((now - inv.shownAt) * 1000 < STEWARDS.verdictMs) continue;
      if (inv.cause === 'collision' && (now - inv.openedAt) * 1000 < STEWARDS.collisionPenaltyWindowMs) continue;
      inv.verdictQueued = true;
      if (inv.penalties.length) {
        for (const p of inv.penalties) this.queue.push({ kind: 'penalty', carIndex: p.carIndex, due: now, penalty: p.penalty, infringement: p.infringement, inv: inv.id });
      } else {
        this.queue.push({ kind: 'raceControl', carIndex: -1, due: now, label: 'FIA STEWARDS', title: inv.title, detail: `${inv.lap > 0 ? `LAP ${inv.lap} - ` : ''}${inv.what} - NO FURTHER INVESTIGATION`, tab: null, inv: inv.id, verdict: true });
      }
    }

    // --- 배너 차례 ---
    if (this.current) {
      const c = this.current;
      const hold = c.kind === 'leader' ? RACE_GRAPHICS.leaderHoldMs
        : c.kind === 'fastestLap' ? RACE_GRAPHICS.fastestLapHoldMs
        : c.kind === 'raceControl' ? (c.detail ? RACE_GRAPHICS.raceControlHoldMs : RACE_GRAPHICS.raceControlShortHoldMs)
        : c.kind === 'alert' ? RACE_GRAPHICS.alertHoldMs
        : RACE_GRAPHICS.penaltyShortMs + RACE_GRAPHICS.penaltyLongMs;
      if ((now - this.current.since) * 1000 >= hold) { this.current = null; this.slotFreeAt = now + 0.4; }
    }
    // 오래 밀린 알림은 버린다 (종류별 TTL: 이미 지난 일)
    this.queue = this.queue.filter((q) => (now - q.due) * 1000 < topNoticeTtlMs(q));
    // 같은 차·같은 경고 태그가 여러 개 밀려 있으면 하나만 (경고 묶기)
    const alertSeen = new Set<string>();
    this.queue = this.queue.filter((q) => { if (q.kind !== 'alert') return true; const k = `${q.carIndex}:${q.alert}`; if (alertSeen.has(k)) return false; alertSeen.add(k); return true; });
    // 우선순위 사다리 (VymaxCore TopNoticeQueue 생각을 빌림): 레이스 상태 > 페널티·스튜어드 > 새 선두 > LAPS TO GO > 경고 > 패스티스트 랩.
    // 낮은 단계(경고·패스티스트 랩)가 떠 있고 높은 단계(페널티 이상)가 기다리면, 최소 topPreemptMinMs 보여 준 뒤 끊는다
    const best = this.pickTop(now);
    if (this.current && best && topNoticePriority(this.current) <= TOP_NOTICE.preemptableMax && topNoticePriority(best) >= TOP_NOTICE.preemptsFrom
      && (now - this.current.since) * 1000 >= TOP_NOTICE.preemptMinMs) {
      this.current = null; this.slotFreeAt = now + 0.4; this.diag.topPreempted++;
    }
    // LAPS TO GO는 기다리는 배너보다 단계가 높을 때만 먼저 (그 랩 안에 못 띄우면 버린다)
    if (this.ltgPending && (now - this.ltgPending.at) * 1000 >= TOP_NOTICE.lapsToGoTtlMs) this.ltgPending = null;
    const ltgFirst = !!this.ltgPending && (!best || topNoticePriority(best) <= TOP_NOTICE.lapsToGo);
    if (this.ltgPending && ltgFirst && !this.current && !this.lapsToGo && now >= this.slotFreeAt) { this.lapsToGo = { vm: this.ltgPending.vm, since: now }; this.ltgPending = null; }
    if (!this.current && !this.lapsToGo && now >= this.slotFreeAt) {
      const i = best ? this.queue.indexOf(best) : -1;
      if (i >= 0) {
        const q = this.queue.splice(i, 1)[0]!;
        this.current = { ...q, since: now, seq: ++this.seq };
        const inv = 'inv' in q && q.inv !== undefined ? this.invs.find((x) => x.id === q.inv) : undefined;
        if (inv) {
          if (!inv.verdictQueued && inv.shownAt === null) inv.shownAt = now;
          // 결과가 화면에 나오면 조사 끝 (같은 조사의 다른 처벌 배너는 큐에 남아 차례로)
          if (inv.verdictQueued) this.invs = this.invs.filter((x) => x !== inv);
        }
      }
    }


    if (ctxChanged) this.invalidateFocusGraphics(state, focus, focusOnly, now);
    const battle = this.battle(state, order, now, focus);
    // 하단 가운데는 한 번에 하나: 배터리 카드 모드에서는 고전 두 카드·속도 카드를 띄우지 않는다
    // focusOnly: 아래쪽 배틀 그래픽은 비추는 차가 낀 쌍만 (선두 쌍 대신 띄우지 않는다)
    const only = focusOnly && focus !== null ? focus : null;
    const leadPairHasFocus = only === null || (order[0]?.index === only || order[1]?.index === only);
    if (!BATTLE_POLICY.enabled) { this.card = null; this.cardDue = null; this.cardPair = null; this.forecast = null; this.duel = null; return { topBanner: this.bannerVM(state, now), lapsToGo: this.lapsToGo?.vm ?? null, battle: null, battleCard: null, batteryDuel: null, battleForecast: null }; }
    const battleCard = duelMode ? this.battleCard(state, order, false, now) : this.battleCard(state, order, !!battle && leadPairHasFocus, now);
    const batteryDuel = duelMode ? this.batteryDuel(state, order, focus, now, !!this.forecast, only !== null) : null;
    const battleForecast = this.battleForecast(state, order, focus, now, !!(battleCard || batteryDuel || this.cardDue), only !== null);
    return { topBanner: this.bannerVM(state, now), lapsToGo: this.lapsToGo?.vm ?? null, battle, battleCard, batteryDuel, battleForecast };
  }

  /**
   * 배틀 예고 (VymaxCore Battle Forecast). 차마다 랩이 바뀌는 순간 앞차 간격을 적어 두고,
   * 같은 앞차 기준 최근 forecastWindowLaps 랩 동안 줄어든 평균 속도로 1초 안까지 남은 랩을 낸다.
   * 기준 차가 낀 쌍을 먼저, 없으면 가장 빨리 붙는 쌍. 하단 배틀 카드가 떠 있으면 기다린다.
   */
  private battleForecast(state: RaceState, order: RaceState['cars'], focus: number | null, now: number, bottomBusy: boolean, focusOnly = false): BattleForecastVM | null {
    const G = RACE_GRAPHICS;
    for (let i = 1; i < order.length; i++) {
      const car = order[i]!, ahead = order[i - 1]!;
      const lap = car.lap!.currentLapNum;
      const log = this.gapLog.get(car.index) ?? [];
      const last = log[log.length - 1];
      if (!last || lap > last.lap) {
        // 피트 레인·피트 직후 랩은 간격이 튀므로 기록을 끊는다
        if (car.lap!.pitStatus !== 0 || ahead.lap!.pitStatus !== 0) log.length = 0;
        else log.push({ lap, ahead: ahead.index, gap: car.lap!.deltaToCarInFrontInMS / 1000 });
        if (log.length > G.forecastWindowLaps + 1) log.shift();
        this.gapLog.set(car.index, log);
      }
    }
    if (this.forecast) {
      const f = this.forecast;
      const [ai, bi] = f.pair;
      const a = state.cars[ai], b = state.cars[bi];
      const stillPair = a?.lap && b?.lap && b.lap.carPosition === a.lap.carPosition + 1;
      if ((now - f.since) * 1000 >= G.forecastHoldMs || !stillPair) {
        this.forecast = null;
        this.forecastFreeAt = now + G.forecastGapMs / 1000;
        this.bottomFreeAt = Math.max(this.bottomFreeAt, now + G.bottomGapMs / 1000);
      } else {
        f.vm.gap = `+${(b!.lap!.deltaToCarInFrontInMS / 1000).toFixed(3)}s`;
        f.vm.intro = (now - f.since) * 1000 < G.forecastIntroMs;
        return f.vm;
      }
    }
    const sc = state.session?.safetyCarStatus ?? 0;
    const total = state.session?.totalLaps ?? 0;
    const lead = order[0];
    if (bottomBusy || now < this.forecastFreeAt || now < this.bottomFreeAt || sc !== SafetyCarStatus.None || state.redFlag.active || !lead || lead.lap!.currentLapNum < 3 || total <= 0) return null;
    type Cand = { a: CarState; b: CarState; laps: number; focus: boolean };
    const cands: Cand[] = [];
    for (let i = 1; i < order.length; i++) {
      const b = order[i]!, a = order[i - 1]!;
      const gapMs = b.lap!.deltaToCarInFrontInMS;
      if (gapMs < G.forecastMinGapMs || gapMs > G.forecastMaxGapMs) continue;
      const key = `${a.index}>${b.index}`;
      if (now - (this.forecastLast.get(key) ?? -Infinity) < G.forecastPairCooldownMs / 1000) continue;
      const log = (this.gapLog.get(b.index) ?? []).filter((r) => r.ahead === a.index);
      if (log.length < 3) continue;
      const first = log[0]!, lastR = log[log.length - 1]!;
      const rate = (first.gap - lastR.gap) / (lastR.lap - first.lap);
      if (!(rate >= G.forecastMinRate)) continue;
      const laps = Math.ceil((gapMs / 1000 - G.battleOnMs / 1000) / rate);
      const remaining = total - b.lap!.currentLapNum;
      if (laps < 1 || laps > G.forecastMaxLaps || laps > remaining) continue;
      const hasFocus = focus !== null && (a.index === focus || b.index === focus);
      if (focusOnly && !hasFocus) continue;
      cands.push({ a, b, laps, focus: hasFocus });
    }
    if (!cands.length) return null;
    cands.sort((x, y) => Number(y.focus) - Number(x.focus) || x.laps - y.laps || x.a.lap!.carPosition - y.a.lap!.carPosition);
    const c = cands[0]!;
    this.forecastLast.set(`${c.a.index}>${c.b.index}`, now);
    const vm: BattleForecastVM = {
      id: `bf:${++this.forecastSeq}`,
      position: c.a.lap!.carPosition,
      laps: c.laps,
      gap: `+${(c.b.lap!.deltaToCarInFrontInMS / 1000).toFixed(3)}s`,
      cars: [forecastDriver(c.a), forecastDriver(c.b)],
      intro: true,
    };
    this.forecast = { vm, since: now, pair: [c.a.index, c.b.index] };
    return vm;
  }

  /** 배틀이 켜지면 바로, 배틀 중 순서가 바뀌면 잠시 뒤 하단 두 카드 */
  private battleCard(state: RaceState, order: RaceState['cars'], battleOn: boolean, now: number): BattleCardVM | null {
    const a = order[0], b = order[1];
    if (this.card && (now - this.card.since) * 1000 >= RACE_GRAPHICS.battleCardHoldMs) {
      // 두 카드 뒤 같은 배틀이 이어지면 속도 비교 카드를 한 번
      const ended = this.card;
      this.card = null;
      this.bottomFreeAt = Math.max(this.bottomFreeAt, now + RACE_GRAPHICS.bottomGapMs / 1000);
      if (!ended.vm.speeds && battleOn && a && b && ended.pair[0] === a.index && ended.pair[1] === b.index && !this.cardDue) {
        this.cardDue = { pair: ended.pair, due: now + RACE_GRAPHICS.speedCardDelayMs / 1000, speed: true };
      }
    }
    if (!battleOn || !a || !b) {
      this.cardPair = null;
      this.cardDue = null;
    } else {
      const key = `${a.index}>${b.index}`;
      if (key !== this.cardPair) {
        const first = this.cardPair === null;
        this.cardPair = key;
        this.cardDue = { pair: [a.index, b.index], due: now + (first ? 0 : RACE_GRAPHICS.battleCardDelayMs / 1000) };
      }
    }
    if (this.cardDue && this.cardDue.due <= now && now >= this.bottomFreeAt) {
      const due = this.cardDue;
      const cars = due.pair.map((i) => state.cars[i]);
      this.cardDue = null;
      if (cars.every((c) => c?.participant && c.lap) && (!due.speed || cars.every((c) => c!.telemetry))) {
        const vm: BattleCardVM = { id: `bc:${++this.cardSeq}`, cars: [cardDriver(cars[0]!), cardDriver(cars[1]!)] };
        if (due.speed) vm.speeds = [null, null];
        this.card = { vm, since: now, pair: due.pair };
      }
    }
    if (!this.card) return null;
    // 순위 숫자는 지금 값으로
    const vm = this.card.vm;
    for (const d of vm.cars) {
      const car = state.cars.find((c) => c.participant?.raceNumber === d.raceNumber);
      if (car?.lap) d.position = car.lap.carPosition;
    }
    if (vm.speeds) vm.speeds = [state.cars[this.card.pair[0]]?.telemetry?.speed ?? null, state.cars[this.card.pair[1]]?.telemetry?.speed ?? null];
    return vm;
  }

  /** 아래쪽 가운데를 다른 그래픽(드라이버 소개)이 until(sessionTime 초)까지 쓴다: 배틀 카드·배터리·예고는 그 뒤에 */
  reserveBottom(until: number): void {
    this.bottomFreeAt = Math.max(this.bottomFreeAt, until);
  }

  /** 조사를 열고 'UNDER INVESTIGATION' 배너를 큐에 넣는다 */
  private openInvestigation(cars: number[], cause: Investigation['cause'], title: string, lap: number, what: string, at: number): Investigation {
    const inv: Investigation = { id: ++this.invSeq, cars, cause, openedAt: at, shownAt: null, penalties: [], verdictQueued: false, title, lap, what };
    this.invs.push(inv);
    this.queue.push({
      kind: 'raceControl', carIndex: -1, due: at, label: 'FIA STEWARDS', title,
      detail: `${lap > 0 ? `LAP ${lap} - ` : ''}${what} - UNDER INVESTIGATION`, tab: 'investigation', inv: inv.id,
    });
    return inv;
  }

  /** 처벌(PENA)은 열린 조사에 붙이고, 없으면 그 처벌로 새 조사를 연다 */
  private penaltyToInvestigation(state: RaceState, car: number, lapNum: number, penalty: string, infringement: string, at: number): void {
    const open = this.invs.find((x) => !x.verdictQueued && x.cars.includes(car)
      && (x.cause === 'penalty' || (at - x.openedAt) * 1000 <= STEWARDS.collisionPenaltyWindowMs));
    const p = { carIndex: car, penalty, infringement };
    if (open) { open.penalties.push(p); return; }
    const coll = this.quietCollisions.find((q) => q.cars.includes(car) && at - q.at >= 0 && (at - q.at) * 1000 <= STEWARDS.collisionPenaltyWindowMs);
    if (coll) {
      this.quietCollisions = this.quietCollisions.filter((q) => q !== coll);
      this.openInvestigation(coll.cars, 'collision', coll.title, coll.lap, 'COLLISION', coll.at).penalties.push(p);
      return;
    }
    const pt = state.cars[car]?.participant;
    if (!pt) { this.queue.push({ kind: 'penalty', due: at, ...p }); return; }
    const inv = this.openInvestigation([car], 'penalty', displaySurname(pt.name), lapNum || (state.cars[car]?.lap?.currentLapNum ?? 0), infringement, at);
    inv.penalties.push(p);
  }

  /**
   * 타워용 스튜어드 상태: 조사 중인 차(배너가 뜨고 towerInvestigationDelayMs 지난 뒤 노란 '!'),
   * 결과가 아직 안 나와 빨간 '!'·페널티 초를 숨길 차.
   */
  stewardsState(now: number): { investigating: Set<number>; hidden: Set<number> } {
    const investigating = new Set<number>(), hidden = new Set<number>();
    for (const inv of this.invs) {
      for (const p of inv.penalties) hidden.add(p.carIndex);
      if (inv.shownAt !== null && (now - inv.shownAt) * 1000 >= RACE_GRAPHICS.towerInvestigationDelayMs) for (const c of inv.cars) investigating.add(c);
    }
    return { investigating, hidden };
  }

  /** 지금 띄울 수 있는(due) 알림 중 단계가 가장 높은 것, 같은 단계면 먼저 온 것 */
  private pickTop(now: number): Queued | null {
    let best: Queued | null = null;
    for (const q of this.queue) {
      if (q.due > now) continue;
      if (!best || topNoticePriority(q) > topNoticePriority(best) || (topNoticePriority(q) === topNoticePriority(best) && q.due < best.due)) best = q;
    }
    this.diag.topQueue = this.queue.map((q) => ({ kind: q.kind, priority: topNoticePriority(q), waitMs: Math.round((now - q.due) * 1000) }));
    this.diag.topCurrent = this.current ? this.current.kind : this.lapsToGo ? 'lapsToGo' : null;
    return best;
  }

  private bannerVM(state: RaceState, now: number): TopBannerVM | null {
    const c = this.current;
    if (!c) return null;
    if (c.kind === 'raceControl') {
      return { kind: 'raceControl', id: `rc:${c.seq}`, label: c.label, title: c.title, detail: c.detail, tab: c.tab };
    }
    const car = state.cars[c.carIndex];
    if (!car?.participant) return null;
    const last = displaySurname(car.participant.name);
    const team = teamInfo(car.participant.teamId);
    if (c.kind === 'leader') {
      return { kind: 'leader', id: `leader:${c.seq}`, name: last, teamColor: team.color, raceNumber: car.participant.raceNumber };
    }
    if (c.kind === 'alert') {
      return { kind: 'alert', id: `al:${c.seq}`, alert: c.alert, firstName: firstName(car.participant.name, last), lastName: last, teamKey: team.key, teamColor: team.color };
    }
    if (c.kind === 'fastestLap') {
      return {
        kind: 'fastestLap', id: `ftlp:${c.seq}`, firstName: firstName(car.participant.name, last), lastName: last,
        teamKey: team.key, teamColor: team.color, time: formatLapTime(Math.round(c.lapTime * 1000)),
      };
    }
    return {
      kind: 'penalty',
      id: `pen:${c.seq}`,
      penalty: c.penalty,
      firstName: firstName(car.participant.name, last),
      lastName: last,
      teamKey: team.key,
      teamColor: team.color,
      expanded: (now - c.since) * 1000 >= RACE_GRAPHICS.penaltyShortMs,
      line1: `FIA STEWARDS: ${c.penalty}`,
      line2: `${last} - ${c.infringement}`,
    };
  }

  /**
   * 타워 배틀 모드. 선두 배틀(Las Vegas)에 더해, 화면 기준 차(강조·관전·플레이어)가 앞뒤 차와 1초 안이면
   * 그 자리 배틀을 띄운다 (중국 GP 7랩: 베르스타펜 온보드 → 타워 가운데 'BATTLE FOR 9TH' LINDBLAD·VERSTAPPEN·BEARMAN).
   */
  private battle(state: RaceState, order: RaceState['cars'], now: number, focus: number | null): TowerBattleVM | null {
    const P = BATTLE_POLICY;
    const sc = state.session?.safetyCarStatus ?? 0;
    const lead = order[0];
    const usable = P.enabled && sc === SafetyCarStatus.None && !!lead && !!order[1] && lead.lap!.currentLapNum >= 2 && !state.redFlag.active;
    const D = this.diag;
    D.towerSuppressed = null;
    /** from 순위 차와 그 뒤 차의 간격 (ms) */
    const gapBehind = (from: number) => order[from]?.lap!.deltaToCarInFrontInMS ?? Infinity;
    // 추월 감지: 붙어 있는 쌍의 앞뒤가 바뀐 시각
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1]!, b = order[i]!;
      if (b.lap!.deltaToCarInFrontInMS > P.exitGapMs) continue;
      const key = pairKey(a.index, b.index);
      const prevFront = this.pairFront.get(key);
      if (prevFront !== undefined && prevFront !== a.index) this.overtakeAt.set(key, now);
      this.pairFront.set(key, a.index);
    }
    const recentOvertake = (key: string, since: number) => (this.overtakeAt.get(key) ?? -Infinity) > since;
    const lastLaps = !!lead && (state.session?.totalLaps ?? 0) > 0 && lead.lap!.currentLapNum >= (state.session!.totalLaps - 1);

    if (!usable) {
      if (this.tb) this.endTower(now, 'unusable', false);
      this.tbArm = null;
      return null;
    }

    // --- 떠 있는 배틀: 같은 두 차를 따라간다 (추월해도 같은 배틀) ---
    if (this.tb) {
      const t = this.tb;
      const a = state.cars[t.cars[0]], b = state.cars[t.cars[1]];
      const pa = a?.lap?.carPosition ?? 0, pb = b?.lap?.carPosition ?? 0;
      const adjacent = pa > 0 && pb > 0 && Math.abs(pa - pb) === 1 && a?.lap?.resultStatus === 2 && b?.lap?.resultStatus === 2;
      const back = pa > pb ? a : b;
      const gap = adjacent ? back!.lap!.deltaToCarInFrontInMS : Infinity;
      if (gap <= P.exitGapMs) t.offSince = null;
      else if (t.offSince === null) t.offSince = now;
      const shownMs = (now - t.shownAt) * 1000;
      const ot = this.overtakeAt.get(t.key) ?? -Infinity;
      const overtakeHold = (now - ot) * 1000 < 4000; // 추월 직후 순서가 바뀌는 장면은 끊지 않는다
      if (!adjacent) this.endTower(now, 'pairSplit', true);
      else if (t.offSince !== null && (now - t.offSince) * 1000 >= P.exitHoldMs) this.endTower(now, 'gapOpened', true);
      else if (P.displayMs > 0 && shownMs >= P.displayMs && !overtakeHold) this.endTower(now, 'maxDisplay', true);
      else if (t.origin === 'lead' && focus !== null && shownMs >= RACE_GRAPHICS.battleMinHoldMs) {
        // 선두 배틀을 오래 띄웠고 관전 차가 다른 배틀 중이면 관전 차 배틀에 자리를 넘긴다
        const fpos = order.findIndex((c) => c.index === focus) + 1;
        const focusBattle = (fpos > 1 && gapBehind(fpos - 1) <= P.detectGapMs) || (fpos >= 1 && gapBehind(fpos) <= P.detectGapMs);
        if (focusBattle && !t.cars.includes(focus)) this.endTower(now, 'focusBattle', true, true);
      }
      if (this.tb) {
        t.from = Math.min(pa, pb);
        D.tower = { id: t.key, participants: t.cars, origin: t.origin, from: t.from, shownAt: t.shownAt, expiresAt: P.displayMs > 0 ? t.shownAt + P.displayMs / 1000 : null, reason: t.reason, offSince: t.offSince };
        return this.towerVM(order, t.from);
      }
    }
    D.tower = null;

    // --- 감지: 관전 차 앞, 관전 차 뒤, 선두 순 ---
    type Cand = { from: number; origin: 'focus' | 'lead' };
    const cands: Cand[] = [];
    const fpos = focus !== null ? order.findIndex((c) => c.index === focus) + 1 : 0;
    if (fpos > 1 && gapBehind(fpos - 1) <= P.detectGapMs) cands.push({ from: fpos - 1, origin: 'focus' });
    if (fpos >= 1 && gapBehind(fpos) <= P.detectGapMs) cands.push({ from: fpos, origin: 'focus' });
    if (gapBehind(1) <= P.detectGapMs && !cands.some((c) => c.from === 1)) cands.push({ from: 1, origin: 'lead' });
    let pick: (Cand & { key: string; important: boolean; reason: string }) | null = null;
    for (const c of cands) {
      const a = order[c.from - 1]!, b = order[c.from]!;
      const key = pairKey(a.index, b.index);
      const overtook = recentOvertake(key, now - 10);
      const important = c.from === 1 || lastLaps || overtook;
      const bypass = P.priorityBypass === true ? important : P.priorityBypass === 'lead' ? c.from === 1 : false;
      const coolUntil = this.tbCool.get(key) ?? -Infinity;
      if (now < coolUntil && !(overtook && P.priorityBypass === true && recentOvertake(key, coolUntil - P.sameCooldownMs / 1000))) {
        D.towerSuppressed = { id: key, reason: 'sameCooldown', remainingMs: Math.round((coolUntil - now) * 1000) };
        continue;
      }
      const globalUntil = this.tbEndedAt + P.globalCooldownMs / 1000;
      if (now < globalUntil && !bypass) {
        D.towerSuppressed = { id: key, reason: 'globalCooldown', remainingMs: Math.round((globalUntil - now) * 1000) };
        continue;
      }
      pick = { ...c, key, important, reason: c.from === 1 ? 'lead' : overtook ? 'overtake' : lastLaps ? 'lastLaps' : 'focus' };
      break;
    }
    D.towerCooldownLeftMs = Math.max(0, Math.round((this.tbEndedAt + P.globalCooldownMs / 1000 - now) * 1000));
    if (!pick) { this.tbArm = null; D.towerArm = null; return null; }
    if (!this.tbArm || this.tbArm.key !== pick.key) this.tbArm = { key: pick.key, since: now };
    D.towerArm = { id: pick.key, since: this.tbArm.since };
    if ((now - this.tbArm.since) * 1000 < P.detectHoldMs) return null;
    const a = order[pick.from - 1]!, b = order[pick.from]!;
    this.tb = { key: pick.key, cars: [a.index, b.index], origin: pick.origin, from: pick.from, shownAt: now, offSince: null, reason: pick.reason, ctx: this.ctxVersion };
    this.tbArm = null; D.towerArm = null; D.towerShows++;
    D.tower = { id: pick.key, participants: [a.index, b.index], origin: pick.origin, from: pick.from, shownAt: now, expiresAt: P.displayMs > 0 ? now + P.displayMs / 1000 : null, reason: pick.reason, offSince: null };
    return this.towerVM(order, pick.from);
  }

  private towerVM(order: RaceState['cars'], from: number): TowerBattleVM | null {
    const a = order[from - 1], b2 = order[from];
    if (!a || !b2) return null;
    const c3 = order[from + 1];
    const three = c3 && c3.lap!.deltaToCarInFrontInMS <= BATTLE_POLICY.detectGapMs;
    const cars = three ? [a, b2, c3] : [a, b2];
    const gaps = cars.slice(1).map((c) => `+${(c.lap!.deltaToCarInFrontInMS / 1000).toFixed(3)}`);
    const colors = cars.slice(1).map((c) => teamInfo(c.participant!.teamId).color);
    return { title: `BATTLE FOR ${ordinal(from)}`, from: from - 1, count: cars.length, gaps, colors, carIndexes: cars.map((c) => c.index) };
  }

  /** 타워 배틀을 내린다. cooldown이면 같은 배틀·전체 쿨타임을 건다 (관전 전환으로 내릴 때는 걸지 않음) */
  private endTower(now: number, reason: string, cooldown: boolean, keepGlobalFree = false): void {
    const t = this.tb;
    if (!t) return;
    this.tb = null;
    this.diag.lastTowerEnd = { id: t.key, at: now, reason, shownMs: Math.round((now - t.shownAt) * 1000) };
    if (cooldown) {
      this.tbCool.set(t.key, now + BATTLE_POLICY.sameCooldownMs / 1000);
      if (!keepGlobalFree) this.tbEndedAt = now;
    }
  }

  /**
   * 관전 대상이 바뀌었을 때 (BUG-001): 이전 기준 차 때문에 떠 있던 그래픽 중 새 기준 차가 끼지 않은 것을 바로 내린다.
   * 전체 순위표·선두 배틀·레이스 컨트롤 등 기준 차와 상관없는 것은 건드리지 않는다.
   * 내린 자리는 쿨타임 없이 비워 새 기준 차의 그래픽이 곧바로(감지 유지 시간 뒤) 뜰 수 있게 한다.
   */
  private invalidateFocusGraphics(state: RaceState, focus: number | null, focusOnly: boolean, now: number): void {
    let n = 0;
    const lacks = (cars: readonly number[]) => focus === null || !cars.includes(focus);
    if (this.tb && this.tb.origin === 'focus' && lacks(this.tb.cars)) { this.endTower(now, 'contextChange', false); n++; }
    if (this.tbArm) this.tbArm = null;
    if (this.duel && (focusOnly || this.duel.origin === 'focus') && lacks(this.duel.cars)) {
      if (this.duel.shown) { this.diag.lastDuelEnd = { id: this.duel.key, at: now, reason: 'contextChange' }; n++; this.bottomFreeAt = Math.min(this.bottomFreeAt, now); }
      this.duel = null;
    }
    if (focusOnly && this.card && lacks(this.card.pair)) { this.card = null; this.cardDue = null; this.cardPair = null; this.bottomFreeAt = Math.min(this.bottomFreeAt, now); n++; }
    if (focusOnly && this.cardDue && lacks(this.cardDue.pair)) this.cardDue = null;
    if (focusOnly && this.forecast && lacks(this.forecast.pair)) { this.forecast = null; this.bottomFreeAt = Math.min(this.bottomFreeAt, now); n++; }
    if (n) this.diag.contextInvalidations++;
    void state;
  }

  /**
   * 배터리 배틀 카드 (중국 GP 2026: 3랩 ANTONELLI·HAMILTON 1위 다툼 26초, 7랩 LINDBLAD·VERSTAPPEN 9위 다툼 53초).
   * 타워 배틀과 따로 판단한다: 7랩에서는 카드가 먼저(1155s) 뜨고 타워 'BATTLE FOR 9TH'는 40초 뒤에 열렸다.
   * 기준 차(강조·관전·플레이어)가 앞차(없으면 뒤차)와 1초 안이면 그 쌍, 아니면 선두 쌍.
   * duelArmMs 동안 이어지면 뜨고, 간격이 벌어지거나 duelMaxMs가 지나면 내려간다. 앞차가 왼쪽.
   */
  private batteryDuel(state: RaceState, order: RaceState['cars'], focus: number | null, now: number, forecastOn: boolean, focusOnly = false): BatteryDuelVM | null {
    const G = RACE_GRAPHICS;
    const sc = state.session?.safetyCarStatus ?? 0;
    const usable = sc === SafetyCarStatus.None && !!order[0] && order[0].lap!.currentLapNum >= 2 && !state.redFlag.active;
    const P = BATTLE_POLICY;
    const end = (cool: number, reason = 'end') => {
      if (this.duel?.shown) {
        this.diag.lastDuelEnd = { id: this.duel.key, at: now, reason };
        this.duelCool.set(this.duel.key, now + cool / 1000);
        this.bottomFreeAt = Math.max(this.bottomFreeAt, now + G.bottomGapMs / 1000);
      }
      this.duel = null;
      return null;
    };
    if (!usable || !P.enabled) return end(P.duelPairCooldownMs, 'unusable');

    // 떠 있는 카드: 그 두 차가 붙어 있는 동안 계속 같은 카드 (기준 차·선두 쌍으로 갈아타지 않음)
    if (this.duel?.shown) {
      const d = this.duel;
      const a = state.cars[d.cars[0]], b = state.cars[d.cars[1]];
      const pa = a?.lap?.carPosition ?? 0, pb = b?.lap?.carPosition ?? 0;
      // 뒤차 = 순위 숫자가 큰 차. 예전 코드는 앞차를 골라 '앞차의 앞 간격'을 봐서, 붙어 있어도 duelMinMs(10초)마다 내려가고
      // 쿨타임 뒤 다시 뜨기를 반복했다 (베타 피드백 '배틀 그래픽이 너무 자주' 원인 중 하나)
      const back = pa > pb ? a : b;
      const close = !!a?.participant && !!b?.participant && Math.abs(pa - pb) === 1 && (back?.lap?.deltaToCarInFrontInMS ?? Infinity) <= P.exitGapMs;
      const shownMs = (now - d.shownAt) * 1000;
      this.diag.duel = { id: d.key, participants: d.cars, origin: d.origin, shownAt: d.shownAt, expiresAt: d.shownAt + P.duelMaxMs / 1000, offSince: d.offSince };
      if (shownMs >= P.duelMaxMs) return end(Math.max(P.duelPairCooldownMs, G.duelDoneCooldownMs), 'maxDisplay');
      if (close) d.offSince = null;
      else {
        if (d.offSince === null) d.offSince = now;
        if ((now - d.offSince) * 1000 >= P.exitHoldMs && shownMs >= Math.min(G.duelMinMs, P.duelMaxMs)) return end(P.duelPairCooldownMs, 'gapOpened');
      }
      // 처음 뜬 순서(왼쪽 = 그때 앞차)를 유지하고 순위 숫자만 지금 값으로
      return { id: `duel:${d.seq}`, cars: [duelDriver(a!), duelDriver(b!)] };
    }

    const gapBehind = (from: number) => order[from]?.lap!.deltaToCarInFrontInMS ?? Infinity;
    const ok = (from: number) => {
      const x = order[from - 1], y = order[from];
      if (!x || !y || gapBehind(from) > P.detectGapMs) return false;
      return (this.duelCool.get(pairKey(x.index, y.index)) ?? -Infinity) <= now;
    };
    this.diag.duel = null;
    let from: number | null = null;
    const fpos = focus !== null ? order.findIndex((c) => c.index === focus) + 1 : 0;
    if (fpos > 1 && ok(fpos - 1)) from = fpos - 1;
    else if (fpos >= 1 && ok(fpos)) from = fpos;
    else if (!focusOnly && ok(1)) from = 1;
    if (from === null) { this.duel = null; return null; }
    const origin: 'focus' | 'lead' = fpos > 0 && (from === fpos - 1 || from === fpos) ? 'focus' : 'lead';
    const a = order[from - 1]!, b = order[from]!;
    const key = pairKey(a.index, b.index);
    if (!this.duel || this.duel.key !== key) this.duel = { key, cars: [a.index, b.index], since: now, seq: ++this.duelSeq, shown: false, shownAt: 0, offSince: null, origin };
    // 같은 쌍이 duelArmMs 이어지고, 하단 가운데가 비어 있을 때만
    if ((now - this.duel.since) * 1000 < G.duelArmMs || forecastOn || this.card || now < this.bottomFreeAt) return null;
    this.duel.cars = [a.index, b.index];
    this.duel.shown = true;
    this.duel.shownAt = now;
    this.diag.duelShows++;
    return { id: `duel:${this.duel.seq}`, cars: [duelDriver(a), duelDriver(b)] };
  }
}

function pairKey(x: number, y: number): string { return x < y ? `${x}-${y}` : `${y}-${x}`; }

function duelDriver(car: CarState): BatteryDuelDriverVM {
  const p = car.participant!;
  const team = teamInfo(p.teamId);
  const ersJ = car.status?.ersStoreEnergy ?? 0;
  const ers = ersJ > 0 ? Math.max(0, Math.min(1, ersJ / ERS_MAX_J)) : null;
  const t2 = car.telemetry2;
  const overtake = t2 && t2.regulations2026 ? (t2.overtakeActive ? 'active' : t2.overtakeAvailable ? 'available' : 'none') : null;
  const throttle = car.telemetry?.throttle ?? 0;
  const last = displaySurname(p.name);
  return {
    position: car.lap!.carPosition,
    firstName: firstName(p.name, last),
    lastName: last,
    teamName: (team.cardName ?? team.name).toUpperCase(),
    teamKey: team.key,
    teamColor: team.color,
    battery: ers !== null ? Math.round(ers * 100) : null,
    boost: throttle > 0.9 && overtake !== 'active' && (ers ?? 0) > 0.05,
    overtake,
  };
}

function forecastDriver(car: CarState): BattleForecastDriverVM {
  const p = car.participant!;
  const last = displaySurname(p.name);
  const team = teamInfo(p.teamId);
  return { position: car.lap!.carPosition, firstName: firstName(p.name, last), lastName: last, teamKey: team.key, teamColor: team.color };
}

function cardDriver(car: CarState): BattleCardDriverVM {
  const p = car.participant!;
  const last = displaySurname(p.name);
  const team = teamInfo(p.teamId);
  return {
    position: car.lap!.carPosition, firstName: firstName(p.name, last), lastName: last,
    teamName: (team.cardName ?? team.name).toUpperCase(), teamKey: team.key, teamColor: team.color, raceNumber: p.raceNumber,
  };
}

interface TowerBattleState {
  key: string;
  cars: [number, number];
  origin: 'focus' | 'lead';
  from: number;
  shownAt: number;
  offSince: number | null;
  reason: string;
  /** 띄울 때의 관전 컨텍스트 version */
  ctx: number;
}

/** 개발자 진단 (방송 화면에는 안 나온다). 시각은 sessionTime 초 */
export interface BattleDiag {
  tower: { id: string; participants: number[]; origin: string; from: number; shownAt: number; expiresAt: number | null; reason: string; offSince: number | null } | null;
  towerArm: { id: string; since: number } | null;
  towerSuppressed: { id: string; reason: string; remainingMs: number } | null;
  towerCooldownLeftMs: number;
  lastTowerEnd: { id: string; at: number; reason: string; shownMs: number } | null;
  duel: { id: string; participants: number[]; origin: string; shownAt: number; expiresAt: number; offSince: number | null } | null;
  lastDuelEnd: { id: string; at: number; reason: string } | null;
  context: { focus: number | null; previous: number | null; version: number; changedAt: number } | null;
  contextInvalidations: number;
  staleRejected: number;
  towerShows: number;
  duelShows: number;
  /** 상단 가운데 알림 큐 (우선순위 사다리) */
  topQueue: { kind: string; priority: number; waitMs: number }[];
  topCurrent: string | null;
  topPreempted: number;
}
