/** Studio·수동 모드 API가 같이 쓰는 HTTP 도구 */
import type http from 'node:http';

export class HttpError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra; }
}
export const bad = (message: string, extra?: Record<string, unknown>): never => { throw new HttpError(400, message, extra); };
export const notFound = (message = '찾지 못했습니다'): never => { throw new HttpError(404, message); };

export function isLoopback(req: http.IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

/**
 * 이 PC의 이 앱이 보낸 요청인지.
 * - 접속한 곳이 이 PC이고
 * - 주소창의 이름도 이 PC이고 (다른 사이트가 자기 도메인을 127.0.0.1로 돌려 읽어 가는 DNS rebinding을 막는다)
 * - 쓰기 요청이면 'X-Minion: 1' 머리글이 있어야 한다 (다른 사이트가 몰래 보내는 요청을 막는다: 이 머리글은 CORS 허락 없이 붙일 수 없다)
 */
export function isOwn(req: http.IncomingMessage): boolean {
  if (!isLoopback(req)) return false;
  const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') return false;
  return req.method === 'GET' || req.method === 'HEAD' || req.headers['x-minion'] === '1';
}
/** 이 PC의 이 앱이 연 WebSocket인지 (다른 사이트가 연결하면 Origin이 그 사이트다) */
export function isOwnSocket(req: http.IncomingMessage): boolean {
  if (!isLoopback(req)) return false;
  const o = req.headers.origin;
  if (!o) return true;
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(o).hostname); } catch { return false; }
}
export function requireOwn(req: http.IncomingMessage): void { if (!isOwn(req)) throw new HttpError(403, '이 PC에서만 쓸 수 있습니다'); }

export function json(res: http.ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) { if (!over) { over = true; chunks.length = 0; reject(new HttpError(413, `너무 큽니다 (${Math.round(limit / 1024 / 1024) || 1}MB까지)`)); req.resume(); } } else if (!over) chunks.push(c);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

export async function readObject(req: http.IncomingMessage, limit = 1024 * 1024): Promise<Record<string, unknown>> {
  const b = await readBody(req, limit);
  let v: unknown;
  try { v = JSON.parse(b.toString('utf8')); } catch { return bad('JSON을 읽지 못했습니다'); }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : bad('JSON 객체가 아닙니다');
}
