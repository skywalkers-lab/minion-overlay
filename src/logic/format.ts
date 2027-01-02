import { codeFor } from './driverTable.ts';
import { rosterName } from '../shared/drivers.ts';
import { VisualCompound } from '../parser/constants.ts';
import type { TyreLetter } from '../viewmodel/types.ts';

/** 간격 표기: +0.7 / +13.0 / +1:02.3 (중계와 같이 소수 첫째 자리) */
export function formatGap(ms: number): string {
  const tenths = Math.round(ms / 100);
  const totalSeconds = tenths / 10;
  if (totalSeconds < 60) return `+${totalSeconds.toFixed(1)}`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `+${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}

export function formatLapped(laps: number): string {
  return laps === 1 ? '+1 Lap' : `+${laps} Laps`;
}

export function tyreLetter(visual: number | undefined): TyreLetter {
  switch (visual) {
    case VisualCompound.Soft: return 'S';
    case VisualCompound.Medium: return 'M';
    case VisualCompound.Hard: return 'H';
    case VisualCompound.Inter: return 'I';
    case VisualCompound.Wet: return 'W';
    default: return '?';
  }
}

export function tyreLabel(letter: TyreLetter): string {
  return { S: 'SOFT', M: 'MEDIUM', H: 'HARD', I: 'INTER', W: 'WET', '?': '-' }[letter];
}

/** 대문자, 발음 구별 기호 제거 (Hülkenberg → HULKENBERG) */
function normalise(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

/** 참가자 이름에서 성(마지막 단어)을 뽑는다. AI 차량은 드라이버 이름이 온다 (명세 Participants 설명). */
export function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] ?? name;
}

/** 3글자 약칭 (계산 값): 성의 앞 세 글자 */
export function driverCode(name: string): string {
  const fixed = rosterName(name)?.code ?? codeFor(name);
  if (fixed) return fixed;
  const letters = normalise(surname(name)).replace(/[^A-Z]/g, '');
  return letters.slice(0, 3) || '???';
}

export function displaySurname(name: string): string {
  return rosterName(name)?.last ?? normalise(surname(name));
}

/** 랩/섹터 시간: 58.980 / 1:24.934 (decimals=3), 달리는 시간은 11.9 / 1:04.6 (decimals=1, 내림) */
export function formatLapTime(ms: number, decimals: 1 | 3 = 3): string {
  const unit = decimals === 1 ? 100 : 1;
  const v = Math.floor(Math.max(0, ms) / unit) * unit;
  const minutes = Math.floor(v / 60_000);
  const sec = (v - minutes * 60_000) / 1000;
  const s = sec.toFixed(decimals);
  return minutes > 0 ? `${minutes}:${s.padStart(decimals + 3, '0')}` : s;
}

/** 기준과의 차이: -0.580 / +0.025 */
export function formatDelta(ms: number): string {
  return `${ms < 0 ? '-' : '+'}${(Math.abs(ms) / 1000).toFixed(3)}`;
}
