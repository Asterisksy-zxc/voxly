// Voxly для Windows: окно Electron и сервер Voxly на этом же компьютере.
//
// Сервер (resources/server) — тот же server.js, что и у сайта. Он запускается
// как обычный node (сам Electron с ELECTRON_RUN_AS_NODE=1), слушает все
// сетевые адреса — поэтому к нему подключается и телефон (Voxly.apk) по Wi‑Fi.
// Ключ Gemini вводится при первом запуске и хранится в %APPDATA%\Voxly,
// зашифрованный средствами Windows (DPAPI). В установщик он не попадает.
'use strict';

const { app, BrowserWindow, ipcMain, shell, session, nativeTheme, safeStorage, Menu } = require('electron');
const { spawn, execFileSync } = require('child_process');
const { join, dirname } = require('path');
const fs = require('fs');
const net = require('net');
const os = require('os');
const crypto = require('crypto');

const SERVER_DIR = app.isPackaged ? join(process.resourcesPath, 'server') : join(__dirname, 'server');
// VOXLY_DATA_DIR — другая папка данных (переносная установка, проверки)
if (process.env.VOXLY_DATA_DIR) app.setPath('userData', process.env.VOXLY_DATA_DIR);
const DATA_DIR = app.getPath('userData'); // %APPDATA%\Voxly: голоса, журналы, настройки
const SETTINGS_FILE = join(DATA_DIR, 'settings.json');
const LOG_FILE = join(DATA_DIR, 'server.log');
const HOST = '127.0.0.1';

let win = null;
let server = null; // процесс сервера
let port = 0;
let quitting = false;
let setupState = { mode: 'start' };
let logTail = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- настройки ---------- */

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
}
function updateSettings(patch) { writeSettings({ ...readSettings(), ...patch }); }

function envKey(file) {
  try {
    const m = fs.readFileSync(file, 'utf8').match(/^\s*GEMINI_API_KEY\s*=\s*["']?([^"'\r\n#\s]+)/m);
    return m ? m[1] : '';
  } catch { return ''; }
}

function getKey() {
  const s = readSettings();
  if (s.keyEnc) {
    try { return safeStorage.decryptString(Buffer.from(s.keyEnc, 'base64')); } catch {}
  }
  if (s.key) return s.key;
  // переносная установка: .env рядом с Voxly.exe или в папке данных
  return envKey(join(dirname(process.execPath), '.env')) || envKey(join(DATA_DIR, '.env')) || process.env.GEMINI_API_KEY || '';
}

function saveKey(key) {
  const s = readSettings();
  delete s.key;
  delete s.keyEnc;
  if (safeStorage.isEncryptionAvailable()) s.keyEnc = safeStorage.encryptString(key).toString('base64');
  else s.key = key;
  writeSettings(s);
}

// Код доступа: без него к серверу в сети мог бы подключиться кто угодно
function accessCode() {
  const s = readSettings();
  if (s.code) return s.code;
  const code = String(crypto.randomInt(100000, 1000000));
  updateSettings({ code });
  return code;
}

/* ---------- сеть ---------- */

// Адреса этого компьютера в локальной сети — их вводят в Voxly на телефоне
function lanAddresses() {
  const virtual = /vEthernet|VirtualBox|VMware|WSL|Hyper-V|Loopback|docker|vbox/i;
  // виртуальные адаптеры по производителю: VirtualBox, VMware, Hyper-V
  const virtualMac = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d)/i;
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (virtual.test(name)) continue;
    for (const a of list || []) {
      const v4 = a.family === 'IPv4' || a.family === 4;
      if (v4 && !a.internal && !a.address.startsWith('169.254.') && !virtualMac.test(a.mac || '')) out.push(a.address);
    }
  }
  return [...new Set(out)].sort((a, b) => rank(a) - rank(b)).map((ip) => `http://${ip}:${port}`);
}

function portFree(p) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(p, () => s.close(() => resolve(true)));
  });
}

// Тот же порт, что в прошлый раз: от него зависят адрес для телефона
// и сохранённые настройки страницы (они привязаны к адресу)
async function pickPort() {
  const pref = Number(readSettings().port) || 3000;
  for (const p of [pref, ...Array.from({ length: 30 }, (_, i) => 3000 + i)]) {
    if (await portFree(p)) return p;
  }
  return 0;
}

/* ---------- сервер ---------- */

function remember(buf) {
  for (const line of String(buf).split(/\r?\n/)) {
    if (!line.trim()) continue;
    logTail.push(line);
    if (logTail.length > 30) logTail.shift();
  }
}

async function startServer(key) {
  port = await pickPort();
  if (!port) throw new Error('Порты 3000–3029 заняты другими программами.');
  updateSettings({ port });
  const code = accessCode();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const logStream = fs.createWriteStream(LOG_FILE, { flags: 'w' });
  logTail = [];

  const child = spawn(process.execPath, [join(SERVER_DIR, 'server.js')], {
    cwd: DATA_DIR,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(port), DATA_DIR, GEMINI_API_KEY: key, ACCESS_CODE: code },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  server = child;
  const onData = (buf) => { logStream.write(buf); remember(buf); };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);

  let ready = false;
  let exited = false;
  child.on('error', (err) => remember(err.message));
  child.on('exit', (exitCode) => {
    exited = true;
    logStream.end();
    if (server === child) server = null;
    // stopServer() помечает процесс — намеренную остановку не путаем со сбоем
    if (ready && !child.stopped && !quitting) {
      showSetup({ mode: 'error', title: 'Сервер Voxly остановился', message: `Код выхода ${exitCode}.`, log: logTail.join('\n') });
    }
  });

  // модели голоса и жестов загружаются несколько секунд
  const started = Date.now();
  while (!exited && !child.stopped && Date.now() - started < 180000) {
    try {
      const res = await fetch(`http://${HOST}:${port}/api/voices?code=${code}`, { signal: AbortSignal.timeout(2000) });
      if (res.ok && !child.stopped) { ready = true; return; }
    } catch {}
    await sleep(400);
  }
  if (child.stopped) throw Object.assign(new Error('cancelled'), { cancelled: true });
  stopServer();
  throw new Error(exited ? 'Сервер не запустился.' : 'Сервер не ответил за 3 минуты.');
}

function stopServer() {
  const child = server;
  server = null;
  if (!child) return;
  child.stopped = true;
  if (child.exitCode !== null) return;
  // /T — вместе с процессом распознавания жестов
  try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }
  catch { try { child.kill(); } catch {} }
}

/* ---------- окно ---------- */

const isLocal = (url) => String(url || '').startsWith(`http://${HOST}:${port}`);
const isSetup = (url) => String(url || '').startsWith('file:') && String(url).includes('setup.html');

function showSetup(state) {
  setupState = state;
  if (!win || win.isDestroyed()) return;
  if (isSetup(win.webContents.getURL())) win.webContents.send('setup:state', state);
  else win.loadFile(join(__dirname, 'setup.html'));
}

async function boot() {
  const key = getKey();
  if (!key) return showSetup({ mode: 'key' });
  showSetup({ mode: 'start' });
  try {
    await startServer(key);
    win.loadURL(`http://${HOST}:${port}/?code=${encodeURIComponent(accessCode())}#app`);
  } catch (err) {
    if (err.cancelled) return; // запуск отменили: ключ меняют или нажали «Повторить»
    showSetup({ mode: 'error', title: 'Voxly не запустился', message: err.message, log: logTail.join('\n') });
  }
}

// Проверяем ключ у Google до запуска; без интернета — сохраняем как есть
async function checkKey(key) {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(10000) });
    if (res.ok) return null;
    if ([400, 401, 403].includes(res.status)) return 'Google не принял ключ. Проверьте, что он скопирован целиком.';
    return null;
  } catch {
    return null;
  }
}

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: 'Voxly',
    backgroundColor: dark ? '#0b0d11' : '#f6f7f9',
    icon: join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());

  const wc = win.webContents;
  wc.on('did-finish-load', () => { if (isSetup(wc.getURL())) wc.send('setup:state', setupState); });
  // ссылки наружу — в обычном браузере
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !isLocal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (isLocal(url) || isSetup(url)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  // меню нет — привычные клавиши делаем сами
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const key = input.key.toLowerCase();
    if (key === 'f5' || (ctrl && key === 'r')) { wc.reload(); event.preventDefault(); }
    else if (key === 'f12' || (ctrl && input.shift && key === 'i')) { wc.toggleDevTools(); event.preventDefault(); }
    else if (ctrl && (key === '=' || key === '+')) { wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 4)); event.preventDefault(); }
    else if (ctrl && key === '-') { wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)); event.preventDefault(); }
    else if (ctrl && key === '0') { wc.setZoomLevel(0); event.preventDefault(); }
  });
  win.on('closed', () => { win = null; });
}

/* ---------- связь со страницами ---------- */

ipcMain.handle('setup:get-state', () => setupState);
ipcMain.handle('setup:submit-key', async (_e, raw) => {
  const key = String(raw || '').trim();
  if (key.length < 20) return { error: 'Это не похоже на ключ Gemini: он длинный, обычно начинается с «AIza».' };
  const error = await checkKey(key);
  if (error) return { error };
  saveKey(key);
  boot();
  return { ok: true };
});
ipcMain.on('setup:retry', () => { stopServer(); boot(); });
ipcMain.on('setup:cancel', () => { if (getKey()) boot(); });
ipcMain.on('setup:open-log', () => shell.openPath(LOG_FILE));
ipcMain.on('setup:open-link', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// Для страницы Voxly: «Настройки → Подключение»
ipcMain.on('voxly:info', (e) => {
  e.returnValue = { port, code: accessCode(), lan: lanAddresses(), dataDir: DATA_DIR, version: app.getVersion() };
});
ipcMain.on('voxly:change-key', () => {
  stopServer();
  showSetup({ mode: 'key', canCancel: true });
});
ipcMain.on('voxly:open-data', () => shell.openPath(DATA_DIR));

/* ---------- жизнь приложения ---------- */

// Язык страницы: Voxly — для Казахстана. Если в Windows установлен казахский
// или русский, открываемся на нём, даже когда первым в списке стоит английский.
// Выбор в самом Voxly (переключатель языка) всё равно важнее.
try {
  const langs = app.getPreferredSystemLanguages().map((l) => l.toLowerCase());
  const pick = langs.find((l) => /^(kk|ru)/.test(l));
  if (pick) app.commandLine.appendSwitch('lang', pick.slice(0, 2));
} catch {}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('kz.voxly.desktop');
    Menu.setApplicationMenu(null);
    // микрофон и камера — только для страниц своего сервера
    session.defaultSession.setPermissionRequestHandler((wc, _perm, cb, details) => cb(isLocal(details?.requestingUrl || wc.getURL())));
    session.defaultSession.setPermissionCheckHandler((_wc, _perm, origin) => isLocal(origin));
    createWindow();
    boot();
  });

  app.on('before-quit', () => { quitting = true; stopServer(); });
  app.on('window-all-closed', () => app.quit());
}
