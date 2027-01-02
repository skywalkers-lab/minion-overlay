/**
 * 데이터 공급자 (docs/studio/DATA_PROVIDERS.md).
 *
 * 그래픽은 데이터가 어디서 왔는지 모른다. 공급자는 모두 같은 공통 상태(CommonRaceState)를 내놓는다:
 * - LiveUdpProvider   게임 UDP + Hybrid Override
 * - ManualProvider    운영자가 직접 넣은 값. 외부 프로그램(ExternalFeed)이 보내는 값 위에 덮어쓸 수도 있다
 * - TimelineProvider  Studio 타임라인 (src/studio/core/evaluate.ts)
 * - ReplayProvider    타임라인의 지난 시점을 읽기만 한다 (src/studio/core/evaluate.ts)
 */
import type { RaceState } from '../state/raceState.ts';
import { driverCode, displaySurname } from '../logic/format.ts';
import { firstName } from '../shared/drivers.ts';
import { trackInfo } from '../shared/tracks.ts';
import { teamInfo } from '../shared/teams.ts';
import { TelemetryClock, WallClock, type TimeSource } from './clock.ts';
import { deriveState, type CircuitInfo, type CommonRaceState, type EventInfo, type ProviderKind } from './derive.ts';
import { checkValue, fieldDef, isFieldKey, isSessionFieldKey, sessionFieldDef, SESSION_FIELDS, type FieldKey, type SessionFieldKey } from './fields.ts';
import { applyEvent, endEvent, type RaceEvent } from './events.ts';
import { readLive } from './legacy.ts';
import { carKeys, type LiveOverrides } from './override.ts';
import { emptyRecord, emptyRoster, newTeam, participantsOf, type EntryId, type Participant, type RosterSnapshot, type Team } from './roster.ts';
import { completeOrder, emptyStore, moveTo, reorder, setCell, setSessionCell, writeValue, type DriverCells, type GapBasis, type RaceStore, type SessionCells } from './store.ts';
import { secToFlicks, type Flicks } from './time.ts';
import { cell, NONE, type Cell, type Scalar } from './values.ts';

export interface RaceDataProvider {
  readonly kind: ProviderKind;
  /** 이 공급자의 시간 기준 */
  readonly clock: TimeSource;
  state(): CommonRaceState;
  /** 타이머·구독을 모두 정리한다. 부른 뒤에는 쓰지 않는다 */
  dispose(): void;
}

// ───────── 실시간 ─────────

const SC_KEY = ['none', 'sc', 'vsc', 'formation'];

/** 게임 상태를 공통 상태로 읽는다. 기존 오버레이 로직은 여전히 RaceState를 직접 읽고, 편집·확인 화면이 이것을 쓴다 */
export class LiveUdpProvider implements RaceDataProvider {
  readonly kind = 'live';
  readonly clock: TimeSource;
  private readonly raw: () => RaceState;
  private readonly over: LiveOverrides;
  constructor(raw: () => RaceState, over: LiveOverrides) {
    this.raw = raw;
    this.over = over;
    this.clock = new TelemetryClock(() => this.raw().sessionTime);
  }

  state(): CommonRaceState {
    const raw = this.raw();
    const s = this.over.apply(raw);
    const keys = carKeys(raw), links = this.over.matches(raw);
    const roster = this.over.config.roster;
    const linked = new Map((roster ? participantsOf(roster) : []).map((p) => [p.entryId, p]));
    const participants: Record<EntryId, Participant> = {}, teams: Record<string, Team> = Object.fromEntries((roster?.teams ?? []).map((t) => [t.id, t]));
    const driverStates: Record<EntryId, DriverCells> = {};
    const rows: { e: EntryId; pos: number }[] = [];
    for (const c of s.cars) {
      const k = keys[c.index], p = raw.cars[c.index]!.participant;
      if (!k || !p || !c.lap || c.lap.carPosition <= 0) continue;
      const link = links[c.index] ? linked.get(links[c.index]!) : undefined;
      const e = link?.entryId ?? `car:${k}`;
      if (link) participants[e] = link;
      else {
        const t = teamInfo(p.teamId), tid = `game:${p.teamId}`;
        teams[tid] ??= newTeam({ id: tid, name: t.name, longName: t.cardName ?? '', color: t.color, logo: `team:${t.key}` });
        participants[e] = { entryId: e, driverId: e, teamId: tid, number: p.raceNumber, firstName: firstName(p.name, displaySurname(p.name)), lastName: displaySurname(p.name), fullName: p.name, code: driverCode(p.name), nationality: '', photo: null, helmet: null, signature: null, record: emptyRecord() };
      }
      const over = this.over.config.cells[k] ?? {};
      const live: Record<string, Cell> = { ...readLive(raw, c.index) };
      for (const [f, v] of Object.entries(over)) live[f] = cell(v, 'manual');
      // 덮어쓴 순위 때문에 밀린 자리는 실제로 화면에 나가는 순위를 보여 준다
      if (over.position === undefined && c.lap.carPosition !== raw.cars[c.index]!.lap!.carPosition) live.position = cell(c.lap.carPosition, 'calculated');
      driverStates[e] = live as DriverCells;
      rows.push({ e, pos: c.lap.carPosition });
    }
    rows.sort((a, b) => a.pos - b.pos);
    const ss = s.session;
    const L = (v: Scalar | null | undefined): Cell => cell(v ?? null, 'live');
    const scKey = s.safetyCarPhase === 'returning' ? `${SC_KEY[ss?.safetyCarStatus ?? 0]}Ending` : SC_KEY[ss?.safetyCarStatus ?? 0];
    const session: Partial<Record<SessionFieldKey, Cell>> = ss ? {
      sessionType: L(ss.sessionType), currentLap: L(s.cars.find((c) => c.lap?.carPosition === 1)?.lap?.currentLapNum), totalLaps: L(ss.totalLaps || null), timeLeft: L(ss.sessionTimeLeft),
      raceTime: L(s.sessionTime), flag: L(s.redFlag.active ? 'red' : 'none'), safetyCar: L(scKey), trackTemp: L(ss.trackTemperature), airTemp: L(ss.airTemperature),
    } : {};
    for (const [f, v] of Object.entries(this.over.config.session)) session[f as SessionFieldKey] = cell(v, 'manual');
    const t = ss ? trackInfo(ss.trackId) : null;
    const circuit: CircuitInfo | null = ss && t ? { trackId: ss.trackId, name: t.city ?? '', city: t.city ?? '', country: t.country ?? '', length: ss.trackLength, sector2: ss.sector2LapDistanceStart ?? 0, sector3: ss.sector3LapDistanceStart ?? 0 } : null;
    return {
      schema: 1, provider: 'live', now: this.clock.now(), championship: eventInfoOf(roster), circuit, participants, teams, session: session as SessionCells,
      classification: rows.map((r) => r.e), driverStates, laps: {}, pitStops: [], penalties: [], overtakes: [], raceControl: [], marshalZones: [], incidents: [], focusedDriver: null, battleState: null, graphicVisibility: {},
    };
  }
  dispose(): void { /* 구독 없음: 읽을 때만 계산한다 */ }
}

export const eventInfoOf = (r: RosterSnapshot | null): EventInfo => ({ championshipId: r?.championshipId ?? null, championship: r?.championshipName ?? '', series: r?.series ?? '', season: r?.season ?? '', round: '', event: '' });

// ───────── 외부 프로그램 ─────────

/** 다른 게임·도구가 보내는 JSON 한 번 (POST /api/race/external) */
export interface ExternalPacket {
  session?: Record<string, unknown>;
  /** id = entryId, 차 번호, 약자 중 하나로 차를 가리킨다 */
  drivers?: (Record<string, unknown> & { id?: string; number?: number; code?: string })[];
}
export interface ExternalResult { ok: boolean; written: number; ignored: string[] }

export interface ExternalWrite { e: EntryId | null; k: FieldKey | SessionFieldKey; v: Scalar | null }

/** 외부 데이터 읽기: 항목을 검사해 쓸 수 있는 값만 골라낸다. 모르는 차·항목·형식은 이유와 함께 버린다 */
export class ExternalProvider {
  /** 마지막으로 받은 시각 (그 공급자의 시계) */
  lastAt: Flicks | null = null;
  parse(raw: unknown, participants: readonly Participant[]): { writes: ExternalWrite[]; ignored: string[] } {
    const writes: ExternalWrite[] = [], ignored: string[] = [];
    const p = (typeof raw === 'object' && raw !== null ? raw : {}) as ExternalPacket;
    const entity = (v: unknown): EntryId | null => participants.find((x) => x.entryId === v || (typeof v === 'number' && x.number === v) || (typeof v === 'string' && x.code !== '' && x.code.toUpperCase() === v.toUpperCase()))?.entryId ?? null;
    for (const [k, v] of Object.entries(p.session ?? {})) {
      if (!isSessionFieldKey(k)) { ignored.push(`session.${k}`); continue; }
      const def = sessionFieldDef(k);
      const val = def.kind === 'entry' ? (v === null ? null : entity(v) ?? undefined) : checkValue(def, v);
      if (val === undefined) ignored.push(`session.${k}`); else writes.push({ e: null, k, v: val });
    }
    for (const [i, d] of (Array.isArray(p.drivers) ? p.drivers : []).entries()) {
      const e = entity(d?.id) ?? entity(d?.number) ?? entity(d?.code);
      if (!e) { ignored.push(`drivers[${i}]`); continue; }
      for (const [k, v] of Object.entries(d)) {
        if (k === 'id' || k === 'number' || k === 'code') continue;
        const val = isFieldKey(k) ? checkValue(fieldDef(k), v) : undefined;
        if (val === undefined) ignored.push(`drivers[${i}].${k}`); else writes.push({ e, k: k as FieldKey, v: val });
      }
    }
    return { writes, ignored };
  }
}

// ───────── 수동 ─────────

export interface ManualContext {
  roster: RosterSnapshot;
  event: EventInfo;
  circuit: CircuitInfo | null;
  basis: GapBasis;
}

export const emptyManual = (): ManualContext => ({ roster: emptyRoster(), event: eventInfoOf(null), circuit: null, basis: 'interval' });

const UNDO_LIMIT = 200;
const cellId = (e: EntryId | null, k: string) => `${e ?? '#'}|${k}`;
const CLOCKS = new Set(SESSION_FIELDS.filter((f) => f.clock).map((f) => f.key));

/** 저장·복구용 (경기 도중 프로그램이 꺼져도 이어서 한다) */
export interface ManualSnapshot { now: Flicks; running: boolean; store: RaceStore; external: [string, Scalar | null][]; externalOrder: EntryId[] | null; seq: number }

/**
 * 운영자가 직접 넣는 경기 데이터.
 *
 * 값마다 두 층이 있다: 외부 프로그램이 보낸 최신 값과, 운영자가 정한 값. 운영자 값이 있으면 외부 값이 와도 덮지 않고,
 * release로 풀면 외부의 최신 값(없으면 '없음')으로 돌아간다.
 */
export class ManualProvider implements RaceDataProvider {
  readonly kind = 'manual';
  readonly clock: WallClock;
  readonly external = new ExternalProvider();
  private ctx: ManualContext;
  private parts: Participant[] = [];
  private s: RaceStore;
  private undoStack: RaceStore[] = [];
  private redoStack: RaceStore[] = [];
  private ext = new Map<string, Scalar | null>();
  private extOrder: EntryId[] | null = null;
  /** 경기 시계(남은 시간·경기 시간·랩 시간)가 도는 중인지 */
  private raceRunning = false;
  private seq = 0;
  /** 이어지는 사건의 끝 예약 */
  private pendingEnds: RaceEvent[] = [];
  version = 0;
  private cache: { version: number; now: Flicks; v: CommonRaceState } | null = null;

  constructor(ctx: ManualContext, clock = new WallClock()) {
    this.ctx = ctx;
    this.clock = clock;
    this.parts = participantsOf(ctx.roster);
    this.s = emptyStore(this.parts.map((p) => p.entryId));
    this.clock.start();
  }

  get context(): Readonly<ManualContext> { return this.ctx; }
  get participants(): readonly Participant[] { return this.parts; }
  get store(): RaceStore { return this.s; }
  get running(): boolean { return this.raceRunning; }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  nextId(prefix = 'm'): string { return `${prefix}${++this.seq}`; }

  /** 로스터·서킷·경기 정보를 바꾼다. 그대로 남는 참가자의 데이터는 유지한다 */
  setContext(p: Partial<ManualContext>): void {
    this.ctx = { ...this.ctx, ...p };
    if (p.roster) {
      this.parts = participantsOf(p.roster);
      const ids = this.parts.map((x) => x.entryId), keep = new Set(ids);
      const old = this.s;
      this.s = { ...old, order: completeOrder(old.order.filter((e) => keep.has(e)), ids), states: Object.fromEntries(ids.map((e) => [e, old.states[e] ?? {}])), laps: Object.fromEntries(Object.entries(old.laps).filter(([e]) => keep.has(e))), overtakes: old.overtakes.filter((o) => keep.has(o.by) && keep.has(o.on)), pitStops: old.pitStops.filter((x) => keep.has(x.entryId)), penalties: old.penalties.filter((x) => keep.has(x.entryId)) };
      this.undoStack = []; this.redoStack = [];
    }
    this.version++;
  }

  private commit(next: RaceStore, undoable = true): void {
    if (next === this.s) return;
    if (undoable) { this.undoStack.push(this.s); if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift(); this.redoStack = []; }
    this.s = next;
    this.version++;
  }

  undo(): boolean { const p = this.undoStack.pop(); if (!p) return false; this.redoStack.push(this.s); this.s = this.keepClocks(p); this.version++; return true; }
  redo(): boolean { const n = this.redoStack.pop(); if (!n) return false; this.undoStack.push(this.s); this.s = this.keepClocks(n); this.version++; return true; }
  /** 되돌려도 경기 시계는 지금 값을 잇는다 (시계까지 뒤로 가면 중계 중에 쓸 수 없다) */
  private keepClocks(p: RaceStore): RaceStore {
    let s = p;
    for (const k of CLOCKS) if (this.s.session[k] !== p.session[k] && this.s.session[k]) s = setSessionCell(s, k, this.s.session[k]!);
    return s;
  }

  /** 여러 칸을 한 번에 쓴다 (되돌리기 한 번). 하나라도 형식이 틀리면 아무것도 바꾸지 않는다 */
  write(list: readonly { e: EntryId | null; k: string; v: Scalar | null }[]): string | null {
    const t = this.clock.now();
    let s = this.s;
    for (const w of list) {
      if (w.e === null) {
        if (!isSessionFieldKey(w.k)) return `모르는 항목: ${w.k}`;
        const def = sessionFieldDef(w.k);
        const v = w.v === null ? null : def.kind === 'entry' ? (typeof w.v === 'string' && s.states[w.v] ? w.v : undefined) : checkValue(def, w.v);
        if (v === undefined) return `${def.ko} 값이 올바르지 않습니다`;
        s = setSessionCell(s, w.k, cell(v, 'manual', t));
      } else {
        if (!isFieldKey(w.k)) return `모르는 항목: ${w.k}`;
        if (!s.states[w.e]) return '로스터에 없는 차입니다';
        const v = w.v === null ? null : checkValue(fieldDef(w.k), w.v);
        if (v === undefined) return `${fieldDef(w.k).ko} 값이 올바르지 않습니다`;
        s = writeValue(s, w.e, w.k, v, 'manual', this.ctx.basis, t);
      }
    }
    this.commit(s);
    return null;
  }

  setOrder(order: readonly EntryId[]): void { this.commit(reorder(this.s, order, { s: 'manual', basis: this.ctx.basis, t: this.clock.now() })); }

  /** 덮어쓰기 해제: 외부 프로그램의 최신 값으로, 없으면 빈칸으로 */
  release(e: EntryId | null, k: FieldKey | SessionFieldKey): void {
    const t = this.clock.now();
    if (k === 'position') { this.commit(this.extOrder ? reorder(this.s, this.extOrder, { s: 'live', basis: this.ctx.basis, t }) : { ...this.s, orderCell: { s: 'unavailable' } }); return; }
    const id = cellId(e, k), v = this.ext.has(id) ? this.ext.get(id)! : null;
    const c = this.ext.has(id) ? cell(v, 'live', t) : NONE;
    this.commit(e === null ? setSessionCell(this.s, k as SessionFieldKey, c) : setCell(this.s, e, k as FieldKey, c));
  }

  /** 이벤트 하나를 지금 반영한다. 되돌리기로 통째로 물릴 수 있다 */
  fire(ev: Omit<RaceEvent, 't' | 'seq'> & { durationMs?: number | null }): RaceEvent {
    const t = this.clock.now();
    const { durationMs, ...rest } = ev;
    const e: RaceEvent = { ...rest, t, seq: ++this.seq, end: durationMs ? t + secToFlicks(durationMs / 1000) : null };
    this.commit(applyEvent(this.s, e, { basis: this.ctx.basis, source: 'manual' }));
    if (e.end !== null) this.pendingEnds.push(e);
    return e;
  }

  /** 시각이 된 '끝'을 반영한다 (상태를 읽을 때마다 부른다: 따로 도는 타이머가 없어 모드를 바꿔도 남는 것이 없다) */
  private settle(now: Flicks): void {
    const due = this.pendingEnds.filter((e) => e.end! <= now);
    if (!due.length) return;
    this.pendingEnds = this.pendingEnds.filter((e) => e.end! > now);
    for (const e of due) this.commit(endEvent(this.s, e, { basis: this.ctx.basis, source: 'manual' }), false);
  }

  /** 경기 시계를 돌리거나 세운다. 값은 이어진다 */
  setRunning(on: boolean): void {
    if (on === this.raceRunning) return;
    const t = this.clock.now();
    const view = this.state();
    let s = this.s;
    for (const k of CLOCKS) { const c = view.session[k]; if (c && c.v !== null) s = setSessionCell(s, k, { v: c.v, s: this.s.session[k]!.s, t }); }
    for (const e of Object.keys(s.states)) { const c = view.driverStates[e]?.lapTime; if (c && c.v !== null) s = setCell(s, e, 'lapTime', { v: c.v, s: this.s.states[e]!.lapTime?.s ?? 'manual', t }); }
    this.raceRunning = on;
    this.commit(s, false);
    this.version++;
  }

  /** 외부 프로그램의 값. 운영자가 정한 칸은 그대로 둔다 */
  feed(raw: unknown): ExternalResult {
    const { writes, ignored } = this.external.parse(raw, this.parts);
    const t = this.clock.now();
    this.external.lastAt = t;
    let s = this.s;
    const pos: { e: EntryId; p: number }[] = [];
    for (const w of writes) {
      if (w.k === 'position') { if (w.e && typeof w.v === 'number') pos.push({ e: w.e, p: w.v }); continue; }
      this.ext.set(cellId(w.e, w.k), w.v);
      const cur = w.e === null ? s.session[w.k as SessionFieldKey] : s.states[w.e]?.[w.k as FieldKey];
      if (cur?.s === 'manual' && cur.v !== null) continue;
      if (cur && cur.s === 'live' && cur.v === w.v && !(w.e === null && CLOCKS.has(w.k as SessionFieldKey))) continue;
      s = w.e === null ? setSessionCell(s, w.k as SessionFieldKey, cell(w.v, 'live', t)) : writeValue(s, w.e, w.k as FieldKey, w.v, 'live', this.ctx.basis, t);
    }
    if (pos.length) {
      let order = this.extOrder ?? [...s.order];
      for (const x of pos.sort((a, b) => a.p - b.p)) order = moveTo(order, x.e, x.p);
      this.extOrder = order;
      // 간격은 외부가 따로 보내므로 순서만 바꾼다
      if (s.orderCell.s !== 'manual' && order.join() !== s.order.join()) s = { ...s, order: completeOrder(order, s.order), orderCell: { s: 'live', t } };
    }
    this.commit(s, false);
    return { ok: true, written: writes.length, ignored };
  }

  /** 기록까지 모두 지우고 새로 시작 */
  reset(): void {
    this.s = emptyStore(this.parts.map((p) => p.entryId));
    this.undoStack = []; this.redoStack = []; this.ext.clear(); this.extOrder = null; this.pendingEnds = []; this.raceRunning = false;
    this.version++;
  }

  state(): CommonRaceState {
    const now = this.clock.now();
    this.settle(now);
    if (this.cache && this.cache.version === this.version && this.cache.now === now) return this.cache.v;
    const v = deriveState(this.s, { provider: 'manual', event: this.ctx.event, circuit: this.ctx.circuit, participants: this.parts, teams: this.ctx.roster.teams, basis: this.ctx.basis }, now, () => !this.raceRunning);
    this.cache = { version: this.version, now, v };
    return v;
  }

  snapshot(): ManualSnapshot { return { now: this.clock.now(), running: this.raceRunning, store: this.s, external: [...this.ext], externalOrder: this.extOrder, seq: this.seq }; }
  restore(x: ManualSnapshot): void {
    this.clock.set(x.now);
    const ids = this.parts.map((p) => p.entryId), keep = new Set(ids);
    this.s = { ...emptyStore(ids), ...x.store, order: completeOrder((x.store.order ?? []).filter((e) => keep.has(e)), ids), states: Object.fromEntries(ids.map((e) => [e, x.store.states?.[e] ?? {}])) };
    this.ext = new Map(x.external); this.extOrder = x.externalOrder; this.seq = x.seq;
    // 프로그램이 꺼져 있던 동안은 시계가 얼마나 흘렀는지 알 수 없다: 멈춘 채로 되살린다
    this.raceRunning = false;
    this.undoStack = []; this.redoStack = []; this.pendingEnds = [];
    this.version++;
  }

  dispose(): void { this.clock.pause(); this.undoStack = []; this.redoStack = []; this.ext.clear(); this.pendingEnds = []; this.cache = null; }
}

