/** 챔피언십 관리: 팀·드라이버 로스터. 고치면 잠시 뒤 저장하고, 오류가 있으면 이유를 보이고 저장하지 않는다 */
import { checkRoster, driverFullName, newDriver, newTeam, slugId, type Championship, type Driver, type RosterIssue, type Team } from '../../../race/roster.ts';
import { api, ApiError, uploadImage } from '../base/api.ts';
import { button, colorControl, field, iconButton, IMAGE_ACCEPT, imageControl, numberControl, pickFiles, segmented, selectControl, textControl } from '../base/controls.ts';
import { debounce, empty, h } from '../base/dom.ts';
import { DataGrid, type Column, type Write } from '../base/grid.ts';
import { L, M } from '../base/i18n.ts';
import { attempt, confirmBox, contextMenu, dropMenu, issueList, promptBox, toast } from '../base/overlay.ts';
import type { Workspace } from '../shell/workspace.ts';
import { importDialog, download } from './importDialog.ts';
import { driverColumns, editDriver, editTeam, findTeam, teamColumns, type Edit } from './tables.ts';
import { driversCsv, teamsCsv } from '../../../race/rosterImport.ts';
import { lang } from '../base/i18n.ts';

interface Summary { id: string; name: string; season: string; teams: number; drivers: number; updatedAt: string }
type Tab = 'teams' | 'drivers';

export class ChampionshipWorkspace implements Workspace {
  readonly id = 'championships';
  readonly el: HTMLElement;
  private list: Summary[] = [];
  private c: Championship | null = null;
  private undoStack: Championship[] = [];
  private redoStack: Championship[] = [];
  private saved = 0;
  private dirty = false;
  private saving = false;
  private tab: Tab = 'teams';
  private readonly side = h('div', { class: 'list' });
  private readonly main = h('div', { class: 'ch-main' });
  private readonly status = h('span', { class: 'status' });
  private readonly issues = h('div', { class: 'ch-issues' });
  private readonly detail = h('aside', { class: 'ch-detail' });
  private detailKey = '';
  private teams: DataGrid<Team> | null = null;
  private drivers: DataGrid<Driver> | null = null;
  private readonly later = debounce(() => void this.save(), 700);

  constructor() {
    this.el = h('div', { class: 'ws ch' },
      h('nav', { class: 'side' }, h('div', { class: 'bar' }, h('h2', null, L('챔피언십', 'Championships')), h('span', { class: 'sp' }), iconButton('plus', L('새 챔피언십', 'New championship'), () => void this.create())), this.side), this.main);
    this.el.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase(), t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' && !t.classList.contains('grid-input')) return;
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); this.undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); this.redo(); } else if (k === 's') { e.preventDefault(); this.later.flush(); }
    });
  }

  async show(): Promise<void> { await this.reload(); }
  async hide(): Promise<void> { this.later.cancel(); if (this.dirty) await this.save(); }

  private async reload(): Promise<void> {
    await attempt(async () => {
      this.list = (await api.get<{ championships: Summary[] }>('/api/championships')).championships;
      this.drawList();
      if (this.c && this.list.some((x) => x.id === this.c!.id)) return;
      if (this.list.length) await this.open(this.list[0]!.id); else { this.c = null; this.drawMain(); }
    });
  }
  private drawList(): void {
    empty(this.side, ...this.list.map((x) => {
      const el = h('button', { class: `list-item${x.id === this.c?.id ? ' on' : ''}`, type: 'button', onclick: () => void this.open(x.id) }, h('b', null, x.name), h('span', null, [x.season, L(`팀 ${x.teams}, 드라이버 ${x.drivers}`, `${x.teams} teams, ${x.drivers} drivers`)].filter(Boolean).join('  ')));
      el.oncontextmenu = (e) => contextMenu(e, this.itemMenu(x));
      return el;
    }));
  }
  private itemMenu(x: Summary) {
    return [
      { label: L('복제', 'Duplicate'), icon: 'copy', run: () => void attempt(async () => { const name = await promptBox(L('챔피언십 복제', 'Duplicate championship'), L('새 이름', 'New name'), `${x.name} 2`, L('복제', 'Duplicate')); if (!name) return; await this.hide(); const r = await api.post<{ championship: Championship }>(`/api/championships/${x.id}/duplicate`, { name }); await this.refreshList(); await this.open(r.championship.id); }) },
      { label: L('파일로 내보내기 (그림 포함 JSON)', 'Export as JSON with images'), icon: 'download', run: () => void this.exportJson(x.id) }, 'line' as const,
      { label: L('지우기', 'Delete'), icon: 'trash', danger: true, run: () => void this.remove(x) },
    ];
  }
  private async refreshList(): Promise<void> { this.list = (await api.get<{ championships: Summary[] }>('/api/championships')).championships; this.drawList(); }
  private async exportJson(id: string): Promise<void> {
    await this.hide();
    await attempt(async () => { const v = await api.get<Championship>(`/api/championships/${id}/export`); download(`MINION-championship-${id}.json`, JSON.stringify(v, null, 1), 'application/json'); });
  }
  private async create(): Promise<void> {
    const name = await promptBox(L('새 챔피언십', 'New championship'), L('이름', 'Name'), '', L('만들기', 'Create'));
    if (!name) return;
    await this.hide();
    await attempt(async () => { const r = await api.post<{ championship: Championship }>('/api/championships', { name }); await this.refreshList(); await this.open(r.championship.id); });
  }
  private async remove(x: Summary): Promise<void> {
    if (!(await confirmBox(L('챔피언십 지우기', 'Delete championship'), L(`'${x.name}'을 지웁니다. 이 챔피언십으로 만든 프로젝트는 로스터를 따로 가지고 있어 바뀌지 않습니다. 지운 파일은 studio/trash 폴더에 남습니다.`, `This deletes '${x.name}'. Projects made from it keep their own copy of the roster. The file is moved to the studio/trash folder.`), { ok: L('지우기', 'Delete'), danger: true }))) return;
    await attempt(async () => { if (this.c?.id === x.id) { this.later.cancel(); this.dirty = false; this.c = null; } await api.del(`/api/championships/${x.id}`); await this.reload(); });
  }

  private async open(id: string): Promise<void> {
    if (this.c?.id === id) return;
    await this.hide();
    await attempt(async () => {
      this.c = (await api.get<{ championship: Championship }>(`/api/championships/${id}`)).championship;
      this.undoStack = []; this.redoStack = []; this.dirty = false; this.saved = Date.now();
      this.drawList(); this.drawMain();
    });
  }

  // ───────── 고치기·저장 ─────────

  private change(next: Championship): void {
    if (!this.c || next === this.c) return;
    this.undoStack.push(this.c); if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.put(next);
  }
  private put(next: Championship): void { this.c = next; this.dirty = true; this.refresh(); this.later(); }
  private undo(): void { const p = this.undoStack.pop(); if (!p || !this.c) return; this.redoStack.push(this.c); this.put({ ...p, rev: this.c.rev }); }
  private redo(): void { const p = this.redoStack.pop(); if (!p || !this.c) return; this.undoStack.push(this.c); this.put({ ...p, rev: this.c.rev }); }

  private problems(): RosterIssue[] { return this.c ? checkRoster(this.c.teams, this.c.drivers, (k, i) => (k === 'team' ? this.c!.teams[i]!.name : driverFullName(this.c!.drivers[i]!))) : []; }

  private async save(): Promise<void> {
    if (!this.c || !this.dirty) return;
    if (this.saving) { this.later(); return; }
    const errs = this.problems().filter((i) => i.level === 'error');
    if (errs.length) { this.paintStatus(); return; }
    this.saving = true;
    const sent = this.c;
    this.paintStatus();
    try {
      const r = await api.put<{ championship: Championship }>(`/api/championships/${sent.id}`, { championship: sent });
      if (this.c?.id === sent.id) { const same = this.c === sent; this.c = { ...this.c, rev: r.championship.rev, updatedAt: r.championship.updatedAt }; this.dirty = !same; this.saved = Date.now(); }
      const s = this.list.find((x) => x.id === sent.id);
      if (s) { s.name = sent.name; s.season = sent.season; s.teams = sent.teams.length; s.drivers = sent.drivers.length; this.drawList(); }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) toast(e.message, { error: true, action: { label: L('다시 불러오기', 'Reload'), run: () => { const id = this.c!.id; this.dirty = false; this.c = null; void this.open(id); } } });
      else toast(e instanceof Error ? e.message : String(e), { error: true });
    } finally { this.saving = false; this.paintStatus(); if (this.dirty) this.later(); }
  }
  private paintStatus(): void {
    const all = this.problems(), errs = all.filter((i) => i.level === 'error');
    this.status.className = `status ${errs.length ? 'err' : this.dirty ? '' : 'ok'}`;
    this.status.textContent = errs.length ? L(`저장 안 됨: 고칠 것 ${errs.length}개`, `Not saved: ${errs.length} problems`) : this.saving || this.dirty ? L('저장하는 중', 'Saving') : this.saved ? L('저장됨', 'Saved') : '';
    empty(this.issues, errs.length ? issueList(errs, M) : null);
  }

  // ───────── 화면 ─────────

  private drawMain(): void {
    empty(this.main);
    this.teams = null; this.drivers = null; this.detailKey = '';
    const c = this.c;
    if (!c) {
      this.main.appendChild(h('div', { class: 'blank' }, h('h2', null, L('챔피언십을 만들어 팀과 드라이버를 등록하세요', 'Create a championship to add teams and drivers')), h('p', null, L('한 번 등록하면 수동 모드와 모든 Studio 프로젝트에서 다시 쓸 수 있습니다.', 'Once added, they can be reused in Manual mode and every Studio project.')), button(L('새 챔피언십', 'New championship'), () => void this.create(), { kind: 'primary' })));
      return;
    }
    const meta = (k: 'name' | 'series' | 'season' | 'points', label: string, w: number, hint = '', title = '') => h('label', { class: 'stack', title }, h('span', null, label), textControl({ value: c[k], placeholder: hint, change: (v) => { if (k === 'name' && !v.trim()) { this.drawMain(); return; } this.change({ ...this.c!, [k]: v.trim() }); } }).el);
    const head = h('div', { class: 'ch-head' }, imageControl({ value: c.logo, change: (v) => this.change({ ...this.c!, logo: v }) }).el, ...[
      meta('name', L('챔피언십', 'Championship'), 220), meta('series', L('시리즈 이름', 'Series name'), 160, c.name, L('세션 정보 띠에 나오는 이름', 'Shown in the session information strip')), meta('season', L('시즌', 'Season'), 70), meta('points', L('순위별 점수', 'Points by position'), 220, '25,18,15', L('1위부터 쉼표로 구분', 'From first place, separated by commas'))],
      h('span', { class: 'sp' }), this.status, iconButton('undo', L('실행 취소 (Ctrl+Z)', 'Undo (Ctrl+Z)'), () => this.undo()), iconButton('redo', L('다시 실행 (Ctrl+Y)', 'Redo (Ctrl+Y)'), () => this.redo()));
    const find = h('input', { type: 'search', placeholder: L('찾기', 'Search'), style: { width: '130px' }, oninput: () => this.grid()?.setFilter(find.value) });
    const tools = h('div', { class: 'bar' },
      segmented<Tab>({ value: this.tab, options: [{ v: 'teams', label: L('팀', 'Teams') }, { v: 'drivers', label: L('드라이버', 'Drivers') }], change: (v) => { this.tab = v; this.drawMain(); } }).el,
      button(this.tab === 'teams' ? L('팀 더하기', 'Add team') : L('드라이버 더하기', 'Add driver'), () => void this.add(), { icon: 'plus' }), find, h('span', { class: 'sp' }),
      button(L('가져오기', 'Import'), () => void this.import(), { icon: 'upload', title: L('CSV·JSON 파일이나 엑셀 표에서 한꺼번에 등록', 'Add many at once from CSV, JSON or an Excel table') }),
      button(L('내보내기', 'Export'), (e) => dropMenu(e.currentTarget as HTMLElement, [{ label: L('그림 포함 JSON', 'JSON with images'), run: () => void this.exportJson(c.id) }, { label: L('팀 CSV', 'Teams CSV'), run: () => download('teams.csv', teamsCsv(this.c!, lang)) }, { label: L('드라이버 CSV', 'Drivers CSV'), run: () => download('drivers.csv', driversCsv(this.c!, lang)) }]), { icon: 'download' }),
      button(L('열', 'Columns'), (e) => dropMenu(e.currentTarget as HTMLElement, this.grid()?.columnMenu() ?? []), { icon: 'table' }));
    const pane = h('div', { class: 'ch-pane' });
    if (this.tab === 'teams') {
      this.teams = this.makeGrid<Team>('teams', teamColumns({ drivers: (id) => this.c!.drivers.filter((d) => d.teamId === id).length, image: (t, k) => void this.chooseImage('teams', t.id, k) }), (t) => t.id, (t, k, text) => editTeam(t, k, text), (r) => this.removeTeams(r));
      pane.appendChild(this.teams.el);
    } else {
      this.drivers = this.makeGrid<Driver>('drivers', driverColumns({ team: (id) => findTeam(this.c!, id), teams: () => this.c!.teams, image: (d, k) => void this.chooseImage('drivers', d.id, k) }), (d) => d.id, (d, k, text) => editDriver(d, k, text, this.c!.teams), (r) => this.removeDrivers(r));
      pane.appendChild(this.drivers.el);
    }
    this.main.append(head, tools, h('div', { class: 'ch-body' }, pane, this.detail), this.issues);
    this.refresh();
  }
  private grid(): DataGrid<Team> | DataGrid<Driver> | null { return this.tab === 'teams' ? this.teams : this.drivers; }

  private makeGrid<T extends Team | Driver>(tab: Tab, columns: Column<T>[], key: (v: T) => string, edit: (v: T, k: string, text: string) => Edit<T>, remove: (rows: readonly T[]) => void): DataGrid<T> {
    return new DataGrid<T>({
      id: `champ-${tab}`, columns, key, empty: tab === 'teams' ? L('팀이 없습니다. 팀 더하기를 누르거나 CSV로 가져오세요.', 'No teams yet. Add one or import a CSV.') : L('드라이버가 없습니다. 드라이버 더하기를 누르거나 CSV로 가져오세요.', 'No drivers yet. Add one or import a CSV.'),
      write: (list: readonly Write[]) => {
        const rows = (this.c![tab] as unknown as T[]).slice(), at = new Map(rows.map((r, i) => [key(r), i]));
        for (const w of list) { const i = at.get(w.row)!, r = edit(rows[i]!, w.col, w.text); if (!r.ok) return r.error; rows[i] = r.value; }
        this.change({ ...this.c!, [tab]: rows });
        return null;
      },
      reorder: (keys) => { const by = new Map((this.c![tab] as unknown as T[]).map((r) => [key(r), r])); this.change({ ...this.c!, [tab]: keys.map((k) => by.get(k)!) }); },
      select: () => this.drawDetail(), remove,
    });
  }
  private refresh(): void {
    if (!this.c) return;
    this.teams?.setRows(this.c.teams); this.drivers?.setRows(this.c.drivers);
    this.detailKey = '';
    if (!this.detail.contains(document.activeElement)) this.drawDetail();
    this.paintStatus();
  }

  private async chooseImage(tab: Tab, id: string, k: string): Promise<void> {
    const f = (await pickFiles(IMAGE_ACCEPT))[0];
    if (f) await attempt(async () => this.patch(tab, id, { [k]: await uploadImage(f) }));
  }
  private patch(tab: Tab, id: string, p: object): void { this.change({ ...this.c!, [tab]: (this.c![tab] as (Team | Driver)[]).map((x) => (x.id === id ? { ...x, ...p } : x)) }); }

  private async add(): Promise<void> {
    const c = this.c!;
    if (this.tab === 'teams') {
      const name = await promptBox(L('팀 더하기', 'Add team'), L('팀 이름', 'Team name'), '', L('더하기', 'Add'));
      if (!name) return;
      const t = newTeam({ id: slugId(name, 'team', new Set(c.teams.map((x) => x.id))), name });
      this.change({ ...this.c!, teams: [...this.c!.teams, t] });
      this.teams?.selectRow(t.id);
    } else {
      const team = this.drivers?.selection().active?.teamId ?? c.teams[0]?.id ?? null;
      const name = await promptBox(L('드라이버 더하기', 'Add driver'), L('이름과 성 (성은 마지막 단어)', 'First and last name (the last word is the last name)'), '', L('더하기', 'Add'));
      if (!name) return;
      const p = name.split(/\s+/), last = p.pop()!;
      const d = newDriver({ id: slugId(last, 'driver', new Set(c.drivers.map((x) => x.id))), lastName: last, firstName: p.join(' '), teamId: team });
      this.change({ ...this.c!, drivers: [...this.c!.drivers, d] });
      this.drivers?.selectRow(d.id);
    }
    this.grid()?.focus();
  }
  private removeTeams(rows: readonly Team[]): void {
    const ids = new Set(rows.map((r) => r.id)), n = this.c!.drivers.filter((d) => d.teamId && ids.has(d.teamId)).length;
    this.change({ ...this.c!, teams: this.c!.teams.filter((t) => !ids.has(t.id)), drivers: this.c!.drivers.map((d) => (d.teamId && ids.has(d.teamId) ? { ...d, teamId: null } : d)) });
    toast(n ? L(`팀 ${rows.length}개를 지웠습니다. 드라이버 ${n}명은 팀 없음이 됐습니다.`, `Deleted ${rows.length} teams. ${n} drivers now have no team.`) : L(`팀 ${rows.length}개를 지웠습니다.`, `Deleted ${rows.length} teams.`), { action: { label: L('되돌리기', 'Undo'), run: () => this.undo() } });
  }
  private removeDrivers(rows: readonly Driver[]): void {
    const ids = new Set(rows.map((r) => r.id));
    this.change({ ...this.c!, drivers: this.c!.drivers.filter((d) => !ids.has(d.id)) });
    toast(L(`드라이버 ${rows.length}명을 지웠습니다.`, `Deleted ${rows.length} drivers.`), { action: { label: L('되돌리기', 'Undo'), run: () => this.undo() } });
  }
  private async import(files: readonly File[] = []): Promise<void> {
    const r = await importDialog(this.c!, files);
    if (!r || this.c?.id !== r.id) return;
    this.change({ ...r, rev: this.c.rev });
    toast(L('가져왔습니다.', 'Imported.'), { action: { label: L('되돌리기', 'Undo'), run: () => this.undo() } });
  }

  // ───────── 오른쪽: 고른 팀·드라이버 ─────────

  private drawDetail(): void {
    const c = this.c, row = (this.tab === 'teams' ? this.teams?.selection().active : this.drivers?.selection().active) ?? null;
    const key = row ? `${this.tab}:${row.id}:${c!.rev}:${this.undoStack.length}:${this.redoStack.length}` : this.tab;
    if (key === this.detailKey) return;
    this.detailKey = key;
    empty(this.detail);
    if (!c || !row) return;
    if (this.tab === 'teams') {
      const t = row as Team, put = (p: Partial<Team>) => this.patch('teams', t.id, p);
      const mine = c.drivers.filter((d) => d.teamId === t.id);
      this.detail.append(h('h3', null, h('i', { class: 'swatch big', style: { background: t.color } }), t.name),
        h('div', { class: 'imgs' }, imageControl({ value: t.logo, label: L('로고', 'Logo'), change: (v) => put({ logo: v }) }).el, imageControl({ value: t.background, label: L('배경', 'Background'), change: (v) => put({ background: v }) }).el),
        field(L('메인 색', 'Main colour'), colorControl({ value: t.color, change: (v) => put({ color: v }) }), { title: L('순위표 막대와 배지', 'Tower bar and badge') }), field(L('보조 색', 'Second colour'), colorControl({ value: t.color2, change: (v) => put({ color2: v }) })),
        field(L('강조 색', 'Accent colour'), colorControl({ value: t.accent, change: (v) => put({ accent: v }) })), field(L('글자 색', 'Text colour'), colorControl({ value: t.textColor, change: (v) => put({ textColor: v }) })),
        h('div', { class: 'form-head' }, h('span', null, L(`소속 드라이버 ${mine.length}명`, `${mine.length} drivers`))), h('ul', { class: 'mini' }, ...mine.map((d) => h('li', null, h('b', null, d.number === null ? '–' : String(d.number)), driverFullName(d), d.role === 'reserve' ? h('em', null, L('리저브', 'Reserve')) : null))), h('p', { class: 'dim' }, `ID ${t.id}`));
    } else {
      const d = row as Driver, put = (p: Partial<Driver>) => this.patch('drivers', d.id, p), t = findTeam(c, d.teamId);
      const rec = (k: keyof Driver['record'], label: string) => field(label, numberControl({ value: d.record[k], min: 0, max: 99_999, decimals: k === 'points' ? 1 : 0, nullable: true, change: (v) => put({ record: { ...d.record, [k]: v } }) }));
      this.detail.append(h('h3', null, h('i', { class: 'swatch big', style: { background: t?.color ?? '#555' } }), driverFullName(d)),
        h('div', { class: 'imgs' }, imageControl({ value: d.photo, label: L('사진', 'Photo'), tall: true, change: (v) => put({ photo: v }) }).el, imageControl({ value: d.helmet, label: L('헬멧', 'Helmet'), change: (v) => put({ helmet: v }) }).el, imageControl({ value: d.signature, label: L('서명 (선택)', 'Signature (optional)'), change: (v) => put({ signature: v }) }).el),
        field(L('팀', 'Team'), selectControl({ value: d.teamId ?? '', options: [{ v: '', label: L('팀 없음', 'No team') }, ...c.teams.map((x) => ({ v: x.id, label: x.name }))], change: (v) => put({ teamId: v || null }) })),
        h('div', { class: 'form-head' }, h('span', null, L('챔피언십 기록', 'Championship record'))), rec('points', L('점수 (이 경기 전)', 'Points before this race')), rec('championships', L('챔피언', 'Titles')), rec('wins', L('우승', 'Wins')), rec('podiums', L('포디움', 'Podiums')), rec('poles', L('폴', 'Poles')), rec('starts', L('출전', 'Starts')), h('p', { class: 'dim' }, `ID ${d.id}`));
    }
  }
}
