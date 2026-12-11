// 설정 창. 서버 API(/api/catalog, /api/settings, /api/assets)를 쓴다.
// 데스크톱 앱(desktop/app.cjs) 안에서 열리면 window.minionApp 으로 오버레이 창을 켜고 끌 수 있다.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const app = window.minionApp ?? null;
const W = { 'X-Minion': '1' };

let catalog = null;
let settings = null;
let defaultTeamColors = {};
let current = 'general';

const PAGES = [
  ['general', '일반'],
  ['brand', '브랜드 로고·글자'],
  ['teams', '팀 로고·색'],
  ['drivers', '드라이버 사진'],
  ['fonts', '글꼴'],
  ['graphics', '그래픽 동작'],
  ['preview', '미리보기'],
];

function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg; t.className = `toast${err ? ' err' : ''}`; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

async function load() {
  const [c, s] = await Promise.all([fetch('/api/catalog').then((r) => r.json()), fetch('/api/settings').then((r) => r.json())]);
  catalog = c; settings = s.settings; defaultTeamColors = s.defaultTeamColors;
}

function nav() {
  const n = $('nav'); n.textContent = '';
  for (const [id, title] of PAGES) {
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
function saveSettings() {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    const r = await fetch('/api/settings', { method: 'PUT', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error ?? '저장하지 못했습니다', true);
    settings = j.settings;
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
function numInput(obj, key, min, max) { const i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.value = obj[key]; i.onchange = () => { obj[key] = Math.min(max, Math.max(min, Number(i.value) || min)); i.value = obj[key]; saveSettings(); }; return i; }

// ───── 페이지 ─────
const pages = {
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
    const keys = el('section', 'box');
    keys.append(el('h3', null, '단축키 (오버레이 창이 켜져 있을 때, 게임 중에도 동작)'));
    const t = el('table', 'keys');
    for (const [k, d] of [['Ctrl+Alt+O', '오버레이 보이기/숨기기'], ['Ctrl+Alt+T', '순위표 보이기/숨기기'], ['Ctrl+Alt+H', '온보드(헤일로) 켜기/끄기'], ['Ctrl+Alt+B', '온보드 계기 바꾸기'], ['Ctrl+Alt+P', '피트 창 카드'], ['Ctrl+Alt+M', '트랙 지도'], ['Ctrl+Alt+S', '섹터 최고 기록'], ['Ctrl+Alt+V', '스피드 트랩'], ['Ctrl+Alt+I', '세션 정보']]) {
      const tr = el('tr'); const td = el('td'); td.append(el('kbd', null, k)); tr.append(td, el('td', null, d)); t.append(tr);
    }
    keys.append(t);
    out.push(keys);
    const info = el('section', 'box');
    info.append(el('h3', null, '에셋 폴더'), el('p', 'note', '올린 로고·사진·글꼴과 설정은 이 폴더에 저장됩니다. 저장소(GitHub)에는 올라가지 않습니다.'), el('code', null, catalog.assetsDir));
    if (app) { const b = el('button', 'btn', '폴더 열기'); b.style.marginLeft = '12px'; b.onclick = () => app.openAssets(); info.append(b); }
    out.push(info);
    const imp = el('section', 'box');
    imp.append(el('h3', null, '폴더에서 한 번에 가져오기'), el('p', 'note', "공식 서체·로고·사진을 모아 둔 폴더를 고르면 이름을 보고 알맞은 칸에 넣습니다 (예: 'F1 Logo.png', 'FIA Logo.png', 'Team Logos/Ferrari.png', 'Photos/George Russell.png', 'Fonts/Formula1-Display-Bold.otf'). 같은 칸에 있던 파일은 바뀝니다."));
    const path = el('input'); path.type = 'text'; path.placeholder = 'H:\\F1_font_and_logos'; path.style.width = '420px';
    const go = el('button', 'btn primary', '가져오기');
    const res = el('span', 'status');
    const runImport = async (dir) => {
      res.textContent = '가져오는 중…'; res.className = 'status';
      const r = await fetch('/api/import', { method: 'POST', headers: { ...W, 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { res.textContent = j.error ?? '가져오지 못했습니다'; res.className = 'status err'; return; }
      res.textContent = `${j.count}개를 가져왔습니다.`; res.className = 'status ok';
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
    return [slotsBox('brand'), txt];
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
    return [slotsBox('teams'), box];
  },
  drivers() {
    const add = el('div', 'addrow');
    const name = el('input'); name.placeholder = '성 (예: TSUNODA)';
    const input = el('input'); input.type = 'file'; input.accept = 'image/png'; input.hidden = true;
    const b = el('button', 'btn primary', '새 드라이버 사진 올리기');
    b.onclick = () => { const n = name.value.trim().toUpperCase().replace(/[^A-Z]/g, ''); if (n.length < 2) return toast('성을 영문으로 적어 주세요', true); input.click(); };
    input.onchange = () => { const n = name.value.trim().toUpperCase().replace(/[^A-Z]/g, ''); if (input.files[0]) upload(`drivers/${n}.png`, input.files[0]); };
    add.append(name, b, input);
    return [slotsBox('drivers', add)];
  },
  fonts() { return [slotsBox('fonts')]; },
  graphics() {
    const g = settings.graphics;
    const st = el('section', 'box');
    st.append(el('h3', null, '페널티 연출'), el('p', 'note', '켜면 접촉이나 페널티가 났을 때 먼저 "UNDER INVESTIGATION" 배너와 순위표 노란 !를 보여 주고, 정한 시간 뒤 결과(페널티 또는 NO FURTHER INVESTIGATION)를 보여 줍니다. 끄면 게임이 준 페널티를 바로 보여 줍니다. 표시만 바뀌고 게임 판정은 바뀌지 않습니다.'));
    st.append(field('연출 모드', checkInput(g, 'stewards')), field('조사 배너 → 결과까지 (초)', numInput(g, 'verdictSec', 3, 120), '3~120'),
      field('접촉 뒤 페널티를 같은 사건으로 볼 시간 (초)', numInput(g, 'collisionWindowSec', 1, 60), '1~60'));
    const sc = el('section', 'box');
    sc.append(el('h3', null, '세이프티카'), el('p', 'note', '세이프티카·VSC가 나오고 10초 뒤 오른쪽 아래에 "PIT STOPS +12s TIME LOST UNDER SC / VSC" 상자를 20초 보여 줍니다 (값은 이번 레이스 피트 레인 시간으로 추정).'));
    sc.append(field('피트 손실 상자 표시', checkInput(g, 'scPitLoss')));
    return [st, sc];
  },
  preview() {
    const box = el('section', 'box');
    box.append(el('h3', null, '오버레이 미리보기'), el('p', 'note', '지금 서버가 그리는 화면입니다. 게임이나 가짜 레이스(npm run mock)가 돌고 있어야 그래픽이 보입니다.'));
    const pv = el('div', 'preview'); const f = el('iframe'); f.src = '/broadcast/?preview'; pv.append(f); box.append(pv);
    const fit = () => { f.style.transform = `scale(${pv.clientWidth / 1920})`; };
    new ResizeObserver(fit).observe(pv);
    return [box];
  },
};

function render() {
  const m = $('main'); m.textContent = '';
  const title = PAGES.find(([id]) => id === current)[1];
  m.append(el('h2', null, title), ...pages[current]());
}

(async () => {
  if (app) app.version().then((v) => ($('ver').textContent = `v${v}`)).catch(() => {});
  try { await load(); } catch { $('main').textContent = '오버레이 서버에 연결하지 못했습니다.'; return; }
  nav(); render();
})();
