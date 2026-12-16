/*
 * 트랙맵 그리기 (방송 화면과 서킷 편집기 공용). 2026-12-16 Track Map & Halo Graphics Enhancement.
 * VM(TrackMapVM)을 SVG로 그리기만 한다. 계산(좌표·코너·깃발 판정·이름표 자리)은 서버(trackMap.ts, trackSituation.ts)에서.
 *
 * 레이어 (아래 → 위): 그림자 · 피트레인 · 트랙 선 · DRS · 섹터 · 출발선 · 방향 · 구간 깃발 · 코너 번호 · 사고 마커 · 차 점 · 이름표 · 깃발 이름 · 상태 배지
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
  const NEUTRAL_TEXT = { SC: 'SAFETY CAR', VSC: 'VIRTUAL SAFETY CAR', RED: 'RED FLAG', FORMATION: 'FORMATION LAP' };

  function create(container, opt = {}) {
    const root = document.createElement('div');
    root.className = 'tmx';
    const svg = S('svg', { viewBox: '0 0 1000 1000', class: 'tmx-svg' });
    root.append(svg);
    container.append(root);
    const L = {};
    for (const k of ['shadow', 'pit', 'track', 'drs', 'sectors', 'start', 'dir', 'zones', 'flags', 'corners', 'incidents', 'leaders', 'cars', 'labels', 'flagNames', 'extra']) L[k] = S('g', { class: `tmx-${k}` }, svg);
    const badge = document.createElement('div');
    badge.className = 'tmx-badge';
    root.append(badge);
    const st = { key: '', cars: new Map(), flags: new Map(), incidents: new Map(), corners: new Map(), revealed: false, lastStyle: '' };

    function setStyle(sty) {
      const k = JSON.stringify(sty);
      if (k === st.lastStyle) return;
      st.lastStyle = k;
      const r = root.style;
      r.setProperty('--tm-line', sty.lineColor); r.setProperty('--tm-line-w', sty.lineWidth); r.setProperty('--tm-line-o', sty.lineOpacity);
      r.setProperty('--tm-pit', sty.pitColor); r.setProperty('--tm-marker', sty.markerSize); r.setProperty('--tm-label', `${sty.labelSize}px`);
      r.setProperty('--tm-corner', `${sty.cornerSize}px`); r.setProperty('--tm-interp', `${sty.interpolationMs}ms`);
      r.setProperty('--tm-yellow', sty.yellowColor); r.setProperty('--tm-yellow-w', sty.yellowWidth); r.setProperty('--tm-yellow-o', sty.yellowOpacity);
      r.setProperty('--tm-yellow-glow', sty.yellowGlow); r.setProperty('--tm-flag-in', `${sty.flagEnterMs}ms`); r.setProperty('--tm-flag-out', `${sty.flagExitMs}ms`);
      root.dataset.highlight = sty.highlight;
      root.classList.toggle('no-corners', !sty.showCorners); root.classList.toggle('no-sectors', !sty.showSectors);
      root.classList.toggle('no-drs', !sty.showDrs); root.classList.toggle('no-dir', !sty.showDirection);
    }

    function drawStatic(m) {
      for (const k of ['shadow', 'pit', 'track', 'drs', 'sectors', 'start', 'dir', 'corners']) L[k].textContent = '';
      st.corners.clear();
      S('polygon', { points: m.path, class: 'tmx-shadow-line' }, L.shadow);
      for (const p of m.pit || []) S('polyline', { points: p, class: 'tmx-pit-line' }, L.pit);
      const line = S('polygon', { points: m.path, class: 'tmx-line', pathLength: 1000 }, L.track);
      for (const d of m.drs || []) S('polyline', { points: d, class: 'tmx-drs-line' }, L.drs);
      for (const s of m.sectors || []) {
        S('circle', { cx: s.x, cy: s.y, r: 9, class: 'tmx-sector-dot' }, L.sectors);
        const t = S('text', { x: s.x + 16, y: s.y - 14, class: 'tmx-sector-txt' }, L.sectors); t.textContent = `S${s.n}`;
      }
      const sl = m.startLine;
      S('line', { x1: sl.x1, y1: sl.y1, x2: sl.x2, y2: sl.y2, class: 'tmx-start-bg' }, L.start);
      S('line', { x1: sl.x1, y1: sl.y1, x2: sl.x2, y2: sl.y2, class: 'tmx-start' }, L.start);
      if (m.direction) {
        const g = S('g', { transform: `translate(${m.direction.x} ${m.direction.y}) rotate(${m.direction.angle})`, class: 'tmx-arrow' }, L.dir);
        S('path', { d: 'M-14 -12 L10 0 L-14 12 Z' }, g);
      }
      for (const c of m.corners || []) {
        const g = S('g', { class: `tmx-corner${c.auto ? ' auto' : ''}`, 'data-id': c.id }, L.corners);
        if (Math.hypot(c.lx - c.x, c.ly - c.y) > 70) S('line', { x1: c.x, y1: c.y, x2: c.lx, y2: c.ly, class: 'tmx-corner-lead' }, g);
        const t = S('text', { x: c.lx, y: c.ly, class: 'tmx-corner-txt' }, g); t.textContent = c.label;
        st.corners.set(c.id, g);
      }
      // 등장: 트랙 선을 출발선부터 그린다 (pathLength 1000)
      if (!st.revealed && m.style && m.style.reveal === 'draw' && !opt.noReveal) { line.classList.add('draw'); }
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
          const name = S('g', { class: `tmx-flag-name ${f.flag.toLowerCase()}` }, L.flagNames);
          const bg = S('rect', { rx: 4 }, name);
          const tx = S('text', {}, name);
          d = { g, glow, ln, name, bg, tx, path: '', label: null, flag: f.flag };
          st.flags.set(f.id, d);
          setTimeout(() => d.g.classList.remove('entering'), 50);
        }
        d.g.classList.remove('leaving');
        if (d.path !== f.path) { d.path = f.path; d.ln.setAttribute('points', f.path); d.glow.setAttribute('points', f.path); }
        const label = f.name ? `${f.name}` : '';
        if (d.label !== label) {
          d.label = label; d.tx.textContent = label;
          d.name.style.display = label ? '' : 'none';
          requestAnimationFrame(() => { try { const b = d.tx.getBBox(); d.bg.setAttribute('x', b.x - 10); d.bg.setAttribute('y', b.y - 5); d.bg.setAttribute('width', b.width + 20); d.bg.setAttribute('height', b.height + 10); } catch (e) { /* 숨김 상태 */ } });
        }
        // 이름표는 구간 가운데에서 지도 바깥쪽으로 (가운데 = 500,500 기준). 지도 상자(0~1000) 밖으로 나가면 안쪽으로 당긴다
        const vx = f.x - 500, vy = f.y - 500, vl = Math.hypot(vx, vy) || 1;
        let nx = f.x + (vx / vl) * 60, ny = f.y + (vy / vl) * 60;
        let hw = 0, hh = 22;
        try { const b = d.tx.getBBox(); hw = b.width / 2 + 10; hh = b.height / 2 + 5; } catch (e) { /* */ }
        nx = Math.min(1000 - hw, Math.max(hw, nx)); ny = Math.min(1000 - hh, Math.max(hh, ny));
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
      const nt = m.neutral ? NEUTRAL_TEXT[m.neutral] : '';
      if (badge.textContent !== nt) { badge.textContent = nt; badge.className = `tmx-badge ${m.neutral ? m.neutral.toLowerCase() + ' on' : ''}`; }
      root.classList.toggle('neutral-red', m.neutral === 'RED');
    }

    function drawIncidents(m) {
      const seen = new Set();
      for (const i of m.incidents || []) {
        seen.add(i.id);
        let d = st.incidents.get(i.id);
        if (!d) {
          const g = S('g', { class: `tmx-inc${i.estimated ? ' est' : ''}` }, L.incidents);
          S('path', { d: 'M0 -30 L27 18 L-27 18 Z' }, g);
          const t = S('text', { y: 12 }, g); t.textContent = i.estimated ? '?' : '!';
          d = { g };
          st.incidents.set(i.id, d);
        }
        d.g.setAttribute('transform', `translate(${i.x} ${i.y - 40})`);
        d.g.classList.toggle('ended', i.ended);
      }
      for (const [id, d] of st.incidents) if (!seen.has(id)) { d.g.remove(); st.incidents.delete(id); }
    }

    function drawCars(m) {
      const seen = new Set();
      const sty = m.style || {};
      for (const c of m.cars) {
        seen.add(c.carIndex);
        let d = st.cars.get(c.carIndex);
        if (!d) {
          const g = S('g', { class: 'tmx-car' });
          const ring = S('circle', { class: 'tmx-car-ring' }, g);
          const dot = S('circle', { class: 'tmx-car-dot' }, g);
          const lbl = S('g', { class: 'tmx-lbl' });
          const lbg = S('rect', { rx: 3 }, lbl);
          const ltx = S('text', {}, lbl);
          const lead = S('line', { class: 'tmx-lead' });
          d = { g, ring, dot, lbl, lbg, ltx, lead, key: '', text: '' };
          st.cars.set(c.carIndex, d);
          L.leaders.append(lead); L.labels.append(lbl);
        }
        L.cars.append(d.g); // 순서대로 다시 붙여 앞 순위·비추는 차가 위에
        d.g.style.transform = `translate(${c.x}px, ${c.y}px)`;
        const r = sty.markerSize || 15;
        const key = `${c.color}|${c.focus}|${c.inPit}|${c.battle}|${c.flying}|${r}`;
        if (key !== d.key) {
          d.key = key;
          d.dot.setAttribute('fill', c.color);
          d.dot.setAttribute('r', c.inPit ? r * 0.7 : r);
          d.ring.setAttribute('r', r + 9);
          d.g.classList.toggle('focus', c.focus); d.g.classList.toggle('pit', c.inPit); d.g.classList.toggle('battle', !!c.battle);
          d.lbl.classList.toggle('focus', c.focus);
        }
        if (c.focus) L.cars.append(d.g);
        const lb = c.label;
        d.lbl.style.display = lb ? '' : 'none';
        d.lead.style.display = lb && lb.leader ? '' : 'none';
        if (lb) {
          if (d.text !== c.code) {
            d.text = c.code; d.ltx.textContent = c.code;
            requestAnimationFrame(() => { try { const b = d.ltx.getBBox(); d.lbg.setAttribute('x', b.x - 6); d.lbg.setAttribute('y', b.y - 2); d.lbg.setAttribute('width', b.width + 12); d.lbg.setAttribute('height', b.height + 4); } catch (e) { /* */ } });
          }
          d.lbl.style.transform = `translate(${lb.x}px, ${lb.y}px)`;
          if (lb.leader) { d.lead.setAttribute('x1', c.x); d.lead.setAttribute('y1', c.y); d.lead.setAttribute('x2', lb.x); d.lead.setAttribute('y2', lb.y); }
        }
      }
      for (const [i, d] of st.cars) if (!seen.has(i)) { d.g.remove(); d.lbl.remove(); d.lead.remove(); st.cars.delete(i); }
    }

    return {
      root, svg, layers: L,
      update(m) {
        if (!m) return;
        if (m.style) setStyle(m.style);
        root.dataset.mode = m.mode || '';
        const key = `${m.key || ''}|${m.path.length}|${JSON.stringify(m.corners || [])}|${JSON.stringify(m.pit || [])}|${JSON.stringify(m.drs || [])}`;
        if (key !== st.key) { st.key = key; drawStatic(m); }
        drawFlags(m);
        drawIncidents(m);
        drawCars(m);
      },
      destroy() { root.remove(); },
    };
  }

  window.MinionTrackMap = { create };
})();
