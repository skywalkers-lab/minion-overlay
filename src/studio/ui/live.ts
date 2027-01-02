/** 실시간 화면: 게임에서 받은 값 위에 로스터(이름·팀·로고·색)와 몇 가지 값만 덮어쓴다. 아무것도 안 정하면 중계는 예전과 완전히 같다 */
import type { LiveOverrides, LiveSessionField, MatchRule, OverrideFile } from '../../race/override.ts';
import { driverFullName, participantsOf, type Championship, type Participant, type RosterSnapshot } from '../../race/roster.ts';
import { DRIVER_FIELDS, fieldDef, formatField, isFieldKey, parseField, SESSION_FIELDS, sessionFieldDef, type FieldKey } from '../../race/fields.ts';
import type { Scalar } from '../../race/values.ts';
import { api } from './base/api.ts';
import { button, field, segmented, selectControl } from './base/controls.ts';
import { empty, h } from './base/dom.ts';
import { DataGrid, type Column } from './base/grid.ts';
import { L, lang, M, nameOf } from './base/i18n.ts';
import { attempt, confirmBox, fail } from './base/overlay.ts';
import { TYRE_COLORS } from './race/columns.ts';
import type { Workspace } from './shell/workspace.ts';

type Row = ReturnType<LiveOverrides['table']>[number];
interface LiveView { mode: string; config: OverrideFile; fields: FieldKey[]; sessionFields: LiveSessionField[]; table: Row[]; session: { totalLaps: number } | null }
const OPS = '/api/live/override/op';

export class LiveWorkspace implements Workspace {
  readonly id = 'live';
  readonly el: HTMLElement;
  private v: LiveView | null = null;
  private timer: number | undefined;
  private parts: Participant[] = [];
  private partsOf = '';
  private readonly top = h('div', { class: 'bar live-top' });
  private readonly sess = h('div', { class: 'bar sess live-sess' });
  private readonly grid: DataGrid<Row>;
  private readonly blank = h('div', { class: 'blank over', hidden: true });
  private lists: { id: string; name: string; season: string }[] = [];

  constructor() {
    this.grid = new DataGrid<Row>({
      id: 'live', columns: this.columns(), key: (r) => r.key, head: (r) => String(r.live.position?.v ?? ''), rowClass: (r) => (Object.keys(r.over).length ? 'over' : ''),
      empty: L('게임에서 받은 차가 없습니다. 게임이 데이터를 보내기 시작하면 여기에 나타납니다.', 'No cars from the game yet. They appear here once the game sends data.'),
      write: (list) => {
        const sets: Record<string, unknown>[] = [];
        for (const w of list) {
          if (w.col === 'entry') { const t = w.text.trim(), p = this.parts.find((x) => x.entryId === t); sets.push({ op: 'link', key: w.row, ...(t === '-' ? { entryId: null } : p ? { entryId: p.entryId } : {}) }); continue; }
          if (!isFieldKey(w.col)) continue;
          if (!w.text.trim()) { sets.push({ op: 'release', key: w.row, k: w.col }); continue; }
          const r = parseField(fieldDef(w.col), w.text);
          if (!r.ok) return M(r.error);
          for (const x of r.writes) if (x.v !== null && this.v!.fields.includes(x.key as FieldKey)) sets.push({ op: 'set', key: w.row, k: x.key, v: x.v });
        }
        void (async () => { for (const s of sets) if (!(await this.op(s))) break; })();
        return null;
      },
      menu: (s) => [
        { label: L('게임 값으로 되돌리기', 'Back to game values'), icon: 'undo', disabled: !s.rows.some((r) => s.cols.some((c) => c.key in r.over)), run: () => void (async () => { for (const r of s.rows) for (const c of s.cols) if (c.key in r.over) await this.op({ op: 'release', key: r.key, k: c.key }); })() },
        { label: L('이 차의 덮어쓰기 모두 해제', 'Release everything for this car'), disabled: !s.rows.some((r) => Object.keys(r.over).length), run: () => void (async () => { for (const r of s.rows) if (Object.keys(r.over).length) await this.op({ op: 'release', key: r.key }); })() },
      ],
    });
    this.el = h('div', { class: 'ws live-ws' }, this.top, this.sess, this.grid.el, h('div', { class: 'legend' }, h('span', { class: 'src-manual' }, L('덮어쓴 값 (새 패킷이 와도 그대로)', 'Overridden (kept when new packets arrive)')), h('span', { class: 'src-live' }, L('게임 값', 'Game value')), h('span', { class: 'dim' }, L('칸을 비우거나 오른쪽 클릭으로 되돌립니다. 경기 값 덮어쓰기는 다음 세션에서 저절로 풀립니다.', 'Clear a cell or right-click to release it. Race values are released when the next session starts.'))), this.blank);
  }

  private columns(): Column<Row>[] {
    const cols: Column<Row>[] = [
      { key: 'game', title: L('게임의 이름', 'Name in game'), width: 170, sticky: true, always: true, readOnly: true, get: (r) => ({ text: r.game, title: `${r.number} ${r.game}` }) },
      { key: 'number', title: L('번호', 'No.'), width: 44, align: 'r', sticky: true, readOnly: true, get: (r) => ({ text: String(r.number), sort: r.number }) },
      { key: 'entry', title: L('로스터의 드라이버', 'Roster driver'), hint: L('번호나 이름으로 저절로 연결됩니다. 다르면 직접 고르세요.', 'Linked by number or name. Choose one if it is wrong.'), width: 190, always: true, readOnly: () => !this.v?.config.roster,
        get: (r) => { const p = this.parts.find((x) => x.entryId === r.entryId), t = p?.teamId ? this.v?.config.roster?.teams.find((x) => x.id === p.teamId) : null, fixed = r.key in (this.v?.config.links ?? {}); return { text: p ? p.fullName : this.v?.config.roster ? L('연결 안 됨', 'Not linked') : '', cls: p ? (fixed ? 'src-manual' : 'src-calculated') : 'none', ...(p ? { color: t?.color ?? '#555' } : {}) }; },
        raw: (r) => r.entryId ?? '', choices: () => [{ v: '', label: L('저절로 맞추기', 'Match automatically') }, { v: '-', label: L('연결하지 않기', 'Do not link') }, ...this.parts.map((p) => ({ v: p.entryId, label: `${p.number ?? '–'}  ${p.fullName}`, color: this.v?.config.roster?.teams.find((t) => t.id === p.teamId)?.color ?? '#555' }))] },
    ];
    for (const f of DRIVER_FIELDS) {
      const right = f.kind === 'gap' || f.kind === 'lapTime' || f.kind === 'num' || f.kind === 'int';
      cols.push({
        key: f.key, title: f.short, hint: nameOf(f), width: f.width, align: right ? 'r' : 'c', off: !f.shown, readOnly: () => !this.v?.fields.includes(f.key),
        get: (r) => {
          const over = r.over[f.key], live = r.live[f.key]?.v ?? null, v = over ?? live;
          return { text: formatField(f, v, lang), cls: over !== undefined ? 'src-manual over' : 'src-live', sort: v, title: `${nameOf(f)}${over !== undefined ? `\n${L('게임 값', 'Game value')}: ${formatField(f, live, lang) || '–'}` : ''}`, ...((f.key === 'tyre' || f.key === 'startTyre') && typeof v === 'string' ? { color: TYRE_COLORS[v] ?? '#888' } : {}) };
        },
        ...(f.kind === 'enum' ? { choices: () => [...(f.options ?? []).map((o) => ({ v: String(o.v), label: f.key === 'tyre' || f.key === 'startTyre' ? `${o.v}  ${nameOf(o)}` : nameOf(o), ...(TYRE_COLORS[String(o.v)] ? { color: TYRE_COLORS[String(o.v)]! } : {}) })), { v: '', label: L('게임 값으로', 'Game value') }] } : {}),
      });
    }
    // 실시간에서 고칠 수 없는 항목은 아예 보이지 않게 (이유 없이 안 눌리는 칸을 만들지 않는다)
    return cols.filter((c) => ['game', 'number', 'entry'].includes(c.key) || LIVE_KEYS.has(c.key));
  }

  async show(): Promise<void> {
    await this.load();
    this.timer = window.setInterval(() => { if (!document.hidden && this.v?.mode === 'live') void this.load(true); }, 1000);
  }
  hide(): void { window.clearInterval(this.timer); this.timer = undefined; }

  private async load(quiet = false): Promise<void> {
    try {
      if (!quiet) this.lists = (await api.get<{ championships: { id: string; name: string; season: string }[] }>('/api/championships')).championships;
      this.take(await api.get<LiveView>('/api/live/override'));
    } catch (e) { if (!quiet) fail(e); }
  }
  private async op(b: Record<string, unknown>): Promise<boolean> { try { this.take(await api.post<LiveView>(OPS, b)); return true; } catch (e) { fail(e); return false; } }

  private take(v: LiveView): void {
    this.v = v;
    this.blank.hidden = v.mode === 'live';
    if (v.mode !== 'live' && !this.blank.childElementCount) empty(this.blank, h('h2', null, L('지금은 실시간 모드가 아닙니다', 'Live mode is off')), h('p', null, L('켜면 게임이 보내는 데이터로 오버레이가 나갑니다.', 'When on, the overlay runs on the data your game sends.')), button(L('실시간 모드 켜기', 'Turn on Live mode'), () => void attempt(async () => { await api.put('/api/mode', { mode: 'live' }); await this.load(); }), { kind: 'primary' }));
    const r = v.config.roster, k = r ? `${r.championshipId}:${r.rev}:${r.takenAt}:${r.entries.length}` : '';
    if (k !== this.partsOf) { this.partsOf = k; this.parts = r ? participantsOf(r) : []; }
    this.drawTop(r); this.drawSession();
    this.grid.setRows(v.table);
  }
  private sig = '';
  private drawTop(r: RosterSnapshot | null): void {
    const v = this.v!, linked = v.table.filter((x) => x.entryId).length, set = Object.values(v.config.cells).reduce((n, c) => n + Object.keys(c).length, 0) + Object.keys(v.config.session).length;
    const sig = JSON.stringify([this.partsOf, r?.championshipName, v.config.match, linked, v.table.length, set, this.lists.map((l) => l.name)]);
    if (sig === this.sig) return;
    this.sig = sig;
    const known = this.lists.some((l) => l.id === r?.championshipId);
    empty(this.top,
      field(L('이름·팀·로고', 'Names, teams, logos'), selectControl({
        value: r?.championshipId ?? '', options: [{ v: '', label: L('게임에서 받은 그대로', 'As sent by the game') }, ...(r && !known ? [{ v: r.championshipId ?? '-', label: r.championshipName }] : []), ...this.lists.map((l) => ({ v: l.id, label: `${l.name}${l.season ? ` ${l.season}` : ''}`, group: L('챔피언십 로스터', 'Championship rosters') }))],
        change: (id) => void this.op(id ? { op: 'roster', championshipId: id } : { op: 'roster' }),
      })),
      r ? h('span', { class: 'field' }, h('span', { class: 'fl' }, L('맞추는 기준', 'Match by')), segmented<MatchRule>({ value: v.config.match, options: [{ v: 'number', label: L('차량 번호', 'Car number') }, { v: 'name', label: L('이름', 'Name') }], change: (m) => void this.op({ op: 'match', match: m }) }).el) : null,
      r ? h('span', { class: `status${v.table.length && linked < v.table.length ? ' err' : ''}` }, v.table.length ? L(`${v.table.length}대 중 ${linked}대 연결됨`, `${linked} of ${v.table.length} cars linked`) : L(`드라이버 ${this.parts.length}명 준비됨`, `${this.parts.length} drivers ready`)) : null,
      r && known ? button(L('로스터 다시 읽기', 'Reload roster'), () => void this.op({ op: 'roster', championshipId: r.championshipId }), { kind: 'quiet', title: L('챔피언십을 고친 뒤 누르면 중계에 반영됩니다', 'Use after editing the championship to update the broadcast') }) : null,
      h('span', { class: 'sp' }),
      set ? button(L(`덮어쓴 값 ${set}개 모두 해제`, `Release all ${set} overrides`), () => void (async () => { if (await confirmBox(L('덮어쓰기 해제', 'Release overrides'), L('고쳐 둔 경기 값을 모두 풀고 게임 값으로 돌아갑니다. 로스터 연결은 그대로입니다.', 'All overridden race values go back to the game values. The roster link stays.'), { ok: L('모두 해제', 'Release all') })) await this.op({ op: 'clear' }); })()) : null);
  }
  private readonly sessCtl = new Map<LiveSessionField, { el: HTMLElement; set(v: Scalar | null): void }>();
  private drawSession(): void {
    const v = this.v!;
    if (!this.sessCtl.size) for (const k of v.sessionFields) {
      const f = sessionFieldDef(k), put = (x: Scalar | null) => void this.op({ op: 'session', k, v: x });
      let ctl: { el: HTMLElement; set(v: Scalar | null): void };
      if (f.kind === 'enum') {
        const c = selectControl({ value: '', options: [{ v: '', label: L('게임 값', 'Game value') }, ...(f.options ?? []).filter((o) => k !== 'flag' || o.v === 'red' || o.v === 'green').map((o) => ({ v: String(o.v), label: nameOf(o) }))], change: (x) => put(x || null) });
        ctl = { el: c.el, set: (x) => c.set(x === null ? '' : String(x)) };
      } else {
        const i = h('input', { type: 'text', class: 'num', placeholder: L('게임 값', 'Game'), style: { width: '64px' } });
        i.onchange = () => { const p = i.value.trim() ? parseField(f, i.value) : null; if (p && !p.ok) { fail(new Error(M(p.error))); return; } put(p ? (p as { writes: { v: Scalar | null }[] }).writes[0]!.v : null); };
        ctl = { el: i, set: (x) => { if (document.activeElement !== i) i.value = x === null ? '' : String(x); } };
      }
      this.sessCtl.set(k, ctl);
      this.sess.appendChild(h('label', { class: 'sess-item' }, h('span', null, nameOf(SESSION_FIELDS.find((x) => x.key === k)!)), ctl.el));
    }
    for (const [k, c] of this.sessCtl) { const x = v.config.session[k]; c.set(x ?? null); (c.el.parentElement as HTMLElement).dataset.src = x === undefined ? 'unavailable' : 'manual'; }
    const i = this.sessCtl.get('totalLaps')?.el as HTMLInputElement | undefined;
    if (i && v.session) i.placeholder = String(v.session.totalLaps || L('게임 값', 'Game'));
  }
}
const LIVE_KEYS = new Set<string>(['position', 'grid', 'gap', 'interval', 'lastLap', 'bestLap', 's1', 's2', 'lap', 'tyre', 'tyreAge', 'startTyre', 'pitStops', 'pitStatus', 'status', 'penalty', 'driveThrough', 'stopGo', 'warnings', 'speed', 'gear', 'rpm', 'ers', 'throttle', 'brake']);
export type { Championship };
export { driverFullName };
