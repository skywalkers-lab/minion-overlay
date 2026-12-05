/**
 * 팀 ID(명세 부록) → 오버레이 표시용 정보. 색상은 우리 쪽에서 정한 식별용 색이며
 * 공식 로고나 브랜드 아트워크를 쓰지 않는다. (직접 작성한 정적 데이터)
 */
export interface TeamInfo {
  name: string;
  color: string;
}

const BASE: Record<string, TeamInfo> = {
  mercedes: { name: 'Mercedes', color: '#27F4D2' },
  ferrari: { name: 'Ferrari', color: '#E8002D' },
  redbull: { name: 'Red Bull Racing', color: '#3671C6' },
  williams: { name: 'Williams', color: '#64C4FF' },
  aston: { name: 'Aston Martin', color: '#229971' },
  alpine: { name: 'Alpine', color: '#FF87BC' },
  rb: { name: 'Racing Bulls', color: '#6692FF' },
  haas: { name: 'Haas', color: '#B6BABD' },
  mclaren: { name: 'McLaren', color: '#FF8000' },
  sauber: { name: 'Sauber', color: '#52E252' },
  audi: { name: 'Audi', color: '#BB0A30' },
  cadillac: { name: 'Cadillac', color: '#C9B37E' },
};

const BY_ID: Record<number, TeamInfo> = {
  0: BASE.mercedes!, 1: BASE.ferrari!, 2: BASE.redbull!, 3: BASE.williams!, 4: BASE.aston!,
  5: BASE.alpine!, 6: BASE.rb!, 7: BASE.haas!, 8: BASE.mclaren!, 9: BASE.sauber!,
  185: BASE.mercedes!, 186: BASE.ferrari!, 187: BASE.redbull!, 188: BASE.williams!, 189: BASE.aston!,
  190: BASE.alpine!, 191: BASE.rb!, 192: BASE.haas!, 193: BASE.mclaren!, 194: BASE.sauber!,
  476: BASE.mercedes!, 477: BASE.ferrari!, 478: BASE.redbull!, 479: BASE.williams!, 480: BASE.aston!,
  481: BASE.alpine!, 482: BASE.rb!, 483: BASE.haas!, 484: BASE.mclaren!, 485: BASE.audi!, 486: BASE.cadillac!,
};

const UNKNOWN: TeamInfo = { name: 'Unknown', color: '#888888' };

export function teamInfo(teamId: number | undefined): TeamInfo {
  if (teamId === undefined) return UNKNOWN;
  return BY_ID[teamId] ?? UNKNOWN;
}
