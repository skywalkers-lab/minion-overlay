// 설정 창. 서버 API(/api/catalog, /api/settings, /api/assets)를 쓴다.
// 데스크톱 앱(desktop/app.cjs) 안에서 열리면 window.minionApp 으로 오버레이 창을 켜고 끌 수 있다.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const app = window.minionApp ?? null;
const W = { 'X-Minion': '1' };

let catalog = null;
let settings = null;
let defaultTeamColors = {};
let defaultTeamNames = {};
let current = 'general';

let layoutGroups = [];
let sessionGraphics = [];
let battleCustomFields = [];
let lapTimerFields = [];

// [id, 제목] 또는 구분 제목 문자열
const PAGES = [
  '기본',
  ['general', '일반'],
  ['mode', '운영 모드'],
  ['layout', '배치'],
  ['sessions', '세션별 그래픽'],
  ['rundown', '런다운 (진행표)'],
  '그래픽',
  ['tower', '순위표'],
  ['lapTimer', '랩 타이머'],
  ['pitTimer', '피트박스 타이머'],
  ['banners', '알림 배너'],
  ['telemetry', '텔레메트리 HUD'],
  ['battle', '배틀 카드'],
  ['trackMap', '트랙맵'],
  ['circuits', '서킷 편집기'],
  ['teamRadio', '팀 라디오'],
  ['info', '정보 카드'],
  ['championship', '리그 순위'],
  '에셋',
  ['brand', '브랜드 로고·글자'],
  ['teams', '팀 로고·색'],
  ['drivers', '드라이버 사진'],
  ['driverTable', '드라이버 이름 표'],
  ['fonts', '글꼴'],
  ['tracker', '트래커 배경'],
  '도구',
  ['remote', '다른 기기에서 보기'],
  ['pack', '에셋 묶음 (백업·옮기기)'],
  ['diag', '진단 정보'],
  ['preview', '미리보기'],
];

{ const ls = document.getElementById('lang'); if (ls) { ls.value = window.I18N?.lang ?? 'ko'; ls.onchange = () => window.I18N?.set(ls.value); } }
function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg; t.className = `toast${err ? ' err' : ''}`; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

async function load() {
  const [c, s] = await Promise.all([fetch('/api/catalog').then((r) => r.json()), fetch('/api/settings').then((r) => r.json())]);
  catalog = c; settings = s.settings; defaultTeamColors = s.defaultTeamColors; defaultTeamNames = s.defaultTeamNames ?? {}; layoutGroups = s.layoutGroups ?? []; sessionGraphics = s.sessionGraphics ?? []; battleCustomFields = s.battleCustomFields ?? []; lapTimerFields = s.lapTimerFields ?? [];
}

function nav() {
  const n = $('nav'); n.textContent = '';
  for (const pg of PAGES) {
    if (typeof pg === 'string') { n.append(el('div', 'navh', pg)); continue; }
    const [id, title] = pg;
    const b = el('button', id === current ? 'on' : '', title);
    b.onclick = () => { current = id; nav(); render(); };
    n.append(b);
  }
}

// ───── 에셋 칸 ─────
function slotCard(sl) {
  const card = el('div', 'slot');
  const thumb = el('div', 'thumb');
  if (sl.file && sl.kind === 'image') { const im = el('img'); im.src = `/assets/${sl.file}?v=${sl.mtime}`; thumb.append(im); }
  else if (sl.file && sl.kind === 'font') {
    const fam = `f_${sl.slot.replace(/\W/g, '_')}_${sl.mtime}`;
    const ff = new FontFace(fam, `url(/assets/${sl.file}?v=${sl.mtime})`);
    ff.load().then((f) => document.fonts.add(f)).catch(() => {});
    const smp = el('div', 'sample', 'VERSTAPPEN 1:23.456'); smp.style.fontFamily = `'${fam}'`; thumb.append(smp);
  } else thumb.append(el('span', 'none', '없음 (기본값 사용)'));
  const input = el('input'); input.type = 'file'; input.hidden = true;
  input.accept = sl.kind === 'font' ? '.otf,.ttf' : 'image/png';
  const pick = el('button', 'btn primary', '파일 선택');
  const reset = el('button', 'btn warn', '기본으로'); reset.disabled = !sl.file;
  pick.onclick = () => input.click();
  input.onchange = () => input.files[0] && upload(sl.slot, input.files[0]);
  reset.onclick = () => remove(sl.slot);
  card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drag'); });
  card.addEventListener('dragleave', () => card.classList.remove('drag'));
  card.addEventListener('drop', (e) => { e.preventDefault(); card.classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) upload(sl.slot, f); });
  const row = el('div', 'row'); row.append(pick, reset, input);
  card.append(thumb, el('div', 'lbl', sl.label), el('div', 'hint', sl.hint ?? (sl.file ? sl.file : '끌어다 놓아도 됩니다')), row);
  return card;
}

async function upload(slot, file) {
  const r = await fetch(`/api/assets?slot=${encodeURIComponent(slot)}`, { method: 'PUT', headers: W, body: file });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return toast(j.error ?? '올리지 못했습니다', true);
  toast('저장했습니다. 오버레이에 바로 반영됩니다.');
  await load(); render();
}

async function remove(slot) {
  const r = await fetch(`/api/assets?slot=${encodeURIComponent(slot)}`, { method: 'DELETE', headers: W });
  if (!r.ok) return toast('되돌리지 못했습니다', true);
  toast('기본값으로 되돌렸습니다.');
  await load(); render();
}

function slotsBox(catId, extra) {
  const cat = catalog.categories.find((c) => c.id === catId);
  const box = el('section', 'box');
  box.append(el('h3', null, cat.title), el('p', 'note', cat.note));
  const g = el('div', 'grid');
  for (const sl of cat.slots) g.append(slotCard(sl));
  box.append(g);
  if (extra) box.append(extra);
  return box;
}

// ───── 설정 값 ─────
let saveT = null;
// 단축키(Ctrl+Alt+N)로 바뀐 코너 번호 값을 이 창에도 맞춘다 (옛 값으로 되돌려 저장하지 않게)
window.addEventListener('focus', async () => {
  const st = settings?.options?.trackMapStyle; if (!st) return;
  const now = await fetch('/api/settings').then((r) => r.json()).then((j) => j.settings.options.trackMapStyle.showCorners).catch(() => st.showCorners);
  if (now === st.showCorners) return;
  st.showCorners = now;
  if (current === 'trackMap') render();
});
function saveSettings() {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    const r = await fetch('/api/settings', { method: 'PUT', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error ?? '저장하지 못했습니다', true);
    // 입력칸들이 지금 객체를 잡고 있으므로 바꿔 끼우지 않는다 (값은 이미 칸에서 범위를 맞춘다)
    toast('저장했습니다.');
  }, 350);
}

function field(label, input, after) {
  const f = el('div', 'field');
  f.append(el('label', null, label), input);
  if (after) f.append(el('span', 'status', after));
  return f;
}
function textInput(obj, key) { const i = el('input'); i.type = 'text'; i.value = obj[key]; i.oninput = () => { obj[key] = i.value; saveSettings(); }; return i; }
function checkInput(obj, key) { const i = el('input'); i.type = 'checkbox'; i.checked = obj[key]; i.onchange = () => { obj[key] = i.checked; saveSettings(); }; return i; }
function numInput(obj, key, min, max, step = 1, onSet) { const i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = obj[key]; i.onchange = () => { const v = Number(i.value); obj[key] = Math.min(max, Math.max(min, Number.isFinite(v) ? v : min)); i.value = obj[key]; onSet?.(); saveSettings(); }; return i; }
function selectInput(obj, key, choices) { const i = el('select'); for (const [v, t] of choices) { const o = el('option', null, t); o.value = v; i.append(o); } i.value = obj[key]; i.onchange = () => { obj[key] = i.value; saveSettings(); }; return i; }

// ───── 배치 (그래픽 묶음별 표시·위치·크기) ─────
// 앱 업데이트: GitHub 최신 릴리즈를 자동으로 받아 두고, 앱을 닫을 때 적용한다 (desktop/updater.cjs)
function updateBox() {
  const box = el('section', 'box');
  box.append(el('h3', null, '앱 업데이트'), el('p', 'note', '새 버전이 GitHub에 올라오면 자동으로 받아 두었다가 앱을 닫을 때 바꿔 끼웁니다. 바로 적용하려면 "지금 업데이트"를 누르세요. 에셋·설정은 그대로 남습니다.'));
  const st = el('span', 'status');
  const check = el('button', 'btn', '지금 확인');
  const apply = el('button', 'btn primary', '지금 업데이트 (다시 시작)');
  apply.hidden = true;
  const show = (u) => {
    if (!u) return;
    const map = {
      idle: `v${u.current}`, checking: '확인 중…', latest: `v${u.current} · 최신 버전입니다`,
      available: `새 버전 v${u.latest} · 소스로 실행 중이라 자동 적용이 안 됩니다 (git pull 뒤 npm run app, 또는 릴리즈의 exe 실행)`,
      downloading: `v${u.latest} 받는 중… ${u.progress}%`,
      ready: u.mode === 'launch' ? `v${u.latest} 받음 (${u.file}) · "지금 업데이트"를 누르면 새 exe로 다시 엽니다` : `v${u.latest} 준비됨 · 앱을 닫으면 적용됩니다`,
      applying: '업데이트 적용 중… 잠시 뒤 다시 열립니다', error: `확인 실패: ${u.error}`,
    };
    st.textContent = map[u.status] ?? u.status;
    st.className = `status${u.status === 'ready' || u.status === 'latest' ? ' ok' : ''}`;
    apply.hidden = u.status !== 'ready';
    check.disabled = u.status === 'checking' || u.status === 'downloading';
  };
  check.onclick = async () => show(await app.updateCheck());
  apply.onclick = () => app.updateApply();
  app.updateState().then(show).catch(() => {});
  if (window._updOff) window._updOff();
  window._updOff = app.onUpdateState ? app.onUpdateState((u) => { if (document.body.contains(st)) show(u); }) : null;
  const row = el('div', 'field'); row.append(check, apply, st);
  box.append(row);
  return box;
}

// 게임 UDP 수신 포트. 저장하면 서버가 바로 새 포트를 연다 (src/udp/receiver.ts). onChange = 포트가 바뀐 뒤 (UDP 전달 칸의 고리 검사)
function udpPortBox(onChange) {
  const box = el('section', 'box');
  const net = settings.network;
  box.append(el('h3', null, '데이터 수신 포트 (게임 UDP)'), el('p', 'note', '게임의 텔레메트리 설정에 있는 UDP Port와 같은 번호여야 데이터가 들어옵니다. 바꾸면 바로 적용됩니다. 기본은 20777이고, 다른 프로그램이 그 포트를 쓰고 있을 때 바꾸세요. 에셋 묶음을 가져와도 이 값은 바뀌지 않습니다.'));
  const st = el('span', 'status');
  const inp = el('input'); inp.type = 'number'; inp.min = 1024; inp.max = 65535; inp.step = 1; inp.value = net.udpPort;
  let pending = false; // 저장 요청이 아직 서버에 닿지 않음
  const set = (v) => { pending = true; net.udpPort = v; inp.value = v; st.textContent = '적용하는 중…'; st.className = 'status'; saveSettings(); onChange(); };
  inp.onchange = () => {
    const v = Number(inp.value);
    if (!Number.isInteger(v) || v < 1024 || v > 65535) { inp.value = net.udpPort; return toast('포트는 1024~65535 사이 숫자로 넣어 주세요', true); }
    set(v);
  };
  const reset = el('button', 'btn', '기본값'); reset.onclick = () => set(20777);
  const refresh = async () => {
    const r = await fetch('/api/udp').then((x) => x.json()).catch(() => null);
    if (!r) { st.textContent = '서버에 연결하지 못했습니다.'; st.className = 'status err'; return; }
    const u = r.udp;
    if (!u) { st.textContent = '지금은 게임 데이터를 받지 않는 모드입니다 (목업·리플레이)'; st.className = 'status'; return; }
    inp.disabled = reset.disabled = u.fixed;
    if (u.fixed || u.wanted === net.udpPort) pending = false;
    else if (pending) return;
    else { net.udpPort = u.wanted; if (document.activeElement !== inp) inp.value = u.wanted; onChange(); } // 다른 창에서 바꿨다: 옛 값으로 되돌려 저장하지 않게 맞춘다
    const live = u.lastPacketAgoMs !== null && u.lastPacketAgoMs < 3000;
    const parts = [];
    if (u.error) parts.push(`${u.wanted}번 포트를 열지 못했습니다 (${u.error === 'EADDRINUSE' ? '다른 프로그램이 쓰는 중' : u.error})`);
    if (u.port !== null) parts.push(live ? `${u.port}번으로 데이터 받는 중` : `${u.port}번에서 기다리는 중`);
    if (u.inUse) parts.push('다른 프로그램도 이 포트를 쓰고 있어 데이터가 안 올 수 있습니다');
    if (u.fixed) parts.push('실행 옵션 --udp-port로 고정됨');
    st.textContent = parts.join(' · ');
    st.className = `status${u.error || (u.inUse && !live) ? ' err' : live ? ' ok' : ''}`;
  };
  clearInterval(window._udpPoll); window._udpPoll = setInterval(() => { if (document.body.contains(st)) refresh(); else clearInterval(window._udpPoll); }, 1000);
  refresh();
  const row = field('UDP 포트', inp); row.append(reset, st);
  box.append(row);
  return box;
}

function layoutBox(ids, note) {
  const box = el('section', 'box');
  box.append(el('h3', null, '표시·위치·크기'), el('p', 'note', note ?? '끄면 이 그래픽은 오버레이에 나오지 않습니다. 위치는 1920×1080 화면 기준 픽셀만큼 옮기고, 크기는 배율입니다. "배치" 메뉴에서 끌어서 옮길 수도 있습니다.'));
  for (const id of ids) {
    const g = layoutGroups.find((x) => x.id === id); if (!g) continue;
    const it = settings.layout[id];
    const reset = el('button', 'btn', '원래대로');
    const x = numInput(it, 'x', -1920, 1920), y = numInput(it, 'y', -1080, 1080), sc = numInput(it, 'scale', 0.4, 2, 0.05);
    reset.onclick = () => { Object.assign(it, { on: true, x: 0, y: 0, scale: 1 }); saveSettings(); render(); };
    const f = el('div', 'field lay');
    f.append(el('label', null, g.label), checkInput(it, 'on'), el('span', 'status', '표시'), el('span', 'status', 'X'), x, el('span', 'status', 'Y'), y, el('span', 'status', '크기'), sc, reset);
    box.append(f);
  }
  return box;
}

function previewFrame(onFit) {
  const pv = el('div', 'preview'); const f = el('iframe'); f.src = '/broadcast/?preview'; pv.append(f);
  const fit = () => { const k = pv.clientWidth / 1920; f.style.transform = `scale(${k})`; onFit?.(k); };
  new ResizeObserver(fit).observe(pv);
  return pv;
}

// ───── 페이지 ─────
const RD_GRAPHICS = [['timeNotice', '남은 시간·랩 알림'], ['sessionInfo', '세션 정보 띠'], ['speedTrap', '스피드 트랩'], ['trackMap', '트랙맵'], ['pitWindow', 'PIT WINDOW'], ['fastestSectors', 'FASTEST SECTORS'], ['towerMode', '순위표 모드 바꾸기'], ['championship', '리그 순위 카드']];
const RD_WHEN = [['start', '세션 시작 뒤 (초)'], ['lap', '선두 랩 (n랩째 시작)'], ['lapsLeft', '남은 랩'], ['elapsed', '지난 시간 (분)'], ['remaining', '남은 시간 (분)']];
const RD_MODES = [['currentTyre', 'CURRENT TYRE'], ['startingTyres', 'STARTING TYRES'], ['gainedLost', 'GAINED / LOST'], ['pitStops', 'PIT STOPS'], ['leader', 'LEADER'], ['interval', 'INTERVAL'], ['names', 'NAMES'], ['auto', 'AUTO']];
const RD_DEFAULT = () => [10, 5, 3].map((m) => ({ id: `tn${m}`, on: true, graphic: 'timeNotice', when: 'remaining', value: m, durationSec: 8, practice: true, quali: true, race: false }));

/** 운영 모드 (docs/studio/ARCHITECTURE.md). 고르지 않으면 늘 실시간이다 */
const MODES = [
  ['live', '실시간 (Live)', '게임이 보내는 데이터로 중계합니다. 지금까지 쓰던 그대로입니다.'],
  ['manual', '수동 (Manual)', '게임 없이 직접 입력한 경기 데이터로 실시간 그래픽을 내보냅니다. 오버레이 주소와 단축키는 같습니다.'],
  ['studio', '영상 편집 (Studio)', '녹화 영상을 불러와 타임라인에 데이터와 그래픽을 놓고 하이라이트를 만듭니다.'],
];
function modePage() {
  const box = el('section', 'box');
  box.append(el('h3', null, '운영 모드'), el('p', 'note', '바꾸면 이전 모드의 데이터와 그래픽은 화면에서 모두 내려갑니다. 마지막에 쓴 모드로 다시 시작합니다.'));
  const list = el('div', 'modes');
  const draw = (mode) => {
    list.textContent = '';
    for (const [id, name, note] of MODES) {
      const b = el('button', `mode${id === mode ? ' on' : ''}`);
      b.append(el('b', null, name), el('span', null, note));
      b.onclick = async () => {
        if (id === mode) return;
        const r = await fetch('/api/mode', { method: 'PUT', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: id }) }).catch(() => null);
        const j = r ? await r.json().catch(() => ({})) : {};
        if (!r?.ok) return toast(j.error ?? '저장하지 못했습니다', true);
        draw(j.mode); toast('모드를 바꿨습니다.');
      };
      list.append(b);
    }
  };
  let now = 'live';
  fetch('/api/mode').then((r) => r.json()).then((j) => { now = j.mode; draw(j.mode); }).catch(() => {});
  box.append(list);
  const studio = el('section', 'box');
  const open = el('button', 'btn', 'MINION Studio 열기');
  open.onclick = () => window.open(`/studio/#${now}`, 'minion-studio');
  studio.append(el('h3', null, 'MINION Studio'), el('p', 'note', '챔피언십과 드라이버 등록, 수동 모드의 경기 데이터 입력, 실시간 값 덮어쓰기, 영상 편집을 하는 창입니다. 여는 것만으로는 중계가 바뀌지 않습니다.'), open);
  return [box, studio];
}

const pages = {
  mode: modePage,
  rundown() {
    const box = el('section', 'box');
    box.append(el('h3', null, '런다운 (방송 진행표)'), el('p', 'note', '정해진 때에 그래픽을 자동으로 띄웁니다. 각 항목은 세션마다 한 번, 그 순간을 지날 때만 나옵니다 (중간에 켜면 이미 지난 항목은 건너뜁니다). 운영자가 최근 1분 안에 손으로 켜거나 끈 그래픽은 런다운이 건드리지 않습니다. 남은 시간 알림(N MINUTES TO GO)은 실제 중계 실측이 없어 LAPS TO GO 모양을 빌린 것입니다.'));
    const list = settings.options.rundown ??= RD_DEFAULT();
    const t = el('table', 'sess rundown');
    const hd = el('tr'); for (const h of ['켬', '그래픽', '언제', '값', '유지 (초)', '연습', '예선', '레이스', '']) hd.append(el('th', null, h)); t.append(hd);
    list.forEach((it, i) => {
      const tr = el('tr');
      const td = (...n) => { const c = el('td'); c.append(...n); tr.append(c); return c; };
      td(checkInput(it, 'on'));
      const g = selectInput(it, 'graphic', RD_GRAPHICS);
      const gt = td(g);
      if (it.graphic === 'towerMode') { it.mode ??= 'currentTyre'; gt.append(selectInput(it, 'mode', RD_MODES)); }
      g.addEventListener('change', () => render());
      td(selectInput(it, 'when', RD_WHEN));
      td(numInput(it, 'value', 0, 600, 0.5));
      td(numInput(it, 'durationSec', 1, 600, 1));
      for (const k of ['practice', 'quali', 'race']) td(checkInput(it, k));
      const del = el('button', 'btn', '삭제'); del.onclick = () => { list.splice(i, 1); saveSettings(); render(); };
      td(del);
      t.append(tr);
    });
    box.append(t);
    const add = el('button', 'btn', '항목 추가');
    add.onclick = () => { if (list.length >= 40) return toast('최대 40개입니다', true); list.push({ id: `r${Date.now().toString(36).slice(-6)}`, on: true, graphic: 'trackMap', when: 'lap', value: 2, durationSec: 15, practice: false, quali: false, race: true }); saveSettings(); render(); };
    const reset = el('button', 'btn', '기본값'); reset.onclick = () => { list.splice(0, list.length, ...RD_DEFAULT()); saveSettings(); render(); };
    const row = el('div', 'row'); row.append(add, reset);
    box.append(row, el('p', 'note', '진행 상황(방금 나온 항목, 다음 항목)은 도구 > 진단 정보의 rundown 에서 볼 수 있습니다.'));
    return [box];
  },
  sessions() {
    const box = el('section', 'box');
    box.append(el('h3', null, '어느 세션에서 띄울지'), el('p', 'note', '체크한 세션에서만 그 그래픽이 나옵니다. 기본값은 실제 중계 기준입니다: 랩 타이머·결과 카드·섹터 그래픽은 연습·예선, 배틀 카드·피트 타이머·LAPS TO GO는 레이스. 바꾸면 바로 적용됩니다.'));
    const t = el('table', 'sess');
    const hd = el('tr'); for (const h of ['그래픽', '연습', '예선', '레이스', '']) hd.append(el('th', null, h)); t.append(hd);
    for (const g of sessionGraphics) {
      const it = settings.sessions[g.id] ??= { ...g.def };
      const tr = el('tr'); tr.append(el('td', null, g.label));
      for (const k of ['practice', 'quali', 'race']) { const td = el('td'); td.append(checkInput(it, k)); tr.append(td); }
      const reset = el('button', 'btn', '기본값'); reset.onclick = () => { Object.assign(it, g.def); saveSettings(); render(); };
      const td = el('td'); td.append(reset); tr.append(td);
      t.append(tr);
    }
    box.append(t);
    return [box];
  },
  general() {
    const out = [];
    const run = el('section', 'box');
    run.append(el('h3', null, '오버레이 실행'));
    if (app) {
      const st = el('span', 'status');
      const start = el('button', 'btn primary', '오버레이 시작');
      const hide = el('button', 'btn', '숨기기 / 보이기');
      const refresh = async () => { const s = await app.overlayStatus(); st.textContent = s.running ? (s.visible ? '실행 중 (보이는 중)' : '실행 중 (숨김)') : '꺼짐'; st.className = `status${s.running ? ' ok' : ''}`; start.textContent = s.running ? '오버레이 끄기' : '오버레이 시작'; };
      start.onclick = async () => { const s = await app.overlayStatus(); if (s.running) await app.overlayStop(); else { st.textContent = '켜는 중…'; start.disabled = true; try { await app.overlayStart(); } finally { start.disabled = false; } } refresh(); };
      clearInterval(window._ovPoll); window._ovPoll = setInterval(() => { if (document.body.contains(st)) refresh(); else clearInterval(window._ovPoll); }, 1500);
      hide.onclick = async () => { await app.overlayToggle(); refresh(); };
      const row = el('div', 'field'); row.append(start, hide, st);
      run.append(el('p', 'note', '게임 화면 위에 투명한 오버레이 창을 띄웁니다. 클릭은 게임으로 통과합니다. 게임은 "테두리 없는 창" 모드여야 보입니다.'), row);
      refresh();
    } else {
      run.append(el('p', 'note', '브라우저에서 연 설정 화면입니다. 게임 위 오버레이 창은 데스크톱 앱(MINION Overlay.exe 또는 npm run app)에서 켤 수 있습니다. OBS에는 아래 주소를 브라우저 소스로 넣으세요.'));
      const a = el('a', null, `${location.origin}/broadcast/`); a.href = '/broadcast/'; a.target = '_blank'; a.style.color = '#8ab4ff';
      run.append(a);
    }
    out.push(run);
    if (app && app.updateState) out.push(updateBox());
    const focus = el('section', 'box');
    focus.append(el('h3', null, '비추는 차 위주'), el('p', 'note', '관전 중인 차(1인칭이면 내 차)와 관련된 것만 아래쪽에 띄웁니다: 배틀은 그 차가 낀 쌍만, 피트 타이머는 그 차만, 랩 타이머는 그 차가 플라잉 랩이면 다른 차를 새로 띄우지 않고, 퀄리 결과 카드는 그 차와 1위만.'));
    focus.append(field('켜기', checkInput(settings.options, 'focusOnly')));
    out.push(focus);
    const fwd = el('section', 'box');
    const uf = settings.options.udpForward ??= { on: false, targets: '127.0.0.1:20778' };
    fwd.append(el('h3', null, 'UDP 전달 (다른 프로그램과 같이 쓰기)'), el('p', 'note', '게임은 텔레메트리를 한 곳으로만 보냅니다. 켜면 오버레이가 받은 패킷을 그대로 아래 주소로 다시 보냅니다 (예: SimHub는 게임 설정과 다른 포트 20778로 받게 하고 여기에 127.0.0.1:20778). 쉼표로 최대 4곳. 패킷은 바꾸지 않습니다.'));
    const fwdErr = el('span', 'status');
    const fwdIn = textInput(uf, 'targets'); fwdIn.style.width = '320px'; fwdIn.placeholder = '127.0.0.1:20778';
    const checkFwd = () => {
      const list = fwdIn.value.split(/[,\s;]+/).filter(Boolean);
      const bad = list.filter((t) => !/^(localhost|\d{1,3}(\.\d{1,3}){3}):\d{4,5}$/.test(t));
      const loop = list.filter((t) => ['localhost', '127.0.0.1', '0.0.0.0'].some((h) => t === `${h}:${settings.network.udpPort}`));
      fwdErr.textContent = bad.length ? `형식 확인: ${bad.join(', ')}` : loop.length ? `오버레이가 받는 포트라 보내지 않습니다: ${loop.join(', ')}` : '';
    };
    fwdIn.addEventListener('input', checkFwd); checkFwd();
    out.push(udpPortBox(checkFwd));
    const fwdRow = field('보낼 주소', fwdIn); fwdRow.append(fwdErr); // field의 세 번째 값은 글자만 받는다
    fwd.append(field('켜기', checkInput(uf, 'on')), fwdRow);
    out.push(fwd);
    const keys = el('section', 'box');
    keys.append(el('h3', null, '단축키 (오버레이 창이 켜져 있을 때, 게임 중에도 동작)'));
    const t = el('table', 'keys');
    for (const [k, d] of [['Ctrl+Alt+O', '오버레이 보이기/숨기기'], ['Ctrl+Alt+T', '순위표 보이기/숨기기'], ['Ctrl+Alt+H', '온보드(헤일로) 켜기/끄기'], ['Ctrl+Alt+B', '온보드 계기 바꾸기'], ['Ctrl+Alt+P', '피트 창 카드'], ['Ctrl+Alt+M', '트랙 지도'], ['Ctrl+Alt+N', '트랙 지도 코너 번호'], ['Ctrl+Alt+S', '섹터 최고 기록'], ['Ctrl+Alt+V', '스피드 트랩'], ['Ctrl+Alt+I', '세션 정보'], ['Ctrl+Alt+C', '리그 순위 카드'], ['Ctrl+Alt+D', '순위표 자리 드라이버 챔피언십'], ['Ctrl+Alt+K', '순위표 자리 컨스트럭터 챔피언십']]) {
      const tr = el('tr'); const td = el('td'); td.append(el('kbd', null, k)); tr.append(td, el('td', null, d)); t.append(tr);
    }
    keys.append(t);
    out.push(keys);
    const info = el('section', 'box');
    info.append(el('h3', null, '에셋 폴더'), el('p', 'note', '올린 로고·사진·글꼴과 설정은 이 폴더에 저장됩니다. 저장소(GitHub)에는 올라가지 않습니다.'), el('code', null, catalog.assetsDir));
    if (app) { const b = el('button', 'btn', '폴더 열기'); b.style.marginLeft = '12px'; b.onclick = () => app.openAssets(); info.append(b); }
    out.push(info);
    const imp = el('section', 'box');
    imp.append(el('h3', null, '폴더에서 한 번에 가져오기'), el('p', 'note', "공식 서체·로고·사진을 모아 둔 폴더를 고르면 이름을 보고 알맞은 칸에 넣습니다 (예: 'F1 Logo.png', 'FIA Logo.png', 'Team Logos/Ferrari.png', 'Photos/George Russell.png', 'Fonts/Formula1-Display-Bold.otf'). 같은 칸에 있던 파일은 바뀝니다. 에셋 묶음 zip 파일 경로나 그 zip을 푼 폴더를 넣어도 됩니다."));
    const path = el('input'); path.type = 'text'; path.placeholder = 'H:\\F1_font_and_logos'; path.style.width = '420px';
    const go = el('button', 'btn primary', '가져오기');
    const res = el('span', 'status');
    const runImport = async (dir) => {
      res.textContent = '가져오는 중…'; res.className = 'status';
      const r = await fetch('/api/import', { method: 'POST', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { res.textContent = j.error ?? '가져오지 못했습니다'; res.className = 'status err'; return; }
      res.textContent = j.pack ? `${j.count}개 파일을 적용했습니다${j.settings ? ' (설정 포함)' : ''}.` : `${j.count}개를 가져왔습니다.`; res.className = 'status ok';
      await load();
    };
    go.onclick = () => path.value.trim() && runImport(path.value.trim());
    const row = el('div', 'field');
    if (app) { const pick = el('button', 'btn', '폴더 고르기…'); pick.onclick = async () => { const d = await app.pickFolder(); if (d) { path.value = d; runImport(d); } }; row.append(pick); }
    row.append(path, go, res);
    imp.append(row);
    out.push(imp);
    return out;
  },
  brand() {
    const t = settings.text;
    const txt = el('section', 'box');
    txt.append(el('h3', null, '타워 머리 글자'), el('p', 'note', 'F1 로고 옆 두 줄과, 방송 로고 그림이 없을 때 대신 쓰는 글자 로고입니다.'));
    txt.append(field('로고 옆 첫 줄', textInput(t, 'fiaLine1')), field('로고 옆 둘째 줄', textInput(t, 'fiaLine2')), field('™ 표시', checkInput(t, 'trademark')),
      field('글자 로고 (그림 없을 때)', textInput(t, 'wordmark')), field('글자 로고 아래 줄', textInput(t, 'wordmarkSub')));
    const ch = el('section', 'box');
    ch.append(el('h3', null, '방송사 로고'), el('p', 'note', '오른쪽 위, F1 TV 중계에서 잰 자리(x 1603–1811, y 60–93)에 보여 줍니다. 위 "방송사 로고 (오른쪽 위)" 칸에 그림을 올리면 고른 로고 대신 그 그림을 씁니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.'));
    ch.append(field('로고', selectInput(settings.options, 'channelLogo', [['f1tv', 'F1 TV (기본)'], ['f1', 'F1'], ['espn', 'ESPN (빨강)'], ['espnWhite', 'ESPN (흰색)'], ['sky', 'Sky Sports F1'], ['off', '끄기']])));
    return [slotsBox('brand'), ch, txt];
  },
  teams() {
    const box = el('section', 'box');
    box.append(el('h3', null, '팀 색'), el('p', 'note', '타워 칩, 카드 줄, 이름 색 등에 쓰입니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.'));
    const g = el('div', 'teamc');
    const cat = catalog.categories.find((c) => c.id === 'teams');
    for (const sl of cat.slots) {
      const key = sl.slot.slice('teams/'.length, -4);
      const inp = el('input'); inp.type = 'color'; inp.value = (settings.teamColors[key] ?? defaultTeamColors[key] ?? '#888888').toLowerCase();
      const reset = el('button', 'btn', '기본');
      inp.onchange = () => { settings.teamColors[key] = inp.value.toUpperCase(); saveSettings(); };
      reset.onclick = () => { delete settings.teamColors[key]; inp.value = (defaultTeamColors[key] ?? '#888888').toLowerCase(); saveSettings(); };
      const f = el('div', 'field'); f.append(el('label', null, sl.label), inp, reset); g.append(f);
    }
    box.append(g);
    // 팀 이름 (2026-12-17 사용자): 짧은 이름 = 순위표·카드 기본, 긴 이름 = 배틀·결과 카드 팀 줄과 컨스트럭터 순위
    const nb = el('section', 'box');
    nb.append(el('h3', null, '팀 이름'), el('p', 'note', '비워 두면 기본 이름을 씁니다. 긴 이름은 배틀 카드·결과 카드의 팀 줄과 컨스트럭터 순위에 쓰이고, 비우면 짧은 이름을 씁니다. 화면에는 대문자로 나옵니다.'));
    const tbl = el('div', 'teamn');
    tbl.append(el('b', null, '팀'), el('b', null, '짧은 이름'), el('b', null, '긴 이름 (카드)'), el('span'));
    if (!settings.teamNames) settings.teamNames = {};
    for (const sl of cat.slots) {
      const key = sl.slot.slice('teams/'.length, -4);
      const def = defaultTeamNames[key]; if (!def) continue;
      const cur = settings.teamNames[key] ?? {};
      const mk = (field, ph) => {
        const i = el('input'); i.type = 'text'; i.maxLength = 40; i.placeholder = ph; i.value = cur[field] ?? '';
        i.onchange = () => { const o = { ...(settings.teamNames[key] ?? {}) }; const v = i.value.trim(); if (v) o[field] = v; else delete o[field];
          if (Object.keys(o).length) settings.teamNames[key] = o; else delete settings.teamNames[key]; saveSettings(); };
        return i;
      };
      const ni = mk('name', def.name), ci = mk('card', def.card ?? def.name);
      const reset = el('button', 'btn', '기본');
      reset.onclick = () => { delete settings.teamNames[key]; ni.value = ''; ci.value = ''; saveSettings(); };
      tbl.append(el('span', null, sl.label), ni, ci, reset);
    }
    nb.append(tbl);
    return [slotsBox('teams'), box, nb];
  },
  drivers() {
    const add = el('div', 'addrow');
    const name = el('input'); name.placeholder = '성 (예: TSUNODA)';
    const input = el('input'); input.type = 'file'; input.accept = 'image/png'; input.hidden = true;
    const b = el('button', 'btn primary', '새 드라이버 사진 올리기');
    b.onclick = () => { const n = name.value.trim().toUpperCase().replace(/[^A-Z]/g, ''); if (n.length < 2) return toast('성을 영문으로 적어 주세요', true); input.click(); };
    input.onchange = () => { const n = name.value.trim().toUpperCase().replace(/[^A-Z]/g, ''); if (input.files[0]) upload(`drivers/${n}.png`, input.files[0]); };
    add.append(name, b, input);
    const crop = el('section', 'box');
    crop.append(el('h3', null, '사진 자르기'), el('p', 'note', '리더 배너·카드에서 사진을 상반신 위주로 얼마나 자를지 정합니다. 작을수록 얼굴이 크게 나옵니다 (기본 0.9). 바꾸면 오버레이가 한 번 새로 고쳐집니다.'));
    crop.append(field('상반신 비율', numInput(settings.options, 'photoBust', 0.5, 1.2, 0.05), '0.5~1.2'));
    return [slotsBox('drivers', add), crop];
  },
  fonts() { return [slotsBox('fonts')]; },
  championship() {
    const c = settings.championship ??= { finalRound: false, points: '25,18,15,12,10,8,6,4,2,1', standings: [], teams: [], tower: { formation: true, safetyCar: true, driversSec: 12, constructorsSec: 10 } };
    c.teams ??= []; c.tower ??= { formation: true, safetyCar: true, driversSec: 12, constructorsSec: 10 };
    const TEAM_CHOICES = [['', '(자동)'], ['mercedes', 'Mercedes'], ['ferrari', 'Ferrari'], ['redbull', 'Red Bull'], ['mclaren', 'McLaren'], ['aston', 'Aston Martin'], ['alpine', 'Alpine'], ['williams', 'Williams'], ['rb', 'Racing Bulls'], ['haas', 'Haas'], ['audi', 'Audi'], ['cadillac', 'Cadillac'], ['sauber', 'Sauber']];
    const box = el('section', 'box');
    box.append(el('h3', null, "LIVE DRIVERS' CHAMPIONSHIP"), el('p', 'note', '레이스 전 리그 순위(이름, 점수)를 넣으면, 레이스 중 지금 순위의 점수를 더한 실시간 순위 카드를 하단 가운데에 띄웁니다 (단축키 Ctrl+Alt+C, 런다운으로 자동). 비추는 드라이버 줄이 흰색으로 강조됩니다. 이름은 중계 이름 또는 성으로 맞춥니다 (드라이버 이름 표를 쓰면 그 이름).'));
    const pts = textInput(c, 'points'); pts.style.width = '320px';
    box.append(field('마지막 라운드 (문장이 WILL FINISH)', checkInput(c, 'finalRound')), field('점수표 (1위부터, 쉼표)', pts));
    const t = el('table', 'sess drivers');
    const hd = el('tr'); for (const h of ['순위', '이름', '팀', '점수', '']) hd.append(el('th', null, h)); t.append(hd);
    c.standings.forEach((it, i) => {
      const tr = el('tr');
      const td = (n) => { const x = el('td'); x.append(n); tr.append(x); return x; };
      td(document.createTextNode(String(i + 1)));
      const n = textInput(it, 'name'); n.style.width = '220px'; td(n);
      it.team ??= ''; td(selectInput(it, 'team', TEAM_CHOICES));
      td(numInput(it, 'points', 0, 9999, 1));
      const del = el('button', 'btn', '삭제'); del.onclick = () => { c.standings.splice(i, 1); saveSettings(); render(); }; td(del);
      t.append(tr);
    });
    box.append(t);
    const add = el('button', 'btn', '항목 추가');
    add.onclick = () => { if (c.standings.length >= 60) return toast('최대 60명입니다', true); c.standings.push({ name: '', points: 0 }); render(); };
    const sort = el('button', 'btn', '점수순 정렬'); sort.onclick = () => { c.standings.sort((a, b) => b.points - a.points); saveSettings(); render(); };
    const file = el('input'); file.type = 'file'; file.accept = '.csv,.txt,text/csv';
    file.onchange = async () => {
      const f = file.files?.[0]; if (!f) return;
      const r = await fetch('/api/championship/csv', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Minion': '1' }, body: await f.text() }).then((x) => x.json()).catch(() => null);
      if (!r || !r.standings) return toast('읽지 못했습니다', true);
      c.standings.splice(0, c.standings.length, ...r.standings); saveSettings(); render();
      toast(`${r.standings.length}명을 가져왔습니다${r.errors.length ? ` (${r.errors.length}건 건너뜀)` : ''}`);
    };
    const row = el('div', 'row'); row.append(add, sort, el('span', 'note', 'CSV (이름, 점수):'), file);
    box.append(row);
    const tb = el('section', 'box');
    tb.append(el('h3', null, '컨스트럭터 순위'), el('p', 'note', '비워 두면 위 드라이버 점수를 팀별로 합칩니다 (팀 칸, 없으면 지금 게임에서 같은 이름의 차 팀).'));
    const tt = el('table', 'sess drivers');
    const th = el('tr'); for (const h of ['팀', '점수', '']) th.append(el('th', null, h)); tt.append(th);
    c.teams.forEach((it, i) => {
      const tr = el('tr'); const td = (n) => { const x = el('td'); x.append(n); tr.append(x); };
      td(selectInput(it, 'team', TEAM_CHOICES.slice(1))); td(numInput(it, 'points', 0, 9999, 1));
      const del = el('button', 'btn', '삭제'); del.onclick = () => { c.teams.splice(i, 1); saveSettings(); render(); }; td(del);
      tt.append(tr);
    });
    const addT = el('button', 'btn', '항목 추가'); addT.onclick = () => { if (c.teams.length >= 12) return; c.teams.push({ team: 'mercedes', points: 0 }); saveSettings(); render(); };
    tb.append(tt, addT);
    const tw = el('section', 'box');
    tw.append(el('h3', null, '순위표 자리 챔피언십 표'), el('p', 'note', '순위표가 잠깐 드라이버 → 컨스트럭터 챔피언십 표로 바뀌었다가 돌아옵니다 (2025 상파울루 중계 모양). 손으로 띄우기: Ctrl+Alt+D 드라이버, Ctrl+Alt+K 컨스트럭터. 레이스가 시작되거나 세이프티카가 들어가면 자동 표는 바로 거둡니다.'));
    tw.append(field('포메이션 랩 때 자동', checkInput(c.tower, 'formation')), field('세이프티카·VSC 때 자동 (나올 때마다 한 번)', checkInput(c.tower, 'safetyCar')),
      field('드라이버 표 (초)', numInput(c.tower, 'driversSec', 3, 60, 1)), field('컨스트럭터 표 (초)', numInput(c.tower, 'constructorsSec', 3, 60, 1)));
    return [box, tb, tw];
  },
  driverTable() {
    const list = settings.drivers ??= [];
    const box = el('section', 'box');
    box.append(el('h3', null, '드라이버 이름·번호·약자 표'), el('p', 'note', '리그·온라인에서 게임 이름(게이머태그)을 중계 이름으로 바꿉니다. 순위표 약자, 카드 이름, 드라이버 사진(성 이름 파일)이 모두 이 이름을 씁니다. 게임 이름 칸에 #33처럼 쓰면 게임 차량 번호로 맞춥니다. 비운 칸은 게임 값을 그대로 씁니다.'));
    const t = el('table', 'sess drivers');
    const hd = el('tr'); for (const h of ['게임 이름', '중계 이름 (성은 마지막 단어)', '약자', '번호', '']) hd.append(el('th', null, h)); t.append(hd);
    list.forEach((it, i) => {
      const tr = el('tr');
      const td = (n) => { const c = el('td'); c.append(n); tr.append(c); return c; };
      const m = textInput(it, 'match'); m.placeholder = 'xX_Max_Xx 또는 #33'; td(m);
      const n = textInput(it, 'name'); n.placeholder = 'Max VERSTAPPEN'; n.style.width = '220px'; td(n);
      const c = textInput(it, 'code'); c.maxLength = 3; c.style.width = '56px'; c.placeholder = 'VER'; c.addEventListener('input', () => { c.value = c.value.toUpperCase(); it.code = c.value; }); td(c);
      const no = el('input'); no.type = 'number'; no.min = 0; no.max = 99; no.style.width = '64px'; no.value = it.number ?? ''; no.onchange = () => { it.number = no.value === '' ? null : Math.max(0, Math.min(99, Math.round(Number(no.value)))); saveSettings(); }; td(no);
      const del = el('button', 'btn', '삭제'); del.onclick = () => { list.splice(i, 1); saveSettings(); render(); }; td(del);
      t.append(tr);
    });
    box.append(t);
    const add = el('button', 'btn', '항목 추가');
    add.onclick = () => { if (list.length >= 60) return toast('최대 60명입니다', true); list.push({ match: '', name: '', code: '', number: null }); render(); };
    const live = el('button', 'btn', '지금 게임 참가자 채우기');
    live.onclick = async () => {
      const d = await fetch('/api/participants').then((r) => r.json()).catch(() => null);
      const ps = d?.participants ?? [];
      if (!ps.length) return toast('게임에서 받은 참가자가 없습니다', true);
      let added = 0;
      for (const p of ps) if (!list.some((e) => e.match.trim().toLowerCase() === p.game.trim().toLowerCase()) && list.length < 60) { list.push({ match: p.game, name: '', code: '', number: null }); added++; }
      saveSettings(); render(); toast(`${added}명을 추가했습니다`);
    };
    const row = el('div', 'row'); row.append(add, live);
    box.append(row);
    const imp = el('section', 'box');
    imp.append(el('h3', null, 'CSV 가져오기'), el('p', 'note', '머리글이 있으면 열 이름으로 찾습니다 (match·gamertag·게임 / name·이름 / code·약자 / number·번호). 머리글이 없으면 게임 이름, 중계 이름, 약자, 번호 순서입니다. 가져오면 표 전체가 바뀝니다.'));
    const file = el('input'); file.type = 'file'; file.accept = '.csv,.txt,text/csv';
    const res = el('span', 'status');
    file.onchange = async () => {
      const f = file.files?.[0]; if (!f) return;
      const text = await f.text();
      const r = await fetch('/api/drivers/csv', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Minion': '1' }, body: text }).then((x) => x.json()).catch(() => null);
      if (!r || !r.entries) { res.textContent = '읽지 못했습니다'; return; }
      list.splice(0, list.length, ...r.entries); saveSettings(); render();
      toast(`${r.entries.length}명을 가져왔습니다${r.errors.length ? ` (${r.errors.length}건 건너뜀)` : ''}`);
    };
    imp.append(file, res);
    return [box, imp];
  },
  tracker() {
    const box = el('section', 'box');
    const open = el('a', 'btn', '트래커 화면 열기'); open.href = '/tracker/'; open.target = '_blank';
    const cal = el('a', 'btn', '지도 맞추기 (맞춤 모드)'); cal.href = '/tracker/?calibrate=1'; cal.target = '_blank';
    const row = el('div', 'row'); row.append(open, cal);
    box.append(el('h3', null, '/tracker/ 전체 화면'), el('p', 'note', '서킷 배경 그림 위에 순위표와 차 위치를 보여 주는 전체 화면 페이지입니다 (OBS 브라우저 소스: http://localhost:8080/tracker/). 그림이 없으면 우리 트랙 선으로 그립니다. 그림을 넣었으면 맞춤 모드에서 지도를 끌어 그림의 트랙에 맞춘 뒤 저장하세요: 끌기 = 옮기기, 휠 = 크기, Shift+휠 = 회전.'), row);
    return [box, slotsBox('tracker')];
  },
  layout() {
    const box = el('section', 'box');
    box.append(el('h3', null, '끌어서 옮기기'), el('p', 'note', '상자를 끌면 그 그래픽 묶음이 옮겨집니다. 화면 가운데나 다른 그래픽의 가장자리·가운데 가까이 가면 자석처럼 붙고 노란 안내선이 보입니다 (Alt를 누른 채 끌면 자유롭게). 휠을 굴리면 크기가 바뀝니다. 바로 저장되고 실행 중인 오버레이에도 곧바로 반영됩니다. 그래픽이 보이려면 게임이나 가짜 레이스(npm run mock)가 돌고 있어야 합니다.'));
    const marks = [];
    let k = 1, frame = null;
    // 지금 화면에 떠 있는 그래픽은 실제 자리(미리보기 안 요소들의 범위)를, 안 떠 있으면 기본 자리를 그린다
    const measure = (g) => {
      const doc = frame?.contentDocument; if (!doc) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (r) => { if (r.width < 2 || r.height < 2 || r.width > 1900) return false; x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); return true; };
      for (const id of g.sel) {
        const n = doc.getElementById(id); if (!n || n.classList.contains('layout-off')) continue;
        if (!add(n.getBoundingClientRect())) for (const c of n.children) add(c.getBoundingClientRect());
      }
      return x0 < x1 ? [x0, y0, x1 - x0, y1 - y0] : null;
    };
    const place = () => {
      for (const mk of marks) {
        const { g, m } = mk; const it = settings.layout[g.id];
        let r;
        if (mk.drag) { const d = mk.drag; r = [d.r[0] + (it.x - d.x), d.r[1] + (it.y - d.y), d.r[2] * it.scale / d.sc, d.r[3] * it.scale / d.sc]; }
        else { const live = measure(g); mk.live = !!live; r = live ?? [g.box[0] + it.x, g.box[1] + it.y, g.box[2] * it.scale, g.box[3] * it.scale]; }
        m.style.left = `${r[0] * k}px`; m.style.top = `${r[1] * k}px`; m.style.width = `${r[2] * k}px`; m.style.height = `${r[3] * k}px`;
        m.classList.toggle('off', !it.on); m.classList.toggle('live', !!mk.live);
      }
    };
    const pv = previewFrame((kk) => { k = kk; place(); });
    frame = pv.querySelector('iframe');
    const tick = setInterval(() => { if (!document.body.contains(pv)) return clearInterval(tick); if (!marks.some((mk) => mk.drag)) place(); }, 400);
    // ── 자석 맞춤 ──
    const SNAP = 8; // 화면 px
    const guideEls = [];
    const showGuides = (lines) => {
      while (guideEls.length > lines.length) guideEls.pop().remove();
      while (guideEls.length < lines.length) { const gl = el('i', 'guide'); pv.append(gl); guideEls.push(gl); }
      lines.forEach((ln, i) => { const gl = guideEls[i]; gl.className = `guide ${ln.axis}`; if (ln.axis === 'v') { gl.style.left = `${ln.at * k}px`; gl.style.top = '0'; } else { gl.style.top = `${ln.at * k}px`; gl.style.left = '0'; } });
    };
    const snapMove = (mk, dx, dy) => {
      const r = mk.drag.r; const x0 = r[0] + dx, y0 = r[1] + dy, w = r[2], h = r[3];
      // 붙을 수 있는 선: 화면 가운데·가장자리(여백 40px)와 다른 그래픽 상자의 왼쪽·가운데·오른쪽 / 위·가운데·아래
      const vx = [960, 0, 1920, 40, 1880], hy = [540, 0, 1080, 30, 1050];
      for (const o of marks) {
        if (o === mk || o.m.classList.contains('off')) continue;
        const L = parseFloat(o.m.style.left) / k, T = parseFloat(o.m.style.top) / k, W = parseFloat(o.m.style.width) / k, H = parseFloat(o.m.style.height) / k;
        if (!(W > 0 && H > 0)) continue;
        vx.push(L, L + W / 2, L + W); hy.push(T, T + H / 2, T + H);
      }
      const best = (edges, lines) => { let b = null; for (const e of edges) for (const l of lines) { const d = l - e; if (Math.abs(d) <= SNAP && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, at: l }; } return b; };
      const bx = best([x0, x0 + w / 2, x0 + w], vx), by = best([y0, y0 + h / 2, y0 + h], hy);
      const lines = []; if (bx) lines.push({ axis: 'v', at: bx.at }); if (by) lines.push({ axis: 'h', at: by.at });
      return { dx: dx + (bx?.d ?? 0), dy: dy + (by?.d ?? 0), lines };
    };
    for (const g of layoutGroups) {
      const m = el('div', 'mark'); m.append(el('span', null, g.label.replace(/ \(.*\)$/, '')));
      const mk = { g, m, drag: null, live: false };
      const rectNow = () => [parseFloat(m.style.left) / k, parseFloat(m.style.top) / k, parseFloat(m.style.width) / k, parseFloat(m.style.height) / k];
      m.onpointerdown = (e) => {
        e.preventDefault(); m.setPointerCapture(e.pointerId);
        const it = settings.layout[g.id]; const sx = e.clientX, sy = e.clientY;
        mk.drag = { r: rectNow(), x: it.x, y: it.y, sc: it.scale };
        m.onpointermove = (ev) => {
          let dx = (ev.clientX - sx) / k, dy = (ev.clientY - sy) / k;
          // 자석: 화면 가운데·가장자리 여백, 다른 그래픽의 가장자리·가운데에 8px 안으로 오면 붙인다 (Alt를 누르면 끔)
          const snap = ev.altKey ? null : snapMove(mk, dx, dy);
          if (snap) { dx = snap.dx; dy = snap.dy; }
          showGuides(snap?.lines ?? []);
          it.x = Math.round(mk.drag.x + dx); it.y = Math.round(mk.drag.y + dy); place(); saveSettings();
        };
        m.onpointerup = () => { m.onpointermove = null; showGuides([]); setTimeout(() => { mk.drag = null; }, 900); };
      };
      m.onwheel = (e) => {
        e.preventDefault(); const it = settings.layout[g.id];
        if (!mk.drag) mk.drag = { r: rectNow(), x: it.x, y: it.y, sc: it.scale };
        it.scale = Math.round(Math.min(2, Math.max(0.4, it.scale + (e.deltaY < 0 ? 0.05 : -0.05))) * 100) / 100; place(); saveSettings();
        clearTimeout(mk.wt); mk.wt = setTimeout(() => { mk.drag = null; }, 900);
      };
      marks.push(mk); pv.append(m);
    }
    box.append(pv);
    const all = el('button', 'btn warn', '모두 원래대로');
    all.onclick = () => { for (const g of layoutGroups) Object.assign(settings.layout[g.id], { on: true, x: 0, y: 0, scale: 1 }); saveSettings(); render(); };
    const r = el('div', 'field'); r.append(all); box.append(r);
    return [box, layoutBox(layoutGroups.map((g) => g.id))];
  },
  tower() {
    const box = el('section', 'box');
    box.append(el('h3', null, '순위표'), el('p', 'note', '레이스는 간격·리더 차이를 자동으로 돌려 보여 주고, 세이프티카 중에는 이름 → PIT STOPS → GAINED/LOST 순으로 바뀝니다. 게임 중 Ctrl+Alt+T로 숨기거나 다시 띄울 수 있습니다. 팀 색은 "팀 로고·색"에서 바꿉니다.'));
    return [box, layoutBox(['tower'])];
  },
  lapTimer() {
    const o = settings.options;
    const box = el('section', 'box');
    box.append(el('h3', null, '랩 타이머'), el('p', 'note', '예선·연습에서 달리는 차의 랩 타임과 섹터를 아래쪽에 보여 줍니다. 예선은 항상 가운데 칸, 연습은 아래에서 고릅니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.'));
    box.append(field('연습 주행 위치', selectInput(o, 'practiceLapTimer', [['columns', '예선처럼 가운데 칸 (브라질 FP3)'], ['right', '오른쪽에 붙임 (브라질 FP2)']])));
    // 방송 연출 (2026-12-16): 어떤 랩을 띄울지
    const md = el('section', 'box');
    md.append(el('h3', null, '표시 모드'), el('p', 'note', '방송 모드는 화면에 비추는 차(관전 차, 관전이 아니면 내 차)의 의미 있는 랩만 띄웁니다: 런의 첫 시도, 개인·세션 최고 페이스, 보라 섹터, 탈락권, 세션 막판. 롱런·아웃 랩·인 랩은 띄우지 않고, 관전 대상이 바뀌면 이전 차 시계를 바로 내립니다. 운영 화면(/debug/)에서 강조한 차는 바로 뜹니다.'));
    md.append(field('모드', selectInput(o, 'lapTimerMode', [['broadcast', 'BROADCAST: 방송처럼 (기본)'], ['conservative', 'CONSERVATIVE: 아주 중요한 랩만'], ['frequent', 'FREQUENT: 예전처럼 플라잉 랩 차를 3칸까지'], ['player', 'PLAYER HUD: 내 차를 매 랩'], ['manual', 'MANUAL: 운영자가 강조한 차만'], ['off', 'OFF: 자동 표시 끄기']])));
    const exposure = (key, title) => {
      const sec = el('section', 'box');
      sec.append(el('h3', null, title));
      const c = o[key] ??= {};
      for (const f of lapTimerFields) {
        if (f.kind === 'bool') { sec.append(field(f.label, checkInput(c, f.key))); continue; }
        const proxy = { get v() { return (c[f.key] ?? f.min) / 1000; }, set v(x) { c[f.key] = Math.round(x * 1000); } };
        sec.append(field(f.label, numInput(proxy, 'v', f.min / 1000, f.max / 1000, 0.1), '초'));
      }
      return sec;
    };
    return [box, md, exposure('lapTimerPractice', '연습 세션 노출'), exposure('lapTimerQuali', '예선 세션 노출'), layoutBox(['lapTimer'])];
  },
  pitTimer() {
    const g = settings.graphics;
    const box = el('section', 'box');
    box.append(el('h3', null, '피트박스 타이머'), el('p', 'note', '차가 피트에 들어가면 오른쪽 아래에 IN PIT → 정지 시간 → 피트 레인 시간을 보여 줍니다.'));
    const sc = el('section', 'box');
    sc.append(el('h3', null, '세이프티카 피트 손실'), el('p', 'note', '세이프티카·VSC가 나오고 10초 뒤 오른쪽 아래에 "PIT STOPS +12s TIME LOST UNDER SC / VSC" 상자를 20초 보여 줍니다 (값은 이번 레이스 피트 레인 시간으로 추정).'));
    sc.append(field('피트 손실 상자 표시', checkInput(g, 'scPitLoss')));
    return [box, sc, layoutBox(['pitTimer'])];
  },
  banners() {
    const g = settings.graphics;
    const st = el('section', 'box');
    st.append(el('h3', null, '페널티 연출'), el('p', 'note', '켜면 접촉이나 페널티가 났을 때 먼저 "UNDER INVESTIGATION" 배너와 순위표 노란 !를 보여 주고, 정한 시간 뒤 결과(페널티 또는 NO FURTHER INVESTIGATION)를 보여 줍니다. 끄면 게임이 준 페널티를 바로 보여 줍니다. 표시만 바뀌고 게임 판정은 바뀌지 않습니다.'));
    st.append(field('연출 모드', checkInput(g, 'stewards')), field('조사 배너 → 결과까지 (초)', numInput(g, 'verdictSec', 3, 120), '3~120'),
      field('접촉 뒤 페널티를 같은 사건으로 볼 시간 (초)', numInput(g, 'collisionWindowSec', 1, 60), '1~60'));
    const info = el('section', 'box');
    info.append(el('h3', null, '알림 배너'), el('p', 'note', '새 리더, 페널티, 레이스 컨트롤, 패스티스트 랩, 섹터 최고 기록, LAPS TO GO가 위쪽에 자동으로 뜹니다.'));
    return [info, st, layoutBox(['banners', 'lapsToGo'])];
  },
  telemetry() {
    const o = settings.options;
    const box = el('section', 'box');
    box.append(el('h3', null, '텔레메트리 HUD'), el('p', 'note', '온보드 화면에서 속도·기어·RPM·배터리를 보여 줍니다. Ctrl+Alt+H로 켜고 끄고, Ctrl+Alt+B로 계기를 바꿉니다. 여기서는 처음 켤 때의 계기를 고릅니다.'));
    box.append(field('기본 계기', selectInput(o, 'onboardStyle', [['halo', '헤일로'], ['halo2', '헤일로 + 아래 호 (AERO·트랙맵·GAP)'], ['box', '속도 상자 (T-cam)']])));
    return [box, layoutBox(['telemetry', 'liveSpeed'])];
  },
  battle() {
    const o = settings.options;
    const box = el('section', 'box');
    box.append(el('h3', null, '배틀 카드'), el('p', 'note', '1초 안쪽으로 붙은 배틀이 이어지면 아래쪽에 두 드라이버를 보여 줍니다. 바꾸면 오버레이가 한 번 새로 고쳐집니다.'));
    box.append(field('모양', selectInput(o, 'duelStyle', [['battery', 'BATTERY POWER 막대 (디자인 참고)'], ['china', '중국 GP 카드'], ['classic', '예전 배틀 카드 + 속도 비교']])));
    // 배틀 그래픽 빈도 (베타 피드백 2026-12-16): 타워 BATTLE FOR·배터리 카드·배틀 카드·배틀 예고를 얼마나 자주 띄울지
    const fq = el('section', 'box');
    fq.append(el('h3', null, '배틀 그래픽 빈도'), el('p', 'note', '타워의 BATTLE FOR 표시와 아래쪽 배틀 카드를 얼마나 자주 띄울지 정합니다. 배틀이 감지돼도 바로 띄우지 않고, 최대 표시 시간과 쿨타임을 지켜 다른 드라이버들의 간격을 볼 시간을 남깁니다. 선두 배틀, 마지막 2랩, 추월 직후는 쿨타임을 건너뛸 수 있습니다.'));
    const custom = el('div', 'custom-battle');
    const sel = selectInput(o, 'battleFrequency', [['off', 'OFF: 배틀 그래픽 끄기'], ['low', 'LOW: 타워 간격 읽기 우선'], ['normal', 'NORMAL: 균형 (기본)'], ['high', 'HIGH: 예전처럼 배틀이 이어지는 동안 계속'], ['custom', 'CUSTOM: 직접 정하기']]);
    const showCustom = () => { custom.hidden = o.battleFrequency !== 'custom'; };
    sel.addEventListener('change', showCustom);
    fq.append(field('빈도', sel));
    const c = o.battleCustom ??= {};
    for (const f of battleCustomFields) {
      // 값은 ms로 저장하고 화면에는 초로 보여 준다
      const proxy = { get v() { return (c[f.key] ?? f.min) / 1000; }, set v(x) { c[f.key] = Math.round(x * 1000); } };
      custom.append(field(f.label, numInput(proxy, 'v', f.min / 1000, f.max / 1000, f.step / 1000), '초'));
    }
    fq.append(custom); showCustom();
    return [box, fq, layoutBox(['battle'])];
  },
  trackMap() {
    const box = el('section', 'box');
    box.append(el('h3', null, '트랙맵'), el('p', 'note', 'Ctrl+Alt+M으로 지도를, Ctrl+Alt+N으로 코너 번호를 켜고 끕니다. 트랙 모양은 차가 달리면서 배웁니다 (첫 랩 뒤부터 보입니다). 배운 모양은 서킷별로 저장돼 다음 실행에도 바로 보입니다. 코너 번호·방향·지도 회전을 서킷마다 바꾸려면 "서킷 편집기"로 가세요.'));
    const go = el('button', 'btn primary', '서킷 편집기 열기'); go.onclick = () => { current = 'circuits'; nav(); render(); };
    // 전역 표시 설정 (모든 서킷 기본값). 서킷 편집기에서 서킷마다 덮어쓸 수 있다
    const st = settings.options.trackMapStyle;
    box.append(field('코너 번호 표시', checkInput(st, 'showCorners')), go);
    const groups = [['map', '지도 디자인 (전역 기본값)'], ['halo', '헤일로 코너 (전역 기본값)'], ['flags', '마샬 구간·황색기 (전역 기본값)']];
    const boxes = groups.map(([g, title]) => { const b = el('section', 'box'); b.append(el('h3', null, title)); return [g, b]; });
    window.CircuitEditor.fields().then((fields) => {
      for (const [g, b] of boxes) for (const f of fields.filter((x) => x.group === g && x.key !== 'showCorners')) {
        let inp;
        if (f.kind === 'bool') inp = checkInput(st, f.key);
        else if (f.kind === 'num') inp = numInput(st, f.key, f.min, f.max, f.step);
        else if (f.kind === 'color') { inp = el('input'); inp.type = 'color'; inp.value = st[f.key]; inp.onchange = () => { st[f.key] = inp.value; saveSettings(); }; }
        else inp = selectInput(st, f.key, f.options);
        b.append(field(f.label, inp));
      }
    }).catch(() => {});
    return [box, ...boxes.map(([, b]) => b), layoutBox(['trackMap'])];
  },
  circuits() { return window.CircuitEditor.page(toast); },
  teamRadio() {
    const box = el('section', 'box');
    box.append(el('h3', null, '팀 라디오'), el('p', 'note', '게임은 무전 내용을 보내지 않아서, 운영 화면(/debug/)에서 드라이버와 문장을 골라 띄웁니다.'));
    return [box, layoutBox(['teamRadio'])];
  },
  info() {
    const box = el('section', 'box');
    box.append(el('h3', null, '정보 카드'), el('p', 'note', '피트 창(Ctrl+Alt+P), 섹터 최고 기록(Ctrl+Alt+S), 스피드 트랩(Ctrl+Alt+V), 세션 정보(Ctrl+Alt+I)입니다.'));
    return [box, layoutBox(['info', 'driverId'])];
  },
  remote() {
    const box = el('section', 'box');
    box.append(el('h3', null, '다른 기기에서 보기'), el('p', 'note', '같은 공유기(와이파이)에 있는 휴대폰·태블릿·다른 PC의 브라우저에서 아래 주소를 열면 오버레이를 볼 수 있습니다. 방송용 PC의 OBS에는 "방송용" 주소를 브라우저 소스(1920×1080)로 넣으세요. 안 열리면 Windows 방화벽에서 이 앱의 접속을 허용해 주세요. 설정은 이 PC에서만 바꿀 수 있습니다.'));
    const list = el('div'); box.append(list);
    fetch('/api/network').then((r) => r.json()).then((n) => {
      const hosts = ['localhost', ...n.addrs];
      for (const h of hosts) {
        for (const [path, what] of [['/broadcast/', '방송용 (투명 배경, OBS)'], ['/broadcast/?preview', '미리보기 (배경 있음)'], ['/debug/', '운영 화면 (모드·팀 라디오)']]) {
          const u = `http://${h}:${n.port}${path}`;
          const f = el('div', 'field'); const a = el('a', 'url', u); a.href = u; a.target = '_blank';
          const cp = el('button', 'btn', '복사'); cp.onclick = () => navigator.clipboard.writeText(u).then(() => toast('복사했습니다.'));
          f.append(el('label', null, h === 'localhost' ? `이 PC · ${what}` : `${h} · ${what}`), a, cp); list.append(f);
        }
      }
      if (!n.addrs.length) list.append(el('p', 'note', '공유기에 연결된 네트워크를 찾지 못했습니다.'));
    });
    return [box];
  },
  pack() {
    // 사용자 2026-12-13: 넣어 둔 에셋 전부를 파일 하나로 묶어 한 번에 다시 적용
    const ex = el('section', 'box');
    ex.append(el('h3', null, '묶음 파일로 내보내기'), el('p', 'note', '지금 넣어 둔 로고·사진·글꼴·헤일로 디자인과 설정(배치, 옵션, 팀 색)을 zip 파일 하나로 저장합니다. 새로 설치하거나 다른 PC로 옮길 때 이 파일 하나만 가져오면 됩니다. 공식 에셋이 들어 있으니 남에게 공유하지 마세요.'));
    const dl = el('a', 'btn primary', '묶음 파일 저장…'); dl.href = '/api/pack'; dl.setAttribute('download', '');
    const r1 = el('div', 'field'); r1.append(dl); ex.append(r1);
    const im = el('section', 'box');
    im.append(el('h3', null, '묶음 파일 가져오기'), el('p', 'note', '내보낸 zip 파일을 고르면 안의 파일을 모두 제자리에 넣고 설정도 그대로 적용합니다. 같은 이름의 파일은 바뀌고, 묶음에 없는 파일은 그대로 남습니다. zip 파일을 이 창에 끌어다 놓아도 됩니다. 압축을 풀 필요는 없습니다.'));
    const file = el('input'); file.type = 'file'; file.accept = '.zip,application/zip';
    const res = el('span', 'status');
    file.onchange = async () => {
      const f = file.files?.[0]; if (!f) return;
      res.textContent = '가져오는 중…'; res.className = 'status';
      const j = await applyPackFile(f);
      res.textContent = j ? `${j.count}개 파일을 적용했습니다${j.settings ? ' (설정 포함)' : ''}.` : '가져오지 못했습니다'; res.className = `status ${j ? 'ok' : 'err'}`;
    };
    file.hidden = true; const pick = el('button', 'btn primary', '묶음 파일 고르기…'); pick.onclick = () => file.click();
    const r2 = el('div', 'field'); r2.append(pick, file, res); im.append(r2);
    return [ex, im];
  },
  diag() {
    const box = el('section', 'box');
    box.append(el('h3', null, '진단 정보 (버그 리포트용)'), el('p', 'note', '문제가 생기면 아래 내용을 복사해서 보내 주세요. 게임 데이터가 들어오고 있는지(받은 패킷 수, 마지막 패킷), 에셋이 몇 개 들어가 있는지 볼 수 있습니다.'));
    const pre = el('pre', 'diag', '불러오는 중…');
    const refresh = el('button', 'btn', '새로 고침'), copy = el('button', 'btn primary', '복사');
    const get = () => fetch('/api/diag').then((r) => r.json()).then(async (d) => {
      if (app) d.app = await app.version().catch(() => null);
      d.userAgent = navigator.userAgent;
      pre.textContent = JSON.stringify(d, null, 2);
    }).catch(() => (pre.textContent = '서버에 연결하지 못했습니다.'));
    refresh.onclick = get; copy.onclick = () => navigator.clipboard.writeText(pre.textContent).then(() => toast('복사했습니다.'));
    const r = el('div', 'field'); r.append(copy, refresh);
    box.append(r, pre); get();
    return [box];
  },
  preview() {
    const box = el('section', 'box');
    box.append(el('h3', null, '오버레이 미리보기'), el('p', 'note', '지금 서버가 그리는 화면입니다. 게임이나 가짜 레이스(npm run mock)가 돌고 있어야 그래픽이 보입니다.'));
    box.append(previewFrame());
    return [box];
  },
};

function render() {
  const m = $('main'); m.textContent = '';
  const title = PAGES.find((p) => Array.isArray(p) && p[0] === current)[1];
  m.append(el('h2', null, title), ...pages[current]());
}

// 에셋 묶음 zip을 설정 창 아무 데나 끌어다 놓으면 바로 적용 (2026-12-13)
async function applyPackFile(f) {
  toast('묶음 파일을 적용하는 중…');
  const r = await fetch('/api/pack', { method: 'POST', headers: { ...W, 'Content-Type': 'application/zip' }, body: await f.arrayBuffer() }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) { toast(j.error ?? '가져오지 못했습니다', true); return null; }
  await load(); render(); toast(`${j.count}개 파일을 적용했습니다${j.settings ? ' (설정 포함)' : ''}.`);
  return j;
}
addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === 'file')) e.preventDefault(); });
addEventListener('drop', (e) => {
  const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.name.toLowerCase().endsWith('.zip'));
  if (!f) return; e.preventDefault(); applyPackFile(f);
});

(async () => {
  if (app) app.version().then((v) => ($('ver').textContent = `v${v}`)).catch(() => {});
  try { await load(); } catch { $('main').textContent = '오버레이 서버에 연결하지 못했습니다.'; return; }
  nav(); render();
})();
