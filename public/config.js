// Voxly — config.js
// Где сервер Voxly. Все адреса (WebSocket и /api) строятся только отсюда.
//
// Сайт: сервер — тот же адрес, с которого открыта страница.
// Voxly для Windows (Electron): страницу отдаёт свой сервер на этом компьютере —
// тоже тот же адрес; window.voxlyDesktop даёт адрес этого сервера для телефона.
// Voxly для Android (Capacitor): страница лежит внутри приложения
// (window.VOXLY_APP = 'android'), сервер — Voxly на компьютере в той же сети
// Wi‑Fi или в интернете. Адрес вводится в «Настройки → Подключение»
// и хранится в localStorage 'voxly-server'. Можно задать и заранее:
//   <script>window.VOXLY_SERVER = 'https://voxly.example.com'</script>

const read = (key) => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };

// '' — сайт в браузере, 'desktop' — Windows, 'android' — телефон
export const appMode = window.VOXLY_APP || (window.voxlyDesktop ? 'desktop' : '');

const configured = String(window.VOXLY_SERVER || read('voxly-server')).trim().replace(/\/+$/, '');
// страница открыта с сайта (http/https) — сервер там же; в APK адрес страницы —
// сама оболочка (http://localhost), сервера там нет. Берём папку страницы, а не
// корень домена: сайт может жить по адресу вида …/hosting/p/voxly/
const sameSite = appMode !== 'android' && /^https?:$/.test(location.protocol) ? new URL('.', location.href).href.replace(/\/+$/, '') : '';

export const serverBase = configured || sameSite;

// apiUrl('api/voices') → 'https://…/api/voices'
export const apiUrl = (path) => `${serverBase}/${String(path).replace(/^\/+/, '')}`;
// wsUrl('captions?lang=ru') → 'wss://…/captions?lang=ru'
export const wsUrl = (path) => apiUrl(path).replace(/^http/, 'ws');

// «192.168.1.5» → «http://192.168.1.5:3000»; «voxly.kz» → «https://voxly.kz».
// Пустая строка — адрес не разобрать.
export function normalizeServer(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  const bare = !/^[a-z]+:\/\//i.test(s);
  if (bare) {
    const host = s.split(/[/:]/)[0];
    const local = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host === 'localhost' || !host.includes('.') || /\.local$/i.test(host);
    s = `${local ? 'http' : 'https'}://${s}`;
  }
  try {
    const url = new URL(s);
    if (!/^https?:$/.test(url.protocol)) return '';
    if (bare && url.protocol === 'http:' && !url.port) url.port = '3000';
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveServer(base) {
  try {
    if (base) localStorage.setItem('voxly-server', base);
    else localStorage.removeItem('voxly-server');
  } catch {}
}

// Код доступа (ACCESS_CODE на сервере): приходит из ссылки-приглашения
// или вводится один раз, хранится в этом браузере
export const accessCode = () => read('voxlyCode');
export function saveAccessCode(code) {
  try { localStorage.setItem('voxlyCode', String(code || '').trim()); } catch {}
}
