/**
 * 트랙맵 글자 자리 계산 (화면 px ↔ 지도 단위는 upp로). 2026-12-23 사용자: 드라이버 표시가 부자연스럽고 잘린다.
 *
 * - 코너 번호: 글자 폭까지 재서 도로·점에 가리지 않는 바깥쪽 자리. 막히면 더 멀리 → 안쪽. 서킷 형상이 같으면 다시 계산하지 않는다.
 * - 드라이버 이름표: 후보 자리마다 점수(가리는 점·번호·도로, 거리)를 매긴다. 지금 자리를 우선하고, 더 나은 자리가
 *   잠시(moveSettleSec) 이어질 때만 옮긴다. 지도 상자 밖으로는 절대 나가지 않는다.
 * 옮길 때 미끄러지는 모션과 페이드는 렌더러(trackmap-draw.js)가 한다.
 */
import type { TrackMapCarVM } from '../viewmodel/types.ts';
import type { TrackStyle } from './trackStyle.ts';

export interface Box { x0: number; y0: number; x1: number; y1: number }
type Pt = { x: number; y: number };

export const TRACK_LABEL = {
  /** 이름표 양옆 여백 합 (글자 크기의 배). 아부다비 실측: 세 글자 상자 폭 ≈ 80px */
  padEm: 1,
  /** 팀 색 밑줄 (px) */
  underline: 3,
  /** 더 나은 자리가 이만큼 이어져야 옮긴다 (초) */
  moveSettleSec: 0.8,
  /** 옮긴 뒤 이만큼은 그 자리 (초). 다른 이름표와 겹치면 예외 */
  moveHoldSec: 3,
  /** 새 자리가 이만큼은 더 좋아야 옮긴다 (점수) */
  moveGain: 6,
  /** 자리를 고를 때 지금과 함께 보는 앞쪽 위치 (m): 차들이 이만큼 더 간 뒤에도 괜찮은 자리를 고른다 */
  aheadM: [0, 90, 180],
  /** 비추는 차가 아닌 이름표: 자리가 이만큼 이어서 비어야 나타나고, 이만큼 이어서 막혀야 사라진다 (초) */
  showSec: 0.5, hideSec: 0.8,
  /** 가리는 차 점 하나의 점수. 비추는 차가 아니면 (거리 점수를 빼고) 이 점수부터 숨긴다: 다른 차를 덮느니 안 보이는 게 낫다 */
  dotCost: 6,
} as const;

/** Formula1 Display Bold 대문자 폭 (em, 실측). 무료 서체는 이보다 좁다 */
const BOLD: Record<string, number> = { A: .89, B: .8, C: .72, D: .85, E: .75, F: .72, G: .85, H: .88, I: .34, J: .63, K: .8, L: .68, M: 1.16, N: .97, O: .87, P: .78, Q: .87, R: .81, S: .75, T: .82, U: .85, V: .81, W: 1.22, X: .84, Y: .8, Z: .72 };

/** 이름표 상자 폭 (화면 px) */
export function labelWidthPx(code: string, labelSize: number): number {
  let w = 0;
  for (const ch of code) w += BOLD[ch] ?? .9;
  return Math.round((w + TRACK_LABEL.padEm) * labelSize * 10) / 10;
}

const hits = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const around = (x: number, y: number, hw: number, hh: number): Box => ({ x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh });
function countIn(pts: Pt[], b: Box, pad: number): number {
  let n = 0;
  for (const p of pts) if (p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad) n++;
  return n;
}

// ───────── 코너 번호 ─────────

export interface CornerLabelIn {
  id: string; label: string; prefix: string | null; name: string | null;
  /** 정점 */ x: number; y: number;
  /** 굽는 바깥쪽 단위 벡터 */ nx: number; ny: number;
  /** 사용자가 끌어 놓은 자리 (있으면 그대로 쓴다) */
  manual: Pt | null;
}

/** 번호 글자 상자의 반폭·반높이 (화면 px, Display Regular 실측 폭). 이름 줄은 아래로 더 */
export function cornerHalfPx(c: Pick<CornerLabelIn, 'label' | 'prefix' | 'name'>, size: number): { hw: number; hh: number; below: number } {
  const digits = c.label.length * 0.75 * size * (c.prefix ? 1.5 : 1);
  const w = Math.max(digits + (c.prefix ? 3.7 * size : 0), c.name ? c.name.length * 0.85 * size * 0.72 : 0);
  return { hw: w / 2 + 1, hh: size * (c.prefix ? 1.5 : 1) * 0.4 + 1, below: c.name ? size * 1.1 : 0 };
}

/** short = 'TURN'까지 넣을 자리가 없어 숫자만 */
export interface CornerPlace extends Pt { lead: boolean; short: boolean; box: Box }

/** 번호 자리. 도로(중심선 pts)와 다른 번호를 피해 정점 바깥쪽부터 찾는다 */
export function placeCornerLabels(cs: CornerLabelIn[], pts: Pt[], st: Pick<TrackStyle, 'lineWidth' | 'markerSize' | 'cornerSize'>, upp: number, bounds: Box): Map<string, CornerPlace> {
  const out = new Map<string, CornerPlace>();
  const placed: Box[] = [];
  const road = Math.max(st.lineWidth, st.markerSize) / 2 + 1; // 도로 위를 지나는 점까지 비운다
  const boxOf = (c: CornerLabelIn, x: number, y: number): Box => {
    const h = cornerHalfPx(c, st.cornerSize), b = around(x, y, h.hw * upp, h.hh * upp);
    b.y1 += h.below * upp;
    return b;
  };
  for (const c of cs) if (c.manual) { const box = boxOf(c, c.manual.x, c.manual.y); placed.push(box); out.set(c.id, { ...c.manual, lead: false, short: false, box }); }
  // 넓은 'TURN 1'부터 자리를 잡는다
  const search = (c: CornerLabelIn) => {
    const h = cornerHalfPx(c, st.cornerSize);
    let best: { x: number; y: number; extra: number; box: Box } | null = null, bestCost = Infinity;
    for (const side of [1, -1]) for (const deg of [0, 30, -30, 60, -60, 90, -90]) {
      const r = (deg * Math.PI) / 180, cos = Math.cos(r) * side, sin = Math.sin(r) * side;
      const ux = c.nx * cos - c.ny * sin, uy = c.nx * sin + c.ny * cos;
      const near = road + 2 + Math.min(h.hw / Math.max(Math.abs(ux), 1e-6), h.hh / Math.max(Math.abs(uy), 1e-6));
      for (const extra of [0, 5, 11, 18, 26, 36, 48]) {
        const x = c.x + ux * (near + extra) * upp, y = c.y + uy * (near + extra) * upp;
        const box = boxOf(c, x, y);
        const outside = box.x0 < bounds.x0 || box.x1 > bounds.x1 || box.y0 < bounds.y0 || box.y1 > bounds.y1;
        const cost = countIn(pts, box, (road - 1) * upp) * 4 + placed.filter((p) => hits(p, box)).length * 40 + (outside ? 100 : 0)
          + extra * 0.4 + Math.abs(deg) * 0.05 + (side < 0 ? 5 : 0);
        if (cost < bestCost - 1e-9) { bestCost = cost; best = { x, y, extra, box }; }
      }
    }
    return { ...best!, cost: bestCost };
  };
  for (const c of cs.filter((k) => !k.manual).sort((a, b) => Number(!!b.prefix) - Number(!!a.prefix))) {
    let best = search(c), short = false;
    // 'TURN 1'이 어디에 놓아도 도로에 걸리면 (스파 T1처럼 꺾인 안쪽·지도 구석) 숫자만
    if (c.prefix && best.cost >= 30) { const s = search({ ...c, prefix: null }); if (s.cost < best.cost) { best = s; short = true; } }
    placed.push(best.box);
    out.set(c.id, { x: Math.round(best.x), y: Math.round(best.y), lead: best.extra >= 26, short, box: best.box });
  }
  return out;
}

// ───────── 드라이버 이름표 ─────────

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const;
/** 점에서 이름표까지 틈 (px). 첫 칸이 보통 자리, 나머지는 연결선을 긋는 먼 자리 */
const GAPS = [4, 15, 28] as const;
const GAP_COST = 6;

export interface LabelMemo { memo: Map<number, Memo>; lastT: number; view: string }
interface Memo { dir: number; gap: number; movedAt: number; betterSince: number | null; shown: boolean; since: number | null }

export class DriverLabelPlacer {
  private memo = new Map<number, Memo>();
  private lastT = -Infinity;
  private view = '';

  /** 자리 기억을 꺼내고 되돌린다 (Studio: 어느 시점으로 건너뛰어도 그 시점까지 재생한 것과 같은 자리) */
  save(): LabelMemo { return { memo: new Map([...this.memo].map(([k, m]) => [k, { ...m }])), lastT: this.lastT, view: this.view }; }
  load(s: LabelMemo | null): void {
    this.memo = new Map([...(s?.memo ?? [])].map(([k, m]) => [k, { ...m }]));
    this.lastT = s?.lastT ?? -Infinity; this.view = s?.view ?? '';
  }

  /** cars의 label을 채우고, 이름표에 가려진 번호 id를 돌려준다 (반쯤 잘려 보이지 않게 렌더러가 숨긴다). view가 바뀌면(서킷·회전·크기) 기억을 버린다 */
  place(cars: TrackMapCarVM[], st: TrackStyle, mode: string, upp: number, t: number, road: { pts: Pt[]; at: (d: number) => Pt; L: number }, obstacles: { id: string; box: Box }[], bounds: Box, view: string): string[] {
    if (t < this.lastT - 0.001 || t - this.lastT > 3 || view !== this.view) this.memo.clear();
    this.lastT = t; this.view = view;
    const want = (c: TrackMapCarVM) => {
      if (mode === 'minimal' || st.labels === 'none' || st.labels === 'focus') return c.focus;
      if (st.labels === 'priority' || mode === 'battle') return c.focus || !!c.battle || c.position === 1;
      if (mode === 'qualifying') return c.focus || !!c.flying;
      return true;
    };
    const order = [...cars].sort((a, b) => Number(b.focus) - Number(a.focus) || Number(!!b.battle) - Number(!!a.battle) || a.position - b.position);
    const h = (st.labelSize + TRACK_LABEL.underline) * upp;
    const dotR = (st.markerSize / 2 + 1) * upp;
    const pts = road.pts;
    // 앞날의 차 위치: 트랙 위 차는 모두 같은 거리만큼 더 간 것으로 본다 (피트레인 차는 제자리)
    const future = TRACK_LABEL.aheadM.map((m) => cars.map((c) => (m === 0 || c.p === undefined ? { x: c.x, y: c.y } : road.at(c.p * road.L + m))));
    const placed: { car: number; dx: number; dy: number; hw: number; hh: number }[] = [];
    const seen = new Set<number>();
    for (const c of order) {
      if (!want(c)) continue;
      seen.add(c.carIndex);
      const key = c.focus || !!c.battle || c.position === 1;
      const W = labelWidthPx(c.code, st.labelSize) * upp;
      const self = cars.indexOf(c);
      const at = (dir: number, gap: number, k = 0) => {
        const [ux, uy] = DIRS[dir]!;
        const me = future[k]![self]!;
        const r = (st.markerSize / 2 + GAPS[gap]!) * upp;
        let x = me.x + ux * (r + W / 2), y = me.y + uy * (r + h / 2);
        // 지도 상자 안으로 당긴다. 그래서 자기 점을 덮게 되면 점수에서 떨어진다
        if (st.labelCollision !== 'off') {
          x = Math.min(bounds.x1 - W / 2, Math.max(bounds.x0 + W / 2, x));
          y = Math.min(bounds.y1 - h / 2, Math.max(bounds.y0 + h / 2, y));
        }
        return { x, y, box: around(x, y, W / 2, h / 2) };
      };
      const costAt = (dir: number, gap: number, k: number) => {
        const { box } = at(dir, gap, k);
        const dots = future[k]!;
        let v = 0;
        for (let i = 0; i < dots.length; i++) if (hits(box, around(dots[i]!.x, dots[i]!.y, dotR, dotR))) v += i === self ? 60 : TRACK_LABEL.dotCost;
        for (const o of obstacles) if (hits(box, o.box)) v += 2;
        // 먼저 놓은 이름표: 지금 겹치면 안 되고, 앞날에는 되도록
        for (const o of placed) { const q = dots[o.car]!; if (hits(box, around(q.x + o.dx, q.y + o.dy, o.hw, o.hh))) v += k === 0 ? 3000 : 30; }
        // 도로를 덮으면 조금 (점이 지나갈 자리)
        return v + Math.min(6, countIn(pts, box, 0) * 0.25);
      };
      const cost = (dir: number, gap: number) => {
        let v = 0;
        for (let k = 0; k < future.length; k++) v += costAt(dir, gap, k);
        return v / future.length + gap * GAP_COST + (dir > 3 ? 1.5 : 0);
      };
      let m = this.memo.get(c.carIndex);
      if (st.labelCollision === 'off') {
        const p = at(m?.dir ?? 0, 0);
        c.label = { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(W), leader: false };
        continue;
      }
      const gaps = st.labelCollision !== 'avoid' ? 1 : c.focus ? GAPS.length : key ? 2 : 1;
      const dirs = st.labelCollision === 'hide' ? [m?.dir ?? 0] : [...DIRS.keys()];
      let best = { dir: 0, gap: 0, v: Infinity };
      for (let gap = 0; gap < gaps; gap++) for (const dir of dirs) { const v = cost(dir, gap); if (v < best.v) best = { dir, gap, v }; }
      if (!m) { m = { dir: best.dir, gap: best.gap, movedAt: t, betterSince: null, shown: false, since: null }; this.memo.set(c.carIndex, m); }
      const cur = m.gap < gaps ? cost(m.dir, m.gap) : Infinity;
      let v = cur;
      if (best.v < cur - TRACK_LABEL.moveGain) {
        m.betterSince ??= t;
        const now = cur >= 1000 || !m.shown;
        if (now || (t - m.betterSince >= TRACK_LABEL.moveSettleSec && t - m.movedAt >= TRACK_LABEL.moveHoldSec)) { m.dir = best.dir; m.gap = best.gap; m.movedAt = t; m.betterSince = null; v = best.v; }
      } else m.betterSince = null;
      // 보일지: 비추는 차는 늘. 나머지는 다른 이름표·차 점을 가리면 숨긴다 (깜빡이지 않게 시간을 둔다)
      const ok = c.focus || v - m.gap * GAP_COST < TRACK_LABEL.dotCost;
      const first = !m.shown && m.since === null && m.movedAt === t;
      if (ok === m.shown) m.since = null;
      else { m.since ??= t; if (c.focus || v >= 1000 || (first && ok) || t - m.since >= (ok ? TRACK_LABEL.showSec : TRACK_LABEL.hideSec)) { m.shown = ok; m.since = null; } }
      if (!m.shown) { c.label = null; continue; }
      const p = at(m.dir, m.gap);
      placed.push({ car: self, dx: p.x - c.x, dy: p.y - c.y, hw: W / 2, hh: h / 2 });
      c.label = { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(W), leader: m.gap > 0 };
    }
    for (const k of this.memo.keys()) if (!seen.has(k)) this.memo.delete(k);
    const boxes = cars.filter((c) => c.label).map((c) => around(c.label!.x, c.label!.y, c.label!.w / 2, h / 2));
    return obstacles.filter((o) => boxes.some((b) => hits(b, o.box))).map((o) => o.id);
  }
}
