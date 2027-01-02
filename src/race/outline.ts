/**
 * 직접 그린 서킷: 점을 찍어 그린 닫힌 선 → 트랙맵이 쓰는 중심선 360칸.
 * 첫 점이 출발선, 찍은 순서가 달리는 방향이다. 실제 좌표를 모르므로 선 길이를 트랙 길이(m)에 맞춰 늘린다.
 */
export interface Point { x: number; y: number }

/** 점들을 지나는 닫힌 곡선 (Catmull-Rom, 구심 매개변수라 점 간격이 고르지 않아도 꼬이지 않는다) */
export function closedCurve(p: readonly Point[], per = 24): Point[] {
  const n = p.length;
  if (n < 3) return [...p];
  const out: Point[] = [];
  const at = (i: number) => p[((i % n) + n) % n]!;
  for (let i = 0; i < n; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const gap = (u: Point, v: Point) => Math.max(1e-6, Math.sqrt(Math.hypot(v.x - u.x, v.y - u.y)));
    const t0 = 0, t1 = t0 + gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    for (let k = 0; k < per; k++) {
      const t = t1 + ((t2 - t1) * k) / per;
      const mix = (u: Point, v: Point, from: number, to: number) => ({ x: (u.x * (to - t) + v.x * (t - from)) / (to - from), y: (u.y * (to - t) + v.y * (t - from)) / (to - from) });
      const A1 = mix(a, b, t0, t1), A2 = mix(b, c, t1, t2), A3 = mix(c, d, t2, t3), B1 = mix(A1, A2, t0, t2), B2 = mix(A2, A3, t1, t3);
      out.push(mix(B1, B2, t1, t2));
    }
  }
  return out;
}

/** 선 길이 */
export function closedLength(c: readonly Point[]): number { let L = 0; for (let i = 0; i < c.length; i++) { const a = c[i]!, b = c[(i + 1) % c.length]!; L += Math.hypot(b.x - a.x, b.y - a.y); } return L; }

/** 그린 점 → 칸 가운데의 좌표 (m, 가운데가 0) */
export function outlineFrom(points: readonly Point[], length: number, bins = 360): { x: number[]; y: number[] } | null {
  const c = closedCurve(points), total = closedLength(c);
  if (points.length < 3 || !(total > 0) || !(length > 0)) return null;
  const k = length / total, x: number[] = [], y: number[] = [];
  let i = 0, done = 0;
  const seg = (j: number) => { const a = c[j]!, b = c[(j + 1) % c.length]!; return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) }; };
  let s = seg(0);
  for (let b = 0; b < bins; b++) {
    const want = ((b + 0.5) / bins) * total;
    while (done + s.len < want && i < c.length - 1) { done += s.len; i++; s = seg(i); }
    const f = s.len > 0 ? (want - done) / s.len : 0;
    x.push((s.a.x + (s.b.x - s.a.x) * f) * k); y.push((s.a.y + (s.b.y - s.a.y) * f) * k);
  }
  const mid = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2, mx = mid(x), my = mid(y);
  return { x: x.map((v) => Math.round((v - mx) * 100) / 100), y: y.map((v) => Math.round((v - my) * 100) / 100) };
}
