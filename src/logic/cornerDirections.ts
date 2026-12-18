/**
 * 코너 방향 데이터 계층 (2026-12-18). 트랙별 공식 코너 번호와 방향(L/R)을 그래픽과 따로 둔다.
 *
 * - 원본: data/f1_25_corner_directions.json → 생성 파일 cornerDirectionData.ts (scripts/gen-corner-directions.ts)
 * - 찾기: UDP Session 패킷의 m_trackId → 데이터 묶음 (cornerDirectionDb.ts). 역방향 레이아웃(39·40·41)은 ID도 데이터도 따로.
 *   트랙 ID가 확인되지 않은 서킷(세팡 모드 등)이나 번호가 다를 수 있는 서킷(마드링)은 서킷별 사용자 지정 매핑(user.directionSet)으로 고른다.
 * - 적용: 사용자 코너 목록이 없을 때의 기본 코너(공식 지도 기본값, 없으면 곡률 자동 후보)에 번호·방향을 입힌다.
 *   사용자 목록이 있으면 그것이 먼저다 (사용자가 고친 번호·방향은 이 데이터가 건드리지 않는다).
 * 트랙맵·헤일로·코너 표시기·황색기 위치 이름은 모두 CircuitRegistry.corners() 하나를 읽으므로 같은 번호·방향을 본다.
 *
 * 이 파일은 데이터를 import 하지 않는다 (생성 스크립트가 데이터 없이도 쓸 수 있게). 데이터 묶음은 cornerDirectionDb.ts.
 */
import type { CornerDef, CornerDir } from './circuits.ts';

export type TurnDir = 'L' | 'R';

export interface CornerDirectionSet {
  /** 안정 식별자 (melbourne, silverstone-reverse, sepang …). 사용자 매핑이 이 값을 저장한다 */
  key: string;
  /** F1 25 UDP m_trackId. 확인되지 않았으면 null (사용자 매핑으로만 쓴다) */
  trackId: number | null;
  name: string;
  nameKo: string;
  layout: 'forward' | 'reverse';
  /** 데이터 확인 수준 (원본 그대로: real_and_game_geometry, derived_reverse_numbering_unconfirmed …) */
  verification: string;
  /** 역방향 레이아웃이면 정방향 트랙 ID */
  reverseOf: number | null;
  /** 주 번호 코너 (1..N 순서) */
  turns: [string, TurnDir][];
  /** 보조 번호 (1A, 12A 등). 개수에 넣지 않는다 */
  supplemental: [string, TurnDir][];
  note: string | null;
}

export interface CornerDirectionMeta {
  schemaVersion: string;
  definition: Record<string, string>;
  notes: string[];
  sources: { name: string; url: string }[];
}

export interface DirectionIssue { level: 'error' | 'warn'; key?: string; message: string }

const isTurn = (v: unknown): v is TurnDir => v === 'L' || v === 'R';

/** 원본 JSON → 데이터 묶음. 모양이 틀린 항목은 오류로 던진다 (생성 스크립트·테스트용) */
export function parseDirectionJson(raw: unknown): { meta: CornerDirectionMeta; sets: CornerDirectionSet[] } {
  const r = raw as Record<string, any>;
  if (!r || typeof r !== 'object' || !Array.isArray(r.tracks)) throw new Error('tracks 배열이 없음');
  const entries = (o: unknown, what: string): [string, TurnDir][] => {
    if (o === undefined || o === null) return [];
    if (typeof o !== 'object') throw new Error(`${what}: 객체가 아님`);
    return Object.entries(o as Record<string, unknown>).map(([k, v]) => {
      if (!isTurn(v)) throw new Error(`${what} ${k}: 방향 '${String(v)}' (L/R 아님)`);
      return [k, v];
    });
  };
  const sets: CornerDirectionSet[] = r.tracks.map((t: Record<string, any>, i: number) => {
    const key = typeof t.trackKey === 'string' ? t.trackKey : `#${i}`;
    // 주 번호는 숫자 순서로 (JSON 객체 키 순서에 기대지 않는다)
    const turns = entries(t.turns, `${key} turns`).sort((a, b) => Number(a[0]) - Number(b[0]));
    return {
      key, trackId: Number.isInteger(t.trackId) ? t.trackId : null,
      name: String(t.name ?? key), nameKo: String(t.nameKo ?? t.name ?? key),
      layout: t.layout === 'reverse' ? 'reverse' : 'forward',
      verification: String(t.verification ?? ''),
      reverseOf: Number.isInteger(t.reverseOfTrackId) ? t.reverseOfTrackId : null,
      turns, supplemental: entries(t.supplementalTurns, `${key} supplementalTurns`),
      note: typeof t.note === 'string' ? t.note : null,
      // 원본의 개수 필드는 검사에만 쓴다
      ...({ _counts: { corner: t.cornerCount, left: t.leftCount, right: t.rightCount } } as object),
    } as CornerDirectionSet;
  });
  const meta: CornerDirectionMeta = {
    schemaVersion: String(r.schemaVersion ?? ''),
    definition: typeof r.definition === 'object' && r.definition ? r.definition : {},
    notes: Array.isArray(r.notes) ? r.notes.map(String) : [],
    sources: Array.isArray(r.sources) ? r.sources.map((s: any) => ({ name: String(s.name), url: String(s.url) })) : [],
  };
  // 검사가 끝나면 개수 필드는 버린다 (생성 파일에 넣지 않음)
  const issues = validateDirectionSets(sets);
  for (const s of sets) delete (s as unknown as Record<string, unknown>)._counts;
  const errors = issues.filter((i) => i.level === 'error');
  if (errors.length) throw new Error(errors.map((i) => `${i.key ?? ''} ${i.message}`).join('\n'));
  return { meta, sets };
}

/**
 * 데이터 묶음 검사 (모든 서킷):
 * 주 번호가 1..N 빈칸 없이, 방향은 L/R만, 키·트랙 ID 중복 없음, 보조 번호는 '<주 번호><글자>' 모양,
 * 원본의 개수(cornerCount·leftCount·rightCount)와 같음, 역방향 레이아웃은 정방향을 뒤집고 좌우를 바꾼 것과 같음.
 */
export function validateDirectionSets(sets: CornerDirectionSet[]): DirectionIssue[] {
  const out: DirectionIssue[] = [];
  const keys = new Set<string>(), ids = new Map<number, string>();
  for (const s of sets) {
    const e = (message: string) => out.push({ level: 'error', key: s.key, message });
    if (!/^[a-z0-9-]{2,40}$/.test(s.key)) e(`키 '${s.key}' 형식`);
    if (keys.has(s.key)) e('키 중복');
    keys.add(s.key);
    if (s.trackId !== null) {
      if (s.trackId < 0 || s.trackId > 127) e(`트랙 ID ${s.trackId} 범위 밖`);
      const other = ids.get(s.trackId);
      if (other) e(`트랙 ID ${s.trackId}가 ${other}와 겹침`);
      ids.set(s.trackId, s.key);
    }
    if (s.turns.length < 3) e(`코너가 ${s.turns.length}개뿐`);
    s.turns.forEach(([n, d], i) => {
      if (n !== String(i + 1)) e(`주 번호가 1부터 빈칸 없이 이어지지 않음 (${i + 1}번째가 '${n}')`);
      if (!isTurn(d)) e(`T${n} 방향 '${d}'`);
    });
    const primary = new Set(s.turns.map(([n]) => n));
    for (const [n, d] of s.supplemental) {
      const m = /^(\d+)[A-Z]$/.exec(n);
      if (!m || !primary.has(m[1]!)) e(`보조 번호 '${n}'가 주 번호 뒤 글자 모양이 아님`);
      if (!isTurn(d)) e(`T${n} 방향 '${d}'`);
    }
    const c = (s as unknown as { _counts?: { corner?: number; left?: number; right?: number } })._counts;
    if (c) {
      const left = s.turns.filter(([, d]) => d === 'L').length, right = s.turns.length - left;
      if (c.corner !== undefined && c.corner !== s.turns.length) e(`cornerCount ${c.corner} ≠ 주 번호 ${s.turns.length}개`);
      if (c.left !== undefined && c.left !== left) e(`leftCount ${c.left} ≠ 왼쪽 ${left}개`);
      if (c.right !== undefined && c.right !== right) e(`rightCount ${c.right} ≠ 오른쪽 ${right}개`);
    }
    if (s.layout === 'reverse') {
      const fwd = sets.find((x) => x.trackId === s.reverseOf && x.layout === 'forward');
      if (!fwd) e(`정방향 트랙(${s.reverseOf})이 데이터에 없음`);
      else {
        const want = [...fwd.turns].reverse().map(([, d]) => (d === 'L' ? 'R' : 'L'));
        const have = s.turns.map(([, d]) => d);
        if (want.length !== have.length || want.some((d, i) => d !== have[i])) e(`정방향(${fwd.key})을 뒤집고 좌우를 바꾼 것과 다름`);
      }
      out.push({ level: 'warn', key: s.key, message: '역방향 번호는 정방향에서 만든 값 (게임 표기 확인 필요)' });
    }
    if (s.trackId === null) out.push({ level: 'warn', key: s.key, message: '트랙 ID 미확인: 서킷 편집기에서 직접 연결해야 쓰인다' });
  }
  return out;
}

/** 코너 번호의 데이터 방향 (주 번호, 보조 번호 순). 없으면 null */
export function turnDirOf(set: CornerDirectionSet, number: string): TurnDir | null {
  const n = number.trim().toUpperCase();
  return set.turns.find(([k]) => k === n)?.[1] ?? set.supplemental.find(([k]) => k === n)?.[1] ?? null;
}

export const cornerDirOf = (d: TurnDir): CornerDir => (d === 'L' ? 'LEFT' : 'RIGHT');

/** 주행 순서 번호 목록: 주 번호, 보조 번호는 그 주 번호 바로 뒤 (1, 1A, 2 …) */
export function orderedNumbers(set: CornerDirectionSet, withSupplemental: boolean): [string, TurnDir][] {
  if (!withSupplemental || !set.supplemental.length) return set.turns;
  const out: [string, TurnDir][] = [];
  for (const t of set.turns) {
    out.push(t);
    for (const s of set.supplemental) if (s[0].replace(/[A-Z]$/, '') === t[0]) out.push(s);
  }
  return out;
}

export interface AppliedDirections {
  corners: CornerDef[];
  /**
   * number = 번호가 같은 코너에 방향을 입힘 (공식 지도 기본값),
   * order = 자동 후보 개수가 데이터와 같아 주행 순서대로 번호·방향을 입힘,
   * mismatch = 자동 후보 개수가 달라 그대로 둠, none = 데이터 없음
   */
  mode: 'number' | 'order' | 'mismatch' | 'none';
  /** 데이터와 방향이 달라 바뀐 코너 번호 */
  changed: string[];
  /** 데이터에 없는 번호 (number 모드) */
  unknown: string[];
  /** mismatch일 때 자동 후보 개수와 데이터 개수 */
  count?: { have: number; want: number };
}

/**
 * 기본 코너(사용자 목록이 아닌 것)에 데이터 번호·방향을 입힌다. 원본 배열은 바꾸지 않는다.
 * - 공식 지도 기본값(source 'preset'): 번호가 같은 코너의 방향만 데이터 값으로. 위치는 지도 값 그대로
 * - 곡률 자동 후보(source 'auto'): 번호가 추정이라, 직선이 아닌 후보 개수가 데이터 주 번호(또는 주+보조) 개수와 같을 때만
 *   주행 순서대로 번호·방향을 입힌다. 다르면 그대로 (틀린 번호를 붙이지 않는다)
 * autoDir(곡률·지도에서 잰 방향)은 참고용으로 남긴다.
 */
export function applyDirectionSet(base: CornerDef[], set: CornerDirectionSet | null): AppliedDirections {
  if (!set || !base.length) return { corners: base, mode: 'none', changed: [], unknown: [] };
  const changed: string[] = [], unknown: string[] = [];
  if (base.some((c) => c.source !== 'auto')) {
    const corners = base.map((c) => {
      if (c.dir === 'STRAIGHT') return c;
      const d = turnDirOf(set, c.number);
      if (!d) { unknown.push(c.number); return c; }
      const dir = cornerDirOf(d);
      if (dir === c.dir) return c;
      changed.push(c.number);
      return { ...c, dir };
    });
    return { corners, mode: 'number', changed, unknown };
  }
  const turning = base.filter((c) => c.dir !== 'STRAIGHT').sort((a, b) => a.apex - b.apex);
  const list = [orderedNumbers(set, false), orderedNumbers(set, true)].find((l) => l.length === turning.length);
  if (!list) return { corners: base, mode: 'mismatch', changed, unknown, count: { have: turning.length, want: set.turns.length } };
  const map = new Map<CornerDef, [string, TurnDir]>(turning.map((c, i) => [c, list[i]!]));
  const corners = base.map((c) => {
    const t = map.get(c);
    if (!t) return c;
    const dir = cornerDirOf(t[1]);
    if (dir !== c.dir) changed.push(t[0]);
    return { ...c, number: t[0], dir };
  });
  return { corners, mode: 'order', changed, unknown };
}
