/**
 * 드라이버 소개 하단 자막 (멕시코 GP 2026 f_00405: 피트·트랙 카메라가 한 차를 비출 때 왼쪽 아래).
 * TAG Heuer 탭 + 빨간 순위 칸 + 이름(작게) / 성(팀 색, 굵게) / 팀 이름과 로고.
 * 비추는 차(운영자 하이라이트 > 관전 모드의 spectatorCarIndex > 플레이어 차, onboard.ts focusCarIndex)가
 * 바뀔 때마다 그 차를 showMs 동안 보여 준다. 관전 중 카메라를 다른 차로 돌리면 다시 뜬다.
 * 헤일로 온보드가 켜져 있으면 헤일로가 이름을 보여 주므로 띄우지 않는다.
 */
import type { RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import { firstName } from '../shared/drivers.ts';
import type { DriverIdInfo, DriverIdVM } from '../viewmodel/types.ts';
import { displaySurname, tyreLabel, tyreLetter } from './format.ts';
import { bestLapRanking, isPoleStage, ordinal } from './quali.ts';
import { formatLapTime } from './format.ts';

const TYRE_NAME: Record<string, string> = { S: 'SOFT', M: 'MEDIUM', H: 'HARD', I: 'INTERMEDIATE', W: 'WET' };

function isRace(state: RaceState): boolean {
  const t = state.session?.sessionType;
  return t === 15 || t === 16 || t === 17;
}

/**
 * 오른쪽 칸 고르기 (AE 드라이버 카드 묶음): 1위 RACE LEADER, 그리드보다 3계단 이상 바뀌면 RACE STORY,
 * 레이스 중엔 앞차와 간격(+타이어), 그 밖(예선·연습·출발 전)은 차 번호.
 */
export function driverIdInfo(state: RaceState, carIndex: number): DriverIdInfo | null {
  const car = state.cars[carIndex];
  const lap = car?.lap;
  if (!car?.participant || !lap) return null;
  const letter = car.status ? tyreLetter(car.status.visualTyreCompound) : '?';
  if (isRace(state) && lap.currentLapNum >= 2) {
    if (lap.carPosition === 1) return { kind: 'leader' };
    if (lap.gridPosition > 0 && Math.abs(lap.gridPosition - lap.carPosition) >= 3) return { kind: 'story', started: ordinal(lap.gridPosition), now: ordinal(lap.carPosition), raceNumber: car.participant.raceNumber || undefined };
    const ahead = state.cars.find((c) => c.lap?.carPosition === lap.carPosition - 1 && c.participant);
    // 앞차와 간격은 두 드라이버 카드 (사용자 2026-12-12: gap-battle 그래픽)
    if (ahead && lap.deltaToCarInFrontInMS > 0 && lap.deltaToCarInFrontInMS < 60_000) {
      const at = teamInfo(ahead.participant!.teamId); const al = displaySurname(ahead.participant!.name);
      return { kind: 'duel', value: `+${(lap.deltaToCarInFrontInMS / 1000).toFixed(3)}`, trend: null,
        ahead: { position: ahead.lap!.carPosition, firstName: firstName(ahead.participant!.name, al), lastName: al, teamName: (at.cardName ?? at.name).toUpperCase(), teamKey: at.key, teamColor: at.color } };
    }
    if (letter !== '?') return { kind: 'tyre', compound: TYRE_NAME[letter] ?? tyreLabel(letter), ageLaps: car.status?.tyresAgeLaps ?? null };
  }
  // 예선 마지막 단계(Q3 등) 1위만 PIRELLI POLE POSITION 카드. Q1·Q2 1위에 띄우면 폴처럼 보인다 (인게임 퀄리 1240초)
  if (isPoleStage(state.session?.sessionType)) {
    const top = bestLapRanking(state)[0];
    if (top && top.carIndex === carIndex) return { kind: 'pole', time: formatLapTime(top.lap.lapMs), tyre: letter === '?' ? null : tyreLabel(letter) };
  }
  // 예선·연습: 1위와 기록 차 + 타이어 (사용자 2026-12-12: 'GAP TO VERSTAPPEN / MEDIUM TYRE' 카드는 퀄리파잉에)
  if (!isRace(state)) {
    const rank = bestLapRanking(state); const me = rank.findIndex((r) => r.carIndex === carIndex);
    if (me > 0) {
      const top = state.cars[rank[0]!.carIndex]!;
      return { kind: 'gap', value: `+${((rank[me]!.lap.lapMs - rank[0]!.lap.lapMs) / 1000).toFixed(3)}`, label: 'GAP TO', name: displaySurname(top.participant!.name), nameColor: teamInfo(top.participant!.teamId).color, tyre: letter === '?' ? null : tyreLabel(letter), trend: null };
    }
  }
  return car.participant.raceNumber > 0 ? { kind: 'number', raceNumber: car.participant.raceNumber } : null;
}

export const DRIVER_ID = {
  showMs: 7000,
  /** 관전 대상이 이만큼 그대로여야 띄운다 (빠르게 A→B→C로 넘기면 마지막 차만. 2026-12-16 하단 점검) */
  settleMs: 1000,
  /** 아래쪽 가운데가 막혀 있으면 이만큼까지만 기다리고 포기 (늦게 뜬 소개는 이미 지난 장면) */
  maxWaitMs: 4000,
  /** 다른 하단 그래픽이 내려간 뒤 퇴장 애니메이션이 끝날 때까지 */
  afterBusyMs: 1000,
  /** 같은 차를 다시 소개하기까지 (A→B→A로 금방 돌아오면 다시 띄우지 않음) */
  reshowMs: 45000,
};

export class DriverIdDirector {
  private lastHl: number | null = null;
  private car: number | null = null;
  /** 관전 대상이 바뀐 시각 (ms) */
  private since = 0;
  /** 실제로 화면에 뜬 시각. null = 아직 (기다리는 중이거나 포기) */
  private shownAt: number | null = null;
  private skipped = false;
  private busyAt = -Infinity;
  private lastShown = new Map<number, number>();
  private sessionUID: bigint | null = null;
  private seq = 0;
  private infoKind: string | null = null;
  private lastInfo: DriverIdInfo | null = null;
  private prevGap: number | null = null;
  private trend: 'up' | 'down' | null = null;

  /** 지금 떠 있는 소개가 끝나는 시각 (sessionTime 초). 엔진이 하단 배틀 그래픽을 그때까지 미룬다 */
  endsAt(): number | null {
    return this.shownAt === null ? null : (this.shownAt + DRIVER_ID.showMs) / 1000;
  }

  /** blocked: 이번 프레임에 아래쪽 가운데를 다른 그래픽(배틀 카드·배터리·예고·랩 타이머)이 쓰고 있음 */
  build(state: RaceState, focus: number | null, haloOn: boolean, blocked = false): DriverIdVM | null {
    const now = state.sessionTime * 1000;
    if (state.sessionUID !== this.sessionUID) { this.sessionUID = state.sessionUID; this.lastShown.clear(); this.lastHl = null; this.car = null; this.shownAt = null; this.busyAt = -Infinity; }
    if (blocked) this.busyAt = now;
    if (focus !== this.lastHl) {
      this.lastHl = focus;
      this.shownAt = null; this.skipped = false;
      if (focus !== null) { this.car = focus; this.since = now; this.seq++; this.infoKind = null; this.lastInfo = null; this.prevGap = null; this.trend = null; }
      else this.car = null;
    }
    if (this.car === null || haloOn || this.skipped) return null;
    if (now < this.since) { this.since = now; this.shownAt = null; } // 리플레이로 시간이 되감기면 다시 센다
    if (this.shownAt === null) {
      if (now - this.since < DRIVER_ID.settleMs) return null;
      const last = this.lastShown.get(this.car);
      if (last !== undefined && now >= last && now - last < DRIVER_ID.reshowMs) { this.skipped = true; return null; }
      if (blocked || now - this.busyAt < DRIVER_ID.afterBusyMs) {
        if (now - this.since > DRIVER_ID.settleMs + DRIVER_ID.maxWaitMs) this.skipped = true;
        return null;
      }
      const c = state.cars[this.car];
      if (!c?.participant || !c.lap) return null; // 새 관전 차 데이터가 아직 없음: 기다린다
      this.shownAt = now;
      this.lastShown.set(this.car, now);
    }
    if (now - this.shownAt > DRIVER_ID.showMs) return null;
    const car = state.cars[this.car];
    if (!car?.participant || !car.lap) return null;
    const team = teamInfo(car.participant.teamId);
    const last = displaySurname(car.participant.name);
    // 보여 주는 동안 칸 종류는 처음 고른 것으로 고정하고 값만 갱신한다
    let info = driverIdInfo(state, this.car);
    if (this.infoKind === null) this.infoKind = info?.kind ?? 'none';
    if ((info?.kind ?? 'none') !== this.infoKind) {
      // 레이스 스토리는 순위가 바뀌어 조건(3계단)을 벗어나도 NOW를 실시간으로 갱신 (사용자 2026-12-12)
      const lap = car.lap;
      info = this.infoKind === 'story' && lap.gridPosition > 0 && lap.carPosition > 0
        ? { kind: 'story', started: ordinal(lap.gridPosition), now: ordinal(lap.carPosition), raceNumber: car.participant.raceNumber || undefined }
        : this.lastInfo;
    }
    // AE Live Gap: 간격이 벌어지면 노랑, 줄면 초록 (값이 바뀐 뒤 계속 그 색)
    if (info?.kind === 'gap' || info?.kind === 'duel') {
      const v = parseFloat(info.value);
      if (this.prevGap !== null && v !== this.prevGap) this.trend = v > this.prevGap ? 'up' : 'down';
      this.prevGap = v;
      info = { ...info, trend: this.trend };
    }
    this.lastInfo = info;
    return {
      id: `${this.car}:${this.seq}`,
      position: car.lap.carPosition,
      info,
      firstName: firstName(car.participant.name, last),
      lastName: last,
      teamName: (team.cardName ?? team.name).toUpperCase(),
      teamKey: team.key,
      teamColor: team.color,
    };
  }
}
