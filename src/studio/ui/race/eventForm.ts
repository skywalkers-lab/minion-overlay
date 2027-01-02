/** 레이스 이벤트 입력: 명세(EVENT_SPECS)에 적힌 항목만 보인다. 수동 모드와 Studio Inspector가 함께 쓴다 */
import { effectOn, EVENT_SPECS, eventSpec, type DataSpec, type EffectKey, type EventData, type RaceEvent, type RaceEventType } from '../../../race/events.ts';
import { fieldDef } from '../../../race/fields.ts';
import { graphicDef, type GraphicId } from '../../../race/graphics/registry.ts';
import { checkControl, field, numberControl, selectControl, textControl, timeControl, type Opt } from '../base/controls.ts';
import { h } from '../base/dom.ts';
import { L, lang, nameOf } from '../base/i18n.ts';
import type { RosterIndex } from './model.ts';

export const EVENT_GROUPS: Record<string, { ko: string; en: string }> = {
  position: { ko: '순위', en: 'Position' }, pit: { ko: '피트·타이어', en: 'Pits and tyres' }, stewards: { ko: '판정', en: 'Stewards' }, flag: { ko: '깃발', en: 'Flags' }, session: { ko: '세션', en: 'Session' }, other: { ko: '그 밖', en: 'Other' },
};
export const eventTypeOptions = (): Opt<RaceEventType>[] => EVENT_SPECS.map((s) => ({ v: s.type, label: nameOf(s), group: nameOf(EVENT_GROUPS[s.group]!) }));

export type EventPatch = Partial<Pick<RaceEvent, 'type' | 'primary' | 'secondary' | 'cause' | 'note'>> & { data?: EventData; effects?: Partial<Record<EffectKey, boolean>> };
export interface SlotView { slot: string; graphic: GraphicId; on: boolean; note?: string }

export interface EventFormOptions {
  ev: RaceEvent;
  roster: RosterIndex;
  order: readonly string[];
  change(p: EventPatch): void;
  /** 종류를 바꿀 수 있는지 */
  types?: boolean;
  slots: readonly SlotView[];
  onSlot(slot: string, on: boolean): void;
  /** 이 사건 뒤에 덧붙일 칸 (이어지는 시간 등) */
  extra?: HTMLElement | null;
}

/** 입력 화면 하나. 종류가 바뀌면 새로 만든다 */
export function eventForm(o: EventFormOptions): HTMLElement {
  const { ev, roster } = o, sp = eventSpec(ev.type), el = h('div', { class: 'form' });
  const part = (...c: (HTMLElement | null)[]) => { const list = c.filter((x): x is HTMLElement => !!x); if (list.length) el.appendChild(h('div', { class: 'form-part' }, ...list)); };

  const who = (need: string, k: 'primary' | 'secondary', label: string) => (need === 'none' ? null
    : field(label, selectControl({ value: ev[k] ?? '', options: roster.options(o.order, need === 'required' ? L('고르세요', 'Choose') : L('정하지 않음', 'None')), change: (v) => o.change({ [k]: v || null } as EventPatch) })));
  part(o.types ? field(L('사건', 'Event'), selectControl({ value: ev.type, options: eventTypeOptions(), change: (v) => o.change({ type: v }) })) : null,
    who(sp.primary, 'primary', (lang === 'ko' ? sp.primaryKo : sp.primaryEn) ?? L('드라이버', 'Driver')), who(sp.secondary, 'secondary', (lang === 'ko' ? sp.secondaryKo : sp.secondaryEn) ?? L('대상 차량', 'Other car')),
    ...sp.data.map((d) => dataField(d, ev.data, (v) => o.change({ data: { ...ev.data, [d.key]: v } as EventData }))), o.extra ?? null);

  if (sp.effects.length) part(h('div', { class: 'form-head' }, h('span', null, L('함께 바꿀 데이터', 'Data to update'))), ...sp.effects.map((e) => checkControl({ value: effectOn(ev, e.key), label: nameOf(e), change: (v) => o.change({ effects: { ...ev.effects, [e.key]: v } }) }).el));
  if (o.slots.length) part(h('div', { class: 'form-head' }, h('span', null, L('함께 띄울 그래픽', 'Graphics to show'))), ...o.slots.map((s) => checkControl({ value: s.on, label: s.note ? `${nameOf(graphicDef(s.graphic))} (${s.note})` : nameOf(graphicDef(s.graphic)), change: (v) => o.onSlot(s.slot, v) }).el));
  return el;
}

function dataField(d: DataSpec, data: EventData, put: (v: unknown) => void): HTMLElement {
  const cur = data[d.key], name = `${nameOf(d)}${d.required ? '' : ''}`, num = typeof cur === 'number' ? cur : null;
  switch (d.kind) {
    case 'text': return field(name, textControl({ value: typeof cur === 'string' ? cur : '', max: 80, change: (v) => put(v || undefined) }));
    case 'int': case 'num': case 'trackPos': return field(name, numberControl({ value: num, nullable: !d.required, step: 1, decimals: d.kind === 'int' ? 0 : 2, ...(d.min !== undefined ? { min: d.min } : {}), ...(d.max !== undefined ? { max: d.max } : {}), ...(d.unit ? { unit: d.unit } : {}), change: (v) => put(v ?? undefined) }));
    case 'gap': case 'lapTime': return field(name, timeControl({ value: num, nullable: true, min: d.min ?? 0, placeholder: d.kind === 'gap' ? '0.842' : d.key === 'stationaryMs' ? '2.4' : '1:24.934', change: (v) => put(v ?? undefined) }));
    case 'enum': return field(name, selectControl({ value: String(cur ?? d.def ?? ''), options: (d.options ?? []).map((x) => ({ v: x.v, label: nameOf(x) })), change: put }));
    case 'tyre': return field(name, selectControl({ value: typeof cur === 'string' ? cur : '', options: [{ v: '', label: d.required ? L('고르세요', 'Choose') : L('정하지 않음', 'None') }, ...fieldDef('tyre').options!.map((x) => ({ v: String(x.v), label: `${x.v}  ${nameOf(x)}` }))], change: (v) => put(v || undefined) }));
    case 'sectors': {
      const on = new Set(Array.isArray(cur) ? (cur as number[]) : []);
      return h('div', { class: 'field' }, h('span', { class: 'fl' }, name), h('span', { class: 'seg' }, ...[1, 2, 3].map((n) => { const b = h('button', { type: 'button', class: on.has(n) ? 'on' : '', 'aria-pressed': on.has(n), onclick: () => { on.has(n) ? on.delete(n) : on.add(n); b.classList.toggle('on', on.has(n)); put(on.size ? [...on].sort() : undefined); } }, String(n)); return b; })));
    }
    case 'zones': return field(name, textControl({ value: Array.isArray(cur) ? (cur as number[]).map((z) => z + 1).join(', ') : '', placeholder: L('예: 4, 5 또는 4-6', 'e.g. 4, 5 or 4-6'), change: (v) => { const z = readZones(v); put(z.length ? z : undefined); } }), { title: L('마샬 구간 번호. 구간만으로 사고의 정확한 지점을 정하지 않습니다: 지점은 사고 위치에 따로 적습니다.', 'Marshal zone numbers. A zone never sets the exact place of an incident: enter that separately.') });
  }
}

/** '4, 6-8' → [3, 5, 6, 7] (저장은 0부터) */
export function readZones(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d+)(?:\s*[-~]\s*(\d+))?/g)) { const a = Number(m[1]), b = Number(m[2] ?? m[1]); for (let i = Math.min(a, b); i <= Math.max(a, b) && i <= 60; i++) if (i >= 1) out.add(i - 1); }
  return [...out].sort((a, b) => a - b);
}
