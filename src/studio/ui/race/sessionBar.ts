/** 세션 값 한 줄: 세션 종류·랩·깃발·세이프티카·비추는 드라이버. 값을 바꾸면 onWrite로 */
import { formatField, parseField, SESSION_FIELDS, type FieldDef, type SessionFieldKey } from '../../../race/fields.ts';
import type { Cell, Scalar } from '../../../race/values.ts';
import { selectControl, type Control } from '../base/controls.ts';
import { h } from '../base/dom.ts';
import { L, lang, M, nameOf } from '../base/i18n.ts';
import { toast } from '../base/overlay.ts';
import { SOURCE_NAMES } from './columns.ts';
import type { RosterIndex, StateView } from './model.ts';

export const MAIN_SESSION: readonly SessionFieldKey[] = ['sessionType', 'currentLap', 'totalLaps', 'timeLeft', 'raceTime', 'flag', 'safetyCar', 'drs', 'focus', 'fastestLapEntry', 'fastestLapMs', 'weather', 'trackTemp', 'airTemp'];

/** 초 ↔ 1:23:45 */
const clock = (v: number) => { const s = Math.max(0, Math.round(v)), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return `${hh ? `${hh}:${String(mm).padStart(2, '0')}` : mm}:${String(s % 60).padStart(2, '0')}`; };
function readClock(t: string): number | null { const p = t.trim().split(':').map(Number); return p.length > 1 && p.length <= 3 && p.every((n) => Number.isFinite(n) && n >= 0) ? p.reduce((a, b) => a * 60 + b, 0) : null; }

export class SessionBar {
  readonly el = h('div', { class: 'sess' });
  private readonly items = new Map<SessionFieldKey, { box: HTMLElement; set(c: Cell | undefined): void }>();
  private roster: RosterIndex;
  private order = '';
  private readonly entry: Partial<Record<SessionFieldKey, ReturnType<typeof selectControl>>> = {};

  constructor(o: { roster: RosterIndex; write(k: SessionFieldKey, v: Scalar | null): void; keys?: readonly SessionFieldKey[]; menu?(e: MouseEvent, k: SessionFieldKey): void; mark?: boolean }) {
    this.roster = o.roster;
    for (const k of o.keys ?? MAIN_SESSION) {
      const f = SESSION_FIELDS.find((x) => x.key === k)!;
      const made = this.make(f, (v) => o.write(k, v));
      const box = h('label', { class: 'sess-item', title: nameOf(f) }, h('span', null, nameOf(f)), made.el);
      if (o.menu) box.oncontextmenu = (e) => o.menu!(e, k);
      this.items.set(k, { box, set: (c) => { made.set(c?.v ?? null); box.title = `${nameOf(f)}: ${nameOf(SOURCE_NAMES[c && c.v !== null ? c.s : 'unavailable'])}`; box.dataset.src = c && c.v !== null ? c.s : 'unavailable'; } });
      this.el.appendChild(box);
    }
  }
  private make(f: FieldDef<SessionFieldKey>, put: (v: Scalar | null) => void): Control<Scalar | null> {
    if (f.kind === 'enum' || f.kind === 'bool') {
      const opts = f.kind === 'bool' ? [{ v: '1', label: 'ON' }, { v: '0', label: 'OFF' }] : f.options!.map((o) => ({ v: String(o.v), label: nameOf(o) }));
      const c = selectControl({ value: '', options: [{ v: '', label: '–' }, ...opts], change: (v) => put(v === '' ? null : f.kind === 'bool' ? Number(v) : f.options!.find((o) => String(o.v) === v)!.v) });
      return { el: c.el, set: (v) => c.set(v === null ? '' : String(v)) };
    }
    if (f.kind === 'entry') {
      const c = selectControl({ value: '', options: this.roster.options(undefined, '–'), change: (v) => put(v || null) });
      this.entry[f.key] = c;
      return { el: c.el, set: (v) => c.set(v === null ? '' : String(v)) };
    }
    const time = f.key === 'timeLeft' || f.key === 'raceTime';
    let cur = '';
    const i = h('input', { type: 'text', class: 'num', style: { width: time || f.kind === 'lapTime' ? '74px' : '46px' } });
    const commit = () => {
      if (i.value.trim() === cur) return;
      const r = time && i.value.includes(':') ? readClock(i.value) : undefined;
      if (r !== undefined && r !== null) { put(r); return; }
      const p = parseField(f, i.value);
      if (!p.ok) { toast(M(p.error), { error: true }); i.value = cur; return; }
      put(p.writes[0]!.v);
    };
    i.onchange = commit;
    i.onfocus = () => i.select();
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); else if (e.key === 'Escape') { i.value = cur; i.blur(); } };
    return { el: i, set: (v) => { cur = v === null ? '' : time ? clock(Number(v)) : formatField(f, v, lang); if (document.activeElement !== i && i.value !== cur) i.value = cur; } };
  }
  update(roster: RosterIndex, s: StateView): void {
    const key = s.classification.join();
    if (roster !== this.roster || key !== this.order) { this.roster = roster; this.order = key; for (const c of Object.values(this.entry)) c?.options(roster.options(s.classification, '–')); }
    for (const [k, x] of this.items) x.set(s.session[k]);
  }
}
export const sessionLabel = (k: SessionFieldKey): string => { const f = SESSION_FIELDS.find((x) => x.key === k)!; return nameOf(f); };
export { L };
