/** DOM 만들기 도구. 틀을 쓰지 않고, 바뀐 곳만 직접 고친다 */

export type Child = Node | string | number | null | undefined | false | readonly Child[];
type Props = { class?: string; style?: string | Partial<CSSStyleDeclaration> | Record<string, string>; data?: Record<string, string | number | undefined>; aria?: Record<string, string | boolean | undefined> } & Record<string, unknown>;

export function add(el: Node, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) add(el, ...c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** h('button', { class: 'btn', onclick }, '저장') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) setProps(el, props);
  add(el, ...children);
  return el;
}

export function setProps(el: HTMLElement | SVGElement, props: Props): void {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') el.setAttribute('class', String(v));
    else if (k === 'style') { if (typeof v === 'string') el.setAttribute('style', v); else for (const [p, x] of Object.entries(v as Record<string, string>)) p.startsWith('--') ? el.style.setProperty(p, x) : ((el.style as unknown as Record<string, string>)[p] = x); }
    else if (k === 'data') { for (const [d, x] of Object.entries(v as Record<string, unknown>)) if (x !== undefined) el.dataset[d] = String(x); }
    else if (k === 'aria') { for (const [d, x] of Object.entries(v as Record<string, unknown>)) if (x !== undefined) el.setAttribute(`aria-${d}`, String(x)); }
    else if (k.startsWith('on') && typeof v === 'function') (el as unknown as Record<string, unknown>)[k] = v;
    else if (k in el && k !== 'list' && k !== 'form') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: Node[]): SVGElement {
  const el = document.createElementNS(SVG, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) el.appendChild(c);
  return el;
}

export function empty(el: Node, ...children: Child[]): void { el.textContent = ''; add(el, ...children); }
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector<T>(sel)!;

/** 글자를 쓰는 중인지 (단축키를 막아야 하는 곳) */
export function isTyping(t: EventTarget | null = document.activeElement): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes((el as HTMLInputElement).type);
}

export const debounce = (fn: () => void, ms: number): (() => void) & { cancel(): void; flush(): void } => {
  let t: number | undefined;
  const f = () => { window.clearTimeout(t); t = window.setTimeout(() => { t = undefined; fn(); }, ms); };
  f.cancel = () => { window.clearTimeout(t); t = undefined; };
  f.flush = () => { if (t !== undefined) { f.cancel(); fn(); } };
  return f;
};

/** 다음 그리기 때 한 번만 */
export function oncePerFrame(fn: () => void): () => void {
  let queued = false;
  return () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; fn(); }); };
}

/** 끌기: 누른 뒤 움직임·떼기를 한곳에서 */
export function drag(ev: PointerEvent, o: { move(e: PointerEvent): void; up?(e: PointerEvent, cancelled: boolean): void; cursor?: string }): void {
  const prev = document.documentElement.style.cursor;
  if (o.cursor) document.documentElement.style.cursor = o.cursor;
  document.body.classList.add('dragging');
  const stop = (e: PointerEvent, cancelled: boolean) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true);
    document.documentElement.style.cursor = prev;
    document.body.classList.remove('dragging');
    o.up?.(e, cancelled);
  };
  let last = ev;
  const move = (e: PointerEvent) => { last = e; o.move(e); };
  const up = (e: PointerEvent) => stop(e, false);
  const cancel = (e: PointerEvent) => stop(e, true);
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); stop(last, true); } };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true);
}

export const stored = <T>(key: string, def: T): T => { try { const v = localStorage.getItem(`minion-studio:${key}`); return v === null ? def : (JSON.parse(v) as T); } catch { return def; } };
export const store = (key: string, v: unknown): void => { try { localStorage.setItem(`minion-studio:${key}`, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저 */ } };
