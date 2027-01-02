/** 수동 모드 조작 화면: 경기 데이터를 넣고, 사건을 누르고, 그래픽을 켜고 끈다. 오버레이 주소(/broadcast/)에 바로 나간다 */
import type { Cue, ManualView } from '../server/manual.ts';
import { readCells } from '../../race/dataEntry.ts';
import { eventSpec, newEvent, type RaceEvent, type RaceEventType } from '../../race/events.ts';
import { eventGraphics, eventTitle } from '../../race/graphics/eventGraphics.ts';
import { defaultBinding, defaultProps, graphicDef, type GraphicDef } from '../../race/graphics/registry.ts';
import { numOf } from '../../race/values.ts';
import { ISSUE_TEXT } from '../../race/vm.ts';
import { api, connect } from './base/api.ts';
import { button, field, iconButton, numberControl, splitter } from './base/controls.ts';
import { $, empty, h, oncePerFrame, store, stored } from './base/dom.ts';
import { DataGrid } from './base/grid.ts';
import { L, lang, M, nameOf } from './base/i18n.ts';
import { icon } from './base/icons.ts';
import { attempt, confirmBox, dropMenu, fail } from './base/overlay.ts';
import { LEGEND, raceColumns, SOURCE_NAMES } from './race/columns.ts';
import { EVENT_GROUPS, eventForm } from './race/eventForm.ts';
import { GraphicForm, type GraphicPatch } from './race/graphicForm.ts';
import { GraphicLibrary } from './race/library.ts';
import { raceRows, RosterIndex, type RaceRow } from './race/model.ts';
import { BroadcastPreview } from './race/preview.ts';
import { SessionBar } from './race/sessionBar.ts';
import { setupDialog } from './race/setupDialog.ts';
import type { Workspace } from './shell/workspace.ts';
import { EVENT_SPECS } from '../../race/events.ts';
import { fieldDef, type FieldKey } from '../../race/fields.ts';

type CueView = ManualView['cues'][number];
const OPS = '/api/manual/op';

export class ManualWorkspace implements Workspace {
  readonly id = 'manual';
  readonly el: HTMLElement;
  private v: ManualView | null = null;
  private x = new RosterIndex({ championshipId: null, championshipName: '', series: '', season: '', rev: 0, takenAt: '', points: '', teams: [], drivers: [], entries: [] });
  private rosterKey = '';
  private rows: RaceRow[] = [];
  private ws: ReturnType<typeof connect> | null = null;
  private timer: number | undefined;
  private readonly preview = new BroadcastPreview();
  private readonly strip = h('div', { class: 'strip' });
  private readonly air = h('div', { class: 'air-list' });
  private readonly form = h('div', { class: 'scroll' });
  private readonly formFoot = h('div', { class: 'foot' });
  private readonly events = h('div', { class: 'ev-types' });
  private readonly evForm = h('div', { class: 'scroll' });
  private readonly evFoot = h('div', { class: 'foot' });
  private readonly sess: SessionBar;
  private readonly grid: DataGrid<RaceRow>;
  private readonly runBtn = h('button', { class: 'btn', type: 'button', onclick: () => void this.op({ op: 'run', on: !this.v?.running }) });
  private readonly undoBtn = iconButton('undo', L('실행 취소 (Ctrl+Z)', 'Undo (Ctrl+Z)'), () => void this.op({ op: 'undo' }));
  private readonly redoBtn = iconButton('redo', L('다시 실행 (Ctrl+Y)', 'Redo (Ctrl+Y)'), () => void this.op({ op: 'redo' }));
  private readonly blank = h('div', { class: 'blank over', hidden: true });
  /** 지금 입력 칸에 올라와 있는 그래픽: 켤 준비(draft) 또는 켜져 있는 것(cue) */
  private pick: { def: GraphicDef; cue: string | null; draft: { props: Cue['props']; bind: Cue['bind']; bind2: Cue['bind2']; transform: Cue['transform'] }; duration: number | null; form: GraphicForm } | null = null;
  private readonly lib: GraphicLibrary;
  private ev: { ev: RaceEvent; slots: Map<string, boolean>; touched: boolean; duration: number | null } | null = null;
  private readonly paint = oncePerFrame(() => this.draw());

  constructor() {
    this.sess = new SessionBar({ roster: this.x, write: (k, v) => void this.op({ op: 'write', cells: [{ e: null, k, v }] }) });
    this.grid = new DataGrid<RaceRow>({
      id: 'race', columns: raceColumns(), key: (r) => r.e, rowClass: (r) => (r.e === this.v?.state.focusedDriver ? 'focus' : numOf({ v: 1, s: 'manual' }) && ['retired', 'dsq', 'dns', 'nc'].includes(String(r.cells.status?.v)) ? 'out' : ''),
      empty: L('참가 차량이 없습니다. 위의 경기 준비에서 챔피언십과 참가 차량을 고르세요.', 'No cars. Choose a championship and cars in Race setup above.'),
      write: (list) => {
        const order = this.v!.state.classification, r = readCells(list.map((w) => ({ e: w.row, k: w.col, text: w.text })), order);
        if (!r.ok) return M(r.error);
        void (async () => { if (r.cells.length) await this.op({ op: 'write', cells: r.cells }); if (r.order) await this.op({ op: 'order', order: r.order }); })();
        return null;
      },
      reorder: (keys) => void this.op({ op: 'order', order: keys }),
      select: () => this.fillEvent(),
      menu: (s) => [
        { label: L('원래 값으로 (직접 입력 해제)', 'Release typed values'), run: () => void this.op({ op: 'release', cells: s.rows.flatMap((r) => s.cols.filter((c) => !c.readOnly).map((c) => ({ e: r.e, k: c.key }))) }) },
        s.active && { label: L('이 드라이버를 비추기', 'Focus this driver'), icon: 'eye', run: () => void this.op({ op: 'write', cells: [{ e: null, k: 'focus', v: s.active!.e }] }) },
        s.active && { label: L('사건', 'Event'), items: (['overtake', 'pitEntry', 'pitStop', 'pitExit', 'penalty', 'investigation', 'warning', 'fastestLap', 'retirement'] as const).map((t) => ({ label: nameOf(eventSpec(t)), run: () => this.startEvent(t) })) },
      ],
    });
    this.lib = new GraphicLibrary({ pick: (d) => this.pickGraphic(d), use: () => void this.take() });
    for (const g of Object.keys(EVENT_GROUPS)) this.events.appendChild(h('div', { class: 'lib-cat' }, h('div', { class: 'lib-head' }, nameOf(EVENT_GROUPS[g]!)), ...EVENT_SPECS.filter((s) => s.group === g).map((s) => h('button', { type: 'button', class: 'lib-item', data: { t: s.type }, onclick: () => this.startEvent(s.type) }, h('span', null, nameOf(s))))));

    const size = stored('manual-layout-2', { top: 46, right: 420 });
    const body = h('div', { class: 'man-body', style: { '--top': `${size.top}%`, '--right': `${size.right}px` } });
    const save = () => store('manual-layout-2', size);
    const head = (title: string, ...c: (HTMLElement | null)[]) => h('div', { class: 'ph' }, h('h3', null, title), h('span', { class: 'sp' }), ...c);
    body.append(
      h('div', { class: 'man-top' },
        h('section', { class: 'pane man-pv' }, this.preview.el),
        h('section', { class: 'pane man-air' }, head(L('지금 나가는 그래픽', 'On air'), button(L('모두 끄기', 'Clear all'), () => void this.op({ op: 'clear', ids: null }), { kind: 'quiet' })), this.air),
        h('section', { class: 'pane man-lib' }, head(L('그래픽', 'Graphics')), this.lib.el),
        h('section', { class: 'pane man-form' }, this.form, this.formFoot)),
      splitter({ dir: 'y', get: () => (size.top / 100) * body.clientHeight, set: (px) => { size.top = Math.max(20, Math.min(75, (px / body.clientHeight) * 100)); body.style.setProperty('--top', `${size.top}%`); }, done: save, reset: () => { size.top = 46; body.style.setProperty('--top', '46%'); save(); } }),
      h('div', { class: 'bar man-sess' }, this.runBtn, this.sess.el, h('span', { class: 'sp' }), this.undoBtn, this.redoBtn, iconButton('table', L('열 고르기', 'Columns'), (e) => dropMenu(e.currentTarget as HTMLElement, this.grid.columnMenu())), iconButton('dots', L('더 보기', 'More'), (e) => dropMenu(e.currentTarget as HTMLElement, [{ label: L('경기 데이터 모두 비우기', 'Clear all race data'), icon: 'trash', danger: true, run: () => void this.reset() }]))),
      h('div', { class: 'man-bottom' },
        h('section', { class: 'pane man-grid' }, this.grid.el, h('div', { class: 'legend' }, ...LEGEND.map((s) => h('span', { class: `src-${s}` }, nameOf(SOURCE_NAMES[s]))))),
        splitter({ dir: 'x', invert: true, get: () => size.right, set: (px) => { size.right = Math.max(320, Math.min(700, px)); body.style.setProperty('--right', `${size.right}px`); }, done: save, reset: () => { size.right = 420; body.style.setProperty('--right', '420px'); save(); } }),
        h('section', { class: 'pane man-ev' }, head(L('사건', 'Events')), h('div', { class: 'ev-in' }, this.events, h('div', { class: 'ev-side' }, this.evForm, this.evFoot)))));
    this.el = h('div', { class: 'ws man' }, this.strip, body, this.blank);
    this.el.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement, k = e.key.toLowerCase();
      if ((t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && !t.classList.contains('grid-input')) return;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); void this.op({ op: 'undo' }); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); void this.op({ op: 'redo' }); }
    });
  }

  // ───────── 서버 ─────────

  async show(): Promise<void> {
    this.ws = connect([{ type: 'view', view: 'manual' }], (m) => {
      if (m.type === 'manual') this.take_(m.view as ManualView | null);
      else if (m.type === 'mode') void this.load();
    });
    await this.load();
  }
  hide(): void { this.ws?.close(); this.ws = null; this.preview.hide(); window.clearInterval(this.timer); this.timer = undefined; }

  private async load(): Promise<void> {
    const { mode } = await api.get<{ mode: string }>('/api/mode');
    if (mode !== 'manual') {
      this.v = null; this.preview.hide();
      empty(this.blank, h('h2', null, L('지금은 수동 모드가 아닙니다', 'Manual mode is off')), h('p', null, L('켜면 게임 데이터 대신 여기에 넣은 경기 데이터가 오버레이에 나갑니다. 오버레이 주소와 OBS 설정은 그대로입니다.', 'When on, the overlay shows the race data you enter here instead of game data. The overlay address and OBS setup stay the same.')), button(L('수동 모드 켜기', 'Turn on Manual mode'), () => void attempt(async () => { await api.put('/api/mode', { mode: 'manual' }); await this.load(); }), { kind: 'primary' }));
      this.blank.hidden = false;
      return;
    }
    this.blank.hidden = true;
    this.preview.show();
    await attempt(async () => this.take_((await api.get<{ view: ManualView }>('/api/manual')).view));
    window.clearInterval(this.timer);
    // 흐르는 시계와 남은 시간만 1초마다 새로 읽는다
    this.timer = window.setInterval(() => { if (this.v && (this.v.running || this.v.cues.some((c) => c.remainMs !== null)) && !document.hidden) void api.get<{ view: ManualView }>('/api/manual').then((r) => this.take_(r.view)).catch(() => undefined); }, 1000);
  }
  private take_(v: ManualView | null): void {
    if (!v) return;
    this.v = v;
    this.paint();
  }
  private async op(body: Record<string, unknown>): Promise<boolean> {
    try { const r = await api.post<{ view: ManualView }>(OPS, body); this.take_(r.view); return true; } catch (e) { fail(e); return false; }
  }
  private async reset(): Promise<void> {
    if (await confirmBox(L('경기 데이터 비우기', 'Clear race data'), L('순위, 기록, 벌점, 켜 둔 그래픽을 모두 비웁니다. 참가 차량과 서킷은 그대로입니다. 되돌릴 수 없습니다.', 'This clears positions, times, penalties and graphics on air. Cars and circuit stay. This cannot be undone.'), { ok: L('비우기', 'Clear'), danger: true })) await this.op({ op: 'reset' });
  }

  // ───────── 그리기 ─────────

  private draw(): void {
    const v = this.v;
    if (!v) return;
    const key = JSON.stringify(v.roster);
    if (key !== this.rosterKey) { this.rosterKey = key; this.x = new RosterIndex(v.roster); this.pick = null; this.drawGraphic(); this.ev = null; this.drawEvent(); }
    this.rows = raceRows(this.x, v.state);
    this.grid.setRows(this.rows);
    this.sess.update(this.x, v.state);
    this.runBtn.replaceChildren(icon(v.running ? 'pause' : 'play', 14), v.running ? L('시계 멈추기', 'Stop clock') : L('시계 돌리기', 'Run clock'));
    this.runBtn.title = L('달리는 랩 시간, 경기 시간, 남은 시간이 흐릅니다', 'Runs the lap, race and remaining time clocks');
    this.runBtn.classList.toggle('live', v.running);
    this.undoBtn.disabled = !v.canUndo; this.redoBtn.disabled = !v.canRedo;
    this.drawStrip(); this.drawAir();
  }
  private drawStrip(): void {
    const v = this.v!, s = v.setup, key = JSON.stringify([s, v.roster.championshipName, v.roster.entries.length, v.externalAgo !== null && v.externalAgo < 10]);
    if (this.strip.dataset.k === key) return;
    this.strip.dataset.k = key;
    const item = (k: string, t: string) => h('span', { class: 'kv' }, h('em', null, k), t || '–');
    empty(this.strip, item(L('챔피언십', 'Championship'), v.roster.championshipName), item(L('참가', 'Cars'), L(`${v.roster.entries.length}대`, String(v.roster.entries.length))), item(L('서킷', 'Circuit'), this.circuitName), item(L('경기', 'Event'), [s.event.event, s.event.round && `R${s.event.round}`].filter(Boolean).join('  ')),
      v.externalAgo !== null && v.externalAgo < 10 ? h('span', { class: 'kv src-live' }, L('외부 데이터 받는 중', 'Receiving external data')) : null, h('span', { class: 'sp' }), button(L('경기 준비', 'Race setup'), () => void this.setup(), { ...(v.roster.entries.length ? {} : { kind: 'primary' as const }), icon: 'settings' }));
    if (s.circuitId === null) this.circuitName = ''; else void api.get<{ info: { name: string } | null }>(`/api/studio/circuits/${s.circuitId}`).then((r) => { const n = r.info?.name ?? ''; if (n !== this.circuitName) { this.circuitName = n; delete this.strip.dataset.k; this.drawStrip(); } }).catch(() => undefined);
  }
  private circuitName = '';
  private async setup(): Promise<void> {
    const v = this.v;
    if (!v) return;
    await attempt(async () => {
      const r = await setupDialog({ roster: v.roster, setup: { circuitId: v.setup.circuitId, event: v.setup.event.event, round: v.setup.event.round, basis: v.setup.basis, rules: v.setup.rules } }, { title: L('경기 준비', 'Race setup'), ok: L('적용', 'Apply') });
      if (!r) return;
      await this.op({ op: 'configure', ...(r.championship ? { championshipId: r.championshipId, entries: r.entries } : { roster: { ...v.roster, entries: r.entries } }), circuitId: r.circuitId, event: { event: r.event, round: r.round }, basis: r.basis, rules: r.rules });
    });
  }

  // ── 켜진 그래픽

  private target(c: Pick<Cue, 'bind' | 'bind2' | 'graphic'>): string {
    const name = (b: Cue['bind']) => (!b ? '' : b.kind === 'driver' ? this.x.code(b.entryId) : b.kind === 'focus' ? L('비추는 차', 'Focus') : b.kind === 'position' ? `P${b.n}` : b.kind === 'ahead' ? L('앞차', 'Ahead') : L('뒷차', 'Behind'));
    return graphicDef(c.graphic).targets ? [name(c.bind), name(c.bind2)].filter(Boolean).join(' / ') : '';
  }
  private drawAir(): void {
    const v = this.v!, seen = new Set<string>();
    for (const c of v.cues) {
      seen.add(c.id);
      let el = this.air.querySelector<HTMLElement>(`[data-id="${c.id}"]`);
      if (!el) {
        el = h('div', { class: 'air', data: { id: c.id }, tabindex: 0 }, h('i', { class: 'dot' }), h('b'), h('span', { class: 'who' }), h('span', { class: 'why' }), h('span', { class: 'left' }), iconButton('x', L('끄기', 'Turn off'), (e) => { e.stopPropagation(); void this.op({ op: 'clear', ids: [c.id] }); }));
        el.onclick = () => this.pickCue(c.id);
        this.air.appendChild(el);
      }
      $('b', el).textContent = nameOf(graphicDef(c.graphic));
      $('.who', el).textContent = this.target(c);
      const why = c.issue ? ISSUE_TEXT[c.issue.code][lang] + (c.issue.field && c.issue.code === 'noData' ? ` (${nameOfField(c.issue.field)})` : '') : '';
      $('.why', el).textContent = why; $('.why', el).title = why;
      $('.left', el).textContent = c.remainMs === null ? '' : `${Math.ceil(c.remainMs / 1000)}s`;
      el.classList.toggle('hidden-now', !!c.issue?.hidden);
      el.classList.toggle('on', this.pick?.cue === c.id);
    }
    for (const el of [...this.air.children]) if (el instanceof HTMLElement && el.dataset.id && !seen.has(el.dataset.id)) el.remove();
    let none = this.air.querySelector('.none');
    if (!v.cues.length && !none) this.air.appendChild(h('p', { class: 'none' }, L('켜 둔 그래픽이 없습니다. 그래픽을 골라 켜거나 사건을 누르세요.', 'Nothing is on. Choose a graphic or trigger an event.')));
    else if (v.cues.length) { none?.remove(); none = null; }
    if (this.pick?.cue && !seen.has(this.pick.cue)) { const d = this.pick.def; this.pick = null; this.pickGraphic(d); }
  }

  private pickGraphic(def: GraphicDef): void {
    const top = this.grid.selection().active?.e;
    const bind = defaultBinding(def, 1), bind2 = defaultBinding(def, 2);
    // 표에서 고른 드라이버가 있으면 그 사람으로
    this.openForm(def, null, { props: defaultProps(def), bind: bind && top && def.targets && !def.bindOptional ? { kind: 'driver', entryId: top } : bind, bind2, transform: null }, def.track === 'tower' || def.track === 'map' ? null : def.duration);
  }
  private pickCue(id: string): void {
    const c = this.v?.cues.find((x) => x.id === id);
    if (!c) return;
    this.lib.select(c.graphic);
    this.openForm(graphicDef(c.graphic), id, { props: c.props, bind: c.bind, bind2: c.bind2, transform: c.transform }, null);
    this.drawAir();
  }
  private openForm(def: GraphicDef, cue: string | null, draft: NonNullable<ManualWorkspace['pick']>['draft'], duration: number | null): void {
    const change = (p: GraphicPatch) => {
      const k = this.pick!;
      k.draft = { ...k.draft, ...p, props: { ...k.draft.props, ...p.props } };
      if (k.cue) void this.op({ op: 'update', id: k.cue, ...p });
    };
    this.pick = { def, cue, draft, duration, form: new GraphicForm({ def, values: draft, roster: this.x, order: this.v?.state.classification ?? [], change }) };
    this.drawGraphic();
  }
  private drawGraphic(): void {
    const k = this.pick;
    empty(this.form); empty(this.formFoot);
    if (!k) { this.form.appendChild(h('p', { class: 'none' }, L('왼쪽에서 그래픽을 고르면 여기에서 내용을 정합니다.', 'Choose a graphic to set it up here.'))); return; }
    const dur = numberControl({ value: k.duration, min: 0.5, max: 3600, step: 1, decimals: 1, unit: L('초', 's'), nullable: true, placeholder: L('끌 때까지', 'Until off'), change: (v) => { k.duration = v; } });
    this.form.append(h('div', { class: 'ph' }, h('h3', null, nameOf(k.def)), k.cue ? h('span', { class: 'tag live' }, L('나가는 중', 'On air')) : null), k.form.el);
    if (k.cue) this.formFoot.append(button(L('끄기', 'Turn off'), () => void this.op({ op: 'clear', ids: [k.cue] }), { kind: 'danger' }), button(L('새로 켜기 준비', 'Prepare a new one'), () => { this.pick = null; this.pickGraphic(k.def); this.drawAir(); }, { kind: 'quiet' }));
    else this.formFoot.append(field(L('표시 시간', 'Show for'), dur), button(L('켜기', 'Show'), () => void this.take(), { kind: 'primary' }));
  }
  private async take(): Promise<void> {
    const k = this.pick;
    if (!k || k.cue || !this.v) return;
    await this.op({ op: 'take', graphic: k.def.id, ...k.draft, duration: k.duration });
  }

  // ── 사건

  private startEvent(t: RaceEventType): void {
    this.ev = { ev: newEvent('draft', t, 0), slots: new Map(), touched: false, duration: null };
    for (const b of this.events.querySelectorAll<HTMLElement>('.lib-item')) b.classList.toggle('on', b.dataset.t === t);
    this.fillEvent();
    this.drawEvent();
  }
  /** 표에서 고른 드라이버로 채운다 (사람이 직접 바꾼 뒤에는 그대로 둔다) */
  private fillEvent(): void {
    const s = this.ev;
    if (!s || s.touched || !this.v) return;
    const sp = eventSpec(s.ev.type), order = this.v.state.classification, e = this.grid.selection().active?.e ?? null, i = e ? order.indexOf(e) : -1;
    const primary = sp.primary === 'none' ? null : sp.primary === 'optional' ? null : e, secondary = sp.secondary !== 'required' ? null : (s.ev.type === 'overtake' ? order[i - 1] : order[i + 1]) ?? null;
    const data = { ...s.ev.data };
    if (s.ev.type === 'lapChange') data.lap = (numOf(this.v.state.session.currentLap) ?? 0) + 1;
    if (s.ev.type === 'penalty') data.seconds ??= 5;
    if (s.ev.type === 'positionChange' && i >= 0) data.position = i + 1;
    if (s.ev.type === 'fastestLap' && e) { const ms = numOf(this.v.state.driverStates[e]?.lastLap); if (ms !== null) data.lapMs = ms; }
    s.ev = { ...s.ev, primary, secondary, data };
    this.drawEvent();
  }
  private drawEvent(): void {
    const s = this.ev;
    empty(this.evForm); empty(this.evFoot);
    if (!s || !this.v) { this.evForm.appendChild(h('p', { class: 'none' }, L('사건을 고르면 관련 데이터와 그래픽이 함께 바뀝니다. 표에서 드라이버를 먼저 고르면 자동으로 들어갑니다.', 'Choose an event to change data and graphics together. Select a driver in the table first to fill it in.'))); return; }
    const r = this.v.state, slots = eventGraphics(s.ev, { car: (e) => this.x.code(e), position: (e) => r.classification.indexOf(e) + 1 || null, inPit: (e) => r.pitStops.some((p) => p.entryId === e && p.outAt === null) });
    const lasting = eventSpec(s.ev.type).lasting;
    const extra = lasting ? field(L('저절로 끝나는 시간', 'Ends after'), numberControl({ value: s.duration, min: 1, max: 7200, decimals: 0, unit: L('초', 's'), nullable: true, placeholder: L('직접 끝낼 때까지', 'Until ended'), change: (v) => { s.duration = v; } })) : null;
    this.evForm.appendChild(eventForm({
      ev: s.ev, roster: this.x, order: r.classification, extra, slots: slots.map((g) => ({ slot: g.slot, graphic: g.graphic, on: s.slots.get(g.slot) ?? g.def })),
      change: (p) => { s.touched = true; s.ev = { ...s.ev, ...p } as RaceEvent; if ('primary' in p || 'secondary' in p || 'data' in p) this.drawEvent(); }, onSlot: (k, on) => { s.slots.set(k, on); },
    }));
    this.evFoot.append(h('span', { class: 'dim ell' }, eventTitle(s.ev, (e) => this.x.code(e), lang)), h('span', { class: 'sp' }), button(L('지금 일어남', 'Happened now'), () => void this.fire(slots.map((g) => ({ slot: g.slot, def: g.def }))), { kind: 'primary' }));
  }
  private async fire(slots: { slot: string; def: boolean }[]): Promise<void> {
    const s = this.ev!;
    const ok = await this.op({ op: 'event', type: s.ev.type, primary: s.ev.primary, secondary: s.ev.secondary, cause: s.ev.cause, data: s.ev.data, effects: s.ev.effects, durationMs: s.duration === null ? null : s.duration * 1000, graphics: slots.filter((g) => s.slots.get(g.slot) ?? g.def).map((g) => g.slot) });
    if (ok) window.setTimeout(() => { s.touched = false; this.fillEvent(); }, 60);
  }
}
const nameOfField = (k: string): string => { try { return nameOf(fieldDef(k as FieldKey)); } catch { return k; } };
export type { CueView };
