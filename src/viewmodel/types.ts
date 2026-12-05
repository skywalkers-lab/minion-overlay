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

export interface OverlayVM {
  sessionTime: number;
  tower: TowerVM;
}
