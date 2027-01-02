/**
 * /studio/<이름>.js: 편집 화면 코드.
 * 배포판은 미리 묶어 둔 파일(서버 옆의 studio/)을 그대로 보내고, 개발 중에는 TypeScript를 그때그때 묶는다.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

interface Built { code: Buffer; inputs: string[]; at: number }
type Bundler = { ENTRIES: Record<string, string>; bundleStudio(name: string, o?: { minify?: boolean }): Promise<{ code: Buffer; inputs: string[] }> };

const cache = new Map<string, Promise<Built>>();
const stamp = (files: readonly string[]): number => Math.max(0, ...files.map((f) => { try { return fs.statSync(f).mtimeMs; } catch { return Infinity; } }));

/** null = 없는 이름 */
export async function studioScript(name: string): Promise<Buffer | null> {
  if (!/^[a-z]+$/.test(name)) return null;
  const ready = fileURLToPath(new URL(`./studio/${name}.js`, import.meta.url));
  if (fs.existsSync(ready)) return fs.promises.readFile(ready);
  const old = await cache.get(name)?.catch(() => null);
  if (old && stamp(old.inputs) <= old.at) return old.code;
  // 묶는 도구는 개발용 패키지라 배포판(server.mjs)에 딸려 가지 않게 주소로만 부른다
  const tool = (await import(new URL('../../../scripts/studio-bundle.mjs', import.meta.url).href)) as Bundler;
  if (!(name in tool.ENTRIES)) return null;
  const at = Date.now(), made = tool.bundleStudio(name).then((r) => ({ ...r, at }));
  cache.set(name, made);
  return (await made).code;
}
