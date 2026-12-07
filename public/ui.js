// Voxly — ui.js
// Общие кусочки интерфейса для всех экранов (главная, «Субтитры», «Жесты»,
// настройки): значки, логотип, выбор языка сайта, вкладки разделов,
// всплывающие сообщения, эквалайзер, подписи собеседников, время.

import * as cap from './captions.js';
import { t, getLang, locale, LANGS as SITE_LANGS } from './i18n.js';

export const iconPaths = {
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2"/>',
  sparkle: '<path d="m12 2 1.35 6.65L20 10l-6.65 1.35L12 18l-1.35-6.65L4 10l6.65-1.35L12 2Z"/><path d="m19 16 .55 2.45L22 19l-2.45.55L19 22l-.55-2.45L16 19l2.45-.55L19 16Z"/>',
  volume: '<path d="M4 10v4h3l4 3V7l-4 3H4Z"/><path d="M15 9.5a4 4 0 0 1 0 5"/><path d="M17.5 7a7 7 0 0 1 0 10"/>',
  arrowRight: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H5"/><path d="m11 18-6-6 6-6"/>',
  shield: '<path d="M12 3 19 6v5c0 4.4-2.9 8.1-7 10-4.1-1.9-7-5.6-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
  message: '<path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.4 8.4 0 0 1-3.4-.7L4 20l1.7-3.7A7.2 7.2 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  check: '<path d="m5 12 4.2 4L19 6"/>',
  gear: '<path d="M12 15.1a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2Z"/><path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.6 2.6l-.1-.1a1.8 1.8 0 0 0-3.1 1.3v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3.1-1.3l-.1.1a1.8 1.8 0 0 1-2.6-2.6l.1-.1a1.8 1.8 0 0 0-1.3-3.1h-.2a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 1.3-3.1l-.1-.1A1.8 1.8 0 0 1 6.9 2.2l.1.1a1.8 1.8 0 0 0 3.1-1.3v-.2a1.8 1.8 0 0 1 3.6 0V1a1.8 1.8 0 0 0 3.1 1.3l.1-.1a1.8 1.8 0 0 1 2.6 2.6l-.1.1a1.8 1.8 0 0 0 1.3 3.1h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-1.3 3.1Z"/>',
  send: '<path d="m21 3-7.2 18-3.8-8L3 9.2 21 3Z"/><path d="M10 13 21 3"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M6 14h8M16 14h2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  users: '<path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20"/><circle cx="10" cy="8" r="3"/><path d="M16 11a3 3 0 1 0-1.2-5.75M18 14a3.5 3.5 0 0 1 2 3.2V20"/>',
  database: '<ellipse cx="12" cy="5" rx="7" ry="3"/><path d="M5 5v7c0 1.7 3.1 3 7 3s7-1.3 7-3V5M5 12v7c0 1.7 3.1 3 7 3s7-1.3 7-3v-7"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="m9 6 9 6-9 6V6Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 6v12M16 6v12"/>',
  copy: '<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  headphones: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v5H5a1 1 0 0 1-1-1v-4ZM20 14h-3v5h2a1 1 0 0 0 1-1v-4Z"/>',
  star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  phone: '<path d="M6.5 3.5 9 3l2 5-2.2 1.5a14 14 0 0 0 5.2 5.2l1.5-2.2 5 2-.5 2.5c-.3 1.5-1.7 2.5-3.2 2.4C10.2 19 5 13.8 4.5 7.2 4.4 5.7 5.4 3.8 6.5 3.5Z"/>',
  edit: '<path d="m4 16.5-.8 4.3 4.3-.8L19 8.5 15.5 5 4 16.5Z"/><path d="m13.5 7 3.5 3.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  moon: '<path d="M19 15.5A7.5 7.5 0 0 1 8.5 5 7.5 7.5 0 1 0 19 15.5Z"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  external: '<path d="M14 5h5v5M19 5l-8 8"/><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5Z"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5"/><path d="M14 10.5V5.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 11a1.5 1.5 0 0 1 3 0v3a7 7 0 0 1-7 7h-1a6 6 0 0 1-4.6-2.2L4.2 14.9a1.5 1.5 0 0 1 2.3-1.9L8 14.5"/>',
  camera: '<path d="M4 8.5h3l1.8-2.5h6.4L17 8.5h3V19H4V8.5Z"/><circle cx="12" cy="13.5" r="3.4"/>',
  backspace: '<path d="M9 5.5h11v13H9l-6-6.5 6-6.5Z"/><path d="m12.5 9.5 5 5M17.5 9.5l-5 5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  record: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
};

export function icon(name, className = '') {
  const path = iconPaths[name] || iconPaths.sparkle;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

// Логотип: квадрат со «звуковой волной» и название
export function brandMarkup() {
  return `<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="brand-name">Voxly</span>`;
}

// Выбор языка сайта: кнопка с глобусом и всплывающее меню
export function langSwitch() {
  const cur = getLang();
  const [, short] = SITE_LANGS.find(([c]) => c === cur);
  return `<div class="lang-menu" data-lang-menu>
    <button type="button" class="lang-trigger" data-action="lang-toggle" aria-haspopup="true" aria-expanded="false" aria-label="${t('Язык сайта')}">${icon('globe')}<span>${short}</span>${icon('chevronDown', 'lang-caret')}</button>
    <div class="lang-pop" role="menu">
      ${SITE_LANGS.map(([code, , full]) => `<button type="button" role="menuitemradio" aria-checked="${cur === code}" data-site-lang="${code}" lang="${code}" class="${cur === code ? 'active' : ''}"><span>${full}</span>${icon('check', 'lang-check')}</button>`).join('')}
    </div>
  </div>`;
}

// Переключатель разделов в шапке: субтитры (речь → текст) и жесты (жесты → голос)
export function modeTabs(active) {
  const tab = (route, ic, text) => `<a href="#${route}" class="${active === route ? 'active' : ''}" ${active === route ? 'aria-current="page"' : ''}>${icon(ic)}<span>${text}</span></a>`;
  return `<nav class="mode-tabs" aria-label="${t('Раздел')}">${tab('app', 'message', t('Субтитры'))}${tab('sign', 'hand', t('Жесты'))}</nav>`;
}

/* ---------- Тема: светлая или тёмная ---------- */
// Выбор хранится в localStorage 'voxly-theme': 'auto' (как в системе) |
// 'light' | 'dark'. До отрисовки страницы тему ставит theme.js в <head>.
const THEME_KEY = 'voxly-theme';
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
export function themeChoice() {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; }
}
export const isDark = () => document.documentElement.dataset.theme === 'dark';
export function applyTheme() {
  const pick = themeChoice();
  const dark = pick === 'dark' || (pick === 'auto' && systemDark());
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0d11' : '#f6f7f9');
  // все кнопки темы на странице показывают, на что переключат
  document.querySelectorAll('[data-action="theme-toggle"]').forEach((b) => { b.innerHTML = icon(dark ? 'sun' : 'moon'); b.title = themeTitle(); b.setAttribute('aria-label', themeTitle()); });
  document.querySelectorAll('[data-theme-choice]').forEach((b) => { const on = b.dataset.themeChoice === pick; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
}
export function setTheme(pick) {
  try { localStorage.setItem(THEME_KEY, pick); } catch {}
  applyTheme();
}
const themeTitle = () => (isDark() ? t('Светлая тема') : t('Тёмная тема'));
// Кнопка в шапке: солнце в тёмной теме, луна в светлой
export function themeToggle() {
  return `<button class="icon-button theme-toggle" type="button" data-action="theme-toggle" aria-label="${themeTitle()}" title="${themeTitle()}">${icon(isDark() ? 'sun' : 'moon')}</button>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="theme-toggle"]')) setTheme(isDark() ? 'light' : 'dark');
});
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (themeChoice() === 'auto') applyTheme(); });

/* ---------- DOM ---------- */
export const $ = (sel) => document.querySelector(sel);
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Менять DOM, только если значение правда другое: страница не «мигает»
export const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
export const setClass = (el, v) => { if (el.className !== v) el.className = v; };
export const setHidden = (el, v) => { if (el.hidden !== v) el.hidden = v; };
export const setAttr = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };

/* ---------- Собеседники ---------- */
export const colorClass = (id) => `c${(((id ?? 0) % 6) + 6) % 6}`;

// «Собеседник N» — по порядку появления в разговоре, а не по внутреннему номеру
export function ordinal(id) {
  const order = cap.speakerOrder();
  return order.get(id) ?? order.size + 1;
}

export function label(id) {
  const sp = cap.getSpeaker(id);
  return sp.name === cap.defaultName(id) ? `${t('Собеседник')} ${ordinal(id)}` : sp.name;
}

// Кто сейчас говорит (по промежуточному тексту) — номер для цвета или null
export function liveSpeaker() {
  const live = cap.state.live;
  if (!live?.text || !cap.nearNow()) return null;
  const who = cap.personOf(live.speaker);
  return who === null || who === undefined ? null : who;
}

// Кто пишет сообщения в чате. Пока заглушка — имя «Адам»; потом тут будет
// имя из профиля/настроек.
export const myName = () => t('Адам');

/* ---------- Время ---------- */
export function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

// Один форматтер на всё время: toLocaleTimeString создаёт его заново при каждом вызове
let clockFormat = null, clockLang = '';
export const formatClock = (ts) => {
  if (!ts) return '';
  if (clockLang !== getLang()) { clockLang = getLang(); clockFormat = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }); }
  return clockFormat.format(ts);
};

/* ---------- Всплывающее сообщение ---------- */
export function showToast(message, action = null) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(text);
  const hide = () => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 250);
  };
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => { action.run(); hide(); });
    toast.append(btn);
  }
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(hide, action ? 8000 : 3200);
}

/* ---------- Эквалайзер: громкость голоса столбиками ---------- */
// Как консоль на главной: столбики бегут справа налево, каждый — громкость за
// 50 мс цветом того, кто в этот момент говорил (класс c0…c5, me — голос
// самого Voxly, q — говорят, но пока непонятно кто, off — тишина).
export class Equalizer {
  constructor(root, bars = 44) {
    root.innerHTML = '<i></i>'.repeat(bars);
    this.bars = [...root.children];
    this.hist = Array.from({ length: bars }, () => [0, '']);
  }
  push(level, cls) {
    this.hist.push([level, cls]);
    this.hist.shift();
    this.hist.forEach(([v, c], i) => {
      const bar = this.bars[i];
      bar.style.transform = `scaleY(${(0.07 + 0.93 * v).toFixed(3)})`;
      if (bar.className !== c) bar.className = c;
    });
  }
}

// Громкость в дБ → высота столбика: −58 дБ — тишина, −18 дБ — громкая речь
export const dbLevel = (db) => clamp((db + 58) / 40, 0, 1);

// Запустить эквалайзер: source() → {level: 0…1, cls}; новый столбик каждые
// 50 мс, пока root на странице. onTick(уровень) — для своих украшений.
export function runEqualizer(root, source, { bars = 44, onTick = null } = {}) {
  const eq = new Equalizer(root, bars);
  let smooth = 0;
  const timer = setInterval(() => {
    if (!root.isConnected) { clearInterval(timer); return; }
    const { level = 0, cls = 'off' } = source() || {};
    smooth += (level - smooth) * (level > smooth ? 0.7 : 0.35); // быстро вверх, плавнее вниз
    // небольшой разброс высоты — столбики «живые», как у настоящего эквалайзера
    eq.push(smooth > 0.02 ? clamp(smooth * (0.72 + Math.random() * 0.4), 0, 1) : 0, cls);
    onTick?.(smooth);
  }, 50);
  return { stop: () => clearInterval(timer) };
}
