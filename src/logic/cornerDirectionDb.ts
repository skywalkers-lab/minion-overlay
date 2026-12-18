/**
 * 코너 방향 데이터 찾기: 트랙 ID → 데이터 묶음, 서킷별 사용자 지정 매핑.
 * 데이터 자체는 cornerDirectionData.ts (생성 파일), 규칙은 cornerDirections.ts.
 */
import { CORNER_DIRECTION_SETS } from './cornerDirectionData.ts';
import type { CornerDirectionSet } from './cornerDirections.ts';
import { CORNER_NAME_SETS } from './cornerNameData.ts';
import type { CornerNameSet } from './cornerNames.ts';

const BY_KEY = new Map(CORNER_DIRECTION_SETS.map((s) => [s.key, s]));
const BY_ID = new Map(CORNER_DIRECTION_SETS.filter((s) => s.trackId !== null).map((s) => [s.trackId!, s]));

export function directionSetByKey(key: string): CornerDirectionSet | null { return BY_KEY.get(key) ?? null; }

/** UDP m_trackId의 기본 데이터 (없으면 null: 세팡 모드처럼 ID가 확인되지 않은 서킷은 기본이 없다) */
export function defaultDirectionSet(trackId: number): CornerDirectionSet | null { return BY_ID.get(trackId) ?? null; }

/**
 * 서킷에 쓸 데이터. pick = 사용자 지정 매핑 (CircuitUser.directionSet):
 * undefined = 트랙 ID 기준 기본, null = 쓰지 않음, 키 = 그 데이터 (모르는 키면 기본)
 */
export function resolveDirectionSet(trackId: number, pick: string | null | undefined): CornerDirectionSet | null {
  if (pick === null) return null;
  if (pick !== undefined) return BY_KEY.get(pick) ?? defaultDirectionSet(trackId);
  return defaultDirectionSet(trackId);
}

export function isDirectionKey(v: unknown): v is string { return typeof v === 'string' && BY_KEY.has(v); }

/** 편집기 선택 목록 */
export function directionSetList(): { key: string; trackId: number | null; name: string; nameKo: string; layout: string; verification: string; count: number; note: string | null; turns: [string, string][]; supplemental: [string, string][];
  names: { turns: string[]; name: string; nameKo: string; kind: string; aliases: string[]; display: boolean; note: string | null }[]; namesNote: string | null; namesVerification: string | null }[] {
  return CORNER_DIRECTION_SETS.map((s) => {
    const n = NAMES_BY_KEY.get(s.key);
    return { key: s.key, trackId: s.trackId, name: s.name, nameKo: s.nameKo, layout: s.layout, verification: s.verification, count: s.turns.length, note: s.note, turns: s.turns, supplemental: s.supplemental,
      names: n?.groups ?? [], namesNote: n?.note ?? null, namesVerification: n?.verification ?? null };
  });
}

const NAMES_BY_KEY = new Map(CORNER_NAME_SETS.map((s) => [s.key, s]));
/** 방향 데이터 키(= trackKey)의 이름 데이터. 같은 매핑으로 고른다 (역방향·세팡 모드도 같은 키) */
export function nameSetByKey(key: string | null | undefined): CornerNameSet | null { return key ? NAMES_BY_KEY.get(key) ?? null : null; }
