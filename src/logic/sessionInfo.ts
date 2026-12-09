/**
 * 세션 정보 띠 (VymaxCore Session Info): 국기 | FORMULA 1 · 대회 이름 · 연도 | 세션 이름 · 도시, 나라.
 * - 세션이 바뀌고 참가자 정보가 들어온 뒤 autoDelayMs에 한 번 자동으로 holdMs 동안.
 * - 운영자가 띄우거나 내릴 수 있다 (디버그 화면, Ctrl+Alt+I).
 */
import type { RaceState } from '../state/raceState.ts';
import type { SessionInfoVM } from '../viewmodel/types.ts';
import { trackInfo } from '../shared/tracks.ts';

export const SESSION_INFO = {
  autoDelayMs: 3000,
  holdMs: 9000,
  /** 2026 시즌 팩 */
  season: 2026,
} as const;

export function sessionName(t: number | undefined): string | null {
  if (t === undefined || t === 0) return null;
  if (t >= 1 && t <= 3) return `PRACTICE ${t}`;
  if (t === 4) return 'PRACTICE';
  if (t >= 5 && t <= 9) return 'QUALIFYING';
  if (t >= 10 && t <= 14) return 'SPRINT SHOOTOUT';
  if (t >= 15 && t <= 17) return 'RACE';
  if (t === 18) return 'TIME TRIAL';
  return null;
}

export class SessionInfoDirector {
  private uid: bigint | null = null;
  private firstSeen: number | null = null;
  private autoDone = false;
  private since: number | null = null;
  private manual: boolean | null = null;
  private seq = 0;

  trigger(on: boolean): void { this.manual = on; }

  build(state: RaceState): SessionInfoVM | null {
    if (state.sessionUID !== this.uid) { this.uid = state.sessionUID; this.firstSeen = null; this.autoDone = false; this.since = null; }
    const s = state.session;
    const info = trackInfo(s?.trackId);
    const name = sessionName(s?.sessionType);
    const now = state.sessionTime;
    if (this.manual === false) { this.manual = null; this.since = null; }
    if (!s || !info || !name) { this.manual = null; return null; }
    if (this.firstSeen === null && state.numActiveCars > 0) this.firstSeen = now;
    if (this.manual === true) { this.manual = null; this.since = now; this.seq++; this.autoDone = true; }
    if (!this.autoDone && this.firstSeen !== null && (now - this.firstSeen) * 1000 >= SESSION_INFO.autoDelayMs) {
      this.autoDone = true; this.since = now; this.seq++;
    }
    if (this.since === null) return null;
    if ((now - this.since) * 1000 >= SESSION_INFO.holdMs || now < this.since) { this.since = null; return null; }
    return {
      id: `si:${this.seq}`, flag: info.flag, colors: info.colors,
      series: 'FORMULA 1', event: info.event, year: String(SESSION_INFO.season),
      session: name, place: `${info.city}, ${info.country}`,
    };
  }
}
