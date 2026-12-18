/**
 * LIVE DRIVERS' CHAMPIONSHIP (리그 순위 가져오기 + 지금 레이스 순위로 실시간 점수).
 *
 * 실측: 2025 아부다비 레이스 1164s (abudhabi/ref/livechamp_drivers_T1164.png). 하단 가운데 871×175.
 * 4줄 (순위 / 팀 로고 / 성 / 이번 레이스 획득 +25 / 합계), 비추는 드라이버 줄은 흰 바탕, 가운데 사진, 오른쪽 'AS IT STANDS' + 노란 문장.
 * 게임은 시즌 점수를 주지 않으므로, 레이스 전 순위표(이름, 점수)를 사용자가 넣는다 (설정 > 그래픽 > 리그 순위, CSV 가능).
 * 이번 레이스 점수 = 지금 순위의 점수표 값 (기본 25-18-15-12-10-8-6-4-2-1). 문장: 마지막 라운드면 'WILL FINISH', 아니면 추정 문구.
 */
import type { RaceState } from '../state/raceState.ts';
import type { ChampionshipVM } from '../viewmodel/types.ts';
import { displaySurname } from './format.ts';
import { TEAMS, teamInfo } from '../shared/teams.ts';
import { ResultStatus } from '../parser/constants.ts';

export interface ChampionshipSetting {
  /** 시즌 마지막 라운드 (문장이 'WILL FINISH') */
  finalRound: boolean;
  /** '25,18,15,12,10,8,6,4,2,1' */
  points: string;
  /** 레이스 전 순위 (이름 = 중계 이름 또는 성, team = 팀 키: 컨스트럭터 합산·로고용, 없으면 지금 세션에서 찾음) */
  standings: { name: string; points: number; team?: string }[];
  /** 레이스 전 컨스트럭터 순위 (팀 키). 비면 드라이버 점수를 팀별로 합친다 */
  teams: { team: string; points: number }[];
  /** 순위표 자리 챔피언십 표 자동 표시 (championTower.ts) */
  tower: { formation: boolean; safetyCar: boolean; driversSec: number; constructorsSec: number };
}

export const DEFAULT_CHAMPIONSHIP: ChampionshipSetting = { finalRound: false, points: '25,18,15,12,10,8,6,4,2,1', standings: [], teams: [], tower: { formation: true, safetyCar: true, driversSec: 12, constructorsSec: 10 } };
export const CHAMPIONSHIP = { holdMs: 12000, rows: 4 } as const;

export function sanitizeChampionship(raw: unknown): ChampionshipSetting {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const pts = typeof o.points === 'string' && /^\s*\d{1,3}(\s*,\s*\d{1,3}){0,29}\s*$/.test(o.points) ? o.points.replace(/\s+/g, '') : DEFAULT_CHAMPIONSHIP.points;
  const standings: ChampionshipSetting['standings'] = [];
  if (Array.isArray(o.standings)) for (const r of o.standings.slice(0, 60)) {
    const e = r as Record<string, unknown>;
    const name = typeof e?.name === 'string' ? e.name.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    const p = Number(e?.points);
    const team = typeof e?.team === 'string' && e.team in TEAMS ? e.team : undefined;
    if (name && Number.isFinite(p) && p >= 0 && p <= 9999) standings.push({ name, points: Math.round(p * 10) / 10, ...(team ? { team } : {}) });
  }
  const teams: ChampionshipSetting['teams'] = [];
  if (Array.isArray(o.teams)) for (const r of o.teams.slice(0, 20)) {
    const e = r as Record<string, unknown>;
    const p = Number(e?.points);
    if (typeof e?.team === 'string' && e.team in TEAMS && Number.isFinite(p) && p >= 0 && p <= 9999 && !teams.some((t) => t.team === e.team)) teams.push({ team: e.team, points: Math.round(p * 10) / 10 });
  }
  const tw = (typeof o.tower === 'object' && o.tower !== null ? o.tower : {}) as Record<string, unknown>;
  const sec = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Math.min(60, Math.max(3, Number(v))) : d);
  const dt = DEFAULT_CHAMPIONSHIP.tower;
  return {
    finalRound: o.finalRound === true, points: pts, standings, teams,
    tower: { formation: typeof tw.formation === 'boolean' ? tw.formation : dt.formation, safetyCar: typeof tw.safetyCar === 'boolean' ? tw.safetyCar : dt.safetyCar, driversSec: sec(tw.driversSec, dt.driversSec), constructorsSec: sec(tw.constructorsSec, dt.constructorsSec) },
  };
}

/** CSV 'name,points' (머리글·따옴표·세미콜론 허용) */
export function parseStandingsCsv(text: string): { standings: ChampionshipSetting['standings']; errors: string[] } {
  const errors: string[] = [];
  const out: { name: string; points: number }[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  lines.forEach((l, i) => {
    const c = l.split(/[;,\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
    // 숫자 칸이 여럿이면(순위, 점수) 마지막 것이 점수
    const nums = c.map((s, k) => (/^\d+(\.\d+)?$/.test(s) ? k : -1)).filter((k) => k >= 0);
    const num = nums.length ? nums[nums.length - 1]! : -1;
    const name = c.find((s, k) => k !== num && /[A-Za-z가-힣]/.test(s) && !/^(pos|position|순위|#)$/i.test(s));
    if (num < 0 || !name) { if (i > 0) errors.push(`${i + 1}줄: 이름·점수를 못 찾음`); return; }
    out.push({ name, points: Number(c[num]) });
  });
  return { standings: sanitizeChampionship({ standings: out }).standings, errors };
}

const key = (name: string) => displaySurname(name).toUpperCase();
const ordinal = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);

function isRace(st: number | undefined): boolean { return st !== undefined && st >= 15 && st <= 17; }

/** 실시간 순위 계산 (순수 함수, 테스트용) */
export function liveStandings(state: RaceState, set: ChampionshipSetting) {
  const table = set.points.split(',').map(Number);
  const rows = new Map<string, { name: string; base: number; gain: number; carIndex: number | null; teamKey: string | null; teamColor: string | null; number: number | null; before: number }>();
  set.standings.forEach((s, i) => rows.set(key(s.name), { name: displaySurname(s.name), base: s.points, gain: 0, carIndex: null, teamKey: null, teamColor: null, number: null, before: i }));
  const before = [...rows.values()].sort((a, b) => b.base - a.base || a.before - b.before);
  before.forEach((r, i) => { r.before = i + 1; });
  for (const car of state.cars) {
    const p = car.participant, lap = car.lap;
    if (!p || !lap || lap.carPosition <= 0) continue;
    const k = key(p.name);
    let r = rows.get(k);
    if (!r) { r = { name: displaySurname(p.name), base: 0, gain: 0, carIndex: null, teamKey: null, teamColor: null, number: null, before: rows.size + 1 }; rows.set(k, r); }
    const out = lap.resultStatus !== ResultStatus.Active && lap.resultStatus !== ResultStatus.Finished;
    r.gain = out ? 0 : table[lap.carPosition - 1] ?? 0;
    r.carIndex = car.index;
    const t = teamInfo(p.teamId);
    r.teamKey = t.key; r.teamColor = t.color; r.number = p.raceNumber;
  }
  return [...rows.values()].sort((a, b) => b.base + b.gain - (a.base + a.gain) || a.before - b.before);
}

export class ChampionshipDirector {
  private until = -Infinity;
  private manual: boolean | null = null;
  private id = 0;
  private focusAt: number | null = null;

  trigger(on: boolean): void { this.manual = on; }
  endsAt(): number | null { return Number.isFinite(this.until) ? this.until : null; }

  build(state: RaceState, set: ChampionshipSetting, focus: number | null, bottomBusy: boolean): ChampionshipVM | null {
    const now = state.sessionTime;
    if (this.manual !== null) {
      const on = this.manual; this.manual = null;
      if (!on) this.until = -Infinity;
      else if (!bottomBusy && set.standings.length > 0 && isRace(state.session?.sessionType)) { this.until = now + CHAMPIONSHIP.holdMs / 1000; this.id++; this.focusAt = focus; }
    }
    if (now > this.until || now < this.until - CHAMPIONSHIP.holdMs / 1000 - 1) { this.until = -Infinity; return null; }
    const all = liveStandings(state, set);
    if (!all.length) return null;
    // 비추는 차 (없으면 1위), 그 차가 든 4줄 창 (실측: 3위 RUSSELL → 1–4)
    let fi = all.findIndex((r) => r.carIndex !== null && r.carIndex === (this.focusAt ?? focus));
    if (fi < 0) fi = 0;
    const start = Math.max(0, Math.min(fi - 2, all.length - CHAMPIONSHIP.rows));
    const me = all[fi]!;
    const rank = fi + 1;
    const verb = set.finalRound ? 'WILL FINISH' : rank < me.before ? 'MOVES UP TO' : rank > me.before ? 'DROPS TO' : 'STAYS';
    const photo = me.carIndex !== null ? state.cars[me.carIndex]?.participant?.name : null;
    return {
      id: this.id,
      rows: all.slice(start, start + CHAMPIONSHIP.rows).map((r, i) => ({
        position: start + i + 1, lastName: r.name, teamKey: r.teamKey, teamColor: r.teamColor,
        gain: r.carIndex === null ? '' : `+${r.gain}`, total: String(Math.round((r.base + r.gain) * 10) / 10), focus: start + i === fi,
      })),
      focus: { lastName: me.name, photoName: photo ? displaySurname(photo) : me.name, number: me.number, teamColor: me.teamColor ?? '#888888' },
      sentence: `${me.name} ${verb} ${ordinal(rank)} IN THE CHAMPIONSHIP`,
      // 중계 줄 나눔: 'RUSSELL / WILL FINISH / 3rd IN THE / CHAMPIONSHIP'
      lines: [me.name, verb, `${ordinal(rank)} IN THE`, 'CHAMPIONSHIP'],
      estimated: !set.finalRound,
    };
  }
}
