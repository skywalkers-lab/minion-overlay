/**
 * 퀄리파잉 이벤트 그래픽: 최고 섹터 플래그, 랩 결과 카드.
 *
 * 중계 관찰(graphics_analysis.md 3-3, 3-4)을 규칙으로 옮겼다.
 * - 최고 섹터: 누가 세션 최고 섹터(보라)를 내면 'SECTOR N'이 뜨고, 2초 뒤 기록·이름으로 펼쳐져 6초 유지.
 *   새 최고가 나오면 바로 바꾼다. 처음 붙을 때(중간 합류) 이미 있던 기록으로는 띄우지 않는다.
 * - 결과 카드: 유효한 플라잉 랩을 마쳐 개인 최고를 낸 차 중 "볼 만한" 차만.
 *   강조 차, 1위, 탈락 경계(컷 -1 ~ +2) 순위. 랩 타이머가 완료 기록을 보여 준 뒤(4초) 6초 동안.
 *   카드가 떠 있는 동안 하단 랩 타이머는 숨긴다(같은 자리).
 * 시간은 모두 sessionTime 기준.
 */
import type { RaceState } from '../state/raceState.ts';
import { bestLap, bestSectors } from '../state/lapTiming.ts';
import { teamInfo } from '../shared/teams.ts';
import { firstName } from '../shared/drivers.ts';
import type { ResultCardVM, SectorFlagVM } from '../viewmodel/types.ts';
import { displaySurname, formatDelta, formatLapTime, tyreLabel, tyreLetter } from './format.ts';
import { isTimedSession, LAP_TIMER, lapTimerHoldMs } from './lapTimer.ts';
import { bestLapRanking, eliminationCutoff, ordinal, qualiStage } from './quali.ts';

export const QUALI_GRAPHICS = {
  sectorExpandAfterMs: 1200, // 카타르 04b(enter 1293.1 → expand 1294.3)·AE 데모 모두 약 1.1~1.2초
  sectorHoldMs: 6000,
  /** 플래그 사이 쉬는 시간: 떠 있는 동안 나온 새 최고는 기다렸다가 (FP1 게임 녹화: 바로 바뀌어 깜빡임) */
  sectorGapMs: 1500,
  /** 기다린 최고가 이보다 오래되면 버린다 */
  sectorStaleMs: 8000,
  /** 기본값. 실제로는 lapTimerHoldMs(세션)를 쓴다 */
  cardDelayMs: LAP_TIMER.finishHoldMs,
  cardHoldMs: 6000,
} as const;

interface SectorEvent { carIndex: number; lapNum: number; sector: 1 | 2 | 3; ms: number; at: number }
interface CardEvent { carIndex: number; lapNum: number; lapMs: number; at: number }

export class QualiGraphicsDirector {
  private sessionUID: bigint | null = null;
  private primed = false;
  private seenUntil = -Infinity;
  private best: [number, number, number] = [Infinity, Infinity, Infinity];
  private flag: SectorEvent | null = null;
  private flagPending: SectorEvent | null = null;
  private flagFreeAt = -Infinity;
  private cards: CardEvent[] = [];
  private focusOnly = false;
  private card: CardEvent | null = null;

  build(state: RaceState, highlight: number | null, focusOnly = false): { sectorFlag: SectorFlagVM | null; resultCard: ResultCardVM | null } {
    this.focusOnly = focusOnly;
    if (state.sessionUID !== this.sessionUID) this.reset(state.sessionUID);
    if (!isTimedSession(state.session?.sessionType)) {
      this.reset(state.sessionUID);
      return { sectorFlag: null, resultCard: null };
    }
    const now = state.sessionTime;
    this.scan(state, highlight, now);
    return { sectorFlag: this.flagVM(state, now), resultCard: this.cardVM(state, now) };
  }

  private reset(uid: bigint | null): void {
    this.sessionUID = uid;
    this.primed = false;
    this.seenUntil = -Infinity;
    this.best = [Infinity, Infinity, Infinity];
    this.flag = null;
    this.flagPending = null;
    this.flagFreeAt = -Infinity;
    this.cards = [];
    this.card = null;
  }

  /** 지난번 이후 새로 생긴 섹터 통과·랩 완료를 시간순으로 본다 */
  private scan(state: RaceState, highlight: number | null, now: number): void {
    // 완료 랩 기록(Session History)의 섹터 최고는 늘 반영 (새 최고 판정의 바닥)
    for (const car of state.cars) {
      const b = bestSectors(car.timing);
      for (let i = 0; i < 3; i++) if (!this.primed) this.best[i] = Math.min(this.best[i]!, b[i]!);
    }
    const events: (SectorEvent & { kind: 'sector' } | CardEvent & { kind: 'finish'; valid: boolean; flying: boolean; s3: number })[] = [];
    for (const car of state.cars) {
      const t = car.timing;
      const liveInvalid = (car.lap?.currentLapInvalid ?? 0) !== 0;
      for (const sp of t.splits) {
        if (sp.sessionTime > this.seenUntil && !liveInvalid) {
          events.push({ kind: 'sector', carIndex: car.index, lapNum: t.currentLapNum, sector: sp.sector, ms: sp.sectorMs, at: sp.sessionTime });
        }
      }
      const f = t.lastFinished;
      if (f && f.sessionTime > this.seenUntil) {
        events.push({ kind: 'finish', carIndex: car.index, lapNum: f.lapNum, lapMs: f.lapMs, at: f.sessionTime, valid: f.valid, flying: f.flying, s3: f.s3 });
      }
    }
    events.sort((a, b) => a.at - b.at);
    if (!this.primed) {
      // 처음 붙을 때는 이미 지나간 일로 그래픽을 띄우지 않는다
      for (const e of events) if (e.kind === 'sector') this.best[e.sector - 1] = Math.min(this.best[e.sector - 1]!, e.ms);
      this.primed = true;
      this.seenUntil = now;
      return;
    }
    for (const e of events) {
      if (e.kind === 'sector') this.offerSector(e);
      else if (e.valid && e.flying) {
        if (e.s3 > 0) this.offerSector({ carIndex: e.carIndex, lapNum: e.lapNum, sector: 3, ms: e.s3, at: e.at });
        if (this.worthCard(state, e.carIndex, highlight)) this.cards.push(e);
      }
    }
    this.seenUntil = Math.max(this.seenUntil, now);

    // 카드 차례: 랩 타이머가 완료 기록을 보여 준 뒤 (유지 시간은 랩 타이머 설정을 따른다)
    const delay = lapTimerHoldMs(state.session?.sessionType);
    if (this.card && (now - this.card.at) * 1000 >= delay + QUALI_GRAPHICS.cardHoldMs) this.card = null;
    if (!this.card) {
      // 너무 늦은 카드는 버린다 (다른 카드 때문에 밀린 경우)
      this.cards = this.cards.filter((c) => (now - c.at) * 1000 < delay + 3000);
      const next = this.cards.find((c) => (now - c.at) * 1000 >= delay);
      if (next) {
        this.cards = this.cards.filter((c) => c !== next);
        // 보여 주기 시작하는 시점을 기준으로 hold를 센다
        this.card = { ...next, at: now - delay / 1000 };
      }
    }
    if (this.flag && (now - this.flag.at) * 1000 >= QUALI_GRAPHICS.sectorHoldMs) { this.flag = null; this.flagFreeAt = now + QUALI_GRAPHICS.sectorGapMs / 1000; }
    const p = this.flagPending;
    if (!this.flag && p && now >= this.flagFreeAt) {
      this.flagPending = null;
      // 그 사이 더 빠른 기록이 나왔으면(best가 바뀌었으면) 옛 기록은 버린다
      if ((now - p.at) * 1000 < QUALI_GRAPHICS.sectorStaleMs && p.ms <= this.best[p.sector - 1]!) this.flag = { ...p, at: now };
    }
  }

  private offerSector(e: SectorEvent): void {
    const i = e.sector - 1;
    if (e.ms > 0 && e.ms < this.best[i]!) {
      this.best[i] = e.ms;
      // 떠 있는 플래그를 끊지 않고 다음 차례로 (같은 섹터의 더 빠른 기록이면 기다리던 것을 바꾼다)
      if (this.flag || this.seenUntil < this.flagFreeAt) this.flagPending = e;
      else this.flag = e;
    }
  }

  /** 볼 만한 랩인지: 강조 차, 또는 이 랩이 나올 순위가 1위·탈락 경계 근처 */
  private worthCard(state: RaceState, carIndex: number, highlight: number | null): boolean {
    if (carIndex === highlight) return true;
    const pos = this.positionOf(state, carIndex);
    if (pos === null) return false;
    if (pos === 1) return true;
    // 비추는 차 위주: 그 밖의 차는 1위가 될 때만 (탈락선 근처 카드는 띄우지 않는다)
    if (this.focusOnly && highlight !== null) return false;
    const stage = qualiStage(state.session?.sessionType);
    if (stage === 3) return pos <= 3;
    const cutoff = eliminationCutoff(stage, state.cars.filter((c) => c.participant && c.lap && c.lap.carPosition > 0).length);
    return cutoff !== null && pos >= cutoff - 1 && pos <= cutoff + 2;
  }

  private positionOf(state: RaceState, carIndex: number): number | null {
    const p = state.cars[carIndex]?.lap?.carPosition ?? 0;
    return p > 0 ? p : null;
  }

  private flagVM(state: RaceState, now: number): SectorFlagVM | null {
    const f = this.flag;
    if (!f) return null;
    const car = state.cars[f.carIndex];
    if (!car?.participant) return null;
    return {
      id: `${f.carIndex}:${f.lapNum}:${f.sector}`,
      sector: f.sector,
      time: formatLapTime(f.ms, 3),
      name: displaySurname(car.participant.name),
      teamColor: teamInfo(car.participant.teamId).color,
      raceNumber: car.participant.raceNumber,
      expanded: (now - f.at) * 1000 >= QUALI_GRAPHICS.sectorExpandAfterMs,
    };
  }

  private cardVM(state: RaceState, now: number): ResultCardVM | null {
    const c = this.card;
    if (!c) return null;
    const car = state.cars[c.carIndex];
    if (!car?.participant || !car.lap) return null;
    // 이 랩이 개인 최고가 아니면(기록 경신 실패) 카드는 의미가 없다
    const pb = bestLap(car.timing);
    if (!pb || pb.lapNum !== c.lapNum) { this.card = null; return null; }
    const ranking = bestLapRanking(state);
    const idx = ranking.findIndex((r) => r.carIndex === c.carIndex);
    if (idx < 0) return null;
    const position = idx + 1;
    const stage = qualiStage(state.session?.sessionType);
    const listed = state.cars.filter((x) => x.participant && x.lap && x.lap.carPosition > 0).length;
    const cutoff = eliminationCutoff(stage, listed);
    const eliminated = cutoff !== null && position > cutoff;
    const nameOf = (i: number) => displaySurname(state.cars[i]?.participant?.name ?? '');

    let gap: ResultCardVM['gap'] = null;
    let note: string;
    const target = eliminated ? ranking[cutoff! - 1] : position === 1 ? ranking[1] : ranking[0];
    const targetPos = eliminated ? cutoff! : position === 1 ? 2 : 1;
    if (target) {
      const d = c.lapMs - target.lap.lapMs;
      gap = { text: `${formatDelta(d)}s`, faster: d < 0 };
      note = `GAP TO ${ordinal(targetPos)} · ${nameOf(target.carIndex)}`;
    } else {
      note = 'PROVISIONAL P1';
    }
    const team = teamInfo(car.participant.teamId);
    const last = displaySurname(car.participant.name);
    const letter = car.status ? tyreLetter(car.status.visualTyreCompound) : '?';
    void now;
    return {
      id: `${c.carIndex}:${c.lapNum}`,
      position,
      eliminated,
      firstName: firstName(car.participant.name, last),
      lastName: last,
      teamName: (team.cardName ?? team.name).toUpperCase(),
      teamKey: team.key,
      teamColor: team.color,
      gap,
      note,
      tyre: letter === '?' ? null : { letter, label: tyreLabel(letter) },
    };
  }
}
