/** MINION Studio 창: 작업 화면 고르기(실시간·수동·스튜디오·챔피언십)와 지금 켜진 운영 모드 */
import { api, connect } from '../base/api.ts';
import { selectControl } from '../base/controls.ts';
import { $, empty, h, store, stored } from '../base/dom.ts';
import { L, lang, setLang } from '../base/i18n.ts';
import { fail } from '../base/overlay.ts';
import { ChampionshipWorkspace } from '../championship/workspace.ts';
import { LiveWorkspace } from '../live.ts';
import { ManualWorkspace } from '../manual.ts';
import type { Workspace } from './workspace.ts';

type Tab = 'live' | 'manual' | 'championships';
const TABS: { id: Tab; label: string; hint: string; make(): Workspace }[] = [
  { id: 'live', label: L('실시간', 'Live'), hint: L('F1 게임 데이터로 중계, 이름과 값 덮어쓰기', 'Broadcast from F1 game data, with roster and value overrides'), make: () => new LiveWorkspace() },
  { id: 'manual', label: L('수동', 'Manual'), hint: L('게임 연결 없이 직접 넣은 데이터로 송출', 'Broadcast from data you enter, no game needed'), make: () => new ManualWorkspace() },
  { id: 'championships', label: L('챔피언십', 'Championships'), hint: L('팀과 드라이버 로스터', 'Team and driver rosters'), make: () => new ChampionshipWorkspace() },
];

const made = new Map<Tab, Workspace>();
const main = $('#main'), tabs = $('#tabs');
let cur: Workspace | null = null, turn = 0;

const wanted = (): Tab => { const h0 = location.hash.slice(1).split('/')[0]; return TABS.find((t) => t.id === h0)?.id ?? TABS.find((t) => t.id === stored<string>('tab', ''))?.id ?? 'championships'; };

async function go(id: Tab): Promise<void> {
  const n = ++turn;
  let w = made.get(id);
  if (!w) { w = TABS.find((t) => t.id === id)!.make(); made.set(id, w); }
  if (cur === w) return;
  const old = cur;
  cur = w;
  for (const b of tabs.querySelectorAll<HTMLElement>('button')) { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
  document.title = `${TABS.find((t) => t.id === id)!.label} - MINION Studio`;
  store('tab', id);
  try { await old?.hide(); if (n !== turn) return; main.replaceChildren(w.el); await w.show(); } catch (e) { fail(e); }
}

function paintMode(mode: string): void { for (const b of tabs.querySelectorAll<HTMLElement>('button')) { const on = b.dataset.id === mode; b.classList.toggle('air', on); b.title = `${TABS.find((t) => t.id === b.dataset.id)!.hint}${on ? `\n${L('지금 오버레이에 나가는 모드', 'The overlay is running in this mode')}` : ''}`; } }

document.documentElement.lang = lang;
empty(tabs, ...TABS.map((t) => h('button', { type: 'button', role: 'tab', data: { id: t.id }, onclick: () => { location.hash = t.id; } }, h('i', { class: 'dot' }), t.label)));
$('#lang').append(selectControl({ value: lang, options: [{ v: 'ko', label: '한국어' }, { v: 'en', label: 'English' }], title: L('언어', 'Language'), change: setLang }).el);
window.addEventListener('hashchange', () => void go(wanted()));
// 그림 파일을 잘못 놓아 페이지가 그림으로 바뀌는 일을 막는다
for (const t of ['dragover', 'drop'] as const) window.addEventListener(t, (e) => { if ((e as DragEvent).dataTransfer?.types.includes('Files')) e.preventDefault(); });

connect([], (m) => { if (m.type === 'mode') paintMode(String(m.mode)); }, (up) => { $('#link').hidden = up; if (up) void api.get<{ mode: string }>('/api/mode').then((r) => paintMode(r.mode)).catch(() => undefined); });
$('#link').textContent = L('앱과 연결이 끊겼습니다. 다시 잇는 중', 'Disconnected from the app. Reconnecting');
void go(wanted());
