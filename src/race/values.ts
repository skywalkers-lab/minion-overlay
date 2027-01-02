/**
 * 공통 Race State의 값과 출처.
 *
 * 규칙: 값이 0인 것과 값이 없는 것은 다르다. 없는 값은 v = null, s = 'unavailable' 이고 화면에는 빈칸으로 둔다.
 * 추정한 수를 채워 넣지 않는다 (docs/studio/RACE_STATE.md).
 *
 * src/race/ 는 브라우저에서도 그대로 쓴다: node 모듈을 import하지 않는다.
 */

/** 값의 출처 */
export type ValueSource =
  /** 실시간 텔레메트리(게임 UDP)나 외부 프로그램이 지금 보내는 값 */
  | 'live'
  /** 운영자·편집자가 직접 넣은 값 */
  | 'manual'
  /** CSV·JSON·녹화 파일에서 가져온 값 */
  | 'imported'
  /** 다른 값으로 계산한 값 (간격 차이, 섹터 합, 기록 이력의 최고) */
  | 'calculated'
  /** 키프레임 사이를 보간한 값 */
  | 'interpolated'
  /** 데이터 없음 */
  | 'unavailable';

export const VALUE_SOURCES: readonly ValueSource[] = ['live', 'manual', 'imported', 'calculated', 'interpolated', 'unavailable'];

export type Scalar = number | string;

/** 값 한 칸. t = 그 값을 쓴 시각 (flicks) */
export interface Cell<T = Scalar> {
  readonly v: T | null;
  readonly s: ValueSource;
  readonly t?: number;
}

export const NONE: Cell<never> = Object.freeze({ v: null, s: 'unavailable' });

export function cell<T>(v: T | null | undefined, s: ValueSource, t?: number): Cell<T> {
  if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) return t === undefined ? NONE : { v: null, s: 'unavailable', t };
  return t === undefined ? { v, s } : { v, s, t };
}

/** 숫자 칸 읽기: 없거나 숫자가 아니면 null */
export function numOf(c: Cell | undefined): number | null {
  return c && typeof c.v === 'number' ? c.v : null;
}
export function strOf(c: Cell | undefined): string | null {
  return c && typeof c.v === 'string' ? c.v : null;
}
export const has = (c: Cell | undefined): boolean => !!c && c.v !== null;

/** 사람이 정했거나 밖에서 들어온 값인지 (계산·보간으로 채운 칸이 아님) */
export const isExplicit = (c: Cell | undefined): boolean => !!c && c.v !== null && (c.s === 'live' || c.s === 'manual' || c.s === 'imported');
