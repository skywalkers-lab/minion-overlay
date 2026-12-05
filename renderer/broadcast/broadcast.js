// Broadcast Renderer. View Model만 받아 그린다. 순위·간격·모드 판단은 서버 logic 계층에서 끝난다.
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.has('preview')) document.body.classList.add('preview');

// 창 크기에 맞춰 1920x1080 캔버스를 확대/축소 (OBS에서 1280x720 소스로 넣어도 동작)
let scale = 1;
function fit() {
  scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  $('canvas').style.transform = `scale(${scale})`;
}
addEventListener('resize', fit); fit();

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ($('conn').hidden = true);
  ws.onclose = () => { $('conn').hidden = false; setTimeout(connect, 1000); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'vm') render(m.vm); };
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const est = () => el('span', 'est', '*');

function valueNode(v) {
  const n = el('span', 'val');
  switch (v.kind) {
    case 'text': case 'gap': case 'lapped': case 'count': n.textContent = v.text; break;
    case 'tyre':
      n.textContent = v.label.toUpperCase();
      n.classList.add(`t-${v.letter}`);
      if (v.estimated) n.append(est());
      break;
    case 'delta': {
      const a = el('span', `arrow ${v.places > 0 ? 'up' : v.places < 0 ? 'down' : 'same'}`);
      n.append(a, el('span', null, String(Math.abs(v.places))));
      break;
    }
    default: break;
  }
  return n;
}

function statusNode(s) {
  const box = $('status');
  box.className = `status ${s.kind}${s.estimated ? ' estimated' : ''}`;
  box.innerHTML = '';
  const main = el('div', 'main');
  if (s.kind === 'safetyCar' || s.kind === 'safetyCarEnding' || s.kind === 'vsc' || s.kind === 'vscEnding') {
    const words = s.label.split(' ');
    const stack = el('div', 'stack');
    // "VIRTUAL SAFETY CAR" → VIRTUAL SAFETY / CAR, "SAFETY CAR" → SAFETY / CAR
    stack.append(el('div', null, words.slice(0, -1).join(' ')), el('div', null, words.at(-1)));
    main.append(el('div', 'badge', s.kind.startsWith('vsc') ? 'VSC' : 'SC'), stack);
  } else {
    main.textContent = s.label;
  }
  box.append(main);
  if (s.sublabel) box.append(el('div', 'sub', s.sublabel));
}

// carIndex별 행을 유지해서 순위가 바뀌면 미끄러지듯 이동시킨다 (FLIP). 순위 자체는 VM 값 그대로다.
const rowEls = new Map();
const lastPos = new Map();
const effects = new Map(); // carIndex → { cls: 'gain'|'lose', until: ms }
const moving = new Map();  // carIndex → until ms
let lastStatusKey = '';
let lastTitle = '';

function fillRow(li, r, t) {
  li.className = `row mode-${t.mode}`;
  if (r.position === 1) li.classList.add('p1');
  if (r.highlighted) li.classList.add('hl');
  if (r.out) li.classList.add('out');
  const now = performance.now();
  const fx = effects.get(r.carIndex);
  if (fx && fx.until > now) li.classList.add(fx.cls);
  if ((moving.get(r.carIndex) ?? 0) > now) li.classList.add('moving');
  li.innerHTML = '';
  const team = el('span', 'team'); team.style.background = r.teamColor; team.title = r.teamName;
  const useName = t.mode === 'names' || r.highlighted;
  const code = el('span', 'code', useName ? r.displayName.toUpperCase() : r.code);
  if (r.inPit && !r.out) code.append(el('span', 'pit', 'PIT'));
  li.append(el('span', 'pos', String(r.position)), team, code);
  if (t.mode === 'names') { li.append(el('span')); return; }
  // 강조 행은 간격 대신 이름을 길게 보여 준다 (방송 화면 배치)
  const gapMode = t.mode === 'interval' || t.mode === 'leader';
  li.append(r.highlighted && gapMode ? el('span', 'val') : valueNode(r.value));
  const ty = el('span', 'tyre');
  if (r.tyre) { ty.textContent = r.tyre.letter; ty.classList.add(`t-${r.tyre.letter}`); }
  li.append(ty);
}

function render(vm) {
  const t = vm.tower;
  $('tower').hidden = !t.visible;
  $('tower').classList.toggle('dense', !!t.status || !!t.modeTitle);

  const lap = $('lap');
  lap.hidden = !t.lap;
  if (t.lap) {
    lap.innerHTML = '';
    lap.append('LAP ', el('b', null, String(t.lap.current)), el('span', 'total', ` / ${t.lap.total}`));
  }

  const statusKey = t.status ? JSON.stringify(t.status) : '';
  if (statusKey !== lastStatusKey) {
    lastStatusKey = statusKey;
    $('status').hidden = !t.status;
    if (t.status) statusNode(t.status);
  }
  if ((t.modeTitle ?? '') !== lastTitle) {
    lastTitle = t.modeTitle ?? '';
    $('modeTitle').hidden = !t.modeTitle;
    $('modeTitle').textContent = lastTitle;
  }

  const rows = $('rows');
  const before = new Map();
  for (const [k, li] of rowEls) before.set(k, li.getBoundingClientRect().top);

  const keep = new Set();
  for (const r of t.rows) {
    let li = rowEls.get(r.carIndex);
    if (!li) { li = el('li'); rowEls.set(r.carIndex, li); }
    fillRow(li, r, t);
    rows.append(li); // VM 순서대로 다시 배치
    keep.add(r.carIndex);
    const prev = lastPos.get(r.carIndex);
    if (prev !== undefined && prev !== r.position && !r.out) {
      const cls = r.position < prev ? 'gain' : 'lose';
      effects.set(r.carIndex, { cls, until: performance.now() + 1200 });
      li.classList.add(cls);
    }
    lastPos.set(r.carIndex, r.position);
  }
  for (const [k, li] of rowEls) if (!keep.has(k)) { li.remove(); rowEls.delete(k); lastPos.delete(k); }

  // FLIP: 이전 위치에서 새 위치로 이동
  for (const [k, li] of rowEls) {
    const old = before.get(k);
    if (old === undefined) continue;
    const dy = (old - li.getBoundingClientRect().top) / scale;
    if (Math.abs(dy) < 1) continue;
    li.classList.remove('moving');
    li.style.transform = `translateY(${dy}px)`;
    li.getBoundingClientRect();
    li.classList.add('moving');
    moving.set(k, performance.now() + 750);
    li.style.transform = '';
  }
}

connect();
