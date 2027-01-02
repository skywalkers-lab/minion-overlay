/**
 * 수동·Studio 모드가 고르는 서킷 목록:
 * - 실시간 모드에서 배웠거나 가져온 서킷 (engine.circuits, 트랙 번호 0–127)
 * - 게임 명세에 있지만 아직 배우지 않은 서킷 (이름·도시만, 지도 모양 없음)
 * - 사용자 서킷: 다른 게임의 서킷. 이름만 적거나 직접 그린다 (트랙 번호 1000부터, <studio>/circuits/)
 */
import fs from 'node:fs';
import path from 'node:path';
import { emptyLearned, newCircuit, parseCircuit, type CircuitFile, type CircuitRegistry } from '../../logic/circuits.ts';
import type { CircuitInfo } from '../../race/derive.ts';
import { outlineFrom, type Point } from '../../race/outline.ts';
import { TRACKS, trackInfo } from '../../shared/tracks.ts';
import { readJson, writeAtomic } from './files.ts';

/** 사용자 서킷의 그림 재료 (다시 고칠 수 있게 점을 그대로 둔다) */
export interface CircuitDrawing { points: Point[]; /** 밑그림 */ image: string | null; width: number; height: number }
export interface StudioCircuit { schema: 1; circuit: CircuitFile; city: string; country: string; drawing: CircuitDrawing | null }
export interface CircuitChoice { trackId: number; name: string; city: string; country: string; length: number; outline: boolean; custom: boolean }
export interface CircuitInput { name: string; city: string; country: string; length: number; sector2?: number | null; sector3?: number | null; zones?: number; drawing?: CircuitDrawing | null }

export const FIRST_CUSTOM = 1000;
const str = (v: unknown, n = 60) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export class StudioCircuits {
  private readonly dir: string | null;
  readonly learned: CircuitRegistry;
  private readonly custom = new Map<number, StudioCircuit>();

  constructor(learned: CircuitRegistry, dir: string | null) {
    this.learned = learned;
    this.dir = dir;
    if (!dir) return;
    let files: string[] = [];
    try { files = fs.readdirSync(dir); } catch { return; }
    for (const f of files) {
      if (!/^\d+\.json$/.test(f)) continue;
      const r = readJson(path.join(dir, f)) as Partial<StudioCircuit> | null, { circuit } = parseCircuit(r?.circuit, 1e9);
      if (circuit && circuit.trackId >= FIRST_CUSTOM) this.custom.set(circuit.trackId, { schema: 1, circuit: { ...circuit, name: str(r!.circuit!.name) || circuit.name }, city: str(r!.city), country: str(r!.country, 2).toLowerCase(), drawing: readDrawing(r!.drawing) });
    }
  }

  list(): CircuitChoice[] {
    const known = this.learned.list().map((c) => this.choice(c.trackId)!);
    const rest = Object.keys(TRACKS).map(Number).filter((id) => !this.learned.get(id)).map((id) => this.choice(id)!);
    return [...[...this.custom.keys()].map((id) => this.choice(id)!), ...[...known, ...rest].sort((a, b) => a.name.localeCompare(b.name))];
  }
  private choice(id: number): CircuitChoice | null {
    const c = this.file(id), i = this.info(id);
    return c && i ? { trackId: id, name: i.name, city: i.city, country: i.country, length: Math.round(i.length), outline: !!c.learned && c.learned.n.filter((n) => n > 0).length > c.learned.bins / 2, custom: id >= FIRST_CUSTOM } : null;
  }

  /** 지도까지 든 서킷 파일. 배우지 않은 서킷은 모양 없이 */
  file(id: number | null): CircuitFile | null {
    if (id === null) return null;
    return this.custom.get(id)?.circuit ?? this.learned.get(id) ?? (TRACKS[id] ? newCircuit(id, 0) : null);
  }
  info(id: number | null): CircuitInfo | null {
    const c = this.file(id);
    if (!c) return null;
    const t = trackInfo(c.trackId), u = this.custom.get(c.trackId);
    return { trackId: c.trackId, name: u ? c.name : t?.city ?? c.name, city: u ? u.city : t?.city ?? c.name, country: u ? u.country : t?.flag ?? '', length: c.trackLength, sector2: c.learned?.sector2 ?? 0, sector3: c.learned?.sector3 ?? 0 };
  }
  get(id: number): StudioCircuit | null { return this.custom.get(id) ?? null; }

  /** 만들거나 고친다. 틀리면 이유 */
  save(id: number | null, x: CircuitInput): StudioCircuit | string {
    const name = str(x.name);
    if (!name) return '서킷 이름을 넣어 주세요';
    if (!(x.length > 500 && x.length < 20_000)) return '트랙 길이는 500m에서 20000m 사이여야 합니다';
    const old = id === null ? null : this.custom.get(id);
    if (id !== null && !old) return '고칠 수 없는 서킷입니다';
    const trackId = id ?? Math.max(FIRST_CUSTOM - 1, ...this.custom.keys()) + 1;
    const drawing = x.drawing === undefined ? old?.drawing ?? null : readDrawing(x.drawing);
    const o = drawing ? outlineFrom(drawing.points, x.length) : null;
    const L = emptyLearned(), frac = (v: number | null | undefined) => (typeof v === 'number' && v > 0 && v < 1 ? v * x.length : null);
    if (o) { L.sx = o.x; L.sz = o.y; L.n = L.n.map(() => 1); }
    L.sector2 = frac(x.sector2); L.sector3 = frac(x.sector3);
    const zones = Math.max(0, Math.min(21, Math.round(x.zones ?? 0)));
    L.marshalStarts = Array.from({ length: zones }, (_, i) => i / zones);
    const base = old?.circuit ?? newCircuit(trackId, x.length);
    const c: StudioCircuit = {
      schema: 1, city: str(x.city), country: /^[a-z]{2}$/i.test(str(x.country, 2)) ? str(x.country, 2).toLowerCase() : '', drawing,
      circuit: { ...base, id: `custom-${trackId}`, name, layout: '', game: 'custom', trackLength: x.length, dataVersion: base.dataVersion + 1, source: 'import', learned: o || L.sector2 || zones ? L : null },
    };
    this.custom.set(trackId, c);
    if (this.dir) writeAtomic(path.join(this.dir, `${trackId}.json`), JSON.stringify(c));
    return c;
  }
  remove(id: number): boolean {
    if (!this.custom.delete(id)) return false;
    if (this.dir) { const f = path.join(this.dir, `${id}.json`), trash = path.join(this.dir, '..', 'trash'); try { fs.mkdirSync(trash, { recursive: true }); fs.renameSync(f, path.join(trash, `circuit-${id}-${Date.now()}.json`)); } catch { /* 파일이 이미 없음 */ } }
    return true;
  }
}

function readDrawing(raw: unknown): CircuitDrawing | null {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const points = (Array.isArray(r.points) ? r.points : []).slice(0, 400).flatMap((p) => { const q = p as Partial<Point>, x = num(q?.x), y = num(q?.y); return x === null || y === null ? [] : [{ x, y }]; });
  return points.length ? { points, image: typeof r.image === 'string' && /^asset:[0-9a-f]{16,64}\.[a-z]+$/.test(r.image) ? r.image : null, width: num(r.width) ?? 1000, height: num(r.height) ?? 1000 } : null;
}
