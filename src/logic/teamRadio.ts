/**
 * 팀 라디오 카드 (중계 11_team_radio).
 * 게임 UDP에는 무전 내용이 없다. 운영자가 디버그 화면에서 드라이버(와 인용문)를 골라 띄운다.
 * - 등장 직후에는 헤더(이름·RADIO·번호·파형)만, TEAM_RADIO.expandAfterMs 뒤 인용문 칸이 펼쳐진다.
 * - TEAM_RADIO.holdMs 뒤 사라진다. 운영자가 끄면 바로.
 * 시간은 sessionTime 기준 (리플레이·일시정지에서도 화면과 맞도록).
 */
import type { RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import type { TeamRadioVM } from '../viewmodel/types.ts';
import { displaySurname } from './format.ts';

export const TEAM_RADIO = {
  expandAfterMs: 2000,
  holdMs: 10000,
  /** 인용문 최대 길이 (카드 6줄) */
  maxQuote: 140,
} as const;

export class TeamRadioDirector {
  private cur: { carIndex: number; quote: string | null; since: number | null; seq: number } | null = null;
  private seq = 0;

  /** carIndex null이면 내린다 */
  trigger(carIndex: number | null, quote?: string | null): void {
    if (carIndex === null) { this.cur = null; return; }
    const q = (quote ?? '').trim().slice(0, TEAM_RADIO.maxQuote);
    this.cur = { carIndex, quote: q ? q.toUpperCase() : null, since: null, seq: ++this.seq };
  }

  build(state: RaceState): TeamRadioVM | null {
    const c = this.cur;
    if (!c) return null;
    const now = state.sessionTime;
    if (c.since === null || now < c.since) c.since = now; // 첫 VM 시점부터 잰다
    if ((now - c.since) * 1000 >= TEAM_RADIO.holdMs) { this.cur = null; return null; }
    const car = state.cars[c.carIndex];
    if (!car?.participant) return null;
    const team = teamInfo(car.participant.teamId);
    return {
      id: `radio:${c.seq}`,
      lastName: displaySurname(car.participant.name),
      raceNumber: car.participant.raceNumber,
      teamKey: team.key,
      teamColor: team.color,
      quote: c.quote,
      expanded: c.quote !== null && (now - c.since) * 1000 >= TEAM_RADIO.expandAfterMs,
    };
  }
}
