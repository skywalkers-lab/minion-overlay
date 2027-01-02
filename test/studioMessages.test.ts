/** 영어 화면에서 한국어 오류 문구가 그대로 나오지 않는지: 공통 코드·서버의 문구를 모두 모아 사전에 있는지 본다 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { toEnglish } from '../src/studio/ui/base/messages.ts';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = ['race', 'studio/core', 'studio/server'].map((d) => path.join(SRC, d)).filter((d) => fs.existsSync(d))
  .flatMap((d) => fs.readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => path.join(d, f)));

/** 사용자에게 돌려주는 문구가 들어가는 자리 */
const PLACES = [/message: (?:[a-zA-Z.]+ \? )?(`[^`]*`|'[^']*')/g, /(?:bad|err|fail|notFound|out\.push)\((`[^`]*`|'[^']*')/g, /HttpError\(\d+, (`[^`]*`|'[^']*')/g, /return (`[^`]*`|'[^']*')/g, /errors: \[(`[^`]*`|'[^']*')/g, /\? (`[^`]*`|'[^']*') : (`[^`]*`|'[^']*')/g];
const SKIP = new Set(['팀', '드라이버', '리저브', '정규', 'X초']);

test('사용자에게 보이는 문구는 모두 영어 사전에 있다', () => {
  const missing: string[] = [];
  let n = 0;
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const re of PLACES) for (const m of text.matchAll(re)) for (const lit of m.slice(1)) {
      if (!lit || !/[가-힣]/.test(lit)) continue;
      // 문구 안의 ${…}는 아무 글자로 바꾼다
      const s = lit.slice(1, -1).replace(/\\'/g, "'").replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, 'X');
      if (SKIP.has(s) || !/[가-힣]/.test(s)) continue;
      n++;
      // 표의 칸 오류는 앞에 항목 이름이 붙는다
      if (/[가-힣]/.test(toEnglish(s)) && /[가-힣]/.test(toEnglish(`순위: ${s}`))) missing.push(`${path.basename(f)}: ${s}`);
    }
  }
  assert.ok(n > 60, `문구 ${n}개`);
  assert.deepEqual([...new Set(missing)], []);
});

test('바뀌는 부분과 항목 이름도 영어로 바꾼다', () => {
  assert.equal(toEnglish("순위: '다섯'은(는) 숫자가 아닙니다"), "Position: '다섯' is not a number");
  assert.equal(toEnglish('팀은 60개까지 넣을 수 있습니다'), 'Up to 60 teams are allowed');
  assert.equal(toEnglish("드라이버 ID 'a'가 겹칩니다 (d.csv 2줄)"), "Driver ID 'a' is used twice (d.csv line 2)");
  assert.equal(toEnglish('Not Korean'), 'Not Korean');
});
