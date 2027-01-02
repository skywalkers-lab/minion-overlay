/** 참가 차량 고르기: 이 경기에 나온 차와 그 차를 탄 사람. 기본 소속(챔피언십)과 따로 둔다 */
import { driverFullName, entriesFrom, newEntryId, ROSTER_LIMITS, type Driver, type Entry, type Team } from '../../../race/roster.ts';
import { button } from '../base/controls.ts';
import { h } from '../base/dom.ts';
import { DataGrid } from '../base/grid.ts';
import { L, M } from '../base/i18n.ts';
import { toast } from '../base/overlay.ts';

interface Source { teams: readonly Team[]; drivers: readonly Driver[] }

export class EntryEditor {
  readonly el: HTMLElement;
  private list: Entry[];
  private src: Source;
  private readonly count = h('b');
  private readonly grid: DataGrid<Entry>;
  private readonly size = h('input', { type: 'text', inputMode: 'numeric', class: 'num', style: { width: '48px' } });

  constructor(src: Source, list: readonly Entry[], private readonly change: (list: Entry[]) => void = () => undefined) {
    this.src = src; this.list = [...list];
    const driver = (e: Entry) => this.src.drivers.find((d) => d.id === e.driverId), team = (e: Entry) => this.src.teams.find((t) => t.id === e.teamId);
    this.grid = new DataGrid<Entry>({
      id: 'entries', key: (e) => e.id, empty: L('참가 차량이 없습니다. 차를 더하거나 정규 드라이버로 채우세요.', 'No cars. Add cars or fill with the regular drivers.'),
      columns: [
        { key: 'driver', title: L('드라이버', 'Driver'), width: 210, sticky: true, always: true, get: (e) => { const d = driver(e); return { text: d ? driverFullName(d) : L('없는 드라이버', 'Missing driver'), color: team(e)?.color ?? '#555', cls: d ? '' : 'none' }; }, raw: (e) => e.driverId, choices: () => this.src.drivers.map((d) => ({ v: d.id, label: `${d.number ?? '–'}  ${driverFullName(d)}${d.role === 'reserve' ? L(' (리저브)', ' (reserve)') : ''}`, color: this.src.teams.find((t) => t.id === d.teamId)?.color ?? '#555' })) },
        { key: 'team', title: L('이 경기의 팀', 'Team in this race'), width: 180, get: (e) => ({ text: team(e)?.name ?? '', color: team(e)?.color ?? '#555' }), raw: (e) => e.teamId ?? '', choices: () => [...this.src.teams.map((t) => ({ v: t.id, label: t.name, color: t.color })), { v: '', label: L('팀 없음', 'No team') }] },
        { key: 'number', title: L('차량 번호', 'Car number'), hint: L('비우면 드라이버 번호', 'Empty uses the driver\'s number'), width: 84, align: 'r', get: (e) => { const n = e.number ?? driver(e)?.number ?? null; return { text: n === null ? '' : String(n), cls: e.number === null ? 'src-calculated' : '' , sort: n }; }, raw: (e) => (e.number === null ? '' : String(e.number)) },
        { key: 'role', title: L('출전 구분', 'Role'), width: 84, get: (e) => ({ text: { regular: L('정규', 'Regular'), reserve: L('리저브', 'Reserve'), guest: L('게스트', 'Guest') }[e.role] }), raw: (e) => e.role, choices: () => [{ v: 'regular', label: L('정규', 'Regular') }, { v: 'reserve', label: L('리저브', 'Reserve') }, { v: 'guest', label: L('게스트', 'Guest') }] },
        { key: 'id', title: L('참가 ID', 'Entry ID'), width: 70, readOnly: true, off: true, get: (e) => ({ text: e.id, cls: 'dim' }) },
      ],
      write: (w) => {
        const next = this.list.map((e) => ({ ...e })), at = new Map(next.map((e) => [e.id, e]));
        for (const c of w) {
          const e = at.get(c.row)!, t = c.text.trim();
          if (c.col === 'driver') {
            const d = this.src.drivers.find((x) => x.id === t) ?? this.src.drivers.find((x) => driverFullName(x).toLowerCase() === t.toLowerCase() || x.lastName.toLowerCase() === t.toLowerCase() || (x.number !== null && String(x.number) === t));
            if (!d) return M(`드라이버 '${t}'이(가) 로스터에 없습니다`);
            // 차(참가 ID)와 팀은 그대로, 타는 사람만 바뀐다
            e.driverId = d.id; if (d.role === 'reserve') e.role = 'reserve';
          } else if (c.col === 'team') {
            const x = t ? this.src.teams.find((y) => y.id === t || y.name.toLowerCase() === t.toLowerCase() || y.code.toLowerCase() === t.toLowerCase()) : null;
            if (x === undefined) return M(`팀 '${t}'이(가) 로스터에 없습니다`);
            e.teamId = x?.id ?? null;
          } else if (c.col === 'number') {
            if (t && !/^\d{1,3}$/.test(t)) return M(`차량 번호 '${t}'은(는) 0~999 사이 정수가 아닙니다`);
            e.number = t ? Number(t) : null;
          } else if (c.col === 'role') e.role = /reserve|리저브/i.test(t) ? 'reserve' : /guest|게스트/i.test(t) ? 'guest' : 'regular';
        }
        const twice = next.find((e, i) => next.some((x, j) => j < i && x.driverId === e.driverId));
        if (twice) return L(`${driverFullName(this.src.drivers.find((d) => d.id === twice.driverId)!)} 드라이버가 두 차에 들어갑니다`, `${driverFullName(this.src.drivers.find((d) => d.id === twice.driverId)!)} would be in two cars`);
        this.set(next);
        return null;
      },
      reorder: (keys) => this.set(keys.map((k) => this.list.find((e) => e.id === k)!)),
      remove: (rows) => this.set(this.list.filter((e) => !rows.includes(e))),
    });
    this.size.onchange = () => { const n = Number(this.size.value); if (Number.isInteger(n) && n >= 0) this.resize(n); this.draw(); };
    this.el = h('div', { class: 'entries' },
      h('div', { class: 'bar' }, h('label', { class: 'inline' }, L('참가 차량', 'Cars'), this.size, this.count), h('span', { class: 'sp' }),
        button(L('정규 드라이버로 채우기', 'Fill with regular drivers'), () => this.set(entriesFrom(this.src as { teams: Team[]; drivers: Driver[] }))), button(L('차 더하기', 'Add car'), () => this.resize(this.list.length + 1), { icon: 'plus' })),
      this.grid.el);
    this.draw();
  }
  get entries(): Entry[] { return this.list; }
  setSource(src: Source, list?: readonly Entry[]): void { this.src = src; if (list) this.list = [...list]; this.draw(); }

  /** 차 수 맞추기: 늘리면 아직 안 나온 드라이버(정규 먼저)로 채우고, 줄이면 뒤에서 뺀다 */
  private resize(n: number): void {
    const next = this.list.slice(0, Math.min(n, ROSTER_LIMITS.entries)), used = new Set(next.map((e) => e.driverId));
    const rest = [...this.src.drivers].filter((d) => !used.has(d.id)).sort((a, b) => Number(a.role === 'reserve') - Number(b.role === 'reserve'));
    const ids = new Set(next.map((e) => e.id));
    while (next.length < n && rest.length && next.length < ROSTER_LIMITS.entries) { const d = rest.shift()!, id = newEntryId(ids); ids.add(id); next.push({ id, driverId: d.id, teamId: d.teamId, number: null, role: d.role }); }
    if (next.length < n) toast(L(`더할 드라이버가 없습니다. 챔피언십에 드라이버를 먼저 등록하세요.`, 'There are no more drivers. Add drivers to the championship first.'), { error: true });
    this.set(next);
  }
  private set(list: Entry[]): void { this.list = list; this.draw(); this.change(list); }
  private draw(): void { this.size.value = String(this.list.length); this.count.textContent = L(`대 / 드라이버 ${this.src.drivers.length}명`, `of ${this.src.drivers.length} drivers`); this.grid.setRows(this.list); }
}
