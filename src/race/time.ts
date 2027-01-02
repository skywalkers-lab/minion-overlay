/**
 * 시간 단위. Studio·Manual의 모든 시각은 flicks(1초 = 705,600,000) 정수다.
 *
 * 23.976·29.97·59.94 같은 분수 프레임레이트의 한 프레임도 정수로 떨어지므로(1001/30000초 = 23,543,520)
 * 프레임을 하나씩 더해 가며 쌓이는 오차가 없다. n번째 프레임의 시각은 언제나 frameToTime(n)으로 바로 구한다.
 */
export type Flicks = number;
export const FLICKS = 705_600_000;

/** 프레임레이트 = num / den */
export interface FrameRate { num: number; den: number }

export const secToFlicks = (s: number): Flicks => Math.round(s * FLICKS);
export const flicksToSec = (t: Flicks): number => t / FLICKS;
export const msToFlicks = (ms: number): Flicks => Math.round((ms * FLICKS) / 1000);
export const flicksToMs = (t: Flicks): number => (t * 1000) / FLICKS;

const COMMON: readonly FrameRate[] = [
  { num: 24000, den: 1001 }, { num: 24, den: 1 }, { num: 25, den: 1 }, { num: 30000, den: 1001 }, { num: 30, den: 1 }, { num: 48, den: 1 },
  { num: 50, den: 1 }, { num: 60000, den: 1001 }, { num: 60, den: 1 }, { num: 100, den: 1 }, { num: 120000, den: 1001 }, { num: 120, den: 1 },
];

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function rate(num: number, den = 1): FrameRate {
  const n = Math.round(num), d = Math.round(den);
  if (!(n > 0) || !(d > 0)) throw new Error(`잘못된 프레임레이트 ${num}/${den}`);
  const g = gcd(n, d);
  return { num: n / g, den: d / g };
}

export const rateToFps = (r: FrameRate): number => r.num / r.den;

/** 사람이 적은 값·측정한 값(29.97, 59.94005994)을 가까운 방송 규격 분수로. 규격에서 멀면 1/1000 단위 분수 */
export function rateFromFps(fps: number): FrameRate {
  if (!(fps > 0) || fps > 1000) throw new Error(`잘못된 프레임레이트 ${fps}`);
  for (const r of COMMON) if (Math.abs(rateToFps(r) - fps) < 0.005) return { ...r };
  if (Math.abs(fps - Math.round(fps)) < 1e-6) return rate(Math.round(fps));
  return rate(Math.round(fps * 1000), 1000);
}

/** '30000/1001', '59.94', '60' */
export function parseRate(text: string): FrameRate | null {
  const s = text.trim().replace(/\s*fps$/i, '');
  const m = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  try {
    if (m) return rate(Number(m[1]), Number(m[2]));
    const v = Number(s);
    return Number.isFinite(v) && s !== '' ? rateFromFps(v) : null;
  } catch { return null; }
}

export function formatRate(r: FrameRate): string {
  const f = rateToFps(r);
  return Number.isInteger(f) ? String(f) : f.toFixed(3).replace(/0+$/, '');
}

/** n번째 프레임의 시작 시각 */
export function frameToTime(n: number, r: FrameRate): Flicks {
  const per = (FLICKS * r.den) / r.num;
  if (Number.isInteger(per)) return n * per;
  return Number((BigInt(n) * BigInt(FLICKS) * BigInt(r.den) * 2n + BigInt(r.num)) / (2n * BigInt(r.num)));
}

/** t가 들어 있는 프레임 번호 (t = 프레임 시작이면 그 프레임) */
export function timeToFrame(t: Flicks, r: FrameRate): number {
  let n = Math.floor((t * (r.num / r.den)) / FLICKS + 1e-9);
  // 나눗셈 오차로 한 프레임 어긋나지 않게 정확한 시각과 비교해 바로잡는다
  while (frameToTime(n + 1, r) <= t) n++;
  while (n > 0 && frameToTime(n, r) > t) n--;
  return n;
}

/** 가장 가까운 프레임 경계로 */
export function snapToFrame(t: Flicks, r: FrameRate): Flicks {
  const n = timeToFrame(t, r);
  const a = frameToTime(n, r), b = frameToTime(n + 1, r);
  return t - a <= b - t ? a : b;
}

export const frameDuration = (r: FrameRate): Flicks => frameToTime(1, r);

/** 화면에 쓰는 시각: 00:18.250 / 1:02:03.000 */
export function formatTime(t: Flicks, decimals: 0 | 1 | 2 | 3 = 3): string {
  const neg = t < 0;
  const unit = 10 ** decimals;
  const total = Math.round((Math.abs(t) / FLICKS) * unit);
  const whole = Math.floor(total / unit);
  const h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
  const frac = decimals ? `.${String(total % unit).padStart(decimals, '0')}` : '';
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return `${neg ? '-' : ''}${h ? `${h}:` : ''}${mm}:${ss}${frac}`;
}

/** SMPTE처럼 프레임까지: 00:00:18:15 (드롭 프레임 아님: 실제 시각과 비교하려면 formatTime) */
export function formatTimecode(t: Flicks, r: FrameRate): string {
  const fps = Math.round(rateToFps(r));
  const n = timeToFrame(Math.max(0, t), r);
  const f = n % fps, s = Math.floor(n / fps);
  const p = (v: number, w = 2) => String(v).padStart(w, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}:${p(f, String(fps - 1).length)}`;
}

/**
 * 타임코드 읽기: '18.25' · '00:18.250' · '1:02:03.5' · '00:00:18:15'(마지막 = 프레임) · '1095f'(프레임 번호).
 * 못 읽으면 null.
 */
export function parseTime(text: string, r: FrameRate): Flicks | null {
  const s = text.trim();
  const fr = s.match(/^(\d+)\s*f$/i);
  if (fr) return frameToTime(Number(fr[1]), r);
  if (!/^\d+([:;]\d+)*([.,]\d+)?$/.test(s)) return null;
  const parts = s.replace(',', '.').split(/[:;]/);
  if (parts.length > 4) return null;
  const v = parts.map(Number);
  if (v.some((x) => !Number.isFinite(x))) return null;
  if (parts.length === 4) {
    if (s.includes('.') || s.includes(',')) return null;
    const fps = Math.round(rateToFps(r));
    if (v[3]! >= fps || v[2]! >= 60 || v[1]! >= 60) return null;
    return frameToTime((v[0]! * 3600 + v[1]! * 60 + v[2]!) * fps + v[3]!, r);
  }
  if (parts.length >= 2 && v[v.length - 1]! >= 60) return null;
  if (parts.length === 3 && v[1]! >= 60) return null;
  return secToFlicks(v.reduce((a, x) => a * 60 + x, 0));
}
