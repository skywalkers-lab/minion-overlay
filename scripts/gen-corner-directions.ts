/**
 * 코너 방향 데이터(data/f1_25_corner_directions.json) → src/logic/cornerDirectionData.ts
 *
 * 실행: npx tsx scripts/gen-corner-directions.ts
 * JSON이 원본이다. 고칠 때는 JSON을 고치고 이 스크립트를 다시 돌린다 (테스트가 둘이 같은지 본다).
 * 검사(validateDirectionSets)에서 오류가 나오면 파일을 쓰지 않는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDirectionJson, validateDirectionSets } from '../src/logic/cornerDirections.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'data', 'f1_25_corner_directions.json');
const out = path.join(root, 'src', 'logic', 'cornerDirectionData.ts');

const { meta, sets } = parseDirectionJson(JSON.parse(fs.readFileSync(src, 'utf8')));
const issues = validateDirectionSets(sets);
for (const i of issues) console.log(`${i.level === 'error' ? '오류' : '주의'} · ${i.key ?? ''} ${i.message}`);
if (issues.some((i) => i.level === 'error')) process.exit(1);

const lines = [
  '/**',
  ' * 트랙별 코너 번호·방향 기본 데이터. scripts/gen-corner-directions.ts 가 data/f1_25_corner_directions.json 에서 만든다 (손으로 고치지 않는다).',
  ' * L = 운전자 기준 왼쪽, R = 오른쪽. 출처는 CORNER_DIRECTION_META.sources.',
  ' */',
  "import type { CornerDirectionMeta, CornerDirectionSet } from './cornerDirections.ts';",
  '',
  `export const CORNER_DIRECTION_META: CornerDirectionMeta = ${JSON.stringify(meta)};`,
  '',
  'export const CORNER_DIRECTION_SETS: CornerDirectionSet[] = [',
  ...sets.map((s) => `  ${JSON.stringify(s)},`),
  '];',
  '',
];
fs.writeFileSync(out, lines.join('\n'));
console.log(`${sets.length}개 서킷 → ${path.relative(root, out)}`);
