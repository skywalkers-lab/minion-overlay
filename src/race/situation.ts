/**
 * 깃발 구간·세이프티카·사고 표시를 트랙맵이 읽는 모양으로 (logic/trackSituation.ts의 Situation).
 * 실시간에서는 UDP 마샬 구간을 지켜보며 만들지만, 여기서는 이벤트로 정해진 구간을 그대로 쓴다.
 * 사고 표시는 사용자가 위치를 정한 것만 들어온다 (store.incidents).
 */
import { ahead } from '../logic/circuits.ts';
import type { FlagSegment, Situation, ZoneInfo } from '../logic/trackSituation.ts';
import type { CommonRaceState } from './derive.ts';
import type { EntryId } from './roster.ts';
import { flicksToSec } from './time.ts';
import { strOf } from './values.ts';

export const sectorBounds = (c: CommonRaceState['circuit']): [number, number, number, number] | null =>
  (!c || !(c.length > 0) ? null : [0, c.sector2 > 0 ? c.sector2 : c.length / 3, c.sector3 > 0 ? c.sector3 : (c.length * 2) / 3, c.length]);

/** 깃발이 걸린 섹터 번호들 (띠의 아래 줄) */
export function yellowSectors(r: CommonRaceState, marshalStarts: readonly number[] = []): number[] {
  const b = sectorBounds(r.circuit);
  const out = new Set<number>();
  for (const z of r.marshalZones) {
    if (z.sector !== null) out.add(z.sector);
    else if (z.zone !== null && b && marshalStarts[z.zone] !== undefined) { const d = marshalStarts[z.zone]! * b[3]; out.add(d < b[1] ? 1 : d < b[2] ? 2 : 3); }
  }
  return [...out].sort();
}

export function situationOf(r: CommonRaceState, marshalStarts: readonly number[], indexOf: (e: EntryId) => number | undefined, codeOf: (e: EntryId) => string, opt: { flags: boolean; incidents: boolean }): Situation {
  const b = sectorBounds(r.circuit);
  const L = b?.[3] ?? 0;
  const zones: ZoneInfo[] = [];
  if (opt.flags && b) for (const z of r.marshalZones) {
    let start: number, end: number, sectors: number[];
    if (z.sector !== null) { start = b[z.sector - 1]!; end = b[z.sector]!; sectors = [z.sector]; }
    else if (z.zone !== null && marshalStarts[z.zone] !== undefined) {
      start = marshalStarts[z.zone]! * L;
      end = (marshalStarts[(z.zone + 1) % marshalStarts.length] ?? 0) * L;
      sectors = [start < b[1] ? 1 : start < b[2] ? 2 : 3];
    } else continue; // 위치를 모르는 깃발은 지도에 그리지 않는다
    const name = z.sector !== null ? `SECTOR ${z.sector}` : `ZONE ${z.zone! + 1}`;
    zones.push({ index: z.zone ?? 100 + z.sector!, id: z.id, startNorm: start / L, start, end: end >= L ? 0 : end, flag: 'YELLOW', since: flicksToSec(z.since), sectors, name, short: name, nameSource: z.sector !== null ? 'sector' : 'zone' });
  }
  zones.sort((x, y) => x.start - y.start);
  // 이어진 구간은 하나로 (끝 = 다음 시작)
  const segments: FlagSegment[] = [];
  for (const z of zones) {
    const last = segments[segments.length - 1];
    if (last && (last.end === z.start || ahead(last.start, z.start, L) <= ahead(last.start, last.end, L))) { last.end = z.end; last.zones.push(z.index); last.sectors = [...new Set([...last.sectors, ...z.sectors])]; last.name = last.short = last.sectors.length > 1 ? last.sectors.map((n) => `SECTOR ${n}`).join(' · ') : last.name; }
    else segments.push({ id: `flag:${z.id}`, flag: 'YELLOW', zones: [z.index], start: z.start, end: z.end, name: z.name, short: z.short, nameSource: z.nameSource, sectors: [...z.sectors] });
  }
  const sc = strOf(r.session.safetyCar) ?? 'none';
  return {
    stale: false, zones, segments,
    neutral: strOf(r.session.flag) === 'red' ? 'RED' : sc.startsWith('vsc') ? 'VSC' : sc.startsWith('sc') ? 'SC' : sc === 'formation' ? 'FORMATION' : null,
    incidents: !opt.incidents || !(L > 0) ? [] : r.incidents.map((i) => ({
      // 차 번호를 주지 않는다: 지도가 차의 지금 위치가 아니라 사용자가 정한 자리에 그리게
      id: i.id, carIndex: -1, code: i.label || (i.entryId && indexOf(i.entryId) !== undefined ? codeOf(i.entryId) : ''), distance: (i.pos / 100) * L, kind: 'stopped', confidence: 'CONFIRMED', estimated: false, zoneIndex: null, since: flicksToSec(i.since), endedAt: null,
    })),
    message: null,
  };
}
