import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ControlMessage, OverlayEngine } from '../engine.ts';
import type { TowerModeSetting } from '../viewmodel/types.ts';

const RENDERER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../renderer');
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
  '.mp4': 'video/mp4',
};

const MODES: ReadonlySet<string> = new Set(['auto', 'interval', 'leader', 'currentTyre', 'startingTyres', 'gainedLost', 'pitStops', 'names', 'qualifying']);

/** 클라이언트가 보낸 제어 메시지를 검증한다. 모르는 형식은 버린다. */
export function parseControl(raw: string): ControlMessage | null {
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
  if (m.type === 'sessionInfo' && typeof m.on === 'boolean') return { type: 'sessionInfo', on: m.on };
  if (m.type === 'trackMap' && typeof m.on === 'boolean') return { type: 'trackMap', on: m.on };
  if (m.type === 'teamRadio' && (m.carIndex === null || (Number.isInteger(m.carIndex) && (m.carIndex as number) >= 0 && (m.carIndex as number) < 24))) {
    const quote = typeof m.quote === 'string' ? m.quote.slice(0, 200) : null;
    return { type: 'teamRadio', carIndex: m.carIndex as number | null, quote };
  }
  if (m.type === 'highlight' && (m.carIndex === null || (Number.isInteger(m.carIndex) && (m.carIndex as number) >= 0 && (m.carIndex as number) < 24))) {
    return { type: 'highlight', carIndex: m.carIndex as number | null };
  }
  return null;
}

/**
 * Debug Renderer 정적 파일과 View Model WebSocket(/ws)을 같은 포트로 제공한다.
 * OBS 브라우저 소스에는 http://localhost:<port>/debug/ 를 넣는다.
 */
export function startServer(engine: OverlayEngine, port: number, assetsDir: string = DEFAULT_ASSETS_DIR): http.Server {
  const assetsRoot = path.resolve(assetsDir);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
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
  engine.on('vm', (vm) => {
    const data = JSON.stringify({ type: 'vm', vm });
    for (const ws of wss.clients) send(ws, data);
  });
  wss.on('connection', (ws) => {
    send(ws, JSON.stringify({ type: 'vm', vm: engine.viewModel() }));
    ws.on('message', (raw) => {
      const msg = parseControl(raw.toString());
      if (msg) engine.control(msg);
    });
  });

  server.listen(port, () => console.log(`[http] broadcast: http://localhost:${port}/broadcast/  debug: http://localhost:${port}/debug/`));
  return server;
}
