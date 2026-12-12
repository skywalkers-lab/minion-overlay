// 앱 안 업데이트: GitHub 최신 릴리즈의 포터블 exe를 받아, 앱을 닫을 때(또는 '지금 업데이트'를 누르면) 바꿔 끼운다.
//   1. 시작 10초 뒤와 6시간마다 https://api.github.com/repos/<REPO>/releases/latest 를 본다.
//   2. 태그(v0.2.0)가 지금 버전보다 높고 MINION-Overlay-*.exe 가 붙어 있으면 임시 폴더에 받아 둔다 (크기 확인).
//   3. 받아 두면 다음에 앱을 닫을 때 자동으로 적용한다. 설정 창에서 '지금 다시 시작해서 업데이트'로 바로 적용할 수도 있다.
// 적용: 포터블 exe는 실행 중에는 잠겨 있으므로, 작은 .cmd가 이 앱이 끝나길 기다렸다가 새 exe를 원래 exe 자리에 복사하고 다시 실행한다.
// 개발 모드(npm run app)나 포터블이 아닌 실행에서는 확인만 하고 적용하지 않는다.
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const REPO = 'skywalkers-lab/minion-overlay';
const ASSET_RE = /^MINION-Overlay-.*\.exe$/i;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** '0.10.1' > '0.9.3' 같은 비교. 숫자가 아닌 꼬리(-beta)는 무시 */
function newer(a, b) {
  const p = (v) => String(v).replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
  return false;
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'MINION-Overlay-Updater', Accept: 'application/vnd.github+json' } }, (res) => {
      if (res.statusCode === 404) { res.resume(); resolve(null); return; } // 릴리즈가 아직 없음
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`GitHub 응답 ${res.statusCode}`)); return; }
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => (body += c)); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('시간 초과')));
  });
}

function download(url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'MINION-Overlay-Updater', Accept: 'application/octet-stream' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume(); download(res.headers.location, dest, onProgress, redirects + 1).then(resolve, reject); return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`내려받기 응답 ${res.statusCode}`)); return; }
      const total = Number(res.headers['content-length']) || 0;
      let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', (c) => { got += c.length; if (total) onProgress(got / total); });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(got)));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('시간 초과')));
  });
}

function createUpdater({ app, version, onChange = () => {} }) {
  const current = version || app.getVersion();
  // electron-builder 포터블은 바깥 exe 경로를 이 환경 변수로 알려 준다
  const target = process.env.PORTABLE_EXECUTABLE_FILE || null;
  const canApply = app.isPackaged && !!target && process.platform === 'win32';
  // 포터블이 아닌 실행(dist\win-unpacked 등): 새 포터블 exe를 '다운로드' 폴더에 받아 두고, 지금 업데이트를 누르면 그 exe를 띄운다
  const canLaunch = !canApply && app.isPackaged && process.platform === 'win32';
  /** portable: 바꿔 끼움 / launch: 새 exe를 받아서 실행 / source: npm run app (git pull로 받는다) */
  const mode = canApply ? 'portable' : canLaunch ? 'launch' : 'source';
  const state = { current, status: 'idle', latest: null, progress: 0, error: null, canApply, mode, file: null, releaseUrl: null, notes: null };
  let file = null;
  let busy = false;
  let timer = null;

  const set = (patch) => { Object.assign(state, patch); onChange({ ...state }); };

  async function check() {
    if (busy) return { ...state };
    busy = true;
    try {
      set({ status: 'checking', error: null });
      const rel = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`);
      if (!rel || !rel.tag_name) { set({ status: 'latest', latest: null }); return { ...state }; }
      const asset = (rel.assets || []).find((a) => ASSET_RE.test(a.name));
      const ver = rel.tag_name.replace(/^v/i, '');
      set({ latest: ver, releaseUrl: rel.html_url, notes: (rel.body || '').slice(0, 2000) });
      if (!newer(ver, current) || !asset) { set({ status: 'latest' }); return { ...state }; }
      if (mode === 'source') { set({ status: 'available' }); return { ...state }; }
      if (file && state.status === 'ready' && state.latest === ver) return { ...state };
      let dir = path.join(os.tmpdir(), 'minion-overlay-update');
      if (mode === 'launch') { try { dir = app.getPath('downloads'); } catch { /* 임시 폴더 */ } }
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, asset.name);
      set({ status: 'downloading', progress: 0 });
      const got = await download(asset.browser_download_url, dest, (p) => set({ progress: Math.round(p * 100) }));
      if (asset.size && got !== asset.size) throw new Error(`받은 크기가 다름 (${got} / ${asset.size})`);
      file = dest;
      set({ status: 'ready', progress: 100, file: dest });
    } catch (e) {
      set({ status: 'error', error: String(e && e.message || e) });
    } finally {
      busy = false;
    }
    return { ...state };
  }

  /** 받아 둔 exe로 바꿔 끼우는 스크립트를 띄운다. relaunch면 끝난 뒤 새 버전을 실행한다 */
  function apply(relaunch) {
    if (mode === 'launch' && file && state.status === 'ready') {
      // 닫을 때는 아무것도 안 한다 (받은 exe는 다운로드 폴더에 남는다). 지금 업데이트면 새 exe를 띄우고 이 앱은 닫는다
      if (!relaunch) return false;
      spawn(file, [], { detached: true, stdio: 'ignore', cwd: path.dirname(file) }).unref();
      set({ status: 'applying' });
      return true;
    }
    if (!canApply || !file || state.status !== 'ready') return false;
    const cmd = path.join(path.dirname(file), 'apply-update.cmd');
    const q = (s) => s.replace(/"/g, '');
    fs.writeFileSync(cmd, [
      '@echo off',
      'setlocal',
      `set PID=${process.pid}`,
      ':wait',
      'tasklist /FI "PID eq %PID%" 2>nul | find "%PID%" >nul && (timeout /t 1 /nobreak >nul & goto wait)',
      'set N=0',
      ':copy',
      // 바깥 포터블 실행기가 임시 폴더를 지우는 동안 exe가 잠깐 잠겨 있을 수 있어 몇 번 다시 시도한다
      `copy /y "${q(file)}" "${q(target)}" >nul 2>&1 && goto done`,
      'set /a N+=1',
      'if %N% GEQ 60 goto end',
      'timeout /t 1 /nobreak >nul',
      'goto copy',
      ':done',
      `del "${q(file)}" >nul 2>&1`,
      relaunch ? `start "" "${q(target)}"` : 'rem',
      ':end',
      'del "%~f0"',
      '',
    ].join('\r\n'));
    spawn('cmd.exe', ['/c', cmd], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    set({ status: 'applying' });
    return true;
  }

  function start() {
    setTimeout(check, 10000);
    timer = setInterval(check, CHECK_EVERY_MS);
  }

  return { state: () => ({ ...state }), check, apply, start, stop: () => clearInterval(timer), isReady: () => state.status === 'ready' };
}

module.exports = { createUpdater, newer };
