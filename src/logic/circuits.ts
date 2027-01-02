/**
 * 공통 서킷 데이터 (Circuit Registry). 2026-12-16 'Track Map & Halo Graphics Enhancement'.
 *
 * 트랙맵·헤일로 코너·코너 표시기·황색기 위치 이름이 모두 여기서 코너를 읽는다 (예전에는 각자 trackMap.corners() 추정값).
 * 서킷 하나 = 게임 트랙 ID 하나 (역방향 레이아웃 39·40·41은 ID가 따로라 데이터도 따로).
 *
 * 데이터는 세 층으로 나눈다:
 * - learned: 게임 텔레메트리로 배운 값 (중심선 월드 좌표를 랩 거리 칸마다, 피트레인, 섹터 경계, 마샬 구간 시작). 자동으로 갱신된다
 * - auto: learned 중심선의 곡률로 찾은 코너 후보 (추정, 공식 번호가 아님). 다시 계산될 수 있다
 * - preset: 공식 서킷 지도에서 읽은 기본 코너·직선 모드 구간 (circuitPresets.ts). 사용자 값이 없을 때 자동 후보보다 먼저
 * - directions: 트랙별 공식 코너 번호·방향 데이터 (cornerDirections.ts). 기본 코너(지도·자동)에 번호·방향을 입힌다
 * - user: 사용자가 편집기에서 확정한 값 (코너 목록, 지도 표시, 헤일로, 마샬 구간 이름, DRS 구간). 자동 갱신·업데이트가 건드리지 않는다
 * 저장: <assets>/circuits/<trackId>.json (설정 묶음 파일 백업에도 들어간다).
 */
import fs from 'node:fs';
import path from 'node:path';
import { trackInfo } from '../shared/tracks.ts';
import { sanitizeStyle, type TrackStyle } from './trackStyle.ts';
import { alignPresetShift, presetCorners, presetOf, presetZones } from './circuitPresets.ts';
import { applyDirectionSet, type AppliedDirections, type CornerDirectionSet } from './cornerDirections.ts';
import { isDirectionKey, nameSetByKey, resolveDirectionSet } from './cornerDirectionDb.ts';
import type { CornerNameSet } from './cornerNames.ts';

export type CornerDir = 'LEFT' | 'RIGHT' | 'LEFT_RIGHT' | 'RIGHT_LEFT' | 'STRAIGHT' | 'CUSTOM' | 'UNKNOWN';
export const CORNER_DIRS: CornerDir[] = ['LEFT', 'RIGHT', 'LEFT_RIGHT', 'RIGHT_LEFT', 'STRAIGHT', 'CUSTOM', 'UNKNOWN'];

export interface CornerDef {
  /** 내부 식별자 (번호를 바꿔도 그대로) */
  id: string;
  /** 표시 번호 ('4', '4A' 등) */
  number: string;
  /** 사용자가 적은 이름 (빈 값 = 코너 이름 데이터를 따른다, cornerNames.ts) */
  name: string;
  /** 사용자가 적은 한국어 이름 (선택) */
  nameKo?: string;
  /** 이름을 보이지 않음 (데이터 이름도 숨기고 TURN N) */
  hideName?: boolean;
  dir: CornerDir;
  /** 곡률로 계산한 방향 (참고용). dir과 다르면 dir(사용자)이 먼저 */
  autoDir: CornerDir;
  /** 랩 거리 (m). 출발선을 넘는 코너는 entry > exit 가능 (순환) */
  entry: number;
  apex: number;
  exit: number;
  /** 지도 위 번호 위치: 정점에서 화면 방향으로 얼마나 떨어뜨릴지 (지도 상자 1000 기준). 판정과 무관 */
  labelOffset: { dx: number; dy: number };
  labelPosition: 'auto' | 'manual';
  haloEnabled: boolean;
  /** 이 코너만 다른 미리보기 거리 (null = 전역) */
  haloPreviewM: number | null;
  /** 헤일로에 번호 대신 보일 글자 (null = 번호) */
  haloDisplayOverride: string | null;
  /** auto = 곡률 자동 후보, preset = 공식 지도 기본값, user = 사용자 확정 */
  source: 'auto' | 'preset' | 'user';
  /** 0~1. 자동 감지는 꺾인 각·길이로 매긴다, 사용자 확정 = 1 */
  confidence: number;
}

export interface DrsZone { id: string; detection: number | null; start: number; end: number }

export interface LearnedTrack {
  bins: number;
  /** 칸별 월드 좌표 합과 개수 (중심선 = 합/개수). 칸 i = 랩 거리 [i, i+1) × trackLength / bins */
  sx: number[]; sz: number[]; n: number[];
  /** 피트레인 (pitStatus > 0 차의 좌표, 같은 랩 거리 칸) */
  px: number[]; pz: number[]; pn: number[];
  sector2: number | null;
  sector3: number | null;
  /** 마샬 구간 시작 (0~1, UDP m_zoneStart) */
  marshalStarts: number[];
}

export interface CircuitUser {
  /** null = 자동 감지 코너를 쓴다. 한 번 편집하면 목록 전체가 사용자 것 */
  corners: CornerDef[] | null;
  style: Partial<TrackStyle>;
  /** 마샬 구간별 방송 이름·라벨 위치 (키 = 원본 인덱스) */
  zones: Record<string, { name?: string; labelOffset?: { dx: number; dy: number }; showNumber?: boolean }>;
  drs: DrsZone[];
  /** /tracker/ 전체 화면: 지도(1000 상자)를 배경 그림 위에 맞춘 값. x,y = 지도 가운데가 놓일 화면 px(1920×1080), scale = 화면 px/지도 단위, rot = 도, mirror = 좌우 뒤집기. null = 기본 배치 */
  tracker?: TrackerCalib | null;
  /**
   * 코너 방향 데이터 사용자 지정 매핑 (cornerDirections.ts 데이터 키). 없으면 트랙 ID 기준 기본, null이면 쓰지 않음.
   * 트랙 ID가 확인되지 않은 서킷(세팡 모드)이나 게임 번호가 다른 서킷에서 고른다
   */
  directionSet?: string | null;
  /** 지도 좌표 판. 2 = 화면 y = 월드 z (2026-12-18). 없으면 예전(y = -z)에 맞춘 회전·뒤집기라 읽을 때 바꾼다 */
  frame?: 2;
  updatedAt: string | null;
}
export interface TrackerCalib { x: number; y: number; scale: number; rot: number; mirror: boolean }

export function sanitizeTracker(raw: unknown): TrackerCalib | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { x: r2(n(r.x, -2000, 4000, 1100)), y: r2(n(r.y, -2000, 3000, 560)), scale: Math.round(n(r.scale, 0.05, 10, 1) * 10000) / 10000, rot: r2(((n(r.rot, -3600, 3600, 0) % 360) + 360) % 360), mirror: r.mirror === true };
}

export interface CircuitFile {
  schema: 1;
  /** 안정 식별자 (트랙 ID 기반) */
  id: string;
  trackId: number;
  name: string;
  layout: string;
  game: string;
  packetFormat: number;
  trackLength: number;
  /** 배운 데이터 버전 (갱신마다 +1) */
  dataVersion: number;
  source: 'telemetry' | 'import';
  learned: LearnedTrack | null;
  user: CircuitUser;
}

export const CIRCUIT_BINS = 360;

export function circuitId(trackId: number): string {
  const t = trackInfo(trackId);
  const base = t ? t.city.normalize('NFD').replace(/[^\w ]/g, '').toLowerCase().replace(/\s+/g, '-') : `track-${trackId}`;
  return `${base}-${trackId}`;
}

export function layoutOf(trackId: number): string {
  return trackId === 39 || trackId === 40 || trackId === 41 ? 'Reverse' : 'Grand Prix';
}

export function emptyUser(): CircuitUser { return { corners: null, style: {}, zones: {}, drs: [], frame: 2, updatedAt: null }; }

/**
 * 예전 지도(화면 y = -z, 위아래 뒤집힘)에 맞춰 둔 회전·뒤집기를 새 좌표(y = z)에서 같은 화면이 되게 바꾼다.
 * 트래커: 뒤집기 → 회전 순서라 rot + 180, 뒤집기 반대. 트랙맵 모양: 회전 → 뒤집기 순서라 180 - rot, 뒤집기 반대.
 */
export function migrateFrame(u: CircuitUser): CircuitUser {
  if (u.frame === 2) return u;
  const out: CircuitUser = { ...u, frame: 2 };
  if (u.tracker) out.tracker = { ...u.tracker, rot: (u.tracker.rot + 180) % 360, mirror: !u.tracker.mirror };
  if (u.style.rotation !== undefined || u.style.mirror !== undefined) {
    const rot = u.style.rotation ?? 0;
    out.style = { ...u.style, rotation: ((180 - rot + 540) % 360) - 180, mirror: !(u.style.mirror ?? false) };
  }
  return out;
}

export function newCircuit(trackId: number, trackLength: number): CircuitFile {
  const t = trackInfo(trackId);
  return {
    schema: 1, id: circuitId(trackId), trackId, name: t ? `${t.city}` : `Track ${trackId}`, layout: layoutOf(trackId), game: 'F1 25', packetFormat: 2025,
    trackLength, dataVersion: 0, source: 'telemetry', learned: null, user: emptyUser(),
  };
}

const arr = (n: number) => new Array(n).fill(0);
export function emptyLearned(bins = CIRCUIT_BINS): LearnedTrack {
  return { bins, sx: arr(bins), sz: arr(bins), n: arr(bins), px: arr(bins), pz: arr(bins), pn: arr(bins), sector2: null, sector3: null, marshalStarts: [] };
}

// ───────── 거리 (순환) ─────────
export const wrapD = (d: number, L: number) => ((d % L) + L) % L;
/** a에서 앞으로 b까지 (0 ≤ 결과 < L) */
export const ahead = (from: number, to: number, L: number) => wrapD(to - from, L);
/** d가 [a, b] 구간 안인지 (a > b면 출발선을 넘는 구간) */
export function inRange(d: number, a: number, b: number, L: number): boolean {
  return ahead(a, d, L) <= ahead(a, b, L);
}

// ───────── 검증 ─────────
export interface Issue { level: 'error' | 'warn'; cornerId?: string; message: string }

export function validateCorners(corners: CornerDef[], L: number): Issue[] {
  const out: Issue[] = [];
  const ids = new Set<string>();
  const nums = new Map<string, string>();
  for (const c of corners) {
    if (ids.has(c.id)) out.push({ level: 'error', cornerId: c.id, message: `중복된 코너 식별자 ${c.id}` });
    ids.add(c.id);
    for (const k of ['entry', 'apex', 'exit'] as const) if (!(c[k] >= 0 && c[k] < L)) out.push({ level: 'error', cornerId: c.id, message: `T${c.number} ${k} ${Math.round(c[k])}m 가 트랙 길이(${Math.round(L)}m) 밖` });
    if (!inRange(c.apex, c.entry, c.exit, L)) out.push({ level: 'error', cornerId: c.id, message: `T${c.number} 정점이 진입~탈출 사이에 없음` });
    const span = ahead(c.entry, c.exit, L);
    if (span > L * 0.25) out.push({ level: 'warn', cornerId: c.id, message: `T${c.number} 진입~탈출이 ${Math.round(span)}m (너무 김)` });
    if (nums.has(c.number)) out.push({ level: 'warn', cornerId: c.id, message: `번호 ${c.number}이(가) 두 번 쓰임` });
    nums.set(c.number, c.id);
  }
  // 주행 순서: 정점 거리 순으로 번호(숫자 부분)가 늘어나야 한다
  const byApex = [...corners].sort((a, b) => a.apex - b.apex);
  let prev = -Infinity;
  for (const c of byApex) {
    const n = parseInt(c.number, 10);
    if (Number.isFinite(n)) { if (n < prev) out.push({ level: 'warn', cornerId: c.id, message: `T${c.number}의 번호가 주행 순서와 맞지 않음 (앞 코너 T${prev} 뒤에 있음)` }); prev = Math.max(prev, n); }
  }
  // 겹침
  for (let i = 0; i < byApex.length; i++) {
    const a = byApex[i]!, b = byApex[(i + 1) % byApex.length]!;
    if (a === b) continue;
    if (inRange(b.entry, a.entry, a.exit, L) && b.entry !== a.exit) out.push({ level: 'warn', cornerId: b.id, message: `T${a.number}와 T${b.number} 구간이 겹침` });
  }
  return out;
}

function sanitizeCorner(r: Record<string, unknown>, L: number, i: number): CornerDef | null {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const entry = num(r.entry), apex = num(r.apex), exit = num(r.exit);
  if (![entry, apex, exit].every((v) => v >= 0 && v < L)) return null;
  const dir = CORNER_DIRS.includes(r.dir as CornerDir) ? (r.dir as CornerDir) : 'UNKNOWN';
  const lo = (r.labelOffset ?? {}) as Record<string, unknown>;
  return {
    id: typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) ? r.id : `c${i + 1}`,
    number: typeof r.number === 'string' ? r.number.slice(0, 6) : typeof r.number === 'number' ? String(r.number) : String(i + 1),
    name: typeof r.name === 'string' ? r.name.slice(0, 40) : '',
    ...(typeof r.nameKo === 'string' && r.nameKo.trim() ? { nameKo: r.nameKo.slice(0, 40) } : {}),
    ...(r.hideName === true ? { hideName: true } : {}),
    dir, autoDir: CORNER_DIRS.includes(r.autoDir as CornerDir) ? (r.autoDir as CornerDir) : 'UNKNOWN',
    entry, apex, exit,
    labelOffset: { dx: Math.max(-300, Math.min(300, num(lo.dx) || 0)), dy: Math.max(-300, Math.min(300, num(lo.dy) || 0)) },
    labelPosition: r.labelPosition === 'manual' ? 'manual' : 'auto',
    haloEnabled: r.haloEnabled !== false,
    haloPreviewM: Number.isFinite(num(r.haloPreviewM)) ? Math.max(0, Math.min(2000, num(r.haloPreviewM))) : null,
    haloDisplayOverride: typeof r.haloDisplayOverride === 'string' && r.haloDisplayOverride ? r.haloDisplayOverride.slice(0, 6) : null,
    source: r.source === 'auto' ? 'auto' : r.source === 'preset' ? 'preset' : 'user',
    confidence: Math.max(0, Math.min(1, Number.isFinite(num(r.confidence)) ? num(r.confidence) : 1)),
  };
}

/** 편집기·가져오기가 보낸 user 부분을 검증해 고친다. 틀린 코너는 버리고 이유를 돌려준다 */
export function sanitizeUser(raw: unknown, L: number): { user: CircuitUser; issues: Issue[] } {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const issues: Issue[] = [];
  let corners: CornerDef[] | null = null;
  if (Array.isArray(r.corners)) {
    corners = [];
    r.corners.slice(0, 80).forEach((c, i) => {
      const s = typeof c === 'object' && c !== null ? sanitizeCorner(c as Record<string, unknown>, L, i) : null;
      if (s) corners!.push(s); else issues.push({ level: 'error', message: `코너 ${i + 1}: 형식 또는 거리 범위가 잘못돼 뺐음` });
    });
    const seen = new Set<string>();
    for (const c of corners) { if (seen.has(c.id)) c.id = `${c.id}-${Math.random().toString(36).slice(2, 6)}`; seen.add(c.id); }
  }
  const zones: CircuitUser['zones'] = {};
  if (typeof r.zones === 'object' && r.zones !== null) {
    for (const [k, v] of Object.entries(r.zones as Record<string, any>)) {
      if (!/^\d{1,2}$/.test(k) || typeof v !== 'object' || v === null) continue;
      zones[k] = {
        ...(typeof v.name === 'string' && v.name ? { name: v.name.slice(0, 40) } : {}),
        ...(v.labelOffset && Number.isFinite(v.labelOffset.dx) && Number.isFinite(v.labelOffset.dy) ? { labelOffset: { dx: Math.max(-300, Math.min(300, v.labelOffset.dx)), dy: Math.max(-300, Math.min(300, v.labelOffset.dy)) } } : {}),
        ...(typeof v.showNumber === 'boolean' ? { showNumber: v.showNumber } : {}),
      };
    }
  }
  const drs: DrsZone[] = Array.isArray(r.drs) ? (r.drs as any[]).slice(0, 6).flatMap((z, i) => {
    const ok = (v: unknown) => typeof v === 'number' && v >= 0 && v < L;
    if (!z || !ok(z.start) || !ok(z.end)) { issues.push({ level: 'error', message: `DRS 구간 ${i + 1}: 거리 범위가 잘못됨` }); return []; }
    return [{ id: typeof z.id === 'string' ? z.id.slice(0, 20) : `drs${i + 1}`, start: z.start, end: z.end, detection: ok(z.detection) ? z.detection : null }];
  }) : [];
  if (corners) issues.push(...validateCorners(corners, L));
  return { user: { corners, style: sanitizeStyle(r.style, true), zones, drs, tracker: sanitizeTracker(r.tracker), ...(r.directionSet === null ? { directionSet: null } : isDirectionKey(r.directionSet) ? { directionSet: r.directionSet } : {}), ...(r.frame === 2 ? { frame: 2 as const } : {}), updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 40) : null }, issues };
}

function sanitizeLearned(raw: unknown): LearnedTrack | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return null;
  const bins = r.bins === CIRCUIT_BINS ? CIRCUIT_BINS : null;
  if (!bins) return null;
  const nums = (v: unknown) => (Array.isArray(v) && v.length === bins && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]).slice() : arr(bins));
  return {
    bins, sx: nums(r.sx), sz: nums(r.sz), n: nums(r.n), px: nums(r.px), pz: nums(r.pz), pn: nums(r.pn),
    sector2: typeof r.sector2 === 'number' ? r.sector2 : null, sector3: typeof r.sector3 === 'number' ? r.sector3 : null,
    marshalStarts: Array.isArray(r.marshalStarts) ? (r.marshalStarts as unknown[]).filter((x): x is number => typeof x === 'number' && x >= 0 && x <= 1).slice(0, 21) : [],
  };
}

/** 파일·가져오기 JSON → 서킷. 틀리면 이유와 함께 null. maxId = 받을 트랙 번호의 끝 (게임 명세는 127까지, Studio의 사용자 서킷은 1000부터) */
export function parseCircuit(raw: unknown, maxId = 127): { circuit: CircuitFile | null; issues: Issue[] } {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || r.schema !== 1) return { circuit: null, issues: [{ level: 'error', message: '서킷 파일 형식(schema 1)이 아님' }] };
  const trackId = r.trackId;
  const L = r.trackLength;
  if (typeof trackId !== 'number' || !Number.isInteger(trackId) || trackId < 0 || trackId > maxId) return { circuit: null, issues: [{ level: 'error', message: 'trackId가 없음' }] };
  if (typeof L !== 'number' || !(L > 500 && L < 20000)) return { circuit: null, issues: [{ level: 'error', message: '트랙 길이가 잘못됨' }] };
  const base = newCircuit(trackId, L);
  const san = sanitizeUser(r.user, L);
  const issues = san.issues;
  const user = migrateFrame(san.user);
  return {
    circuit: { ...base, dataVersion: typeof r.dataVersion === 'number' ? r.dataVersion : 0, source: r.source === 'import' ? 'import' : 'telemetry', learned: sanitizeLearned(r.learned), user },
    issues,
  };
}

/** 서킷 목록을 메모리와 파일에 둔다. dir이 없으면 메모리만 (테스트) */
export class CircuitRegistry {
  private circuits = new Map<number, CircuitFile>();
  private dir: string | null = null;
  private dirty = new Set<number>();
  /** 자동 코너 (트랙맵 감지 결과). 저장하지 않고 다시 계산한다 */
  private autoCorners = new Map<number, CornerDef[]>();
  version = 0;

  setDir(dir: string | null): void {
    this.dir = dir;
    this.circuits.clear();
    if (!dir) return;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!/^\d+\.json$/.test(f)) continue;
        try { const { circuit } = parseCircuit(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); if (circuit) this.circuits.set(circuit.trackId, circuit); } catch { /* 깨진 파일은 건너뜀 */ }
      }
    } catch { /* 폴더 없음 */ }
    this.version++;
  }

  list(): CircuitFile[] { return [...this.circuits.values()].sort((a, b) => a.trackId - b.trackId); }
  get(trackId: number): CircuitFile | undefined { return this.circuits.get(trackId); }

  /** 세션의 트랙. 처음 보는 트랙이면 만든다. 길이가 바뀌면(다른 레이아웃) 배운 값만 새로 */
  ensure(trackId: number, trackLength: number): CircuitFile {
    let c = this.circuits.get(trackId);
    if (!c) { c = newCircuit(trackId, trackLength); this.circuits.set(trackId, c); this.version++; }
    else if (Math.abs(c.trackLength - trackLength) > 1) { c.trackLength = trackLength; c.learned = null; c.dataVersion++; this.version++; }
    return c;
  }

  learned(trackId: number, trackLength: number): LearnedTrack {
    const c = this.ensure(trackId, trackLength);
    c.learned ??= emptyLearned();
    return c.learned;
  }

  markLearned(trackId: number): void { const c = this.circuits.get(trackId); if (c) { c.dataVersion++; this.dirty.add(trackId); } }

  setAuto(trackId: number, corners: CornerDef[]): void { this.autoCorners.set(trackId, corners); }
  auto(trackId: number): CornerDef[] { return this.autoCorners.get(trackId) ?? []; }

  /** 트랙맵·헤일로·코너 표시기·황색기 위치 이름이 쓰는 코너: 사용자 목록 > 기본 코너(공식 지도 > 자동 후보, 방향 데이터를 입힘) */
  corners(trackId: number): CornerDef[] {
    const u = this.circuits.get(trackId)?.user.corners;
    return u ?? this.defaults(trackId).corners;
  }

  /** 이 서킷에 쓰는 코너 방향 데이터 (사용자 지정 매핑 > 트랙 ID 기준) */
  directionSet(trackId: number): CornerDirectionSet | null {
    return resolveDirectionSet(trackId, this.circuits.get(trackId)?.user.directionSet);
  }

  /** 이 서킷의 코너 이름 데이터 (방향 데이터와 같은 매핑·키) */
  nameSet(trackId: number): CornerNameSet | null {
    return nameSetByKey(this.directionSet(trackId)?.key);
  }

  private defaultsCache = new Map<number, { base: CornerDef[]; set: CornerDirectionSet | null; v: AppliedDirections }>();

  /**
   * 기본 코너 = 사용자 목록이 없을 때 쓰는 것 (편집기의 '기본값으로' 대상): 공식 지도 기본값, 없으면 곡률 자동 후보에
   * 트랙별 코너 번호·방향 데이터를 입힌 것. auto를 주면 그 자동 후보로 계산한다 (편집기)
   */
  defaults(trackId: number, auto?: CornerDef[]): AppliedDirections {
    const base = this.preset(trackId) ?? auto ?? this.auto(trackId);
    const set = this.directionSet(trackId);
    const hit = this.defaultsCache.get(trackId);
    if (hit && hit.base === base && hit.set === set) return hit.v;
    const v = applyDirectionSet(base, set);
    this.defaultsCache.set(trackId, { base, set, v });
    return v;
  }

  private presetCache = new Map<number, { key: string; shift: number; corners: CornerDef[]; zones: DrsZone[] }>();

  /** 공식 지도 기본값 (트랙 길이 기준 m). 지도가 없는 트랙(역방향 레이아웃 등)은 null */
  private presetData(trackId: number): { shift: number; corners: CornerDef[]; zones: DrsZone[] } | null {
    const p = presetOf(trackId);
    const c = this.circuits.get(trackId);
    if (!p || !c || !(c.trackLength > 0)) return null;
    // 배운 중심선이 바뀔 때만 출발선 차이를 다시 맞춘다 (dataVersion은 칸이 찰 때마다 오른다: 계산은 360칸 × 41번이라 가볍다)
    const key = `${c.trackLength}|${c.learned ? c.dataVersion : 'none'}`;
    const hit = this.presetCache.get(trackId);
    if (hit && hit.key === key) return hit;
    const shift = (c.learned ? alignPresetShift(p, c.learned) : null) ?? 0;
    const v = { key, shift, corners: presetCorners(p, c.trackLength, shift), zones: presetZones(p, c.trackLength, shift) };
    this.presetCache.set(trackId, v);
    return v;
  }

  preset(trackId: number): CornerDef[] | null { return this.presetData(trackId)?.corners ?? null; }
  /** 지도 출발선과 게임 랩 거리 0의 차이 (랩 비율, 확인용) */
  presetShift(trackId: number): number | null { return this.presetData(trackId)?.shift ?? null; }

  /** 트랙맵 직선 모드·DRS 구간: 사용자 값 > 공식 지도 기본값 */
  drs(trackId: number): DrsZone[] {
    const u = this.circuits.get(trackId)?.user.drs;
    if (u && u.length) return u;
    return this.presetData(trackId)?.zones ?? [];
  }

  /** 코너 이름을 믿을 수 있는지 (황색기 위치 이름): 사용자 확정 또는 공식 지도 */
  cornersVerified(trackId: number): boolean {
    return !!this.circuits.get(trackId)?.user.corners || !!this.preset(trackId);
  }

  setUser(trackId: number, user: CircuitUser): void {
    const c = this.circuits.get(trackId);
    if (!c) return;
    c.user = { ...user, frame: 2, updatedAt: new Date().toISOString() };
    this.version++;
    this.dirty.add(trackId);
    this.flush();
  }

  /** 가져오기: 배운 값은 비어 있지 않을 때만 바꾸고, 사용자 값은 통째로 */
  importCircuit(ci: CircuitFile): void {
    const cur = this.circuits.get(ci.trackId);
    const next: CircuitFile = cur ? { ...cur, trackLength: ci.trackLength, user: ci.user, learned: ci.learned ?? cur.learned } : ci;
    this.circuits.set(ci.trackId, next);
    this.version++;
    this.dirty.add(ci.trackId);
    this.flush();
  }

  /** 배운 값만 지운다 (트랙 형상 다시 배우기). 사용자 값은 그대로 */
  resetLearned(trackId: number): void {
    const c = this.circuits.get(trackId);
    if (!c) return;
    c.learned = null; c.dataVersion++; this.autoCorners.delete(trackId); this.version++; this.dirty.add(trackId); this.flush();
  }

  flush(): void {
    if (!this.dir || this.dirty.size === 0) return;
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch { return; }
    for (const id of this.dirty) {
      const c = this.circuits.get(id);
      if (!c) continue;
      const file = path.join(this.dir, `${id}.json`);
      try { fs.writeFileSync(file + '.tmp', JSON.stringify(c)); fs.renameSync(file + '.tmp', file); } catch { /* 다음에 다시 */ continue; }
    }
    this.dirty.clear();
  }
}

/** 헤일로·코너 표시기 공통: 코너 상태 (지금 지나는 코너, 다음 코너, 남은 거리). 출발선을 넘는 순환 거리 */
export interface CornerProbe {
  current: CornerDef | null;
  next: CornerDef | null;
  /** 다음 코너 진입까지 트랙을 따라 남은 거리 (m) */
  toNext: number | null;
}

export function probeCorners(corners: CornerDef[], d: number, L: number): CornerProbe {
  if (!corners.length || !(L > 0)) return { current: null, next: null, toNext: null };
  const x = wrapD(d, L);
  let current: CornerDef | null = null;
  for (const c of corners) if (inRange(x, c.entry, c.exit, L)) { if (!current || ahead(c.entry, x, L) < ahead(current.entry, x, L)) current = c; }
  let next: CornerDef | null = null, best = Infinity;
  for (const c of corners) {
    if (c === current) continue;
    const a = ahead(x, c.entry, L);
    if (a > 0 && a < best) { best = a; next = c; }
  }
  return { current, next, toNext: next ? best : null };
}

/**
 * 헤일로 코너 표시 상태 (차 하나). 코너 경계에서 번호가 왕복하지 않게:
 * 코너에 들어가는 것은 바로, 나가는 것은 탈출 지점 + exitHystM 지나서. 뒤로 크게 움직이거나(플래시백·역주행) 피트·차고면 처음부터 다시.
 */
export class HaloCornerTracker {
  private car: number | null = null;
  private lastD: number | null = null;
  private held: CornerDef | null = null;
  static exitHystM = 8;

  reset(): void { this.car = null; this.lastD = null; this.held = null; }

  update(carIndex: number, d: number, L: number, corners: CornerDef[], inPit: boolean): CornerProbe & { valid: boolean } {
    if (carIndex !== this.car) { this.reset(); this.car = carIndex; }
    if (inPit || !(L > 0) || !(d >= 0)) { this.lastD = null; this.held = null; return { current: null, next: null, toNext: null, valid: false }; }
    if (this.lastD !== null) {
      const moved = wrapD(d - this.lastD, L);
      // 뒤로 30m 넘게 (L-30 이상 앞으로 = 뒤로) → 플래시백·리스폰·역주행: 다시 판정
      if (moved > L - 30) this.held = null;
    }
    this.lastD = d;
    const p = probeCorners(corners, d, L);
    if (p.current) this.held = p.current;
    else if (this.held && !corners.includes(this.held)) this.held = null;
    else if (this.held && inRange(wrapD(d - HaloCornerTracker.exitHystM, L), this.held.entry, this.held.exit, L)) return { ...p, current: this.held, valid: true };
    else this.held = null;
    return { ...p, valid: true };
  }
}
