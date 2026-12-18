import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CircuitRegistry, emptyUser, parseCircuit, sanitizeUser, type CircuitFile } from '../src/logic/circuits.ts';
import { CORNER_DIRECTION_SETS } from '../src/logic/cornerDirectionData.ts';
import { CORNER_NAME_META, CORNER_NAME_SETS } from '../src/logic/cornerNameData.ts';
import { cornerTitle, nameCandidates, parseNameJson, pickCornerName, resolveCornerName, validateNameSets, type CornerNameSet } from '../src/logic/cornerNames.ts';
import { nameSetByKey } from '../src/logic/cornerDirectionDb.ts';
import { TrackMapDirector } from '../src/logic/trackMap.ts';
import { TRACK_STYLE } from '../src/logic/trackStyle.ts';
import { corner, sessionState } from './trackFixtures.ts';

const root = path.join(import.meta.dirname, '..');
const rawJson = () => JSON.parse(fs.readFileSync(path.join(root, 'data', 'f1_25_corner_names.json'), 'utf8'));
const fixture = (name: string): CircuitFile => parseCircuit(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8'))).circuit!;
const names = (key: string) => nameSetByKey(key)!;
const pick = (key: string, n: string) => pickCornerName(names(key), n)?.name ?? null;

test('이름 데이터: 원본 JSON과 생성 파일이 같다', () => {
  const { meta, sets } = parseNameJson(rawJson(), CORNER_DIRECTION_SETS);
  assert.deepEqual(sets, CORNER_NAME_SETS);
  assert.deepEqual(meta, CORNER_NAME_META);
});

test('이름 데이터: 모든 서킷이 방향 데이터와 맞고 (키·트랙 ID·코너 수), 번호·종류·자동 표시 규칙, 역방향 = 정방향 N + 1 − T', () => {
  assert.equal(CORNER_NAME_SETS.length, 29);
  assert.deepEqual(validateNameSets(CORNER_NAME_SETS, CORNER_DIRECTION_SETS).filter((i) => i.level === 'error'), []);
  for (const s of CORNER_NAME_SETS) {
    const d = CORNER_DIRECTION_SETS.find((x) => x.key === s.key)!;
    assert.ok(d, s.key);
    assert.equal(s.trackId, d.trackId, s.key);
    assert.equal(s.cornerCount, d.turns.length, s.key);
    for (const g of s.groups) {
      for (const n of g.turns) assert.ok(Number(n) >= 1 && Number(n) <= s.cornerCount, `${s.key} ${g.name} T${n}`);
      // 설명·옛 이름·지형지물은 자동으로 보이지 않는다
      if (['descriptor', 'historical', 'landmark'].includes(g.kind)) assert.equal(g.display, false, `${s.key} ${g.name}`);
    }
  }
  // 틀린 데이터는 잡는다
  const bad: CornerNameSet = { ...names('suzuka'), key: 'suzuka', groups: [{ turns: ['30'], name: 'X', nameKo: 'X', kind: 'landmark', aliases: [], display: true, note: null }] };
  const errs = validateNameSets([bad], CORNER_DIRECTION_SETS).map((i) => i.message).join('\n');
  assert.match(errs, /T30/); assert.match(errs, /자동 표시하면 안 됨/);
  const rev: CornerNameSet = { ...names('spielberg-reverse'), groups: [{ ...names('spielberg-reverse').groups[0]!, turns: ['3'] }] };
  assert.match(validateNameSets([names('spielberg'), rev], CORNER_DIRECTION_SETS).map((i) => i.message).join('\n'), /N \+ 1 − T/);
  assert.throws(() => parseNameJson({ tracks: [{ trackKey: 'nowhere', cornerCount: 3, cornerNames: [] }] }, CORNER_DIRECTION_SETS), /trackKey/);
});

test('이름 고르기: 여러 코너가 한 이름, 겹치면 좁은 고유 이름, 이름 없거나 자동 표시가 아니면 null (TURN N)', () => {
  // 한 이름이 두 코너
  assert.equal(pick('melbourne', '1'), 'Jones Chicane');
  assert.equal(pick('melbourne', '2'), 'Jones Chicane');
  assert.equal(pick('melbourne', '3'), null);
  // 겹침: 모나코 수영장 구간(T13–16) ⊃ 루이 시롱(T13–14)
  assert.equal(pick('monte-carlo', '13'), 'Virage Louis Chiron');
  assert.equal(pick('monte-carlo', '15'), 'Swimming Pool');
  assert.equal(pick('mexico-city', '5'), 'Curva Presidencial');
  assert.equal(pick('mexico-city', '4'), 'Ese del Lago');
  // 설명·지형지물·옛 이름은 자동으로 안 보인다
  assert.equal(pick('suzuka', '1'), null);
  assert.equal(pick('suzuka', '11'), null);
  assert.equal(pick('montreal', '14'), null);
  assert.equal(pick('singapore', '10'), null);
  assert.deepEqual(nameCandidates(names('montreal'), '14').map((g) => g.kind), ['landmark', 'descriptor'], '편집기 후보에는 보인다 (좁은 것 먼저)');
  // 별칭은 후보에만
  assert.deepEqual(nameCandidates(names('monza'), '11')[0]!.aliases, ['Parabolica']);
  // 보조 번호는 주 번호 이름
  assert.equal(pick('hungaroring', '12A'), 'Schumacher');
  // 문구
  const c = (n: string) => ({ number: n, name: '' });
  assert.equal(cornerTitle(c('13'), names('suzuka'), 'en'), 'Spoon Curve');
  assert.equal(cornerTitle(c('13'), names('suzuka'), 'ko'), '스푼 커브');
  assert.equal(cornerTitle(c('11'), names('suzuka'), 'en'), 'TURN 11');
  assert.equal(cornerTitle(c('3'), null, 'en'), 'TURN 3');
});

test('이름: 사용자 이름·숨김이 데이터보다 먼저, 저장 검증', () => {
  const set = names('suzuka');
  assert.equal(resolveCornerName({ number: '13', name: 'MY SPOON' }, set)!.en, 'MY SPOON');
  assert.equal(resolveCornerName({ number: '13', name: '', nameKo: '내 스푼' }, set)!.en, '내 스푼', '한쪽만 적으면 둘 다 그것');
  assert.equal(resolveCornerName({ number: '13', name: '', hideName: true }, set), null);
  assert.equal(resolveCornerName({ number: '13', name: '' }, set)!.source, 'data');
  const u = sanitizeUser({ corners: [{ ...corner('a', '1', 10, 20, 30), nameKo: '첫 코너', hideName: true }] }, 5000).user;
  assert.equal(u.corners![0]!.nameKo, '첫 코너');
  assert.equal(u.corners![0]!.hideName, true);
  const v = sanitizeUser({ corners: [{ ...corner('a', '1', 10, 20, 30), nameKo: '', hideName: 'yes' }] }, 5000).user;
  assert.equal('nameKo' in v.corners![0]!, false);
  assert.equal('hideName' in v.corners![0]!, false);
});

test('이름: 역방향은 따로 (실버스톤 역방향 T1 = Club), 커스텀(세팡 모드 ID)은 매핑으로, 마드링 기본', () => {
  const reg = new CircuitRegistry();
  reg.ensure(39, 5891);
  assert.equal(reg.nameSet(39)!.key, 'silverstone-reverse');
  assert.equal(pickCornerName(reg.nameSet(39), '1')!.name, 'Club');
  assert.equal(pickCornerName(reg.nameSet(7), '1')!.name, 'Abbey');
  reg.ensure(42, 5470);
  assert.equal(pickCornerName(reg.nameSet(42), '12')!.name, 'La Monumental');
  // 처음 보는 트랙 ID는 이름이 없고, 세팡으로 연결하면 세팡 이름
  reg.ensure(77, 5543);
  assert.equal(reg.nameSet(77), null);
  reg.setUser(77, { ...emptyUser(), directionSet: 'sepang' });
  assert.equal(pickCornerName(reg.nameSet(77), '1')!.name, 'Pangkor Laut Chicane');
  // 쓰지 않음이면 이름도 없음
  reg.setUser(42, { ...emptyUser(), directionSet: null });
  assert.equal(reg.nameSet(42), null);
});

test('이름: 헤일로 TURN 칸과 트랙맵이 같은 이름 (스즈카, 원어·한국어, 끄기, 여러 코너 이름은 지도에 한 번)', () => {
  const c = fixture('circuit-13-suzuka');
  const reg = new CircuitRegistry(); reg.importCircuit(c);
  const dir = new TrackMapDirector(reg);
  const st = sessionState(13, c.trackLength);
  const cs = reg.corners(13);
  let ci = 3;
  const halo = (n: string) => {
    const k = cs.find((x) => x.number === n)!;
    const car = st.cars[++ci]!;
    car.lap = { lapDistance: k.apex, pitStatus: 0, resultStatus: 2, driverStatus: 4, carPosition: 1 } as unknown as typeof car.lap;
    return dir.haloTurn(st, ci)!;
  };
  const saved = { ...TRACK_STYLE };
  try {
    assert.deepEqual([halo('13').number, halo('13').name, halo('13').title], ['13', 'Spoon Curve', 'Spoon Curve']);
    assert.deepEqual([halo('11').name, halo('11').title], [undefined, 'TURN 11'], '설명(헤어핀)은 안 보이고 TURN 11');
    TRACK_STYLE.cornerNameLang = 'ko';
    assert.equal(halo('15').name, '130R');
    assert.equal(halo('7').name, '던롭 커브');
    TRACK_STYLE.haloCornerName = false;
    assert.deepEqual([halo('7').name, halo('7').title], [undefined, 'TURN 7']);
    // 트랙맵: 켜면 이름, 여러 코너를 덮는 이름(S Curves T3–5, Spoon T13–14)은 처음 코너에만
    TRACK_STYLE.cornerNameLang = 'en';
    TRACK_STYLE.showCornerNames = true;
    const vm = dir.build(st, null, null, { force: true })!;
    const nm = (n: string) => vm.corners!.find((x) => x.label === n)!.name;
    assert.deepEqual(['3', '4', '5', '13', '14', '1', '11'].map(nm), ['S Curves', null, null, 'Spoon Curve', null, null, null]);
    TRACK_STYLE.showCornerNames = false;
    assert.equal('name' in dir.build(st, null, null, { force: true })!.corners![0]!, false, '끄면 지도 VM에 이름 없음');
  } finally { Object.assign(TRACK_STYLE, saved); }
  // 사용자 이름이 먼저
  reg.setUser(13, { ...reg.get(13)!.user, corners: cs.map((x) => (x.number === '13' ? { ...x, name: 'NEW SPOON', source: 'user' as const } : x.number === '7' ? { ...x, hideName: true, source: 'user' as const } : { ...x, source: 'user' as const })) });
  assert.equal(halo('13').name, 'NEW SPOON');
  assert.equal(halo('7').title, 'TURN 7');
  assert.equal(halo('15').name, '130R', '이름을 적지 않은 사용자 코너는 데이터 이름');
});
