// 서킷 편집기 (설정 창 > 그래픽 > 서킷 편집기). 2026-12-16 Track Map & Halo Graphics Enhancement / Marshal Zone.
// 서버 API /api/circuits 를 쓴다. 편집 중인 값(draft)은 저장 전까지 오버레이에 나가지 않는다.
// 지도 그림은 방송 화면과 같은 코드(/shared/trackmap-draw.js + 서버 미리보기)라서 여기서 본 모양이 그대로 나간다.
(() => {
  const W = { 'X-Minion': '1', 'Content-Type': 'application/json' };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const NS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (parent) parent.append(n); return n; };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const wrapD = (d, L) => ((d % L) + L) % L;
  const DIR_LABEL = { LEFT: '왼쪽', RIGHT: '오른쪽', LEFT_RIGHT: '왼쪽→오른쪽', RIGHT_LEFT: '오른쪽→왼쪽', STRAIGHT: '직선 (코너 아님)', CUSTOM: '직접 지정', UNKNOWN: '모름' };
  const FLAG_LABEL = { '': '실제 값', NONE: '없음', GREEN: '녹색', YELLOW: '황색', BLUE: '청색', UNKNOWN: '모름' };
  const TABS = [
    ['map', '지도 설정'], ['geometry', '트랙 형상'], ['corners', '코너'], ['sectors', '섹터'], ['pit', '피트레인'],
    ['drs', 'DRS'], ['zones', '마샬 구간·깃발'], ['halo', '헤일로'], ['live', '미리보기·테스트'],
  ];

  let meta = null;          // GET /api/circuits
  let detail = null;        // GET /api/circuits/<id>
  let draft = null;         // 편집 중인 user
  let saved = '';           // 저장된 user (JSON)
  let undo = [], redo = [];
  let tab = 'corners';
  let sel = null;           // 고른 코너 id
  let testD = null;         // 테스트 차 랩 거리
  let sim = { flags: {}, neutral: '' };
  let useLive = false;
  let view = { x: 0, y: 0, w: 1000 };
  let preview = null;
  let ui = null;
  let toastFn = () => {};

  const corners = () => draft.corners ?? detail.autoCorners;
  const dirty = () => JSON.stringify(draft) !== saved;

  function snapshot() { undo.push(JSON.stringify(draft)); if (undo.length > 100) undo.shift(); redo = []; }
  /** 코너 목록을 고치기 전에: 자동 후보를 쓰던 서킷이면 사용자 목록으로 복사 (이후 자동 감지가 바뀌어도 그대로) */
  function editCorners() { if (!draft.corners) draft.corners = clone(detail.autoCorners).map((c) => ({ ...c })); return draft.corners; }
  function change(fn, { refresh = true } = {}) { snapshot(); fn(); afterChange(refresh); }
  function afterChange(refresh = true) { schedulePreview(); if (refresh) renderPanel(); updateBar(); }

  async function api(path, opt = {}) {
    const r = await fetch(`/api/circuits${path}`, opt);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? '실패'), { body: j });
    return j;
  }

  async function loadList() { meta = await api(''); }
  async function open(trackId) {
    detail = await api(`/${trackId}`);
    draft = clone(detail.user); saved = JSON.stringify(draft); undo = []; redo = []; sel = null; preview = null;
    sim = { flags: {}, neutral: '' };
    if (testD === null || testD >= detail.trackLength) testD = null;
    view = { x: 0, y: 0, w: 1000 };
    renderAll();
    schedulePreview(0);
  }

  // ───────── 미리보기 (서버가 방송 화면과 같은 코드로 계산) ─────────
  let pvT = null, pvSeq = 0;
  function schedulePreview(ms = 120) {
    clearTimeout(pvT);
    pvT = setTimeout(async () => {
      if (!detail || !detail.ready) { drawMap(); return; }
      const seq = ++pvSeq;
      const flags = Object.fromEntries(Object.entries(sim.flags).filter(([, v]) => v));
      const body = { user: draft, distance: testD, useLive, ...(Object.keys(flags).length ? { simFlags: flags } : {}), ...(sim.neutral ? { simNeutral: sim.neutral } : {}) };
      try {
        const p = await api(`/${detail.trackId}/preview`, { method: 'POST', headers: W, body: JSON.stringify(body) });
        if (seq !== pvSeq) return;
        preview = p; drawMap(); renderReadout();
      } catch (e) { toastFn(e.message, true); }
    }, ms);
  }

  // ───────── 지도 (확대·이동·코너 손잡이) ─────────
  let pathPts = [];
  const atD = (d) => {
    const N = pathPts.length; if (!N) return { x: 0, y: 0 };
    const f = (wrapD(d, detail.trackLength) / detail.trackLength) * N - 0.5, i = Math.floor(f), t = f - i;
    const a = pathPts[((i % N) + N) % N], b = pathPts[(((i + 1) % N) + N) % N];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  /**
   * 화면 점 → 랩 거리. 입체 교차(스즈카 등)에서 위·아래 구간을 헷갈리지 않게, 끄는 동안에는 직전 거리 ±window 안에서만 찾는다.
   */
  function nearestD(p, near = null, windowM = 400) {
    const L = detail.trackLength, N = pathPts.length;
    let best = Infinity, bd = 0;
    const steps = N * 8;
    for (let k = 0; k < steps; k++) {
      const d = (k / steps) * L;
      if (near !== null && Math.min(wrapD(d - near, L), wrapD(near - d, L)) > windowM) continue;
      const q = atD(d); const e = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (e < best) { best = e; bd = d; }
    }
    return Math.round(bd);
  }

  function drawMap() {
    if (!ui) return;
    const m = preview?.trackMap;
    ui.empty.hidden = !!(detail && detail.ready);
    if (!m) { ui.handles.textContent = ''; return; }
    pathPts = m.path.split(' ').map((s) => { const [x, y] = s.split(',').map(Number); return { x, y }; });
    // viewBox를 먼저 (크기 토큰은 화면 px → 지금 확대 비율로 바꿔 그림)
    ui.svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.w}`);
    ui.map.update({ ...m, style: { ...m.style, showCorners: m.style.showCorners || tab === 'corners' || tab === 'halo', showSectors: m.style.showSectors || tab === 'sectors', showDrs: m.style.showDrs || tab === 'drs', showDirection: true } });
    drawHandles(m);
  }

  function drawHandles(m) {
    const H = ui.handles; H.textContent = '';
    const k = view.w / 1000;
    const L = detail.trackLength;
    // 마샬 구간 경계 (구간 탭)
    if (tab === 'zones') for (const z of detail.zones) {
      const p = atD(z.start);
      S('circle', { cx: p.x, cy: p.y, r: 9 * k, class: 'ce-zone-tick' }, H);
      const t = S('text', { x: p.x + 14 * k, y: p.y - 12 * k, class: 'ce-zone-txt', 'font-size': 22 * k }, H); t.textContent = String(z.index + 1).padStart(2, '0');
    }
    if (tab === 'drs') for (const [i, z] of (draft.drs ?? []).entries()) {
      for (const [key, cls] of [['start', 'entry'], ['end', 'exit']]) handle(H, atD(z[key]), cls, k, (d) => { z[key] = d; }, z[key], `DRS ${i + 1} ${key === 'start' ? '시작' : '끝'}`);
    }
    // 코너: 고른 코너는 진입(초록)·정점(흰)·탈출(빨강) 손잡이 + 번호 위치 손잡이
    if (tab === 'corners' || tab === 'halo') {
      for (const c of corners()) {
        if (c.dir === 'STRAIGHT') continue;
        const a = atD(c.apex);
        const hit = S('circle', { cx: a.x, cy: a.y, r: 16 * k, class: `ce-apex-hit${c.id === sel ? ' on' : ''}` }, H);
        hit.addEventListener('pointerdown', (e) => { e.stopPropagation(); sel = c.id; renderPanel(); drawMap(); });
      }
      const c = corners().find((x) => x.id === sel);
      if (c) {
        S('polyline', { points: span(c.entry, c.exit), class: 'ce-span', 'stroke-width': 22 * k }, H);
        const set = (key) => (d) => { const cs = editCorners(); const cc = cs.find((x) => x.id === sel); cc[key] = d; cc.source = 'user'; };
        handle(H, atD(c.entry), 'entry', k, set('entry'), c.entry, '진입');
        handle(H, atD(c.exit), 'exit', k, set('exit'), c.exit, '탈출');
        handle(H, atD(c.apex), 'apex', k, set('apex'), c.apex, '정점');
        const vc = m.corners?.find((x) => x.id === c.id);
        if (vc) labelHandle(H, vc, c, k);
      }
    }
    // 테스트 차 위치 (모든 탭)
    if (testD !== null) { const p = atD(testD); S('circle', { cx: p.x, cy: p.y, r: 30 * k, class: 'ce-test' }, H); }
    void L;
  }
  function span(a, b) {
    const L = detail.trackLength, len = wrapD(b - a, L), n = Math.max(2, Math.ceil(len / (L / 360)) + 1), out = [];
    for (let i = 0; i <= n; i++) { const q = atD(a + (len * i) / n); out.push(`${q.x},${q.y}`); }
    return out.join(' ');
  }
  function svgPoint(e) { const pt = ui.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(ui.svg.getScreenCTM().inverse()); }
  /** 트랙을 따라 끄는 손잡이 (거리만 바뀐다) */
  function handle(H, p, cls, k, set, start, title) {
    const g = S('g', { class: `ce-h ${cls}` }, H);
    const c = S('circle', { cx: p.x, cy: p.y, r: 13 * k }, g);
    S('title', {}, g).textContent = `${title} ${start} m (끌어서 옮기기)`;
    g.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      snapshot();
      let last = start;
      const mv = (ev) => {
        const d = nearestD(svgPoint(ev), last, 300);
        last = d; set(d);
        const q = atD(d); c.setAttribute('cx', q.x); c.setAttribute('cy', q.y);
        ui.readout.textContent = `${title}: ${d} m`;
        schedulePreview(60);
      };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); renderPanel(); updateBar(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  /** 번호 위치 손잡이: 지도 위 자유 이동 → labelOffset (판정에는 안 쓰임) */
  function labelHandle(H, vc, c, k) {
    const g = S('g', { class: 'ce-lbl' }, H);
    const r = S('rect', { x: vc.lx - 26 * k, y: vc.ly - 20 * k, width: 52 * k, height: 40 * k, rx: 6 * k }, g);
    S('title', {}, g).textContent = '번호 위치 (끌어서 옮기기, 더블클릭 = 자동 위치)';
    const baseX = vc.bx ?? vc.lx - c.labelOffset.dx, baseY = vc.by ?? vc.ly - c.labelOffset.dy;
    g.addEventListener('dblclick', () => change(() => { const cc = editCorners().find((x) => x.id === c.id); cc.labelOffset = { dx: 0, dy: 0 }; cc.labelPosition = 'auto'; }));
    g.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault(); snapshot();
      const cc = editCorners().find((x) => x.id === c.id);
      const mv = (ev) => {
        const p = svgPoint(ev);
        cc.labelOffset = { dx: Math.round(p.x - baseX), dy: Math.round(p.y - baseY) }; cc.labelPosition = 'manual'; cc.source = 'user';
        r.setAttribute('x', p.x - 26 * k); r.setAttribute('y', p.y - 20 * k);
        schedulePreview(60);
      };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); renderPanel(); updateBar(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }

  function mapBox() {
    const box = el('div', 'ce-map');
    const holder = el('div', 'ce-holder');
    box.append(holder);
    const map = window.MinionTrackMap.create(holder, { noReveal: true });
    const svg = map.svg;
    const handles = S('g', { class: 'ce-handles' }, svg);
    const empty = el('div', 'ce-empty', '이 서킷은 아직 트랙 모양을 다 배우지 못했습니다. 게임에서 그 트랙을 한 바퀴 이상 달리면(관전도 됨) 지도가 생깁니다.');
    box.append(empty);
    // 확대(휠)·이동(빈 곳 끌기)
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = svgPoint(e), f = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const w = Math.min(1600, Math.max(120, view.w * f));
      view = { x: p.x - (p.x - view.x) * (w / view.w), y: p.y - (p.y - view.y) * (w / view.w), w };
      drawMap();
    }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      const s = svgPoint(e), v0 = { ...view };
      const mv = (ev) => { const r = svg.getBoundingClientRect(); const k = v0.w / r.width; view = { ...v0, x: v0.x - (ev.clientX - e.clientX) * k, y: v0.y - (ev.clientY - e.clientY) * k }; svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.w}`); };
      const up = (ev) => {
        removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
        // 거의 안 움직인 클릭 = 테스트 차를 그 지점으로 (미리보기·헤일로 확인)
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4 && pathPts.length) { testD = nearestD(s); syncSlider(); schedulePreview(0); }
        drawMap();
      };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    const tools = el('div', 'ce-tools');
    const b = (t, fn, title) => { const x = el('button', 'btn', t); x.onclick = fn; if (title) x.title = title; tools.append(x); return x; };
    b('맞춤', () => { view = { x: 0, y: 0, w: 1000 }; drawMap(); }, '지도 전체 보기');
    b('＋', () => { const c = view.x + view.w / 2, d = view.y + view.w / 2, w = Math.max(120, view.w / 1.3); view = { x: c - w / 2, y: d - w / 2, w }; drawMap(); });
    b('－', () => { const c = view.x + view.w / 2, d = view.y + view.w / 2, w = Math.min(1600, view.w * 1.3); view = { x: c - w / 2, y: d - w / 2, w }; drawMap(); });
    // 지도 회전 (이 서킷): 15°·1° 버튼, 0.1° 단위 입력칸 (사용자 요청 2026-12-19: 더 섬세하게)
    const curRot = () => draft.style.rotation ?? detail.globalStyle.rotation ?? 0;
    const setRot = (v) => { const r = Math.round(((((v + 180) % 360) + 360) % 360 - 180) * 10) / 10; draft.style.rotation = r === -180 ? 180 : r; };
    const rotIn = el('input'); rotIn.type = 'number'; rotIn.step = '0.1'; rotIn.className = 'ce-rot'; rotIn.title = '지도 회전 각도 (도). 휠·화살표 0.1°, Shift 1°';
    const syncRot = () => { rotIn.value = String(curRot()); };
    const rotBtn = (t, d) => b(t, () => { change(() => setRot(curRot() + d)); syncRot(); }, `지도 회전 ${d > 0 ? '+' : ''}${d}° (이 서킷)`);
    rotBtn('⟲ 15°', -15); rotBtn('⟲ 1°', -1);
    tools.append(rotIn);
    rotBtn('⟳ 1°', 1); rotBtn('⟳ 15°', 15);
    rotIn.onchange = () => { const v = Number(rotIn.value); if (Number.isFinite(v)) change(() => setRot(v)); syncRot(); };
    rotIn.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : 0.1); change(() => setRot(curRot() + d)); syncRot(); };
    rotIn.addEventListener('wheel', (e) => { e.preventDefault(); const d = (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 1 : 0.1); change(() => setRot(curRot() + d)); syncRot(); }, { passive: false });
    syncRot();
    const readout = el('span', 'status');
    tools.append(readout);
    // 테스트 차 슬라이더 (랩 거리)
    const sl = el('input'); sl.type = 'range'; sl.min = 0; sl.step = 1; sl.className = 'ce-slider';
    const slv = el('span', 'status');
    let play = null;
    const pb = el('button', 'btn', '▶ 달리기');
    pb.onclick = () => {
      if (play) { clearInterval(play); play = null; pb.textContent = '▶ 달리기'; return; }
      pb.textContent = '■ 멈춤';
      play = setInterval(() => { if (!document.body.contains(sl)) { clearInterval(play); return; } testD = wrapD((testD ?? 0) + 12, detail.trackLength); syncSlider(); schedulePreview(0); }, 1000 / 6);
    };
    sl.oninput = () => { testD = Number(sl.value); syncSlider(); schedulePreview(30); };
    const clr = el('button', 'btn', '테스트 차 빼기'); clr.onclick = () => { testD = null; syncSlider(); schedulePreview(0); };
    const tr = el('div', 'ce-test-row'); tr.append(el('span', 'status', '테스트 차'), sl, slv, pb, clr);
    box.append(tools, tr);
    ui = { ...(ui ?? {}), box, map, svg, handles, empty, readout, slider: sl, sliderVal: slv };
    syncSlider();
    return box;
  }
  function syncSlider() {
    if (!ui?.slider || !detail) return;
    ui.slider.max = Math.floor(detail.trackLength);
    ui.slider.value = testD ?? 0;
    ui.sliderVal.textContent = testD === null ? '없음 (지도를 클릭해도 놓입니다)' : `${testD} m`;
  }

  /** 미리보기 결과 (헤일로 TURN 칸·코너 표시기·황색기 문구) */
  function renderReadout() {
    if (!ui?.out) return;
    const o = ui.out; o.textContent = '';
    const p = preview;
    if (!p) return;
    const h = p.halo;
    const row = (k, v) => { const r = el('div', 'ce-kv'); r.append(el('span', 'k', k), el('span', 'v', v)); o.append(r); };
    row('헤일로 TURN', h ? `${h.number} · ${({ left: '왼쪽', right: '오른쪽', left_right: '왼→오', right_left: '오→왼', unknown: '방향 모름' })[h.dir]} · ${h.state === 'current' ? '지나는 중' : '다가가는 중'}${h.toEntry != null ? ` · ${h.toEntry} m` : ''}${h.auto ? ' (자동 후보)' : ''} · ${h.title ?? `TURN ${h.number}`}` : '—');
    row('코너 표시기', p.corner ? `TURN ${p.corner}` : '—');
    row('황색기 문구', p.message ? `${p.message.label} / ${p.message.sublabel ?? ''}` : '—');
    if (p.issues?.length) row('검증', p.issues.map((i) => `${i.level === 'error' ? '오류' : '주의'}: ${i.message}`).join(' · '));
  }

  // ───────── 패널 ─────────
  function styleFields(group) {
    const box = el('div');
    const g = detail.globalStyle;
    box.append(el('p', 'note', '체크한 항목만 이 서킷에서 바꿉니다. 체크하지 않은 항목은 전역 설정(트랙맵 페이지)을 따릅니다.'));
    for (const f of meta.fields.filter((x) => x.group === group)) {
      const own = Object.prototype.hasOwnProperty.call(draft.style, f.key);
      const cur = own ? draft.style[f.key] : g[f.key];
      const ck = el('input'); ck.type = 'checkbox'; ck.checked = own; ck.title = '이 서킷만';
      let inp;
      if (f.kind === 'bool') { inp = el('input'); inp.type = 'checkbox'; inp.checked = !!cur; }
      else if (f.kind === 'num') { inp = el('input'); inp.type = 'number'; inp.min = f.min; inp.max = f.max; inp.step = f.step; inp.value = cur; }
      else if (f.kind === 'color') { inp = el('input'); inp.type = 'color'; inp.value = cur; }
      else { inp = el('select'); for (const [v, t] of f.options) { const o = el('option', null, t); o.value = v; inp.append(o); } inp.value = cur; }
      inp.disabled = !own;
      const val = () => (f.kind === 'bool' ? inp.checked : f.kind === 'num' ? Math.min(f.max, Math.max(f.min, Number(inp.value) || 0)) : inp.value);
      ck.onchange = () => change(() => { if (ck.checked) draft.style[f.key] = val(); else delete draft.style[f.key]; });
      inp.onchange = () => change(() => { draft.style[f.key] = val(); }, { refresh: false });
      const fl = el('div', 'field'); fl.append(el('label', null, f.label), ck, el('span', 'status', '이 서킷만'), inp);
      box.append(fl);
    }
    return box;
  }

  // 코너 방향 데이터 (트랙별 공식 번호·방향). 편집 중 고른 매핑 기준
  function dataSet() {
    const d = detail.directions; if (!d) return null;
    const pick = draft.directionSet === undefined ? d.defaultKey : draft.directionSet;
    return pick ? d.sets.find((x) => x.key === pick) ?? null : null;
  }
  function dataDir(set, number) { const t = set && ([...set.turns, ...set.supplemental].find(([n]) => n === String(number).trim().toUpperCase())); return t ? (t[1] === 'L' ? 'LEFT' : 'RIGHT') : null; }
  // 코너 이름 데이터 (같은 매핑): 번호를 덮는 이름, 좁은 것 먼저. 자동 표시 이름 = 숨김 종류가 아닌 첫 것
  const KIND_RANK = { name: 0, traditional: 1, nickname: 2, section: 3, descriptor: 4, historical: 5, landmark: 6 };
  function nameCands(set, number) {
    if (!set) return [];
    const n = String(number).trim().toUpperCase(), base = n.replace(/[A-Z]$/, '');
    return set.names.filter((g) => g.turns.includes(n) || (base !== n && g.turns.includes(base))).sort((a, b) => a.turns.length - b.turns.length || KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  }
  function shownName(c) {
    if (c.hideName) return { text: '숨김 → TURN ' + c.number, src: '사용자' };
    if ((c.name || '').trim() || (c.nameKo || '').trim()) return { text: [c.name, c.nameKo].filter(Boolean).join(' / '), src: '사용자' };
    const g = nameCands(dataSet(), c.number).find((x) => x.display);
    return g ? { text: `${g.name} / ${g.nameKo}`, src: `데이터 · ${detail.directions.nameKinds[g.kind] ?? g.kind}${g.turns.length > 1 ? ` · T${g.turns[0]}–${g.turns[g.turns.length - 1]}` : ''}` } : { text: `TURN ${c.number}`, src: '이름 없음' };
  }
  function dataDirText(c) { const set = dataSet(); const d = dataDir(set, c.number); return set ? `${set.nameKo} 데이터 ${d ? DIR_LABEL[d] ?? d : '번호 없음'} · ` : ''; }

  function panelDirections() {
    const d = detail.directions; if (!d) return null;
    const box = el('div', 'field');
    const sel_ = el('select');
    const def = d.sets.find((x) => x.key === d.defaultKey);
    const opt = (v, t) => { const o = el('option', null, t); o.value = v; sel_.append(o); };
    opt('default', `기본 (트랙 ID ${detail.trackId}: ${def ? def.nameKo : '데이터 없음'})`);
    for (const x of d.sets) opt(x.key, `${x.nameKo} · ${x.count}개 · ${x.trackId === null ? 'ID 미확인' : `ID ${x.trackId}`}`);
    opt('none', '쓰지 않음');
    sel_.value = draft.directionSet === undefined ? 'default' : draft.directionSet === null ? 'none' : draft.directionSet;
    sel_.onchange = () => change(() => { if (sel_.value === 'default') delete draft.directionSet; else draft.directionSet = sel_.value === 'none' ? null : sel_.value; });
    sel_.title = '트랙 ID가 확인되지 않은 서킷(세팡 모드 등)이나 게임 번호가 다른 서킷은 여기서 데이터를 직접 고릅니다. 저장하면 기본 코너 목록이 바뀝니다.';
    box.append(el('label', null, '코너 데이터 (번호·방향·이름)'), sel_);
    const set = dataSet();
    const bits = [];
    if (set && set.verification && !/^real_/.test(set.verification)) bits.push(`확인 필요 (${set.verification})`);
    if (set?.note) bits.push(set.note);
    if (d.mode === 'mismatch') bits.push('자동 후보 개수가 달라 번호·방향을 입히지 않음');
    if (d.changed?.length) bits.push(`지도·곡률과 방향이 달라 데이터 값으로 바꾼 코너: ${d.changed.map((n) => `T${n}`).join(', ')}`);
    if (bits.length) box.append(el('span', 'status', bits.join(' · ')));
    if (set && draft.corners) {
      const b = el('button', 'btn', '방향을 데이터 값으로'); b.title = '사용자 목록에서 번호가 데이터에 있는 코너의 방향만 데이터 값(L/R)으로 바꿉니다';
      b.onclick = () => change(() => { for (const c of editCorners()) { const x = dataDir(set, c.number); if (x && c.dir !== 'STRAIGHT' && c.dir !== x) { c.dir = x; c.source = 'user'; } } });
      box.append(b);
    }
    return box;
  }

  function cornerRow(c, i, list) {
    const r = el('div', `ce-corner${c.id === sel ? ' on' : ''}${c.source === 'auto' ? ' auto' : ''}`);
    r.onclick = (e) => { if (e.target === r || e.target.classList.contains('ce-cn')) { sel = c.id; renderPanel(); drawMap(); } };
    const upd = (fn, refresh = false) => change(() => { const cc = editCorners().find((x) => x.id === c.id); fn(cc); cc.source = 'user'; }, { refresh });
    const num = el('input', 'ce-num'); num.value = c.number; num.title = '표시 번호 (4, 4A 등)'; num.onchange = () => upd((cc) => (cc.number = num.value.trim().slice(0, 6)));
    const name = el('input', 'ce-name'); name.value = c.name; name.placeholder = '이름 (비우면 데이터)'; name.title = '비워 두면 코너 이름 데이터를 따릅니다'; name.onchange = () => upd((cc) => (cc.name = name.value.trim().slice(0, 40)));
    const dir = el('select'); for (const d of meta.cornerDirs) { const o = el('option', null, DIR_LABEL[d] ?? d); o.value = d; dir.append(o); } dir.value = c.dir; dir.onchange = () => upd((cc) => (cc.dir = dir.value), true);
    const dist = (key) => { const x = el('input', 'ce-d'); x.type = 'number'; x.min = 0; x.max = Math.floor(detail.trackLength - 1); x.value = Math.round(c[key]); x.title = { entry: '진입 (m)', apex: '정점 (m)', exit: '탈출 (m)' }[key]; x.onchange = () => upd((cc) => (cc[key] = wrapD(Number(x.value) || 0, detail.trackLength))); return x; };
    const tools = el('span', 'ce-ctools');
    const tb = (t, title, fn) => { const b = el('button', 'btn', t); b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); }; tools.append(b); };
    tb('↑', '위로', () => change(() => { const cs = editCorners(); const k = cs.findIndex((x) => x.id === c.id); if (k > 0) [cs[k - 1], cs[k]] = [cs[k], cs[k - 1]]; }));
    tb('↓', '아래로', () => change(() => { const cs = editCorners(); const k = cs.findIndex((x) => x.id === c.id); if (k < cs.length - 1) [cs[k + 1], cs[k]] = [cs[k], cs[k + 1]]; }));
    tb('⧉', '복제', () => change(() => { const cs = editCorners(); const k = cs.findIndex((x) => x.id === c.id); const n = { ...clone(cs[k]), id: `c${Date.now().toString(36)}`, number: `${cs[k].number}A`, source: 'user' }; cs.splice(k + 1, 0, n); sel = n.id; }));
    tb('↺', '이 코너만 기본 값으로 (공식 지도, 없으면 자동)', () => change(() => {
      const cs = editCorners(); const k = cs.findIndex((x) => x.id === c.id);
      const a = detail.autoCorners.find((x) => x.id === c.id) ?? [...detail.autoCorners].sort((p, q) => Math.abs(p.apex - c.apex) - Math.abs(q.apex - c.apex))[0];
      if (a) cs[k] = { ...clone(a), id: c.id, number: c.number, name: c.name };
    }));
    tb('✕', '지우기', () => change(() => { const cs = editCorners(); cs.splice(cs.findIndex((x) => x.id === c.id), 1); if (sel === c.id) sel = null; }));
    const head = el('div', 'ce-chead');
    head.append(el('b', 'ce-cn', `T${c.number}`), num, name, dir, el('span', 'status', '진입'), dist('entry'), el('span', 'status', '정점'), dist('apex'), el('span', 'status', '탈출'), dist('exit'), tools);
    r.append(head);
    if (c.id === sel || tab === 'halo') {
      const more = el('div', 'ce-cmore');
      const he = el('input'); he.type = 'checkbox'; he.checked = c.haloEnabled; he.onchange = () => upd((cc) => (cc.haloEnabled = he.checked));
      const hp = el('input', 'ce-d'); hp.type = 'number'; hp.min = 0; hp.max = 2000; hp.placeholder = '전역'; hp.value = c.haloPreviewM ?? ''; hp.onchange = () => upd((cc) => (cc.haloPreviewM = hp.value === '' ? null : Math.max(0, Math.min(2000, Number(hp.value)))));
      const ho = el('input', 'ce-num'); ho.placeholder = '번호'; ho.value = c.haloDisplayOverride ?? ''; ho.title = '헤일로에 번호 대신 보일 글자 (예: 1-2)'; ho.onchange = () => upd((cc) => (cc.haloDisplayOverride = ho.value.trim().slice(0, 6) || null));
      // 코너 이름: 지금 보이는 이름, 한국어 이름, 숨김, 데이터 후보(종류·별칭 포함, 클릭하면 이 코너 이름으로)
      const sn = shownName(c);
      const nko = el('input', 'ce-name'); nko.placeholder = '한국어 이름 (선택)'; nko.value = c.nameKo ?? ''; nko.onchange = () => upd((cc) => { const v = nko.value.trim().slice(0, 40); if (v) cc.nameKo = v; else delete cc.nameKo; });
      const hn = el('input'); hn.type = 'checkbox'; hn.checked = !!c.hideName; hn.title = '데이터 이름도 숨기고 TURN N만'; hn.onchange = () => upd((cc) => { if (hn.checked) cc.hideName = true; else delete cc.hideName; }, true);
      const nrow = el('div', 'ce-cmore');
      nrow.append(el('span', 'status', `표시 이름: ${sn.text} (${sn.src})`), el('span', 'status', '한국어'), nko, el('span', 'status', '이름 숨김'), hn);
      const cands = nameCands(dataSet(), c.number);
      for (const g of cands) {
        const b = el('button', 'btn', `${g.name}${g.aliases.length ? ` (별칭 ${g.aliases.join(', ')})` : ''} · ${detail.directions.nameKinds[g.kind] ?? g.kind}${g.display ? '' : ' · 자동 표시 안 함'}${g.turns.length > 1 ? ` · T${g.turns.join('·')}` : ''}`);
        b.title = `${g.nameKo}${g.note ? ` — ${g.note}` : ''}. 누르면 이 코너 이름으로 적습니다`;
        b.onclick = (e) => { e.stopPropagation(); upd((cc) => { cc.name = g.name; cc.nameKo = g.nameKo; delete cc.hideName; }, true); };
        nrow.append(b);
      }
      r.append(nrow);
      more.append(el('span', 'status', '헤일로 표시'), he, el('span', 'status', '미리 보기 거리 m'), hp, el('span', 'status', '헤일로 글자'), ho,
        el('span', 'status', `번호 위치 ${c.labelPosition === 'manual' ? `직접 (${c.labelOffset.dx}, ${c.labelOffset.dy})` : '자동'}`),
        el('span', 'status', `${dataDirText(c)}곡률 방향 ${DIR_LABEL[c.autoDir] ?? c.autoDir} · ${c.source === 'auto' ? `자동 후보 (신뢰도 ${Math.round(c.confidence * 100)}%)` : c.source === 'preset' ? `공식 지도 기본값${detail.presetMap ? ` (${detail.presetMap})` : ''}` : '사용자 확정'}`));
      r.append(more);
    }
    void i; void list;
    return r;
  }

  function panelCorners() {
    const box = el('div');
    const cs = corners();
    box.append(el('p', 'note', draft.corners
      ? '사용자가 확정한 코너 목록입니다. 트랙맵·헤일로·코너 표시기·황색기 위치 이름이 모두 이 목록을 씁니다. 기본값(공식 지도·방향 데이터·자동 감지)이 바뀌어도 이 목록이 먼저입니다.'
      : detail.presetMap
        ? '지금은 기본값입니다: 공식 지도의 코너 위치에 코너 방향 데이터의 번호·방향을 입힌 것. 하나라도 고치면 목록 전체가 사용자 목록이 됩니다.'
        : '지금은 곡률로 찾은 자동 후보입니다. 후보 개수가 코너 방향 데이터와 같으면 데이터의 번호·방향을 입힙니다. 하나라도 고치면 목록 전체가 사용자 목록이 되고, 그때부터 황색기 위치를 TURN 번호로 부릅니다.'));
    const dp = panelDirections(); if (dp) box.append(dp);
    const bar = el('div', 'field');
    const b = (t, fn, title) => { const x = el('button', 'btn', t); x.onclick = fn; if (title) x.title = title; bar.append(x); };
    b('＋ 코너 추가', () => change(() => {
      const L = detail.trackLength; const at = testD ?? (cs.length ? wrapD(Math.max(...cs.map((c) => c.apex)) + 150, L) : 100);
      const n = { id: `c${Date.now().toString(36)}`, number: String(cs.length + 1), name: '', dir: 'UNKNOWN', autoDir: 'UNKNOWN', entry: wrapD(at - 40, L), apex: wrapD(at, L), exit: wrapD(at + 40, L), labelOffset: { dx: 0, dy: 0 }, labelPosition: 'auto', haloEnabled: true, haloPreviewM: null, haloDisplayOverride: null, source: 'user', confidence: 1 };
      editCorners().push(n); sel = n.id;
    }), '테스트 차 위치(없으면 마지막 코너 뒤)에 새 코너');
    b('번호 다시 매기기', () => change(() => { const list = editCorners(); [...list].filter((c) => c.dir !== 'STRAIGHT').sort((p, q) => p.apex - q.apex).forEach((c, i) => { c.number = String(i + 1); c.source = 'user'; }); }), '출발선부터 정점 순서로 1, 2, 3…');
    b('주행 순서로 정렬', () => change(() => editCorners().sort((p, q) => p.apex - q.apex)));
    b('기본값으로 되돌리기', () => change(() => { draft.corners = null; sel = null; }), '사용자 코너 목록을 지우고 기본값(공식 지도·방향 데이터, 없으면 자동 감지)으로. 저장해야 적용');
    box.append(bar);
    const issues = preview?.issues?.length ? preview.issues : detail.issues;
    if (issues?.length) { const ul = el('ul', 'ce-issues'); for (const i of issues) ul.append(el('li', i.level, `${i.level === 'error' ? '오류' : '주의'} · ${i.message}`)); box.append(ul); }
    const list = el('div', 'ce-list');
    cs.forEach((c, i) => list.append(cornerRow(c, i, cs)));
    if (!cs.length) list.append(el('p', 'note', '코너가 없습니다. 트랙 모양을 다 배우면 자동 후보가 생깁니다.'));
    box.append(list);
    return box;
  }

  function panelZones() {
    const box = el('div');
    box.append(el('p', 'note', '게임이 보내는 마샬 구간(시작 위치만)과 다음 구간 시작까지를 한 구간으로 봅니다. 깃발은 게임 값 그대로 (없음·녹색·청색·황색·모름). 이중 황색기는 게임이 구분하지 않아 표시하지 않습니다. 이름을 적으면 자동 이름(TURN 7, SECTOR 2 등) 대신 씁니다.'));
    const simBox = el('div', 'ce-sim');
    simBox.append(el('b', null, '깃발 시뮬레이션 (편집기 미리보기에서만, 실제 방송에는 안 나감)'));
    const neutral = el('select'); for (const [v, t] of [['', '실제 값'], ['SC', 'SC'], ['VSC', 'VSC'], ['RED', '레드 플래그'], ['FORMATION', '포메이션 랩']]) { const o = el('option', null, t); o.value = v; neutral.append(o); }
    neutral.value = sim.neutral; neutral.onchange = () => { sim.neutral = neutral.value; schedulePreview(0); };
    const clear = el('button', 'btn', '시뮬레이션 지우기'); clear.onclick = () => { sim = { flags: {}, neutral: '' }; renderPanel(); schedulePreview(0); };
    const live = el('input'); live.type = 'checkbox'; live.checked = useLive; live.onchange = () => { useLive = live.checked; schedulePreview(0); };
    const fr = el('div', 'field'); fr.append(el('span', 'status', '트랙 전체'), neutral, clear, live, el('span', 'status', '지금 세션의 실제 차·깃발 함께 보기 (같은 트랙일 때)'));
    simBox.append(fr);
    box.append(simBox);
    if (!detail.zones.length) box.append(el('p', 'note', '아직 이 트랙의 마샬 구간을 받지 못했습니다 (세션 패킷을 받으면 생깁니다).'));
    const names = Object.fromEntries((preview?.zones ?? []).map((z) => [z.index, z]));
    for (const z of detail.zones) {
      const u = draft.zones[String(z.index)] ?? {};
      const r = el('div', 'field ce-zone');
      const nm = el('input'); nm.type = 'text'; nm.placeholder = names[z.index]?.name ?? ''; nm.value = u.name ?? '';
      nm.onchange = () => change(() => { const v = nm.value.trim().slice(0, 40); draft.zones[String(z.index)] = { ...(draft.zones[String(z.index)] ?? {}), ...(v ? { name: v } : {}) }; if (!v) delete draft.zones[String(z.index)].name; }, { refresh: false });
      const fl = el('select'); for (const [v, t] of Object.entries(FLAG_LABEL)) { const o = el('option', null, t); o.value = v; fl.append(o); }
      fl.value = sim.flags[z.index] ?? ''; fl.onchange = () => { if (fl.value) sim.flags[z.index] = fl.value; else delete sim.flags[z.index]; schedulePreview(0); };
      r.append(el('label', null, `구간 ${String(z.index + 1).padStart(2, '0')} · ${z.start}–${z.end} m`), nm, el('span', 'status', names[z.index] ? `자동: ${names[z.index].name}` : ''), el('span', 'status', '시뮬레이션'), fl);
      box.append(r);
    }
    box.append(styleFields('flags'));
    return box;
  }

  function panelDrs() {
    const box = el('div');
    box.append(el('p', 'note', '게임은 DRS 구간 위치를 보내지 않아서 직접 적습니다 (지도에서 손잡이를 끌어도 됩니다). DRS 표시는 지도 설정의 "DRS 구간 표시"로 켭니다.'));
    (draft.drs ?? []).forEach((z, i) => {
      const r = el('div', 'field');
      const n = (key) => { const x = el('input'); x.type = 'number'; x.min = 0; x.max = Math.floor(detail.trackLength - 1); x.value = z[key] ?? ''; x.onchange = () => change(() => { z[key] = x.value === '' && key === 'detection' ? null : wrapD(Number(x.value) || 0, detail.trackLength); }); return x; };
      const del = el('button', 'btn warn', '지우기'); del.onclick = () => change(() => draft.drs.splice(i, 1));
      r.append(el('label', null, `DRS ${i + 1}`), el('span', 'status', '감지'), n('detection'), el('span', 'status', '시작'), n('start'), el('span', 'status', '끝'), n('end'), del);
      box.append(r);
    });
    const add = el('button', 'btn', '＋ DRS 구간'); add.onclick = () => change(() => { const at = testD ?? 0; draft.drs = [...(draft.drs ?? []), { id: `drs${(draft.drs?.length ?? 0) + 1}`, detection: null, start: Math.round(at), end: Math.round(wrapD(at + 600, detail.trackLength)) }]; });
    box.append(add);
    return box;
  }

  function panelGeometry() {
    const box = el('div');
    const d = detail;
    const row = (k, v) => { const r = el('div', 'ce-kv'); r.append(el('span', 'k', k), el('span', 'v', v)); box.append(r); };
    row('서킷', `${d.name} (${d.layout}) · 트랙 ID ${d.trackId} · ${d.id}`);
    row('트랙 길이', `${Math.round(d.trackLength)} m (게임 값)`);
    row('배운 중심선', `${Math.round(d.learned * 100)}% (90% 이상이면 지도가 나옴) · 데이터 버전 ${d.dataVersion}`);
    row('데이터 출처', `${d.source === 'import' ? '가져온 파일' : '게임 텔레메트리 (Motion 패킷 월드 좌표)'} · ${d.game}`);
    box.append(el('p', 'note', '트랙 모양은 게임이 보내지 않아서 달리는 차의 좌표를 랩 거리 360칸에 모아 만듭니다. 이상하게 그려졌으면 "다시 배우기"로 지우고 한 바퀴 더 달리세요. 사용자가 고친 코너·이름·표시 설정은 지워지지 않습니다.'));
    const re = el('button', 'btn warn', '트랙 모양 다시 배우기'); re.onclick = async () => { if (!confirm('배운 트랙 모양(피트레인 포함)을 지우고 다시 배웁니다. 사용자 편집은 남습니다. 계속할까요?')) return; await api(`/${d.trackId}?part=learned`, { method: 'DELETE', headers: W }); await open(d.trackId); toastFn('지웠습니다. 다시 달리면 새로 배웁니다.'); };
    box.append(re);
    return box;
  }

  function panelSectors() {
    const box = el('div');
    const [s2, s3] = detail.sectors;
    box.append(el('p', 'note', `섹터 경계는 게임 값입니다 (섹터 2 시작 ${s2 ? Math.round(s2) + ' m' : '모름'}, 섹터 3 시작 ${s3 ? Math.round(s3) + ' m' : '모름'}). 바꿀 수 없고, 지도에 보일지만 정합니다.`));
    box.append(fieldsFor(['showSectors']));
    return box;
  }
  function panelPit() {
    const box = el('div');
    box.append(el('p', 'note', `피트레인은 피트에 들어간 차의 좌표로 배웁니다 (지금 ${detail.pit.length}칸). 게임 데이터로 확인된 곳만 그리고, 모르는 곳은 비워 둡니다.`));
    box.append(fieldsFor(['showPit', 'pitColor']));
    return box;
  }
  /** 지도 설정 칸 중 몇 개만 */
  function fieldsFor(keys) {
    const all = styleFields('map');
    const keep = new Set(keys.map((k) => meta.fields.find((f) => f.key === k)?.label));
    for (const f of [...all.querySelectorAll('.field')]) if (!keep.has(f.querySelector('label')?.textContent)) f.remove();
    all.querySelector('.note')?.remove();
    return all;
  }

  function panelLive() {
    const box = el('div');
    box.append(el('p', 'note', '아래 지도의 테스트 차(슬라이더·▶ 달리기·지도 클릭)로 헤일로 TURN 칸과 코너 표시기가 어떻게 바뀌는지 봅니다. 저장하기 전 값으로 계산합니다.'));
    const out = el('div', 'ce-out'); box.append(out);
    ui.out = out; renderReadout();
    return box;
  }

  function renderPanel() {
    if (!ui?.panel || !detail) return;
    const p = ui.panel; p.textContent = '';
    ui.out = null;
    const body = {
      map: () => styleFields('map'), geometry: panelGeometry, corners: panelCorners, sectors: panelSectors, pit: panelPit, drs: panelDrs,
      zones: panelZones, halo: () => { const b = el('div'); b.append(styleFields('halo'), panelCorners()); return b; }, live: panelLive,
    }[tab]();
    p.append(body);
    if (tab !== 'live') { const out = el('div', 'ce-out'); p.append(out); ui.out = out; renderReadout(); }
  }

  function updateBar() {
    if (!ui?.state) return;
    ui.state.textContent = dirty() ? '저장 안 된 변경이 있습니다 (오버레이에는 아직 예전 값)' : '저장된 값이 오버레이에 적용돼 있습니다';
    ui.state.className = `status ${dirty() ? 'err' : 'ok'}`;
    ui.undo.disabled = !undo.length; ui.redo.disabled = !redo.length; ui.save.disabled = !dirty(); ui.cancel.disabled = !dirty();
  }

  async function save() {
    try {
      const j = await api(`/${detail.trackId}`, { method: 'PUT', headers: W, body: JSON.stringify({ user: draft }) });
      detail = j.detail; draft = clone(detail.user); saved = JSON.stringify(draft);
      toastFn(j.issues?.length ? `저장했습니다 (주의 ${j.issues.length}개)` : '저장했습니다. 트랙맵·헤일로에 바로 반영됩니다.');
      renderPanel(); updateBar(); schedulePreview(0);
    } catch (e) {
      toastFn(e.message, true);
      if (e.body?.issues) { preview = { ...(preview ?? {}), issues: e.body.issues }; renderPanel(); }
    }
  }

  function renderAll() {
    const root = ui.root; root.textContent = '';
    // 서킷 고르기 + 가져오기·내보내기
    const top = el('div', 'field');
    const pick = el('select');
    for (const c of meta.circuits) { const o = el('option', null, `${c.live ? '● ' : ''}${c.name} (${c.layout}, ID ${c.trackId}) · ${Math.round(c.learned * 100)}%${c.userCorners !== null ? ' · 사용자 코너' : ''}`); o.value = c.trackId; pick.append(o); }
    if (detail) pick.value = detail.trackId;
    pick.onchange = async () => { if (dirty() && !confirm('저장하지 않은 변경을 버리고 다른 서킷을 열까요?')) { pick.value = detail.trackId; return; } await open(Number(pick.value)); };
    const exp1 = el('a', 'btn', '이 서킷 내보내기'); exp1.href = detail ? `/api/circuits/${detail.trackId}/export` : '#';
    const expA = el('a', 'btn', '전체 내보내기'); expA.href = '/api/circuits/export';
    const file = el('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true;
    const imp = el('button', 'btn', '가져오기…'); imp.onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      try {
        const text = await f.text();
        const dry = await api('/import?dry=1', { method: 'POST', headers: W, body: text });
        const bad = dry.results.filter((r) => r.issues.some((i) => i.level === 'error'));
        const msg = dry.results.map((r) => `${r.name ?? '?'}: ${r.issues.length ? r.issues.map((i) => i.message).join(', ') : '문제 없음'}`).join('\n');
        if (!confirm(`${dry.results.length}개 서킷 (${bad.length}개는 오류로 건너뜀)\n${msg}\n\n가져올까요? 같은 서킷의 사용자 편집은 파일 값으로 바뀝니다.`)) return;
        const j = await api('/import', { method: 'POST', headers: W, body: text });
        toastFn(`${j.imported}개 서킷을 가져왔습니다.`);
        await loadList(); await open(detail?.trackId ?? meta.circuits[0]?.trackId);
      } catch (e) { toastFn(e.message, true); }
      file.value = '';
    };
    top.append(el('label', null, '서킷'), pick, exp1, expA, imp, file);
    root.append(top);
    if (!detail) { root.append(el('p', 'note', '아직 배운 서킷이 없습니다. 게임(또는 npm run mock)을 켜고 한 바퀴 이상 달리면 여기에 생깁니다.')); return; }
    // 탭
    const tabs = el('div', 'ce-tabs');
    for (const [id, t] of TABS) { const b = el('button', id === tab ? 'on' : '', t); b.onclick = () => { tab = id; renderAll(); schedulePreview(0); }; tabs.append(b); }
    root.append(tabs);
    // 저장 줄
    const bar = el('div', 'field ce-bar');
    const btn = (t, fn, cls = 'btn') => { const b = el('button', cls, t); b.onclick = fn; bar.append(b); return b; };
    const save_ = btn('저장 (적용)', save, 'btn primary');
    const cancel = btn('취소 (저장된 값으로)', () => { snapshot(); draft = JSON.parse(saved); afterChange(); });
    const undo_ = btn('↶ 되돌리기', () => { if (!undo.length) return; redo.push(JSON.stringify(draft)); draft = JSON.parse(undo.pop()); afterChange(); });
    const redo_ = btn('↷ 다시', () => { if (!redo.length) return; undo.push(JSON.stringify(draft)); draft = JSON.parse(redo.pop()); afterChange(); });
    const reset = el('select');
    for (const [v, t] of [['', '서킷 초기화…'], ['corners', '코너만 기본값으로'], ['directions', '방향 데이터 매핑만 트랙 ID 기준으로'], ['style', '표시 설정만 전역으로'], ['zones', '마샬 구간 이름만'], ['drs', 'DRS만'], ['user', '사용자 편집 전부']]) { const o = el('option', null, t); o.value = v; reset.append(o); }
    reset.onchange = async () => {
      const part = reset.value; reset.value = ''; if (!part) return;
      if (!confirm('저장된 값을 되돌립니다 (되돌리기로 취소할 수 없음). 계속할까요?')) return;
      try { const j = await api(`/${detail.trackId}?part=${part}`, { method: 'DELETE', headers: W }); detail = j.detail; draft = clone(detail.user); saved = JSON.stringify(draft); undo = []; redo = []; renderAll(); schedulePreview(0); toastFn('되돌렸습니다.'); } catch (e) { toastFn(e.message, true); }
    };
    bar.append(reset);
    const state = el('span', 'status'); bar.append(state);
    root.append(bar);
    const grid = el('div', 'ce-grid');
    const panel = el('div', 'ce-panel');
    ui = { ...ui, panel, state, save: save_, cancel, undo: undo_, redo: redo_ };
    grid.append(mapBox(), panel);
    root.append(grid);
    renderPanel(); updateBar(); drawMap();
  }

  addEventListener('keydown', (e) => {
    if (!ui?.root || !document.body.contains(ui.root) || !(e.ctrlKey || e.metaKey) || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); ui.undo?.click(); }
    if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); ui.redo?.click(); }
    if (e.key === 's') { e.preventDefault(); if (dirty()) save(); }
  });

  /** 설정 창 페이지 */
  window.CircuitEditor = {
    page(toast) {
      toastFn = toast;
      const box = el('section', 'box ce');
      box.append(el('h3', null, '서킷 편집기'), el('p', 'note', '트랙맵과 헤일로가 함께 쓰는 서킷 정보(코너 번호·방향·위치, 지도 회전·크기·디자인, 마샬 구간 이름)를 고칩니다. 자동으로 배운 값과 사용자가 고친 값은 따로 저장돼서, 업데이트나 다시 배우기가 사용자 값을 덮어쓰지 않습니다. 단축키: Ctrl+Z 되돌리기, Ctrl+Y 다시, Ctrl+S 저장.'));
      const root = el('div');
      box.append(root);
      ui = { root };
      (async () => {
        try {
          await loadList();
          const first = meta.liveTrackId ?? meta.circuits[0]?.trackId;
          if (first !== undefined && first !== null && meta.circuits.some((c) => c.trackId === first)) await open(first);
          else renderAll();
        } catch (e) { root.textContent = `서킷 정보를 불러오지 못했습니다: ${e.message}`; }
      })();
      return [box];
    },
    /** 전역 표시 설정 칸 정의 (트랙맵 페이지가 쓴다) */
    async fields() { if (!meta) await loadList(); return meta.fields; },
  };
})();
