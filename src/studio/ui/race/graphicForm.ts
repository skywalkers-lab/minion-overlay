/** 그래픽 하나의 속성 입력: 등록 목록(GRAPHICS)에 적힌 것만 보인다. 수동 모드 조작판과 Studio Inspector가 함께 쓴다 */
import { ANCHORS, BINDING_KINDS, bindingKinds, defaultTransform, isFree, type Anchor, type Binding, type BindingKind, type GraphicDef, type PropDef, type PropValue, type Transform } from '../../../race/graphics/registry.ts';
import { checkControl, colorControl, field, imageControl, numberControl, selectControl, textControl, timeControl, type Control } from '../base/controls.ts';
import { h } from '../base/dom.ts';
import { L, lang, nameOf } from '../base/i18n.ts';
import type { RosterIndex } from './model.ts';

export interface GraphicValues { props: Record<string, PropValue>; bind: Binding | null; bind2: Binding | null; transform: Transform | null }
export type GraphicPatch = { props?: Record<string, PropValue>; bind?: Binding | null; bind2?: Binding | null; transform?: Transform | null };

const ANCHOR_MARK: Record<Anchor, string> = { tl: '↖', t: '↑', tr: '↗', l: '←', c: '·', r: '→', bl: '↙', b: '↓', br: '↘' };

export class GraphicForm {
  readonly el = h('div', { class: 'form' });
  private readonly props = h('div', { class: 'form-part' });
  private v: GraphicValues;
  private readonly def: GraphicDef;
  private readonly x: RosterIndex;
  private readonly order: readonly string[];
  private readonly change: (p: GraphicPatch, live?: boolean) => void;
  private readonly controls = new Map<string, Control<never>>();

  constructor(o: { def: GraphicDef; values: GraphicValues; roster: RosterIndex; order: readonly string[]; change(p: GraphicPatch, live?: boolean): void; transform?: boolean }) {
    this.def = o.def; this.v = { ...o.values }; this.x = o.roster; this.order = o.order; this.change = o.change;
    if (o.def.targets) this.el.appendChild(this.bindings());
    this.el.appendChild(this.props);
    this.drawProps();
    if (o.transform !== false) this.el.appendChild(this.place());
    const note = lang === 'ko' ? o.def.noteKo : o.def.noteEn;
    if (note) this.el.appendChild(h('p', { class: 'form-note' }, `${note}.`));
  }

  /** 밖에서 값이 바뀌었을 때 (미리보기에서 끌기, 실행 취소) */
  set(v: GraphicValues): void {
    const shape = (p: Record<string, PropValue>) => this.def.props.filter((d) => this.shown(d, p)).map((d) => d.key).join();
    const redraw = shape(this.v.props) !== shape(v.props);
    this.v = { ...v };
    if (redraw) this.drawProps();
    for (const d of this.def.props) this.controls.get(d.key)?.set((v.props[d.key] ?? d.def) as never);
    const t = v.transform ?? defaultTransform(this.def.id);
    for (const k of ['x', 'y'] as const) this.controls.get(`t.${k}`)?.set(t[k] as never);
    for (const k of ['scale', 'opacity'] as const) this.controls.get(`t.${k}`)?.set((t[k] * 100) as never);
    this.controls.get('t.anchor')?.set(t.anchor as never);
  }

  private shown(d: PropDef, p: Record<string, PropValue>): boolean { if (!d.when) return true; const k = d.when.key; return d.when.in.includes(p[k] ?? this.def.props.find((x) => x.key === k)?.def ?? null); }
  private put(k: string, v: PropValue): void {
    this.v = { ...this.v, props: { ...this.v.props, [k]: v } };
    this.change({ props: { [k]: v } });
    if (this.def.props.some((d) => d.when?.key === k)) this.drawProps();
  }

  private drawProps(): void {
    this.props.textContent = '';
    for (const d of this.def.props) {
      this.controls.delete(d.key);
      if (!this.shown(d, this.v.props)) continue;
      const cur = this.v.props[d.key] ?? d.def, hint = (lang === 'ko' ? d.emptyKo : d.emptyEn) ?? '', put = (v: PropValue) => this.put(d.key, v);
      let c: Control<never>;
      switch (d.kind) {
        case 'enum': c = selectControl({ value: String(cur), options: (d.options ?? []).map((o) => ({ v: o.v, label: nameOf(o) })), change: put }) as Control<never>; break;
        case 'bool': { const k = checkControl({ value: !!cur, label: nameOf(d), change: put }); this.controls.set(d.key, k as Control<never>); this.props.appendChild(h('div', { class: 'field' }, h('span', { class: 'fl' }), k.el)); continue; }
        case 'text': case 'long': c = textControl({ value: String(cur ?? ''), placeholder: hint, long: d.kind === 'long', change: put }) as Control<never>; break;
        case 'int': case 'num': c = numberControl({ value: cur as number | null, placeholder: hint, nullable: d.def === null, change: put, step: d.step ?? 1, decimals: d.kind === 'int' ? 0 : 2, ...(d.min !== undefined ? { min: d.min } : {}), ...(d.max !== undefined ? { max: d.max } : {}), ...(d.unit ? { unit: d.unit } : {}) }) as Control<never>; break;
        case 'time': c = timeControl({ value: cur as number | null, placeholder: hint || '0:00.000', nullable: d.def === null, min: d.min ?? 0, change: put }) as Control<never>; break;
        case 'color': c = colorControl({ value: String(cur), change: put, live: (v) => this.change({ props: { [d.key]: v } }, true) }) as Control<never>; break;
        case 'image': c = imageControl({ value: cur as string | null, change: put }) as Control<never>; break;
      }
      this.controls.set(d.key, c);
      this.props.appendChild(field(nameOf(d), c));
    }
  }

  private bindings(): HTMLElement {
    const box = h('div', { class: 'form-part' });
    const slot = (n: 1 | 2): HTMLElement => {
      const kinds = bindingKinds(this.def, n), row = h('div', { class: 'field bind' });
      const label = n === 2 ? L('둘째 차', 'Second car') : this.def.targets === 2 ? L('첫째 차', 'First car') : (lang === 'ko' ? this.def.bindKo : this.def.bindEn) ?? L('대상', 'Target');
      const draw = () => {
        row.textContent = '';
        const b = n === 1 ? this.v.bind : this.v.bind2;
        const put = (v: Binding | null) => { this.v = n === 1 ? { ...this.v, bind: v } : { ...this.v, bind2: v }; this.change(n === 1 ? { bind: v } : { bind2: v }); };
        const none = this.def.bindOptional ? [{ v: 'none' as const, label: L('정하지 않음', 'None') }] : [];
        const kind = selectControl<BindingKind | 'none'>({ value: b?.kind ?? 'none', options: [...none, ...BINDING_KINDS.filter((k) => kinds.includes(k.v)).map((k) => ({ v: k.v, label: nameOf(k) }))], change: (k) => {
          put(k === 'none' ? null : k === 'driver' ? { kind: 'driver', entryId: this.order[n - 1] ?? this.order[0] ?? '' } : k === 'position' ? { kind: 'position', n } : { kind: k } as Binding);
          draw();
        } });
        row.append(h('span', { class: 'fl' }, label), h('span', { class: 'bind-in' }, kind.el, b?.kind === 'driver' ? selectControl({ value: b.entryId, options: this.x.options(this.order), change: (e) => put({ kind: 'driver', entryId: e }) }).el : b?.kind === 'position' ? numberControl({ value: b.n, min: 1, max: 99, decimals: 0, change: (v) => put({ kind: 'position', n: v ?? 1 }) }).el : null));
      };
      draw();
      return row;
    };
    box.appendChild(slot(1));
    if (this.def.targets === 2) box.appendChild(slot(2));
    return box;
  }

  private place(): HTMLElement {
    const free = isFree(this.def.id), t = () => this.v.transform ?? defaultTransform(this.def.id);
    const put = (p: Partial<Transform>, live = false) => { const next = { ...t(), ...p }; this.v = { ...this.v, transform: next }; this.change({ transform: next }, live); };
    const num = (k: 'x' | 'y' | 'scale' | 'opacity', label: string, unit: string, min: number, max: number, m = 1) => {
      const c = numberControl({ value: t()[k] * m, unit, min, max, decimals: m === 1 ? 1 : 1, change: (v) => put({ [k]: (v ?? 0) / m }), live: (v) => put({ [k]: v / m }, true) });
      this.controls.set(`t.${k}`, c as Control<never>);
      return field(label, c);
    };
    if (!this.def.sel.length && !free) return h('div');
    const marks = ANCHORS.map((a) => ({ a, el: h('button', { type: 'button', title: a, onclick: () => { paint(a); put({ anchor: a }); } }, ANCHOR_MARK[a]) }));
    const paint = (v: Anchor) => { for (const m of marks) m.el.classList.toggle('on', m.a === v); };
    paint(t().anchor);
    this.controls.set('t.anchor', { el: h('i'), set: (v: Anchor) => paint(v) } as unknown as Control<never>);
    return h('div', { class: 'form-part place' },
      h('div', { class: 'form-head' }, h('span', null, L('자리와 크기', 'Position and size')), h('button', { class: 'link', type: 'button', onclick: () => { this.v = { ...this.v, transform: null }; this.change({ transform: null }); this.set(this.v); } }, free ? L('처음 자리로', 'Reset') : L('중계 자리로', 'Broadcast position'))),
      h('div', { class: 'place-in' }, h('div', { class: 'pair' }, num('x', 'X', 'px', -8000, 8000), num('y', 'Y', 'px', -8000, 8000), num('scale', L('크기', 'Size'), '%', 5, 1000, 100), num('opacity', L('불투명도', 'Opacity'), '%', 0, 100, 100)),
        h('div', { class: 'anchor', title: L('기준점: 크기를 바꿀 때 움직이지 않는 쪽', 'Anchor: the side that stays put when resizing') }, ...marks.map((m) => m.el))));
  }
}
