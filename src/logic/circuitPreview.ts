/**
 * 서킷 편집기용 계산 (서버 API가 부른다). 편집 중인 값(draft)은 저장하지 않고 임시 레지스트리에서만 쓴다:
 * 미리보기는 실제 트랙맵·헤일로·트랙 상황 엔진과 같은 코드로 그려서, 편집기에서 본 것과 방송 화면이 같게 한다.
 */
import { createRaceState, type RaceState } from '../state/raceState.ts';
import type { HaloTurnVM, TrackMapVM } from '../viewmodel/types.ts';
import { CircuitRegistry, sanitizeUser, validateCorners, wrapD, type CircuitFile, type CircuitUser, type CornerDef, type Issue } from './circuits.ts';
import { TrackMapDirector, TRACK_MAP } from './trackMap.ts';
import { TrackSituationEngine, type Situation, type ZoneFlagState } from './trackSituation.ts';
import { TRACK_STYLE, effectiveStyle } from './trackStyle.ts';
import { presetOf } from './circuitPresets.ts';
import { defaultDirectionSet, directionSetList } from './cornerDirectionDb.ts';
import { CORNER_NAME_KIND_LABEL } from './cornerNames.ts';

export interface CircuitSummary {
  trackId: number; id: string; name: string; layout: string; trackLength: number;
  /** 배운 중심선 칸 비율 (0~1). 0.9 이상이면 지도가 나온다 */
  learned: number; pit: number; userCorners: number | null; autoCorners: number; updatedAt: string | null; live: boolean;
}

const filled = (c: CircuitFile) => (c.learned ? c.learned.n.filter((v) => v > 0).length / c.learned.bins : 0);

export function listCircuits(reg: CircuitRegistry, live: RaceState | null): CircuitSummary[] {
  const liveId = live?.session?.trackId ?? null;
  return reg.list().map((c) => ({
    trackId: c.trackId, id: c.id, name: c.name, layout: c.layout, trackLength: Math.round(c.trackLength),
    learned: Math.round(filled(c) * 100) / 100, pit: c.learned ? c.learned.pn.filter((v) => v >= 3).length : 0,
    userCorners: c.user.corners ? c.user.corners.length : null, autoCorners: reg.auto(c.trackId).length, updatedAt: c.user.updatedAt, live: c.trackId === liveId,
  }));
}

/** 실제 세션이 없을 때 배운 값으로 만든 가짜 상태 (미리보기 전용) */
function stateFor(c: CircuitFile, live: RaceState | null, useLive: boolean): RaceState {
  if (useLive && live?.session?.trackId === c.trackId) {
    const st = createRaceState();
    st.session = { ...live.session };
    st.sessionTime = live.sessionTime; st.sessionUID = live.sessionUID; st.sessionPacketAt = live.sessionTime;
    st.cars = live.cars;
    st.events = live.events;
    st.redFlag = live.redFlag;
    return st;
  }
  const o = c.learned;
  const st = createRaceState();
  st.sessionUID = 1n; st.sessionTime = 100; st.sessionPacketAt = 100;
  st.session = {
    trackId: c.trackId, trackLength: c.trackLength, sessionType: 10, safetyCarStatus: 0,
    marshalZones: (o?.marshalStarts ?? []).map((zoneStart) => ({ zoneStart, zoneFlag: 0 })),
    sector2LapDistanceStart: o?.sector2 ?? 0, sector3LapDistanceStart: o?.sector3 ?? 0,
  } as unknown as RaceState['session'];
  return st;
}

/** 랩 거리 → 배운 중심선 월드 좌표 */
function worldAt(c: CircuitFile, d: number): { x: number; z: number } | null {
  const o = c.learned;
  if (!o) return null;
  const f = (wrapD(d, c.trackLength) / c.trackLength) * o.bins - 0.5;
  const i = Math.floor(f), t = f - i;
  const pt = (k: number) => { const j = ((k % o.bins) + o.bins) % o.bins; return o.n[j]! ? { x: o.sx[j]! / o.n[j]!, z: o.sz[j]! / o.n[j]! } : null; };
  const a = pt(i), b = pt(i + 1);
  if (!a || !b) return a ?? b;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function tempRegistry(c: CircuitFile, user: CircuitUser): { reg: CircuitRegistry; dir: TrackMapDirector } {
  const reg = new CircuitRegistry();
  reg.importCircuit(JSON.parse(JSON.stringify({ ...c, user })) as CircuitFile);
  return { reg, dir: new TrackMapDirector(reg) };
}

/** 편집기가 그리는 기본 데이터: 중심선(회전 없음 지도 좌표, 칸 = 랩 거리), 피트, 섹터, 마샬 구간, 자동·사용자 코너 */
export function circuitDetail(reg: CircuitRegistry, trackId: number, live: RaceState | null) {
  const c = reg.get(trackId);
  if (!c) return null;
  const { dir } = tempRegistry(c, c.user);
  const g = c.learned ? dir.geometryOf(c.learned, c.trackLength) : null;
  const auto = c.learned ? dir.detectCorners(c.learned, c.trackLength) ?? [] : [];
  const st = stateFor(c, live, true);
  const zs = st.session?.marshalZones ?? [];
  const starts = zs.map((z, index) => ({ index, start: z.zoneStart * c.trackLength })).sort((a, b) => a.start - b.start);
  const zones = starts.map((z, i) => ({ index: z.index, start: Math.round(z.start), end: Math.round(starts[(i + 1) % starts.length]!.start) }));
  const pit: { x: number; y: number; d: number }[] = [];
  if (g && c.learned) for (let i = 0; i < c.learned.bins; i++) if (c.learned.pn[i]! >= 3) pit.push({ ...g.map(c.learned.px[i]! / c.learned.pn[i]!, c.learned.pz[i]! / c.learned.pn[i]!), d: Math.round(((i + 0.5) * c.trackLength) / c.learned.bins) });
  // 편집기 기본 목록: 공식 지도 기본값이 있으면 그것, 없으면 곡률 자동 후보. 트랙별 코너 번호·방향 데이터를 입힌 값
  const preset = reg.preset(trackId);
  const applied = reg.defaults(trackId, auto);
  const base = applied.corners;
  const effective = c.user.corners ?? base;
  const set = reg.directionSet(trackId);
  const dirIssues: Issue[] = [];
  if (set && applied.mode === 'mismatch' && applied.count) dirIssues.push({ level: 'warn', message: `자동 후보 ${applied.count.have}개, ${set.nameKo} 데이터 ${applied.count.want}개라 번호·방향 데이터를 입히지 않았습니다 (코너를 고치면 그대로 씁니다)` });
  if (set && applied.unknown.length) dirIssues.push({ level: 'warn', message: `방향 데이터에 없는 번호: ${applied.unknown.map((n) => `T${n}`).join(', ')}` });
  if (set && c.user.corners) {
    const diff = c.user.corners.filter((x) => { const d = set.turns.find(([n]) => n === x.number) ?? set.supplemental.find(([n]) => n === x.number); return d && (x.dir === 'LEFT' || x.dir === 'RIGHT') && x.dir !== (d[1] === 'L' ? 'LEFT' : 'RIGHT'); });
    if (diff.length) dirIssues.push({ level: 'warn', message: `사용자 방향이 ${set.nameKo} 데이터와 다름: ${diff.map((x) => `T${x.number}`).join(', ')} (사용자 값이 먼저)` });
  }
  return {
    trackId: c.trackId, id: c.id, name: c.name, layout: c.layout, game: c.game, trackLength: c.trackLength, dataVersion: c.dataVersion, source: c.source,
    learned: Math.round(filled(c) * 100) / 100, ready: !!g, live: live?.session?.trackId === trackId,
    center: g ? g.pts.map((p, i) => ({ x: p.x, y: p.y, d: Math.round(((i + 0.5) * c.trackLength) / TRACK_MAP.bins) })) : null,
    pit, sectors: [c.learned?.sector2 ?? null, c.learned?.sector3 ?? null], zones,
    autoCorners: base, presetMap: preset ? presetOf(trackId)?.map ?? null : null, presetShiftM: preset ? Math.round((reg.presetShift(trackId) ?? 0) * c.trackLength) : null, user: c.user, globalStyle: TRACK_STYLE, style: effectiveStyle(c.user.style),
    issues: [...validateCorners(effective, c.trackLength), ...dirIssues],
    directions: {
      key: set?.key ?? null, name: set?.nameKo ?? null, verification: set?.verification ?? null, note: set?.note ?? null,
      pick: c.user.directionSet === undefined ? 'default' : c.user.directionSet ?? 'none',
      defaultKey: defaultDirectionSet(trackId)?.key ?? null, mode: applied.mode, changed: applied.changed,
      sets: directionSetList(),
      nameKinds: CORNER_NAME_KIND_LABEL,
    },
  };
}

export interface PreviewRequest {
  user?: unknown;
  /** 테스트 차 랩 거리 (m). 없으면 테스트 차 없음 */
  distance?: number | null;
  simFlags?: Record<string, ZoneFlagState>;
  simNeutral?: Situation['neutral'];
  /** 실제 세션이 같은 트랙이면 실제 차·깃발을 함께 */
  useLive?: boolean;
}

const FLAGS: ZoneFlagState[] = ['UNKNOWN', 'NONE', 'GREEN', 'BLUE', 'YELLOW'];

/** 편집 중인 값으로 트랙맵·헤일로·황색기 메시지를 계산 (저장 안 함) */
export function previewCircuit(reg: CircuitRegistry, trackId: number, req: PreviewRequest, live: RaceState | null):
  { trackMap: TrackMapVM | null; halo: HaloTurnVM | null; corner: string | null; message: Situation['message']; zones: { index: number; name: string; flag: string; nameSource: string }[]; issues: Issue[] } | null {
  const c = reg.get(trackId);
  if (!c) return null;
  const { user, issues } = req.user !== undefined ? sanitizeUser(req.user, c.trackLength) : { user: c.user, issues: [] as Issue[] };
  const { reg: tmp, dir } = tempRegistry(c, user);
  const st = stateFor(c, live, !!req.useLive);
  const TEST = 21;
  const d = typeof req.distance === 'number' && Number.isFinite(req.distance) ? wrapD(req.distance, c.trackLength) : null;
  const w = d !== null ? worldAt(c, d) : null;
  if (d !== null && w) {
    if (st.cars === live?.cars) st.cars = st.cars.map((x) => ({ ...x }));
    const car = st.cars[TEST]!;
    st.cars[TEST] = {
      ...car,
      participant: { name: 'TEST', teamId: 255, raceNumber: 0 } as unknown as RaceState['cars'][number]['participant'],
      lap: { carPosition: 1, resultStatus: 2, driverStatus: 1, pitStatus: 0, lapDistance: d, currentLapNum: 1 } as unknown as RaceState['cars'][number]['lap'],
      motion: { worldPositionX: w.x, worldPositionZ: w.z } as unknown as RaceState['cars'][number]['motion'],
      motionAt: st.sessionTime,
    };
  }
  const simFlags: Record<number, ZoneFlagState> | undefined = req.simFlags ? Object.fromEntries(Object.entries(req.simFlags).filter(([k, v]) => /^\d{1,2}$/.test(k) && FLAGS.includes(v)).map(([k, v]) => [Number(k), v])) : undefined;
  const corners = dir.circuitCorners(st).filter((x: CornerDef) => x.dir !== 'STRAIGHT');
  const sit = new TrackSituationEngine().update(st, {
    corners, cornersVerified: !!user.corners || !!tmp.preset(trackId), zoneNames: user.zones, disconnected: false, sessionPacketAt: st.sessionTime,
    simFlags: simFlags ?? (req.useLive ? undefined : {}), simNeutral: req.simNeutral,
  });
  const vm = dir.build(st, d !== null ? TEST : null, sit, { force: true });
  if (vm && d !== null) for (const car of vm.cars) if (car.carIndex === TEST) { car.color = '#ffffff'; car.code = 'TEST'; }
  void tmp;
  return {
    trackMap: vm,
    halo: d !== null ? dir.haloTurn(st, TEST) : null,
    corner: d !== null ? dir.cornerAt(st, d) : null,
    message: sit.message,
    zones: sit.zones.map((z) => ({ index: z.index, name: z.name, flag: z.flag, nameSource: z.nameSource })),
    issues,
  };
}
