/** 경기 준비: 챔피언십, 참가 차량, 서킷, 경기 이름. 수동 모드와 새 Studio 프로젝트가 함께 쓴다 */
import type { CircuitChoice, StudioCircuit } from '../../server/circuits.ts';
import { entriesFrom, type Championship, type Entry, type RosterSnapshot } from '../../../race/roster.ts';
import type { GapBasis } from '../../../race/store.ts';
import type { Rules } from '../../../race/legacy.ts';
import { api } from '../base/api.ts';
import { button, field, numberControl, selectControl, textControl, type Opt } from '../base/controls.ts';
import { empty, h } from '../base/dom.ts';
import { L } from '../base/i18n.ts';
import { attempt, dialog } from '../base/overlay.ts';
import { EntryEditor } from '../championship/entries.ts';

export interface RaceSetup { championshipId: string | null; entries: Entry[]; circuitId: number | null; event: string; round: string; basis: GapBasis; rules: Rules }
export interface SetupSource { roster: RosterSnapshot; setup: Omit<RaceSetup, 'entries' | 'championshipId'> }

export const circuitOptions = (list: readonly CircuitChoice[], none: string): Opt[] => [{ v: '', label: none },
  ...list.filter((c) => c.custom).map((c) => ({ v: String(c.trackId), label: label(c), group: L('내 서킷', 'My circuits') })), ...list.filter((c) => !c.custom && c.outline).map((c) => ({ v: String(c.trackId), label: label(c), group: L('지도가 있는 서킷', 'Circuits with a map') })), ...list.filter((c) => !c.custom && !c.outline).map((c) => ({ v: String(c.trackId), label: label(c), group: L('이름만 있는 서킷 (지도 없음)', 'Name only (no map)') }))];
const label = (c: CircuitChoice) => `${c.name}${c.length ? `  ${(c.length / 1000).toFixed(3)} km` : ''}`;
export const loadCircuits = async (): Promise<CircuitChoice[]> => (await api.get<{ circuits: CircuitChoice[] }>('/api/studio/circuits')).circuits;

/** 다른 게임의 서킷을 이름과 길이만으로 만든다 (지도는 나중에 그릴 수 있다) */
export async function newCircuitDialog(old: StudioCircuit | null = null): Promise<number | null> {
  const v = { name: old?.circuit.name ?? '', city: old?.city ?? '', country: old?.country ?? '', length: old?.circuit.trackLength ?? null as number | null };
  let id: number | null = null;
  const d = dialog({
    title: old ? L('서킷 정보', 'Circuit details') : L('내 서킷 만들기', 'Create a circuit'), width: 420,
    body: h('div', { class: 'form' }, field(L('서킷 이름', 'Circuit name'), textControl({ value: v.name, max: 60, change: (x) => { v.name = x; d.refresh(); } })), field(L('도시', 'City'), textControl({ value: v.city, max: 60, placeholder: L('세션 정보 띠의 장소', 'Place in the session strip'), change: (x) => { v.city = x; } })),
      field(L('국가 코드', 'Country code'), textControl({ value: v.country, max: 2, placeholder: 'kr', change: (x) => { v.country = x; } })), field(L('한 바퀴 길이', 'Lap length'), numberControl({ value: v.length, min: 501, max: 19_999, decimals: 0, unit: 'm', nullable: true, change: (x) => { v.length = x; d.refresh(); } }))),
    buttons: [{ label: L('취소', 'Cancel'), value: 'no' }, { label: old ? L('저장', 'Save') : L('만들기', 'Create'), value: 'yes', kind: 'primary', disabled: () => !v.name.trim() || !v.length }],
    before: async (b) => { if (b !== 'yes') return true; const r = await attempt(() => (old ? api.put<{ circuit: StudioCircuit }>(`/api/studio/circuits/${old.circuit.trackId}`, { ...v, sector2: frac(old, 'sector2'), sector3: frac(old, 'sector3'), zones: old.circuit.learned?.marshalStarts.length ?? 0 }) : api.post<{ circuit: StudioCircuit }>('/api/studio/circuits', { ...v, zones: 18 }))); if (r) id = r.circuit.circuit.trackId; return !!r; },
  });
  await d.done;
  return id;
}
const frac = (c: StudioCircuit, k: 'sector2' | 'sector3') => { const v = c.circuit.learned?.[k]; return typeof v === 'number' ? v / c.circuit.trackLength : null; };

/** null = 취소 */
export async function setupDialog(src: SetupSource, o: { title: string; ok: string }): Promise<(RaceSetup & { championship: Championship | null }) | null> {
  const [all, circuits0] = await Promise.all([api.get<{ championships: { id: string; name: string; season: string }[] }>('/api/championships').then((r) => r.championships), loadCircuits()]);
  let circuits = circuits0, champ: Championship | null = null;
  const v: RaceSetup = { championshipId: src.roster.championshipId, entries: src.roster.entries, ...src.setup };
  const keep = !!src.roster.entries.length;
  const load = async (id: string | null) => { champ = id ? (await api.get<{ championship: Championship }>(`/api/championships/${id}`)).championship : null; };
  if (v.championshipId && all.some((c) => c.id === v.championshipId)) await load(v.championshipId).catch(() => undefined); else if (!keep && all.length) { v.championshipId = all[0]!.id; await load(v.championshipId); v.entries = entriesFrom(champ!); }
  const source = () => champ ?? { teams: src.roster.teams, drivers: src.roster.drivers };
  const editor = new EntryEditor(source(), v.entries.filter((e) => source().drivers.some((d) => d.id === e.driverId)), (list) => { v.entries = list; d.refresh(); });
  const note = h('p', { class: 'form-note' });
  const say = () => empty(note, !all.length ? L('아직 챔피언십이 없습니다. 위쪽의 챔피언십 화면에서 팀과 드라이버를 먼저 등록하세요.', 'There is no championship yet. Add teams and drivers in the Championships screen first.') : L('참가 차량은 지금의 로스터를 복사해 둡니다. 나중에 챔피언십을 고쳐도 이 경기는 바뀌지 않습니다.', 'The roster is copied into this race. Later changes to the championship do not affect it.'));
  say();
  const circuit = selectControl({ value: v.circuitId === null ? '' : String(v.circuitId), options: circuitOptions(circuits, L('정하지 않음', 'None')), change: (x) => { v.circuitId = x === '' ? null : Number(x); } });
  const d = dialog({
    title: o.title, width: 720, height: 'min(720px, 92vh)', class: 'tall',
    body: h('div', { class: 'setup' },
      h('div', { class: 'setup-top' },
        field(L('챔피언십', 'Championship'), selectControl({ value: v.championshipId ?? '', options: [...(all.some((c) => c.id === v.championshipId) ? [] : [{ v: v.championshipId ?? '', label: src.roster.championshipName || L('고르세요', 'Choose') }]), ...all.map((c) => ({ v: c.id, label: `${c.name}${c.season ? ` ${c.season}` : ''}` }))], change: (id) => void attempt(async () => { await load(id || null); v.championshipId = id || null; v.entries = champ ? entriesFrom(champ) : []; editor.setSource(source(), v.entries); d.refresh(); }) })),
        field(L('경기 이름', 'Event name'), textControl({ value: v.event, placeholder: 'KOREAN GRAND PRIX', max: 60, change: (x) => { v.event = x; } })),
        field(L('라운드', 'Round'), textControl({ value: v.round, placeholder: '3', max: 20, change: (x) => { v.round = x; } })),
        h('div', { class: 'field' }, h('span', { class: 'fl' }, L('서킷', 'Circuit')), h('span', { class: 'bind-in' }, circuit.el, button(L('내 서킷 만들기', 'Create'), async () => { const id = await newCircuitDialog(); if (id === null) return; circuits = await loadCircuits(); v.circuitId = id; circuit.options(circuitOptions(circuits, L('정하지 않음', 'None'))); circuit.set(String(id)); }))),
        field(L('간격 기준', 'Gap basis'), selectControl<GapBasis>({ value: v.basis, options: [{ v: 'interval', label: L('앞차와의 간격을 넣고 선두 격차를 계산', 'Enter intervals, calculate gaps') }, { v: 'gap', label: L('선두 격차를 넣고 앞차와의 간격을 계산', 'Enter gaps, calculate intervals') }], change: (x) => { v.basis = x; } })),
        field(L('규정', 'Rules'), selectControl<Rules>({ value: v.rules, options: [{ v: 'drs', label: L('DRS 방식', 'DRS') }, { v: 'aero2026', label: L('2026 방식 (직선 모드, 오버테이크 모드)', '2026 (straight mode, overtake mode)') }], change: (x) => { v.rules = x; } }), { title: L('헤일로와 배터리 그래픽의 표시 방식', 'How the halo and battery graphics look') })),
      editor.el, note),
    buttons: [{ label: L('취소', 'Cancel'), value: 'no' }, { label: o.ok, value: 'yes', kind: 'primary', disabled: () => !v.entries.length }],
  });
  return (await d.done) === 'yes' ? { ...v, championship: champ } : null;
}
