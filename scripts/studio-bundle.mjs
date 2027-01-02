// MINION Studio 화면(TypeScript)을 브라우저용 파일로 묶는다.
// 개발 서버(src/studio/server/bundle.ts)는 고칠 때마다 그 자리에서, 배포 준비(build-app.mjs)는 app-dist/studio/ 에 미리 만든다.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** 이름 → 시작 파일. /studio/<이름>.js 로 나간다 */
export const ENTRIES = {
  app: 'src/studio/ui/shell/main.ts',
};

// 공통 로직 몇 곳이 파일 읽기 도구(node:fs)를 가져오지만 브라우저에서 부르는 함수는 쓰지 않는다
const nodeStub = {
  name: 'node-stub',
  setup(b) {
    b.onResolve({ filter: /^node:/ }, (a) => ({ path: a.path, namespace: 'node-stub' }));
    b.onLoad({ filter: /.*/, namespace: 'node-stub' }, () => ({ contents: 'module.exports = {}', loader: 'js' }));
  },
};

/** 묶은 결과와 들어간 파일 목록 */
export async function bundleStudio(name, { minify = false } = {}) {
  const r = await build({
    absWorkingDir: ROOT,
    entryPoints: [ENTRIES[name]],
    outfile: `${name}.js`,
    bundle: true,
    write: false,
    metafile: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome110',
    minify,
    sourcemap: minify ? false : 'inline',
    plugins: [nodeStub],
    logLevel: 'silent',
    tsconfig: path.join(ROOT, 'tsconfig.ui.json'),
  });
  return { code: Buffer.from(r.outputFiles[0].contents), inputs: Object.keys(r.metafile.inputs).filter((f) => !f.startsWith('node-stub:')).map((f) => path.resolve(ROOT, f)) };
}
