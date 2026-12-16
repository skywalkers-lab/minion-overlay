/**
 * 트랙맵·서킷 테스트용 가상 트랙 (실제 서킷을 본뜨지 않은 단순 도형).
 * 거북이 방식: 직선 len m, 또는 반지름 r로 각 ang(라디안, + = 왼쪽) 만큼 돈다. 점은 2m 간격, 랩 거리 = 누적 길이.
 */
import { createRaceState, type RaceState } from '../src/state/raceState.ts';
import { CircuitRegistry, type CornerDef } from '../src/logic/circuits.ts';
import { TrackMapDirector } from '../src/logic/trackMap.ts';

export interface Track { pts: { x: number; z: number }[]; L: number }

export function turtle(steps: ([number] | [number, number])[]): Track {
  const pts: { x: number; z: number }[] = [];
  const step = 2;
  let x = 0, z = 0, h = 0;
  for (const s of steps) {
    const len = s[0], ang = s[1] ?? 0;
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i++) {
      pts.push({ x, z });
      const dh = ang / n;
      x += Math.cos(h + dh / 2) * (len / n); z += Math.sin(h + dh / 2) * (len / n); h += dh;
    }
  }
  return { pts, L: pts.length * step };
}

/** 경기장 모양: 직선 → 왼쪽 헤어핀 → 직선(오른쪽-왼쪽-오른쪽 시케인) → 왼쪽 헤어핀 */
export function stadium(): Track {
  const R = 100;
  return turtle([[1000], [Math.PI * R, Math.PI], [300], [Math.PI / 6 * 60, -Math.PI / 6], [20], [Math.PI / 3 * 60, Math.PI / 3], [20], [Math.PI / 6 * 60, -Math.PI / 6], [680], [Math.PI * R, Math.PI]]);
}

/** 8자 (입체 교차): 랩 거리 L/4와 3L/4 근처가 화면상 같은 점을 지난다 */
export function figureEight(): Track {
  const pts: { x: number; z: number }[] = [];
  const N = 3000;
  for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2; pts.push({ x: 900 * Math.sin(t), z: 450 * Math.sin(t) * Math.cos(t) }); }
  // 호 길이로 다시 매기기
  const cum = [0];
  for (let i = 1; i < N; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.z - pts[i - 1]!.z));
  const L = cum[N - 1]! + Math.hypot(pts[0]!.x - pts[N - 1]!.x, pts[0]!.z - pts[N - 1]!.z);
  const out: { x: number; z: number }[] = [];
  const M = Math.round(L / 2);
  let j = 0;
  for (let k = 0; k < M; k++) {
    const want = (k / M) * L;
    while (j < N - 1 && cum[j + 1]! < want) j++;
    const a = pts[j]!, b = pts[(j + 1) % N]!, seg = (j + 1 < N ? cum[j + 1]! : L) - cum[j]!;
    const t = seg > 0 ? (want - cum[j]!) / seg : 0;
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return { pts: out, L: M * 2 };
}

export function sessionState(trackId: number, L: number, extra: Record<string, unknown> = {}): RaceState {
  const st = createRaceState();
  st.sessionUID = 7n; st.sessionTime = 100; st.sessionPacketAt = 100;
  st.session = { trackId, trackLength: L, sessionType: 15, safetyCarStatus: 0, marshalZones: [], sector2LapDistanceStart: L * 0.33, sector3LapDistanceStart: L * 0.66, ...extra } as unknown as RaceState['session'];
  return st;
}

/** 트랙 점마다 차 한 대를 지나가게 해서 중심선을 배운다 */
export function learn(d: TrackMapDirector, t: Track, trackId = 90): void {
  const n = t.pts.length;
  const st = sessionState(trackId, t.L);
  for (let i = 0; i < n; i++) {
    const car = st.cars[0]!;
    car.motion = { worldPositionX: t.pts[i]!.x, worldPositionZ: t.pts[i]!.z } as RaceState['cars'][number]['motion'];
    car.lap = { lapDistance: (i / n) * t.L, pitStatus: 0, resultStatus: 2, driverStatus: 1 } as RaceState['cars'][number]['lap'];
    d.learn(st);
  }
}

export function learnedDirector(t: Track, trackId = 90): { reg: CircuitRegistry; dir: TrackMapDirector } {
  const reg = new CircuitRegistry();
  const dir = new TrackMapDirector(reg);
  learn(dir, t, trackId);
  return { reg, dir };
}

export function corner(id: string, number: string, entry: number, apex: number, exit: number, dir: CornerDef['dir'] = 'LEFT', more: Partial<CornerDef> = {}): CornerDef {
  return { id, number, name: '', dir, autoDir: dir, entry, apex, exit, labelOffset: { dx: 0, dy: 0 }, labelPosition: 'auto', haloEnabled: true, haloPreviewM: null, haloDisplayOverride: null, source: 'user', confidence: 1, ...more };
}

/** 차 한 대를 랩 거리 d에 둔다 (Motion 좌표는 배운 트랙 점) */
export function placeCar(st: RaceState, t: Track, idx: number, d: number, more: Record<string, unknown> = {}): void {
  const i = Math.floor((((d % t.L) + t.L) % t.L) / t.L * t.pts.length);
  const car = st.cars[idx]!;
  car.motion = { worldPositionX: t.pts[i]!.x, worldPositionZ: t.pts[i]!.z } as RaceState['cars'][number]['motion'];
  car.motionAt = st.sessionTime;
  car.participant = { name: `DRIVER${idx}`, teamId: idx % 10, raceNumber: idx + 1 } as RaceState['cars'][number]['participant'];
  car.lap = { lapDistance: d, pitStatus: 0, resultStatus: 2, driverStatus: 4, carPosition: idx + 1, ...more } as unknown as RaceState['cars'][number]['lap'];
}
