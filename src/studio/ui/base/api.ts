/** 서버 호출. 이 PC에서 연 화면만 쓸 수 있다 (X-Minion 머리글) */
import { M } from './i18n.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) { super(M(String(body.error ?? `HTTP ${status}`))); this.status = status; this.body = body; }
}

const MINE = { 'X-Minion': '1' };

async function call<T>(method: string, url: string, body?: BodyInit, type?: string): Promise<T> {
  const r = await fetch(url, { method, cache: 'no-store', headers: { ...MINE, ...(type ? { 'Content-Type': type } : {}) }, ...(body !== undefined ? { body } : {}) });
  const text = await r.text();
  let v: unknown = {};
  try { v = text ? JSON.parse(text) : {}; } catch { v = { error: text.slice(0, 200) }; }
  if (!r.ok) throw new ApiError(r.status, (v ?? {}) as Record<string, unknown>);
  return v as T;
}

export const api = {
  get: <T>(url: string): Promise<T> => call<T>('GET', url),
  post: <T>(url: string, body: unknown = {}): Promise<T> => call<T>('POST', url, JSON.stringify(body), 'application/json'),
  put: <T>(url: string, body: unknown): Promise<T> => call<T>('PUT', url, JSON.stringify(body), 'application/json'),
  del: <T>(url: string): Promise<T> => call<T>('DELETE', url),
  upload: <T>(url: string, data: Blob): Promise<T> => call<T>('POST', url, data, data.type || 'application/octet-stream'),
};

/** 그림 올리기 → 참조 ('asset:…') */
export async function uploadImage(data: Blob): Promise<string> { return (await api.upload<{ ref: string }>('/api/studio/images', data)).ref; }

/** 서버 알림을 받는 WebSocket. 끊기면 다시 잇는다 */
export function connect(hello: readonly unknown[], on: (msg: { type?: string } & Record<string, unknown>) => void, state?: (up: boolean) => void): { send(m: unknown): void; close(): void } {
  let ws: WebSocket | null = null, closed = false, timer: number | undefined;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { for (const m of hello) ws!.send(JSON.stringify(m)); state?.(true); };
    ws.onmessage = (e) => { let m: unknown; try { m = JSON.parse(String(e.data)); } catch { return; } on(m as { type?: string } & Record<string, unknown>); };
    ws.onclose = () => { state?.(false); if (!closed) timer = window.setTimeout(open, 1000); };
  };
  open();
  return { send: (m) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }, close: () => { closed = true; window.clearTimeout(timer); ws?.close(); } };
}
