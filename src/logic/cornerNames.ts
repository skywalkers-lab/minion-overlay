/**
 * 코너 이름 데이터 계층 (2026-12-18). 방향 데이터(cornerDirections.ts)와 trackKey로 묶인다.
 *
 * - 원본: data/f1_25_corner_names.json → 생성 파일 cornerNameData.ts (scripts/gen-corner-directions.ts 가 함께 만든다)
 * - 한 이름이 여러 코너를 덮을 수 있고(존스 시케인 = T1·T2), 이름끼리 겹칠 수 있다(모나코 수영장 구간 T13–16 ⊃ 루이 시롱 T13–14).
 *   코너 하나에는 자동 표시 이름 중 가장 좁은 것을, 같으면 고유·전통 이름 > 애칭 > 구간 이름 순으로 고른다.
 * - 종류(kind): name 고유 이름, traditional 전통 이름, section 구간 이름, nickname 애칭, descriptor 설명,
 *   historical 옛 레이아웃 이름, landmark 근처 지형지물. descriptor·historical·landmark는 자동으로 보이지 않는다 (displayByDefault false).
 *   별칭(aliases)은 편집기에서 고를 수 있게 보여 주기만 한다.
 * - 이름이 없는 코너는 이름을 만들지 않는다 (그래픽은 TURN N).
 * - 사용자가 코너에 이름을 적거나 숨기면 그것이 먼저다 (resolveCornerName).
 */
import type { CornerDef } from './circuits.ts';
import type { CornerDirectionSet, DirectionIssue } from './cornerDirections.ts';

export type CornerNameKind = 'name' | 'traditional' | 'section' | 'nickname' | 'descriptor' | 'historical' | 'landmark';
export const CORNER_NAME_KINDS: CornerNameKind[] = ['name', 'traditional', 'section', 'nickname', 'descriptor', 'historical', 'landmark'];
/** 편집기 표기 */
export const CORNER_NAME_KIND_LABEL: Record<CornerNameKind, string> = {
  name: '고유 이름', traditional: '전통 이름', section: '구간 이름', nickname: '애칭', descriptor: '설명 (이름 아님)', historical: '옛 이름', landmark: '지형지물',
};
/** 자동으로 보이면 안 되는 종류 */
const HIDDEN_KINDS = new Set<CornerNameKind>(['descriptor', 'historical', 'landmark']);
/** 같은 폭이면 이 순서로 고른다 */
const KIND_RANK: Record<CornerNameKind, number> = { name: 0, traditional: 1, nickname: 2, section: 3, descriptor: 4, historical: 5, landmark: 6 };

export interface CornerNameGroup {
  /** 이 이름이 덮는 코너 번호 (주행 순서) */
  turns: string[];
  name: string;
  nameKo: string;
  kind: CornerNameKind;
  aliases: string[];
  /** 그래픽에 자동으로 보여도 되는지 */
  display: boolean;
  note: string | null;
}

export interface CornerNameSet {
  /** 방향 데이터와 같은 키 */
  key: string;
  trackId: number | null;
  name: string;
  nameKo: string;
  layout: 'forward' | 'reverse';
  cornerCount: number;
  verification: string;
  /** 역방향이면 정방향 키 */
  derivedFrom: string | null;
  groups: CornerNameGroup[];
  sources: string[];
  note: string | null;
}

export interface CornerNameMeta { schemaVersion: string; asOf: string; notes: string[]; kindDefinitions: Record<string, string> }

/** 원본 JSON → 이름 묶음. 방향 데이터와 맞춰 검사하고, 오류가 있으면 던진다 */
export function parseNameJson(raw: unknown, dirs: CornerDirectionSet[]): { meta: CornerNameMeta; sets: CornerNameSet[] } {
  const r = raw as Record<string, any>;
  if (!r || typeof r !== 'object' || !Array.isArray(r.tracks)) throw new Error('tracks 배열이 없음');
  const sets: CornerNameSet[] = r.tracks.map((t: Record<string, any>, i: number) => ({
    key: typeof t.trackKey === 'string' ? t.trackKey : `#${i}`,
    trackId: Number.isInteger(t.trackId) ? t.trackId : null,
    name: String(t.name ?? t.trackKey), nameKo: String(t.nameKo ?? t.name ?? t.trackKey),
    layout: t.layout === 'reverse' ? 'reverse' : 'forward',
    cornerCount: Number(t.cornerCount),
    verification: String(t.verification ?? ''),
    derivedFrom: typeof t.derivedFrom === 'string' ? t.derivedFrom : null,
    groups: (Array.isArray(t.cornerNames) ? t.cornerNames : []).map((g: Record<string, any>) => ({
      turns: Array.isArray(g.turns) ? g.turns.map((n: unknown) => String(n)) : [],
      name: String(g.name ?? ''), nameKo: String(g.nameKo ?? g.name ?? ''),
      kind: g.kind as CornerNameKind,
      aliases: Array.isArray(g.aliases) ? g.aliases.map(String) : [],
      display: g.displayByDefault === true,
      note: typeof g.note === 'string' ? g.note : null,
    })),
    sources: Array.isArray(t.sources) ? t.sources.map(String) : [],
    note: typeof t.note === 'string' ? t.note : null,
  }));
  const errors = validateNameSets(sets, dirs).filter((x) => x.level === 'error');
  if (errors.length) throw new Error(errors.map((x) => `${x.key ?? ''} ${x.message}`).join('\n'));
  return {
    meta: { schemaVersion: String(r.schemaVersion ?? ''), asOf: String(r.asOf ?? ''), notes: Array.isArray(r.notes) ? r.notes.map(String) : [], kindDefinitions: typeof r.kindDefinitions === 'object' && r.kindDefinitions ? r.kindDefinitions : {} },
    sets,
  };
}

/**
 * 이름 묶음 검사 (모든 서킷): 방향 데이터에 같은 키가 있고 트랙 ID·코너 수가 같음, 번호가 1..N 안, 종류가 정해진 것,
 * 자동 표시 금지 종류(설명·옛 이름·지형지물)가 자동 표시로 되어 있지 않음, 역방향은 정방향 이름을 N + 1 − T 번호로 옮긴 것과 같음.
 */
export function validateNameSets(sets: CornerNameSet[], dirs: CornerDirectionSet[]): DirectionIssue[] {
  const out: DirectionIssue[] = [];
  const seen = new Set<string>();
  for (const s of sets) {
    const e = (message: string) => out.push({ level: 'error', key: s.key, message });
    if (seen.has(s.key)) e('키 중복');
    seen.add(s.key);
    const d = dirs.find((x) => x.key === s.key);
    if (!d) { e('방향 데이터에 같은 trackKey가 없음'); continue; }
    if (d.trackId !== s.trackId) e(`트랙 ID ${s.trackId} ≠ 방향 데이터 ${d.trackId}`);
    if (s.cornerCount !== d.turns.length) e(`cornerCount ${s.cornerCount} ≠ 방향 데이터 ${d.turns.length}`);
    if (s.layout !== d.layout) e(`레이아웃 ${s.layout} ≠ 방향 데이터 ${d.layout}`);
    const valid = new Set([...d.turns.map(([n]) => n), ...d.supplemental.map(([n]) => n)]);
    for (const g of s.groups) {
      if (!g.name.trim()) e('이름이 빔');
      if (!CORNER_NAME_KINDS.includes(g.kind)) e(`'${g.name}' 종류 '${g.kind}'`);
      if (!g.turns.length) e(`'${g.name}' 코너 번호가 없음`);
      for (const n of g.turns) if (!valid.has(n)) e(`'${g.name}' T${n}가 방향 데이터에 없음`);
      if (g.display && HIDDEN_KINDS.has(g.kind)) e(`'${g.name}' ${g.kind}는 자동 표시하면 안 됨`);
    }
    if (s.layout === 'reverse') {
      const fwd = sets.find((x) => x.key === s.derivedFrom);
      if (!fwd) { e(`정방향 이름 데이터(${s.derivedFrom})가 없음`); continue; }
      const N = s.cornerCount;
      const flip = (g: CornerNameGroup) => g.turns.map((n) => String(N + 1 - Number(n))).sort((a, b) => Number(a) - Number(b)).join(',');
      for (const g of s.groups) {
        const f = fwd.groups.find((x) => x.name === g.name);
        if (!f) e(`'${g.name}'이 정방향(${fwd.key})에 없음`);
        else if (flip(f) !== [...g.turns].sort((a, b) => Number(a) - Number(b)).join(',')) e(`'${g.name}' 번호가 정방향 N + 1 − T와 다름`);
      }
      out.push({ level: 'warn', key: s.key, message: '역방향 이름 번호는 정방향에서 만든 값 (게임 확인 필요)' });
    }
  }
  return out;
}

const norm = (n: string) => n.trim().toUpperCase();

/** 코너 번호를 덮는 이름 전부 (편집기 후보: 숨김 종류 포함). 좁은 것, 종류 순 */
export function nameCandidates(set: CornerNameSet | null, number: string): CornerNameGroup[] {
  if (!set) return [];
  const n = norm(number);
  // 보조 번호(12A)는 주 번호(12)의 이름을 이어받는다
  const base = n.replace(/[A-Z]$/, '');
  return set.groups
    .filter((g) => g.turns.includes(n) || (base !== n && g.turns.includes(base)))
    .sort((a, b) => a.turns.length - b.turns.length || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
}

/** 그래픽에 자동으로 보일 이름 (없으면 null = TURN N) */
export function pickCornerName(set: CornerNameSet | null, number: string): CornerNameGroup | null {
  return nameCandidates(set, number).find((g) => g.display) ?? null;
}

export interface ResolvedCornerName {
  en: string;
  ko: string;
  source: 'user' | 'data';
  kind: CornerNameKind | null;
  /** 데이터 이름이 덮는 코너 번호 (사용자 이름이면 이 코너만) */
  turns: string[];
}

/** 코너 하나의 표시 이름: 사용자가 숨김 > 사용자 이름 > 데이터 자동 표시 이름 > null(TURN N) */
export function resolveCornerName(c: Pick<CornerDef, 'number' | 'name' | 'nameKo' | 'hideName'>, set: CornerNameSet | null): ResolvedCornerName | null {
  if (c.hideName) return null;
  const en = c.name?.trim() ?? '', ko = c.nameKo?.trim() ?? '';
  if (en || ko) return { en: en || ko, ko: ko || en, source: 'user', kind: null, turns: [c.number] };
  const g = pickCornerName(set, c.number);
  return g ? { en: g.name, ko: g.nameKo, source: 'data', kind: g.kind, turns: g.turns } : null;
}

/** 그래픽 문구: 이름이 있으면 그 이름(언어), 없으면 'TURN N' */
export function cornerTitle(c: Pick<CornerDef, 'number' | 'name' | 'nameKo' | 'hideName'>, set: CornerNameSet | null, lang: 'en' | 'ko'): string {
  const r = resolveCornerName(c, set);
  return r ? (lang === 'ko' ? r.ko : r.en) : `TURN ${c.number}`;
}
