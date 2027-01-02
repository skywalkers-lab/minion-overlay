// Broadcast Renderer. View Model만 받아 그린다. 순위·간격·모드 판단은 서버 logic 계층에서 끝난다.
// 부드러움: 행은 carIndex마다 한 번만 만들고 글자·클래스만 바꾼다. 위치는 transform으로만 움직여
// 브라우저가 60fps로 합성한다 (레이아웃 재계산 없음).
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
if (params.has('preview')) document.body.classList.add('preview');
// 설정 창에서 고른 모양 (주소 뒤 ?duel= ?lt= ?bust= 가 있으면 그쪽이 우선)
const BOOT_SETTINGS = window.MINION_SETTINGS ?? null;
const OPTS = BOOT_SETTINGS?.options ?? {};
const LAYOUT_GROUPS = window.MINION_LAYOUT ?? [];
// Studio 미리보기·내보내기(studio-clock.js가 켜졌을 때)에서만 있다. 실시간 화면에서는 null이고 아래 셋은 아무 일도 하지 않는다
const STUDIO = window.MINION_STUDIO ?? null;
/** 지난 시간으로 모양이 바뀌는 곳이 '이때 다시 그려 달라'고 알린다 (실시간은 새 데이터가 초당 30번 오므로 필요 없다) */
const wakeAt = STUDIO ? STUDIO.wakeAt : () => {};
/** 이 안에서 만든 타이머·애니메이션은 그 그래픽의 애니메이션 속도를 따른다 */
const layer = STUDIO ? STUDIO.layer : (id, fn) => fn();
/** 로스터의 로고·사진 (Manual·Studio, 또는 실시간에서 로스터를 연결했을 때). 없으면 예전처럼 에셋 폴더에서 이름으로 찾는다 */
const ASSETS = window.MINION_ASSETS ?? null;
const NO_IMAGE = 'data:,'; // 읽기에 실패하는 주소: 그림이 없을 때의 대체 모양(팀 색 칩·번호)이 나온다
const pick = (table, key, folder) => (ASSETS && key in ASSETS[table] ? ASSETS[table][key] ?? NO_IMAGE : ASSETS && !ASSETS.partial ? NO_IMAGE : `/assets/${folder}/${encodeURIComponent(key)}.png`);
const teamLogoUrl = (key) => pick('teams', key, 'teams');
const driverPhotoUrl = (name) => pick('drivers', name, 'drivers');

// 창 크기에 맞춰 1920x1080 캔버스를 확대/축소 (OBS에서 1280x720 소스로 넣어도 동작).
// 16:9가 아닌 화면(울트라와이드 모니터 위 인게임 오버레이 등)에서는 가운데에 둔다
/** 긴 글자를 칸 폭에 맞춰 가로로만 줄인다 (긴 이름이 칸 밖으로 잘리던 것, 사용자 2026-12-12 전체 점검) */
function squeeze(node, max, origin = '0 50%') {
  let tries = 0;
  // 원래 걸려 있던 여백(예: 오른쪽 정렬용 margin-left:auto)은 지우지 않고 되돌린다 (2026-12-13: 간격 카드 HADJAR가 왼쪽으로 붙음)
  const baseL = node.style.marginLeft, baseR = node.style.marginRight;
  const run = () => {
    // 아직 화면에 안 붙었거나(display:none 포함) 폭이 0이면 다음 프레임에 다시
    if (!node.isConnected || node.getClientRects().length === 0) { if (tries++ < 120) requestAnimationFrame(run); return; }
    node.style.transform = ''; node.style.transformOrigin = origin; node.style.marginLeft = baseL; node.style.marginRight = baseR;
    const w = node.scrollWidth;
    if (w <= max) return;
    node.style.transform = `scaleX(${(max / w).toFixed(4)})`;
    // 레이아웃 폭도 줄여서 옆 칸을 밀어내지 않게 (transform은 자리 계산에 안 들어간다)
    const d = max - w, o = origin.split(' ')[0];
    if (o === '0' || o === '0%') node.style.marginRight = `${d}px`;
    else if (o === '100%') node.style.marginLeft = `${d}px`;
    else { node.style.marginLeft = node.style.marginRight = `${d / 2}px`; }
  };
  // 글꼴이 늦게 붙으면 처음 잰 폭이 작다 → 글꼴 준비 뒤에 한 번 더
  // 글꼴은 처음 쓰일 때 받기 시작해서 fonts.ready가 먼저 끝나기도 한다 → 조금 뒤에도 다시 잰다
  requestAnimationFrame(run); document.fonts?.ready.then(() => requestAnimationFrame(run)); setTimeout(run, 400); setTimeout(run, 1500);
}
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  const dx = Math.max(0, (innerWidth - 1920 * s) / 2);
  const dy = Math.max(0, (innerHeight - 1080 * s) / 2);
  $('canvas').style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
}
addEventListener('resize', fit); fit();

// 설정 창의 글자·팀 색 (src/settings.ts). 팀 색이 바뀌면 이미 그린 칸까지 다시 칠하도록 새로 고침
let lastTeamColors = null;
const placed = new Map(); // 옮긴 요소 id → 마지막 값 (renderPlaces)
/** 배치: 그래픽 묶음별 숨기기·옮기기·크기 (1920×1080 기준) */
let layoutNow = null;
function applyLayout(layout) {
  if (!layout) return;
  layoutNow = layout; placed.clear();
  for (const g of LAYOUT_GROUPS) {
    const it = layout[g.id] ?? { on: true, x: 0, y: 0, scale: 1 };
    for (const id of g.sel) {
      const n = document.getElementById(id);
      if (!n) continue;
      n.classList.toggle('layout-off', !it.on);
      n.style.translate = it.x || it.y ? `${it.x}px ${it.y}px` : '';
      if (it.scale !== 1) {
        // 묶음 상자의 왼쪽 위를 기준으로 키운다 (요소마다 자기 위치가 달라 기준점을 요소 좌표로 바꾼다)
        n.style.transformOrigin = `${g.box[0] - n.offsetLeft}px ${g.box[1] - n.offsetTop}px`;
        n.style.scale = String(it.scale);
      } else { n.style.scale = ''; n.style.transformOrigin = ''; }
    }
  }
}

applyLayout(BOOT_SETTINGS?.layout);

/** Manual·Studio에서 그래픽 하나를 원래 중계 자리에서 옮기거나 키운다 (vm.layers). 설정 창의 배치 위에 얹는다 */
function renderPlaces(layers) {
  for (const id of [...placed.keys()]) if (!layers?.[id]) { placed.delete(id); placeOne(id, null); }
  for (const [id, p] of Object.entries(layers ?? {})) {
    const key = `${p.x}|${p.y}|${p.scale}|${p.opacity}|${p.ox}|${p.oy}`;
    if (placed.get(id) === key) continue;
    placed.set(id, key);
    placeOne(id, p);
  }
}
function placeOne(id, p) {
  const n = $(id);
  if (!n) return;
  const g = LAYOUT_GROUPS.find((q) => q.sel.includes(id)), it = (g && layoutNow?.[g.id]) || { x: 0, y: 0, scale: 1 };
  // 설정 창의 배치: q → s1·q + L. 그 위에 Studio의 (크기 s2, 기준점 o, 이동 t): q → s2·(q − o') + o' + t, o' = 배치를 거친 기준점
  const s1 = it.scale || 1, L = g ? [g.box[0] * (1 - s1) + it.x, g.box[1] * (1 - s1) + it.y] : [0, 0];
  const s2 = p ? p.scale : 1, tx = L[0] + (p ? p.x + s1 * (1 - s2) * p.ox : 0), ty = L[1] + (p ? p.y + s1 * (1 - s2) * p.oy : 0);
  // 기준점 = 화면 왼쪽 위. 숨어 있는 요소는 offsetLeft가 0이라 스타일에서 읽는다
  const cs = n.offsetParent ? null : getComputedStyle(n), left = cs ? parseFloat(cs.left) || 0 : n.offsetLeft, top = cs ? parseFloat(cs.top) || 0 : n.offsetTop;
  n.style.transformOrigin = s1 * s2 === 1 ? '' : `${-left}px ${-top}px`;
  n.style.scale = s1 * s2 === 1 ? '' : String(s1 * s2);
  n.style.translate = tx || ty ? `${tx}px ${ty}px` : '';
  n.style.filter = p && p.opacity < 1 ? `opacity(${p.opacity})` : '';
  if (id === 'tower' && ctEl) followTower(ctEl);
}

function applyOverlaySettings(st) {
  if (!st) return;
  const t = st.text;
  const span = document.querySelector('.brand-fia span');
  if (span) { span.textContent = ''; span.append(t.fiaLine1, document.createElement('br'), t.fiaLine2); if (t.trademark) { const sup = document.createElement('sup'); sup.textContent = 'TM'; span.append(sup); } }
  const mark = document.querySelector('.brand-mark');
  if (mark) { mark.textContent = ''; const sl = document.createElement('span'); sl.className = 'slash'; mark.append(sl, t.wordmark); }
  const sub = document.querySelector('.brand-sub'); if (sub) sub.textContent = t.wordmarkSub;
  applyLayout(st.layout);
  // 모양 선택은 페이지를 처음 그릴 때 정해지므로 바뀌면 새로 고친다
  // (런다운은 서버만 쓰고, 트랙맵 모양은 VM으로 바로 오므로 바뀌어도 새로 고치지 않는다: Ctrl+Alt+N으로 방송 중에 바꾼다)
  const optKey = (o) => JSON.stringify({ ...(o ?? {}), rundown: undefined, udpForward: undefined, trackMapStyle: undefined });
  if (BOOT_SETTINGS && optKey(st.options) !== optKey(BOOT_SETTINGS.options)) { setTimeout(() => location.reload(), 150); return; }
  const tc = JSON.stringify(st.teamColors ?? {});
  if (lastTeamColors !== null && tc !== lastTeamColors) setTimeout(() => location.reload(), 150);
  lastTeamColors = tc;
}

// 로컬 에셋(/assets/...)이 있으면 쓰고, 없으면 자체 워드마크·팀 색 칩으로 대체
const brandImg = $('brandLogo');
brandImg.onload = () => document.body.classList.add('has-brand-logo');
brandImg.src = '/assets/brand/logo.png';
// FIA 로고 png는 흰 배경에 남색 로고(불투명)라서, 밝기를 알파로 바꿔 흰 로고만 남긴다
let fiaWhite = null; // SC 띠에서 검게 칠해 다시 쓴다
const fiaSrc = new Image();
fiaSrc.onload = () => {
  const c = document.createElement('canvas');
  c.width = fiaSrc.naturalWidth; c.height = fiaSrc.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(fiaSrc, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height);
  const d = px.data;
  // 사용자가 올린 투명 배경 로고는 알파를 그대로 두고 흰색으로만 칠한다
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
  const transparent = clear > d.length / 4 * 0.05;
  for (let i = 0; i < d.length; i += 4) {
    if (!transparent) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i + 3] = Math.round((255 - lum) * (d[i + 3] / 255));
    }
    d[i] = d[i + 1] = d[i + 2] = 255;
  }
  g.putImageData(px, 0, 0);
  $('fiaLogo').src = fiaWhite = c.toDataURL();
  STUDIO?.shared('brand').set('fia', fiaWhite);
  lastStatusKey = null; // 이미 그린 SC 띠가 있으면 로고로 다시 그린다
  document.body.classList.add('has-fia-logo');
};
if (STUDIO?.shared('brand').has('fia')) $('fiaLogo').src = fiaWhite = STUDIO.shared('brand').get('fia');
else fiaSrc.src = '/assets/brand/fia.png';

// ───── 방송사 로고 (오른쪽 위) ─────
// F1 TV 중계 실측 (아부다비 1920×1080): 흰 로고 x 1603–1811, y 60–93, 살짝 비침(0.9).
// 그림의 투명 여백은 잘라 내고, 오른쪽 끝(1811)과 세로 가운데(77)에 맞춘다.
// F1 TV 비율(약 6:1)은 208×33 그대로, 다른 비율 로고는 같은 면적으로 (높이 70까지) — 다른 방송사 자리는 실측 전 추정.
const CHANNEL_BOX = { right: 1811, cy: 77, w: 208, h: 33, maxH: 70 };
// F1 TV는 두 조각을 따로 맞춘다 (사용자 2026-12-17): 받은 PNG는 마크와 TV 사이가 중계보다 좁다.
// 아부다비 프레임 실측(가장자리 50%): F1 마크(® 포함) x 1603–1729, TV x 1743–1810, 둘 다 y 61–92.
// 받은 PNG는 150px라 키우면 가장자리가 흐려져 1px쯤 얇게 보이므로 상자를 그만큼 넓혔다 (같은 50% 기준으로 맞춤)
const F1TV_PARTS = [[1601, 59.5, 1731, 94], [1742.5, 59.5, 1811.5, 94]];
(function channelLogo() {
  const key = OPTS.channelLogo ?? 'f1tv';
  if (key === 'off' || params.has('tracker') || STUDIO?.rerun) return;
  const cv = $('channelLogo');
  // 알파가 있는 열 구간들 (투명 열로 나뉜 덩어리)
  const runsOf = (d, w, h) => {
    const col = new Uint8Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) col[x] = 1;
    const runs = []; let s0 = -1;
    for (let x = 0; x <= w; x++) { if (x < w && col[x]) { if (s0 < 0) s0 = x; } else if (s0 >= 0) { runs.push([s0, x - 1]); s0 = -1; } }
    return runs;
  };
  const rowsOf = (d, w, x0, x1, h) => { let y0 = h, y1 = -1; for (let y = 0; y < h; y++) for (let x = x0; x <= x1; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (y < y0) y0 = y; if (y > y1) y1 = y; break; } return [y0, y1]; };
  const draw = (img, split) => {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return false;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    const runs = runsOf(d, w, h);
    if (!runs.length) return false;
    // 그릴 조각: [원본 x0, x1, y0, y1] → 화면 상자 [l, t, r, b]
    let pieces;
    if (split && runs.length >= 2) {
      let gi = 0; for (let i = 1; i < runs.length - 1; i++) if (runs[i + 1][0] - runs[i][1] > runs[gi + 1][0] - runs[gi][1]) gi = i; // 가장 넓은 빈 열 = 마크 | TV
      const L = [runs[0][0], runs[gi][1]], R = [runs[gi + 1][0], runs[runs.length - 1][1]];
      pieces = [[L, F1TV_PARTS[0]], [R, F1TV_PARTS[1]]].map(([[x0, x1], box]) => [x0, x1, ...rowsOf(d, w, x0, x1, h), box]);
    } else {
      const x0 = runs[0][0], x1 = runs[runs.length - 1][1]; const [y0, y1] = rowsOf(d, w, x0, x1, h);
      const ar = (x1 - x0 + 1) / (y1 - y0 + 1), B = CHANNEL_BOX;
      let dh = Math.sqrt((B.w * B.h) / ar), dw = dh * ar;
      if (dw > B.w) { dw = B.w; dh = dw / ar; }
      if (dh > B.maxH) { dh = B.maxH; dw = dh * ar; }
      if (Math.abs(ar / (B.w / B.h) - 1) <= 0.15) { dw = B.w; dh = B.h; } // 가로로 긴 로고는 실측 상자를 그대로 채운다
      pieces = [[x0, x1, y0, y1, [B.right - dw, B.cy - dh / 2, B.right, B.cy + dh / 2]]];
    }
    const L0 = Math.min(...pieces.map((p) => p[4][0])), T0 = Math.min(...pieces.map((p) => p[4][1]));
    const R0 = Math.max(...pieces.map((p) => p[4][2])), B0 = Math.max(...pieces.map((p) => p[4][3]));
    const sc = 2; // 선명하게 두 배로 그린다
    cv.width = Math.round((R0 - L0) * sc); cv.height = Math.round((B0 - T0) * sc);
    const o = cv.getContext('2d'); o.imageSmoothingQuality = 'high';
    for (const [x0, x1, y0, y1, b] of pieces) o.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, (b[0] - L0) * sc, (b[1] - T0) * sc, (b[2] - b[0]) * sc, (b[3] - b[1]) * sc);
    Object.assign(cv.style, { left: `${L0}px`, top: `${T0}px`, width: `${R0 - L0}px`, height: `${B0 - T0}px` });
    cv.hidden = false;
    return true;
  };
  // 기본 로고: 앱에 들어 있으면 그것, 없으면 로컬 에셋 폴더 brand/channel/<키>.png (공개 저장소라 공식 로고는 커밋하지 않는다)
  const builtIn = new Image();
  builtIn.onload = () => draw(builtIn, key === 'f1tv');
  builtIn.onerror = () => { if (!builtIn.src.includes('/assets/')) builtIn.src = `/assets/brand/channel/${key}.png`; };
  const custom = new Image();
  custom.onload = () => { if (!draw(custom, false)) builtIn.src = `/broadcast/channel/${key}.png`; };
  custom.onerror = () => { builtIn.src = `/broadcast/channel/${key}.png`; };
  custom.src = '/assets/brand/channel-logo.png';
})();
const teamLogoOk = STUDIO?.shared('teamLogo') ?? new Map(); // teamKey → true/false (한 번만 확인)
const logoWait = new Map(); // teamKey → 확인 중에 만든 그래픽이 로고를 붙일 콜백 (확인 중인 키만 들어 있음)
function probeTeamLogo(key) {
  if (!key || teamLogoOk.has(key)) return;
  teamLogoOk.set(key, false);
  logoWait.set(key, []);
  const img = new Image();
  img.onload = () => { teamLogoOk.set(key, true); for (const r of rowEls.values()) if (r.teamKey === key) r.setLogo(true); if (haloLast) renderHalo(haloLast); const w = logoWait.get(key); logoWait.delete(key); if (w) for (const fn of w) fn(); };
  img.onerror = () => logoWait.delete(key);
  img.src = teamLogoUrl(key);
}
// 로고가 있으면 바로, 아직 확인 중이면 확인이 끝나는 대로 붙인다 (첫 VM에서 만든 배너가 로고를 영영 놓치던 문제)
function whenLogo(key, fn) {
  if (!key) return;
  probeTeamLogo(key);
  if (teamLogoOk.get(key)) { fn(); return; }
  const w = logoWait.get(key);
  if (w && w.length < 32) w.push(fn);
}

let ctxSeen = null;
function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { $('conn').hidden = true; if (params.has('tracker')) ws.send(JSON.stringify({ type: 'view', view: 'tracker' })); };
  ws.onclose = () => { $('conn').hidden = false; setTimeout(connect, 1000); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'vm') {
      // 관전 컨텍스트가 뒤로 간 VM(같은 서버 실행에서 version이 더 작음)은 버린다: 늦게 온 이전 관전 차 데이터가 새 화면을 덮지 않게 (BUG-001)
      const c = m.vm.context;
      if (c && ctxSeen && c.instance === ctxSeen.instance && c.version < ctxSeen.version) { window.MINION_STALE_REJECTED = (window.MINION_STALE_REJECTED ?? 0) + 1; return; }
      if (c) ctxSeen = c;
      lastVm = m.vm; lastVmAt = performance.now(); staleShown = false; render(m.vm);
    }
    else if (m.type === 'settings') applyOverlaySettings(m.settings);
    // 설정 창에서 그림·글꼴을 바꾸면 다시 읽는다 (로고 유무·글꼴은 처음 읽을 때 정해지므로 새로 고침)
    // 운영 모드가 바뀌어도 새로 고친다: 이전 모드의 타이머·애니메이션·로스터 그림이 남지 않게
    else if (m.type === 'assetsChanged' || m.type === 'mode') setTimeout(() => location.reload(), 150);
  };
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
const setClass = (n, c) => { if (n.className !== c) n.className = c; };

/** 값 칸: 같은 내용이면 DOM을 건드리지 않는다 */
function renderValue(node, v, hide) {
  let key, build;
  if (hide || !v) { key = ''; build = () => {}; }
  else switch (v.kind) {
    case 'text': // 1위 칸 'Interval' / 'Leader': 실제 중계는 글자를 좁혀 쓴다 (멕시코 f_00098: Interval 73px)
      if (!v.tone && (v.text === 'Interval' || v.text === 'Leader')) { key = `l:${v.text}`; build = () => node.append(el('span', `mode-lbl ml-${v.text}`, v.text)); break; }
      // 'No Time'·'Out Lap'·'In Pit' 같은 글자 값: 숫자처럼 좁히지 않고 작게 (브라질 FP3: 얇고 넓은 글씨, 약자와 붙지 않음)
      if (!v.tone && /^(No Time|Out Lap|In Lap|In Pit|Out)$/.test(v.text)) { key = `w:${v.text}`; build = () => node.append(el('span', 'tv', v.text)); break; }
    // fallthrough
    case 'gap': case 'lapped': case 'count':
      key = `t:${v.text}:${v.tone ?? ''}`;
      // 긴 값(+1:02.345, +12 Laps)은 칸 폭에 맞춰 좁힌다: 타이어 글자를 밀어내던 것 (사용자 2026-12-12 전체 점검)
      build = () => { const sp = el('span', `vt${v.tone ? ` tone-${v.tone}` : ''}`, v.text); node.append(sp); if (v.text.length >= 8) squeeze(sp, 82, '100% 50%'); }; break;
    case 'pit': // 레이스 피트 레인: 팀 색 IN PIT (VymaxCore)
      key = `p:${v.text}`; build = () => node.append(el('span', 'inpit', v.text)); break;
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

const NAME_MAX_W = 143; // offsetWidth 143 → 잉크 폭 141
let towerFxOk = true;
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
    // 타워 오른쪽 바깥 배지 줄 (VymaxCore Sidebar badges): P/체커기, 페널티 !, 경고 !, 최고 랩, 페널티 초
    this.bdg = el('span', 'bdg');
    this.bdgKey = '';
    this.li.append(this.pos, this.team, this.code, this.val, this.tyre, this.bdg);
    this.y = null;
    this.prevPos = null;
    this.fxUntil = 0;
    this.fxClass = '';
  }
  setLogo(ok) { this.li.classList.toggle('has-logo', ok); }
  update(r, t, y, battle = false, i = 0) {
    if (this.i !== i) { this.i = i; this.li.style.setProperty('--i', i); }
    if (this.teamKey !== r.teamKey) {
      this.teamKey = r.teamKey;
      this.chip.style.background = r.teamColor;
      this.li.style.setProperty('--team', r.teamColor);
      this.logo.src = teamLogoUrl(r.teamKey);
      probeTeamLogo(r.teamKey);
    }
    const now = performance.now();
    // ▲▼: 레이스(06_tower_swap)·연습(FP3)만. 퀄리 중계에는 없음. 기록 없는 차, 세션 전환처럼 한꺼번에 바뀔 때는 생략
    // 배틀 행에서는 순위 숫자를 그대로 둔다. 풀네임(Names) 모드도 화살표를 보인다 (사용자 2026-12-12 요청)
    if (this.prevPos !== null && this.prevPos !== r.position && !r.out && !r.noTime && towerFxOk && battle !== true) {
      this.fxClass = r.position < this.prevPos ? 'gain' : 'lose';
      this.fxUntil = now + 3000; wakeAt(this.fxUntil); // ▲▼ 약 3초 유지 (06_tower_swap)
    }
    this.prevPos = r.position;
    const fx = this.fxUntil > now && battle !== true ? ` ${this.fxClass}` : '';
    if (this.mode !== t.mode) {
      // 모드 전환: 값·이름·타이어가 0.4초에 걸쳐 새로 떠오른다 (VymaxCore inertia 250/s, 처음 그릴 때는 생략)
      if (this.mode !== undefined) { this.li.classList.remove('mswap'); void this.li.offsetWidth; this.mswapUntil = now + 400; wakeAt(this.mswapUntil); }
      this.mode = t.mode;
    }
    const mswap = this.mswapUntil > now ? ' mswap' : '';
    setClass(this.li, `row${mswap} mode-${t.mode}${r.position === 1 && !r.noTime ? ' p1' : ''}${r.highlighted ? ' hl' : ''}${r.out ? ' out' : ''}${r.eliminated ? ' elim' : ''}${battle === true ? ' battle' : battle === 'unwipe' ? ' unwipe' : ''}${r.penalty ? ' has-pen' : ''}${teamLogoOk.get(r.teamKey) ? ' has-logo' : ''}${fx}`);
    // 퀄리·연습에서 기록이 없는 차는 순위 대신 '–' (카타르 Q1 BEA No Time)
    setText(this.pos, t.mode === 'qualifying' && (r.noTime || (r.value?.kind === 'text' && r.value.text === 'No Time')) ? '–' : String(r.position));
    const full = t.mode === 'names' || r.highlighted || battle === true;
    const nm = full ? r.displayName.toUpperCase() : r.code;
    setText(this.name, nm);
    // 실측: 풀네임은 폭 141px을 넘지 않게 가로로 눌러 맞춘다 (VERSTAPPEN·HULKENBERG·BORTOLETO = 141)
    const fitKey = full ? `${nm}|${battle === true}` : '';
    if (this.fitKey !== fitKey) {
      this.fitKey = fitKey;
      this.name.style.transform = '';
      if (full) {
        const fit = () => {
          if (this.fitKey !== fitKey) return;
          this.name.style.transform = '';
          const w = this.name.offsetWidth;
          this.name.style.transform = w > NAME_MAX_W ? `scaleX(${(NAME_MAX_W / w).toFixed(4)})` : '';
        };
        requestAnimationFrame(fit);
        setTimeout(fit, 450); // 모드 전환 애니메이션(0.4초)이 끝난 뒤 다시 잰다
      }
    }
    // 이름 옆 작은 PIT 글자는 실제 중계에 없다 (사용자 지적 2026-12-12, 레이스 PIT STOPS 모드의 BOT). 피트는 퀄리·연습 P 탭, 레이스 간격 모드의 IN PIT 칸으로만 보인다
    this.pit.hidden = true;
    const badges = r.badges ?? [];
    const bkey = badges.map((b) => b.kind + (b.text ?? '')).join('|');
    if (bkey !== this.bdgKey) {
      // 이미 있던 배지는 그대로 두고 (다시 튀지 않게) 새 배지만 등장 애니메이션
      const had = new Map([...this.bdg.children].map((n) => [n.dataset.k, n]));
      const next = badges.map((b) => {
        const k = b.kind + (b.text ?? '');
        const old = had.get(k);
        if (old) { had.delete(k); return old; }
        const n = el('i', `b ${b.kind}`, b.kind === 'pit' ? 'P' : b.kind === 'penalty' || b.kind === 'warning' || b.kind === 'investigation' ? '!' : b.kind === 'penTime' ? b.text : '');
        n.dataset.k = k;
        return n;
      });
      this.bdg.replaceChildren(...next);
      this.bdgKey = bkey;
    }
    const gapMode = t.mode === 'interval' || t.mode === 'leader' || t.mode === 'qualifying';
    renderValue(this.val, r.value, t.mode === 'names' || battle === true || (r.highlighted && gapMode));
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
  // 띠가 떠 있는 채로 내용만 바뀌면 (YELLOW FLAG → SAFETY CAR 등) 닫았다 열지 않고 겹쳐 바꾼다
  const swap = !box.hidden && box.children.length > 0 && !box.querySelector('.st-old');
  let old = null;
  if (swap) {
    old = el('div', 'st-old');
    const kids = [...box.children].filter((c) => !c.classList.contains('st-old'));
    // 새 kind 클래스에 끌려 바뀌지 않게 지금 모습을 인라인으로 고정
    for (const c of kids) {
      const cs = getComputedStyle(c);
      c.style.cssText = `animation:none;max-height:none;opacity:1;height:${c.offsetHeight}px;display:${cs.display};background-color:${cs.backgroundColor};color:${cs.color};line-height:${cs.lineHeight};font-size:${cs.fontSize};font-weight:${cs.fontWeight};padding:${cs.padding};`;
    }
    box.style.setProperty('--st-from', `${box.offsetHeight}px`);
    old.append(...kids);
  }
  box.className = `status ${s.kind}${s.estimated ? ' estimated' : ''}${swap ? ' swap' : ''}`;
  box.innerHTML = '';
  if (old) { box.append(old); setTimeout(() => old.remove(), 200); }
  const main = el('div', 'main');
  if (s.kind === 'safetyCar' || s.kind === 'safetyCarEnding' || s.kind === 'vsc' || s.kind === 'vscEnding') {
    // 실측: 'SAFETY / CAR' 두 줄, ENDING이면 'SAFETY / CAR / ENDING' 세 줄이 모두 노란 띠 안에 (아래 줄 없음)
    const words = s.label.split(' ');
    const stack = el('div', 'stack');
    // 멕시코 실측: VIRTUAL / SAFETY / CAR 세 줄 (단어마다 한 줄)
    if (words.length >= 3) for (const w of words) stack.append(el('div', null, w));
    else stack.append(el('div', null, words.slice(0, -1).join(' ')), el('div', null, words.at(-1)));
    if (s.sublabel) stack.append(el('div', null, s.sublabel));
    let badge;
    if (fiaWhite) { badge = el('div', 'badge fia'); badge.style.backgroundImage = `url(${fiaWhite})`; }
    else badge = el('div', 'badge', s.kind.startsWith('vsc') ? 'VSC' : 'SC');
    main.append(badge, stack);
    box.append(main);
    return;
  } else {
    main.textContent = s.label;
  }
  box.append(main);
  if (s.sublabel) {
    // 위치 문구(SECTOR 2 — TURNS 7–8 등)가 타워 폭보다 길면 가로로 눌러 넣는다 (잘리지 않게)
    const sub = el('div', 'sub'); const t = el('span', 'subt', s.sublabel); sub.append(t); box.append(sub);
    squeeze(t, 225, '50% 50%');
  }
}

// 타워 등장·퇴장 (04_tower_quali): 둘 다 88f(≈1.47s). 퇴장 중에는 마지막 내용을 그대로 두고 애니메이션만 돈다
// 사용자 요청 2026-12-18: F1 로고 칸은 늘 떠 있다. 순위표가 없을 때는 로고만(.head-only),
// 퀄리·연습이 시작됐는데 아직 아무도 피트를 안 나갔으면 로고 + 시계(목록 0행), 차가 나가면 목록이 그 아래에서 생겨난다
const RACE_LABEL_MS = 2000; // Preview 4: RACE f48–120, f120–126에 LAP 1/58로 바뀜
let raceLabelUntil = 0;
let towerShown = false, towerTimer = 0, lastTowerClock = null, lastTowerRows = 0;
function towerIntro(tower, rowCount) {
  tower.hidden = false;
  // 로고만 있던 상태면 시계·LAP 줄부터 열고(from-logo), 시계까지 떠 있던 상태(퀄리·연습에서 아직 아무도 안 나감)면 목록만(keep-head)
  const fromLogo = tower.classList.contains('head-only');
  tower.classList.remove('head-only');
  const q = !!lastTowerClock;
  tower.classList.toggle('q-intro', q);
  tower.classList.add('intro', fromLogo ? 'from-logo' : 'keep-head');
  // 레이스 첫 등장 (사용자 AE 'Tower Preview 4', 2026-12-20): 로고 → 헤더 칸 → 빨간 하프톤이 식음 → RACE → LAP → 약 3초 뒤 목록
  const race = fromLogo && !q;
  tower.classList.toggle('r-intro', race);
  if (race) { raceLabelUntil = performance.now() + RACE_LABEL_MS; wakeAt(raceLabelUntil); }
  // 패널 높이: 빨간 띠가 끝까지 내려가는 거리, 행 내용이 아래에서 올라오는 거리
  const h = tower.querySelector('.rows')?.offsetHeight || rowCount * 39;
  tower.style.setProperty('--rows-h', `${h}px`);
  towerTimer = setTimeout(() => tower.classList.remove('intro', 'q-intro', 'keep-head', 'from-logo', 'r-intro'), q ? 2000 : race ? 6300 : 1400);
}
function setTowerVisible(on, rowCount) {
  const tower = $('tower');
  const prevRows = lastTowerRows;
  lastTowerRows = rowCount;
  tower.hidden = false;
  if (!towerShown && !tower.classList.contains('outro')) tower.classList.add('head-only');
  // 퀄리 단계 사이 헤더만 → 목록이 생길 때 (카타르 Q2 11:17 → 10:52)
  if (on && towerShown && prevRows === 0 && rowCount > 0 && lastTowerClock) {
    clearTimeout(towerTimer);
    tower.style.setProperty('--n', rowCount);
    tower.classList.remove('intro', 'outro', 'q-intro', 'keep-head', 'from-logo', 'r-intro');
    void tower.offsetWidth;
    towerIntro(tower, rowCount);
    return;
  }
  if (on === towerShown) return;
  towerShown = on;
  clearTimeout(towerTimer);
  tower.style.setProperty('--n', rowCount);
  tower.classList.remove('intro', 'outro', 'q-intro', 'keep-head', 'from-logo', 'r-intro');
  void tower.offsetWidth;
  if (on) {
    towerIntro(tower, rowCount);
  } else {
    // 04 exit: 행이 위로 빠짐 → 빈 패널이 말려 올라감 (f0068–0128 ≈ 1.0s) → 헤더 칸이 250ms에 사라지고 F1 로고만 남음
    tower.classList.add('outro');
    towerGoneAt = performance.now() + 1250; wakeAt(towerGoneAt);
    towerTimer = setTimeout(() => { tower.classList.remove('outro'); if (!towerShown) tower.classList.add('head-only'); }, 1250);
  }
}
let towerGoneAt = 0;

// 순위표 자리 챔피언십 표 (2025 상파울루 P2 실측, F1_2026_Brazil_Practice2_Full 1081–1146s)
// 등장: 보통 순위표 등장과 같은 짜임 (로고 → 빨간 헤더가 식음 → 제목 +30f → 빨간 사선 두 줄과 함께 빈 판이 12f 동안 내려옴 +46f
//   → 행이 아래에서 위로 말려 올라옴 +60..+92f → 1위 빨간 칸 +100f). 퇴장: 통째로 7f 페이드, 미끄러짐 없음.
// 보통 순위표는 먼저 퇴장(1.47s)한 뒤 표가 나오고, 표가 다 빠진 뒤에 보통 등장으로 돌아온다. 표 사이 빈 시간은 엔진(gap)이 정한다.
const CT_FADE = 117, CT_H = 838; // 행 영역 y195–1033 (드라이버 24행 34.9px, 컨스트럭터 11행 76.2px)
// 이름 한 줄은 147px까지 (HULKENBERG·RACING BULLS·ASTON MARTIN이 모두 147px로 눌려 있음). 컨스트럭터는 160px 폭에서 단어로 줄을 나눈 뒤 줄마다 누른다
const CT_LINE_MAX = 147, CT_WRAP = 160, CT_FONT = '700 19.5px Display';
let ctFontOk = false, ctCtx = null;
function ctLines(text) {
  if (!ctCtx) ctCtx = document.createElement('canvas').getContext('2d');
  ctCtx.font = CT_FONT;
  const out = [];
  for (const w of text.split(/\s+/)) {
    const cur = out[out.length - 1];
    if (cur != null && ctCtx.measureText(`${cur} ${w}`).width <= CT_WRAP) out[out.length - 1] = `${cur} ${w}`; else out.push(w);
  }
  return out;
}
function setCtName(code, text, multi) {
  code.textContent = '';
  for (const line of text.includes('\n') ? text.split('\n') : multi ? ctLines(text) : [text]) { const sp = el('span', 'ln', line); code.append(sp); squeeze(sp, CT_LINE_MAX); }
}
let ctEl = null, ctKind = '', ctKey = '', ctClearAt = 0;
function champRowsKey(c) { let n = 0; for (const v of teamLogoOk.values()) if (v) n++; return JSON.stringify(c.rows) + n; }
function fillChampRows(ol, c) {
  ol.textContent = '';
  const n = Math.max(1, c.rows.length);
  const rowH = CT_H / n;
  c.rows.forEach((r, i) => {
    const li = el('li', `row ct-row${r.position === 1 ? ' p1' : ''}`);
    li.style.top = `${i * rowH}px`; li.style.height = `${rowH}px`; li.style.setProperty('--i', i);
    const team = el('span', 'team');
    if (r.teamKey) probeTeamLogo(r.teamKey);
    if (r.teamKey && teamLogoOk.get(r.teamKey)) { const im = el('img'); im.src = teamLogoUrl(r.teamKey); team.append(im); }
    else if (r.teamColor) { const ch = el('i', 'chip'); ch.style.background = r.teamColor; team.append(ch); }
    const code = el('span', 'code');
    setCtName(code, r.name, c.kind === 'constructors');
    li.append(el('span', 'pos', String(r.position)), team, code, el('span', 'val', r.points));
    ol.append(li);
  });
  // 글꼴이 늦게 붙으면 줄 나눔을 다시 (행은 그대로 두어 등장 애니메이션이 끊기지 않게)
  if (!ctFontOk && c.kind === 'constructors') document.fonts?.load(CT_FONT).then(() => {
    ctFontOk = true;
    [...ol.querySelectorAll('.code')].forEach((code, i) => { if (c.rows[i]) setCtName(code, c.rows[i].name, true); });
  });
}
function buildChampTower(c) {
  const sec = el('section', `tower champ-tower ct-${c.kind} intro`);
  sec.setAttribute('data-mbg-group', '');
  const brand = $('tower').querySelector('.brand').cloneNode(true);
  brand.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  brand.querySelectorAll('.mbg').forEach((n) => n.remove());
  brand.classList.remove('mbg-host');
  const title = el('div', 'ct-title');
  for (const line of c.title) title.append(el('span', '', line));
  const ol = el('ol', 'rows ct-rows');
  fillChampRows(ol, c);
  sec.append(brand, title, ol);
  sec.style.setProperty('--rows-h', `${CT_H}px`);
  sec.style.setProperty('--n', c.rows.length);
  followTower(sec);
  $('tower').after(sec);
  return sec;
}
/** 배치 설정(옮기기·크기)은 순위표와 같게 */
function followTower(sec) {
  const tw = $('tower');
  for (const k of ['translate', 'scale', 'transformOrigin', 'filter']) sec.style[k] = tw.style[k];
  sec.classList.toggle('layout-off', tw.classList.contains('layout-off'));
}
/** 이번 프레임에 보통 순위표를 내려야 하는지 */
function champTowerStep(c, now) {
  const want = c && c.kind !== 'gap' && c.rows.length ? c : null;
  if (ctEl && (!want || want.kind !== ctKind)) {
    const old = ctEl; ctEl = null; ctKind = '';
    old.classList.remove('intro'); old.classList.add('ct-out');
    setTimeout(() => old.remove(), CT_FADE + 30);
    ctClearAt = now + CT_FADE; wakeAt(ctClearAt);
  }
  if (want && !ctEl && now >= ctClearAt && now >= towerGoneAt && !towerShown) {
    ctEl = buildChampTower(want); ctKind = want.kind; ctKey = champRowsKey(want);
    const e = ctEl; setTimeout(() => e.classList.remove('intro'), 2200); wakeAt(now + 2200);
  } else if (want && ctEl) {
    const k = champRowsKey(want);
    // 등장 중에는 다시 그리지 않는다 (새 행은 애니메이션을 처음부터 다시 돈다). 로고가 늦게 붙으면 등장 뒤에 바꾼다
    if (k !== ctKey && !ctEl.classList.contains('intro')) { ctKey = k; fillChampRows(ctEl.querySelector('.ct-rows'), want); }
  }
  return !!c || now < ctClearAt;
}

// 선두 배틀 단계 (08_battle_tower, 진입·해제 각 72f)
// 진입: 흰 와이프 12f → (15f 뒤) 헤더가 내려오고 간격이 벌어짐 → 갭 칸 채움. 해제: 갭 칸 접힘·헤더 제거 → 흰 행이 붙은 채 32f → 사선으로 걷힘 15f
const BATTLE_OPEN_AFTER = 330, BATTLE_UNWIPE_AT = 870, BATTLE_DONE_AT = 1120; // 08 enter 실측(25fps 녹화 비교): 갭 칸은 와이프 뒤 ≈0.33s에 열림
let battleSince = 0, battleEndedAt = 0, lastBattle = null;
const battleKey = (b) => `${b.from ?? 0}:${b.count}`;
function battlePhase(bt, now) {
  // 다른 배틀로 바뀌면(몬자 게임 녹화 204s: 14TH → 3RD) 옛 배틀을 먼저 끝까지 해제하고 나서 새 배틀을 연다. 바로 바꾸면 두 배틀 칸이 0.3초 겹쳤다
  if (bt && lastBattle && battleKey(bt) !== battleKey(lastBattle)) bt = null;
  if (bt) {
    if (!lastBattle || battleEndedAt) { battleSince = now; battleEndedAt = 0; wakeAt(now + BATTLE_OPEN_AFTER); }
    lastBattle = bt;
    return { bt, open: now - battleSince >= BATTLE_OPEN_AFTER, rowsState: true };
  }
  if (!lastBattle) return { bt: null, open: false, rowsState: false };
  if (!battleEndedAt) { battleEndedAt = now; wakeAt(now + BATTLE_UNWIPE_AT); wakeAt(now + BATTLE_DONE_AT); }
  const dt = now - battleEndedAt;
  if (dt >= BATTLE_DONE_AT) { lastBattle = null; battleEndedAt = 0; return { bt: null, open: false, rowsState: false }; }
  return { bt: lastBattle, open: false, rowsState: dt >= BATTLE_UNWIPE_AT ? 'unwipe' : true };
}

// 게임이 패킷을 멈추면(세션 결과 화면·메뉴) 마지막 화면이 그대로 굳는다 (2026-12-12 퀄리 녹화: Q1 끝난 뒤 랩 타이머 0.0·섹터 플래그·
// LIVE SPEED가 20초 멈춰 있음). 3초 동안 새 데이터가 없으면 순간 그래픽은 내리고 순위표만 남긴다.
let lastVm = null, lastVmAt = 0, staleShown = false;
const STALE_MS = 3000;
if (!STUDIO) setInterval(() => {
  if (!lastVm || staleShown || performance.now() - lastVmAt < STALE_MS) return;
  staleShown = true;
  const v = { ...lastVm, lapTimers: { ...lastVm.lapTimers, slots: [] } };
  for (const k of ['sectorFlag', 'resultCard', 'liveSpeed', 'halo', 'topBanner', 'lapsToGo', 'timeNotice', 'battleCard', 'batteryDuel', 'battleForecast', 'pitStopTimer', 'scPitLoss', 'driverId', 'teamRadio', 'lastLap', 'championship']) v[k] = null;
  render(v);
}, 500);

const SC_NAMES_DELAY_MS = 270;
const scHold = { prevMode: null, prevRows: [], since: 0, swapFast: 0 };
function render(vm) {
  window.MinionTracker?.update(vm);
  renderPlaces(vm.layers);
  let t = vm.tower;
  const bp = battlePhase(t.battle, performance.now());
  // 옛 배틀을 해제하는 동안 새 배틀은 아직 없는 것처럼 그린다 (선두 배틀이면 제목 줄도)
  if (t.battle && bp.bt !== t.battle) t = { ...t, battle: null, modeTitle: (t.battle.from ?? 0) === 0 ? null : t.modeTitle };
  // SC 시작: 띠가 먼저 바뀌고 순위 목록은 약 270ms 뒤에 풀네임으로 바뀐다 (라스베이거스 14_sc_tower f128 → f144–154).
  // 그동안은 직전 목록(약어 + 간격)을 그대로 보여 준다
  {
    const now = performance.now();
    const scNames = t.mode === 'names' && /^safetyCar/.test(t.status?.kind ?? '');
    if (!scNames) scHold.since = 0;
    else if (!scHold.since && scHold.prevMode && scHold.prevMode !== 'names') { scHold.since = now; wakeAt(now + SC_NAMES_DELAY_MS); }
    const hold = scHold.since && now - scHold.since < SC_NAMES_DELAY_MS;
    if (hold) t = { ...t, mode: scHold.prevMode, rows: scHold.prevRows };
    else {
      if (scHold.since && scHold.prevMode !== 'names') { scHold.swapFast = now + 400; wakeAt(now + 400); } // 지금 막 풀네임으로 바뀜
      scHold.prevMode = t.mode; scHold.prevRows = t.rows;
    }
  }
  const tower = $('tower');
  tower.classList.toggle('mswap-fast', scHold.swapFast > performance.now());
  lastTowerClock = t.clock;
  const champHold = champTowerStep(t.visible ? t.champ ?? null : null, performance.now());
  setTowerVisible(!!t.visible && !champHold, t.rows.length);
  if (!t.visible || champHold) {
    // 퇴장 중에도 나머지 그래픽은 그린다
    renderOthers(vm);
    return;
  }
  const dense = !!t.status || !!t.modeTitle;
  tower.classList.toggle('dense', dense);
  tower.classList.toggle('battling', !!t.battle);
  tower.classList.toggle('elim-on', !!t.eliminationFrom && !t.battle && !dense);
  // 행 간격은 고정값이 아니라 '목록 전체 높이 858px(22행 × 39)'를 지키도록 줄어든다 (라스베이거스 스틸 실측):
  // 보통 39, SC 띠(77px) 35.4, SC ENDING 띠(97px) 34.5, 온보드 카드(190px) 30.3, 노란 깃발 띠+카드 26.6,
  // 퀄리 탈락 구역 라벨(한 행) 37, 선두 배틀 아래 행 31. 띠·제목·카드·라벨 높이를 빼고 남은 높이를 행 수로 나눈다.
  const rowH = towerRowH(t);
  tower.style.setProperty('--row-h', `${rowH}px`);

  const lap = $('lap');
  lap.hidden = !t.lap && !t.clock;
  lap.classList.toggle('clock', !!t.clock);
  if (t.clock) { setText($('lapLabel'), t.clock.label); setText($('lapCur'), t.clock.text); $('lapCur').classList.toggle('zero', /^0:00$/.test(t.clock.text)); setText($('lapTotal'), ''); }
  else if (t.lap && raceLabelUntil > performance.now()) { setText($('lapLabel'), 'RACE'); setText($('lapCur'), ''); setText($('lapTotal'), ''); }
  else if (t.lap) { setText($('lapLabel'), 'LAP'); setText($('lapCur'), String(t.lap.current)); setText($('lapTotal'), t.lap.total ? ` / ${t.lap.total}` : ''); }
  lap.classList.toggle('race-lbl', !t.clock && !!t.lap && raceLabelUntil > performance.now());

  // SC 동안 LAP 줄은 SC 스폰서 로고로 바뀐다 (라스베이거스 2369.8s: 띠가 커질 때 LAP이 흐려지고 AMG가 나타남)
  lap.classList.toggle('spons', scSponsOk && !t.clock && /^safetyCar/.test(t.status?.kind ?? ''));
  const statusKey = t.status ? JSON.stringify(t.status) : '';
  if (statusKey !== lastStatusKey) {
    lastStatusKey = statusKey;
    if (!t.status) $('status').innerHTML = '';
    $('status').hidden = !t.status;
    if (t.status) renderStatus(t.status);
  }
  const now = performance.now();
  // 배틀 헤더는 간격이 벌어질 때 함께 내려온다
  const title = t.battle ? (bp.open ? t.modeTitle ?? '' : '') : bp.bt ? '' : t.modeTitle ?? '';
  if (title !== lastTitle) {
    lastTitle = title;
    $('modeTitle').hidden = !title;
    // 서수 접미사(1ST·2ND…)는 중계처럼 작게 올린다
    const m = /^(.*\d)(ST|ND|RD|TH)$/.exec(title);
    if (m) { $('modeTitle').textContent = m[1]; const sup = document.createElement('sup'); sup.textContent = m[2]; $('modeTitle').append(sup); }
    else $('modeTitle').textContent = title;
    $('modeTitle').classList.toggle('battle', !!t.battle);
  }

  const rows = $('rows');
  // 퀄리 탈락 구역: 경계 위에 라벨 줄을 끼우고 그 아래 행을 내린다
  const elimAt = t.eliminationFrom; // 이 순위부터 탈락
  const ELIM_H = ELIM_LABEL_H;
  const elim = $('elimLabel');
  if (elimAt && elim.hidden) { // 처음 생길 때 틈은 4f 스냅
    rows.classList.add('snap');
    setTimeout(() => rows.classList.remove('snap'), 150);
  }
  elim.hidden = !elimAt;
  if (elimAt) elim.style.transform = `translate3d(0, ${(elimAt - 1) * rowH}px, 0)`;
  // 선두 배틀: 맨 위 count대는 흰 풀네임 행, 그 사이에 큰 간격 칸 (열린 뒤에만 높이를 차지)
  const bt = bp.bt;
  const BATTLE_ROW = BT_ROW_H, GAP_H = BT_GAP_H;
  const gapH = bp.open ? GAP_H : 0;
  // 중간 배틀 (중국 GP 'BATTLE FOR 9TH'): 앞 행들은 그대로, 배틀 첫 행 위에 제목 줄을 끼운다
  const bFrom = bt ? bt.from ?? 0 : 0;
  const midTitle = battleTitleRow(rows, bt && bFrom > 0 ? bt.title : null, bp.open);
  let battleY = 0;
  const feat = towerFeature(t.feature, rows, now);
  if (feat) feat.el.style.height = `${featH(t)}px`;
  let y = 0;
  const keep = new Set();
  // 한꺼번에 바뀌는 순간(세션 전환·재정렬)만 거른다. 한 대가 크게 올라가면 그 사이 차들이 모두 한 칸씩 밀리므로
  // (FP3 hd_1040: 4–20위가 전부 ▼) 내려간 차 수가 아니라 올라간 차 수로 판단한다 (2026-12-12 연습에서 화살표가 안 뜨던 것)
  const gainers = t.rows.filter((r) => { const v = rowEls.get(r.carIndex); return v && v.prevPos !== null && r.position < v.prevPos && !r.noTime; }).length;
  const quali = /^S?Q/.test(t.clock?.label ?? '');
  towerFxOk = !quali && gainers <= 2;
  t.rows.forEach((r, i) => {
    const inBattle = !!bt && i >= bFrom && i < bFrom + bt.count;
    if (elimAt && r.position === elimAt) y += ELIM_H;
    if (bt && i === bFrom) {
      if (midTitle) { midTitle.style.transform = `translate3d(0, ${y}px, 0)`; if (bp.open) y += BATTLE_TITLE_H; }
      battleY = y;
    }
    const rowY = Math.round(y);
    y += inBattle ? BATTLE_ROW + (i < bFrom + bt.count - 1 ? gapH : bp.open ? BATTLE_END_GAP : 0) : rowH;
    if (feat && feat.carIndex === r.carIndex) {
      feat.place(y);
      if (feat.open) y += featH(t);
    }
    let row = rowEls.get(r.carIndex);
    if (!row) {
      row = new Row(r.carIndex);
      rowEls.set(r.carIndex, row);
      row.li.style.transition = 'none'; // 처음 나타날 때는 미끄러지지 않게
      rows.append(row.li);
      requestAnimationFrame(() => requestAnimationFrame(() => (row.li.style.transition = '')));
    }
    row.update(r, t, rowY, inBattle ? bp.rowsState : false, i);
    keep.add(r.carIndex);
  });
  renderBattleGaps(bt, bp.open, BATTLE_ROW, GAP_H, battleY);
  rows.style.height = `${y}px`;
  for (const [k, row] of rowEls) if (!keep.has(k)) { row.li.remove(); rowEls.delete(k); }
  renderOthers(vm);
}

const ELIM_LABEL_H = 39; // 카타르 Q1 실측: 라벨 줄 39px, 나머지 22행이 37.2px로 줄어든다
// 감사 2026-12-17 (08 enter 743s, 3–5.8s 프레임 동일): 흰 이름 줄 32px, 간격 칸 67px (주기 99), 마지막 줄 뒤 2px
const BT_ROW_H = 32, BT_GAP_H = 67;
const BATTLE_END_GAP = 2;
const TOWER_LIST_H = 857; // 22행 × 38.95px (실측): 띠나 카드가 끼어도 타워 아래 끝은 그대로
function towerRowH(t) {
  const st = $('status');
  let extra = 0;
  if (t.status && !st.hidden) for (const c of st.children) if (!c.classList.contains('st-old')) extra += c.scrollHeight; // 여는 중이어도 최종 높이
  const bt = t.battle;
  if (t.modeTitle && !$('modeTitle').hidden) extra += $('modeTitle').offsetHeight;
  if (featCur && featCur.open && t.feature) extra += featH(t);
  let n = t.rows.length;
  if (t.eliminationFrom && !bt) extra += ELIM_LABEL_H;
  if (bt) { // 배틀 행·간격 칸은 실측 고정, 나머지 행만 줄인다
    n -= bt.count;
    extra += bt.count * BT_ROW_H + (bt.count - 1) * BT_GAP_H + BATTLE_END_GAP + ((bt.from ?? 0) > 0 ? BATTLE_TITLE_H : 0);
  }
  if (n <= 0) return 39;
  return Math.min(39, (TOWER_LIST_H - extra) / Math.max(n, 22 - (bt ? bt.count : 0)));
}
// 레이스 온보드 카드는 화면 속 화면(PIP) 190px (라스베이거스), 퀄리 사진 카드는 114px
function featH(t) { return t.clock ? FEAT_H : FEAT_H_RACE; }

// ───────── 타워 행 확장 카드 (사진 + 차량 번호) ─────────
// 중계 실측 (5fps 개요): 행이 흰 줄+풀네임으로 바뀌고 약 0.6초 뒤 카드가 한 번에 열리며 아래 행이 밀려남.
// 카드: 왼쪽 흉상 사진, 오른쪽 팀 색 외곽선 큰 번호(뒤에 같은 번호 워터마크), 팀 색이 섞인 어두운 바탕
const FEAT_H = 114, FEAT_H_RACE = 190, FEAT_DELAY = 600;
let featCur = null;
function towerFeature(f, rowsEl, now) {
  if (featCur && (!f || f.carIndex !== featCur.carIndex)) {
    const old = featCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 260); featCur = null;
  }
  if (!f) return null;
  if (!featCur) {
    const card = el('li', 'feat');
    card.style.setProperty('--accent', f.teamColor);
    const ghost = el('i', 'ghost', String(f.raceNumber));
    const num = el('b', 'num', String(f.raceNumber));
    const shot = el('div', 'shot');
    card.append(ghost, shot, num);
    driverPhoto(f.photoName, () => { const crop = el('div', 'crop'); shot.append(crop); bustCrop(crop, driverPhotoUrl(f.photoName)); card.classList.add('has-photo'); });
    rowsEl.append(card);
    featCur = { carIndex: f.carIndex, el: card, since: now, open: false, y: null,
      place(y) { if (this.y !== y) { this.y = y; this.el.style.transform = `translate3d(0, ${y}px, 0)`; } } };
    wakeAt(now + FEAT_DELAY);
  }
  const open = now - featCur.since >= FEAT_DELAY;
  if (open !== featCur.open) { featCur.open = open; featCur.el.classList.toggle('open', open); }
  return featCur;
}

function renderOthers(vm) {
  if (vm.lapTimers) layer('lapTimers', () => renderLapTimers(vm.lapTimers));
  layer('cornerLabel', () => renderCorner(vm.corner ?? null));
  layer('sectorFlag', () => renderSectorFlag(vm.sectorFlag ?? null));
  layer('resultCard', () => renderResultCard(vm.resultCard ?? null));
  layer('liveSpeed', () => renderLiveSpeed(vm.liveSpeed ?? null));
  layer('halo', () => renderHalo(vm.halo ?? null));
  layer('topBanner', () => renderTopBanner(vm.topBanner ?? null));
  layer('lapsToGo', () => renderLapsToGo(vm.lapsToGo ?? vm.timeNotice ?? null));
  // 배터리 배틀 카드(중국 GP)가 있으면 그것을, 없으면 Las Vegas식 두 장 카드. ?duel=classic이면 예전 카드만
  const duel = params.get('duel') ?? OPTS.duelStyle;
  const classicDuel = duel === 'classic';
  // 배터리 배틀: 기본은 사용자 참고 디자인의 BATTERY POWER 바, ?duel=china면 중국 GP 실측 카드
  const chinaDuel = duel === 'china';
  layer('batteryDuel', () => renderBatteryDuel(classicDuel || !chinaDuel ? null : vm.batteryDuel ?? null));
  layer('batteryBar', () => renderBatteryBar(classicDuel || chinaDuel ? null : vm.batteryDuel ?? null));
  layer('battleCard', () => renderBattleCard(!classicDuel && vm.batteryDuel ? null : vm.battleCard ?? null));
  layer('battleForecast', () => renderBattleForecast(vm.battleForecast ?? null));
  layer('speedTrap', () => renderSpeedTrap(vm.speedTrap ?? null));
  layer('sessionInfo', () => renderSessionInfo(vm.sessionInfo ?? null));
  layer('trackMap', () => renderTrackMap(vm.trackMap ?? null));
  layer('lastLap', () => renderLastLap(vm.lastLap ?? null));
  layer('championship', () => renderChampionship(vm.championship ?? null));
  layer('teamRadio', () => renderTeamRadio(vm.teamRadio ?? null));
  layer('pitWindow', () => renderPitWindow(vm.pitWindow ?? null));
  layer('pitStopTimer', () => renderPitStopTimer(vm.pitStopTimer ?? null));
  layer('scPitLoss', () => renderScPitLoss(vm.scPitLoss ?? null));
  layer('driverId', () => renderDriverId(vm.driverId ?? null));
  layer('fastestSectors', () => renderFastestSectors(vm.fastestSectors ?? null));
  // 아래는 Manual·Studio의 VM에만 있다
  if (vm.replay !== undefined) layer('replay', () => renderReplay(vm.replay));
  if (vm.texts) renderFree('texts', vm.texts, textMake, textUpdate);
  if (vm.images) renderFree('images', vm.images, imageMake, imageUpdate);
  if (vm.transition !== undefined) renderTransition(vm.transition);
}


// 중간 배틀 제목 줄 (중국 GP 1200s 실측: 'BATTLE FOR 9TH' 흰 글자 38px 줄, 타워 바탕 위)
const BATTLE_TITLE_H = 38;
let battleTitleEl = null;
function battleTitleRow(rows, title, open) {
  if (!title) { if (battleTitleEl) { battleTitleEl.remove(); battleTitleEl = null; } return null; }
  if (!battleTitleEl) { battleTitleEl = el('li', 'battle-title'); rows.append(battleTitleEl); }
  battleTitleEl.innerHTML = title.replace(/(\d+)(ST|ND|RD|TH)$/, '$1<sup>$2</sup>');
  battleTitleEl.classList.toggle('open', open);
  return battleTitleEl;
}

// 배틀 간격 칸: 팀 색 하프톤이 왼쪽→오른쪽으로 쓸고, 숫자가 굴러서 확정된 뒤 어둡게 식는다
const battleGapEls = [];
function renderBattleGaps(bt, open, rowB, gapH, baseY = 0) {
  const rows = $('rows');
  const n = bt ? bt.count - 1 : 0;
  while (battleGapEls.length < n) {
    const g = el('li', 'battle-gap closed'); g.hidden = true; const v = el('span', 'v'); g.append(v, el('i', 'sweep'));
    rows.append(g); battleGapEls.push({ g, v });
  }
  battleGapEls.forEach((b, i) => {
    const on = i < n;
    if (!on) { if (!b.g.hidden) b.g.hidden = true; return; }
    if (b.g.hidden) { b.g.hidden = false; b.g.classList.add('closed'); b.g.classList.remove('enter'); b.wasOpen = false; }
    if (open && !b.wasOpen) { b.g.classList.remove('closed'); void b.g.offsetWidth; b.g.classList.add('enter'); }
    if (!open && b.wasOpen) b.g.classList.add('closed');
    b.wasOpen = open;
    b.g.style.setProperty('--accent', bt.colors[i]);
    b.g.style.transform = `translate3d(0, ${baseY + (i + 1) * rowB + i * (open ? gapH : 0)}px, 0)`;
    setText(b.v, bt.gaps[i]);
  });
}

// ───────── 하단 랩 타이머 ─────────
// 칸 위치(1080p 실측): 1칸 / 2칸(넓게) / 3칸(촘촘하게)
const LT_COLUMNS = { 1: [515], 2: [515, 1160], 3: [390, 776, 1160] }; // 두 칸: 브라질 FP3 실측 515·1160 // 카타르 실측: 세 칸 390·776·1160, 폭 371, 틈 15
// 연습: 브라질 FP3 실측은 퀄리와 같은 자리(1장 515, 2장 515·1160). FP2 중계는 오른쪽부터 쌓았다(피치 385px, 1장 1160) → ?lt=right
const LT_COLUMNS_PRACTICE = (params.get('lt') ?? OPTS.practiceLapTimer) === 'right' ? { 1: [1160], 2: [775, 1160], 3: [388, 775, 1160] } : LT_COLUMNS;
const LT_REFLOW_PAUSE = 550; // 기존 칸이 자리를 옮기고(24f) 9f 쉰 뒤 새 칸 등장 (01_laptimer slot3_reflow)
const ltSlots = new Map(); // id → { el, parts, phase, time, column }

let scSponsOk = false;
{ const im = $('lapSpons'); im.onload = () => { scSponsOk = true; }; im.src = '/assets/brand/sc-sponsor.png'; }
const sponsorImg = new Image();
sponsorImg.onload = () => document.body.classList.add('has-timing-sponsor');
sponsorImg.src = '/assets/brand/timing-sponsor.png';

function ltCreate(s, enterDelay) {
  const el = el_('div', 'lt-slot');
  el.style.setProperty('--accent', s.teamColor);
  el.style.setProperty('--enter-delay', `${enterDelay}ms`);
  const body = el_('div', 'lt-body');
  const tag = el_('div', 'lt-tag'); const tagImg = el_('img'); tagImg.src = '/assets/brand/timing-sponsor.png'; tag.append(tagImg);
  const head = el_('div', 'lt-head');
  const pos = el_('div', 'lt-pos', '-');
  const team = el_('div', 'lt-team');
  const chip = el_('span', 'chip'); chip.style.background = s.teamColor;
  team.append(chip);
  whenLogo(s.teamKey, () => { chip.remove(); const img = el_('img'); img.src = teamLogoUrl(s.teamKey); team.append(img); });
  const name = el_('div', 'lt-name', s.name);
  const tyre = el_('div', 'lt-tyre');
  head.append(pos, team, name, tyre);
  const line = el_('div', 'lt-line');
  const main = el_('div', 'lt-main');
  const time = el_('div', 'lt-time'); time.append(el_('span', null, s.time));
  const delta = el_('div', 'lt-delta');
  const ref = el_('div', 'lt-ref');
  main.append(time, delta, ref);
  const sectors = el_('div', 'lt-sectors');
  const secEls = [0, 1, 2].map(() => { const d = el_('div', 'lt-sec'); sectors.append(d); return d; });
  body.append(head, line, main, sectors, el_('div', 'lt-led'));
  el.append(tag, body);
  $('lapTimers').append(el);
  return { el, parts: { pos, tyre, time, delta, ref, secEls }, phase: s.phase, time: s.time, refKey: '', column: s.column };
}

function el_(tag, cls, text) { return el(tag, cls, text); }

function ltSetTime(slot, s) {
  const box = slot.parts.time;
  if (slot.phase === s.phase) {
    // 같은 단계 안에서는 값만 바꾼다 (달리는 시간 0.1초 갱신)
    const cur = box.lastElementChild;
    if (cur && cur.textContent !== s.time) cur.textContent = s.time;
    return;
  }
  // 단계가 바뀌면 세로 롤 (랩 완료는 내려앉기). 섹터 표시가 끝나고 달리는 시간으로 돌아갈 때는 반대로 위로 롤
  // (카타르 퀄리 NORRIS S2 1314초: [델타 / 타이머] 릴이 내려왔다가 약 5초 뒤 다시 올라감, 각 9f)
  const up = slot.phase === 'split' && s.phase === 'running';
  for (const old of [...box.children]) { old.className = up ? 'out up' : 'out'; setTimeout(() => old.remove(), 320); }
  const n = el('span', up ? 'in up' : 'in', s.time);
  box.append(n);
}

// 순위 숫자: 실시간 순위가 바뀌면 랩타임처럼 위로 넘어가고 새 숫자가 아래에서 올라온다 (사용자 2026-12-12)
function ltSetPos(box, text) {
  const cur = box.querySelector('span.cur');
  if (!cur) { box.textContent = ''; box.append(el('span', 'cur', text)); return; }
  if (cur.textContent === text) return;
  cur.className = 'out up'; setTimeout(() => cur.remove(), 200);
  box.append(el('span', 'cur in up', text));
}

function renderLapTimers(lt) {
  const seen = new Set();
  const table = lt.layout === 'practice' ? LT_COLUMNS_PRACTICE : LT_COLUMNS;
  const cols = table[Math.min(3, Math.max(1, lt.columns))] ?? table[1];
  // 기존 칸이 자리를 옮기는지 먼저 본다 → 새 칸은 그 뒤에 등장
  let moved = false;
  for (const s of lt.slots) { const cur = ltSlots.get(s.id); if (cur && cur.x !== undefined && cur.x !== cols[s.column]) moved = true; }

  for (const s of lt.slots) {
    seen.add(s.id);
    let slot = ltSlots.get(s.id);
    if (!slot) { slot = ltCreate(s, moved ? LT_REFLOW_PAUSE : 0); ltSlots.set(s.id, slot); }
    const x = cols[s.column] ?? cols[cols.length - 1];
    if (slot.x !== x) {
      if (slot.x === undefined) slot.el.style.transition = 'none';
      slot.el.style.transform = `translate3d(${x}px, 0, 0)`;
      if (slot.x === undefined) requestAnimationFrame(() => (slot.el.style.transition = ''));
      slot.x = x;
    }
    const p = slot.parts;
    setClass(slot.el, `lt-slot${lt.layout === 'practice' ? ' practice' : ''} ${s.phase}${s.reference ? ' has-ref' : ''}${s.invalid ? ' invalid' : ''}${s.bigDelta ? ` big-delta ${s.delta?.tone ?? (s.delta?.faster ? 'faster' : 'slower')}` : ''}`);
    const posText = s.position ? String(s.position) : '-';
    ltSetPos(p.pos, posText);
    setClass(p.pos, `lt-pos${s.position ? ' has-pos' : ''}${s.position === 1 ? ' p1' : ''}`);
    setText(p.tyre, s.tyre ?? '');
    setClass(p.tyre, `lt-tyre${s.tyre ? ` t-${s.tyre}` : ''}`);
    ltSetTime(slot, s);
    slot.phase = s.phase;
    setText(p.delta, s.delta && !s.bigDelta ? s.delta.text : '');
    setClass(p.delta, `lt-delta${s.delta ? (s.delta.faster ? ' faster' : ' slower') : ''}`);
    const refKey = s.reference ? `${s.reference.time}|${s.reference.name}` : '';
    if (refKey !== slot.refKey) {
      slot.refKey = refKey;
      p.ref.innerHTML = '';
      if (s.reference) { const rn = el('span', 'n', s.reference.name); p.ref.append(el('div', 't', s.reference.time), rn); squeeze(rn, 112, '50% 50%'); }
    }
    s.sectors.forEach((sec, i) => {
      const d = p.secEls[i];
      setText(d, sec.label);
      setClass(d, `lt-sec ${sec.status}${sec.active ? ' active' : ''}`);
    });
  }
  for (const [id, slot] of ltSlots) {
    if (seen.has(id)) continue;
    ltSlots.delete(id);
    // 퇴장 순서 (01_laptimer exit): 탭 페이드 → 섹터 바 노랑 → 본체 12f 페이드
    slot.el.classList.add('leaving');
    // 관전 대상이 바뀌어 내린 칸 (방송 연출 2026-12-16): 긴 퇴장 없이 fastExitMs 안에 바로 (이전 차 이름·시간이 남지 않게)
    if (lt.fastExit && lt.fastExit.includes(id)) {
      const ms = Math.max(0, lt.fastExitMs ?? 200);
      slot.el.style.setProperty('--lt-fast', `${ms}ms`);
      slot.el.classList.add('fast', 'gone');
      setTimeout(() => slot.el.remove(), ms);
      continue;
    }
    if (slot.el.classList.contains('practice')) {
      // 연습 (FP2): 섹터 회색 리셋 → 4f → 8f 페이드
      setTimeout(() => slot.el.classList.add('gone'), 70);
      setTimeout(() => slot.el.remove(), 300);
      continue;
    }
    setTimeout(() => slot.el.classList.add('warn'), 600);
    setTimeout(() => slot.el.classList.add('gone'), 900);
    setTimeout(() => slot.el.remove(), 1120);
  }
}


// ───────── 최고 섹터 플래그 ─────────
// 등장: 얇은 보라 띠가 원근 플립으로 펴짐(하프톤 → 단색) → 2초 뒤 보라 칸이 줄며 기록이 보이고 이름 칸이 펼쳐짐
let sfCur = null; // { id, el, parts }
function renderSectorFlag(f) {
  const layer = $('sectorFlag');
  if (sfCur && (!f || f.id !== sfCur.id)) {
    const old = sfCur.el;
    old.classList.add('leaving');
    setTimeout(() => old.remove(), 200);
    sfCur = null;
  }
  if (!f) return;
  if (!sfCur) {
    const root = el('div', `sf sf-s${f.sector}`);
    const sec = el('div', 'sf-sec');
    const lbl = el('div', 'lbl', `SECTOR ${f.sector}`);
    const t = el('div', 't', f.time);
    sec.append(lbl, t, el('div', 'sf-led'));
    const name = el('div', 'sf-name'); name.style.setProperty('--team', f.teamColor);
    const nm = el('span', 'n'); const nb = el('b', null, f.name); nm.append(nb); nm.style.color = f.teamColor;
    const num = el('i', 'num', String(f.raceNumber)); num.style.webkitTextStrokeColor = f.teamColor;
    name.append(num, nm);
    root.append(name, sec);
    layer.append(root);
    // 긴 이름(VERSTAPPEN·HULKENBERG)은 칸 폭(양옆 6px 여백)에 맞춰 가로로 누른다
    squeeze(nb, 240, '50% 50%');
    if (f.time.length > 6) { t.style.fontSize = '29px'; } // 1분 넘는 구간 시간: 보라 칸(142px) 밖으로 잘리던 것
    sfCur = { id: f.id, el: root };
  }
  sfCur.el.classList.toggle('expanded', f.expanded);
}

// ───────── 랩 결과 카드 ─────────
let rcCur = null;
function renderResultCard(c) {
  const layer = $('resultCard');
  document.body.classList.toggle('result-card-on', !!c);
  if (rcCur && (!c || c.id !== rcCur.id)) {
    const old = rcCur.el;
    old.classList.add('leaving');
    setTimeout(() => old.remove(), 200);
    rcCur = null;
  }
  if (!c) return;
  if (!rcCur) {
    const root = el('div', 'rc');
    root.style.setProperty('--accent', c.teamColor);
    const tag = el('div', 'rc-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
    const body = el('div', 'rc-body');
    const pos = el('div', 'rc-pos');
    const who = el('div', 'rc-who');
    const first = el('div', 'f');
    const last = el('div', 'l'); last.style.color = c.teamColor;
    const team = el('div', 'tm');
    const teamName = el('span', null, c.teamName);
    team.append(teamName);
    whenLogo(c.teamKey, () => { const img = el('img'); img.src = teamLogoUrl(c.teamKey); team.append(img); });
    who.append(first, last, team);
    const mid = el('div', 'rc-mid');
    const gap = el('div', 'g');
    const note = el('div', 'nt');
    mid.append(gap, note);
    const tyre = el('div', 'rc-tyre');
    body.append(pos, who, mid, tyre, el('div', 'rc-led'));
    root.append(tag, body);
    layer.append(root);
    rcCur = { id: c.id, el: root, parts: { pos, first, last, gap, note, tyre } };
  }
  const p = rcCur.parts;
  setText(p.pos, String(c.position));
  setClass(p.pos, `rc-pos${c.eliminated ? ' elim' : ''}${c.position === 1 ? ' p1' : ''}`);
  setText(p.first, c.firstName);
  setText(p.last, c.lastName);
  setText(p.gap, c.gap ? c.gap.text : '');
  setClass(p.gap, `g${c.gap?.faster ? ' faster' : ''}`);
  setText(p.note, c.note);
  const tk = c.tyre ? c.tyre.letter : '';
  if (p.tyre.dataset.k !== tk) {
    p.tyre.dataset.k = tk;
    p.tyre.textContent = '';
    if (c.tyre) p.tyre.append(el('span', `c t-${c.tyre.letter}`, c.tyre.label), el('span', 'w', 'TYRE'));
  }
}


// ───────── 라이브 스피드 (중계 1-6) ─────────
// 깊은 각도 플립인(거의 선 하나에서 시작) + 빨간 하프톤 → 차콜. 숫자는 LED 점 무늬로 가린다.
let lsCur = null;
/** 속도 글자. 데이터가 없으면 0이 아니라 빈칸 (missing은 Manual·Studio에서만 온다) */
const gaugeText = (g, k) => (g.missing?.includes('speed') ? '' : String(g[k]));
const speedSponsor = new Image();
speedSponsor.onload = () => document.body.classList.add('has-speed-sponsor');
speedSponsor.src = '/assets/brand/speed-sponsor.png';
function renderLiveSpeed(v) {
  const layer = $('liveSpeed');
  if (lsCur && (!v || v.id !== lsCur.id)) {
    const old = lsCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 200); lsCur = null;
  }
  if (!v) return;
  if (!lsCur) {
    const root = el('div', 'ls');
    const tag = el('div', 'ls-tag'); const ti = el('img'); ti.src = speedSponsor.src; tag.append(ti);
    const body = el('div', 'ls-body');
    const head = el('div', 'ls-head');
    const hl = el('span', 'live', 'LIVE SPEED'); const hn = el('span', 'name');
    head.append(hl, hn);
    const kmh = el('div', 'ls-row big'); const kv = el('span', 'led'); kmh.append(kv, el('span', 'u', 'KM/H'));
    const mph = el('div', 'ls-row small'); const mv = el('span', 'led'); mph.append(mv, el('span', 'u', 'MPH'));
    body.append(head, kmh, mph, el('div', 'ls-led'));
    root.append(tag, body);
    layer.append(root);
    lsCur = { id: v.id, el: root, hn, kv, mv };
  }
  lsCur.el.classList.toggle('named', v.header === 'name');
  lsCur.el.classList.toggle('onb', v.variant === 'onboard');
  lsCur.el.classList.toggle('fast', v.gauge.speedKmh >= 200);
  if (lsCur.hn.textContent !== v.gauge.name) {
    setText(lsCur.hn, v.gauge.name);
    // 실측: 이름은 가운데 32px(대문자 23px). 긴 이름은 판 안(214px)에 들어오게 줄인다
    // (캔버스 글꼴 측정은 글꼴이 늦게 붙으면 작게 재서 VERSTAPPEN이 양쪽으로 잘렸다 → 실제 폭으로 줄임)
    const hn = lsCur.hn; Object.assign(hn.style, { left: '50%', right: 'auto', width: 'max-content', transform: 'translateX(-50%)' });
    const fitHn = () => { const w = hn.offsetWidth; hn.style.transform = `translateX(-50%)${w > 214 ? ` scaleX(${(214 / w).toFixed(4)})` : ''}`; };
    requestAnimationFrame(fitHn); document.fonts?.ready.then(() => requestAnimationFrame(fitHn)); setTimeout(fitHn, 400); setTimeout(fitHn, 1500);
  }
  lsCur.hn.style.color = v.gauge.teamColor;
  setText(lsCur.kv, gaugeText(v.gauge, 'speedKmh'));
  setText(lsCur.mv, gaugeText(v.gauge, 'speedMph'));
}

// ───────── 헤일로 HUD (중계 2장, 2026 온보드) ─────────
// 가운데 원(속도·BOOST·OVERTAKE·mph·배터리), 왼쪽 RECHARGE·BRAKE, 오른쪽 DEPLOY·THROTTLE·ACTIVE AERO, 위로 헤일로 가이드 선.
// 부팅: 팀 색 링 깜빡임 → 원판 확장 → 흰 링 → 숫자 → 양옆 패널·가이드 선 (약 1초). 퇴장은 컷.
// 기본 위치 = 실측 원 중심 (카타르 퀄리 PIASTRI ≈1092,520 · 브라질 FP3 ANTONELLI ≈1087,520)
const haloPos = (params.get('halo') ?? '1090,520,1').split(',').map(Number);
$('halo').style.transform = `translate(${haloPos[0] || 1090}px, ${haloPos[1] || 520}px) scale(${haloPos[2] || 1})`;
let haloCur = null;
function slats(cls) {
  const box = el('div', `h-slats ${cls}`);
  const list = [];
  for (let i = 0; i < 10; i++) { const s = el('i'); box.append(s); list.push(s); }
  return { box, list };
}
// 사용자 디자인 그림이 있으면 그 그림에서 뽑은 배경판·조각으로 그린다 (halo-kit.js). 없으면 아래 CSS 헤일로
let haloKit; // undefined = 만드는 중, null = 그림 없음
let haloLast = null;
if (STUDIO) haloKit = STUDIO.haloKit;
else if (window.HaloKit && params.get('halokit') !== '0') window.HaloKit.get().then((k) => { haloKit = k; if (haloLast) renderHalo(haloLast); });
else haloKit = null;
function hkImg(s, cls) { const i = el('img', cls); i.src = s.url; i.style.cssText = `left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px`; return i; }
function hkMasked(s, cls) {
  const d = el('div', cls);
  d.style.cssText = `left:${s.x}px;top:${s.y}px;width:${s.w}px;height:${s.h}px;-webkit-mask-image:url(${s.url});mask-image:url(${s.url})`;
  return d;
}
function buildHaloKit(h, kit) {
  const K = kit.K;
  const root = el('div', 'halo hk-root');
  const hk = el('div', 'hk');
  const plate = hkImg(kit.plate, 'hk-plate');
  const slatL = kit.slatL.map((s) => hkMasked(s, 'hk-slat brake'));
  const slatR = kit.slatR.map((s) => hkMasked(s, 'hk-slat throttle'));
  const capL = hkMasked(kit.capL, 'hk-cap rec'), capR = hkMasked(kit.capR, 'hk-cap dep');
  const [bx0, by0, bx1, by1] = K.batt.inner;
  const batt = el('div', 'hk-batt'); batt.style.cssText = `left:${bx0}px;top:${by0}px;width:${bx1 - bx0}px;height:${by1 - by0}px`;
  const battEmpty = el('i'); batt.append(battEmpty);
  const rpm = hkMasked(kit.rpm, 'hk-rpm');
  // 막대 호 중심 (K.rpmC) 기준 각도: 시작 19.0°, 끝 38.7° (위쪽 0°, 시계 방향)
  rpm.style.setProperty('--cx', `${K.rpmC[0] - kit.rpm.x}px`); rpm.style.setProperty('--cy', `${K.rpmC[1] - kit.rpm.y}px`);
  const boost = hkImg(kit.boost, 'hk-boost'), ot = hkImg(kit.ot, 'hk-ot');
  const gears = kit.gears.map((g, i) => {
    const w = el('div', 'hk-g'); w.append(hkImg(g, 'off'));
    const on = kit.gearOn[i]; if (on) w.append(hkImg(on, 'on'));
    else w.append(hkImg(g, 'on syn')); // 그림에 켜진 모양이 없는 기어: 회색 글자를 밝게, 1.35배 (그림 1·2의 켜진 6·4 비율)
    return w;
  });
  const spd = el('div', 'hk-spd'); const mph = el('div', 'hk-mph');
  // 왼쪽 두 줄: (300,600) 기준 -33° 회전한 줄 안에 가로로 배치 (참고 그림을 돌려서 잰 값)
  const pair = el('div', 'hk-pair');
  const pairRow = (cls) => { const r = el('div', `r ${cls}`); const p = el('b', 'p'); const lg = el('span', 'lg'); const cd = el('span', 'cd'); r.append(p, lg, cd); pair.append(r); return { r, p, lg, cd, key: '' }; };
  const ahead = pairRow('ahead'), me = pairRow('me');
  const gap = el('div', 'hk-gap'); const gap2 = el('div', 'hk-gap b');
  // TURN 칸 (그림 2: 흰 'TURN', 위에 휘어진 화살표, 아래 큰 번호). 번호는 배운 트랙 윤곽에서 찾은 추정값
  const turn = el('div', 'hk-turn');
  turn.innerHTML = '<svg class="ar" viewBox="0 0 40 36"><path d="M32 34 V19 C32 10 27 7 20 7 H13" /><path class="hd" d="M16 -2 L1 7.5 L16 17 Z"/></svg><b class="lb">TURN</b><b class="n"></b>';
  hk.append(plate, ...slatL, ...slatR, capL, capR, batt, rpm, boost, ot, ...gears, spd, mph, pair, gap, gap2, turn);
  root.append(hk);
  const c = { id: h.id, el: root, kit: true, turn, turnN: turn.querySelector('.n'), turnKey: '', spd, mph, boost, ot, battEmpty, slatL, slatR, capL, capR, rpm, gears, ahead, me, gapEl: gap, gap2El: gap2, lit: { br: -1, th: -1 }, gear: null, low: null };
  if (kit.lower) c.low = buildHaloLower(kit.lower, hk, plate);
  return c;
}
// 아래쪽 호 (그림 2 좌표, 그림 1 좌표로는 (-6, +166)): AERO 막대·%, 트랙 윤곽, 선두와 간격, 점선 위 구간 위치, 구간 이름 색, 구간 시간
function buildHaloLower(L, hk, upperPlate) {
  const K2 = L.K;
  const low = el('div', 'hk-low');
  const aero = hkMasked(L.aero, 'hk-aero');
  aero.style.setProperty('--cx', `${K2.arcC[0] - L.aero.x}px`); aero.style.setProperty('--cy', `${K2.arcC[1] - L.aero.y}px`);
  aero.style.setProperty('--a0', `${K2.aeroA[0]}deg`);
  const pct = el('div', 'hk-pct');
  const map = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  map.setAttribute('class', 'hk-map'); map.setAttribute('viewBox', '0 0 1000 1000'); map.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  map.innerHTML = '<polygon class="o"/><polygon class="i"/>';
  const gap = el('div', 'hk-lgap');
  const labs = L.lab.map((m) => hkMasked(m, 'hk-lab'));
  // 섹터 시간: SECTOR 1·2·3 줄마다 하나 (사용자 2026-12-17 그림). 줄 간격 = 구간 이름 칸 간격
  const r0 = K2.sectors[0];
  const times = K2.sectors.map((rk) => { const t = el('div', 'hk-time'); t.style.translate = `${rk[0] - r0[0]}px ${rk[1] - r0[1]}px`; return t; });
  const mark = el('i', 'hk-mark');
  // 2025 규정(DRS): 아래 막대가 DRS 칸. 그림의 AERO 글자를 막대 색으로 덮고 DRS 글자를 쓴다
  const drs = L.drs ? hkMasked(L.drs, 'hk-drs') : el('div', 'hk-drs');
  const drsP = L.drsPatch ? hkImg(L.drsPatch, 'hk-drsp') : el('i', 'hk-drsp');
  const drsT = el('div', 'hk-drst', 'DRS');
  // 2026 SM(직선 모드): 같은 초록 칸 위에 그림의 AERO 글자 모양을 흰색으로
  const word = L.word ? hkMasked(L.word, 'hk-word') : el('i', 'hk-word');
  // 점선 눈금 x → 각도 (점선 호 중심 K2.dashC, 반지름 K2.dashR)
  const angOf = (x) => Math.asin((x - K2.dashC[0]) / K2.dashR);
  // 미니섹터: 점선 호 위에 섹터마다 N칸 색 호 (퍼플·그린·옐로). 색이 없는 칸은 그림의 흰 점선이 보인다
  const ms = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ms.setAttribute('class', 'hk-mini'); ms.setAttribute('viewBox', '0 0 1920 1080');
  const ang = K2.dashX.map(angOf);
  // 그림의 흰 점선 칸에 정확히 겹친다 (사용자 2026-12-12: 칸이 그림과 하나도 안 맞았다). 섹터마다 6칸
  const [mcx, mcy] = K2.dashC; const mr = K2.dashR - 0.5; const per = 6;
  const pt = (a) => `${(mcx + mr * Math.sin(a)).toFixed(1)} ${(mcy - mr * Math.cos(a)).toFixed(1)}`;
  const segs = []; const cellA = [];
  for (let k = 0; k < 3; k++) {
    const [x0, x1] = K2.miniX[k]; const pitch = (x1 - x0 - K2.miniW) / (per - 1);
    for (let i = 0; i < per; i++) {
      const s0 = angOf(x0 + pitch * i), s1 = angOf(x0 + pitch * i + K2.miniW);
      cellA.push([s0, s1]);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', `M${pt(s0)} A${mr} ${mr} 0 0 1 ${pt(s1)}`);
      ms.append(path); segs.push(path);
    }
  }
  const lp = hkImg(L.plate, 'hk-plate');
  // 그림 2에 같이 찍힌 위쪽 헤일로 끝(기어 숫자·이름)은 띠 호 중심 반지름 밖이라 잘라 낸다
  lp.style.clipPath = `circle(1438px at ${K2.arcC[0] - L.plate.x}px ${K2.arcC[1] - L.plate.y}px)`;
  lp.style.maskImage = lp.style.webkitMaskImage = 'linear-gradient(to bottom, transparent 0, #000 110px)'; // 잘린 위 끝이 직선으로 안 보이게
  low.append(lp, drsP, drs, drsT, word, aero, pct, map, gap, ...labs, ...times, ms, mark);
  upperPlate.after(low); // 위쪽 배경판 바로 위, 위쪽 움직이는 부분(RPM 막대 등) 아래
  return { el: low, aero, pct, map, poly: map.querySelectorAll('polygon'), gap, labs, times, timeText: [], drs, drsT, drsP, word, drsKey: '', mark, segs, cellA, miniKey: '', ang, K2, path: null, sector: -1 };
}
const HK_MAP_W = 175, HK_MAP_H = 120, HK_MAP_EDGE = 7; // .hk-map 칸 크기, 바깥 선(11px) 절반 + 여유
/** 'x,y x,y …' 점들을 w×h 칸에 비율 유지로 꽉 채우는 viewBox (가장자리 edge px은 선 두께 몫) */
function fitViewBox(points, w, h, edge) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pt of points.split(' ')) { const [x, y] = pt.split(',').map(Number); if (!Number.isFinite(x) || !Number.isFinite(y)) continue; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(x1 > x0) || !(y1 > y0)) return '0 0 1000 1000';
  const k = Math.min((w - 2 * edge) / (x1 - x0), (h - 2 * edge) / (y1 - y0));
  const vw = w / k, vh = h / k, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return `${(cx - vw / 2).toFixed(1)} ${(cy - vh / 2).toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`;
}
function updateHaloLower(c, v) {
  c.el.classList.toggle('on', !!v); if (!v) return;
  // AERO 위 막대 = 배터리 잔량, 색 = ERS 배치 모드 (사용자 2026-12-12), 잔량 %는 흰 글자
  const a = Math.max(0, Math.min(1, v.aero ?? 0));
  c.aero.style.setProperty('--a', `${(a * (c.K2.aeroA[1] - c.K2.aeroA[0])).toFixed(2)}deg`);
  setClass(c.aero, `hk-aero m-${v.ersMode ?? 'none'}`);
  setText(c.pct, v.aero == null ? '' : `${Math.round(a * 100)}%`);
  setClass(c.gap, `hk-lgap${v.gapTrend ? ` tr-${v.gapTrend}` : ''}`);
  if (c.path !== v.trackPath) {
    c.path = v.trackPath; c.poly.forEach((p) => p.setAttribute('points', v.trackPath ?? '')); c.map.style.visibility = v.trackPath ? '' : 'hidden';
    // 윤곽은 1000 정사각 상자 좌표라 가로로 긴 지도 칸(175×120)에서는 세로에 맞춰 작아졌다 (사용자 2026-12-17) → 실제 윤곽 범위로 칸을 꽉 채운다
    if (v.trackPath) c.map.setAttribute('viewBox', fitViewBox(v.trackPath, HK_MAP_W, HK_MAP_H, HK_MAP_EDGE));
  }
  setText(c.gap, v.gapToLeader ?? '');
  const st = v.sectorTimes ?? [0, 1, 2].map((k) => (k === v.sector ? v.sectorTime : null));
  c.times.forEach((t, k) => { // KH의 '.' 양옆 여백이 그림보다 넓어서 좁힌다
    const txt = st[k] ?? null; if (c.timeText[k] === txt) return; c.timeText[k] = txt; t.textContent = '';
    if (txt == null) return;
    const [a, b] = txt.split('.'); t.append(a ?? ''); if (b !== undefined) t.append(el('s', null, '.'), b);
  });
  const sm = !v.drs && !!v.straightMode;
  const dk = v.drs ? `${v.drs.allowed ? 1 : 0}${v.drs.open ? 1 : 0}` : sm ? 'sm' : '';
  if (c.drsKey !== dk) {
    c.drsKey = dk;
    for (const e of [c.drs, c.drsT, c.drsP]) { e.classList.toggle('on', !!v.drs); e.classList.toggle('open', !!v.drs?.open); e.classList.toggle('allowed', !!v.drs?.allowed); }
    if (sm) { for (const e of [c.drs, c.drsP]) e.classList.add('on', 'open'); }
    c.word.classList.toggle('on', sm);
  }
  const mk = (v.mini ?? []).map((x) => x ?? '-').join('');
  if (c.miniKey !== mk) { c.miniKey = mk; c.segs.forEach((p, i) => p.setAttribute('class', v.mini?.[i] ?? '')); }
  // 구간 이름 색: 랩 타이머와 같은 규칙 (끝낸 구간 보라·초록·노랑, 아직이면 흰색)
  const sk = (v.sectorStatus ?? []).join(',');
  if (c.statKey !== sk) { c.statKey = sk; c.labs.forEach((l, i) => { l.classList.remove('overall', 'pb', 'slower'); const st = v.sectorStatus?.[i]; if (st && st !== 'none') l.classList.add(st); }); }
  if (c.sector !== v.sector) { c.sector = v.sector; c.labs.forEach((l, i) => l.classList.toggle('cur', i === v.sector)); }
  // 노란 표시: 지금 달리는 점선 칸 위 (그림 2처럼 칸 하나를 덮는다)
  const k = v.sector; const cell = Math.min(5, Math.floor(Math.max(0, Math.min(0.9999, v.sectorFrac)) * 6));
  const [ca0, ca1] = c.cellA[k * 6 + cell]; const th = (ca0 + ca1) / 2;
  const [cx, cy] = c.K2.dashC; const r = c.K2.dashR - 1;
  c.mark.style.transform = `translate(${(cx + r * Math.sin(th)).toFixed(1)}px, ${(cy - r * Math.cos(th)).toFixed(1)}px) rotate(${(th * 180 / Math.PI).toFixed(2)}deg)`;
}
/**
 * 헤일로 TURN 칸 (트랙맵과 같은 서킷 코너). 번호가 바뀌면 새 번호가 아래에서 올라온다 (haloTransition).
 * 방향: left/right 화살표, left_right·right_left는 첫 방향 화살표 + 'combo', 모르면 화살표 숨김. 남은 거리는 설정에서 켰을 때만
 */
const TURN_ICONS = {
  arrow: '<path d="M32 34 V19 C32 10 27 7 20 7 H13" /><path class="hd" d="M16 -2 L1 7.5 L16 17 Z"/>',
  chevron: '<path d="M26 4 L10 18 L26 32" /><path d="M36 4 L20 18 L36 32" />',
};
function updateHaloTurn(c, t) {
  const tk = t ? `${t.number}|${t.dir}|${t.state}|${t.toEntry ?? ''}|${t.icon ?? 'arrow'}|${t.name ?? ''}` : '';
  if (c.turnKey === tk) return;
  const prevNum = c.turnNum ?? null;
  c.turnKey = tk;
  const tn = c.turn;
  tn.classList.toggle('on', !!t);
  if (!t) { c.turnNum = null; return; }
  const icon = t.icon === 'chevron' ? 'chevron' : 'arrow';
  if (c.turnIcon !== icon) { c.turnIcon = icon; const svg = tn.querySelector('.ar'); if (svg) svg.innerHTML = TURN_ICONS[icon]; }
  tn.classList.toggle('right', t.dir === 'right' || t.dir === 'right_left');
  tn.classList.toggle('combo', t.dir === 'left_right' || t.dir === 'right_left');
  tn.classList.toggle('nodir', t.dir === 'unknown');
  tn.classList.toggle('approach', t.state === 'approach');
  if (String(t.number) !== prevNum) {
    c.turnNum = String(t.number);
    setText(c.turnN, c.turnNum);
    if (t.transition !== false && prevNum !== null) { c.turnN.classList.remove('swap'); void c.turnN.offsetWidth; c.turnN.classList.add('swap'); }
  }
  // 코너 이름 (이름 데이터·사용자 이름, 이름 없는 코너는 TURN N만). 이름이 있으면 남은 거리는 그 아래
  if (!c.turnName) { c.turnName = el('b', 'nm'); tn.append(c.turnName); }
  setText(c.turnName, t.name ?? '');
  tn.classList.toggle('named', !!t.name);
  if (!c.turnDist) { c.turnDist = el('b', 'dist'); tn.append(c.turnDist); }
  setText(c.turnDist, t.toEntry != null ? `${t.toEntry} m` : '');
}
function updateHaloKit(h, c) {
  if (c.turn) updateHaloTurn(c, h.turn ?? null);
  if (c.accent !== h.gauge.teamColor) { c.accent = h.gauge.teamColor; c.el.style.setProperty('--accent', h.gauge.teamColor); } // RPM 막대 = 팀 색 (사용자 2026-12-12)
  if (c.low) { updateHaloLower(c.low, h.lower ?? null); c.el.classList.toggle('low', !!h.lower); }
  const g = h.gauge;
  setText(c.spd, gaugeText(g, 'speedKmh'));
  setText(c.mph, gaugeText(g, 'speedMph'));
  const fill = (list, v, key) => {
    const n = Math.round(v * list.length);
    if (c.lit[key] === n) return; c.lit[key] = n;
    list.forEach((s, i) => s.classList.toggle('on', i < n));
  };
  fill(c.slatL, g.brake, 'br');
  fill(c.slatR, g.throttle, 'th');
  const lvl = (v) => `${Math.round((1 - Math.max(0, Math.min(1, v ?? 0))) * 100)}%`;
  c.capL.style.setProperty('--e', lvl(g.recharge ?? (g.brake > 0.05 ? 1 : 0)));
  c.capR.style.setProperty('--e', lvl(g.deploy ?? g.ers));
  c.battEmpty.style.transform = `scaleX(${1 - Math.max(0, Math.min(1, g.ers ?? 0))})`;
  c.rpm.style.setProperty('--a', `${(19 + 19.7 * Math.max(0, Math.min(1, (g.rpm ?? 0) / 15000))).toFixed(2)}deg`);
  c.boost.classList.toggle('on', g.throttle > 0.9 && g.overtake !== 'active' && (g.ers ?? 0) > 0.05);
  setClass(c.ot, `hk-ot ${g.overtake ?? 'none'}`);
  if (c.gear !== g.gear) { c.gear = g.gear; c.gears.forEach((n, i) => n.classList.toggle('sel', !g.missing?.includes('gear') && i === Math.max(0, g.gear))); }
  const fillPair = (row, d) => {
    row.r.style.visibility = d ? '' : 'hidden'; if (!d) return;
    probeTeamLogo(d.teamKey);
    const key = `${d.position}|${d.code}|${d.teamKey}|${teamLogoOk.get(d.teamKey)}`; if (row.key === key) return; row.key = key;
    setText(row.p, String(d.position)); setText(row.cd, d.code);
    row.lg.textContent = '';
    if (teamLogoOk.get(d.teamKey)) { const im = el('img'); im.src = teamLogoUrl(d.teamKey); row.lg.append(im); }
    else { const ch = el('i'); ch.style.background = d.teamColor; row.lg.append(ch); }
  };
  if (h.pair) fillPairs(c, h.pair, fillPair);
}
// 헤일로 1 왼쪽 두 줄 (사용자 2026-12-12): 위 = 앞차와 간격(-), 아래 = 뒷차와 간격(+).
// 1위면 위 줄이 나, 꼴찌면 아래 줄이 나. 색: 앞차 간격은 줄면 초록·벌어지면 노랑, 뒷차 간격은 반대 (줄면 노랑)
function fillPairs(c, pr, fillPair) {
  const top = pr.ahead ?? pr.me, bottom = pr.ahead ? (pr.behind ?? pr.me) : (pr.behind ?? null);
  fillPair(c.ahead, top); fillPair(c.me, bottom);
  const tr = (n, t, rev) => { const good = t === (rev ? 'growing' : 'closing'); n.classList.toggle('tr-closing', !!t && good); n.classList.toggle('tr-growing', !!t && !good); };
  setText(c.gapEl, pr.ahead ? (pr.gap ?? '') : ''); tr(c.gapEl, pr.ahead ? pr.gapTrend : null, false);
  if (c.gap2El) { const show = !!pr.behind; setText(c.gap2El, show ? (pr.behindGap ?? '') : ''); tr(c.gap2El, show ? pr.behindTrend : null, true); }
}
function renderHalo(h) {
  const layer = $('halo');
  haloLast = h;
  if (haloCur && (!h || h.id !== haloCur.id || (!!haloCur.kit !== !!haloKit))) { haloCur.el.remove(); haloCur = null; }
  if (!h) return;
  if (haloKit === undefined) return;
  if (haloKit) {
    if (!haloCur) { haloCur = buildHaloKit(h, haloKit); layer.append(haloCur.el); }
    updateHaloKit(h, haloCur);
    return;
  }
  if (!haloCur) {
    const root = el('div', 'halo');
    root.style.setProperty('--accent', h.gauge.teamColor);
    // 사용자 참고 디자인(헤일로 곡면 띠): 원 중심 기준 좌표. 뒤에 흐린 남색 띠, 위에 꺾인 흰 가이드 선
    root.innerHTML = '<svg class="h-band" viewBox="-700 -260 1400 560" width="1400" height="560"><defs><filter id="hbBlur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="14"/></filter></defs>'
      + '<path d="M-560 200 C -420 70, -200 -10, 0 -12 C 200 -10, 420 70, 580 215" filter="url(#hbBlur)"/>'
      + '<path class="edge" d="M-470 250 C -340 150, -180 105, -60 98 M60 98 C 180 105, 340 150, 470 250"/></svg>'
      + '<svg class="h-guide" viewBox="-360 -150 720 140" width="720" height="140"><path pathLength="1" d="M-351 -22 L -144 -109 C -80 -140, 80 -140, 144 -109 L 351 -22"/></svg>';
    const boot = el('div', 'h-boot');
    const disc = el('div', 'h-disc'); disc.append(el('i'), el('i'));
    const core = el('div', 'h-core');
    const spd = el('div', 'spd'); const mph = el('div', 'mph');
    const boost = el('div', 'pill boost', 'BOOST'); const ot = el('div', 'pill ot', 'OVERTAKE');
    const bat = el('div', 'bat'); const batFill = el('i'); bat.append(batFill, el('b', null, '⚡'));
    core.append(el('div', 'u', 'KM/H'), spd, boost, ot, mph, el('div', 'u2', 'MPH'), bat);
    const left = el('div', 'h-side left');
    const rec = el('div', 'cap rec', 'RECHARGE');
    const br = slats('brake');
    left.append(el('div', 'lbl', 'BRAKE'), br.box, rec);
    const right = el('div', 'h-side right');
    const dep = el('div', 'cap dep', 'DEPLOY');
    const th = slats('throttle');
    right.append(dep, th.box, el('div', 'lbl', 'THROTTLE'));
    const aero = el('div', 'h-aero'); aero.append(el('span', null, 'ACTIVE'), el('br'), el('span', null, 'AERO'), el('span', 'ic', '//'));
    // 이름판 (FP3 실측): 헤일로 곡면 따라 기운 판, 팀 색 테두리, '순위 성' + 위에 한 칸 앞 순위 이름 흐리게
    // 왼쪽 두 줄 (사용자 참고 디자인): 앞차 / 내 차 '순위 로고 약자', 위에 앞차와 간격(노랑)
    const plate = el('div', 'h-pair');
    const pairRow = (cls) => { const r = el('div', `r ${cls}`); const p = el('b', 'p'); const lg = el('span', 'lg'); const cd = el('span', 'cd'); r.append(p, lg, cd); return { r, p, lg, cd, key: '' }; };
    const ahead = pairRow('ahead'), me = pairRow('me');
    const gapEl = el('div', 'h-gap');
    plate.append(ahead.r, me.r);
    // TURN 칸: 화살표 + TURN + 코너 번호 (공통 서킷 코너, 모르면 비움)
    const turn = el('div', 'h-turn'); turn.append(el('i', 'arw'), el('span', null, 'TURN'), el('b', 'n'));
    // GEARS 호: N 1–8, 아래 RPM ×1000 막대 (0–15)
    const gears = el('div', 'h-gears');
    const gList = [];
    const gx = (i) => 300 + i * 28, gy = (i) => { const dx = i * 28; return 60 + 0.45 * dx + 0.0006 * dx * dx; };
    ['N', 1, 2, 3, 4, 5, 6, 7, 8].forEach((g, i) => {
      const n = el('span', 'g', String(g)); n.style.left = `${gx(i)}px`; n.style.top = `${gy(i)}px`; gears.append(n); gList.push(n);
    });
    const rpmPath = Array.from({ length: 11 }, (_, k) => { const i = -0.6 + k * 0.92; return `${k ? 'L' : 'M'}${gx(i) - 6} ${gy(i) + 30}`; }).join(' ');
    gears.insertAdjacentHTML('beforeend', `<svg class="rpm" width="700" height="300" viewBox="0 0 700 300"><path class="bg" pathLength="1" d="${rpmPath}"/><path class="fg" pathLength="1" d="${rpmPath}"/></svg>`);
    gears.append(el('span', 'cap0', '0'), el('span', 'cap15', '15'), el('span', 'lblG', 'GEARS'), el('span', 'lblR', 'RPM X1000'));
    // 가운데 원과 양옆 게이지는 헤일로 원근 때문에 세로로 약 0.8 눌려 보인다 (실측 원 200×160)
    const mid = el('div', 'h-mid'); mid.append(boot, disc, left, right, core);
    // 헤일로 오른쪽 곡면의 aramco 탭 (FP3 1392s 실측: 중심 (+491,+75), 길이 175, 28° 기울기)
    const spons = el('div', 'h-spons'); const si = el('img'); si.src = speedSponsor.src; spons.append(si);
    const panL = el('div', 'h-pan l'), panR = el('div', 'h-pan r');
    root.append(panL, panR, aero, turn, gapEl, plate, spons, gears, mid);
    layer.append(root);
    haloCur = { id: h.id, el: root, spd, mph, boost, ot, batFill, rec, dep, br: br.list, th: th.list, aero, lit: { br: -1, th: -1 },
      ahead, me, gapEl, gList, rpm: gears.querySelector('.rpm .fg'), gear: null, turn, turnN: turn.querySelector('.n'), turnKey: '' };
  }
  const g = h.gauge; const c = haloCur;
  updateHaloTurn(c, h.turn ?? null); // 예전 CSS 헤일로도 같은 서킷 코너
  setText(c.spd, gaugeText(g, 'speedKmh'));
  setText(c.mph, gaugeText(g, 'speedMph'));
  const fill = (list, v, key) => {
    const n = Math.round(v * list.length);
    if (c.lit[key] === n) return; c.lit[key] = n;
    list.forEach((s, i) => s.classList.toggle('on', i < n));
  };
  fill(c.br, g.brake, 'br');
  fill(c.th, g.throttle, 'th');
  c.batFill.style.transform = `scaleX(${g.ers ?? 0})`;
  c.rec.classList.toggle('on', g.brake > 0.05);
  c.dep.classList.toggle('on', g.throttle > 0.9 && (g.ers ?? 0) > 0.05);
  c.boost.classList.toggle('on', g.throttle > 0.9 && g.overtake !== 'active' && (g.ers ?? 0) > 0.05);
  setClass(c.ot, `pill ot ${g.overtake ?? 'none'}`);
  setClass(c.aero, `h-aero ${g.aero ?? 'none'}`);
  const fillPair = (row, d) => {
    row.r.style.visibility = d ? '' : 'hidden'; if (!d) return;
    probeTeamLogo(d.teamKey);
    const key = `${d.position}|${d.code}|${d.teamKey}|${teamLogoOk.get(d.teamKey)}`; if (row.key === key) return; row.key = key;
    setText(row.p, String(d.position)); setText(row.cd, d.code);
    row.lg.textContent = '';
    if (teamLogoOk.get(d.teamKey)) { const im = el('img'); im.src = teamLogoUrl(d.teamKey); row.lg.append(im); }
    else { const ch = el('i'); ch.style.background = d.teamColor; row.lg.append(ch); }
  };
  if (h.pair) fillPairs(c, h.pair, fillPair);
  if (c.gear !== g.gear) { c.gear = g.gear; c.gList.forEach((n, i) => n.classList.toggle('on', !g.missing?.includes('gear') && i === Math.max(0, g.gear))); }
  c.rpm.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, (g.rpm ?? 0) / 15000)));
}


// ───────── 상단 배너: NEW RACE LEADER (4-2) / FIA 페널티 (4-5) ─────────
const driverPhotoOk = STUDIO?.shared('driverPhoto') ?? new Map();
function driverPhoto(name, onOk) {
  if (driverPhotoOk.get(name) === true) return onOk();
  if (driverPhotoOk.has(name)) return;
  driverPhotoOk.set(name, false);
  const img = new Image();
  img.onload = () => { driverPhotoOk.set(name, true); onOk(); };
  img.src = driverPhotoUrl(name);
}
// 흉상 크롭: 투명 배경 사진에서 사람 영역(알파 경계)을 찾아 머리 위~어깨까지만 틀에 채운다.
// 비율은 ?bust=0.9 (틀 높이 = 사람 폭 × 값, 작을수록 더 확대)로 조정할 수 있다.
const BUST_RATIO = Number(params.get('bust')) || OPTS.photoBust || 0.9;
const bustBox = STUDIO?.shared('bust') ?? new Map();
function alphaBox(img) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const k = Math.min(1, 400 / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, cw, ch);
  const d = g.getImageData(0, 0, cw, ch).data;
  let top = -1, l = cw, r = -1;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    if (d[(y * cw + x) * 4 + 3] > 40) { if (top < 0) top = y; if (x < l) l = x; if (x > r) r = x; }
  }
  if (top < 0) return { top: 0, left: 0, right: w };
  // 머리 중심: 맨 위에서 사람 폭의 15% 아래 행의 가운데
  const probe = Math.min(ch - 1, top + Math.round((r - l) * 0.15));
  let pl = cw, pr = -1;
  for (let x = 0; x < cw; x++) if (d[(probe * cw + x) * 4 + 3] > 40) { if (x < pl) pl = x; if (x > pr) pr = x; }
  const cx = pr >= 0 ? (pl + pr) / 2 : (l + r) / 2;
  return { top: top / k, left: l / k, right: r / k, cx: cx / k };
}
function bustCrop(frame, src, ratio = BUST_RATIO) {
  const im = new Image();
  im.onload = () => {
    let b = bustBox.get(src);
    if (!b) { try { b = alphaBox(im); } catch { b = { top: 0, left: 0, right: im.naturalWidth }; } bustBox.set(src, b); }
    const fw = frame.clientWidth || 92, fh = frame.clientHeight || 69;
    const personW = Math.max(1, b.right - b.left);
    const cropH = personW * ratio;              // 사진에서 보여줄 높이 (머리 위 ~ 어깨)
    const s = fh / cropH;
    const cx = b.cx ?? (b.left + b.right) / 2;
    const img = el('img'); img.src = src;
    img.style.width = `${im.naturalWidth * s}px`;
    img.style.left = `${fw / 2 - cx * s}px`;
    img.style.top = `${-b.top * s + 3}px`;
    frame.append(img);
  };
  im.src = src;
}
let tbCur = null;
function renderTopBanner(b) {
  const layer = $('topBanner');
  if (tbCur && (!b || b.id !== tbCur.id)) { const old = tbCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 200); tbCur = null; }
  if (!b) return;
  if (!tbCur) {
    const root = el('div', `tb tb-${b.kind}`);
    root.style.setProperty('--accent', b.kind === 'penalty' ? '#e10600' : b.kind === 'fastestLap' ? '#a030d0' : b.kind === 'raceControl' ? '#24375f' : b.kind === 'alert' ? '#f2d200' : b.teamColor);
    if (b.kind === 'fastestLap') {
      const who = el('div', 'fl-who');
      const ln = el('b', null, b.lastName); ln.style.color = b.teamColor;
      who.append(el('span', null, b.firstName), ln);
      whenLogo(b.teamKey, () => { const im = el('img'); im.src = teamLogoUrl(b.teamKey); who.append(im); });
      root.append(el('div', 'fl-tag', 'FASTEST LAP'), who, el('div', 'fl-time', b.time), el('i', 'fl-sweep'), el('i', 'tb-led'));
    } else if (b.kind === 'leader') {
      const box = el('div', 'tb-box');
      const nm = el('span', 'nm', b.name); nm.style.color = b.teamColor;
      box.append(nm, el('span', 'tx', 'NEW RACE LEADER'), el('i', 'tb-led'));
      const shot = el('div', 'tb-shot');
      shot.style.setProperty('--accent', b.teamColor);
      shot.append(el('span', 'num', String(b.raceNumber)));
      const photo = b.photoName ?? b.name;
      driverPhoto(photo, () => { shot.textContent = ''; const crop = el('div', 'crop'); shot.append(el('b', 'ghost', String(b.raceNumber)), crop); bustCrop(crop, driverPhotoUrl(photo), BUST_RATIO * 0.68); shot.classList.add('photo'); }); // 실측: 얼굴이 크게(머리~옷깃)
      root.append(box, shot);
    } else if (b.kind === 'raceControl') {
      // 레이스 컨트롤 (Las Vegas): 남색 띠 + FIA 로고, 'RACE CONTROL: 제목' 굵게 / 둘째 줄 보통, 필요하면 오른쪽 탭
      const fia = el('div', 'tb-fia');
      const fl = $('fiaLogo');
      if (fl && fl.src) { const im = el('img'); im.src = fl.src; fia.append(im); } else fia.append(el('span', null, 'FIA'));
      const long = el('div', 'tb-long');
      const l1 = el('div', 'l1'); l1.append(el('b', null, `${b.label}: `), b.detail ? el('b', null, b.title) : el('span', null, b.title));
      long.append(l1);
      if (b.detail) long.append(el('div', 'l2', b.detail));
      root.append(fia, long);
      if (b.tab) root.append(el('div', `tb-bang ${b.tab}`, '!'));
      root.append(el('i', 'tb-led'));
      root.classList.toggle('one-line', !b.detail);
    } else if (b.kind === 'alert') {
      // 드라이버 경고 태그 (OFF TRACK / STOPPED): 노랑·검정 사선 위 경고 삼각형 + 노랑 글자, 이름 칸
      const haz = el('div', 'al-haz');
      haz.append(el('i', 'al-tri', '!'), el('b', null, b.alert));
      const who = el('div', 'al-who');
      const ln = el('b', null, b.lastName); ln.style.color = b.teamColor;
      who.append(el('span', null, b.firstName), ln);
      whenLogo(b.teamKey, () => { const im = el('img'); im.src = teamLogoUrl(b.teamKey); who.append(im); });
      root.append(haz, who);
    } else {
      const fia = el('div', 'tb-fia');
      const fl = $('fiaLogo');
      if (fl && fl.src) { const im = el('img'); im.src = fl.src; fia.append(im); } else fia.append(el('span', null, 'FIA'));
      const red = el('div', 'tb-red');
      const words = b.penalty.split(' ');
      const cut = Math.ceil(words.length / 2);
      red.append(el('div', null, words.slice(0, cut).join(' ')), el('div', null, words.slice(cut).join(' ')));
      const who = el('div', 'tb-who');
      const ln = el('b', null, b.lastName); ln.style.color = b.teamColor;
      who.append(el('span', null, b.firstName), ln);
      whenLogo(b.teamKey, () => { const im = el('img'); im.src = teamLogoUrl(b.teamKey); who.append(im); });
      const long = el('div', 'tb-long');
      long.append(el('div', 'l1', b.line1), el('div', 'l2', b.line2));
      const bang = el('div', 'tb-bang', '!');
      root.append(fia, red, who, long, bang, el('i', 'tb-led'));
    }
    layer.append(root);
    tbCur = { id: b.id, el: root };
  }
  if (b.kind === 'penalty') tbCur.el.classList.toggle('expanded', b.expanded);
}

// ───────── N LAPS TO GO (10_laps_to_go): 빨간 평면 플립 → 양끝 LED 블록이 모임 → 글자 가운데부터, 유지 중 빨강 스윕 반복 ─────────
let ltgCur = null;
function renderLapsToGo(v) {
  const layer = $('lapsToGo');
  if (ltgCur && (!v || v.id !== ltgCur.id)) { const old = ltgCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 200); ltgCur = null; }
  if (!v) return;
  if (!ltgCur) {
    const root = el('div', 'ltg');
    const txt = el('div', 'tx');
    if (v.laps !== null) { txt.append(el('b', null, String(v.laps)), el('span', null, v.text.replace(/^\d+\s*/, ''))); }
    else txt.append(el('span', null, v.text));
    root.append(el('i', 'red'), el('i', 'px l'), el('i', 'px r'), txt);
    layer.append(root);
    ltgCur = { id: v.id, el: root };
  }
}

// ───────── 두 드라이버 배틀 카드 (12_battle_cards) ─────────
let bcCur = null;
function bcCard(d, side) {
  const root = el('div', `bc ${side}`);
  root.style.setProperty('--accent', d.teamColor);
  const tag = el('div', 'bc-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
  const body = el('div', 'bc-body');
  const pos = el('div', 'bc-pos');
  const who = el('div', 'bc-who');
  const last = el('div', 'l', d.lastName); last.style.color = d.teamColor;
  const tm = el('div', 'tm'); tm.append(el('span', null, d.teamName));
  whenLogo(d.teamKey, () => { const im = el('img'); im.src = teamLogoUrl(d.teamKey); tm.append(im); });
  who.append(el('div', 'f', d.firstName), last, tm);
  const num = el('div', 'bc-num', String(d.raceNumber)); num.dataset.n = String(d.raceNumber);
  body.append(pos, who, num, el('i', 'bc-led'));
  root.append(tag, body);
  return { root, pos };
}
// 속도 비교 한 장 카드 (12_battle_cards speed_enter, Las Vegas 1043초): [순위][이름] MPH KM/H | KM/H MPH [이름][순위], 위 오른쪽 aramco 탭
function bsWho(d, side) {
  const who = el('div', `bs-who ${side}`);
  const last = el('div', 'l', d.lastName); last.style.color = d.teamColor;
  const tm = el('div', 'tm');
  const logo = teamLogoOk.get(d.teamKey) ? (() => { const im = el('img'); im.src = teamLogoUrl(d.teamKey); return im; })() : null;
  if (side === 'b' && logo) tm.append(logo);
  tm.append(el('span', null, d.teamName));
  if (side === 'a' && logo) tm.append(logo);
  who.append(el('div', 'f', d.firstName), last, tm);
  return who;
}
function bsCard(c) {
  const root = el('div', 'bs');
  root.style.setProperty('--accent', '#8a8a96');
  const tag = el('div', 'bs-tag'); const ti = el('img'); ti.src = '/assets/brand/speed-sponsor.png'; tag.append(ti);
  const body = el('div', 'bs-body');
  const pos = [el('div', 'bs-pos'), el('div', 'bs-pos')];
  const sp = el('div', 'bs-speeds');
  const kmh = [], mph = [];
  ['a', 'b'].forEach((side) => {
    const m = el('div', `bs-v sm ${side}`); const mv = el('b'); m.append(mv, el('span', null, 'MPH'));
    const k = el('div', `bs-v lg ${side}`); const kv = el('b'); k.append(kv, el('span', null, 'KM/H'));
    sp.append(m, k); kmh.push(kv); mph.push(mv);
  });
  body.append(pos[0], bsWho(c.cars[0], 'a'), sp, bsWho(c.cars[1], 'b'), pos[1], el('i', 'bc-led'));
  root.append(tag, body);
  return { root, pos, kmh, mph };
}
function renderBattleCard(c) {
  const layer = $('battleCard');
  if (bcCur && (!c || c.id !== bcCur.id)) {
    const old = bcCur.cards; for (const k of old) k.root.classList.add('leaving');
    setTimeout(() => old.forEach((k) => k.root.remove()), 350);
    bcCur = null;
  }
  if (!c) return;
  if (!bcCur) {
    const cards = c.speeds ? [bsCard(c)] : [bcCard(c.cars[0], 'a'), bcCard(c.cars[1], 'b')];
    cards.forEach((k) => layer.append(k.root));
    bcCur = { id: c.id, cards };
  }
  if (c.speeds) {
    const k = bcCur.cards[0];
    c.cars.forEach((d, i) => { setText(k.pos[i], String(d.position)); setClass(k.pos[i], `bs-pos${d.position === 1 ? ' p1' : ''}`); });
    c.speeds.forEach((v, i) => {
      setText(k.kmh[i], v == null ? '–' : String(Math.round(v)));
      setText(k.mph[i], v == null ? '–' : String(Math.round(v * 0.621371)));
    });
    return;
  }
  c.cars.forEach((d, i) => {
    const p = bcCur.cards[i].pos;
    setText(p, String(d.position));
    setClass(p, `bc-pos${d.position === 1 ? ' p1' : ''}`);
  });
}

// ───────── 배터리 배틀 카드 (중국 GP 2026, 1080p60 실측) ─────────
// 자리: x 621–1298, y 903–1033 (헤더 42px #1e1c28, 본문 88px #24222e). 가운데 BATTERY + 두 차 %, 양옆 배터리 아이콘, 바깥 BOOST/OVERTAKE.
// 등장 24f: F1 빨강 하프톤 사선 띠가 가운데 왼쪽에서 생겨 양옆으로 넓어지며 내용을 드러냄(0–14f) → 직사각형으로 펴짐(14–20f)
// → 빨강이 식어 숯색(18–24f). 퇴장: 통째로 페이드 약 14f.
let duelCur = null;
const BOLT_SVG = '<svg viewBox="0 0 10 18" width="10" height="18"><path d="M6.5 0 0 10h4l-1.5 8L10 7H5.8z" fill="currentColor"/></svg>';
function boltEl(cls) { const b = el('i', cls); b.innerHTML = BOLT_SVG; return b; }
function duelSide(d, side) {
  const head = el('div', `du-h ${side}`);
  const pos = el('b', 'pos', String(d.position));
  const name = el('span', 'nm', d.lastName);
  const logo = el('span', 'lg');
  logo.style.background = d.teamColor;
  whenLogo(d.teamKey, () => { logo.style.background = ''; const im = el('img'); im.src = teamLogoUrl(d.teamKey); logo.append(im); });
  if (side === 'a') head.append(pos, logo, name); else head.append(name, logo, pos);
  const pills = el('div', `du-pills ${side}`);
  const boost = el('i', 'pill', 'BOOST'); const ot = el('i', 'pill', 'OVERTAKE');
  pills.append(boost, ot);
  const bat = el('div', `du-bat ${side}`); const fill = el('i', 'f'); bat.append(fill, boltEl('du-bolt'));
  return { head, pills, bat, fill, pos, boost, ot };
}
// ───────── BATTERY POWER 바 (사용자 참고 디자인, 2026-12-10) ─────────
// 참고 이미지 1920×169 바를 ×0.524로 줄임 (TAG 탭 203×44 = 라스베이거스 배틀 카드 TAG 205×41과 같은 비율).
// 왼쪽: 순위·이름·성(팀 색)·팀 줄, 가운데: 배터리 아이콘 두 개 사이 BATTERY POWER와 두 %, 오른쪽은 거울 배치
let bbCur = null;
function bbBattery() {
  const b = el('div', 'bb-bat'); const empty = el('i', 'e'); b.append(empty, boltEl('bolt')); return { b, empty };
}
function bbSide(d, side) {
  const s = el('div', `bb-side ${side}`);
  const who = el('div', 'bb-who');
  const last = el('div', 'l', d.lastName); last.style.color = d.teamColor;
  const tm = el('div', 'tm');
  const nm = el('span', null, d.teamName);
  // 팀 로고 (참고 디자인: 왼쪽은 이름 앞, 오른쪽은 뒤). 파일이 없으면 지운다
  const im = el('img'); im.onerror = () => im.remove(); im.src = teamLogoUrl(d.teamKey);
  if (side === 'a') tm.append(im, nm); else tm.append(nm, im);
  who.append(el('div', 'f', d.firstName.toUpperCase()), last, tm);
  const pos = el('b', 'bb-pos', String(d.position));
  if (side === 'a') s.append(pos, who); else s.append(who, pos);
  return { s, pos };
}
function renderBatteryBar(c) {
  const layer = $('batteryBar');
  if (bbCur && (!c || c.id !== bbCur.id)) { const old = bbCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 260); bbCur = null; }
  if (!c) return;
  if (!bbCur) {
    const root = el('div', 'bb');
    const tag = el('div', 'bb-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
    const a = bbSide(c.cars[0], 'a'), b = bbSide(c.cars[1], 'b');
    const ba = bbBattery(), bb = bbBattery();
    const mid = el('div', 'bb-mid'); const va = el('span', 'v'), vb = el('span', 'v');
    const nums = el('div', 'nums'); nums.append(va, boltEl('bolt'), vb);
    mid.append(el('div', 'lbl', 'BATTERY POWER'), nums);
    const centre = el('div', 'bb-centre'); centre.append(ba.b, mid, bb.b);
    const body = el('div', 'bb-body'); body.append(a.s, centre, b.s, el('i', 'bb-led'));
    root.append(tag, body);
    layer.append(root);
    bbCur = { id: c.id, el: root, pos: [a.pos, b.pos], vals: [va, vb], empty: [ba.empty, bb.empty] };
  }
  c.cars.forEach((d, i) => {
    setText(bbCur.pos[i], String(d.position));
    const pct = d.battery;
    bbCur.vals[i].innerHTML = pct == null ? '–' : `${pct}<small>%</small>`; bbCur.vals[i].classList.toggle('w3', pct != null && pct >= 100);
    bbCur.empty[i].style.height = `${pct == null ? 100 : 100 - Math.max(0, Math.min(100, pct))}%`;
  });
}

function renderBatteryDuel(c) {
  const layer = $('batteryDuel');
  if (duelCur && (!c || c.id !== duelCur.id)) {
    const old = duelCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 260); duelCur = null;
  }
  if (!c) return;
  if (!duelCur) {
    const root = el('div', 'duel');
    const a = duelSide(c.cars[0], 'a'), b = duelSide(c.cars[1], 'b');
    const head = el('div', 'du-head'); head.append(a.head, b.head);
    const mid = el('div', 'du-mid');
    const va = el('span', 'v'), vb = el('span', 'v');
    const nums = el('div', 'du-nums'); nums.append(va, boltEl('bolt'), vb);
    mid.append(el('div', 'lbl', 'BATTERY'), nums);
    const body = el('div', 'du-body'); body.append(a.pills, a.bat, mid, b.bat, b.pills);
    root.append(head, body, el('i', 'du-led'));
    layer.append(root);
    duelCur = { id: c.id, el: root, sides: [a, b], vals: [va, vb] };
  }
  c.cars.forEach((d, i) => {
    const s = duelCur.sides[i];
    setText(s.pos, String(d.position));
    const pct = d.battery;
    duelCur.vals[i].innerHTML = pct == null ? '–' : `${pct}<small>%</small>`; duelCur.vals[i].classList.toggle('w3', pct != null && pct >= 100);
    s.fill.style.transform = `scaleY(${pct == null ? 0 : Math.max(0, Math.min(1, pct / 100))})`;
    s.boost.classList.toggle('on', !!d.boost);
    setClass(s.ot, `pill ${d.overtake === 'active' ? 'active' : d.overtake === 'available' ? 'avail' : ''}`);
  });
}

// ───────── 배틀 예고 (VymaxCore Battle Forecast) ─────────
// 1202×264 원본 배치를 그대로 쓰고 .bf-layer에서 줄인다. 등장·퇴장은 가운데에서 폭이 열리고 닫히는 0.5초 선형 + 투명도 0.5초
let bfCur = null;
const ordSuffix = (n) => { const t = n % 100; return t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] ?? 'th'; };
function bfSide(d, side) {
  const pos = el('div', `bf-pos ${side}`);
  const n = el('b'), suf = el('sup'); pos.append(n, suf);
  const name = el('div', `bf-name ${side}`);
  const ln = el('div', 'ln', d.lastName); ln.style.color = d.teamColor;
  name.append(el('div', 'fn', d.firstName), ln);
  return { pos, name, n, suf };
}
function renderBattleForecast(f) {
  const layer = $('battleForecast');
  if (bfCur && (!f || f.id !== bfCur.id)) {
    const old = bfCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 520); bfCur = null;
  }
  if (!f) return;
  if (!bfCur) {
    const root = el('div', 'bf');
    const bg = el('div', 'bf-bg');
    const stripes = el('div', 'bf-stripes');
    for (let i = 0; i < 12; i++) { const g = el('i'); g.style.left = `${-322 + i * 148}px`; g.style.setProperty('--k', String(i % 2)); stripes.append(g); }
    bg.append(stripes);
    const title = el('div', 'bf-title');
    const tn = el('span');
    title.append('BATTLE FOR ', tn);
    const mid = el('div', 'bf-mid');
    const laps = el('div', 'bf-laps'); const ln = el('b'); const lw = el('span');
    laps.append(ln, lw);
    const gap = el('div', 'bf-gap');
    mid.append(el('div', 'bf-in', 'BATTLE IN'), laps, gap);
    const a = bfSide(f.cars[0], 'a'), b = bfSide(f.cars[1], 'b');
    // V 단계 (멕시코 3540s): 앞차 팀 색이 왼쪽에서 사선까지, 뒤차 팀 색이 사선에서 오른쪽으로 옅어짐, 가운데 큰 V, 머리 줄 오른쪽 흰 'powered by aws' 탭
    root.style.setProperty('--ca', f.cars[0].teamColor); root.style.setProperty('--cb', f.cars[1].teamColor);
    const vs = el('div', 'bf-vs'); vs.append(el('i', 'ha'), el('i', 'hb'), el('b', 'v', 'V'));
    const aws = el('div', 'bf-aws'); aws.append(el('span', null, 'powered by'));
    const ai = el('img'); ai.src = '/assets/brand/sponsors/aws.png'; ai.onerror = () => { ai.replaceWith(el('b', null, 'aws')); }; aws.append(ai);
    root.append(bg, vs, title, el('i', 'bf-bar'), aws, mid, a.pos, a.name, b.pos, b.name);
    layer.append(root);
    bfCur = { id: f.id, el: root, tn, ln, lw, gap, sides: [a, b] };
  }
  bfCur.el.classList.toggle('intro', !!f.intro);
  setText(bfCur.tn, `${f.position}${ordSuffix(f.position)}`);
  setText(bfCur.ln, String(f.laps));
  setText(bfCur.lw, f.laps === 1 ? 'LAP' : 'LAPS');
  setText(bfCur.gap, f.gap);
  f.cars.forEach((d, i) => { const s = bfCur.sides[i]; setText(s.n, String(d.position)); setText(s.suf, ordSuffix(d.position).toUpperCase()); });
}

// ───────── 스피드 트랩 (VymaxCore Speed Trap) ─────────
let stCur = null;
function renderSpeedTrap(t) {
  const layer = $('speedTrap');
  if (stCur && (!t || t.id !== stCur.id)) { const old = stCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 520); stCur = null; }
  if (!t) return;
  if (!stCur) {
    const root = el('div', 'st');
    const head = el('div', 'st-head');
    head.append(el('span', 'tt', 'SPEED TRAP'), el('span', 'u', 'KM/H'), el('span', 'u', 'MPH'));
    const body = el('div', 'st-body');
    root.append(el('div', 'st-stripes'), head, body, el('i', 'st-sep'));
    layer.append(root);
    stCur = { id: t.id, el: root, body, key: '' };
  }
  const key = t.rows.map((r) => `${r.lastName}:${r.kph}`).join('|');
  if (key === stCur.key) return;
  stCur.key = key;
  stCur.body.replaceChildren(...t.rows.map((r) => {
    const row = el('div', 'st-row');
    const logo = el('span', 'lg');
    logo.classList.add('chip'); logo.style.background = r.teamColor;
    whenLogo(r.teamKey, () => { logo.classList.remove('chip'); logo.style.background = ''; const im = el('img'); im.src = teamLogoUrl(r.teamKey); logo.append(im); });
    row.append(el('span', 'rk', String(r.rank)), logo, el('span', 'nm', r.lastName), el('span', 'v', r.kph), el('span', 'v', r.mph));
    return row;
  }));
}

// ───────── 세션 정보 띠 (VymaxCore Session Info) ─────────
let siCur = null;
function renderSessionInfo(s) {
  const layer = $('sessionInfo');
  if (siCur && (!s || s.id !== siCur.id)) { const old = siCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 520); siCur = null; }
  if (!s) return;
  if (siCur) return;
  const root = el('div', 'si');
  // 국기는 로컬 에셋(/assets/flags/<코드>.png)이 있을 때만. 없으면 국기 칸 없이 글자만
  const bg = el('div', 'si-flagbg'); const flag = el('div', 'si-flag');
  root.classList.add('no-flag');
  const img = new Image();
  img.onload = () => { const u = `url(/assets/flags/${s.flag}.png) center / cover no-repeat`; bg.style.background = u; flag.style.background = u; root.classList.remove('no-flag'); };
  img.src = `/assets/flags/${s.flag}.png`;
  const ev = el('div', 'si-ev');
  const l1 = el('div', 'l1', `${s.series} · ${s.place.split(',')[0].toUpperCase()}`); l1.style.cssText = 'width:max-content;overflow:visible'; squeeze(l1, 800);
  ev.append(l1, el('div', 'l2', s.event), el('div', 'l3', s.year));
  const ses = el('div', 'si-ses');
  ses.append(el('div', 'nm', s.session), el('div', 'pl', s.place));
  root.append(bg, el('i', 'si-fade'), el('div', 'bf-stripes si-stripes'), flag, ev, el('i', 'si-sep'), ses);
  layer.append(root);
  siCur = { id: s.id, el: root };
}

// ───────── 트랙 지도 (VymaxCore Map) ─────────
const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
let tmCur = null;
/** 트랙맵: 그리기는 공용 모듈(/shared/trackmap-draw.js, 서킷 편집기 미리보기와 같은 코드). 여기서는 등장·퇴장만 */
function renderTrackMap(m) {
  const layer = $('trackMap');
  if (tmCur && !m) { const old = tmCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 200); tmCur = null; }
  if (!m || !window.MinionTrackMap) return;
  if (!tmCur) {
    const root = el('div', 'tm');
    if (params.has('mapflip')) root.style.transform = 'scaleX(-1)';
    layer.append(root);
    tmCur = { el: root, map: window.MinionTrackMap.create(root, { fit: true }) };
  }
  tmCur.map.update(m);
}

// ───────── LAST LAP 비교 카드 (2026 아부다비 208초 실측: 1007×131 + TAG Heuer 탭, 칸 가운데 x 882/1042/1202/1369) ─────────
let llCur = null;
function renderLastLap(v) {
  const layer = $('lastLap');
  if (llCur && (!v || v.id !== llCur.id)) { const old = llCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 220); llCur = null; }
  if (!v) return;
  if (llCur) return;
  const root = el('div', 'll');
  const tag = el('div', 'll-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
  const card = el('div', 'll-card');
  const hd = el('div', 'll-row ll-head');
  hd.append(el('span', 'll-title', 'LAST LAP'));
  ['SECTOR 1', 'SECTOR 2', 'SECTOR 3', `LAP ${v.lap}`].forEach((t, i) => hd.append(el('span', `ll-c c${i}`, t)));
  card.append(hd);
  v.rows.forEach((r, ri) => {
    const row = el('div', `ll-row r${ri}`);
    row.append(el('span', 'll-pos', String(r.position)));
    // 로고가 없으면 팀 색 막대 (확인 전이어도 일단 그림을 넣고, 못 읽으면 막대로 바꾼다)
    const chip = el('i', 'll-chip'); chip.style.background = r.teamColor;
    { const im = el('img', 'll-logo'); im.onerror = () => im.replaceWith(chip); im.src = teamLogoUrl(r.teamKey); row.append(im); }
    row.append(el('span', 'll-name', r.lastName));
    r.cells.forEach((c, i) => row.append(el('span', `ll-c c${i} ${c.kind}`, c.text)));
    if (r.tyre) row.append(el('span', `ll-tyre t${r.tyre}`, r.tyre));
    card.append(row);
  });
  root.append(tag, card);
  layer.append(root);
  llCur = { id: v.id, el: root };
}

// ───────── LIVE DRIVERS' CHAMPIONSHIP (2025 아부다비 1164s 실측: x 525–1396, y 860–1034) ─────────
let chCur = null;
function renderChampionship(v) {
  const layer = $('championship');
  if (chCur && (!v || v.id !== chCur.id)) { const old = chCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 180); chCur = null; }
  if (!v) return;
  if (chCur) return;
  const root = el('div', 'ch');
  const hd = el('div', 'ch-head');
  hd.append(el('span', 'ch-title', "LIVE DRIVERS' CHAMPIONSHIP"), el('span', 'ch-pts', 'POINTS'));
  root.append(hd);
  v.rows.forEach((r, i) => {
    const row = el('div', `ch-row${r.focus ? ' focus' : ''}`); row.style.top = `${37 + i * 34}px`;
    const logo = el('span', 'ch-logo');
    if (r.focus && r.teamColor) logo.style.background = r.teamColor;
    if (r.teamKey) { const im = el('img'); im.onerror = () => im.remove(); im.src = teamLogoUrl(r.teamKey); logo.append(im); }
    const name = el('span', 'ch-name', r.lastName); squeeze(name, 250, '0 50%');
    row.append(el('span', 'ch-pos', String(r.position)), logo, name, el('span', 'ch-gain', r.gain), el('span', 'ch-total', r.total));
    root.append(row);
  });
  const ph = el('div', 'ch-photo'); ph.style.setProperty('--team', v.focus.teamColor);
  if (v.focus.number !== null) ph.append(el('span', 'ch-num', String(v.focus.number)));
  { const im = el('img'); im.onerror = () => im.remove(); im.src = driverPhotoUrl(v.focus.photoName); ph.append(im); }
  const side = el('div', 'ch-side');
  // 아부다비 5273s 실측: AS IT STANDS는 +16f부터 4.4f에 한 글자, 노란 문장은 +54f부터 2.5f에 한 글자 (줄바꿈도 한 글자), 새 글자는 3f에 걸쳐 밝아짐
  const type = (into, text, startF, perF, n0 = 0) => { [...text].forEach((ch, i) => { const c = el('i', 'ch-c', ch); c.style.animationDelay = `${((startF + (n0 + i) * perF) * 1000 / 60).toFixed(0)}ms`; into.append(c); }); return n0 + text.length + 1; };
  const say = el('p', 'ch-say'); let n = 0;
  for (const l of v.lines ?? [v.sentence]) { const sp = el('span'); n = type(sp, l, 54, 2.5, n); say.append(sp); }
  const asit = el('span', 'ch-asit'); type(asit, 'AS IT STANDS', 16, 4.4);
  side.append(asit, say);
  root.append(ph, side);
  layer.append(root);
  chCur = { id: v.id, el: root };
}

// ───────── 팀 라디오 (11_team_radio) ─────────
let trCur = null;
function renderTeamRadio(r) {
  const layer = $('teamRadio');
  if (trCur && (!r || r.id !== trCur.id)) {
    const old = trCur; old.el.classList.add('leaving'); clearInterval(old.typer); setTimeout(() => old.el.remove(), 220); trCur = null;
  }
  if (!r) return;
  if (!trCur) {
    const root = el('div', 'tr');
    root.style.setProperty('--accent', r.teamColor);
    const body = el('div', 'tr-body');
    const head = el('div', 'tr-head');
    const name = el('div', 'tr-name', r.lastName); name.style.color = r.teamColor; name.style.whiteSpace = 'nowrap'; squeeze(name, 188, '100% 50%'); // 감사 2026-12-17: HAMILTON 188px (같은 높이로 좁힘)
    const wave = el('div', 'tr-wave');
    for (let i = 0; i < 26; i++) {
      const b = el('i');
      b.style.setProperty('--d', `${120 + Math.round(Math.random() * 260)}ms`);
      b.style.setProperty('--o', `${Math.round(Math.random() * 200)}ms`);
      b.style.setProperty('--h', (0.25 + Math.random() * 0.75).toFixed(2));
      wave.append(b);
    }
    const logo = el('div', 'tr-logo');
    whenLogo(r.teamKey, () => { const im = el('img'); im.src = teamLogoUrl(r.teamKey); logo.append(im); });
    head.append(name, el('div', 'tr-radio', 'RADIO'), el('div', 'tr-num', String(r.raceNumber)), wave, logo);
    const quote = el('div', 'tr-quote'); const p = el('p'); quote.append(p);
    body.append(head, quote, el('i', 'tr-led'));
    root.append(body);
    layer.append(root);
    trCur = { id: r.id, el: root, p, typer: 0, typed: false };
  }
  if (r.expanded && !trCur.typed) {
    // 카드가 늘어나며 인용문이 한 글자씩 (36f ≈ 1.6자/프레임)
    trCur.typed = true;
    trCur.el.classList.add('expanded');
    const text = `"${r.quote}"`;
    let n = 0;
    const cur = trCur;
    cur.typer = setInterval(() => {
      n = Math.min(text.length, n + Math.max(2, Math.ceil(text.length / 36)));
      cur.p.textContent = text.slice(0, n);
      if (n >= text.length) clearInterval(cur.typer);
    }, 1000 / 60);
  }
}

if (!STUDIO) connect();

// 사용자가 준 아이콘·로고를 캔버스로 다시 칠한다: 흰 부분만 남기고(map으로 색 지정) 나머지는 투명
function recolorImage(src, rgb, done) {
  const ready = STUDIO?.shared('brand').get(src);
  if (ready) { done(ready); return; }
  const im = new Image();
  im.onload = () => {
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height); const px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      const lo = Math.min(px[i], px[i + 1], px[i + 2]);
      const a = rgb ? px[i + 3] : Math.round(px[i + 3] * Math.max(0, Math.min(1, (lo - 140) / 100)));
      const [r, gg, b] = rgb ?? [255, 255, 255];
      px[i] = r; px[i + 1] = gg; px[i + 2] = b; px[i + 3] = a;
    }
    g.putImageData(d, 0, 0);
    const url = c.toDataURL();
    STUDIO?.shared('brand').set(src, url);
    done(url);
  };
  im.src = src;
}
// 타워 패스티스트 랩 배지: 사용자 스톱워치 아이콘(흰 부분만)을 실측 보라 칸 위에
recolorImage('/assets/brand/fastest-icon.png', null, (url) => {
  document.body.style.setProperty('--fl-icon', `url(${url})`); document.body.classList.add('has-fl-icon');
});
// 피트 윈도우 아래 'powered by aws' 띠 (AE 템플릿): 로고 전체를 짙은 색으로
let awsUrl = null;
recolorImage('/assets/brand/sponsors/aws.png', [22, 22, 24], (url) => { awsUrl = url; document.body.classList.add('has-aws'); });

// ───────── PIT WINDOW (AE 렌더 pit window.gif) ─────────
let pwCur = null;
function renderPitWindow(w) {
  const layer = $('pitWindow');
  if (pwCur && (!w || w.id !== pwCur.id)) { const old = pwCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 420); pwCur = null; }
  if (!w) return;
  const range = `${w.fromLap}-${w.toLap}`;
  if (!pwCur) {
    const root = el('div', 'pw');
    const head = el('div', 'pw-head', 'PIT WINDOW');
    const lap = el('div', 'pw-lap'); lap.append(el('span', 'l', 'LAP'), el('b', null, range));
    const tyre = el('div', `pw-tyre t-${(w.tyre ?? 'none').toLowerCase()}`, w.tyre ?? '—');
    const foot = el('div', 'pw-foot'); foot.append(el('span', null, 'powered by'));
    if (awsUrl) { const ai = el('img'); ai.src = awsUrl; foot.append(ai); }
    root.append(head, lap, tyre, el('div', 'pw-cur', 'CURRENT TYRE'), foot, el('i', 'pw-led'));
    layer.append(root);
    pwCur = { id: w.id, el: root, lap: lap.querySelector('b'), tyre };
  }
  if (pwCur.lap.textContent !== range) pwCur.lap.textContent = range;
  const t = w.tyre ?? '—';
  if (pwCur.tyre.textContent !== t) { pwCur.tyre.textContent = t; pwCur.tyre.className = `pw-tyre t-${(w.tyre ?? 'none').toLowerCase()}`; }
}

// ───────── PIT STOP TIMER (멕시코 레이스 실측: 오른쪽 아래, 순위·로고·성 / IN PIT·STOP 시간) ─────────
// 최대 4개를 세로로 쌓는다: 새 타이머는 맨 아래, 기존 타이머는 위로 밀려 올라간다 (FLIP로 미끄러지게)
const pstCards = new Map(); // id → { el, label, time, pos }
function pstMake(p) {
  const root = el('div', 'pst');
  root.style.setProperty('--team', p.teamColor);
  const head = el('div', 'pst-head');
  const logo = el('span', 'pst-logo');
  { const chip = el('i', 'chip'); logo.append(chip); whenLogo(p.teamKey, () => { chip.remove(); const im = el('img'); im.src = teamLogoUrl(p.teamKey); logo.append(im); }); }
  const nm = el('span', 'pst-name', p.lastName); head.append(el('b', 'pst-pos', String(p.position)), logo, nm); squeeze(nm, 170);
  const body = el('div', 'pst-body');
  body.append(el('span', 'pst-label', p.label), el('b', 'pst-time', p.time));
  root.append(head, body);
  root.classList.toggle('final', /\.\d{3}$/.test(p.time));
  return { el: root, label: body.querySelector('.pst-label'), time: body.querySelector('.pst-time'), pos: head.querySelector('.pst-pos') };
}
function renderPitStopTimer(list) {
  const layer = $('pitStopTimer');
  const items = list ?? [];
  const ids = new Set(items.map((p) => p.id));
  const before = new Map();
  for (const [id, c] of pstCards) before.set(id, c.el.getBoundingClientRect().top);
  let changed = false;
  for (const [id, c] of pstCards) {
    if (ids.has(id)) continue;
    // 퇴장: 흐름에서 빼서 제자리에서 페이드 (남은 타이머는 아래로 내려와 빈자리를 메운다)
    const old = c.el; const bottom = layer.clientHeight - old.offsetTop - old.offsetHeight;
    old.style.position = 'absolute'; old.style.bottom = `${bottom}px`; old.style.left = '0';
    old.classList.add('leaving'); setTimeout(() => old.remove(), 220);
    pstCards.delete(id); changed = true;
  }
  for (const p of items) {
    let c = pstCards.get(p.id);
    // 순서는 바뀌지 않는다 (새 타이머만 맨 아래에 붙음). 이미 있는 노드를 다시 붙이면 등장 애니메이션이 다시 돈다
    if (!c) { c = pstMake(p); pstCards.set(p.id, c); layer.append(c.el); changed = true; }
    if (c.label.dataset.v !== p.label) {
      c.label.dataset.v = p.label;
      c.label.innerHTML = p.label === 'STOP TIME' ? 'STOP<br>TIME' : 'IN PIT';
      c.el.classList.toggle('stop', p.label === 'STOP TIME');
    }
    if (c.time.textContent !== p.time) { c.time.textContent = p.time; c.el.classList.toggle('final', /\.\d{3}$/.test(p.time)); }
    const pos = String(p.position); if (c.pos.textContent !== pos) c.pos.textContent = pos;
  }
  if (!changed) return;
  for (const [id, c] of pstCards) {
    const was = before.get(id);
    if (was === undefined) continue;
    const dy = was - c.el.getBoundingClientRect().top;
    if (Math.abs(dy) < 0.5) continue;
    c.el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

// ───────── PIT STOPS +12s TIME LOST UNDER SC / VSC (멕시코 7랩 실측, 피트 스톱 타이머 자리) ─────────
let scplCur = null;
function renderScPitLoss(v) {
  const layer = $('scPitLoss');
  if (scplCur && (!v || v.id !== scplCur.id)) { const old = scplCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 220); scplCur = null; }
  if (!v) return;
  if (!scplCur) {
    const root = el('div', 'scpl');
    const val = el('div', 'scpl-v');
    root.append(el('div', 'scpl-h', 'PIT STOPS'), val, el('div', 'scpl-t1', 'TIME LOST'), el('div', 'scpl-t2', 'UNDER'), el('div', 'scpl-sc', 'SC / VSC'));
    layer.append(root);
    scplCur = { id: v.id, el: root, val };
  }
  if (scplCur.val.dataset.v !== v.value) {
    scplCur.val.dataset.v = v.value;
    const m = /^(.*?)(s?)$/.exec(v.value);
    scplCur.val.replaceChildren(document.createTextNode(m[1]), el('small', null, m[2]));
  }
}

// ───────── 드라이버 소개 하단 자막 (멕시코 f_00405) ─────────
let didCur = null;
const DID_TYRE = { SOFT: 'soft', MEDIUM: 'medium', HARD: 'hard', INTER: 'inter', INTERMEDIATE: 'inter', WET: 'wet' };
const ordSplit = (o) => { const m = /^(\d+)(\D*)$/.exec(o) ?? [o, o, '']; return [el('b', null, m[1]), el('sup', null, m[2])]; };
function didInfo(info) {
  const box = el('div', `did-info k-${info.kind}${info.kind === 'gap' && info.tyre ? ' with-tyre' : ''}`);
  if (info.kind === 'leader') box.append(el('b', 'w', 'RACE'), el('b', 'g', 'LEADER'));
  else if (info.kind === 'gap') {
    const v = el('div', 'did-val'); const big = el('div', `big${info.trend ? ` tr-${info.trend}` : ''}`); big.append(info.value, el('small', null, 's'));
    const lab = el('div', 'lab', info.label + ' '); if (info.name) { const n = el('b', null, info.name); if (info.nameColor) n.style.color = info.nameColor; lab.append(n); }
    v.append(big, lab); box.append(v);
    if (info.tyre) { const t = el('div', 'did-tyre'); t.append(el('div', `c t-${DID_TYRE[info.tyre] ?? 'hard'}`, info.tyre), el('div', 'lab', 'TYRE')); box.append(t); }
  } else if (info.kind === 'pole') {
    const v = el('div', 'did-val'); v.append(el('div', 'big', info.time), el('div', 'lab', 'POLE POSITION')); box.append(v);
    if (info.tyre) { const t = el('div', 'did-tyre'); t.append(el('div', `c t-${DID_TYRE[info.tyre] ?? 'hard'}`, info.tyre), el('div', 'lab', 'TYRE')); box.append(t); }
  } else if (info.kind === 'story') {
    box.append(el('div', 'hd', 'RACE STORY'));
    const row = el('div', 'did-st'); const now = el('span', 'st-now'); now.append(...ordSplit(info.now)); row.append(el('span', 'lab', 'STARTED:'), ...ordSplit(info.started), el('span', 'lab gap', 'NOW:'), now); box.append(row);
  } else if (info.kind === 'tyre') {
    const a = el('div', 'did-cell'); a.append(el('div', `c t-${DID_TYRE[info.compound] ?? 'hard'}`, info.compound), el('div', 'lab', 'CURRENT TYRE'));
    box.append(a);
    if (info.ageLaps !== null) { const b = el('div', 'did-cell age'); const n = el('div', 'n'); n.append(el('b', null, String(info.ageLaps)), el('span', null, info.ageLaps === 1 ? ' LAP' : ' LAPS')); b.append(n, el('div', 'lab', 'TYRE AGE')); box.append(b); }
  } else if (info.kind === 'number') { box.append(el('div', 'ghost', String(info.raceNumber)), el('div', 'num', String(info.raceNumber))); }
  return box;
}
// 앞차와 간격 두 드라이버 카드 (gap-battle.mp4 / AE Live Gap, 사용자 2026-12-12). 판 1002×87, 왼쪽 앞차 · 가운데 간격 · 오른쪽 비추는 차
function gbSide(d, side) {
  const s = el('div', `gb-side ${side}`); s.style.setProperty('--team', d.teamColor);
  const team = el('div', 'did-team', d.teamName);
  { const img = el('img'); img.onerror = () => img.remove(); img.src = teamLogoUrl(d.teamKey); if (side === 'b') team.prepend(img); else team.append(img); }
  const last = el('div', 'did-last', d.lastName); const txt = el('div', 'did-txt'); txt.append(el('div', 'did-first', d.firstName.toUpperCase()), last, team);
  last.style.whiteSpace = 'nowrap'; last.style.width = 'max-content'; if (side === 'b') last.style.marginLeft = 'auto'; squeeze(last, 236, side === 'b' ? '100% 50%' : '0 50%');
  const pos = el('div', `did-pos${d.position === 1 ? ' red' : ''}`, String(d.position));
  if (side === 'a') s.append(pos, txt); else s.append(txt, pos);
  return s;
}
function gbVal(info) {
  const big = el('div', `big${info.trend ? ` tr-${info.trend}` : ''}`); big.append(info.value, el('small', null, 's'));
  return big;
}
function gbBuild(v, layer, key) {
  const root = el('div', 'did gb');
  const tag = el('div', 'did-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
  const plate = el('div', 'did-plate'); plate.style.setProperty('--team', v.info.ahead.teamColor);
  const mid = el('div', 'gb-mid'); const val = gbVal(v.info); mid.append(val, el('div', 'lab', 'CURRENT GAP'));
  plate.append(gbSide(v.info.ahead, 'a'), mid, gbSide({ position: v.position, firstName: v.firstName, lastName: v.lastName, teamName: v.teamName, teamKey: v.teamKey, teamColor: v.teamColor }, 'b'));
  root.append(tag, plate); layer.append(root);
  const cur = { id: v.id, el: root, info: mid, key, gb: { mid, val } };
  return cur;
}
// 순위 숫자 갱신: 기존 숫자는 위로 나가고 새 숫자가 아래에서 올라온다 (랩 타이머 순위와 같은 움직임)
function didRoll(box, text) {
  if (box.dataset.v === text) return;
  box.dataset.v = text;
  const old = el('span', 'roll-out'); old.append(...[...box.childNodes]);
  const nu = el('span', 'roll-in'); nu.append(...(box.classList.contains('st-now') ? ordSplit(text) : [text]));
  box.append(old, nu); setTimeout(() => old.remove(), 200);
  nu.addEventListener('animationend', () => { nu.replaceWith(...nu.childNodes); }, { once: true });
}
function didSetPos(box, text) { if (box) { if (!box.dataset.v) box.dataset.v = box.textContent; didRoll(box, text); } }
function renderDriverId(v) {
  const layer = $('driverId');
  if (didCur && (!v || v.id !== didCur.id)) { const old = didCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 220); didCur = null; }
  if (!v) return;
  const key = JSON.stringify(v.info);
  if (didCur) {
    didCur.lastV = v;
    if (didCur.gb && v.info?.kind === 'duel') { if (didCur.key !== key) { const n = gbVal(v.info); didCur.gb.val.replaceWith(n); didCur.gb.val = n; didCur.key = key; } return; }
    didSetPos(didCur.el.querySelector('.did-plate > .did-pos'), String(v.position));
    didCur.el.classList.toggle('p1', v.position === 1);
    if (didCur.key !== '' && didCur.key !== key && v.info) {
      const old = didCur.key ? JSON.parse(didCur.key) : null;
      const nowEl = didCur.info.querySelector('.st-now');
      // 스토리에서 NOW 순위만 바뀌면 랩 타이머 순위처럼 숫자를 위로 넘긴다
      if (nowEl && old?.kind === 'story' && v.info.kind === 'story' && old.started === v.info.started) didRoll(nowEl, v.info.now);
      else { const n = didInfo(v.info); n.style.animation = 'none'; didCur.info.replaceWith(n); didCur.info = n; }
      didCur.key = key;
    }
    return;
  }
  if (v.info?.kind === 'duel') { didCur = gbBuild(v, layer, key); return; }
  const root = el('div', `did${v.position === 1 ? ' p1' : ''}${v.info ? ` has-${v.info.kind}${v.info.kind === 'gap' && v.info.tyre ? '-tyre' : ''}` : ''}`);
  root.style.setProperty('--team', v.teamColor);
  const tag = el('div', 'did-tag'); const ti = el('img'); ti.src = '/assets/brand/timing-sponsor.png'; tag.append(ti);
  if (v.info?.kind === 'pole') { // AE: 판 위 PIRELLI POLE POSITION 줄 (로고는 사용자 에셋 brand/sponsors/pirelli.png)
    const hd = el('div', 'did-polehd'); hd.append(el('span', null, 'PIRELLI POLE POSITION'));
    const pl = el('img'); pl.onerror = () => pl.remove(); pl.src = '/assets/brand/sponsors/pirelli.png'; hd.append(pl);
    root.append(hd);
  }
  const team = el('div', 'did-team', v.teamName);
  { const img = el('img'); img.onerror = () => img.remove(); img.src = teamLogoUrl(v.teamKey); team.append(img); }
  const txt = el('div', 'did-txt');
  txt.append(el('div', 'did-first', v.firstName), el('div', 'did-last', v.lastName), team);
  const plate = el('div', 'did-plate'); plate.append(el('div', 'did-pos', String(v.position)), txt);
  // 레이스 스토리 (Race Story.mp4): 먼저 차 번호 카드로 들어오고 2.8초 뒤 번호가 흐려지며 판이 양옆으로 넓어진 뒤 스토리가 뜬다
  const morph = v.info?.kind === 'story' && v.info.raceNumber;
  const info = morph ? didInfo({ kind: 'number', raceNumber: v.info.raceNumber }) : v.info ? didInfo(v.info) : el('div', 'did-info');
  plate.append(info);
  root.append(tag, plate);
  layer.append(root);
  didCur = { id: v.id, el: root, info, key: morph ? '' : key };
  if (morph) {
    root.classList.replace('has-story', 'has-number'); root.classList.add('morph-pre');
    const cur = didCur;
    setTimeout(() => {
      if (didCur !== cur) return;
      cur.info.classList.add('gone'); const gone = cur.info; setTimeout(() => gone.remove(), 230);
      root.classList.replace('has-number', 'has-story'); root.classList.remove('morph-pre');
      setTimeout(() => { if (didCur !== cur || !cur.lastV?.info) return; const n = didInfo(cur.lastV.info); plate.append(n); cur.info = n; cur.key = JSON.stringify(cur.lastV.info); }, 200);
    }, 2800);
  }
  didCur.lastV = v;
}

// ───────── 코너 표시기 (중계 실측, 모양·움직임은 broadcast.css .cl): 'TURN' + KH 번호, 바탕 없음.
// 들어올 때 가운데에서 양옆으로 벌어지고, 번호는 바로 바뀌고, 나갈 때 가운데로 모이며 사라진다
let clCur = null;
function renderCorner(c) {
  const layer = $('cornerLabel');
  if (clCur && !c) { const old = clCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 200); clCur = null; return; }
  if (!c) return;
  if (!clCur) { const root = el('div', 'cl'); const n = el('b', 'n'); root.append(el('span', 'w', 'TURN'), n); layer.append(root); clCur = { el: root, n, num: null }; }
  if (clCur.num !== c.number) { clCur.num = c.number; clCur.n.textContent = String(c.number); }
}

// ───────── FASTEST SECTORS (AE 렌더 Fastest_Sector.mp4, 50fps 실측) ─────────
let fsCur = null;
function renderFastestSectors(v) {
  const layer = $('fastestSectors');
  if (fsCur && (!v || v.id !== fsCur.id)) { const old = fsCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 340); fsCur = null; }
  if (!v) return;
  if (!fsCur) {
    const root = el('div', 'fs');
    const rows = v.rows.map((r) => {
      const row = el('div', 'fs-row');
      const tag = el('div', 'fs-tag');
      const tm = el('b', 'time', r.time ?? '—'); if ((r.time ?? '').length > 6) tm.style.fontSize = '24px';
      tag.append(el('span', 'big', `SECTOR ${r.sector}`), el('span', 'small', `SECTOR ${r.sector}`), tm);
      const who = el('div', 'fs-who');
      if (r.teamColor) who.style.setProperty('--team', r.teamColor);
      const nmEl = el('span', 'nm', r.lastName ?? ''); nmEl.style.whiteSpace = 'nowrap'; squeeze(nmEl, 250, '100% 50%');
      who.append(nmEl, el('i', 'num', r.raceNumber != null ? String(r.raceNumber) : ''));
      row.append(who, tag, el('i', 'fs-led'));
      root.append(row);
      return { row, time: tag.querySelector('.time'), nm: who.querySelector('.nm'), num: who.querySelector('.num'), who };
    });
    layer.append(root);
    fsCur = { id: v.id, el: root, rows };
  }
  fsCur.el.classList.toggle('expanded', v.expanded);
  v.rows.forEach((r, i) => {
    const d = fsCur.rows[i]; if (!d) return;
    const t = r.time ?? '—'; if (d.time.textContent !== t) { d.time.textContent = t; d.time.style.fontSize = t.length > 6 ? '24px' : ''; }
    const n = r.lastName ?? ''; if (d.nm.textContent !== n) { d.nm.textContent = n; squeeze(d.nm, 250, '100% 50%'); }
    const num = r.raceNumber != null ? String(r.raceNumber) : ''; if (d.num.textContent !== num) d.num.textContent = num;
    if (r.teamColor) d.who.style.setProperty('--team', r.teamColor);
  });
}

// ───────── Manual·Studio 전용: REPLAY 표시, 글자, 그림, 장면 전환, 그래픽 옮기기 ─────────
// 모양은 모두 추정: REPLAY 표시와 전환은 실제 중계를 아직 재지 못했다 (docs/studio/GRAPHICS.md)
let rpCur = null;
function renderReplay(v) {
  if (rpCur && (!v || v.id !== rpCur.id)) { const old = rpCur.el; old.classList.add('leaving'); setTimeout(() => old.remove(), 240); rpCur = null; }
  if (!v) return;
  if (!rpCur) { const root = el('div', 'rp'); const t = el('b'); root.append(el('i', 'rp-mark'), t, el('i', 'rp-led')); $('replay').append(root); rpCur = { id: v.id, el: root, t }; }
  setText(rpCur.t, v.text);
}

// 글자·그림: 여러 개가 함께 뜰 수 있고 저마다 자리가 있다
const freeCur = { texts: new Map(), images: new Map() };
const FREE_OUT_MS = 200;
function renderFree(kind, list, make, update) {
  const cur = freeCur[kind], ids = new Set(list.map((v) => v.id));
  for (const [id, n] of cur) {
    if (ids.has(id)) continue;
    cur.delete(id);
    layer(id, () => { n.box.classList.add('leaving'); setTimeout(() => n.box.remove(), n.anim === 'none' ? 0 : FREE_OUT_MS); });
  }
  for (const v of list) layer(v.id, () => {
    let n = cur.get(v.id);
    if (!n) { const box = el('div', `fr fr-${v.anim}`); box.dataset.layer = v.id; const inner = el('div', 'fr-in'); box.append(inner); n = { box, inner, anim: v.anim, key: '', place: '', ...make(v, inner) }; cur.set(v.id, n); $(kind).append(box); }
    const p = v.spot, a = p.anchor, ax = /l$/.test(a) ? 0 : /r$/.test(a) ? 1 : 0.5, ay = a[0] === 't' ? 0 : a[0] === 'b' ? 1 : 0.5;
    const place = `${p.x}|${p.y}|${p.scale}|${p.opacity}|${a}`;
    if (n.place !== place) { n.place = place; Object.assign(n.box.style, { left: `${p.x}px`, top: `${p.y}px`, translate: `${-ax * 100}% ${-ay * 100}%`, scale: String(p.scale), transformOrigin: `${ax * 100}% ${ay * 100}%`, opacity: String(p.opacity) }); }
    update(v, n);
  });
}
function textMake() { return {}; }
function textUpdate(v, n) {
  const key = `${v.text}|${v.size}|${v.weight}|${v.color}|${v.bg}|${v.align}`;
  if (n.key === key) return;
  n.key = key;
  n.inner.className = `fr-in fr-text${v.bg ? ' boxed' : ''} ${v.weight}`;
  Object.assign(n.inner.style, { fontSize: `${v.size}px`, color: v.color, background: v.bg ?? '', textAlign: v.align });
  n.inner.textContent = v.text;
}
function imageMake(v, inner) { const im = el('img', 'fr-img'); im.alt = ''; inner.append(im); return { im }; }
function imageUpdate(v, n) {
  const key = `${v.url}|${v.width}`;
  if (n.key === key) return;
  n.key = key;
  n.im.style.width = `${v.width}px`;
  n.im.src = v.url;
}

// 리플레이 앞뒤의 장면 전환: 진행률만 받아 그린다 (스스로 흐르는 애니메이션이 없다)
let trnKey = '';
function renderTransition(t) {
  const n = $('transition'), key = t ? `${t.kind}|${t.p.toFixed(4)}` : '';
  if (trnKey === key) return;
  trnKey = key;
  n.hidden = !t;
  if (!t) return;
  n.className = `trn ${t.kind}`;
  n.style.setProperty('--p', String(t.p));
  n.style.setProperty('--o', String(1 - Math.abs(t.p * 2 - 1)));
}

if (STUDIO) STUDIO.attach({ render: (vm) => layer('tower', () => render(vm)) });
