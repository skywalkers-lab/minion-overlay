/**
 * 레이스 이벤트 → 함께 띄울 그래픽.
 *
 * 수동 모드는 이벤트를 누르는 순간 이 그래픽을 켜고, Studio는 타임라인에 클립으로 놓는다 (같은 표를 쓴다).
 * 여기 적힌 것은 제안이다: 무엇을 띄울지는 사용자가 이벤트마다 고른다 (def = 처음에 켜져 있는지).
 * 순위표의 깃발·세이프티카 띠와 순위 이동 애니메이션은 상태에서 저절로 나오므로 여기 없다.
 */
import { eventSpec, type RaceEvent } from '../events.ts';
import type { EntryId } from '../roster.ts';
import { secToFlicks, type Flicks } from '../time.ts';
import { graphicDef, type Binding, type GraphicId, type PropValue } from './registry.ts';

export interface EventGraphic {
  /** 이벤트 안에서의 자리. 이벤트를 고쳐 다시 만들 때 같은 클립을 찾는 열쇠 */
  slot: string;
  graphic: GraphicId;
  props: Record<string, PropValue>;
  bind: Binding | null;
  bind2: Binding | null;
  /** 이벤트 시각에서 늦추는 시간 */
  delay: Flicks;
  /** 길이. null = 사건이 끝날 때까지 */
  duration: Flicks | null;
  def: boolean;
}

export interface EventGraphicContext {
  /** 이름 대신 쓰는 표기 (CAR 14 (ALO)). 모르면 빈 문자열 */
  car: (e: EntryId) => string;
  /** 이벤트 직후 그 차의 순위 */
  position: (e: EntryId) => number | null;
  /** 이 차의 피트스톱이 이미 시작돼 있는지 (피트 진입 이벤트가 타이머를 이미 띄웠다) */
  inPit: (e: EntryId) => boolean;
}

const SEC = (n: number) => secToFlicks(n);
const fixed = (e: EntryId | null): Binding | null => (e ? { kind: 'driver', entryId: e } : null);

export function eventGraphics(ev: RaceEvent, cx: EventGraphicContext): EventGraphic[] {
  const out: EventGraphic[] = [];
  const d = ev.data, A = ev.primary, B = ev.secondary;
  const add = (slot: string, graphic: GraphicId, def: boolean, p: Partial<Omit<EventGraphic, 'slot' | 'graphic' | 'def'>> = {}) =>
    out.push({ slot, graphic, def, props: {}, bind: null, bind2: null, delay: 0, duration: SEC(graphicDef(graphic).duration), ...p });
  const message = (def: boolean, title: string, detail = '', label = 'RACE CONTROL') => add('message', 'raceControl', def, { props: { label, title, detail } });
  const who = A ? cx.car(A) : '';
  const where = [...(d.sectors ?? []).map((n) => `SECTOR ${n}`), ...(d.zones?.length ? [`ZONE ${d.zones.map((z) => z + 1).join(', ')}`] : [])].join(' ');

  switch (ev.type) {
    case 'overtake': case 'positionChange': {
      if (!A) break;
      add('leader', 'leaderBanner', cx.position(A) === 1, { bind: fixed(A), delay: SEC(1) });
      add('driver', 'driverId', false, { bind: fixed(A), props: { info: 'duel' }, delay: SEC(1) });
      break;
    }
    case 'positionReturned': message(false, `${who} GAVE BACK POSITION`.trim(), d.reason ?? ''); break;
    case 'pitEntry': add('timer', 'pitStopTimer', true, { bind: fixed(A), props: { source: 'data' } }); break;
    case 'pitStop': add('timer', 'pitStopTimer', !(A && cx.inPit(A)), { bind: fixed(A), props: { source: 'data' } }); break;
    case 'pitExit': add('driver', 'driverId', false, { bind: fixed(A), props: { info: 'tyre' }, delay: SEC(1) }); break;
    case 'tyreChange': break;
    case 'retirement': add('alert', 'driverAlert', true, { bind: fixed(A), props: { alert: 'STOPPED' } }); break;
    case 'fastestLap': add('banner', 'fastestLap', true, { bind: fixed(A), props: { ms: d.lapMs ?? null } }); break;
    case 'trackLimits': add('banner', 'warning', true, { bind: fixed(A), props: { title: '', reason: d.reason || 'TRACK LIMITS' } }); break;
    case 'investigation': add('banner', 'investigation', true, { bind: fixed(A), bind2: fixed(B), props: { reason: d.reason ?? '', result: 'open' } }); break;
    case 'warning': add('banner', 'warning', true, { bind: fixed(A), props: { title: '', reason: d.reason ?? '' } }); break;
    case 'penalty': add('banner', 'penalty', true, { bind: fixed(A), props: { kind: d.penaltyKind ?? 'time', seconds: d.seconds ? Math.round(d.seconds) : 5, reason: d.reason ?? '' } }); break;
    case 'yellowFlag': case 'doubleYellowFlag':
      message(false, ev.type === 'yellowFlag' ? 'YELLOW FLAG' : 'DOUBLE YELLOW FLAG', where);
      add('map', 'trackMap', false, { duration: null });
      break;
    case 'greenFlag': message(false, 'GREEN FLAG', where || 'TRACK CLEAR'); break;
    case 'safetyCar': message(d.phase === undefined || d.phase === 'deployed', d.phase === 'ending' ? 'SAFETY CAR IN THIS LAP' : d.phase === 'end' ? 'SAFETY CAR IN PIT' : 'SAFETY CAR DEPLOYED'); break;
    case 'virtualSafetyCar': message(d.phase === undefined || d.phase === 'deployed', d.phase === 'ending' ? 'VSC ENDING' : d.phase === 'end' ? 'VSC ENDED' : 'VSC DEPLOYED'); break;
    case 'redFlag': message(true, 'RED FLAG', d.reason ?? ''); break;
    case 'sessionRestart': message(false, 'SESSION WILL RESUME'); break;
    case 'drsEnabled': message(true, 'DRS ENABLED'); break;
    case 'drsDisabled': message(true, 'DRS DISABLED'); break;
    case 'lapChange': break;
    case 'driverFocus': add('driver', 'driverId', false, { bind: fixed(A) }); break;
    case 'raceFinish':
      message(!A, 'CHEQUERED FLAG');
      if (A) add('driver', 'driverId', cx.position(A) === 1, { bind: fixed(A), props: { info: 'none' } });
      break;
    case 'custom': message(!!d.title, d.title ?? '', d.detail ?? ''); break;
  }
  return out.filter((g) => graphicDef(g.graphic).targets === 0 || graphicDef(g.graphic).bindOptional || g.bind !== null);
}

/** 이벤트 이름 (목록에 보이는 글자): 추월 VER → NOR */
export function eventTitle(ev: RaceEvent, code: (e: EntryId) => string, lang: 'ko' | 'en'): string {
  const sp = eventSpec(ev.type), name = sp[lang], d = ev.data;
  const who = [ev.primary, ev.secondary].filter((e): e is string => !!e).map(code).filter(Boolean).join(ev.type === 'investigation' ? ' · ' : ' → ');
  const more = ev.type === 'penalty' && d.penaltyKind !== 'driveThrough' && d.penaltyKind !== 'dsq' && d.penaltyKind !== 'reprimand' && d.seconds ? `${d.seconds}${d.penaltyKind === 'grid' ? '' : 's'}`
    : ev.type === 'lapChange' && d.lap !== undefined ? String(d.lap) : ev.type === 'positionChange' && d.position !== undefined ? `P${d.position}` : ev.type === 'pitStop' || ev.type === 'tyreChange' ? d.tyre ?? '' : ev.type === 'custom' ? d.title ?? '' : '';
  return [name, who, more].filter(Boolean).join(' ');
}
