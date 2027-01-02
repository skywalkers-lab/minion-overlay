/**
 * 그래픽 등록 목록 (docs/studio/GRAPHICS.md).
 *
 * 기존 오버레이의 그래픽 하나하나가 어떤 데이터를 읽고, 무엇을 고를 수 있고, 화면 어디에 놓이는지를 한 표에 모은다.
 * Studio 그래픽 라이브러리·Inspector·Auto Director·수동 모드 조작판이 모두 이 표로 만들어진다.
 * 그림은 여기서 그리지 않는다: vm.ts가 View Model을 만들고 기존 방송 렌더러(renderer/broadcast)가 그대로 그린다.
 *
 * status 'planned' = 아직 만들지 않은 그래픽. 라이브러리에 이유와 함께 보이지만 타임라인에 넣을 수 없다.
 */
import type { FieldKey } from '../fields.ts';

export type GraphicCategory =
  | 'timingTower' | 'miniTower' | 'qualiTower' | 'driverId' | 'driverProfile' | 'driverCompare' | 'teammateCompare' | 'battle' | 'gapEvolution'
  | 'telemetry' | 'ers' | 'lapTimer' | 'sectorCompare' | 'fastestLap' | 'raceControl' | 'penalty' | 'warning' | 'investigation' | 'safetyCar' | 'vsc'
  | 'trackMap' | 'halo' | 'pitStop' | 'tyreStrategy' | 'overtakeStats' | 'startingGrid' | 'raceResults' | 'championship' | 'session' | 'teamRadio'
  | 'replay' | 'customText' | 'customImage';

export const GRAPHIC_CATEGORIES: readonly { id: GraphicCategory; ko: string; en: string }[] = [
  { id: 'timingTower', ko: '순위표', en: 'Timing Tower' }, { id: 'miniTower', ko: '작은 순위표', en: 'Mini Timing Tower' }, { id: 'qualiTower', ko: '퀄리파잉 순위표', en: 'Qualifying Tower' },
  { id: 'driverId', ko: '드라이버 소개', en: 'Driver Identification' }, { id: 'driverProfile', ko: '드라이버 프로필', en: 'Driver Profile' }, { id: 'driverCompare', ko: '드라이버 비교', en: 'Driver Comparison' }, { id: 'teammateCompare', ko: '팀메이트 비교', en: 'Teammate Comparison' },
  { id: 'battle', ko: '순위 배틀', en: 'Battle for Position' }, { id: 'gapEvolution', ko: '격차 변화', en: 'Gap Evolution' }, { id: 'telemetry', ko: '속도·텔레메트리', en: 'Speed and Telemetry' }, { id: 'ers', ko: '배터리', en: 'ERS' },
  { id: 'lapTimer', ko: '랩 타이머', en: 'Lap Timer' }, { id: 'sectorCompare', ko: '섹터 비교', en: 'Sector Comparison' }, { id: 'fastestLap', ko: '패스티스트 랩', en: 'Fastest Lap' },
  { id: 'raceControl', ko: '레이스 컨트롤', en: 'Race Control' }, { id: 'penalty', ko: '페널티', en: 'Penalty' }, { id: 'warning', ko: '경고', en: 'Warning' }, { id: 'investigation', ko: '조사', en: 'Investigation' },
  { id: 'safetyCar', ko: '세이프티카', en: 'Safety Car' }, { id: 'vsc', ko: '버추얼 세이프티카', en: 'Virtual Safety Car' }, { id: 'trackMap', ko: '트랙맵', en: 'Track Map' }, { id: 'halo', ko: '헤일로', en: 'Halo Graphics' },
  { id: 'pitStop', ko: '피트스톱', en: 'Pit Stop' }, { id: 'tyreStrategy', ko: '타이어 전략', en: 'Tyre Strategy' }, { id: 'overtakeStats', ko: '추월 통계', en: 'Overtake Statistics' }, { id: 'startingGrid', ko: '스타팅 그리드', en: 'Starting Grid' }, { id: 'raceResults', ko: '레이스 결과', en: 'Race Results' },
  { id: 'championship', ko: '챔피언십 순위', en: 'Championship Standings' }, { id: 'session', ko: '세션 정보', en: 'Session Information' }, { id: 'teamRadio', ko: '팀 라디오', en: 'Team Radio' },
  { id: 'replay', ko: '리플레이', en: 'Replay Graphics' }, { id: 'customText', ko: '사용자 글자', en: 'Custom Text' }, { id: 'customImage', ko: '사용자 그림', en: 'Custom Image' },
];

// ───────── 대상 연결 ─────────

/** 그래픽이 가리키는 차. 추월이 일어나면 position은 다른 사람을, driver는 같은 사람을 가리킨다 */
export type Binding =
  | { kind: 'driver'; entryId: string }
  | { kind: 'focus' }
  | { kind: 'position'; n: number }
  /** 첫 대상의 바로 앞차 / 바로 뒷차 (두 번째 대상에서만) */
  | { kind: 'ahead' }
  | { kind: 'behind' };
export type BindingKind = Binding['kind'];

export const BINDING_KINDS: readonly { v: BindingKind; ko: string; en: string }[] = [
  { v: 'driver', ko: '드라이버 고정', en: 'Fixed Driver' }, { v: 'focus', ko: '비추는 드라이버', en: 'Focused Driver' }, { v: 'position', ko: '순위', en: 'Position' },
  { v: 'ahead', ko: '바로 앞차', en: 'Car ahead' }, { v: 'behind', ko: '바로 뒷차', en: 'Car behind' },
];

// ───────── 속성 ─────────

export type PropValue = string | number | boolean | null;
export type PropKind =
  | 'enum' | 'bool' | 'text' /** 여러 줄 */ | 'long' | 'int' | 'num' /** ms, 랩타임 */ | 'time' | 'color' | 'image';
export interface PropDef {
  key: string;
  ko: string;
  en: string;
  kind: PropKind;
  def: PropValue;
  options?: readonly { v: string; ko: string; en: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** 비웠을 때 무엇을 쓰는지 (입력칸에 흐리게 보인다) */
  emptyKo?: string;
  emptyEn?: string;
  /** 다른 속성이 이 값일 때만 보인다 */
  when?: { key: string; in: readonly PropValue[] };
}

// ───────── 자리 ─────────

export type Anchor = 'tl' | 't' | 'tr' | 'l' | 'c' | 'r' | 'bl' | 'b' | 'br';
export const ANCHORS: readonly Anchor[] = ['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br'];
/**
 * 중계 그래픽: x·y = 원래 중계 자리에서 옮긴 거리, anchor = 키울 때 안 움직이는 점.
 * 글자·그림: x·y = 화면(1920×1080) 위의 자리, anchor = 그 자리에 놓을 쪽.
 */
export interface Transform { x: number; y: number; scale: number; opacity: number; anchor: Anchor }
/** 정해진 중계 자리가 없어 자리를 직접 정하는 그래픽 */
export const isFree = (id: GraphicId): boolean => id === 'customText' || id === 'customImage';
export const defaultTransform = (id: GraphicId): Transform => (isFree(id) ? { x: 960, y: 540, scale: 1, opacity: 1, anchor: 'c' } : { x: 0, y: 0, scale: 1, opacity: 1, anchor: 'tl' });
export function readTransform(raw: unknown, id: GraphicId): Transform {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>, d = defaultTransform(id);
  const n = (k: 'x' | 'y' | 'scale' | 'opacity', lo: number, hi: number) => { const v = r[k]; return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d[k]; };
  return { x: n('x', -8000, 8000), y: n('y', -8000, 8000), scale: n('scale', 0.05, 10), opacity: n('opacity', 0, 1), anchor: ANCHORS.includes(r.anchor as Anchor) ? (r.anchor as Anchor) : d.anchor };
}

// ───────── 그래픽 ─────────

export type GraphicId =
  | 'timingTower' | 'qualiTower' | 'champTower' | 'towerBattle' | 'towerFocus' | 'safetyCarBand' | 'vscBand' | 'redFlagBand' | 'yellowFlagBand'
  | 'driverId' | 'leaderBanner' | 'battleCard' | 'batteryDuel' | 'battleForecast' | 'liveSpeed' | 'halo'
  | 'lapTimer' | 'resultCard' | 'sectorFlag' | 'fastestSectors' | 'lastLap'
  | 'fastestLap' | 'raceControl' | 'penalty' | 'warning' | 'driverAlert' | 'investigation' | 'lapsToGo' | 'timeNotice'
  | 'trackMap' | 'corner' | 'pitStopTimer' | 'pitWindow' | 'scPitLoss'
  | 'championshipCard' | 'speedTrap' | 'sessionInfo' | 'teamRadio' | 'replay' | 'customText' | 'customImage'
  | 'miniTower' | 'driverProfile' | 'driverCompare' | 'teammateCompare' | 'gapEvolution' | 'tyreStrategy' | 'overtakeStats' | 'startingGrid' | 'raceResults';

/** 화면 한 자리. 같은 자리의 그래픽은 한 번에 하나만 보인다 (View Model의 칸과 같다) */
export type LayerId =
  | 'tower' | 'towerBattle' | 'towerFocus' | 'towerBand' | 'topBanner' | 'lapsToGo' | 'driverId' | 'battleCard' | 'batteryDuel' | 'battleForecast' | 'liveSpeed' | 'halo'
  | 'lapTimers' | 'resultCard' | 'sectorFlag' | 'fastestSectors' | 'lastLap' | 'trackMap' | 'corner' | 'pitStopTimer' | 'pitWindow' | 'scPitLoss'
  | 'championship' | 'speedTrap' | 'sessionInfo' | 'teamRadio' | 'replay' | 'texts' | 'images';

/** 기본으로 들어가는 타임라인 트랙의 역할 */
export type TrackRole = 'tower' | 'driver' | 'battle' | 'control' | 'lap' | 'map' | 'custom';

export interface GraphicDef {
  id: GraphicId;
  category: GraphicCategory;
  ko: string;
  en: string;
  status: 'ready' | 'planned';
  /** planned인 이유, 또는 쓸 때 알아 둘 점 */
  noteKo?: string;
  noteEn?: string;
  layer: LayerId;
  /** 같은 자리에 함께 띄울 수 있는 수 (없으면 1) */
  multi?: number;
  /** 렌더러 요소. 위치·크기·투명도는 여기에 건다 */
  sel: readonly string[];
  track: TrackRole;
  /** 가리키는 차의 수 (0–2). bindOptional = 안 정해도 된다 */
  targets: 0 | 1 | 2;
  bindOptional?: boolean;
  bindKo?: string;
  bindEn?: string;
  /** 이 값이 없으면 그래픽(또는 그 칸)이 비어 보인다 */
  needs: readonly FieldKey[];
  props: readonly PropDef[];
  /** 기본 길이 (초) */
  duration: number;
  /** 등장·퇴장 애니메이션 길이 (ms, broadcast.css·broadcast.js 기준) */
  enterMs: number;
  exitMs: number;
  /** 화면에서 차지하는 자리 [x, y, 너비, 높이] (1920×1080) */
  box: readonly [number, number, number, number];
  /** Auto Director 우선순위 (클수록 먼저) */
  priority: number;
}

const O = (v: string, ko: string, en: string) => ({ v, ko, en });
const P = (key: string, ko: string, en: string, kind: PropKind, def: PropValue, rest: Partial<PropDef> = {}): PropDef => ({ key, ko, en, kind, def, ...rest });
const AUTO_KO = '자동', AUTO_EN = 'Auto';

const TOWER_MODES = [O('auto', '자동 (중계 순환)', 'Auto (broadcast rotation)'), O('interval', '앞차와의 간격', 'Interval'), O('leader', '선두와의 격차', 'Leader'), O('gainedLost', '얻은·잃은 순위', 'Gained / Lost'), O('currentTyre', '현재 타이어', 'Current tyre'), O('startingTyres', '출발 타이어', 'Starting tyres'), O('pitStops', '피트스톱 수', 'Pit stops'), O('names', '이름만', 'Names')];
const PHASES = [O('deployed', '나옴', 'Deployed'), O('ending', '들어가는 중', 'Ending')];
const WEIGHTS = [O('bold', '굵게', 'Bold'), O('regular', '보통', 'Regular')];
/** 참가 대수가 화면보다 많을 때 (실제 순위표는 22줄까지 들어간다) */
const TOWER_ROWS = [P('rows', '보이는 줄 수', 'Rows shown', 'int', 22, { min: 4, max: 22 }), P('overflow', '줄이 모자랄 때', 'When cars do not fit', 'enum', 'top', { options: [O('top', '위에서부터', 'Top positions'), O('follow', '비추는 차를 따라', 'Follow focused car')] })];
const ALIGNS = [O('left', '왼쪽', 'Left'), O('center', '가운데', 'Centre'), O('right', '오른쪽', 'Right')];

type Rest = Partial<Omit<GraphicDef, 'id' | 'category' | 'ko' | 'en' | 'layer'>>;
const G = (id: GraphicId, category: GraphicCategory, ko: string, en: string, layer: LayerId, track: TrackRole, duration: number, box: GraphicDef['box'], rest: Rest = {}): GraphicDef =>
  ({ id, category, ko, en, layer, track, duration, box, status: 'ready', sel: [layer], targets: 0, needs: [], props: [], enterMs: 400, exitMs: 200, priority: 30, ...rest });

const NEED_FOOTAGE_KO = '아직 만들지 않음: 실제 중계에서 이 그래픽이 나오는 장면(등장부터 퇴장까지)이 있어야 똑같이 만들 수 있음';
const NEED_FOOTAGE_EN = 'Not built yet: needs real broadcast footage of this graphic, from entry to exit, to match it';
const planned = (id: GraphicId, category: GraphicCategory, ko: string, en: string, track: TrackRole): GraphicDef =>
  G(id, category, ko, en, 'texts', track, 6, [0, 0, 0, 0], { status: 'planned', sel: [], noteKo: NEED_FOOTAGE_KO, noteEn: NEED_FOOTAGE_EN });

const TOWER_BOX = [92, 44, 245, 990] as const;
const BAND_NOTE = { noteKo: '순위표 머리의 띠입니다. 순위표가 떠 있을 때 보입니다', noteEn: 'The band in the tower header. Visible while a tower is on screen' };
const TEXT_AUTO = { emptyKo: '자동 문구', emptyEn: 'Automatic text' };

export const GRAPHICS: readonly GraphicDef[] = [
  // ── 순위표
  G('timingTower', 'timingTower', '순위표', 'Timing Tower', 'tower', 'tower', 30, TOWER_BOX, { needs: ['position', 'interval', 'gap', 'tyre'], enterMs: 6300, exitMs: 1250, priority: 20,
    props: [P('mode', '표시 내용', 'Show', 'enum', 'auto', { options: TOWER_MODES }), P('band', '깃발·세이프티카 띠', 'Flag and safety car band', 'bool', true), ...TOWER_ROWS] }),
  G('qualiTower', 'qualiTower', '퀄리파잉 순위표', 'Qualifying Tower', 'tower', 'tower', 30, TOWER_BOX, { needs: ['position', 'bestLap'], enterMs: 2000, exitMs: 1250, priority: 20,
    props: [P('band', '깃발 띠', 'Flag band', 'bool', true), ...TOWER_ROWS] }),
  G('champTower', 'championship', '챔피언십 표', 'Championship Table', 'tower', 'tower', 12, TOWER_BOX, { enterMs: 2200, exitMs: 117, priority: 15,
    props: [P('table', '표', 'Table', 'enum', 'drivers', { options: [O('drivers', '드라이버', 'Drivers'), O('constructors', '컨스트럭터', 'Constructors')] }), P('live', '지금 순위의 점수 더하기', 'Add points for current order', 'bool', false)],
    noteKo: '점수는 챔피언십 드라이버의 점수 칸에서 가져옵니다', noteEn: 'Points come from the drivers\' season points in the championship' }),
  G('towerFocus', 'driverId', '순위표 드라이버 카드', 'Tower Driver Card', 'towerFocus', 'tower', 8, TOWER_BOX, { sel: [], targets: 1, needs: ['position'], enterMs: 600, exitMs: 600, priority: 25,
    props: [P('card', '사진·번호 카드 펼치기', 'Open photo and number card', 'bool', true)], noteKo: '순위표 안의 그 드라이버 줄을 강조합니다. 순위표가 떠 있을 때 보입니다', noteEn: 'Highlights the driver\'s row in the tower. Visible while a tower is on screen' }),
  G('safetyCarBand', 'safetyCar', '세이프티카 띠', 'Safety Car Band', 'towerBand', 'control', 20, [92, 44, 245, 130], { sel: [], enterMs: 390, exitMs: 200, priority: 95, props: [P('phase', '단계', 'Phase', 'enum', 'deployed', { options: PHASES })], ...BAND_NOTE }),
  G('vscBand', 'vsc', '버추얼 세이프티카 띠', 'Virtual Safety Car Band', 'towerBand', 'control', 20, [92, 44, 245, 130], { sel: [], enterMs: 390, exitMs: 200, priority: 90, props: [P('phase', '단계', 'Phase', 'enum', 'deployed', { options: PHASES })], ...BAND_NOTE }),
  G('redFlagBand', 'raceControl', '레드 플래그 띠', 'Red Flag Band', 'towerBand', 'control', 20, [92, 44, 245, 130], { sel: [], enterMs: 390, exitMs: 200, priority: 100, ...BAND_NOTE }),
  G('yellowFlagBand', 'raceControl', '옐로 플래그 띠', 'Yellow Flag Band', 'towerBand', 'control', 10, [92, 44, 245, 130], { sel: [], enterMs: 390, exitMs: 200, priority: 85,
    props: [P('double', '더블 옐로', 'Double yellow', 'bool', false), P('where', '위치 글자', 'Location text', 'text', '', { emptyKo: '없음', emptyEn: 'None' })], ...BAND_NOTE }),

  // ── 드라이버
  G('driverId', 'driverId', '드라이버 소개 자막', 'Driver Identification', 'driverId', 'driver', 7, [587, 901, 403, 133], { targets: 1, needs: ['position'], enterMs: 630, exitMs: 220, priority: 40,
    props: [P('info', '오른쪽 칸', 'Right panel', 'enum', 'auto', { options: [O('auto', '자동', 'Auto'), O('none', '없음', 'None'), O('number', '차량 번호', 'Car number'), O('duel', '앞차와의 간격', 'Gap to car ahead'), O('tyre', '타이어', 'Tyre'), O('story', '출발·현재 순위', 'Started / now'), O('leader', '레이스 선두', 'Race leader'), O('pole', '폴 포지션', 'Pole position')] })] }),
  G('leaderBanner', 'driverId', '새 선두 배너', 'New Race Leader', 'topBanner', 'control', 6, [380, 30, 1160, 110], { targets: 1, enterMs: 350, exitMs: 200, priority: 65 }),
  G('halo', 'halo', '헤일로 HUD', 'Halo HUD', 'halo', 'driver', 12, [700, 300, 780, 460], { targets: 1, needs: ['speed', 'gear', 'rpm', 'throttle', 'brake', 'ers', 'interval'], enterMs: 520, exitMs: 200, priority: 35,
    props: [P('style', '모양', 'Style', 'enum', 'halo', { options: [O('halo', '위쪽 호', 'Upper arc'), O('halo2', '아래쪽 호', 'Lower arc')] })] }),
  G('liveSpeed', 'telemetry', '라이브 스피드', 'Live Speed', 'liveSpeed', 'driver', 7, [1586, 752, 244, 214], { targets: 1, needs: ['speed'], enterMs: 600, exitMs: 200, priority: 32,
    props: [P('header', '머리 글자', 'Header', 'enum', 'auto', { options: [O('auto', 'LIVE SPEED 다음 이름', 'LIVE SPEED, then name'), O('name', '이름', 'Name'), O('live', 'LIVE SPEED', 'LIVE SPEED')] })] }),
  G('speedTrap', 'telemetry', '스피드 트랩', 'Speed Trap', 'speedTrap', 'driver', 10, [560, 260, 800, 500], { needs: ['trapSpeed'], enterMs: 500, exitMs: 520, priority: 18 }),
  G('teamRadio', 'teamRadio', '팀 라디오', 'Team Radio', 'teamRadio', 'driver', 10, [1584, 464, 255, 336], { targets: 1, enterMs: 300, exitMs: 220, priority: 45, props: [P('quote', '인용문', 'Quote', 'long', '', { emptyKo: '인용문 없이 헤더만', emptyEn: 'Header only' })] }),

  // ── 배틀
  G('towerBattle', 'battle', '순위표 배틀', 'Tower Battle', 'towerBattle', 'battle', 6, TOWER_BOX, { sel: [], targets: 2, needs: ['interval'], enterMs: 870, exitMs: 1120, priority: 60, bindKo: '배틀하는 두 차', bindEn: 'Cars in the battle',
    props: [P('count', '차 수', 'Cars', 'enum', '2', { options: [O('2', '2대', '2 cars'), O('3', '3대', '3 cars')] })], noteKo: '순위표 안에서 두 차의 줄이 커집니다. 순위표가 떠 있고 두 차가 붙어 있을 때 보입니다', noteEn: 'Enlarges the rows in the tower. Needs a tower on screen and adjacent cars' }),
  G('battleCard', 'battle', '배틀 카드', 'Battle Card', 'battleCard', 'battle', 8, [438, 900, 1050, 140], { targets: 2, needs: ['position'], enterMs: 450, exitMs: 350, priority: 58,
    props: [P('style', '모양', 'Style', 'enum', 'cards', { options: [O('cards', '두 드라이버', 'Two drivers'), O('speeds', '속도 비교', 'Speed comparison')] })] }),
  G('battleForecast', 'battle', '배틀 예고', 'Battle Forecast', 'battleForecast', 'battle', 10, [438, 900, 1050, 140], { targets: 2, needs: ['interval'], enterMs: 500, exitMs: 520, priority: 50, props: [P('laps', '몇 랩 뒤', 'Battle in laps', 'int', 3, { min: 1, max: 99 })] }),
  G('batteryDuel', 'ers', '배터리 배틀', 'Battery Battle', 'batteryDuel', 'battle', 10, [438, 900, 1050, 140], { sel: ['batteryDuel', 'batteryBar'], targets: 2, needs: ['ers'], enterMs: 400, exitMs: 260, priority: 55 }),

  // ── 랩 타이머·기록
  G('lapTimer', 'lapTimer', '랩 타이머', 'Lap Timer', 'lapTimers', 'lap', 20, [388, 880, 1144, 150], { multi: 3, targets: 1, needs: ['lapTime', 's1', 's2', 'lastLap'], enterMs: 383, exitMs: 1120, priority: 42,
    props: [P('source', '시간', 'Timing', 'enum', 'data', { options: [O('data', '경기 데이터', 'Race data'), O('clip', '이 클립에 적은 기록', 'Times typed here')] }),
      P('startMs', '클립이 시작할 때의 랩 시간', 'Lap time at clip start', 'time', 0, { min: 0, when: { key: 'source', in: ['clip'] } }), P('s1', '섹터 1', 'Sector 1', 'time', null, { min: 1, when: { key: 'source', in: ['clip'] } }), P('s2', '섹터 2', 'Sector 2', 'time', null, { min: 1, when: { key: 'source', in: ['clip'] } }), P('lapMs', '랩타임', 'Lap time', 'time', null, { min: 1, when: { key: 'source', in: ['clip'] } }),
      P('layout', '칸 모양', 'Layout', 'enum', 'auto', { options: [O('auto', '세션에 맞게', 'Match session'), O('quali', '퀄리파잉', 'Qualifying'), O('practice', '연습', 'Practice')] })] }),
  G('resultCard', 'lapTimer', '랩 결과 카드', 'Lap Result Card', 'resultCard', 'lap', 6, [388, 880, 1144, 150], { targets: 1, needs: ['bestLap'], enterMs: 650, exitMs: 200, priority: 41, props: [P('note', '아래 글자', 'Note', 'text', '', TEXT_AUTO)] }),
  G('sectorFlag', 'sectorCompare', '최고 섹터', 'Fastest Sector', 'sectorFlag', 'lap', 6, [380, 30, 1160, 110], { targets: 1, needs: ['s1', 's2', 's3'], enterMs: 300, exitMs: 200, priority: 38,
    props: [P('sector', '섹터', 'Sector', 'enum', '1', { options: [O('1', '1', '1'), O('2', '2', '2'), O('3', '3', '3')] }), P('ms', '기록', 'Time', 'time', null, { min: 1, emptyKo: '드라이버의 섹터 기록', emptyEn: 'Driver\'s sector time' })] }),
  G('fastestSectors', 'sectorCompare', '섹터별 최고 기록', 'Fastest Sectors', 'fastestSectors', 'lap', 7, [560, 260, 800, 500], { needs: ['s1', 's2', 's3'], enterMs: 400, exitMs: 340, priority: 17 }),
  G('lastLap', 'sectorCompare', '직전 랩 비교', 'Last Lap Comparison', 'lastLap', 'lap', 8, [457, 862, 1008, 173], { targets: 2, needs: ['s1', 's2', 's3', 'lastLap'], enterMs: 300, exitMs: 220, priority: 37 }),
  G('fastestLap', 'fastestLap', '패스티스트 랩', 'Fastest Lap', 'topBanner', 'control', 6.5, [380, 30, 1160, 110], { targets: 1, needs: ['bestLap'], enterMs: 350, exitMs: 200, priority: 75, props: [P('ms', '기록', 'Time', 'time', null, { min: 1, emptyKo: '세션 패스티스트 랩', emptyEn: 'Session fastest lap' })] }),

  // ── 레이스 컨트롤
  G('raceControl', 'raceControl', '레이스 컨트롤 메시지', 'Race Control Message', 'topBanner', 'control', 7, [380, 30, 1160, 110], { enterMs: 700, exitMs: 200, priority: 85,
    props: [P('label', '보내는 곳', 'From', 'enum', 'RACE CONTROL', { options: [O('RACE CONTROL', 'RACE CONTROL', 'RACE CONTROL'), O('FIA STEWARDS', 'FIA STEWARDS', 'FIA STEWARDS')] }), P('title', '첫 줄', 'First line', 'text', ''), P('detail', '둘째 줄', 'Second line', 'text', '', { emptyKo: '없음', emptyEn: 'None' }),
      P('tab', '오른쪽 표시', 'Side tab', 'enum', 'none', { options: [O('none', '없음', 'None'), O('investigation', '조사', 'Investigation'), O('penalty', '페널티', 'Penalty')] })] }),
  G('investigation', 'investigation', '조사 메시지', 'Investigation', 'topBanner', 'control', 7, [380, 30, 1160, 110], { targets: 2, bindOptional: true, enterMs: 700, exitMs: 200, priority: 82, bindKo: '조사 대상 (둘째 차는 없어도 됨)', bindEn: 'Under investigation (second car optional)',
    props: [P('reason', '사유', 'Reason', 'text', '', { emptyKo: '없음', emptyEn: 'None' }), P('result', '결과', 'Outcome', 'enum', 'open', { options: [O('open', '조사 중', 'Under investigation'), O('noted', '기록됨', 'Noted'), O('closed', '추가 조사 없음', 'No further investigation')] })] }),
  G('warning', 'warning', '경고 메시지', 'Warning', 'topBanner', 'control', 7, [380, 30, 1160, 110], { targets: 1, enterMs: 700, exitMs: 200, priority: 78, props: [P('title', '첫 줄', 'First line', 'text', '', TEXT_AUTO), P('reason', '사유', 'Reason', 'text', '', { emptyKo: '없음', emptyEn: 'None' })] }),
  G('driverAlert', 'warning', '트랙 이탈·정지', 'Off Track / Stopped', 'topBanner', 'control', 4.5, [380, 30, 1160, 110], { targets: 1, enterMs: 300, exitMs: 200, priority: 70, props: [P('alert', '내용', 'Alert', 'enum', 'OFF TRACK', { options: [O('OFF TRACK', 'OFF TRACK', 'OFF TRACK'), O('STOPPED', 'STOPPED', 'STOPPED')] })] }),
  G('penalty', 'penalty', '페널티 배너', 'Penalty', 'topBanner', 'control', 12, [380, 30, 1160, 110], { targets: 1, enterMs: 520, exitMs: 200, priority: 80,
    props: [P('kind', '종류', 'Kind', 'enum', 'time', { options: [O('time', '시간', 'Time'), O('driveThrough', '드라이브스루', 'Drive-through'), O('stopGo', '스톱앤고', 'Stop & go'), O('grid', '그리드', 'Grid'), O('reprimand', '견책', 'Reprimand'), O('dsq', '실격', 'Disqualified')] }),
      P('seconds', '초 (그리드는 계단 수)', 'Seconds (places for grid)', 'int', 5, { min: 1, max: 99, when: { key: 'kind', in: ['time', 'grid', 'stopGo'] } }), P('reason', '사유', 'Reason', 'text', '', { emptyKo: '없음', emptyEn: 'None' }), P('expandAfter', '두 줄로 펼쳐지는 시각', 'Expand after', 'num', 6, { min: 1, max: 30, step: 0.5, unit: 's' })] }),
  G('lapsToGo', 'raceControl', '남은 랩', 'Laps To Go', 'lapsToGo', 'control', 8, [796, 45, 329, 63], { enterMs: 200, exitMs: 200, priority: 48, props: [P('laps', '남은 랩 수', 'Laps', 'int', null, { min: 1, max: 999, emptyKo: '총 랩 수에서 계산', emptyEn: 'From total laps' })] }),
  G('timeNotice', 'raceControl', '남은 시간', 'Minutes To Go', 'lapsToGo', 'control', 8, [796, 45, 329, 63], { enterMs: 200, exitMs: 200, priority: 47, props: [P('minutes', '남은 분', 'Minutes', 'int', null, { min: 1, max: 999, emptyKo: '남은 시간에서 계산', emptyEn: 'From time left' })] }),

  // ── 지도
  G('trackMap', 'trackMap', '트랙맵', 'Track Map', 'trackMap', 'map', 20, [1460, 190, 385, 255], { needs: ['trackPos'], enterMs: 250, exitMs: 200, priority: 16, targets: 1, bindOptional: true, bindKo: '강조할 차', bindEn: 'Highlighted car',
    props: [P('labels', '이름표', 'Labels', 'enum', 'priority', { options: [O('all', '모두', 'All'), O('priority', '비추는 차·선두·배틀', 'Focus, leader, battle'), O('focus', '비추는 차만', 'Focus only'), O('none', '없음', 'None')] }), P('corners', '코너 번호', 'Corner numbers', 'bool', true), P('flags', '황색기 구간', 'Yellow flag zones', 'bool', true), P('incidents', '사고 위치', 'Incident markers', 'bool', true)],
    noteKo: '서킷 모양이 있어야 합니다 (실시간 모드에서 배운 서킷, 가져온 서킷, 직접 그린 서킷)', noteEn: 'Needs a circuit outline: learned in Live mode, imported or drawn' }),
  G('corner', 'trackMap', '코너 번호', 'Corner Number', 'corner', 'map', 10, [1652, 980, 116, 40], { sel: ['cornerLabel'], targets: 1, needs: ['trackPos'], enterMs: 170, exitMs: 200, priority: 12, props: [P('number', '번호', 'Number', 'text', '', { emptyKo: '트랙 위치에서', emptyEn: 'From track position' })] }),

  // ── 피트
  G('pitStopTimer', 'pitStop', '피트스톱 타이머', 'Pit Stop Timer', 'pitStopTimer', 'driver', 28, [1583, 495, 247, 538], { multi: 4, targets: 1, enterMs: 217, exitMs: 220, priority: 68,
    props: [P('source', '시간', 'Timing', 'enum', 'data', { options: [O('data', '피트 이벤트', 'Pit events'), O('clip', '이 클립에 적은 기록', 'Times typed here')] }), P('stopAt', '박스에 멈추는 시각', 'Stops at', 'time', null, { min: 0, when: { key: 'source', in: ['clip'] } }), P('stopMs', '정차 시간', 'Stationary time', 'time', null, { min: 0, when: { key: 'source', in: ['clip'] } }), P('laneMs', '피트레인 시간', 'Pit lane time', 'time', null, { min: 1, when: { key: 'source', in: ['clip'] } })] }),
  G('pitWindow', 'pitStop', '피트 윈도', 'Pit Window', 'pitWindow', 'driver', 9, [560, 260, 800, 500], { targets: 1, needs: ['tyre'], enterMs: 320, exitMs: 420, priority: 22, props: [P('from', '시작 랩', 'From lap', 'int', null, { min: 1, max: 999 }), P('to', '끝 랩', 'To lap', 'int', null, { min: 1, max: 999 })] }),
  G('scPitLoss', 'pitStop', 'SC 피트 손실', 'Pit Loss Under SC', 'scPitLoss', 'control', 20, [1583, 495, 247, 538], { enterMs: 217, exitMs: 220, priority: 28, props: [P('seconds', '손실 시간', 'Time lost', 'int', null, { min: 0, max: 99, unit: 's' })] }),

  // ── 순위·세션
  G('championshipCard', 'championship', '챔피언십 카드', 'Championship Card', 'championship', 'driver', 12, [525, 860, 871, 175], { targets: 1, enterMs: 1200, exitMs: 180, priority: 19,
    props: [P('final', '시즌 마지막 경기', 'Final round', 'bool', false)], noteKo: '점수는 챔피언십 드라이버의 점수 칸에서 가져오고, 지금 순위로 얻을 점수를 더합니다', noteEn: 'Season points from the championship plus points for the current order' }),
  G('sessionInfo', 'session', '세션 정보 띠', 'Session Information', 'sessionInfo', 'control', 9, [560, 260, 800, 500], { enterMs: 500, exitMs: 520, priority: 14, props: [P('event', '대회 이름', 'Event', 'text', '', { emptyKo: '프로젝트의 경기 이름', emptyEn: 'Project event name' }), P('session', '세션 이름', 'Session', 'text', '', TEXT_AUTO), P('place', '장소', 'Place', 'text', '', { emptyKo: '서킷 도시', emptyEn: 'Circuit city' })] }),

  // ── Studio 전용
  G('replay', 'replay', 'REPLAY 표시', 'Replay Indicator', 'replay', 'custom', 8, [1603, 100, 208, 44], { enterMs: 300, exitMs: 240, priority: 88, props: [P('text', '글자', 'Text', 'text', 'REPLAY')], noteKo: '모양은 추정입니다: 실제 중계의 REPLAY 표시를 아직 재지 못했습니다', noteEn: 'Estimated look: the real REPLAY indicator has not been measured yet' }),
  G('customText', 'customText', '글자', 'Text', 'texts', 'custom', 5, [660, 480, 600, 80], { multi: 16, enterMs: 250, exitMs: 200, priority: 5,
    props: [P('text', '글자', 'Text', 'long', 'TEXT'), P('size', '글자 크기', 'Font size', 'int', 48, { min: 8, max: 400, unit: 'px' }), P('weight', '굵기', 'Weight', 'enum', 'bold', { options: WEIGHTS }), P('color', '글자 색', 'Text colour', 'color', '#ffffff'), P('bg', '바탕', 'Background', 'enum', 'navy', { options: [O('none', '없음', 'None'), O('navy', '남색 (중계 카드)', 'Navy (broadcast card)'), O('red', '빨강', 'Red'), O('team', '대상 팀 색', 'Team colour'), O('custom', '직접 고름', 'Custom')] }), P('bgColor', '바탕 색', 'Background colour', 'color', '#15151e', { when: { key: 'bg', in: ['custom'] } }), P('align', '정렬', 'Align', 'enum', 'center', { options: ALIGNS }),
      P('anim', '등장·퇴장', 'Animation', 'enum', 'wipe', { options: [O('none', '없음', 'None'), O('fade', '페이드', 'Fade'), O('wipe', '옆으로 펼치기', 'Wipe'), O('up', '아래에서 위로', 'Slide up')] })], targets: 1, bindOptional: true, bindKo: '대상 (문구의 {name} {code} {pos} {team} {gap} {interval} 에 쓰임)', bindEn: 'Target (used by {name} {code} {pos} {team} {gap} {interval})' }),
  G('customImage', 'customImage', '그림', 'Image', 'images', 'custom', 5, [760, 340, 400, 400], { multi: 16, enterMs: 250, exitMs: 200, priority: 5,
    props: [P('image', '그림', 'Image', 'image', null), P('width', '너비', 'Width', 'int', 400, { min: 8, max: 3840, unit: 'px' }), P('anim', '등장·퇴장', 'Animation', 'enum', 'fade', { options: [O('none', '없음', 'None'), O('fade', '페이드', 'Fade'), O('wipe', '옆으로 펼치기', 'Wipe'), O('up', '아래에서 위로', 'Slide up')] })] }),

  // ── 아직 없는 것
  planned('miniTower', 'miniTower', '작은 순위표', 'Mini Timing Tower', 'tower'),
  planned('driverProfile', 'driverProfile', '드라이버 프로필', 'Driver Profile', 'driver'),
  planned('driverCompare', 'driverCompare', '드라이버 비교', 'Driver Comparison', 'driver'),
  planned('teammateCompare', 'teammateCompare', '팀메이트 비교', 'Teammate Comparison', 'driver'),
  planned('gapEvolution', 'gapEvolution', '격차 변화 그래프', 'Gap Evolution', 'battle'),
  planned('tyreStrategy', 'tyreStrategy', '타이어 전략', 'Tyre Strategy', 'driver'),
  planned('overtakeStats', 'overtakeStats', '추월 통계', 'Overtake Statistics', 'driver'),
  planned('startingGrid', 'startingGrid', '스타팅 그리드', 'Starting Grid', 'custom'),
  planned('raceResults', 'raceResults', '레이스 결과', 'Race Results', 'custom'),
];

const BY_ID = new Map<string, GraphicDef>(GRAPHICS.map((g) => [g.id, g]));
export const graphicDef = (id: GraphicId): GraphicDef => BY_ID.get(id)!;
export const isGraphicId = (v: unknown): v is GraphicId => typeof v === 'string' && BY_ID.has(v);
/** 타임라인·수동 모드에 넣을 수 있는 그래픽 */
export const isReady = (v: unknown): v is GraphicId => isGraphicId(v) && graphicDef(v).status === 'ready';

/** 첫 번째·두 번째 대상에 고를 수 있는 연결 방식 */
export function bindingKinds(def: GraphicDef, slot: 1 | 2): readonly BindingKind[] {
  return slot > def.targets ? [] : slot === 1 ? ['driver', 'focus', 'position'] : ['driver', 'position', 'ahead', 'behind'];
}
export function defaultBinding(def: GraphicDef, slot: 1 | 2): Binding | null {
  if (slot > def.targets || def.bindOptional) return null;
  return slot === 1 ? { kind: 'focus' } : { kind: 'ahead' };
}
export function defaultProps(def: GraphicDef): Record<string, PropValue> {
  return Object.fromEntries(def.props.map((p) => [p.key, p.def]));
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const IMAGE = /^(asset:[0-9a-f]{16,64}\.(png|jpg|jpeg|webp|svg)|team:[a-z0-9_-]{1,40}|driver:[^/\\:*?"<>|\u0000-\u001f]{1,60}|flag:[a-z]{2,3})$/;

/** 저장 파일·API에서 온 속성 값 검사. 맞지 않으면 undefined */
export function checkProp(p: PropDef, v: unknown): PropValue | undefined {
  if (v === null) return p.kind === 'bool' || p.kind === 'enum' ? undefined : null;
  switch (p.kind) {
    case 'enum': return p.options!.some((o) => o.v === v) ? (v as string) : undefined;
    case 'bool': return typeof v === 'boolean' ? v : undefined;
    case 'text': return typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : undefined;
    case 'long': return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, 2000) : undefined;
    case 'color': return typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : undefined;
    case 'image': return typeof v === 'string' && IMAGE.test(v) ? v : undefined;
    default: {
      if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
      const n = p.kind === 'num' ? v : Math.round(v);
      return (p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max) ? undefined : n;
    }
  }
}
/** 빠지거나 틀린 속성은 기본값으로 채운다 (모르는 키는 버린다) */
export function readProps(def: GraphicDef, raw: unknown): Record<string, PropValue> {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(def.props.map((p) => { const v = p.key in r ? checkProp(p, r[p.key]) : undefined; return [p.key, v === undefined ? p.def : v]; }));
}
export function readBinding(raw: unknown): Binding | null {
  const b = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (b.kind === 'driver') return typeof b.entryId === 'string' && b.entryId.length <= 64 ? { kind: 'driver', entryId: b.entryId } : null;
  if (b.kind === 'position') return Number.isInteger(b.n) && (b.n as number) >= 1 && (b.n as number) <= 100 ? { kind: 'position', n: b.n as number } : null;
  return b.kind === 'focus' || b.kind === 'ahead' || b.kind === 'behind' ? { kind: b.kind } : null;
}
