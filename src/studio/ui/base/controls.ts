/** 입력 조각들. set()은 사람이 고치는 중이면 건드리지 않는다 */
import { assetUrl } from '../../../race/assets.ts';
import { formatLap, parseDuration } from '../../../race/fields.ts';
import { uploadImage } from './api.ts';
import { drag, h, type Child } from './dom.ts';
import { L } from './i18n.ts';
import { icon } from './icons.ts';
import { attempt } from './overlay.ts';

export interface Control<T> { el: HTMLElement; set(v: T): void }

const busy = (el: HTMLElement) => document.activeElement === el;
const commitOn = (i: HTMLInputElement | HTMLTextAreaElement, fn: () => void, back: () => void) => {
  i.addEventListener('change', fn);
  i.addEventListener('keydown', (e) => {
    const k = e as KeyboardEvent;
    if (k.isComposing) return;
    if (k.key === 'Enter' && (i.tagName === 'INPUT' || k.ctrlKey)) { fn(); (i as HTMLInputElement).select(); } else if (k.key === 'Escape') { back(); i.blur(); k.stopPropagation(); }
  });
};

export function textControl(o: { value: string; placeholder?: string; max?: number; long?: boolean; change(v: string): void; class?: string; title?: string }): Control<string> & { input: HTMLInputElement | HTMLTextAreaElement } {
  let cur = o.value;
  const input = o.long ? h('textarea', { rows: 3, value: cur, placeholder: o.placeholder ?? '', maxLength: o.max ?? 500, class: o.class ?? '', title: o.title ?? '' }) : h('input', { type: 'text', value: cur, placeholder: o.placeholder ?? '', maxLength: o.max ?? 200, class: o.class ?? '', title: o.title ?? '', spellcheck: false });
  commitOn(input, () => { if (input.value !== cur) { cur = input.value; o.change(cur); } }, () => { input.value = cur; });
  return { el: input, input, set: (v) => { cur = v; if (!busy(input) && input.value !== v) input.value = v; } };
}

export interface NumberOptions { value: number | null; min?: number; max?: number; step?: number; unit?: string; decimals?: number; placeholder?: string; change(v: number | null): void; /** 끄는 동안의 값 (없으면 change) */ live?(v: number): void; nullable?: boolean; width?: number; title?: string }
/** 숫자 칸. 위·아래 화살표와 이름표 끌기로 바꾼다 */
export function numberControl(o: NumberOptions): Control<number | null> & { scrub(label: HTMLElement): void } {
  let cur = o.value;
  const show = (v: number | null) => (v === null ? '' : String(Number(v.toFixed(o.decimals ?? 3))));
  const clamp = (v: number) => Math.max(o.min ?? -Infinity, Math.min(o.max ?? Infinity, v));
  const input = h('input', { type: 'text', inputMode: 'decimal', value: show(cur), placeholder: o.placeholder ?? '', class: 'num', title: o.title ?? '', ...(o.width ? { style: { width: `${o.width}px` } } : {}) });
  const put = (v: number | null) => { if (v === cur) { input.value = show(cur); return; } cur = v; input.value = show(v); o.change(v); };
  const read = () => {
    const t = input.value.replace(',', '.').trim();
    if (t === '') { if (o.nullable) put(null); else input.value = show(cur); return; }
    const v = Number(t.replace(/[^\d.+-]/g, ''));
    if (Number.isFinite(v)) put(clamp(o.step && Number.isInteger(o.step) && (o.decimals ?? 0) === 0 ? Math.round(v) : v)); else input.value = show(cur);
  };
  commitOn(input, read, () => { input.value = show(cur); });
  input.addEventListener('keydown', (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); const s = (o.step ?? 1) * (e.shiftKey ? 10 : 1); put(Number(clamp((cur ?? 0) + (e.key === 'ArrowUp' ? s : -s)).toFixed(6))); });
  const el = h('span', { class: 'numbox' }, input, o.unit ? h('em', null, o.unit) : null);
  return {
    el, set: (v) => { cur = v; if (!busy(input)) input.value = show(v); },
    scrub(label) {
      label.classList.add('scrub');
      label.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const from = cur ?? 0, x = e.clientX; let last = from;
        drag(e, { cursor: 'ew-resize', move: (m) => { last = Number(clamp(from + Math.round((m.clientX - x) / 2) * (o.step ?? 1)).toFixed(6)); input.value = show(last); (o.live ?? (() => undefined))(last); }, up: (_, c) => { if (c) { input.value = show(from); o.live?.(from); } else if (last !== from) put(last); } });
      });
    },
  };
}

/** 시간 칸 (ms ↔ 1:24.934) */
export function timeControl(o: { value: number | null; placeholder?: string; nullable?: boolean; min?: number; change(v: number | null): void }): Control<number | null> {
  let cur = o.value;
  const show = (v: number | null) => (v === null ? '' : formatLap(v, 3));
  const input = h('input', { type: 'text', value: show(cur), placeholder: o.placeholder ?? '', class: 'num' });
  commitOn(input, () => {
    const t = input.value.trim(), v = t === '' ? null : parseDuration(t);
    if ((v === null && t !== '') || (v === null && !o.nullable) || (v !== null && v < (o.min ?? 0))) { input.value = show(cur); return; }
    if (v !== cur) { cur = v; o.change(v); }
    input.value = show(cur);
  }, () => { input.value = show(cur); });
  return { el: input, set: (v) => { cur = v; if (!busy(input)) input.value = show(v); } };
}

export interface Opt<V extends string = string> { v: V; label: string; group?: string; disabled?: boolean }
export function selectControl<V extends string>(o: { value: V; options: readonly Opt<V>[]; change(v: V): void; title?: string; class?: string }): Control<V> & { options(list: readonly Opt<V>[]): void } {
  let cur = o.value, sig = '';
  const el = h('select', { title: o.title ?? '', class: o.class ?? '', onchange: () => { cur = el.value as V; o.change(cur); } });
  const fill = (list: readonly Opt<V>[]) => {
    const k = JSON.stringify(list);
    if (k === sig) return;
    sig = k;
    el.textContent = '';
    let g: HTMLElement | null = null, name: string | undefined;
    for (const x of list) { if (x.group !== name) { name = x.group; g = name ? el.appendChild(h('optgroup', { label: name })) : null; } (g ?? el).appendChild(h('option', { value: x.v, disabled: !!x.disabled }, x.label)); }
    el.value = cur;
  };
  fill(o.options);
  return { el, options: fill, set: (v) => { cur = v; if (el.value !== v) el.value = v; } };
}

export function checkControl(o: { value: boolean; label: Child; change(v: boolean): void; title?: string }): Control<boolean> {
  const i = h('input', { type: 'checkbox', checked: o.value, onchange: () => o.change(i.checked) });
  return { el: h('label', { class: 'check', title: o.title ?? '' }, i, h('span', null, o.label)), set: (v) => { if (i.checked !== v) i.checked = v; } };
}

export function colorControl(o: { value: string; change(v: string): void; live?(v: string): void }): Control<string> {
  let cur = o.value;
  const pick = h('input', { type: 'color', value: cur }), text = h('input', { type: 'text', value: cur.toUpperCase(), maxLength: 7, class: 'hex', spellcheck: false });
  const put = (v: string) => { const x = v.toUpperCase(); if (x === cur.toUpperCase()) return; cur = x; text.value = x; pick.value = x; o.change(x); };
  pick.oninput = () => { text.value = pick.value.toUpperCase(); o.live?.(pick.value); };
  pick.onchange = () => put(pick.value);
  commitOn(text, () => { const v = text.value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{6}$/i.test(v)) put(v); else if (/^#[0-9a-f]{3}$/i.test(v)) put(`#${[...v.slice(1)].map((c) => c + c).join('')}`); else text.value = cur.toUpperCase(); }, () => { text.value = cur.toUpperCase(); });
  return { el: h('span', { class: 'color' }, pick, text), set: (v) => { cur = v; if (!busy(text)) text.value = v.toUpperCase(); if (!busy(pick)) pick.value = v; } };
}

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';
/** 파일 고르기 창 */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((done) => { const i = h('input', { type: 'file', accept, multiple, style: { display: 'none' } }); i.onchange = () => { done([...(i.files ?? [])]); i.remove(); }; i.oncancel = () => { done([]); i.remove(); }; document.body.appendChild(i); i.click(); });
}
/** 그림 칸: 견본, 고르기, 끌어 놓기, 지우기 */
export function imageControl(o: { value: string | null; change(ref: string | null): void; label?: string; tall?: boolean }): Control<string | null> {
  let cur = o.value;
  const img = h('img', { alt: '', draggable: false }), none = h('span', { class: 'none' }, L('그림 없음', 'No image'));
  const clear = h('button', { class: 'ib', type: 'button', title: L('그림 빼기', 'Remove image'), onclick: () => { paint(null); o.change(null); } }, icon('x', 14));
  const use = async (f: File | undefined) => { if (!f) return; const ref = await attempt(() => uploadImage(f)); if (ref) { paint(ref); o.change(ref); } };
  const thumb = h('button', { class: `thumb${o.tall ? ' tall' : ''}`, type: 'button', title: L('그림 파일 고르기 (끌어다 놓아도 됩니다)', 'Choose an image (or drop one here)'), onclick: async () => use((await pickFiles(IMAGE_ACCEPT))[0]) }, img, none);
  thumb.ondragover = (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); thumb.classList.add('over'); } };
  thumb.ondragleave = () => thumb.classList.remove('over');
  thumb.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); thumb.classList.remove('over'); void use(e.dataTransfer?.files[0]); };
  const paint = (v: string | null) => { cur = v; const u = assetUrl(v); img.hidden = !u; none.hidden = !!u; clear.hidden = !u; if (u && img.getAttribute('src') !== u) img.src = u; };
  paint(cur);
  return { el: h('div', { class: 'imagebox' }, thumb, h('div', { class: 'imagebox-side' }, o.label ? h('span', null, o.label) : null, clear)), set: paint };
}

/** 이름표 + 입력 한 줄 */
export function field(label: Child, control: HTMLElement | Control<never>, o: { title?: string; class?: string } = {}): HTMLElement {
  const c = control instanceof HTMLElement ? control : control.el;
  const l = h('span', { class: 'fl' }, label);
  if ('scrub' in control) (control as unknown as { scrub(x: HTMLElement): void }).scrub(l);
  return h('label', { class: `field ${o.class ?? ''}`, title: o.title ?? '' }, l, c);
}
/** 단추 */
export function button(label: string, run: (e: MouseEvent) => void, o: { icon?: string; kind?: 'primary' | 'danger' | 'quiet'; title?: string; disabled?: boolean } = {}): HTMLButtonElement {
  return h('button', { class: `btn${o.kind ? ` ${o.kind}` : ''}`, type: 'button', title: o.title ?? '', disabled: !!o.disabled, onclick: run }, o.icon ? icon(o.icon, 14) : null, label);
}
export function iconButton(name: string, title: string, run: (e: MouseEvent) => void, cls = ''): HTMLButtonElement {
  return h('button', { class: `ib ${cls}`, type: 'button', title, 'aria-label': title, onclick: run }, icon(name));
}
/** 몇 개 중 하나 */
export function segmented<V extends string>(o: { value: V; options: readonly { v: V; label: Child; title?: string }[]; change(v: V): void }): Control<V> {
  const b = o.options.map((x) => ({ v: x.v, el: h('button', { type: 'button', title: x.title ?? '', onclick: () => { set(x.v); o.change(x.v); } }, x.label) }));
  const set = (v: V) => { for (const x of b) { x.el.classList.toggle('on', x.v === v); x.el.setAttribute('aria-pressed', String(x.v === v)); } };
  set(o.value);
  return { el: h('span', { class: 'seg' }, ...b.map((x) => x.el)), set };
}

/** 두 칸 사이의 경계. size = 앞(또는 뒤) 칸의 px */
export function splitter(o: { dir: 'x' | 'y'; get(): number; set(px: number): void; done?(): void; invert?: boolean; reset?(): void }): HTMLElement {
  return h('div', { class: `split ${o.dir}`, role: 'separator', title: L('끌어서 크기 조절, 두 번 누르면 처음 크기', 'Drag to resize, double-click to reset'), ondblclick: () => o.reset?.(), onpointerdown: (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const at = o.dir === 'x' ? e.clientX : e.clientY, from = o.get();
    drag(e, { cursor: o.dir === 'x' ? 'col-resize' : 'row-resize', move: (m) => o.set(from + ((o.dir === 'x' ? m.clientX : m.clientY) - at) * (o.invert ? -1 : 1)), up: () => o.done?.() });
  } });
}
