/**
 * 팀 ID(명세 부록) → 오버레이 표시용 정보. 색상은 우리 쪽에서 정한 식별용 색이며
 * 공식 로고나 브랜드 아트워크를 쓰지 않는다. (직접 작성한 정적 데이터)
 */
export interface TeamInfo {
  /** 로컬 에셋 파일 이름에 쓰는 키 (assets/local/teams/<key>.png) */
  key: string;
  name: string;
  /** 중계 카드 팀 줄에 쓰는 긴 이름 (실제 라스베이거스 배틀 카드: MERCEDES-AMG). 없으면 name */
  cardName?: string;
  color: string;
  /** 사용자가 설정에서 이름을 바꿨으면 true (컨스트럭터 순위의 중계 줄바꿈 대신 이 이름을 쓴다) */
  custom?: boolean;
}

export const TEAMS: Record<string, TeamInfo> = {
  // 2026 팀 색: 사용자가 준 'F1 TEAM COLOURS 2020-2026' 표의 2026 열 (Sauber는 2025 이전 팀이라 그대로)
  mercedes: { key: 'mercedes', name: 'Mercedes', cardName: 'Mercedes-AMG', color: '#75F1D3' },
  ferrari: { key: 'ferrari', name: 'Ferrari', color: '#D52E37' },
  redbull: { key: 'redbull', name: 'Red Bull Racing', color: '#4570C0' },
  williams: { key: 'williams', name: 'Williams', color: '#3267D4' },
  aston: { key: 'aston', name: 'Aston Martin', color: '#4B9774' },
  alpine: { key: 'alpine', name: 'Alpine', color: '#479FE2' },
  rb: { key: 'rb', name: 'Racing Bulls', color: '#7091F8' },
  haas: { key: 'haas', name: 'Haas', color: '#DFE1E2' },
  mclaren: { key: 'mclaren', name: 'McLaren', color: '#EF8333' },
  sauber: { key: 'sauber', name: 'Sauber', color: '#52E252' },
  audi: { key: 'audi', name: 'Audi', color: '#EB4526' },
  cadillac: { key: 'cadillac', name: 'Cadillac', color: '#AAAAAD' },
};

const BY_ID: Record<number, TeamInfo> = {
  0: TEAMS.mercedes!, 1: TEAMS.ferrari!, 2: TEAMS.redbull!, 3: TEAMS.williams!, 4: TEAMS.aston!,
  5: TEAMS.alpine!, 6: TEAMS.rb!, 7: TEAMS.haas!, 8: TEAMS.mclaren!, 9: TEAMS.sauber!,
  185: TEAMS.mercedes!, 186: TEAMS.ferrari!, 187: TEAMS.redbull!, 188: TEAMS.williams!, 189: TEAMS.aston!,
  190: TEAMS.alpine!, 191: TEAMS.rb!, 192: TEAMS.haas!, 193: TEAMS.mclaren!, 194: TEAMS.sauber!,
  476: TEAMS.mercedes!, 477: TEAMS.ferrari!, 478: TEAMS.redbull!, 479: TEAMS.williams!, 480: TEAMS.aston!,
  481: TEAMS.alpine!, 482: TEAMS.rb!, 483: TEAMS.haas!, 484: TEAMS.mclaren!, 485: TEAMS.audi!, 486: TEAMS.cadillac!,
};

const UNKNOWN: TeamInfo = { key: 'unknown', name: 'Unknown', color: '#888888' };

/** 사용자 로스터의 팀 번호는 여기서부터 (게임 팀 번호와 겹치지 않게) */
export const CUSTOM_TEAM_BASE = 10_000;
/** Manual·Studio·실시간 덮어쓰기에서 쓰는 사용자 팀. 로스터를 안 쓰는 실시간 중계에서는 늘 비어 있다 */
let custom: ReadonlyMap<number, TeamInfo> = new Map();
export function setCustomTeams(teams: ReadonlyMap<number, TeamInfo>): void { custom = teams; }

export function teamInfo(teamId: number | undefined): TeamInfo {
  if (teamId === undefined) return UNKNOWN;
  return BY_ID[teamId] ?? custom.get(teamId) ?? UNKNOWN;
}
