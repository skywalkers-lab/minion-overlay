/**
 * 드라이버 이름 (성 → 이름). 게임의 참가자 이름은 성만 오는 경우가 많아,
 * 결과 카드의 "Carlos / SAINZ" 2줄 표기에 쓰려고 직접 작성한 정적 데이터 (2026 그리드).
 * 없는 이름(AI, 커스텀)은 이름 줄을 비운다.
 */
const FIRST_NAMES: Record<string, string> = {
  VERSTAPPEN: 'Max', HADJAR: 'Isack', RUSSELL: 'George', ANTONELLI: 'Kimi',
  NORRIS: 'Lando', PIASTRI: 'Oscar', LECLERC: 'Charles', HAMILTON: 'Lewis',
  ALONSO: 'Fernando', STROLL: 'Lance', GASLY: 'Pierre', COLAPINTO: 'Franco',
  SAINZ: 'Carlos', ALBON: 'Alexander', LAWSON: 'Liam', LINDBLAD: 'Arvid',
  HULKENBERG: 'Nico', BORTOLETO: 'Gabriel', OCON: 'Esteban', BEARMAN: 'Oliver',
  PEREZ: 'Sergio', BOTTAS: 'Valtteri', TSUNODA: 'Yuki', DOOHAN: 'Jack',
};

export const KNOWN_SURNAMES: readonly string[] = Object.keys(FIRST_NAMES);

/** 참가자 이름이 "Carlos Sainz"처럼 이름을 포함하면 그것을, 아니면 표에서 찾는다 */
export function firstName(participantName: string, surnameUpper: string): string {
  const parts = participantName.trim().split(/\s+/);
  if (parts.length > 1) return parts.slice(0, -1).join(' ');
  return FIRST_NAMES[surnameUpper] ?? '';
}
