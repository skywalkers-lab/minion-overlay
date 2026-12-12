/**
 * 하단 랩 타이머 (퀄리파잉·연습) 로직.
 *
 * 중계 관찰(graphics_analysis.md 1장)을 규칙으로 옮겼다.
 * - 플라잉 랩(driverStatus=1)이 시작되고 APPEAR_AFTER_MS 지난 차량이 후보 (중계도 라인 통과 2~7초 뒤에 뜸)
 * - 최대 3칸. 빈 칸이 있으면 후보를 추가: 강조 드라이버 → 현재 순위 순
 * - 새 슬롯이 들어올 때만 남은 슬롯을 0번 칸부터 다시 채운다 (빠질 때는 빈칸 유지)
 * - 섹터 통과 후 SPLIT_HOLD_MS 동안 섹터 누적 시간 + 기준 대비 차이, 이후 달리는 시간 + 기준 랩
 * - 랩 완료 후 FINISH_HOLD_MS 동안 최종 기록·순위를 보여 주고 빠진다
 * - 기준(reference)은 세션 최고 랩 (Session History 기준)
 *
 * 슬롯 목록을 기억해야 해서 클래스로 둔다. 시간은 모두 sessionTime 기준이라 재생 배속과 무관하다.
 */
import type { RaceState, CarState } from '../state/raceState.ts';
import { bestLap, bestSectors, DriverStatus, type LapRecord } from '../state/lapTiming.ts';
import { teamInfo } from '../shared/teams.ts';
import type { LapTimerSectorVM, LapTimerSlotVM, LapTimersVM, SectorStatus } from '../viewmodel/types.ts';
import { displaySurname, formatDelta, formatLapTime, tyreLetter } from './format.ts';

export const LAP_TIMER = {
  maxSlots: 3,
  /** 연습은 한두 명만 (브라질 FP2·FP3 실측, 2026-12-12 FP1 게임 녹화 비교) */
  practiceMaxSlots: 2,
  appearAfterMs: 2000,
  splitHoldMs: 4000,
  /** 퀄리 섹터 표시 유지 (카타르 퀄리 NORRIS S2 1314초: 약 5.0초) */
  qualiSplitHoldMs: 5000,
  finishHoldMs: 4000,
} as const;

/** 랩 타이머를 쓰는 세션: 연습(1~4), 퀄리(5~9), 스프린트 슛아웃(10~14), 타임 트라이얼(18) */
export function isTimedSession(sessionType: number | undefined): boolean {
  return sessionType !== undefined && ((sessionType >= 1 && sessionType <= 14) || sessionType === 18);
}

/** 연습 세션(1~4). 중계(브라질 FP2) 실측: 순위를 늘 보이고, 섹터 통과 때 차이를 크게, 카드 두 장을 붙여 놓는다 */
export function isPracticeSession(sessionType: number | undefined): boolean {
  return sessionType !== undefined && sessionType >= 1 && sessionType <= 4;
}

interface Slot {
  carIndex: number;
  lapNum: number;
  column: number;
  /** 랩 완료 시각. null이면 달리는 중 */
  finishedAt: number | null;
}

interface Reference {
  carIndex: number;
  lap: LapRecord;
}

function sessionReference(state: RaceState): Reference | null {
  let ref: Reference | null = null;
  for (const car of state.cars) {
    const b = bestLap(car.timing);
    if (b && (!ref || b.lapMs < ref.lap.lapMs)) ref = { carIndex: car.index, lap: b };
  }
  return ref;
}

function sessionBestSectors(state: RaceState): [number, number, number] {
  const out: [number, number, number] = [Infinity, Infinity, Infinity];
  for (const car of state.cars) {
    const b = bestSectors(car.timing);
    for (let i = 0; i < 3; i++) out[i] = Math.min(out[i]!, b[i]!);
  }
  return out;
}

/**
 * 섹터 통과 시점 기준 세션 최고: 완료 랩 기록 + 그 전에 다른 차가 이번 랩에서 낸 섹터 기록.
 * (달리는 중인 다른 차의 섹터도 보라색 판정에 들어간다. 뒤에 더 빠른 기록이 나와도 이미 정해진 색은 바뀌지 않는다)
 */
function bestSectorAt(state: RaceState, history: [number, number, number], sector: 1 | 2, at: number, self: number): number {
  let best = history[sector - 1]!;
  for (const car of state.cars) {
    if (car.index === self) continue;
    for (const sp of car.timing.splits) {
      if (sp.sector === sector && sp.sessionTime < at) best = Math.min(best, sp.sectorMs);
    }
  }
  return best;
}

function sectorStatus(ms: number, overall: number, personal: number): SectorStatus {
  if (ms <= 0) return 'none';
  if (ms <= overall) return 'overall';
  if (ms <= personal) return 'pb';
  return 'slower';
}

export class LapTimerDirector {
  private slots: Slot[] = [];
  private sessionUID: bigint | null = null;

  build(state: RaceState, highlightCarIndex: number | null, focusOnly: number | null = null): LapTimersVM {
    if (state.sessionUID !== this.sessionUID) {
      this.slots = [];
      this.sessionUID = state.sessionUID;
    }
    if (!isTimedSession(state.session?.sessionType)) {
      this.slots = [];
      return { columns: 0, slots: [], layout: 'quali' };
    }
    const practice = isPracticeSession(state.session?.sessionType);
    const now = state.sessionTime;
    this.expire(state, now);
    this.admit(state, highlightCarIndex ?? focusOnly, practice, focusOnly);

    const ref = sessionReference(state);
    const overall = sessionBestSectors(state);
    const slots = this.slots.map((s) => this.slotVM(state, s, ref, overall, now, practice)).filter((s): s is LapTimerSlotVM => s !== null);
    const columns = slots.reduce((m, s) => Math.max(m, s.column + 1), 0);
    return { columns, slots, layout: practice ? 'practice' : 'quali' };
  }

  private expire(state: RaceState, now: number): void {
    this.slots = this.slots.filter((s) => {
      const car = state.cars[s.carIndex];
      if (!car?.lap) return false;
      const t = car.timing;
      if (s.finishedAt === null) {
        // 이번 랩을 마쳤으면 완료 상태로
        if (t.lastFinished && t.lastFinished.lapNum === s.lapNum) {
          s.finishedAt = t.lastFinished.sessionTime;
        } else if (car.lap.currentLapNum !== s.lapNum || car.lap.driverStatus !== DriverStatus.FlyingLap) {
          return false; // 플라잉 랩 포기 (피트 진입 등)
        }
      }
      if (s.finishedAt !== null && (now - s.finishedAt) * 1000 >= LAP_TIMER.finishHoldMs) return false;
      return true;
    });
  }

  private admit(state: RaceState, highlight: number | null, practice = false, focus: number | null = null): void {
    const max = practice ? LAP_TIMER.practiceMaxSlots : LAP_TIMER.maxSlots;
    // 비추는 차 위주: 그 차가 플라잉 랩이면 칸이 차 있어도 그 차를 넣고 (끝난 칸부터 비움), 그동안 다른 차는 새로 띄우지 않는다
    const fc = focus !== null ? state.cars[focus] : undefined;
    const focusFlying = !!fc?.lap && !!fc.participant && fc.lap.driverStatus === DriverStatus.FlyingLap && fc.lap.currentLapTimeInMS >= LAP_TIMER.appearAfterMs;
    if (focusFlying && !this.slots.some((s) => s.carIndex === focus)) {
      if (this.slots.length >= max) {
        const drop = this.slots.findIndex((s) => s.finishedAt !== null);
        this.slots.splice(drop >= 0 ? drop : 0, 1);
      }
      if (!practice) this.slots.forEach((s, i) => (s.column = i));
      const used = new Set(this.slots.map((x) => x.column));
      let col = practice ? 0 : this.slots.length; if (practice) while (used.has(col)) col++;
      this.slots.push({ carIndex: focus!, lapNum: fc!.lap!.currentLapNum, column: col, finishedAt: null });
    }
    if (focusFlying) return;
    if (this.slots.length >= max) return;
    const shown = new Set(this.slots.map((s) => s.carIndex));
    const candidates = state.cars.filter(
      (c): c is CarState & { lap: NonNullable<CarState['lap']> } =>
        c.lap !== null &&
        c.participant !== null &&
        !shown.has(c.index) &&
        c.lap.driverStatus === DriverStatus.FlyingLap &&
        c.lap.currentLapTimeInMS >= LAP_TIMER.appearAfterMs,
    );
    if (candidates.length === 0) return;
    candidates.sort((a, b) => {
      if (a.index === highlight) return -1;
      if (b.index === highlight) return 1;
      return (a.lap.carPosition || 99) - (b.lap.carPosition || 99);
    });
    const room = max - this.slots.length;
    const added = candidates.slice(0, room);
    if (practice) {
      // 연습: 칸 자리는 그대로, 새 차는 빈 칸에 (빠지는 칸만 사라지고 옆 칸이 밀리지 않음)
      for (const c of added) {
        const used = new Set(this.slots.map((x) => x.column));
        let col = 0; while (used.has(col)) col++;
        this.slots.push({ carIndex: c.index, lapNum: c.lap.currentLapNum, column: col, finishedAt: null });
      }
      return;
    }
    // 퀄리: 새 슬롯이 들어올 때 기존 슬롯을 앞 칸부터 다시 채운다 (카타르 slot3_reflow)
    this.slots.forEach((s, i) => (s.column = i));
    for (const c of added) {
      this.slots.push({ carIndex: c.index, lapNum: c.lap.currentLapNum, column: this.slots.length, finishedAt: null });
    }
  }

  private slotVM(state: RaceState, s: Slot, ref: Reference | null, overall: [number, number, number], now: number, practice = false): LapTimerSlotVM | null {
    const car = state.cars[s.carIndex];
    if (!car?.lap || !car.participant) return null;
    const t = car.timing;
    const personal = bestSectors(t);
    const team = teamInfo(car.participant.teamId);
    const refVM = ref ? { name: displaySurname(state.cars[ref.carIndex]?.participant?.name ?? '') } : null;
    const tyre = car.status ? tyreLetter(car.status.visualTyreCompound) : null;
    const base = {
      id: `${s.carIndex}:${s.lapNum}`,
      carIndex: s.carIndex,
      column: s.column,
      name: displaySurname(car.participant.name),
      teamColor: team.color,
      teamKey: team.key,
      tyre: tyre === '?' ? null : tyre,
    };

    if (s.finishedAt !== null && t.lastFinished) {
      const f = t.lastFinished;
      const secs = [f.s1, f.s2, f.s3];
      const sectors: LapTimerSectorVM[] = secs.map((ms, i) => ({
        label: i === 2 ? 'SECTOR 3' : `S${i + 1}`,
        status: f.valid ? sectorStatus(ms, overall[i]!, personal[i]!) : 'none',
        active: false,
      }));
      const isRefSelf = ref?.carIndex === s.carIndex && ref.lap.lapNum === f.lapNum;
      const delta = ref && !isRefSelf && f.valid ? f.lapMs - ref.lap.lapMs : null;
      return {
        ...base,
        phase: 'finished',
        time: formatLapTime(f.lapMs, 3),
        delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0 },
        reference: null,
        position: car.lap.carPosition || null,
        invalid: !f.valid,
        sectors,
      };
    }

    const lap = car.lap;
    const sectorIdx = Math.min(2, Math.max(0, lap.sector));
    const lastSplit = t.splits[t.splits.length - 1] ?? null;
    const inSplit = lastSplit !== null && (now - lastSplit.sessionTime) * 1000 < (practice ? LAP_TIMER.splitHoldMs : LAP_TIMER.qualiSplitHoldMs);
    const invalid = lap.currentLapInvalid !== 0;
    const sectors: LapTimerSectorVM[] = [0, 1, 2].map((i) => {
      const split = t.splits.find((p) => p.sector === i + 1);
      return {
        label: inSplit && lastSplit!.sector === i + 1 ? `SECTOR ${i + 1}` : `S${i + 1}`,
        status: split && !invalid ? sectorStatus(split.sectorMs, bestSectorAt(state, overall, split.sector, split.sessionTime, s.carIndex), personal[i]!) : 'none',
        active: i === sectorIdx,
      };
    });

    if (inSplit && lastSplit) {
      const refCum = ref ? (lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2) : 0;
      const cumDelta = ref && refCum > 0 ? lastSplit.cumulativeMs - refCum : null;
      // 연습: 큰 숫자 자리에 방금 섹터와 세션 최고(보라) 섹터의 차이. 색은 섹터 판정 그대로
      // (보라 = 세션 최고, 초록 = 개인 최고, 노랑 = 개인 기록보다 느림). 초록이어도 보라와의 차이 +0.000을 보여 준다
      const purple = bestSectorAt(state, overall, lastSplit.sector, lastSplit.sessionTime, s.carIndex);
      const secDelta = Number.isFinite(purple) && purple > 0 && !invalid ? lastSplit.sectorMs - purple : null;
      const tone = sectors[lastSplit.sector - 1]!.status;
      // 퀄리: 기준(세션 1위) 기록이 있으면 큰 숫자 자리에 그 1위의 같은 섹터까지 누적과의 차이를 보여 준다.
      // 색은 빠르면 초록, 느리면 노랑이고 섹터 판정(보라 등)과는 따로 간다 (카타르 NORRIS S1 1290초: 보라 섹터에 초록 -0.079).
      // 기준이 아직 없으면 그 섹터까지의 누적 시간(흰색) (카타르 ALONSO S1 457초: 31.424)
      const bigDelta = practice ? secDelta !== null : cumDelta !== null && !invalid;
      const delta = practice ? (bigDelta ? secDelta : cumDelta) : cumDelta;
      return {
        ...base,
        phase: 'split',
        time: bigDelta ? formatDelta(delta!) : formatLapTime(lastSplit.cumulativeMs, 3),
        delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0, ...(practice && bigDelta && tone !== 'none' ? { tone } : {}) },
        bigDelta,
        reference: ref && refVM && refCum > 0 ? { time: formatLapTime(refCum, 3), name: refVM.name } : null,
        position: practice ? car.lap.carPosition || null : null,
        invalid,
        sectors,
      };
    }

    return {
      ...base,
      phase: 'running',
      time: formatLapTime(lap.currentLapTimeInMS, 1),
      delta: null,
      // 기준 열 = 지금 달리는 섹터 끝의 목표 (세션 최고 랩의 누적 구간: S1 / S1+S2 / 랩). 중계 FP2 실측.
      // 퀄리는 첫 섹터를 지난 뒤부터, 연습은 처음부터 보여 준다
      reference: ref && refVM && (practice || t.splits.length > 0) ? { time: formatLapTime(sectorIdx === 0 ? ref.lap.s1 : sectorIdx === 1 ? ref.lap.s1 + ref.lap.s2 : ref.lap.lapMs, 3), name: refVM.name } : null,
      position: practice ? car.lap.carPosition || null : null,
      invalid,
      sectors,
    };
  }
}
