/**
 * 순위표 자리의 챔피언십 표 (DRIVERS' / CONSTRUCTORS' CHAMPIONSHIP).
 *
 * 실측: 2025 상파울루 P2 (clips 24·26, 세션 전 1098s 드라이버 → 1138s 컨스트럭터). 타워와 같은 자리, F1 머리 아래
 * 두 줄 제목 + 빨간 선, 드라이버는 한 줄씩(순위·로고·성·점수), 컨스트럭터는 팀 전체 이름을 여러 줄로.
 * 사용자 요청 (2026-12-17): 포메이션 랩과 세이프티카 때 잠깐 띄운다. 레이스 중 중계에서 이걸 띄운 장면은 없으므로 시점·시간은 우리가 정한 값.
 * 데이터: settings.championship (레이스 전 점수). 컨스트럭터 표가 비어 있으면 드라이버 점수를 지금 세션의 팀으로 묶어 합친다.
 */
import type { RaceState } from '../state/raceState.ts';
import type { ChampTowerVM } from '../viewmodel/types.ts';
import { SafetyCarStatus } from '../parser/constants.ts';
import { TEAMS, teamInfo } from '../shared/teams.ts';
import { displaySurname } from './format.ts';
import type { ChampionshipSetting } from './championship.ts';

export const CHAMP_TOWER = {
  /** 포메이션 랩이 시작되고 몇 초 뒤 */
  formationDelaySec: 8,
  /** 세이프티카(VSC 포함)가 나오고 몇 초 뒤 */
  safetyCarDelaySec: 20,
} as const;

type Kind = 'drivers' | 'constructors';

/** 중계 컨스트럭터 표의 팀 이름 (2025 상파울루 P2) */
export const CHAMP_TEAM_NAME: Record<string, string> = {
  mercedes: 'MERCEDES', ferrari: 'FERRARI', redbull: 'RED BULL RACING RED BULL FORD', mclaren: 'McLAREN MERCEDES',
  rb: 'RACING BULLS RED BULL FORD', alpine: 'ALPINE MERCEDES', haas: 'HAAS FERRARI', audi: 'AUDI',
  williams: 'ATLASSIAN WILLIAMS MERCEDES', aston: 'ASTON MARTIN ARAMCO HONDA', cadillac: 'CADILLAC FERRARI', sauber: 'KICK SAUBER FERRARI',
};

const keyOf = (n: string) => displaySurname(n).toUpperCase();

export function driverTable(state: RaceState, set: ChampionshipSetting): ChampTowerVM['rows'] {
  const team = new Map<string, string>();
  for (const c of state.cars) if (c.participant?.name && c.lap) team.set(keyOf(c.participant.name), teamInfo(c.participant.teamId).key);
  return [...set.standings].map((s, i) => ({ s, i })).sort((a, b) => b.s.points - a.s.points || a.i - b.i)
    .map(({ s }, i) => ({ position: i + 1, name: displaySurname(s.name), teamKey: team.get(keyOf(s.name)) ?? s.team ?? null, points: String(s.points) }));
}

export function constructorTable(state: RaceState, set: ChampionshipSetting): ChampTowerVM['rows'] {
  let list: { team: string; points: number }[] = set.teams;
  if (!list.length) {
    // 팀 표가 없으면 드라이버 점수를 팀별로 합친다 (팀은 표의 team 칸, 없으면 지금 세션에서 같은 이름의 차)
    const sum = new Map<string, number>();
    for (const r of driverTable(state, set)) if (r.teamKey && r.teamKey !== 'unknown') sum.set(r.teamKey, (sum.get(r.teamKey) ?? 0) + Number(r.points));
    list = [...sum].map(([team, points]) => ({ team, points }));
  }
  return [...list].sort((a, b) => b.points - a.points)
    .map((t, i) => ({ position: i + 1, name: CHAMP_TEAM_NAME[t.team] ?? (TEAMS[t.team]?.name ?? t.team).toUpperCase(), teamKey: TEAMS[t.team] ? t.team : null, points: String(Math.round(t.points * 10) / 10) }));
}

export class ChampTowerDirector {
  private queue: { kind: Kind; until: number }[] = [];
  private formationDone = false;
  private scSince: number | null = null;
  private scDone = false;
  private uid: unknown = null;
  private manual: Kind | 'off' | null = null;
  /** 지금 대기열이 자동(포메이션·세이프티카)으로 생겼는지 */
  private auto = false;

  trigger(kind: Kind | 'off'): void { this.manual = kind; }

  build(state: RaceState, set: ChampionshipSetting): ChampTowerVM | null {
    const now = state.sessionTime;
    if (state.sessionUID !== this.uid) { this.uid = state.sessionUID; this.queue = []; this.formationDone = false; this.scSince = null; this.scDone = false; }
    const hasDrivers = set.standings.length > 0;
    const hasTeams = hasDrivers || set.teams.length > 0;
    const plan = (kinds: Kind[], auto: boolean) => {
      let t = now;
      this.auto = auto;
      this.queue = kinds.filter((k) => (k === 'drivers' ? hasDrivers : hasTeams)).map((kind) => ({ kind, until: (t += (kind === 'drivers' ? set.tower.driversSec : set.tower.constructorsSec)) }));
    };
    if (this.manual) {
      const m = this.manual; this.manual = null;
      if (m === 'off') this.queue = []; else plan([m], false);
    }
    const sc = state.session?.safetyCarStatus;
    // 포메이션 랩: 세션마다 한 번
    if (sc === SafetyCarStatus.FormationLap && !this.formationDone && set.tower.formation) {
      this.scSince ??= now;
      if (now - this.scSince >= CHAMP_TOWER.formationDelaySec) { this.formationDone = true; plan(['drivers', 'constructors'], true); }
    } else if ((sc === SafetyCarStatus.Full || sc === SafetyCarStatus.Virtual) && set.tower.safetyCar) {
      // 세이프티카·VSC: 한 번 나올 때마다 한 번
      this.scSince ??= now;
      if (!this.scDone && now - this.scSince >= CHAMP_TOWER.safetyCarDelaySec) { this.scDone = true; plan(['drivers', 'constructors'], true); }
    } else if (sc === SafetyCarStatus.None || sc === undefined) { this.scSince = null; this.scDone = false; }
    // 세이프티카가 들어가거나 레이스가 시작되면(초록) 바로 거둔다
    if (this.queue.length && this.auto && sc === SafetyCarStatus.None) this.queue = [];
    while (this.queue.length && now >= this.queue[0]!.until) this.queue.shift();
    // 시계가 뒤로 가면 (플래시백) 다시 계산
    if (this.queue.length && this.queue[this.queue.length - 1]!.until - now > 120) this.queue = [];
    const cur = this.queue[0];
    if (!cur) return null;
    const rows = cur.kind === 'drivers' ? driverTable(state, set) : constructorTable(state, set);
    if (!rows.length) return null;
    return { kind: cur.kind, title: cur.kind === 'drivers' ? ["DRIVERS'", 'CHAMPIONSHIP'] : ["CONSTRUCTORS'", 'CHAMPIONSHIP'], rows };
  }

}
