// 데스크톱 앱: 설정 창 + 게임 위 오버레이 창 + 오버레이 서버를 한 번에 띄운다.
//   개발:   npm run app            (서버는 tsx 로 src/main.ts 를 돌린다)
//   배포:   npm run dist           → dist/MINION Overlay <버전>.exe (Windows 포터블)
//
// 설정 창(/settings/)에서 로고·사진·글꼴을 올리고 그래픽 동작을 바꾸면 바로 오버레이에 반영된다.
// 오버레이 창은 투명·클릭 통과·항상 위 (desktop/ingame.cjs 와 같은 방식), 게임은 '테두리 없는 창' 모드여야 보인다.
const { app, BrowserWindow, globalShortcut, screen, ipcMain, shell, dialog, Tray, Menu, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { createUpdater } = require('./updater.cjs');

const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const httpPort = Number(arg('http-port', '8080'));
const udpPort = arg('udp-port', null);
const base = `http://localhost:${httpPort}`;
const root = path.resolve(__dirname, '..');
const packaged = app.isPackaged;
// 배포판: 에셋·설정은 사용자 폴더에 (exe 옆이 아니라 %APPDATA%\MINION Overlay\assets)
const assetsDir = arg('assets', packaged ? path.join(app.getPath('userData'), 'assets') : path.join(root, 'assets', 'local'));

let server = null;
let settingsWin = null;
let overlayWin = null;
let overlayVisible = true;
let tray = null;
const state = { towerOn: true, onboard: false, onboardStyle: null, trackMap: false };

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (settingsWin) { if (settingsWin.isMinimized()) settingsWin.restore(); settingsWin.show(); settingsWin.focus(); } });

function ping() {
  return new Promise((resolve) => {
    const req = http.get(`${base}/api/settings`, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(800, () => { req.destroy(); resolve(false); });
  });
}

async function ensureServer() {
  if (await ping()) { console.log('[app] 이미 떠 있는 오버레이 서버를 씁니다'); return; }
  fs.mkdirSync(assetsDir, { recursive: true });
  const extra = ['live', '--http-port', String(httpPort), '--assets', assetsDir];
  if (udpPort) extra.push('--udp-port', udpPort);
  if (packaged) {
    // 묶어 둔 서버(app-dist/server.mjs)를 Electron 안의 Node로 돌린다
    server = spawn(process.execPath, [path.join(root, 'app-dist', 'server.mjs'), ...extra], {
      cwd: root, stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MINION_RENDERER_DIR: path.join(root, 'renderer') },
    });
  } else {
    server = spawn('npx', ['tsx', 'src/main.ts', ...extra], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  }
  server.on('exit', (code) => { console.log(`[app] 서버 종료 (${code})`); server = null; });
  for (let i = 0; i < 60; i++) { if (await ping()) return; await new Promise((r) => setTimeout(r, 500)); }
}

function control(msg) {
  const body = JSON.stringify(msg);
  const WebSocket = require('ws');
  const ws = new WebSocket(`ws://localhost:${httpPort}/ws`);
  ws.on('open', () => { ws.send(body); setTimeout(() => ws.close(), 200); });
  ws.on('error', () => {});
}

function createSettings() {
  settingsWin = new BrowserWindow({
    icon: path.join(__dirname, 'icon.png'),
    width: 1500, height: 980, minWidth: 980, minHeight: 640, backgroundColor: '#121212', title: 'MINION Overlay',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  settingsWin.loadURL(`${base}/settings/`);
  // 설정 창의 새 창 링크: 우리 서버의 /tracker/ 와 /studio/ 만 앱 창으로, 나머지는 열지 않는다
  settingsWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`${base}/tracker/`)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1600, height: 900, autoHideMenuBar: true, backgroundColor: '#0b0d18', title: 'MINION Tracker', icon: path.join(__dirname, 'icon.png') } };
    if (url.startsWith(`${base}/studio/`)) return { action: 'allow', overrideBrowserWindowOptions: { width: 1680, height: 980, minWidth: 1100, minHeight: 640, autoHideMenuBar: true, backgroundColor: '#121212', title: 'MINION Studio', icon: path.join(__dirname, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true } } };
    return { action: 'deny' };
  });
  // 설정 창을 닫아도 오버레이가 켜져 있으면 앱은 트레이에 남는다
  settingsWin.on('close', (e) => { if (overlayWin && !app.isQuitting) { e.preventDefault(); settingsWin.hide(); } });
  settingsWin.on('closed', () => { settingsWin = null; });
}

function showSettings() { if (!settingsWin) createSettings(); else { settingsWin.show(); settingsWin.focus(); } }

async function startOverlay() {
  if (overlayWin) return;
  const d = screen.getPrimaryDisplay();
  const { x, y, width, height } = d.bounds;
  overlayWin = new BrowserWindow({
    x, y, width, height, transparent: true, backgroundColor: '#00000000', frame: false, resizable: false, movable: false,
    focusable: false, skipTaskbar: true, hasShadow: false, fullscreenable: false, alwaysOnTop: true, show: false,
    enableLargerThanScreen: true,
    webPreferences: { backgroundThrottling: false },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  // Windows는 작업 표시줄을 뺀 작업 영역(예: 1920×1032)으로 창을 줄이는 일이 있다. 그러면 1920×1080 캔버스가 0.956배로 줄고
  // 가운데로 밀려 모든 그래픽이 실제 중계 좌표에서 어긋난다 (2026-12-12 FP1·퀄리 녹화: 순위표 +48px, 랩 타이머 -52px).
  // 만든 뒤와 보인 뒤에 화면 전체 크기로 다시 맞춘다.
  const fullBounds = () => { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.setBounds({ x, y, width, height }); };
  fullBounds();
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  await overlayWin.loadURL(`${base}/broadcast/`);
  overlayWin.showInactive();
  fullBounds();
  setTimeout(fullBounds, 500);
  overlayVisible = true;
  overlayWin.on('closed', () => { overlayWin = null; });
  overlayWin._top = setInterval(() => { if (overlayWin && overlayVisible && !overlayWin.isDestroyed()) overlayWin.moveTop(); }, 2000);
  registerShortcuts();
  updateTray();
}

function stopOverlay() {
  if (!overlayWin) return;
  clearInterval(overlayWin._top);
  overlayWin.destroy();
  overlayWin = null;
  globalShortcut.unregisterAll();
  updateTray();
}

function toggleOverlay() {
  if (!overlayWin) return;
  overlayVisible = !overlayVisible;
  if (overlayVisible) overlayWin.showInactive(); else overlayWin.hide();
  updateTray();
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const reg = (k, f) => { try { globalShortcut.register(k, f); } catch { /* 다른 앱이 쓰는 중 */ } };
  reg('Control+Alt+O', toggleOverlay);
  reg('Control+Alt+T', () => { state.towerOn = !state.towerOn; control({ type: 'towerVisible', on: state.towerOn }); });
  reg('Control+Alt+H', () => { state.onboard = !state.onboard; control({ type: 'onboard', on: state.onboard, ...(state.onboardStyle ? { style: state.onboardStyle } : {}) }); });
  reg('Control+Alt+B', async () => {
    // 처음 누를 때는 설정 창의 '온보드 기본 계기'에서 시작한다
    if (!state.onboardStyle) state.onboardStyle = await fetch(`${base}/api/settings`).then((r) => r.json()).then((j) => j.settings.options.onboardStyle).catch(() => 'halo');
    state.onboardStyle = state.onboardStyle === 'halo' ? 'halo2' : state.onboardStyle === 'halo2' ? 'box' : 'halo'; state.onboard = true; control({ type: 'onboard', on: true, style: state.onboardStyle }); });
  reg('Control+Alt+P', () => control({ type: 'pitWindow', on: true }));
  reg('Control+Alt+M', () => { state.trackMap = !state.trackMap; control({ type: 'trackMap', on: state.trackMap }); });
  reg('Control+Alt+N', () => control({ type: 'trackMapCorners' }));
  reg('Control+Alt+S', () => control({ type: 'fastestSectors', on: true }));
  reg('Control+Alt+V', () => control({ type: 'speedTrap', on: true }));
  reg('Control+Alt+I', () => control({ type: 'sessionInfo', on: true }));
  reg('Control+Alt+C', () => control({ type: 'championship', on: true }));
  reg('Control+Alt+D', () => control({ type: 'champTower', kind: 'drivers' }));
  reg('Control+Alt+K', () => control({ type: 'champTower', kind: 'constructors' }));
}

function updateTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '설정 열기', click: showSettings },
    { label: overlayWin ? '오버레이 끄기' : '오버레이 시작', click: () => (overlayWin ? stopOverlay() : startOverlay()) },
    { label: overlayVisible ? '오버레이 숨기기 (Ctrl+Alt+O)' : '오버레이 보이기 (Ctrl+Alt+O)', enabled: !!overlayWin, click: toggleOverlay },
    { type: 'separator' },
    ...(updater.isReady() ? [{ label: `v${updater.state().latest}로 업데이트하고 다시 시작`, click: () => { if (updater.apply(true)) { app.isQuitting = true; app.quit(); } } }] : []),
    { label: '종료', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

ipcMain.handle('overlay:status', () => ({ running: !!overlayWin, visible: overlayVisible }));
ipcMain.handle('overlay:start', () => startOverlay());
ipcMain.handle('overlay:stop', () => stopOverlay());
ipcMain.handle('overlay:toggle', () => toggleOverlay());
ipcMain.handle('assets:open', () => shell.openPath(assetsDir));
ipcMain.handle('assets:pickFolder', async () => {
  const r = await dialog.showOpenDialog(settingsWin, { properties: ['openDirectory'], title: '로고·사진·글꼴이 들어 있는 폴더' });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('app:version', () => require(path.join(root, 'package.json')).version);

// 앱 안 업데이트 (desktop/updater.cjs): GitHub 최신 릴리즈를 받아 두었다가 앱을 닫을 때 바꿔 끼운다
const updater = createUpdater({
  app,
  version: require(path.join(root, 'package.json')).version,
  onChange: (st) => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('update:state', st);
    if (st.status === 'ready' && tray && !updater._told) {
      updater._told = true;
      try { tray.displayBalloon({ title: 'MINION Overlay', content: `새 버전 v${st.latest}을 받았습니다. 앱을 닫으면 자동으로 적용됩니다.` }); } catch {}
      updateTray();
    }
  },
});
ipcMain.handle('update:state', () => updater.state());
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:apply', () => { if (updater.apply(true)) { app.isQuitting = true; app.quit(); return true; } return false; });

app.whenReady().then(async () => {
  await ensureServer();
  createSettings();
  // 트레이 아이콘 (빨간 평행사변형). 설정 창을 닫아도 여기서 다시 연다
  const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 32, height: 32 });
  tray = new Tray(icon);
  tray.setToolTip('MINION Overlay');
  tray.on('click', showSettings);
  updateTray();
  if (!arg('selftest', null)) updater.start();
  // 점검용: --selftest <폴더> 이면 설정 창과 오버레이 창을 그림으로 저장하고 끝낸다
  const st = arg('selftest', null);
  if (st) {
    process.on('unhandledRejection', e => console.error('[selftest]', e));
    setTimeout(async () => {
      console.log('[selftest] capture');
      fs.writeFileSync(path.join(st, 'app-settings.png'), (await settingsWin.webContents.capturePage()).toPNG());
      await settingsWin.webContents.executeJavaScript("document.querySelector('#nav button').click(); new Promise(r => setTimeout(r, 300)).then(() => document.querySelector('.box .btn.primary').click())");
      setTimeout(async () => {
        fs.writeFileSync(path.join(st, 'app-settings2.png'), (await settingsWin.webContents.capturePage()).toPNG());
        if (overlayWin) fs.writeFileSync(path.join(st, 'app-overlay.png'), (await overlayWin.webContents.capturePage()).toPNG());
        app.isQuitting = true; app.quit();
      }, 5000);
    }, 4000);
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  // 받아 둔 업데이트가 있으면 닫을 때 적용한다 (다시 실행은 하지 않음)
  if (updater.isReady()) updater.apply(false);
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (server) { try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/t', '/f']); else server.kill(); } catch {} }
});
app.on('window-all-closed', () => { if (!overlayWin) app.quit(); });
