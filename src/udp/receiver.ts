import dgram from 'node:dgram';

/** 게임 UDP 출력의 기본 포트 (명세 FAQ의 기본값) */
export const DEFAULT_UDP_PORT = 20777;
export const UDP_PORT_MIN = 1024;
export const UDP_PORT_MAX = 65535;
export const isUdpPort = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= UDP_PORT_MIN && v <= UDP_PORT_MAX;

export interface UdpStatus {
  /** 실제로 받고 있는 포트 (아직 못 열었으면 null) */
  port: number | null;
  /** 받으려는 포트. port와 다르면 여는 데 실패한 것 */
  wanted: number | null;
  /** 실행 옵션 --udp-port로 고정됨 (설정으로 바꿀 수 없음) */
  fixed: boolean;
  /** 마지막으로 포트를 여는 데 실패한 이유 (EADDRINUSE 등) */
  error: string | null;
  /** 포트를 열 때 다른 프로그램도 이 포트를 쓰고 있었다: 데이터가 그쪽으로 갈 수 있다 */
  inUse: boolean;
  /** 이 포트로 마지막 패킷이 온 뒤 지난 시간 (한 번도 안 왔으면 null) */
  lastPacketAgoMs: number | null;
}

/** 열리면 null, 못 열면 오류 */
function tryBind(socket: dgram.Socket, port: number, host?: string): Promise<NodeJS.ErrnoException | null> {
  return new Promise((resolve) => {
    const fail = (e: Error) => resolve(e);
    socket.once('error', fail);
    socket.bind(port, host, () => { socket.off('error', fail); resolve(null); });
  });
}

const closeSocket = (socket: dgram.Socket) => new Promise<void>((resolve) => socket.close(() => resolve()));

/**
 * 다른 프로그램이 이 포트를 쓰는지: 같이 쓰기(reuseAddr) 없이 잠깐 열어 본다.
 * Windows는 127.0.0.1에만 연 프로그램이 있어도 0.0.0.0은 열리므로 둘 다 본다 (그때 이 PC의 게임 데이터는 그 프로그램으로만 간다).
 */
async function portTaken(port: number): Promise<boolean> {
  for (const host of ['0.0.0.0', '127.0.0.1']) {
    const probe = dgram.createSocket('udp4');
    const err = await tryBind(probe, port, host);
    await closeSocket(probe);
    if (err?.code === 'EADDRINUSE') return true;
  }
  return false;
}

/** 게임 UDP 출력을 받는다. 실행 중에 setPort로 포트를 바꿀 수 있다 (설정 창 > 일반 > 데이터 수신 포트) */
export class UdpReceiver {
  private socket: dgram.Socket | null = null;
  private port: number | null = null;
  private wanted: number | null = null;
  private error: string | null = null;
  private inUse = false;
  private lastPacketAt = 0;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly onPacket: (buf: Buffer) => void, private readonly fixedPort: number | null = null) {}

  /** 새 포트를 연 뒤에 옛 포트를 닫는다. 못 열면 옛 포트로 계속 받고 status().error에 남긴다 */
  setPort(port: number): Promise<void> {
    return (this.queue = this.queue.then(() => this.open(this.fixedPort ?? port)));
  }

  private async open(port: number): Promise<void> {
    this.wanted = port;
    if (this.socket && this.port === port) { this.error = null; return; }
    const inUse = await portTaken(port);
    const next = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const err = await tryBind(next, port);
    if (err) {
      await closeSocket(next);
      this.error = inUse ? 'EADDRINUSE' : err.code ?? err.message; // Windows는 남이 쓰는 포트에 EACCES를 주기도 한다
      console.error(`[udp] ${port} 포트를 열지 못했습니다`, err.message);
      return;
    }
    this.socket?.close();
    this.socket = next;
    this.port = port;
    this.error = null;
    this.inUse = inUse;
    this.lastPacketAt = 0;
    next.on('message', (msg) => { this.lastPacketAt = Date.now(); this.onPacket(msg); });
    next.on('error', (e) => console.error('[udp] error', e));
    console.log(`[udp] listening on 0.0.0.0:${port}${inUse ? ' (다른 프로그램도 이 포트를 쓰는 중)' : ''}`);
  }

  status(): UdpStatus {
    return {
      port: this.port, wanted: this.wanted, fixed: this.fixedPort !== null, error: this.error, inUse: this.inUse,
      lastPacketAgoMs: this.lastPacketAt ? Date.now() - this.lastPacketAt : null,
    };
  }

  close(): void { this.socket?.close(); this.socket = null; this.port = null; }
}
