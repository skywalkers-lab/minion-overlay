import dgram from 'node:dgram';

/** 게임 UDP 출력을 받는다. 기본 포트 20777 (명세 FAQ의 기본값) */
export function startUdpReceiver(port: number, onPacket: (buf: Buffer) => void): dgram.Socket {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('message', (msg) => onPacket(msg));
  socket.on('error', (err) => {
    console.error('[udp] error', err);
  });
  socket.bind(port, () => console.log(`[udp] listening on 0.0.0.0:${port}`));
  return socket;
}
