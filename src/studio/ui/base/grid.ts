/**
 * 엑셀처럼 쓰는 표 (Race Data Editor, 팀·드라이버 표, 실시간 덮어쓰기 표가 함께 쓴다).
 *
 * - 칸 선택: 클릭, Shift+클릭·끌기·Shift+화살표 = 범위, Ctrl+A = 전체, 줄 머리 = 한 줄
 * - 고치기: 그냥 치기(바꿔 쓰기), F2·더블클릭(이어 쓰기), Enter·Tab으로 넣고 이동, Ctrl+Enter = 고른 칸 모두, Esc = 취소
 * - Ctrl+C·X·V(엑셀과 주고받기), Ctrl+D = 아래로 채우기, Delete = 비우기
 * - 줄 끌기 = 순서 바꾸기 (정렬·거르기를 한 동안에는 막고 이유를 보인다: 보이는 순서와 실제 순서는 다르다)
 * - 머리글 클릭 = 보기만 정렬, 경계 끌기 = 너비, 오른쪽 클릭 = 열 숨기기
 *
 * 글자 입력은 늘 떠 있는 input 하나가 받는다. 그래야 한글처럼 조합하는 글자도 첫 타부터 제대로 들어간다.
 * 새 데이터가 들어와도 바뀐 칸만 다시 그리고, 고치는 중인 칸은 건드리지 않는다.
 */
import { drag, h, store, stored } from './dom.ts';
import { compareValues, moveKeys, parseClip, pasteCells, rectOf, toClip, type Rect, type SortValue } from './gridmodel.ts';
import { byText, L } from './i18n.ts';
import { icon } from './icons.ts';
import { contextMenu, type MenuEntry } from './overlay.ts';

export interface CellView {
  text: string;
  cls?: string;
  title?: string;
  sort?: SortValue;
  /** 글자 앞의 색 견본 */
  color?: string;
  /** 그림 주소 */
  image?: string;
}
export interface Choice { v: string; label: string; color?: string }
export interface Column<R> {
  key: string;
  title: string;
  hint?: string;
  width: number;
  align?: 'l' | 'r' | 'c';
  group?: string;
  /** 왼쪽에 붙어 있는 열 (앞쪽 열에만) */
  sticky?: boolean;
  /** 처음에는 숨김 */
  off?: boolean;
  /** 숨길 수 없는 열 */
  always?: boolean;
  readOnly?: boolean | ((r: R) => boolean);
  get(r: R): CellView;
  /** 고칠 때 처음 보이는 글자 (없으면 보이는 글자) */
  raw?(r: R): string;
  /** 고르는 값 */
  choices?: (r: R) => readonly Choice[];
  /** 더블클릭·Enter가 입력 대신 하는 일 (그림 고르기 등) */
  open?(r: R): void;
}
export interface Write { row: string; col: string; text: string }
export interface GridOptions<R> {
  /** 열 너비·숨김을 기억할 이름 */
  id: string;
  columns: readonly Column<R>[];
  key(r: R): string;
  /** 줄 머리에 보일 글자 (없으면 번호) */
  head?(r: R, i: number): string;
  rowClass?(r: R): string;
  /** 쓴 칸들. 잘못된 값이면 이유를 돌려준다 (그러면 입력을 닫지 않는다) */
  write(list: readonly Write[]): string | null;
  reorder?(keys: string[]): void;
  menu?(sel: GridSelection<R>): readonly MenuEntry[];
  select?(sel: GridSelection<R>): void;
  remove?(rows: readonly R[]): void;
  empty?: string;
  onError?(text: string): void;
}
export interface GridSelection<R> { rows: R[]; cols: Column<R>[]; active: R | null; col: Column<R> | null }

interface RowEl<R> { el: HTMLElement; head: HTMLElement; cells: Map<string, HTMLElement>; seen: Map<string, string>; row: R }

export class DataGrid<R> {
  readonly el: HTMLElement;
  private readonly o: GridOptions<R>;
  private readonly scroller = h('div', { class: 'grid-scroll' });
  private readonly headEl = h('div', { class: 'grid-head', role: 'row' });
  private readonly bodyEl = h('div', { class: 'grid-body' });
  private readonly input = h('input', { type: 'text', class: 'grid-input', spellcheck: false, autocomplete: 'off', 'aria-label': L('칸 입력', 'Cell input') });
  private readonly note = h('div', { class: 'grid-note', hidden: true });
  private readonly emptyEl = h('div', { class: 'grid-empty' });
  private readonly list = h('div', { class: 'grid-choices', hidden: true });
  private rows: R[] = [];
  private view: R[] = [];
  private cols: Column<R>[] = [];
  private readonly els = new Map<string, RowEl<R>>();
  private a = { r: 0, c: 0 };
  private b = { r: 0, c: 0 };
  private activeKey: string | null = null;
  private editing: null | { key: string; col: Column<R>; typed: boolean } = null;
  private composing = false;
  private pick = -1;
  private sort: { key: string; desc: boolean } | null = null;
  private filter: ((r: R) => boolean) | null = null;
  private filterText = '';
  private conf: { w: Record<string, number>; off: string[] | null };
  private errorText = '';

  constructor(o: GridOptions<R>) {
    this.o = o;
    this.conf = stored(`grid:${o.id}`, { w: {}, off: null });
    this.scroller.append(this.headEl, this.bodyEl, this.emptyEl);
    this.el = h('div', { class: 'grid', role: 'grid' }, this.scroller, this.input, this.list, this.note);
    this.layout();
    this.wire();
  }

  // ───────── 열 ─────────

  private hidden(c: Column<R>): boolean { return !c.always && (this.conf.off ? this.conf.off.includes(c.key) : !!c.off); }
  private width(c: Column<R>): number { return this.conf.w[c.key] ?? c.width; }
  private saveConf(): void { store(`grid:${this.o.id}`, this.conf); }

  private layout(): void {
    this.cols = this.o.columns.filter((c) => !this.hidden(c));
    this.headEl.textContent = '';
    this.headEl.appendChild(h('div', { class: 'gh corner', title: L('모두 고르기', 'Select all'), onclick: () => this.selectAll() }));
    let left = 34;
    this.cols.forEach((c, i) => {
      const w = this.width(c);
      this.el.style.setProperty(`--c${i}`, `${w}px`);
      if (c.sticky) { this.el.style.setProperty(`--l${i}`, `${left}px`); left += w; }
      const last = c.sticky && !this.cols[i + 1]?.sticky;
      const s = this.sort?.key === c.key ? this.sort : null;
      const g = h('div', { class: `gh${c.sticky ? ' stick' : ''}${last ? ' edge' : ''}${s ? ' sorted' : ''} ${c.align ?? 'l'}`, role: 'columnheader', title: c.hint ? `${c.title}\n${c.hint}` : c.title, style: { width: `var(--c${i})`, ...(c.sticky ? { left: `var(--l${i})` } : {}) } },
        h('span', null, c.title), s ? icon(s.desc ? 'down' : 'up', 11) : null, h('i', { class: 'gh-size', onpointerdown: (e: PointerEvent) => this.resize(e, c, i), ondblclick: (e: Event) => { e.stopPropagation(); delete this.conf.w[c.key]; this.saveConf(); this.rebuild(); } }));
      g.onclick = (e) => { if ((e.target as HTMLElement).classList.contains('gh-size')) return; this.toggleSort(c.key); };
      g.oncontextmenu = (e) => this.headMenu(e, c);
      this.headEl.appendChild(g);
    });
    this.headEl.appendChild(h('div', { class: 'gh tail' }));
  }
  private rebuild(): void {
    this.layout();
    for (const r of this.els.values()) r.el.remove();
    this.els.clear();
    this.a.c = Math.min(this.a.c, this.cols.length - 1); this.b.c = Math.min(this.b.c, this.cols.length - 1);
    this.render();
  }
  private resize(e: PointerEvent, c: Column<R>, i: number): void {
    e.preventDefault(); e.stopPropagation();
    const x = e.clientX, w = this.width(c);
    drag(e, { cursor: 'col-resize', move: (m) => { this.conf.w[c.key] = Math.max(28, Math.min(600, w + m.clientX - x)); this.el.style.setProperty(`--c${i}`, `${this.conf.w[c.key]}px`); }, up: (_, cancel) => { if (cancel) this.conf.w[c.key] = w; this.saveConf(); this.rebuild(); } });
  }
  private toggleSort(key: string): void {
    this.commit();
    this.sort = this.sort?.key !== key ? { key, desc: false } : this.sort.desc ? null : { key, desc: true };
    this.layout();
    this.render();
  }
  /** 보기 정렬·거르기를 풀어 실제 순서로 */
  resetView(): void { this.sort = null; this.layout(); this.render(); }
  get arranged(): boolean { return this.sort !== null || this.filter !== null; }

  columnMenu(): MenuEntry[] {
    const out: MenuEntry[] = [];
    let group: string | undefined;
    for (const c of this.o.columns) {
      if (c.always) continue;
      if (c.group !== group) { group = c.group; if (group) out.push({ head: group }); }
      out.push({ label: c.hint && !/[가-힣]/.test(c.title) ? `${c.title}  ${c.hint.split('\n')[0]}` : c.title, checked: !this.hidden(c), run: () => this.setHidden(c.key, !this.hidden(c)) });
    }
    return out;
  }
  private setHidden(key: string, hide: boolean): void {
    const off = new Set(this.conf.off ?? this.o.columns.filter((c) => c.off).map((c) => c.key));
    hide ? off.add(key) : off.delete(key);
    this.conf.off = [...off];
    this.saveConf();
    this.rebuild();
  }
  private headMenu(e: MouseEvent, c: Column<R>): void {
    contextMenu(e, [
      { label: L('오름차순으로 보기', 'Show ascending'), icon: 'up', run: () => { this.sort = { key: c.key, desc: false }; this.layout(); this.render(); } },
      { label: L('내림차순으로 보기', 'Show descending'), icon: 'down', run: () => { this.sort = { key: c.key, desc: true }; this.layout(); this.render(); } },
      this.sort && { label: L('원래 순서로', 'Back to real order'), run: () => this.resetView() }, 'line',
      !c.always && { label: L(`'${c.title}' 열 숨기기`, `Hide '${c.title}'`), icon: 'eyeOff', run: () => this.setHidden(c.key, true) },
      { label: L('열 고르기', 'Columns'), items: this.columnMenu() },
      { label: L('열을 처음 상태로', 'Reset columns'), run: () => { this.conf = { w: {}, off: null }; this.saveConf(); this.rebuild(); } },
    ]);
  }

  // ───────── 줄 ─────────

  setRows(rows: readonly R[]): void { this.rows = [...rows]; this.render(); }
  /** 글자로 거르기. 보이는 모든 칸에서 찾는다 */
  setFilter(text: string): void {
    this.filterText = text.trim().toLowerCase();
    const words = this.filterText.split(/\s+/).filter(Boolean);
    this.filter = words.length ? (r) => { const all = this.o.columns.map((c) => c.get(r).text).join('\n').toLowerCase(); return words.every((w) => all.includes(w)); } : null;
    this.render();
  }

  private render(): void {
    let v = this.filter ? this.rows.filter(this.filter) : this.rows.slice();
    const s = this.sort, sc = s && this.o.columns.find((c) => c.key === s.key);
    if (s && sc) v = v.map((r, i) => ({ r, i, k: ((x) => (x.sort !== undefined ? x.sort : x.text))(sc.get(r)) })).sort((x, y) => compareValues(x.k, y.k, s.desc, byText) || x.i - y.i).map((x) => x.r);
    // 고르고 있던 차를 따라간다 (순위가 바뀌어도 같은 드라이버)
    const span = this.b.r - this.a.r;
    if (this.activeKey !== null) { const i = v.findIndex((r) => this.o.key(r) === this.activeKey); if (i >= 0 && i !== this.a.r) { this.a.r = i; this.b.r = Math.max(0, Math.min(v.length - 1, i + span)); } }
    this.view = v;
    const keep = new Set<string>();
    let at: ChildNode | null = this.bodyEl.firstChild;
    v.forEach((r, i) => {
      const k = this.o.key(r);
      keep.add(k);
      let e = this.els.get(k);
      if (!e) { e = this.makeRow(r, k); this.els.set(k, e); }
      e.row = r;
      if (at !== e.el) this.bodyEl.insertBefore(e.el, at); else at = at.nextSibling;
      this.paintRow(e, r, i);
    });
    for (const [k, e] of this.els) if (!keep.has(k)) { e.el.remove(); this.els.delete(k); }
    this.a.r = Math.max(0, Math.min(this.a.r, v.length - 1)); this.b.r = Math.max(0, Math.min(this.b.r, v.length - 1));
    this.emptyEl.hidden = v.length > 0;
    this.emptyEl.textContent = this.rows.length ? L('찾는 글자가 있는 줄이 없습니다', 'No rows match the search') : this.o.empty ?? L('데이터가 없습니다', 'No data');
    if (this.editing && !keep.has(this.editing.key)) this.stopEdit();
    this.paintNote();
    this.paintSel();
  }
  private paintNote(): void {
    const t = this.errorText ? this.errorText
      : this.sort || this.filter ? L('보기만 바꾼 상태입니다. 실제 순서는 그대로이고, 줄을 끌어 순서를 바꾸려면 원래 순서로 돌리세요.', 'Only the view is arranged; the real order is unchanged. Return to the real order to drag rows.') : '';
    const show = this.errorText || (this.o.reorder && t) ? t : '';
    this.note.hidden = !show;
    this.note.classList.toggle('err', !!this.errorText);
    if (this.note.dataset.t === show) return;
    this.note.dataset.t = show;
    this.note.textContent = show;
    if (show && !this.errorText && this.sort) this.note.appendChild(h('button', { class: 'link', type: 'button', onclick: () => this.resetView() }, L('원래 순서로', 'Real order')));
  }

  private makeRow(r: R, key: string): RowEl<R> {
    const head = h('div', { class: 'gc rowhead' });
    const el = h('div', { class: 'gr', role: 'row', data: { key } }, head);
    const cells = new Map<string, HTMLElement>();
    this.cols.forEach((c, i) => {
      const last = c.sticky && !this.cols[i + 1]?.sticky;
      const x = h('div', { class: 'gc', role: 'gridcell', data: { c: i }, style: { width: `var(--c${i})`, ...(c.sticky ? { left: `var(--l${i})` } : {}) } });
      x.dataset.base = `gc ${c.align ?? 'l'}${c.sticky ? ' stick' : ''}${last ? ' edge' : ''}`;
      cells.set(c.key, x);
      el.appendChild(x);
    });
    return { el, head, cells, seen: new Map(), row: r };
  }
  private paintRow(e: RowEl<R>, r: R, i: number): void {
    const head = this.o.head?.(r, i) ?? String(i + 1);
    if (e.head.textContent !== head) e.head.textContent = head;
    const cls = `gr ${this.o.rowClass?.(r) ?? ''}`;
    if (e.el.className !== cls) e.el.className = cls;
    for (const c of this.cols) {
      const v = c.get(r), ro = this.isReadOnly(c, r);
      const sig = `${v.text}\u0001${v.cls ?? ''}\u0001${v.title ?? ''}\u0001${v.color ?? ''}\u0001${v.image ?? ''}\u0001${ro}`;
      if (e.seen.get(c.key) === sig) continue;
      e.seen.set(c.key, sig);
      const x = e.cells.get(c.key)!;
      x.textContent = '';
      if (v.color) x.appendChild(h('i', { class: 'swatch', style: { background: v.color } }));
      if (v.image) x.appendChild(h('img', { src: v.image, alt: '', draggable: false }));
      if (v.text) x.appendChild(document.createTextNode(v.text));
      x.title = v.title ?? '';
      x.dataset.cls = `${x.dataset.base} ${v.cls ?? ''}${ro ? ' ro' : ''}`;
      x.className = x.dataset.cls;
    }
  }
  private isReadOnly(c: Column<R>, r: R): boolean { return typeof c.readOnly === 'function' ? c.readOnly(r) : !!c.readOnly; }

  // ───────── 선택 ─────────

  private get rect(): Rect { return rectOf(this.a, this.b); }
  selection(): GridSelection<R> {
    const q = this.rect;
    return { rows: this.view.slice(q.r0, q.r1 + 1), cols: this.cols.slice(q.c0, q.c1 + 1), active: this.view[this.a.r] ?? null, col: this.cols[this.a.c] ?? null };
  }
  /** 줄을 골라 보이게 */
  selectRow(key: string): void { const i = this.view.findIndex((r) => this.o.key(r) === key); if (i >= 0) { this.moveTo(i, this.a.c, false); this.b = { ...this.a }; } }
  private selectAll(): void { this.commit(); this.a = { r: 0, c: 0 }; this.b = { r: this.view.length - 1, c: this.cols.length - 1 }; this.changedSel(false); this.input.focus({ preventScroll: true }); }

  private painted: HTMLElement[] = [];
  private paintSel(): void {
    for (const x of this.painted) x.className = x.dataset.cls ?? x.className.replace(/ (sel|act|top|bot|lft|rgt)\b/g, '');
    this.painted = [];
    const q = this.rect;
    if (!this.view.length) return;
    for (let r = q.r0; r <= q.r1; r++) {
      const e = this.els.get(this.o.key(this.view[r]!));
      if (!e) continue;
      for (let c = q.c0; c <= q.c1; c++) {
        const x = e.cells.get(this.cols[c]!.key);
        if (!x) continue;
        x.className = `${x.dataset.cls} sel${r === this.a.r && c === this.a.c ? ' act' : ''}${r === q.r0 ? ' top' : ''}${r === q.r1 ? ' bot' : ''}${c === q.c0 ? ' lft' : ''}${c === q.c1 ? ' rgt' : ''}`;
        this.painted.push(x);
      }
    }
    this.placeInput();
  }
  private changedSel(scroll = true): void {
    this.activeKey = this.view[this.a.r] ? this.o.key(this.view[this.a.r]!) : null;
    if (this.errorText) { this.errorText = ''; this.paintNote(); }
    this.paintSel();
    if (scroll) this.reveal();
    this.o.select?.(this.selection());
  }
  private cellEl(r: number, c: number): HTMLElement | null { const row = this.view[r], col = this.cols[c]; return row && col ? this.els.get(this.o.key(row))?.cells.get(col.key) ?? null : null; }
  private reveal(): void {
    const x = this.cellEl(this.b.r, this.b.c);
    if (!x) return;
    const s = this.scroller, hh = this.headEl.offsetHeight, top = x.parentElement!.offsetTop + hh;
    if (top - hh < s.scrollTop) s.scrollTop = top - hh; else if (top + x.offsetHeight > s.scrollTop + s.clientHeight) s.scrollTop = top + x.offsetHeight - s.clientHeight;
    if (this.cols[this.b.c]!.sticky) return;
    const edge = this.cols.reduce((n, c) => n + (c.sticky ? this.width(c) : 0), 34);
    if (x.offsetLeft - edge < s.scrollLeft) s.scrollLeft = x.offsetLeft - edge; else if (x.offsetLeft + x.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollLeft = x.offsetLeft + x.offsetWidth - s.clientWidth;
  }
  private placeInput(): void {
    const x = this.cellEl(this.a.r, this.a.c);
    if (!x) return;
    const g = this.el.getBoundingClientRect(), q = x.getBoundingClientRect();
    const st = this.input.style;
    st.left = `${q.left - g.left}px`; st.top = `${q.top - g.top}px`; st.height = `${q.height}px`;
    st.width = `${this.editing ? Math.max(q.width, Math.min(320, this.input.scrollWidth + 12)) : q.width}px`;
    if (!this.list.hidden) { this.list.style.left = st.left; this.list.style.minWidth = `${q.width}px`; const down = q.bottom - g.top, room = g.height - down; if (room < 140 && q.top - g.top > room) { this.list.style.top = ''; this.list.style.bottom = `${g.height - (q.top - g.top)}px`; } else { this.list.style.bottom = ''; this.list.style.top = `${down}px`; } }
  }
  private moveTo(r: number, c: number, extend: boolean): void {
    if (!this.view.length) return;
    this.b = { r: Math.max(0, Math.min(this.view.length - 1, r)), c: Math.max(0, Math.min(this.cols.length - 1, c)) };
    if (!extend) this.a = { ...this.b };
    this.changedSel();
  }
  focus(): void { this.input.focus({ preventScroll: true }); }

  // ───────── 고치기 ─────────

  private canEdit(): { row: R; col: Column<R> } | null {
    const row = this.view[this.a.r], col = this.cols[this.a.c];
    return row && col && !this.isReadOnly(col, row) ? { row, col } : null;
  }
  private startEdit(typed: boolean): boolean {
    const t = this.canEdit();
    if (!t) return false;
    if (t.col.open && !typed) { t.col.open(t.row); return true; }
    if (t.col.open) return false;
    this.editing = { key: this.o.key(t.row), col: t.col, typed };
    this.b = { ...this.a };
    this.input.classList.add('on');
    if (!typed) { this.input.value = t.col.raw?.(t.row) ?? t.col.get(t.row).text; this.input.select(); }
    this.showChoices(!typed);
    this.paintSel();
    return true;
  }
  private stopEdit(): void {
    this.editing = null; this.composing = false;
    this.input.value = '';
    this.input.classList.remove('on', 'bad');
    this.list.hidden = true;
    this.placeInput();
  }
  /** 고치던 칸을 넣는다. 잘못된 값이면 그대로 두고 false */
  commit(fill = false): boolean {
    const e = this.editing;
    if (!e) return true;
    let text = this.input.value;
    const choice = !this.list.hidden && this.pick >= 0 ? (this.list.children[this.pick] as HTMLElement | undefined) : undefined;
    if (choice) text = choice.dataset.v!;
    const row = this.view.find((r) => this.o.key(r) === e.key);
    if (!row) { this.stopEdit(); return true; }
    const old = e.col.raw?.(row) ?? e.col.get(row).text;
    let list: Write[] = [{ row: e.key, col: e.col.key, text }];
    if (fill) { const s = this.fillRect ?? this.rect; list = []; for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) this.pushWrite(list, r, c, text); } else if (text === old) { this.stopEdit(); return true; }
    const err = this.o.write(list);
    if (err) { this.input.classList.add('bad'); this.showError(err); return false; }
    this.stopEdit();
    return true;
  }
  private fillRect: Rect | null = null;
  private showError(text: string): void { this.errorText = text; this.paintNote(); this.o.onError?.(text); }
  private pushWrite(list: Write[], r: number, c: number, text: string): void {
    const row = this.view[r], col = this.cols[c];
    if (row && col && !col.open && !this.isReadOnly(col, row)) list.push({ row: this.o.key(row), col: col.key, text });
  }
  private writeAll(list: Write[]): void {
    if (!list.length) return;
    const err = this.o.write(list);
    if (err) this.showError(err); else if (this.errorText) { this.errorText = ''; this.paintNote(); }
  }
  private clearCells(): void {
    const q = this.rect, list: Write[] = [];
    for (let r = q.r0; r <= q.r1; r++) for (let c = q.c0; c <= q.c1; c++) this.pushWrite(list, r, c, '');
    this.writeAll(list);
  }

  private showChoices(all: boolean): void {
    const e = this.editing, row = e && this.view.find((r) => this.o.key(r) === e.key);
    const opts = e && row ? e.col.choices?.(row) : undefined;
    if (!opts) { this.list.hidden = true; return; }
    const q = this.input.value.trim().toLowerCase();
    const shown = all || !q ? opts : opts.filter((x) => x.label.toLowerCase().includes(q) || x.v.toLowerCase().startsWith(q));
    this.list.textContent = '';
    const cur = e!.col.raw?.(row!) ?? e!.col.get(row!).text;
    this.pick = all ? shown.findIndex((x) => x.v === cur || x.label === cur) : q ? (shown.length ? 0 : -1) : -1;
    shown.forEach((x, i) => this.list.appendChild(h('div', { class: i === this.pick ? 'on' : '', data: { v: x.v }, onpointerdown: (ev: Event) => { ev.preventDefault(); this.pick = i; this.input.value = x.v; if (this.commit()) this.input.focus({ preventScroll: true }); } }, x.color ? h('i', { class: 'swatch', style: { background: x.color } }) : null, x.label)));
    this.list.hidden = !shown.length;
    this.placeInput();
    this.list.children[this.pick]?.scrollIntoView({ block: 'nearest' });
  }
  private movePick(d: number): void {
    const n = this.list.children.length;
    if (!n) return;
    this.list.children[this.pick]?.classList.remove('on');
    this.pick = (this.pick + d + n) % n;
    this.list.children[this.pick]!.classList.add('on');
    this.list.children[this.pick]!.scrollIntoView({ block: 'nearest' });
  }

  // ───────── 입력 ─────────

  private hit(e: Event): { r: number; c: number; head: boolean } | null {
    const x = (e.target as HTMLElement).closest<HTMLElement>('.gc');
    const row = x?.closest<HTMLElement>('.gr');
    if (!x || !row) return null;
    const r = this.view.findIndex((v) => this.o.key(v) === row.dataset.key);
    return r < 0 ? null : { r, c: x.dataset.c === undefined ? 0 : Number(x.dataset.c), head: x.dataset.c === undefined };
  }

  private wire(): void {
    const { input } = this;
    this.bodyEl.addEventListener('pointerdown', (e) => {
      const p = this.hit(e);
      if (!p) return;
      e.preventDefault();
      if (this.editing && !this.commit()) { input.focus({ preventScroll: true }); return; }
      input.focus({ preventScroll: true });
      const q = this.rect;
      if (e.button === 2) { if (p.r < q.r0 || p.r > q.r1 || (!p.head && (p.c < q.c0 || p.c > q.c1))) this.moveTo(p.r, p.c, false); return; }
      if (e.button !== 0) return;
      if (p.head) {
        const whole = q.c0 === 0 && q.c1 === this.cols.length - 1;
        if (e.shiftKey) { this.b = { r: p.r, c: this.cols.length - 1 }; this.a.c = 0; this.changedSel(false); return; }
        if (!(whole && p.r >= q.r0 && p.r <= q.r1)) { this.a = { r: p.r, c: 0 }; this.b = { r: p.r, c: this.cols.length - 1 }; this.changedSel(false); }
        if (this.o.reorder) this.dragRows(e, p.r);
        return;
      }
      this.b = { r: p.r, c: p.c };
      if (!e.shiftKey) this.a = { ...this.b };
      this.changedSel(false);
      drag(e, { move: (m) => { const t = document.elementFromPoint(m.clientX, m.clientY); const g = t && this.el.contains(t) ? this.hit({ target: t } as unknown as Event) : null; if (g && (g.r !== this.b.r || g.c !== this.b.c)) { this.b = { r: g.r, c: g.head ? 0 : g.c }; this.changedSel(); } } });
    });
    this.bodyEl.addEventListener('dblclick', (e) => { const p = this.hit(e); if (p && !p.head) { this.moveTo(p.r, p.c, false); this.startEdit(false); } });
    this.bodyEl.addEventListener('contextmenu', (e) => {
      if (!this.hit(e)) return;
      const s = this.selection(), items = this.o.menu?.(s) ?? [];
      contextMenu(e, [
        { label: L('복사', 'Copy'), key: 'Ctrl+C', icon: 'copy', run: () => this.toClipboard() }, { label: L('붙여넣기', 'Paste'), key: 'Ctrl+V', run: () => void navigator.clipboard.readText().then((t) => this.paste(t)).catch(() => this.showError(L('브라우저가 막았습니다. Ctrl+V를 눌러 주세요.', 'The browser blocked it. Press Ctrl+V instead.'))) },
        { label: L('비우기', 'Clear'), key: 'Del', run: () => this.clearCells() }, s.rows.length > 1 && { label: L('아래로 채우기', 'Fill down'), key: 'Ctrl+D', run: () => this.fillDown() },
        ...(items.length ? (['line'] as MenuEntry[]) : []), ...items,
        ...(this.o.remove ? (['line', { label: s.rows.length > 1 ? L(`${s.rows.length}줄 지우기`, `Delete ${s.rows.length} rows`) : L('줄 지우기', 'Delete row'), icon: 'trash', danger: true, run: () => this.o.remove!(s.rows) }] as MenuEntry[]) : []),
      ]);
    });
    this.scroller.addEventListener('scroll', () => this.placeInput());
    new ResizeObserver(() => this.placeInput()).observe(this.el);

    input.addEventListener('compositionstart', () => { this.composing = true; if (!this.editing && !this.startEdit(true)) input.value = ''; });
    input.addEventListener('compositionend', () => { this.composing = false; });
    input.addEventListener('input', () => {
      if (!this.editing && !this.startEdit(true)) { input.value = ''; return; }
      input.classList.remove('bad');
      this.showChoices(false);
      this.placeInput();
    });
    input.addEventListener('blur', () => { window.setTimeout(() => { if (document.activeElement !== input && this.editing && !this.commit()) this.stopEdit(); this.el.classList.toggle('active', document.activeElement === input); }, 0); });
    input.addEventListener('focus', () => this.el.classList.add('active'));
    input.addEventListener('copy', (e) => { if (this.editing) return; e.preventDefault(); e.clipboardData!.setData('text/plain', this.clipText()); });
    input.addEventListener('cut', (e) => { if (this.editing) return; e.preventDefault(); e.clipboardData!.setData('text/plain', this.clipText()); this.clearCells(); });
    input.addEventListener('paste', (e) => { if (this.editing) return; e.preventDefault(); this.paste(e.clipboardData!.getData('text/plain')); });
    input.addEventListener('keydown', (e) => this.key(e));
  }

  private key(e: KeyboardEvent): void {
    if (e.isComposing || this.composing) return;
    const ctrl = e.ctrlKey || e.metaKey, ed = this.editing, last = { r: this.view.length - 1, c: this.cols.length - 1 };
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    const go = (dr: number, dc: number) => {
      // 범위를 고른 채 Enter·Tab이면 그 안에서만 돈다 (엑셀과 같음)
      this.moveTo(this.a.r + dr, this.a.c + dc, false);
    };
    if (ed) {
      if (e.key === 'Escape') { done(); this.stopEdit(); this.errorText = ''; this.paintNote(); this.paintSel(); return; }
      if (e.key === 'Enter') { done(); if (ctrl) { this.commit(true); return; } if (this.commit()) go(e.shiftKey ? -1 : 1, 0); return; }
      if (e.key === 'Tab') { done(); if (this.commit()) go(0, e.shiftKey ? -1 : 1); return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !this.list.hidden) { done(); this.movePick(e.key === 'ArrowDown' ? 1 : -1); return; }
      if (ed.typed && e.key.startsWith('Arrow')) { done(); if (this.commit()) go(e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0); return; }
      e.stopPropagation();
      return;
    }
    const q = this.b;
    switch (e.key) {
      case 'ArrowUp': done(); this.moveTo(ctrl ? 0 : q.r - 1, q.c, e.shiftKey); return;
      case 'ArrowDown': done(); this.moveTo(ctrl ? last.r : q.r + 1, q.c, e.shiftKey); return;
      case 'ArrowLeft': done(); this.moveTo(q.r, ctrl ? 0 : q.c - 1, e.shiftKey); return;
      case 'ArrowRight': done(); this.moveTo(q.r, ctrl ? last.c : q.c + 1, e.shiftKey); return;
      case 'Home': done(); this.moveTo(ctrl ? 0 : q.r, 0, e.shiftKey); return;
      case 'End': done(); this.moveTo(ctrl ? last.r : q.r, last.c, e.shiftKey); return;
      case 'PageUp': case 'PageDown': { done(); const n = Math.max(1, Math.floor(this.scroller.clientHeight / 24) - 2); this.moveTo(q.r + (e.key === 'PageUp' ? -n : n), q.c, e.shiftKey); return; }
      case 'Tab': done(); go(0, e.shiftKey ? -1 : 1); return;
      case 'Enter': done(); this.fillRect = this.rect; if (!this.startEdit(false)) go(e.shiftKey ? -1 : 1, 0); return;
      case 'F2': done(); this.fillRect = this.rect; this.startEdit(false); return;
      case 'Delete': case 'Backspace': done(); this.clearCells(); return;
      case 'Escape': if (this.a.r !== this.b.r || this.a.c !== this.b.c) { done(); this.b = { ...this.a }; this.changedSel(false); } else if (this.errorText) { done(); this.errorText = ''; this.paintNote(); } return;
    }
    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'a') { done(); this.selectAll(); } else if (k === 'd') { done(); this.fillDown(); } else if (k === 'c' || k === 'x' || k === 'v') e.stopPropagation();
      return; // 저장·실행 취소는 바깥에서
    }
    if (e.key.length === 1 && !e.altKey) { this.fillRect = this.rect; e.stopPropagation(); }
  }

  private clipText(): string {
    const q = this.rect;
    return toClip(this.view.slice(q.r0, q.r1 + 1).map((r) => this.cols.slice(q.c0, q.c1 + 1).map((c) => c.raw?.(r) ?? c.get(r).text)));
  }
  private toClipboard(): void { void navigator.clipboard.writeText(this.clipText()).catch(() => this.showError(L('브라우저가 막았습니다. Ctrl+C를 눌러 주세요.', 'The browser blocked it. Press Ctrl+C instead.'))); }
  private paste(text: string): void {
    if (!text) return;
    const cells = pasteCells(parseClip(text), this.rect, this.view.length, this.cols.length), list: Write[] = [];
    for (const c of cells) this.pushWrite(list, c.r, c.c, c.text);
    if (!cells.length) return;
    this.writeAll(list);
    this.b = { r: Math.max(...cells.map((c) => c.r)), c: Math.max(...cells.map((c) => c.c)) };
    this.a = { r: Math.min(...cells.map((c) => c.r)), c: Math.min(...cells.map((c) => c.c)) };
    this.paintSel();
  }
  private fillDown(): void {
    const q = this.rect;
    if (q.r0 === q.r1) return;
    const list: Write[] = [];
    for (let c = q.c0; c <= q.c1; c++) { const col = this.cols[c]!, top = this.view[q.r0]!; const t = col.raw?.(top) ?? col.get(top).text; for (let r = q.r0 + 1; r <= q.r1; r++) this.pushWrite(list, r, c, t); }
    this.writeAll(list);
  }

  // ───────── 줄 끌기 ─────────

  private dragRows(e: PointerEvent, from: number): void {
    const line = h('div', { class: 'grid-drop', hidden: true });
    let before: string | null | undefined;
    const q = this.rect, moved = this.view.slice(q.r0, q.r1 + 1).map((r) => this.o.key(r)), y0 = e.clientY;
    drag(e, {
      cursor: 'grabbing',
      move: (m) => {
        if (before === undefined && Math.abs(m.clientY - y0) < 4) return;
        if (this.arranged) { this.paintNote(); before = undefined; return; }
        if (!line.parentElement) this.bodyEl.appendChild(line);
        const box = this.scroller.getBoundingClientRect();
        if (m.clientY < box.top + 40) this.scroller.scrollTop -= 12; else if (m.clientY > box.bottom - 20) this.scroller.scrollTop += 12;
        const y = m.clientY - this.bodyEl.getBoundingClientRect().top;
        let i = 0;
        for (const r of this.view) { const x = this.els.get(this.o.key(r))!.el; if (y < x.offsetTop + x.offsetHeight / 2) break; i++; }
        before = i < this.view.length ? this.o.key(this.view[i]!) : null;
        const ref = this.els.get(this.o.key(this.view[Math.min(i, this.view.length - 1)]!))!.el;
        line.hidden = false;
        line.style.top = `${ref.offsetTop + (i < this.view.length ? 0 : ref.offsetHeight)}px`;
      },
      up: (_, cancelled) => {
        line.remove();
        if (cancelled || before === undefined) { if (!cancelled && before === undefined) { this.a = { r: from, c: 0 }; this.b = { r: from, c: this.cols.length - 1 }; this.changedSel(false); } return; }
        const keys = this.view.map((r) => this.o.key(r)), next = moveKeys(keys, moved, before);
        if (next.some((k, i) => k !== keys[i])) this.o.reorder!(next);
      },
    });
  }
}
