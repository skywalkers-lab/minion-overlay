/**
 * 운영 모드(Live / Manual / Studio)와 MINION Studio의 서버 쪽.
 *
 * 기존 서버(src/server/server.ts)는 그대로 두고, 여기 있는 주소만 먼저 물어본다.
 *   GET|PUT  /api/mode                     운영 모드
 *   GET      /api/manual                   수동 모드 상태 전체
 *   POST     /api/manual/op                수동 모드 조작 (op로 구분)
 *   POST     /api/race/external            다른 프로그램이 보내는 경기 데이터 (수동 모드)
 *   GET      /api/live/override            실시간 덮어쓰기 상태
 *   POST     /api/live/override/op         실시간 덮어쓰기 조작
 *   /api/championships…                    챔피언십
 *   POST     /api/studio/images            그림 올리기 → 참조
 *   /api/studio/circuits…                  서킷 목록과 사용자 서킷
 *   GET      /studio/assets/<이름>          가져온 그림
 *   GET      /studio/<이름>.js              편집 화면 코드 (화면의 HTML·CSS는 renderer/studio 폴더)
 *
 * 저장하는 곳: <studio 폴더>. 기본은 에셋 폴더의 옆 폴더 studio (개발: assets/studio, 앱: %APPDATA%\MINION Overlay\studio).
 */
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { OperatingMode, OverlayEngine } from '../../engine.ts';
import { OPERATING_MODES } from '../../engine.ts';
import { ASSET_ROUTE, liveAssetMapOf, type AssetMap } from '../../race/assets.ts';
import { LIVE_FIELDS, LIVE_SESSION_FIELDS, readOverride, type LiveSessionField } from '../../race/override.ts';
import { entriesFrom, readRoster, snapshotRoster, type Entry, type RosterIssue, type RosterSnapshot } from '../../race/roster.ts';
import { checkValue, isFieldKey, sessionFieldDef } from '../../race/fields.ts';
import type { Scalar } from '../../race/values.ts';
import { OverlayBuilder } from '../../race/vm.ts';
import { studioScript } from './bundle.ts';
import { StudioCircuits, type CircuitInput } from './circuits.ts';
import { DelayedWriter, readJson, writeAtomic } from './files.ts';
import { bad, HttpError, isOwn, json, notFound, readBody, readObject, requireOwn } from './http.ts';
import { Library, MAX_IMAGE } from './library.ts';
import { ManualSession } from './manual.ts';

export interface HostOptions {
  engine: OverlayEngine;
  /** 챔피언십·프로젝트·수동 모드 상태를 두는 폴더 */
  dir: string;
  broadcast: (msg: unknown) => void;
  /** 마지막으로 쓴 모드를 기억하고 이어 가는지 (npm start만. mock·replay는 늘 실시간) */
  remember: boolean;
}

interface StateFile { schema: 1; mode: OperatingMode }

const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };

export class StudioHost {
  readonly library: Library;
  readonly circuits: StudioCircuits;
  private readonly o: HostOptions;
  private manual: ManualSession | null = null;
  /** 수동 모드 화면에 새 상태를 보낼 때 모아서 한 번 (한 번에 여러 칸을 고치면 여러 번 바뀐다) */
  private readonly push = new DelayedWriter(() => this.onManual?.(this.manual?.view() ?? null), 40);
  private onManual: ((view: unknown) => void) | null = null;
  private liveAssets: AssetMap | null = null;
  private lastAssets = '';

  constructor(o: HostOptions) {
    this.o = o;
    this.library = new Library(o.dir);
    this.circuits = new StudioCircuits(o.engine.circuits, path.join(o.dir, 'circuits'));
    const live = readJson(path.join(o.dir, 'live.json')) as Record<string, unknown> | null;
    if (live && o.remember) {
      const roster = live.roster ? readRoster(live.roster, []) : null;
      o.engine.overrides.load(readOverride(live, roster));
      this.refreshLiveAssets();
    }
    this.lastAssets = JSON.stringify(this.assets());
  }

  /** 지난번에 쓰던 모드로 시작 */
  start(): void {
    if (!this.o.remember) return;
    const s = readJson(path.join(this.o.dir, 'state.json')) as Partial<StateFile> | null;
    if (s?.mode && s.mode !== 'live' && OPERATING_MODES.includes(s.mode)) this.enter(s.mode);
  }

  get mode(): OperatingMode { return this.o.engine.mode; }

  private enter(mode: OperatingMode): void {
    // 이전 수동 세션은 엔진이 dispose 한다
    this.push.cancel();
    this.manual = mode === 'manual' ? new ManualSession({ file: path.join(this.o.dir, 'manual.json'), circuits: this.circuits, onChange: () => this.manualChanged() }) : null;
    this.o.engine.setMode(mode, this.manual);
    this.lastAssets = JSON.stringify(this.assets());
  }

  setMode(mode: OperatingMode): void {
    if (mode === this.mode) return;
    this.enter(mode);
    if (this.o.remember) writeAtomic(path.join(this.o.dir, 'state.json'), JSON.stringify({ schema: 1, mode } satisfies StateFile));
    this.o.broadcast({ type: 'mode', mode });
  }

  private manualChanged(): void {
    this.push.touch();
    this.assetsMaybeChanged();
  }
  /** 로고·사진 표가 바뀌면 방송 화면을 새로 고친다 (그림 주소는 페이지를 처음 그릴 때 읽는다) */
  private assetsMaybeChanged(): void {
    if (!this.manual && this.mode === 'manual') return;
    const k = JSON.stringify(this.assets());
    if (k === this.lastAssets) return;
    this.lastAssets = k;
    this.o.broadcast({ type: 'assetsChanged', slot: 'roster' });
  }

  /** 수동 모드 상태를 받아 볼 곳 (WebSocket) */
  subscribeManual(fn: (view: unknown) => void): void { this.onManual = fn; }
  manualView(): unknown { return this.manual?.view() ?? null; }

  private assets(): AssetMap | null { return this.manual ? this.manual.assets : this.mode === 'live' ? this.liveAssets : null; }

  /** /api/settings.js 뒤에 붙는 것: 방송 화면이 처음 그릴 때 읽는다. 실시간에서 로스터를 안 쓰면 아무것도 없다 (예전과 같은 파일) */
  bootScript(): string {
    const a = this.assets();
    return a ? `window.MINION_ASSETS=${JSON.stringify(a).replace(/</g, '\\u003c')};` : '';
  }

  dispose(): void { this.push.cancel(); if (this.manual) { this.o.engine.setMode('live'); this.manual = null; } }

  // ───────── 주소 ─────────

  private route(p: string): ((req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<void>) | null {
    const under = (base: string) => p === base || p.startsWith(`${base}/`);
    if (under('/api/mode')) return this.modeApi;
    if (under('/api/manual')) return this.manualApi;
    if (under('/api/race/external')) return this.externalApi;
    if (under('/api/live/override')) return this.liveApi;
    if (under('/api/championships')) return this.championshipApi;
    if (under('/api/studio')) return this.studioApi;
    if (p.startsWith(ASSET_ROUTE)) return this.imageApi;
    return /^\/studio\/[a-z]+\.js$/.test(p) ? this.scriptApi : null;
  }
  /** 여기서 맡는 주소인지 */
  owns(pathname: string): boolean { return this.route(pathname) !== null; }

  async handle(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    try { await this.route(url.pathname)!.call(this, req, res, url); } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof HttpError) json(res, e.status, { error: e.message, ...e.extra });
      else { console.error('[studio]', e); json(res, 500, { error: String((e as Error)?.message ?? e) }); }
    }
  }

  private async modeApi(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method === 'PUT') {
      requireOwn(req);
      const mode = (await readObject(req)).mode;
      if (!OPERATING_MODES.includes(mode as OperatingMode)) bad('모르는 모드입니다');
      this.setMode(mode as OperatingMode);
    } else if (req.method !== 'GET') throw new HttpError(405, '쓸 수 없는 요청입니다');
    json(res, 200, { mode: this.mode, modes: OPERATING_MODES, own: isOwn(req) });
  }

  /** 편집 화면 코드. 묶다가 생긴 오류는 화면의 콘솔에서 바로 보이게 한다 */
  private async scriptApi(_req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const code = (await studioScript(path.basename(url.pathname, '.js'))) ?? notFound();
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(code);
  }

  // ── 그림

  private async imageApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const f = this.library.imageFile(url.pathname.slice(ASSET_ROUTE.length)) ?? notFound();
    const ext = path.extname(f).slice(1);
    // 이름이 내용의 해시라 바뀌지 않는다. SVG를 주소창에서 바로 열어도 안에 든 스크립트가 돌지 않게 막는다
    res.writeHead(200, { 'Content-Type': IMAGE_MIME[ext] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(f).pipe(res);
  }

  private async studioApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    requireOwn(req);
    const route = url.pathname.slice('/api/studio/'.length);
    if (route === 'images' && req.method === 'POST') {
      const ref = this.library.addImage(await readBody(req, MAX_IMAGE));
      if (!ref) throw new HttpError(415, 'PNG·JPG·WebP·SVG 그림만 넣을 수 있습니다');
      return json(res, 200, { ref, url: `${ASSET_ROUTE}${ref.slice(6)}` });
    }
    if (route === 'circuits' || route.startsWith('circuits/')) return this.circuitApi(req, res, route.split('/')[1]);
    notFound();
  }

  /** 수동·Studio가 고르는 서킷. 0–127은 읽기만, 사용자 서킷(1000부터)은 만들고 고친다 */
  private async circuitApi(req: http.IncomingMessage, res: http.ServerResponse, key: string | undefined): Promise<void> {
    const cs = this.circuits, id = key ? Number(key) : null;
    if (req.method === 'GET') return json(res, 200, id === null ? { circuits: cs.list() } : { circuit: cs.file(id) ?? notFound('서킷이 없습니다'), info: cs.info(id), custom: cs.get(id) });
    if (req.method === 'DELETE') { if (id === null || !cs.remove(id)) notFound('서킷이 없습니다'); return json(res, 200, { ok: true, circuits: cs.list() }); }
    if (req.method !== (id === null ? 'POST' : 'PUT')) throw new HttpError(405, '쓸 수 없는 요청입니다');
    const r = cs.save(id, (await readObject(req)) as unknown as CircuitInput);
    if (typeof r === 'string') bad(r);
    else json(res, 200, { circuit: r, circuits: cs.list() });
  }

  // ── 챔피언십

  private async championshipApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    requireOwn(req);
    const [id, action] = url.pathname.split('/').slice(3).map(decodeURIComponent);
    const lib = this.library;
    if (!id) {
      if (req.method === 'GET') return json(res, 200, { championships: lib.list() });
      if (req.method !== 'POST') throw new HttpError(405, '쓸 수 없는 요청입니다');
      const b = await readObject(req), name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
      if (!name) bad('챔피언십 이름을 넣어 주세요');
      return json(res, 200, { championship: lib.create(name) });
    }
    const cur = lib.get(id) ?? notFound('챔피언십이 없습니다');
    if (action === 'export' && req.method === 'GET') {
      const data = lib.exportFile(id);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="MINION-championship-${id}.json"`, 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data, null, 1));
      return;
    }
    if (action === 'duplicate' && req.method === 'POST') { const b = await readObject(req); return json(res, 200, { championship: lib.duplicate(id, typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : `${cur.name} 2`) }); }
    if (action) notFound();
    if (req.method === 'GET') return json(res, 200, { championship: cur });
    if (req.method === 'DELETE') { lib.remove(id); return json(res, 200, { ok: true }); }
    if (req.method === 'PUT') {
      const r = lib.save(id, (await readObject(req, 8 * 1024 * 1024)).championship);
      if (r.conflict) return json(res, 409, { error: '다른 창에서 먼저 고쳤습니다. 다시 불러온 뒤 고쳐 주세요', championship: r.championship });
      if (!r.championship) return json(res, 400, { error: '고칠 것이 있어 저장하지 않았습니다', issues: r.issues });
      return json(res, 200, { championship: r.championship, issues: r.issues });
    }
    throw new HttpError(405, '쓸 수 없는 요청입니다');
  }

  /** 요청의 { championshipId, entries } 또는 { roster } → 로스터 사본 */
  private rosterFrom(b: Record<string, unknown>): RosterSnapshot {
    const issues: RosterIssue[] = [];
    let r: RosterSnapshot;
    if (b.roster) r = readRoster(b.roster, issues);
    else {
      const c = this.library.get(String(b.championshipId)) ?? notFound('챔피언십이 없습니다');
      r = snapshotRoster(c, Array.isArray(b.entries) ? (b.entries as Entry[]) : entriesFrom(c), new Date().toISOString());
      r = readRoster(r, issues);
    }
    if (issues.some((i) => i.level === 'error')) throw new HttpError(400, '로스터에 고칠 것이 있습니다', { issues });
    return r;
  }

  // ── 수동 모드

  private async manualApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    requireOwn(req);
    const m = this.manual;
    if (!m) throw new HttpError(409, '수동 모드가 아닙니다', { mode: this.mode });
    if (url.pathname === '/api/manual' && req.method === 'GET') return json(res, 200, { view: m.view() });
    if (url.pathname !== '/api/manual/op' || req.method !== 'POST') notFound();
    const b = await readObject(req, 8 * 1024 * 1024);
    const list = Array.isArray(b.cells) ? (b.cells as { e: string | null; k: string; v: Scalar | null }[]) : [];
    const ok = (extra: Record<string, unknown> = {}) => json(res, 200, { ok: true, ...extra, view: m.view() });
    switch (b.op) {
      case 'write': { const err = m.write(list); if (err) bad(err); return ok(); }
      case 'order': if (!Array.isArray(b.order)) bad('순서가 없습니다'); m.setOrder((b.order as unknown[]).map(String)); return ok();
      case 'release': m.release(list); return ok();
      case 'undo': return ok({ done: m.undo() });
      case 'redo': return ok({ done: m.redo() });
      case 'run': m.setRunning(b.on === true); return ok();
      case 'reset': m.reset(); return ok();
      case 'event': { const r = m.fire(b); if ('errors' in r) bad(r.errors.join('\n'), { errors: r.errors }); else return ok({ event: r.event }); return; }
      case 'take': { const c = m.take(b as never); if (typeof c === 'string') bad(c); return ok({ cue: c }); }
      case 'update': if (!m.update(String(b.id), b as never)) notFound('이미 꺼진 그래픽입니다'); return ok();
      case 'clear': m.clear(b.ids === null ? null : Array.isArray(b.ids) ? b.ids.map(String) : bad('끌 그래픽이 없습니다')); return ok();
      case 'configure': {
        const roster = b.championshipId || b.roster ? this.rosterFrom(b) : null;
        m.configure({
          ...(roster ? { roster } : {}), ...(b.circuitId === null || typeof b.circuitId === 'number' ? { circuitId: b.circuitId } : {}),
          ...(b.event && typeof b.event === 'object' ? { event: Object.fromEntries(Object.entries(b.event as Record<string, unknown>).filter(([k, v]) => ['round', 'event', 'championship', 'series', 'season'].includes(k) && typeof v === 'string').map(([k, v]) => [k, (v as string).slice(0, 80)])) } : {}),
          ...(b.basis === 'gap' || b.basis === 'interval' ? { basis: b.basis } : {}), ...(b.rules === 'drs' || b.rules === 'aero2026' ? { rules: b.rules } : {}),
        });
        return ok();
      }
      default: bad('모르는 조작입니다');
    }
  }

  private async externalApi(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    requireOwn(req);
    if (req.method !== 'POST') throw new HttpError(405, '쓸 수 없는 요청입니다');
    if (!this.manual) throw new HttpError(409, '수동 모드에서만 받습니다', { mode: this.mode });
    json(res, 200, this.manual.feed(await readObject(req)));
  }

  // ── 실시간 덮어쓰기

  private refreshLiveAssets(): void { const r = this.o.engine.overrides.config.roster; this.liveAssets = r && r.entries.length ? liveAssetMapOf(new OverlayBuilder(r)) : null; }
  private saveLive(): void { writeAtomic(path.join(this.o.dir, 'live.json'), JSON.stringify(this.o.engine.overrides.config)); }

  private async liveApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    requireOwn(req);
    const e = this.o.engine, ov = e.overrides;
    const view = () => ({ mode: this.mode, config: ov.config, fields: LIVE_FIELDS, sessionFields: LIVE_SESSION_FIELDS, table: ov.table(e.state), session: e.state.session ? { totalLaps: e.state.session.totalLaps } : null });
    if (!url.pathname.endsWith('/op')) { if (req.method !== 'GET') throw new HttpError(405, '쓸 수 없는 요청입니다'); return json(res, 200, view()); }
    if (req.method !== 'POST') throw new HttpError(405, '쓸 수 없는 요청입니다');
    const b = await readObject(req, 8 * 1024 * 1024), key = String(b.key ?? '');
    switch (b.op) {
      case 'roster': ov.setRoster(b.championshipId || b.roster ? this.rosterFrom(b) : null); this.refreshLiveAssets(); break;
      case 'match': ov.setMatch(b.match === 'name' ? 'name' : 'number'); break;
      case 'link': ov.link(key, b.entryId === undefined ? undefined : b.entryId === null ? null : String(b.entryId)); break;
      case 'set': { const err = ov.set(e.state, key, String(b.k), b.v); if (err) bad(err); break; }
      case 'release': { const k = b.k; if (k !== undefined && !isFieldKey(k)) bad('모르는 항목입니다'); ov.release(key, k as never); break; }
      case 'session': {
        if (!LIVE_SESSION_FIELDS.includes(b.k as LiveSessionField)) bad('모르는 항목입니다');
        const k = b.k as LiveSessionField, v = b.v === null ? null : checkValue(sessionFieldDef(k), b.v);
        if (v === undefined) bad('값이 올바르지 않습니다');
        ov.setSession(e.state, k, v as Scalar | null);
        break;
      }
      case 'clear': ov.clearValues(); break;
      default: bad('모르는 조작입니다');
    }
    this.saveLive();
    this.assetsMaybeChanged();
    e.touch();
    json(res, 200, view());
  }
}
