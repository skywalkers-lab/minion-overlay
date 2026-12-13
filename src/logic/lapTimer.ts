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
import { bestLapRanking, eliminationCutoff, qualiStage } from './quali.ts';
import { bestLap, bestSectors, DriverStatus, type LapRecord } from '../state/lapTiming.ts';
import { teamInfo } from '../shared/teams.ts';
import type { LapTimerSectorVM, LapTimerSlotVM, LapTimersVM, SectorStatus } from '../viewmodel/types.ts';
import { displaySurname, formatDelta, formatLapTime, tyreLetter } from './format.ts';

export const LAP_TIMER = {
  maxSlots: 3,
  /** 연습은 한두 명만 (브라질 FP2·FP3 실측, 2026-12-12 FP1 게임 녹화 비교) */
  practiceMaxSlots: 3, // 사용자 2026-12-12: 한 번에 3개까지
  appearAfterMs: 2000,
  splitHoldMs: 4000,
  /** 퀄리 섹터 표시 유지 (카타르 퀄리 NORRIS S2 1314초: 약 5.0초) */
  qualiSplitHoldMs: 5000,
  finishHoldMs: 4000,
  /** 칸이 꽉 찼을 때 방금 플라잉 랩을 시작한 차가 이만큼 떠 있던 칸을 밀어낸다 (사용자 요청 2026-12-12) */
  replaceAfterMs: 20000,
  /** '방금 시작'으로 보는 플라잉 랩 경과 시간 */
  freshLapMs: 8000,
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
  /** 칸에 들어온 시각 */
  since: number;
  /** 같은 차가 바로 앞 랩에도 칸에 있었던 횟수 (연속 랩). 1 이상이면 새 차에게 칸을 내줄 수 있다 */
  streak: number;
  /** Q1·Q2: 랩을 시작할 때 탈락권(또는 기록 없음)이었으면 기준을 1위 대신 탈락 경계(마지막 진출 순위) 기록으로 */
  chaseCut: boolean;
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

/** Q1·Q2 탈락 경계: 진출 마지막 순위(cutoff)와 최고 랩 순위. 경계 순위까지 기록이 다 차지 않았으면 null */
function cutContext(state: RaceState): { cutoff: number; ranking: ReturnType<typeof bestLapRanking> } | null {
  const stage = qualiStage(state.session?.sessionType);
  if (stage !== 1 && stage !== 2) return null;
  const listed = state.cars.filter((c) => c.participant && c.lap && c.lap.carPosition > 0).length;
  const cutoff = eliminationCutoff(stage, listed);
  if (cutoff === null) return null;
  const ranking = bestLapRanking(state);
  return ranking.length >= cutoff ? { cutoff, ranking } : null;
}

/** 탈락권 차의 목표: 자기를 뺀 순위에서 경계 순위(예: 22대 Q1이면 16위)의 최고 랩 (사용자 2026-12-13) */
function cutReference(cut: { cutoff: number; ranking: ReturnType<typeof bestLapRanking> }, self: number): Reference | null {
  const t = cut.ranking.filter((r) => r.carIndex !== self)[cut.cutoff - 1];
  return t ? { carIndex: t.carIndex, lap: t.lap } : null;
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

/**
 * 이번 랩에서 실제로 끝낸 구간의 기록만 (지금 달리는 구간보다 앞이고, 이번 랩 시작 뒤에 찍힌 것).
 * 앞 랩(아웃 랩) 기록이 남아 플라잉 랩 처음부터 색이 칠해지던 문제 방지.
 */
function currentSplit(car: CarState, sector: number, now: number) {
  const lap = car.lap;
  if (!lap || sector > lap.sector) return undefined;
  const lapStart = now - lap.currentLapTimeInMS / 1000 - 0.5;
  return car.timing.splits.find((p) => p.sector === sector && p.sessionTime >= lapStart);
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
  /** 플라잉 랩(유효)으로 낸 섹터별 세션 최고. 게임의 최고 섹터는 아웃 랩 섹터도 셀 수 있어 보라 '첫 기록' 판정은 이걸로 한다 */
  private flyBest: [number, number, number] = [Infinity, Infinity, Infinity];
  private flySeen = new Map<number, number>();
  /** 칸에서 빠진 차: 빠진 시각, 연속 횟수 */
  private ended = new Map<number, { at: number; streak: number }>();

  build(state: RaceState, highlightCarIndex: number | null, focusOnly: number | null = null): LapTimersVM {
    if (state.sessionUID !== this.sessionUID) {
      this.slots = [];
      this.sessionUID = state.sessionUID;
      this.flyBest = [Infinity, Infinity, Infinity]; this.flySeen.clear(); this.ended.clear();
    }
    if (!isTimedSession(state.session?.sessionType)) {
      this.slots = [];
      return { columns: 0, slots: [], layout: 'quali' };
    }
    const practice = isPracticeSession(state.session?.sessionType);
    const now = state.sessionTime;
    for (const car of state.cars) {
      const f = car.timing?.lastFinished;
      if (!f || this.flySeen.get(car.index) === f.sessionTime) continue;
      this.flySeen.set(car.index, f.sessionTime);
      if (!f.flying || !f.valid) continue;
      [f.s1, f.s2, f.s3].forEach((ms, i) => { if (ms > 0) this.flyBest[i] = Math.min(this.flyBest[i]!, ms); });
    }
    this.expire(state, now);
    this.admit(state, highlightCarIndex, practice, focusOnly, now);

    const ref = sessionReference(state);
    const overall = sessionBestSectors(state);
    const cut = cutContext(state);
    const slots = this.slots.map((s) => this.slotVM(state, s, s.chaseCut && cut ? cutReference(cut, s.carIndex) ?? ref : ref, overall, now, practice)).filter((s): s is LapTimerSlotVM => s !== null);
    const columns = slots.reduce((m, s) => Math.max(m, s.column + 1), 0);
    return { columns, slots, layout: practice ? 'practice' : 'quali' };
  }

  private expire(state: RaceState, now: number): void {
    const before = this.slots;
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
    for (const s of before) if (!this.slots.includes(s)) this.ended.set(s.carIndex, { at: now, streak: s.streak });
  }

  private newSlot(carIndex: number, lapNum: number, column: number, now: number, state?: RaceState): Slot {
    const cut = state ? cutContext(state) : null;
    const chaseCut = cut !== null && !cut.ranking.slice(0, cut.cutoff).some((r) => r.carIndex === carIndex);
    const e = this.ended.get(carIndex);
    // 앞 랩 칸이 빠진 지 얼마 안 됐으면 연속 랩 (아웃 랩을 끼면 2분 가까이 비므로 60초 안만)
    const streak = e && now - e.at < 60 ? e.streak + 1 : 0;
    return { carIndex, lapNum, column, finishedAt: null, since: now, streak, chaseCut };
  }

  /**
   * 새 플라잉 랩 차를 칸에 넣는다 (사용자 요청 2026-12-12: 아웃 랩을 마치고 플라잉 랩을 막 시작한 차를 보여 주고,
   * 플레이어·비추는 차가 칸을 계속 차지하지 않게).
   * - 후보는 플라잉 랩을 막 시작한 차부터 (강조 차가 있으면 맨 앞)
   * - 빈 칸이 없으면 연속 랩으로 계속 떠 있는 칸(replaceAfterMs 넘게, 가장 오래된 것) 순으로 내준다.
   *   달리는 첫 랩은 끊지 않는다. 후보가 방금 시작한 차일 때만
   * - 비추는 차(focus)는 다른 후보와 같은 규칙. 같은 차의 연속 랩은 다른 새 차가 있으면 뒤로 밀린다
   */
  private admit(state: RaceState, highlight: number | null, practice = false, focus: number | null = null, now = state.sessionTime): void {
    void focus;
    const max = practice ? LAP_TIMER.practiceMaxSlots : LAP_TIMER.maxSlots;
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
      return a.lap.currentLapTimeInMS - b.lap.currentLapTimeInMS || (a.lap.carPosition || 99) - (b.lap.carPosition || 99);
    });
    let added = false;
    for (const c of candidates) {
      if (this.slots.length >= max) {
        const fresh = c.lap.currentLapTimeInMS < LAP_TIMER.freshLapMs || c.index === highlight;
        if (!fresh) break;
        // 끝난 칸은 기록을 finishHoldMs 동안 다 보여 주고 스스로 빠진다 (그사이 후보는 기다림)
        let drop = -1;
        {
          let oldest = -1;
          this.slots.forEach((s, i) => {
            if (s.carIndex === highlight || s.finishedAt !== null || s.streak < 1 || (now - s.since) * 1000 < LAP_TIMER.replaceAfterMs) return;
            if (oldest < 0 || s.since < this.slots[oldest]!.since) oldest = i;
          });
          drop = oldest;
        }
        if (drop < 0) break;
        const col = this.slots[drop]!.column;
        this.slots.splice(drop, 1);
        // 연습은 칸 자리가 그대로라 빠진 칸에 넣는다. 퀄리는 아래에서 다시 채운다
        this.slots.push(this.newSlot(c.index, c.lap.currentLapNum, practice ? col : -1, now, state));
        added = true;
        continue;
      }
      let col = -1;
      if (practice) { const used = new Set(this.slots.map((x) => x.column)); col = 0; while (used.has(col)) col++; }
      this.slots.push(this.newSlot(c.index, c.lap.currentLapNum, col, now, state));
      added = true;
    }
    // 퀄리: 새 슬롯이 들어올 때 기존 슬롯을 앞 칸부터 다시 채운다 (카타르 slot3_reflow)
    if (added && !practice) this.slots.forEach((s, i) => (s.column = i));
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
    const lastSplit = currentSplit(car, 2, now) ?? currentSplit(car, 1, now) ?? null;
    const inSplit = lastSplit !== null && (now - lastSplit.sessionTime) * 1000 < (practice ? LAP_TIMER.splitHoldMs : LAP_TIMER.qualiSplitHoldMs);
    const invalid = lap.currentLapInvalid !== 0;
    const sectors: LapTimerSectorVM[] = [0, 1, 2].map((i) => {
      const split = currentSplit(car, i + 1, now);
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
      // 보라 섹터 (사용자 요청 2026-12-12, 연습·퀄리 공통): 그 섹터의 첫 기록이면 그 섹터까지의 시간을 보라색으로,
      // 이미 기록이 있었으면 이전 세션 최고보다 얼마나 줄었는지(-0.123)를 보라색으로
      if (tone === 'overall') {
        let prev = this.flyBest[lastSplit.sector - 1]!;
        for (const o of state.cars) {
          if (o.index === s.carIndex || o.lap?.driverStatus !== DriverStatus.FlyingLap) continue;
          for (const sp of o.timing.splits) if (sp.sector === lastSplit.sector && sp.sessionTime < lastSplit.sessionTime) prev = Math.min(prev, sp.sectorMs);
        }
        const gain = Number.isFinite(prev) ? lastSplit.sectorMs - prev : null;
        return {
          ...base,
          phase: 'split',
          time: gain === null ? formatLapTime(lastSplit.cumulativeMs, 3) : formatDelta(gain),
          delta: { text: gain === null ? formatLapTime(lastSplit.cumulativeMs, 3) : formatDelta(gain), faster: true, tone: 'overall' },
          bigDelta: true,
          reference: ref && refVM && (ref ? (lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2) : 0) > 0 ? { time: formatLapTime(lastSplit.sector === 1 ? ref.lap.s1 : ref.lap.s1 + ref.lap.s2, 3), name: refVM.name } : null,
          position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
          invalid,
          sectors,
        };
      }
      const bigDelta = practice ? secDelta !== null : cumDelta !== null && !invalid;
      const delta = practice ? (bigDelta ? secDelta : cumDelta) : cumDelta;
      return {
        ...base,
        phase: 'split',
        time: bigDelta ? formatDelta(delta!) : formatLapTime(lastSplit.cumulativeMs, 3),
        delta: delta === null ? null : { text: formatDelta(delta), faster: delta < 0, ...(practice && bigDelta && tone !== 'none' ? { tone } : {}) },
        bigDelta,
        reference: ref && refVM && refCum > 0 ? { time: formatLapTime(refCum, 3), name: refVM.name } : null,
        position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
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
      reference: ref && refVM && (practice || lastSplit !== null) ? { time: formatLapTime(sectorIdx === 0 ? ref.lap.s1 : sectorIdx === 1 ? ref.lap.s1 + ref.lap.s2 : ref.lap.lapMs, 3), name: refVM.name } : null,
      position: car.lap.carPosition || null, // 실시간 순위 (사용자 2026-12-12: 퀄리도 항상)
      invalid,
      sectors,
    };
  }
}

/**
 * 헤일로 아래 호 오른쪽 SECTOR 1·2·3 색 (사용자 2026-12-12: 랩 타이머와 같은 규칙).
 * 이번 랩에서 끝낸 구간은 보라(세션 최고)·초록(개인 최고)·노랑(느림). 랩을 막 끝냈으면(showFinishedMs 동안,
 * 아직 이번 랩 구간을 하나도 안 끝냄) 끝난 랩의 세 구간을 그대로 보여 준다. 무효 랩은 색 없음.
 */
export function liveSectorStatuses(state: RaceState, carIndex: number, showFinishedMs = 5000): SectorStatus[] {
  const car = state.cars[carIndex];
  if (!car?.lap) return ['none', 'none', 'none'];
  const t = car.timing; const overall = sessionBestSectors(state); const personal = bestSectors(t);
  const f = t.lastFinished;
  if (f && t.splits.length === 0 && (state.sessionTime - f.sessionTime) * 1000 < showFinishedMs) {
    return [f.s1, f.s2, f.s3].map((ms, i) => (f.valid ? sectorStatus(ms, overall[i]!, personal[i]!) : 'none'));
  }
  const invalid = car.lap.currentLapInvalid !== 0;
  return [0, 1, 2].map((i) => {
    const split = currentSplit(car, i + 1, state.sessionTime);
    return split && !invalid ? sectorStatus(split.sectorMs, bestSectorAt(state, overall, split.sector, split.sessionTime, carIndex), personal[i]!) : 'none';
  });
}
