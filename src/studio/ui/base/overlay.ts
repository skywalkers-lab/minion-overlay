/** 겹쳐 뜨는 것: 메뉴, 대화 상자, 알림 */
import { add, empty, h, type Child } from './dom.ts';
import { L } from './i18n.ts';
import { icon } from './icons.ts';

// ───────── 메뉴 ─────────

export type MenuItem =
  | { label: string; run(): void; key?: string; icon?: string; disabled?: boolean | string; checked?: boolean; danger?: boolean }
  | { label: string; items: MenuEntry[]; icon?: string; disabled?: boolean }
  | 'line'
  | { head: string };
export type MenuEntry = MenuItem | false | null | undefined;

let open: { close(): void } | null = null;
export const closeMenu = (): void => { open?.close(); };

function place(el: HTMLElement, x: number, y: number, flipX?: number): void {
  document.body.appendChild(el);
  const r = el.getBoundingClientRect();
  const left = x + r.width > innerWidth - 4 ? (flipX ?? Math.max(4, innerWidth - 4)) - r.width : x;
  el.style.left = `${Math.max(4, left)}px`;
  el.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
}

function build(entries: readonly MenuEntry[], close: () => void): { el: HTMLElement; move(d: 1 | -1): void; press(key: 'Enter' | 'ArrowRight' | 'ArrowLeft'): boolean; dispose(): void } {
  const el = h('div', { class: 'menu', role: 'menu' });
  let sub: ReturnType<typeof build> | null = null, subOf: HTMLElement | null = null, cur = -1;
  const rows: { el: HTMLElement; item: Exclude<MenuItem, 'line' | { head: string }> }[] = [];
  const dropSub = () => { sub?.dispose(); sub?.el.remove(); sub = null; subOf?.classList.remove('on'); subOf = null; };
  const hover = (i: number) => { rows[cur]?.el.classList.remove('on'); cur = i; rows[i]?.el.classList.add('on'); };
  const openSub = (i: number) => {
    const r = rows[i]!;
    if (subOf === r.el) return;
    dropSub();
    if (!('items' in r.item) || r.item.disabled) return;
    sub = build(r.item.items, close); subOf = r.el;
    const b = r.el.getBoundingClientRect();
    place(sub.el, b.right - 2, b.top - 5, b.left + 2);
  };
  for (const e of entries) {
    if (!e) continue;
    if (e === 'line') { if (el.lastElementChild && !el.lastElementChild.classList.contains('menu-line')) el.appendChild(h('div', { class: 'menu-line' })); continue; }
    if ('head' in e) { el.appendChild(h('div', { class: 'menu-head' }, e.head)); continue; }
    const why = typeof e.disabled === 'string' ? e.disabled : '';
    const row = h('div', { class: `menu-item${e.disabled ? ' off' : ''}${'danger' in e && e.danger ? ' danger' : ''}`, role: 'menuitem', title: why },
      h('span', { class: 'menu-ico' }, 'checked' in e && e.checked ? icon('check', 14) : e.icon ? icon(e.icon, 14) : null), h('span', { class: 'menu-label' }, e.label),
      'items' in e ? h('span', { class: 'menu-key' }, icon('right', 12)) : e.key ? h('span', { class: 'menu-key' }, e.key) : null);
    const i = rows.length;
    rows.push({ el: row, item: e });
    row.onpointerenter = () => { hover(i); openSub(i); if (!('items' in e)) dropSub(); };
    row.onclick = () => { if (e.disabled) return; if ('items' in e) { openSub(i); return; } close(); e.run(); };
    el.appendChild(row);
  }
  if (el.lastElementChild?.classList.contains('menu-line')) el.lastElementChild.remove();
  return {
    el,
    move(d) { if (sub) { sub.move(d); return; } if (!rows.length) return; let i = cur; do i = (i + d + rows.length) % rows.length; while (rows[i]!.item.disabled && i !== cur && cur >= 0); hover(i); },
    press(key) {
      if (sub) { if (sub.press(key)) return true; if (key === 'ArrowLeft') { dropSub(); return true; } return false; }
      const r = rows[cur];
      if (!r) return false;
      if ('items' in r.item) { if (key === 'ArrowLeft') return false; openSub(cur); (sub as ReturnType<typeof build> | null)?.move(1); return true; }
      if (key === 'Enter') { r.el.click(); return true; }
      return false;
    },
    dispose() { dropSub(); },
  };
}

/** 메뉴 띄우기. 돌려주는 함수로 닫는다 */
export function menu(entries: readonly MenuEntry[], x: number, y: number, o: { onClose?(): void; onSide?(d: 1 | -1): void; minWidth?: number } = {}): { close(): void } {
  open?.close();
  const before = document.activeElement as HTMLElement | null;
  const handle = { close: () => {
    if (open !== handle) return;
    open = null;
    m.dispose(); m.el.remove();
    window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', handle.close); window.removeEventListener('resize', handle.close);
    o.onClose?.();
    if (before && document.contains(before) && document.activeElement === document.body) before.focus({ preventScroll: true });
  } };
  const m = build(entries, () => handle.close());
  if (o.minWidth) m.el.style.minWidth = `${o.minWidth}px`;
  const outside = (e: Event) => { if (!(e.target as HTMLElement).closest?.('.menu')) handle.close(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') handle.close();
    else if (e.key === 'ArrowDown') m.move(1); else if (e.key === 'ArrowUp') m.move(-1);
    else if (e.key === 'Enter' || e.key === ' ') m.press('Enter');
    else if (e.key === 'ArrowRight') { if (!m.press('ArrowRight')) o.onSide?.(1); } else if (e.key === 'ArrowLeft') { if (!m.press('ArrowLeft')) o.onSide?.(-1); } else return;
    e.preventDefault(); e.stopPropagation();
  };
  place(m.el, x, y);
  open = handle;
  window.addEventListener('pointerdown', outside, true); window.addEventListener('keydown', key, true); window.addEventListener('blur', handle.close); window.addEventListener('resize', handle.close);
  return handle;
}
export const contextMenu = (e: MouseEvent, entries: readonly MenuEntry[]): void => { e.preventDefault(); e.stopPropagation(); menu(entries, e.clientX, e.clientY); };
/** 단추 아래로 펼치는 메뉴 */
export function dropMenu(el: HTMLElement, entries: readonly MenuEntry[]): void { const r = el.getBoundingClientRect(); el.classList.add('on'); menu(entries, r.left, r.bottom + 2, { minWidth: r.width, onClose: () => el.classList.remove('on') }); }

// ───────── 대화 상자 ─────────

export interface DialogButton { label: string; kind?: 'primary' | 'danger'; value: string; disabled?: () => boolean }
export interface DialogHandle { el: HTMLDialogElement; body: HTMLElement; done: Promise<string | null>; close(v?: string | null): void; refresh(): void }

/** 대화 상자. Esc·바깥의 닫기 = null. 단추를 누르면 그 값. before가 false를 돌려주면 닫지 않는다 */
export function dialog(o: { title: string; body?: Child; buttons: readonly DialogButton[]; width?: number; height?: string; class?: string; before?(v: string): boolean | Promise<boolean> }): DialogHandle {
  closeMenu();
  let finish!: (v: string | null) => void;
  const done = new Promise<string | null>((r) => { finish = r; });
  const body = h('div', { class: 'dlg-body' }, o.body);
  const btns = o.buttons.map((b) => {
    const el = h('button', { class: `btn${b.kind ? ` ${b.kind}` : ''}`, type: 'button', onclick: async () => { if (o.before && !(await o.before(b.value))) return; close(b.value); } }, b.label);
    return { b, el };
  });
  const el = h('dialog', { class: `dlg ${o.class ?? ''}`, style: { width: `${o.width ?? 480}px`, ...(o.height ? { height: o.height } : {}) } },
    h('header', null, h('h2', null, o.title), h('button', { class: 'ib', type: 'button', title: L('닫기', 'Close'), onclick: () => close(null) }, icon('x'))), body, h('footer', null, ...btns.map((x) => x.el)));
  let closed = false;
  const close = (v: string | null = null) => { if (closed) return; closed = true; el.close(); el.remove(); finish(v); };
  el.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !(e.target as HTMLElement).closest('textarea, button, .grid, [data-own-enter]') && !e.isComposing) { const p = btns.find((x) => x.b.kind === 'primary'); if (p && !p.el.disabled) { e.preventDefault(); p.el.click(); } }
  });
  const refresh = () => { for (const { b, el: x } of btns) x.disabled = b.disabled?.() ?? false; };
  document.body.appendChild(el);
  refresh();
  el.showModal();
  (body.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]):not([type=file]), select, textarea') ?? btns.find((x) => x.b.kind === 'primary')?.el)?.focus();
  return { el, body, done, close, refresh };
}

export async function confirmBox(title: string, text: Child, o: { ok: string; danger?: boolean; cancel?: string }): Promise<boolean> {
  return (await dialog({ title, body: h('p', { class: 'dlg-text' }, text), width: 420, buttons: [{ label: o.cancel ?? L('취소', 'Cancel'), value: 'no' }, { label: o.ok, value: 'yes', kind: o.danger ? 'danger' : 'primary' }] }).done) === 'yes';
}
export async function promptBox(title: string, label: string, value: string, ok: string): Promise<string | null> {
  const input = h('input', { type: 'text', value, maxLength: 80, class: 'wide', oninput: () => d.refresh() });
  const d = dialog({ title, width: 420, body: h('label', { class: 'dlg-field' }, h('span', null, label), input), buttons: [{ label: L('취소', 'Cancel'), value: 'no' }, { label: ok, value: 'yes', kind: 'primary', disabled: () => !input.value.trim() }] });
  input.select();
  return (await d.done) === 'yes' ? input.value.trim() : null;
}

// ───────── 알림 ─────────

let box: HTMLElement | null = null;
/** 오른쪽 아래 알림. 오류는 오래 둔다 */
export function toast(text: string, o: { error?: boolean; action?: { label: string; run(): void } } = {}): void {
  box ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status' }));
  // 대화 상자(top layer) 위에도 보이게
  const host = document.querySelector('dialog[open]:last-of-type') ?? document.body;
  if (box.parentElement !== host) host.appendChild(box);
  for (const old of [...box.children]) if (old.firstChild?.textContent === text) old.remove();
  const el = h('div', { class: `toast${o.error ? ' err' : ''}` }, h('span', null, text));
  const bye = () => { window.clearTimeout(t); el.remove(); };
  if (o.action) add(el, h('button', { class: 'link', type: 'button', onclick: () => { bye(); o.action!.run(); } }, o.action.label));
  add(el, h('button', { class: 'ib', type: 'button', title: L('닫기', 'Close'), onclick: bye }, icon('x', 14)));
  const t = window.setTimeout(bye, o.error ? 9000 : 3500);
  box.appendChild(el);
  while (box.children.length > 4) box.firstElementChild!.remove();
}
export const fail = (e: unknown): void => toast(e instanceof Error ? e.message : String(e), { error: true });
/** 비동기 일을 하고 실패하면 알림 */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> { try { return await fn(); } catch (e) { fail(e); return undefined; } }

export function issueList(list: readonly { level: 'error' | 'warn'; where: string; message: string }[], translate: (s: string) => string): HTMLElement {
  const ul = h('ul', { class: 'issues' });
  for (const i of list) ul.appendChild(h('li', { class: i.level }, icon('warn', 13), h('b', null, translate(i.where)), h('span', null, translate(i.message))));
  return ul;
}
export { empty };
