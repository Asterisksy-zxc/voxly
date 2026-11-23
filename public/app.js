// Voxly — app.js
// Сайт Voxly: главная, живой чат с субтитрами и настройки.
// Оформление взято из прототипа сайта (Voxly-site), чат работает на
// настоящем движке распознавания (captions.js → сервер → voice.js + Gemini).

import * as cap from './captions.js';
import { t, th, tp, setLang, locale, heroScript } from './i18n.js';
import { apiUrl, serverBase, accessCode, saveAccessCode, appMode, normalizeServer, saveServer } from './config.js';
import {
  icon, brandMarkup, langSwitch, themeToggle, themeChoice, setTheme, modeTabs, $, escapeHtml, clamp, setText, setClass, setHidden, setAttr,
  colorClass, ordinal, label, liveSpeaker, myName, formatTime, formatClock, showToast, runEqualizer, dbLevel,
} from './ui.js';
import * as signPage from './sign/page.js';
import { clearHistory as clearSignHistory } from './sign/engine.js';

const app = document.querySelector('#app');



function renderHeader() {
  return `
    <header class="site-nav" id="siteNav">
      <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}">${brandMarkup()}</a>
      <div class="nav-menu">
        <nav class="nav-links" aria-label="${t('Основная навигация')}">
          <a class="nav-link" href="#how">${t('Как это работает')}</a>
          <a class="nav-link" href="#specs">${t('Характеристики')}</a>
          <a class="nav-link" href="#features">${t('Возможности')}</a>
          <a class="nav-link" href="#gestures">${t('Жесты')}</a>
          <a class="nav-link" href="#contact">${t('Контакты')}</a>
        </nav>
        <div class="nav-actions">
          ${themeToggle()}${langSwitch()}
          <a class="nav-action" href="#settings">${icon('gear')}<span>${t('Настройки')}</span></a>
          <a class="nav-action primary" href="#app">${icon('message')}<span>${t('Открыть чат')}</span></a>
        </div>
      </div>
      <button class="mobile-menu-button" type="button" data-action="toggle-menu" aria-label="${t('Открыть меню')}" aria-expanded="false">${icon('menu')}</button>
    </header>
  `;
}

/* ---------- Главная: «консоль» с живой расшифровкой ---------- */
// Показывает, как работает движок: слова приходят бледным черновиком, через
// ~0,8 с после конца фразы она становится готовой; внизу видно, чей голос звучит.
const HERO_BARS = 56;
let heroRun = 0;
function mountHero() {
  const lines = document.getElementById('heroLines');
  if (!lines) return;
  const run = ++heroRun;
  const wave = document.getElementById('heroWave');
  const clock = document.getElementById('heroClock');
  const latency = document.getElementById('heroLatency');
  const voices = document.querySelectorAll('.console-voice');
  const alive = () => run === heroRun && lines.isConnected;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const secs = (v) => `${v.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('с')}`;
  let elapsed = 14;

  const addLine = (item) => {
    const row = document.createElement('div');
    row.className = `console-line c${item.who}`;
    row.innerHTML = `<div class="console-line-meta"><span class="console-who">S${item.who + 1} · ${escapeHtml(item.name)}</span><span class="console-time">${formatTime(Math.floor(elapsed))}</span><span class="console-state">${t('черновик')}</span></div><p></p>`;
    lines.append(row);
    while (lines.children.length > 3) lines.firstElementChild.remove();
    return row;
  };
  const setVoice = (who) => {
    voices.forEach((v) => v.classList.toggle('active', Number(v.dataset.who) === who));
    wave.className = who === null ? 'console-wave' : `console-wave talking c${who}`;
  };
  const finish = (row, lag) => {
    row.classList.add('done');
    row.querySelector('.console-state').textContent = `${t('готово')} · ${secs(lag)}`;
    latency.textContent = secs(lag);
  };

  if (still) { // без анимаций — просто готовый кусок разговора
    for (const item of heroScript().slice(0, 3)) {
      const row = addLine(item);
      row.querySelector('p').textContent = item.text;
      finish(row, 0.8);
    }
    return;
  }

  (async () => {
    for (let i = 0; alive(); i = (i + 1) % heroScript().length) {
      const item = heroScript()[i];
      while (document.hidden && alive()) await wait(500);
      if (!alive()) return;
      setVoice(item.who);
      const row = addLine(item);
      const p = row.querySelector('p');
      for (const word of item.text.split(' ')) {
        if (!alive()) return;
        const w = document.createElement('span');
        w.className = 'w';
        w.textContent = word + ' ';
        p.append(w);
        const step = 170 + Math.random() * 140;
        elapsed += step / 1000;
        clock.textContent = formatTime(Math.floor(elapsed));
        await wait(step);
      }
      setVoice(null);
      const lag = 0.72 + Math.random() * 0.16; // как в настоящих замерах: ~0,8 с
      await wait(lag * 1000);
      if (!alive()) return;
      elapsed += lag + 1.1;
      finish(row, lag);
      await wait(1100);
    }
  })();
}

// Полоска прокрутки сверху и мягкое появление блоков при прокрутке
let revealObserver = null;
function mountScrollFx() {
  const bar = document.getElementById('scrollProgress');
  const update = () => {
    if (!bar?.isConnected) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  update();
  if (!window.__voxlyScroll) {
    window.__voxlyScroll = true;
    let queued = false;
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; const b = document.getElementById('scrollProgress'); if (b) { const m = document.documentElement.scrollHeight - innerHeight; b.style.transform = `scaleX(${m > 0 ? Math.min(1, scrollY / m) : 0})`; } }); } }, { passive: true });
  }
  revealObserver?.disconnect();
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const items = document.querySelectorAll('.landing .home-section > .container > *, .landing .cta-section > *');
  revealObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('shown'); revealObserver.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return; // уже на экране — без анимации
    el.classList.add('reveal');
    revealObserver.observe(el);
  });
}

// Заголовок раздела: номер, подпись, заголовок и пояснение
function sectionHead(num, kicker, title, text = '') {
  return `<div class="section-head"><span class="kicker"><b>${num}</b>${kicker}</span><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}</div>`;
}

function renderHome() {
  const script = heroScript();
  const names = [0, 1].map((who) => script.find((x) => x.who === who)?.name || `${t('Собеседник')} ${who + 1}`);

  const stats = [
    [t('~0,8 с'), t('от конца фразы до готового текста')],
    [t('97–98 %'), t('слов распознано на русском тесте')],
    ['91 %', t('жестов базового словаря с первой попытки (Slovo)')],
  ];

  const lanes = [
    ['message', t('Что сказано'), 'Gemini Live', t('Дословная расшифровка с пунктуацией. Черновик виден сразу, готовая фраза — через ~0,8 с.')],
    ['users', t('Кто говорит'), 'Silero VAD · pyannote · CAM++', t('Детектор речи, смена голоса и «отпечаток» каждого голоса. Ошибки первых секунд исправляются задним числом.')],
  ];

  const specs = [
    [t('Расшифровка речи'), t('Gemini Live · дословно, с пунктуацией')],
    [t('Готовый текст'), t('~0,8 с после конца фразы')],
    [t('Точность'), t('97–98 % слов на русском тесте')],
    [t('Кто говорит'), t('Silero VAD · pyannote · CAM++ — без сторонних сервисов')],
    [t('Языки'), t('русский · English · қазақша (бета) · вперемешку')],
    [t('Звук'), t('16 кГц, моно, куски по 32 мс')],
    [t('Обрыв связи'), t('сам переподключается и досылает звук')],
    [t('Хранение'), t('звук и видео не записываются, история — только в браузере')],
    [t('Нагрузка'), t('~6 % одного ядра процессора на разговор')],
    [t('Жесты (РЖЯ)'), t('easy_sign S3D · 1598 классов · окно 32 кадра · ~0,45 с на CPU')],
    [t('Точность жестов'), t('79 слов: 91 % с первой попытки, 99 % в тройке вариантов')],
    [t('Озвучка'), t('фраза — Gemini, голос — системный или Gemini TTS')],
  ];

  const features = [
    ['users', t('Подписи голосов'), t('Имя сохраняется вместе с отпечатком голоса (CAM++) и узнаётся в следующих разговорах.')],
    ['mic', t('Обычный микрофон'), t('Встроенный микрофон ноутбука или телефона. Тихая речь усиливается до ~30 дБ.')],
    ['hand', t('Жесты → голос'), t('Камера + easy_sign (1598 жестов РЖЯ). Фраза собирается и звучит вслух; свой жест — по трём записям.')],
  ];
  const facts = [
    ['globe', t('Языки: ru · en · kk (бета) · вперемешку — определяется автоматически.')],
    ['clock', t('Обрыв сети: переподключение до ~26 с, звук за это время досылается.')],
    ['keyboard', t('Шрифт 16–56 px, у каждого говорящего свой цвет.')],
    ['external', t('Работает в браузере: ноутбук, телефон, планшет — без установки.')],
  ];

  const contacts = [
    ['mail', 'mailto:kosseboris889@gmail.com', 'Email', t('Ответим в течение рабочего дня'), 'kosseboris889@gmail.com'],
    ['message', '', t('Онлайн-чат'), t('Прямо на сайте, без звонков'), t('В разработке')],
    ['send', 'https://t.me/Voxlylife', 'Telegram', t('Быстрые ответы в мессенджере'), '@Voxlylife'],
  ];

  // «Жесты»: та же схема, что и для речи, — камера → слово → фраза → голос
  const signSteps = [
    ['camera', t('Камера'), 'WebSocket /sign', t('30 кадров/с, 224×224 JPEG по WebSocket. Видео не записывается.')],
    ['hand', t('Слово'), 'easy_sign S3D', t('Окно 32 кадра (~1 с) → один из 1598 жестов или «нет жеста». ~0,45 с на CPU.')],
    ['message', t('Фраза'), 'Gemini', t('«ты · идти · сегодня» → «Ты идёшь сегодня?». Без ответа Gemini слова собираются по простым правилам.')],
    ['volume', t('Голос'), 'TTS', t('Фраза звучит через 2,5 с после того, как руки опущены. Голос системный или Gemini TTS.')],
  ];
  const signFigures = [
    ['79', t('слов в базовом словаре')],
    ['91 %', t('с первой попытки (Slovo, 645 видео)')],
    ['99 %', t('верное слово среди трёх вариантов')],
    [t('3 записи'), t('чтобы добавить свой жест')],
  ];

  const bars = Array.from({ length: HERO_BARS }, (_, i) => `<i style="--i:${i}"></i>`).join('');

  return `
    <div class="landing page-enter">
      <div class="scroll-progress" id="scrollProgress" aria-hidden="true"></div>
      ${renderHeader()}
      <main>
        <section class="hero" aria-label="${t('Voxly — живая расшифровка разговора')}">
          <div class="container hero-grid">
            <div class="hero-copy">
              <span class="kicker"><i class="live-dot"></i>${t('Речь → текст · жесты → голос')}</span>
              <h1>${th('title.see')}</h1>
              <p class="lead">${t('Звук с микрофона идёт двумя потоками: Gemini Live превращает его в текст, локальные модели (VAD, pyannote, CAM++) определяют, кто говорит. Готовая фраза — через ~0,8 с после паузы. Камера распознаёт жесты РЖЯ (easy_sign) и озвучивает их.')}</p>
              <div class="hero-actions">
                <a class="dark-button" href="#app">${t('Открыть Voxly')}${icon('arrowRight')}</a>
                <a class="ghost-button" href="#how">${t('Как это устроено')}</a>
              </div>
              <dl class="hero-stats">
                ${stats.map(([value, text]) => `<div><dt>${value}</dt><dd>${text}</dd></div>`).join('')}
              </dl>
            </div>

            <div class="console" aria-hidden="true">
              <div class="console-bar">
                <span class="console-live"><i></i>${t('в эфире')}</span>
                <span class="console-clock" id="heroClock">00:14</span>
                <span class="console-mode">${locale()} · VERBATIM</span>
              </div>
              <div class="console-wave" id="heroWave">${bars}</div>
              <div class="console-lines" id="heroLines"></div>
              <div class="console-voices">
                ${[0, 1].map((who) => `<div class="console-voice c${who}" data-who="${who}"><span class="console-voice-name"><i></i>S${who + 1} · ${escapeHtml(names[who])}</span><span class="console-meter"><u style="--v:${who ? 0.87 : 0.91}"></u></span><code>${who ? '0.87' : '0.91'}</code></div>`).join('')}
              </div>
              <div class="console-status">
                <span>VAD <b>${t('речь')}</b></span>
                <span>CAM++ <b>2 ${t('голоса')}</b></span>
                <span>Gemini Live <b>${t('поток')}</b></span>
                <span>${t('задержка')} <b id="heroLatency">0,8 ${t('с')}</b></span>
              </div>
            </div>
          </div>
        </section>

        <section class="home-section" id="how">
          <div class="container">
            ${sectionHead('01', t('Как это работает'), t('От звука до текста — меньше секунды'), t('Две независимые линии: одна понимает, что сказано, другая — кто говорит. Потом они сводятся по времени, слово к слову.'))}
            <div class="flow">
              <article class="flow-node">
                <span class="flow-step">01</span>
                <span class="flow-tag">${t('Браузер')}</span>
                <h3>${icon('mic')}${t('Микрофон')}</h3>
                <p>${t('Звук 16 кГц уходит на сервер кусками по 32 мс — целиком, без обрезки.')}</p>
              </article>
              <span class="flow-arrow" aria-hidden="true"></span>
              <div class="flow-lanes">
                ${lanes.map(([ic, title, tag, text], i) => `<article class="flow-node lane"><span class="flow-step">02${i ? 'b' : 'a'}</span><span class="flow-tag">${tag}</span><h3>${icon(ic)}${title}</h3><p>${text}</p></article>`).join('')}
              </div>
              <span class="flow-arrow" aria-hidden="true"></span>
              <article class="flow-node">
                <span class="flow-step">03</span>
                <span class="flow-tag">align</span>
                <h3>${icon('sliders')}${t('Сборка')}</h3>
                <p>${t('Каждое слово получает того, чей голос звучал в этот момент.')}</p>
              </article>
              <span class="flow-arrow" aria-hidden="true"></span>
              <article class="flow-node out">
                <span class="flow-step">04</span>
                <span class="flow-tag">${t('Экран')}</span>
                <h3>${icon('message')}${t('Субтитры')}</h3>
                <p>${t('Текст цветом собеседника: крупно, с именем и временем.')}</p>
              </article>
            </div>
            <div class="flow-note">${icon('shield')}<p>${t('Кто говорит, определяется прямо на компьютере, без интернета.')} ${t('В интернет уходит только звук для расшифровки текста — и нигде не сохраняется.')}</p></div>
          </div>
        </section>

        <section class="home-section alt" id="specs">
          <div class="container specs-layout">
            ${sectionHead('02', t('Характеристики'), t('Замеры'), t('Речь — записи совещаний AMI (2–4 человека) и свои записи; жесты — 645 видео Slovo.'))}
            <dl class="spec-table">
              ${specs.map(([k, v]) => `<div class="spec-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
            </dl>
          </div>
        </section>

        <section class="home-section" id="features">
          <div class="container">
            ${sectionHead('03', t('Возможности'), th('intro.title'))}
            <div class="feature-grid">
              ${features.map(([ic, title, text]) => `<article class="feature-card"><span class="feature-icon">${icon(ic)}</span><h3>${title}</h3><p>${text}</p></article>`).join('')}
            </div>
            <ul class="fact-list">
              ${facts.map(([ic, text]) => `<li>${icon(ic)}<span>${text}</span></li>`).join('')}
            </ul>
          </div>
        </section>

        <section class="home-section alt" id="gestures">
          <div class="container">
            ${sectionHead('04', t('Жесты'), t('Камера → слово → фраза → голос'), t('Жесты РЖЯ распознаются по видео с обычной камеры. Слова собираются во фразу и звучат вслух; ответ собеседника появляется субтитрами на том же экране.'))}
            <div class="flow sign-flow">
              ${signSteps.map(([ic, title, tag, text], i) => `${i ? '<span class="flow-arrow" aria-hidden="true"></span>' : ''}<article class="flow-node${i === signSteps.length - 1 ? ' out' : ''}"><span class="flow-step">0${i + 1}</span><span class="flow-tag">${tag}</span><h3>${icon(ic)}${title}</h3><p>${text}</p></article>`).join('')}
            </div>
            <dl class="sign-figures">
              ${signFigures.map(([value, text]) => `<div><dt>${value}</dt><dd>${text}</dd></div>`).join('')}
            </dl>
            <div class="sign-foot">
              <div class="flow-note">${icon('info')}<p>${t('Распознаются отдельные слова, без грамматики РЖЯ — это разговорник, а не переводчик. Жесты Казахстана местами отличаются от российских.')}</p></div>
              <a class="dark-button" href="#sign">${t('Открыть «Жесты»')}${icon('arrowRight')}</a>
            </div>
          </div>
        </section>

        <section class="home-section" id="contact">
          <div class="container">
            ${sectionHead('05', t('Связаться с нами'), t('Email и Telegram'))}
            <div class="contact-grid">
              ${contacts.map(([ic, href, title, text, value]) => {
                const inner = `<span class="contact-icon">${icon(ic)}</span><h3>${title}</h3><p>${text}</p><span class="contact-value">${value}</span>`;
                return href ? `<a class="contact-card" href="${href}"${href.startsWith('http') ? ' target="_blank" rel="noreferrer"' : ''}>${inner}</a>` : `<div class="contact-card">${inner}</div>`;
              }).join('')}
            </div>
          </div>
        </section>

        <section class="cta-section">
          <div class="container cta-inner">
            <div>
              <h2>${th('cta.title')}</h2>
              <p>${t('Микрофон — для субтитров, камера — для жестов. Звук и видео не сохраняются.')}</p>
            </div>
            <a class="light-button" href="#app">${t('Открыть Voxly')}${icon('arrowRight')}</a>
          </div>
        </section>
      </main>
      <footer class="site-footer">
        <div class="container footer-inner">
          <a class="brand" href="#home">${brandMarkup()}</a>
          <div class="footer-copy">© 2026 Voxly · <a href="mailto:kosseboris889@gmail.com">kosseboris889@gmail.com</a></div>
        </div>
      </footer>
    </div>
  `;
}

/* =====================================================================
   Живой чат и настройки — работают с настоящим движком (captions.js)
   ===================================================================== */

const CAPTION_MIN = 16;
const CAPTION_MAX = 56;
// Язык разговора для распознавания (не путать с языком сайта)
const LANGUAGE_CODES = ['multi', 'ru', 'kk', 'en'];
const LANG_LABELS = { multi: 'Любой язык, можно вперемешку', ru: 'Только русский', kk: 'Только қазақша', en: 'Только English' };
const languages = () => LANGUAGE_CODES.map((v) => [v, t(LANG_LABELS[v])]);

const defaultSettings = {
  fontSize: 26,        // размер текста субтитров, px
  showTimes: true,
  showVoice: true,
  storeHistory: true,  // хранить разговор в этом браузере
  language: 'multi',
  micId: '',
  radius: 'all',       // радиус распознавания: all | mid | near | custom
  radiusRef: null,     // громкость голоса на границе радиуса (дБ), если настроили по голосу
};


function loadSettings() {
  let s = { ...defaultSettings };
  try {
    const saved = JSON.parse(localStorage.getItem('voxly-settings') || 'null');
    if (saved) s = { ...s, ...saved };
    else {
      // размер текста из прежнего интерфейса
      const old = Number(localStorage.getItem('captionSize'));
      if (old) s.fontSize = old;
    }
  } catch {}
  // значения из прототипа сайта
  const oldLang = { 'Русский': 'ru', English: 'en', 'Español': 'multi' };
  if (oldLang[s.language]) s.language = oldLang[s.language];
  if (!LANGUAGE_CODES.includes(s.language)) s.language = 'multi';
  s.fontSize = clamp(Number(s.fontSize) || defaultSettings.fontSize, CAPTION_MIN, CAPTION_MAX);
  for (const k of ['showTimes', 'showVoice', 'storeHistory']) s[k] = s[k] !== false;
  if (typeof s.micId !== 'string') s.micId = '';
  if (!Number.isFinite(s.radiusRef)) s.radiusRef = null;
  if (!['all', 'mid', 'near', 'custom'].includes(s.radius) || (s.radius === 'custom' && s.radiusRef === null)) s.radius = 'all';
  return s;
}

const state = {
  route: 'home',
  activeSettings: 'text',
  settingsBack: 'app', // куда ведёт «назад» из настроек: в «Субтитры» или в «Жесты»
  settings: loadSettings(),
  renaming: false,   // пока вписывают имя, ленту не перерисовываем
  pending: false,
  replyTo: null,     // на какую реплику собеседника отвечаем: {key, speaker, name, text}
  draft: '',         // недописанное сообщение (не теряется при смене языка сайта)
  forceStick: false, // после отправки — прокрутить ленту вниз
  panelHidden: false, // «только текст»: панель управления в чате спрятана
};

// сначала читаем сохранённую историю, потом включаем сохранение
if (state.settings.storeHistory) cap.loadHistory();
cap.setKeepHistory(state.settings.storeHistory);

function saveSettings() {
  try {
    localStorage.setItem('voxly-settings', JSON.stringify(state.settings));
  } catch {
    // Local storage can be disabled in private browsing; the UI still works.
  }
}

function applyCaptionSize() {
  document.documentElement.style.setProperty('--caption-size', `${state.settings.fontSize}px`);
}
applyCaptionSize();

// Радиус распознавания → порог громкости голоса (дБ). Без настройки по голосу —
// средние значения для ноутбука/телефона; по голосу — точнее для этого места.
const RADIUS_DB = { near: -31, mid: -38 };
function radiusThreshold(st = state.settings) {
  if (st.radius === 'custom' && st.radiusRef !== null) return Math.round((st.radiusRef - 4) * 10) / 10;
  return RADIUS_DB[st.radius] ?? null;
}
cap.setRadius(radiusThreshold());

const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many;
};

function avatarText(id) {
  const sp = cap.getSpeaker(id);
  if (sp.name === cap.defaultName(id)) return String(ordinal(id));
  return (sp.name.trim()[0] || '?').toUpperCase();
}

const myInitial = () => (myName().trim()[0] || '?').toUpperCase();

function routeFromHash() {
  const hash = window.location.hash.replace('#', '') || 'home';
  if (['app', 'chat', 'settings', 'sign'].includes(hash)) return hash === 'chat' ? 'app' : hash;
  return 'home';
}

function formatDay(ts) {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  const same = (a, b) => a.toDateString() === b.toDateString();
  const day = same(d, today) ? t('Сегодня') : same(d, y) ? t('Вчера') : d.toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
  return `${day}, ${formatClock(ts)}`;
}

function updateRangeProgress(input) {
  if (!input) return;
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const value = Number(input.value || min);
  const progress = ((value - min) / (max - min)) * 100;
  input.style.setProperty('--range-progress', `${progress}%`);
}

/* ---------- Страница разговора ---------- */

// Язык распознавания — коротким кодом для строки состояния
const LANG_CODES = { multi: 'auto', ru: 'ru-RU', kk: 'kk-KZ', en: 'en' };

function renderApp() {
  return `
    <div class="app-page page-enter ${state.panelHidden ? 'panel-hidden' : ''}">
      <header class="app-topbar">
        <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}" title="${t('На главную')}">${brandMarkup()}</a>
        ${modeTabs('app')}
        <div class="session-strip" aria-label="${t('Состояние')}">
          <button class="strip-toggle idle" type="button" data-action="toggle-listening" id="miniToggle" aria-label="${t('Начать слушать')}" title="${t('Начать слушать')}"><span class="orb-icon"></span></button>
          <span class="strip-item strip-status" id="footerStatus"></span>
          <span class="strip-item strip-mono" id="stripLang">${LANG_CODES[state.settings.language] || 'auto'}</span>
          <span class="strip-item strip-mono" id="metaCount"></span>
        </div>
        <span class="app-topbar-spacer"></span>
        <div class="topbar-tools">
          <button class="icon-button" type="button" data-action="text-smaller" aria-label="${t('Уменьшить текст')}" title="${t('Уменьшить текст')}">A−</button>
          <button class="icon-button" type="button" data-action="text-bigger" aria-label="${t('Увеличить текст')}" title="${t('Увеличить текст')}">A+</button>
          <button class="icon-button" type="button" data-action="copy-transcript" aria-label="${t('Скопировать весь текст разговора')}" title="${t('Скопировать текст')}">${icon('copy')}</button>
          <button class="icon-button" type="button" data-action="toggle-panel" id="panelToggle" aria-pressed="${!state.panelHidden}" aria-label="${state.panelHidden ? t('Показать панель') : t('Скрыть панель')}" title="${state.panelHidden ? t('Показать панель') : t('Скрыть панель')}">${icon('panel')}</button>
        </div>
        ${themeToggle()}${langSwitch()}
        <a class="settings-button" href="#settings" aria-label="${t('Открыть настройки')}">${icon('gear')}<span>${t('Настройки')}</span></a>
      </header>
      <main class="app-layout">
        <section class="app-stage" aria-label="${t('Живые субтитры')}">
          <div class="transcript-scroll" id="transcriptScroll">
            <div class="feed-column">
              <div class="date-pill" id="datePill" hidden></div>
              <div class="empty-state" id="emptyState">
                <span class="kicker" id="emptyKicker">${t('Готов слушать')}</span>
                <h1>${t('Разговор появится здесь')}</h1>
                <div class="ghost-feed" aria-hidden="true">
                  ${[[0, '00:00', [88, 56]], [1, '00:04', [72]], [0, '00:09', [64]]].map(([who, time, widths]) => `<div class="ghost-row c${who}"><span class="ghost-avatar">${who + 1}</span><div class="ghost-bubble"><span class="ghost-meta">S${who + 1} · ${time}</span>${widths.map((w) => `<i style="width:${w}%"></i>`).join('')}</div></div>`).join('')}
                </div>
                <div class="empty-actions" id="emptyActions">
                  <button class="dark-button" type="button" data-action="toggle-listening">${icon('mic')}<span>${t('Начать слушать')}</span></button>
                  <span class="empty-spec">${t('16 кГц · Gemini Live · ~0,8 с')}</span>
                </div>
              </div>
              <div id="turns" aria-live="polite"></div>
            </div>
          </div>
          <form class="composer" id="composer" autocomplete="off">
            <div class="feed-column">
              <div class="reply-preview" id="replyPreview" hidden>
                <div class="reply-body"><strong id="replyName"></strong><span id="replyText"></span></div>
                <button type="button" class="row-icon" id="replyCancel" aria-label="${t('Отменить ответ')}" title="${t('Отменить ответ')}">${icon('close')}</button>
              </div>
              <div class="composer-row">
                <textarea id="composerInput" rows="1" maxlength="2000" enterkeyhint="send" placeholder="${t('Напишите собеседнику…')}" aria-label="${t('Сообщение собеседнику')}"></textarea>
                <button type="submit" class="composer-send" id="composerSend" aria-label="${t('Отправить')}" title="${t('Отправить')}">${icon('send')}</button>
              </div>
            </div>
          </form>
        </section>

        <aside class="app-panel" aria-label="${t('Управление')}">
          <section class="control-card" id="listenCard">
            <div class="panel-head"><span class="kicker">${t('Запись')}</span></div>
            <button class="listen-button" type="button" data-action="toggle-listening" id="toggleBtn"><span class="orb-icon"></span><span id="listenTitle"></span></button>
            <div class="eq" aria-hidden="true">
              <div class="eq-head"><span class="eq-live" id="eqLive"></span><span class="eq-clock" id="timer">00:00</span><span class="eq-who" id="eqWho"></span></div>
              <div class="eq-bars" id="eqBars"></div>
            </div>
            <p id="statusText" role="status" aria-live="polite"></p>
            <p class="quiet-note" id="quietNote" hidden>${t('Почти не слышно — проверьте микрофон в настройках.')}</p>
            <label class="lang-field"><span>${t('Язык разговора')}</span>
              <select id="langSelect">${languages().map(([v, label]) => `<option value="${v}" ${state.settings.language === v ? 'selected' : ''}>${label}</option>`).join('')}</select>
            </label>
          </section>
          <section class="voices-card">
            <div class="panel-head"><span class="kicker">${t('Голоса')}</span><span class="panel-count" id="participantsCount"></span></div>
            <div class="participant-list" id="participantList"></div>
          </section>
          <section class="session-card" aria-label="${t('Разговор')}">
            <div class="panel-head"><span class="kicker">${t('Разговор')}</span></div>
            <dl class="session-stats">
              <div><dt>${t('Реплики')}</dt><dd id="statTurns">0</dd></div>
              <div><dt>${t('Слова')}</dt><dd id="statWords">0</dd></div>
              <div><dt>${t('Речь')}</dt><dd id="statSpeech">00:00</dd></div>
              <div><dt>${t('Сообщения')}</dt><dd id="statNotes">0</dd></div>
            </dl>
          </section>
        </aside>
      </main>
    </div>
  `;
}

function updateListenCard() {
  if (!$('#listenCard')) return;
  const s = cap.state;
  const busy = s.running || s.starting || s.finishing;
  $('#listenTitle').textContent = s.finishing ? t('Дописываю…') : s.starting ? t('Запускаю…') : busy ? t('Остановить') : t('Начать слушать');
  $('#listenCard').classList.toggle('is-busy', busy);
  setText($('#emptyKicker'), busy ? t('Слушаю') : t('Готов слушать'));
  setHidden($('#emptyActions'), busy);
  for (const orb of [$('#toggleBtn'), $('#miniToggle')]) {
    if (!orb) continue;
    orb.classList.toggle('idle', !busy);
    orb.setAttribute('aria-label', busy ? t('Остановить') : t('Начать слушать'));
    orb.title = busy ? t('Остановить') : t('Начать слушать');
  }
  const status = $('#statusText');
  status.textContent = s.status || '';
  status.classList.toggle('error', !!s.error);
  $('#quietNote').hidden = !(s.running && s.quiet);
  updateEqHead();
  $('#langSelect').disabled = busy;
  const strip = $('#footerStatus');
  strip.className = `strip-item strip-status ${s.running ? 'on' : s.error ? 'error' : ''}`;
  strip.innerHTML = s.running ? `<i class="live-dot"></i>${t('Слушаю в реальном времени')}` : `<i class="live-dot off"></i>${t('Не слушаю')}`;
  setText($('#stripLang'), LANG_CODES[state.settings.language] || 'auto');
  updateTimer();
  updateLevel();
}

function updateTimer() {
  const el = $('#timer');
  if (!el) return;
  const s = cap.state;
  const end = s.running ? Date.now() : s.stoppedAt || Date.now();
  el.textContent = s.startedAt ? formatTime(Math.max(0, Math.floor((end - s.startedAt) / 1000))) : '00:00';
}

function updateLevel() {
  if ($('#quietNote')) $('#quietNote').hidden = !(cap.state.running && cap.state.quiet);
  if (state.route === 'settings' && !micTest) drawSignal(cap.state.running ? cap.state.level : 0);
}

const isNearBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 160;
// Менять DOM только если значение правда другое: каждая лишняя запись
// заставляет браузер пересчитывать всю ленту

function rowElement(key) {
  const el = document.createElement('div');
  el.className = 'message-row';
  el.dataset.key = key;
  el.innerHTML = `<span class="message-avatar" aria-hidden="true"></span><div class="message-bubble"><div class="message-meta"><button type="button" class="speaker who"></button><span class="confirmed" hidden>✓</span><span class="voice-desc"></span><span class="message-time"></span></div><div class="message-text"></div></div><button type="button" class="reply-button" aria-label="${t('Ответить')}" title="${t('Ответить')}">${icon('reply')}</button>`;
  const who = el.querySelector('.who');
  who.addEventListener('click', () => startRename(who, Number(who.dataset.sp)));
  el.querySelector('.reply-button').addEventListener('click', () => setReply(el.dataset.key));
  return el;
}

// Своё (написанное) сообщение — справа, как в мессенджере
function noteElement(key) {
  const el = document.createElement('div');
  el.className = 'message-row own';
  el.dataset.key = key;
  el.innerHTML = `<div class="message-bubble"><div class="message-meta"><span class="speaker own-name"></span><span class="typed-mark" title="${t('Написано с клавиатуры')}">${icon('keyboard')}</span><span class="message-time"></span></div><button type="button" class="reply-quote" hidden><strong></strong><span></span></button><div class="message-text"></div></div><span class="message-avatar own-avatar" aria-hidden="true"></span>`;
  el.querySelector('.reply-quote').addEventListener('click', (e) => jumpTo(e.currentTarget.dataset.target));
  return el;
}

function fillNote(el, note, visible) {
  setText(el.querySelector('.own-name'), note.author || myName());
  setText(el.querySelector('.own-avatar'), ((note.author || myName()).trim()[0] || '?').toUpperCase());
  const q = el.querySelector('.reply-quote');
  const r = note.reply;
  setHidden(q, !r);
  if (r) {
    const name = r.speaker !== null && visible.has(r.speaker) ? label(r.speaker) : r.name;
    setClass(q, `reply-quote ${r.speaker !== null ? colorClass(r.speaker) : ''}`);
    setText(q.querySelector('strong'), name);
    setText(q.querySelector('span'), r.text);
    q.dataset.target = r.key;
    setAttr(q, 'title', t('Показать реплику'));
  }
  setText(el.querySelector('.message-text'), note.text);
  const time = el.querySelector('.message-time');
  setHidden(time, !state.settings.showTimes);
  setText(time, formatClock(note.at));
}

/* ---------- Написать собеседнику и ответить на реплику ---------- */
function turnByKey(key) {
  return cap.turns().find((x) => x.key === key || x.items.some((p) => p.key === key));
}

function setReply(key) {
  const turn = turnByKey(key);
  if (!turn) return;
  state.replyTo = { key: turn.key, speaker: turn.speaker, name: label(turn.speaker), text: turn.items.map((p) => p.text).join(' ') };
  updateReplyPreview();
  const input = $('#composerInput');
  if (input) input.focus({ preventScroll: true });
}

function updateReplyPreview() {
  const box = $('#replyPreview');
  if (!box) return;
  const r = state.replyTo;
  setHidden(box, !r);
  if (!r) return;
  setClass(box, `reply-preview ${colorClass(r.speaker)}`);
  setText($('#replyName'), `${t('Ответ:')} ${r.name}`);
  setText($('#replyText'), r.text);
}

// Нажали на цитату — показать исходную реплику и подсветить её
function jumpTo(key) {
  const turn = turnByKey(key);
  const row = turn && document.querySelector(`.message-row[data-key="${CSS.escape(turn.key)}"]`);
  if (!row) return showToast(t('Этой реплики больше нет в ленте'));
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('flash');
  void row.offsetWidth;
  row.classList.add('flash');
}

function autoGrow(input) {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
}

function sendNote() {
  const input = $('#composerInput');
  if (!input) return;
  const note = cap.addNote(input.value, { author: myName(), reply: state.replyTo });
  if (!note) return;
  input.value = '';
  state.draft = '';
  state.replyTo = null;
  state.forceStick = true;
  autoGrow(input);
  updateReplyPreview();
  input.focus({ preventScroll: true });
}

function mountComposer() {
  const form = $('#composer');
  const input = $('#composerInput');
  if (!form || !input) return;
  input.value = state.draft || '';
  autoGrow(input);
  updateReplyPreview();
  input.addEventListener('input', () => { state.draft = input.value; autoGrow(input); });
  input.addEventListener('keydown', (e) => {
    // Enter — отправить, Shift+Enter — новая строка; Esc — отменить ответ
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendNote(); }
    if (e.key === 'Escape' && state.replyTo) { state.replyTo = null; updateReplyPreview(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); sendNote(); });
  $('#replyCancel').addEventListener('click', () => { state.replyTo = null; updateReplyPreview(); input.focus({ preventScroll: true }); });
}

function renderTranscript() {
  const turnsEl = $('#turns');
  const scroll = $('#transcriptScroll');
  if (!turnsEl || !scroll) return;
  if (state.renaming) { state.pending = true; return; }
  const stick = isNearBottom(scroll) || state.forceStick;
  state.forceStick = false;
  const list = cap.feed();
  const live = cap.state.live;

  setHidden($('#emptyState'), list.length > 0 || !!live.text);
  const pill = $('#datePill');
  setHidden(pill, !list.length);
  if (list.length) setText(pill, formatDay(list[0].at));
  const visible = new Set(cap.turns().map((x) => x.speaker));

  const existing = new Map([...turnsEl.querySelectorAll('.message-row[data-key]')].map((el) => [el.dataset.key, el]));
  const statsBy = new Map();
  for (const p of cap.pieces()) { if (!statsBy.has(p.speaker)) statsBy.set(p.speaker, []); statsBy.get(p.speaker).push(p.stats); }

  let prev = null;
  for (const turn of list) {
    let el = existing.get(turn.key);
    existing.delete(turn.key);
    if (turn.note) {
      if (!el) el = noteElement(turn.key);
      fillNote(el, turn, visible);
      const want = prev ? prev.nextSibling : turnsEl.firstChild;
      if (el !== want) turnsEl.insertBefore(el, want);
      prev = el;
      continue;
    }
    if (!el) el = rowElement(turn.key);
    const sp = cap.getSpeaker(turn.speaker);
    setClass(el, `message-row ${colorClass(turn.speaker)}`);
    setText(el.querySelector('.message-avatar'), avatarText(turn.speaker));
    const who = el.querySelector('.who');
    if (who.dataset.sp !== String(turn.speaker)) who.dataset.sp = turn.speaker;
    setText(who, label(turn.speaker));
    setAttr(who, 'title', sp.known ? t('Голос знаком программе. Нажмите, чтобы переименовать; сотрите имя, чтобы забыть голос')
      : sp.auto ? t('Имя распознано из речи. Нажмите, чтобы исправить — голос запомнится')
      : t('Нажмите, чтобы подписать — голос запомнится'));
    setHidden(el.querySelector('.confirmed'), !sp.known);
    const desc = el.querySelector('.voice-desc');
    setHidden(desc, !state.settings.showVoice);
    setText(desc, describeVoiceCached(turn.speaker, statsBy.get(turn.speaker) || []));
    const html = turn.items.map((p, i) => {
      const badge = p.stats.tone ? `<span class="tone">${t(p.stats.tone)}</span>` : '';
      return `${i ? ' ' : ''}${badge}<span class="${p.unsure ? 'unsure' : ''}">${escapeHtml(p.text)}</span>`;
    }).join('');
    const text = el.querySelector('.message-text');
    if (text.dataset.html !== html) { text.innerHTML = html; text.dataset.html = html; }
    const time = el.querySelector('.message-time');
    setHidden(time, !state.settings.showTimes);
    setText(time, formatClock(turn.at));
    const want = prev ? prev.nextSibling : turnsEl.firstChild;
    if (el !== want) turnsEl.insertBefore(el, want);
    prev = el;
  }
  for (const el of existing.values()) el.remove();

  const people = visible.size;
  const far = cap.farHidden();
  setText($('#metaCount'), [people ? `${people} ${tp(people, ['участник', 'участника', 'участников'])}` : '', far ? `${t('скрыто издалека:')} ${far}` : ''].filter(Boolean).join(' · '));

  renderLive(stick);
}

// Строка «сейчас» — то, что говорится прямо сейчас, бледной строкой в самой
// ленте. Обновляется много раз в секунду, поэтому трогает только себя.
function renderLive(stick) {
  const turnsEl = $('#turns');
  const scroll = $('#transcriptScroll');
  if (!turnsEl || !scroll) return;
  if (stick === undefined) stick = isNearBottom(scroll);
  const live = cap.state.live.text && cap.nearNow() ? cap.state.live : { text: '', speaker: null };
  setHidden($('#emptyState'), cap.feed().length > 0 || !!live.text);
  let liveEl = $('#liveRow');
  if (!liveEl) {
    liveEl = document.createElement('div');
    liveEl.id = 'liveRow';
    liveEl.setAttribute('aria-hidden', 'true');
    liveEl.innerHTML = `<span class="message-avatar"></span><div class="message-bubble"><div class="message-meta"><span class="speaker"></span></div><div class="message-text"></div></div><span class="live-label">${t('сейчас')}</span>`;
  }
  if (turnsEl.lastElementChild !== liveEl) turnsEl.append(liveEl);
  setHidden(liveEl, !live.text);
  const liveWho = cap.personOf(live.speaker);
  const known = liveWho !== null && liveWho !== undefined;
  setClass(liveEl, `message-row current-message ${known ? colorClass(liveWho) : 'neutral'}`);
  setText(liveEl.querySelector('.message-avatar'), known ? avatarText(liveWho) : '…');
  setText(liveEl.querySelector('.speaker'), known ? label(liveWho) : t('Говорит…'));
  setText(liveEl.querySelector('.message-text'), live.text);

  if (stick) scroll.scrollTop = scroll.scrollHeight;
}

// Описание голоса пересчитывается только когда у человека появились новые замеры
const voiceCache = new Map();
function describeVoiceCached(id, stats) {
  const sig = `${stats.length}:${stats.reduce((a, s) => a + (s.pitches?.length || 0), 0)}`;
  const c = voiceCache.get(id);
  if (c && c.sig === sig) return c.text;
  const text = cap.describeVoice(stats);
  voiceCache.set(id, { sig, text });
  return text;
}

function speakerIds() {
  const ids = [];
  for (const p of cap.pieces()) if (!ids.includes(p.speaker)) ids.push(p.speaker);
  return ids;
}

function speakerStats(id) {
  return cap.pieces().filter((p) => p.speaker === id).map((p) => p.stats);
}

// «Разговор» в панели: сколько реплик, слов, секунд речи и написанных сообщений
function renderSessionStats() {
  if (!$('#statTurns')) return;
  let words = 0;
  let speech = 0;
  for (const p of cap.pieces()) {
    words += String(p.text || '').split(/\s+/).filter(Boolean).length;
    speech += Math.max(0, (p.end ?? 0) - (p.start ?? 0));
  }
  setText($('#statTurns'), String(cap.turns().length));
  setText($('#statWords'), String(words));
  setText($('#statSpeech'), formatTime(Math.round(speech)));
  setText($('#statNotes'), String(cap.notes.length));
}

function renderParticipants() {
  const listEl = $('#participantList');
  if (!listEl) return;
  renderSessionStats();
  if (state.renaming) { state.pending = true; return; }
  const ids = speakerIds();
  const live = cap.state.live;
  $('#participantsCount').textContent = ids.length ? `${ids.length} ${tp(ids.length, ['голос', 'голоса', 'голосов'])}` : '';
  // доля речи каждого: сколько секунд звучал его голос от всей речи
  const talk = new Map();
  for (const p of cap.pieces()) talk.set(p.speaker, (talk.get(p.speaker) || 0) + Math.max(0, (p.end ?? 0) - (p.start ?? 0)));
  const total = [...talk.values()].reduce((a, v) => a + v, 0);
  const html = ids.length ? ids.map((id) => {
    const sp = cap.getSpeaker(id);
    const active = live.text && cap.personOf(live.speaker) === id;
    const meta = describeVoiceCached(id, speakerStats(id)) + (sp.known ? t(' · узнан') : '');
    const name = escapeHtml(label(id));
    const share = total > 0 ? Math.round(((talk.get(id) || 0) / total) * 100) : 0;
    const rename = sp.known
      ? `<button class="row-icon participant-check" type="button" data-rename="${id}" title="${t('Голос знаком. Нажмите, чтобы переименовать')}" aria-label="${t('Переименовать:')} ${name}">${icon('check')}</button>`
      : `<button class="subscribe-button" type="button" data-rename="${id}">${t('Подписать')}</button>`;
    const remove = `<button class="row-icon danger" type="button" data-remove="${id}" title="${t('Удалить из разговора')}" aria-label="${t('Удалить из разговора:')} ${name}">${icon('trash')}</button>`;
    return `<div class="participant ${colorClass(id)} ${active ? 'active' : ''}" data-sp="${id}"><span class="participant-avatar">${escapeHtml(avatarText(id))}</span><span class="participant-info"><strong>${name}</strong><small>${escapeHtml(meta)}</small></span><span class="participant-actions">${rename}${remove}</span><span class="participant-share" title="${t('доля речи')}"><span class="share-bar"><i style="width:${share}%"></i></span><code>${share}%</code></span></div>`;
  }).join('') : `<p class="participants-empty">${t('пока никого')}</p>`;
  if (listEl.dataset.html === html) return;
  listEl.dataset.html = html;
  listEl.innerHTML = html;
  listEl.querySelectorAll('[data-rename]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const row = btn.closest('.participant');
      startRename(row.querySelector('strong'), Number(btn.dataset.rename));
    });
  });
  bindRemoveButtons(listEl);
}

// Вписать имя человека прямо на месте (в ленте, в списке участников, в настройках)
function startRename(target, id) {
  if (state.renaming || Number.isNaN(id)) return;
  const input = document.createElement('input');
  input.className = 'who-input';
  const current = label(id);
  input.value = current;
  input.maxLength = 60;
  input.setAttribute('aria-label', t('Имя собеседника'));
  target.replaceWith(input);
  state.renaming = true;
  input.focus();
  input.select();
  let cancelled = false;
  const done = () => {
    input.replaceWith(target);
    state.renaming = false;
    const name = input.value.trim();
    // имя не меняли или нажали Esc — ничего не запоминаем
    if (!cancelled && name !== current) {
      cap.renameSpeaker(id, name);
      if (name && !cap.connected()) showToast(t('Имя сохранено. Чтобы Voxly запомнил голос, подписывайте человека во время разговора.'));
    }
    if (state.route === 'settings') renderSettingsVoicesList();
    refreshLive();
  };
  input.addEventListener('blur', done, { once: true });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { cancelled = true; input.blur(); }
  });
}

let frame = 0;
let rowsDirty = false;
// kind 'live' — пришли только промежуточные слова: перерисовываем одну строку
// «сейчас», а не всю ленту
function refreshLive(kind = 'transcript') {
  if (kind !== 'live') rowsDirty = true;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const rows = rowsDirty;
    rowsDirty = false;
    if (state.route === 'app') {
      if (rows) renderTranscript();
      else renderLive();
      renderParticipants();
    }
    if (rows && state.route === 'settings' && state.activeSettings === 'voices') renderSettingsVoicesList();
  });
}

cap.subscribe((kind) => {
  if (kind === 'level') return updateLevel();
  if (kind === 'status' || kind === 'running') {
    updateListenCard();
    if (state.route === 'settings') renderSettingsLiveBits();
    return;
  }
  refreshLive(kind); // transcript, live
});

// пока вписывали имя, могли прийти новые фразы
setInterval(() => { if (state.pending && !state.renaming) { state.pending = false; refreshLive(); } }, 500);
setInterval(updateTimer, 1000);

function toggleListening() {
  if (cap.state.finishing) return showToast(t('Секунду — дописываю последние слова'));
  if (cap.state.running) cap.finish();           // дописать последние слова и остановиться
  else if (cap.state.starting) cap.stop();
  else cap.start({ lang: state.settings.language, micId: state.settings.micId });
}

function changeCaptionSize(delta) {
  updateSetting('fontSize', clamp(state.settings.fontSize + delta, CAPTION_MIN, CAPTION_MAX));
  applyCaptionSize();
}

const replyName = (r) => (r.speaker !== null && cap.turns().some((x) => x.speaker === r.speaker) ? label(r.speaker) : r.name);

function copyTranscript() {
  const text = cap.transcriptText({ nameOf: label, replyName });
  if (!text) return showToast(t('Пока нечего копировать'));
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(t('Текст разговора скопирован'))).catch(() => showToast(t('Не удалось скопировать — браузер запретил доступ к буферу')));
  } else {
    showToast(t('Браузер не разрешает копирование — используйте «Экспорт» в настройках'));
  }
}

// Эквалайзер на панели записи: громкость микрофона цветом говорящего
function mountChatEqualizer() {
  runEqualizer($('#eqBars'), () => {
    if (!cap.state.running) return { level: 0, cls: 'off' };
    const who = liveSpeaker();
    return { level: dbLevel(cap.liveDb()), cls: who === null ? 'q' : colorClass(who) };
  }, {
    onTick: (level) => {
      $('#toggleBtn')?.style.setProperty('--lvl', level.toFixed(3)); // кнопка «дышит» с голосом
      updateEqHead();
    },
  });
}

function updateEqHead() {
  const live = $('#eqLive');
  if (!live) return;
  const s = cap.state;
  setClass(live, `eq-live ${s.running ? 'on' : ''}`);
  setText(live, s.finishing ? t('дописываю') : s.running ? t('в эфире') : s.starting ? t('запуск') : t('пауза'));
  const who = liveSpeaker();
  const tag = $('#eqWho');
  setClass(tag, `eq-who ${who === null ? '' : colorClass(who)}`);
  setText(tag, who === null ? `${LANG_CODES[state.settings.language] || 'auto'} · VERBATIM` : label(who));
}

function mountApp() {
  mountChatEqualizer();
  $('#langSelect').addEventListener('change', (e) => { updateSetting('language', e.target.value); setText($('#stripLang'), LANG_CODES[e.target.value] || 'auto'); });
  mountComposer();
  updateListenCard();
  renderTranscript();
  renderParticipants();
  const scroll = $('#transcriptScroll');
  scroll.scrollTop = scroll.scrollHeight;
}

/* ---------- Настройки ---------- */

function renderSettingsNav() {
  const items = [
    ['text', t('Текст'), 'keyboard'],
    ['microphone', t('Микрофон'), 'mic'],
    ['recognition', t('Распознавание'), 'message'],
    ['voices', t('Голоса'), 'users'],
    ['data', t('Данные'), 'database'],
    ['events', t('Мероприятия'), 'qr'],
    ['sign', t('Жесты'), 'hand'],
  ];
  // в приложениях: к какому серверу подключаться (Android) и адрес для телефона (Windows)
  if (appMode) items.push(['connection', t('Подключение'), 'link']);
  return `<nav class="settings-nav" aria-label="${t('Разделы настроек')}">${items.map(([id, label, iconName]) => `<button class="${state.activeSettings === id ? 'active' : ''}" type="button" data-setting-tab="${id}" ${state.activeSettings === id ? 'aria-current="page"' : ''}><span class="settings-nav-icon">${icon(iconName)}</span>${label}</button>`).join('')}</nav>`;
}

function settingToggle(key, label) {
  const on = Boolean(state.settings[key]);
  return `<button class="toggle ${on ? 'on' : ''}" type="button" data-toggle="${key}" aria-pressed="${on}" aria-label="${escapeHtml(label)}"></button>`;
}

function renderTextSettings() {
  const size = state.settings.fontSize;
  const span = CAPTION_MAX - CAPTION_MIN;
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon">${icon('keyboard')}</span><div><h2>${t('Текст')}</h2><p>${t('Как выглядят субтитры в чате')}</p></div></div>
    <div class="text-setting-layout">
      <div>
        <div class="font-control"><div class="font-label"><span>${t('Размер шрифта')}</span><output id="fontOutput">${size} px</output></div><div class="range-row"><button class="range-button" type="button" data-range-step="-2" data-range-target="fontSize" aria-label="${t('Уменьшить текст')}">A−</button><input id="fontSize" type="range" min="${CAPTION_MIN}" max="${CAPTION_MAX}" step="1" value="${size}" style="--range-progress:${((size - CAPTION_MIN) / span) * 100}%" aria-label="${t('Размер шрифта')}" /><button class="range-button" type="button" data-range-step="2" data-range-target="fontSize" aria-label="${t('Увеличить текст')}">A+</button></div></div>
        <div class="setting-row"><div class="setting-label"><strong>${t('Показывать время у реплик')}</strong><small>${t('Время справа от сообщения')}</small></div>${settingToggle('showTimes', t('Показывать время у реплик'))}</div>
        <div class="setting-row"><div class="setting-label"><strong>${t('Показывать описание голоса')}</strong><small>${t('Тембр и высота рядом с именем')}</small></div>${settingToggle('showVoice', t('Показывать описание голоса'))}</div>
        <div class="setting-row"><div class="setting-label"><strong>${t('Оформление')}</strong></div><div class="segmented" role="radiogroup" aria-label="${t('Оформление')}">${[['auto', t('Как в системе')], ['light', t('Светлая')], ['dark', t('Тёмная')]].map(([v, l]) => `<button type="button" role="radio" data-theme-choice="${v}" class="${themeChoice() === v ? 'active' : ''}" aria-checked="${themeChoice() === v}">${l}</button>`).join('')}</div></div>
      </div>
      <div class="preview-wrap"><span class="preview-label">${t('Предпросмотр')}</span><div class="subtitle-preview" style="--preview-size:${size}px"><span class="preview-name">${t('Адам')} ${icon('check')}</span><p>${t('Меня зовут Адам.')}</p><span class="preview-time">14:02</span></div></div>
    </div>
  </section>`;
}

function renderMicrophoneSettings() {
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon mic">${icon('mic')}</span><div><h2>${t('Микрофон')}</h2><p>${t('Откуда Voxly слышит разговор')}</p></div></div>
    <div class="microphone-grid">
      <div class="select-control"><label for="microphoneSelect">${t('Устройство')}</label><select id="microphoneSelect"><option value="">${t('Микрофон по умолчанию')}</option></select></div>
      <div class="signal-meter"><label>${t('Уровень сигнала')}</label><div class="signal-bars" id="signalBars" aria-hidden="true">${Array.from({ length: 12 }, () => '<i></i>').join('')}</div></div>
    </div>
    <div class="mic-test-row"><button class="ghost-button mic-test" type="button" data-action="mic-test" id="micTestBtn">${icon('mic')}${t('Проверить микрофон')}</button><small id="micTestHint"></small></div>
    <div class="settings-note"><span>${t('Шумоподавление и автоусиление браузера выключены: они съедают тихую и дальнюю речь. Тихие голоса Voxly усиливает сам, до ×30.')}</span></div>
  </section>`;
}

function renderRadiusSettings() {
  const cur = state.settings.radius;
  const ref = state.settings.radiusRef;
  const opts = [
    ['all', t('Вся комната'), t('Показывать всех, кого слышно')],
    ['mid', t('Средний'), t('Примерно 2–3 метра от устройства')],
    ['near', t('Только рядом'), t('Примерно до 1 метра')],
  ];
  if (ref !== null) opts.push(['custom', t('Мой радиус'), `${t('Настроен по голосу')} · ${Math.round(ref)} ${t('дБ')}`]);
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon radius">${icon('volume')}</span><div><h2>${t('Радиус распознавания')}</h2><p>${t('Показывать только тех, кто близко к устройству')}</p></div></div>
    <div class="radius-grid" role="radiogroup" aria-label="${t('Радиус распознавания')}">
      ${opts.map(([id, title, sub]) => `<button type="button" class="radius-option ${cur === id ? 'active' : ''}" role="radio" aria-checked="${cur === id}" data-radius="${id}"><strong>${title}</strong><small>${sub}</small></button>`).join('')}
    </div>
    <div class="mic-test-row"><button class="ghost-button" type="button" data-action="radius-calibrate" id="radiusCalBtn">${icon('mic')}${t('Настроить по голосу')}</button><small id="radiusHint">${t('Попросите самого дальнего человека, которого нужно слышать, говорить 5 секунд со своего места.')}</small></div>
    <div class="settings-note"><span>${t('Расстояние оценивается по громкости голоса. Скрытая речь не удаляется — «Вся комната» вернёт её.')}</span></div>
  </section>`;
}

let radiusCal = null;
async function calibrateRadius() {
  if (radiusCal) return;
  if (cap.state.running) return showToast(t('Остановите разговор, чтобы настроить радиус'));
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showToast(t('Микрофон доступен только по https:// или на localhost'));
  if (micTest) stopMicTest();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia(cap.micConstraints(state.settings.micId)); }
  catch { return showToast(t('Нет доступа к микрофону. Разрешите его в настройках браузера.')); }
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const levels = [];
  const hint = $('#radiusHint');
  if (hint) hint.textContent = t('Говорите обычным голосом 5 секунд…');
  radiusCal = { stream, ctx };
  const started = Date.now();
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let e = 0;
    for (const v of buf) e += v * v;
    const rms = Math.sqrt(e / buf.length);
    if (rms >= 0.01) levels.push(rms);
    drawSignal(Math.min(1, Math.sqrt(rms) * 2.5));
    const btn = $('#radiusCalBtn');
    const left = Math.max(0, 5 - Math.floor((Date.now() - started) / 1000));
    if (btn) btn.innerHTML = `${icon('mic')}${t('Слушаю…')} ${left}`;
    if (Date.now() - started < 5000) return;
    clearInterval(timer);
    stream.getTracks().forEach((tr) => tr.stop());
    ctx.close().catch(() => {});
    radiusCal = null;
    drawSignal(0);
    if (levels.length < 8) {
      showToast(t('Голос почти не слышно — подойдите ближе или проверьте микрофон и попробуйте ещё раз'));
      render();
      return;
    }
    levels.sort((a, b) => a - b);
    state.settings.radiusRef = cap.toDb(levels[Math.floor(levels.length * 0.6)]);
    state.settings.radius = 'custom';
    saveSettings();
    cap.setRadius(radiusThreshold());
    render();
    showToast(t('Радиус настроен: речь тише этого голоса скрывается'));
  }, 100);
}

function renderRecognitionSettings() {
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon language">${icon('message')}</span><div><h2>${t('Распознавание')}</h2><p>${t('Язык разговора')}</p></div></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Язык')}</strong></div><select class="row-select" id="languageSelect" aria-label="${t('Язык')}">${languages().map(([v, label]) => `<option value="${v}" ${state.settings.language === v ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <p class="settings-inline-hint" id="langHint"></p>
    <div class="settings-note"><span>${t('Gemini сам определяет язык. Если разговор на одном языке, выберите его — так немного точнее. Редкие имена и термины — в keyterms.txt, по одному в строке.')}</span></div>
  </section>`;
}

function renderVoiceSettings() {
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon voice">${icon('users')}</span><div><h2>${t('Голоса')}</h2><p>${t('Подписи участников и знакомые голоса')}</p></div></div>
    <h3 class="settings-subtitle">${t('В этом разговоре')}</h3>
    <div class="voice-grid" id="sessionVoices"></div>
    <h3 class="settings-subtitle">${t('Знакомые голоса')} <small>${t('хранятся в voices.json на устройстве с Voxly')}</small></h3>
    <div class="voice-grid" id="knownVoices"><p class="settings-inline-hint">${t('Загружаю…')}</p></div>
    <div class="settings-note"><span>${t('Подпись запоминает голос. Корзина убирает собеседника из этого разговора, «Забыть» стирает голос насовсем.')}</span></div>
  </section>`;
}

function renderDataSettings() {
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon data">${icon('database')}</span><div><h2>${t('Данные')}</h2><p>${t('История разговора в этом браузере')}</p></div></div>
    <div class="data-grid"><button class="data-action" type="button" data-action="export-data"><span class="data-action-copy"><strong>${t('Экспорт истории')}</strong><small>${t('Скачать текст разговора в TXT')}</small></span>${icon('download')}</button><button class="data-action danger" type="button" data-action="clear-history" id="clearHistoryBtn"><span class="data-action-copy"><strong>${t('Очистить историю')}</strong><small>${t('Удалить текст разговора с экрана и из браузера')}</small></span>${icon('trash')}</button></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Хранить историю в этом браузере')}</strong><small>${t('Текст разговора останется после перезагрузки страницы. На сервер он не сохраняется')}</small></div>${settingToggle('storeHistory', t('Хранить историю в этом браузере'))}</div>
  </section>`;
}

// Для организаторов: ссылка и QR-код, по которым чат открывается без ввода кода.
// Код попадает в адрес (?code=…), браузер гостя запоминает его и сразу убирает из адреса.
const savedCode = accessCode;

function inviteLink(code) {
  // Voxly для Windows: не localhost, а адрес компьютера в сети
  const base = (appMode === 'desktop' && desktopInfo()?.lan?.[0]) || serverBase || location.origin;
  return `${base}/?code=${encodeURIComponent(code)}#app`;
}

function renderEventSettings() {
  const code = savedCode();
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon events">${icon('qr')}</span><div><h2>${t('Для мероприятий')}</h2><p>${t('Ссылка и QR-код — гостям не нужно вводить код')}</p></div></div>
    <div class="select-control"><label for="eventCode">${t('Код доступа')}</label><input id="eventCode" class="text-input" type="text" autocomplete="off" spellcheck="false" value="${escapeHtml(code)}" placeholder="${t('Например, 768341')}"></div>
    <div class="invite-box">
      <div class="invite-qr" id="inviteQr" aria-label="${t('QR-код со ссылкой на чат')}" role="img"></div>
      <div class="invite-side">
        <code class="invite-link" id="inviteLink"></code>
        <div class="invite-actions">
          <button class="dark-button" type="button" data-action="copy-invite">${icon('copy')}${t('Скопировать ссылку')}</button>
          <button class="ghost-button" type="button" data-action="download-qr">${icon('download')}${t('Скачать QR-код')}</button>
        </div>
      </div>
    </div>
    <div class="settings-note"><span>${t('В ACCESS_CODE можно перечислить несколько кодов через запятую: заведите для мероприятия отдельный код и удалите его после.')}</span></div>
  </section>`;
}

let qrLib = null;
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!qrLib) qrLib = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/qrcode.js';
    s.onload = () => resolve(window.qrcode);
    s.onerror = () => { qrLib = null; reject(new Error('qr')); };
    document.head.append(s);
  });
  return qrLib;
}

function makeQr(lib, text) {
  const qr = lib(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

async function mountEventSettings() {
  const input = $('#eventCode');
  if (!input) return;
  const box = $('#inviteQr');
  const linkEl = $('#inviteLink');
  const update = async () => {
    const code = input.value.trim();
    document.querySelectorAll('[data-action="copy-invite"], [data-action="download-qr"]').forEach((b) => { b.disabled = !code; });
    if (!code) { linkEl.textContent = t('Впишите код доступа — появятся ссылка и QR-код'); box.innerHTML = ''; return; }
    const link = inviteLink(code);
    linkEl.textContent = link;
    try {
      const lib = await loadQrLib();
      if (input.value.trim() !== code) return;
      box.innerHTML = makeQr(lib, link).createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch { box.innerHTML = `<small>${t('Не удалось загрузить QR-код')}</small>`; }
  };
  input.addEventListener('input', update);
  update();
}

async function downloadQr() {
  const code = $('#eventCode')?.value.trim();
  if (!code) return;
  const qr = makeQr(await loadQrLib(), inviteLink(code));
  const n = qr.getModuleCount();
  const cell = 16, margin = 4, size = (n + margin * 2) * cell;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#1f1c19';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = 'voxly-qr.png';
  a.click();
  showToast(t('QR-код скачан'));
}

/* ---------- Подключение (Voxly для Windows и Android) ---------- */

// Windows: адрес этого компьютера в сети и код — их вводят в Voxly на телефоне
function desktopInfo() {
  try { return window.voxlyDesktop?.info() || null; } catch { return null; }
}

function renderConnectionSettings() {
  if (appMode === 'desktop') {
    const info = desktopInfo() || { lan: [], code: '' };
    const [main, ...rest] = info.lan || [];
    return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon">${icon('phone')}</span><div><h2>${t('Телефон')}</h2><p>${t('Voxly для Android подключается к этому компьютеру')}</p></div></div>
    <dl class="conn-pair">
      <div><dt>${t('Адрес сервера')}</dt><dd><code>${main ? escapeHtml(main) : t('Нет сети')}</code></dd></div>
      <div><dt>${t('Код доступа')}</dt><dd><code>${escapeHtml(info.code || '—')}</code></dd></div>
    </dl>
    ${rest.length ? `<p class="conn-more">${t('Другие адреса')}: ${rest.map((a) => `<code>${escapeHtml(a)}</code>`).join(' ')}</p>` : ''}
    <div class="invite-actions"><button class="ghost-button" type="button" data-action="copy-server" ${main ? '' : 'disabled'}>${icon('copy')}${t('Скопировать адрес')}</button></div>
    <div class="settings-note"><span>${t('Телефон и компьютер — в одной сети Wi‑Fi. Если телефон не подключается, разрешите Voxly в брандмауэре Windows для частных сетей.')}</span></div>
  </section>
  <section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon">${icon('lock')}</span><div><h2>${t('Сервер')}</h2><p>${t('Voxly на этом компьютере')}</p></div></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Ключ Gemini')}</strong><small>${t('Хранится на этом компьютере, зашифрован Windows')}</small></div><button class="ghost-button" type="button" data-action="change-key">${t('Изменить')}</button></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Папка данных')}</strong><small class="conn-path">${escapeHtml(info.dataDir || '')}</small></div><button class="ghost-button" type="button" data-action="open-data">${t('Открыть')}</button></div>
  </section>`;
  }
  // Android: адрес сервера и код доступа
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon">${icon('link')}</span><div><h2>${t('Подключение')}</h2><p>${t('Сервер Voxly для этого телефона')}</p></div></div>
    <div class="setting-row"><label class="setting-label" for="serverInput"><strong>${t('Адрес сервера')}</strong></label><input id="serverInput" class="row-input" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(serverBase)}" placeholder="192.168.1.5:3000"></div>
    <div class="setting-row"><label class="setting-label" for="serverCode"><strong>${t('Код доступа')}</strong></label><input id="serverCode" class="row-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" value="${escapeHtml(accessCode())}" placeholder="768341"></div>
    <div class="conn-actions"><button class="dark-button" type="button" data-action="connect-server">${t('Подключиться')}</button><span class="conn-status" id="connStatus" role="status"></span></div>
    <div class="settings-note"><span>${t('Адрес и код показывает Voxly на компьютере: «Настройки → Подключение». Телефон и компьютер — в одной сети Wi‑Fi.')}</span></div>
  </section>`;
}

async function pingServer(base, code) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  const started = performance.now();
  try {
    const res = await fetch(`${base}/api/voices?code=${encodeURIComponent(code)}`, { signal: ctrl.signal, cache: 'no-store' });
    if (res.status === 401) return { error: 'code' };
    if (!res.ok) return { error: 'server' };
    return { ok: true, ms: Math.round(performance.now() - started) };
  } catch {
    return { error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function showPing(result) {
  const el = $('#connStatus');
  if (!el) return;
  const [kind, text] = result.ok ? ['ok', `${t('Подключено')} · ${result.ms} ${t('мс')}`]
    : result.error === 'wait' ? ['wait', t('Проверяю…')]
    : result.error === 'none' ? ['', t('Сервер не указан')]
    : result.error === 'address' ? ['error', t('Не похоже на адрес сервера')]
    : result.error === 'code' ? ['error', t('Код не подошёл')]
    : result.error === 'server' ? ['error', t('Сервер ответил ошибкой')]
    : ['error', t('Сервер не отвечает')];
  el.className = `conn-status ${kind}`;
  el.textContent = text;
}

async function mountConnectionSettings() {
  if (appMode !== 'android') return;
  ['#serverInput', '#serverCode'].forEach((sel) => $(sel)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') connectServer(); }));
  if (!serverBase) return showPing({ error: 'none' });
  showPing({ error: 'wait' });
  showPing(await pingServer(serverBase, accessCode()));
}

async function connectServer() {
  const input = $('#serverInput');
  const base = normalizeServer(input?.value);
  const code = ($('#serverCode')?.value || '').trim();
  if (!base) return showPing({ error: 'address' });
  input.value = base;
  showPing({ error: 'wait' });
  const result = await pingServer(base, code);
  showPing(result);
  if (!result.ok) return;
  saveServer(base);
  saveAccessCode(code);
  // адрес сервера читается при загрузке страницы — перезагружаемся сразу в «Субтитры»
  setTimeout(() => { location.hash = '#app'; location.reload(); }, 500);
}

function renderSettingsContent() {
  if (state.activeSettings === 'microphone') return renderMicrophoneSettings() + renderRadiusSettings();
  if (state.activeSettings === 'recognition') return renderRecognitionSettings();
  if (state.activeSettings === 'voices') return renderVoiceSettings();
  if (state.activeSettings === 'data') return renderDataSettings();
  if (state.activeSettings === 'events') return renderEventSettings();
  if (state.activeSettings === 'sign') return signPage.renderSignSettings();
  if (state.activeSettings === 'connection' && appMode) return renderConnectionSettings();
  return renderTextSettings();
}

function renderSettings() {
  return `<div class="settings-page page-enter">
    <header class="settings-topbar">
      <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}">${brandMarkup()}</a>
      <a class="app-back" href="#${state.settingsBack}">${icon('arrowLeft')}${state.settingsBack === 'sign' ? t('К жестам') : t('К разговору')}</a>
      <span class="app-topbar-spacer"></span>
      ${themeToggle()}${langSwitch()}
      <span class="save-status">${icon('check')}<span>${t('Изменения сохраняются сразу')}</span></span>
    </header>
    <div class="settings-layout">
      <aside class="settings-side">
        <h1 class="kicker settings-title">${t('Настройки')}</h1>
        ${renderSettingsNav()}
      </aside>
      <main class="settings-content"><div class="settings-column">${renderSettingsContent()}</div></main>
    </div>
  </div>`;
}

// Части настроек, которые зависят от того, идёт ли разговор
function renderSettingsLiveBits() {
  const busy = cap.state.running || cap.state.starting;
  const lang = $('#languageSelect');
  if (lang) {
    lang.disabled = busy;
    $('#langHint').textContent = busy ? t('Язык меняется, когда разговор остановлен.') : '';
  }
  const testBtn = $('#micTestBtn');
  if (testBtn) {
    if (busy && micTest) stopMicTest();
    testBtn.disabled = busy;
    testBtn.innerHTML = `${icon('mic')}${micTest ? t('Остановить проверку') : t('Проверить микрофон')}`;
    $('#micTestHint').textContent = busy ? t('Идёт разговор — уровень показан по живому звуку. Другой микрофон включится при следующем запуске.')
      : micTest ? t('Скажите что-нибудь — столбики должны доходить до середины.') : '';
  }
  if (state.activeSettings === 'voices') renderSettingsVoicesList();
}

function renderSettingsVoicesList() {
  const box = $('#sessionVoices');
  if (!box || state.renaming) return;
  const ids = speakerIds();
  box.innerHTML = ids.length ? ids.map((id) => {
    const sp = cap.getSpeaker(id);
    const name = escapeHtml(label(id));
    return `<div class="choice-card voice-card ${colorClass(id)}" data-sp="${id}"><span class="choice-avatar">${escapeHtml(avatarText(id))}</span><span class="voice-card-copy"><strong>${name}${sp.known ? ' ✓' : ''}</strong><small>${escapeHtml(describeVoiceCached(id, speakerStats(id)))}</small></span><span class="voice-card-actions"><button class="subscribe-button" type="button" data-rename="${id}">${sp.known ? t('Изменить') : t('Подписать')}</button><button class="row-icon danger" type="button" data-remove="${id}" title="${t('Удалить из разговора')}" aria-label="${t('Удалить из разговора:')} ${name}">${icon('trash')}</button></span></div>`;
  }).join('') : `<p class="settings-inline-hint">${t('Пока никто не говорил. Начните разговор в «Субтитрах».')}</p>`;
  box.querySelectorAll('[data-rename]').forEach((btn) => btn.addEventListener('click', () => {
    startRename(btn.closest('.voice-card').querySelector('strong'), Number(btn.dataset.rename));
  }));
  bindRemoveButtons(box);
}

// Удалить собеседника из разговора — с возможностью вернуть
function bindRemoveButtons(root) {
  root.querySelectorAll('[data-remove]').forEach((btn) => btn.addEventListener('click', () => {
    const id = Number(btn.dataset.remove);
    const name = label(id);
    const undo = cap.removeSpeaker(id);
    voiceCache.delete(id);
    showToast(`«${name}${t('» удалён из разговора')}`, { label: t('Вернуть'), run: () => { undo(); voiceCache.delete(id); } });
  }));
}

// Забыть знакомый голос насовсем (из voices.json) — нужно нажать дважды
function bindForgetButtons(root, code) {
  root.querySelectorAll('[data-forget]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      btn.lastChild.textContent = t('Точно удалить?');
      setTimeout(() => { if (btn.isConnected && btn.classList.contains('armed')) { btn.classList.remove('armed'); btn.lastChild.textContent = t('Забыть'); } }, 4000);
      return;
    }
    const name = btn.dataset.forget;
    btn.disabled = true;
    try {
      const res = await fetch(apiUrl(`api/voices?name=${encodeURIComponent(name)}&code=${encodeURIComponent(code)}`), { method: 'DELETE' });
      if (!res.ok) throw new Error(res.status);
      for (const [, sp] of cap.speakers) if (sp.known && sp.name.toLowerCase() === name.toLowerCase()) sp.known = false;
      cap.touch();
      showToast(`${t('Голос «')}${name}${t('» забыт — Voxly больше не будет его узнавать')}`);
      loadKnownVoices();
      renderSettingsVoicesList();
    } catch {
      btn.disabled = false;
      showToast(t('Не удалось удалить голос — сервер Voxly запущен?'));
    }
  }));
}

async function loadKnownVoices() {
  const box = $('#knownVoices');
  if (!box) return;
  let code = '';
  code = accessCode();
  try {
    const res = await fetch(apiUrl(`api/voices?code=${encodeURIComponent(code)}`));
    if (res.status === 401) { box.innerHTML = `<p class="settings-inline-hint">${t('Нужен код доступа — он спрашивается при первом запуске разговора.')}</p>`; return; }
    if (!res.ok) throw new Error(res.status);
    const list = await res.json();
    if (!$('#knownVoices')) return;
    box.innerHTML = list.length ? list.map((v, i) => `<div class="choice-card voice-card ${colorClass(i)}"><span class="choice-avatar">${escapeHtml((v.name[0] || '?').toUpperCase())}</span><span class="voice-card-copy"><strong>${escapeHtml(v.name)} ✓</strong><small>${v.seconds ? `${Math.round(v.seconds)} ${t('с речи в отпечатке')}` : t('отпечаток голоса сохранён')}${v.updated ? ` · ${new Date(v.updated).toLocaleDateString(locale())}` : ''}</small></span><span class="voice-card-actions"><button class="pill-button danger" type="button" data-forget="${escapeHtml(v.name)}" aria-label="${t('Забыть голос')} ${escapeHtml(v.name)}">${icon('trash')}<span>${t('Забыть')}</span></button></span></div>`).join('')
      : `<p class="settings-inline-hint">${t('Пока нет. Подпишите человека во время разговора — его голос появится здесь.')}</p>`;
    bindForgetButtons(box, code);
  } catch {
    box.innerHTML = `<p class="settings-inline-hint">${t('Не удалось получить список — сервер Voxly запущен?')}</p>`;
  }
}

/* ---------- Проверка микрофона ---------- */
let micTest = null;

function drawSignal(level) {
  const bars = document.querySelectorAll('#signalBars i');
  if (!bars.length) return;
  const lit = Math.round(level * bars.length);
  bars.forEach((b, i) => b.classList.toggle('on', i < lit));
  $('#signalBars').classList.add('live');
}

async function startMicTest() {
  if (micTest || cap.state.running) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showToast(t('Микрофон доступен только по https:// или на localhost'));
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(cap.micConstraints(state.settings.micId));
  } catch {
    return showToast(t('Нет доступа к микрофону. Разрешите его в настройках браузера.'));
  }
  if (state.route !== 'settings' || state.activeSettings !== 'microphone') { stream.getTracks().forEach((tr) => tr.stop()); return; }
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buf);
    let e = 0;
    for (const v of buf) e += v * v;
    drawSignal(Math.min(1, Math.sqrt(Math.sqrt(e / buf.length)) * 2.5));
  }, 100);
  micTest = { stream, ctx, timer };
  fillMicrophones(); // после разрешения браузер показывает названия устройств
  renderSettingsLiveBits();
}

function stopMicTest() {
  if (!micTest) return;
  clearInterval(micTest.timer);
  micTest.stream.getTracks().forEach((tr) => tr.stop());
  micTest.ctx.close().catch(() => {});
  micTest = null;
  drawSignal(0);
  renderSettingsLiveBits();
}

async function fillMicrophones() {
  const select = $('#microphoneSelect');
  if (!select) return;
  const mics = await cap.listMicrophones();
  if (!$('#microphoneSelect')) return;
  const current = state.settings.micId;
  const named = mics.filter((m) => m.deviceId && m.deviceId !== 'default' && m.deviceId !== 'communications');
  select.innerHTML = `<option value="">${t('Микрофон по умолчанию')}</option>` + named.map((m, i) => `<option value="${escapeHtml(m.deviceId)}">${escapeHtml(m.label || `${t('Микрофон')} ${i + 1}`)}</option>`).join('');
  if (current && !named.some((m) => m.deviceId === current)) {
    select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(current)}">${t('Выбранный ранее (сейчас не подключён)')}</option>`);
  }
  select.value = current;
  if (named.length && named.every((m) => !m.label)) $('#micTestHint').textContent = t('Нажмите «Проверить микрофон» и разрешите доступ — появятся названия устройств.');
}

/* ---------- Общее ---------- */

function setTitle() {
  const titles = { home: t('Voxly — расшифровка речи и жестов'), app: t('Разговор · Voxly'), sign: t('Жесты · Voxly'), settings: t('Настройки · Voxly') };
  document.title = titles[state.route] || titles.home;
}

function render({ keepScroll = false } = {}) {
  const prevRoute = state.route;
  state.route = routeFromHash();
  if (state.route === 'settings' && prevRoute !== 'settings') {
    state.settingsBack = prevRoute === 'sign' ? 'sign' : 'app';
    // из «Жестов» настройки открываются сразу на вкладке «Жесты»
    if (prevRoute === 'sign') state.activeSettings = 'sign';
  }
  if (state.route !== 'settings' || state.activeSettings !== 'microphone') stopMicTest();
  state.renaming = false;
  // ушли из раздела жестов — камера выключается (видео не должно идти «в фоне»)
  if (prevRoute === 'sign' && state.route !== 'sign') signPage.leaveSignPage();
  if (state.route === 'app') app.innerHTML = renderApp();
  else if (state.route === 'sign') app.innerHTML = signPage.renderSignPage();
  else if (state.route === 'settings') app.innerHTML = renderSettings();
  else app.innerHTML = renderHome();
  document.body.dataset.route = state.route;
  document.documentElement.dataset.route = state.route; // полоса прокрутки — только на главной
  setTitle();
  bindEvents();
  updateRangeProgress(document.querySelector('#fontSize'));
  const hash = window.location.hash.replace('#', '');
  if (keepScroll) {
    // смена языка: остаёмся на том же месте, не прыгаем к разделу из адреса
  } else if (state.route === 'home' && hash && hash !== 'home' && document.getElementById(hash)) {
    requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  } else if (prevRoute !== state.route) {
    window.scrollTo(0, 0);
  }
  if (state.route === 'app') mountApp();
  if (state.route === 'sign') signPage.mountSignPage({ toggleListening });
  if (state.route === 'home') { mountHero(); mountScrollFx(); }
  if (state.route === 'settings') {
    renderSettingsLiveBits();
    // на телефоне разделы — строкой с прокруткой: открытый раздел должен быть виден
    // (и ещё раз, когда загрузятся шрифты: с ними кнопки шире)
    const reveal = () => {
      const nav = document.querySelector('.settings-nav');
      const cur = nav?.querySelector('button.active');
      if (nav && cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft += cur.getBoundingClientRect().left - nav.getBoundingClientRect().left - 16;
    };
    reveal();
    document.fonts?.ready.then(reveal);
    if (state.activeSettings === 'microphone') { fillMicrophones(); drawSignal(cap.state.running ? cap.state.level : 0); }
    if (state.activeSettings === 'voices') loadKnownVoices();
    if (state.activeSettings === 'events') mountEventSettings();
    if (state.activeSettings === 'sign') signPage.mountSignSettings();
    if (state.activeSettings === 'connection') mountConnectionSettings();
  }
}

function flashSaved() {
  const status = document.querySelector('.save-status');
  if (!status || state.route !== 'settings') return;
  const label = status.querySelector('span');
  if (label) label.textContent = t('Изменения сохранены');
  setTimeout(() => {
    if (label && document.querySelector('.save-status')) label.textContent = t('Изменения сохраняются сразу');
  }, 1800);
}

function updateSetting(key, value) {
  state.settings[key] = value;
  saveSettings();
  flashSaved();
}

function handleRange(input) {
  updateSetting('fontSize', Number(input.value));
  applyCaptionSize();
  updateRangeProgress(input);
  const output = document.querySelector('#fontOutput');
  if (output) output.textContent = `${input.value} px`;
  const preview = document.querySelector('.subtitle-preview');
  if (preview) preview.style.setProperty('--preview-size', `${input.value}px`);
}

let clearArmed = 0;

function bindEvents() {
  document.querySelectorAll('[data-setting-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      state.activeSettings = button.dataset.settingTab;
      render();
    });
  });

  document.querySelectorAll('[data-radius]').forEach((button) => {
    button.addEventListener('click', () => {
      state.settings.radius = button.dataset.radius;
      saveSettings();
      cap.setRadius(radiusThreshold());
      document.querySelectorAll('[data-radius]').forEach((b) => { const on = b === button; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
    });
  });

  document.querySelectorAll('[data-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.toggle;
      updateSetting(key, !state.settings[key]);
      button.classList.toggle('on', state.settings[key]);
      button.setAttribute('aria-pressed', String(state.settings[key]));
      if (key === 'storeHistory') {
        cap.setKeepHistory(state.settings.storeHistory);
        showToast(state.settings.storeHistory ? t('История будет храниться в этом браузере') : t('История больше не хранится в браузере'));
      }
    });
  });

  document.querySelectorAll('input[type="range"]').forEach((input) => {
    updateRangeProgress(input);
    input.addEventListener('input', () => handleRange(input));
  });

  document.querySelectorAll('[data-range-step]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.querySelector(`#${button.dataset.rangeTarget}`);
      if (!input) return;
      input.value = clamp(Number(input.value) + Number(button.dataset.rangeStep), Number(input.min), Number(input.max));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  document.querySelectorAll('[data-theme-choice]').forEach((b) => b.addEventListener('click', () => { setTheme(b.dataset.themeChoice); flashSaved(); }));

  const language = document.querySelector('#languageSelect');
  if (language) language.addEventListener('change', () => updateSetting('language', language.value));

  const mic = document.querySelector('#microphoneSelect');
  if (mic) {
    mic.addEventListener('change', () => {
      updateSetting('micId', mic.value);
      if (micTest) { stopMicTest(); startMicTest(); }
      if (cap.state.running) showToast(t('Новый микрофон включится при следующем запуске'));
    });
  }

  document.querySelectorAll('[data-action]').forEach((element) => {
    element.addEventListener('click', () => {
      const action = element.dataset.action;
      if (action === 'copy-invite') {
        const code = $('#eventCode')?.value.trim();
        if (!code) return;
        navigator.clipboard.writeText(inviteLink(code)).then(() => showToast(t('Ссылка скопирована'))).catch(() => showToast(t('Не удалось скопировать — браузер запретил доступ к буферу')));
        return;
      }
      if (action === 'download-qr') { downloadQr(); return; }
      if (action === 'connect-server') { connectServer(); return; }
      if (action === 'change-key') { window.voxlyDesktop?.changeKey(); return; }
      if (action === 'open-data') { window.voxlyDesktop?.openData(); return; }
      if (action === 'copy-server') {
        const address = desktopInfo()?.lan?.[0];
        if (address) navigator.clipboard.writeText(address).then(() => showToast(t('Адрес скопирован'))).catch(() => {});
        return;
      }
      if (action === 'radius-calibrate') { calibrateRadius(); return; }
      if (action === 'toggle-menu') {
        const nav = document.querySelector('#siteNav');
        const open = nav.classList.toggle('menu-open');
        element.setAttribute('aria-expanded', String(open));
        element.innerHTML = icon(open ? 'close' : 'menu');
        return;
      }
      if (action === 'toggle-listening') return toggleListening();
      if (action === 'toggle-panel') {
        // «Только текст»: панель управления прячется, разговор — во всю ширину
        state.panelHidden = !state.panelHidden;
        document.querySelector('.app-page')?.classList.toggle('panel-hidden', state.panelHidden);
        const tip = state.panelHidden ? t('Показать панель') : t('Скрыть панель');
        element.setAttribute('aria-pressed', String(!state.panelHidden));
        element.setAttribute('aria-label', tip);
        element.title = tip;
        return;
      }
      if (action === 'text-smaller') return changeCaptionSize(-2);
      if (action === 'text-bigger') return changeCaptionSize(2);
      if (action === 'copy-transcript') return copyTranscript();
      if (action === 'mic-test') return micTest ? stopMicTest() : startMicTest();
      if (action === 'export-data') {
        const text = cap.transcriptText({ nameOf: label, replyName });
        if (!text) return showToast(t('Пока нечего сохранять — разговор пуст'));
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `voxly-${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(t('Файл с текстом разговора скачан'));
        return;
      }
      if (action === 'clear-history') {
        const label = element.querySelector('strong');
        if (Date.now() - clearArmed > 4000) {
          clearArmed = Date.now();
          if (label) label.textContent = t('Нажмите ещё раз, чтобы удалить');
          element.classList.add('armed');
          setTimeout(() => { if (label && Date.now() - clearArmed >= 4000) { label.textContent = t('Очистить историю'); element.classList.remove('armed'); } }, 4100);
          return;
        }
        clearArmed = 0;
        element.classList.remove('armed');
        if (label) label.textContent = t('Очистить историю');
        cap.clearHistory();
        clearSignHistory();
        voiceCache.clear();
        state.replyTo = null;
        showToast(t('История разговора удалена'));
      }
    });
  });
}

window.addEventListener('hashchange', render);
// Смена языка сайта — страница перерисовывается целиком, разговор не прерывается,
// место на странице не меняется
const closeLangMenus = (except) => document.querySelectorAll('[data-lang-menu].open').forEach((m) => {
  if (m === except) return;
  m.classList.remove('open');
  m.querySelector('.lang-trigger')?.setAttribute('aria-expanded', 'false');
});
document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action="lang-toggle"]');
  if (trigger) {
    const menu = trigger.closest('[data-lang-menu]');
    const open = !menu.classList.contains('open');
    closeLangMenus(menu);
    menu.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('.lang-pop button.active')?.focus({ preventScroll: true });
    return;
  }
  const btn = event.target.closest('[data-site-lang]');
  if (!btn) { if (!event.target.closest('[data-lang-menu]')) closeLangMenus(); return; }
  closeLangMenus();
  if (!setLang(btn.dataset.siteLang)) return;
  const y = window.scrollY;
  voiceCache.clear();
  render({ keepScroll: true });
  window.scrollTo({ top: y, behavior: 'instant' });
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeLangMenus(); });
window.addEventListener('keydown', (event) => {
  // Пробел на странице чата — начать или остановить (если не печатают в поле)
  if (event.code === 'Space' && state.route === 'app' && !state.renaming && !event.target.closest('input, select, textarea, button, a')) {
    event.preventDefault();
    toggleListening();
    return;
  }
  if (event.key === 'Escape') {
    const nav = document.querySelector('#siteNav');
    if (nav?.classList.contains('menu-open')) {
      nav.classList.remove('menu-open');
      const button = nav.querySelector('[data-action="toggle-menu"]');
      button?.setAttribute('aria-expanded', 'false');
      if (button) button.innerHTML = icon('menu');
    }
  }
});

// Закрыли вкладку во время разговора — последние фразы уже сохранены
window.addEventListener('pagehide', () => { if (cap.state.running) cap.stop(); signPage.leaveSignPage(); });

// Ссылка-приглашение с мероприятия: ?code=… запоминаем и сразу убираем из адреса
try {
  const params = new URLSearchParams(location.search);
  const invited = (params.get('code') || '').trim();
  if (invited) {
    saveAccessCode(invited);
    params.delete('code');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + (location.hash || '#app'));
  }
} catch {}

// Приложения открываются сразу на «Субтитрах»; телефон без сервера — на «Подключении»
if (appMode === 'android' && !serverBase) {
  state.activeSettings = 'connection';
  history.replaceState(null, '', location.pathname + location.search + '#settings');
} else if (appMode && !location.hash.replace('#', '')) {
  history.replaceState(null, '', location.pathname + location.search + '#app');
}

render();
