// 인게임 오버레이: 게임 화면 위에 방송 그래픽을 투명하게 겹쳐 띄우는 창 (플레이어가 직접 보는 용도).
// 게임 메모리·프로세스에 손대지 않는다. 별도 창이 항상 위에 떠 있을 뿐이라, 게임은 '테두리 없는 창 모드'여야 보인다.
//
//   npm run ingame                       오버레이 서버(npm start)도 같이 켠다
//   npm run ingame -- --no-server        이미 npm start가 떠 있을 때
//   npm run ingame -- --display 2        두 번째 모니터에 띄우기 (1부터)
//   npm run ingame -- --url http://192.168.0.10:8080/broadcast/   다른 PC에서 도는 서버 보기
//
// 단축키 (게임 중에도 동작)
//   Ctrl+Alt+O  오버레이 보이기/숨기기
//   Ctrl+Alt+T  타워 보이기/숨기기 (등장·퇴장 애니메이션)
//   Ctrl+Alt+H  온보드(헤일로 HUD) 켜기/끄기
//   Ctrl+Alt+P  피트 창 카드 띄우기
//   Ctrl+Alt+S  섹터 최고 기록 패널 띄우기 (연습·퀄리, 7초)
//   Ctrl+Alt+Q  종료
const { app, BrowserWindow, globalShortcut, screen } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const WebSocket = require('ws');

const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);

const httpPort = Number(arg('http-port', '8080'));
const udpPort = arg('udp-port', null);
const url = arg('url', `http://localhost:${httpPort}/broadcast/`);
const wsUrl = url.replace(/^http/, 'ws').replace(/\/broadcast\/?.*$/, '/ws');
const displayNo = Number(arg('display', '0'));
const root = path.resolve(__dirname, '..');

let server = null;
let win = null;
let shown = true;
let towerOn = true;
let onboard = false;
let onboardStyle = 'halo';

function ping() {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(800, () => { req.destroy(); resolve(false); });
  });
}

async function ensureServer() {
  if (flag('no-server') || arg('url', null)) return;
  if (await ping()) { console.log('[ingame] 이미 떠 있는 오버레이 서버를 씁니다'); return; }
  const extra = ['--http-port', String(httpPort)];
  if (udpPort) extra.push('--udp-port', udpPort);
  console.log('[ingame] 오버레이 서버 시작 (npm start)');
  server = spawn('npx', ['tsx', 'src/main.ts', 'live', ...extra], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  server.on('exit', (code) => { console.log(`[ingame] 서버 종료 (${code})`); server = null; });
}

async function waitServer() {
  for (let i = 0; i < 60; i++) { if (await ping()) return true; await new Promise((r) => setTimeout(r, 500)); }
  return false;
}

/** 운영 화면과 같은 조작 메시지를 서버로 보낸다 */
function control(msg) {
  const ws = new WebSocket(wsUrl);
  ws.on('open', () => { ws.send(JSON.stringify(msg)); setTimeout(() => ws.close(), 200); });
  ws.on('error', (e) => console.log('[ingame] 조작 전송 실패:', e.message));
}

function pickDisplay() {
  const all = screen.getAllDisplays();
  if (displayNo >= 1 && all[displayNo - 1]) return all[displayNo - 1];
  return screen.getPrimaryDisplay();
}

async function createWindow() {
  const d = pickDisplay();
  const { x, y, width, height } = d.bounds;
  win = new BrowserWindow({
    x, y, width, height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: { backgroundThrottling: false },
  });
  // 전체 화면(테두리 없는) 게임 위에도 뜨도록 가장 높은 단계, 마우스 클릭은 게임으로 통과
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  await waitServer();
  await win.loadURL(url);
  win.showInactive();
  // 점검용: --shot <png> 이면 몇 초 뒤 창 화면을 저장하고 끝낸다
  const shot = arg('shot', null);
  if (shot) setTimeout(async () => { require('node:fs').writeFileSync(shot, (await win.webContents.capturePage()).toPNG()); app.quit(); }, Number(arg('shot-after', '4000')));
  // 다른 창이 위로 올라와도 다시 맨 위로
  setInterval(() => { if (win && shown && !win.isDestroyed()) win.moveTop(); }, 2000);
}

app.whenReady().then(async () => {
  await ensureServer();
  await createWindow();
  globalShortcut.register('Control+Alt+O', () => { shown = !shown; if (shown) win.showInactive(); else win.hide(); });
  globalShortcut.register('Control+Alt+T', () => { towerOn = !towerOn; control({ type: 'towerVisible', on: towerOn }); });
  globalShortcut.register('Control+Alt+H', () => { onboard = !onboard; control({ type: 'onboard', on: onboard, style: onboardStyle }); });
  // 온보드 계기 바꾸기: 헤일로 HUD ↔ 오른쪽 아래 속도 박스 (T캠). 바꾸면 온보드도 켠다
  globalShortcut.register('Control+Alt+B', () => { onboardStyle = onboardStyle === 'halo' ? 'halo2' : onboardStyle === 'halo2' ? 'box' : 'halo'; onboard = true; control({ type: 'onboard', on: true, style: onboardStyle }); });
  globalShortcut.register('Control+Alt+P', () => control({ type: 'pitWindow', on: true }));
  // 트랙 지도 켜고 끄기 (오른쪽 위)
  let trackMapOn = false;
  globalShortcut.register('Control+Alt+M', () => { trackMapOn = !trackMapOn; control({ type: 'trackMap', on: trackMapOn }); });
  // 트랙 지도 코너 번호 켜고 끄기 (설정에 저장)
  globalShortcut.register('Control+Alt+N', () => control({ type: 'trackMapCorners' }));
  globalShortcut.register('Control+Alt+S', () => control({ type: 'fastestSectors', on: true }));
  globalShortcut.register('Control+Alt+V', () => control({ type: 'speedTrap', on: true }));
  globalShortcut.register('Control+Alt+I', () => control({ type: 'sessionInfo', on: true }));
  globalShortcut.register('Control+Alt+Q', () => app.quit());
  console.log('[ingame] 오버레이 표시 중. Ctrl+Alt+O 숨기기, Ctrl+Alt+T 타워, Ctrl+Alt+H 온보드, Ctrl+Alt+B 헤일로→헤일로+아래 호→속도 박스, Ctrl+Alt+P 피트 창, Ctrl+Alt+S 섹터 최고, Ctrl+Alt+Q 종료');
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (server) { try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/t', '/f']); else server.kill(); } catch {} }
});
app.on('window-all-closed', () => app.quit());
