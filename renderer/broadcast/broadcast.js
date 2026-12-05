// Broadcast Renderer. View Model만 받아 그린다. 순위·간격·모드 판단은 서버 logic 계층에서 끝난다.
// 부드러움: 행은 carIndex마다 한 번만 만들고 글자·클래스만 바꾼다. 위치는 transform으로만 움직여
// 브라우저가 60fps로 합성한다 (레이아웃 재계산 없음).
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.has('preview')) document.body.classList.add('preview');

// 창 크기에 맞춰 1920x1080 캔버스를 확대/축소 (OBS에서 1280x720 소스로 넣어도 동작)
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  $('canvas').style.transform = `scale(${s})`;
}
addEventListener('resize', fit); fit();

// 로컬 에셋(/assets/...)이 있으면 쓰고, 없으면 자체 워드마크·팀 색 칩으로 대체
const brandImg = $('brandLogo');
brandImg.onload = () => document.body.classList.add('has-brand-logo');
brandImg.src = '/assets/brand/logo.png';
// FIA 로고 png는 흰 배경에 남색 로고(불투명)라서, 밝기를 알파로 바꿔 흰 로고만 남긴다
const fiaSrc = new Image();
fiaSrc.onload = () => {
  const c = document.createElement('canvas');
  c.width = fiaSrc.naturalWidth; c.height = fiaSrc.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(fiaSrc, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i + 3] = Math.round((255 - lum) * (d[i + 3] / 255));
    d[i] = d[i + 1] = d[i + 2] = 255;
  }
  g.putImageData(px, 0, 0);
  $('fiaLogo').src = c.toDataURL();
  document.body.classList.add('has-fia-logo');
};
fiaSrc.src = '/assets/brand/fia.png';
const teamLogoOk = new Map(); // teamKey → true/false (한 번만 확인)
function probeTeamLogo(key) {
  if (teamLogoOk.has(key)) return;
  teamLogoOk.set(key, false);
  const img = new Image();
  img.onload = () => { teamLogoOk.set(key, true); for (const r of rowEls.values()) if (r.teamKey === key) r.setLogo(true); };
  img.src = `/assets/teams/${key}.png`;
}

function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ($('conn').hidden = true);
  ws.onclose = () => { $('conn').hidden = false; setTimeout(connect, 1000); };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'vm') render(m.vm); };
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
const setClass = (n, c) => { if (n.className !== c) n.className = c; };

/** 값 칸: 같은 내용이면 DOM을 건드리지 않는다 */
function renderValue(node, v, hide) {
  let key, build;
  if (hide || !v) { key = ''; build = () => {}; }
  else switch (v.kind) {
    case 'text': case 'gap': case 'lapped': case 'count':
      key = `t:${v.text}`; build = () => node.append(v.text); break;
    case 'tyre':
      key = `y:${v.letter}:${v.estimated}`;
      build = () => { node.append(el('span', `t-${v.letter}`, v.label.toUpperCase())); if (v.estimated) node.append(el('span', 'est', '*')); };
      break;
    case 'delta':
      key = `d:${v.places}`;
      build = () => node.append(el('span', `arrow ${v.places > 0 ? 'up' : v.places < 0 ? 'down' : 'same'}`), el('span', null, String(Math.abs(v.places))));
      break;
    default: key = ''; build = () => {};
  }
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.textContent = '';
  build();
}

class Row {
  constructor(carIndex) {
    this.carIndex = carIndex;
    this.li = el('li', 'row');
    this.pos = el('span', 'pos');
    this.team = el('span', 'team');
    this.chip = el('span', 'chip');
    this.logo = el('img', 'logo'); this.logo.alt = '';
    this.team.append(this.chip, this.logo);
    this.code = el('span', 'code');
    this.name = el('span', 'name');
    this.pit = el('span', 'pit', 'PIT');
    this.code.append(this.name, this.pit);
    this.val = el('span', 'val');
    this.tyre = el('span', 'tyre');
    this.li.append(this.pos, this.team, this.code, this.val, this.tyre);
    this.y = null;
    this.prevPos = null;
    this.fxUntil = 0;
    this.fxClass = '';
  }
  setLogo(ok) { this.li.classList.toggle('has-logo', ok); }
  update(r, t, y) {
    if (this.teamKey !== r.teamKey) {
      this.teamKey = r.teamKey;
      this.chip.style.background = r.teamColor;
      this.logo.src = `/assets/teams/${r.teamKey}.png`;
      probeTeamLogo(r.teamKey);
    }
    const now = performance.now();
    if (this.prevPos !== null && this.prevPos !== r.position && !r.out) {
      this.fxClass = r.position < this.prevPos ? 'gain' : 'lose';
      this.fxUntil = now + 1400;
    }
    this.prevPos = r.position;
    const fx = this.fxUntil > now ? ` ${this.fxClass}` : '';
    setClass(this.li, `row mode-${t.mode}${r.position === 1 ? ' p1' : ''}${r.highlighted ? ' hl' : ''}${r.out ? ' out' : ''}${teamLogoOk.get(r.teamKey) ? ' has-logo' : ''}${fx}`);
    setText(this.pos, String(r.position));
    setText(this.name, t.mode === 'names' || r.highlighted ? r.displayName.toUpperCase() : r.code);
    this.pit.hidden = !(r.inPit && !r.out);
    const gapMode = t.mode === 'interval' || t.mode === 'leader';
    renderValue(this.val, r.value, t.mode === 'names' || (r.highlighted && gapMode));
    const letter = t.mode !== 'names' && r.tyre ? r.tyre.letter : '';
    setText(this.tyre, letter);
    setClass(this.tyre, letter ? `tyre t-${letter}` : 'tyre');
    if (this.y !== y) {
      this.y = y;
      this.li.style.transform = `translate3d(0, ${y}px, 0)`;
    }
  }
}

const rowEls = new Map();
let lastStatusKey = null;
let lastTitle = null;

function renderStatus(s) {
  const box = $('status');
  box.className = `status ${s.kind}${s.estimated ? ' estimated' : ''}`;
  box.innerHTML = '';
  const main = el('div', 'main');
  if (s.kind === 'safetyCar' || s.kind === 'safetyCarEnding' || s.kind === 'vsc' || s.kind === 'vscEnding') {
    const words = s.label.split(' ');
    const stack = el('div', 'stack');
    stack.append(el('div', null, words.slice(0, -1).join(' ')), el('div', null, words.at(-1)));
    main.append(el('div', 'badge', s.kind.startsWith('vsc') ? 'VSC' : 'SC'), stack);
  } else {
    main.textContent = s.label;
  }
  box.append(main);
  if (s.sublabel) box.append(el('div', 'sub', s.sublabel));
}

function render(vm) {
  const t = vm.tower;
  const tower = $('tower');
  tower.hidden = !t.visible;
  const dense = !!t.status || !!t.modeTitle;
  tower.classList.toggle('dense', dense);
  const rowH = dense ? 35 : 39; // 참고 템플릿: 39px, 상태 띠가 있으면 촘촘하게

  const lap = $('lap');
  lap.hidden = !t.lap;
  if (t.lap) { setText($('lapCur'), String(t.lap.current)); setText($('lapTotal'), ` / ${t.lap.total}`); }

  const statusKey = t.status ? JSON.stringify(t.status) : '';
  if (statusKey !== lastStatusKey) {
    lastStatusKey = statusKey;
    $('status').hidden = !t.status;
    if (t.status) renderStatus(t.status);
  }
  if ((t.modeTitle ?? '') !== lastTitle) {
    lastTitle = t.modeTitle ?? '';
    $('modeTitle').hidden = !t.modeTitle;
    $('modeTitle').textContent = lastTitle;
  }

  const rows = $('rows');
  rows.style.height = `${t.rows.length * rowH}px`;
  const keep = new Set();
  t.rows.forEach((r, i) => {
    let row = rowEls.get(r.carIndex);
    if (!row) {
      row = new Row(r.carIndex);
      rowEls.set(r.carIndex, row);
      row.li.style.transition = 'none'; // 처음 나타날 때는 미끄러지지 않게
      rows.append(row.li);
      requestAnimationFrame(() => requestAnimationFrame(() => (row.li.style.transition = '')));
    }
    row.update(r, t, i * rowH);
    keep.add(r.carIndex);
  });
  for (const [k, row] of rowEls) if (!keep.has(k)) { row.li.remove(); rowEls.delete(k); }
}

connect();
