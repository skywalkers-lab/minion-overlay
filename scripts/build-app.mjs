// 데스크톱 앱 배포 전 준비: 서버(src/main.ts)를 app-dist/server.mjs 한 파일로 묶는다.
// Electron 안의 Node(ELECTRON_RUN_AS_NODE)로 돌리므로 tsx 없이도 실행된다.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'app-dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // ws 같은 CommonJS 패키지가 require('events')를 쓰므로 ESM 안에 require를 만들어 준다
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
