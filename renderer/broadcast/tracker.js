// /tracker/ 전체 화면 (방송 화면의 트래커 모드, /broadcast/?tracker=1).
// 배경 = 사용자 서킷 그림(assets/tracker/<이름>.png, 없으면 우리 트랙 선) + 왼쪽 순위표(방송 그대로) + 화면 px 지도(서버가 맞춤 값으로 옮겨 보냄).
// ?calibrate=1: 지도를 그림의 트랙에 맞추는 모드. 끌기 = 옮기기, 휠 = 크기, Shift+휠 = 회전, 방향키 1px, [ ] 0.2도, F 뒤집기, S 저장.
// 계산은 서버(TrackMapDirector, TRACKER)가 하고, 여기서는 맞추는 동안 미리보기 변환만 CSS로 얹는다.
(() => {
  const P = new URLSearchParams(location.search);
  if (!P.has('tracker')) return;
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  document.body.classList.add('tracker');
  const canvas = $('canvas');
  const bg = mk('div', 'trk-bg');
  const art = mk('img', 'trk-art'); art.alt = '';
  bg.append(art);
  const layer = mk('div', 'trk-map');
  canvas.prepend(bg, layer);
  const calibrating = P.has('calibrate');
  document.body.classList.toggle('trk-calibrate', calibrating);

  let map = null;
  let artName = null;
  let server = null; // 서버가 지금 쓰는 맞춤 값
  let cal = null; // 맞춤 모드에서 고치는 값
  let trackId = null;
  let calibrated = false;
  let saving = false; // 저장 뒤 서버가 새 값을 보내면 고치던 값을 그 값으로

  function loadArt(name) {
    if (name === artName) return;
    artName = name;
    document.body.classList.remove('trk-has-art');
    if (!name) { art.removeAttribute('src'); return; }
    art.onload = () => document.body.classList.add('trk-has-art');
    art.onerror = () => document.body.classList.remove('trk-has-art');
    art.src = `/assets/tracker/${name}.png?v=${Date.now()}`;
  }

  // 맞춤 값 → 2×3 행렬 (지도 1000 상자 → 화면 px). 서버 trackerXf 와 같은 식
  function mat(c) {
    const r = (c.rot * Math.PI) / 180, cos = Math.cos(r) * c.scale, sin = Math.sin(r) * c.scale, m = c.mirror ? -1 : 1;
    // q = T + R·S·(M·(p - 500))
    const a = cos * m, b = sin * m, cc = -sin, d = cos;
    return { a, b, c: cc, d, e: c.x - 500 * (a + cc), f: c.y - 500 * (b + d) };
  }
  function inv(M) {
    const det = M.a * M.d - M.b * M.c;
    const a = M.d / det, b = -M.b / det, c = -M.c / det, d = M.a / det;
    return { a, b, c, d, e: -(a * M.e + c * M.f), f: -(b * M.e + d * M.f) };
  }
  function mul(A, B) { // A·B
    return { a: A.a * B.a + A.c * B.b, b: A.b * B.a + A.d * B.b, c: A.a * B.c + A.c * B.d, d: A.b * B.c + A.d * B.d, e: A.a * B.e + A.c * B.f + A.e, f: A.b * B.e + A.d * B.f + A.f };
  }
  function applyPreview() {
    if (!cal || !server) { layer.style.transform = ''; return; }
    const M = mul(mat(cal), inv(mat(server)));
    const r = (v) => Math.round(v * 10000) / 10000;
    layer.style.transform = `matrix(${r(M.a)}, ${r(M.b)}, ${r(M.c)}, ${r(M.d)}, ${r(M.e)}, ${r(M.f)})`;
    panelUpdate();
  }

  window.MinionTracker = {
    update(vm) {
      const t = vm.tracker;
      if (!t) return;
      loadArt(t.art);
      trackId = t.trackId;
      calibrated = t.calibrated;
      const changed = !server || JSON.stringify(server) !== JSON.stringify(t.calib);
      server = t.calib;
      if (calibrating && (!cal || (changed && saving))) { cal = { ...t.calib }; saving = false; }
      if (!t.map) { if (map) { layer.textContent = ''; map = null; } return; }
      if (!map && window.MinionTrackMap) map = window.MinionTrackMap.create(layer, { fit: true });
      map?.update(t.map);
      if (calibrating) applyPreview();
    },
  };

  if (!calibrating) return;

  // ───── 맞춤 모드 ─────
  const panel = mk('div', 'trk-panel');
  const vals = mk('div', 'vals');
  const msg = mk('div', 'msg');
  const btn = (t, f) => { const b = mk('button', null, t); b.onclick = f; return b; };
  panel.append(mk('b', null, '지도 맞추기'), mk('div', 'help', '끌기 옮기기 · 휠 크기 · Shift+휠 회전 · 방향키 1px · [ ] 회전 · F 뒤집기'), vals,
    btn('뒤집기', () => { if (cal) { cal.mirror = !cal.mirror; applyPreview(); } }),
    btn('되돌리기', () => { if (server) { cal = { ...server }; applyPreview(); } }),
    btn('기본 배치', () => save(null)),
    btn('저장', () => save(cal)), msg);
  document.body.append(panel);
  function panelUpdate() {
    if (!cal) return;
    vals.textContent = `x ${cal.x.toFixed(1)}  y ${cal.y.toFixed(1)}  크기 ${cal.scale.toFixed(4)}  회전 ${cal.rot.toFixed(2)}°${cal.mirror ? '  뒤집음' : ''}${calibrated ? '' : '  (기본 배치)'}`;
  }
  async function save(c) {
    if (trackId === null) return;
    msg.textContent = '저장 중…';
    try {
      const r = await fetch(`/api/circuits/${trackId}/tracker`, { method: 'PUT', headers: { 'X-Minion': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ tracker: c }) });
      const j = await r.json().catch(() => ({}));
      msg.textContent = r.ok ? '저장했습니다' : (j.error ?? '저장하지 못했습니다');
      if (r.ok) saving = true;
    } catch { msg.textContent = '저장하지 못했습니다'; }
  }
  const k = () => 1920 / canvas.getBoundingClientRect().width; // 창 px → 화면 px
  let drag = null;
  window.addEventListener('pointerdown', (e) => { if (!cal || e.target.closest('.trk-panel')) return; drag = { x: e.clientX, y: e.clientY, cx: cal.x, cy: cal.y }; });
  window.addEventListener('pointermove', (e) => { if (!drag) return; cal.x = drag.cx + (e.clientX - drag.x) * k(); cal.y = drag.cy + (e.clientY - drag.y) * k(); applyPreview(); });
  window.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('wheel', (e) => {
    if (!cal) return;
    e.preventDefault();
    if (e.shiftKey) cal.rot = (((cal.rot + Math.sign(e.deltaY || e.deltaX) * (e.altKey ? 0.1 : 1)) % 360) + 360) % 360;
    else cal.scale *= Math.pow(1.0015, -(e.deltaY) * (e.altKey ? 0.2 : 1));
    applyPreview();
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (!cal) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') cal.x -= step; else if (e.key === 'ArrowRight') cal.x += step;
    else if (e.key === 'ArrowUp') cal.y -= step; else if (e.key === 'ArrowDown') cal.y += step;
    else if (e.key === '[') cal.rot = (cal.rot + 359.8) % 360; else if (e.key === ']') cal.rot = (cal.rot + 0.2) % 360;
    else if (e.key === '+' || e.key === '=') cal.scale *= 1.002; else if (e.key === '-') cal.scale /= 1.002;
    else if (e.key === 'f' || e.key === 'F') cal.mirror = !cal.mirror;
    else if (e.key === 's' || e.key === 'S') { save(cal); return; }
    else return;
    e.preventDefault();
    applyPreview();
  });
})();
