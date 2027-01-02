/** 수동 모드와 Studio가 함께 쓰는 경기 화면의 재료: 줄, 이름, 색 */
import type { CommonRaceState } from '../../../race/derive.ts';
import { broadcastText, driverFullName, participantsOf, type EntryId, type Participant, type RosterSnapshot, type Team } from '../../../race/roster.ts';
import type { DriverCells } from '../../../race/store.ts';
import type { Opt } from '../base/controls.ts';
import { L } from '../base/i18n.ts';

export type StateView = Pick<CommonRaceState, 'session' | 'classification' | 'driverStates' | 'overtakes' | 'pitStops' | 'penalties' | 'marshalZones' | 'incidents' | 'focusedDriver'>;
export interface RaceView { roster: RosterSnapshot; state: StateView }

export interface RaceRow { e: EntryId; pos: number; p: Participant; team: Team | null; cells: DriverCells }

export class RosterIndex {
  readonly roster: RosterSnapshot;
  readonly participants: Participant[];
  readonly byEntry: Map<EntryId, Participant>;
  readonly teams: Map<string, Team>;
  constructor(r: RosterSnapshot) {
    this.roster = r;
    this.participants = participantsOf(r);
    this.byEntry = new Map(this.participants.map((p) => [p.entryId, p]));
    this.teams = new Map(r.teams.map((t) => [t.id, t]));
  }
  team(e: EntryId): Team | null { const p = this.byEntry.get(e); return p?.teamId ? this.teams.get(p.teamId) ?? null : null; }
  name(e: EntryId | null | undefined): string { const p = e ? this.byEntry.get(e) : undefined; return p ? `${p.firstName ? `${p.firstName} ` : ''}${broadcastText(p.lastName)}` : L('없음', 'None'); }
  code(e: EntryId | null | undefined): string { return (e && this.byEntry.get(e)?.code) || '?'; }
  /** 고르기 목록. 순위 순서가 있으면 그 순서로 */
  options(order: readonly EntryId[] = this.participants.map((p) => p.entryId), none?: string): Opt[] {
    const list = order.map((e, i) => ({ v: e, label: `${i + 1}  ${this.name(e)}` }));
    return none === undefined ? list : [{ v: '', label: none }, ...list];
  }
}

export function raceRows(x: RosterIndex, s: StateView): RaceRow[] {
  return s.classification.flatMap((e, i) => { const p = x.byEntry.get(e); return p ? [{ e, pos: i + 1, p, team: x.team(e), cells: s.driverStates[e] ?? {} }] : []; });
}
export const fullName = driverFullName;
