/**
 * 공통 코드(src/race)와 서버가 돌려주는 한국어 문구 → 영어.
 * 문구를 새로 쓰면 여기에도 넣는다: test/studioMessages.test.ts가 빠진 것을 찾아낸다.
 * {1}, {2} = 원래 문구에서 바뀌는 부분. 항목 이름이면 그 이름도 영어로 바꾼다.
 */
import { EVENT_SPECS } from '../../../race/events.ts';
import { DRIVER_FIELDS, SESSION_FIELDS } from '../../../race/fields.ts';

/** '…' 자리는 $ 로 쓴다 */
const TABLE: readonly (readonly [ko: string, en: string])[] = [
  // fields.ts
  ["$: '$'은(는) 고를 수 없는 값입니다 ($)", "{1}: '{2}' is not one of the choices ({3})"], ['$: ON 또는 OFF', '{1}: ON or OFF'],
  ["$: '$'을(를) 시간으로 읽지 못했습니다 (예: $)", "{1}: could not read '{2}' as a time (e.g. {3})"], ["$: '$'은(는) 숫자가 아닙니다", "{1}: '{2}' is not a number"],
  ['$: 정수만 넣을 수 있습니다', '{1}: whole numbers only'], ['$: $보다 작을 수 없습니다', '{1}: cannot be less than {2}'], ['$: $보다 클 수 없습니다', '{1}: cannot be more than {2}'],
  ['$보다 작을 수 없습니다', 'Cannot be less than {1}'], ['$보다 클 수 없습니다', 'Cannot be more than {1}'],
  // dataEntry.ts
  ['순위는 1부터 $까지입니다', 'Positions go from 1 to {1}'], ['순위 $을(를) 두 차에 넣을 수 없습니다', 'Position {1} cannot be given to two cars'],
  // providers.ts·override.ts
  ['실시간에서 바꿀 수 없는 항목입니다', 'This item cannot be changed in Live mode'], ['$ 값이 올바르지 않습니다', '{1}: the value is not valid'], ['모르는 항목: $', 'Unknown item: {1}'], ['로스터에 없는 차입니다', 'This car is not in the roster'],
  ['데이터에 모르는 항목이 있습니다', 'The data has unknown items'],
  // events.ts
  ['$을(를) 골라 주세요', 'Choose: {1}'], ['$이(가) 로스터에 없습니다', '{1} is not in the roster'], ['같은 차를 두 번 골랐습니다', 'The same car is chosen twice'], ['$을(를) 넣어 주세요', 'Enter: {1}'], ['끝 시각이 시작보다 뒤여야 합니다', 'The end must be after the start'],
  // roster.ts
  ['팀 이름이 없습니다', 'The team has no name'], ["팀 ID '$'에 쓸 수 없는 글자가 있습니다 (영문·숫자·-·_)", "Team ID '{1}' has characters that cannot be used (letters, digits, - and _ only)"], ['팀 ID가 없습니다', 'The team has no ID'],
  ["색 '$'은(는) #RRGGBB 형식이 아닙니다", "Colour '{1}' is not in #RRGGBB form"], ["그림 '$'을(를) 찾지 못해 비워 둡니다", "Image '{1}' was not found and is left empty"],
  ['드라이버 이름이 없습니다', 'The driver has no name'], ["드라이버 ID '$'에 쓸 수 없는 글자가 있습니다 (영문·숫자·-·_)", "Driver ID '{1}' has characters that cannot be used (letters, digits, - and _ only)"], ['드라이버 ID가 없습니다', 'The driver has no ID'],
  ["차량 번호 '$'은(는) $~$ 사이 정수가 아닙니다", "Car number '{1}' is not a whole number from {2} to {3}"], ["국적 '$'은(는) 두 글자 국가 코드(kr, gb …)가 아니어서 비워 둡니다", "Nationality '{1}' is not a two-letter country code (kr, gb …) and is left empty"],
  ["기록 '$'을(를) 숫자로 읽지 못했습니다", "Could not read the record '{1}' as a number"], ["팀 ID '$'가 겹칩니다 ($)", "Team ID '{1}' is used twice ({2})"], ["팀 ID '$'가 겹칩니다", "Team ID '{1}' is used twice"],
  ["드라이버 ID '$'가 겹칩니다 ($)", "Driver ID '{1}' is used twice ({2})"], ["드라이버 ID '$'가 겹칩니다", "Driver ID '{1}' is used twice"], ["팀 '$'이(가) 로스터에 없습니다", "Team '{1}' is not in the roster"], ['소속 팀이 없습니다', 'No team'],
  ['차량 번호 $이(가) $와(과) 겹칩니다', 'Car number {1} is also used by {2}'], ['차량 번호가 없습니다', 'No car number'],
  ['챔피언십 이름이 없습니다', 'The championship has no name'], ['챔피언십 ID가 올바르지 않습니다', 'The championship ID is not valid'], ['더 새로운 버전(schema $)에서 만든 파일입니다. 앱을 업데이트해 주세요', 'This file was made by a newer version (schema {1}). Please update the app'],
  ['팀은 $개까지 넣을 수 있습니다', 'Up to {1} teams are allowed'], ['드라이버는 $명까지 넣을 수 있습니다', 'Up to {1} drivers are allowed'], ['참가 ID가 없거나 겹칩니다', 'The entry ID is missing or used twice'], ["드라이버 '$'이(가) 로스터에 없습니다", "Driver '{1}' is not in the roster"],
  // rosterImport.ts
  ['팀이나 드라이버를 찾지 못했습니다', 'No teams or drivers were found'], ["구분 '$'을(를) 몰라 정규로 넣습니다", "Role '{1}' is not known, so the driver is added as a regular driver"],
  ['같은 이름이 이미 있습니다 ($). 다른 사람이면 드라이버 ID를 적어 주세요', 'The same name is already used ({1}). If this is another person, add a driver ID'],
  ["그림 파일 '$'이(가) 없어 원래 그림을 그대로 둡니다", "Image file '{1}' was not found, so the current image is kept"], ["그림 파일 '$'이(가) 없어 비워 둡니다", "Image file '{1}' was not found and is left empty"],
  ['빈 파일입니다', 'The file is empty'], ['첫 줄에서 열 이름을 찾지 못했습니다 (예: 번호, 이름, 성, 팀)', 'No column names were found in the first line (e.g. Number, First name, Last name, Team)'], ['모르는 열은 건너뜁니다: $', 'Unknown columns are skipped: {1}'],
  ['머리글만 있고 내용이 없습니다', 'There is a header but no rows'], ['JSON을 읽지 못했습니다: $', 'Could not read the JSON: {1}'],
  // server
  ['서킷이 없습니다', 'The circuit does not exist'], ['서킷 이름을 넣어 주세요', 'Enter a circuit name'], ['트랙 길이는 500m에서 20000m 사이여야 합니다', 'The track length must be from 500 m to 20000 m'], ['고칠 수 없는 서킷입니다', 'This circuit cannot be edited'],
  ['모르는 모드입니다', 'Unknown mode'], ['쓸 수 없는 요청입니다', 'This request is not allowed'], ['PNG·JPG·WebP·SVG 그림만 넣을 수 있습니다', 'Only PNG, JPG, WebP and SVG images can be added'], ['챔피언십 이름을 넣어 주세요', 'Enter a championship name'], ['챔피언십이 없습니다', 'The championship does not exist'],
  ['다른 창에서 먼저 고쳤습니다. 다시 불러온 뒤 고쳐 주세요', 'It was changed in another window first. Reload and edit again'], ['고칠 것이 있어 저장하지 않았습니다', 'Not saved: there are problems to fix'], ['로스터에 고칠 것이 있습니다', 'The roster has problems to fix'],
  ['수동 모드가 아닙니다', 'Manual mode is not on'], ['수동 모드에서만 받습니다', 'Only accepted in Manual mode'], ['순서가 없습니다', 'No order given'], ['이미 꺼진 그래픽입니다', 'This graphic is already off'], ['끌 그래픽이 없습니다', 'No graphic to turn off'], ['모르는 조작입니다', 'Unknown action'],
  ['모르는 항목입니다', 'Unknown item'], ['값이 올바르지 않습니다', 'The value is not valid'], ['모르는 이벤트입니다', 'Unknown event'], ['모르는 그래픽입니다', 'Unknown graphic'], ['아직 만들지 않은 그래픽입니다', 'This graphic has not been built yet'],
  ['이 PC에서만 쓸 수 있습니다', 'Only available on this PC'], ['너무 큽니다 ($MB까지)', 'Too large (up to {1} MB)'], ['JSON을 읽지 못했습니다', 'Could not read the JSON'], ['JSON 객체가 아닙니다', 'Not a JSON object'], ['찾지 못했습니다', 'Not found'],
];

const esc = (s: string) => s.replace(/[.*+?^{}()|[\]\\]/g, '\\$&');
let rules: { re: RegExp; en: string }[] | null = null;
let labels: Map<string, string> | null = null;

const compile = () => TABLE.map(([ko, en]) => ({ re: new RegExp(`^${ko.split('$').map(esc).join('(.*?)')}$`, 's'), en }))
  // 더 긴(구체적인) 문구를 먼저 맞춘다
  .map((r, i) => ({ ...r, n: TABLE[i]![0].replace(/\$/g, '').length })).sort((a, b) => b.n - a.n);

function labelMap(): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of [...DRIVER_FIELDS, ...SESSION_FIELDS]) m.set(f.ko, f.en);
  for (const s of EVENT_SPECS) { if (s.primaryKo && s.primaryEn) m.set(s.primaryKo, s.primaryEn); if (s.secondaryKo && s.secondaryEn) m.set(s.secondaryKo, s.secondaryEn); for (const d of s.data) m.set(d.ko, d.en); }
  return m;
}
const where = (s: string) => s.replace(/ (\d+)줄$/, ' line $1').replace(/(^| )팀 (\d+)$/, '$1team $2').replace(/(^| )드라이버 (\d+)$/, '$1driver $2').replace(/^참가 차량 (\d+)$/, 'Entry $1').replace(/(\d)초$/, '$1s');

export function toEnglish(text: string): string {
  if (!/[가-힣]/.test(text)) return text;
  if (text.includes('\n')) return text.split('\n').map(toEnglish).join('\n');
  rules ??= compile();
  labels ??= labelMap();
  for (const r of rules) {
    const m = text.match(r.re);
    if (m) return r.en.replace(/\{(\d)\}/g, (_, i: string) => { const v = m[Number(i)] ?? ''; return labels!.get(v) ?? where(v); });
  }
  return labels.get(text) ?? where(text);
}
export const MESSAGE_COUNT = TABLE.length;
