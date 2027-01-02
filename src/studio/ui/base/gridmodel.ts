/** 표의 계산 부분 (화면 없이 시험할 수 있게 따로 둔다): 붙여넣기 글자 읽기, 선택 범위, 정렬 */

/** 엑셀이 클립보드에 넣는 글자 (탭·줄바꿈, 따옴표) ↔ 표 */
export function parseClip(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', quoted = false, started = false;
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch; continue; }
    if (ch === '"' && !started) { quoted = true; started = true; } else if (ch === '\t') { row.push(cur); cur = ''; started = false; } else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; started = false; } else { cur += ch; started = true; }
  }
  row.push(cur); rows.push(row);
  return rows;
}
export const toClip = (rows: readonly (readonly string[])[]): string => rows.map((r) => r.map((c) => (/[\t\n"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');

export interface Rect { r0: number; r1: number; c0: number; c1: number }
export const rectOf = (a: { r: number; c: number }, b: { r: number; c: number }): Rect => ({ r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c) });

/**
 * 붙여넣을 칸과 글자. 엑셀과 같은 규칙:
 * - 한 칸을 여러 칸에 붙이면 모두 채운다
 * - 고른 범위가 복사한 범위의 몇 배면 되풀이해 채운다
 * - 그 밖에는 왼쪽 위부터 복사한 크기만큼. 표 밖으로 나가는 부분은 버린다
 */
export function pasteCells(clip: readonly (readonly string[])[], sel: Rect, rows: number, cols: number): { r: number; c: number; text: string }[] {
  const h = clip.length, w = Math.max(1, ...clip.map((r) => r.length));
  const sh = sel.r1 - sel.r0 + 1, sw = sel.c1 - sel.c0 + 1;
  const H = sh % h === 0 && sw % w === 0 ? sh : h, W = sh % h === 0 && sw % w === 0 ? sw : w;
  const out: { r: number; c: number; text: string }[] = [];
  for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
    const r = sel.r0 + i, c = sel.c0 + j, t = clip[i % h]![j % w];
    if (r < rows && c < cols && t !== undefined) out.push({ r, c, text: t.trim() });
  }
  return out;
}

export type SortValue = number | string | null | undefined;
/** 빈 값은 방향과 상관없이 맨 아래 */
export function compareValues(a: SortValue, b: SortValue, desc: boolean, text: (x: string, y: string) => number): number {
  const ea = a === null || a === undefined || a === '', eb = b === null || b === undefined || b === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const d = typeof a === 'number' && typeof b === 'number' ? a - b : text(String(a), String(b));
  return desc ? -d : d;
}

/** keys에서 moved를 빼서 before 앞(null = 맨 끝)에 순서대로 넣는다 */
export function moveKeys(keys: readonly string[], moved: readonly string[], before: string | null): string[] {
  const set = new Set(moved), rest = keys.filter((k) => !set.has(k)), take = keys.filter((k) => set.has(k));
  let at = before === null ? rest.length : rest.indexOf(before);
  if (at < 0) {
    // before 자신이 옮기는 줄이면 그다음에 남는 줄 앞
    const i = keys.indexOf(before!);
    const next = keys.slice(i).find((k) => !set.has(k));
    at = next === undefined ? rest.length : rest.indexOf(next);
  }
  return [...rest.slice(0, at), ...take, ...rest.slice(at)];
}
