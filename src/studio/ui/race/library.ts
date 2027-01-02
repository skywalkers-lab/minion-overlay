/** 그래픽 라이브러리 목록: 분류별, 아직 만들지 않은 것은 이유와 함께 흐리게 */
import { GRAPHIC_CATEGORIES, GRAPHICS, isReady, type GraphicDef } from '../../../race/graphics/registry.ts';
import { h } from '../base/dom.ts';
import { L, lang, nameOf } from '../base/i18n.ts';
import { icon } from '../base/icons.ts';

export interface LibraryOptions {
  pick(d: GraphicDef): void;
  /** 두 번 누르기 = 바로 켜기·넣기 */
  use?(d: GraphicDef): void;
  /** 타임라인으로 끌기 시작 */
  drag?(d: GraphicDef, e: DragEvent): void;
  /** Studio에서만 쓰는 것도 보일지 */
}

export class GraphicLibrary {
  readonly el: HTMLElement;
  private readonly list = h('div', { class: 'lib-list', role: 'listbox' });
  private readonly items = new Map<string, HTMLElement>();
  constructor(o: LibraryOptions) {
    const find = h('input', { type: 'search', placeholder: L('그래픽 찾기', 'Find a graphic'), class: 'wide', oninput: () => this.filter(find.value) });
    for (const c of GRAPHIC_CATEGORIES) {
      const defs = GRAPHICS.filter((g) => g.category === c.id);
      if (!defs.length) continue;
      const many = defs.length > 1 || nameOf(defs[0]!) !== nameOf(c);
      const box = h('div', { class: 'lib-cat' }, many ? h('div', { class: 'lib-head' }, nameOf(c)) : null);
      for (const d of defs) {
        const ready = isReady(d.id), note = lang === 'ko' ? d.noteKo : d.noteEn;
        const el = h('div', { class: `lib-item${ready ? '' : ' off'}`, role: 'option', tabindex: ready ? 0 : -1, title: note ?? '', draggable: ready && !!o.drag, data: { find: `${nameOf(d)} ${d.ko} ${d.en} ${nameOf(c)} ${d.id}`.toLowerCase() } }, h('span', null, nameOf(d)), ready ? null : h('em', null, L('준비 중', 'Planned')));
        if (ready) {
          el.onclick = () => { this.select(d.id); o.pick(d); };
          el.ondblclick = () => o.use?.(d);
          el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.select(d.id); o.pick(d); if (e.key === 'Enter') o.use?.(d); } };
          if (o.drag) el.ondragstart = (e) => o.drag!(d, e);
        }
        this.items.set(d.id, el);
        box.appendChild(el);
      }
      this.list.appendChild(box);
    }
    this.el = h('div', { class: 'lib' }, h('div', { class: 'lib-find' }, icon('search', 14), find), this.list);
  }
  select(id: string | null): void { for (const [k, el] of this.items) { el.classList.toggle('on', k === id); el.setAttribute('aria-selected', String(k === id)); } }
  private filter(t: string): void {
    const words = t.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const el of this.items.values()) el.hidden = !words.every((w) => el.dataset.find!.includes(w));
    for (const c of this.list.children) (c as HTMLElement).hidden = ![...c.querySelectorAll<HTMLElement>('.lib-item')].some((x) => !x.hidden);
  }
}
