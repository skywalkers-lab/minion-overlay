/** 팀 표·드라이버 표의 열과 칸 쓰기. 값 검사는 저장 파일을 읽는 코드(readTeam·readDriver)를 그대로 쓴다 */
import { assetUrl } from '../../../race/assets.ts';
import { driverFullName, readDriver, readTeam, type Championship, type Driver, type RosterIssue, type Team } from '../../../race/roster.ts';
import { readNationality } from '../../../race/rosterImport.ts';
import type { Column } from '../base/grid.ts';
import { L, M } from '../base/i18n.ts';

export type Edit<T> = { ok: true; value: T } | { ok: false; error: string };

function check<T extends Team | Driver>(read: (raw: unknown, where: string, issues: RosterIssue[]) => T | null, raw: object, key: string): Edit<T> {
  const issues: RosterIssue[] = [], v = read(raw, '', issues);
  const bad = issues.find((i) => i.level === 'error') ?? issues.find((i) => i.field === key);
  return bad || !v ? { ok: false, error: M(bad?.message ?? '값이 올바르지 않습니다') } : { ok: true, value: v };
}
export function editTeam(t: Team, key: string, text: string): Edit<Team> { return check(readTeam, { ...t, [key]: text }, key); }

const ROLE: Record<string, 'regular' | 'reserve'> = { regular: 'regular', reserve: 'reserve', 정규: 'regular', 리저브: 'reserve', r: 'reserve', '': 'regular' };
export function editDriver(d: Driver, key: string, text: string, teams: readonly Team[]): Edit<Driver> {
  const s = text.trim();
  if (key === 'team') {
    if (!s) return { ok: true, value: { ...d, teamId: null } };
    const q = s.toLowerCase(), t = teams.find((x) => x.id === s) ?? teams.find((x) => [x.name, x.longName, x.code].some((n) => n && n.toLowerCase() === q));
    return t ? { ok: true, value: { ...d, teamId: t.id } } : { ok: false, error: M(`팀 '${s}'이(가) 로스터에 없습니다`) };
  }
  if (key === 'role') { const r = ROLE[s.toLowerCase()]; return r ? { ok: true, value: { ...d, role: r } } : { ok: false, error: L('정규 또는 리저브', 'Regular or reserve') }; }
  if (key === 'nationality') return check(readDriver, { ...d, nationality: s ? readNationality(s) : '' }, key);
  if (key in d.record) return check(readDriver, { ...d, record: { ...d.record, [key]: s === '' ? null : s } }, key);
  return check(readDriver, { ...d, [key]: s }, key);
}

const flagUrl = (c: string) => (c ? assetUrl(`flag:${c}`) : null);

export function teamColumns(o: { drivers(id: string): number; image(t: Team, k: 'logo' | 'background'): void }): Column<Team>[] {
  const color = (key: 'color' | 'color2' | 'accent' | 'textColor', title: string): Column<Team> => ({ key, title, width: 92, get: (t) => ({ text: t[key], color: t[key] }) });
  const image = (key: 'logo' | 'background', title: string): Column<Team> => ({ key, title, hint: L('더블클릭해서 그림 고르기', 'Double-click to choose an image'), width: 70, align: 'c', get: (t) => { const u = assetUrl(t[key]); return u ? { text: '', image: u, sort: 1 } : { text: '', cls: 'none', sort: null }; }, raw: (t) => t[key] ?? '', open: (t) => o.image(t, key) });
  return [
    { key: 'name', title: L('팀', 'Team'), width: 170, sticky: true, always: true, get: (t) => ({ text: t.name, color: t.color }) },
    { key: 'code', title: L('약어', 'Code'), width: 56, get: (t) => ({ text: t.code }) },
    { key: 'longName', title: L('정식 이름', 'Full name'), hint: L('비우면 팀 이름을 씁니다', 'Empty uses the team name'), width: 190, get: (t) => ({ text: t.longName }) },
    color('color', L('메인 색', 'Main')), color('color2', L('보조 색', 'Second')), color('accent', L('강조 색', 'Accent')), color('textColor', L('글자 색', 'Text')),
    image('logo', L('로고', 'Logo')), image('background', L('배경', 'Background')),
    { key: 'drivers', title: L('드라이버', 'Drivers'), width: 66, align: 'r', readOnly: true, get: (t) => { const n = o.drivers(t.id); return { text: String(n), sort: n }; } },
    { key: 'id', title: 'ID', hint: L('이름을 바꿔도 그대로인 고유 ID', 'Permanent ID that stays the same when the name changes'), width: 120, off: true, readOnly: true, get: (t) => ({ text: t.id, cls: 'dim' }) },
  ];
}

export function driverColumns(o: { team(id: string | null): Team | undefined; teams(): readonly Team[]; image(d: Driver, k: 'photo' | 'helmet' | 'signature'): void }): Column<Driver>[] {
  const text = (key: 'firstName' | 'displayName' | 'code', title: string, width: number, hint?: string): Column<Driver> => ({ key, title, width, ...(hint ? { hint } : {}), get: (d) => ({ text: d[key] }) });
  const image = (key: 'photo' | 'helmet' | 'signature', title: string, off = false): Column<Driver> => ({ key, title, off, hint: L('더블클릭해서 그림 고르기', 'Double-click to choose an image'), width: 60, align: 'c', get: (d) => { const u = assetUrl(d[key]); return u ? { text: '', image: u, sort: 1 } : { text: '', cls: 'none', sort: null }; }, raw: (d) => d[key] ?? '', open: (d) => o.image(d, key) });
  const num = (key: keyof Driver['record'], title: string, off = true): Column<Driver> => ({ key, title, width: 62, align: 'r', off, group: L('챔피언십 기록', 'Career'), get: (d) => ({ text: d.record[key] === null ? '' : String(d.record[key]), sort: d.record[key] }) });
  return [
    { key: 'number', title: L('번호', 'No.'), width: 50, align: 'r', sticky: true, always: true, get: (d) => ({ text: d.number === null ? '' : String(d.number), sort: d.number }) },
    { key: 'lastName', title: L('성', 'Last name'), width: 130, sticky: true, always: true, get: (d) => ({ text: d.lastName, title: driverFullName(d), color: o.team(d.teamId)?.color ?? '#555' }) },
    text('firstName', L('이름', 'First name'), 110), text('code', L('약어', 'Code'), 56), text('displayName', L('표시 이름', 'Display name'), 150, L('비우면 이름과 성을 씁니다', 'Empty uses first and last name')),
    { key: 'team', title: L('팀', 'Team'), width: 150, get: (d) => { const t = o.team(d.teamId); return { text: t?.name ?? '', color: t?.color ?? '#555', cls: t ? '' : 'none' }; }, choices: () => [...o.teams().map((t) => ({ v: t.id, label: t.name, color: t.color })), { v: '', label: L('팀 없음', 'No team') }] },
    { key: 'role', title: L('구분', 'Role'), width: 70, get: (d) => ({ text: d.role === 'reserve' ? L('리저브', 'Reserve') : L('정규', 'Regular'), cls: d.role === 'reserve' ? 'dim' : '' }), choices: () => [{ v: 'regular', label: L('정규', 'Regular') }, { v: 'reserve', label: L('리저브', 'Reserve') }] },
    { key: 'nationality', title: L('국적', 'Nation'), hint: L('두 글자 국가 코드 (kr, gb …). 나라 이름이나 세 글자 코드를 넣어도 됩니다', 'Two-letter country code (kr, gb …). Country names and three-letter codes also work'), width: 66, get: (d) => { const u = flagUrl(d.nationality); return { text: d.nationality.toUpperCase(), ...(u ? { image: u } : {}) }; } },
    image('photo', L('사진', 'Photo')), image('helmet', L('헬멧', 'Helmet')), image('signature', L('서명', 'Signature'), true),
    num('points', L('점수', 'Points'), false), num('championships', L('챔피언', 'Titles')), num('wins', L('우승', 'Wins')), num('podiums', L('포디움', 'Podiums')), num('poles', L('폴', 'Poles')), num('starts', L('출전', 'Starts')),
    { key: 'id', title: 'ID', hint: L('이름을 바꿔도 그대로인 고유 ID', 'Permanent ID that stays the same when the name changes'), width: 110, off: true, readOnly: true, get: (d) => ({ text: d.id, cls: 'dim' }) },
  ];
}
export const findTeam = (c: Championship, id: string | null): Team | undefined => c.teams.find((t) => t.id === id);
