/** 팀·드라이버 일괄 가져오기: 파일을 고르면 무엇이 바뀌는지와 오류 목록을 먼저 보이고, 그다음에 넣는다 */
import { driverFullName, type Championship } from '../../../race/roster.ts';
import { applyImport, decodeText, driversCsv, planImport, teamsCsv, type ImportFile, type ImportPlan, type ImportRow } from '../../../race/rosterImport.ts';
import { api, uploadImage } from '../base/api.ts';
import { button, checkControl, pickFiles } from '../base/controls.ts';
import { empty, h } from '../base/dom.ts';
import { L, lang, M } from '../base/i18n.ts';
import { attempt, dialog, issueList } from '../base/overlay.ts';

export function download(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** 가져온 챔피언십을 돌려준다. null = 취소 */
export async function importDialog(c: Championship, first: readonly File[] = []): Promise<Championship | null> {
  const files: ImportFile[] = [], images = new Map<string, File>();
  let replace = false, create: boolean | null = null, plan: ImportPlan | null = null, out: Championship | null = null;
  const summary = h('div', { class: 'imp-sum' }), rows = h('div', { class: 'imp-rows' }), issues = h('div', { class: 'imp-issues' }), names = h('div', { class: 'imp-files' });
  const paste = h('textarea', { rows: 3, placeholder: L('엑셀에서 표를 복사해 여기에 붙여 넣어도 됩니다 (첫 줄은 열 이름)', 'Or copy a table in Excel and paste it here (first line = column names)'), oninput: () => { const i = files.findIndex((f) => f.name === PASTED); if (i >= 0) files.splice(i, 1); if (paste.value.trim()) files.push({ name: PASTED, text: paste.value }); draw(); } });
  const PASTED = L('붙여 넣은 표', 'Pasted table');

  const add = async (list: readonly File[]) => {
    for (const f of list) {
      if (/^image\//.test(f.type) || /\.(png|jpe?g|webp|svg)$/i.test(f.name)) { images.set(f.webkitRelativePath || f.name, f); continue; }
      const i = files.findIndex((x) => x.name === f.name);
      if (i >= 0) files.splice(i, 1);
      files.push({ name: f.name, text: decodeText(new Uint8Array(await f.arrayBuffer())) });
    }
    draw();
  };

  const table = <T,>(title: string, list: readonly ImportRow<T>[], cells: (v: T) => (string | HTMLElement)[], head: string[]) => (list.length ? h('div', null, h('div', { class: 'form-head' }, title), h('table', { class: 'plain' }, h('thead', null, h('tr', null, h('th'), ...head.map((x) => h('th', null, x)))), h('tbody', null, ...list.map((r) => h('tr', { class: r.error ? 'bad' : '', title: M(r.where) }, h('td', { class: r.error ? 'err' : r.action }, r.error ? L('오류', 'Error') : r.action === 'add' ? L('추가', 'Add') : L('수정', 'Update')), ...cells(r.value).map((x) => h('td', null, x))))))) : null);
  const swatch = (v: string) => h('i', { class: 'swatch', style: { background: v } });

  const draw = () => {
    plan = files.length ? planImport(files, c, { replace, createTeams: create, images: [...images.keys()] }) : null;
    empty(names, ...files.map((f) => h('span', { class: 'chip' }, f.name, f.name === PASTED ? null : h('button', { class: 'ib', type: 'button', title: L('빼기', 'Remove'), onclick: () => { files.splice(files.indexOf(f), 1); draw(); } }, '×'))), images.size ? h('span', { class: 'chip' }, L(`그림 ${images.size}개`, `${images.size} images`), h('button', { class: 'ib', type: 'button', title: L('빼기', 'Remove'), onclick: () => { images.clear(); draw(); } }, '×')) : null);
    if (!plan) { empty(summary); empty(rows); empty(issues); d.refresh(); return; }
    const p = plan, n = (l: readonly ImportRow<unknown>[], a: string) => l.filter((r) => !r.error && r.action === a).length, bad = [...p.teams, ...p.drivers].filter((r) => r.error).length, errs = p.issues.filter((i) => i.level === 'error').length;
    empty(summary, h('b', null, L(`팀 ${n(p.teams, 'add')}개 추가, ${n(p.teams, 'update')}개 수정 / 드라이버 ${n(p.drivers, 'add')}명 추가, ${n(p.drivers, 'update')}명 수정`, `Teams: ${n(p.teams, 'add')} new, ${n(p.teams, 'update')} updated / Drivers: ${n(p.drivers, 'add')} new, ${n(p.drivers, 'update')} updated`)),
      bad ? h('span', { class: 'err' }, L(`오류가 있는 ${bad}줄은 넣지 않습니다`, `${bad} rows with errors will be left out`)) : errs ? null : h('span', { class: 'ok' }, L('오류 없음', 'No errors')), p.images.length ? h('span', null, L(`그림 ${p.images.length}개 연결`, `${p.images.length} images matched`)) : null);
    empty(issues, p.issues.length ? issueList([...p.issues].sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error')), M) : null);
    const tn = new Map([...c.teams, ...p.teams.map((t) => t.value)].map((t) => [t.id, t.name]));
    empty(rows, table(L('팀', 'Teams'), p.teams, (t) => [t.name, t.code, swatch(t.color), t.longName], [L('이름', 'Name'), L('약어', 'Code'), L('색', 'Colour'), L('정식 이름', 'Full name')]),
      table(L('드라이버', 'Drivers'), p.drivers, (x) => [x.number === null ? '' : String(x.number), driverFullName(x), x.code, x.teamId ? tn.get(x.teamId) ?? x.teamId : '', x.nationality.toUpperCase()], [L('번호', 'No.'), L('이름', 'Name'), L('약어', 'Code'), L('팀', 'Team'), L('국적', 'Nation')]));
    d.refresh();
  };

  const body = h('div', { class: 'imp' },
    h('div', { class: 'bar' }, button(L('CSV·JSON·그림 고르기', 'Choose CSV, JSON and images'), async () => add(await pickFiles('.csv,.tsv,.txt,.json,image/*', true)), { icon: 'folder' }), names, h('span', { class: 'sp' }),
      button(L('팀 양식', 'Team template'), () => download('teams.csv', teamsCsv(c, lang)), { kind: 'quiet', icon: 'download', title: L('지금 팀 목록이 든 CSV. 엑셀에서 고쳐 다시 가져올 수 있습니다', 'A CSV with the current teams. Edit it in Excel and import it again') }), button(L('드라이버 양식', 'Driver template'), () => download('drivers.csv', driversCsv(c, lang)), { kind: 'quiet', icon: 'download' })),
    paste,
    h('div', { class: 'bar' }, checkControl({ value: false, label: L('목록을 파일 내용으로 바꾸기', 'Replace the list with the file'), title: L('끄면 같은 팀·드라이버는 고치고 나머지는 더합니다', 'When off, existing teams and drivers are updated and others are added'), change: (v) => { replace = v; draw(); } }).el,
      checkControl({ value: false, label: L('로스터에 없는 팀은 새로 만들기', 'Create teams that are not in the roster'), change: (v) => { create = v ? true : null; draw(); } }).el),
    summary, h('div', { class: 'imp-view' }, issues, rows));
  body.ondragover = (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); body.classList.add('over'); } };
  body.ondragleave = () => body.classList.remove('over');
  body.ondrop = (e) => { e.preventDefault(); body.classList.remove('over'); void add([...(e.dataTransfer?.files ?? [])]); };

  const d = dialog({
    title: L(`${c.name}에 가져오기`, `Import into ${c.name}`), width: 860, height: 'min(760px, 90vh)', class: 'tall', body,
    buttons: [{ label: L('취소', 'Cancel'), value: 'no' }, { label: L('가져오기', 'Import'), value: 'yes', kind: 'primary', disabled: () => !plan || ![...plan.teams, ...plan.drivers].some((r) => !r.error) }],
    before: async (v) => {
      if (v !== 'yes' || !plan) return true;
      const done = await attempt(async () => {
        const refs: Record<string, string> = {};
        for (const f of new Set(plan!.images.map((i) => i.file))) refs[f] = await uploadImage(images.get(f)!);
        // JSON 안의 그림: 이름이 내용의 해시라 올리면 같은 참조가 된다
        for (const url of Object.values(plan!.embedded)) await api.upload('/api/studio/images', await (await fetch(url)).blob());
        out = applyImport(c, plan!, refs);
        const m = plan!.meta;
        if (m && !c.teams.length && !c.drivers.length) out = { ...out, series: m.series || out.series, season: m.season || out.season, points: m.points || out.points };
        return true;
      });
      return !!done;
    },
  });
  draw();
  if (first.length) void add(first);
  return (await d.done) === 'yes' ? out : null;
}
