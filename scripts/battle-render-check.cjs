// 렌더러 쪽 관전 전환 확인 (베타 피드백 2026-12-16 TEST-006·007·008·011).
// 서버(npm run mock)가 8080에서 돌고 있어야 한다. 실제 서버 VM 하나를 받아 배터리 카드만 바꿔 가며 넣고 DOM·화면을 본다.
//   node scripts/battle-render-check.cjs [출력 폴더]
const { chromium } = require('playwright');
const WebSocket = require('ws');
const out = process.argv[2] || '/tmp';
const drv = (pos, first, last, team, color, bat) => ({ position: pos, firstName: first, lastName: last, teamName: team, teamKey: '', teamColor: color, battery: bat, boost: false, overtake: 'available' });
const DUEL = {
  A: { id: 'duel:A', cars: [drv(5, 'Arvid', 'LINDBLAD', 'RACING BULLS', '#6c98ff', 64), drv(6, 'Kimi', 'ANTONELLI', 'MERCEDES-AMG', '#27f4d2', 71)] },
  B: { id: 'duel:B', cars: [drv(15, 'Alexander', 'ALBON', 'WILLIAMS', '#1868db', 22), drv(16, 'Esteban', 'OCON', 'HAAS', '#b6babd', 93)] },
  C: { id: 'duel:C', cars: [drv(10, 'Lewis', 'HAMILTON', 'FERRARI', '#e8002d', 40), drv(11, 'Oscar', 'PIASTRI', 'MCLAREN', '#ff8000', 55)] },
};
(async () => {
  const base = await new Promise((res) => { const ws = new WebSocket('ws://localhost:8080/ws'); ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'vm') { ws.close(); res(m.vm); } }); });
  for (const k of ['battleCard', 'battleForecast', 'driverId', 'halo', 'liveSpeed', 'pitStopTimer', 'scPitLoss', 'sessionInfo', 'topBanner', 'lapsToGo']) base[k] = null;
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await p.addInitScript(() => {
    window.__send = null;
    window.WebSocket = class { constructor() { window.__send = (vm) => this.onmessage && this.onmessage({ data: JSON.stringify({ type: 'vm', vm }) }); setTimeout(() => this.onopen && this.onopen(), 10); } close() {} };
  });
  await p.goto('http://localhost:8080/broadcast/'); await p.waitForTimeout(800);
  const send = (duel, version) => p.evaluate(([vm]) => window.__send(vm), [{ ...base, batteryDuel: duel, context: { instance: 'chk', version, focus: 0 } }]);
  const dom = () => p.evaluate(() => [...document.querySelectorAll('#batteryBar .bb, #batteryDuel .duel')].map((d) => `${d.classList.contains('leaving') ? 'leaving:' : ''}${d.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)}`));
  const shot = (name) => p.screenshot({ path: `${out}/${name}.png`, clip: { x: 380, y: 900, width: 1160, height: 150 } });
  const res = {};
  await send(DUEL.A, 1); await p.waitForTimeout(150); res.enterA = await dom(); await shot('sw-0-A-entering');
  // TEST-006: A 등장 도중 B로 관전 전환
  await send(DUEL.B, 2);
  res.at0 = await dom(); await shot('sw-1-switch-0ms');
  await p.waitForTimeout(120); res.at120 = await dom(); await shot('sw-2-switch-120ms');
  await p.waitForTimeout(300); res.at420 = await dom(); await shot('sw-3-switch-420ms');
  // TEST-008: 이전 컨텍스트(version 1) VM이 늦게 도착
  await send(DUEL.A, 1); await p.waitForTimeout(100); res.stale = await dom(); res.rejected = await p.evaluate(() => window.MINION_STALE_REJECTED ?? 0);
  // TEST-007: B 퇴장 도중 새 배틀 C
  await send(null, 3); await p.waitForTimeout(80); await send(DUEL.C, 3); await p.waitForTimeout(60); res.exitThenC = await dom(); await shot('sw-4-exit-then-C');
  await p.waitForTimeout(500); res.final = await dom(); await shot('sw-5-final');
  console.log(JSON.stringify(res, null, 1));
  const ok = res.at420.length === 1 && res.at420[0].includes('ALBON') && !res.at420.join().includes('LINDBLAD')
    && res.stale.join() === res.at420.join() && res.rejected === 1 && res.final.length === 1 && res.final[0].includes('HAMILTON');
  console.log(ok ? 'OK' : 'FAIL'); await b.close(); process.exit(ok ? 0 : 1);
})();
