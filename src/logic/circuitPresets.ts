/**
 * 공식 서킷 지도에서 읽은 기본 코너 (2026-12-18, H:\trackmaps).
 *
 * 사용자가 편집기에서 코너를 확정하기 전에는 이 값을 쓴다 (자동 곡률 후보보다 먼저). 사용자 값이 있으면 그것이 이긴다.
 * 지도 데이터는 랩 비율이라 게임 트랙 길이를 곱해 m로 바꾼다.
 * 지도의 출발선(바둑판)과 게임의 랩 거리 0이 수십 m 다를 수 있어서, 배운 중심선이 있으면 두 곡률 모양을 맞춰 차이(shift)를 구한다.
 * 스즈카·상하이 실측: 맞춘 뒤 코너 위치 차이 대부분 10~20m 안 (지도 그림 자체의 오차).
 */
import { CIRCUIT_PRESETS, type CircuitPresetData } from './circuitPresetData.ts';
import type { CornerDef, DrsZone, LearnedTrack } from './circuits.ts';

const wrap = (d: number, L: number) => ((d % L) + L) % L;

export function presetOf(trackId: number): CircuitPresetData | null {
  return CIRCUIT_PRESETS[trackId] ?? null;
}

/** 지도 코너 → 코너 정의. shift = 게임 랩 비율 - 지도 랩 비율 */
export function presetCorners(p: CircuitPresetData, L: number, shift = 0): CornerDef[] {
  const m = (f: number) => Math.round(wrap((f + shift) * L, L) * 10) / 10;
  return p.corners.map(([n, apex, entry, exit, d]) => {
    const dir = d === 'L' ? 'LEFT' : 'RIGHT';
    return {
      id: `p${n}`, number: n, name: '', dir, autoDir: dir, entry: m(entry), apex: m(apex), exit: m(exit),
      labelOffset: { dx: 0, dy: 0 }, labelPosition: 'auto' as const, haloEnabled: true, haloPreviewM: null, haloDisplayOverride: null,
      source: 'preset' as const, confidence: 0.9,
    };
  });
}

/** 지도의 직선 모드(2026)·DRS(2025) 구간 → 트랙맵 구간 */
export function presetZones(p: CircuitPresetData, L: number, shift = 0): DrsZone[] {
  const m = (f: number) => Math.round(wrap((f + shift) * L, L));
  return p.zones.map(([a, b], i) => ({ id: `p${i + 1}`, detection: null, start: m(a), end: m(b) }));
}

/** 칸별 진행 방향 변화 (라디안). 점 목록은 같은 간격, 닫힌 고리 */
function turnSignal(xs: number[], ys: number[]): number[] {
  const N = xs.length;
  const h = xs.map((_, i) => Math.atan2(ys[(i + 1) % N]! - ys[i]!, xs[(i + 1) % N]! - xs[i]!));
  const raw = h.map((v, i) => { let d = h[(i + 1) % N]! - v; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; });
  // 5칸 평균 (그림·텔레메트리 잡음)
  return raw.map((_, i) => { let s = 0; for (let k = -2; k <= 2; k++) s += raw[(i + k + N) % N]!; return s / 5; });
}

/** 배운 중심선 (칸 평균, 빈 칸은 앞뒤로 메움). 90% 안 찼으면 null */
function learnedLine(o: LearnedTrack): { x: number[]; z: number[] } | null {
  const N = o.bins;
  const filled = o.n.filter((v) => v > 0).length;
  if (filled < N * 0.9) return null;
  const x: number[] = new Array(N), z: number[] = new Array(N);
  for (let i = 0; i < N; i++) { x[i] = o.n[i] ? o.sx[i]! / o.n[i]! : NaN; z[i] = o.n[i] ? o.sz[i]! / o.n[i]! : NaN; }
  for (let i = 0; i < N; i++) {
    if (!Number.isNaN(x[i]!)) continue;
    let a = i - 1, b = i + 1;
    while (Number.isNaN(x[(a + N) % N]!)) a--;
    while (Number.isNaN(x[b % N]!)) b++;
    const t = (i - a) / (b - a), pa = (a + N) % N, pb = b % N;
    x[i] = x[pa]! + (x[pb]! - x[pa]!) * t; z[i] = z[pa]! + (z[pb]! - z[pa]!) * t;
  }
  return { x, z };
}

/**
 * 지도 출발선과 게임 랩 거리 0의 차이 (랩 비율). 곡률 모양을 ±5% 안에서 밀어 보며 가장 잘 겹치는 곳.
 * 게임 월드 (x, z)는 위에서 본 지도와 같은 손 방향이다 (z가 화면 아래쪽): 그림 좌표 (x, y)와 바로 비교한다.
 * 모양이 잘 안 맞으면 (상관 0.5 미만, 다른 레이아웃) null.
 */
export function alignPresetShift(p: CircuitPresetData, o: LearnedTrack): number | null {
  const line = learnedLine(o);
  if (!line) return null;
  const N = o.bins;
  // 배운 칸 i의 가운데 = (i + 0.5) / N. 지도 모양을 같은 비율에서 샘플
  const M = p.shape.length / 2;
  const sx: number[] = [], sy: number[] = [];
  for (let i = 0; i < N; i++) {
    const f = ((i + 0.5) / N) * M, k = Math.floor(f), t = f - k;
    const a = k % M, b = (k + 1) % M;
    sx.push(p.shape[a * 2]! + (p.shape[b * 2]! - p.shape[a * 2]!) * t);
    sy.push(p.shape[a * 2 + 1]! + (p.shape[b * 2 + 1]! - p.shape[a * 2 + 1]!) * t);
  }
  const tw = turnSignal(line.x, line.z), tm = turnSignal(sx, sy);
  const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  const nw = norm(tw), nm = norm(tm);
  const R = Math.round(N * 0.05);
  const score = (s: number) => { let c = 0; for (let i = 0; i < N; i++) c += tw[i]! * tm[(i - s + N * 2) % N]!; return c / (nw * nm); };
  let best = -Infinity, bs = 0;
  const sc: Record<number, number> = {};
  for (let s = -R; s <= R; s++) { sc[s] = score(s); if (sc[s]! > best) { best = sc[s]!; bs = s; } }
  if (best < 0.5) return null;
  // 칸 사이 보간 (포물선)
  let frac = 0;
  if (bs > -R && bs < R) { const a = sc[bs - 1]!, b = sc[bs]!, c = sc[bs + 1]!; const den = a - 2 * b + c; if (den < 0) frac = Math.max(-0.5, Math.min(0.5, (a - c) / (2 * den))); }
  return (bs + frac) / N;
}
