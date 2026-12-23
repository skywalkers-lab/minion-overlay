// Debug Renderer. View Model만 받아 그린다.
const MODES = [
  ['auto', 'AUTO'], ['interval', 'INTERVAL'], ['leader', 'LEADER'], ['currentTyre', 'CURRENT TYRE'],
  ['startingTyres', 'STARTING TYRES'], ['gainedLost', 'GAINED/LOST'], ['pitStops', 'PIT STOPS'], ['names', 'NAMES'],
];
const $ = (id) => document.getElementById(id);
if (new URLSearchParams(location.search).has('overlay')) document.body.classList.add('overlay');

let ws;
let last = null;

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ($('conn').textContent = 'OK');
  ws.onclose = () => { $('conn').textContent = '끊김 (재연결 중)'; setTimeout(connect, 1000); };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'vm') render(msg.vm);
  };
}

function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function valueCell(v) {
  const el = document.createElement('span');
  el.className = 'val';
  switch (v.kind) {
    case 'text': case 'gap': case 'lapped': case 'count': case 'pit': el.textContent = v.text; break;
    case 'delta': el.textContent = v.text; el.classList.add(v.places > 0 ? 'up' : v.places < 0 ? 'down' : 'same'); break;
    case 'tyre':
      el.textContent = v.ageLaps === null ? v.label : `${v.letter} ${v.ageLaps}L`;
      el.classList.add(`tyre-${v.letter}`);
      if (v.estimated) el.classList.add('est');
      break;
    default: el.textContent = '';
  }
  return el;
}

function render(vm) {
  last = vm;
  const t = vm.tower;
  $('stime').textContent = vm.sessionTime.toFixed(1);
  $('tower').hidden = !t.visible;
  $('lap').textContent = t.lap ? t.lap.text : '';

  const st = $('status');
  st.hidden = !t.status;
  if (t.status) {
    st.className = `status ${t.status.kind}${t.status.estimated ? ' estimated' : ''}`;
    st.innerHTML = '';
    st.append(t.status.label);
    if (t.status.sublabel) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = t.status.sublabel; st.append(s); }
  }
  $('modeTitle').hidden = !t.modeTitle;
  $('modeTitle').textContent = t.modeTitle ?? '';

  const rows = $('rows');
  rows.innerHTML = '';
  for (const r of t.rows) {
    const li = document.createElement('li');
    li.className = 'row' + (r.highlighted ? ' hl' : '') + (r.out ? ' out' : '') + (r.inPit ? ' pit' : '');
    const pos = document.createElement('span'); pos.className = 'pos'; pos.textContent = r.position;
    const team = document.createElement('span'); team.className = 'team'; team.style.background = r.teamColor; team.title = r.teamName;
    const code = document.createElement('span'); code.className = 'code'; code.textContent = t.mode === 'names' ? r.displayName : r.code;
    li.append(pos, team, code, valueCell(r.value));
    rows.append(li);
  }

  for (const b of $('modes').children) b.classList.toggle('on', b.dataset.mode === t.modeSetting);
  const sel = $('highlight');
  const want = ['', ...t.rows.map((r) => String(r.carIndex))].join(',');
  if (sel.dataset.keys !== want) {
    const cur = sel.value;
    sel.innerHTML = '<option value="">(없음)</option>' + t.rows.map((r) => `<option value="${r.carIndex}">${r.code}</option>`).join('');
    sel.value = cur;
    sel.dataset.keys = want;
    const rc = $('radioCar'); const rcur = rc.value;
    rc.innerHTML = t.rows.map((r) => `<option value="${r.carIndex}">${r.displayName}</option>`).join('');
    if (rcur) rc.value = rcur;
  }
  $('raw').textContent = JSON.stringify(vm, null, 1);
}

for (const [mode, label] of MODES) {
  const b = document.createElement('button');
  b.textContent = label; b.dataset.mode = mode;
  b.onclick = () => send({ type: 'setTowerMode', mode });
  $('modes').append(b);
}
$('towerVisible').onchange = (e) => send({ type: 'towerVisible', on: e.target.checked });
const sendOnboard = () => send({ type: 'onboard', on: $('onboard').checked, style: $('onboardBox').checked ? 'box' : $('onboardLower').checked ? 'halo2' : 'halo' });
$('onboard').onchange = sendOnboard;
$('onboardBox').onchange = sendOnboard;
$('onboardLower').onchange = sendOnboard;
$('radioOn').onclick = () => send({ type: 'teamRadio', carIndex: Number($('radioCar').value), quote: $('radioQuote').value || null });
$('fsOn').onclick = () => send({ type: 'fastestSectors', on: true });
$('fsOff').onclick = () => send({ type: 'fastestSectors', on: false });
$('tmOn').onclick = () => send({ type: 'trackMap', on: true });
$('tmOff').onclick = () => send({ type: 'trackMap', on: false });
$('tmCorners').onclick = () => send({ type: 'trackMapCorners' });
$('siOn').onclick = () => send({ type: 'sessionInfo', on: true });
$('siOff').onclick = () => send({ type: 'sessionInfo', on: false });
$('ltShow').onclick = () => send({ type: 'lapTimer', action: 'show' });
$('ltHide').onclick = () => send({ type: 'lapTimer', action: 'hide' });
$('ltAuto').onclick = () => send({ type: 'lapTimer', action: 'auto' });
$('stOn').onclick = () => send({ type: 'speedTrap', on: true });
$('stOff').onclick = () => send({ type: 'speedTrap', on: false });
$('chOn').onclick = () => send({ type: 'championship', on: true });
$('chOff').onclick = () => send({ type: 'championship', on: false });
$('ctD').onclick = () => send({ type: 'champTower', kind: 'drivers' });
$('ctC').onclick = () => send({ type: 'champTower', kind: 'constructors' });
$('ctOff').onclick = () => send({ type: 'champTower', kind: 'off' });
$('pitOn').onclick = () => send({ type: 'pitWindow', on: true });
$('pitOff').onclick = () => send({ type: 'pitWindow', on: false });
$('radioOff').onclick = () => send({ type: 'teamRadio', carIndex: null, quote: null });
$('highlight').onchange = (e) => send({ type: 'highlight', carIndex: e.target.value === '' ? null : Number(e.target.value) });

connect();
