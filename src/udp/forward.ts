/**
 * UDP 전달 (다른 프로그램과 같이 쓰기): 게임은 한 주소로만 보내므로, 받은 패킷을 그대로 다른 주소들로 다시 보낸다.
 * 예) 게임 → 오버레이 20777 → SimHub 20778. 설정 settings.options.udpForward { on, targets: '127.0.0.1:20778, 192.168.0.5:20777' }.
 * 패킷은 바꾸지 않는다. 자기 자신(같은 포트의 localhost)으로 보내는 고리는 막는다.
 */
import dgram from 'node:dgram';

export interface UdpForwardSetting { on: boolean; targets: string }
export interface ForwardTarget { host: string; port: number }

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** '127.0.0.1:20778, localhost:20779' → 대상 목록 (틀린 것은 errors에, 최대 4개) */
export function parseTargets(text: string, ownPort: number | null = null): { targets: ForwardTarget[]; errors: string[] } {
  const targets: ForwardTarget[] = [], errors: string[] = [];
  for (const raw of text.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = raw.match(/^([^:]+):(\d{1,5})$/);
    const host = m?.[1] === 'localhost' ? '127.0.0.1' : m?.[1];
    const port = Number(m?.[2]);
    if (!m || !host || !IPV4.test(host) || !(port >= 1024 && port <= 65535)) { errors.push(`${raw}: 주소:포트 형식이 아님 (예: 127.0.0.1:20778)`); continue; }
    if (ownPort !== null && port === ownPort && (host === '127.0.0.1' || host === '0.0.0.0')) { errors.push(`${raw}: 오버레이가 받는 포트라 고리가 됨`); continue; }
    if (targets.some((t) => t.host === host && t.port === port)) continue;
    if (targets.length >= 4) { errors.push(`${raw}: 최대 4곳`); continue; }
    targets.push({ host, port });
  }
  return { targets, errors };
}

export class UdpForwarder {
  private socket: dgram.Socket | null = null;
  private key = '';
  private targets: ForwardTarget[] = [];
  readonly stats = { forwarded: 0, errors: 0, targets: [] as string[], lastError: null as string | null };

  constructor(private readonly ownPort: number | null) {}

  /** 설정이 바뀌었을 수 있으니 매번 넘긴다 (문자열이 같으면 그대로) */
  configure(s: UdpForwardSetting | undefined): void {
    const key = s?.on ? s.targets : '';
    if (key === this.key) return;
    this.key = key;
    this.targets = key ? parseTargets(key, this.ownPort).targets : [];
    this.stats.targets = this.targets.map((t) => `${t.host}:${t.port}`);
    if (this.targets.length && !this.socket) {
      this.socket = dgram.createSocket('udp4');
      this.socket.on('error', (e) => { this.stats.errors++; this.stats.lastError = String(e.message); });
    }
    if (!this.targets.length && this.socket) { this.socket.close(); this.socket = null; }
  }

  forward(buf: Buffer): void {
    if (!this.socket) return;
    for (const t of this.targets) {
      this.socket.send(buf, t.port, t.host, (err) => { if (err) { this.stats.errors++; this.stats.lastError = err.message; } });
      this.stats.forwarded++;
    }
  }

  close(): void { this.socket?.close(); this.socket = null; }
}
