/**
 * 팀·드라이버 일괄 가져오기 (CSV·JSON)와 내보내기 (CSV).
 *
 * 넣기 전에 계획(ImportPlan)을 먼저 만든다: 무엇이 더해지고 바뀌는지, 어느 줄이 왜 안 되는지를 보여 주고 나서 적용한다.
 * 파일은 세 가지로 받는다.
 * - 팀 표: 팀 이름이 있고 드라이버 칸이 없는 CSV
 * - 드라이버 표: 성(또는 이름·번호) 칸이 있는 CSV. '팀' 칸은 팀의 ID·이름·약어 어느 것이든 된다.
 *   팀 색 칸이 함께 있으면 표 하나로 팀까지 만든다
 * - JSON: 챔피언십 내보내기 파일(그림 포함) 또는 { teams, drivers }
 */
import { broadcastText, checkRoster, driverFullName, isAssetRef, readDriver, readTeam, slugId, ROSTER_LIMITS, type Championship, type Driver, type RosterIssue, type Team } from './roster.ts';

export interface ImportFile { name: string; text: string }

export interface ImportOptions {
  /** true = 파일에 있는 종류(팀/드라이버)를 통째로 바꾼다. false = 같은 사람·팀은 고치고 나머지는 더한다 */
  replace?: boolean;
  /** 드라이버 표에 적힌 팀이 없을 때 새로 만들지. null = 팀 표도 팀도 하나도 없을 때만 만든다 */
  createTeams?: boolean | null;
  /** 함께 고른 그림 파일 이름들 */
  images?: readonly string[];
}

export interface ImportRow<T> {
  /** 'drivers.csv 3줄' */
  where: string;
  action: 'add' | 'update';
  value: T;
  /** 오류가 있는 줄 */
  error: boolean;
}
export type TeamImage = 'logo' | 'background';
export type DriverImage = 'photo' | 'helmet' | 'signature';
/** 함께 고른 그림 파일을 어디에 쓸지. 적용할 때 올리고 참조로 바꾼다 */
export type ImageUse = { kind: 'team'; id: string; field: TeamImage; file: string } | { kind: 'driver'; id: string; field: DriverImage; file: string };

export interface ImportPlan {
  teams: ImportRow<Team>[];
  drivers: ImportRow<Driver>[];
  issues: RosterIssue[];
  images: ImageUse[];
  /** JSON 안에 들어 있던 그림 (참조 → data URL) */
  embedded: Record<string, string>;
  /** 챔피언십 파일이면 이름·시즌 등 */
  meta: { name: string; series: string; season: string; points: string } | null;
  replace: { teams: boolean; drivers: boolean };
}

// ───────── CSV ─────────

export interface CsvTable { head: string[]; rows: { line: number; cells: string[] }[] }

/** 쉼표·세미콜론·탭, 따옴표 안의 줄바꿈까지 읽는다. 빈 줄은 건너뛴다 */
export function parseCsv(text: string): CsvTable {
  const s = text.replace(/^\uFEFF/, '');
  const first = s.slice(0, (s.search(/[\r\n]/) + 1 || s.length + 1) - 1);
  const sep = [',', ';', '\t'].map((x) => [x, first.split(x).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cur = '', quoted = false, line = 1, start = 1;
  const endRow = () => { cells.push(cur.trim()); cur = ''; if (cells.some((c) => c !== '')) rows.push({ line: start, cells }); cells = []; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else { if (ch === '\n') line++; cur += ch; }
    } else if (ch === '"' && cur.trim() === '') { quoted = true; cur = ''; } else if (ch === sep) { cells.push(cur.trim()); cur = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      endRow(); line++; start = line;
    } else cur += ch;
  }
  endRow();
  return { head: rows[0]?.cells ?? [], rows: rows.slice(1) };
}

const csvCell = (v: string | number | null | undefined): string => { const s = v === null || v === undefined ? '' : String(v); return /[",;\t\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s; };
/** 엑셀이 한글을 바로 읽게 BOM을 붙인다 */
export const toCsv = (rows: readonly (readonly (string | number | null | undefined)[])[]): string => `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** 파일 바이트 → 글자. UTF-8이 아니면 엑셀 한글 저장(EUC-KR)이나 '유니코드 텍스트'(UTF-16)로 읽는다 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}

// ───────── 열 이름 ─────────

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_\-./()[\]:*#]+/g, '');
type Aliases<K extends string> = readonly (readonly [K, string, string, readonly string[]])[];

/** [열, 한국어 머리글, 영어 머리글, 다른 이름들] */
const TEAM_COLS: Aliases<string> = [
  ['id', '팀 ID', 'Team ID', ['id', 'teamid', 'key']],
  ['name', '팀', 'Team', ['name', 'teamname', '팀명', '팀이름', '이름', 'constructor']],
  ['longName', '정식 이름', 'Full name', ['longname', 'fullname', '긴이름', '정식명칭', '정식팀명', 'officialname']],
  ['code', '약어', 'Code', ['code', 'abbr', 'abbreviation', 'short', 'shortname', '약자', '팀약어', 'teamcode']],
  ['color', '메인 색', 'Main colour', ['color', 'colour', 'main', 'maincolor', 'primary', 'primarycolor', '색', '색상', '메인', '메인색상', '팀색', '주색']],
  ['color2', '보조 색', 'Second colour', ['color2', 'colour2', 'secondcolor', 'secondary', 'secondarycolor', '보조', '보조색상', '서브색']],
  ['accent', '강조 색', 'Accent colour', ['accent', 'accentcolor', '강조', '강조색상']],
  ['textColor', '글자 색', 'Text colour', ['textcolor', 'text', 'fontcolor', '텍스트색상', '텍스트색', '글자색상']],
  ['logo', '로고', 'Logo', ['logo', 'logofile', '로고파일', '팀로고', 'emblem']],
  ['background', '배경', 'Background', ['background', 'bg', '배경이미지', '배경그림']],
];
const DRIVER_COLS: Aliases<string> = [
  ['id', '드라이버 ID', 'Driver ID', ['id', 'driverid', 'key']],
  ['number', '번호', 'Number', ['number', 'no', 'num', 'carnumber', 'racenumber', '차량번호', '넘버', '엔트리번호']],
  ['firstName', '이름', 'First name', ['firstname', 'first', 'givenname', 'forename']],
  ['lastName', '성', 'Last name', ['lastname', 'last', 'surname', 'familyname']],
  ['displayName', '표시 이름', 'Display name', ['displayname', 'name', 'driver', 'drivername', 'fullname', '드라이버', '드라이버명', '드라이버이름', '선수', '선수명', '닉네임', 'nickname']],
  ['code', '약어', 'Code', ['code', 'abbr', 'abbreviation', 'tla', '약자', '드라이버약어']],
  ['nationality', '국적', 'Nationality', ['nationality', 'country', 'nat', 'flag', '국가', '나라', '국기', '국적코드']],
  ['team', '팀', 'Team', ['team', 'teamname', 'teamid', 'constructor', '팀명', '팀이름', '소속', '소속팀']],
  ['role', '구분', 'Role', ['role', 'type', '역할', '정규리저브']],
  ['photo', '사진', 'Photo', ['photo', 'picture', 'image', 'portrait', '프로필', '프로필사진', '프로필이미지', '얼굴']],
  ['helmet', '헬멧', 'Helmet', ['helmet', 'helmetimage', '헬멧이미지']],
  ['signature', '서명', 'Signature', ['signature', 'sign', 'autograph', '서명이미지', '사인']],
  ['points', '점수', 'Points', ['points', 'pts', '포인트', '승점']],
  ['championships', '챔피언', 'Championships', ['championships', 'titles', '챔피언횟수', '타이틀']],
  ['wins', '우승', 'Wins', ['wins', 'win', 'victories', '우승횟수', '승']],
  ['podiums', '포디움', 'Podiums', ['podiums', 'podium', '포디엄', '시상대']],
  ['poles', '폴', 'Poles', ['poles', 'pole', 'polepositions', '폴포지션']],
  ['starts', '출전', 'Starts', ['starts', 'races', 'entries', '출전횟수', '경기수']],
  // 표 하나로 팀까지 넣을 때
  ['teamColor', '팀 색', 'Team colour', ['teamcolor', 'teamcolour', 'color', 'colour', 'maincolor', '팀색상', '색상', '색', '메인색', '메인색상']],
  ['teamColor2', '팀 보조 색', 'Team second colour', ['teamcolor2', 'color2', 'secondarycolor', '보조색', '보조색상']],
  ['teamAccent', '팀 강조 색', 'Team accent', ['teamaccent', 'accent', 'accentcolor', '강조색', '강조색상']],
  ['teamTextColor', '팀 글자 색', 'Team text colour', ['teamtextcolor', 'textcolor', '글자색', '텍스트색상']],
  ['teamCode', '팀 약어', 'Team code', ['teamcode', 'teamabbr']],
  ['teamLogo', '팀 로고', 'Team logo', ['teamlogo', 'logo', '로고']],
];
const TEAM_IMAGES: readonly TeamImage[] = ['logo', 'background'];
const DRIVER_IMAGES: readonly DriverImage[] = ['photo', 'helmet', 'signature'];

function mapColumns(head: readonly string[], cols: Aliases<string>): Map<string, number> {
  const out = new Map<string, number>();
  const h = head.map(norm);
  for (const [k, ko, en, alias] of cols) {
    const names = [norm(ko), norm(en), ...alias];
    let i = -1;
    for (const n of names) { i = h.findIndex((x, j) => x === n && ![...out.values()].includes(j)); if (i >= 0) break; }
    if (i >= 0) out.set(k, i);
  }
  return out;
}

const ROLES: Record<string, 'regular' | 'reserve'> = { reserve: 'reserve', 리저브: 'reserve', 후보: 'reserve', 예비: 'reserve', test: 'reserve', regular: 'regular', 정규: 'regular', 주전: 'regular', main: 'regular', race: 'regular' };
/** 세 글자 국가 코드 → 두 글자 (자주 쓰는 것만) */
const ISO3: Record<string, string> = { gbr: 'gb', eng: 'gb', uk: 'gb', kor: 'kr', jpn: 'jp', chn: 'cn', usa: 'us', ger: 'de', deu: 'de', fra: 'fr', ita: 'it', esp: 'es', ned: 'nl', nld: 'nl', bel: 'be', aut: 'at', aus: 'au', bra: 'br', can: 'ca', mex: 'mx', mon: 'mc', mco: 'mc', fin: 'fi', swe: 'se', den: 'dk', dnk: 'dk', nor: 'no', pol: 'pl', por: 'pt', prt: 'pt', sui: 'ch', che: 'ch', tha: 'th', tur: 'tr', arg: 'ar', nzl: 'nz', rsa: 'za', zaf: 'za', hun: 'hu', cze: 'cz', irl: 'ie', rus: 'ru', ukr: 'ua', ind: 'in', idn: 'id', ina: 'id', mas: 'my', mys: 'my', sgp: 'sg', sin: 'sg', phi: 'ph', phl: 'ph', vie: 'vn', vnm: 'vn', tpe: 'tw', twn: 'tw', hkg: 'hk', est: 'ee', lat: 'lv', lva: 'lv', ltu: 'lt', rou: 'ro', bul: 'bg', bgr: 'bg', gre: 'gr', grc: 'gr', col: 'co', chi: 'cl', chl: 'cl', per: 'pe', ven: 've', uru: 'uy', ury: 'uy', isr: 'il', uae: 'ae', are: 'ae', ksa: 'sa', sau: 'sa', qat: 'qa', brn: 'bh', bhr: 'bh' };
const COUNTRY: Record<string, string> = { 대한민국: 'kr', 한국: 'kr', korea: 'kr', southkorea: 'kr', 일본: 'jp', japan: 'jp', 중국: 'cn', china: 'cn', 미국: 'us', unitedstates: 'us', 영국: 'gb', unitedkingdom: 'gb', greatbritain: 'gb', british: 'gb', 독일: 'de', germany: 'de', 프랑스: 'fr', france: 'fr', 이탈리아: 'it', italy: 'it', 스페인: 'es', spain: 'es', 네덜란드: 'nl', netherlands: 'nl', 호주: 'au', australia: 'au', 캐나다: 'ca', canada: 'ca', 브라질: 'br', brazil: 'br', 벨기에: 'be', belgium: 'be', 핀란드: 'fi', finland: 'fi', 스웨덴: 'se', sweden: 'se', 대만: 'tw', taiwan: 'tw', 태국: 'th', thailand: 'th' };
export function readNationality(v: string): string { const k = norm(v); return ISO3[k] ?? COUNTRY[k] ?? (k === 'uk' ? 'gb' : v.trim().toLowerCase()); }

// ───────── 계획 ─────────

type Raw = Record<string, unknown>;
interface Source { where: string; raw: Raw }

const personKey = (first: string, last: string, display: string) => broadcastText([first, last].filter(Boolean).join(' ') || display).replace(/\s+/g, ' ').trim();
const baseName = (p: string) => p.replace(/^.*[\\/]/, '').toLowerCase();

export function planImport(files: readonly ImportFile[], cur: Pick<Championship, 'teams' | 'drivers'>, o: ImportOptions = {}): ImportPlan {
  const plan: ImportPlan = { teams: [], drivers: [], issues: [], images: [], embedded: {}, meta: null, replace: { teams: false, drivers: false } };
  const { issues } = plan;
  const teamSrc: Source[] = [], driverSrc: Source[] = [], byDriver: Source[] = [];

  for (const f of files) {
    if (/\.json$/i.test(f.name) || /^\s*[{[]/.test(f.text)) readJsonFile(f, plan, teamSrc, driverSrc);
    else readCsvFile(f, issues, teamSrc, driverSrc, byDriver);
  }
  if (!files.length) return plan;
  if (!teamSrc.length && !driverSrc.length && !issues.length) issues.push({ level: 'error', where: files[0]!.name, message: '팀이나 드라이버를 찾지 못했습니다' });
  plan.replace = { teams: !!o.replace && teamSrc.length > 0, drivers: !!o.replace && driverSrc.length > 0 };

  // ── 팀
  const baseTeams = plan.replace.teams ? [] : cur.teams;
  const teamById = new Map(baseTeams.map((t) => [t.id, t]));
  const teamKeys = new Map<string, string>();
  const indexTeam = (t: Team) => { for (const k of [t.id, t.name, t.longName, t.code]) if (k && !teamKeys.has(norm(k))) teamKeys.set(norm(k), t.id); };
  baseTeams.forEach(indexTeam);
  const takenTeams = new Set([...teamById.keys(), ...cur.teams.map((t) => t.id)]);
  const addTeam = (s: Source, old: Team | undefined) => {
    const local: RosterIssue[] = [];
    const v = readTeam(merge(old, pickImages('team', s, TEAM_IMAGES, old, o.images ?? [], local)), s.where, local);
    issues.push(...local);
    if (!v) return null;
    takenTeams.add(v.id);
    const again = plan.teams.find((r) => r.value.id === v.id);
    const row: ImportRow<Team> = { where: s.where, action: old ? 'update' : 'add', value: v, error: local.some((i) => i.level === 'error') };
    if (again) { issues.push({ level: 'error', where: s.where, field: 'id', message: `팀 ID '${v.id}'가 겹칩니다 (${again.where})` }); row.error = true; }
    plan.teams.push(row);
    for (const [field, file] of Object.entries(s.raw.$files ?? {}) as [TeamImage, string][]) plan.images.push({ kind: 'team', id: v.id, field, file });
    indexTeam(v);
    return v;
  };
  for (const s of teamSrc) {
    const name = text(s.raw.name), id = text(s.raw.id);
    const old = id ? teamById.get(id) : teamById.get(teamKeys.get(norm(name)) ?? '');
    if (!id) s.raw.id = old?.id ?? (name ? slugId(name, 'team', takenTeams) : '');
    addTeam(s, old);
  }

  // ── 드라이버 표의 팀 칸
  const create = o.createTeams ?? (baseTeams.length === 0 && teamSrc.length === 0);
  for (const s of driverSrc) {
    const t = text(s.raw.team);
    if (!t) continue;
    let id = teamKeys.get(norm(t));
    if (!id && (create || byDriver.includes(s))) {
      const raw: Raw = { id: slugId(t, 'team', takenTeams), name: t };
      for (const [from, to] of [['teamColor', 'color'], ['teamColor2', 'color2'], ['teamAccent', 'accent'], ['teamTextColor', 'textColor'], ['teamCode', 'code'], ['teamLogo', 'logo']] as const) if (text(s.raw[from])) raw[to] = s.raw[from];
      id = addTeam({ where: s.where, raw }, undefined)?.id;
    }
    s.raw.teamId = id ?? t;
    if (!id) { issues.push({ level: 'error', where: s.where, field: 'teamId', message: `팀 '${t}'이(가) 로스터에 없습니다` }); s.raw.$bad = true; }
  }

  // ── 드라이버
  const baseDrivers = plan.replace.drivers ? [] : cur.drivers;
  const driverById = new Map(baseDrivers.map((d) => [d.id, d]));
  const people = new Map(baseDrivers.map((d) => [personKey(d.firstName, d.lastName, d.displayName), d.id]));
  const takenDrivers = new Set([...driverById.keys(), ...cur.drivers.map((d) => d.id)]);
  for (const s of driverSrc) {
    const r = s.raw, last = text(r.lastName), first = text(r.firstName), display = text(r.displayName), id = text(r.id);
    const key = personKey(first, last, display);
    const old = id ? driverById.get(id) : driverById.get(people.get(key) ?? '');
    if (!id) r.id = old?.id ?? (key ? slugId(last || display, 'driver', takenDrivers) : '');
    if (text(r.nationality)) r.nationality = readNationality(text(r.nationality));
    if (text(r.role)) { const v = ROLES[norm(text(r.role))]; if (v) r.role = v; else { issues.push({ level: 'warn', where: s.where, field: 'role', message: `구분 '${text(r.role)}'을(를) 몰라 정규로 넣습니다` }); delete r.role; } }
    const local: RosterIssue[] = [];
    const v = readDriver(merge(old, pickImages('driver', s, DRIVER_IMAGES, old, o.images ?? [], local)), s.where, local);
    issues.push(...local);
    if (!v) continue;
    takenDrivers.add(v.id);
    const again = plan.drivers.find((x) => x.value.id === v.id);
    const row: ImportRow<Driver> = { where: s.where, action: old ? 'update' : 'add', value: v, error: !!r.$bad || local.some((i) => i.level === 'error') };
    if (again) { issues.push({ level: 'error', where: s.where, field: 'id', message: id ? `드라이버 ID '${v.id}'가 겹칩니다 (${again.where})` : `같은 이름이 이미 있습니다 (${again.where}). 다른 사람이면 드라이버 ID를 적어 주세요` }); row.error = true; }
    people.set(key, v.id);
    plan.drivers.push(row);
    for (const [field, file] of Object.entries(r.$files ?? {}) as [DriverImage, string][]) plan.images.push({ kind: 'driver', id: v.id, field, file });
  }

  // ── 합친 뒤의 검사: 번호 겹침, 없는 팀
  const merged = mergeRows(plan, cur, false);
  const whereOf = new Map<string, string>([...plan.teams.map((t) => [`team:${t.value.id}`, t.where] as const), ...plan.drivers.map((d) => [`driver:${d.value.id}`, d.where] as const)]);
  for (const i of checkRoster(merged.teams, merged.drivers, (k, n) => whereOf.get(`${k}:${k === 'team' ? merged.teams[n]!.id : merged.drivers[n]!.id}`) ?? (k === 'team' ? merged.teams[n]!.name : driverFullName(merged.drivers[n]!)))) {
    if (i.field === 'teamId' && i.level === 'error' && issues.some((x) => x.where === i.where && x.field === 'teamId')) continue;
    if (i.field === 'id') continue; // 위에서 어느 줄과 겹치는지까지 알려 줬다
    if (i.level === 'warn' && ![...whereOf.values()].includes(i.where)) continue; // 원래 있던 사람의 경고는 가져오기와 상관없다
    issues.push(i);
    if (i.level === 'error') for (const r of [...plan.teams, ...plan.drivers]) if (r.where === i.where) r.error = true;
  }
  if (merged.teams.length > ROSTER_LIMITS.teams) issues.push({ level: 'error', where: 'teams', message: `팀은 ${ROSTER_LIMITS.teams}개까지 넣을 수 있습니다` });
  if (merged.drivers.length > ROSTER_LIMITS.drivers) issues.push({ level: 'error', where: 'drivers', message: `드라이버는 ${ROSTER_LIMITS.drivers}명까지 넣을 수 있습니다` });
  return plan;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** 고칠 때 빈 칸은 원래 값을 그대로 둔다 */
function merge<T extends object>(old: T | undefined, raw: Raw): Raw {
  const out: Raw = old ? { ...(old as Raw) } : {};
  for (const [k, v] of Object.entries(raw)) if (!k.startsWith('$') && v !== undefined && v !== '' && v !== null) out[k] = v;
  if (old && 'record' in old) out.record = { ...(old as unknown as Driver).record, ...Object.fromEntries(Object.entries(raw).filter(([k, v]) => k in (old as unknown as Driver).record && v !== '' && v !== undefined)) };
  return out;
}

/** 그림 칸: 참조면 그대로, 파일 이름이면 함께 고른 파일에서 찾는다. 없으면 경고하고 비운다(고칠 때는 원래 그림 유지) */
function pickImages(kind: 'team' | 'driver', s: Source, fields: readonly string[], old: object | undefined, files: readonly string[], issues: RosterIssue[]): Raw {
  const raw = { ...s.raw };
  const found: Record<string, string> = {};
  for (const f of fields) {
    const v = text(raw[f]);
    if (!v || isAssetRef(v)) continue;
    const hit = files.find((x) => baseName(x) === baseName(v)) ?? (/\.[a-z]{3,4}$/i.test(v) ? undefined : files.find((x) => baseName(x).replace(/\.[a-z]+$/, '') === baseName(v)));
    delete raw[f];
    if (hit) found[f] = hit;
    else issues.push({ level: 'warn', where: s.where, field: f, message: old ? `그림 파일 '${v}'이(가) 없어 원래 그림을 그대로 둡니다` : `그림 파일 '${v}'이(가) 없어 비워 둡니다` });
  }
  s.raw.$files = found;
  return raw;
}

function readCsvFile(f: ImportFile, issues: RosterIssue[], teams: Source[], drivers: Source[], byDriver: Source[]): void {
  const t = parseCsv(f.text);
  const err = (message: string) => issues.push({ level: 'error', where: f.name, message });
  if (!t.head.length) return void err('빈 파일입니다');
  const d = mapColumns(t.head, DRIVER_COLS), m = mapColumns(t.head, TEAM_COLS);
  const people = d.has('lastName') || d.has('number') || (d.has('displayName') && ['name', 'driver', 'drivername', '드라이버', '드라이버명', '드라이버이름', '선수', '선수명', 'displayname', '표시이름'].includes(norm(t.head[d.get('displayName')!]!)) && !(m.has('color') && !d.has('team')));
  if (!people && !m.has('name')) return void err('첫 줄에서 열 이름을 찾지 못했습니다 (예: 번호, 이름, 성, 팀)');
  const cols = people ? d : m;
  const unknown = t.head.filter((h, i) => h && ![...cols.values()].includes(i));
  if (unknown.length) issues.push({ level: 'warn', where: f.name, message: `모르는 열은 건너뜁니다: ${unknown.join(', ')}` });
  if (!t.rows.length) return void err('머리글만 있고 내용이 없습니다');
  for (const r of t.rows) {
    const raw: Raw = {};
    for (const [k, i] of cols) raw[k] = r.cells[i] ?? '';
    const s = { where: `${f.name} ${r.line}줄`, raw };
    if (!people) teams.push(s); else { drivers.push(s); if (text(raw.teamColor)) byDriver.push(s); }
  }
}

function readJsonFile(f: ImportFile, plan: ImportPlan, teams: Source[], drivers: Source[]): void {
  let v: unknown;
  try { v = JSON.parse(f.text.replace(/^\uFEFF/, '')); } catch (e) { plan.issues.push({ level: 'error', where: f.name, message: `JSON을 읽지 못했습니다: ${(e as Error).message}` }); return; }
  const o = (Array.isArray(v) ? (v.some((x) => x && typeof x === 'object' && ('lastName' in x || 'number' in x)) ? { drivers: v } : { teams: v }) : v) as Raw;
  if (!o || typeof o !== 'object') { plan.issues.push({ level: 'error', where: f.name, message: '팀이나 드라이버를 찾지 못했습니다' }); return; }
  if (typeof o.schema === 'number' && o.schema > 1) { plan.issues.push({ level: 'error', where: f.name, message: `더 새로운 버전(schema ${o.schema})에서 만든 파일입니다. 앱을 업데이트해 주세요` }); return; }
  const list = (k: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]) : []).filter((x): x is Raw => typeof x === 'object' && x !== null);
  const ko = { teams: '팀', drivers: '드라이버' } as const;
  for (const [k, to] of [['teams', teams], ['drivers', drivers]] as const) list(k).forEach((x, i) => {
    const raw: Raw = { ...x };
    // 챔피언십 파일의 teamId와 기록은 CSV와 같은 모양으로 편다
    if (k === 'drivers') { raw.team = x.team ?? x.teamId ?? ''; delete raw.teamId; Object.assign(raw, x.record ?? {}); delete raw.record; }
    to.push({ where: `${f.name} ${ko[k]} ${i + 1}`, raw });
  });
  if (o.images && typeof o.images === 'object') for (const [ref, url] of Object.entries(o.images)) if (isAssetRef(ref) && typeof url === 'string' && url.startsWith('data:image/')) plan.embedded[ref] = url;
  if (o.format === 'minion-championship') plan.meta = { name: text(o.name), series: text(o.series), season: text(o.season), points: text(o.points) };
}

function mergeRows(plan: ImportPlan, cur: Pick<Championship, 'teams' | 'drivers'>, skipErrors: boolean): { teams: Team[]; drivers: Driver[] } {
  const put = <T extends { id: string }>(base: readonly T[], rows: readonly ImportRow<T>[]): T[] => {
    const out = [...base];
    for (const r of rows) {
      if (skipErrors && r.error) continue;
      const i = out.findIndex((x) => x.id === r.value.id);
      if (i >= 0) out[i] = r.value; else out.push(r.value);
    }
    return out;
  };
  return { teams: put(plan.replace.teams ? [] : cur.teams, plan.teams), drivers: put(plan.replace.drivers ? [] : cur.drivers, plan.drivers) };
}

/** 계획대로 넣은 챔피언십. images = 올린 그림 파일의 참조 (파일 이름 → 참조). 오류가 있는 줄은 늘 뺀다 */
export function applyImport(c: Championship, plan: ImportPlan, images: Readonly<Record<string, string>> = {}): Championship {
  const m = mergeRows(plan, c, true);
  const ids = new Set(m.teams.map((t) => t.id));
  const teams = m.teams.map((t) => ({ ...t })), drivers = m.drivers.map((d) => (d.teamId && !ids.has(d.teamId) ? { ...d, teamId: null } : { ...d }));
  for (const u of plan.images) {
    const ref = images[u.file];
    if (!ref) continue;
    if (u.kind === 'team') { const t = teams.find((x) => x.id === u.id); if (t) t[u.field] = ref; } else { const d = drivers.find((x) => x.id === u.id); if (d) d[u.field] = ref; }
  }
  return { ...c, teams, drivers };
}

// ───────── 내보내기 ─────────

type CsvLang = 'ko' | 'en';
const headOf = (cols: Aliases<string>, keys: readonly string[], lang: CsvLang) => keys.map((k) => cols.find((c) => c[0] === k)![lang === 'ko' ? 1 : 2]);
const TEAM_KEYS = ['id', 'name', 'longName', 'code', 'color', 'color2', 'accent', 'textColor', 'logo', 'background'] as const;
const DRIVER_KEYS = ['id', 'number', 'firstName', 'lastName', 'displayName', 'code', 'nationality', 'team', 'role', 'photo', 'helmet', 'signature', 'points', 'championships', 'wins', 'podiums', 'poles', 'starts'] as const;

export function teamsCsv(c: Pick<Championship, 'teams'>, lang: CsvLang = 'ko'): string {
  return toCsv([headOf(TEAM_COLS, TEAM_KEYS, lang), ...c.teams.map((t) => TEAM_KEYS.map((k) => t[k]))]);
}
export function driversCsv(c: Pick<Championship, 'teams' | 'drivers'>, lang: CsvLang = 'ko'): string {
  const team = new Map(c.teams.map((t) => [t.id, t.name]));
  return toCsv([headOf(DRIVER_COLS, DRIVER_KEYS, lang), ...c.drivers.map((d) => DRIVER_KEYS.map((k) => (k === 'team' ? team.get(d.teamId ?? '') ?? '' : k === 'role' ? (lang === 'ko' ? (d.role === 'reserve' ? '리저브' : '정규') : d.role) : k in d.record ? d.record[k as keyof Driver['record']] : (d[k as 'id'] as string | number | null))))]);
}
