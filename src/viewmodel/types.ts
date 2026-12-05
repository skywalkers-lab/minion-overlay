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
  | 'names';

export type TowerModeSetting = 'auto' | TowerMode;

export type StatusKind = 'formationLap' | 'safetyCar' | 'safetyCarEnding' | 'vsc' | 'vscEnding' | 'redFlag' | 'yellowFlag';

export interface StatusBandVM {
  kind: StatusKind;
  label: string;
  sublabel: string | null;
  /** 추정 값이 섞였는지 (예: 레드 플래그 해제 시점) */
  estimated: boolean;
}

export type TyreLetter = 'S' | 'M' | 'H' | 'I' | 'W' | '?';

export type RowValue =
  | { kind: 'text'; text: string }
  | { kind: 'gap'; text: string; seconds: number }
  | { kind: 'lapped'; text: string; laps: number }
  | { kind: 'tyre'; letter: TyreLetter; label: string; ageLaps: number | null; estimated: boolean }
  | { kind: 'delta'; text: string; places: number }
  | { kind: 'count'; text: string; count: number }
  | { kind: 'none' };

export interface TowerRowVM {
  carIndex: number;
  position: number;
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
  inPit: boolean;
  out: boolean;
  outLabel: string | null;
}

export interface TowerVM {
  visible: boolean;
  lap: { current: number; total: number; text: string } | null;
  status: StatusBandVM | null;
  mode: TowerMode;
  modeSetting: TowerModeSetting;
  modeTitle: string | null;
  rows: TowerRowVM[];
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
  delta: { text: string; faster: boolean } | null;
  /** 오른쪽 비교 기준 열 (세션 1위 랩 기준) */
  reference: { time: string; name: string } | null;
  /** 랩 완료 후 순위 (finished만) */
  position: number | null;
  invalid: boolean;
  sectors: LapTimerSectorVM[];
}

export interface LapTimersVM {
  /** 배치에 쓰는 칸 수 (1~3) */
  columns: number;
  slots: LapTimerSlotVM[];
}

export interface OverlayVM {
  sessionTime: number;
  tower: TowerVM;
  lapTimers: LapTimersVM;
}
