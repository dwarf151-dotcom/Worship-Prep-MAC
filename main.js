const { app, BrowserWindow, ipcMain, dialog, Menu, shell, screen, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWin = null;
const ICON = path.join(__dirname, 'app', 'icon.png');   // 창·작업 표시줄 아이콘 (exe 아이콘은 build/icon.ico)

function createMain() {
  mainWin = new BrowserWindow({
    width: 1360, height: 920, title: '예배 도우미', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false }
  });
  mainWin.loadFile(path.join(__dirname, 'app', 'index.html'));
  // 새 창: 발표 창은 고른 모니터에 테두리 없는 전체 화면, 링크는 기본 브라우저로
  mainWin.webContents.setWindowOpenHandler(({ url, frameName, features }) => {
    if (/^wp_(multiview|mc|triple)$/.test(frameName)) {
      const sz = frameName === 'wp_triple' ? { width: 1120, height: 420 } : { width: 960, height: 600 };
      const ttl = frameName === 'wp_mc' ? '사회석 프롬프터' : (frameName === 'wp_triple' ? '성도석 3분할 미리보기' : 'WorshipPrep 멀티뷰');
      return { action: 'allow', overrideBrowserWindowOptions: { width: sz.width, height: sz.height, autoHideMenuBar: true, backgroundColor: '#141416', title: ttl, webPreferences: { contextIsolation: true } } };
    }
    if (/^prep_present/.test(frameName) || /^prep_mon_/.test(frameName)) {
      const ttl = /^prep_present/.test(frameName) ? '예배 발표' : '모니터 화면';
      const m = k => (features || '').match(new RegExp('(?:^|,)\\s*' + k + '=(-?\\d+)'));
      if (!m('left')) return { action: 'allow', overrideBrowserWindowOptions: { width: 1024, height: 640, autoHideMenuBar: true, icon: ICON, backgroundColor: '#000000', title: ttl } };
      const d = screen.getDisplayNearestPoint({ x: +m('left')[1] + 10, y: +m('top')[1] + 10 });
      const isMac = process.platform === 'darwin';
      return { action: 'allow', overrideBrowserWindowOptions: {
        x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
        fullscreen: !isMac, simpleFullscreen: isMac, frame: false, hasShadow: !isMac,
        enableLargerThanScreen: isMac, autoHideMenuBar: true, icon: ICON, backgroundColor: '#000000', title: ttl } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // F12: 개발자 도구 (오류 확인용)
  mainWin.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F12') mainWin.webContents.toggleDevTools();
  });
  // 바로 방송하기에서 고를 수 있게 발표 창·모니터 창을 기억
  mainWin.webContents.on('did-create-window', (w, d) => {
    const f = (d && d.frameName) || ''; let k = '';
    if (/^wp_(multiview|mc|triple)$/.test(f)) {
      w.webContents.on('before-input-event', (ev, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          ev.preventDefault();
          if (!w.isDestroyed()) w.close();
        }
      });
    }
    if (/^prep_present/.test(f)) k = 'stage'; else { const m = /^prep_mon_(.+)_\d+$/.exec(f); if (m) k = 'mon:' + m[1]; }
    if (k) {
      if (process.platform === 'darwin') {
        try { w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (_) {}
      }
      WINS.set(k, w);
      w.on('closed', () => { if (WINS.get(k) === w) WINS.delete(k); });
    }
  });
  mainWin.on('closed', () => app.quit());   // 메인 창을 닫으면 발표 창까지 모두 종료
}

// ---------- 모니터 (찬양 가사·성경 검색과 같은 방식) ----------
ipcMain.handle('displays', () => {
  const primary = screen.getPrimaryDisplay().id;
  const current = screen.getDisplayMatching(mainWin.getBounds()).id;
  return screen.getAllDisplays().map(d => ({ id: d.id,
    availLeft: d.bounds.x, availTop: d.bounds.y, availWidth: d.bounds.width, availHeight: d.bounds.height,
    width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor),
    isPrimary: d.id === primary, current: d.id === current
  }));
});
// 모니터 번호 보기: 모니터마다 큰 번호를 3초 동안 띄움 (목록의 '모니터 1, 2…'와 같은 순서)
ipcMain.handle('identify', () => {
  screen.getAllDisplays().forEach((d, i) => {
    const w = new BrowserWindow({ x: d.bounds.x + Math.round(d.bounds.width / 2) - 160, y: d.bounds.y + Math.round(d.bounds.height / 2) - 160, width: 320, height: 320,
      frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, show: false, hasShadow: false });
    const html = '<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:rgba(150,18,32,.9);border-radius:40px;color:#fff;font:700 210px sans-serif;flex-direction:column">'
      + (i + 1) + '<div style="font:500 22px sans-serif;margin-top:-20px">' + Math.round(d.size.width * d.scaleFactor) + '×' + Math.round(d.size.height * d.scaleFactor) + '</div></body>';
    w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).then(() => w.showInactive());
    setTimeout(() => { if (!w.isDestroyed()) w.close(); }, 3000);
  });
});
// 모니터를 꽂거나 빼면 화면 쪽에 알려 목록을 새로 고침
function displaysChanged() { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('displays-changed'); }

// ---------- 설정·저장 위치 (찬양 가사·성경 검색과 같은 방식) ----------
const cfgPath = () => path.join(app.getPath('userData'), 'settings.json');
function readCfg() { try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch (e) { return {}; } }
function writeCfg(c) { try { fs.mkdirSync(path.dirname(cfgPath()), { recursive: true }); fs.writeFileSync(cfgPath(), JSON.stringify(c, null, 2)); } catch (e) {} }
function usable(d) { try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); return true; } catch (e) { return false; } }
async function chooseDir() {
  const c = readCfg();
  const r = await dialog.showOpenDialog(mainWin, {
    title: 'PPT·예배 파일을 저장할 폴더를 고르세요', buttonLabel: '이 폴더에 저장',
    defaultPath: c.saveDir || app.getPath('documents'), properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return '';
  c.saveDir = r.filePaths[0]; writeCfg(c); return c.saveDir;
}
function uniquePath(dir, name) {           // 같은 이름이 있으면 '이름 (2).pptx'처럼 저장
  const ext = path.extname(name), base = ext ? name.slice(0, -ext.length) : name;
  let p = path.join(dir, name), i = 2;
  while (fs.existsSync(p)) { p = path.join(dir, `${base} (${i})${ext}`); i++; }
  return p;
}
ipcMain.handle('getSaveDir', () => readCfg().saveDir || '');
ipcMain.handle('chooseSaveDir', () => chooseDir());
ipcMain.handle('saveTo', async (e, name, data) => {
  let dir = readCfg().saveDir;
  if (!dir || !usable(dir)) {            // 처음이거나 폴더가 없어졌으면(USB 분리 등) 물어봄
    dir = await chooseDir(); if (!dir) return { ok: false };
    if (!usable(dir)) return { ok: false, reason: '이 폴더에는 저장할 수 없습니다. 다른 폴더를 골라 주세요' };
  }
  const p = uniquePath(dir, String(name).replace(/[\\/:*?"<>|]/g, ''));
  try { await fs.promises.writeFile(p, Buffer.from(data)); }
  catch (e) { return { ok: false, reason: e.code === 'EBUSY' ? '같은 이름의 파일이 열려 있습니다' : '파일을 쓰지 못했습니다' }; }
  return { ok: true, path: p, dir };
});
ipcMain.handle('openSaveDir', () => { const d = readCfg().saveDir; if (d) shell.openPath(d); });
ipcMain.handle('openFile', async (e, p) => p ? await shell.openPath(p) : 'no file');   // 기본 프로그램(PowerPoint 등)으로 열기, 실패 시 오류 문구
ipcMain.handle('showItem', (e, p) => { if (p) shell.showItemInFolder(p); });

// ---------- 설치할 때 함께 넣은 자료 (C:\WorshipPrep\data → 설치 폴더\resources\data) ----------
const BUNDLE = () => app.isPackaged ? path.join(process.resourcesPath, 'data') : path.join(__dirname, 'data');
const bRd = () => path.join(BUNDLE(), '교독문');
// 교독문 슬라이드 팩: data\교독문\117\01.jpg … (번호 폴더마다 슬라이드 그림)
ipcMain.handle('rdIndex', () => {
  const out = {}; let ds = [];
  try { ds = fs.readdirSync(bRd(), { withFileTypes: true }); } catch (e) { return out; }
  ds.forEach(d => { if (!d.isDirectory() || !/^\d{1,3}$/.test(d.name)) return;
    try { const n = fs.readdirSync(path.join(bRd(), d.name)).filter(f => /^\d+\.jpe?g$/i.test(f)).length; if (n) out[+d.name] = n; } catch (e) {} });
  return out;
});
ipcMain.handle('rdImage', async (e, n, i) => {
  const d = path.join(bRd(), String(n).padStart(3, '0'));
  let fs2 = []; try { fs2 = fs.readdirSync(d).filter(f => /^\d+\.jpe?g$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b)); } catch (err) { return null; }
  const f = fs2[i]; if (!f) return null;
  try { const b = await fs.promises.readFile(path.join(d, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch (err) { return null; }
});
// 찬양 곡 목록 백업(.json, 찬양 가사 프로그램에서 내보낸 것)
ipcMain.handle('lyricsBundled', () => {
  let names = []; try { names = fs.readdirSync(BUNDLE()).filter(f => /\.json$/i.test(f)); } catch (e) { return null; }
  for (const f of names) {
    const p = path.join(BUNDLE(), f);
    try { const d = JSON.parse(fs.readFileSync(p, 'utf8')); if (d && d.kind === 'worship-lyrics-backup' && d.lib) { const st = fs.statSync(p); return { data: d, sig: f + '|' + st.size + '|' + st.mtimeMs }; } } catch (e) {}
  }
  return null;
});

// 내장 가사·절기·일러스트 템플릿 폴더 (설치본: resources/templates, 개발본: app/templates)
function tplDirs() {
  const ds = [
    app.isPackaged ? path.join(process.resourcesPath, 'templates') : null,
    path.join(__dirname, 'app', 'templates'),
    path.join(path.dirname(app.getPath('exe')), 'resources', 'templates'),
  ].filter(Boolean);
  return ds.filter((d, i) => ds.indexOf(d) === i);
}
function resolveTplDir() {
  for (const d of tplDirs()) {
    try { if (fs.existsSync(path.join(d, 'manifest.json'))) return d; } catch (e) {}
  }
  return path.join(__dirname, 'app', 'templates');
}
ipcMain.handle('tplManifest', () => {
  const d = resolveTplDir();
  try { return JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); } catch (e) { return null; }
});
ipcMain.handle('tplFile', async (e, rel) => {
  const base = path.resolve(resolveTplDir());
  const full = path.resolve(base, String(rel || '').replace(/^\/+/, ''));
  if (!full.startsWith(base + path.sep)) return null;
  try {
    const b = await fs.promises.readFile(full);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  } catch (err) { return null; }
});

// ---------- 자료 폴더: %APPDATA%\WorshipPrep\자료 (교독문 PPT·zip, 성경 XML을 넣어 두면 자동으로 읽음) ----------
const dataDir = () => path.join(app.getPath('userData'), '자료');
const rdDir = () => path.join(dataDir(), '교독문');
function ensureData() { try { fs.mkdirSync(rdDir(), { recursive: true }); } catch (e) {} }
ipcMain.handle('openDataDir', (e, sub) => { ensureData(); shell.openPath(sub === 'rd' ? rdDir() : dataDir()); });
ipcMain.handle('dataDirPath', () => { ensureData(); return dataDir(); });
// 교독문 폴더의 .pptx / .zip 목록 (하위 폴더 한 단계까지)
ipcMain.handle('listReadings', () => {
  ensureData(); const out = [];
  const walk = (d, depth) => {
    let names = []; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    names.forEach(n => {
      const p = path.join(d, n.name);
      if (n.isDirectory() && depth < 1) walk(p, depth + 1);
      else if (/\.(pptx|zip)$/i.test(n.name) && !n.name.startsWith('~$')) { try { const s = fs.statSync(p); out.push({ path: p, name: n.name, size: s.size, mtime: s.mtimeMs }); } catch (e) {} }
    });
  };
  walk(rdDir(), 0); return out;
});
// 파일 읽기: 교독문 폴더 안의 파일만
ipcMain.handle('readFile', async (e, p) => {
  const full = path.resolve(String(p || ''));
  if (!full.startsWith(path.resolve(rdDir()) + path.sep)) return null;
  try { const b = await fs.promises.readFile(full); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } catch (err) { return null; }
});

// ---------- 성경: 자료 폴더 → 성경 검색 프로그램 폴더에서 XML 찾기 ----------
function bibleDirs() {
  const ds = [BUNDLE(), dataDir(), 'C:\\BibleSearch\\data', 'D:\\BibleSearch\\data',
    path.join(path.dirname(app.getPath('exe')), 'data'), path.join(app.getPath('appData'), 'BibleSearch', 'data')];
  return ds.filter((d, i) => ds.indexOf(d) === i);
}
ipcMain.handle('findBible', async () => {
  for (const d of bibleDirs()) {
    let names = []; try { names = fs.readdirSync(d).filter(f => /\.xml$/i.test(f)); } catch (e) { continue; }
    if (!names.length) continue;
    names.sort((a, b) => (/개역개정/.test(b) ? 1 : 0) - (/개역개정/.test(a) ? 1 : 0));
    const p = path.join(d, names[0]);
    try { const b = await fs.promises.readFile(p); return { path: p, data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } catch (e) {}
  }
  return null;
});

// ---------- 찬양 가사 프로그램 곡 목록 (%APPDATA%\WorshipLyrics\data) ----------
const lyrDir = () => path.join(app.getPath('appData'), 'WorshipLyrics', 'data');
const lyrFile = k => path.join(lyrDir(), encodeURIComponent(k) + '.txt');
function readJson(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
ipcMain.handle('lyricsRead', () => {
  const f = lyrFile('lyrics-lib'); let st;
  try { st = fs.statSync(f); } catch (e) { return null; }
  return { lib: readJson(f, {}), folders: readJson(lyrFile('lyrics-folders'), []), set: readJson(lyrFile('lyrics-set'), []), mtime: st.mtimeMs, dir: lyrDir() };
});
// 이 프로그램에서 만든·고친 곡을 찬양 가사 프로그램 곡 목록에 합치기 (같은 이름은 덮어씀, 다른 곡은 그대로)
ipcMain.handle('lyricsWrite', (e, patch) => {
  try {
    fs.mkdirSync(lyrDir(), { recursive: true });
    const lib = readJson(lyrFile('lyrics-lib'), {}), folders = readJson(lyrFile('lyrics-folders'), []);
    let n = 0;
    Object.entries(patch.lib || {}).forEach(([k, v]) => { lib[k] = v; n++; });
    (patch.folders || []).forEach(f => { if (f && folders.indexOf(f) < 0) folders.push(f); });
    const put = (k, v) => { const f = lyrFile(k), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); };
    put('lyrics-lib', lib); put('lyrics-folders', folders);
    return { ok: true, n };
  } catch (err) { return { ok: false, reason: String(err.message || err) }; }
});


// ---------- 표준 시간 맞추기: NTP 시간 서버에서 시각을 받아 PC 시계와의 차이(ms)를 알려 줌 (PC 시계는 바꾸지 않음) ----------
const dgram = require('dgram');
const https = require('https');
function ntpOnce(host) {
  return new Promise(resolve => {
    const sock = dgram.createSocket('udp4'); const pkt = Buffer.alloc(48); pkt[0] = 0x1b;
    let done = false; const fin = r => { if (done) return; done = true; try { sock.close(); } catch (e) {} resolve(r); };
    const timer = setTimeout(() => fin(null), 2500);
    sock.on('error', () => { clearTimeout(timer); fin(null); });
    sock.on('message', msg => {
      const t3 = Date.now(); clearTimeout(timer);
      if (msg.length < 48) return fin(null);
      const ts = o => (msg.readUInt32BE(o) - 2208988800) * 1000 + msg.readUInt32BE(o + 4) * 1000 / 4294967296;
      const t1 = ts(32), t2 = ts(40);
      if (!(t2 > 1e12)) return fin(null);
      const t0 = sock.__t0;
      fin({ off: ((t1 - t0) + (t2 - t3)) / 2, rtt: (t3 - t0) - (t2 - t1), server: host, how: 'ntp' });
    });
    sock.__t0 = Date.now();
    sock.send(pkt, 0, 48, 123, host, err => { if (err) { clearTimeout(timer); fin(null); } });
  });
}
function httpDate(host) {   // 시간 서버가 막혀 있으면 웹 사이트의 시각(초 단위)으로
  return new Promise(resolve => {
    const t0 = Date.now();
    const req = https.request({ host, method: 'HEAD', path: '/', timeout: 3000 }, res => {
      const t3 = Date.now(), d = Date.parse(res.headers.date || ''); res.resume();
      resolve(d ? { off: d + 500 - (t0 + t3) / 2, rtt: t3 - t0, server: host, how: 'http' } : null);
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); }); req.end();
  });
}
ipcMain.handle('timeSync', async () => {
  for (const h of ['time.google.com', 'time.windows.com', 'kr.pool.ntp.org', 'time.cloudflare.com']) {
    const rs = (await Promise.all([ntpOnce(h), ntpOnce(h)])).filter(Boolean).sort((a, b) => a.rtt - b.rtt);
    if (rs.length) return { ok: true, ...rs[0] };
  }
  for (const h of ['www.google.com', 'www.naver.com']) { const r = await httpDate(h); if (r) return { ok: true, ...r }; }
  return { ok: false };
});

// ---------- 바로 방송하기: 발표 창·모니터 창을 잡아(화면 캡처) ffmpeg로 유튜브 등 RTMP 주소에 보냄 ----------
const { spawn } = require('child_process');
const WINS = new Map(); let LIVE = null, liveWant = null;
function ffPath() {
  try { const p = require('ffmpeg-static'); if (p) return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); } catch (e) {}
  return 'ffmpeg';
}
const liveSend = (ch, o) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, o); };
ipcMain.handle('liveTarget', (e, o) => {
  const w = WINS.get(o && o.key); if (!w || w.isDestroyed()) return { ok: false, reason: '보낼 화면 창이 열려 있지 않아요. 발표를 시작하고 그 창이 떠 있는지 확인해 주세요' };
  liveWant = { win: w, sys: !!o.sys }; return { ok: true };
});
app.whenReady().then(() => {
  // 카메라·마이크·화면 잡기 등 이 프로그램 안의 요청은 모두 허락 (Electron 기본과 같음, 확실하게 적어 둠)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(true));
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    const want = liveWant; liveWant = null;
    if (!want || !want.win || want.win.isDestroyed()) { cb({}); return; }
    // 창 안의 화면을 바로 잡음 (다른 창에 가려지거나 다른 모니터에 있어도 됨)
    const v = want.win.webContents.mainFrame;
    cb(want.sys && process.platform === 'win32' ? { video: v, audio: 'loopback' } : { video: v });
  });
});
ipcMain.handle('liveStart', (e, o) => {
  if (LIVE) return { ok: false, reason: '이미 방송 중이에요' };
  const kb = Math.max(1000, Math.min(20000, +o.kbps || 6000));
  const v = o.copy ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-g', '60', '-pix_fmt', 'yuv420p'];
  const args = ['-hide_banner', '-loglevel', 'error', '-stats', '-fflags', '+genpts', '-i', 'pipe:0', ...v, '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-f', 'flv', String(o.url)];
  let p; try { p = spawn(ffPath(), args, { windowsHide: true }); } catch (err) { return { ok: false, reason: String(err.message || err) }; }
  const L = LIVE = { p, err: '', t0: Date.now() };
  p.stdin.on('error', () => {});
  p.stderr.on('data', b => {
    const t = String(b); const m = /bitrate=\s*([\d.]+)kbits\/s/.exec(t), sp = /speed=\s*([\d.]+)x/.exec(t);
    if (m || sp) liveSend('live-status', { kbps: m ? +m[1] : null, speed: sp ? +sp[1] : null });
    else if (t.trim()) L.err = (L.err + '\n' + t.trim()).slice(-400);
  });
  p.on('error', err => { if (LIVE === L) LIVE = null; liveSend('live-end', { code: -1, msg: err.code === 'ENOENT' ? 'ffmpeg를 찾지 못했어요 (npm install을 다시 해 주세요)' : String(err.message || err) }); });
  p.on('exit', code => { if (LIVE === L) LIVE = null; liveSend('live-end', { code, msg: L.err }); });
  return { ok: true };
});
ipcMain.on('liveData', (e, buf) => { if (LIVE && LIVE.p.stdin.writable) LIVE.p.stdin.write(Buffer.from(buf)); });
ipcMain.handle('liveStop', () => {
  if (!LIVE) return true; const p = LIVE.p;
  try { p.stdin.end(); } catch (e) {}
  setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) {} }, 6000); return true;
});
app.on('will-quit', () => { if (LIVE) try { LIVE.p.kill('SIGKILL'); } catch (e) {} });

// ---------- 다른 PC로 보내기 (같은 공유기): 송출 PC의 OBS 브라우저 소스·크롬에서 주소로 받음 ----------
const http = require('http');
const os = require('os');
const CAST = { srv: null, port: 0, clients: new Set(), state: { seq: 0, stage: '', lower: '' }, css: { stage: '', lower: '' }, js: '', assets: new Map(), font: null, ka: null };
const castDir = () => path.join(app.getPath('temp'), 'worshipprep-cast');
function castIPs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) out.push({ ip: a.address, name });
  // 공유기 주소(192.168·10.·172.16~31)를 앞으로
  const pri = ip => /^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3;
  return out.sort((a, b) => pri(a.ip) - pri(b.ip));
}
function findFont() {
  const dirs = [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts'),
    path.join(os.homedir(), 'Library', 'Fonts'), '/Library/Fonts', path.join(os.homedir(), '.fonts'), path.join(os.homedir(), '.local', 'share', 'fonts')];
  for (const d of dirs) { try { const f = fs.readdirSync(d).find(n => /dohyeon|도현/i.test(n) && /\.(ttf|otf)$/i.test(n)); if (f) return path.join(d, f); } catch (e) {} }
  return null;
}
function viewerPage(mode) {
  const font = CAST.font ? `@font-face{font-family:"배달의민족 도현";src:local("배달의민족 도현"),local("BM DoHyeon"),url(/font)}` : '';
  const cam = mode === 'cam', lw = mode === 'lower' || cam, stg = mode === 'stage';
  const bg = mode === 'lower' ? 'transparent' : '#000';
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${cam ? '카메라+자막' : mode === 'lower' ? '방송용' : '발표 화면'} · 예배 도우미</title>
<style>${font}${CAST.css[lw ? 'lower' : mode] || ''}html,body{background:${bg}!important}${stg ? '@keyframes wpScrollL{0%{transform:translateX(0)}100%{transform:translateX(-100%)}}@keyframes wpFloatL{0%{transform:translateY(20vh) scale(.9);opacity:.2}50%{opacity:.7}100%{transform:translateY(-25vh) scale(1.2);opacity:.1}}@keyframes wpPulseL{0%,100%{opacity:.7}50%{opacity:1}}#scw{position:fixed;inset:0;z-index:5;display:none;background:#000}#cv{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000}#scl{position:absolute;inset:0;container-type:size}' : ''}${cam ? '#cv{position:fixed;inset:0;width:100%;height:100%;object-fit:cover;background:#000}#st{z-index:1}' : ''}</style></head><body>${cam ? '<video id="cv" autoplay playsinline></video>' : ''}<div id="st"></div>${stg ? '<div id="scw"><video id="cv" autoplay playsinline muted></video><div id="scl"></div></div><div id="wpov" style="position:fixed;inset:0;z-index:44;pointer-events:none;overflow:hidden;font-family:\'Noto Sans KR\',\'Malgun Gothic\',sans-serif"></div>' : ''}<div id="wplogo" style="position:fixed;inset:0;z-index:45;display:none"></div>
<div id="off" style="position:fixed;left:12px;bottom:12px;font:14px sans-serif;color:#fff;background:#c00a;padding:4px 10px;border-radius:6px;display:none">작업 PC와 연결이 끊겼어요. 다시 연결하는 중…</div>
<script>const MODE=${JSON.stringify(mode)},LW=${lw};function cfSet(v,f){v.__fit=f||'auto';const ap=()=>{const F=v.__fit;v.style.objectFit=F==='auto'?(v.videoHeight>v.videoWidth?'contain':'cover'):F};ap();if(!v.__fitL){v.__fitL=1;v.addEventListener('resize',ap);v.addEventListener('loadedmetadata',ap)}}${CAST.js}
const st=document.getElementById('st'),off=document.getElementById('off');let last=-1,cur=null,lastVc=null;
/* 상태 글: 연결 직후 15초 동안과 문제가 있을 때만 작게 보임 (방송에 오래 남지 않게) */
const T0=Date.now(),NAME={stage:'발표 화면 그대로',lower:'방송용 (자막+화면)',cam:'카메라+자막 (DSK)'}[MODE]||MODE;
const vs=document.createElement('div');vs.style.cssText='position:fixed;left:12px;top:10px;z-index:50;font:600 18px "Malgun Gothic",sans-serif;color:#fff;background:#000a;padding:6px 12px;border-radius:8px;display:none;max-width:80vw';document.body.appendChild(vs);
const vt=document.createElement('div');vt.style.cssText='position:fixed;inset:0;z-index:60;display:none;place-items:center;background:#0b6e35d9;color:#fff;font:700 6vh "Malgun Gothic",sans-serif;text-align:center';document.body.appendChild(vt);
let vsMsg='',vsErr=false;function vsSet(t,err){vsMsg=t;vsErr=!!err;vsDraw()}
function vsDraw(){const show=vsMsg&&(vsErr||Date.now()-T0<15000);vs.textContent=vsMsg;vs.style.display=show?'block':'none';vs.style.background=vsErr?'#b00d':'#000a'}
setInterval(vsDraw,1000);vsSet('예배 도우미에 연결하는 중… ('+NAME+')',false);
function conn(){const es=new EventSource('/events');es.onopen=()=>{off.style.display='none'};
 es.onmessage=ev=>{const d=JSON.parse(ev.data);SF=d.sf||'auto';sfRun();CDV=d.cd&&(MODE==='stage'||d.cd.obs)?d.cd:null;if(CDV)CDOFF=(CDV.now||Date.now())-Date.now();cdRun();vt.style.display=d.test?'grid':'none';if(d.test)vt.innerHTML='✓ 예배 도우미와 연결됨<br><span style="font-size:3.5vh;font-weight:600">'+NAME+' · '+location.host+location.pathname+'</span>';
  if(MODE!=='cam'||!camErr)vsSet(d.on?'✓ 연결됨 ('+NAME+')':'✓ 연결됨 · 발표를 시작하면 화면이 나와요 ('+NAME+')',false);
  if(MODE==='cam'||MODE==='stage'){const n=d.ct?d.ct.n:0;if(ctN!==null&&n!==ctN&&d.ct)camTr(d.ct);ctN=n}
  /* 발표 화면 그대로: 현장 화면에 카메라를 켰으면 똑같이 카메라 + 자막을 덮어 보여 줌 */
  {const lg=document.getElementById('wplogo');if(lg){if(d.logo&&d.logoHtml){if(lg.dataset.h!==d.logoHtml){lg.dataset.h=d.logoHtml;lg.innerHTML=d.logoHtml}lg.style.display='block'}else{lg.style.display='none'}}}
  if(MODE==='stage'){const ov=document.getElementById('wpov');if(ov){const oh=d.ovHtml||'';if(ov.dataset.h!==oh){ov.dataset.h=oh;ov.innerHTML=oh}}}
  if(MODE==='stage'){const w=document.getElementById('scw');w.style.display=d.sc?'block':'none';
    if(d.sc){if(!rtcOn){rtcOn=1;rtc()}cv.style.visibility=d.sb?'hidden':'visible';if(d.cf)cfSet(cv,d.cf);if(d.sl!==scCur){scCur=d.sl;lowSwap(document.getElementById('scl'),d.sl,d.clf)}}}
  if(d.seq===last&&!d.force)return;last=d.seq;const h=(MODE==='cam'?d.cl:d[LW?'lower':MODE])||'';
  if(MODE==='cam'){const cv=document.getElementById('cv');if(cv&&d.cf)cfSet(cv,d.cf);if(cv)cv.style.visibility=d.co?'visible':'hidden'}
  if(h!==cur){cur=h;if(LW&&typeof lowSwap==='function')lowSwap(st,h,MODE==='cam'?d.clf:d.lf);else if(MODE==='stage'&&typeof stSwap==='function')stSwap(st,h,d.force?null:d.tr);else{setHTML(st,h);if(LW)fitLower(st)}st.querySelectorAll('video:not(.bgv)').forEach(v=>{if(v.autoplay)v.play().catch(()=>{})});st.querySelectorAll('video.mpvid').forEach(v=>{v.muted=true;if(v.paused)v.play().catch(()=>{})})}
  if(d.vc!==lastVc){if(lastVc!==null){const v=st.querySelector('video:not(.bgv)');if(v){if(d.vs==='play')v.play().catch(()=>{});else v.pause()}}lastVc=d.vc}};
 es.onerror=()=>{es.close();vsSet('작업 PC(예배 도우미)와 연결이 끊겼어요. 다시 연결하는 중…',true);off.style.display=${mode === 'lower' ? "'none'" : "'block'"};setTimeout(conn,2000)}}
/* 카운트다운: 작업 PC에서 보낸 끝 시각까지 이 화면에서 스스로 셈 */
var SF='auto';function sfRun(){if(MODE!=='stage')return;const m=SF==='auto'?(innerWidth/innerHeight>1.7?'r169':'contain'):SF;const c=document.documentElement.classList;c.toggle('r169',m==='r169');c.toggle('cov',m==='cover')}addEventListener('resize',sfRun);
var CDV=null,CDOFF=0;function cdRun(){if(typeof cdPaintDoc==='function')cdPaintDoc(document,CDV,Date.now()+CDOFF,document.body)}setInterval(cdRun,250);
conn();addEventListener('resize',()=>{if(LW)st.querySelectorAll('.lwl').forEach(fitLower);const L=document.getElementById('scl');if(L)L.querySelectorAll('.lwl').forEach(fitLower)});
${cam || stg ? `/* 카메라 영상: 작업 PC와 바로 연결 (WebRTC, 같은 공유기) */
var rtcOn=${cam ? 1 : 0},scCur=null;
const cv=document.getElementById('cv');let pc=null,rt=0;
/* 카메라 바꿀 때 전환 효과: fade = 바로 전 화면을 멈춘 그림으로 덮고 서서히 사라지게, black = 검게 했다가 다시 */
var ctN=null;function camTr(t){if(!cv||!cv.videoWidth)return;const d=Math.max(.1,+t.dur||.5);
  if(t.type==='black'){cv.style.transition='opacity '+(d/2)+'s ease';cv.style.opacity='0';setTimeout(()=>{cv.style.opacity='1'},d/2*1000+80);return}
  if(t.type!=='fade')return;const c=document.createElement('canvas');c.width=cv.videoWidth;c.height=cv.videoHeight;try{c.getContext('2d').drawImage(cv,0,0)}catch(e){return}
  c.style.cssText='position:fixed;inset:0;width:100%;height:100%;object-fit:'+(cv.style.objectFit||'cover')+';pointer-events:none';cv.after(c);
  setTimeout(()=>{c.style.transition='opacity '+d+'s ease';c.style.opacity='0';setTimeout(()=>c.remove(),d*1000+120)},200)}var camErr='';function camSay(t){camErr=t;if(t)vsSet(t,true);else vsSet('✓ 카메라 연결됨 ('+NAME+')',false)}
function again(ms){clearTimeout(rt);rt=setTimeout(rtc,ms||2000)}
async function rtc(){try{if(pc)try{pc.close()}catch(e){}pc=new RTCPeerConnection({iceServers:[]});const me=pc;
  pc.addTransceiver('video',{direction:'recvonly'});pc.addTransceiver('audio',{direction:'recvonly'});
  pc.ontrack=e=>{camSay('');const s=e.streams&&e.streams[0]||new MediaStream([e.track]);if(cv.srcObject!==s)cv.srcObject=s;cv.muted=MODE==='stage';cv.play().catch(()=>{cv.muted=true;cv.play().catch(()=>{})})};
  pc.onconnectionstatechange=()=>{if(me!==pc)return;const c=pc.connectionState;if(c==='failed'||c==='closed')again(2000);if(c==='disconnected')setTimeout(()=>{if(me===pc&&pc.connectionState!=='connected')again(100)},3000)};
  const o=await pc.createOffer();await pc.setLocalDescription(o);
  await new Promise(r=>{if(pc.iceGatheringState==='complete')return r();pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete')r()});setTimeout(r,1500)});
  const res=await fetch('/rtc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sdp:pc.localDescription.sdp})});
  if(!res.ok){const t=await res.text().catch(()=>'');camSay(t==='off'?"작업 PC에서 '카메라+자막 보내기'가 꺼져 있어요 (다른 PC로 보내기 → 카메라 설정)":t==='timeout'?'작업 PC가 응답하지 않아요. 예배 도우미가 켜져 있는지 확인해 주세요':'작업 PC에서 카메라를 열지 못했어요 — '+t);again(3000);return}
  const j=await res.json();await pc.setRemoteDescription({type:'answer',sdp:j.sdp});setTimeout(()=>{if(me===pc&&pc.connectionState!=='connected')camSay('카메라 영상 연결이 안 돼요. 작업 PC의 방화벽(예배 도우미 허용)과 같은 공유기인지 확인해 주세요')},8000)}catch(e){camSay('카메라 연결 오류 — '+(e&&e.message||e));again(3000)}}
if(rtcOn)rtc();` : ''}</script></body></html>`;
}
function sendFile(req, res, f, type) {
  let size; try { size = fs.statSync(f).size; } catch (e) { res.writeHead(404); res.end(); return; }
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=86400', 'Access-Control-Allow-Origin': '*' };
  const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (r) {
    let a = r[1] ? +r[1] : 0, b = r[2] ? +r[2] : size - 1; if (!r[1] && r[2]) { a = Math.max(0, size - +r[2]); b = size - 1; }
    if (a >= size || a > b) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    b = Math.min(b, size - 1);
    res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 });
    fs.createReadStream(f, { start: a, end: b }).pipe(res);
  } else { res.writeHead(200, { ...h, 'Content-Length': size }); fs.createReadStream(f).pipe(res); }
}
// 카메라 영상 연결 요청: 받는 쪽(OBS)의 제안을 화면 쪽(카메라를 가진 곳)에 넘기고 답을 돌려줌
const RTC = new Map(); let rtcN = 0;
function rtcOffer(req, res) {
  let b = ''; req.on('data', c => { b += c; if (b.length > 2e5) req.destroy(); });
  req.on('end', () => {
    let sdp = ''; try { sdp = String(JSON.parse(b).sdp || ''); } catch (e) {}
    if (!sdp || !mainWin || mainWin.isDestroyed()) { res.writeHead(400); res.end(); return; }
    const id = ++rtcN; const t = setTimeout(() => { if (RTC.delete(id)) { res.writeHead(503); res.end('timeout'); } }, 12000);
    RTC.set(id, { res, t }); mainWin.webContents.send('rtc-offer', { id, sdp });
  });
}
ipcMain.on('rtc-answer', (e, a) => {
  const r = RTC.get(a && a.id); if (!r) return; RTC.delete(a.id); clearTimeout(r.t);
  if (a.sdp) { r.res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); r.res.end(JSON.stringify({ sdp: a.sdp })); }
  else { r.res.writeHead(503); r.res.end(String(a.err || 'off')); }
});
/* ---------- 휴대폰 리모컨: /r 페이지 → 비밀번호 확인 → 상태 받기(/r/events), 조작 보내기(/r/cmd) ---------- */
const REM = { on: false, pin: '', pin2: '', clients: new Set(), state: { on: false }, fail: new Map() };
const REM_GO = new Set(['next', 'prev', 'hello']);   // 설교자용(넘기기만)이 할 수 있는 것
function remRole(pin) { pin = String(pin || ''); if (!REM.on || !/^\d{4}$/.test(pin)) return ''; if (pin === REM.pin) return 'all'; if (REM.pin2 && pin === REM.pin2) return 'go'; return ''; }
function remIp(req) { const cf = req.headers && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']); if (cf) return String(cf).split(',')[0].trim(); return String(req.socket && req.socket.remoteAddress || ''); }
function remBlocked(req) { const f = REM.fail.get(remIp(req)); return !!(f && f.n >= 8 && Date.now() - f.t < 60000); }
function remBad(req) { const ip = remIp(req), f = REM.fail.get(ip) || { n: 0, t: 0 }; if (Date.now() - f.t > 60000) f.n = 0; f.n++; f.t = Date.now(); REM.fail.set(ip, f); }
function remNotify() { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('remote-clients', REM.clients.size); }
function remBody(req, cb) { let b = ''; req.on('data', c => { b += c; if (b.length > 20000) req.destroy(); }); req.on('end', () => { let o = {}; try { o = JSON.parse(b) || {}; } catch (e) {} cb(o); }); }
function remKick(why) { const line = `data: ${JSON.stringify({ bye: why })}\n\n`; for (const c of REM.clients) { try { c.res.write(line); c.res.end(); } catch (e) {} } REM.clients.clear(); remNotify(); }
ipcMain.handle('remoteSet', (e, o) => { o = o || {}; const was = REM.on, pin = REM.pin, pin2 = REM.pin2;
  REM.on = !!o.on; REM.pin = String(o.pin || ''); REM.pin2 = String(o.pin2 || '');
  if (was && !REM.on) { remKick('off'); tunnelStop(); }
  else if (REM.on && (pin !== REM.pin || pin2 !== REM.pin2)) { for (const c of [...REM.clients]) { if (remRole(c.pin) !== c.role) { try { c.res.write(`data: ${JSON.stringify({ bye: 'pin' })}\n\n`); c.res.end(); } catch (e) {} REM.clients.delete(c); } } remNotify(); }
  return true; });
/* ---------- 모바일 데이터(5G/LTE)용 리모컨: Cloudflare Quick Tunnel (cloudflared) ---------- */
const TUN = { p: null, url: '', state: 'off', err: '', bin: '', dlPct: 0, starting: false };
function tunSend() {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('remote-tunnel-status', { state: TUN.state, url: TUN.url, err: TUN.err, dlPct: TUN.dlPct, hasBin: !!findCloudflared() });
  }
}
function tunBinName() { return process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'; }
function tunCacheDir() { return path.join(app.getPath('userData'), 'bin'); }
function findCloudflared() {
  const name = tunBinName();
  const cands = [
    path.join(tunCacheDir(), name),
    ...(process.platform === 'win32'
      ? [
          path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', name),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', name)
        ]
      : ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'])
  ];
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of pathDirs) cands.push(path.join(d, name));
  for (const c of cands) { try { if (fs.existsSync(c) && fs.statSync(c).isFile()) return c; } catch (_) {} }
  return '';
}
function tunHttpDownload(url, dest, onPct, redirects) {
  return new Promise((resolve, reject) => {
    if ((redirects || 0) > 6) return reject(new Error('리다이렉트가 너무 많아요'));
    const req = https.get(url, { headers: { 'User-Agent': 'WorshipPrep' }, timeout: 25000 }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).href;
        tunHttpDownload(nextUrl, dest, onPct, (redirects || 0) + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`다운로드 실패 (HTTP ${res.statusCode})`)); }
      const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
      let got = 0;
      const out = fs.createWriteStream(dest);
      res.on('data', chunk => {
        got += chunk.length;
        if (total && onPct) onPct(Math.min(99, Math.round(got * 100 / total)));
      });
      res.pipe(out);
      out.on('finish', () => { out.close(() => { if (onPct) onPct(100); resolve(dest); }); });
      out.on('error', err => { try { fs.unlinkSync(dest); } catch (_) {} reject(err); });
    });
    req.on('timeout', () => { req.destroy(new Error('다운로드 시간이 초과되었어요')); });
    req.on('error', reject);
  });
}
async function ensureCloudflared() {
  const found = findCloudflared();
  if (found) return found;
  const dir = tunCacheDir();
  fs.mkdirSync(dir, { recursive: true });
  const binPath = path.join(dir, tunBinName());
  TUN.state = 'downloading'; TUN.dlPct = 0; TUN.err = ''; tunSend();
  let dlUrl = '';
  let isTgz = false;
  if (process.platform === 'win32') {
    dlUrl = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
  } else if (process.platform === 'darwin') {
    isTgz = true;
    dlUrl = process.arch === 'arm64'
      ? 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-arm64.tgz'
      : 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz';
  } else {
    throw new Error('이 운영체제에서는 자동 다운로드를 지원하지 않아요.');
  }
  const tmpFile = isTgz ? path.join(dir, 'cloudflared.tgz') : (binPath + '.tmp');
  await tunHttpDownload(dlUrl, tmpFile, pct => { TUN.dlPct = pct; tunSend(); });
  if (isTgz) {
    await new Promise((resolve, reject) => {
      const t = spawn('/usr/bin/tar', ['-xzf', tmpFile, '-C', dir], { stdio: 'ignore' });
      t.on('error', reject);
      t.on('close', code => code === 0 ? resolve() : reject(new Error('압축 해제에 실패했어요.')));
    });
    try { fs.unlinkSync(tmpFile); } catch (_) {}
    try { fs.chmodSync(binPath, 0o755); } catch (_) {}
  } else {
    try { if (fs.existsSync(binPath)) fs.unlinkSync(binPath); } catch (_) {}
    fs.renameSync(tmpFile, binPath);
  }
  if (!fs.existsSync(binPath)) throw new Error('cloudflared 실행 파일을 준비하지 못했어요.');
  return binPath;
}
function tunnelStop() {
  if (TUN.p) {
    try { TUN.p.kill('SIGTERM'); } catch (_) {}
    const oldP = TUN.p;
    setTimeout(() => { try { if (!oldP.killed) oldP.kill('SIGKILL'); } catch (_) {} }, 1200);
    TUN.p = null;
  }
  TUN.url = ''; TUN.state = 'off'; TUN.err = ''; TUN.dlPct = 0; TUN.starting = false;
  tunSend();
  return { ok: true, state: 'off', url: '' };
}
async function tunnelStart(port) {
  if (TUN.starting) return { ok: false, err: '이미 연결을 시작하는 중이에요.' };
  if (TUN.p && TUN.url && TUN.state === 'on') return { ok: true, state: 'on', url: TUN.url };
  tunnelStop();
  const targetPort = Math.max(1024, Math.min(65535, +port || CAST.port || 7480));
  TUN.starting = true; TUN.state = 'starting'; TUN.err = ''; TUN.url = ''; tunSend();
  let bin = '';
  try {
    bin = await ensureCloudflared();
  } catch (err) {
    TUN.starting = false; TUN.state = 'error'; TUN.err = String(err && err.message || err); tunSend();
    return { ok: false, err: TUN.err };
  }
  TUN.state = 'starting'; TUN.err = ''; tunSend();
  return new Promise(resolve => {
    let settled = false;
    const finish = (ok, err) => {
      if (settled) return;
      settled = true;
      TUN.starting = false;
      clearTimeout(timer);
      if (!ok) {
        TUN.state = 'error'; TUN.err = err || '외부 주소를 만들지 못했어요.'; TUN.url = '';
        if (TUN.p) { try { TUN.p.kill('SIGKILL'); } catch (_) {} TUN.p = null; }
        tunSend();
        resolve({ ok: false, err: TUN.err });
      } else {
        TUN.state = 'on'; TUN.err = '';
        tunSend();
        resolve({ ok: true, state: 'on', url: TUN.url });
      }
    };
    const timer = setTimeout(() => finish(false, '외부 주소 발급 시간이 초과되었어요. 인터넷 연결을 확인해 주세요.'), 30000);
    let p;
    try {
      p = spawn(bin, ['tunnel', '--url', `http://127.0.0.1:${targetPort}`, '--no-autoupdate'], { windowsHide: true });
    } catch (err) {
      finish(false, 'cloudflared 실행 오류: ' + (err && err.message || err));
      return;
    }
    TUN.p = p;
    const onData = chunk => {
      const txt = String(chunk || '');
      const m = txt.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !TUN.url) {
        TUN.url = m[0];
        finish(true);
      }
    };
    if (p.stdout) p.stdout.on('data', onData);
    if (p.stderr) p.stderr.on('data', onData);
    p.on('error', err => finish(false, String(err && err.message || err)));
    p.on('close', code => {
      if (TUN.p === p) {
        TUN.p = null;
        if (!settled) finish(false, `터널 연결이 종료되었어요 (코드 ${code}).`);
        else { TUN.url = ''; TUN.state = 'off'; tunSend(); }
      }
    });
  });
}
ipcMain.handle('remoteTunnelStatus', () => ({ state: TUN.state, url: TUN.url, err: TUN.err, dlPct: TUN.dlPct, hasBin: !!findCloudflared() }));
ipcMain.handle('remoteTunnelStart', (e, o) => tunnelStart(o && o.port));
ipcMain.handle('remoteTunnelStop', () => tunnelStop());
ipcMain.on('remoteState', (e, st) => { REM.state = st || { on: false }; const line = `data: ${JSON.stringify(REM.state)}\n\n`; for (const c of REM.clients) { try { c.res.write(line); } catch (e) {} } });
/* WP_V12_UPGRADE_STATE */
const WP_UP = {
  on: false, rehearsal: false, emergency: false, autoCam: false,
  black: false, logo: false, freeze: false, ticker: '',
  stageMemo: '', urgentText: '',
  overlay: { on: false, title: '', sermon: '', preacher: '' },
  borderOn: false, borderOp: 0.55, bokehOn: false, bokehOp: 0.45,
  planName: '', curItem: '', nextItem: '', curText: '', nextText: '',
  slideIdx: 0, slideTotal: 0, svcSec: 0, sldSec: 0, updatedAt: Date.now()
};
const WP_UP_CLIENTS = new Set();
function wpUpBroadcast() {
  const line = `data: ${JSON.stringify(WP_UP)}\n\n`;
  for (const c of WP_UP_CLIENTS) { try { c.write(line); } catch (e) {} }
}
ipcMain.on('upgradeState', (e, st) => {
  if (!st || typeof st !== 'object') return;
  Object.assign(WP_UP, st);
  if (st.overlay && typeof st.overlay === 'object') WP_UP.overlay = Object.assign({}, WP_UP.overlay, st.overlay);
  WP_UP.updatedAt = Date.now();
  wpUpBroadcast();
});
function remHandler(req, res, u) {
  if (u === '/r/upgrade') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(JSON.stringify(WP_UP)); return true;
    }
    if (req.method === 'POST') {
      if (remBlocked(req)) { res.writeHead(429); res.end(); return true; }
      let body = '';
      req.on('data', ch => { body += ch; if (body.length > 65536) req.destroy(); });
      req.on('end', () => {
        try {
          const patch = JSON.parse(body || '{}');
          if (REM.on && remRole(patch.pin) !== 'all') { remBad(req); res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false })); return; }
          delete patch.pin;
          Object.assign(WP_UP, patch);
          if (patch.overlay && typeof patch.overlay === 'object') WP_UP.overlay = Object.assign({}, WP_UP.overlay, patch.overlay);
          WP_UP.updatedAt = Date.now();
          wpUpBroadcast();
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, state: WP_UP }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
        }
      });
      return true;
    }
  }
  if (u === '/r/upgrade/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    res.write('retry: 2000\n\n');
    res.write(`data: ${JSON.stringify(WP_UP)}\n\n`);
    WP_UP_CLIENTS.add(res);
    req.on('close', () => { WP_UP_CLIENTS.delete(res); });
    return true;
  }
  if (u === '/mc') {
    const h = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>사회석 프롬프터 · 예배 도우미</title>
<style>*{box-sizing:border-box}body{margin:0;background:#121318;color:#f1f3f8;font-family:"Noto Sans KR","Malgun Gothic",sans-serif;padding:20px 26px;display:flex;flex-direction:column;height:100vh;gap:14px;overflow:hidden}
.top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #2a2d37;padding-bottom:12px;gap:16px}
.times{display:flex;align-items:baseline;gap:20px;flex-wrap:wrap}.clock{font-size:44px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums}.svc{font-size:28px;font-weight:700;color:#60a5fa;font-variant-numeric:tabular-nums}.sld{font-size:18px;color:#9aa1b2;font-variant-numeric:tabular-nums}
.badge{padding:7px 16px;border-radius:999px;font-weight:800;font-size:18px;background:#ef4444;color:#fff;white-space:nowrap}
.main{display:grid;grid-template-columns:1.45fr 1fr;gap:16px;flex:1;min-height:0}
.card{background:#1a1c24;border:1.5px solid #2c303c;border-radius:14px;padding:18px 22px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.card.curc{border-color:#ef4444}.lbl{font-size:14px;font-weight:700;color:#9aa1b2;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:12px}.lbl>span:first-child{white-space:nowrap;flex:none}.lbl>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}
.title{font-size:32px;font-weight:800;color:#fff;line-height:1.25;margin-bottom:12px}
.lyric{font-size:34px;font-weight:700;line-height:1.42;color:#f8fafc;white-space:pre-line;overflow:auto;flex:1}
.nlyric{font-size:24px;font-weight:600;line-height:1.45;color:#cbd5e1;white-space:pre-line;overflow:auto;flex:1}
.memo{background:#231f16;border:3px solid #f59e0b;border-radius:14px;padding:14px 20px;font-size:28px;font-weight:800;color:#fde047;display:flex;align-items:center;gap:12px;min-height:66px}
.memo.empty{background:#181a20;border-color:#2c303c;color:#6b7280;font-size:18px;font-weight:600}
@media(max-width:860px){.main{grid-template-columns:1fr}.lyric{font-size:26px}.title{font-size:24px}.clock{font-size:32px}}
</style></head><body>
<div class="top">
  <div><div id="pName" style="font-size:16px;color:#9aa1b2;margin-bottom:2px">예배 순서</div>
    <div class="times"><span class="clock" id="clk">--:--:--</span><span class="svc" id="svcT">예배 00:00</span><span class="sld" id="sldT">현재 장 00:00</span></div>
  </div>
  <span class="badge" id="modeB">대기</span>
</div>
<div class="main">
  <div class="card curc">
    <div class="lbl"><span>지금 순서 · 화면</span><span id="cntI">-</span></div>
    <div class="title" id="curI">대기 중</div>
    <div class="lyric" id="curTxt"></div>
  </div>
  <div class="card">
    <div class="lbl"><span>다음 순서 · 다음 장</span><span id="nxtI">-</span></div>
    <div class="nlyric" id="nxtTxt"></div>
  </div>
</div>
<div class="memo empty" id="memoB">무대 · 사회석 메모 없음</div>
<script>
const fmt=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60,p=n=>String(n).padStart(2,'0');return h?p(h)+':'+p(m)+':'+p(r):p(m)+':'+p(r)};
function paintClock(){const n=new Date();clk.textContent=n.toTimeString().slice(0,8)}
setInterval(paintClock,500);paintClock();
function apply(d){
  pName.textContent=d.planName||'예배 순서';
  svcT.textContent='예배 '+fmt(d.svcSec);
  sldT.textContent='현재 장 '+fmt(d.sldSec);
  curI.textContent=d.curItem||'대기 중';
  curTxt.textContent=d.curText||'';
  nxtI.textContent=d.nextItem||'-';
  nxtTxt.textContent=d.nextText||(d.nextItem?'':'마지막 장입니다');
  cntI.textContent=d.slideTotal?((d.slideIdx||0)+1)+' / '+d.slideTotal+'장':'-';
  const memo=(d.stageMemo||'').trim();
  memoB.textContent=memo?('📢 '+memo):'무대 · 사회석 메모 없음';
  memoB.className='memo'+(memo?'':' empty');
  const txt=d.emergency?'비상 송출':(d.black?'검은 화면':(d.logo?'로고 화면':(d.freeze?'화면 멈춤':(d.rehearsal?'리허설':(d.on?'LIVE':'대기')))));
  modeB.textContent=txt;
  modeB.style.background=d.emergency||d.on?'#ef4444':(d.rehearsal||d.logo||d.freeze?'#d97706':'#475569');
}
function conn(){
  const es=new EventSource('/r/upgrade/events');
  es.onmessage=e=>{try{apply(JSON.parse(e.data))}catch(_){}};
  es.onerror=()=>{es.close();setTimeout(conn,2000)};
}
conn();
fetch('/r/upgrade').then(r=>r.json()).then(apply).catch(()=>{});
</script></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(h); return true;
  }
  if (u === '/triple') {
    const h = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>성도석 3분할 미리보기 · 예배 도우미</title>
<style>*{box-sizing:border-box}body{margin:0;background:#0a0b0e;color:#f1f3f8;font-family:"Noto Sans KR","Malgun Gothic",sans-serif;display:grid;grid-template-columns:1fr 1.25fr 1fr;height:100vh;gap:6px;padding:6px}
.pane{background:#181a20;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:22px;text-align:center;border:1.5px solid #2d313d;border-radius:10px;overflow:hidden}
.kf{background:repeating-conic-gradient(#1b1d24 0% 25%,#242731 0% 50%) 50%/22px 22px;border-color:#3b82f6}
.lbl{font-size:13px;font-weight:700;color:#9aa1b2;margin-bottom:10px}.sub{font-size:15px;color:#60a5fa;margin-bottom:10px;font-weight:700}.txt{font-size:26px;font-weight:700;line-height:1.4;white-space:pre-line;word-break:keep-all}</style></head><body>
<div class="pane"><div class="lbl">좌 화면 (성도석)</div><div class="sub" id="lSub">-</div><div class="txt" id="lTxt">대기 중</div></div>
<div class="pane kf"><div class="lbl">중앙 화면 (KEY / FILL 자막)</div><div class="sub" id="cSub">투명 배경</div><div class="txt" id="cTxt">투명 자막 영역</div></div>
<div class="pane"><div class="lbl">우 화면 (안내 · 다음)</div><div class="sub" id="rSub">다음 순서</div><div class="txt" id="rTxt">-</div></div>
<script>
function apply(d){
  lSub.textContent=d.curItem||'성도석';
  lTxt.textContent=d.black?'(검은 화면)':(d.logo?'(로고 화면)':(d.curText||d.curItem||'대기 중'));
  cSub.textContent=d.urgentText?'긴급문자 송출 중':(d.ticker?'하단 티커 송출 중':'투명 자막 영역');
  cTxt.textContent=d.urgentText||d.ticker||d.curText||d.curItem||'투명 자막 영역';
  rSub.textContent='다음: '+(d.nextItem||'-');
  rTxt.textContent=d.nextText||(d.nextItem||'마지막 장입니다');
}
function conn(){
  const es=new EventSource('/r/upgrade/events');
  es.onmessage=e=>{try{apply(JSON.parse(e.data))}catch(_){}};
  es.onerror=()=>{es.close();setTimeout(conn,2000)};
}
conn();
fetch('/r/upgrade').then(r=>r.json()).then(apply).catch(()=>{});
</script></body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(h); return true;
  }
  if (u === '/r' || u === '/remote') { let h = ''; try { h = fs.readFileSync(path.join(__dirname, 'app', 'remote.html'), 'utf8'); } catch (e) { h = 'remote page missing'; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(h); return true; }
  if (u === '/r/stage.css') { res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end((CAST.font ? '@font-face{font-family:"배달의민족 도현";src:local("배달의민족 도현"),local("BM DoHyeon"),url(/font)}' : '') + (CAST.css.stage || '')); return true; }
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); res.end(JSON.stringify(o || {})); };
  if (u === '/r/login' && req.method === 'POST') { remBody(req, o => { if (!REM.on) return json(503, { err: 'off' }); if (remBlocked(req)) return json(429, { err: 'wait' });
      const role = remRole(o.pin); if (!role) { remBad(req); return json(403, { err: 'pin' }); } json(200, { role }); }); return true; }
  if (u === '/r/state') { const q = new URL(req.url, 'http://x').searchParams; const pin = q.get('pin') || '', role = remRole(pin);
    if (!REM.on) { json(503, { err: 'off' }); return true; } if (remBlocked(req)) { json(429, { err: 'wait' }); return true; }
    if (!role) { remBad(req); json(403, { err: 'pin' }); return true; }
    json(200, { ...REM.state, role }); return true; }
  if (u === '/r/events') { const q = new URL(req.url, 'http://x').searchParams; const pin = q.get('pin') || '', role = remRole(pin);
    if (!REM.on) { res.writeHead(503); res.end(); return true; } if (remBlocked(req)) { res.writeHead(429); res.end(); return true; }
    if (!role) { remBad(req); res.writeHead(403); res.end(); return true; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n'); res.write(`data: ${JSON.stringify({ ...REM.state, role })}\n\n`);
    const c = { res, pin, role }; REM.clients.add(c); remNotify();
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('remote-cmd', { c: 'hello' });
    req.on('close', () => { REM.clients.delete(c); remNotify(); }); return true; }
  if (u === '/r/cmd' && req.method === 'POST') { remBody(req, o => { if (!REM.on) return json(503, {}); if (remBlocked(req)) return json(429, {});
      const role = remRole(o.pin); if (!role) { remBad(req); return json(403, {}); }
      const c = String(o.c || ''); if (!/^[a-z]{2,8}$/.test(c) || (role === 'go' && !REM_GO.has(c))) return json(400, {});
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('remote-cmd', { c, a: o.a == null ? '' : String(o.a).slice(0, 6000) }); json(200, { ok: true }); }); return true; }
  return false;
}
function castHandler(req, res) {
  let u = '/'; try { u = decodeURIComponent((req.url || '/').split('?')[0]); } catch (e) { res.writeHead(400); res.end('bad request'); return; }
  if (u === '/r' || u.startsWith('/r/') || u === '/remote' || u === '/mc' || u === '/triple') { if (remHandler(req, res, u)) return; }
  if (u === '/' || u === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>예배 도우미</title><body style="font:18px sans-serif;padding:30px;line-height:1.8"><h2>예배 도우미 · 보내는 화면</h2><p><a href="/stage">/stage</a> 발표 화면 그대로 (OBS 브라우저 소스 1920×1200, 또는 크롬에서 F11)</p><p><a href="/lower">/lower</a> 방송용: 찬양은 자막(배경 투명), 사도신경·성경 등은 원래 화면 (OBS 브라우저 소스 1920×1080)</p><p><a href="/cam">/cam</a> 카메라+자막(DSK): 작업 PC의 카메라 영상 위에 방송용 자막 (OBS 브라우저 소스 1920×1080)</p><p><a href="/mc">/mc</a> 사회석 프롬프터 (태블릿·노트북용 실시간 현재/다음 가사 · 무대 메모)</p><p><a href="/triple">/triple</a> 성도석 3분할 미리보기</p><p><a href="/r">/r</a> 휴대폰 리모컨</p></body></html>`); return;
  }
  if (u === '/rtc' && req.method === 'POST') { rtcOffer(req, res); return; }
  if (u === '/stage' || u === '/lower' || u === '/cam') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(viewerPage(u.slice(1))); return; }
  if (u === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    res.write('retry: 2000\n\n'); res.write(`data: ${JSON.stringify({ ...CAST.state, force: true })}\n\n`);
    CAST.clients.add(res); castNotify();
    req.on('close', () => { CAST.clients.delete(res); castNotify(); }); return;
  }
  /* 기본 배경 그림 (프로그램 안 app/bg 폴더) */
  { const m = /^\/bg\/([\w.-]+\.(jpg|png))$/.exec(u); if (m) { sendFile(req, res, path.join(__dirname, 'app', 'bg', m[1]), m[2] === 'png' ? 'image/png' : 'image/jpeg'); return; } }
  /* 오버레이 템플릿 PNG (templates/overlays_16x9, overlays_16x10) */
  { const m = /^\/tpl\/(overlays_16x(?:9|10)\/[^/\\]+\.png)$/.exec(u); if (m) { const base = path.resolve(resolveTplDir()), full = path.resolve(base, m[1]); if (full.startsWith(base + path.sep)) { sendFile(req, res, full, 'image/png'); return; } } }
  if (u === '/font' && CAST.font) { sendFile(req, res, CAST.font, /\.otf$/i.test(CAST.font) ? 'font/otf' : 'font/ttf'); return; }
  const m = /^\/a\/([\w-]+)$/.exec(u);
  if (m && CAST.assets.has(m[1])) { const a = CAST.assets.get(m[1]); sendFile(req, res, a.file, a.type); return; }
  res.writeHead(404); res.end('not found');
}
function castNotify() { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('cast-clients', CAST.clients.size); }
function castBroadcast() { const line = `data: ${JSON.stringify(CAST.state)}\n\n`; for (const c of CAST.clients) { try { c.write(line); } catch (e) {} } }
function castStop() {
  tunnelStop();
  if (CAST.ka) { clearInterval(CAST.ka); CAST.ka = null; }
  for (const c of CAST.clients) { try { c.end(); } catch (e) {} } CAST.clients.clear();
  for (const c of REM.clients) { try { c.res.end(); } catch (e) {} } REM.clients.clear(); remNotify();
  for (const c of WP_UP_CLIENTS) { try { c.end(); } catch (e) {} } WP_UP_CLIENTS.clear();
  if (CAST.srv) { try { CAST.srv.close(); } catch (e) {} CAST.srv = null; } CAST.port = 0; castNotify();
}
ipcMain.handle('castStart', (e, o) => new Promise(resolve => {
  o = o || {}; if (o.css) CAST.css = o.css; if (o.js) CAST.js = o.js;
  const port = Math.max(1024, Math.min(65535, +o.port || 7480));
  if (CAST.srv && CAST.port === port) { resolve({ ok: true, port, ips: castIPs(), font: !!CAST.font }); return; }
  castStop();
  try { fs.mkdirSync(castDir(), { recursive: true }); } catch (err) {}
  if (CAST.font === null) CAST.font = findFont() || false;
  const srv = http.createServer(castHandler);
  srv.on('error', err => { CAST.srv = null; resolve({ ok: false, reason: err.code === 'EADDRINUSE' ? `포트 ${port}을(를) 다른 프로그램이 쓰고 있어요. 다른 번호로 바꿔 주세요.` : String(err.message || err) }); });
  srv.listen(port, '0.0.0.0', () => {
    CAST.srv = srv; CAST.port = port;
    CAST.ka = setInterval(() => { for (const c of CAST.clients) { try { c.write(': ka\n\n'); } catch (e) {} } for (const c of REM.clients) { try { c.res.write(': ka\n\n'); } catch (e) {} } for (const c of WP_UP_CLIENTS) { try { c.write(': ka\n\n'); } catch (e) {} } }, 15000);
    resolve({ ok: true, port, ips: castIPs(), font: !!CAST.font });
  });
}));
ipcMain.handle('castStop', () => { castStop(); return true; });
ipcMain.handle('castInfo', () => ({ on: !!CAST.srv, port: CAST.port, ips: castIPs(), clients: CAST.clients.size, font: !!CAST.font }));
ipcMain.handle('castHas', (e, keys) => (keys || []).filter(k => CAST.assets.has(k)));
ipcMain.handle('castAsset', (e, key, type, data) => {
  if (!/^[\w-]+$/.test(key)) return false;
  if (CAST.assets.has(key)) return true;
  const f = path.join(castDir(), key);
  try { fs.mkdirSync(castDir(), { recursive: true }); fs.writeFileSync(f, Buffer.from(data)); CAST.assets.set(key, { file: f, type: type || 'application/octet-stream' }); return true; } catch (err) { return false; }
});
ipcMain.on('castState', (e, st) => { const cd = st.cd && typeof st.cd === 'object' && st.cd.on ? { on: true, end: +st.cd.end || 0, now: +st.cd.now || 0, msg: String(st.cd.msg || '').slice(0, 80), look: st.cd.look === 'corner' ? 'corner' : 'full', obs: !!st.cd.obs } : null; CAST.state = { sf: ['auto','contain','r169','cover'].includes(st.sf) ? st.sf : 'auto', cd, seq: (CAST.state.seq || 0) + 1, stage: String(st.stage || ''), lower: String(st.lower || ''), vc: +st.vc || 0, vs: String(st.vs || ''), lf: +st.lf || 0, cf: String(st.cf || ''), co: !!st.co, cl: String(st.cl || ''), clf: +st.clf || 0, on: !!st.on, test: !!st.test, sc: !!st.sc, sl: String(st.sl || ''), sb: !!st.sb, logo: !!st.logo, logoHtml: String(st.logoHtml || ''), ovHtml: String(st.ovHtml || ''), ct: st.ct && typeof st.ct === 'object' ? { type: String(st.ct.type || 'cut'), dur: +st.ct.dur || 0, n: +st.ct.n || 0 } : null, tr: st.tr && typeof st.tr === 'object' ? { k: String(st.tr.k || 'none'), d: +st.tr.d || 0, dir: +st.tr.dir || 1 } : null }; castBroadcast(); });
app.on('will-quit', () => { castStop(); try { fs.rmSync(castDir(), { recursive: true, force: true }); } catch (e) {} });

// ---------- 자동 업데이트 (GitHub Releases: dwarf151-dotcom/Worship-Prep-MAC) ----------
const UPD_OWNER = 'dwarf151-dotcom';
const UPD_REPO = 'Worship-Prep-MAC';
const UPD_RELEASES_URL = `https://github.com/${UPD_OWNER}/${UPD_REPO}/releases/latest`;
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch (_) { autoUpdater = null; }

const UPD = {
  state: 'idle',
  version: app.getVersion(),
  latest: '',
  notes: '',
  percent: 0,
  bps: 0,
  manual: false,
  portable: !!process.env.PORTABLE_EXECUTABLE_DIR,
  packaged: !!app.isPackaged,
  checking: false,
  error: ''
};

function updSend(patch) {
  Object.assign(UPD, patch || {});
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('update-status', { ...UPD });
  }
}

function cmpSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(x => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

function fetchLatestReleaseFallback() {
  const https = require('https');
  return new Promise((resolve, reject) => {
    const req = https.get({
      hostname: 'api.github.com',
      path: `/repos/${UPD_OWNER}/${UPD_REPO}/releases/latest`,
      headers: { 'User-Agent': `WorshipPrep/${app.getVersion()}`, Accept: 'application/vnd.github+json' },
      timeout: 10000
    }, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        if (res.statusCode === 404) { resolve({ none: true }); return; }
        if (res.statusCode < 200 || res.statusCode >= 300) { reject(new Error('HTTP ' + res.statusCode)); return; }
        try { resolve(JSON.parse(body)); } catch (err) { reject(err); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('연결 시간이 초과되었습니다.')); });
    req.on('error', reject);
  });
}

function friendlyUpdErr(err) {
  const msg = String((err && err.message) || err || '');
  if (/404|Not Found|No published versions|Cannot find latest\.yml/i.test(msg)) {
    return '아직 GitHub에 배포된 업데이트 파일이 없습니다. (현재 최신 상태)';
  }
  if (/ENOTFOUND|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ETIMEDOUT|ECONNREFUSED|network/i.test(msg)) {
    return '인터넷 연결을 확인해 주세요.';
  }
  if (/code signature|Could not get code signature|ShipIt/i.test(msg)) {
    return 'macOS 보안 서명이 없어 자동 설치 대신 GitHub 릴리즈 페이지에서 새 .dmg를 받아 설치해 주세요.';
  }
  return msg.slice(0, 180) || '업데이트 확인 중 오류가 발생했습니다.';
}

function initAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    updSend({ state: 'checking', checking: true, error: '' });
  });
  autoUpdater.on('update-available', info => {
    const ver = String((info && info.version) || '');
    const notes = typeof (info && info.releaseNotes) === 'string'
      ? info.releaseNotes
      : Array.isArray(info && info.releaseNotes)
        ? info.releaseNotes.map(n => n.note || '').join('\n')
        : '';
    updSend({ state: 'available', checking: false, latest: ver, notes: notes.replace(/<[^>]+>/g, '').trim(), percent: 0, error: '' });
  });
  autoUpdater.on('update-not-available', info => {
    updSend({ state: 'up-to-date', checking: false, latest: String((info && info.version) || app.getVersion()), error: '' });
  });
  autoUpdater.on('download-progress', p => {
    updSend({ state: 'downloading', checking: false, percent: Math.round((p && p.percent) || 0), bps: Math.round((p && p.bytesPerSecond) || 0), error: '' });
  });
  autoUpdater.on('update-downloaded', info => {
    updSend({ state: 'downloaded', checking: false, latest: String((info && info.version) || UPD.latest), percent: 100, error: '' });
  });
  autoUpdater.on('error', err => {
    const txt = friendlyUpdErr(err);
    const isEmptyRepo = /배포된 업데이트 파일이 없습니다/.test(txt);
    updSend({ state: isEmptyRepo ? 'up-to-date' : 'error', checking: false, error: isEmptyRepo ? '' : txt, notes: isEmptyRepo ? txt : UPD.notes });
  });
}

async function runUpdateCheck(manual) {
  if (UPD.checking) return { ...UPD };
  UPD.manual = !!manual;
  // 설치형(NSIS)으로 패키징된 실행본은 electron-updater로 자동 다운로드/설치까지 지원
  if (app.isPackaged && !UPD.portable && autoUpdater) {
    try {
      updSend({ state: 'checking', checking: true, error: '', manual: !!manual });
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const txt = friendlyUpdErr(err);
      const isEmptyRepo = /배포된 업데이트 파일이 없습니다/.test(txt);
      updSend({ state: isEmptyRepo ? 'up-to-date' : 'error', checking: false, error: isEmptyRepo ? '' : txt, notes: isEmptyRepo ? txt : '' });
    }
    return { ...UPD };
  }
  // 개발 실행 또는 포터블(.exe) 실행: GitHub Releases API로 최신 버전 확인 후 다운로드 안내
  try {
    updSend({ state: 'checking', checking: true, error: '', manual: !!manual });
    const rel = await fetchLatestReleaseFallback();
    if (!rel || rel.none) {
      updSend({ state: 'up-to-date', checking: false, latest: app.getVersion(), notes: '아직 GitHub에 배포된 릴리즈가 없습니다.', error: '' });
      return { ...UPD };
    }
    const tag = String(rel.tag_name || rel.name || '').replace(/^v/i, '');
    const isNew = tag && cmpSemver(tag, app.getVersion()) > 0;
    updSend({
      state: isNew ? 'available' : 'up-to-date',
      checking: false,
      latest: tag || app.getVersion(),
      notes: String(rel.body || '').trim(),
      error: ''
    });
  } catch (err) {
    updSend({ state: 'error', checking: false, error: friendlyUpdErr(err) });
  }
  return { ...UPD };
}

ipcMain.handle('appVersion', () => ({ version: app.getVersion(), packaged: !!app.isPackaged, portable: !!UPD.portable, repo: `${UPD_OWNER}/${UPD_REPO}` }));
ipcMain.handle('updateCheck', (e, opts) => runUpdateCheck(!!(opts && opts.manual)));
ipcMain.handle('updateDownload', async () => {
  if (!app.isPackaged || UPD.portable || !autoUpdater) {
    shell.openExternal(UPD_RELEASES_URL);
    return { ok: true, external: true };
  }
  try {
    updSend({ state: 'downloading', percent: 0, error: '' });
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    updSend({ state: 'error', error: friendlyUpdErr(err) });
    return { ok: false, error: friendlyUpdErr(err) };
  }
});
ipcMain.handle('updateInstall', () => {
  if (app.isPackaged && !UPD.portable && autoUpdater && UPD.state === 'downloaded') {
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return true;
  }
  shell.openExternal(UPD_RELEASES_URL);
  return false;
});
ipcMain.handle('updateOpenReleases', () => { shell.openExternal(UPD_RELEASES_URL); return true; });

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  ensureData();
  initAutoUpdater();
  createMain();
  if (mainWin) {
    mainWin.webContents.once('did-finish-load', () => {
      // 시작 6초 뒤 자동 업데이트 확인 (발표 화면 송출 전 백그라운드 체크)
      setTimeout(() => { runUpdateCheck(false).catch(() => {}); }, 6000);
    });
  }
  ['display-added', 'display-removed', 'display-metrics-changed'].forEach(ev => screen.on(ev, () => setTimeout(displaysChanged, 500)));
});
app.on('window-all-closed', () => app.quit());
