// ───────── 헤일로 키트: 사용자 참고 디자인 그림에서 고정 배경판과 움직이는 부분을 뽑는다 ─────────
// 사용자가 준 헤일로 디자인 그림(1920×1080, 파란 단색 배경)을 그대로 쓰기 위해, 런타임에 캔버스로
//   1) 움직이는 부분(속도·mph 숫자, BOOST/OVERTAKE, 기어 숫자, RPM 막대, 왼쪽 두 줄 이름, 간격)을 지우고 (띠 접선 방향 보간)
//   2) 스로틀 슬랫·DEPLOY·배터리를 '꺼짐/가득' 기본 상태로 바꾼 뒤
//   3) 파란 배경을 빼서(남색 띠 알파 + 위 장식 알파 분리) 투명 배경판 PNG를 만든다.
// 움직이는 부분은 같은 그림에서 뽑은 조각(스프라이트)과 마스크로 broadcast.js가 그 위에 그린다.
// 그림 파일은 저장소에 넣지 않는다 (assets/local/design/halo-1.png, halo-2.png. npm run assets 로 가져온다).
// 아래 숫자는 모두 참고 그림 1(32c3618e) 좌표. 원 중심 (960,404), 바깥 원 반지름 가로 134·세로 120.
(function () {
  const BG = [0, 162, 231];          // 참고 그림 파란 배경
  const NAVY = [20, 37, 57];         // 띠 남색
  const DIAL = [21, 40, 58];         // 원판·슬랫 칸 바탕
  const SLAT = [59, 80, 99];         // 꺼진 슬랫
  const GREEN = [0, 255, 0];         // 켜진 스로틀 슬랫
  const CAP = [17, 138, 215];        // RECHARGE/DEPLOY 채움, 배터리 채움
  const CAP_DARK = [30, 81, 122];    // 비어 있는 부분
  const LETTER = [106, 229, 252];    // 캡슐 글자
  const ARC_C = [958, 1645];         // 띠 호의 중심 (반지름 1230)
  const RPM_C = [957.8, 1650.5];     // RPM 막대 호의 중심 (반지름 1210, 폭 9~10)
  const CROP = [110, 180, 1810, 790]; // 배경판으로 잘라 쓸 범위 [x0,y0,x1,y1]

  const K = {
    crop: CROP, centre: [960, 404], arcC: ARC_C, rpmC: RPM_C,
    speed: [910, 333, 1009, 375], mph: [918, 438, 1001, 472],
    boost: [906, 382, 1013, 408], ot: [860, 406, 1060, 436],
    batt: { inner: [910, 499, 1007, 524] },
    slatL: [698, 344, 785, 490], slatR: [1135, 344, 1222, 490],
    capL: [758, 330, 850, 494], capR: [1070, 330, 1162, 494],
    rpm: [1338, 494, 1726, 716],
    pair: [172, 535, 460, 716], gap: [385, 455, 502, 538],
    // 기어 글자 (그림 1, 6은 켜진 상태라서 꺼진 6은 그림 2에서 가져온다: 그림 2 = 그림 1 + (6, -166))
    gears: [[1372, 473, 23, 27], [1412, 488, 17, 27], [1454, 507, 22, 26], [1497, 527, 21, 25], [1535, 550, 20, 22],
      [1579, 571, 23, 26], [1621, 602, 22, 20], [1658, 623, 26, 21], [1699, 653, 22, 24]],
    gearOn6: [1617, 599, 30, 28], gearOn4: [1530, 546, 29, 31], ref2Off: [6, -166],
  };

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function imageData(img) {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  }
  const px = (d, W, x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
  const put = (d, W, x, y, c, a = 255) => { const i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a; };

  // 점 P를 A→C 직선에 투영: t, 직선과의 거리
  function proj(P, A, C) {
    const v = sub(C, A), d = sub(P, A); const t = dot(d, v) / dot(v, v);
    const r = [d[0] - t * v[0], d[1] - t * v[1], d[2] - t * v[2]];
    return [t, Math.sqrt(dot(r, r))];
  }
  const offBand = (P) => { const [t, r] = proj(P, BG, NAVY); return r > 12 || t > 1.08; };

  function rectMask(W, H, r, test) {
    const m = new Uint8Array(W * H);
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) if (test(x, y)) m[y * W + x] = 1;
    return m;
  }
  function dilate(m, W, H, n) {
    for (let k = 0; k < n; k++) {
      const o = m.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (o[i]) continue;
        if (o[i - 1] || o[i + 1] || o[i - W] || o[i + W]) m[i] = 1;
      }
    }
    return m;
  }
  // 띠 접선 방향(호 중심에 수직)으로 마스크 바깥 두 점을 찾아 선형 보간
  function inpaint(d, W, H, m, horizontal, arc = ARC_C) {
    const src = d.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!m[y * W + x]) continue;
      let tx = 1, ty = 0;
      if (!horizontal) { const rx = x - arc[0], ry = y - arc[1]; const l = Math.hypot(rx, ry); tx = -ry / l; ty = rx / l; }
      const find = (s) => {
        for (let k = 1; k < 500; k++) {
          const xx = Math.round(x + s * tx * k), yy = Math.round(y + s * ty * k);
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) return null;
          if (!m[yy * W + xx]) return [k, px(src, W, xx, yy)];
        }
        return null;
      };
      const a = find(1), b = find(-1);
      let c;
      if (a && b) { const w = b[0] / (a[0] + b[0]); c = [0, 1, 2].map((j) => a[1][j] * w + b[1][j] * (1 - w)); }
      else c = (a ?? b)?.[1] ?? BG;
      put(d, W, x, y, c.map(Math.round));
    }
  }
  // 한 직선(A→C) 위의 색을 다른 직선(A→C2) 위로 옮긴다 (안티앨리어싱 유지)
  function recolor(d, W, r, A, C, C2, tol = 22) {
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) {
      const P = px(d, W, x, y); const [t, res] = proj(P, A, C);
      if (res > tol || t < 0.02 || t > 1.1) continue;
      const tt = clamp01(t); put(d, W, x, y, [0, 1, 2].map((j) => Math.round(A[j] + tt * (C2[j] - A[j]))));
    }
  }
  function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  // 원본 R 위의 장식을 배경 E 위에서 분리: 주변 5×5에서 배경과 가장 다른 색을 장식 색 F로, 알파 = 투영
  function decomp(R, E, W, x, y) {
    const P = px(R, W, x, y), B = px(E, W, x, y);
    let F = P, best = -1;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const Q = px(R, W, x + dx, y + dy), Bq = px(E, W, x + dx, y + dy); const dd = sub(Q, Bq); const s = dot(dd, dd);
      if (s > best) { best = s; F = Q; }
    }
    const v = sub(F, B); const vv = dot(v, v);
    if (vv < 40) return [P, 0];
    return [F, clamp01(dot(sub(P, B), v) / vv)];
  }
  // 최소 알파 분리: 배경 B 위의 P를 만드는 가장 투명한 색 (밝은 선·글자에 맞다)
  function minUnmix(P, B) {
    let a = 0;
    for (let j = 0; j < 3; j++) a = Math.max(a, P[j] > B[j] ? (P[j] - B[j]) / (255 - B[j] || 1) : (B[j] - P[j]) / (B[j] || 1));
    if (a < 0.004) return [P, 0];
    return [[0, 1, 2].map((j) => Math.max(0, Math.min(255, (P[j] - (1 - a) * B[j]) / a))), Math.min(1, a)];
  }
  function sprite(R, E, W, r) {
    const w = r[2] - r[0], h = r[3] - r[1]; const c = canvasOf(w, h); const g = c.getContext('2d'); const out = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [F, a] = decomp(R, E, W, r[0] + x, r[1] + y);
      const i = (y * w + x) * 4; out.data[i] = F[0]; out.data[i + 1] = F[1]; out.data[i + 2] = F[2]; out.data[i + 3] = Math.round(a * 255);
    }
    g.putImageData(out, 0, 0);
    return { url: c.toDataURL(), x: r[0], y: r[1], w, h };
  }
  function alphaMask(W, r, f) {
    const w = r[2] - r[0], h = r[3] - r[1]; const c = canvasOf(w, h); const g = c.getContext('2d'); const out = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; out.data[i] = out.data[i + 1] = out.data[i + 2] = 255; out.data[i + 3] = Math.round(clamp01(f(r[0] + x, r[1] + y)) * 255);
    }
    g.putImageData(out, 0, 0);
    return { url: c.toDataURL(), x: r[0], y: r[1], w, h };
  }
  // 슬랫 하나하나: 알파 덩어리(어두운 칸막이로 나뉨)마다 마스크, 아래 칸부터
  function slatSet(W, r, f) {
    const w = r[2] - r[0], h = r[3] - r[1]; const A = new Float32Array(w * h); const lab = new Int32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) A[y * w + x] = clamp01(f(r[0] + x, r[1] + y));
    const boxes = [];
    for (let i = 0; i < w * h; i++) {
      if (A[i] < 0.35 || lab[i]) continue;
      const id = boxes.length + 1; const st = [i]; lab[i] = id; let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      while (st.length) {
        const j = st.pop(); n++; const x = j % w, y = (j / w) | 0;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const k of [j - 1, j + 1, j - w, j + w]) if (k >= 0 && k < w * h && !lab[k] && A[k] >= 0.35 && Math.abs((k % w) - x) <= 1) { lab[k] = id; st.push(k); }
      }
      boxes.push({ id, n, x0, y0, x1, y1 });
    }
    // 가장자리 반투명 화소는 가장 가까운 덩어리에 붙인다
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (lab[i] || A[i] <= 0.02) continue;
      for (const k of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (k >= 0 && k < w * h && lab[k] > 0) { lab[i] = -lab[k]; break; }
    }
    return boxes.filter((b) => b.n > 150 && b.y1 - b.y0 < 26).sort((a, b) => b.y0 - a.y0).map((b) => {
      const rr = [r[0] + b.x0 - 1, r[1] + b.y0 - 1, r[0] + b.x1 + 2, r[1] + b.y1 + 2];
      return alphaMask(W, rr, (x, y) => { const i = (y - r[1]) * w + (x - r[0]); return Math.abs(lab[i]) === b.id ? A[i] : 0; });
    });
  }
  const rectOf = (b, pad = 3) => [b[0] - pad, b[1] - pad, b[0] + b[2] + pad, b[1] + b[3] + pad];

  // 배경판: 띠 알파(남색 위 투영, 장식을 지운 판에서) + 위 장식 분리. opaque(x,y)인 곳의 장식은 불투명으로 본다
  function makePlate(E, W, H, crop, arc, opaque) {
    const [x0, y0, x1, y1] = crop; const pw = x1 - x0, ph = y1 - y0;
    const E2 = E.slice(); const mAll = new Uint8Array(W * H);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (offBand(px(E, W, x, y))) mAll[y * W + x] = 1;
    dilate(mAll, W, H, 1); inpaint(E2, W, H, mAll, false, arc);
    const pc = canvasOf(pw, ph); const pg = pc.getContext('2d'); const out = pg.createImageData(pw, ph);
    const nb = sub(NAVY, BG); const nn = dot(nb, nb);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const B2 = px(E2, W, x, y);
      const A = clamp01(dot(sub(B2, BG), nb) / nn);
      const P = px(E, W, x, y);
      let col, al;
      if (A > 0.985) { col = P; al = 1; }
      else if (!mAll[y * W + x]) { col = NAVY; al = A; }
      else {
        // 불투명 장식(원 테두리 등)은 주변 색 기준, 나머지(가이드 선, 띠 가장자리 흐린 선, 글자)는 최소 알파
        let [F, a2] = opaque(x, y) ? decomp(E, E2, W, x, y) : minUnmix(P, B2);
        // 최소 알파가 파란 기 도는 선에서 주황 테두리를 만들면, 흰 선이 반투명하게 얹힌 것으로 본다
        const chroma = (c) => Math.max(...c) - Math.min(...c);
        if (!opaque(x, y) && chroma(F) > chroma(P) + 60 && F[0] > F[2] && P[2] > P[0]) {
          let num = 0, den = 0; for (let j = 0; j < 3; j++) { const w = 255 - B2[j]; num += (P[j] - B2[j]) * w; den += w * w; }
          a2 = clamp01(den > 0 ? num / den : 0); F = [255, 255, 255];
        }
        al = a2 + A * (1 - a2);
        col = al > 0 ? [0, 1, 2].map((j) => (F[j] * a2 + NAVY[j] * A * (1 - a2)) / al) : NAVY;
      }
      const i = ((y - y0) * pw + (x - x0)) * 4;
      out.data[i] = col[0]; out.data[i + 1] = col[1]; out.data[i + 2] = col[2]; out.data[i + 3] = Math.round(al * 255);
    }
    return { out, canvas: pc, x: x0, y: y0, w: pw, h: ph };
  }
  function finish(pl) { pl.canvas.getContext('2d').putImageData(pl.out, 0, 0); return { url: pl.canvas.toDataURL(), x: pl.x, y: pl.y, w: pl.w, h: pl.h, out: pl.out }; }

  const finishPlate = (...a) => finish(makePlate(...a));
  function build(img1, img2) {
    const id1 = imageData(img1); const W = id1.width, H = id1.height;
    const R = id1.data; const E = R.slice();
    // ── 1) 움직이는 부분 지우기 ──
    const near = (P, C, t) => Math.max(Math.abs(P[0] - C[0]), Math.abs(P[1] - C[1]), Math.abs(P[2] - C[2])) < t;
    const notDial = (x, y) => !near(px(R, W, x, y), DIAL, 8);
    const mDial = new Uint8Array(W * H);
    for (const r of [K.speed, K.mph, K.boost, K.ot]) {
      const m = rectMask(W, H, r, notDial); for (let i = 0; i < m.length; i++) if (m[i]) mDial[i] = 1;
    }
    // BOOST/OVERTAKE 칸은 줄무늬와 붙어 있어 칸 사각형 전체를 원판 색으로
    for (const r of [K.boost, K.ot]) for (let y = r[1]; y < r[3]; y++) for (let x = r[0] + 2; x < r[2] - 2; x++) mDial[y * W + x] = 1;
    dilate(mDial, W, H, 1); inpaint(E, W, H, mDial, true);
    const mBand = new Uint8Array(W * H);
    const add = (m) => { for (let i = 0; i < m.length; i++) if (m[i]) mBand[i] = 1; };
    // 왼쪽 두 줄·간격: 띠 안쪽 흐린 선(왼쪽 아래)은 남긴다
    const lineY = (x) => 668 - (x - 322) * (123 / 358);
    add(rectMask(W, H, K.pair, (x, y) => (x < 322 || y < lineY(x) - 7) && offBand(px(R, W, x, y))));
    add(rectMask(W, H, K.gap, (x, y) => offBand(px(R, W, x, y))));
    // 기어 숫자 (밝은 회색·흰색)
    for (const b of [...K.gears, K.gearOn6]) add(rectMask(W, H, rectOf(b, 2), (x, y) => offBand(px(R, W, x, y))));
    // RPM 막대 (주황 + 남은 부분 진회색)
    const isBar = (P) => (P[0] > 120 && P[2] < 110 && P[1] < 175 && P[0] - P[2] > 60) || near(P, [38, 38, 38], 16);
    const mBar = dilate(rectMask(W, H, K.rpm, (x, y) => isBar(px(R, W, x, y))), W, H, 2);
    add(mBar);
    dilate(mBand, W, H, 2);
    inpaint(E, W, H, mBand, false);
    // ── 2) 기본 상태: 스로틀 슬랫 꺼짐, DEPLOY·배터리 가득 ──
    recolor(E, W, K.slatR, DIAL, GREEN, SLAT, 40);
    recolor(E, W, K.capR, CAP, CAP_DARK, CAP, 14);
    recolor(E, W, K.capL, CAP, CAP_DARK, CAP, 14);
    recolor(E, W, K.batt.inner, CAP, CAP_DARK, CAP, 14);

    // ── 3) 배경판 ──
    const plate = finishPlate(E, W, H, CROP, ARC_C, (x, y) => (x > 812 && x < 1108 && y < 335) || (x > 830 && x < 1090 && y > 468 && y < 536));

    // ── 4) 조각과 마스크 ──
    const kit = { K, plate };
    kit.boost = sprite(R, E, W, K.boost);
    kit.ot = sprite(R, E, W, K.ot);
    kit.gears = K.gears.map((b, i) => (i === 6 ? null : sprite(R, E, W, rectOf(b))));
    kit.gearOn = { 6: sprite(R, E, W, rectOf(K.gearOn6)) };
    if (img2) {
      // 그림 2: 꺼진 6, 켜진 4 (그림 1 좌표로 옮김)
      const id2 = imageData(img2); const R2 = id2.data; const E2b = R2.slice(); const [ox, oy] = K.ref2Off;
      const m2 = new Uint8Array(W * H);
      for (const b of [K.gears[6], K.gearOn4]) {
        const r = rectOf([b[0] + ox, b[1] + oy, b[2], b[3]], 2);
        const mm = rectMask(W, H, r, (x, y) => offBand(px(R2, W, x, y))); for (let i = 0; i < mm.length; i++) if (mm[i]) m2[i] = 1;
      }
      dilate(m2, W, H, 2); inpaint(E2b, W, H, m2, false);
      const shift = (s) => ({ ...s, x: s.x - ox, y: s.y - oy });
      const g6 = K.gears[6]; kit.gears[6] = shift(sprite(R2, E2b, W, rectOf([g6[0] + ox, g6[1] + oy, g6[2], g6[3]])));
      const g4 = K.gearOn4; kit.gearOn[4] = shift(sprite(R2, E2b, W, rectOf([g4[0] + ox, g4[1] + oy, g4[2], g4[3]])));
    }
    // 슬랫 마스크 (꺼진 회색 위에 켜진 색을 칠할 곳)
    const slatA = (x, y) => { const [t, r] = proj(px(E, W, x, y), DIAL, SLAT); return r < 16 ? t : 0; };
    kit.slatL = slatSet(W, K.slatL, slatA);
    kit.slatR = slatSet(W, K.slatR, slatA);
    // 캡슐 안쪽 (글자 제외): 파랑→글자색 투영의 나머지
    const capA = (x, y) => { const [t, r] = proj(px(E, W, x, y), CAP, LETTER); return r < 22 ? 1 - t : 0; };
    kit.capL = alphaMask(W, K.capL, capA);
    kit.capR = alphaMask(W, K.capR, capA);
    // RPM 막대 모양: 지운 배경 E 대비 원본 R의 장식 알파
    // 막대 안쪽은 호(중심 RPM_C, 반지름 1210, 폭 9)로 채우고, 가장자리는 그림에서 뽑은 알파
    if (img2) kit.lower = buildLower(img2, plate);
    delete plate.out;
    kit.rpm = alphaMask(W, K.rpm, (x, y) => {
      const a = mBar[y * W + x] ? decomp(R, E, W, x, y)[1] : 0;
      const d = Math.hypot(x - RPM_C[0], y - RPM_C[1]) - 1210; const ang = Math.atan2(x - RPM_C[0], RPM_C[1] - y) * 180 / Math.PI;
      return Math.abs(d) <= 3 && ang > 19.3 && ang < 38.5 ? 1 : a;
    });
    return kit;
  }

  // ── 아래쪽 호 (그림 2의 아래 절반): 그림 2 좌표 그대로. 그림 1 좌표로는 (-6, +166) ──
  const K2 = {
    crop: [60, 488, 1905, 1078], arcC: [983, 1930], dashC: [980, 2059], dashR: 1302,
    // AERO 위 막대: 왼쪽 끝 -33.43°, 오른쪽 끝 -16.96° (띠 호 중심 기준, 위 0° 시계 방향)
    aeroBar: [255, 690, 625, 925], aeroA: [-33.43, -16.96],
    pct: [405, 738, 500, 810], map: [712, 594, 896, 720], gap: [1018, 622, 1236, 690], time: [1514, 722, 1690, 824],
    marker: [846, 750, 879, 776],
    // 진행 막대 눈금: 왼쪽 끝, S1|S2, S2|S3, 오른쪽 끝 (x)
    dashX: [687, 881, 1078, 1272],
    // 점선 칸 (그림 2 실측): 섹터마다 6칸, 칸 폭 28px. [첫 칸 왼쪽 끝, 마지막 칸 오른쪽 끝]
    miniX: [[687, 877], [886, 1074], [1082, 1272]], miniW: 28,
    sectors: [[1345, 676, 1492, 746], [1328, 726, 1478, 798], [1314, 774, 1464, 848]],
    // 아래(AERO) 칸: 채우기 시작점과 범위 (그림 2 실측, 칸 바깥 테두리 x 297–628, y 752–928)
    drsSeed: [550, 800], drsRect: [240, 680, 660, 950],
  };
  const BAR = [38, 38, 38], RED = [255, 72, 0], BAR_LINE = [98, 115, 150], AERO_GREY = [128, 128, 128];
  function buildLower(img2, upper) {
    const id = imageData(img2); const W = id.width, H = id.height; const R = id.data; const E = R.slice();
    const reddish = (P) => P[0] - P[2] > 60 && P[1] < 150;
    const yellowish = (P) => P[0] - P[2] > 40 && P[1] > 60;
    const m = new Uint8Array(W * H);
    const add = (mm) => { for (let i = 0; i < mm.length; i++) if (mm[i]) m[i] = 1; };
    add(dilate(rectMask(W, H, K2.pct, (x, y) => reddish(px(R, W, x, y))), W, H, 2));
    add(dilate(rectMask(W, H, K2.map, (x, y) => { const P = px(R, W, x, y); return offBand(P) || Math.max(...P) < 40; }), W, H, 2));
    add(dilate(rectMask(W, H, K2.gap, (x, y) => yellowish(px(R, W, x, y))), W, H, 1));
    add(dilate(rectMask(W, H, K2.time, (x, y) => { const P = px(R, W, x, y); return P[0] - P[2] > 20 && P[1] > 40; }), W, H, 3));
    // 구간 이름 (SECTOR 1·2·3): 글자 알파를 마스크로 남기고 판에서는 지운다 (색은 렌더러가: 지금 구간 노랑, 나머지 흰색)
    const isLabel = (P) => Math.max(P[0], P[1]) > 110 && (P[0] - P[2] > 40 || Math.min(...P) > 110);
    const mLab = new Uint8Array(W * H);
    const guideY = (x) => 620 + (x - 1355) * 0.411; // 오른쪽 위 가이드 선은 남긴다
    for (const r of K2.sectors) { const mm = rectMask(W, H, r, (x, y) => y > guideY(x) + 6 && isLabel(px(R, W, x, y))); for (let i = 0; i < mm.length; i++) if (mm[i]) mLab[i] = 1; }
    dilate(mLab, W, H, 1);
    // 판에서 지울 때는 글자 가장자리(어두운 노랑·회색 안티앨리어싱)까지 넓게: 남으면 흰 글자 끝에 노란 테가 보였다 (사용자 2026-12-12)
    const isFringe = (P) => (P[0] - P[2] > 25 && P[1] > 45) || (Math.min(...P) > 62 && Math.max(...P) - Math.min(...P) < 28);
    const mErase = new Uint8Array(W * H);
    for (const r of K2.sectors) { const mm = rectMask(W, H, r, (x, y) => y > guideY(x) + 4 && isFringe(px(R, W, x, y))); for (let i = 0; i < mm.length; i++) if (mm[i]) mErase[i] = 1; }
    add(dilate(mErase, W, H, 2)); add(mLab);
    // 위쪽 호에서 넘어온 글자·선(3 NOR, 8, 15, RPM 끝, 흐린 선)은 지운다
    add(dilate(rectMask(W, H, [150, 488, 430, 640], (x, y) => offBand(px(R, W, x, y))), W, H, 2));
    add(dilate(rectMask(W, H, [1480, 488, 1830, 610], (x, y) => offBand(px(R, W, x, y))), W, H, 2));
    inpaint(E, W, H, m, false, K2.arcC);
    // 노란 위치 표시 밑의 점선: 한 칸(33px) 왼쪽 점선을 호를 따라 돌려 복사
    const ang = -33 / K2.dashR; const [cx, cy] = K2.dashC; const ca = Math.cos(ang), sa = Math.sin(ang);
    const mk = dilate(rectMask(W, H, K2.marker, (x, y) => yellowish(px(R, W, x, y))), W, H, 1);
    const src = E.slice();
    for (let y = K2.marker[1] - 1; y < K2.marker[3] + 1; y++) for (let x = K2.marker[0] - 1; x < K2.marker[2] + 1; x++) {
      if (!mk[y * W + x]) continue;
      const dx = x - cx, dy = y - cy; const sx = Math.round(cx + dx * ca - dy * sa), sy = Math.round(cy + dx * sa + dy * ca);
      put(E, W, x, y, px(src, W, sx, sy));
    }
    // AERO 막대: 빨간 채움 → 빈 막대
    recolor(E, W, K2.aeroBar, BAR, RED, BAR, 30);
    recolor(E, W, [255, 790, 380, 925], BAR_LINE, RED, BAR, 14); // 채움과 테두리 사이 안티앨리어싱 (AERO 글자는 건드리지 않게 채움 근처만)
    const pl = makePlate(E, W, H, K2.crop, K2.arcC, () => false);
    // 위쪽 호와 겹치는 곳: 그림 2에는 위쪽 띠의 흐린 끝도 들어 있으니, 위쪽 배경판 알파만큼 빼서 두 번 어두워지지 않게
    // (그림 2 좌표 + (-6, +166) = 그림 1 좌표)
    if (upper && false) { // 2026-12-12: 아래 호만 보이는 모드가 되어 위쪽과 겹칠 일이 없다 (빼면 구멍이 났다)
      const uo = upper.out.data, lo = pl.out.data;
      for (let y = pl.y; y < pl.y + pl.h; y++) for (let x = pl.x; x < pl.x + pl.w; x++) {
        const ux = x - 6 - upper.x, uy = y + 166 - upper.y;
        if (ux < 0 || uy < 0 || ux >= upper.w || uy >= upper.h) continue;
        const ui = (uy * upper.w + ux) * 4, li = ((y - pl.y) * pl.w + (x - pl.x)) * 4;
        const a1 = uo[ui + 3] / 255; if (a1 <= 0) continue;
        const isNavy = (d, i) => Math.abs(d[i] - NAVY[0]) < 6 && Math.abs(d[i + 1] - NAVY[1]) < 6 && Math.abs(d[i + 2] - NAVY[2]) < 6;
        if (!isNavy(lo, li) || !isNavy(uo, ui)) continue;
        const a2 = lo[li + 3] / 255; lo[li + 3] = Math.round(clamp01(a1 >= 0.999 ? 0 : (a2 - a1) / (1 - a1)) * 255);
      }
    }
    // 위쪽 호 쪽(띠 호 중심 반지름 1438 밖)은 투명: 렌더러의 clip-path와 같은 원. 그림 2 위쪽의 팀 로고 조각이 배경판에 남지 않게
    for (let y = pl.y; y < pl.y + pl.h; y++) for (let x = pl.x; x < pl.x + pl.w; x++) {
      if (Math.hypot(x - K2.arcC[0], y - K2.arcC[1]) > 1438) pl.out.data[((y - pl.y) * pl.w + (x - pl.x)) * 4 + 3] = 0;
    }
    const plate = finish(pl);
    // 줄 칸이 서로 겹쳐서(위 줄 '2'가 아래 칸에 걸침) 한 글자가 두 줄 색을 받았다 → 글자 기울기(20°) 방향 수직 좌표로 줄을 정한다
    const sn = Math.sin(20 * Math.PI / 180), cs = Math.cos(20 * Math.PI / 180);
    const nOf = (x, y) => -sn * x + cs * y;
    const rowN = K2.sectors.map((r) => nOf((r[0] + r[2]) / 2, (r[1] + r[3]) / 2));
    const rowOf = (x, y) => { const n = nOf(x, y); let b = 0; for (let k = 1; k < rowN.length; k++) if (Math.abs(n - rowN[k]) < Math.abs(n - rowN[b])) b = k; return b; };
    const lab = K2.sectors.map((r, k) => alphaMask(W, r, (x, y) => (mLab[y * W + x] && rowOf(x, y) === k ? decomp(R, E, W, x, y)[1] : 0)));
    // 위 막대만 (띠 호 중심에서 반지름 1250~1301. 아래 AERO 막대는 1200~1236)
    const aero = alphaMask(W, K2.aeroBar, (x, y) => { const rr = Math.hypot(x - K2.arcC[0], y - K2.arcC[1]); if (rr < 1250 || rr > 1301) return 0; const [t, r] = proj(px(E, W, x, y), BAR_LINE, BAR); return r < 10 ? t : 0; });
    // 2025 규정(DRS) 칸 (사용자 2026-12-17 그림): AERO 글자를 지운 조각(patch)을 덮고, 아래 막대 안쪽만 초록으로 채운다
    const isWord = (P) => Math.min(...P) > 60 && Math.max(...P) - Math.min(...P) < 25;
    const mWord = dilate(rectMask(W, H, K2.aeroBar, (x, y) => { const rr = Math.hypot(x - K2.arcC[0], y - K2.arcC[1]); return rr > 1185 && rr < 1250 && isWord(px(E, W, x, y)); }), W, H, 2);
    let wx0 = W, wy0 = H, wx1 = 0, wy1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mWord[y * W + x]) { if (x < wx0) wx0 = x; if (x > wx1) wx1 = x; if (y < wy0) wy0 = y; if (y > wy1) wy1 = y; }
    const E2 = E.slice(); inpaint(E2, W, H, mWord, false, K2.arcC);
    let drsPatch = null;
    if (wx1 > wx0) { // 글자 자리만 덮는다 (사각형 전체를 덮으면 반투명 띠가 두 번 겹쳐 밝은 네모가 보였다)
      const pp = makePlate(E2, W, H, [wx0 - 2, wy0 - 2, wx1 + 3, wy1 + 3], K2.arcC, () => false);
      for (let y = pp.y; y < pp.y + pp.h; y++) for (let x = pp.x; x < pp.x + pp.w; x++) {
        const i = ((y - pp.y) * pp.w + (x - pp.x)) * 4 + 3;
        pp.out.data[i] = mWord[y * W + x] ? Math.max(pp.out.data[i], 250) : 0;
      }
      drsPatch = finish(pp);
    }
    // 초록 칸 = 아래 막대 안쪽 전체: 칸 안의 한 점에서 어두운 회색(BAR)을 따라 채운다 (사용자 2026-12-17: 반지름 띠로 자르면 칸과 어긋났다).
    // 테두리 선(BAR_LINE)과 섞인 가장자리 한 줄은 섞인 정도만큼 반투명
    const fill = new Uint8Array(W * H); const [fx0, fy0, fx1, fy1] = K2.drsRect;
    const inCell = (x, y) => { const P = px(E2, W, x, y); return Math.max(...P) - Math.min(...P) < 25 && Math.max(...P) < 70; };
    const q = [K2.drsSeed[1] * W + K2.drsSeed[0]]; fill[q[0]] = 1;
    while (q.length) {
      const i = q.pop(); const x = i % W, y = (i - x) / W;
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        const X = j % W, Y = (j - X) / W;
        if (fill[j] || X < fx0 || X >= fx1 || Y < fy0 || Y >= fy1 || Math.abs(X - x) > 1 || !inCell(X, Y)) continue;
        fill[j] = 1; q.push(j);
      }
    }
    const drs = alphaMask(W, K2.drsRect, (x, y) => {
      const i = y * W + x; if (fill[i]) return 1;
      if (!(fill[i - 1] || fill[i + 1] || fill[i - W] || fill[i + W])) return 0;
      const [t, r] = proj(px(E2, W, x, y), BAR_LINE, BAR); return r < 14 ? clamp01(t) : 0;
    });
    // AERO 글자 모양 (2026 SM 모드: 초록 칸 위에 흰 글자로)
    const word = alphaMask(W, K2.aeroBar, (x, y) => { if (!mWord[y * W + x]) return 0; const [t, r] = proj(px(E, W, x, y), BAR, AERO_GREY); return r < 14 ? clamp01(t) : 0; });
    return { K: K2, plate, lab, aero, drs, drsPatch, word };
  }

  // 디자인 그림을 넣지 않았으면 앱에 내장된 기본 키트 (사용자 2026-12-17: 같은 디자인에서 뽑은 배경판·조각, 팀 로고·움직이는 숫자는 지운 것)
  // halo-default.json 은 scripts/halo-default.cjs 로 만든다. 좌표표(K)는 코드 쪽 값을 쓴다
  async function builtIn() {
    try {
      const r = await fetch('/broadcast/halo-default.json'); if (!r.ok) return null;
      const kit = await r.json(); kit.K = K; if (kit.lower) kit.lower.K = K2; kit.builtIn = true; return kit;
    } catch { return null; }
  }
  /** 키트를 내장용 JSON으로 (계산 중간값 out·canvas는 뺀다) */
  const serialize = (kit) => JSON.stringify(kit, (k, v) => (k === 'out' || k === 'canvas' || k === 'K' || k === 'ms' ? undefined : v));
  const load = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  let pending = null;
  window.HaloKit = {
    K,
    serialize,
    /** 그림 두 장으로 키트를 바로 만든다 (내장 JSON 만들기용) */
    async fromUrls(u1, u2) { const [a, b] = await Promise.all([load(u1), load(u2)]); return a ? build(a, b) : null; },
    /** 디자인 그림이 있으면 키트를 만든다 (없으면 null → 예전 CSS 헤일로) */
    get() {
      if (!pending) pending = Promise.all([load('/assets/design/halo-1.png'), load('/assets/design/halo-2.png')])
        .then(([a, b]) => { if (!a) return builtIn(); const t = performance.now(); const kit = build(a, b); kit.ms = Math.round(performance.now() - t); return kit; })
        .catch((e) => { console.error('halo kit', e); return null; });
      return pending;
    },
  };
})();
