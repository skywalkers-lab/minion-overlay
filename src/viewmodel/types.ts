/**
 * 렌더러가 받는 표준 View Model. Debug Renderer와 Broadcast Renderer가 같이 쓴다.
 * 렌더러는 이 구조만 보고 그린다. 순위 계산, 표시 여부 판단은 모두 logic 계층에서 끝낸다.
 */

export type TowerMode =
  | 'interval'
  | 'leader'
  | 'currentTyre'
  | 'startingTyres'
  | 'gainedLost'
  | 'pitStops'
  | 'names'
  /** 퀄리·연습: 1위는 최고 랩, 나머지는 1위 대비 간격 (자동 선택) */
  | 'qualifying';

export type TowerModeSetting = 'auto' | TowerMode;

export type StatusKind = 'formationLap' | 'safetyCar' | 'safetyCarEnding' | 'vsc' | 'vscEnding' | 'redFlag' | 'yellowFlag' | 'greenFlag';

export interface StatusBandVM {
  kind: StatusKind;
  label: string;
  sublabel: string | null;
  /** 추정 값이 섞였는지 (예: 레드 플래그 해제 시점) */
  estimated: boolean;
}

export type TyreLetter = 'S' | 'M' | 'H' | 'I' | 'W' | '?';

export type RowValue =
  /** tone: 퀄리·연습에서 방금 마친 랩이 개인 최고(pb, 초록)·전체 최고(ob, 보라)면 잠깐 그 랩타임을 색으로 (브라질 FP3 1390s PER 1:14.569) */
  | { kind: 'text'; text: string; tone?: 'pb' | 'ob' }
  | { kind: 'gap'; text: string; seconds: number }
  | { kind: 'lapped'; text: string; laps: number }
  | { kind: 'tyre'; letter: TyreLetter; label: string; ageLaps: number | null; estimated: boolean }
  | { kind: 'delta'; text: string; places: number }
  | { kind: 'count'; text: string; count: number }
  /** 레이스 중 피트 레인 ('IN PIT', 팀 색) */
  | { kind: 'pit'; text: string }
  | { kind: 'none' };

export type TowerBadge =
  | { kind: 'pit' | 'flag' | 'penalty' | 'warning' | 'fastest' | 'investigation' }
  | { kind: 'penTime'; text: string };

export interface TowerRowVM {
  carIndex: number;
  position: number;
  /** 퀄리·연습에서 이번 세션 기록이 아직 없음 (순위 칸 '–', 1위 빨강·▲▼ 없음) */
  noTime?: boolean;
  code: string;
  displayName: string;
  teamName: string;
  /** 로컬 팀 로고 파일 키 (/assets/teams/<teamKey>.png). 파일이 없으면 렌더러는 teamColor 칩을 그린다 */
  teamKey: string;
  teamColor: string;
  value: RowValue;
  /** 간격 모드(interval/leader)에서 값 옆에 붙는 현재 타이어 글자. 그 외 모드, OUT, 미수신이면 null */
  tyre: { letter: TyreLetter; estimated: boolean } | null;
  highlighted: boolean;
  /** 받은 페널티가 있음 (LapData penalties·미이행 드라이브 스루/스톱 앤 고) → 빨간 '!' */
  penalty: boolean;
  /** 퀄리 탈락 구역 안 */
  eliminated: boolean;
  inPit: boolean;
  /** 타워 오른쪽 바깥 흰 탭 (퀄리·연습 중계): 'pit' = P (피트·차고), 'flag' = 체커기 (세션 시계가 끝난 뒤 랩을 마친 차) */
  sideTag: 'pit' | 'flag' | null;
  /**
   * 타워 오른쪽 바깥 배지 줄 (VymaxCore 순위표 Sidebar badges 순서): P/체커기, 페널티 '!', 경고 '!',
   * 최고 랩(보라), 페널티 초('5s'). 퀄리·연습 P/체커기는 sideTag와 같다
   */
  badges: TowerBadge[];
  out: boolean;
  outLabel: string | null;
}

/**
 * 타워 행 확장 카드 (2026 중계: 퀄리 Q2 NORRIS·Q3 RUSSELL, 레이스 PIASTRI·NORRIS 온보드).
 * 화면에 비추는 드라이버의 행이 흰 줄 + 풀네임이 되고, 약 0.6초 뒤 그 아래로 사진·차량 번호 카드가 열려 아래 행을 밀어낸다.
 * 레이스 중계는 이 칸에 온보드 영상을 넣지만 게임에서는 영상이 없으므로 퀄리처럼 사진·번호를 쓴다.
 */
export interface TowerFeatureVM {
  carIndex: number;
  /** 사진 파일 이름 (/assets/drivers/<photoName>.png) = 성 */
  photoName: string;
  raceNumber: number;
  teamColor: string;
  /** highlight: 운영자 강조 / pole: 퀄리 마지막 단계가 끝났을 때 1위 / p1: 방금 랩으로 1위 / escape: Q1·Q2 탈락 직전 통과 */
  reason: 'highlight' | 'pole' | 'p1' | 'escape';
}

/** 순위표 자리 챔피언십 표 (championTower.ts, 2025 상파울루 P2 실측) */
export interface ChampTowerVM {
  /** gap = 두 표 사이 순위표가 빈 시간 (중계 실측 7.6s, 렌더러는 아무것도 그리지 않음) */
  kind: 'drivers' | 'constructors' | 'gap';
  /** 두 줄 제목 ["DRIVERS'", 'CHAMPIONSHIP'] */
  title: string[];
  rows: { position: number; name: string; teamKey: string | null; teamColor: string | null; points: string }[];
}

/** LIVE DRIVERS' CHAMPIONSHIP 카드 (championship.ts, 아부다비 1164s 실측) */
export interface ChampionshipVM {
  id: number;
  rows: { position: number; lastName: string; teamKey: string | null; teamColor: string | null; gain: string; total: string; focus: boolean }[];
  focus: { lastName: string; photoName: string; number: number | null; teamColor: string };
  /** 'RUSSELL WILL FINISH 3rd IN THE CHAMPIONSHIP' */
  sentence: string;
  /** 오른쪽 칸 줄 (4줄) */
  lines: string[];
  /** 마지막 라운드가 아니면 문구가 추정 */
  estimated: boolean;
}

export interface TowerVM {
  visible: boolean;
  lap: { current: number; total: number; text: string } | null;
  status: StatusBandVM | null;
  mode: TowerMode;
  modeSetting: TowerModeSetting;
  modeTitle: string | null;
  rows: TowerRowVM[];
  /** 행 확장 카드 (없으면 null) */
  feature: TowerFeatureVM | null;
  /** 퀄리·연습의 세션 시계 (LAP 카운터 대신). 예: { label: 'Q1', text: '14:19' } */
  clock: { label: string; text: string } | null;
  /** 이 순위부터 탈락 구역 (퀄리 Q1·Q2). 없으면 null */
  eliminationFrom: number | null;
  /** 챔피언십 표 (있으면 행 대신 이것을 그린다) */
  champ?: ChampTowerVM | null;
  /** 선두 배틀 모드: 맨 위 count대를 풀네임 바로, 그 사이에 큰 간격 칸 */
  battle: TowerBattleVM | null;
}

export interface TowerBattleVM {
  title: string;
  /** 배틀 첫 행의 타워 인덱스 (0 = 선두 배틀, 맨 위 헤더 자리에 제목). 0보다 크면 그 행 위에 제목 줄을 끼운다 */
  from: number;
  carIndexes: number[];
  /** 배틀에 든 차 수 (2 또는 3) */
  count: number;
  /** 앞차와의 간격 (count-1개) '+0.436' */
  gaps: string[];
  /** 간격 칸 하프톤 색 (뒤차 팀 색) */
  colors: string[];
}

/** 섹터 색: overall = 세션 최고(보라), pb = 개인 최고(초록), slower = 기록 미달(노랑) */
export type SectorStatus = 'none' | 'overall' | 'pb' | 'slower';

export interface LapTimerSectorVM {
  /** 'S1' 또는 방금 통과한 섹터면 'SECTOR 2' */
  label: string;
  status: SectorStatus;
  /** 지금 달리는 섹터 */
  active: boolean;
}

export interface LapTimerSlotVM {
  /** 슬롯 식별자: 차량 + 랩 번호. 같은 랩 동안 바뀌지 않는다 (렌더러 등장/퇴장 판단용) */
  id: string;
  carIndex: number;
  /** 배치 칸 (0부터). 슬롯이 빠져도 다음 추가 때까지 칸을 유지한다 */
  column: number;
  name: string;
  teamColor: string;
  teamKey: string;
  tyre: TyreLetter | null;
  /** running: 달리는 중 / split: 섹터 통과 직후 / finished: 랩 완료 직후 */
  phase: 'running' | 'split' | 'finished';
  /** 큰 숫자. running은 0.1초 단위, split·finished는 0.001초 단위 */
  time: string;
  /** 비교 기준과의 차이 (split·finished) */
  /** tone: 연습 큰 차이의 색 = 그 섹터 판정 (overall 보라 / pb 초록 / slower 노랑) */
  delta: { text: string; faster: boolean; tone?: 'overall' | 'pb' | 'slower' } | null;
  /** true면 큰 숫자(time)가 차이 값이다 (연습 세션 섹터 통과) */
  bigDelta?: boolean;
  /** 오른쪽 비교 기준 열 (세션 1위 랩 기준) */
  reference: { time: string; name: string } | null;
  /** 랩 완료 후 순위 (finished만) */
  position: number | null;
  invalid: boolean;
  sectors: LapTimerSectorVM[];
  /** 생애주기 (방송 연출 2026-12-16): ENTERING / LIVE_TIMING / SECTOR_UPDATE / LAP_COMPLETED / RESULT_HOLD / INVALIDATED */
  lifecycle?: string;
  /** 완료 랩이 세션 최고(session)·개인 최고(pb)인지 (확정값, finished만) */
  record?: 'session' | 'pb' | null;
}

export interface LapTimersVM {
  /** 배치에 쓰는 칸 수 (1~3) */
  columns: number;
  slots: LapTimerSlotVM[];
  /** quali: 넓게 벌린 칸 (카타르 Q1 실측) / practice: 두 장을 붙인 칸 (브라질 FP2 실측) */
  layout: 'quali' | 'practice';
  /** 관전 대상이 바뀌어 방금 내린 칸 id: 렌더러가 긴 퇴장 대신 fastExitMs 안에 빨리 지운다 */
  fastExit?: string[];
  fastExitMs?: number;
}

/** 최고 섹터 플래그 (타워 오른쪽 위): 'SECTOR 1' → 기록·이름으로 펼쳐짐 */
export interface SectorFlagVM {
  /** 차량+랩+섹터. 바뀌면 새 플래그 */
  id: string;
  sector: 1 | 2 | 3;
  /** 섹터 단독 시간 30.545 */
  time: string;
  name: string;
  teamColor: string;
  raceNumber: number;
  /** false면 'SECTOR N'만, true면 기록·이름까지 펼친 상태 */
  expanded: boolean;
}

/** 랩 결과 카드 (하단): 순위 · 이름 · 간격 · 타이어 */
export interface ResultCardVM {
  id: string;
  position: number;
  /** 탈락 구역이면 순위 칸이 짙은 빨강 */
  eliminated: boolean;
  firstName: string;
  lastName: string;
  teamName: string;
  teamKey: string;
  teamColor: string;
  /** '+0.077s' (null이면 간격 대신 note만) */
  gap: { text: string; faster: boolean } | null;
  /** 'GAP TO 16TH · COLAPINTO' 또는 'PROVISIONAL P1' */
  note: string;
  tyre: { letter: TyreLetter; label: string } | null;
}

/** 기준 차량(강조 → 관전 → 플레이어)의 실시간 계기 값 */
export interface CarGaugeVM {
  carIndex: number;
  name: string;
  teamColor: string;
  speedKmh: number;
  speedMph: number;
  /** 0..1 */
  throttle: number;
  brake: number;
  gear: number;
  /** 엔진 회전수 (rpm) — 헤일로 HUD의 GEARS 호 아래 RPM 막대 */
  rpm: number;
  /** ERS 저장량 0..1 (estimated: 최대 4MJ로 나눈 계산 값). 모르면 null */
  ers: number | null;
  /** 헤일로 RECHARGE 캡슐: 이번 랩 회수량 0..1 (estimated: MGU-K 2MJ 기준). 모르면 null */
  recharge?: number | null;
  /** 헤일로 DEPLOY 캡슐: 이번 랩 남은 배치량 0..1 (한도 - 배치량). 모르면 null */
  deploy?: number | null;
  /** 2026 액티브 에어로: straight(직선 모드) / corner. 2026 규정 차가 아니면 null */
  aero: 'straight' | 'corner' | null;
  /** 오버테이크 모드: active / available / none. 2026 규정 차가 아니면 null */
  overtake: 'active' | 'available' | 'none' | null;
  /** 데이터가 없는 칸 (Manual·Studio). 렌더러는 0 대신 빈칸으로 둔다. 실시간 중계 VM에는 없다 */
  missing?: ('speed' | 'throttle' | 'brake' | 'gear' | 'rpm')[];
}

/** 라이브 스피드 박스 (오른쪽 아래): 긴 직선에서 자동으로 뜬다 */
export interface LiveSpeedVM {
  id: string;
  gauge: CarGaugeVM;
  /** 처음엔 'LIVE SPEED', 2.5초 뒤 드라이버 이름 */
  header: 'live' | 'name';
  /** 'onboard': 연습 세션 온보드 화면 (브라질 FP2) — 속도와 상관없이 계속 표시, 이름 헤더, 차분한 바탕 */
  variant?: 'onboard';
}

/** 헤일로 HUD: 운영자가 온보드라고 켰을 때 */
export interface HaloVM {
  id: string;
  gauge: CarGaugeVM;
  /** 왼쪽 이름판: '3 ANTONELLI' (순위 + 성), 위에 한 칸 앞 순위 드라이버 이름을 흐리게 (브라질 FP3 실측) */
  position: number | null;
  aheadName: string | null;
  /** 왼쪽 두 줄 (사용자 참고 디자인): 앞차와 내 차 '순위 로고 약자' + 앞차와 간격(-0.750, 노랑) */
  pair: { ahead: HaloPairDriverVM | null; me: HaloPairDriverVM; gap: string | null; /** 앞차와 간격 변화: 줄면 초록, 벌어지면 노랑 (사용자 2026-12-12) */ gapTrend?: 'closing' | 'growing' | null;
    /** 뒷차 (사용자 2026-12-12: 헤일로 1 두 줄 = 앞차·뒷차). 뒷차 간격 '+0.512', 줄면 노랑·벌어지면 초록 (앞차와 반대) */
    behind?: HaloPairDriverVM | null; behindGap?: string | null; behindTrend?: 'closing' | 'growing' | null };
  /** 아래쪽 호 (사용자 디자인 그림 2, 온보드 스타일 'halo2'일 때만) */
  lower?: HaloLowerVM;
  /** TURN 칸: 지금(또는 곧) 코너. 공통 서킷 데이터(사용자 확정 > 자동 후보) 기준, 모르면 null */
  turn?: HaloTurnVM | null;
}
export type HaloTurnDir = 'left' | 'right' | 'left_right' | 'right_left' | 'unknown';
export interface HaloTurnVM {
  /** 표시 글자 (코너 번호, 또는 코너별 haloDisplayOverride) */
  number: string;
  dir: HaloTurnDir;
  /** 코너 이름 (설정 언어, 사용자 이름 > 이름 데이터). 이름이 없거나 끄면 없음 */
  name?: string;
  /** 그래픽 문구: 이름, 없으면 'TURN N' */
  title?: string;
  /** current = 지나는 중, approach = 다음 코너 (haloPreviewM 안) */
  state?: 'current' | 'approach';
  /** 진입까지 남은 거리 m (approach + haloShowDistance일 때만) */
  toEntry?: number | null;
  /** 코너가 자동 감지 후보 (사용자 미확정) */
  auto?: boolean;
  icon?: 'arrow' | 'chevron';
  transition?: boolean;
}
export interface HaloLowerVM {
  /** AERO 막대 0..1 (게임이 날개 각도를 주지 않아 ERS 저장량을 쓴다, estimated). 모르면 null */
  aero: number | null;
  /** AERO 위 배터리 막대 색 = ERS 배치 모드 (사용자 2026-12-12: none 회색, medium 초록, hotlap 노랑, overtake 보라) */
  ersMode?: 'none' | 'medium' | 'hotlap' | 'overtake' | null;
  /** 선두와 간격 변화: 'closing' 줄어듦(초록) / 'growing' 벌어짐(노랑) */
  gapTrend?: 'closing' | 'growing' | null;
  /** 오른쪽 SECTOR 1·2·3 줄: 끝난 구간 색 (랩 타이머와 같은 규칙: overall 퍼플, pb 그린, slower 노랑) */
  sectorStatus?: ('overall' | 'pb' | 'slower' | 'none')[];
  /** 선두와 간격 '+2.953s'. 선두거나 모르면 null */
  gapToLeader: string | null;
  /** 지금 구간 0..2 와 구간 안 진행 0..1 (점선 위 노란 표시) */
  sector: number;
  sectorFrac: number;
  /** 지금 구간의 달리는 시간 '17.862' */
  sectorTime: string | null;
  /** SECTOR 1·2·3 줄 옆 시간 (끝낸 구간 = 구간 시간, 지금 구간 = 달리는 시간, 남은 구간 = null). 새 랩 첫 5초는 앞 랩 세 구간 */
  sectorTimes?: (string | null)[];
  /** 2025 규정 차(DRS)면 AERO 대신 DRS 칸: allowed = 쓸 수 있는 구간, open = 날개 열림. 2026 규정이면 null */
  drs?: { allowed: boolean; open: boolean } | null;
  /** 2026 규정에서 액티브 에어로 직선 모드(SM)일 때 true: AERO 칸이 DRS처럼 초록 + 흰 글자 (사용자 2026-12-17) */
  straightMode?: boolean;
  /** 트랙 윤곽 (1000×1000 상자 좌표 'x,y x,y …'), 아직 못 배웠으면 null */
  trackPath: string | null;
  /** 미니섹터 색 (섹터마다 6칸, 모두 18칸): 'p' 퍼플 / 'g' 그린 / 'y' 옐로 / null 아직 안 지남·색 없음 (estimated) */
  mini?: ('p' | 'g' | 'y' | null)[] | null;
}
export interface HaloPairDriverVM { position: number; code: string; teamKey: string; teamColor: string }

/** 온보드 계기 스타일: 헤일로 HUD(브라질 FP3, 레이스) / 오른쪽 아래 속도 박스(브라질 FP2·FP3 T캠) */
export type OnboardStyle = 'halo' | 'halo2' | 'box';

/** 상단 중앙 배너: 새 선두, FIA 페널티 */
export type TopBannerVM =
  | {
      kind: 'leader';
      id: string;
      name: string;
      /** 사진을 찾는 열쇠. 없으면 name (Manual·Studio에서 성이 같은 드라이버가 둘일 때만 다르다) */
      photoName?: string;
      teamColor: string;
      raceNumber: number;
    }
  | {
      kind: 'penalty';
      id: string;
      /** '10 SECOND TIME PENALTY' */
      penalty: string;
      firstName: string;
      lastName: string;
      teamKey: string;
      teamColor: string;
      /** 6초 뒤 두 줄 확장: 'FIA STEWARDS: 10 SECOND TIME PENALTY' / 'HAMILTON – LEAVING THE TRACK...' */
      expanded: boolean;
      line1: string;
      line2: string;
    }
  | {
      /**
       * 레이스 컨트롤 메시지 (Las Vegas 실측): 남색 띠 + FIA 로고, 첫 줄 굵게 'RACE CONTROL: …', 둘째 줄 보통.
       * tab: 오른쪽 탭 (investigation = 연두 '!', penalty = 빨강 '!')
       */
      kind: 'raceControl';
      id: string;
      label: 'RACE CONTROL' | 'FIA STEWARDS';
      title: string;
      detail: string | null;
      tab: 'investigation' | 'penalty' | null;
    }
  | {
      /** 드라이버 경고 태그: 노랑 경고 삼각형 + 'OFF TRACK' / 'STOPPED' + 이름 (Las Vegas 2346·2606초) */
      kind: 'alert';
      id: string;
      alert: 'OFF TRACK' | 'STOPPED';
      firstName: string;
      lastName: string;
      teamKey: string;
      teamColor: string;
    }
  | {
      /** FTLP 이벤트: 세션 최고 랩 (중계 13_fastest_lap) */
      kind: 'fastestLap';
      id: string;
      firstName: string;
      lastName: string;
      teamKey: string;
      teamColor: string;
      /** '1:37.096' */
      time: string;
    };

/** 드라이버 소개 자막 오른쪽 칸 (사용자 AE 드라이버 카드 Export.mp4) */
export type DriverIdInfo =
  | { kind: 'leader' }
  | { kind: 'gap'; value: string; label: string; name: string | null; nameColor: string | null; tyre: string | null; trend: 'up' | 'down' | null }
  | { kind: 'pole'; time: string; tyre: string | null }
  | { kind: 'story'; started: string; now: string; raceNumber?: number }
  | { kind: 'tyre'; compound: string; ageLaps: number | null }
  | { kind: 'number'; raceNumber: number }
  /** 앞차와 간격: 두 드라이버 카드 (gap-battle.mp4, 사용자 2026-12-12). 왼쪽 = 앞차, 오른쪽 = 비추는 차 */
  | { kind: 'duel'; value: string; trend: 'up' | 'down' | null; ahead: { position: number; firstName: string; lastName: string; teamName: string; teamKey: string; teamColor: string } };

/** 드라이버 소개 하단 자막 (멕시코 f_00405) */
export interface DriverIdVM {
  id: string;
  position: number;
  /** 오른쪽 칸 (없으면 이름 판만) */
  info: DriverIdInfo | null;
  firstName: string;
  lastName: string;
  teamName: string;
  teamKey: string;
  teamColor: string;
}

/** 하단 두 드라이버 배틀 카드 (중계 12_battle_cards). 앞차가 왼쪽 */
export interface BattleCardDriverVM {
  position: number;
  firstName: string;
  lastName: string;
  teamName: string;
  teamKey: string;
  teamColor: string;
  raceNumber: number;
}
export interface BattleCardVM {
  id: string;
  cars: [BattleCardDriverVM, BattleCardDriverVM];
  /** 있으면 속도 비교 한 장 카드 (Las Vegas 1043초): 두 차의 지금 속도 km/h */
  speeds?: [number | null, number | null];
}

/** 배터리 배틀 카드 (중국 GP 2026 하단 가운데): 두 드라이버 이름, BOOST/OVERTAKE, 배터리 % */
export interface BatteryDuelDriverVM {
  position: number;
  firstName: string;
  lastName: string;
  /** 카드 팀 줄 (MCLAREN, RED BULL RACING) */
  teamName: string;
  teamKey: string;
  teamColor: string;
  /** ERS 저장량 % (estimated: 4MJ 기준). 모르면 null */
  battery: number | null;
  boost: boolean;
  overtake: 'active' | 'available' | 'none' | null;
}
export interface BatteryDuelVM {
  id: string;
  cars: [BatteryDuelDriverVM, BatteryDuelDriverVM];
}

/** 배틀 예고 (VymaxCore Battle Forecast): 'BATTLE FOR 3rd', 'BATTLE IN 4 LAPS', 간격. 앞차가 왼쪽 */
export interface BattleForecastDriverVM {
  position: number;
  firstName: string;
  lastName: string;
  teamKey: string;
  teamColor: string;
}
export interface BattleForecastVM {
  id: string;
  /** 다투는 순위 (앞차 순위) */
  position: number;
  laps: number;
  gap: string;
  cars: [BattleForecastDriverVM, BattleForecastDriverVM];
  /** 첫 단계: 팀 색 두 칸 + 가운데 V + 'powered by aws' 탭 (멕시코 3540s). 그 뒤 순위·BATTLE IN 단계 (3550s) */
  intro: boolean;
}

/** 스피드 트랩 순위 (VymaxCore Speed Trap) */
export interface SpeedTrapRowVM { rank: number; lastName: string; teamKey: string; teamColor: string; kph: string; mph: string }
export interface SpeedTrapVM { id: string; rows: SpeedTrapRowVM[] }

/** 세션 정보 띠 (VymaxCore Session Info) */
export interface SessionInfoVM {
  id: string;
  /** 국기 코드 (/assets/flags/<flag>.png). 없으면 colors로 세 줄 띠 */
  flag: string;
  colors: [string, string, string];
  series: string;
  event: string;
  year: string;
  session: string;
  place: string;
}

/** 트랙 지도 (VymaxCore Map). 좌표는 0–1000 정사각형 */
export interface TrackMapCarVM {
  carIndex: number; x: number; y: number; color: string; code: string; position: number; focus: boolean; inPit: boolean;
  /** 랩 진행률 0~1 (트랙 위 차만). 있으면 렌더러가 x,y 대신 이 값으로 트랙 중심선 위에 그리고, 진행률로 보간한다 */
  p?: number;
  /** 플라잉 랩 중 (UDP driverStatus 1) */
  flying?: boolean;
  /** 지금 배틀 그래픽에 나온 차 */
  battle?: boolean;
  /** 이름표 가운데 자리와 상자 폭 (지도 단위. 자리가 없으면 null = 숨김). leader = 멀리 떨어져 연결선이 필요 */
  label?: { x: number; y: number; w: number; leader: boolean } | null;
}
export interface TrackMapCornerVM { id: string; label: string; /** 코너 이름 (showCornerNames, 이름이 여러 코너를 덮으면 처음 코너에만) */ name?: string | null; /** 'TURN' (1번 코너만, 중계 표기) */ prefix?: string | null; x: number; y: number; lx: number; ly: number; /** 번호를 끌 때 기준점 (labelOffset 0의 자리) */ bx?: number; by?: number; /** 정점과 떨어져 연결선이 필요 */ lead?: boolean; dir: string; auto: boolean }
export interface TrackMapZoneVM { id: string; index: number; flag: string; since: number; path: string; name: string; lx: number; ly: number }
export interface TrackMapFlagVM { id: string; flag: 'YELLOW' | 'BLUE'; path: string; name: string | null; x: number; y: number }
export interface TrackMapIncidentVM { id: string; x: number; y: number; code: string; kind: string; estimated: boolean; confidence: string; ended: boolean }
export interface TrackMapStyleVM {
  lineStyle?: 'double' | 'single';
  lineWidth: number; lineColor: string; lineOpacity: number; pitColor: string; markerSize: number; labelSize: number;
  highlight: string; showCorners: boolean; cornerSize: number; showSectors: boolean; showDrs: boolean; showDirection: boolean;
  interpolationMs: number; reveal: string;
  yellowColor: string; yellowWidth: number; yellowOpacity: number; yellowGlow: number;
  flagEnterMs: number; flagExitMs: number; greenFlash: boolean;
}
export interface TrackMapVM {
  trackId: number;
  /** 형상이 바뀌면 달라지는 키 (렌더러가 정적 레이어를 다시 그릴지 판단) */
  key?: string;
  /** SVG polyline points "x,y x,y ..." (닫힌 선) */
  path: string;
  /** 피트레인 조각들 (배운 곳만) */
  pit?: string[];
  startLine: { x1: number; y1: number; x2: number; y2: number };
  direction?: { x: number; y: number; angle: number };
  sectors?: { n: number; x: number; y: number }[];
  corners?: TrackMapCornerVM[];
  /** 지금 이름표에 가려진 코너 번호 (id). 렌더러가 잠시 숨긴다 */
  coveredCorners?: string[];
  drs?: string[];
  /** 마샬 구간 (깃발 상태 포함) */
  zones?: TrackMapZoneVM[];
  /** 이어 붙인 황색기/청색기 구간 */
  flags?: TrackMapFlagVM[];
  neutral?: 'SC' | 'VSC' | 'RED' | 'FORMATION' | null;
  /** 데이터가 끊겨 깃발 상태를 모름 */
  stale?: boolean;
  incidents?: TrackMapIncidentVM[];
  mode?: string;
  /** 화면 1px = 지도 몇 단위 (방송 지도 상자 385×255 기준). 크기 토큰은 화면 px */
  upp?: number;
  /** 방송 지도 상자에 맞춘 viewBox (지도 단위) */
  fit?: { x: number; y: number; w: number; h: number };
  style?: TrackMapStyleVM;
  cars: TrackMapCarVM[];
}

/** 팀 라디오 카드 (중계 11_team_radio). 게임에 라디오 데이터가 없어 운영자가 띄운다 */
export type TyreLabel = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTER' | 'WET';

/** PIT WINDOW 카드 (플레이어 차량 기준) */
export interface PitWindowVM {
  id: string;
  fromLap: number;
  toLap: number;
  /** 현재 타이어 (모르면 null) */
  tyre: TyreLabel | null;
}

/** 피트 스톱 타이머 (오른쪽 아래, 멕시코 실측) */
/** 'PIT STOPS +12s TIME LOST UNDER SC / VSC' 박스 */
export interface ScPitLossVM {
  id: string;
  value: string;
}

export interface PitStopTimerVM {
  id: string;
  position: number;
  lastName: string;
  teamKey: string;
  teamColor: string;
  /** 'IN PIT' = 피트 레인 경과, 'STOP TIME' = 방금 끝난 정차 시간 (팀 색) */
  label: 'IN PIT' | 'STOP TIME';
  /** 초. 진행 중엔 소수 첫째 자리, 레인을 나간 뒤 IN PIT 총 시간은 셋째 자리 */
  time: string;
}

/** FASTEST SECTORS 패널 (연습·퀄리, 운영자 표시) */
export interface FastestSectorsVM {
  id: string;
  /** false: SECTOR n 태그만 / true: 시간·이름으로 펼침 */
  expanded: boolean;
  rows: { sector: 1 | 2 | 3; time: string | null; lastName: string | null; raceNumber: number | null; teamColor: string | null }[];
}

export interface TeamRadioVM {
  id: string;
  lastName: string;
  raceNumber: number;
  teamKey: string;
  teamColor: string;
  /** 인용문. 없으면 헤더만 */
  quote: string | null;
  /** 등장 약 2초 뒤 인용문 칸이 펼쳐짐 */
  expanded: boolean;
}

/** 'N LAPS TO GO' / 'FINAL LAP' 빨간 태그 */
export interface LapsToGoVM {
  id: string;
  text: string;
  /** 숫자 부분 (FINAL LAP이면 null) */
  laps: number | null;
}

/** LAST LAP 비교 카드 칸: time = 느린 쪽 기록(흰), faster = 빠른 쪽 차이 '-0.120'(초록) */
export interface LastLapCellVM { text: string; kind: 'time' | 'faster' }
/** LAST LAP 비교 카드 (2026 아부다비 실측): 앞차 위, 칸 = SECTOR 1·2·3·LAP */
export interface LastLapCompareVM {
  id: string;
  lap: number;
  rows: { position: number; lastName: string; teamKey: string; teamColor: string; tyre: TyreLetter | null; cells: LastLapCellVM[] }[];
}

/** /tracker/ 전체 화면 페이지에만 보내는 것 (그 페이지가 연결했을 때만 만든다) */
export interface TrackerVM {
  /** 화면 px(1920×1080) 좌표의 지도 */
  map: TrackMapVM | null;
  /** 배경 그림 칸 이름 (assets/tracker/<art>.png). 이 서킷에 그림 이름이 없으면 null */
  art: string | null;
  circuitId: string | null;
  trackId: number | null;
  /** 사용자가 맞춘 값이 있는지, 지금 쓰는 값 */
  calibrated: boolean;
  calib: { x: number; y: number; scale: number; rot: number; mirror: boolean };
}

/** 그래픽을 원래 중계 자리에서 옮기거나 키운 값 (Studio·수동 모드 전용). ox·oy = 키울 때 안 움직이는 점 (1920×1080 좌표) */
export interface PlaceVM { x: number; y: number; scale: number; opacity: number; ox: number; oy: number }
/** 글자·그림의 자리: (x, y)에 anchor 쪽 점을 둔다 */
export type AnchorVM = 'tl' | 't' | 'tr' | 'l' | 'c' | 'r' | 'bl' | 'b' | 'br';
export interface SpotVM { x: number; y: number; scale: number; opacity: number; anchor: AnchorVM }

/** REPLAY 표시 (Studio·수동 모드 전용). 모양은 추정 */
export interface ReplayVM { id: string; text: string }
/** 장면 전환 (Studio 리플레이 앞뒤). p = 진행률 0–1, 0.5에서 화면을 가득 덮는다. 모양은 추정 */
export interface TransitionVM { kind: 'wipe' | 'fade'; p: number }
/** 사용자 글자 (Studio·수동 모드 전용) */
export interface CustomTextVM { id: string; text: string; size: number; weight: 'bold' | 'regular'; color: string; bg: string | null; align: 'left' | 'center' | 'right'; anim: 'none' | 'fade' | 'wipe' | 'up'; spot: SpotVM }
/** 사용자 그림 (Studio·수동 모드 전용). url = 이 서버의 그림 주소 */
export interface CustomImageVM { id: string; url: string; width: number; anim: 'none' | 'fade' | 'wipe' | 'up'; spot: SpotVM }

export interface OverlayVM {
  sessionTime: number;
  /** 관전 컨텍스트 (BUG-001). 렌더러는 같은 instance에서 version이 뒤로 간 VM을 버린다 */
  context?: { instance: string; version: number; focus: number | null };
  /** 코너 표시기 'TURN 7' (비추는 차가 코너 근처일 때, 배운 트랙 윤곽에서 찾은 추정 번호). 없으면 null */
  corner?: { number: string } | null;
  tower: TowerVM;
  lapTimers: LapTimersVM;
  sectorFlag: SectorFlagVM | null;
  resultCard: ResultCardVM | null;
  liveSpeed: LiveSpeedVM | null;
  halo: HaloVM | null;
  driverId: DriverIdVM | null;
  topBanner: TopBannerVM | null;
  lapsToGo: LapsToGoVM | null;
  /** 런다운 남은 시간 알림 'N MINUTES TO GO' (LAPS TO GO 자리, 그게 비어 있을 때만) */
  timeNotice?: LapsToGoVM | null;
  lastLap?: LastLapCompareVM | null;
  championship?: ChampionshipVM | null;
  /** /tracker/ 페이지에만 (서버가 그 연결에만 붙인다) */
  tracker?: TrackerVM;
  battleCard: BattleCardVM | null;
  batteryDuel: BatteryDuelVM | null;
  battleForecast: BattleForecastVM | null;
  speedTrap: SpeedTrapVM | null;
  sessionInfo: SessionInfoVM | null;
  trackMap: TrackMapVM | null;
  teamRadio: TeamRadioVM | null;
  pitWindow: PitWindowVM | null;
  /** 위 → 아래 = 먼저 들어온 차 → 새로 들어온 차 (최대 4) */
  pitStopTimer: PitStopTimerVM[] | null;
  scPitLoss: ScPitLossVM | null;
  fastestSectors: FastestSectorsVM | null;
  /** 아래는 Manual·Studio에서만 온다 (실시간 VM에는 없음) */
  replay?: ReplayVM | null;
  texts?: CustomTextVM[];
  images?: CustomImageVM[];
  transition?: TransitionVM | null;
  /** 렌더러 요소 id → 옮긴 자리. 안 옮긴 그래픽은 들어 있지 않다 */
  layers?: Record<string, PlaceVM>;
}
