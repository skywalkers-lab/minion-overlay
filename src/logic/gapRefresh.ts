/**
 * 순위표 간격 갱신 규칙 (INTERVAL / LEADER).
 *
 * 2025 아부다비 레이스 실측 (중계 1480–1540s·2200–2260s, 5fps 순위표 크롭을 줄마다 비교):
 * - 모든 줄이 한꺼번에 바뀌는 공통 틱이 없다. 줄마다 제 박자로 바뀐다.
 * - 한 차의 값은 약 3–4초마다 한 번 새로 쓰인다 (VER +2.2 → 2.3 26.8s → 2.4 29.6s → 2.3 33.0s → 2.4 36.4s,
 *   BEA +5.1 → 5.3 23.6s → 5.4 26.4s → 5.5 30.2s → 5.4 34.0s). 바뀐 값은 0.1–0.2씩 뛰고, 사이에는 그대로 멈춰 있다.
 *   → 차가 트랙의 계측 지점(미니 섹터 루프)을 지날 때 그 차 값만 새로 쓰는 방식.
 * 게임 값(deltaToCarInFront)은 매 패킷 조금씩 움직일 수 있으므로, 차마다 트랙을 일정 간격 구간으로 나누고
 * 구간 경계를 지날 때만 값을 새로 쓴다. 구간 길이 loopM 210m = 아부다비 5.28km에서 한 바퀴 약 25구간 ≈ 3.4초 (실측 중앙값).
 * 앞차가 바뀌거나(추월·피트) 모드가 바뀌거나 값 종류가 바뀌면 바로 새 값.
 */
import type { RaceState } from '../state/raceState.ts';
import type { TowerVM } from '../viewmodel/types.ts';

export const GAP_REFRESH = { loopM: 210, minLoops: 12 } as const;

interface Latch { seg: number; key: string; text: string; seconds: number }

export class GapRefresh {
  private latch = new Map<number, Latch>();
  private uid: unknown = null;
  readonly stats = { held: 0, refreshed: 0 };

  apply(state: RaceState, tower: TowerVM): void {
    if (state.sessionUID !== this.uid) { this.latch.clear(); this.uid = state.sessionUID; }
    const len = state.session?.trackLength ?? 0;
    if (tower.mode !== 'interval' && tower.mode !== 'leader') { this.latch.clear(); return; }
    if (!(len > 0)) return;
    const n = Math.max(GAP_REFRESH.minLoops, Math.round(len / GAP_REFRESH.loopM));
    const segLen = len / n;
    const seen = new Set<number>();
    tower.rows.forEach((row, i) => {
      const v = row.value;
      if (v.kind !== 'gap') { this.latch.delete(row.carIndex); return; }
      const lap = state.cars[row.carIndex]?.lap;
      if (!lap) return;
      seen.add(row.carIndex);
      const seg = lap.currentLapNum * n + Math.floor(Math.max(0, lap.lapDistance) / segLen);
      const key = `${tower.mode}:${tower.mode === 'interval' ? tower.rows[i - 1]?.carIndex ?? -1 : 'L'}`;
      const old = this.latch.get(row.carIndex);
      if (!old || old.key !== key || old.seg !== seg) {
        this.latch.set(row.carIndex, { seg, key, text: v.text, seconds: v.seconds });
        this.stats.refreshed++;
        return;
      }
      row.value = { kind: 'gap', text: old.text, seconds: old.seconds };
      this.stats.held++;
    });
    for (const ci of [...this.latch.keys()]) if (!seen.has(ci)) this.latch.delete(ci);
  }
}
