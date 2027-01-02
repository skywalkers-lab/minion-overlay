import { LAP_TIMER_FIELDS } from '../logic/lapTimerPolicy.ts';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ControlMessage, OverlayEngine } from '../engine.ts';
import type { TowerModeSetting } from '../viewmodel/types.ts';
import { effectiveStyle } from '../logic/trackStyle.ts';
import { applySettings, BATTLE_CUSTOM_FIELDS, defaultTeamColors, defaultTeamNames, LAYOUT_GROUPS, SESSION_GRAPHICS, loadSettings, sanitizeSettings, saveSettings, type OverlaySettings } from '../settings.ts';
import { parseDriverCsv } from '../logic/driverTable.ts';
import { parseStandingsCsv } from '../logic/championship.ts';
import { catalog, existingFile, sniff, validSlot } from './assetCatalog.ts';
import { importAssets } from '../../scripts/import-assets.ts';
import { createZip, readZip, type ZipEntry } from './zip.ts';
import { circuitDetail, listCircuits, previewCircuit } from '../logic/circuitPreview.ts';
import { CORNER_DIRS, parseCircuit, sanitizeUser, sanitizeTracker, emptyUser, type CircuitFile } from '../logic/circuits.ts';
import { TRACK_STYLE_FIELDS, TRACK_MAP_MODES } from '../logic/trackStyle.ts';
import { StudioHost } from '../studio/server/host.ts';
import { isOwnSocket } from '../studio/server/http.ts';

// 데스크톱 앱 배포판은 서버를 한 파일로 묶어 돌리므로 렌더러 폴더를 환경 변수로 알려 준다
const RENDERER_DIR = process.env.MINION_RENDERER_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../renderer');
/** 공식 서체·로고 같은 개인용 에셋 폴더. 저장소에는 올리지 않는다(.gitignore). --assets 로 바꿀 수 있다 */
export const DEFAULT_ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/local');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.json': 'application/json; charset=utf-8',
};

const VM_BACKLOG_BYTES = 256 * 1024; // 클라이언트가 이만큼 못 받아 갔으면 VM 프레임을 건너뛴다 (약 30프레임)
const MAX_UPLOAD = 20 * 1024 * 1024;
/** 에셋 묶음 파일 크기 한도 */
const MAX_PACK = 1024 * 1024 * 1024;
/** 묶음에 넣고 풀 수 있는 파일 종류 (에셋 폴더 안의 그림·글꼴·영상·설정) */
const PACK_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.otf', '.ttf', '.woff', '.woff2', '.mp4', '.webm', '.json']);

function packFiles(root: string): ZipEntry[] {
  const out: ZipEntry[] = [];
  const walk = (dir: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) walk(full);
      else if (d.isFile() && PACK_EXT.has(path.extname(d.name).toLowerCase())) {
        out.push({ name: path.relative(root, full).split(path.sep).join('/'), data: fs.readFileSync(full), mtime: fs.statSync(full).mtime });
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

/** 묶음 안 경로를 에셋 폴더 안의 안전한 경로로. 폴더 밖·절대 경로·모르는 종류면 null */
export function safePackPath(root: string, name: string): string | null {
  const n = name.replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[a-zA-Z]:/.test(n) || n.split('/').some((x) => x === '..' || x === '')) return null;
  if (!PACK_EXT.has(path.extname(n).toLowerCase())) return null;
  const dest = path.resolve(root, n);
  return dest.startsWith(path.resolve(root) + path.sep) ? dest : null;
}

function isLocal(req: http.IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function json(res: http.ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const MODES: ReadonlySet<string> = new Set(['auto', 'interval', 'leader', 'currentTyre', 'startingTyres', 'gainedLost', 'pitStops', 'names', 'qualifying']);

/** 클라이언트가 보낸 제어 메시지를 검증한다. 모르는 형식은 버린다. cars = 고를 수 있는 차 수 (게임은 24칸, 수동 모드는 로스터만큼) */
export function parseControl(raw: string, cars = 24): ControlMessage | null {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof msg !== 'object' || msg === null) return null;
  const m = msg as Record<string, unknown>;
  if (m.type === 'setTowerMode' && typeof m.mode === 'string' && MODES.has(m.mode)) {
    return { type: 'setTowerMode', mode: m.mode as TowerModeSetting };
  }
  if (m.type === 'onboard' && typeof m.on === 'boolean') return { type: 'onboard', on: m.on, ...(m.style === 'halo' || m.style === 'halo2' || m.style === 'box' ? { style: m.style } : {}) };
  if (m.type === 'towerVisible' && typeof m.on === 'boolean') return { type: 'towerVisible', on: m.on };
  if (m.type === 'pitWindow' && typeof m.on === 'boolean') return { type: 'pitWindow', on: m.on };
  if (m.type === 'fastestSectors' && typeof m.on === 'boolean') return { type: 'fastestSectors', on: m.on };
  if (m.type === 'speedTrap' && typeof m.on === 'boolean') return { type: 'speedTrap', on: m.on };
  if (m.type === 'championship' && typeof m.on === 'boolean') return { type: 'championship', on: m.on };
  if (m.type === 'champTower' && (m.kind === 'drivers' || m.kind === 'constructors' || m.kind === 'off')) return { type: 'champTower', kind: m.kind };
  if (m.type === 'sessionInfo' && typeof m.on === 'boolean') return { type: 'sessionInfo', on: m.on };
  if (m.type === 'trackMap' && typeof m.on === 'boolean') return { type: 'trackMap', on: m.on };
  if (m.type === 'trackMapCorners' && (m.on === undefined || typeof m.on === 'boolean')) return { type: 'trackMapCorners', ...(typeof m.on === 'boolean' ? { on: m.on } : {}) };
  if (m.type === 'lapTimer' && (m.action === 'auto' || m.action === 'hide' || m.action === 'show')) return { type: 'lapTimer', action: m.action };
  if (m.type === 'teamRadio' && (m.carIndex === null || (Number.isInteger(m.carIndex) && (m.carIndex as number) >= 0 && (m.carIndex as number) < cars))) {
    const quote = typeof m.quote === 'string' ? m.quote.slice(0, 200) : null;
    return { type: 'teamRadio', carIndex: m.carIndex as number | null, quote };
  }
  if (m.type === 'highlight' && (m.carIndex === null || (Number.isInteger(m.carIndex) && (m.carIndex as number) >= 0 && (m.carIndex as number) < cars))) {
    return { type: 'highlight', carIndex: m.carIndex as number | null };
  }
  return null;
}

export interface ServerOptions {
  /** 챔피언십·프로젝트를 두는 폴더. 기본은 에셋 폴더 옆의 studio */
  studioDir?: string;
  /** 마지막으로 쓴 운영 모드를 기억하고 이어 간다 (npm start) */
  remember?: boolean;
}

/**
 * Debug Renderer 정적 파일과 View Model WebSocket(/ws)을 같은 포트로 제공한다.
 * OBS 브라우저 소스에는 http://localhost:<port>/debug/ 를 넣는다.
 */
export function startServer(engine: OverlayEngine, port: number, assetsDir: string = DEFAULT_ASSETS_DIR, opts: ServerOptions = {}): http.Server {
  const assetsRoot = path.resolve(assetsDir);
  let settings: OverlaySettings = loadSettings(assetsRoot);
  applySettings(settings);
  // 공통 서킷 데이터: <에셋 폴더>/circuits/<trackId>.json (배운 트랙 형상 + 사용자 편집). 재시작해도 남는다
  engine.circuits.setDir(path.join(assetsRoot, 'circuits'));
  let broadcast: (msg: unknown) => void = () => {};
  let wssClients = () => 0;
  // 운영 모드와 MINION Studio (src/studio/server). 자기 주소만 맡고 나머지는 아래가 예전처럼 처리한다
  const studio = new StudioHost({ engine, dir: path.resolve(opts.studioDir ?? path.join(path.dirname(assetsRoot), 'studio')), broadcast: (m) => broadcast(m), remember: opts.remember ?? false });

  /** 코너 번호 켜기·끄기 (단축키·운영 화면). 다음 실행에도 남게 설정에 저장하고, 지금 서킷에 따로 정한 값이 있으면 지워서 바로 보이게 한다 */
  function setTrackCorners(on?: boolean): void {
    const id = engine.state.session?.trackId;
    const c = id !== undefined ? engine.circuits.get(id) : undefined;
    const next = on ?? !effectiveStyle(c?.user.style).showCorners;
    settings = { ...settings, options: { ...settings.options, trackMapStyle: { ...settings.options.trackMapStyle, showCorners: next } } };
    saveSettings(assetsRoot, settings);
    applySettings(settings);
    if (c && c.user.style.showCorners !== undefined) {
      const style = { ...c.user.style };
      delete style.showCorners;
      engine.circuits.setUser(c.trackId, { ...c.user, style });
    }
    engine.touch();
    broadcast({ type: 'settings', settings });
  }

  /**
   * 설정 창 API. 읽기는 누구나, 쓰기는 이 PC에서만 (다른 기기 미리보기에서는 못 바꾼다).
   * 쓰기 요청은 'X-Minion: 1' 머리글이 있어야 한다: 다른 웹사이트가 몰래 보내는 요청(CSRF)을 막는다.
   */
  /** 묶음(zip 또는 풀어 둔 폴더)의 파일을 에셋 폴더 제자리에 넣는다. settings.json이 있으면 설정도 바꾼다 */
  function restore(entries: ZipEntry[]): { count: number; skipped: number; settings: boolean } {
    let count = 0, skipped = 0, hasSettings = false;
    for (const e of entries) {
      const dest = safePackPath(assetsRoot, e.name);
      if (!dest) { skipped++; continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.data);
      count++;
      if (path.relative(assetsRoot, dest) === 'settings.json') hasSettings = true;
    }
    if (hasSettings) {
      // 수신 포트는 이 PC의 게임 설정에 맞춘 값이라, 다른 PC에서 만든 묶음을 가져와도 바꾸지 않는다
      settings = { ...loadSettings(assetsRoot), network: settings.network };
      saveSettings(assetsRoot, settings);
      applySettings(settings);
      broadcast({ type: 'settings', settings });
    }
    if (entries.some((e) => e.name.replace(/\\/g, '/').startsWith('circuits/'))) { engine.circuits.setDir(path.join(assetsRoot, 'circuits')); engine.touch(); }
    broadcast({ type: 'assetsChanged', slot: '*' });
    return { count, skipped, settings: hasSettings };
  }

  /**
   * 서킷 편집기 API (2026-12-16).
   * GET  /api/circuits                 목록 + 입력칸 정의
   * GET  /api/circuits/export          전부 내보내기 (JSON)
   * POST /api/circuits/import[?dry=1]  가져오기 (하나 또는 { circuits: [...] }). dry=1이면 검증만
   * GET  /api/circuits/<id>            편집기 데이터 (중심선·피트·섹터·마샬 구간·자동/사용자 코너·검증)
   * PUT  /api/circuits/<id>            사용자 값 저장 { user }. 오류가 있으면 저장하지 않음
   * DELETE /api/circuits/<id>?part=    user|corners|style|zones|drs|directions|learned 되돌리기 (directions = 코너 방향 데이터 매핑을 트랙 ID 기준으로)
   * POST /api/circuits/<id>/preview    편집 중인 값으로 미리보기 (저장 안 함)
   * GET  /api/circuits/<id>/export     하나 내보내기
   */
  async function circuitsApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[]): Promise<void> {
    const reg = engine.circuits;
    const live = engine.state.session ? engine.state : null;
    const body = async (limit: number) => JSON.parse((await readBody(req, limit)).toString('utf8')) as unknown;
    const download = (name: string, data: unknown) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data, null, 1));
    };
    if (parts.length === 0 && req.method === 'GET') {
      return json(res, 200, { circuits: listCircuits(reg, live), liveTrackId: live?.session?.trackId ?? null, fields: TRACK_STYLE_FIELDS, modes: TRACK_MAP_MODES, cornerDirs: CORNER_DIRS });
    }
    if (parts[0] === 'export' && parts.length === 1 && req.method === 'GET') return download(`MINION-circuits-${new Date().toISOString().slice(0, 10)}.json`, { schema: 1, circuits: reg.list() });
    if (parts[0] === 'import' && parts.length === 1 && req.method === 'POST') {
      let raw: any;
      try { raw = await body(16 * 1024 * 1024); } catch { return json(res, 400, { error: 'JSON을 읽지 못했습니다' }); }
      const list: unknown[] = Array.isArray(raw?.circuits) ? raw.circuits : [raw];
      const results = list.slice(0, 100).map((r) => {
        const { circuit, issues } = parseCircuit(r);
        return { circuit, trackId: circuit?.trackId ?? null, name: circuit?.name ?? null, issues };
      });
      const dry = url.searchParams.get('dry') === '1';
      let imported = 0;
      if (!dry) for (const r of results) if (r.circuit && !r.issues.some((i) => i.level === 'error')) { reg.importCircuit(r.circuit as CircuitFile); imported++; }
      if (imported) engine.touch();
      return json(res, 200, { imported, dry, results: results.map(({ circuit: _c, ...x }) => x) });
    }
    const trackId = Number(parts[0]);
    if (!Number.isInteger(trackId) || trackId < 0 || trackId > 127) return json(res, 404, { error: '서킷 없음' });
    if (!reg.get(trackId)) {
      if (live?.session?.trackId === trackId && live.session.trackLength > 0) reg.ensure(trackId, live.session.trackLength);
      else return json(res, 404, { error: '아직 배운 적 없는 서킷입니다 (그 트랙에서 한 바퀴 이상 달려 주세요)' });
    }
    const c = reg.get(trackId)!;
    if (parts.length === 1 && req.method === 'GET') return json(res, 200, circuitDetail(reg, trackId, live));
    if (parts[1] === 'export' && req.method === 'GET') return download(`MINION-circuit-${c.id}.json`, c);
    if (parts.length === 1 && req.method === 'PUT') {
      let raw: any;
      try { raw = await body(2 * 1024 * 1024); } catch { return json(res, 400, { error: 'JSON을 읽지 못했습니다' }); }
      const { user, issues } = sanitizeUser(raw?.user, c.trackLength);
      if (issues.some((i) => i.level === 'error')) return json(res, 400, { error: '고칠 것이 있어 저장하지 않았습니다', issues });
      // 편집기는 트래커 맞춤 값을 모른다: 안 보냈으면 그대로 둔다
      if (raw?.user && raw.user.tracker === undefined) user.tracker = c.user.tracker ?? null;
      reg.setUser(trackId, user);
      engine.touch();
      return json(res, 200, { ok: true, issues, detail: circuitDetail(reg, trackId, live) });
    }
    // /tracker/ 맞춤 값만 저장 (트래커 화면의 맞춤 모드). tracker: null 이면 기본 배치로
    if (parts[1] === 'tracker' && parts.length === 2 && req.method === 'PUT') {
      let raw: any;
      try { raw = await body(16 * 1024); } catch { return json(res, 400, { error: 'JSON을 읽지 못했습니다' }); }
      reg.setUser(trackId, { ...c.user, tracker: raw?.tracker === null ? null : sanitizeTracker(raw?.tracker), updatedAt: new Date().toISOString() });
      engine.touch();
      return json(res, 200, { ok: true, tracker: reg.get(trackId)!.user.tracker ?? null });
    }
    if (parts.length === 1 && req.method === 'DELETE') {
      const part = url.searchParams.get('part') ?? 'user';
      if (part === 'learned') reg.resetLearned(trackId);
      else {
        const u = part === 'user' ? emptyUser() : { ...c.user };
        if (part === 'corners') u.corners = null;
        if (part === 'style') u.style = {};
        if (part === 'zones') u.zones = {};
        if (part === 'drs') u.drs = [];
        if (part === 'directions') delete u.directionSet;
        if (!['user', 'corners', 'style', 'zones', 'drs', 'directions'].includes(part)) return json(res, 400, { error: '알 수 없는 항목' });
        reg.setUser(trackId, u);
      }
      engine.touch();
      return json(res, 200, { ok: true, detail: circuitDetail(reg, trackId, live) });
    }
    if (parts[1] === 'preview' && req.method === 'POST') {
      let raw: any;
      try { raw = await body(2 * 1024 * 1024); } catch { return json(res, 400, { error: 'JSON을 읽지 못했습니다' }); }
      return json(res, 200, previewCircuit(reg, trackId, raw ?? {}, live));
    }
    return json(res, 404, { error: 'not found' });
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const route = url.pathname.slice('/api/'.length);
    const write = req.method !== 'GET';
    if (write && (!isLocal(req) || req.headers['x-minion'] !== '1')) return json(res, 403, { error: '이 PC의 설정 창에서만 바꿀 수 있습니다' });
    if (route === 'catalog' && req.method === 'GET') {
      const cats = catalog(assetsRoot).map((c) => ({
        ...c,
        slots: c.slots.map((sl) => {
          const f = existingFile(assetsRoot, sl.slot);
          return { ...sl, file: f, mtime: f ? Math.round(fs.statSync(path.join(assetsRoot, f)).mtimeMs) : null };
        }),
      }));
      return json(res, 200, { assetsDir: assetsRoot, categories: cats });
    }
    if (route === 'settings' && req.method === 'GET') return json(res, 200, { settings, defaultTeamColors: defaultTeamColors(), defaultTeamNames: defaultTeamNames(), layoutGroups: LAYOUT_GROUPS, sessionGraphics: SESSION_GRAPHICS, battleCustomFields: BATTLE_CUSTOM_FIELDS, lapTimerFields: LAP_TIMER_FIELDS });
    if (route === 'settings.js' && req.method === 'GET') {
      // 오버레이가 처음 읽을 때 바로 쓰도록 스크립트로도 준다 (모양 선택은 페이지를 처음 그릴 때 정해진다)
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`window.MINION_SETTINGS=${JSON.stringify(settings).replace(/</g, '\\u003c')};window.MINION_LAYOUT=${JSON.stringify(LAYOUT_GROUPS)};${studio.bootScript()}`);
      return;
    }
    if (route === 'network' && req.method === 'GET') {
      // 다른 기기에서 보기: 이 PC의 내부망 주소들
      const addrs: string[] = [];
      for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
      return json(res, 200, { port, addrs });
    }
    // 설정 창의 수신 포트 상태 줄. 목업·리플레이는 UDP를 받지 않으므로 null
    if (route === 'udp' && req.method === 'GET') return json(res, 200, { udp: engine.receiver?.status() ?? null });
    if (route === 'championship/csv' && req.method === 'POST') {
      let text = '';
      try { text = (await readBody(req, 256 * 1024)).toString('utf8'); } catch { return json(res, 400, { error: '파일이 너무 큽니다' }); }
      return json(res, 200, parseStandingsCsv(text));
    }
    if (route === 'drivers/csv' && req.method === 'POST') {
      // 드라이버 이름 표 CSV → 표 (저장은 설정 창이 PUT /api/settings로)
      let text = '';
      try { text = (await readBody(req, 256 * 1024)).toString('utf8'); } catch { return json(res, 400, { error: '파일이 너무 큽니다' }); }
      return json(res, 200, parseDriverCsv(text));
    }
    if (route === 'participants' && req.method === 'GET') {
      // 드라이버 이름 표 도우미: 지금 게임이 보내는 참가자 (원래 이름 = 표의 match)
      const list = engine.state.cars.filter((c) => c.participant && c.participant.name).map((c) => {
        const p = c.participant as typeof c.participant & { rawName?: string };
        return { index: c.index, game: p!.rawName ?? p!.name, name: p!.name, number: p!.raceNumber, teamId: p!.teamId, ai: p!.aiControlled === 1 };
      });
      return json(res, 200, { participants: list });
    }
    if (route === 'diag' && req.method === 'GET') {
      const st = engine.stats();
      return json(res, 200, {
        time: new Date().toISOString(), platform: `${process.platform} ${os.release()} ${process.arch}`, node: process.version,
        uptimeSec: Math.round(process.uptime()), viewers: wssClients(), assetsDir: assetsRoot,
        assets: catalog(assetsRoot).map((c) => `${c.id} ${c.slots.filter((sl) => existingFile(assetsRoot, sl.slot)).length}/${c.slots.length}`),
        ...st, settings,
      });
    }
    if (route === 'circuits' || route.startsWith('circuits/')) return circuitsApi(req, res, url, route.split('/').slice(1));
    if (route === 'settings' && req.method === 'PUT') {
      let raw: unknown;
      try { raw = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')); } catch { return json(res, 400, { error: '잘못된 설정' }); }
      settings = sanitizeSettings(raw);
      saveSettings(assetsRoot, settings);
      applySettings(settings);
      await engine.receiver?.setPort(settings.network.udpPort);
      broadcast({ type: 'settings', settings });
      return json(res, 200, { settings });
    }
    if (route === 'import' && req.method === 'POST') {
      // 폴더에서 한 번에 가져오기 (npm run assets 와 같은 규칙: 'F1 Logo.png', 'Team Logos/Ferrari.png', 'Photos/George Russell.png' 등)
      let dir = '';
      try { dir = String(JSON.parse((await readBody(req, 8 * 1024)).toString('utf8')).dir ?? ''); } catch { /* 아래에서 거절 */ }
      dir = dir.trim().replace(/^"(.*)"$/, '$1');
      // 에셋 묶음 zip 경로를 넣었거나, 묶음을 풀어 둔 폴더(settings.json · teams/ · fonts/ ...)를 골랐으면 그대로 되돌린다 (2026-12-13: 친구 PC에서 묶음 적용이 안 됨)
      if (dir && fs.existsSync(dir) && fs.statSync(dir).isFile() && dir.toLowerCase().endsWith('.zip')) {
        try { return json(res, 200, { ...restore(readZip(fs.readFileSync(dir))), pack: true }); } catch (e) { return json(res, 400, { error: `묶음 파일을 읽지 못했습니다: ${(e as Error).message}` }); }
      }
      if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return json(res, 400, { error: '폴더를 찾지 못했습니다' });
      { // 묶음을 푼 폴더: 안에 또 한 겹 폴더가 있어도(압축 풀기 기본 동작) 찾는다
        const looksPack = (d: string) => fs.existsSync(path.join(d, 'settings.json')) || ['teams', 'drivers', 'brand', 'fonts', 'design'].filter((x) => fs.existsSync(path.join(d, x))).length >= 2;
        let root = looksPack(dir) ? dir : null;
        if (!root) { const subs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()); if (subs.length === 1 && looksPack(path.join(dir, subs[0]!.name))) root = path.join(dir, subs[0]!.name); }
        if (root && path.resolve(root) !== assetsRoot) return json(res, 200, { ...restore(packFiles(root)), pack: true });
      }
      const done = importAssets([dir], assetsRoot);
      broadcast({ type: 'assetsChanged', slot: '*' });
      return json(res, 200, { count: done.length, targets: done.map((d) => d.target) });
    }
    if (route === 'pack' && req.method === 'GET') {
      // 에셋 묶음 내보내기 (사용자 2026-12-13): 에셋 폴더 전체(그림·글꼴·settings.json)를 zip 하나로. 개인 에셋이라 이 PC에서만
      if (!isLocal(req)) return json(res, 403, { error: '이 PC에서만 내보낼 수 있습니다' });
      const files = packFiles(assetsRoot);
      const zip = createZip(files);
      const d = new Date(); const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zip.length, 'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="MINION-assets-${stamp}.zip"` });
      res.end(zip);
      return;
    }
    if (route === 'pack' && req.method === 'POST') {
      // 에셋 묶음 가져오기: 같은 경로의 파일은 덮어쓰고, 묶음에 없는 파일은 그대로 둔다. settings.json이 있으면 설정도 바꾼다
      let entries: ZipEntry[];
      try { entries = readZip(await readBody(req, MAX_PACK)); } catch (e) { return json(res, 400, { error: `묶음 파일을 읽지 못했습니다: ${(e as Error).message}` }); }
      const r = restore(entries);
      return json(res, 200, r);
    }
    if (route === 'assets' && (req.method === 'PUT' || req.method === 'DELETE')) {
      const slot = url.searchParams.get('slot') ?? '';
      if (!validSlot(slot)) return json(res, 400, { error: '바꿀 수 없는 칸입니다' });
      const olds = slot.startsWith('fonts/') ? [`${slot}.otf`, `${slot}.ttf`] : [slot];
      if (req.method === 'DELETE') {
        for (const o of olds) fs.rmSync(path.join(assetsRoot, o), { force: true });
      } else {
        let buf: Buffer;
        try { buf = await readBody(req, MAX_UPLOAD); } catch { return json(res, 413, { error: '파일이 너무 큽니다 (20MB까지)' }); }
        const ext = sniff(slot, buf);
        if (!ext) return json(res, 415, { error: slot.startsWith('fonts/') ? 'OTF·TTF 글꼴 파일만 올릴 수 있습니다' : 'PNG 그림만 올릴 수 있습니다' });
        const target = slot.startsWith('fonts/') ? `${slot}${ext}` : slot;
        for (const o of olds) if (o !== target) fs.rmSync(path.join(assetsRoot, o), { force: true });
        const dest = path.join(assetsRoot, target);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
      }
      broadcast({ type: 'assetsChanged', slot });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'not found' });
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (studio.owns(url.pathname)) { void studio.handle(req, res, url); return; }
    if (url.pathname.startsWith('/api/')) {
      api(req, res, url).catch((e) => json(res, 500, { error: String(e?.message ?? e) }));
      return;
    }
    let rel = decodeURIComponent(url.pathname);
    // /tracker/ = 방송 화면의 트래커 모드 (배경 그림 + 순위표 + 큰 지도)
    if (rel === '/tracker' || rel === '/tracker/') {
      const q = new URLSearchParams(url.search); q.set('tracker', '1');
      res.writeHead(302, { Location: `/broadcast/?${q.toString()}` });
      res.end();
      return;
    }
    if (rel === '/') {
      res.writeHead(302, { Location: '/broadcast/' });
      res.end();
      return;
    }
    // /assets/* 는 저장소 밖(또는 .gitignore된) 로컬 에셋 폴더에서 제공한다. 없으면 404 → 렌더러가 무료 서체·색 칩으로 대체
    const isAsset = rel.startsWith('/assets/');
    const root = isAsset ? assetsRoot : RENDERER_DIR;
    if (isAsset) rel = rel.slice('/assets'.length);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(root, '.' + rel);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  const send = (ws: WebSocket, data: string) => {
    if (ws.readyState === ws.OPEN) ws.send(data);
  };
  wssClients = () => wss.clients.size;
  broadcast = (msg) => { const data = JSON.stringify(msg); for (const ws of wss.clients) send(ws, data); };
  // /tracker/ 페이지 연결: 'view' 인사를 보낸 연결에만 화면 px 지도(tracker)를 붙인다 (방송 화면에는 안 보냄)
  const trackerClients = new WeakSet<WebSocket>();
  // 수동 모드 운영 창: 경기 데이터가 바뀔 때마다 전체 상태를 받는다
  const manualClients = new Set<WebSocket>();
  studio.subscribeManual((view) => { if (!manualClients.size) return; const data = JSON.stringify({ type: 'manual', view }); for (const ws of manualClients) send(ws, data); });
  engine.on('vm', (vm) => {
    const data = JSON.stringify({ type: 'vm', vm });
    let tdata: string | null = null;
    for (const ws of wss.clients) {
      // VM은 매번 전체 상태라 밀린 프레임은 버려도 된다: 느린 연결(OBS 탭이 멈춘 경우 등)에 쌓이지 않게 한다
      if (ws.bufferedAmount > VM_BACKLOG_BYTES) continue;
      if (trackerClients.has(ws)) send(ws, (tdata ??= JSON.stringify({ type: 'vm', vm: { ...vm, tracker: engine.trackerVM() } })));
      else send(ws, data);
    }
  });
  wss.on('connection', (ws, req) => {
    send(ws, JSON.stringify({ type: 'settings', settings }));
    send(ws, JSON.stringify({ type: 'vm', vm: engine.viewModel() }));
    ws.on('close', () => manualClients.delete(ws));
    ws.on('message', (raw) => {
      const text = raw.toString();
      if (text.length < 200 && /"type":"view"/.test(text)) {
        try {
          const m = JSON.parse(text);
          if (m?.type === 'view' && m.view === 'tracker') { trackerClients.add(ws); send(ws, JSON.stringify({ type: 'vm', vm: { ...engine.viewModel(), tracker: engine.trackerVM() } })); }
          if (m?.type === 'view' && m.view === 'manual' && isOwnSocket(req)) { manualClients.add(ws); send(ws, JSON.stringify({ type: 'manual', view: studio.manualView() })); }
        } catch { /* 무시 */ }
        return;
      }
      const msg = parseControl(text, engine.mode === 'manual' ? 100 : 24);
      if (msg?.type === 'trackMapCorners' && engine.mode === 'live') setTrackCorners(msg.on);
      else if (msg) engine.control(msg);
    });
  });

  studio.start();
  server.on('close', () => studio.dispose());
  server.listen(port, () => console.log(`[http] broadcast: http://localhost:${port}/broadcast/  debug: http://localhost:${port}/debug/`));
  return server;
}
