import { emptyRecord, entriesFrom, newChampionship, newDriver, newTeam, snapshotRoster, type Championship, type RosterSnapshot } from '../src/race/roster.ts';
import { graphicDef, readProps, type Binding, type GraphicId } from '../src/race/graphics/registry.ts';
import { msToFlicks, secToFlicks } from '../src/race/time.ts';
import type { GraphicInstance } from '../src/race/vm.ts';
import type { CommonRaceState } from '../src/race/derive.ts';

const LAST = ['Aster', 'Birch', 'Cedar', 'Dahlia', 'Elm', 'Fern', 'Ginger', 'Hazel', 'Iris', 'Juniper', 'Koa', 'Laurel', 'Maple', 'Nettle', 'Oak', 'Poppy', 'Quince', 'Rowan', 'Sage', 'Thyme', 'Umber', 'Violet', 'Willow', 'Yarrow', 'Zinnia', 'Acacia', 'Basil', 'Clover', 'Daisy', 'Erica'];

/** 지어낸 리그: 팀당 두 명, d1·d2…, t1… */
export function league(n = 6): Championship {
  const c = newChampionship('league', '테스트 리그', '2027-01-02');
  c.series = 'MINION LEAGUE'; c.season = '2027';
  for (let i = 0; i < Math.ceil(n / 2); i++) c.teams.push(newTeam({ id: `t${i + 1}`, name: `Team ${i + 1}`, color: `#${((0x203040 + i * 0x151515) % 0x1000000).toString(16).padStart(6, '0').toUpperCase()}` }));
  for (let i = 0; i < n; i++) c.drivers.push({ ...newDriver({ id: `d${i + 1}`, firstName: 'Test', lastName: LAST[i % LAST.length]!, number: i + 1, teamId: `t${Math.floor(i / 2) + 1}` }), record: { ...emptyRecord(), points: Math.max(0, 100 - i * 10) } });
  return c;
}
export function roster(n = 6): RosterSnapshot { const c = league(n); return snapshotRoster(c, entriesFrom(c, n), '2027-01-02'); }
export const entryIds = (r: RosterSnapshot): string[] => r.entries.map((e) => e.id);

let seq = 0;
export function graphic(id: GraphicId, p: { props?: Record<string, unknown>; bind?: Binding | null; bind2?: Binding | null; age?: number; z?: number; start?: number; id?: string; state?: CommonRaceState } = {}): GraphicInstance {
  return { id: p.id ?? `g${++seq}`, graphic: id, props: readProps(graphicDef(id), p.props ?? {}), bind: p.bind ?? null, bind2: p.bind2 ?? null, age: p.age ?? 0, start: secToFlicks(p.start ?? 0), z: p.z ?? 0, ...(p.state ? { state: p.state } : {}) };
}
export const D = (entryId: string): Binding => ({ kind: 'driver', entryId });
export const ms = msToFlicks;
