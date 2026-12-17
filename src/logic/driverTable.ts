/**
 * 드라이버 이름·번호·약자 표 (리그·온라인용).
 * 게임이 주는 이름은 온라인에서 게이머태그('xX_Max_Xx')거나 '플레이어'라 중계 그래픽에 그대로 쓰기 어렵다.
 * 사용자가 표(설정 > 에셋 > 드라이버 이름 표, 또는 CSV 가져오기)로 '게임 이름 → 중계 이름·약자·번호'를 정한다.
 * 상태에 넣을 때(Participants 패킷) 이름·번호를 바꿔 끼우므로 순위표·카드·사진(drivers/<성>.png)이 모두 같은 이름을 쓴다.
 * match: 게임 이름 (대소문자·공백 무시). '#33'처럼 쓰면 게임 차량 번호로 맞춘다.
 */
import type { ParticipantData } from '../parser/types.ts';

export interface DriverEntry {
  match: string;
  /** 중계 이름 'Max VERSTAPPEN' (성 = 마지막 단어). 비우면 게임 이름 그대로 */
  name: string;
  /** 3글자 약자. 비우면 성 앞 세 글자 */
  code: string;
  /** 표시 차량 번호. null이면 게임 번호 */
  number: number | null;
}

export const MAX_DRIVERS = 60;

const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

let byName = new Map<string, DriverEntry>();
let byNumber = new Map<number, DriverEntry>();
let codes = new Map<string, string>();

export function sanitizeDrivers(raw: unknown): DriverEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: DriverEntry[] = [];
  for (const r of raw.slice(0, MAX_DRIVERS)) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    const match = typeof o.match === 'string' ? o.match.trim().slice(0, 48) : '';
    if (!match) continue;
    const name = typeof o.name === 'string' ? o.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    const code = typeof o.code === 'string' ? o.code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) : '';
    const n = Number(o.number);
    const number = o.number !== null && o.number !== '' && Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
    out.push({ match, name, code, number });
  }
  return out;
}

export function setDriverTable(entries: DriverEntry[]): void {
  byName = new Map(); byNumber = new Map(); codes = new Map();
  for (const e of entries) {
    const m = e.match.match(/^#(\d{1,2})$/);
    if (m) byNumber.set(Number(m[1]), e); else byName.set(key(e.match), e);
    if (e.code) codes.set(key(e.name || e.match), e.code);
  }
}

/** 게임 참가자 → 표를 적용한 참가자 (원래 이름은 rawName) */
export function mapParticipant(p: ParticipantData): ParticipantData & { rawName?: string } {
  const e = byName.get(key(p.name)) ?? byNumber.get(p.raceNumber);
  if (!e) return p;
  return { ...p, rawName: p.name, name: e.name || p.name, raceNumber: e.number ?? p.raceNumber };
}

/** 표에서 정한 약자 (driverCode가 먼저 본다) */
export function codeFor(name: string): string | null {
  return codes.get(key(name)) ?? null;
}

/**
 * CSV → 표. 첫 줄이 머리글이면 이름으로 열을 찾고(match/gamertag/game/게임, name/full/이름, code/abbr/약자, number/no/번호),
 * 없으면 'match,name,code,number' 순서. 쉼표·세미콜론·탭 구분, 따옴표 지원.
 */
export function parseDriverCsv(text: string): { entries: DriverEntry[]; errors: string[] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const errors: string[] = [];
  if (!lines.length) return { entries: [], errors: ['빈 파일'] };
  const sep = [',', ';', '\t'].map((s) => [s, lines[0]!.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const cells = (l: string) => {
    const out: string[] = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i]!;
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim()); return out;
  };
  const head = cells(lines[0]!).map((h) => h.toLowerCase());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  let col = { match: find(/^(match|gamertag|game|게임|원래)/), name: find(/^(name|full|display|이름|표시)/), code: find(/^(code|abbr|tla|약자)/), number: find(/^(number|no\b|num|번호|#)/) };
  let rows = lines.slice(1);
  if (col.match < 0) { col = { match: 0, name: 1, code: 2, number: 3 }; rows = lines; }
  const raw = rows.map((l, i) => {
    const c = cells(l);
    const get = (k: number) => (k >= 0 ? c[k] ?? '' : '');
    if (!get(col.match)) errors.push(`${i + 2}줄: 게임 이름이 비어 있음`);
    return { match: get(col.match), name: get(col.name), code: get(col.code), number: get(col.number) === '' ? null : get(col.number) };
  });
  const entries = sanitizeDrivers(raw);
  if (raw.length > MAX_DRIVERS) errors.push(`최대 ${MAX_DRIVERS}명까지만 넣었음`);
  return { entries, errors };
}
