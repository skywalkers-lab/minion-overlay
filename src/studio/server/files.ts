/**
 * 파일을 안전하게 쓰기 (챔피언십·프로젝트·수동 모드 상태).
 *
 * 저장 도중에 꺼져도 멀쩡한 파일이 깨지지 않게: 같은 폴더의 임시 파일에 다 쓰고 디스크까지 내려보낸 다음 이름을 바꿔 끼운다.
 * 이름 바꾸기는 한 번에 일어나므로 파일은 늘 예전 것이거나 새 것이고, 반만 쓰인 상태가 없다.
 */
import fs from 'node:fs';
import path from 'node:path';

/** 잠깐 쉬기 (백신·동기화 프로그램이 파일을 잡고 있을 때 다시 해 보려고) */
function pause(ms: number): void { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

export function writeAtomic(file: string, data: string | Uint8Array, o: { backup?: boolean } = {}): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${Date.now().toString(36)}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    // 이전 판은 복사해 둔다: 이름을 먼저 바꾸면 그 사이에 원래 파일이 없는 순간이 생긴다
    if (o.backup && fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, file); break; } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (i >= 8 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw e;
        pause(25 * (i + 1));
      }
    }
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** JSON 읽기. 파일이 없거나 깨졌으면 null */
export function readJson(file: string): unknown {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

/** 여러 번 불러도 잠시 뒤 한 번만 쓰는 저장기 */
export class DelayedWriter {
  private timer: NodeJS.Timeout | null = null;
  private readonly run: () => void;
  private readonly ms: number;
  constructor(run: () => void, ms = 400) { this.run = run; this.ms = ms; }
  get pending(): boolean { return this.timer !== null; }
  touch(): void { if (this.timer) return; this.timer = setTimeout(() => { this.timer = null; this.run(); }, this.ms); this.timer.unref?.(); }
  /** 기다리던 저장이 있으면 지금 한다 */
  flush(): void { if (!this.timer) return; clearTimeout(this.timer); this.timer = null; this.run(); }
  cancel(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
