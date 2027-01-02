/** 팀·드라이버 일괄 가져오기: 계획(미리보기·오류 목록)과 적용 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { newChampionship, readChampionship } from '../src/race/roster.ts';
import { applyImport, decodeText, driversCsv, parseCsv, planImport, readNationality, teamsCsv, toCsv } from '../src/race/rosterImport.ts';
import { league } from './studioHelpers.ts';

const empty = () => newChampionship('cup', 'CUP', '2027-01-01T00:00:00Z');
const errors = (p: ReturnType<typeof planImport>) => p.issues.filter((i) => i.level === 'error').map((i) => `${i.where}|${i.field ?? ''}`);

test('CSV: 따옴표·줄바꿈·세미콜론·탭·빈 줄, 줄 번호', () => {
  const t = parseCsv('\uFEFF이름;팀\r\n"KIM; A";"RED ""FOX"""\r\n\r\n"LEE\nB";BLUE\r\n');
  assert.deepEqual(t.head, ['이름', '팀']);
  assert.deepEqual(t.rows, [{ line: 2, cells: ['KIM; A', 'RED "FOX"'] }, { line: 4, cells: ['LEE\nB', 'BLUE'] }]);
  assert.deepEqual(parseCsv('a\tb\n1\t2').rows[0]!.cells, ['1', '2']);
  assert.deepEqual(parseCsv(toCsv([['a', 'b'], ['x, y', 'q"q']])).rows[0]!.cells, ['x, y', 'q"q']);
});

test('엑셀이 저장한 글자 (UTF-8, EUC-KR, UTF-16)', () => {
  assert.equal(decodeText(new TextEncoder().encode('팀,색')), '팀,색');
  assert.equal(decodeText(Uint8Array.from([0xc6, 0xc0])), '팀');
  assert.equal(decodeText(Uint8Array.from([0xff, 0xfe, 0x00, 0xd3])), '팀'); // U+D300
});

test('팀 표와 드라이버 표: 한국어·영어 머리글, 팀을 이름·약어·ID로 찾기', () => {
  const p = planImport([
    { name: 'teams.csv', text: '팀,약어,메인 색,로고\nRed Fox Racing,RFX,#c8102e,redfox.png\nBlue Whale,BWH,1040d0,missing.png\n' },
    { name: 'drivers.csv', text: 'Number,First name,Last name,Team,Nationality\n7,Min,Kim,RFX,KOR\n0,Ara,Lee,Blue Whale,kr\n' },
  ], empty(), { images: ['C:\\logos\\RedFox.PNG'] });
  assert.deepEqual(errors(p), []);
  assert.deepEqual(p.teams.map((t) => [t.value.id, t.value.code, t.value.color, t.action]), [['red-fox-racing', 'RFX', '#C8102E', 'add'], ['blue-whale', 'BWH', '#1040D0', 'add']]);
  assert.deepEqual(p.drivers.map((d) => [d.value.id, d.value.number, d.value.teamId, d.value.nationality]), [['kim', 7, 'red-fox-racing', 'kr'], ['lee', 0, 'blue-whale', 'kr']]);
  assert.deepEqual(p.images, [{ kind: 'team', id: 'red-fox-racing', field: 'logo', file: 'C:\\logos\\RedFox.PNG' }]);
  assert.deepEqual(p.issues.map((i) => [i.level, i.where, i.field]), [['warn', 'teams.csv 3줄', 'logo']]);
  const c = applyImport(empty(), p, { 'C:\\logos\\RedFox.PNG': 'asset:0123456789abcdef.png' });
  assert.equal(c.teams[0]!.logo, 'asset:0123456789abcdef.png');
  assert.equal(c.teams[1]!.logo, null);
  assert.ok(readChampionship(c).championship);
});

test('잘못된 팀 참조, 중복 ID, 잘못된 번호, 빠진 이름, 잘못된 색을 줄 번호와 함께 알린다', () => {
  const p = planImport([
    { name: 't.csv', text: 'team id,team,main colour\nfox,FOX,red\nfox,FOX TWO,#112233\nwhale,WHALE,#112233\n' },
    { name: 'd.csv', text: 'driver id,number,last name,team\na,7,KIM,GHOST\na,8,LEE,WHALE\nb,1000,PARK,WHALE\nc,9,,WHALE\nd,10,CHOI,WHALE\ne,10,JUNG,WHALE\n' },
  ], empty());
  assert.deepEqual(errors(p).sort(), ['d.csv 2줄|teamId', 'd.csv 3줄|id', 'd.csv 4줄|number', 'd.csv 5줄|lastName', 'd.csv 7줄|number', 't.csv 2줄|color', 't.csv 3줄|id'].sort());
  const c = applyImport(empty(), p);
  // 오류가 있는 줄만 빠지고 나머지는 들어간다
  assert.deepEqual(c.teams.map((t) => t.id), ['whale']);
  assert.deepEqual(c.drivers.map((d) => d.id), ['d']);
});

test('표 하나로 팀까지 만들기', () => {
  const sheet = '드라이버,번호,팀,팀 색\nMin KIM,7,RED FOX,#aa0000\nAra LEE,8,RED FOX,#aa0000\nJun PARK,9,BLUE WHALE,#0000aa\n';
  const p = planImport([{ name: 'grid.csv', text: sheet }], empty());
  assert.deepEqual(errors(p), []);
  assert.deepEqual(p.teams.map((t) => [t.value.name, t.value.color]), [['RED FOX', '#AA0000'], ['BLUE WHALE', '#0000AA']]);
  assert.deepEqual(p.drivers.map((d) => [d.value.firstName, d.value.lastName, d.value.teamId]), [['Min', 'KIM', 'red-fox'], ['Ara', 'LEE', 'red-fox'], ['Jun', 'PARK', 'blue-whale']]);
  // 이미 팀이 있는 챔피언십에서는 오타로 보고 묻는다. 만들기를 고르면 만든다
  const c = league(4), noColor = '드라이버,번호,팀\nMin KIM,77,RED FOXX\n';
  assert.deepEqual(errors(planImport([{ name: 'g.csv', text: noColor }], c)), ['g.csv 2줄|teamId']);
  assert.deepEqual(errors(planImport([{ name: 'g.csv', text: noColor }], c, { createTeams: true })), []);
});

test('다시 가져오면 같은 사람을 고치고, 빈 칸은 그대로 둔다', () => {
  const c = league(4), d0 = c.drivers[0]!;
  const p = planImport([{ name: 'd.csv', text: `first name,last name,number,points,code\n${d0.firstName},${d0.lastName},,123,\nNew,GUY,55,,\n` }], c);
  assert.deepEqual(errors(p), []);
  assert.deepEqual(p.drivers.map((r) => r.action), ['update', 'add']);
  const out = applyImport(c, p);
  const d = out.drivers.find((x) => x.id === d0.id)!;
  assert.equal(d.number, d0.number);
  assert.equal(d.code, d0.code);
  assert.equal(d.teamId, d0.teamId);
  assert.equal(d.record.points, 123);
  assert.equal(out.drivers.length, c.drivers.length + 1);
  // 바꾸기를 고르면 파일에 있는 사람만 남는다. 팀 표가 없으니 팀은 그대로
  const all = applyImport(c, planImport([{ name: 'd.csv', text: 'last name,number\nSOLO,1\n' }], c, { replace: true }));
  assert.deepEqual([all.teams.length, all.drivers.length], [c.teams.length, 1]);
});

test('챔피언십 JSON과 내보낸 CSV를 다시 읽으면 그대로다', () => {
  const c = league(6);
  const img = { [`asset:${'a'.repeat(20)}.png`]: 'data:image/png;base64,AAAA', bad: 'data:image/png;base64,AAAA' };
  const p = planImport([{ name: 'cup.json', text: JSON.stringify({ ...c, images: img }) }], empty());
  assert.deepEqual(errors(p), []);
  const out = applyImport(empty(), p);
  assert.deepEqual(out.teams, c.teams);
  assert.deepEqual(out.drivers, c.drivers);
  assert.deepEqual(Object.keys(p.embedded), [`asset:${'a'.repeat(20)}.png`]);
  assert.equal(p.meta?.name, c.name);
  for (const lang of ['ko', 'en'] as const) {
    const q = planImport([{ name: 'teams.csv', text: teamsCsv(c, lang) }, { name: 'drivers.csv', text: driversCsv(c, lang) }], empty());
    assert.deepEqual(q.issues, [], lang);
    const back = applyImport(empty(), q);
    assert.deepEqual(back.teams, c.teams);
    assert.deepEqual(back.drivers, c.drivers);
  }
});

test('읽을 수 없는 파일은 이유를 말한다', () => {
  assert.match(planImport([{ name: 'x.json', text: '{oops' }], empty()).issues[0]!.message, /JSON/);
  assert.match(planImport([{ name: 'x.csv', text: 'foo,bar\n1,2\n' }], empty()).issues[0]!.message, /열 이름/);
  assert.match(planImport([{ name: 'x.csv', text: '번호,성\n' }], empty()).issues[0]!.message, /내용이 없/);
  assert.match(planImport([{ name: 'x.json', text: '{"schema":9}' }], empty()).issues[0]!.message, /업데이트/);
  assert.equal(readNationality('대한민국'), 'kr');
  assert.equal(readNationality('GBR'), 'gb');
});
