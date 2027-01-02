/**
 * 공통 Race State + 화면에 띄운 그래픽 목록 → 기존 방송 렌더러의 View Model.
 *
 * Manual Mode(서버)와 Studio(미리보기·내보내기·OBS 출력)가 같이 쓴다. 순위표·카드의 표기 규칙은 실시간 오버레이의 로직을 그대로 부르고,
 * 여기서는 (1) 어느 그래픽이 어느 차를 가리키는지 정하고 (2) 데이터가 없는 칸을 비운다.
 *
 * 같은 상태와 같은 목록이면 언제나 같은 결과다. 시간이 필요한 것은 클립이 시작한 뒤 지난 시간(age)과 값이 적힌 시각(cell.t)만 본다.
 */
import { CHAMP_TEAM_NAME } from '../logic/championTower.ts';
import { CHAMPIONSHIP } from '../logic/championship.ts';
import { CircuitRegistry, type CircuitFile } from '../logic/circuits.ts';
import { DRIVER_ID, driverIdInfo } from '../logic/driverId.ts';
import { FASTEST_SECTORS } from '../logic/fastestSectors.ts';
import { displaySurname, driverCode, formatDelta, formatGap, formatLapped, formatLapTime, tyreLabel, tyreLetter } from '../logic/format.ts';
import { compareCells, type LapSplits } from '../logic/lastLap.ts';
import { gaugeOf, haloLowerOf, haloOf, LIVE_SPEED } from '../logic/onboard.ts';
import { PIT_STOP_TIMER } from '../logic/pitStopTimer.ts';
import { eliminationCutoff, ordinal, qualiStage } from '../logic/quali.ts';
import { QUALI_GRAPHICS } from '../logic/qualiGraphics.ts';
import { RACE_GRAPHICS } from '../logic/raceGraphics.ts';
import { sessionName } from '../logic/sessionInfo.ts';
import { SPEED_TRAP } from '../logic/speedTrap.ts';
import { TEAM_RADIO } from '../logic/teamRadio.ts';
import { buildTower, WARNING_BADGE_MS } from '../logic/tower.ts';
import { TrackMapDirector } from '../logic/trackMap.ts';
import type { LabelMemo } from '../logic/trackLabels.ts';
import { effectiveStyle } from '../logic/trackStyle.ts';
import { firstName } from '../shared/drivers.ts';
import { teamInfo } from '../shared/teams.ts';
import { trackInfo } from '../shared/tracks.ts';
import type { CarState, RaceState } from '../state/raceState.ts';
import type {
  BattleCardVM, BatteryDuelVM, ChampionshipVM, ChampTowerVM, CustomTextVM, DriverIdInfo, DriverIdVM, HaloVM, LapTimerSlotVM, LapTimersVM, LastLapCompareVM, LiveSpeedVM, OverlayVM,
  PitStopTimerVM, PlaceVM, ResultCardVM, RowValue, SessionInfoVM, SpotVM, StatusBandVM, TopBannerVM, TowerBattleVM, TowerModeSetting, TowerRowVM, TowerVM, TrackMapVM, TyreLabel, TyreLetter,
} from '../viewmodel/types.ts';
import type { BattleState, CommonRaceState } from './derive.ts';
import { sessionKindOf, type FieldKey } from './fields.ts';
import { graphicDef, type Anchor, type Binding, type GraphicId, type LayerId, type PropValue, type Transform } from './graphics/registry.ts';
import { lapRunOf, lapRunTyped, lapSlotVM, referenceLap, sectorStatuses, splitHold, type Elapsed } from './laprun.ts';
import { RosterBridge, type Rules } from './legacy.ts';
import { assetUrl } from './assets.ts';
import { broadcastText, participantsOf, type EntryId, type Participant, type RosterSnapshot } from './roster.ts';
import { situationOf, yellowSectors } from './situation.ts';
import { driverStandings, pointsText, teamStandings } from './standings.ts';
import { isOut, statusOf, type DriverCells, type PitStopRecord } from './store.ts';
import { flicksToMs, flicksToSec, msToFlicks, secToFlicks, type Flicks } from './time.ts';
import { numOf, strOf } from './values.ts';

/** 화면에 띄운 그래픽 하나 (타임라인 클립 또는 수동 모드에서 켠 그래픽) */
export interface GraphicInstance {
  id: string;
  graphic: GraphicId;
  props: Readonly<Record<string, PropValue>>;
  bind: Binding | null;
  bind2: Binding | null;
  /** 시작한 뒤 지난 시간 (ms, 클립 애니메이션 속도를 곱한 값) */
  age: number;
  start: Flicks;
  /** 같은 자리에 겹치면 z가 큰 것, 같으면 나중에 시작한 것이 보인다 */
  z: number;
  /** 고정 데이터(Static)나 리플레이처럼 지금 말고 다른 시점의 상태로 그릴 때 */
  state?: CommonRaceState;
  /** 원래 자리에서 옮긴 값. 없으면 중계 자리 그대로 */
  transform?: Transform | null;
  /** 등장·퇴장을 페이드로 바꿨을 때의 불투명도 (0–1). 없으면 1 */
  fade?: number;
}

export interface BuildContext {
  rules: Rules;
  /** 두 시각 사이의 경기 시간 (ms). Scene 재생 속도가 다르면 타임라인 시간과 다르다 */
  elapsed?: Elapsed;
  /** 같은 데이터의 다른 시점. 있으면 결과가 지난 재생과 무관해진다 (Studio). 없으면 이어서 부른 순서대로 (Manual) */
  stateAt?: (t: Flicks) => CommonRaceState | null;
  /** 출력 화면이 16:9가 아닐 때의 전체 크기 (1920×1080 기준 배율로 잰 px). 그래픽을 화면 가장자리에 붙인다 */
  canvas?: { w: number; h: number } | null;
}

/** 그래픽이 안 보이거나 일부가 빈 이유 */
export type IssueCode = 'noDriver' | 'noData' | 'needsTower' | 'notAdjacent' | 'statusBand' | 'covered' | 'noMap' | 'noPoints' | 'noText' | 'noImage' | 'ended';
export interface GraphicIssue { code: IssueCode; /** 화면에 아예 안 나감 */ hidden: boolean; field?: FieldKey | 'timeLeft' | 'totalLaps' | 'fastestLapMs' }
export const ISSUE_TEXT: Record<IssueCode, { ko: string; en: string }> = {
  noDriver: { ko: '가리키는 드라이버가 없습니다', en: 'The target driver is not available' },
  noData: { ko: '보여 줄 데이터가 없습니다', en: 'No data to show' },
  needsTower: { ko: '순위표가 떠 있을 때만 보입니다', en: 'Only visible while a timing tower is on screen' },
  notAdjacent: { ko: '두 차가 순위표에서 바로 앞뒤가 아닙니다', en: 'The two cars are not next to each other in the order' },
  statusBand: { ko: '깃발·세이프티카 띠가 떠 있는 동안에는 숨깁니다', en: 'Hidden while a flag or safety car band is showing' },
  covered: { ko: '같은 자리의 다른 그래픽이 앞에 있습니다', en: 'Another graphic is using the same place' },
  noMap: { ko: '서킷 모양이 없습니다', en: 'No circuit outline' },
  noPoints: { ko: '챔피언십 점수가 없습니다', en: 'No championship points' },
  noText: { ko: '넣은 글자가 없습니다', en: 'No text entered' },
  noImage: { ko: '고른 그림이 없습니다', en: 'No image chosen' },
  ended: { ko: '보여 줄 내용이 끝났습니다', en: 'Nothing left to show' },
};

export interface BuildResult { vm: OverlayVM; shown: string[]; issues: Record<string, GraphicIssue> }

class Hide extends Error { readonly issue: GraphicIssue; constructor(issue: GraphicIssue) { super(issue.code); this.issue = issue; } }
const hide = (code: IssueCode, field?: GraphicIssue['field']): never => { throw new Hide({ code, hidden: true, ...(field ? { field } : {}) }); };

const UID = 1n;
const FULL_TYRE: Record<string, string> = { S: 'SOFT', M: 'MEDIUM', H: 'HARD', I: 'INTERMEDIATE', W: 'WET' };
/** GREEN FLAG 띠 유지 (초). 실시간 엔진과 같은 추정값 */
const GREEN_SEC = 4;
/** 간격이 줄고 있는지 볼 때 비교하는 시점 (ms 전) */
const TREND_MS = 1000;
/** 지도 이름표 자리 계산 간격·앞서 돌려 보는 길이 (초) */
const LABEL_STEP = 0.5, LABEL_WARM = 10;

const empty = (now: number): OverlayVM => ({
  sessionTime: now,
  tower: { visible: false, lap: null, status: null, mode: 'interval', modeSetting: 'auto', modeTitle: null, rows: [], feature: null, clock: null, eliminationFrom: null, champ: null, battle: null },
  lapTimers: { columns: 1, slots: [], layout: 'quali' },
  sectorFlag: null, resultCard: null, liveSpeed: null, halo: null, driverId: null, topBanner: null, lapsToGo: null, timeNotice: null, lastLap: null, championship: null, corner: null,
  battleCard: null, batteryDuel: null, battleForecast: null, speedTrap: null, sessionInfo: null, trackMap: null, teamRadio: null, pitWindow: null, pitStopTimer: null, scPitLoss: null, fastestSectors: null,
  replay: null, texts: [], images: [],
});

/** 화면 비율이 다를 때 그래픽 상자를 붙일 쪽으로 미는 값 */
export function edgeShift(box: readonly [number, number, number, number], canvas: { w: number; h: number } | null | undefined): [number, number] {
  if (!canvas) return [0, 0];
  const dx = Math.max(0, (canvas.w - 1920) / 2), dy = Math.max(0, (canvas.h - 1080) / 2);
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2;
  return [cx < 640 ? -dx : cx > 1280 ? dx : 0, cy < 360 ? -dy : cy > 720 ? dy : 0];
}
const ANCHOR_X: Record<string, number> = { l: 0, r: 1 }, ANCHOR_Y: Record<string, number> = { t: 0, b: 1 };
/** 상자 안에서 기준점의 자리 (0–1) */
export const anchorAt = (a: Anchor): [number, number] => [ANCHOR_X[a[a.length - 1]!] ?? 0.5, ANCHOR_Y[a[0]!] ?? 0.5];

const P = (i: GraphicInstance, k: string): PropValue => i.props[k] ?? null;
const txt = (i: GraphicInstance, k: string): string => { const v = i.props[k]; return typeof v === 'string' ? v.trim() : ''; };
const num = (i: GraphicInstance, k: string): number | null => { const v = i.props[k]; return typeof v === 'number' ? v : null; };
const sec3 = (ms: number): string => `+${(ms / 1000).toFixed(3)}`;

export class OverlayBuilder {
  private roster: RosterSnapshot;
  private parts: Participant[] = [];
  private bridge!: RosterBridge;
  readonly map: TrackMapDirector;
  private legacy = new WeakMap<CommonRaceState, { rules: Rules; s: RaceState }>();
  /** 연속으로 부를 때(Manual) 클립마다 처음 고른 것 */
  private pins = new Map<string, unknown>();
  /** 지도 이름표 자리: 클립·시각별로 계산해 둔 것 */
  private labelMemo = new Map<string, LabelMemo>();
  private labelEpoch = 0;

  constructor(roster: RosterSnapshot, circuit: CircuitFile | null = null) {
    this.roster = roster;
    this.map = new TrackMapDirector(new CircuitRegistry());
    this.setRoster(roster);
    this.setCircuit(circuit);
  }

  setRoster(r: RosterSnapshot): void {
    this.roster = r;
    this.parts = participantsOf(r);
    this.bridge = new RosterBridge(this.parts, r.teams);
    this.legacy = new WeakMap();
    this.resetMemo();
  }
  setCircuit(c: CircuitFile | null): void { if (c) this.map.registry.importCircuit(structuredClone(c)); this.resetMemo(); }
  /** 데이터가 바뀌어 지난 시점을 다시 계산해야 할 때 */
  resetMemo(): void { this.pins.clear(); this.labelMemo.clear(); this.labelEpoch++; }
  /** 팀·이름 표를 이 로스터로 (프로세스에 하나뿐이라 모드가 켜질 때만) */
  install(): void { this.bridge.install(); }

  indexOf(e: EntryId): number | undefined { return this.bridge.index.get(e); }
  /** View Model의 팀 키 → 팀 (에셋 표를 만들 때) */
  teamKeys(): Map<string, string> { const m = new Map<string, string>(); for (const t of this.roster.teams) { const n = this.bridge.teamNumber.get(t.id); if (n !== undefined) m.set(t.id, this.bridge.teamInfos.get(n)!.key); } return m; }
  lastNameOf(e: EntryId): string { const k = this.bridge.nameKey.get(e); return k ? displaySurname(k) : ''; }
  get participants(): readonly Participant[] { return this.parts; }
  /** 사진을 찾는 열쇠: 성. 성이 같은 드라이버가 둘이면 참가 번호를 붙여 사진이 섞이지 않게 */
  photoKey(e: EntryId): string { const n = this.lastNameOf(e); return this.parts.some((p) => p.entryId !== e && this.lastNameOf(p.entryId) === n) ? `${n}#${e}` : n; }

  /** 공통 상태 → 기존 로직이 읽는 상태 (같은 상태는 한 번만 바꾼다) */
  private toLegacy(r: CommonRaceState, rules: Rules, elapsed?: Elapsed): RaceState {
    const hit = this.legacy.get(r);
    if (hit && hit.rules === rules) return hit.s;
    const s = this.bridge.toState(r, UID, rules, elapsed);
    this.placeInPit(r, s);
    this.legacy.set(r, { rules, s });
    return s;
  }
  /** 지도: 피트에 있는 차는 배운 피트레인 위에, 없으면 그 랩 거리의 트랙 위에 */
  private placeInPit(r: CommonRaceState, s: RaceState): void {
    const c = r.circuit ? this.map.registry.get(r.circuit.trackId) : null, o = c?.learned;
    if (!o) return;
    for (const car of s.cars) {
      if (!car.motion || !car.lap || car.lap.pitStatus === 0) continue;
      const b = Math.max(0, Math.min(o.bins - 1, Math.floor((car.lap.lapDistance / r.circuit!.length) * o.bins)));
      const [x, z, n] = o.pn[b]! > 0 ? [o.px[b]!, o.pz[b]!, o.pn[b]!] : [o.sx[b]!, o.sz[b]!, Math.max(1, o.n[b]!)];
      car.motion = { ...car.motion, worldPositionX: x / n || 1, worldPositionZ: z / n || 1 };
    }
  }

  // ───────── 대상 ─────────

  resolve(r: CommonRaceState, b: Binding | null, first: EntryId | null = null): EntryId | null {
    if (!b) return null;
    const cls = r.classification;
    const at = (i: number) => cls[i] ?? null;
    switch (b.kind) {
      case 'driver': return r.participants[b.entryId] ? b.entryId : null;
      case 'focus': return r.focusedDriver;
      case 'position': return at(b.n - 1);
      case 'ahead': { const i = first ? cls.indexOf(first) : -1; return i > 0 ? at(i - 1) : null; }
      case 'behind': { const i = first ? cls.indexOf(first) : -1; return i >= 0 ? at(i + 1) : null; }
    }
  }

  // ───────── 전체 ─────────

  build(r: CommonRaceState, items: readonly GraphicInstance[], ctx: BuildContext): BuildResult {
    const vm = empty(flicksToSec(r.now));
    const issues: Record<string, GraphicIssue> = {};
    const shown: string[] = [];
    const byLayer = new Map<LayerId, GraphicInstance[]>();
    for (const i of items) { const l = graphicDef(i.graphic).layer; (byLayer.get(l) ?? byLayer.set(l, []).get(l)!).push(i); }
    const live = new Set(items.map((i) => i.id));
    for (const k of this.pins.keys()) if (!live.has(k.split('|')[0]!)) this.pins.delete(k);

    const note = (i: GraphicInstance) => (code: IssueCode, field?: GraphicIssue['field']) => { issues[i.id] ??= { code, hidden: false, ...(field ? { field } : {}) }; };
    const attempt = <T>(i: GraphicInstance, fn: (b: Maker) => T): T | null => {
      try { const v = fn(new Maker(this, i.state ?? r, i, ctx, note(i))); shown.push(i.id); return v; }
      catch (e) { if (!(e instanceof Hide)) throw e; issues[i.id] = e.issue; return null; }
    };
    const order = (l: LayerId) => (byLayer.get(l) ?? []).sort((a, b) => b.z - a.z || b.start - a.start || (a.id < b.id ? 1 : -1));
    /** 한 자리에 하나: 위에 있는 것부터 그려 보고, 데이터가 없어 못 그리면 다음 것 */
    const one = <T>(l: LayerId, fn: (b: Maker) => T): T | null => {
      let out: T | null = null;
      for (const i of order(l)) { if (out !== null) { issues[i.id] = { code: 'covered', hidden: true }; continue; } out = attempt(i, fn); }
      return out;
    };
    /** 여러 개: 먼저 시작한 것부터 max개 */
    const many = <T>(l: LayerId, max: number, fn: (b: Maker, n: number) => T): T[] => {
      const keep = order(l).slice(0, max), out: T[] = [];
      for (const i of order(l).slice(max)) issues[i.id] = { code: 'covered', hidden: true };
      for (const i of keep.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))) { const v = attempt(i, (b) => fn(b, out.length)); if (v !== null) out.push(v); }
      return out;
    };
    const S = (l: LayerId) => graphicDef(l === 'texts' ? 'customText' : l === 'images' ? 'customImage' : l === 'lapTimers' ? 'lapTimer' : 'pitStopTimer').multi ?? 1;

    vm.tower = one('tower', (b) => b.tower()) ?? vm.tower;
    const towerUp = vm.tower.visible && !vm.tower.champ;
    const needTower = <T>(fn: (b: Maker) => T) => (b: Maker): T => (towerUp ? fn(b) : hide('needsTower'));
    const band = one('towerBand', needTower((b) => b.band()));
    if (band) vm.tower.status = band;
    const focus = one('towerFocus', needTower((b) => b.towerFocus(vm.tower)));
    if (focus) vm.tower = focus;
    const battle = one('towerBattle', needTower((b) => b.towerBattle(vm.tower)));
    if (battle) vm.tower = battle;

    vm.driverId = one('driverId', (b) => b.driverId());
    vm.topBanner = one('topBanner', (b) => b.banner());
    one('lapsToGo', (b) => { const v = b.lapsToGo(); if (b.i.graphic === 'timeNotice') vm.timeNotice = v; else vm.lapsToGo = v; return v; });
    vm.battleCard = one('battleCard', (b) => b.battleCard());
    vm.batteryDuel = one('batteryDuel', (b) => b.batteryDuel());
    vm.battleForecast = one('battleForecast', (b) => b.battleForecast());
    vm.liveSpeed = one('liveSpeed', (b) => b.liveSpeed());
    vm.halo = one('halo', (b) => b.halo());
    const slots = many('lapTimers', S('lapTimers'), (b, n) => b.lapTimer(n));
    if (slots.length) vm.lapTimers = { columns: slots.length, slots: slots.map((s) => s.vm), layout: slots[0]!.layout };
    vm.resultCard = one('resultCard', (b) => b.resultCard());
    vm.sectorFlag = one('sectorFlag', (b) => b.sectorFlag());
    vm.fastestSectors = one('fastestSectors', (b) => b.fastestSectors());
    vm.lastLap = one('lastLap', (b) => b.lastLap());
    vm.trackMap = one('trackMap', (b) => b.trackMap(vm.tower.battle?.carIndexes ?? [], this.labelEpoch));
    vm.corner = one('corner', (b) => b.corner());
    const pits = many('pitStopTimer', S('pitStopTimer'), (b) => b.pitStopTimer());
    vm.pitStopTimer = pits.length ? pits : null;
    vm.pitWindow = one('pitWindow', (b) => b.pitWindow());
    vm.scPitLoss = one('scPitLoss', (b) => { if (pits.length) return hide('covered'); const v = num(b.i, 'seconds'); return v === null ? hide('noText') : { id: b.i.id, value: `+${v}s` }; });
    vm.championship = one('championship', (b) => b.championship());
    vm.speedTrap = one('speedTrap', (b) => b.speedTrap());
    vm.sessionInfo = one('sessionInfo', (b) => b.sessionInfo());
    vm.teamRadio = one('teamRadio', (b) => b.teamRadio());
    vm.replay = one('replay', (b) => ({ id: b.i.id, text: txt(b.i, 'text') || 'REPLAY' }));
    vm.texts = many('texts', S('texts'), (b) => b.text());
    vm.images = many('images', S('images'), (b) => { const url = assetUrl(txt(b.i, 'image')); return url ? { id: b.i.id, url, width: num(b.i, 'width') ?? 400, anim: P(b.i, 'anim') as CustomTextVM['anim'], spot: b.spot() } : hide('noImage'); });
    this.place(vm, items, shown, ctx);
    return { vm, shown, issues };
  }

  /** 옮기거나 흐리게 한 그래픽의 자리. 같은 요소를 함께 쓰는 그래픽(랩 타이머 칸 등)은 먼저 시작한 것을 따른다 */
  private place(vm: OverlayVM, items: readonly GraphicInstance[], shown: readonly string[], ctx: BuildContext): void {
    const on = new Set(shown);
    const layers: Record<string, PlaceVM> = {};
    for (const i of [...items].sort((a, b) => a.start - b.start)) {
      const def = graphicDef(i.graphic);
      if (!on.has(i.id) || def.layer === 'texts' || def.layer === 'images') continue;
      const [ex, ey] = edgeShift(def.box, ctx.canvas), t = i.transform ?? null, [ax, ay] = anchorAt(t?.anchor ?? 'tl');
      const p: PlaceVM = { x: ex + (t?.x ?? 0), y: ey + (t?.y ?? 0), scale: t?.scale ?? 1, opacity: (t?.opacity ?? 1) * (i.fade ?? 1), ox: def.box[0] + def.box[2] * ax, oy: def.box[1] + def.box[3] * ay };
      if (!p.x && !p.y && p.scale === 1 && p.opacity === 1) continue;
      for (const id of def.sel) layers[id] ??= p;
    }
    if (Object.keys(layers).length) vm.layers = layers;
  }

  /** 상태에 '지금 나가는 그래픽'과 배틀을 적어 넣는다 (공통 Race State의 graphicVisibility·battleState) */
  annotate(r: CommonRaceState, items: readonly GraphicInstance[], out: BuildResult): CommonRaceState {
    const on = new Set(out.shown);
    const graphicVisibility: Record<string, boolean> = {};
    let battleState: BattleState | null = null;
    for (const i of items) {
      graphicVisibility[i.graphic] = graphicVisibility[i.graphic] || on.has(i.id);
      if (!on.has(i.id) || graphicDef(i.graphic).targets !== 2 || graphicDef(i.graphic).category !== 'battle') continue;
      const a = this.resolve(r, i.bind), b = this.resolve(r, i.bind2, a);
      if (a && b) { const rear = r.classification.indexOf(a) > r.classification.indexOf(b) ? a : b; battleState = { entries: [a, b], gapMs: numOf(r.driverStates[rear]?.interval), sourceId: i.id }; }
    }
    return { ...r, graphicVisibility, battleState };
  }

  // Maker가 쓰는 내부 통로
  legacyOf(r: CommonRaceState, ctx: BuildContext): RaceState { return this.toLegacy(r, ctx.rules, ctx.elapsed); }
  get snapshot(): RosterSnapshot { return this.roster; }
  pin<T>(key: string, fresh: () => T): T { if (!this.pins.has(key)) this.pins.set(key, fresh()); return this.pins.get(key) as T; }
  labels(key: string, make: () => LabelMemo): LabelMemo {
    const hit = this.labelMemo.get(key);
    if (hit) return hit;
    const v = make();
    this.labelMemo.set(key, v);
    if (this.labelMemo.size > 400) this.labelMemo.delete(this.labelMemo.keys().next().value!);
    return v;
  }
}

/** 그래픽 하나를 만드는 동안 쓰는 도구 */
class Maker {
  readonly b: OverlayBuilder;
  readonly r: CommonRaceState;
  readonly i: GraphicInstance;
  readonly ctx: BuildContext;
  /** 보이기는 하지만 일부가 비었을 때 */
  readonly note: (code: IssueCode, field?: GraphicIssue['field']) => void;
  private readonly s: RaceState;

  constructor(b: OverlayBuilder, r: CommonRaceState, i: GraphicInstance, ctx: BuildContext, note: Maker['note']) { this.b = b; this.r = r; this.i = i; this.ctx = ctx; this.note = note; this.s = b.legacyOf(r, ctx); }

  // ── 읽기
  private cells(e: EntryId): DriverCells { return this.r.driverStates[e] ?? {}; }
  private n(e: EntryId, k: FieldKey): number | null { return numOf(this.cells(e)[k]); }
  private pos(e: EntryId): number { return this.r.classification.indexOf(e) + 1; }
  private elapsed: Elapsed = (a, z) => (this.ctx.elapsed ? this.ctx.elapsed(a, z) : flicksToMs(z - a));
  private since(t: Flicks | undefined): number { return t === undefined ? Infinity : this.elapsed(t, this.r.now); }
  /** 글자·그림의 자리 (정하지 않으면 화면 가운데) */
  spot(): SpotVM { const t = this.i.transform; return { x: t?.x ?? 960, y: t?.y ?? 540, scale: t?.scale ?? 1, opacity: (t?.opacity ?? 1) * (this.i.fade ?? 1), anchor: t?.anchor ?? 'c' }; }
  private get practice(): boolean { return sessionKindOf(numOf(this.r.session.sessionType)) === 'practice'; }
  private first(): EntryId { return this.b.resolve(this.r, this.i.bind) ?? hide('noDriver'); }
  /** 두 대상. 앞 순위가 먼저 */
  private pair(): [EntryId, EntryId] {
    const a = this.first(), b = this.b.resolve(this.r, this.i.bind2, a) ?? hide('noDriver');
    if (a === b) hide('noDriver');
    return this.pos(a) < this.pos(b) ? [a, b] : [b, a];
  }
  private car(e: EntryId): CarState { const k = this.b.indexOf(e); return (k === undefined ? undefined : this.s.cars[k]) ?? hide('noDriver'); }
  private who(e: EntryId) {
    const p = this.car(e).participant ?? hide('noDriver');
    const last = displaySurname(p.name), team = teamInfo(p.teamId);
    return { position: this.pos(e), firstName: firstName(p.name, last), lastName: last, teamName: (team.cardName ?? team.name).toUpperCase(), teamKey: team.key, teamColor: team.color, raceNumber: p.raceNumber };
  }
  private letter(e: EntryId): TyreLetter | null { const v = strOf(this.cells(e).tyre); return v === null ? null : (v as TyreLetter); }
  private id(...e: EntryId[]): string { return [this.i.id, ...e].join(':'); }
  /** 간격이 조금 전보다 줄었는지(-1)·늘었는지(1). 모르면 null */
  private trend(e: EntryId, k: 'interval' | 'gap'): 1 | -1 | null {
    const now = this.n(e, k);
    if (now === null) return null;
    const key = `${this.i.id}|tr|${e}|${k}`;
    if (this.ctx.stateAt) {
      const before = this.ctx.stateAt(this.r.now - msToFlicks(TREND_MS));
      // 그사이 순위가 바뀌었으면 누구와의 간격인지가 달라서 비교하지 않는다
      if (!before || before.classification.join() !== this.r.classification.join()) return null;
      const was = numOf(before.driverStates[e]?.[k]);
      return was === null || Math.abs(was - now) < 1 ? null : now < was ? -1 : 1;
    }
    const m = this.b.pin(key, () => ({ v: now, d: null as 1 | -1 | null }));
    if (Math.abs(now - m.v) >= 1) { m.d = now < m.v ? -1 : 1; m.v = now; }
    return m.d;
  }
  /** 클립이 시작할 때의 상태 (없으면 지금) */
  private atStart(): CommonRaceState { return this.ctx.stateAt?.(this.i.start) ?? this.r; }

  // ── 순위표

  tower(): TowerVM {
    const g = this.i.graphic;
    if (!this.r.classification.length) hide('noDriver');
    const mode: TowerModeSetting = g === 'qualiTower' ? 'qualifying' : g === 'timingTower' ? (P(this.i, 'mode') as TowerModeSetting) : 'auto';
    const t = this.baseTower(mode);
    if (g === 'champTower') { t.champ = this.champTower(); t.status = null; return t; }
    if (P(this.i, 'band') !== false) t.status = this.autoBand();
    return t;
  }

  private baseTower(mode: TowerModeSetting): TowerVM {
    const r = this.r;
    const ix = (e: EntryId) => this.b.indexOf(e)!;
    const warned = new Set<number>(), investigating = new Set<number>();
    for (const e of r.classification) {
      const c = this.cells(e);
      if ((numOf(c.warnings) ?? 0) > 0 && this.since(c.warnings?.t) < WARNING_BADGE_MS) warned.add(ix(e));
      if (strOf(c.investigation) === 'investigating') investigating.add(ix(e));
    }
    const t = buildTower(this.s, { mode, highlightCarIndex: null }, warned, null, { investigating, hidden: new Set() });
    t.status = null;
    const all = r.classification.filter((e) => this.b.indexOf(e) !== undefined);
    t.rows = t.rows.map((row, k) => this.maskRow(row, all[k]!, all[k - 1] ?? null, t));
    if (t.clock && numOf(r.session.timeLeft) === null) { t.clock = { ...t.clock, text: '' }; this.note('noData', 'timeLeft'); }
    return this.windowed(t);
  }

  /** 공통 상태에 없는 값은 비운다 */
  private maskRow(row: TowerRowVM, e: EntryId, ahead: EntryId | null, t: TowerVM): TowerRowVM {
    const c = this.cells(e);
    const out: TowerRowVM = { ...row };
    if (row.out) { if (statusOf(c) === 'dns') { out.outLabel = 'DNS'; out.value = { kind: 'text', text: 'DNS' }; } return out; }
    if (out.tyre && (strOf(c.tyre) === null || out.tyre.letter === '?')) out.tyre = null;
    if (row.value.kind === 'pit') return out;
    const none: RowValue = { kind: 'none' };
    const down = numOf(c.lapsDown) ?? 0;
    const gap = (laps: number, ms: number | null): RowValue => (laps >= 1 ? { kind: 'lapped', text: formatLapped(laps), laps } : ms === null ? none : { kind: 'gap', text: formatGap(ms), seconds: ms / 1000 });
    switch (t.mode) {
      case 'interval': if (row.position > 1) out.value = gap(ahead ? down - (numOf(this.cells(ahead).lapsDown) ?? 0) : 0, numOf(c.interval)); break;
      case 'leader': if (row.position > 1) out.value = gap(down, numOf(c.gap)); break;
      case 'currentTyre': if (strOf(c.tyre) === null) out.value = none; break;
      case 'startingTyres': if (strOf(c.startTyre) === null) out.value = none; break;
      case 'pitStops': if (numOf(c.pitStops) === null) out.value = none; break;
      default: break;
    }
    return out;
  }

  /** 화면에 다 들어가지 않는 참가 대수: 위에서부터 자르거나, 비추는 차가 보이게 민다 */
  private windowed(t: TowerVM): TowerVM {
    const max = num(this.i, 'rows') ?? 22;
    if (t.rows.length <= max) return t;
    const follow = P(this.i, 'overflow') === 'follow' && this.r.focusedDriver ? t.rows.findIndex((x) => x.carIndex === this.b.indexOf(this.r.focusedDriver!)) : -1;
    // 선두는 늘 남기고, 나머지 칸이 비추는 차를 가운데에 두게
    const body = max - 1, from = follow < 0 ? 1 : Math.max(1, Math.min(t.rows.length - body, follow - Math.floor(body / 2)));
    return { ...t, rows: [t.rows[0]!, ...t.rows.slice(from, from + body)], eliminationFrom: from === 1 ? t.eliminationFrom : null };
  }

  private autoBand(): StatusBandVM | null {
    const r = this.r, flag = strOf(r.session.flag), sc = strOf(r.session.safetyCar) ?? 'none';
    const B = (kind: StatusBandVM['kind'], label: string, sublabel: string | null, estimated = false): StatusBandVM => ({ kind, label, sublabel, estimated });
    if (flag === 'red') return B('redFlag', 'RED FLAG', 'SESSION STOPPED');
    if (sc === 'formation') return B('formationLap', 'FORMATION LAP', null);
    if (sc.startsWith('sc')) return sc === 'sc' ? B('safetyCar', 'SAFETY CAR', null) : B('safetyCarEnding', 'SAFETY CAR', 'ENDING');
    if (sc.startsWith('vsc')) return sc === 'vsc' ? B('vsc', 'VIRTUAL SAFETY CAR', null) : B('vscEnding', 'VIRTUAL SAFETY CAR', 'ENDING');
    if (r.marshalZones.length) {
      const starts = r.circuit ? this.b.map.registry.get(r.circuit.trackId)?.learned?.marshalStarts ?? [] : [];
      const secs = yellowSectors(r, starts);
      // 더블 옐로 표기는 중계에서 아직 재지 못했다 (추정)
      const dbl = r.marshalZones.some((z) => z.flag === 'doubleYellow');
      return B('yellowFlag', dbl ? 'DOUBLE YELLOW' : 'YELLOW FLAG', secs.length ? secs.map((n) => `SECTOR ${n}`).join(' · ') : null, dbl);
    }
    if (flag === 'green' && this.since(r.session.flag?.t) < GREEN_SEC * 1000) return B('greenFlag', 'GREEN FLAG', 'TRACK CLEAR');
    return null;
  }

  band(): StatusBandVM {
    const ending = P(this.i, 'phase') === 'ending';
    switch (this.i.graphic) {
      case 'safetyCarBand': return { kind: ending ? 'safetyCarEnding' : 'safetyCar', label: 'SAFETY CAR', sublabel: ending ? 'ENDING' : null, estimated: false };
      case 'vscBand': return { kind: ending ? 'vscEnding' : 'vsc', label: 'VIRTUAL SAFETY CAR', sublabel: ending ? 'ENDING' : null, estimated: false };
      case 'redFlagBand': return { kind: 'redFlag', label: 'RED FLAG', sublabel: 'SESSION STOPPED', estimated: false };
      default: { const dbl = P(this.i, 'double') === true; return { kind: 'yellowFlag', label: dbl ? 'DOUBLE YELLOW' : 'YELLOW FLAG', sublabel: txt(this.i, 'where').toUpperCase() || null, estimated: dbl }; }
    }
  }

  towerFocus(t: TowerVM): TowerVM {
    const e = this.first(), k = this.b.indexOf(e)!, w = this.who(e);
    const row = t.rows.find((x) => x.carIndex === k);
    if (!row || row.out) hide('noDriver');
    return { ...t, rows: t.rows.map((x) => (x.carIndex === k ? { ...x, highlighted: true } : x)), feature: P(this.i, 'card') === false || t.status ? null : { carIndex: k, photoName: this.b.photoKey(e), raceNumber: w.raceNumber, teamColor: w.teamColor, reason: 'highlight' } };
  }

  towerBattle(t: TowerVM): TowerVM {
    const [a, b] = this.pair();
    if (t.status) hide('statusBand');
    const cls = this.r.classification, i = cls.indexOf(a);
    if (cls.indexOf(b) !== i + 1 || isOut(this.cells(b))) hide('notAdjacent');
    const gaps = [this.n(b, 'interval')];
    if (gaps[0] === null) hide('noData', 'interval');
    const c3 = P(this.i, 'count') === '3' ? cls[i + 2] : undefined;
    const third = c3 && !isOut(this.cells(c3)) ? this.n(c3, 'interval') : null;
    if (P(this.i, 'count') === '3' && third === null) this.note(c3 ? 'noData' : 'noDriver', 'interval');
    const cars = third === null ? [a, b] : [a, b, c3!];
    if (third !== null) gaps.push(third);
    // 배틀은 간격 표시일 때만 얹힌다: 다른 표시면 간격으로 바꾼다
    const base = t.mode === 'interval' || t.mode === 'leader' ? t : { ...this.baseTowerLike(t) };
    const from = base.rows.findIndex((x) => x.carIndex === this.b.indexOf(a));
    if (from < 0) hide('notAdjacent');
    const battle: TowerBattleVM = { title: `BATTLE FOR ${ordinal(i + 1)}`, from, count: cars.length, carIndexes: cars.map((e) => this.b.indexOf(e)!), gaps: gaps.map((g) => sec3(g!)), colors: cars.slice(1).map((e) => this.who(e).teamColor) };
    return { ...base, battle, feature: null, ...(from === 0 ? { modeTitle: battle.title } : {}) };
  }
  private baseTowerLike(t: TowerVM): TowerVM {
    const x = this.baseTower('interval');
    const lit = new Set(t.rows.filter((q) => q.highlighted).map((q) => q.carIndex));
    return { ...x, status: t.status, rows: x.rows.map((q) => (lit.has(q.carIndex) ? { ...q, highlighted: true } : q)) };
  }

  private champTower(): ChampTowerVM {
    const live = P(this.i, 'live') === true, ro = this.b.snapshot;
    const info = (teamId: string | null) => { const t = teamId === null ? undefined : ro.teams.find((x) => x.id === teamId); return { key: t ? this.b.teamKeys().get(t.id) ?? null : null, color: t?.color ?? null, team: t }; };
    if (P(this.i, 'table') === 'constructors') {
      const rows = teamStandings(this.r, ro, live);
      if (!rows.length) hide('noPoints');
      return { kind: 'constructors', title: ["CONSTRUCTORS'", 'CHAMPIONSHIP'], rows: rows.slice(0, 11).map((x, k) => { const t = info(x.teamId); return { position: k + 1, name: (t.key && CHAMP_TEAM_NAME[t.key]) || broadcastText(t.team!.longName || t.team!.name), teamKey: t.key, teamColor: t.color, points: pointsText(x.total) }; }) };
    }
    const rows = driverStandings(this.r, ro, live);
    if (!rows.length) hide('noPoints');
    return { kind: 'drivers', title: ["DRIVERS'", 'CHAMPIONSHIP'], rows: rows.slice(0, 22).map((x, k) => { const t = info(x.teamId); return { position: k + 1, name: x.entryId ? this.b.lastNameOf(x.entryId) : broadcastText(x.lastName), teamKey: t.key, teamColor: t.color, points: pointsText(x.total) }; }) };
  }

  // ── 드라이버

  driverId(): DriverIdVM {
    const e = this.first(), w = this.who(e);
    const { raceNumber: _n, ...base } = w, info = this.idInfo(e);
    // 앞차와의 간격 모양은 두 차의 이름·순위를 처음 그릴 때 정한다: 앞차나 순위가 바뀌면 새 자막으로 (이전 차가 남지 않게)
    const pair = info?.kind === 'duel' ? `:${this.r.classification[this.pos(e) - 2]}:${this.pos(e)}` : '';
    return { id: this.id(e) + pair, ...base, info };
  }
  private idInfo(e: EntryId): DriverIdInfo | null {
    const want = P(this.i, 'info') as string, w = this.who(e), k = this.b.indexOf(e)!;
    const letter = this.letter(e), ahead = this.r.classification[this.pos(e) - 2] ?? null;
    const build = (kind: string): DriverIdInfo | null => {
      switch (kind) {
        case 'number': return w.raceNumber > 0 ? { kind: 'number', raceNumber: w.raceNumber } : null;
        case 'leader': return { kind: 'leader' };
        case 'tyre': return letter === null ? (this.note('noData', 'tyre'), null) : { kind: 'tyre', compound: FULL_TYRE[letter] ?? tyreLabel(letter), ageLaps: this.n(e, 'tyreAge') };
        case 'story': { const g = this.n(e, 'grid'); return g === null ? (this.note('noData', 'grid'), null) : { kind: 'story', started: ordinal(g), now: ordinal(this.pos(e)), raceNumber: w.raceNumber || undefined }; }
        case 'pole': { const b = this.n(e, 'bestLap'); return b === null ? (this.note('noData', 'bestLap'), null) : { kind: 'pole', time: formatLapTime(b), tyre: letter === null ? null : tyreLabel(letter) }; }
        case 'duel': {
          const iv = this.n(e, 'interval');
          if (!ahead || iv === null) { this.note(ahead ? 'noData' : 'noDriver', 'interval'); return null; }
          const { raceNumber: _x, ...a } = this.who(ahead);
          const d = this.trend(e, 'interval');
          return { kind: 'duel', value: sec3(iv), trend: d === null ? null : d > 0 ? 'up' : 'down', ahead: a };
        }
        default: return null;
      }
    };
    if (want !== 'auto') return want === 'none' ? null : build(want);
    // 자동: 처음 고른 칸 종류를 클립이 끝날 때까지 유지하고 값만 새로 쓴다 (실시간 소개 자막과 같다)
    const choose = (r: CommonRaceState) => this.safeInfo(r, k);
    const kind = this.ctx.stateAt ? choose(this.atStart())?.kind : this.b.pin(`${this.i.id}|info|${e}`, () => choose(this.r)?.kind);
    if (!kind) return null;
    return build(kind) ?? choose(this.r);
  }
  /** 기존 규칙(driverIdInfo)에 모르는 값을 0으로 넘기지 않는다 */
  private safeInfo(r: CommonRaceState, k: number): DriverIdInfo | null {
    const info = driverIdInfo(this.b.legacyOf(r, this.ctx), k);
    return info?.kind === 'gap' ? { ...info, tyre: info.tyre && info.tyre !== '-' ? info.tyre : null } : info;
  }

  liveSpeed(): LiveSpeedVM {
    const e = this.first(), gauge = this.gauge(e);
    if (this.n(e, 'speed') === null) hide('noData', 'speed');
    const h = P(this.i, 'header');
    return { id: this.id(e), gauge, header: h === 'live' ? 'live' : h === 'name' || this.i.age >= LIVE_SPEED.nameAfterMs ? 'name' : 'live' };
  }

  private gauge(e: EntryId) {
    const car = this.car(e);
    const g = gaugeOf(car.telemetry ? car : { ...car, telemetry: { speed: 0, throttle: 0, steer: 0, brake: 0, gear: 0, engineRPM: 0, drs: 0, revLightsPercent: 0 } })!;
    const miss = (['speed', 'throttle', 'brake', 'gear', 'rpm'] as const).filter((k) => this.n(e, k) === null);
    const ers = this.n(e, 'ers');
    if (miss.length) this.note('noData', miss[0]);
    return { ...g, ers: ers === null ? null : Math.max(0, Math.min(1, ers / 100)), recharge: null, deploy: null, aero: this.ctx.rules === 'aero2026' && this.n(e, 'aero') !== null ? g.aero : null, overtake: this.n(e, 'overtakeMode') === null ? null : g.overtake, ...(miss.length ? { missing: [...miss] } : {}) };
  }

  halo(): HaloVM {
    const e = this.first(), g = this.gauge(e), car = this.car(e);
    const has = (['speed', 'throttle', 'brake', 'gear', 'rpm', 'ers'] as const).some((k) => this.n(e, k) !== null);
    if (!has) hide('noData', 'speed');
    const h = haloOf(this.s, car, g);
    const tr = (x: 1 | -1 | null) => (x === null ? null : x < 0 ? 'closing' as const : 'growing' as const);
    const iv = this.n(e, 'interval'), next = this.r.classification[this.pos(e)] ?? null;
    const bv = next && !isOut(this.cells(next)) ? this.n(next, 'interval') : null;
    h.id = this.id(e);
    h.pair.gap = h.pair.ahead && iv !== null ? `-${(iv / 1000).toFixed(3)}` : null;
    h.pair.gapTrend = h.pair.gap ? tr(this.trend(e, 'interval')) : null;
    if (h.pair.behind && (!next || isOut(this.cells(next)))) h.pair.behind = null;
    h.pair.behindGap = h.pair.behind && bv !== null ? sec3(bv) : null;
    h.pair.behindTrend = h.pair.behindGap && next ? tr(this.trend(next, 'interval')) : null;
    const placed = this.n(e, 'trackPos') !== null;
    if (placed) { this.b.map.resetHalo(); h.turn = this.b.map.haloTurn(this.s, this.b.indexOf(e)!); } else h.turn = null;
    if (P(this.i, 'style') === 'halo2') {
      const low = haloLowerOf(this.s, car, g, this.b.map.outlinePath(this.s));
      const run = lapRunOf(this.r, e, this.elapsed, splitHold(this.practice), 5000), gap = this.n(e, 'gap');
      const F = (v: number | null) => (v === null ? null : v >= 60_000 ? formatLapTime(v) : (v / 1000).toFixed(3));
      const clock = this.n(e, 'lapTime'), done = (run?.secs[0] ?? 0) + (run?.secs[1] ?? 0);
      const times = run ? run.secs.map(F) : [null, null, null];
      const running = run && run.phase !== 'finished' && clock !== null ? F(Math.max(0, clock - done)) : null;
      const at = run && run.phase !== 'finished' ? (run.secs[1] !== null ? 2 : run.secs[0] !== null ? 1 : 0) : null;
      if (at !== null && running) times[at] = running;
      h.lower = {
        ...low, aero: g.ers, ersMode: this.cells(e).ersMode?.v === undefined || this.cells(e).ersMode?.v === null ? null : low.ersMode,
        gapToLeader: this.pos(e) === 1 ? 'LEADER' : gap === null ? null : `${sec3(gap)}s`, gapTrend: this.pos(e) > 1 && gap !== null ? tr(this.trend(e, 'gap')) : null,
        sectorStatus: run ? sectorStatuses(this.r, e, run) : ['none', 'none', 'none'], sectorTime: running, sectorTimes: times, ...(placed ? {} : { sector: at ?? 0, sectorFrac: 0 }),
        drs: this.ctx.rules === 'drs' ? { allowed: numOf(this.r.session.drs) === 1, open: this.n(e, 'aero') === 1 } : null, mini: null,
      };
    }
    return h;
  }

  teamRadio() {
    const e = this.first(), w = this.who(e), q = txt(this.i, 'quote').slice(0, TEAM_RADIO.maxQuote).toUpperCase();
    return { id: this.id(e), lastName: w.lastName, raceNumber: w.raceNumber, teamKey: w.teamKey, teamColor: w.teamColor, quote: q || null, expanded: q !== '' && this.i.age >= TEAM_RADIO.expandAfterMs };
  }

  speedTrap() {
    const rows = this.r.classification.map((e) => ({ e, v: this.n(e, 'trapSpeed') })).filter((x): x is { e: EntryId; v: number } => x.v !== null).sort((a, b) => b.v - a.v).slice(0, SPEED_TRAP.rows);
    if (!rows.length) hide('noData', 'trapSpeed');
    return { id: this.i.id, rows: rows.map(({ e, v }, k) => { const w = this.who(e); return { rank: k + 1, lastName: w.lastName, teamKey: w.teamKey, teamColor: w.teamColor, kph: v.toFixed(1), mph: (v * 0.621371).toFixed(1) }; }) };
  }

  // ── 배틀

  battleCard(): BattleCardVM {
    const [a, b] = this.pair();
    const speeds = P(this.i, 'style') === 'speeds' ? ([this.n(a, 'speed'), this.n(b, 'speed')] as [number | null, number | null]) : null;
    if (speeds && speeds[0] === null && speeds[1] === null) hide('noData', 'speed');
    return { id: this.id(a, b), cars: [this.who(a), this.who(b)], ...(speeds ? { speeds: [speeds[0] === null ? null : Math.round(speeds[0]), speeds[1] === null ? null : Math.round(speeds[1])] } : {}) };
  }

  batteryDuel(): BatteryDuelVM {
    const [a, b] = this.pair();
    if (this.n(a, 'ers') === null && this.n(b, 'ers') === null) hide('noData', 'ers');
    const one = (e: EntryId): BatteryDuelVM['cars'][0] => {
      const { raceNumber: _n, ...w } = this.who(e);
      const ers = this.n(e, 'ers'), ot = this.n(e, 'overtakeMode'), thr = this.n(e, 'throttle');
      if (ers === null) this.note('noData', 'ers');
      return { ...w, battery: ers === null ? null : Math.round(ers), boost: thr !== null && thr > 90 && ot !== 1 && (ers ?? 0) > 5, overtake: ot === null ? null : ot === 1 ? 'active' : 'none' };
    };
    return { id: this.id(a, b), cars: [one(a), one(b)] };
  }

  battleForecast() {
    const [a, b] = this.pair();
    const iv = this.n(b, 'interval');
    if (this.pos(b) !== this.pos(a) + 1) hide('notAdjacent');
    if (iv === null) hide('noData', 'interval');
    const one = (e: EntryId) => { const { raceNumber: _n, teamName: _t, ...w } = this.who(e); return w; };
    return { id: this.id(a, b), position: this.pos(a), laps: num(this.i, 'laps') ?? 1, gap: `${sec3(iv!)}s`, cars: [one(a), one(b)] as [ReturnType<typeof one>, ReturnType<typeof one>], intro: this.i.age < RACE_GRAPHICS.forecastIntroMs };
  }

  // ── 기록

  lapTimer(n: number): { vm: LapTimerSlotVM; layout: LapTimersVM['layout'] } {
    const e = this.first(), w = this.who(e);
    const want = P(this.i, 'layout'), practice = want === 'auto' ? this.practice : want === 'practice';
    const hold = splitHold(practice);
    const run = P(this.i, 'source') === 'clip'
      ? lapRunTyped(this.i.age, { startMs: num(this.i, 'startMs') ?? 0, s1: num(this.i, 's1'), s2: num(this.i, 's2'), lapMs: num(this.i, 'lapMs') }, hold)
      : lapRunOf(this.r, e, this.elapsed, hold, 4000) ?? hide('noData', 'lapTime');
    const base = { id: this.id(e, run.lapKey.startsWith('f') ? `r${run.lapKey.slice(1)}` : run.lapKey), carIndex: this.b.indexOf(e)!, column: n, name: w.lastName, teamColor: w.teamColor, teamKey: w.teamKey, tyre: this.letter(e), position: w.position };
    // 랩이 끝나 새 랩이 시작돼도 같은 칸이 이어지게: id는 드라이버까지만
    base.id = this.id(e);
    return { vm: lapSlotVM(this.r, e, run, base, practice, (x) => this.b.lastNameOf(x)), layout: practice ? 'practice' : 'quali' };
  }

  resultCard(): ResultCardVM {
    const e = this.first(), { raceNumber: _n, ...w } = this.who(e);
    const mine = this.n(e, 'bestLap') ?? hide('noData', 'bestLap');
    const rank = this.r.classification.map((x) => ({ x, ms: this.n(x, 'bestLap') })).filter((q): q is { x: EntryId; ms: number } => q.ms !== null).sort((a, b) => a.ms - b.ms);
    const position = rank.findIndex((q) => q.x === e) + 1;
    const cutoff = eliminationCutoff(qualiStage(numOf(this.r.session.sessionType) ?? undefined), this.r.classification.length);
    const eliminated = cutoff !== null && position > cutoff;
    const targetPos = eliminated ? cutoff! : position === 1 ? 2 : 1;
    const target = rank[targetPos - 1];
    const letter = this.letter(e);
    const d = target ? mine - target.ms : null;
    return {
      id: this.id(e), ...w, position, eliminated, gap: d === null ? null : { text: `${formatDelta(d)}s`, faster: d < 0 },
      note: txt(this.i, 'note') ? broadcastText(txt(this.i, 'note')) : target ? `GAP TO ${ordinal(targetPos)} · ${this.b.lastNameOf(target.x)}` : 'PROVISIONAL P1', tyre: letter === null ? null : { letter, label: tyreLabel(letter) },
    };
  }

  sectorFlag() {
    const e = this.first(), w = this.who(e), n = Number(P(this.i, 'sector')) as 1 | 2 | 3;
    const ms = num(this.i, 'ms') ?? this.sectorOf(e, n) ?? hide('noData', `s${n}` as FieldKey);
    return { id: this.id(e, String(n)), sector: n, time: formatLapTime(ms, 3), name: w.lastName, teamColor: w.teamColor, raceNumber: w.raceNumber, expanded: this.i.age >= QUALI_GRAPHICS.sectorExpandAfterMs };
  }
  /** 그 섹터의 가장 좋은 기록 (이력 + 지금 칸) */
  private sectorOf(e: EntryId, n: 1 | 2 | 3): number | null {
    const k = `s${n}` as 's1' | 's2' | 's3';
    let best = this.n(e, k) ?? Infinity;
    for (const l of this.r.laps[e] ?? []) if (l.valid && l[k] !== null) best = Math.min(best, l[k]!);
    return Number.isFinite(best) ? best : null;
  }

  fastestSectors() {
    const rows = ([1, 2, 3] as const).map((n) => {
      let b: { e: EntryId; ms: number } | null = null;
      for (const e of this.r.classification) { const ms = this.sectorOf(e, n); if (ms !== null && (!b || ms < b.ms)) b = { e, ms }; }
      const w = b ? this.who(b.e) : null;
      return { sector: n, time: b ? formatLapTime(b.ms) : null, lastName: w?.lastName ?? null, raceNumber: w?.raceNumber ?? null, teamColor: w?.teamColor ?? null };
    });
    if (rows.every((x) => x.time === null)) hide('noData', 's1');
    return { id: this.i.id, expanded: this.i.age >= FASTEST_SECTORS.expandAfterMs, rows };
  }

  lastLap(): LastLapCompareVM {
    const [a, b] = this.pair();
    const split = (e: EntryId): LapSplits | null => {
      const list = (this.r.laps[e] ?? []).filter((l) => l.ms !== null && l.s1 !== null && l.s2 !== null && l.s3 !== null), l = list[list.length - 1];
      if (l) return { lapNum: l.lap ?? 0, s1: l.s1!, s2: l.s2!, s3: l.s3!, lapMs: l.ms! };
      const [s1, s2, s3] = [this.n(e, 's1'), this.n(e, 's2'), this.n(e, 's3')];
      return s1 !== null && s2 !== null && s3 !== null ? { lapNum: 0, s1, s2, s3, lapMs: this.n(e, 'lastLap') ?? s1 + s2 + s3 } : null;
    };
    const A = split(a) ?? hide('noData', 's1'), B = split(b) ?? hide('noData', 's1');
    const [ca, cb] = compareCells(A, B);
    const lap = A.lapNum || B.lapNum || Math.max(0, (this.n(a, 'lap') ?? 1) - 1);
    const row = (e: EntryId, cells: typeof ca) => { const w = this.who(e); return { position: w.position, lastName: w.lastName, teamKey: w.teamKey, teamColor: w.teamColor, tyre: this.letter(e), cells }; };
    return { id: this.id(a, b), lap, rows: [row(a, ca), row(b, cb)] };
  }

  // ── 상단 배너

  banner(): TopBannerVM {
    const g = this.i.graphic;
    const up = (k: string) => broadcastText(txt(this.i, k));
    const person = (e: EntryId) => { const w = this.who(e); return { firstName: w.firstName, lastName: w.lastName, teamKey: w.teamKey, teamColor: w.teamColor }; };
    const rc = (id: string, label: 'RACE CONTROL' | 'FIA STEWARDS', title: string, detail: string, tab: 'investigation' | 'penalty' | null = null): TopBannerVM => ({ kind: 'raceControl', id, label, title, detail: detail || null, tab });
    switch (g) {
      case 'leaderBanner': { const e = this.first(), w = this.who(e); return { kind: 'leader', id: this.id(e), name: w.lastName, photoName: this.b.photoKey(e), teamColor: w.teamColor, raceNumber: w.raceNumber }; }
      case 'fastestLap': {
        const e = this.first();
        const ms = num(this.i, 'ms') ?? (strOf(this.r.session.fastestLapEntry) === e ? numOf(this.r.session.fastestLapMs) : null) ?? this.n(e, 'bestLap') ?? hide('noData', 'bestLap');
        return { kind: 'fastestLap', id: this.id(e), ...person(e), time: formatLapTime(ms) };
      }
      case 'raceControl': {
        const title = up('title'), tab = P(this.i, 'tab');
        if (!title) hide('noText');
        return rc(this.i.id, P(this.i, 'label') as 'RACE CONTROL', title, up('detail'), tab === 'none' ? null : (tab as 'investigation' | 'penalty'));
      }
      case 'investigation': {
        const a = this.i.bind ? this.first() : null, b = a && this.i.bind2 ? this.b.resolve(this.r, this.i.bind2, a) : null;
        const names = [a, b].filter((x): x is EntryId => x !== null).map((x) => this.b.lastNameOf(x));
        const res = P(this.i, 'result'), lap = a ? this.n(a, 'lap') : numOf(this.r.session.currentLap);
        const end = res === 'closed' ? 'NO FURTHER INVESTIGATION' : res === 'noted' ? 'NOTED' : 'UNDER INVESTIGATION';
        const title = names.length > 1 ? `${names.join(', ')} INCIDENT` : names[0] ?? up('reason');
        if (!title) hide('noDriver');
        return rc(this.id(...[a, b].filter((x): x is EntryId => x !== null)), 'FIA STEWARDS', title, [lap ? `LAP ${lap}` : '', names.length ? up('reason') : '', end].filter(Boolean).join(' - '), res === 'open' ? 'investigation' : null);
      }
      case 'warning': {
        const e = this.first(), w = this.who(e);
        return rc(this.id(e), 'FIA STEWARDS', up('title') || `BLACK AND WHITE FLAG FOR CAR ${w.raceNumber || ''} (${driverCode(this.car(e).participant!.name)})`.replace('CAR  ', 'CAR '), up('reason'));
      }
      case 'driverAlert': { const e = this.first(); return { kind: 'alert', id: this.id(e), alert: P(this.i, 'alert') as 'OFF TRACK', ...person(e) }; }
      default: {
        const e = this.first(), n = num(this.i, 'seconds') ?? 0, reason = up('reason'), last = this.b.lastNameOf(e);
        const text = { time: `${n} SECOND TIME PENALTY`, driveThrough: 'DRIVE THROUGH PENALTY', stopGo: n > 0 ? `${n} SECOND STOP & GO PENALTY` : 'STOP & GO PENALTY', grid: `${n} PLACE GRID PENALTY`, reprimand: 'REPRIMAND', dsq: 'DISQUALIFIED' }[P(this.i, 'kind') as string] ?? 'PENALTY';
        return { kind: 'penalty', id: this.id(e), penalty: text, ...person(e), expanded: this.i.age >= (num(this.i, 'expandAfter') ?? RACE_GRAPHICS.penaltyShortMs / 1000) * 1000, line1: `FIA STEWARDS: ${text}`, line2: reason ? `${last} - ${reason}` : last };
      }
    }
  }

  lapsToGo() {
    if (this.i.graphic === 'timeNotice') {
      const left = numOf(this.r.session.timeLeft), m = num(this.i, 'minutes') ?? (left === null ? hide('noData', 'timeLeft') : Math.ceil(left / 60));
      return { id: this.i.id, text: `${m} MINUTE${m === 1 ? '' : 'S'} TO GO`, laps: m };
    }
    const cur = numOf(this.r.session.currentLap), total = numOf(this.r.session.totalLaps);
    const n = num(this.i, 'laps') ?? (cur === null || total === null ? hide('noData', 'totalLaps') : Math.max(1, total - cur + 1));
    return { id: this.i.id, text: n <= 1 ? 'FINAL LAP' : `${n} LAPS TO GO`, laps: n <= 1 ? null : n };
  }

  // ── 지도

  trackMap(battle: number[], epoch: number): TrackMapVM {
    const r = this.r, reg = this.b.map.registry, c = r.circuit ? reg.get(r.circuit.trackId) : null;
    if (!c?.learned || !r.circuit) return hide('noMap');
    const hl = this.i.bind ? this.b.resolve(r, this.i.bind) : r.focusedDriver;
    const own = effectiveStyle(c.user.style);
    const draw = (x: CommonRaceState): TrackMapVM | null => {
      const sit = situationOf(x, c.learned!.marshalStarts, (e) => this.b.indexOf(e), (e) => driverCode(this.b.legacyOf(x, this.ctx).cars[this.b.indexOf(e)!]!.participant!.name), { flags: P(this.i, 'flags') !== false, incidents: P(this.i, 'incidents') !== false });
      const mode = own.mode !== 'auto' ? own.mode : sit.segments.length || (sit.neutral && sit.neutral !== 'FORMATION') ? 'raceControl' : sessionKindOf(numOf(x.session.sessionType)) === 'race' ? 'broadcast' : 'qualifying';
      const h = hl === null ? undefined : this.b.indexOf(hl);
      return this.b.map.build(this.b.legacyOf(x, this.ctx), h ?? null, sit, { battle, force: true, style: { mode, labels: P(this.i, 'labels') as 'all', showCorners: P(this.i, 'corners') !== false, interpolationMs: 0 } });
    };
    // 이름표는 잠깐 비었다고 옮겨 다니지 않게 조금 전부터의 흐름을 본다. 건너뛰어도 같은 자리가 나오게 정해진 간격으로 다시 밟는다
    const at = this.ctx.stateAt;
    if (at && !this.i.state) {
      const step = secToFlicks(LABEL_STEP), k = Math.floor(r.now / step), from = Math.max(Math.ceil(this.i.start / step), (Math.floor(k / (LABEL_WARM / LABEL_STEP)) - 1) * (LABEL_WARM / LABEL_STEP));
      const key = (n: number) => `${epoch}|${this.i.id}|${from}|${n}`;
      const memo = (n: number): LabelMemo | null => {
        if (n < from) return null;
        return this.b.labels(key(n), () => { this.b.map.setLabelMemo(memo(n - 1)); const x = at(n * step); if (x) draw(x); return this.b.map.labelMemo(); });
      };
      this.b.map.setLabelMemo(memo(k));
    }
    return draw(r) ?? hide('noMap');
  }

  corner() {
    const typed = txt(this.i, 'number');
    if (typed) return { number: typed };
    const e = this.first(), p = this.n(e, 'trackPos') ?? hide('noData', 'trackPos');
    const n = this.b.map.cornerAt(this.s, (p / 100) * (this.r.circuit?.length ?? 0));
    return n === null ? hide('ended') : { number: n };
  }

  // ── 피트

  pitStopTimer(): PitStopTimerVM {
    const e = this.first(), w = this.who(e);
    const base = { id: this.id(e), position: w.position, lastName: w.lastName, teamKey: w.teamKey, teamColor: w.teamColor };
    let lane: number | null, out: number | null, stopped: number | null, stop: number | null;
    if (P(this.i, 'source') === 'clip') {
      const stopAt = num(this.i, 'stopAt'), total = num(this.i, 'laneMs');
      stop = num(this.i, 'stopMs');
      stopped = stopAt !== null && stop !== null ? this.i.age - stopAt - stop : null;
      lane = total === null ? this.i.age : Math.min(this.i.age, total);
      out = total === null ? null : this.i.age - total;
    } else {
      const p: PitStopRecord | undefined = [...this.r.pitStops].reverse().find((x) => x.entryId === e);
      if (!p || (p.inAt === null && p.stopAt === null)) return hide('noData', 'pitStatus');
      stop = p.stationaryMs;
      stopped = p.stopAt !== null && stop !== null ? this.since(p.stopAt) - stop : null;
      lane = p.inAt === null ? null : p.outAt !== null ? p.laneMs ?? this.elapsed(p.inAt, p.outAt) : this.since(p.inAt);
      out = p.outAt === null ? null : this.since(p.outAt);
    }
    if (out !== null && out >= PIT_STOP_TIMER.holdMs) hide('ended');
    const tenths = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);
    if (stopped !== null && stopped >= 0 && stopped < PIT_STOP_TIMER.stopShowMs) return { ...base, label: 'STOP TIME', time: tenths(stop!) };
    if (lane === null) return hide('noData', 'pitStatus');
    return { ...base, label: 'IN PIT', time: out !== null && out >= 0 ? (lane / 1000).toFixed(3) : tenths(lane) };
  }

  pitWindow() {
    const from = num(this.i, 'from') ?? hide('noText'), to = num(this.i, 'to') ?? from;
    const e = this.i.bind ? this.b.resolve(this.r, this.i.bind) : null, letter = e ? this.letter(e) : null;
    return { id: this.i.id, fromLap: Math.min(from, to), toLap: Math.max(from, to), tyre: letter === null ? null : (tyreLabel(letter) as TyreLabel) };
  }

  // ── 챔피언십·세션

  championship(): ChampionshipVM {
    const e = this.first(), ro = this.b.snapshot, keys = this.b.teamKeys();
    const all = driverStandings(this.r, ro, true);
    const fi = all.findIndex((x) => x.entryId === e);
    if (!all.length || fi < 0) hide('noPoints');
    const start = Math.max(0, Math.min(fi - 2, all.length - CHAMPIONSHIP.rows)), me = all[fi]!, rank = fi + 1;
    const team = (id: string | null) => { const t = ro.teams.find((x) => x.id === id); return { teamKey: t ? keys.get(t.id) ?? null : null, teamColor: t?.color ?? null }; };
    const name = (x: typeof me) => (x.entryId ? this.b.lastNameOf(x.entryId) : broadcastText(x.lastName));
    const final = P(this.i, 'final') === true;
    const verb = final ? 'WILL FINISH' : rank < me.before ? 'MOVES UP TO' : rank > me.before ? 'DROPS TO' : 'STAYS';
    const th = ordinal(rank).toLowerCase();
    return {
      id: hash(this.id(e)), estimated: !final,
      rows: all.slice(start, start + CHAMPIONSHIP.rows).map((x, k) => ({ position: start + k + 1, lastName: name(x), ...team(x.teamId), gain: x.gain === null ? '' : `+${x.gain}`, total: pointsText(x.total), focus: start + k === fi })),
      focus: { lastName: name(me), photoName: this.b.photoKey(e), number: me.number, teamColor: team(me.teamId).teamColor ?? '#888888' },
      sentence: `${name(me)} ${verb} ${th} IN THE CHAMPIONSHIP`, lines: [name(me), verb, `${th} IN THE`, 'CHAMPIONSHIP'],
    };
  }

  sessionInfo(): SessionInfoVM {
    const r = this.r, c = r.circuit, t = c ? trackInfo(c.trackId) : null;
    const event = broadcastText(txt(this.i, 'event')) || broadcastText(r.championship.event), session = broadcastText(txt(this.i, 'session')) || (sessionName(numOf(r.session.sessionType) ?? undefined) ?? '');
    if (!event && !session) hide('noText');
    return {
      id: this.i.id, flag: (c?.country || '').toLowerCase(), colors: t?.colors ?? ['#3a3a42', '#3a3a42', '#3a3a42'], series: broadcastText(r.championship.series), event, year: r.championship.season, session,
      place: broadcastText(txt(this.i, 'place')) || broadcastText([c?.city || c?.name, t?.country].filter(Boolean).join(', ')),
    };
  }

  // ── 글자

  text(): CustomTextVM {
    const raw = typeof this.i.props.text === 'string' ? this.i.props.text : '';
    const e = this.i.bind ? this.b.resolve(this.r, this.i.bind) : null;
    const w = e ? this.who(e) : null;
    const gap = (k: 'gap' | 'interval') => { const v = e ? this.n(e, k) : null; return v === null || (e && this.pos(e) === 1) ? '' : sec3(v); };
    let missing = false;
    const text = raw.replace(/\{(name|first|code|pos|number|team|gap|interval|lap|laps)\}/g, (_m, k: string) => {
      const v = k === 'lap' ? numOf(this.r.session.currentLap) : k === 'laps' ? numOf(this.r.session.totalLaps) : !w ? null
        : k === 'name' ? w.lastName : k === 'first' ? w.firstName : k === 'code' ? driverCode(this.car(e!).participant!.name) : k === 'pos' ? w.position : k === 'number' ? w.raceNumber || null : k === 'team' ? w.teamName : gap(k as 'gap');
      if (v === null || v === '') missing = true;
      return v === null ? '' : String(v);
    });
    if (missing) this.note(w ? 'noData' : 'noDriver');
    if (!text.trim()) hide('noText');
    const bg = P(this.i, 'bg');
    return {
      id: this.i.id, text, size: num(this.i, 'size') ?? 48, weight: P(this.i, 'weight') as 'bold', color: String(P(this.i, 'color') ?? '#ffffff'),
      bg: bg === 'none' ? null : bg === 'navy' ? '#15151e' : bg === 'red' ? '#e10600' : bg === 'team' ? w?.teamColor ?? '#15151e' : String(P(this.i, 'bgColor') ?? '#15151e'),
      align: P(this.i, 'align') as 'left', anim: P(this.i, 'anim') as 'none', spot: this.spot(),
    };
  }
}

/** 렌더러가 숫자 id를 쓰는 자리: 글자에서 늘 같은 수를 만든다 */
function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

/** 세션 패스티스트 랩을 가진 차 (이벤트로 정했으면 그것, 아니면 기록에서) */
export function fastestLapHolder(r: CommonRaceState): EntryId | null { return strOf(r.session.fastestLapEntry) ?? referenceLap(r)?.entryId ?? null; }
export const idCardMs = DRIVER_ID.showMs;
export { tyreLetter };
