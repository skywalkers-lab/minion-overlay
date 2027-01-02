/**
 * 챔피언십·팀·드라이버·참가 차량(로스터).
 *
 * 식별자 세 가지를 나눈다 (순위나 배열 번호로 사람을 찾지 않는다):
 * - driverId: 사람. 시즌이 바뀌고 이름·팀이 바뀌어도 그대로
 * - teamId: 팀
 * - entryId: 한 경기에 나온 차 한 대. 리저브가 대신 타도 차는 그대로이고 driverId만 바뀐다
 *
 * 프로젝트는 만들 때의 로스터를 통째로 복사해 둔다(RosterSnapshot). 나중에 챔피언십을 고쳐도 예전 영상은 바뀌지 않는다.
 */
export type DriverId = string;
export type TeamId = string;
export type EntryId = string;

/**
 * 그림 참조.
 * 'asset:<해시>.<확장자>' = Studio에 올린 그림 / 'team:<키>' = 기존 오버레이 에셋 teams/<키>.png /
 * 'driver:<성>' = drivers/<성>.png / 'flag:<코드>' = flags/<코드>.png
 */
export type AssetRef = string;

export interface Team {
  id: TeamId;
  name: string;
  /** 카드의 긴 이름. 비우면 name */
  longName: string;
  /** 약어 3글자 안팎 */
  code: string;
  /** 메인 색 (순위표 막대·배지) */
  color: string;
  color2: string;
  accent: string;
  textColor: string;
  logo: AssetRef | null;
  background: AssetRef | null;
}

export interface DriverRecord {
  /** 이번 시즌 점수 (이 경기 전) */
  points: number | null;
  championships: number | null;
  wins: number | null;
  podiums: number | null;
  poles: number | null;
  starts: number | null;
}

export interface Driver {
  id: DriverId;
  /** 표시 이름 (비우면 이름 + 성) */
  displayName: string;
  firstName: string;
  lastName: string;
  code: string;
  number: number | null;
  /** ISO 3166-1 alpha-2 소문자 */
  nationality: string;
  /** 기본 소속. 경기별 소속은 Entry.teamId */
  teamId: TeamId | null;
  role: 'regular' | 'reserve';
  photo: AssetRef | null;
  helmet: AssetRef | null;
  signature: AssetRef | null;
  record: DriverRecord;
}

export interface Championship {
  format: 'minion-championship';
  schema: 1;
  id: string;
  name: string;
  /** 세션 정보 띠의 시리즈 이름 (예: LEAGUE SERIES). 비우면 name */
  series: string;
  season: string;
  /** 저장할 때마다 1씩 오른다. 프로젝트 스냅샷이 어느 판인지 비교하는 데 쓴다 */
  rev: number;
  createdAt: string;
  updatedAt: string;
  logo: AssetRef | null;
  /** '25,18,15,…' */
  points: string;
  teams: Team[];
  drivers: Driver[];
}

/** 경기 한 번에 나온 차 */
export interface Entry {
  id: EntryId;
  driverId: DriverId;
  teamId: TeamId | null;
  /** 이 경기의 차량 번호 (비우면 드라이버 번호) */
  number: number | null;
  role: 'regular' | 'reserve' | 'guest';
}

/** 프로젝트에 복사해 둔 로스터 */
export interface RosterSnapshot {
  championshipId: string | null;
  championshipName: string;
  series: string;
  season: string;
  /** 복사할 때의 챔피언십 판 번호 */
  rev: number;
  takenAt: string;
  points: string;
  teams: Team[];
  drivers: Driver[];
  entries: Entry[];
}

export interface RosterIssue {
  level: 'error' | 'warn';
  /** 어느 줄·항목 (CSV 줄 번호 또는 id) */
  where: string;
  field?: string;
  message: string;
}

export const ROSTER_LIMITS = { teams: 60, drivers: 400, entries: 100, text: 60 } as const;
export const DEFAULT_POINTS = '25,18,15,12,10,8,6,4,2,1';

const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
export const isColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const ASSET = /^(asset:[0-9a-f]{16,64}\.(png|jpg|jpeg|webp|svg)|team:[a-z0-9_-]{1,40}|driver:[^/\\:*?"<>|\u0000-\u001f]{1,60}|flag:[a-z]{2,3})$/;
export const isAssetRef = (v: unknown): v is AssetRef => typeof v === 'string' && ASSET.test(v);

export const emptyRecord = (): DriverRecord => ({ points: null, championships: null, wins: null, podiums: null, poles: null, starts: null });

/** 중계 표기: 대문자, 라틴 글자의 발음 기호 제거. 한글 등은 그대로 */
export function broadcastText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toUpperCase();
}

const clean = (v: unknown, max: number = ROSTER_LIMITS.text) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** 이름에서 id 만들기 (한글 이름처럼 글자가 안 남으면 접두사 + 번호) */
export function slugId(name: string, prefix: string, taken: ReadonlySet<string>): string {
  const base = broadcastText(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || prefix;
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

export function autoCode(lastName: string): string {
  const s = broadcastText(lastName).replace(/[^\p{L}\p{N}]/gu, '');
  return [...s].slice(0, 3).join('');
}

export function newTeam(p: Partial<Team> & { id: TeamId; name: string }): Team {
  return { longName: '', code: autoCode(p.name), color: '#888888', color2: '#FFFFFF', accent: '#FFFFFF', textColor: '#FFFFFF', logo: null, background: null, ...p };
}
export function newDriver(p: Partial<Driver> & { id: DriverId; lastName: string }): Driver {
  return { displayName: '', firstName: '', code: autoCode(p.lastName), number: null, nationality: '', teamId: null, role: 'regular', photo: null, helmet: null, signature: null, record: emptyRecord(), ...p };
}
export function newChampionship(id: string, name: string, now: string): Championship {
  return { format: 'minion-championship', schema: 1, id, name, series: '', season: '', rev: 1, createdAt: now, updatedAt: now, logo: null, points: DEFAULT_POINTS, teams: [], drivers: [] };
}

export const driverFullName = (d: Driver): string => d.displayName || [d.firstName, d.lastName].filter(Boolean).join(' ');

// ───────── 읽기·검증 ─────────

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function readNumber(v: unknown, lo: number, hi: number, int = true): number | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[+-]?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi && (!int || Number.isInteger(n)) ? n : undefined;
}

export const CAR_NUMBER = { min: 0, max: 999 } as const;

/** 팀 한 줄 읽기. where = 오류 목록에 쓸 위치 */
export function readTeam(raw: unknown, where: string, issues: RosterIssue[]): Team | null {
  const r = obj(raw);
  const name = clean(r.name);
  const id = clean(r.id);
  if (!name) { issues.push({ level: 'error', where, field: 'name', message: '팀 이름이 없습니다' }); return null; }
  if (!isId(id)) { issues.push({ level: 'error', where, field: 'id', message: id ? `팀 ID '${id}'에 쓸 수 없는 글자가 있습니다 (영문·숫자·-·_)` : '팀 ID가 없습니다' }); return null; }
  const color = (k: string, def: string) => {
    const v = clean(r[k]);
    if (!v) return def;
    const h = v.startsWith('#') ? v : `#${v}`;
    if (isColor(h)) return h.toUpperCase();
    issues.push({ level: 'error', where, field: k, message: `색 '${v}'은(는) #RRGGBB 형식이 아닙니다` });
    return def;
  };
  const t = newTeam({ id, name, longName: clean(r.longName), code: broadcastText(clean(r.code, 6)) || autoCode(name) });
  t.color = color('color', t.color); t.color2 = color('color2', t.color2); t.accent = color('accent', t.accent); t.textColor = color('textColor', t.textColor);
  t.logo = readAsset(r.logo, where, 'logo', issues); t.background = readAsset(r.background, where, 'background', issues);
  return t;
}

function readAsset(v: unknown, where: string, field: string, issues: RosterIssue[]): AssetRef | null {
  if (v === null || v === undefined || v === '') return null;
  if (isAssetRef(v)) return v;
  issues.push({ level: 'warn', where, field, message: `그림 '${clean(v)}'을(를) 찾지 못해 비워 둡니다` });
  return null;
}

export function readDriver(raw: unknown, where: string, issues: RosterIssue[]): Driver | null {
  const r = obj(raw);
  const id = clean(r.id);
  let first = clean(r.firstName), last = clean(r.lastName);
  const display = clean(r.displayName);
  if (!last && display) { const p = display.split(' '); last = p.pop()!; if (!first) first = p.join(' '); }
  if (!last) { issues.push({ level: 'error', where, field: 'lastName', message: '드라이버 이름이 없습니다' }); return null; }
  if (!isId(id)) { issues.push({ level: 'error', where, field: 'id', message: id ? `드라이버 ID '${id}'에 쓸 수 없는 글자가 있습니다 (영문·숫자·-·_)` : '드라이버 ID가 없습니다' }); return null; }
  const number = readNumber(r.number, CAR_NUMBER.min, CAR_NUMBER.max);
  if (number === undefined) issues.push({ level: 'error', where, field: 'number', message: `차량 번호 '${clean(r.number)}'은(는) ${CAR_NUMBER.min}~${CAR_NUMBER.max} 사이 정수가 아닙니다` });
  const nat = clean(r.nationality).toLowerCase();
  if (nat && !/^[a-z]{2}$/.test(nat)) issues.push({ level: 'warn', where, field: 'nationality', message: `국적 '${clean(r.nationality)}'은(는) 두 글자 국가 코드(kr, gb …)가 아니어서 비워 둡니다` });
  const rec = obj(r.record);
  const record = emptyRecord();
  for (const k of Object.keys(record) as (keyof DriverRecord)[]) {
    const v = readNumber(rec[k] ?? r[k], 0, 99_999, k !== 'points');
    if (v === undefined) issues.push({ level: 'warn', where, field: k, message: `기록 '${clean(rec[k] ?? r[k])}'을(를) 숫자로 읽지 못했습니다` });
    else record[k] = v;
  }
  const teamId = clean(r.teamId) || null;
  return newDriver({
    id, lastName: last, firstName: first, displayName: display, code: broadcastText(clean(r.code, 4)) || autoCode(last), number: number ?? null,
    nationality: /^[a-z]{2}$/.test(nat) ? nat : '', teamId, role: r.role === 'reserve' ? 'reserve' : 'regular',
    photo: readAsset(r.photo, where, 'photo', issues), helmet: readAsset(r.helmet, where, 'helmet', issues), signature: readAsset(r.signature, where, 'signature', issues), record,
  });
}

/** 팀·드라이버 묶음의 상호 검증: 중복 ID, 없는 팀, 같은 번호 */
export function checkRoster(teams: readonly Team[], drivers: readonly Driver[], where: (kind: 'team' | 'driver', i: number) => string = (k, i) => (k === 'team' ? teams[i]!.id : drivers[i]!.id)): RosterIssue[] {
  const issues: RosterIssue[] = [];
  const tid = new Set<string>(), did = new Set<string>();
  teams.forEach((t, i) => {
    if (tid.has(t.id)) issues.push({ level: 'error', where: where('team', i), field: 'id', message: `팀 ID '${t.id}'가 겹칩니다` });
    tid.add(t.id);
  });
  const numbers = new Map<number, string>();
  drivers.forEach((d, i) => {
    const w = where('driver', i);
    if (did.has(d.id)) issues.push({ level: 'error', where: w, field: 'id', message: `드라이버 ID '${d.id}'가 겹칩니다` });
    did.add(d.id);
    if (d.teamId && !tid.has(d.teamId)) issues.push({ level: 'error', where: w, field: 'teamId', message: `팀 '${d.teamId}'이(가) 로스터에 없습니다` });
    if (!d.teamId) issues.push({ level: 'warn', where: w, field: 'teamId', message: '소속 팀이 없습니다' });
    if (d.number !== null && d.role === 'regular') {
      const o = numbers.get(d.number);
      if (o) issues.push({ level: 'error', where: w, field: 'number', message: `차량 번호 ${d.number}이(가) ${o}와(과) 겹칩니다` });
      else numbers.set(d.number, driverFullName(d));
    }
    if (d.number === null) issues.push({ level: 'warn', where: w, field: 'number', message: '차량 번호가 없습니다' });
  });
  return issues;
}

const POINTS = /^\s*\d{1,3}(\.\d)?(\s*,\s*\d{1,3}(\.\d)?){0,59}\s*$/;

/** 챔피언십 파일 읽기. 오류가 하나라도 있으면 저장하지 않는다 (issues로 이유를 알려 준다) */
export function readChampionship(raw: unknown, now = ''): { championship: Championship | null; issues: RosterIssue[] } {
  const r = obj(raw);
  const issues: RosterIssue[] = [];
  const name = clean(r.name), id = clean(r.id);
  if (!name) issues.push({ level: 'error', where: 'championship', field: 'name', message: '챔피언십 이름이 없습니다' });
  if (!isId(id)) issues.push({ level: 'error', where: 'championship', field: 'id', message: '챔피언십 ID가 올바르지 않습니다' });
  if (typeof r.schema === 'number' && r.schema > 1) issues.push({ level: 'error', where: 'championship', message: `더 새로운 버전(schema ${r.schema})에서 만든 파일입니다. 앱을 업데이트해 주세요` });
  const teams: Team[] = [], drivers: Driver[] = [];
  const rt = Array.isArray(r.teams) ? r.teams : [], rd = Array.isArray(r.drivers) ? r.drivers : [];
  if (rt.length > ROSTER_LIMITS.teams) issues.push({ level: 'error', where: 'teams', message: `팀은 ${ROSTER_LIMITS.teams}개까지 넣을 수 있습니다` });
  if (rd.length > ROSTER_LIMITS.drivers) issues.push({ level: 'error', where: 'drivers', message: `드라이버는 ${ROSTER_LIMITS.drivers}명까지 넣을 수 있습니다` });
  rt.slice(0, ROSTER_LIMITS.teams).forEach((t, i) => { const v = readTeam(t, `팀 ${i + 1}`, issues); if (v) teams.push(v); });
  rd.slice(0, ROSTER_LIMITS.drivers).forEach((d, i) => { const v = readDriver(d, `드라이버 ${i + 1}`, issues); if (v) drivers.push(v); });
  issues.push(...checkRoster(teams, drivers));
  if (issues.some((i) => i.level === 'error')) return { championship: null, issues };
  const c = newChampionship(id, name, now);
  c.series = clean(r.series); c.season = clean(r.season, 20);
  c.rev = readNumber(r.rev, 1, 1e9) || 1;
  c.createdAt = clean(r.createdAt) || now; c.updatedAt = clean(r.updatedAt) || now;
  c.logo = readAsset(r.logo, 'championship', 'logo', issues);
  c.points = typeof r.points === 'string' && POINTS.test(r.points) ? r.points.replace(/\s+/g, '') : DEFAULT_POINTS;
  c.teams = teams; c.drivers = drivers;
  return { championship: c, issues };
}

// ───────── 참가 차량 ─────────

export function newEntryId(taken: ReadonlySet<string>): EntryId {
  for (let i = 1; ; i++) if (!taken.has(`e${i}`)) return `e${i}`;
}

/** 챔피언십 → 참가 차량 목록. 정규 드라이버부터, count가 있으면 그만큼만 */
export function entriesFrom(c: Pick<Championship, 'teams' | 'drivers'>, count: number | null = null): Entry[] {
  const teamOrder = new Map(c.teams.map((t, i) => [t.id, i]));
  const list = c.drivers.filter((d) => d.role === 'regular').map((d, i) => ({ d, i }))
    .sort((a, b) => (teamOrder.get(a.d.teamId ?? '') ?? 1e6) - (teamOrder.get(b.d.teamId ?? '') ?? 1e6) || a.i - b.i);
  const out: Entry[] = [];
  const ids = new Set<string>();
  for (const { d } of count === null ? list : list.slice(0, count)) {
    const id = newEntryId(ids);
    ids.add(id);
    out.push({ id, driverId: d.id, teamId: d.teamId, number: null, role: 'regular' });
  }
  return out;
}

export function snapshotRoster(c: Championship, entries: Entry[], now: string): RosterSnapshot {
  return structuredClone({ championshipId: c.id, championshipName: c.name, series: c.series, season: c.season, rev: c.rev, takenAt: now, points: c.points, teams: c.teams, drivers: c.drivers, entries });
}

export const emptyRoster = (): RosterSnapshot => ({ championshipId: null, championshipName: '', series: '', season: '', rev: 0, takenAt: '', points: DEFAULT_POINTS, teams: [], drivers: [], entries: [] });

export function readRoster(raw: unknown, issues: RosterIssue[]): RosterSnapshot {
  const r = obj(raw);
  const out = emptyRoster();
  out.championshipId = isId(r.championshipId) ? r.championshipId : null;
  out.championshipName = clean(r.championshipName); out.series = clean(r.series); out.season = clean(r.season, 20);
  out.rev = readNumber(r.rev, 0, 1e9) || 0; out.takenAt = clean(r.takenAt);
  out.points = typeof r.points === 'string' && POINTS.test(r.points) ? r.points.replace(/\s+/g, '') : DEFAULT_POINTS;
  for (const [i, t] of (Array.isArray(r.teams) ? r.teams : []).entries()) { const v = readTeam(t, `팀 ${i + 1}`, issues); if (v && !out.teams.some((x) => x.id === v.id)) out.teams.push(v); }
  for (const [i, d] of (Array.isArray(r.drivers) ? r.drivers : []).entries()) { const v = readDriver(d, `드라이버 ${i + 1}`, issues); if (v && !out.drivers.some((x) => x.id === v.id)) out.drivers.push(v); }
  for (const [i, e0] of (Array.isArray(r.entries) ? r.entries : []).entries()) {
    const e = obj(e0), where = `참가 차량 ${i + 1}`;
    if (!isId(e.id) || out.entries.some((x) => x.id === e.id)) { issues.push({ level: 'error', where, field: 'id', message: '참가 ID가 없거나 겹칩니다' }); continue; }
    if (!out.drivers.some((d) => d.id === e.driverId)) { issues.push({ level: 'error', where, field: 'driverId', message: `드라이버 '${clean(e.driverId)}'이(가) 로스터에 없습니다` }); continue; }
    const teamId = isId(e.teamId) && out.teams.some((t) => t.id === e.teamId) ? e.teamId : null;
    out.entries.push({ id: e.id, driverId: e.driverId as string, teamId, number: readNumber(e.number, CAR_NUMBER.min, CAR_NUMBER.max) ?? null, role: e.role === 'reserve' || e.role === 'guest' ? e.role : 'regular' });
  }
  return out;
}

/** 경기에 나온 차 한 대의 표시 정보 (드라이버 + 팀 + 차) */
export interface Participant {
  entryId: EntryId;
  driverId: DriverId;
  teamId: TeamId | null;
  number: number | null;
  fullName: string;
  firstName: string;
  lastName: string;
  code: string;
  nationality: string;
  photo: AssetRef | null;
  helmet: AssetRef | null;
  signature: AssetRef | null;
  record: DriverRecord;
}

export function participantsOf(r: Pick<RosterSnapshot, 'drivers' | 'entries'>): Participant[] {
  const byId = new Map(r.drivers.map((d) => [d.id, d]));
  const out: Participant[] = [];
  for (const e of r.entries) {
    const d = byId.get(e.driverId);
    if (!d) continue;
    out.push({ entryId: e.id, driverId: d.id, teamId: e.teamId, number: e.number ?? d.number, fullName: driverFullName(d), firstName: d.firstName, lastName: d.lastName, code: d.code || autoCode(d.lastName), nationality: d.nationality, photo: d.photo, helmet: d.helmet, signature: d.signature, record: d.record });
  }
  return out;
}
