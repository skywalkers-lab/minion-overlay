/**
 * 트랙 상황 엔진 (Marshal Zone & Track Situation, 2026-12-16).
 *
 * UDP Session 패킷의 마샬 구간(m_numMarshalZones개만, m_zoneStart = 랩 거리 비율, m_zoneFlag -1~3)을 랩 거리 구간으로 바꾸고,
 * 구간 깃발, 세션 중립화(SC·VSC·레드 플래그), 사고 후보를 한 곳에서 계산한다. 트랙맵·타워 황색기 띠가 같은 결과를 쓴다.
 *
 * 원칙 (명세에 없는 것은 만들지 않는다):
 * - 깃발 종류는 UDP가 주는 UNKNOWN/NONE/GREEN/BLUE/YELLOW뿐. 이중 황색기는 구분되지 않아 표시하지 않는다
 * - 구간 끝 = 다음 구간 시작 (마지막 구간은 출발선을 넘어 첫 구간 시작까지). 실제 게임 데이터와 대조는 아직 (추정)
 * - 위치 이름(TURN 7 등)은 오버레이가 만든 지리 설명이다. 사용자가 확정한 코너가 없으면 코너 번호 대신 섹터·구간 번호
 * - Session 패킷이 5초 넘게 안 오거나 연결이 끊기면 깃발은 UNKNOWN (오래된 황색기를 지금 것처럼 두지 않음)
 * - 사고 위치는 차의 실제 랩 거리에서만. 구간 가운데를 사고 위치로 쓰지 않는다
 */
import type { RaceState } from '../state/raceState.ts';
import { ahead, inRange, wrapD, type CornerDef } from './circuits.ts';
import { driverCode } from './format.ts';

export type ZoneFlagState = 'UNKNOWN' | 'NONE' | 'GREEN' | 'BLUE' | 'YELLOW';
const FLAG_OF: Record<number, ZoneFlagState> = { [-1]: 'UNKNOWN', 0: 'NONE', 1: 'GREEN', 2: 'BLUE', 3: 'YELLOW' };

export interface ZoneInfo {
  index: number;
  id: string;
  /** UDP m_zoneStart 원본 (0~1) */
  startNorm: number;
  start: number;
  end: number;
  flag: ZoneFlagState;
  /** 깃발이 지금 값이 된 sessionTime */
  since: number;
  sectors: number[];
  name: string;
  /** 좁은 자리용 (TURN 3, TURNS 3–4) */
  short: string;
  nameSource: 'user' | 'corner' | 'sector' | 'zone';
}

export interface FlagSegment { id: string; flag: 'YELLOW' | 'BLUE'; zones: number[]; start: number; end: number; name: string; short: string; nameSource: ZoneInfo['nameSource']; sectors: number[] }

export type IncidentConfidence = 'CONFIRMED' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
export interface Incident {
  id: string;
  carIndex: number;
  code: string;
  /** 차의 랩 거리 (실제 위치) */
  distance: number;
  kind: 'retired' | 'collision' | 'stopped' | 'slow';
  confidence: IncidentConfidence;
  estimated: boolean;
  zoneIndex: number | null;
  since: number;
  /** 상황이 끝난 시각 (null = 진행 중) */
  endedAt: number | null;
}

export interface Situation {
  stale: boolean;
  zones: ZoneInfo[];
  segments: FlagSegment[];
  /** 트랙 전체 중립화 (구간 황색기와 따로) */
  neutral: 'SC' | 'VSC' | 'RED' | 'FORMATION' | null;
  incidents: Incident[];
  /** 방송 메시지 (타워 황색기 띠). 같은 상태면 같은 문자열 → 다시 재생되지 않는다 */
  message: { label: string; sublabel: string | null } | null;
}

export const SITUATION = {
  /** Session 패킷이 이보다 오래되면 깃발 UNKNOWN (초, sessionTime) */
  staleSec: 5,
  stopKmh: 30,
  slowKmh: 70,
  /** 정차로 보기까지 유지 (초) */
  stopHoldSec: 2,
  collisionWindowSec: 15,
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 구간 [s, e] (순환)의 섹터 목록 */
function sectorsOf(s: number, e: number, L: number, s2: number | null, s3: number | null): number[] {
  if (!s2 || !s3) return [];
  const sec = (d: number) => (d < s2 ? 1 : d < s3 ? 2 : 3);
  const out = new Set<number>([sec(s)]);
  for (const b of [0, s2, s3]) if (b !== s && inRange(b, s, e, L) && b !== e) out.add(sec(b));
  out.add(sec(wrapD(e - 0.01, L)));
  return [...out];
}

/** 구간 이름: 사용자 이름 > (사용자가 확정한 코너가 있을 때) 코너 기준 > 섹터 > 마샬 구간 번호 */
export function zoneName(s: number, e: number, L: number, corners: CornerDef[], verified: boolean, sectors: number[], index: number, userName?: string): { name: string; short: string; source: ZoneInfo['nameSource'] } {
  const r = zoneNameLong(s, e, L, corners, verified, sectors, index, userName);
  // 짧은 이름 (타워 띠처럼 좁은 곳): APPROACH TO / EXIT OF 는 코너 번호만, BETWEEN TURNS a AND b → TURNS a–b
  const short = r.source !== 'corner' ? r.name : r.name.replace(/^(APPROACH TO|EXIT OF) /, '').replace(/^BETWEEN TURNS (\S+) AND (\S+)$/, 'TURNS $1–$2');
  return { ...r, short };
}

function zoneNameLong(s: number, e: number, L: number, corners: CornerDef[], verified: boolean, sectors: number[], index: number, userName?: string): { name: string; source: ZoneInfo['nameSource'] } {
  if (userName) return { name: userName, source: 'user' };
  const span = ahead(s, e, L);
  if (verified && corners.length) {
    const label = (c: CornerDef) => c.number;
    const hit = corners
      .map((c) => {
        // 구간 시작이 이미 코너 안이면 그 코너가 맨 앞 (음수 = 구간 시작 전에 들어간 코너)
        const inside = inRange(s, c.entry, c.exit, L) && s !== c.exit;
        const cs = inside ? -ahead(c.entry, s, L) : ahead(s, c.entry, L), ce = cs + ahead(c.entry, c.exit, L);
        const ov = Math.max(0, Math.min(span, ce) - Math.max(0, cs)) + (ce > L ? Math.max(0, Math.min(span, ce - L)) : 0);
        return { c, cs, ov, apexIn: inRange(c.apex, s, e, L) };
      })
      .filter((h) => h.ov > 0 || h.apexIn)
      .sort((a, b) => a.cs - b.cs);
    if (hit.length >= 2) return { name: `TURNS ${label(hit[0]!.c)}–${label(hit[hit.length - 1]!.c)}`, source: 'corner' };
    if (hit.length === 1) {
      const h = hit[0]!;
      if (h.apexIn) return { name: `TURN ${label(h.c)}`, source: 'corner' };
      // 코너가 구간 앞에서 시작됐으면(정점은 이미 지남) 탈출, 구간 안에서 시작해 정점이 뒤면 진입
      return h.cs < 0 ? { name: `EXIT OF TURN ${label(h.c)}`, source: 'corner' } : { name: `APPROACH TO TURN ${label(h.c)}`, source: 'corner' };
    }
    // 코너 사이: 앞 코너(구간 시작 뒤에서 가장 가까운 탈출)와 다음 코너
    const prev = [...corners].sort((a, b) => ahead(a.exit, s, L) - ahead(b.exit, s, L))[0]!;
    const next = [...corners].sort((a, b) => ahead(e, a.entry, L) - ahead(e, b.entry, L))[0]!;
    if (inRange(0, s, e, L) || inRange(0, prev.exit, next.entry, L)) return { name: 'MAIN STRAIGHT', source: 'corner' };
    if (prev !== next) return { name: `BETWEEN TURNS ${label(prev)} AND ${label(next)}`, source: 'corner' };
  }
  if (sectors.length === 1) return { name: `SECTOR ${sectors[0]}`, source: 'sector' };
  if (sectors.length > 1) return { name: `SECTORS ${sectors[0]}–${sectors[sectors.length - 1]}`, source: 'sector' };
  return { name: `MARSHAL ZONE ${pad2(index + 1)}`, source: 'zone' };
}

export interface SituationInput {
  corners: CornerDef[];
  /** 사용자가 확정한 코너인지 (아니면 위치 이름에 코너 번호를 쓰지 않음) */
  cornersVerified: boolean;
  zoneNames: Record<string, { name?: string }>;
  /** 연결이 끊겼는지 (엔진: 마지막 패킷이 5초 넘게 전) */
  disconnected: boolean;
  /** 마지막 Session 패킷 sessionTime */
  sessionPacketAt: number | null;
  /** 시뮬레이션: 구간 깃발 덮어쓰기 (편집기 미리보기 전용, 실제 상태에는 안 들어감) */
  simFlags?: Record<number, ZoneFlagState>;
  simNeutral?: Situation['neutral'];
}

export class TrackSituationEngine {
  private since = new Map<number, { flag: ZoneFlagState; at: number }>();
  private key: string | null = null;
  private lastT = -Infinity;
  private slow = new Map<number, { from: number; d: number }>();
  private incidents = new Map<string, Incident>();

  reset(): void { this.since.clear(); this.slow.clear(); this.incidents.clear(); this.lastT = -Infinity; }

  update(state: RaceState, o: SituationInput): Situation {
    const s = state.session;
    const now = state.sessionTime;
    const L = s?.trackLength ?? 0;
    const key = `${state.sessionUID}|${s?.trackId}`;
    if (key !== this.key || now < this.lastT - 1) { this.reset(); this.key = key; } // 세션·트랙 변경, 플래시백
    this.lastT = now;
    if (!s || !(L > 0)) return { stale: true, zones: [], segments: [], neutral: null, incidents: [], message: null };
    const stale = !o.simFlags && (o.disconnected || o.sessionPacketAt === null || now - o.sessionPacketAt > SITUATION.staleSec);
    const raw = s.marshalZones.slice(0, 21); // 파서가 m_numMarshalZones개만 넣는다
    // 시작 위치 순으로 (원본 인덱스 보존). 0~1 밖·중복은 버린다
    const valid = raw.map((z, index) => ({ z, index })).filter(({ z }) => z.zoneStart >= 0 && z.zoneStart < 1)
      .sort((a, b) => a.z.zoneStart - b.z.zoneStart)
      .filter((v, i, a) => i === 0 || v.z.zoneStart - a[i - 1]!.z.zoneStart > 1e-6);
    const zones: ZoneInfo[] = valid.map(({ z, index }, i) => {
      const start = z.zoneStart * L;
      const end = valid[(i + 1) % valid.length]!.z.zoneStart * L;
      let flag: ZoneFlagState = stale ? 'UNKNOWN' : FLAG_OF[z.zoneFlag] ?? 'UNKNOWN';
      if (o.simFlags && o.simFlags[index] !== undefined) flag = o.simFlags[index]!;
      const prev = this.since.get(index);
      if (!prev || prev.flag !== flag) this.since.set(index, { flag, at: now });
      const sectors = sectorsOf(start, end, L, s.sector2LapDistanceStart ?? null, s.sector3LapDistanceStart ?? null);
      const n = zoneName(start, end, L, o.corners, o.cornersVerified, sectors, index, o.zoneNames[String(index)]?.name);
      return { index, id: `mz${pad2(index)}`, startNorm: z.zoneStart, start, end, flag, since: this.since.get(index)!.at, sectors, name: n.name, short: n.short, nameSource: n.source };
    });
    // 이웃한 같은 깃발 구간을 한 줄로 (순환: 마지막 + 첫 구간도 이어 붙임)
    const segments: FlagSegment[] = [];
    for (const flag of ['YELLOW', 'BLUE'] as const) {
      const on = zones.map((z) => z.flag === flag);
      if (!on.some(Boolean)) continue;
      const n = zones.length;
      let first = on.findIndex((x, i) => x && !on[(i - 1 + n) % n]);
      if (first < 0) first = 0; // 전부 켜짐
      for (let k = 0; k < n; k++) {
        const i = (first + k) % n;
        if (!on[i] || (on[(i - 1 + n) % n] && k !== 0)) continue;
        const run: ZoneInfo[] = [];
        for (let j = i; run.length < n && on[j % n]; j++) run.push(zones[j % n]!);
        const a = run[0]!, b = run[run.length - 1]!;
        const sectors = [...new Set(run.flatMap((z) => z.sectors))];
        const named = run.length === 1 ? { name: a.name, short: a.short, source: a.nameSource } : zoneName(a.start, b.end, L, o.corners, o.cornersVerified, sectors, a.index, o.zoneNames[String(a.index)]?.name);
        segments.push({ id: `${flag[0]}${run.map((z) => z.index).join('-')}`, flag, zones: run.map((z) => z.index), start: a.start, end: b.end, name: named.name, short: named.short, nameSource: named.source, sectors });
      }
    }
    const sc = o.simNeutral !== undefined ? o.simNeutral : state.redFlag?.active ? 'RED' : s.safetyCarStatus === 1 ? 'SC' : s.safetyCarStatus === 2 ? 'VSC' : s.safetyCarStatus === 3 ? 'FORMATION' : null;
    const incidents = this.detect(state, zones, now, L);
    const yellow = segments.filter((g) => g.flag === 'YELLOW');
    let message: Situation['message'] = null;
    if (yellow.length === 1) {
      const g = yellow[0]!;
      const sub = g.nameSource === 'corner' && g.sectors.length === 1 ? `SECTOR ${g.sectors[0]} — ${g.short}` : g.short;
      message = { label: 'YELLOW FLAG', sublabel: sub };
    } else if (yellow.length > 1) message = { label: 'YELLOW FLAGS', sublabel: yellow.map((g) => g.short).join(' / ') };
    return { stale, zones, segments, neutral: sc, incidents, message };
  }

  /** 사고 후보: 황색 구간 안에서 멈추거나 크게 느려진 차 (피트·차고 제외). 리타이어·충돌 이벤트는 근거를 따로 */
  private detect(state: RaceState, zones: ZoneInfo[], now: number, L: number): Incident[] {
    const yellow = zones.filter((z) => z.flag === 'YELLOW');
    const zoneAt = (d: number) => yellow.find((z) => inRange(d, z.start, z.end, L)) ?? null;
    const active = new Set<string>();
    for (const car of state.cars) {
      const lap = car.lap;
      if (!lap || !car.participant) continue;
      if (lap.pitStatus > 0 || lap.driverStatus === 0) { this.slow.delete(car.index); continue; }
      const d = wrapD(lap.lapDistance, L);
      const z = zoneAt(d);
      const speed = car.telemetry?.speed ?? null;
      const retired = lap.resultStatus === 7 || lap.resultStatus === 4;
      const coll = state.events.some((e) => e.event.code === 'COLL' && now - e.sessionTime < SITUATION.collisionWindowSec && now >= e.sessionTime && ((e.event as { vehicle1Idx: number }).vehicle1Idx === car.index || (e.event as { vehicle2Idx: number }).vehicle2Idx === car.index));
      let kind: Incident['kind'] | null = null, conf: IncidentConfidence = 'UNKNOWN';
      // 리타이어: 그 차가 지금 황색 구간 안에 있을 때만 (게임은 리타이어 차를 차고로 옮기기도 해서, 황색기 없이 남은 좌표는 사고 위치로 믿지 않음)
      if (retired && z) { kind = 'retired'; conf = 'CONFIRMED'; }
      else if (z && speed !== null && speed < SITUATION.stopKmh) {
        const sl = this.slow.get(car.index) ?? { from: now, d };
        this.slow.set(car.index, sl);
        if (now - sl.from >= SITUATION.stopHoldSec) { kind = coll ? 'collision' : 'stopped'; conf = coll ? 'HIGH' : z.since <= sl.from + 5 && z.since >= sl.from - 20 ? 'MEDIUM' : 'LOW'; }
      } else if (z && coll && speed !== null && speed < SITUATION.slowKmh) { kind = 'collision'; conf = 'MEDIUM'; this.slow.delete(car.index); }
      else this.slow.delete(car.index);
      if (!kind) continue;
      const id = `${car.index}:${kind}`;
      active.add(id);
      const cur = this.incidents.get(id);
      this.incidents.set(id, { id, carIndex: car.index, code: driverCode(car.participant.name), distance: d, kind, confidence: conf, estimated: conf !== 'CONFIRMED', zoneIndex: z?.index ?? null, since: cur?.since ?? now, endedAt: null });
    }
    for (const [id, inc] of this.incidents) if (!active.has(id) && inc.endedAt === null) inc.endedAt = now;
    return [...this.incidents.values()];
  }

  /** 끝난 지 오래된 마커는 지운다 */
  prune(now: number, holdMs: number): void {
    for (const [id, inc] of this.incidents) if (inc.endedAt !== null && (now - inc.endedAt) * 1000 > holdMs) this.incidents.delete(id);
  }
}
