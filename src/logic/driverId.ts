/**
 * 드라이버 소개 하단 자막 (멕시코 GP 2026 f_00405: 피트·트랙 카메라가 한 차를 비출 때 왼쪽 아래).
 * TAG Heuer 탭 + 빨간 순위 칸 + 이름(작게) / 성(팀 색, 굵게) / 팀 이름과 로고.
 * 비추는 차(운영자 하이라이트 > 관전 모드의 spectatorCarIndex > 플레이어 차, onboard.ts focusCarIndex)가
 * 바뀔 때마다 그 차를 showMs 동안 보여 준다. 관전 중 카메라를 다른 차로 돌리면 다시 뜬다.
 * 헤일로 온보드가 켜져 있으면 헤일로가 이름을 보여 주므로 띄우지 않는다.
 */
import type { RaceState } from '../state/raceState.ts';
import { teamInfo } from '../shared/teams.ts';
import { firstName } from '../shared/drivers.ts';
import type { DriverIdVM } from '../viewmodel/types.ts';
import { displaySurname } from './format.ts';

export const DRIVER_ID = { showMs: 7000 };

export class DriverIdDirector {
  private lastHl: number | null = null;
  private car: number | null = null;
  private since = 0;
  private seq = 0;

  build(state: RaceState, focus: number | null, haloOn: boolean): DriverIdVM | null {
    const now = state.sessionTime * 1000;
    if (focus !== this.lastHl) {
      this.lastHl = focus;
      if (focus !== null) { this.car = focus; this.since = now; this.seq++; }
      else this.car = null;
    }
    if (this.car === null || haloOn) return null;
    if (now < this.since) this.since = now; // 리플레이로 시간이 되감기면 다시 센다
    if (now - this.since > DRIVER_ID.showMs) return null;
    const car = state.cars[this.car];
    if (!car?.participant || !car.lap) return null;
    const team = teamInfo(car.participant.teamId);
    const last = displaySurname(car.participant.name);
    return {
      id: `${this.car}:${this.seq}`,
      position: car.lap.carPosition,
      firstName: firstName(car.participant.name, last),
      lastName: last,
      teamName: (team.cardName ?? team.name).toUpperCase(),
      teamKey: team.key,
      teamColor: team.color,
    };
  }
}
