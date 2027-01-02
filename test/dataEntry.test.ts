/** Race Data Editor의 입력: 표에 친 글자, 붙여넣기, 순위 배치, 보기 정렬 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { placePositions, readCells } from '../src/race/dataEntry.ts';
import { compareValues, moveKeys, parseClip, pasteCells, rectOf, toClip } from '../src/studio/ui/base/gridmodel.ts';

const order = ['a', 'b', 'c', 'd', 'e'];

test('순위 하나를 바꾸면 끼워 넣고, 여러 개를 바꾸면 자리를 맞춘다. 겹치는 순위는 생기지 않는다', () => {
  const one = readCells([{ e: 'd', k: 'position', text: '2' }], order);
  assert.deepEqual(one, { ok: true, cells: [], order: ['a', 'd', 'b', 'c', 'e'] });
  // 표 전체의 순위를 붙여 넣은 경우
  const all = readCells(['5', '4', '3', '2', '1'].map((text, i) => ({ e: order[i]!, k: 'position', text })), order);
  assert.deepEqual(all.ok && all.order, ['e', 'd', 'c', 'b', 'a']);
  assert.deepEqual(placePositions(order, new Map([['e', 1], ['a', 4]])), ['e', 'b', 'c', 'a', 'd']);
  for (const r of [one, all]) assert.equal(new Set(r.ok ? r.order! : []).size, 5);
  const twice = readCells([{ e: 'a', k: 'position', text: '2' }, { e: 'b', k: 'position', text: '2' }], order);
  assert.ok(!twice.ok && /두 차/.test(twice.error));
  const far = readCells([{ e: 'a', k: 'position', text: '9' }], order);
  assert.ok(!far.ok && /1부터 5까지/.test(far.error));
});

test('하나라도 못 읽으면 아무 값도 쓰지 않는다', () => {
  const r = readCells([{ e: 'a', k: 'lastLap', text: '1:24.934' }, { e: 'b', k: 'lastLap', text: '빠름' }], order);
  assert.ok(!r.ok);
  const good = readCells([{ e: 'a', k: 'lastLap', text: '1:24.934' }, { e: 'b', k: 'gap', text: '+12.5' }, { e: 'c', k: 'tyre', text: 'm' }, { e: 'c', k: 'speed', text: '' }], order);
  assert.deepEqual(good.ok && good.cells.map((c) => [c.e, c.k, c.v]), [['a', 'lastLap', 84934], ['b', 'gap', 12500], ['c', 'tyre', 'M'], ['c', 'speed', null]]);
});

test('엑셀과 주고받는 글자: 탭·줄바꿈·따옴표', () => {
  const t = [['1', 'A "B"', ''], ['줄\n바꿈', '탭\t', '3']];
  assert.deepEqual(parseClip(toClip(t)), t);
  assert.deepEqual(parseClip('1\t2\r\n3\t4\r\n'), [['1', '2'], ['3', '4']]);
});

test('붙여넣기 범위: 한 칸은 고른 곳 모두, 배수면 되풀이, 표 밖은 버린다', () => {
  const at = (x: ReturnType<typeof pasteCells>) => x.map((c) => `${c.r},${c.c}=${c.text}`);
  assert.deepEqual(at(pasteCells([['7']], rectOf({ r: 2, c: 1 }, { r: 1, c: 1 }), 5, 5)), ['1,1=7', '2,1=7']);
  assert.deepEqual(at(pasteCells([['x', 'y']], rectOf({ r: 0, c: 0 }, { r: 1, c: 1 }), 5, 5)), ['0,0=x', '0,1=y', '1,0=x', '1,1=y']);
  assert.deepEqual(at(pasteCells([['x', 'y'], ['z', 'w']], rectOf({ r: 4, c: 4 }, { r: 4, c: 4 }), 5, 5)), ['4,4=x']);
});

test('보기 정렬은 빈 값을 늘 아래에 두고, 줄 끌기는 고른 줄을 함께 옮긴다', () => {
  const t = (x: string, y: string) => x.localeCompare(y);
  const sort = (desc: boolean) => [3, null, 0, 12].sort((a, b) => compareValues(a, b, desc, t));
  assert.deepEqual(sort(false), [0, 3, 12, null]);
  assert.deepEqual(sort(true), [12, 3, 0, null]);
  assert.deepEqual(moveKeys(order, ['d', 'e'], 'b'), ['a', 'd', 'e', 'b', 'c']);
  assert.deepEqual(moveKeys(order, ['b'], null), ['a', 'c', 'd', 'e', 'b']);
  assert.deepEqual(moveKeys(order, ['b', 'c'], 'c'), order);
});
