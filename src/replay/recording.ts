/**
 * 원본 UDP 패킷 녹화 포맷 (.f1rec)
 *   magic "F1R1" (4 bytes)
 *   반복: uint32 경과 ms, uint16 길이, 패킷 바이트
 * 파싱 전의 원본 바이트를 그대로 저장해서, 파서가 바뀌어도 같은 입력으로 다시 검증할 수 있다.
 */
import fs from 'node:fs';

const MAGIC = Buffer.from('F1R1', 'ascii');

export class Recorder {
  private readonly fd: number;
  private readonly t0 = Date.now();
  count = 0;

  constructor(path: string) {
    this.fd = fs.openSync(path, 'w');
    fs.writeSync(this.fd, MAGIC);
  }

  write(buf: Buffer, elapsedMs = Date.now() - this.t0): void {
    const head = Buffer.alloc(6);
    head.writeUInt32LE(elapsedMs, 0);
    head.writeUInt16LE(buf.length, 4);
    fs.writeSync(this.fd, head);
    fs.writeSync(this.fd, buf);
    this.count++;
  }

  close(): void {
    fs.closeSync(this.fd);
  }
}

export interface RecordedPacket {
  elapsedMs: number;
  data: Buffer;
}

export function readRecording(path: string): RecordedPacket[] {
  const buf = fs.readFileSync(path);
  if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error(`${path}: not an .f1rec file`);
  const out: RecordedPacket[] = [];
  let o = 4;
  while (o + 6 <= buf.length) {
    const elapsedMs = buf.readUInt32LE(o);
    const len = buf.readUInt16LE(o + 4);
    o += 6;
    if (o + len > buf.length) throw new Error(`${path}: truncated record at byte ${o}`);
    out.push({ elapsedMs, data: buf.subarray(o, o + len) });
    o += len;
  }
  return out;
}

/** 녹화를 원래 시간 간격(배속 적용)으로 재생한다. */
export async function playRecording(
  packets: RecordedPacket[],
  onPacket: (buf: Buffer) => void,
  speed = 1,
  signal?: AbortSignal,
): Promise<void> {
  const start = Date.now();
  for (const p of packets) {
    if (signal?.aborted) return;
    const due = p.elapsedMs / speed - (Date.now() - start);
    if (due > 0) await new Promise((r) => setTimeout(r, due));
    onPacket(p.data);
  }
}
