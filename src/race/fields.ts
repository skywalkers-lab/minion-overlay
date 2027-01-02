/**
 * 경기 데이터 항목 목록 (드라이버별 DRIVER_FIELDS, 세션 SESSION_FIELDS).
 * Race Data Editor의 열, 키프레임의 대상, 값 검증·표기·보간 가능 여부가 모두 이 표에서 나온다.
 *
 * 단위: 시간·간격 = ms, 거리 = m, 속도 = km/h, 페달·배터리·트랙 위치 = %, 벌점 = 초.
 * interp = true 인 항목만 Linear/Smooth 보간을 쓸 수 있다. 나머지(순위·랩·타이어·벌점 …)는 Step/Hold만.
 */
import type { Scalar } from './values.ts';

export type FieldKey =
  | 'position' | 'grid' | 'gap' | 'interval' | 'lapsDown'
  | 'lastLap' | 'bestLap' | 's1' | 's2' | 's3' | 'lap' | 'lapTime'
  | 'tyre' | 'tyreAge' | 'startTyre' | 'pitStops' | 'pitStatus'
  | 'status' | 'driverStatus' | 'penalty' | 'driveThrough' | 'stopGo' | 'warnings' | 'investigation'
  | 'overtakesMade' | 'overtakesLost'
  | 'distance' | 'trackPos' | 'speed' | 'gear' | 'rpm' | 'ers' | 'throttle' | 'brake' | 'aero' | 'overtakeMode' | 'ersMode' | 'trapSpeed';

export type SessionFieldKey =
  | 'sessionType' | 'currentLap' | 'totalLaps' | 'timeLeft' | 'raceTime' | 'flag' | 'safetyCar' | 'drs'
  | 'fastestLapEntry' | 'fastestLapMs' | 'focus' | 'weather' | 'trackTemp' | 'airTemp';

export type FieldGroup = 'order' | 'timing' | 'tyre' | 'status' | 'stats' | 'telemetry';
export type FieldKind =
  /** 정수 */ | 'int'
  /** 소수 가능 */ | 'num'
  /** ms, 랩타임 표기 1:24.934 */ | 'lapTime'
  /** ms, 간격 표기 +0.842 */ | 'gap'
  | 'enum' | 'bool' | 'entry';

export interface FieldOption { v: string | number; ko: string; en: string; /** 셀에 칠 수 있는 다른 표기 (소문자) */ alias?: string[] }

export interface FieldDef<K extends string = FieldKey> {
  key: K;
  ko: string;
  en: string;
  /** 표 머리글 (짧게) */
  short: string;
  group: FieldGroup;
  kind: FieldKind;
  min?: number;
  max?: number;
  /** 이 값에서 처음으로 돌아간다 (트랙 위치 100%). 보간은 늘 앞으로만 */
  wrap?: number;
  /** Linear/Smooth 보간 가능 */
  interp?: boolean;
  /** 경기 시계를 따라 스스로 흐르는 값: 1 = 늘어남(랩 시간), -1 = 줄어듦(남은 시간) */
  clock?: 1 | -1;
  /** 표기 소수 자리 */
  decimals?: number;
  unit?: string;
  options?: FieldOption[];
  /** 표 열 너비 (px) */
  width: number;
  /** 처음에 보일 열 */
  shown?: boolean;
  /** 직접 넣지 않으면 계산으로 채울 수 있는 항목 */
  calc?: boolean;
}

const D = (key: FieldKey, ko: string, en: string, short: string, group: FieldGroup, kind: FieldKind, width: number, rest: Partial<FieldDef> = {}): FieldDef => ({ key, ko, en, short, group, kind, width, ...rest });

const TYRES: FieldOption[] = [
  { v: 'S', ko: '소프트', en: 'Soft', alias: ['soft', 'red'] }, { v: 'M', ko: '미디엄', en: 'Medium', alias: ['medium', 'med', 'yellow'] },
  { v: 'H', ko: '하드', en: 'Hard', alias: ['hard', 'white'] }, { v: 'I', ko: '인터미디어트', en: 'Intermediate', alias: ['inter', 'intermediate', 'green'] },
  { v: 'W', ko: '웨트', en: 'Wet', alias: ['wet', 'blue'] },
];

export const DRIVER_FIELDS: readonly FieldDef[] = [
  D('position', '순위', 'Position', 'POS', 'order', 'int', 46, { min: 1, max: 99, shown: true }),
  D('grid', '그리드 순위', 'Grid Position', 'GRID', 'order', 'int', 48, { min: 1, max: 99, shown: true }),
  D('gap', '선두와의 격차', 'Gap to Leader', 'GAP', 'order', 'gap', 78, { min: 0, max: 3_600_000, interp: true, decimals: 3, shown: true, calc: true }),
  D('interval', '앞차와의 간격', 'Interval', 'INT', 'order', 'gap', 78, { min: 0, max: 3_600_000, interp: true, decimals: 3, shown: true, calc: true }),
  D('lapsDown', '뒤진 랩 수', 'Laps Down', 'LAPS', 'order', 'int', 50, { min: 0, max: 99 }),
  D('lastLap', '직전 랩', 'Last Lap', 'LAST', 'timing', 'lapTime', 82, { min: 1, max: 3_600_000, decimals: 3, shown: true, calc: true }),
  D('bestLap', '최고 랩', 'Best Lap', 'BEST', 'timing', 'lapTime', 82, { min: 1, max: 3_600_000, decimals: 3, shown: true, calc: true }),
  D('s1', '섹터 1', 'Sector 1', 'S1', 'timing', 'lapTime', 66, { min: 1, max: 600_000, decimals: 3, shown: true }),
  D('s2', '섹터 2', 'Sector 2', 'S2', 'timing', 'lapTime', 66, { min: 1, max: 600_000, decimals: 3, shown: true }),
  D('s3', '섹터 3', 'Sector 3', 'S3', 'timing', 'lapTime', 66, { min: 1, max: 600_000, decimals: 3, shown: true }),
  D('lap', '현재 랩', 'Current Lap', 'LAP', 'timing', 'int', 46, { min: 0, max: 999, shown: true, calc: true }),
  D('lapTime', '달리는 랩 시간', 'Running Lap Time', 'RUN', 'timing', 'lapTime', 82, { min: 0, max: 3_600_000, decimals: 1, clock: 1 }),
  D('tyre', '타이어', 'Tyre Compound', 'TYRE', 'tyre', 'enum', 52, { options: TYRES, shown: true }),
  D('tyreAge', '타이어 사용 랩', 'Tyre Age', 'AGE', 'tyre', 'int', 46, { min: 0, max: 200, shown: true }),
  D('startTyre', '출발 타이어', 'Starting Tyre', 'S.TYRE', 'tyre', 'enum', 56, { options: TYRES }),
  D('pitStops', '피트스톱 횟수', 'Pit Stops', 'PITS', 'tyre', 'int', 46, { min: 0, max: 99, shown: true }),
  D('pitStatus', '피트 상태', 'Pit Status', 'PIT', 'tyre', 'enum', 72, { shown: true, options: [
    { v: 'track', ko: '트랙', en: 'On track', alias: ['none', 'no', 'out', '-', '0'] }, { v: 'lane', ko: '피트레인', en: 'Pit lane', alias: ['in', 'pit', 'in pit', '1'] }, { v: 'box', ko: '정차', en: 'In box', alias: ['stop', 'box', '2'] },
  ] }),
  D('status', '경기 상태', 'Race Status', 'STATUS', 'status', 'enum', 84, { shown: true, options: [
    { v: 'active', ko: '주행', en: 'Running', alias: ['run', 'ok'] }, { v: 'finished', ko: '완주', en: 'Finished', alias: ['fin', 'flag'] },
    { v: 'retired', ko: '리타이어', en: 'Retired', alias: ['ret', 'out', 'dnf'] }, { v: 'dsq', ko: '실격', en: 'Disqualified', alias: ['disqualified'] },
    { v: 'dns', ko: '미출발', en: 'Did not start' }, { v: 'nc', ko: '미분류', en: 'Not classified', alias: ['not classified'] },
  ] }),
  D('driverStatus', '주행 종류', 'Lap Type', 'RUN TYPE', 'status', 'enum', 84, { options: [
    { v: 'garage', ko: '차고', en: 'Garage' }, { v: 'out', ko: '아웃 랩', en: 'Out lap', alias: ['outlap'] }, { v: 'flying', ko: '플라잉 랩', en: 'Flying lap', alias: ['fly', 'push'] },
    { v: 'in', ko: '인 랩', en: 'In lap', alias: ['inlap'] }, { v: 'track', ko: '주행', en: 'On track' },
  ] }),
  D('penalty', '시간 벌점', 'Penalty', 'PEN', 'status', 'num', 52, { min: 0, max: 999, unit: 's', shown: true }),
  D('driveThrough', '남은 드라이브스루', 'Drive Through', 'DT', 'status', 'int', 42, { min: 0, max: 9 }),
  D('stopGo', '남은 스톱앤고', 'Stop & Go', 'SG', 'status', 'int', 42, { min: 0, max: 9 }),
  D('warnings', '경고', 'Warnings', 'WARN', 'status', 'int', 50, { min: 0, max: 99, shown: true }),
  D('investigation', '조사', 'Investigation', 'INV', 'status', 'enum', 76, { options: [
    { v: 'none', ko: '없음', en: 'None', alias: ['no', '-', '0'] }, { v: 'investigating', ko: '조사 중', en: 'Under investigation', alias: ['yes', 'inv', '1'] }, { v: 'noted', ko: '기록됨', en: 'Noted' },
  ] }),
  D('overtakesMade', '추월한 횟수', 'Overtakes Made', 'OVT+', 'stats', 'int', 50, { min: 0, max: 999, shown: true }),
  D('overtakesLost', '추월당한 횟수', 'Overtakes Lost', 'OVT-', 'stats', 'int', 50, { min: 0, max: 999, shown: true }),
  D('distance', '총 주행 거리', 'Distance', 'DIST', 'telemetry', 'num', 70, { min: 0, max: 10_000_000, interp: true, decimals: 0, unit: 'm', shown: true }),
  D('speed', '속도', 'Speed', 'KM/H', 'telemetry', 'num', 54, { min: 0, max: 600, interp: true, decimals: 0, unit: 'km/h', shown: true }),
  D('gear', '기어', 'Gear', 'GEAR', 'telemetry', 'int', 46, { min: -1, max: 12, shown: true }),
  D('rpm', '엔진 회전수', 'RPM', 'RPM', 'telemetry', 'num', 58, { min: 0, max: 25_000, interp: true, decimals: 0, shown: true }),
  D('ers', '배터리', 'ERS', 'ERS', 'telemetry', 'num', 50, { min: 0, max: 100, interp: true, decimals: 0, unit: '%', shown: true }),
  D('throttle', '스로틀', 'Throttle', 'THR', 'telemetry', 'num', 50, { min: 0, max: 100, interp: true, decimals: 0, unit: '%', shown: true }),
  D('brake', '브레이크', 'Brake', 'BRK', 'telemetry', 'num', 50, { min: 0, max: 100, interp: true, decimals: 0, unit: '%', shown: true }),
  D('trackPos', '트랙 위치', 'Track Position', 'TRK%', 'telemetry', 'num', 58, { min: 0, max: 100, wrap: 100, interp: true, decimals: 2, unit: '%', shown: true, calc: true }),
  D('aero', 'DRS·직선 모드', 'DRS / Straight Mode', 'DRS', 'telemetry', 'bool', 48),
  D('overtakeMode', '오버테이크 모드', 'Overtake Mode', 'OVTK', 'telemetry', 'bool', 50),
  D('ersMode', 'ERS 모드', 'ERS Mode', 'ERS M', 'telemetry', 'enum', 72, { options: [
    { v: 0, ko: '없음', en: 'None' }, { v: 1, ko: '미디엄', en: 'Medium' }, { v: 2, ko: '핫랩', en: 'Hotlap' }, { v: 3, ko: '오버테이크', en: 'Overtake' },
  ] }),
  D('trapSpeed', '스피드 트랩', 'Speed Trap', 'TRAP', 'telemetry', 'num', 56, { min: 0, max: 600, decimals: 1, unit: 'km/h' }),
];

const S = (key: SessionFieldKey, ko: string, en: string, kind: FieldKind, rest: Partial<FieldDef<SessionFieldKey>> = {}): FieldDef<SessionFieldKey> => ({ key, ko, en, short: en.toUpperCase(), group: 'status', kind, width: 90, ...rest });

/** 세션 종류: 게임 명세의 sessionType 번호를 그대로 쓴다 (기존 로직이 이 번호로 판단한다) */
export const SESSION_TYPES: readonly { v: number; ko: string; en: string; kind: 'practice' | 'quali' | 'race' }[] = [
  { v: 1, ko: '연습 1', en: 'Practice 1', kind: 'practice' }, { v: 2, ko: '연습 2', en: 'Practice 2', kind: 'practice' }, { v: 3, ko: '연습 3', en: 'Practice 3', kind: 'practice' }, { v: 4, ko: '연습', en: 'Practice', kind: 'practice' },
  { v: 5, ko: '퀄리파잉 1', en: 'Qualifying 1', kind: 'quali' }, { v: 6, ko: '퀄리파잉 2', en: 'Qualifying 2', kind: 'quali' }, { v: 7, ko: '퀄리파잉 3', en: 'Qualifying 3', kind: 'quali' }, { v: 8, ko: '퀄리파잉', en: 'Qualifying', kind: 'quali' },
  { v: 10, ko: '스프린트 퀄리 1', en: 'Sprint Qualifying 1', kind: 'quali' }, { v: 11, ko: '스프린트 퀄리 2', en: 'Sprint Qualifying 2', kind: 'quali' }, { v: 12, ko: '스프린트 퀄리 3', en: 'Sprint Qualifying 3', kind: 'quali' },
  { v: 15, ko: '레이스', en: 'Race', kind: 'race' }, { v: 16, ko: '레이스 2', en: 'Race 2', kind: 'race' }, { v: 17, ko: '레이스 3', en: 'Race 3', kind: 'race' },
];

export const sessionKindOf = (t: number | null | undefined): 'practice' | 'quali' | 'race' | null => SESSION_TYPES.find((x) => x.v === t)?.kind ?? null;
/** 기록으로 순위를 정하는 세션 (연습·퀄리) */
export const isTimed = (t: number | null | undefined): boolean => { const k = sessionKindOf(t); return k === 'practice' || k === 'quali'; };

export const SESSION_FIELDS: readonly FieldDef<SessionFieldKey>[] = [
  S('sessionType', '세션 종류', 'Session', 'enum', { options: SESSION_TYPES.map((t) => ({ v: t.v, ko: t.ko, en: t.en })) }),
  S('currentLap', '현재 랩', 'Current Lap', 'int', { min: 0, max: 999 }),
  S('totalLaps', '총 랩 수', 'Total Laps', 'int', { min: 1, max: 999 }),
  S('timeLeft', '남은 시간', 'Time Left', 'num', { min: 0, max: 86_400, unit: 's', clock: -1, decimals: 0 }),
  S('raceTime', '경기 시간', 'Race Time', 'num', { min: 0, max: 172_800, unit: 's', clock: 1, decimals: 0 }),
  S('flag', '깃발', 'Flag', 'enum', { options: [
    { v: 'none', ko: '없음', en: 'None' }, { v: 'green', ko: '그린', en: 'Green' }, { v: 'red', ko: '레드', en: 'Red' }, { v: 'chequered', ko: '체커', en: 'Chequered' },
  ] }),
  S('safetyCar', '세이프티카', 'Safety Car', 'enum', { options: [
    { v: 'none', ko: '없음', en: 'None' }, { v: 'sc', ko: '세이프티카', en: 'Safety Car' }, { v: 'scEnding', ko: '세이프티카 종료 중', en: 'Safety Car ending' },
    { v: 'vsc', ko: 'VSC', en: 'VSC' }, { v: 'vscEnding', ko: 'VSC 종료 중', en: 'VSC ending' }, { v: 'formation', ko: '포메이션 랩', en: 'Formation lap' },
  ] }),
  S('drs', 'DRS 허용', 'DRS Enabled', 'bool'),
  S('fastestLapEntry', '패스티스트 랩 드라이버', 'Fastest Lap Driver', 'entry'),
  S('fastestLapMs', '패스티스트 랩 시간', 'Fastest Lap Time', 'lapTime', { min: 1, max: 3_600_000, decimals: 3 }),
  S('focus', '비추는 드라이버', 'Focused Driver', 'entry'),
  S('weather', '날씨', 'Weather', 'enum', { options: [
    { v: 'clear', ko: '맑음', en: 'Clear' }, { v: 'lightCloud', ko: '구름 조금', en: 'Light cloud' }, { v: 'overcast', ko: '흐림', en: 'Overcast' },
    { v: 'lightRain', ko: '약한 비', en: 'Light rain' }, { v: 'heavyRain', ko: '강한 비', en: 'Heavy rain' }, { v: 'storm', ko: '폭풍', en: 'Storm' },
  ] }),
  S('trackTemp', '노면 온도', 'Track Temp', 'num', { min: -30, max: 90, unit: '°C', decimals: 0 }),
  S('airTemp', '기온', 'Air Temp', 'num', { min: -30, max: 60, unit: '°C', decimals: 0 }),
];

const DRIVER_BY_KEY = new Map<string, FieldDef>(DRIVER_FIELDS.map((f) => [f.key, f]));
const SESSION_BY_KEY = new Map<string, FieldDef<SessionFieldKey>>(SESSION_FIELDS.map((f) => [f.key, f]));

export const fieldDef = (k: FieldKey): FieldDef => DRIVER_BY_KEY.get(k)!;
export const sessionFieldDef = (k: SessionFieldKey): FieldDef<SessionFieldKey> => SESSION_BY_KEY.get(k)!;
export const isFieldKey = (k: unknown): k is FieldKey => typeof k === 'string' && DRIVER_BY_KEY.has(k);
export const isSessionFieldKey = (k: unknown): k is SessionFieldKey => typeof k === 'string' && SESSION_BY_KEY.has(k);

// ───────── 표기·읽기 ─────────

/** 1:24.934 / 58.980 (반올림 없이 내림: 계측 표기) */
export function formatLap(ms: number, decimals = 3): string {
  const unit = 10 ** (3 - decimals);
  const v = Math.floor(Math.max(0, ms) / unit + 1e-6) * unit;
  const m = Math.floor(v / 60_000);
  const s = ((v - m * 60_000) / 1000).toFixed(decimals);
  return m > 0 ? `${m}:${s.padStart(decimals ? decimals + 3 : 2, '0')}` : s;
}

/** 표에 보이는 글자. 없으면 '' */
export function formatField(def: FieldDef<string>, v: Scalar | null, lang: 'ko' | 'en' = 'ko'): string {
  if (v === null) return '';
  if (def.kind === 'enum') { const o = def.options?.find((x) => x.v === v); return o ? (def.key === 'tyre' || def.key === 'startTyre' ? String(o.v) : o[lang]) : String(v); }
  if (def.kind === 'bool') return v ? 'ON' : 'OFF';
  if (typeof v !== 'number') return v;
  if (def.kind === 'lapTime') return formatLap(v, def.decimals ?? 3);
  if (def.kind === 'gap') return `+${formatLap(Math.round(v), 3)}`;
  if (def.kind === 'int') return String(Math.round(v));
  return v.toFixed(def.decimals ?? (Number.isInteger(v) ? 0 : 1));
}

/** '1:24.934' · '84.934' · '1.24.934' → ms */
export function parseDuration(text: string): number | null {
  const s = text.trim().replace(/^\+/, '').replace(',', '.').replace(/s$/i, '').trim();
  let m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (m) { const sec = Number(m[3]); return sec < 60 ? Math.round(((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + sec) * 1000) : null; }
  m = s.match(/^(\d+)\.(\d{2})\.(\d{3})$/);
  if (m) return (Number(m[1]) * 60 + Number(m[2])) * 1000 + Number(m[3]);
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 1000) : null;
}

export type ParseResult = { ok: true; writes: { key: string; v: Scalar | null }[] } | { ok: false; error: string };

/**
 * 셀에 친 글자 → 값. 빈 글자·'-'는 '데이터 없음'(null)이고 0은 0이다.
 * 범위를 벗어나면 잘라 맞추지 않고 오류를 돌려준다.
 */
export function parseField(def: FieldDef<string>, text: string): ParseResult {
  const s = text.normalize('NFKC').trim();
  const one = (v: Scalar | null): ParseResult => ({ ok: true, writes: [{ key: def.key, v }] });
  const bad = (why: string): ParseResult => ({ ok: false, error: `${def.ko}: ${why}` });
  if (def.kind === 'enum') {
    const low = s.toLowerCase();
    const o = def.options?.find((x) => String(x.v).toLowerCase() === low || x.ko === s || x.en.toLowerCase() === low || x.alias?.includes(low));
    if (o) return one(o.v);
    if (s === '') return one(null);
    return bad(`'${text}'은(는) 고를 수 없는 값입니다 (${def.options?.map((x) => x.v).join(', ')})`);
  }
  if (s === '' || s === '-' || s === '–') return one(null);
  if (def.kind === 'bool') {
    if (/^(1|on|true|yes|y|o|open)$/i.test(s)) return one(1);
    if (/^(0|off|false|no|n|x|closed)$/i.test(s)) return one(0);
    return bad('ON 또는 OFF');
  }
  if (def.kind === 'entry') return one(s);
  if (def.kind === 'gap') {
    const laps = s.match(/^\+?\s*(\d+)\s*(?:laps?|l|랩)$/i);
    if (laps) return { ok: true, writes: [{ key: def.key, v: null }, { key: 'lapsDown', v: Number(laps[1]) }] };
  }
  let v: number | null;
  if (def.kind === 'gap' || def.kind === 'lapTime') {
    v = parseDuration(s);
    if (v === null) return bad(`'${text}'을(를) 시간으로 읽지 못했습니다 (예: ${def.kind === 'gap' ? '0.842' : '1:24.934'})`);
  } else {
    const t = s.replace(',', '.').replace(/^(?:lap|p|l)\s*(?=\d)/i, '').replace(/(?:km\/h|kph|%|m|s|°c|rpm)$/i, '').trim();
    v = /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : def.key === 'gear' && /^n$/i.test(t) ? 0 : def.key === 'gear' && /^r$/i.test(t) ? -1 : null;
    if (v === null) return bad(`'${text}'은(는) 숫자가 아닙니다`);
    if (def.kind === 'int' && !Number.isInteger(v)) return bad('정수만 넣을 수 있습니다');
  }
  const err = rangeError(def, v);
  return err ? bad(err) : one(v);
}

export function rangeError(def: FieldDef<string>, v: number): string | null {
  const show = (x: number) => (def.kind === 'gap' || def.kind === 'lapTime' ? `${x / 1000}초` : `${x}${def.unit ?? ''}`);
  if (def.min !== undefined && v < def.min) return `${show(def.min)}보다 작을 수 없습니다`;
  if (def.max !== undefined && v > def.max) return `${show(def.max)}보다 클 수 없습니다`;
  return null;
}

/** 저장 파일·API로 들어온 값 검증: 형식에 맞으면 그 값, 아니면 undefined (null = 데이터 없음) */
export function checkValue(def: FieldDef<string>, v: unknown): Scalar | null | undefined {
  if (v === null) return null;
  if (def.kind === 'enum') return def.options?.some((o) => o.v === v) ? (v as Scalar) : undefined;
  if (def.kind === 'entry') return typeof v === 'string' && v.length > 0 && v.length <= 80 ? v : undefined;
  if (def.kind === 'bool') return v === 1 || v === true ? 1 : v === 0 || v === false ? 0 : undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || rangeError(def, v)) return undefined;
  return def.kind === 'int' && !Number.isInteger(v) ? undefined : v;
}
