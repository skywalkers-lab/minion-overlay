/**
 * 트랙 지도 (방송 트랙맵). 2026-12-16 'Track Map & Halo Graphics Enhancement'로 공통 서킷 데이터(circuits.ts) 위에 다시 얹었다.
 *
 * 좌표계
 * - World: Motion 패킷 worldPositionX/Z (m). 위에서 본 평면
 * - Lap Distance: LapData m_lapDistance (m, 0 = 출발선). Normalized = lapDistance / trackLength
 * - Track: 랩 거리 칸(CIRCUIT_BINS = 360)마다 모은 월드 좌표 평균 = 중심선. 칸 번호가 곧 랩 거리라서
 *   마샬 구간·코너·섹터를 '거리'로 지도에 올릴 수 있다 (입체교차에서 화면상 가까운 다른 구간을 고르지 않음)
 * - Map: 1000×1000 상자. 회전·뒤집기·맞춤은 여기서만 (표시 단계) — 코너 방향·거리·판정은 World/Lap Distance에서 계산
 * - Screen: 렌더러 CSS (배치 설정의 위치·크기)
 *
 * 게임은 트랙 모양을 보내지 않으므로 달리는 차의 좌표로 배운다. 배운 값은 서킷 파일에 저장돼 재시작해도 남는다.
 */
import type { TrackerCalib } from './circuits.ts';
import type { RaceState } from '../state/raceState.ts';
import type { TrackMapVM, TrackMapCarVM, HaloTurnVM, HaloTurnDir } from '../viewmodel/types.ts';
import { teamInfo } from '../shared/teams.ts';
import { driverCode } from './format.ts';
import { focusCarIndex } from './onboard.ts';
import { CIRCUIT_BINS, CircuitRegistry, HaloCornerTracker, inRange, wrapD, ahead, type CornerDef, type CornerDir, type LearnedTrack } from './circuits.ts';
import { effectiveStyle, type TrackMapMode, type TrackStyle } from './trackStyle.ts';
import type { Situation } from './trackSituation.ts';
import { resolveCornerName } from './cornerNames.ts';

export const TRACK_MAP = {
  bins: CIRCUIT_BINS,
  readyRatio: 0.9,
  /** 지도 좌표 상자 (정사각형, 여백 포함) */
  box: 1000,
  pad: 60,
  /** 이 시간(초, sessionTime)보다 오래된 차 좌표는 그리지 않는다 */
  staleCarSec: 2,
  /** 자동 모드: 바뀐 상황이 이만큼 이어져야 바꾸고, 바꾼 뒤 이만큼은 유지 */
  modeSettleSec: 3,
  modeHoldSec: 10,
  /** 방송 화면의 지도 상자 (px). 2026 아부다비 실측: x 1460–1845, y 190–445 (F1 TV 로고 아래, 배경 없음). 크기 토큰(px)은 이 상자 기준 */
  screen: { w: 385, h: 255, margin: 10 },
} as const;

export interface Corner { start: number; end: number; apex: number; dir: 'left' | 'right'; number: number }

/** 코너 표시기: 코너 시작 이만큼 앞부터, 끝 이만큼 뒤까지 보인다 (m) */
export const CORNER_LABEL = { beforeM: 90, afterM: 30 };

/** 코너 자동 감지 (곡률). 서킷 편집기 '자동 감지'도 같은 값 */
export const TURN = {
  /** 이 반지름(m)보다 급하면 코너 */
  maxRadius: 260,
  /** 같은 방향 굽음 사이가 이 거리(m) 안이면 한 코너 */
  joinM: 40,
  /** 이 각도(°)보다 덜 꺾이면 코너로 안 셈 */
  minDeg: 25,
  /** 코너 시작 이 거리(m) 앞부터 그 번호를 보여 준다 (헤일로 기본, 설정 haloPreviewM이 덮어씀) */
  aheadM: 200,
};

const shared = new CircuitRegistry();
/** 테스트용: 기본 레지스트리(엔진 공용)의 배운 값을 비운다 */
export function resetTrackOutlines(): void { shared.setDir(null); }

const filledOf = (l: LearnedTrack) => l.n.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);

/** /tracker/ 전체 화면 지도 */
export const TRACKER = {
  w: 1920, h: 1080,
  /** 크기 토큰 배율 (점·이름표·선 두께가 방송 지도 상자의 몇 배) */
  zoom: 1.35,
  /** 맞춤 값이 없을 때: 순위표(왼쪽 92–337) 오른쪽 빈자리 가운데 */
  defaultCalib: { x: 1130, y: 560, scale: 0.98, rot: 0, mirror: false } as TrackerCalib,
};

/** 지도(1000 상자) → 화면 px. 상자 가운데를 (x,y)로, 회전·뒤집기·배율 */
export function trackerXf(c: TrackerCalib): (p: { x: number; y: number }) => { x: number; y: number } {
  const rad = (c.rot * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const m = TRACK_MAP.box / 2;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return (p) => {
    let dx = p.x - m; const dy = p.y - m;
    if (c.mirror) dx = -dx;
    return { x: r1(c.x + (dx * cos - dy * sin) * c.scale), y: r1(c.y + (dx * sin + dy * cos) * c.scale) };
  };
}

function trackerGeometry(g: MapGeometry, c: TrackerCalib): MapGeometry {
  const xf = trackerXf(c);
  return { ...g, pts: g.pts.map(xf), at: (d) => xf(g.at(d)), map: (x, z) => xf(g.map(x, z)), key: `${g.key}|t${c.x},${c.y},${c.scale},${c.rot},${c.mirror ? 1 : 0}` };
}

export interface MapGeometry {
  /** 중심선 (지도 좌표, 칸 순서 = 랩 거리) */
  pts: { x: number; y: number }[];
  /** 월드 → 지도 (회전·뒤집기 포함) */
  map: (x: number, z: number) => { x: number; y: number };
  /** 랩 거리 → 지도 (중심선 보간) */
  at: (d: number) => { x: number; y: number };
  L: number;
  key: string;
}

const haloDir = (d: CornerDir): HaloTurnDir => d === 'LEFT' ? 'left' : d === 'RIGHT' ? 'right' : d === 'LEFT_RIGHT' ? 'left_right' : d === 'RIGHT_LEFT' ? 'right_left' : 'unknown';

export class TrackMapDirector {
  private on = false;
  readonly registry: CircuitRegistry;
  private autoAt = new Map<number, number>();
  private learnedAt = new Map<number, number>();
  private modeState: { mode: Exclude<TrackMapMode, 'auto'>; since: number; want: Exclude<TrackMapMode, 'auto'>; wantSince: number } | null = null;
  private labelDir = new Map<number, number>();
  private halo = new HaloCornerTracker();

  constructor(registry: CircuitRegistry = shared) { this.registry = registry; }

  trigger(on: boolean): void { this.on = on; }
  get visible(): boolean { return this.on; }

  /** Motion 패킷마다: 달리는 차의 (랩 거리, 월드 좌표)를 칸에 모은다. 피트레인 차는 피트 칸에 */
  learn(state: RaceState): void {
    const s = state.session;
    if (!s || !(s.trackLength > 0)) return;
    const o = this.registry.learned(s.trackId, s.trackLength);
    if (s.sector2LapDistanceStart > 0) { o.sector2 = s.sector2LapDistanceStart; o.sector3 = s.sector3LapDistanceStart; }
    if (s.marshalZones?.length) o.marshalStarts = s.marshalZones.map((z) => z.zoneStart);
    const before = filledOf(o);
    for (const c of state.cars) {
      const m = c.motion, lap = c.lap;
      if (!m || !lap || lap.resultStatus !== 2) continue;
      if (m.worldPositionX === 0 && m.worldPositionZ === 0) continue;
      const d = lap.lapDistance;
      if (!(d >= 0 && d < s.trackLength)) continue;
      const b = Math.min(TRACK_MAP.bins - 1, Math.floor((d / s.trackLength) * TRACK_MAP.bins));
      if (lap.pitStatus !== 0) {
        if (lap.driverStatus === 0 || o.pn[b]! >= 60) continue;
        o.px[b]! += m.worldPositionX; o.pz[b]! += m.worldPositionZ; o.pn[b]! += 1;
        continue;
      }
      if (o.n[b]! >= 200) continue; // 충분히 모인 칸은 그만 (뒤늦은 튐 방지)
      o.sx[b]! += m.worldPositionX; o.sz[b]! += m.worldPositionZ; o.n[b]! += 1;
    }
    const after = filledOf(o);
    // 저장: 칸이 새로 찼을 때, 또는 60초마다 (파일 쓰기는 엔진이 가끔 flush)
    const last = this.learnedAt.get(s.trackId) ?? -Infinity;
    if (after > before || (after >= TRACK_MAP.bins * TRACK_MAP.readyRatio && state.sessionTime - last > 60)) {
      this.learnedAt.set(s.trackId, state.sessionTime);
      this.registry.markLearned(s.trackId);
    }
  }

  private points(o: LearnedTrack, smooth = 0): { x: number; z: number }[] | null {
    if (filledOf(o) < o.bins * TRACK_MAP.readyRatio) return null;
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < o.bins; i++) pts.push(o.n[i]! ? { x: o.sx[i]! / o.n[i]!, z: o.sz[i]! / o.n[i]! } : { x: NaN, z: NaN });
    for (let i = 0; i < pts.length; i++) {
      if (!Number.isNaN(pts[i]!.x)) continue;
      let a = i - 1, b = i + 1;
      while (Number.isNaN(pts[(a + pts.length) % pts.length]!.x)) a--;
      while (Number.isNaN(pts[b % pts.length]!.x)) b++;
      const pa = pts[(a + pts.length) % pts.length]!, pb = pts[b % pts.length]!;
      const t = (i - a) / (b - a);
      pts[i] = { x: pa.x + (pb.x - pa.x) * t, z: pa.z + (pb.z - pa.z) * t };
    }
    let cur = pts;
    for (let k = 0; k < smooth; k++) {
      const N = cur.length;
      cur = cur.map((_, i) => { const a = cur[(i - 1 + N) % N]!, b = cur[i]!, c = cur[(i + 1) % N]!; return { x: (a.x + 2 * b.x + c.x) / 4, z: (a.z + 2 * b.z + c.z) / 4 }; });
    }
    return cur;
  }

  private learnedOf(state: RaceState): LearnedTrack | null {
    const s = state.session;
    if (!s || !(s.trackLength > 0)) return null;
    const c = this.registry.get(s.trackId);
    return c && Math.abs(c.trackLength - s.trackLength) <= 1 ? c.learned : null;
  }

  /** 지도 좌표 (회전·뒤집기·맞춤). style이 없으면 회전 없음 */
  geometryOf(o: LearnedTrack, L: number, style: Pick<TrackStyle, 'rotation' | 'mirror'> = { rotation: 0, mirror: false }, dataVersion = 0): MapGeometry | null {
    const raw = this.points(o, 1);
    if (!raw) return null;
    const rad = (style.rotation * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    // 화면 y = 월드 z. F1 25 월드 (x, z)를 위에서 보면 화면 좌표와 같은 손 방향이다: 스즈카·상하이 배운 중심선이 공식 지도와 뒤집기 없이 겹친다
    // (예전 y = -z는 지도가 위아래로 뒤집혀 보였다). → 회전(시계 방향) → 뒤집기
    const tf = (x: number, z: number) => { const X = x, Y = z; let rx = X * cos - Y * sin; const ry = X * sin + Y * cos; if (style.mirror) rx = -rx; return { x: rx, y: ry }; };
    const P = raw.map((p) => tf(p.x, p.z));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of P) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const inner = TRACK_MAP.box - TRACK_MAP.pad * 2;
    const k = inner / Math.max(maxX - minX, maxY - minY, 1); // 종횡비 유지
    const ox = TRACK_MAP.pad + (inner - (maxX - minX) * k) / 2, oy = TRACK_MAP.pad + (inner - (maxY - minY) * k) / 2;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    const fit = (p: { x: number; y: number }) => ({ x: r1(ox + (p.x - minX) * k), y: r1(oy + (p.y - minY) * k) });
    const pts = P.map(fit);
    const N = pts.length;
    const at = (d: number) => {
      const f = (wrapD(d, L) / L) * N - 0.5; // 칸 가운데 = 칸 평균 위치
      const i = Math.floor(f), t = f - i;
      const a = pts[((i % N) + N) % N]!, b = pts[(((i + 1) % N) + N) % N]!;
      return { x: r1(a.x + (b.x - a.x) * t), y: r1(a.y + (b.y - a.y) * t) };
    };
    return { pts, map: (x, z) => fit(tf(x, z)), at, L, key: `${dataVersion}|${style.rotation}|${style.mirror ? 1 : 0}|${filledOf(o)}` };
  }

  private geometry(state: RaceState, style?: Pick<TrackStyle, 'rotation' | 'mirror'>): MapGeometry | null {
    const o = this.learnedOf(state);
    const s = state.session;
    if (!o || !s) return null;
    return this.geometryOf(o, s.trackLength, style, this.registry.get(s.trackId)?.dataVersion ?? 0);
  }

  /** 배운 윤곽만 (1000 상자 좌표 문자열, 회전 없음). 지도를 켜지 않아도 헤일로 아래쪽 호가 쓴다 */
  outlinePath(state: RaceState): string | null {
    const g = this.geometry(state);
    return g ? g.pts.map((p) => `${p.x},${p.y}`).join(' ') : null;
  }

  /** 곡률 코너 감지 (추정). 공식 번호가 아님: 사용자 확정 전까지 '자동 후보' */
  detectCorners(o: LearnedTrack, L: number, opt: { maxRadius: number; joinM: number; minDeg: number } = TURN): CornerDef[] | null {
    const raw = this.points(o);
    if (!raw) return null;
    const N = raw.length, binM = L / N;
    const at = (i: number) => raw[((i % N) + N) % N]!;
    // 5칸 이동 평균으로 잡음 줄이기
    const pts = raw.map((_, i) => { let x = 0, z = 0; for (let k = -2; k <= 2; k++) { const p = at(i + k); x += p.x; z += p.z; } return { x: x / 5, z: z / 5 }; });
    const P = (i: number) => pts[((i % N) + N) % N]!;
    const head = pts.map((_, i) => Math.atan2(P(i + 1).z - P(i).z, P(i + 1).x - P(i).x));
    const wrap = (a: number) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    // 진행 방향 변화 (+ = 오른쪽: 월드 x·z는 화면 좌표와 같은 손 방향, 스즈카 T1·상하이 T1 오른쪽으로 확인). 지도 회전·뒤집기와 무관
    const turn = head.map((h, i) => wrap(head[(i + 1) % N]! - h));
    const thr = binM / opt.maxRadius;
    type Run = { s: number; e: number; sum: number; sign: number; peak: number; peakI: number };
    const runs: Run[] = [];
    let cur: Run | null = null;
    const close = () => { if (cur && Math.abs(cur.sum) * 180 / Math.PI >= opt.minDeg) runs.push(cur); cur = null; };
    // 출발선을 넘는 코너도 한 코너로: 곡률이 작은 칸에서 시작
    let i0 = 0;
    while (i0 < N && Math.abs(turn[i0]!) >= thr) i0++;
    for (let k = 0; k < N; k++) {
      const i = (i0 + k) % N;
      const t = turn[i]!;
      const sign = Math.sign(t);
      if (Math.abs(t) < thr) { if (cur && (k - cur.e) * binM > opt.joinM) close(); continue; }
      if (cur && sign !== cur.sign) close();
      if (!cur) cur = { s: k, e: k, sum: 0, sign, peak: 0, peakI: k };
      cur.e = k; cur.sum += t;
      if (Math.abs(t) > cur.peak) { cur.peak = Math.abs(t); cur.peakI = k; }
    }
    close();
    const toD = (k: number) => wrapD(((i0 + k) % N) * binM, L);
    const out = runs.map((r) => {
      const deg = Math.abs(r.sum) * 180 / Math.PI;
      const dir: CornerDir = r.sign > 0 ? 'RIGHT' : 'LEFT';
      const entry = toD(r.s), exit = wrapD(toD(r.e) + binM, L), apex = wrapD(toD(r.peakI) + binM / 2, L);
      return {
        id: `auto-${Math.round(apex / binM)}`, number: '', name: '', dir, autoDir: dir, entry, apex, exit,
        labelOffset: { dx: 0, dy: 0 }, labelPosition: 'auto' as const, haloEnabled: true, haloPreviewM: null, haloDisplayOverride: null,
        source: 'auto' as const, confidence: Math.round(Math.min(1, deg / 90) * 80) / 100,
      };
    }).sort((a, b) => a.apex - b.apex);
    out.forEach((c, i) => (c.number = String(i + 1)));
    return out;
  }

  /** 자동 코너를 배운 값이 바뀔 때만 다시 계산해 레지스트리에 둔다 */
  private refreshAuto(state: RaceState): void {
    const s = state.session;
    const o = this.learnedOf(state);
    if (!s || !o) return;
    const f = filledOf(o);
    if (this.autoAt.get(s.trackId) === f && this.registry.auto(s.trackId).length) return;
    const cs = this.detectCorners(o, s.trackLength);
    if (!cs) return;
    this.autoAt.set(s.trackId, f);
    this.registry.setAuto(s.trackId, cs);
  }

  /** 트랙맵·헤일로가 쓰는 코너 (사용자 확정 > 자동 후보) */
  circuitCorners(state: RaceState): CornerDef[] {
    const s = state.session;
    if (!s) return [];
    this.refreshAuto(state);
    return this.registry.corners(s.trackId);
  }

  /** 예전 API (테스트·헤일로): 자동 감지 코너를 숫자 번호·left/right로 */
  corners(state: RaceState): Corner[] | null {
    const s = state.session;
    const o = this.learnedOf(state);
    if (!s || !o) return null;
    const cs = this.detectCorners(o, s.trackLength);
    return cs ? cs.map((c) => ({ start: c.entry, end: c.exit, apex: c.apex, dir: c.dir === 'LEFT' ? 'left' : 'right', number: Number(c.number) })) : null;
  }

  /** 지금 코너, 아니면 TURN.aheadM 안의 다음 코너 (예전 API, 자동 감지 코너) */
  turnAt(state: RaceState, lapDistance: number): { number: number; dir: 'left' | 'right' } | null {
    const cs = this.corners(state);
    const L = state.session?.trackLength ?? 0;
    if (!cs || !cs.length || !(L > 0)) return null;
    const d = wrapD(lapDistance, L);
    for (const c of cs) if (inRange(d, wrapD(c.start - TURN.aheadM, L), c.end, L)) return { number: c.number, dir: c.dir };
    return null;
  }

  /** 코너 표시기 (사용자 2026-12-12 영상): 코너에 들어가기 조금 전부터 빠져나올 때까지 그 코너 번호. 코너 사이엔 null */
  cornerAt(state: RaceState, lapDistance: number): string | null {
    const cs = this.circuitCorners(state);
    const L = state.session?.trackLength ?? 0;
    if (!cs.length || !(L > 0)) return null;
    const d = wrapD(lapDistance, L);
    for (const c of cs) if (c.dir !== 'STRAIGHT' && inRange(d, wrapD(c.entry - CORNER_LABEL.beforeM, L), wrapD(c.exit + CORNER_LABEL.afterM, L), L)) return c.number;
    return null;
  }

  /**
   * 헤일로 TURN 칸 (트랙맵과 같은 코너 데이터). 지나는 코너가 있으면 그 코너, 없으면 다음 코너가 미리 보기 거리 안일 때.
   * 코너 경계에서 번호가 왕복하지 않게 HaloCornerTracker가 잡아 준다. 피트·차고·관전 대상 바뀜이면 처음부터.
   */
  haloTurn(state: RaceState, carIndex: number): HaloTurnVM | null {
    const s = state.session;
    const car = state.cars[carIndex];
    const lap = car?.lap;
    if (!s || !lap || !(s.trackLength > 0)) { this.halo.reset(); return null; }
    const style = effectiveStyle(this.registry.get(s.trackId)?.user.style);
    if (!style.haloCorner) return null;
    const corners = this.circuitCorners(state).filter((c) => c.haloEnabled && c.dir !== 'STRAIGHT');
    const off = lap.pitStatus !== 0 || lap.driverStatus === 0 || lap.resultStatus !== 2;
    const p = this.halo.update(carIndex, lap.lapDistance, s.trackLength, corners, off);
    if (!p.valid) return null;
    const names = this.registry.nameSet(s.trackId);
    const vm = (c: CornerDef, st: 'current' | 'approach', toEntry: number | null): HaloTurnVM => {
      const r = resolveCornerName(c, names);
      const name = r ? (style.cornerNameLang === 'ko' ? r.ko : r.en) : null;
      return {
      number: c.haloDisplayOverride || c.number, dir: haloDir(c.dir), ...(style.haloCornerName && name ? { name } : {}), title: style.haloCornerName && name ? name : `TURN ${c.haloDisplayOverride || c.number}`, state: st,
      toEntry: st === 'approach' && style.haloShowDistance && toEntry !== null ? Math.round(toEntry / 10) * 10 : null,
      auto: c.source === 'auto', icon: style.haloIcon, transition: style.haloTransition,
      };
    };
    const preview = (c: CornerDef) => c.haloPreviewM ?? style.haloPreviewM;
    // 지금 코너의 탈출 근처(남은 25% 이하)면 다음 코너를 미리 (haloShowNext)
    if (p.current) {
      const c = p.current;
      const len = ahead(c.entry, c.exit, s.trackLength) || 1, done = ahead(c.entry, wrapD(lap.lapDistance, s.trackLength), s.trackLength) / len;
      if (style.haloShowNext && p.next && done > 0.75 && p.toNext !== null && p.toNext <= Math.min(preview(p.next), 60)) return vm(p.next, 'approach', p.toNext);
      return vm(c, 'current', null);
    }
    if (p.next && p.toNext !== null && p.toNext <= preview(p.next)) return vm(p.next, 'approach', p.toNext);
    return null;
  }

  /** 자동 모드: 상황 → 모드. 바뀐 상황이 modeSettleSec 이어져야 바꾸고, 바꾼 뒤 modeHoldSec 유지 (자주 바뀌지 않게) */
  private pickMode(state: RaceState, style: TrackStyle, sit: Situation | null): Exclude<TrackMapMode, 'auto'> {
    if (style.mode !== 'auto') { this.modeState = null; return style.mode; }
    const t = state.sessionTime;
    const st = state.session?.sessionType ?? 0;
    const want: Exclude<TrackMapMode, 'auto'> = sit && (sit.neutral && sit.neutral !== 'FORMATION' || sit.segments.some((g) => g.flag === 'YELLOW')) ? 'raceControl'
      : st >= 1 && st <= 14 ? 'qualifying' : 'broadcast';
    const m = this.modeState;
    if (!m) { this.modeState = { mode: want, since: t, want, wantSince: t }; return want; }
    if (want !== m.want) { m.want = want; m.wantSince = t; }
    const urgent = want === 'raceControl'; // 레이스 통제는 기다리지 않는다 (지도의 깃발은 늘 바로 갱신)
    if (want !== m.mode && (urgent || (t - m.wantSince >= TRACK_MAP.modeSettleSec && t - m.since >= TRACK_MAP.modeHoldSec))) { m.mode = want; m.since = t; }
    if (t < m.since) { m.since = t; m.wantSince = t; }
    return m.mode;
  }

  build(state: RaceState, highlight: number | null, sit: Situation | null = null, opt: { disconnected?: boolean; battle?: number[]; force?: boolean; tracker?: boolean } = {}): TrackMapVM | null {
    if (!this.on && !opt.force && !opt.tracker) return null;
    const s = state.session;
    if (!s) return null;
    const circuit = this.registry.get(s.trackId);
    const style = effectiveStyle(circuit?.user.style);
    let g = this.geometry(state, style);
    if (!g) return null;
    // /tracker/ 전체 화면: 지도 좌표를 화면 px(1920×1080)로 옮긴다 (사용자 맞춤 값 또는 기본 배치). 크기 토큰은 TRACKER.zoom 배
    const calib = opt.tracker ? (circuit?.user.tracker ?? null) : null;
    if (opt.tracker) g = trackerGeometry(g, calib ?? TRACKER.defaultCalib);
    const corners = this.circuitCorners(state);
    const mode = this.pickMode(state, style, sit);
    // 화면 맞춤: 트랙이 방송 지도 상자(385×255)에 꽉 차게. upp = 화면 1px이 지도 몇 단위인지 (크기 토큰은 화면 px)
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    for (const q of g.pts) { bx0 = Math.min(bx0, q.x); bx1 = Math.max(bx1, q.x); by0 = Math.min(by0, q.y); by1 = Math.max(by1, q.y); }
    const SC = TRACK_MAP.screen;
    const upp = opt.tracker ? TRACKER.zoom : Math.max((bx1 - bx0) / (SC.w - 2 * SC.margin), (by1 - by0) / (SC.h - 2 * SC.margin), 0.05);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const fit = opt.tracker ? { x: 0, y: 0, w: TRACKER.w, h: TRACKER.h } : { x: r2((bx0 + bx1) / 2 - (SC.w * upp) / 2), y: r2((by0 + by1) / 2 - (SC.h * upp) / 2), w: r2(SC.w * upp), h: r2(SC.h * upp) };
    const p0 = g.at(0), p1 = g.at(g.L / TRACK_MAP.bins * 2);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy) || 1;
    // 출발선 (체커 띠): 트랙 폭보다 조금 길게
    const half = (style.lineWidth / 2 + 1.5) * upp;
    const nx = -dy / len * half, ny = dx / len * half;
    const focus = focusCarIndex(state, highlight);
    const battle = new Set(opt.battle ?? []);
    const live = !opt.disconnected;
    const cars: TrackMapCarVM[] = live ? state.cars
      .filter((c) => c.motion && c.lap && c.participant && c.lap.resultStatus === 2 && !(c.motion.worldPositionX === 0 && c.motion.worldPositionZ === 0)
        && (c.motionAt === undefined || c.motionAt === null || state.sessionTime - c.motionAt <= TRACK_MAP.staleCarSec) && c.lap.driverStatus !== 0)
      .sort((a, b) => b.lap!.carPosition - a.lap!.carPosition) // 앞 순위가 위에 그려지게
      .map((c) => {
        // 트랙 위 차는 랩 거리로 중심선에 붙인다 (월드 좌표는 선에서 조금 벗어나고 보간하면 코너 안쪽으로 질러감). 피트레인·차고만 월드 좌표
        const onTrack = c.lap!.pitStatus === 0 && Number.isFinite(c.lap!.lapDistance);
        const p = onTrack ? Math.round((wrapD(c.lap!.lapDistance, g.L) / g.L) * 1e5) / 1e5 : undefined;
        const q = onTrack ? g.at(c.lap!.lapDistance) : g.map(c.motion!.worldPositionX, c.motion!.worldPositionZ);
        return { carIndex: c.index, x: q.x, y: q.y, ...(p !== undefined ? { p } : {}), color: teamInfo(c.participant!.teamId).color, code: driverCode(c.participant!.name), position: c.lap!.carPosition, focus: c.index === focus, inPit: c.lap!.pitStatus !== 0, flying: c.lap!.driverStatus === 1, battle: battle.has(c.index), label: null };
      }) : [];
    // 지도 번호는 사용자가 확정한 코너만 (중계 지도는 공식 번호). 자동 후보는 설정·서킷 가이드·편집기 미리보기에서만
    // 코너 이름: 이름이 여러 코너를 덮으면(존스 시케인 T1·T2) 주행 순서로 처음 코너에만
    const nameSet = style.showCornerNames ? this.registry.nameSet(s.trackId) : null;
    const nameOf = new Map<CornerDef, string>();
    if (style.showCornerNames) {
      let prev: string | null = null;
      for (const c of [...corners].filter((x) => x.dir !== 'STRAIGHT').sort((a, b) => a.apex - b.apex)) {
        const r = resolveCornerName(c, nameSet);
        const t = r ? (style.cornerNameLang === 'ko' ? r.ko : r.en) : null;
        if (t && t !== prev) nameOf.set(c, t);
        prev = t;
      }
    }
    const cornerVM = corners.filter((c) => c.dir !== 'STRAIGHT' && (c.source !== 'auto' || style.showAutoCorners || mode === 'circuitGuide' || opt.force)).map((c) => {
        const a = g.at(c.apex), b = g.at(c.apex + 15), a0 = g.at(c.apex - 15);
        // 기본 번호 위치: 바깥쪽(굽는 반대쪽)으로 트랙 가장자리 + 글자 크기만큼 (화면 px → 지도 단위). labelOffset은 그 위에 더함 (판정과 무관)
        const tx = b.x - a0.x, ty = b.y - a0.y, tl = Math.hypot(tx, ty) || 1;
        const left = c.dir === 'LEFT' || c.dir === 'LEFT_RIGHT';
        const side = (left ? 1 : -1) * (style.mirror ? -1 : 1);
        const off = (style.lineWidth / 2 + style.cornerSize * 0.75 + 3) * upp;
        // 중계: 1번 코너만 'TURN 1' (TURN 작게 + 숫자 크게), 나머지는 숫자만
        return { id: c.id, label: c.number, prefix: c.number === '1' ? 'TURN' : null, x: a.x, y: a.y, lx: Math.round(a.x + (ty / tl) * off * side + c.labelOffset.dx), ly: Math.round(a.y - (tx / tl) * off * side + c.labelOffset.dy), dir: c.dir, auto: c.source === 'auto', ...(style.showCornerNames ? { name: nameOf.get(c) ?? null } : {}) };
      });
    const showCorners = style.showCorners || mode === 'circuitGuide';
    // 이름표가 코너 번호를 가리지 않게 번호 자리도 장애물로 (화면 px 추정: Display 글자 폭 ≈ 0.6em)
    const cornerBoxes = showCorners ? cornerVM.map((c) => {
      const cs = style.cornerSize * (c.prefix ? 1.5 : 1);
      const hw = ((c.label.length * 0.6 * cs + (c.prefix ? 5 * 0.6 * style.cornerSize : 0)) / 2 + 2) * upp, hh = (cs * 0.55 + 1) * upp;
      // 코너 이름 줄(번호 아래, 0.72배 글자)도 가리지 않게
      const nw = c.name ? (c.name.length * 0.6 * style.cornerSize * 0.72 / 2 + 2) * upp : 0, nh = c.name ? style.cornerSize * 1.6 * upp : 0;
      return { x0: c.lx - Math.max(hw, nw), y0: c.ly - hh, x1: c.lx + Math.max(hw, nw), y1: c.ly + hh + nh };
    }) : [];
    this.placeLabels(cars, style, mode, upp, cornerBoxes, { x0: fit.x, y0: fit.y, x1: fit.x + fit.w, y1: fit.y + fit.h });
    const o = this.learnedOf(state)!;
    // 피트레인: 배운 피트 칸이 이어진 곳만 (점 3개 이상)
    const pit: string[] = [];
    if (style.showPit) {
      let run: string[] = [];
      for (let i = 0; i <= o.bins; i++) {
        const k = i % o.bins;
        if (i < o.bins && o.pn[k]! >= 3) { const q = g.map(o.px[k]! / o.pn[k]!, o.pz[k]! / o.pn[k]!); run.push(`${q.x},${q.y}`); }
        else { if (run.length >= 3) pit.push(run.join(' ')); run = []; }
      }
    }
    const span = (a: number, b: number) => {
      const out: string[] = [];
      const n = Math.max(2, Math.ceil(ahead(a, b, g.L) / (g.L / TRACK_MAP.bins)) + 1);
      for (let i = 0; i <= n; i++) { const q = g.at(a + (ahead(a, b, g.L) * i) / n); out.push(`${q.x},${q.y}`); }
      return out.join(' ');
    };
    const sectors = [o.sector2, o.sector3].filter((d): d is number => d !== null && d > 0).map((d, i) => ({ n: i + 2, ...g.at(d) }));
    const zones = sit && style.showMarshalZones ? sit.zones.map((z) => {
      const u = circuit?.user.zones[String(z.index)];
      const mid = g.at(z.start + ahead(z.start, z.end, g.L) / 2);
      return { id: z.id, index: z.index, flag: z.flag, since: z.since, path: span(z.start, z.end), name: z.name, lx: mid.x + (u?.labelOffset?.dx ?? 0), ly: mid.y + (u?.labelOffset?.dy ?? 0) };
    }) : [];
    const segs = sit ? sit.segments.filter((sg) => (sg.flag === 'YELLOW' && style.showLocalYellowFlags) || (sg.flag === 'BLUE' && style.showBlueFlags)).map((sg) => {
      const mid = g.at(sg.start + ahead(sg.start, sg.end, g.L) / 2);
      return { id: sg.id, flag: sg.flag, path: span(sg.start, sg.end), name: style.showFlagLocationLabels ? sg.name : null, x: mid.x, y: mid.y };
    }) : [];
    const incidents = sit && style.showIncidentMarkers ? sit.incidents.filter((i) => !i.estimated || style.showEstimatedIncidents).map((i) => {
      const car = state.cars[i.carIndex];
      const q = car?.motion ? g.map(car.motion.worldPositionX, car.motion.worldPositionZ) : g.at(i.distance);
      return { id: i.id, x: q.x, y: q.y, code: i.code, kind: i.kind, estimated: i.estimated, confidence: i.confidence, ended: i.endedAt !== null };
    }) : [];
    return {
      trackId: s.trackId,
      key: g.key,
      path: g.pts.map((p) => `${p.x},${p.y}`).join(' '),
      pit,
      startLine: { x1: p0.x - nx, y1: p0.y - ny, x2: p0.x + nx, y2: p0.y + ny },
      direction: { x: g.at(g.L * 0.04).x, y: g.at(g.L * 0.04).y, angle: Math.round(Math.atan2(g.at(g.L * 0.045).y - g.at(g.L * 0.035).y, g.at(g.L * 0.045).x - g.at(g.L * 0.035).x) * 180 / Math.PI) },
      sectors,
      corners: cornerVM,
      drs: this.registry.drs(s.trackId).map((z) => span(z.start, z.end)),
      zones,
      flags: segs,
      neutral: sit && ((sit.neutral === 'SC' && style.showSafetyCarStatus) || (sit.neutral === 'VSC' && style.showVirtualSafetyCarStatus) || sit.neutral === 'RED') ? sit.neutral : null,
      stale: !!sit?.stale,
      incidents,
      mode,
      upp: r2(upp),
      fit,
      style: {
        lineStyle: style.lineStyle,
        lineWidth: style.lineWidth, lineColor: style.lineColor, lineOpacity: style.lineOpacity, pitColor: style.pitColor, markerSize: style.markerSize, labelSize: style.labelSize,
        highlight: style.highlight, showCorners: style.showCorners || mode === 'circuitGuide', cornerSize: style.cornerSize, showSectors: style.showSectors || mode === 'circuitGuide',
        showDrs: style.showDrs || mode === 'circuitGuide', showDirection: style.showDirection || mode === 'circuitGuide', interpolationMs: style.interpolationMs, reveal: style.reveal,
        yellowColor: style.yellowZoneColor, yellowWidth: style.yellowZoneWidth, yellowOpacity: style.yellowZoneOpacity, yellowGlow: style.yellowZoneGlow,
        flagEnterMs: style.flagEnterDurationMs, flagExitMs: style.flagExitDurationMs, greenFlash: style.showGreenFlagTransition,
      },
      cars,
    };
  }

  /**
   * 이름표 자리: 차 점(실제 위치)은 그대로 두고 이름표만 8방향 중 빈 자리에. 우선순위 = 비추는 차 > 배틀 > 선두 > 순위.
   * 지난 프레임 자리를 먼저 써서 떨림을 막는다. 자리가 없으면 숨김 (비추는 차는 더 멀리 + 연결선).
   */
  private placeLabels(cars: TrackMapCarVM[], st: TrackStyle, mode: string, upp: number, obstacles: { x0: number; y0: number; x1: number; y1: number }[] = [], bounds: { x0: number; y0: number; x1: number; y1: number } | null = null): void {
    const want = (c: TrackMapCarVM) => {
      if (mode === 'minimal' || st.labels === 'none') return c.focus;
      if (st.labels === 'focus') return c.focus;
      if (st.labels === 'priority' || mode === 'battle') return c.focus || c.battle || c.position === 1;
      if (mode === 'qualifying') return c.focus || c.flying;
      return true;
    };
    const order = [...cars].sort((a, b) => Number(b.focus) - Number(a.focus) || Number(b.battle) - Number(a.battle) || a.position - b.position);
    // 중계 이름표 (아부다비 실측): 검은 상자 높이 ≈ 글자 크기(24), 세 글자 폭 ≈ 80, 아래 팀 색 줄 3px. 화면 px → 지도 단위(upp)
    const w = (c: TrackMapCarVM) => (c.code.length * st.labelSize * 0.68 + st.labelSize * 1.25) * upp, h = (st.labelSize + 3) * upp;
    const dotR = (st.markerSize / 2 + 1) * upp;
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = cars.map((c) => ({ x0: c.x - dotR, y0: c.y - dotR, x1: c.x + dotR, y1: c.y + dotR }));
    const hit = (b: { x0: number; y0: number; x1: number; y1: number }) => boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
      || obstacles.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
      // 지도 상자 밖으로 나가는 자리는 안 씀 (이름표가 화면의 다른 그래픽 쪽으로 튀어나가지 않게)
      || (bounds !== null && (b.x0 < bounds.x0 || b.x1 > bounds.x1 || b.y0 < bounds.y0 - 20 * upp || b.y1 > bounds.y1 + 20 * upp));
    const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const;
    const seen = new Set<number>();
    for (const c of order) {
      seen.add(c.carIndex);
      if (!want(c)) continue;
      const W = w(c), r = (st.markerSize / 2 + 4) * upp;
      const boxAt = (k: number, far = 1) => {
        const [ux, uy] = DIRS[k]!;
        const cx = c.x + ux * (r * far + W / 2) * (ux !== 0 ? 1 : 0), cy = c.y + uy * (r * far + h / 2);
        return { x: Math.round(cx), y: Math.round(cy), b: { x0: cx - W / 2, y0: cy - h / 2, x1: cx + W / 2, y1: cy + h / 2 } };
      };
      const self = cars.indexOf(c);
      const saved = boxes[self]!;
      boxes[self] = { x0: 0, y0: 0, x1: 0, y1: 0 }; // 자기 점과는 안 겹침
      const prev = this.labelDir.get(c.carIndex);
      const tries = prev !== undefined ? [prev, ...DIRS.keys()] : [...DIRS.keys()];
      let placed: { x: number; y: number; b: { x0: number; y0: number; x1: number; y1: number } } | null = null, dirK = -1, farUsed = 1;
      if (st.labelCollision === 'off') { placed = boxAt(prev ?? 0); dirK = prev ?? 0; }
      else for (const k of st.labelCollision === 'hide' ? [prev ?? 0] : tries) { const p = boxAt(k); if (!hit(p.b)) { placed = p; dirK = k; break; } }
      // 비추는 차는 늘 보여야 하므로 더 멀리(점 반지름 2.5·4배)까지 빈 자리를 찾고, 그래도 없으면 위로
      if (!placed && c.focus) for (const far of [2.5, 4]) { for (const k of DIRS.keys()) { const p = boxAt(k, far); if (!hit(p.b)) { placed = p; dirK = k; farUsed = far; break; } } if (placed) break; }
      if (!placed && c.focus) { placed = boxAt(0, 4); dirK = 0; farUsed = 4; }
      boxes[self] = saved;
      if (!placed) { c.label = null; continue; }
      this.labelDir.set(c.carIndex, dirK);
      boxes.push(placed.b);
      c.label = { x: placed.x, y: placed.y, leader: farUsed > 1 };
    }
    for (const k of this.labelDir.keys()) if (!seen.has(k)) this.labelDir.delete(k);
  }
}
