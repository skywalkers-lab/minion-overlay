/**
 * 표에 친 글자들 → 쓸 값들 (Race Data Editor, 붙여넣기).
 * 하나라도 읽을 수 없으면 아무것도 쓰지 않고 첫 이유를 돌려준다.
 */
import { fieldDef, isFieldKey, parseField } from './fields.ts';
import type { EntryId } from './roster.ts';
import type { Scalar } from './values.ts';

export interface CellText { e: EntryId; k: string; text: string }
export interface CellWrite { e: EntryId; k: string; v: Scalar | null }
export type EntryResult = { ok: true; cells: CellWrite[]; order: EntryId[] | null } | { ok: false; error: string };

/** 여러 차의 순위를 한꺼번에 정한다: 정한 차는 그 자리에, 나머지는 지금 순서대로 빈자리에. 순위가 겹치거나 빠지지 않는다 */
export function placePositions(order: readonly EntryId[], at: ReadonlyMap<EntryId, number>): EntryId[] | string {
  const out = new Array<EntryId | null>(order.length).fill(null);
  for (const [e, p] of at) {
    if (p < 1 || p > order.length) return `순위는 1부터 ${order.length}까지입니다`;
    if (out[p - 1]) return `순위 ${p}을(를) 두 차에 넣을 수 없습니다`;
    out[p - 1] = e;
  }
  const rest = order.filter((e) => !at.has(e));
  return out.map((e) => e ?? rest.shift()!);
}

export function readCells(list: readonly CellText[], order: readonly EntryId[]): EntryResult {
  const cells: CellWrite[] = [], at = new Map<EntryId, number>();
  for (const c of list) {
    if (!isFieldKey(c.k)) continue;
    const r = parseField(fieldDef(c.k), c.text);
    if (!r.ok) return r;
    for (const w of r.writes) {
      if (w.key !== 'position') cells.push({ e: c.e, k: w.key, v: w.v });
      else if (typeof w.v === 'number') at.set(c.e, w.v);
    }
  }
  if (!at.size) return { ok: true, cells, order: null };
  // 한 대만 옮길 때는 끼워 넣기 (사이의 차들이 한 칸씩 밀린다), 여러 대면 자리를 맞춘다
  if (at.size === 1) {
    const [e, p] = [...at][0]!;
    if (p < 1 || p > order.length) return { ok: false, error: `순위는 1부터 ${order.length}까지입니다` };
    const rest = order.filter((x) => x !== e);
    rest.splice(p - 1, 0, e);
    return { ok: true, cells, order: rest };
  }
  const placed = placePositions(order, at);
  return typeof placed === 'string' ? { ok: false, error: placed } : { ok: true, cells, order: placed };
}
