/**
 * 트랙 지도 (VymaxCore Map: 흰 테두리 트랙, 빨간 출발선, 팀 색 점).
 * 게임은 트랙 모양을 보내지 않으므로 달리는 차들의 월드 좌표(Motion 패킷)를 랩 거리 칸에 모아 윤곽을 배운다.
 * - 칸 bins개 중 readyRatio 이상이 차면 그린다 (빈 칸은 양옆으로 이어 메움). 배운 모양은 트랙 ID별로 프로세스 안에 남는다.
 * - 운영자가 켜고 끈다 (디버그 화면, Ctrl+Alt+M). 기본은 꺼짐.
 * - 화면은 위가 북쪽(월드 -Z)인 위에서 본 모습. ?mapflip 으로 좌우를 뒤집을 수 있다 (렌더러).
 */
import type { RaceState } from '../state/raceState.ts';
import type { TrackMapVM } from '../viewmodel/types.ts';
import { teamInfo } from '../shared/teams.ts';
import { driverCode } from './format.ts';
import { focusCarIndex } from './onboard.ts';

export const TRACK_MAP = {
  bins: 360,
  readyRatio: 0.9,
  /** 지도 좌표 상자 (정사각형, 여백 포함) */
  box: 1000,
  pad: 60,
} as const;

interface Outline { sx: Float64Array; sz: Float64Array; n: Uint16Array; length: number }

/** 트랙 ID → 배운 윤곽 (세션이 바뀌어도 같은 트랙이면 이어서 쓴다) */
const outlines = new Map<number, Outline>();

export function resetTrackOutlines(): void { outlines.clear(); }

export class TrackMapDirector {
  private on = false;

  trigger(on: boolean): void { this.on = on; }

  /** Motion 패킷마다: 달리는 차의 (랩 거리, 월드 좌표)를 칸에 모은다 */
  learn(state: RaceState): void {
    const o = this.outline(state);
    const s = state.session;
    if (!o || !s) return;
    for (const c of state.cars) {
      const m = c.motion, lap = c.lap;
      if (!m || !lap || lap.pitStatus !== 0 || lap.resultStatus !== 2) continue;
      if (m.worldPositionX === 0 && m.worldPositionZ === 0) continue;
      const d = lap.lapDistance;
      if (!(d >= 0 && d < s.trackLength)) continue;
      const b = Math.min(TRACK_MAP.bins - 1, Math.floor((d / s.trackLength) * TRACK_MAP.bins));
      if (o.n[b]! >= 200) continue; // 충분히 모인 칸은 그만 (뒤늦은 튐 방지)
      o.sx[b]! += m.worldPositionX; o.sz[b]! += m.worldPositionZ; o.n[b]! += 1;
    }
  }

  private outline(state: RaceState): Outline | null {
    const s = state.session;
    if (!s || s.trackLength <= 0) return null;
    let o = outlines.get(s.trackId);
    if (!o || o.length !== s.trackLength) {
      o = { sx: new Float64Array(TRACK_MAP.bins), sz: new Float64Array(TRACK_MAP.bins), n: new Uint16Array(TRACK_MAP.bins), length: s.trackLength };
      outlines.set(s.trackId, o);
    }
    return o;
  }

  /** 배운 윤곽만 (1000 상자 좌표 문자열). 지도를 켜지 않아도 헤일로 아래쪽 호가 쓴다 */
  outlinePath(state: RaceState): string | null {
    const g = this.geometry(state);
    return g ? g.path.map((p) => `${p.x},${p.y}`).join(' ') : null;
  }

  private geometry(state: RaceState): { path: { x: number; y: number }[]; map: (x: number, z: number) => { x: number; y: number } } | null {
    const s = state.session;
    const o = this.outline(state);
    if (!s || !o) return null;
    const filled = o.n.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);
    if (filled < TRACK_MAP.bins * TRACK_MAP.readyRatio) return null;

    // 칸 평균 → 빈 칸은 앞뒤 칸 사이를 이어 메운다
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < TRACK_MAP.bins; i++) pts.push(o.n[i]! ? { x: o.sx[i]! / o.n[i]!, z: o.sz[i]! / o.n[i]! } : { x: NaN, z: NaN });
    for (let i = 0; i < pts.length; i++) {
      if (!Number.isNaN(pts[i]!.x)) continue;
      let a = i - 1, b = i + 1;
      while (Number.isNaN(pts[(a + pts.length) % pts.length]!.x)) a--;
      while (Number.isNaN(pts[b % pts.length]!.x)) b++;
      const pa = pts[(a + pts.length) % pts.length]!, pb = pts[b % pts.length]!;
      const t = (i - a) / (b - a);
      pts[i] = { x: pa.x + (pb.x - pa.x) * t, z: pa.z + (pb.z - pa.z) * t };
    }
    // 위가 북쪽: 화면 y = -z. 정사각형 상자에 비율 유지로 맞춤
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, -p.z); maxY = Math.max(maxY, -p.z); }
    const inner = TRACK_MAP.box - TRACK_MAP.pad * 2;
    const k = inner / Math.max(maxX - minX, maxY - minY, 1);
    const ox = TRACK_MAP.pad + (inner - (maxX - minX) * k) / 2, oy = TRACK_MAP.pad + (inner - (maxY - minY) * k) / 2;
    const map = (x: number, z: number) => ({ x: Math.round((ox + (x - minX) * k) * 10) / 10, y: Math.round((oy + (-z - minY) * k) * 10) / 10 });
    return { path: pts.map((p) => map(p.x, p.z)), map };
  }

  build(state: RaceState, highlight: number | null): TrackMapVM | null {
    if (!this.on) return null;
    const s = state.session;
    const g = this.geometry(state);
    if (!s || !g) return null;
    const { path, map } = g;
    // 출발선: 첫 칸에서 진행 방향에 수직
    const p0 = path[0]!, p1 = path[2]!;
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * 22, ny = dx / len * 22;
    const focus = focusCarIndex(state, highlight);
    const cars = state.cars
      .filter((c) => c.motion && c.lap && c.participant && c.lap.resultStatus === 2 && !(c.motion.worldPositionX === 0 && c.motion.worldPositionZ === 0))
      .sort((a, b) => b.lap!.carPosition - a.lap!.carPosition) // 앞 순위가 위에 그려지게
      .map((c) => {
        const q = map(c.motion!.worldPositionX, c.motion!.worldPositionZ);
        return { carIndex: c.index, x: q.x, y: q.y, color: teamInfo(c.participant!.teamId).color, code: driverCode(c.participant!.name), position: c.lap!.carPosition, focus: c.index === focus, inPit: c.lap!.pitStatus !== 0 };
      });
    return {
      trackId: s.trackId,
      path: path.map((p) => `${p.x},${p.y}`).join(' '),
      startLine: { x1: p0.x - nx, y1: p0.y - ny, x2: p0.x + nx, y2: p0.y + ny },
      cars,
    };
  }
}
