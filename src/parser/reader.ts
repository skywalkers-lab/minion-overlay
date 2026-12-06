/**
 * 리틀엔디언, 패딩 없는(packed) 구조체를 순서대로 읽는 리더.
 * 명세: "All values are encoded using Little Endian format" / "all data is packed".
 */
export class BinaryReader {
  private offset: number;

  constructor(private readonly buf: Buffer, start = 0) {
    this.offset = start;
  }

  get position(): number {
    return this.offset;
  }

  u8(): number { const v = this.buf.readUInt8(this.offset); this.offset += 1; return v; }
  i8(): number { const v = this.buf.readInt8(this.offset); this.offset += 1; return v; }
  u16(): number { const v = this.buf.readUInt16LE(this.offset); this.offset += 2; return v; }
  i16(): number { const v = this.buf.readInt16LE(this.offset); this.offset += 2; return v; }
  u32(): number { const v = this.buf.readUInt32LE(this.offset); this.offset += 4; return v; }
  u64(): bigint { const v = this.buf.readBigUInt64LE(this.offset); this.offset += 8; return v; }
  f32(): number { const v = this.buf.readFloatLE(this.offset); this.offset += 4; return v; }
  f64(): number { const v = this.buf.readDoubleLE(this.offset); this.offset += 8; return v; }

  bytes(n: number): Buffer {
    const v = this.buf.subarray(this.offset, this.offset + n);
    this.offset += n;
    return v;
  }

  /** null 종료 UTF-8 문자열 (고정 길이 필드) */
  cstring(n: number): string {
    const raw = this.bytes(n);
    const end = raw.indexOf(0);
    return raw.subarray(0, end === -1 ? n : end).toString('utf8');
  }

  skip(n: number): void {
    this.offset += n;
  }
}

/** 순서대로 쓰는 라이터. Mock 패킷 생성과 테스트에서 사용한다. */
export class BinaryWriter {
  private offset = 0;
  readonly buf: Buffer;

  constructor(size: number) {
    this.buf = Buffer.alloc(size);
  }

  get position(): number {
    return this.offset;
  }

  u8(v: number): this { this.buf.writeUInt8(v, this.offset); this.offset += 1; return this; }
  i8(v: number): this { this.buf.writeInt8(v, this.offset); this.offset += 1; return this; }
  u16(v: number): this { this.buf.writeUInt16LE(v, this.offset); this.offset += 2; return this; }
  i16(v: number): this { this.buf.writeInt16LE(v, this.offset); this.offset += 2; return this; }
  u32(v: number): this { this.buf.writeUInt32LE(v, this.offset); this.offset += 4; return this; }
  u64(v: bigint): this { this.buf.writeBigUInt64LE(v, this.offset); this.offset += 8; return this; }
  f32(v: number): this { this.buf.writeFloatLE(v, this.offset); this.offset += 4; return this; }
  f64(v: number): this { this.buf.writeDoubleLE(v, this.offset); this.offset += 8; return this; }

  cstring(s: string, n: number): this {
    const b = Buffer.from(s, 'utf8');
    b.copy(this.buf, this.offset, 0, Math.min(b.length, n - 1));
    this.offset += n;
    return this;
  }

  skip(n: number): this {
    this.offset += n;
    return this;
  }
}
