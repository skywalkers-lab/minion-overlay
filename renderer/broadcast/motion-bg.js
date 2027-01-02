// 방송 그래픽 공용 움직이는 배경 (MotionBg)
//
// 레퍼런스: Renders/Background_Animation.mp4 (1920x1080, 50fps, 20초). 실측:
//   - 진회색(#444) 위 흰 사선 띠. 띠는 모두 x+y=c 꼴(오른쪽 위로 45°)인 화면 끝까지 이어진 직선
//   - 5초(250f) 주기로 같은 안무가 반복된다 (주기마다 약 +5px 어긋남은 무시)
//   - 띠 묶음은 왼쪽 아래 방향으로 0.8px/f(40px/s, 가로 기준) 흐른다
//   - 묶음 B: 띠 4개 (가로 폭 57·57·77·78px, 사이 12–20px), 2·14·18·30f에 차례로 두꺼워지며 생기고 190–235f에 얇아지며 사라짐
//   - 묶음 A: 띠 2개 (36px, 사이 8px), 112·122f에 생겨 다음 주기 50–60f에 머리카락처럼 얇아지며 사라짐
//   - 실제 중계 헤더(Header_F1_leaderboard.mp4)에서는 이 무늬가 약 7% 흰색, 살짝 흐리게 패널 바탕에 깔린다
//
// 로컬 에셋에 /assets/bg/background.mp4 (npm run assets 가 Background_Animation.mp4를 복사)가 있으면 그 영상을 그대로 쓰고,
// 없으면 위 실측값으로 같은 안무를 직접 그린다. 패널마다 작은 캔버스 하나, 매 프레임 한 번에 다시 그린다.
//
// 쓰는 법: CSS 선택자 목록(HOSTS)에 맞는 요소가 생기면 자동으로 붙는다. 요소별 조절은 CSS 변수로
//   --mbg-o (불투명도, 기본 .07), --mbg-shift (무늬 위상 이동 px), --mbg-scale (무늬 크기 배율)
(() => {
  'use strict';
  const HOSTS = [
    '.brand', '.lap', '.mode-title',                      // 타워 헤더·랩 바
    '.lt-head', '.lt-body',                               // 하단 랩 타이머
    '.rc-body', '.ls-body',                               // 랩 결과·드라이버 정보 카드
    '.bc-body', '.du-head', '.du-body', '.bf-bg',         // 드라이버 비교·배틀
    '.tb-fia', '.tb-who', '.tb-red', '.tb-long', '.tb-alert', // 레이스 컨트롤·페널티·경고
    '.ltg', '.pw', '.st', '.si', '.pst-head', '.pst-body',                          // 남은 랩·피트 창·스피드 트랩·세션 정보
  ];
  // 여러 칸으로 된 그래픽은 무늬가 칸을 넘어 이어지게 바깥 상자를 기준으로 삼는다
  const GROUPS = '[data-mbg-group], .tb, .duel, .lt-slot, .rc, .ls, .bc, .pst';
  const FPS = 50, LOOP = 250, V = 0.8; // 실측: 50fps 영상, 250f 주기, 0.8px/f
  const CENTER = 1880;                   // 무늬 묶음 중심의 c(=x+y) 값. 패널 가운데로 이 부분이 지나가게 맞춘다
  const GROW = 40, SHRINK = 40;          // 두꺼워짐·얇아짐 길이 (f)
  // [기준 시각 100f에서의 왼쪽 가장자리 (y=900 줄 x값), 폭, 생김 f, 사라짐 끝 f, 자라는 기준 'r'|'l', 줄어드는 기준]
  const STRIPES = [
    [1018, 57, 14, 215, 'r', 'r'],
    [1087, 57, 30, 235, 'r', 'r'],
    [1185, 77, 2, 190, 'r', 'r'],
    [1278, 78, 18, 222, 'r', 'r'],
    [751, 36, 112, 300, 'r', 'l'],
    [795, 36, 122, 310, 'r', 'l'],
  ];
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

  /** 시각 f(0..LOOP)의 띠 목록: [cLeft, cRight] (c = x+y, 1920x1080 영상 좌표) */
  function stripesAt(f) {
    const out = [];
    for (const [l100, w, b, d, ga, sa] of STRIPES) {
      for (const now of [f, f + LOOP]) { // 앞 주기에서 넘어온 띠(A 묶음)도 본다
        const age = now - b;
        if (age < 0) continue;
        if (now > d) continue;
        const left = l100 + 900 - V * (now - 100);
        const g = ease(age / GROW);
        const s = ease((d - now) / SHRINK);
        let L = left, R = left + w;
        if (g < 1) { if (ga === 'r') L = R - w * g; else R = L + w * g; }
        if (s < 1) { if (sa === 'r') L = R - (R - L) * s; else R = L + (R - L) * s; }
        if (R - L > 0.3) out.push([L, R]);
      }
    }
    return out;
  }

  // 영상 원본: fetch → blob URL (서버가 Range 요청을 안 받아도 반복 재생이 끊기지 않게).
  // Studio에서는 쓰지 않는다: 영상은 정한 시각의 그림을 바로 꺼낼 수 없어서, 같은 안무를 식으로 그린다 (같은 시각 = 같은 무늬)
  const STUDIO = window.MINION_STUDIO ?? null;
  let video = null;
  if (!STUDIO) fetch('/assets/bg/background.mp4').then((r) => (r.ok ? r.blob() : null)).then((blob) => {
    if (!blob || !blob.size) return;
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
    v.src = URL.createObjectURL(blob);
    v.addEventListener('canplay', () => { video = v; document.body.classList.add('has-bg-video'); }, { once: true });
    v.play().catch(() => {});
  }).catch(() => {});

  const hosts = new Set();
  function attach(el) {
    if (el.__mbg) return;
    const c = document.createElement('canvas');
    c.className = 'mbg';
    c.setAttribute('aria-hidden', 'true');
    el.__mbg = c;
    el.classList.add('mbg-host');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.prepend(c);
    hosts.add(el);
  }
  const SEL = HOSTS.join(',');
  function scan(root) {
    if (!(root instanceof Element)) return;
    if (root.matches(SEL)) attach(root);
    for (const el of root.querySelectorAll(SEL)) attach(el);
  }
  const start = () => {
    const root = document.getElementById('canvas') || document.body;
    if (STUDIO) { const frame = (now) => { scan(document.getElementById('canvas')); tick(now); STUDIO.loop(frame, true); }; STUDIO.loop(frame, true); return; }
    scan(root);
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) scan(n); })
      .observe(root, { childList: true, subtree: true });
    requestAnimationFrame(tick);
  };

  const RES = 0.5; // 흐린 무늬라 반 해상도로 그려 늘린다 (실제 중계도 부드러운 가장자리)
  const t0 = STUDIO ? STUDIO.zero : performance.now();
  function tick(now) {
    const sec = (now - t0) / 1000;
    let f = null; // 자체 생성 모드의 현재 프레임
    for (const el of hosts) {
      if (!el.isConnected) { hosts.delete(el); el.__mbg = null; continue; }
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h || !el.getClientRects().length) continue;
      const c = el.__mbg;
      if (c.parentNode !== el) el.prepend(c);
      const cw = Math.max(1, Math.round(w * RES)), ch = Math.max(1, Math.round(h * RES));
      if (c.width !== cw) c.width = cw;
      if (c.height !== ch) c.height = ch;
      const cs = getComputedStyle(el);
      const shift = parseFloat(cs.getPropertyValue('--mbg-shift')) || 0;
      const scale = parseFloat(cs.getPropertyValue('--mbg-scale')) || 1;
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cw, ch);
      // 같은 묶음(GROUPS, 예: 타워 헤더+랩 바, 배너의 FIA·빨간 칸·이름 칸)은 무늬가 이어지게 묶음 기준 좌표를 쓴다
      const grp = el.parentElement && el.parentElement.closest(GROUPS);
      let gx = 0, gy = 0, gw = w, gh = h;
      if (grp) {
        const a = grp.getBoundingClientRect(), r = el.getBoundingClientRect();
        const k = a.width / (grp.offsetWidth || 1) || 1; // 화면 맞춤 배율
        gx = (r.left - a.left) / k; gy = (r.top - a.top) / k; gw = grp.offsetWidth; gh = Math.min(grp.offsetHeight, 240);
      }
      // 패널 좌표 (x,y) ↔ 무늬 좌표: (x+y)/scale + off = c, 묶음 가운데가 무늬 중심에 오도록
      const off = CENTER - (gw + gh) / 2 / scale + (gx + gy) / scale + shift;
      if (video && video.readyState >= 2) {
        // 영상 그대로: 패널 크기만큼 무늬 영역을 잘라 그린다. 회색 바탕은 contrast로 검게 → screen 합성이라 흰 띠만 남는다
        const sw = w / scale, sh = h / scale;
        let sy = Math.max(0, 1080 - sh);
        let sx = off - sy;
        if (sx < 0) { sy = Math.max(0, sy + sx); sx = 0; }
        sx = Math.min(sx, Math.max(0, 1920 - sw));
        g.filter = 'contrast(2.2)';
        g.drawImage(video, sx, sy, Math.min(sw, 1920), Math.min(sh, 1080), 0, 0, cw, ch);
        g.filter = 'none';
      } else {
        if (f === null) f = (sec * FPS) % LOOP;
        g.fillStyle = '#fff';
        // 회전 좌표계: u = (x+y)/√2 가 가로축. 띠 [cL, cR] → u 구간 [(cL-off)/√2, (cR-off)/√2]
        g.setTransform(RES * Math.SQRT1_2, RES * Math.SQRT1_2, -RES * Math.SQRT1_2, RES * Math.SQRT1_2, 0, 0);
        const big = (w + h) * 2;
        for (const [L, R] of stripesAt(f)) {
          const u1 = (L - off) * scale / Math.SQRT2, u2 = (R - off) * scale / Math.SQRT2;
          if (u2 < -10 || u1 > (w + h)) continue;
          g.fillRect(u1, -big, u2 - u1, big * 2);
        }
      }
    }
    if (!STUDIO) requestAnimationFrame(tick);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.MotionBg = { stripesAt, HOSTS };
})();
