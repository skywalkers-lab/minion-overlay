/*
 * 트랙맵 그리기 (방송 화면과 서킷 편집기 공용). 2026-12-16 Track Map & Halo Graphics Enhancement.
 * VM(TrackMapVM)을 SVG로 그리기만 한다. 계산(좌표·코너·깃발 판정·이름표 자리)은 서버(trackMap.ts, trackSituation.ts)에서.
 *
 * 레이어 (아래 → 위): 그림자 · 피트레인 · 트랙 선 · DRS · 섹터 · 출발선 · 방향 · 구간 깃발 · 코너 번호 · 사고 마커 · 차 점 · 이름표 · 깃발 이름 · 상태 배지
 * 크기 토큰(선 두께·점·글자)은 화면 px: CSS 변수 --u (화면 1px = 지도 몇 단위)를 곱해 SVG 단위로 바꾼다.
 * 방송 화면(opt.fit)은 viewBox를 VM.fit(트랙을 385×255 상자에 맞춘 범위)으로, 편집기는 자기 viewBox를 쓰고 --u는 화면 크기로 잰다.
 * 정적 레이어(트랙 형상)는 vm.key가 바뀔 때만 다시 그린다. 깃발·차는 id별로 이어서 갱신 (매 프레임 다시 만들지 않음 = 애니메이션이 처음부터 다시 시작하지 않음).
 */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
    if (parent) parent.append(n);
    return n;
  };
  // Studio에서는 브라우저의 화면 갱신이 아니라 편집 시간이 한 칸 갈 때마다 그린다
  const loop = (cb) => (window.MINION_STUDIO ? window.MINION_STUDIO.loop(cb) : requestAnimationFrame(cb));
  const NEUTRAL_TEXT = { SC: 'SAFETY CAR', VSC: 'VIRTUAL SAFETY CAR', RED: 'RED FLAG', FORMATION: 'FORMATION LAP' };

  function create(container, opt = {}) {
    const root = document.createElement('div');
    root.className = 'tmx';
    const svg = S('svg', { viewBox: '0 0 1000 1000', class: 'tmx-svg' });
    root.append(svg);
    container.append(root);
    const L = {};
    for (const k of ['shadow', 'pit', 'track', 'drs', 'sectors', 'start', 'dir', 'zones', 'flags', 'corners', 'incidents', 'leaders', 'cars', 'labels', 'flagNames', 'extra']) L[k] = S('g', { class: `tmx-${k}` }, svg);
    let u = 1;
    /** 화면 1px = 지도 몇 단위. 방송: VM.upp (지도 상자 = 385×255) / 편집기: viewBox ÷ 화면 크기 (meet) */
    function measureU(m) {
      if (opt.fit && m.upp) return m.upp;
      const vb = svg.viewBox && svg.viewBox.baseVal;
      const cw = svg.clientWidth || root.clientWidth, ch = svg.clientHeight || root.clientHeight;
      if (!vb || !vb.width || !cw || !ch) return u;
      return Math.max(vb.width / cw, vb.height / ch);
    }
    const badge = document.createElement('div');
    badge.className = 'tmx-badge';
    root.append(badge);
    const st = { key: '', cars: new Map(), flags: new Map(), incidents: new Map(), corners: new Map(), revealed: false, lastStyle: '', pts: null, raf: 0 };

    // ── 차 움직임: 트랙 위 차는 랩 진행률(p)로 중심선 위를 따라 보간 (VymaxCore 분석 2026-12-17에서 얻은 방식, 우리 구현).
    //    직선 보간과 달리 코너 안쪽으로 질러가지 않는다. 출발선을 넘을 땐 짧은 쪽으로, 4% 넘게 튀면(되감기·순간 이동) 바로 옮긴다.
    //    피트레인은 월드 좌표, 트랙으로 돌아오면 300ms 동안 선으로 합류.
    const JUMP = 0.04, JOIN_MS = 300, LABEL_EASE_MS = 80;
    /** 진행률 → 지도 좌표 (서버 TrackMapDirector.geometryOf().at과 같은 식: 칸 가운데 = 칸 평균 위치) */
    function atP(p) {
      const P = st.pts, N = P.length;
      const f = (((p % 1) + 1) % 1) * N - 0.5;
      const i = Math.floor(f), t = f - i;
      const a = P[((i % N) + N) % N], b = P[(((i + 1) % N) + N) % N];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    function progressOf(mv, now) { return mv.from + mv.delta * (mv.dur > 0 ? clamp01((now - mv.start) / mv.dur) : 1); }
    function posOf(mv, now) {
      let q;
      if (mv.mode === 'track' && st.pts) q = atP(progressOf(mv, now));
      else { const t = mv.dur > 0 ? clamp01((now - mv.start) / mv.dur) : 1; q = { x: mv.fx + (mv.tx - mv.fx) * t, y: mv.fy + (mv.ty - mv.fy) * t }; }
      if (mv.join) { const jt = clamp01((now - mv.join.start) / JOIN_MS); if (jt >= 1) mv.join = null; else q = { x: mv.join.x + (q.x - mv.join.x) * jt, y: mv.join.y + (q.y - mv.join.y) * jt }; }
      return q;
    }
    function nextMove(d, c, now, dur) {
      const prev = d.mv;
      const cur = prev ? posOf(prev, now) : null;
      if (c.p !== undefined && c.p !== null && st.pts) {
        if (prev && prev.mode === 'track') {
          const fromP = progressOf(prev, now);
          const delta = ((c.p - (((fromP % 1) + 1) % 1) + 2.5) % 1) - 0.5;
          const snap = Math.abs(delta) > JUMP || dur <= 0;
          return { mode: 'track', from: snap ? c.p : fromP, delta: snap ? 0 : delta, start: now, dur, join: prev.join };
        }
        return { mode: 'track', from: c.p, delta: 0, start: now, dur, join: cur ? { x: cur.x, y: cur.y, start: now } : null };
      }
      const far = cur && Math.hypot(cur.x - c.x, cur.y - c.y) > 60 * u;
      const f = cur && !far && dur > 0 ? cur : { x: c.x, y: c.y };
      return { mode: 'world', fx: f.x, fy: f.y, tx: c.x, ty: c.y, start: now, dur, join: null };
    }
    function paint(now) {
      st.raf = 0;
      if (!root.isConnected) return;
      for (const d of st.cars.values()) {
        if (!d.mv) continue;
        const q = posOf(d.mv, now);
        d.g.setAttribute('transform', `translate(${q.x.toFixed(2)} ${q.y.toFixed(2)})`);
        if (d.lo) {
          // 이름표 자리가 바뀌면 튀지 않고 미끄러진다 (약 250ms). 처음 나올 때는 바로 그 자리
          const k = d.at && now > d.at ? 1 - Math.exp(-(now - d.at) / LABEL_EASE_MS) : 1;
          d.at = now;
          d.lo.x += (d.lo.tx - d.lo.x) * k; d.lo.y += (d.lo.ty - d.lo.y) * k;
          const lx = q.x + d.lo.x, ly = q.y + d.lo.y;
          d.lbl.setAttribute('transform', `translate(${lx.toFixed(2)} ${ly.toFixed(2)})`);
          if (d.leadOn) { d.lead.setAttribute('x1', q.x); d.lead.setAttribute('y1', q.y); d.lead.setAttribute('x2', lx); d.lead.setAttribute('y2', ly); }
        }
      }
      st.raf = loop(paint);
    }

    function setStyle(sty) {
      const k = JSON.stringify(sty) + '|' + u;
      if (k === st.lastStyle) return;
      st.lastStyle = k;
      const r = root.style;
      r.setProperty('--u', u);
      r.setProperty('--tm-line', sty.lineColor); r.setProperty('--tm-line-w', sty.lineWidth); r.setProperty('--tm-line-o', sty.lineOpacity);
      r.setProperty('--tm-pit', sty.pitColor); r.setProperty('--tm-marker', sty.markerSize); r.setProperty('--tm-label', sty.labelSize);
      r.setProperty('--tm-corner', sty.cornerSize); r.setProperty('--tm-interp', `${sty.interpolationMs}ms`);
      root.classList.toggle('single', sty.lineStyle === 'single');
      r.setProperty('--tm-yellow', sty.yellowColor); r.setProperty('--tm-yellow-w', sty.yellowWidth); r.setProperty('--tm-yellow-o', sty.yellowOpacity);
      r.setProperty('--tm-yellow-glow', sty.yellowGlow); r.setProperty('--tm-flag-in', `${sty.flagEnterMs}ms`); r.setProperty('--tm-flag-out', `${sty.flagExitMs}ms`);
      root.dataset.highlight = sty.highlight;
      root.classList.toggle('no-corners', !sty.showCorners); root.classList.toggle('no-sectors', !sty.showSectors);
      root.classList.toggle('no-drs', !sty.showDrs); root.classList.toggle('no-dir', !sty.showDirection);
    }

    function drawStatic(m) {
      for (const k of ['shadow', 'pit', 'track', 'drs', 'sectors', 'start', 'dir', 'corners']) L[k].textContent = '';
      st.corners.clear();
      st.pts = m.path.split(' ').map((q) => { const [x, y] = q.split(',').map(Number); return { x, y }; });
      S('polygon', { points: m.path, class: 'tmx-shadow-line' }, L.shadow);
      for (const p of m.pit || []) S('polyline', { points: p, class: 'tmx-pit-line' }, L.pit);
      // 두 줄 도로 (2026 아부다비 실측): 흰 테두리 4px + 어두운 가운데 2~3px + 흰 4px. 가운데 선은 같은 경로를 좁게 한 번 더
      const line = S('polygon', { points: m.path, class: 'tmx-line', pathLength: 1000 }, L.track);
      const inner = S('polygon', { points: m.path, class: 'tmx-line-in', pathLength: 1000 }, L.track);
      for (const d of m.drs || []) S('polyline', { points: d, class: 'tmx-drs-line' }, L.drs);
      for (const s of m.sectors || []) {
        S('circle', { cx: s.x, cy: s.y, r: 4 * u, class: 'tmx-sector-dot' }, L.sectors);
        const t = S('text', { x: s.x + 7 * u, y: s.y - 6 * u, class: 'tmx-sector-txt' }, L.sectors); t.textContent = `S${s.n}`;
      }
      // 출발선: 트랙을 가로지르는 체커 띠 (중계 지도의 결승선 체커 ≈ 8px)
      const sl = m.startLine;
      const ax = sl.x2 - sl.x1, ay = sl.y2 - sl.y1, alen = Math.hypot(ax, ay) || 1;
      const sq = 2.6 * u, cols = Math.max(3, Math.round(alen / sq)), cs = alen / cols;
      const cg = S('g', { class: 'tmx-chequer', transform: `translate(${(sl.x1 + sl.x2) / 2} ${(sl.y1 + sl.y2) / 2}) rotate(${(Math.atan2(ay, ax) * 180) / Math.PI})` }, L.start);
      S('rect', { x: -alen / 2 - 0.6 * u, y: -cs - 0.6 * u, width: alen + 1.2 * u, height: cs * 2 + 1.2 * u, class: 'tmx-chequer-bg' }, cg);
      for (let i = 0; i < cols; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) S('rect', { x: -alen / 2 + i * cs, y: -cs + j * cs, width: cs, height: cs, class: 'tmx-chequer-sq' }, cg);
      if (m.direction) {
        const g = S('g', { transform: `translate(${m.direction.x} ${m.direction.y}) rotate(${m.direction.angle}) scale(${u * 0.5})`, class: 'tmx-arrow' }, L.dir);
        S('path', { d: 'M-14 -12 L10 0 L-14 12 Z' }, g);
      }
      // 코너 번호 (아부다비 실측): 흰 Display Regular 대문자 9~10px. 1번만 'TURN 1' (TURN 작게 + 숫자 크게)
      for (const c of m.corners || []) {
        const g = S('g', { class: `tmx-corner${c.auto ? ' auto' : ''}`, 'data-id': c.id }, L.corners);
        if (c.lead ?? Math.hypot(c.lx - c.x, c.ly - c.y) > 40 * u) S('line', { x1: c.x, y1: c.y, x2: c.lx, y2: c.ly, class: 'tmx-corner-lead' }, g);
        const t = S('text', { x: c.lx, y: c.ly, dy: '.36em', class: `tmx-corner-txt${c.prefix ? ' big' : ''}` }, g);
        if (c.prefix) { const p = S('tspan', { class: 'pre' }, t); p.textContent = `${c.prefix} `; const n = S('tspan', {}, t); n.textContent = c.label; }
        else t.textContent = c.label;
        // 코너 이름 (설정에서 켰을 때, 이름이 여러 코너를 덮으면 처음 코너에만): 번호 아래 작게
        if (c.name) { const nm = S('text', { x: c.lx, y: c.ly, dy: c.prefix ? '1.9em' : '1.5em', class: 'tmx-corner-name' }, g); nm.textContent = String(c.name).toUpperCase(); }
        st.corners.set(c.id, g);
      }
      // 등장: 트랙 선을 출발선부터 그린다 (pathLength 1000)
      if (!st.revealed && m.style && m.style.reveal === 'draw' && !opt.noReveal) { line.classList.add('draw'); inner.classList.add('draw'); }
      if (!st.revealed && m.style && m.style.reveal === 'fade' && !opt.noReveal) root.classList.add('fade-in');
      st.revealed = true;
    }

    function drawFlags(m, now) {
      const seen = new Set();
      for (const f of m.flags || []) {
        seen.add(f.id);
        let d = st.flags.get(f.id);
        if (!d) {
          const g = S('g', { class: `tmx-flag ${f.flag.toLowerCase()} entering` }, L.flags);
          const glow = S('polyline', { class: 'tmx-flag-glow', pathLength: 1000 }, g);
          const ln = S('polyline', { class: 'tmx-flag-line', pathLength: 1000 }, g);
          // 2025 호주 실측: 구간만 두 줄 노랑 (노랑 테두리 + 어두운 갈색 가운데), 끝은 반듯하게
          const lin = S('polyline', { class: 'tmx-flag-in', pathLength: 1000 }, g);
          const name = S('g', { class: `tmx-flag-name ${f.flag.toLowerCase()}` }, L.flagNames);
          const bg = S('rect', { rx: 4 }, name);
          const tx = S('text', {}, name);
          d = { g, glow, ln, lin, name, bg, tx, path: '', label: null, flag: f.flag };
          st.flags.set(f.id, d);
          setTimeout(() => d.g.classList.remove('entering'), 50);
        }
        d.g.classList.remove('leaving');
        if (d.path !== f.path) { d.path = f.path; d.ln.setAttribute('points', f.path); d.lin.setAttribute('points', f.path); d.glow.setAttribute('points', f.path); }
        const label = f.name ? `${f.name}` : '';
        if (d.label !== label) {
          d.label = label; d.tx.textContent = label;
          d.name.style.display = label ? '' : 'none';
          requestAnimationFrame(() => { try { const b = d.tx.getBBox(); d.bg.setAttribute('x', b.x - 5 * u); d.bg.setAttribute('y', b.y - 2 * u); d.bg.setAttribute('width', b.width + 10 * u); d.bg.setAttribute('height', b.height + 4 * u); } catch (e) { /* 숨김 상태 */ } });
        }
        // 이름표는 구간 가운데에서 지도 바깥쪽으로 (지도 가운데 기준). 지도 상자 밖으로 나가면 안쪽으로 당긴다
        const box = opt.fit && m.fit ? m.fit : { x: 0, y: 0, w: 1000, h: 1000 };
        const vx = f.x - (box.x + box.w / 2), vy = f.y - (box.y + box.h / 2), vl = Math.hypot(vx, vy) || 1;
        let nx = f.x + (vx / vl) * 20 * u, ny = f.y + (vy / vl) * 20 * u;
        let hw = 0, hh = 8 * u;
        try { const b = d.tx.getBBox(); hw = b.width / 2 + 5 * u; hh = b.height / 2 + 2 * u; } catch (e) { /* */ }
        nx = Math.min(box.x + box.w - hw, Math.max(box.x + hw, nx)); ny = Math.min(box.y + box.h - hh, Math.max(box.y + hh, ny));
        d.name.setAttribute('transform', `translate(${Math.round(nx)} ${Math.round(ny)})`);
      }
      for (const [id, d] of st.flags) {
        if (seen.has(id) || d.g.classList.contains('leaving')) continue;
        // 해제: 녹색 확인 연출(선택) 후 사라짐. 데이터가 끊긴 경우(stale)는 녹색 없이
        d.g.classList.add('leaving');
        if (m.style && m.style.greenFlash && d.flag === 'YELLOW' && !m.stale) d.g.classList.add('green');
        d.name.classList.add('leaving');
        const ms = (m.style ? m.style.flagExitMs : 500) + (d.g.classList.contains('green') ? 700 : 0);
        setTimeout(() => { if (st.flags.get(id) === d && d.g.classList.contains('leaving')) { d.g.remove(); d.name.remove(); st.flags.delete(id); } }, ms + 50);
      }
      root.classList.toggle('stale', !!m.stale);
      // SC·VSC: 중계 지도는 글자 배지 없이 트랙 전체가 두 줄 노랑 (2026 아부다비 VSC 실측). 배지는 적기만 (지도 전체 색으로는 부족)
      const badgeOn = m.neutral === 'RED' || (m.neutral === 'FORMATION' && !opt.fit);
      const nt = badgeOn ? NEUTRAL_TEXT[m.neutral] : '';
      if (badge.textContent !== nt) { badge.textContent = nt; badge.className = `tmx-badge ${badgeOn ? m.neutral.toLowerCase() + ' on' : ''}`; }
      root.classList.toggle('neutral-red', m.neutral === 'RED');
      root.classList.toggle('neutral-yellow', m.neutral === 'SC' || m.neutral === 'VSC');
    }

    function drawIncidents(m) {
      const seen = new Set();
      for (const i of m.incidents || []) {
        seen.add(i.id);
        let d = st.incidents.get(i.id);
        if (!d) {
          const g = S('g', { class: `tmx-inc${i.estimated ? ' est' : ''}` }, L.incidents);
          S('path', { d: 'M0 -10 L9 6 L-9 6 Z' }, g);
          const t = S('text', { y: 4.5 }, g); t.textContent = i.estimated ? '?' : '!';
          d = { g };
          st.incidents.set(i.id, d);
        }
        d.g.setAttribute('transform', `translate(${i.x} ${i.y - 14 * u}) scale(${u})`);
        d.g.classList.toggle('ended', i.ended);
      }
      for (const [id, d] of st.incidents) if (!seen.has(id)) { d.g.remove(); st.incidents.delete(id); }
    }

    function drawCars(m) {
      const seen = new Set();
      const sty = m.style || {};
      const now = performance.now();
      const dur = typeof sty.interpolationMs === 'number' ? sty.interpolationMs : 120;
      for (const c of m.cars) {
        seen.add(c.carIndex);
        let d = st.cars.get(c.carIndex);
        if (!d) {
          const g = S('g', { class: 'tmx-car' });
          const ring = S('circle', { class: 'tmx-car-ring' }, g);
          const dot = S('circle', { class: 'tmx-car-dot' }, g);
          // 이름표 (아부다비 실측): 검은 상자 + 아래 팀 색 줄 3px, 흰 Display Bold
          const lbl = S('g', { class: 'tmx-lbl off' });
          const lbg = S('rect', { class: 'tmx-lbl-bg' }, lbl);
          const lul = S('rect', { class: 'tmx-lbl-ul' }, lbl);
          const ltx = S('text', {}, lbl);
          const lead = S('line', { class: 'tmx-lead off' });
          d = { g, ring, dot, lbl, lbg, lul, ltx, lead, key: '', text: '' };
          st.cars.set(c.carIndex, d);
          L.leaders.append(lead); L.labels.append(lbl);
        }
        L.cars.append(d.g); // 순서대로 다시 붙여 앞 순위·비추는 차가 위에
        d.mv = nextMove(d, c, now, dur);
        // 차 점 (아부다비 실측): 지름 14~16px, 팀 색 + 팀 색·흰색 반반 섞은 테두리 1~2px
        const r = ((sty.markerSize || 15) / 2) * u;
        const key = `${c.color}|${c.focus}|${c.inPit}|${c.battle}|${c.flying}|${r}`;
        if (key !== d.key) {
          d.key = key;
          d.dot.setAttribute('fill', c.color);
          d.dot.style.stroke = `color-mix(in srgb, ${c.color} 50%, #fff)`;
          d.dot.setAttribute('r', c.inPit ? r * 0.7 : r);
          d.ring.setAttribute('r', r + 3 * u);
          d.g.classList.toggle('focus', c.focus); d.g.classList.toggle('pit', c.inPit); d.g.classList.toggle('battle', !!c.battle);
          d.lbl.classList.toggle('focus', c.focus);
        }
        if (c.focus) L.cars.append(d.g);
        const lb = c.label;
        // 나타남·사라짐은 페이드. 사라지는 동안에는 마지막 자리로 차를 따라간다
        d.lbl.classList.toggle('off', !lb);
        d.leadOn = !!(lb && lb.leader);
        d.lead.classList.toggle('off', !d.leadOn);
        if (lb) {
          const tx = lb.x - c.x, ty = lb.y - c.y;
          if (!d.lo || !d.on) d.lo = { x: tx, y: ty, tx, ty };
          else { d.lo.tx = tx; d.lo.ty = ty; }
        }
        d.on = !!lb;
        if (lb) {
          const tk = `${c.code}|${u}|${sty.labelSize}|${c.color}|${lb.w}`;
          if (d.text !== tk) {
            d.text = tk; d.ltx.textContent = c.code;
            const fs = (sty.labelSize || 24) * u, ul = 3 * u, H = fs;
            // 상자 + 줄의 가운데가 VM 자리. 폭은 서버가 겹침을 계산한 값(lb.w), 높이는 글자 크기 + 3 (trackLabels.ts)
            d.ltx.setAttribute('y', -ul / 2);
            d.lul.setAttribute('fill', c.color);
            const size = () => { try { const b = d.ltx.getBBox(); const W = Math.max(lb.w || 0, b.width + fs * 0.7); d.lbg.setAttribute('x', -W / 2); d.lbg.setAttribute('y', -(H + ul) / 2); d.lbg.setAttribute('width', W); d.lbg.setAttribute('height', H); d.lul.setAttribute('x', -W / 2); d.lul.setAttribute('y', (H + ul) / 2 - ul); d.lul.setAttribute('width', W); d.lul.setAttribute('height', ul); } catch (e) { /* */ } };
            size(); requestAnimationFrame(size);
            // 글꼴이 늦게 오면 글자가 상자보다 넓어질 수 있어 한 번 더 잰다
            if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(size);
          }
        }
      }
      if (!st.raf) st.raf = loop(paint);
      for (const [i, d] of st.cars) if (!seen.has(i)) { d.g.remove(); d.lbl.remove(); d.lead.remove(); st.cars.delete(i); }
    }

    return {
      root, svg, layers: L,
      update(m) {
        if (!m) return;
        if (opt.fit && m.fit) { const vb = `${m.fit.x} ${m.fit.y} ${m.fit.w} ${m.fit.h}`; if (svg.getAttribute('viewBox') !== vb) svg.setAttribute('viewBox', vb); }
        u = Math.round(measureU(m) * 1000) / 1000 || 1;
        if (m.style) setStyle(m.style);
        root.dataset.mode = m.mode || '';
        const key = `${m.key || ''}|${u}|${JSON.stringify(m.startLine)}|${m.path.length}|${JSON.stringify(m.corners || [])}|${JSON.stringify(m.pit || [])}|${JSON.stringify(m.drs || [])}`;
        if (key !== st.key) { st.key = key; drawStatic(m); }
        const cov = new Set(m.coveredCorners || []);
        for (const [id, g] of st.corners) g.classList.toggle('covered', cov.has(id));
        drawFlags(m);
        drawIncidents(m);
        drawCars(m);
      },
      destroy() { if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0; root.remove(); },
    };
  }

  window.MinionTrackMap = { create };
})();
