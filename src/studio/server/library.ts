/**
 * 챔피언십(팀·드라이버 로스터)과 가져온 그림을 보관한다.
 *
 *   <studio 폴더>/championships/<id>.json   챔피언십 하나에 파일 하나
 *   <studio 폴더>/assets/<해시>.<확장자>     그림. 내용으로 이름을 지어 같은 그림은 한 번만 저장된다
 *   <studio 폴더>/trash/                     지운 챔피언십 (되살릴 수 있게 옮겨 둔다)
 *
 * 개인 에셋 폴더(assets/local)와 따로 둔다: 설정 창의 '에셋 묶음 내보내기'에 리그 자료가 섞여 나가지 않게.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isId, newChampionship, readChampionship, slugId, type AssetRef, type Championship, type RosterIssue } from '../../race/roster.ts';
import { readJson, writeAtomic } from './files.ts';

export interface ChampionshipSummary { id: string; name: string; series: string; season: string; rev: number; updatedAt: string; teams: number; drivers: number; logo: AssetRef | null }

export const MAX_IMAGE = 20 * 1024 * 1024;
const ASSET_FILE = /^[0-9a-f]{32}\.(png|jpg|webp|svg)$/;

/** 내용으로 그림 종류를 알아낸다 (확장자는 믿지 않는다) */
export function imageType(b: Uint8Array): 'png' | 'jpg' | 'webp' | 'svg' | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  const head = Buffer.from(b.subarray(0, 1024)).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  return /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) ? 'svg' : null;
}

export class Library {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private file(id: string): string { return path.join(this.dir, 'championships', `${id}.json`); }

  list(): ChampionshipSummary[] {
    let names: string[] = [];
    try { names = fs.readdirSync(path.join(this.dir, 'championships')); } catch { return []; }
    const out: ChampionshipSummary[] = [];
    for (const n of names) {
      if (!n.endsWith('.json')) continue;
      const c = this.get(n.slice(0, -5));
      if (c) out.push({ id: c.id, name: c.name, series: c.series, season: c.season, rev: c.rev, updatedAt: c.updatedAt, teams: c.teams.length, drivers: c.drivers.length, logo: c.logo });
    }
    return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  get(id: string): Championship | null {
    if (!isId(id)) return null;
    const raw = readJson(this.file(id)) ?? readJson(`${this.file(id)}.bak`);
    return raw ? readChampionship(raw).championship : null;
  }

  create(name: string): Championship {
    const taken = new Set(this.list().map((c) => c.id));
    const c = newChampionship(slugId(name, 'championship', taken), name.trim(), new Date().toISOString());
    writeAtomic(this.file(c.id), JSON.stringify(c, null, 1));
    return c;
  }

  /**
   * 저장. rev가 지금 저장된 것과 다르면(다른 창에서 먼저 고침) 덮지 않고 conflict를 알린다.
   * 오류가 있는 로스터(겹치는 ID·번호, 없는 팀)는 저장하지 않는다.
   */
  save(id: string, raw: unknown): { championship: Championship | null; issues: RosterIssue[]; conflict?: boolean } {
    const now = new Date().toISOString();
    const cur = this.get(id);
    const { championship: c, issues } = readChampionship({ ...(raw as object), id }, now);
    if (!c) return { championship: null, issues };
    if (cur && c.rev !== cur.rev) return { championship: cur, issues, conflict: true };
    const next: Championship = { ...c, rev: (cur?.rev ?? 0) + 1, createdAt: cur?.createdAt ?? now, updatedAt: now };
    writeAtomic(this.file(id), JSON.stringify(next, null, 1), { backup: true });
    return { championship: next, issues };
  }

  duplicate(id: string, name: string): Championship | null {
    const c = this.get(id);
    if (!c) return null;
    const now = new Date().toISOString();
    const copy: Championship = { ...structuredClone(c), id: slugId(name, 'championship', new Set(this.list().map((x) => x.id))), name, rev: 1, createdAt: now, updatedAt: now };
    writeAtomic(this.file(copy.id), JSON.stringify(copy, null, 1));
    return copy;
  }

  /** 지우기 = trash 폴더로 옮기기. 이미 만든 프로젝트는 자기 사본을 갖고 있어 영향이 없다 */
  remove(id: string): boolean {
    if (!isId(id) || !fs.existsSync(this.file(id))) return false;
    const trash = path.join(this.dir, 'trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(this.file(id), path.join(trash, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
    fs.rmSync(`${this.file(id)}.bak`, { force: true });
    return true;
  }

  /** 그림 저장 → 참조. 그림이 아니면 null */
  addImage(data: Uint8Array): AssetRef | null {
    const ext = imageType(data);
    if (!ext) return null;
    const name = `${createHash('sha256').update(data).digest('hex').slice(0, 32)}.${ext}`;
    const file = path.join(this.dir, 'assets', name);
    if (!fs.existsSync(file)) writeAtomic(file, data);
    return `asset:${name}`;
  }
  /** 가져온 그림의 실제 파일. 이름 형식이 틀리면 null (폴더 밖을 가리킬 수 없다) */
  imageFile(name: string): string | null {
    if (!ASSET_FILE.test(name)) return null;
    const f = path.join(this.dir, 'assets', name);
    return fs.existsSync(f) ? f : null;
  }
  readImage(ref: AssetRef): { type: string; data: Buffer } | null {
    const f = ref.startsWith('asset:') ? this.imageFile(ref.slice(6)) : null;
    return f ? { type: path.extname(f).slice(1), data: fs.readFileSync(f) } : null;
  }

  /** 공유용 파일: 챔피언십 + 쓰인 그림. 에셋 폴더의 팀 로고·사진(team:, driver:)은 공식 자료일 수 있어 넣지 않는다 */
  exportFile(id: string): (Championship & { images: Record<string, string> }) | null {
    const c = this.get(id);
    if (!c) return null;
    const images: Record<string, string> = {};
    const add = (r: AssetRef | null) => { if (!r || images[r]) return; const im = this.readImage(r); if (im) images[r] = `data:${im.type === 'svg' ? 'image/svg+xml' : im.type === 'jpg' ? 'image/jpeg' : `image/${im.type}`};base64,${im.data.toString('base64')}`; };
    add(c.logo);
    for (const t of c.teams) { add(t.logo); add(t.background); }
    for (const d of c.drivers) { add(d.photo); add(d.helmet); add(d.signature); }
    return { ...c, images };
  }
}
