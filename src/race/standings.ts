/**
 * 챔피언십 순위: 로스터에 적은 시즌 점수(이 경기 전) + 지금 순위로 얻을 점수.
 * 점수를 모르는 드라이버는 0점으로 치지 않고 표에서 뺀다.
 */
import type { CommonRaceState } from './derive.ts';
import { sessionKindOf } from './fields.ts';
import type { EntryId, RosterSnapshot, TeamId } from './roster.ts';
import { isOut } from './store.ts';
import { numOf } from './values.ts';

export interface DriverStanding { driverId: string; entryId: EntryId | null; teamId: TeamId | null; lastName: string; number: number | null; base: number; gain: number | null; total: number; /** 이 경기 전 순위 */ before: number }
export interface TeamStanding { teamId: TeamId; base: number; gain: number; total: number }

export const pointsTable = (roster: Pick<RosterSnapshot, 'points'>): number[] => roster.points.split(',').map(Number).filter((n) => Number.isFinite(n));

/** 지금 순위로 얻을 점수. 레이스가 아니거나 빠진 차는 0 */
export function pointsFor(r: CommonRaceState, e: EntryId, table: readonly number[]): number {
  if (sessionKindOf(numOf(r.session.sessionType)) !== 'race' || isOut(r.driverStates[e])) return 0;
  return table[r.classification.indexOf(e)] ?? 0;
}

export function driverStandings(r: CommonRaceState, roster: RosterSnapshot, live: boolean): DriverStanding[] {
  const table = pointsTable(roster);
  const rows: DriverStanding[] = [];
  for (const d of roster.drivers) {
    if (d.record.points === null) continue;
    const p = Object.values(r.participants).find((x) => x.driverId === d.id) ?? null;
    const gain = live && p ? pointsFor(r, p.entryId, table) : null;
    rows.push({ driverId: d.id, entryId: p?.entryId ?? null, teamId: p?.teamId ?? d.teamId, lastName: d.lastName, number: p?.number ?? d.number, base: d.record.points, gain, total: d.record.points + (gain ?? 0), before: 0 });
  }
  rows.sort((a, b) => b.base - a.base);
  rows.forEach((x, i) => { x.before = i + 1; });
  return rows.sort((a, b) => b.total - a.total || a.before - b.before);
}

/** 컨스트럭터: 시즌 점수는 소속 팀, 이번 경기 점수는 그 경기에서 탄 팀으로 더한다 */
export function teamStandings(r: CommonRaceState, roster: RosterSnapshot, live: boolean): TeamStanding[] {
  const sum = new Map<TeamId, TeamStanding>();
  const of = (id: TeamId | null): TeamStanding | null => {
    if (id === null) return null;
    let t = sum.get(id);
    if (!t) { t = { teamId: id, base: 0, gain: 0, total: 0 }; sum.set(id, t); }
    return t;
  };
  for (const d of roster.drivers) if (d.record.points !== null) { const t = of(d.teamId); if (t) t.base += d.record.points; }
  if (!sum.size) return [];
  if (live) { const table = pointsTable(roster); for (const p of Object.values(r.participants)) { const g = pointsFor(r, p.entryId, table); if (g) { const t = of(p.teamId); if (t) t.gain += g; } } }
  const known = new Set(roster.teams.map((t) => t.id));
  return [...sum.values()].filter((t) => known.has(t.teamId)).map((t) => ({ ...t, total: t.base + t.gain })).sort((a, b) => b.total - a.total || b.base - a.base);
}

export const pointsText = (v: number): string => String(Math.round(v * 10) / 10);
