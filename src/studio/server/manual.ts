/**
 * 수동 모드: 운영자가 넣은 경기 데이터 + 지금 켠 그래픽(큐) → View Model (docs/studio/DATA_PROVIDERS.md).
 *
 * 타이머를 두지 않는다. 큐가 끝나는 때도, 이어지는 사건이 끝나는 때도 View Model을 만들 때 시각을 보고 정한다.
 * 그래서 모드를 나가면(dispose) 남아서 도는 것이 없다.
 */
import type { ControlMessage, VmSource } from '../../engine.ts';
import type { CircuitFile, CircuitRegistry } from '../../logic/circuits.ts';
import { trackInfo } from '../../shared/tracks.ts';
import type { OverlayVM, TrackerVM } from '../../viewmodel/types.ts';
import { assetMapOf, type AssetMap } from '../../race/assets.ts';
import type { CircuitInfo, CommonRaceState, EventInfo } from '../../race/derive.ts';
import { checkEvent, effectOn, eventSpec, isEventType, newEvent, type EffectKey, type EventData, type RaceEvent } from '../../race/events.ts';
import { isTimed } from '../../race/fields.ts';
import { eventGraphics } from '../../race/graphics/eventGraphics.ts';
import { defaultBinding, defaultProps, graphicDef, isGraphicId, isReady, readBinding, readProps, readTransform, type Binding, type GraphicId, type PropValue, type Transform } from '../../race/graphics/registry.ts';
import type { Rules } from '../../race/legacy.ts';
import { emptyManual, eventInfoOf, ManualProvider, type ExternalResult, type ManualSnapshot } from '../../race/providers.ts';
import { readRoster, type EntryId, type RosterIssue, type RosterSnapshot } from '../../race/roster.ts';
import type { GapBasis } from '../../race/store.ts';
import { flicksToMs, flicksToSec, secToFlicks, type Flicks } from '../../race/time.ts';
import { numOf, type Scalar } from '../../race/values.ts';
import { OverlayBuilder, type GraphicInstance, type GraphicIssue } from '../../race/vm.ts';
import { DelayedWriter, readJson, writeAtomic } from './files.ts';

/** 지금 켜 둔 그래픽 하나 */
export interface Cue {
  id: string;
  graphic: GraphicId;
  props: Record<string, PropValue>;
  bind: Binding | null;
  bind2: Binding | null;
  transform: Transform | null;
  startedAt: Flicks;
  /** null = 직접 끌 때까지 */
  endAt: Flicks | null;
  z: number;
  /** 이벤트가 켠 것이면 그 이벤트 */
  eventId: string | null;
}

export interface ManualSetup {
  championshipId: string | null;
  circuitId: number | null;
  event: EventInfo;
  basis: GapBasis;
  rules: Rules;
}

/** 화면(운영 창)에 보내는 전체 상태 */
export interface ManualView {
  running: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** 수동 모드 시계 (초) */
  now: number;
  setup: ManualSetup;
  roster: RosterSnapshot;
  state: Pick<CommonRaceState, 'session' | 'classification' | 'driverStates' | 'overtakes' | 'pitStops' | 'penalties' | 'marshalZones' | 'incidents' | 'raceControl' | 'focusedDriver'>;
  cues: (Cue & { remainMs: number | null; issue: GraphicIssue | null })[];
  /** 외부 프로그램이 마지막으로 보낸 지 몇 초 됐는지 */
  externalAgo: number | null;
}

interface ManualFile { schema: 1; setup: ManualSetup; roster: RosterSnapshot; snapshot: ManualSnapshot; cues: Cue[] }

export const circuitInfoOf = (c: CircuitFile): CircuitInfo => {
  const t = trackInfo(c.trackId);
  return { trackId: c.trackId, name: c.name || t?.city || '', city: t?.city ?? c.name ?? '', country: t?.country ?? '', length: c.trackLength, sector2: c.learned?.sector2 ?? 0, sector3: c.learned?.sector3 ?? 0 };
};

/** 저장 파일·API의 큐 검사 */
function readCue(raw: unknown): Cue | null {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isReady(r.graphic) || typeof r.id !== 'string') return null;
  const t = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return { id: r.id, graphic: r.graphic, props: readProps(graphicDef(r.graphic), r.props), bind: readBinding(r.bind), bind2: readBinding(r.bind2), transform: r.transform ? readTransform(r.transform, r.graphic) : null, startedAt: t(r.startedAt) ?? 0, endAt: t(r.endAt), z: t(r.z) ?? 0, eventId: typeof r.eventId === 'string' ? r.eventId : null };
}

export class ManualSession implements VmSource {
  readonly provider: ManualProvider;
  private readonly builder: OverlayBuilder;
  private readonly circuits: CircuitRegistry;
  private readonly file: string | null;
  private readonly onChange: () => void;
  private readonly writer: DelayedWriter;
  private setup: ManualSetup = { championshipId: null, circuitId: null, event: eventInfoOf(null), basis: 'interval', rules: 'drs' };
  private cues: Cue[] = [];
  private issues: Record<string, GraphicIssue> = {};
  private seq = 0;
  private rev = 0;
  private active = false;
  /** 지금 쓰는 서킷 데이터의 판 (서킷 편집기에서 코너를 고치면 바로 따라가려고) */
  private circuitKey = '';

  /** file = 경기 도중 꺼져도 이어 가도록 저장하는 곳 (null이면 저장하지 않음) */
  constructor(o: { file: string | null; circuits: CircuitRegistry; onChange: () => void }) {
    this.file = o.file;
    this.circuits = o.circuits;
    this.onChange = o.onChange;
    this.provider = new ManualProvider(emptyManual());
    this.builder = new OverlayBuilder(this.provider.context.roster);
    this.writer = new DelayedWriter(() => this.save(), 1000);
    this.restore();
  }

  // ───────── VmSource ─────────

  activate(): void { this.active = true; this.builder.install(); }

  /** 서킷 편집기에서 고친 코너·구간을 따라간다 */
  private syncCircuit(): void {
    const c = this.setup.circuitId === null ? null : this.circuits.get(this.setup.circuitId) ?? null;
    const key = c ? `${c.trackId}:${c.dataVersion}:${c.user.updatedAt}:${c.trackLength}` : '';
    if (key === this.circuitKey) return;
    this.circuitKey = key;
    this.provider.setContext({ circuit: c ? circuitInfoOf(c) : null });
    this.builder.setCircuit(c);
  }

  viewModel(): OverlayVM {
    this.syncCircuit();
    const now = this.provider.clock.now();
    const left = this.cues.filter((c) => c.endAt === null || c.endAt > now);
    if (left.length !== this.cues.length) { this.cues = left; this.changed(); }
    const r = this.provider.state();
    const out = this.builder.build(r, left.map((c) => this.instance(c, now)), { rules: this.setup.rules });
    const before = JSON.stringify(this.issues);
    this.issues = out.issues;
    if (JSON.stringify(out.issues) !== before) this.onChange();
    return out.vm;
  }
  private instance(c: Cue, now: Flicks): GraphicInstance {
    return { id: c.id, graphic: c.graphic, props: c.props, bind: c.bind, bind2: c.bind2, transform: c.transform, age: Math.max(0, flicksToMs(now - c.startedAt)), start: c.startedAt, z: c.z };
  }

  trackerVM(): TrackerVM | null { return null; }

  /** 기존 단축키·조작 메시지 → 큐. 주소와 단축키가 모드와 상관없이 같은 일을 한다 */
  control(m: ControlMessage): void {
    const toggle = (g: GraphicId, on: boolean, o: { props?: Record<string, PropValue>; bind?: Binding | null; duration?: number | null } = {}) => {
      const cur = this.cues.filter((c) => c.graphic === g && !c.eventId);
      if (!on) { this.clear(cur.map((c) => c.id)); return; }
      if (!cur.length) this.take({ graphic: g, ...o });
    };
    const tower: GraphicId = isTimed(numOf(this.provider.store.session.sessionType)) ? 'qualiTower' : 'timingTower';
    switch (m.type) {
      case 'setTowerMode': { const c = this.cues.find((x) => x.graphic === 'timingTower'); if (c) this.update(c.id, { props: { mode: m.mode === 'qualifying' ? 'auto' : m.mode } }); break; }
      case 'towerVisible': if (m.on) toggle(tower, true); else { toggle('timingTower', false); toggle('qualiTower', false); } break;
      case 'onboard': toggle('halo', m.on, { props: { style: m.style === 'halo2' ? 'halo2' : 'halo' } }); break;
      case 'pitWindow': toggle('pitWindow', m.on); break;
      case 'fastestSectors': toggle('fastestSectors', m.on); break;
      case 'speedTrap': toggle('speedTrap', m.on); break;
      case 'sessionInfo': toggle('sessionInfo', m.on); break;
      case 'championship': toggle('championshipCard', m.on); break;
      case 'trackMap': toggle('trackMap', m.on); break;
      case 'trackMapCorners': { const c = this.cues.find((x) => x.graphic === 'trackMap'); if (c) this.update(c.id, { props: { corners: m.on ?? !c.props.corners } }); break; }
      case 'champTower': toggle('champTower', false); if (m.kind !== 'off') toggle('champTower', true, { props: { table: m.kind } }); break;
      case 'lapTimer': toggle('lapTimer', m.action === 'show'); break;
      case 'teamRadio': { toggle('teamRadio', false); const e = m.carIndex === null ? null : this.provider.participants[m.carIndex]?.entryId; if (e) toggle('teamRadio', true, { props: { quote: m.quote ?? '' }, bind: { kind: 'driver', entryId: e }, duration: 10 }); break; }
      case 'highlight': { const e = m.carIndex === null ? null : this.provider.participants[m.carIndex]?.entryId ?? null; this.write([{ e: null, k: 'focus', v: e }]); break; }
    }
  }

  dispose(): void {
    this.writer.cancel();
    if (this.rev) this.save(); // 다시 들어오면 여기서 이어 간다
    this.active = false;
    this.provider.dispose();
    this.cues = [];
  }

  // ───────── 데이터 ─────────

  private changed(): void { this.rev++; this.writer.touch(); this.onChange(); }

  write(list: readonly { e: EntryId | null; k: string; v: Scalar | null }[]): string | null { const err = this.provider.write(list); if (!err) this.changed(); return err; }
  setOrder(order: readonly EntryId[]): void { this.provider.setOrder(order); this.changed(); }
  release(list: readonly { e: EntryId | null; k: string }[]): void { for (const x of list) this.provider.release(x.e, x.k as never); this.changed(); }
  undo(): boolean { const ok = this.provider.undo(); if (ok) this.changed(); return ok; }
  redo(): boolean { const ok = this.provider.redo(); if (ok) this.changed(); return ok; }
  setRunning(on: boolean): void { this.provider.setRunning(on); this.changed(); }
  feed(raw: unknown): ExternalResult { const r = this.provider.feed(raw); this.changed(); return r; }
  /** 경기 데이터와 켠 그래픽을 모두 비운다 (로스터·서킷 설정은 유지) */
  reset(): void { this.provider.reset(); this.cues = []; this.changed(); }

  /** 이벤트를 지금 일어난 것으로 넣고, 고른 그래픽을 켠다. 형식이 틀리면 이유를 돌려준다 */
  fire(raw: Record<string, unknown>): { errors: string[] } | { event: RaceEvent } {
    if (!isEventType(raw.type)) return { errors: ['모르는 이벤트입니다'] };
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const durationMs = typeof raw.durationMs === 'number' && raw.durationMs > 0 && eventSpec(raw.type).lasting ? raw.durationMs : null;
    const ev = newEvent(this.provider.nextId('ev'), raw.type, 0, { primary: str(raw.primary), secondary: str(raw.secondary), cause: str(raw.cause) ?? '', data: (raw.data ?? {}) as EventData, effects: (raw.effects ?? {}) as Partial<Record<EffectKey, boolean>> });
    const errors = checkEvent(ev, new Set(this.provider.participants.map((p) => p.entryId)));
    if (errors.length) return { errors };
    const wasIn = this.stopOpen(ev.primary);
    // 추월로 끝나는 배틀: 두 차가 짝이었는지는 순위가 바뀌기 전 상태로 본다 ('바로 앞 차'로 묶은 그래픽도 맞게)
    const ended = (ev.type === 'overtake' && effectOn(ev, 'endBattle')) || ev.type === 'positionReturned' ? this.battlesOf(ev.primary, ev.secondary) : [];
    this.cues = this.cues.filter((c) => !ended.includes(c));
    const done = this.provider.fire({ ...ev, durationMs });
    const r = this.provider.state();
    const P = new Map(this.provider.participants.map((p) => [p.entryId, p]));
    const pick = Array.isArray(raw.graphics) ? new Set(raw.graphics.filter((x): x is string => typeof x === 'string')) : null;
    for (const g of eventGraphics(done, { car: (e) => { const p = P.get(e); return p ? `CAR${p.number === null ? '' : ` ${p.number}`} (${p.code})` : ''; }, position: (e) => r.classification.indexOf(e) + 1 || null, inPit: () => wasIn })) {
      if (pick ? !pick.has(g.slot) : !g.def) continue;
      this.add({ graphic: g.graphic, props: g.props, bind: g.bind, bind2: g.bind2, startedAt: done.t + g.delay, duration: g.duration ?? (done.end === null ? null : done.end - done.t), eventId: done.id });
    }
    this.changed();
    return { event: done };
  }
  private stopOpen(e: EntryId | null): boolean { const p = this.provider.store.pitStops.filter((x) => x.entryId === e).at(-1); return !!p && p.outAt === null; }
  /** 두 차를 함께 가리키는 배틀 그래픽 */
  private battlesOf(a: EntryId | null, b: EntryId | null): Cue[] {
    const r = this.provider.state();
    return this.cues.filter((c) => {
      const d = graphicDef(c.graphic);
      if (d.targets !== 2 || (d.category !== 'battle' && d.category !== 'ers')) return false;
      const x = this.builder.resolve(r, c.bind), y = this.builder.resolve(r, c.bind2, x);
      return (x === a && y === b) || (x === b && y === a);
    });
  }

  // ───────── 그래픽 ─────────

  private add(p: { graphic: GraphicId; props?: Record<string, unknown>; bind?: Binding | null; bind2?: Binding | null; transform?: Transform | null; startedAt?: Flicks; duration?: Flicks | null; z?: number; eventId?: string | null }): Cue {
    const def = graphicDef(p.graphic), t = p.startedAt ?? this.provider.clock.now();
    const c: Cue = { id: `c${++this.seq}`, graphic: p.graphic, props: { ...defaultProps(def), ...readProps(def, { ...defaultProps(def), ...p.props }) }, bind: p.bind === undefined ? defaultBinding(def, 1) : p.bind, bind2: p.bind2 === undefined ? defaultBinding(def, 2) : p.bind2, transform: p.transform ?? null, startedAt: t, endAt: p.duration == null ? null : t + p.duration, z: p.z ?? 0, eventId: p.eventId ?? null };
    // 한 자리에 하나만 나가는 그래픽은 새것이 헌것을 밀어낸다 (지나간 것이 새것이 끝난 뒤 다시 튀어나오지 않게)
    if (!def.multi) this.cues = this.cues.filter((x) => graphicDef(x.graphic).layer !== def.layer);
    this.cues.push(c);
    return c;
  }
  /** 그래픽 켜기. duration(초) null = 끌 때까지, 없으면 그래픽의 기본 길이 */
  take(raw: { graphic: unknown; props?: unknown; bind?: unknown; bind2?: unknown; transform?: unknown; duration?: number | null }): Cue | string {
    if (!isGraphicId(raw.graphic)) return '모르는 그래픽입니다';
    if (!isReady(raw.graphic)) return '아직 만들지 않은 그래픽입니다';
    const def = graphicDef(raw.graphic);
    // 길이를 안 정했으면: 순위표·지도는 끌 때까지, 나머지는 그래픽의 기본 길이
    const stays = raw.duration === null || (raw.duration === undefined && (def.track === 'tower' || def.track === 'map'));
    const c = this.add({
      graphic: raw.graphic, props: (raw.props ?? {}) as Record<string, unknown>, transform: raw.transform ? readTransform(raw.transform, raw.graphic) : null,
      ...(raw.bind !== undefined ? { bind: readBinding(raw.bind) } : {}), ...(raw.bind2 !== undefined ? { bind2: readBinding(raw.bind2) } : {}),
      duration: stays ? null : secToFlicks(typeof raw.duration === 'number' && raw.duration > 0 ? raw.duration : def.duration),
    });
    this.changed();
    return c;
  }
  update(id: string, p: { props?: unknown; bind?: unknown; bind2?: unknown; transform?: unknown; duration?: number | null }): boolean {
    const i = this.cues.findIndex((c) => c.id === id);
    if (i < 0) return false;
    const c = this.cues[i]!, def = graphicDef(c.graphic);
    const next: Cue = { ...c };
    if (p.props) next.props = readProps(def, { ...c.props, ...(p.props as object) });
    if (p.bind !== undefined) next.bind = readBinding(p.bind);
    if (p.bind2 !== undefined) next.bind2 = readBinding(p.bind2);
    if (p.transform !== undefined) next.transform = p.transform ? readTransform(p.transform, c.graphic) : null;
    if (p.duration !== undefined) next.endAt = p.duration === null ? null : this.provider.clock.now() + secToFlicks(p.duration);
    this.cues[i] = next;
    this.changed();
    return true;
  }
  /** ids가 없으면 모두 끈다 */
  clear(ids: readonly string[] | null): void {
    const before = this.cues.length;
    this.cues = ids === null ? [] : this.cues.filter((c) => !ids.includes(c.id));
    if (this.cues.length !== before) this.changed();
  }

  // ───────── 경기 준비 ─────────

  /** 로스터·서킷·경기 정보. 로스터가 바뀌어도 그대로 남는 참가자의 데이터는 유지한다 */
  configure(p: { roster?: RosterSnapshot; circuitId?: number | null; event?: Partial<EventInfo>; basis?: GapBasis; rules?: Rules }): void {
    if (p.roster) {
      this.setup = { ...this.setup, championshipId: p.roster.championshipId, event: { ...this.setup.event, championshipId: p.roster.championshipId, championship: p.roster.championshipName, series: p.roster.series, season: p.roster.season } };
      this.provider.setContext({ roster: p.roster });
      this.builder.setRoster(p.roster);
      if (this.active) this.builder.install();
      const ids = new Set(p.roster.entries.map((e) => e.id));
      const gone = (b: Binding | null) => b?.kind === 'driver' && !ids.has(b.entryId);
      this.cues = this.cues.filter((c) => !gone(c.bind) && !gone(c.bind2));
    }
    if (p.circuitId !== undefined) {
      const c = p.circuitId === null ? null : this.circuits.get(p.circuitId) ?? null;
      this.setup = { ...this.setup, circuitId: c ? c.trackId : null };
      this.syncCircuit();
    }
    if (p.event) this.setup = { ...this.setup, event: { ...this.setup.event, ...p.event } };
    if (p.basis) this.setup = { ...this.setup, basis: p.basis };
    if (p.rules) this.setup = { ...this.setup, rules: p.rules };
    this.provider.setContext({ event: this.setup.event, basis: this.setup.basis });
    this.builder.resetMemo();
    this.changed();
  }

  get assets(): AssetMap { return assetMapOf(this.builder); }

  view(): ManualView {
    const r = this.provider.state(), now = this.provider.clock.now();
    const { session, classification, driverStates, overtakes, pitStops, penalties, marshalZones, incidents, raceControl, focusedDriver } = r;
    return {
      running: this.provider.running, canUndo: this.provider.canUndo, canRedo: this.provider.canRedo, now: flicksToSec(now), setup: this.setup, roster: this.provider.context.roster,
      state: { session, classification, driverStates, overtakes, pitStops, penalties, marshalZones, incidents, raceControl, focusedDriver },
      cues: this.cues.map((c) => ({ ...c, remainMs: c.endAt === null ? null : Math.max(0, flicksToMs(c.endAt - now)), issue: this.issues[c.id] ?? null })),
      externalAgo: this.provider.external.lastAt === null ? null : flicksToSec(now - this.provider.external.lastAt),
    };
  }

  // ───────── 저장 ─────────

  private save(): void {
    if (!this.file) return;
    const data: ManualFile = { schema: 1, setup: this.setup, roster: this.provider.context.roster, snapshot: this.provider.snapshot(), cues: this.cues };
    try { writeAtomic(this.file, JSON.stringify(data)); } catch (e) { console.warn('[manual] 저장 실패:', (e as Error).message); }
  }
  private restore(): void {
    const raw = this.file ? (readJson(this.file) as Partial<ManualFile> | null) : null;
    if (!raw || raw.schema !== 1) return;
    try {
      const issues: RosterIssue[] = [];
      const roster = readRoster(raw.roster, issues);
      const s = (raw.setup ?? {}) as Partial<ManualSetup>;
      this.configure({ roster, circuitId: typeof s.circuitId === 'number' ? s.circuitId : null, event: s.event ?? {}, basis: s.basis === 'gap' ? 'gap' : 'interval', rules: s.rules === 'aero2026' ? 'aero2026' : 'drs' });
      if (raw.snapshot) this.provider.restore(raw.snapshot);
      const now = this.provider.clock.now();
      this.cues = (Array.isArray(raw.cues) ? raw.cues : []).map(readCue).filter((c): c is Cue => c !== null && (c.endAt === null || c.endAt > now));
      this.seq = Math.max(0, ...this.cues.map((c) => Number(c.id.slice(1)) || 0));
    } catch (e) { console.warn('[manual] 지난 상태를 읽지 못해 새로 시작합니다:', (e as Error).message); }
    this.writer.cancel();
  }
}
