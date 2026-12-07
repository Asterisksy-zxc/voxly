// Voxly — app.js
// Сайт Voxly: главная, живой чат с субтитрами и настройки.
// Оформление взято из прототипа сайта (Voxly-site), чат работает на
// настоящем движке распознавания (captions.js → сервер → voice.js + Gemini).

import * as cap from './captions.js';
import { t, th, tp, getLang, setLang, locale, LANGS as SITE_LANGS, heroScript } from './i18n.js';

const app = document.querySelector('#app');

const iconPaths = {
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
};

function icon(name, className = '') {
  const path = iconPaths[name] || iconPaths.sparkle;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

iconPaths.globe = '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5Z"/>';
iconPaths.stop = '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>';

function brandMarkup() {
  return `<span class="brand-name">Voxly</span>`;
}

// Выбор языка сайта: кнопка с глобусом и всплывающее меню
function langSwitch() {
  const cur = getLang();
  const [, short] = SITE_LANGS.find(([c]) => c === cur);
  return `<div class="lang-menu" data-lang-menu>
    <button type="button" class="lang-trigger" data-action="lang-toggle" aria-haspopup="true" aria-expanded="false" aria-label="${t('Язык сайта')}">${icon('globe')}<span>${short}</span>${icon('chevronDown', 'lang-caret')}</button>
    <div class="lang-pop" role="menu">
      ${SITE_LANGS.map(([code, , full]) => `<button type="button" role="menuitemradio" aria-checked="${cur === code}" data-site-lang="${code}" lang="${code}" class="${cur === code ? 'active' : ''}"><span>${full}</span>${icon('check', 'lang-check')}</button>`).join('')}
    </div>
  </div>`;
}

function renderHeader() {
  return `
    <header class="site-nav" id="siteNav">
      <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}">${brandMarkup()}</a>
      <div class="nav-menu">
        <nav class="nav-links" aria-label="${t('Основная навигация')}">
          <a class="nav-link" href="#features">${icon('volume')}<span>${t('Возможности')}</span></a>
          <a class="nav-link" href="#how">${icon('headphones')}<span>${t('Как это работает')}</span></a>
          <a class="nav-link" href="#reviews">${icon('star')}<span>${t('Отзывы')}</span></a>
          <a class="nav-link" href="#pricing">${icon('sliders')}<span>${t('Тарифы')}</span></a>
          <a class="nav-link" href="#contact">${icon('mail')}<span>${t('Контакты')}</span></a>
        </nav>
        <div class="nav-actions">
          ${langSwitch()}
          <a class="nav-action" href="#settings">${icon('gear')}<span>${t('Настройки')}</span></a>
          <a class="nav-action primary" href="#app">${icon('message')}<span>${t('Открыть чат')}</span></a>
        </div>
      </div>
      <button class="mobile-menu-button" type="button" data-action="toggle-menu" aria-label="${t('Открыть меню')}" aria-expanded="false">${icon('menu')}</button>
    </header>
  `;
}

/* ---------- Маскот и живая сцена на главной ---------- */
// Вокси — наушники, которые ожили: чашки — это глаза (смотрят на того, кто
// говорит, и моргают), между ними рот — звуковая волна, она «звучит», пока
// в сцене кто-то говорит. Провод внизу — хвостик.
function mascotSvg() {
  const h = [8, 14, 20, 14, 8];
  const bars = h.map((v, i) => `<rect class="m-bar b${i}" x="${107.2 + i * 5.5}" y="${166 - v * 0.375}" width="3.6" height="${v * 0.75}" rx="1.8" />`).join('');
  return `<svg class="mascot-svg" viewBox="0 0 240 240" role="img" aria-label="${t('Вокси — маскот Voxly')}">
    <defs>
      <linearGradient id="mBand" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d2694f"/><stop offset="0.5" stop-color="#dd7f55"/><stop offset="1" stop-color="#d98a3a"/></linearGradient>
      <linearGradient id="mCup" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2805e"/><stop offset="1" stop-color="#c25b43"/></linearGradient>
      <radialGradient id="mPlate" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f6e7d4"/></radialGradient>
      <linearGradient id="mWave" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d2694f"/><stop offset="1" stop-color="#d98a3a"/></linearGradient>
    </defs>
    <ellipse class="m-shadow" cx="120" cy="228" rx="70" ry="7" />
    <g class="m-body">
      <path class="m-cable" d="M170 188 C 168 204, 190 204, 192 214" />
      <rect class="m-plug" x="186" y="212" width="12" height="10" rx="3" />
      <rect class="m-plug-tip" x="190" y="221" width="4" height="5" rx="1.5" />
      <path class="m-band" d="M48 132 C 44 52, 196 52, 192 132" />
      <path class="m-band-hi" d="M66 88 C 92 58, 148 58, 174 88" />
      <rect class="m-slider" x="40" y="104" width="16" height="22" rx="6" />
      <rect class="m-slider" x="184" y="104" width="16" height="22" rx="6" />
      <g class="m-cup-l">
        <circle cx="62" cy="148" r="42" fill="url(#mCup)" class="m-cup" />
        <circle cx="62" cy="148" r="31" fill="url(#mPlate)" class="m-plate" />
      </g>
      <g class="m-cup-r">
        <circle cx="178" cy="148" r="42" fill="url(#mCup)" class="m-cup" />
        <circle cx="178" cy="148" r="31" fill="url(#mPlate)" class="m-plate" />
      </g>
      <g class="m-eyes">
        <g class="m-eye"><ellipse cx="64" cy="146" rx="10" ry="13" /><circle class="m-glint" cx="68" cy="140" r="3.6" /></g>
        <g class="m-eye"><ellipse cx="176" cy="146" rx="10" ry="13" /><circle class="m-glint" cx="180" cy="140" r="3.6" /></g>
      </g>
      <ellipse class="m-cheek" cx="48" cy="166" rx="7" ry="4" />
      <ellipse class="m-cheek" cx="192" cy="166" rx="7" ry="4" />
      <circle class="m-led" cx="120" cy="64" r="4" />
      <rect class="m-mouth" x="100" y="154" width="40" height="24" rx="12" />
      <g class="m-wave" fill="url(#mWave)">${bars}</g>
    </g>
  </svg>`;
}

let heroRun = 0;
function mountHero() {
  const lines = document.getElementById('heroLines');
  if (!lines) return;
  const run = ++heroRun;
  const mascot = document.getElementById('heroMascot');
  const chip = document.getElementById('heroChip');
  const alive = () => run === heroRun && lines.isConnected;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const addLine = (item) => {
    const row = document.createElement('div');
    row.className = `hero-line s${item.who}`;
    row.innerHTML = `<span class="hero-tag">${escapeHtml(item.name)}</span><p></p>`;
    lines.append(row);
    while (lines.children.length > 2) lines.firstElementChild.remove();
    return row.querySelector('p');
  };
  const setChip = (item) => {
    chip.querySelector('strong').textContent = `${t('Собеседник')} ${item.who + 1} · ${item.name}`;
    chip.classList.remove('pop'); void chip.offsetWidth; chip.classList.add('pop');
  };

  if (still) { // без анимаций — просто готовый разговор
    for (const item of heroScript().slice(0, 2)) addLine(item).textContent = item.text;
    return;
  }

  (async () => {
    for (let i = 0; alive(); i = (i + 1) % heroScript().length) {
      const item = heroScript()[i];
      if (i === 0 && lines.children.length) { for (const el of lines.children) el.classList.add('leaving'); await wait(450); lines.innerHTML = ''; }
      while (document.hidden && alive()) await wait(500);
      if (!alive()) return;
      setChip(item);
      mascot.classList.toggle('look-right', item.who === 1);
      mascot.classList.add('is-talking');
      const p = addLine(item);
      // слова появляются бледными, как промежуточный текст, потом становятся обычными
      for (const word of item.text.split(' ')) {
        if (!alive()) return;
        const w = document.createElement('span');
        w.className = 'w';
        w.textContent = word + ' ';
        p.append(w);
        await wait(170 + Math.random() * 140);
      }
      mascot.classList.remove('is-talking');
      await wait(260);
      p.classList.add('done');
      await wait(1300);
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
  const items = document.querySelectorAll('.landing main > section:not(.hero-wrap) > *, .landing .band .home-section > *, .landing .cta-section');
  revealObserver = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('shown'); revealObserver.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return; // уже на экране — без анимации
    el.classList.add('reveal');
    revealObserver.observe(el);
  });
}

function renderHome() {
  const features = [
    ['users', '', t('Роли по именам'), t('Подпишите собеседника — «учитель», «врач», «мама». Voxly запомнит голос и узнает его в следующий раз.')],
    ['volume', 'tone-orange', t('Работает всюду'), t('На встречах, лекциях, в магазине и дома. Хватит микрофона ноутбука или телефона.')],
    ['shield', 'tone-olive', t('Голоса — на вашем устройстве'), t('Отпечатки голосов хранятся только у вас. Записи разговоров нигде не сохраняются.')],
  ];

  const steps = [
    ['01', t('Слушаем'), t('Приложение слушает разговор через микрофон ноутбука, телефона или внешний микрофон.')],
    ['02', t('Распознаём'), t('Определяем, сколько человек говорит, и отличаем один голос от другого.')],
    ['03', t('Показываем'), t('На экране появляется текст с указанием, кто именно сейчас говорит.')],
  ];

  const reviews = [
    [t('Больше не переспрашиваю по три раза — сразу вижу, кто и что сказал.'), t('Марина К.'), t('преподаватель русского языка'), t('МК'), ''],
    [t('Дочь стала увереннее общаться на групповых встречах.'), t('Дмитрий О.'), t('родитель ребёнка с нарушением слуха'), t('ДО'), 'gold'],
    [t('Использую на лекциях — студенты с нарушением слуха ничего не пропускают.'), t('Анна В.'), t('преподаватель'), t('АВ'), 'olive'],
  ];

  const prices = [
    { title: t('Бесплатно'), subtitle: t('Чтобы попробовать основные возможности'), value: '0 ₸', features: [t('До 2 говорящих'), t('Субтитры в реальном времени'), t('История разговоров 7 дней')], button: t('Попробовать бесплатно'), className: '' },
    { title: t('Плюс'), subtitle: t('Для регулярного использования'), value: '???', features: [t('До 6 говорящих'), t('Безлимитная история и экспорт'), t('Работа офлайн на устройстве')], button: t('Выбрать план'), className: 'featured', tag: t('популярный') },
    { title: t('Свой план'), subtitle: t('Соберите план под свои задачи'), value: '???', features: [t('Выберите число говорящих и языков'), t('Подключайте только нужные функции'), t('Оплата по фактическому использованию')], button: t('Настроить план'), className: '', tag: t('гибкий'), tagClass: 'green' },
  ];

  const contacts = [
    ['mail', '', 'mailto:kosseboris889@gmail.com', 'Email', t('Ответим в течение рабочего дня'), 'kosseboris889@gmail.com'],
    ['message', 'tone-orange', '', t('Онлайн-чат'), t('Прямо на сайте, без звонков'), t('В разработке')],
    ['send', 'tone-olive', 'https://t.me/Voxlylife', 'Telegram', t('Быстрые ответы в мессенджере'), '@Voxlylife'],
  ];

  return `
    <div class="landing page-enter">
      <div class="scroll-progress" id="scrollProgress" aria-hidden="true"></div>
      ${renderHeader()}
      <main>
        <section class="hero-wrap" aria-label="${t('Voxly — живая расшифровка разговора')}">
          <div class="hero" id="hero">
            <svg class="hero-waves" viewBox="0 0 1200 700" preserveAspectRatio="none" aria-hidden="true">
              <path d="M40 150 C 260 60, 420 230, 640 150 S 1000 70, 1180 130" />
              <path d="M60 560 C 300 470, 520 640, 760 540 S 1060 470, 1180 520" />
            </svg>
            <span class="hero-blob hero-blob-a" aria-hidden="true"></span>
            <span class="hero-blob hero-blob-b" aria-hidden="true"></span>

            <div class="hero-copy">
              <span class="hero-kicker">${t('Голос виден, а не только слышен')}</span>
              <h1>${th('title.see')}</h1>
              <p>${t('Voxly распознаёт голоса участников разговора и показывает субтитры с указанием, кто говорит, — просто и без задержек.')}</p>
              <div class="hero-actions">
                <a class="dark-button" href="#app">${t('Попробовать бесплатно')}</a>
                <a class="hero-outline-button" href="#how">${t('Как это работает')}</a>
              </div>
            </div>

            <div class="hero-stage" aria-hidden="true">
              <span class="hero-sun"></span>
              <div class="mascot" id="heroMascot">${mascotSvg()}</div>
              <span class="hero-pill hero-pill-meet">${t('Для встреч')}</span>
              <div class="hero-chip" id="heroChip"><small>${t('Голос распознан')}</small><strong>${t('Собеседник')} 1 · ${heroScript()[0].name}</strong></div>
              <div class="hero-card">
                <div class="hero-card-head"><i></i>${t('прямой эфир')}</div>
                <div class="hero-lines" id="heroLines"></div>
              </div>
            </div>
          </div>
        </section>

        <section class="home-section intro" id="features">
          <h2>${th('intro.title')}</h2>
          <p>${t('Технология, которая помогает быть в диалоге, а не угадывать слова по губам.')}</p>
          <div class="feature-grid">
            ${features.map(([ic, tone, title, text]) => `<article class="feature-card"><span class="feature-icon ${tone}">${icon(ic)}</span><h3>${title}</h3><p>${text}</p></article>`).join('')}
          </div>
        </section>

        <div class="band" id="how">
          <section class="home-section">
            <div class="section-heading">
              <span class="eyebrow">${t('Как это работает')}</span>
              <h2>${t('Три простых шага до ясного разговора')}</h2>
              <p>${t('От сказанного слова до текста на экране — меньше секунды.')}</p>
            </div>
            <div class="steps">
              ${steps.map(([number, title, text]) => `<article class="step"><div class="step-number">${number}</div><h3>${title}</h3><p>${text}</p></article>`).join('')}
            </div>
          </section>
        </div>

        <section class="home-section" id="reviews">
          <div class="section-heading">
            <span class="eyebrow">${t('Отзывы')}</span>
            <h2>${t('Что говорят те, кто уже пользуется Voxly')}</h2>
          </div>
          <div class="review-grid">
            ${reviews.map(([text, name, role, initials, color]) => `<article class="review-card"><div class="quote-mark" aria-hidden="true">“</div><p>${text}</p><div class="review-author"><span class="author-avatar ${color}">${initials}</span><div><div class="author-name">${name}</div><div class="author-role">${role}</div></div></div></article>`).join('')}
          </div>
        </section>

        <div class="band" id="pricing">
          <section class="home-section">
            <div class="section-heading">
              <span class="eyebrow">${t('Тарифы')}</span>
              <h2>${t('Начните бесплатно — переходите на другой план, когда понадобится')}</h2>
            </div>
            <div class="pricing-grid">
              ${prices.map((price) => `<article class="price-card ${price.className}"><div class="price-topline"><h3>${price.title}</h3>${price.tag ? `<span class="price-tag ${price.tagClass || ''}">${price.tag}</span>` : ''}</div><p class="price-subtitle">${price.subtitle}</p><div class="price-value">${price.value}<small>${t('/ мес')}</small></div><ul class="price-list">${price.features.map((item) => `<li>${icon('check')}<span>${item}</span></li>`).join('')}</ul><button type="button" class="${price.className === 'featured' ? 'dark-button' : 'ghost-button'}" data-action="pricing-soon">${price.button}</button></article>`).join('')}
            </div>
          </section>
        </div>

        <section class="home-section" id="contact">
          <div class="section-heading">
            <span class="eyebrow">${t('Связаться с нами')}</span>
            <h2>${t('Мы на связи в текстовом формате — звонить не нужно')}</h2>
          </div>
          <div class="contact-grid">
            ${contacts.map(([ic, tone, href, title, text, value]) => {
              const inner = `<span class="contact-icon ${tone}">${icon(ic)}</span><h3>${title}</h3><p>${text}</p><span class="contact-value">${value}</span>`;
              return `<div class="contact-card">${href ? `<a href="${href}"${href.startsWith('http') ? ' target="_blank" rel="noreferrer"' : ''}>${inner}</a>` : `<div>${inner}</div>`}</div>`;
            }).join('')}
          </div>
        </section>

        <section class="cta-section">
          <h2>${th('cta.title')}</h2>
          <p>${t('Положите телефон или ноутбук между собеседниками — и читайте разговор.')}</p>
        </section>
      </main>
      <footer class="site-footer">
        <a class="brand" href="#home">${brandMarkup()}</a>
        <div class="footer-copy">© 2026 Voxly · <a href="mailto:kosseboris889@gmail.com">kosseboris889@gmail.com</a></div>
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

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
  settings: loadSettings(),
  renaming: false,   // пока вписывают имя, ленту не перерисовываем
  pending: false,
  replyTo: null,     // на какую реплику собеседника отвечаем: {key, speaker, name, text}
  draft: '',         // недописанное сообщение (не теряется при смене языка сайта)
  forceStick: false, // после отправки — прокрутить ленту вниз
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

const $ = (sel) => document.querySelector(sel);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const colorClass = (id) => `c${(((id ?? 0) % 6) + 6) % 6}`;
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many;
};

// «Собеседник N» — по порядку появления в разговоре, а не по внутреннему номеру
function ordinal(id) {
  const order = cap.speakerOrder();
  return order.get(id) ?? order.size + 1;
}

/* ---------- Волна на панели записи ---------- */
// Три мягкие волны: чем громче говорят, тем выше и живее они двигаются.
// Когда микрофон выключен — ровная спокойная линия.
let waveFrame = 0;
let waveLevel = 0;
let wavePhase = 0;
const WAVES = [
  { color: 'rgba(210, 105, 79, 0.9)', speed: 0.055, freq: 1.6, amp: 1, width: 2.5 },
  { color: 'rgba(217, 138, 58, 0.6)', speed: 0.04, freq: 2.3, amp: 0.7, width: 2 },
  { color: 'rgba(125, 145, 70, 0.45)', speed: 0.07, freq: 3.1, amp: 0.45, width: 1.6 },
];

function startWave() {
  if (!waveFrame) waveFrame = requestAnimationFrame(drawWave);
}

function drawWave() {
  waveFrame = 0;
  const canvas = $('#wave');
  if (!canvas || state.route !== 'app') return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const running = cap.state.running;
  const target = running ? cap.liveLevel() : 0;
  waveLevel += (target - waveLevel) * (target > waveLevel ? 0.35 : 0.08); // быстро вверх, плавно вниз
  wavePhase += running ? 1 + waveLevel * 3 : 0.35;
  const mid = h / 2;
  const maxAmp = h * 0.46;
  const base = running ? 0.06 : 0.025;
  document.getElementById('toggleBtn')?.style.setProperty('--lvl', waveLevel.toFixed(3));
  for (const wv of WAVES) {
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const k = x / w;
      const env = Math.sin(Math.PI * k); // к краям волна затихает
      const y = mid + Math.sin(k * Math.PI * 2 * wv.freq + wavePhase * wv.speed) * maxAmp * (base + waveLevel * 0.94) * wv.amp * env;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = wv.color;
    ctx.lineWidth = wv.width;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // когда микрофон выключен и волна успокоилась — рисуем реже, ~20 кадров в секунду
  if (running || waveLevel > 0.002) waveFrame = requestAnimationFrame(drawWave);
  else waveFrame = setTimeout(() => { waveFrame = 0; startWave(); }, 50);
}

function label(id) {
  const sp = cap.getSpeaker(id);
  return sp.name === cap.defaultName(id) ? `${t('Собеседник')} ${ordinal(id)}` : sp.name;
}

function avatarText(id) {
  const sp = cap.getSpeaker(id);
  if (sp.name === cap.defaultName(id)) return String(ordinal(id));
  return (sp.name.trim()[0] || '?').toUpperCase();
}

// Кто пишет сообщения в чате. Пока заглушка — имя «Адам»; потом тут будет
// имя из профиля/настроек.
const myName = () => t('Адам');
const myInitial = () => (myName().trim()[0] || '?').toUpperCase();

function routeFromHash() {
  const hash = window.location.hash.replace('#', '') || 'home';
  if (['app', 'chat', 'settings'].includes(hash)) return hash === 'chat' ? 'app' : hash;
  return 'home';
}

function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

// Один форматтер на всё время: toLocaleTimeString создаёт его заново при каждом вызове
let clockFormat = null, clockLang = '';
const formatClock = (ts) => {
  if (!ts) return '';
  if (clockLang !== getLang()) { clockLang = getLang(); clockFormat = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' }); }
  return clockFormat.format(ts);
};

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

function renderApp() {
  return `
    <div class="app-page page-enter">
      <header class="app-topbar">
        <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}" title="${t('На главную')}">${brandMarkup()}</a>
        <span class="app-topbar-spacer"></span>
        ${langSwitch()}
        <a class="settings-button" href="#settings" aria-label="${t('Открыть настройки')}">${icon('gear')}<span>${t('Настройки')}</span></a>
      </header>
      <main class="app-layout">
        <aside class="app-sidebar">
          <section class="listen-card" id="listenCard">
            <div class="listen-head">
              <button class="listen-orb" type="button" data-action="toggle-listening" id="toggleBtn"><span class="orb-icon"></span></button>
              <div class="listen-copy"><strong id="listenTitle"></strong><small id="listenHint"></small></div>
              <span class="timer" id="timer">00:00</span>
            </div>
            <div class="wave-box" aria-hidden="true"><canvas id="wave"></canvas></div>
            <p id="statusText" role="status" aria-live="polite"></p>
            <p class="quiet-note" id="quietNote" hidden>${t('Почти не слышно — проверьте микрофон в настройках.')}</p>
            <label class="lang-field"><span>${t('Язык разговора')}</span>
              <select id="langSelect">${languages().map(([v, label]) => `<option value="${v}" ${state.settings.language === v ? 'selected' : ''}>${label}</option>`).join('')}</select>
            </label>
          </section>
          <div class="participants-title"><h2>${t('Участники')}</h2><span id="participantsCount"></span></div>
          <div class="participant-list" id="participantList"></div>
          <aside class="tip-card"><h3>${t('совет')}</h3><p>${t('Нажмите «Подписать» или на имя над репликой и впишите, например, «Врач» или «Мама» — Voxly запомнит голос и узнает его в следующий раз. В первые 10–20 секунд программа знакомится с голосами.')}</p></aside>
        </aside>

        <section class="transcript-panel" aria-label="${t('Живые субтитры')}">
          <header class="transcript-header">
            <h1 class="transcript-title">${th('title.see')}</h1>
            <div class="transcript-meta"><span id="metaCount"></span><span class="privacy-badge">${icon('lock')}${t('Голоса узнаются на этом устройстве')}</span></div>
          </header>
          <div class="transcript-scroll" id="transcriptScroll">
            <div class="date-pill" id="datePill" hidden></div>
            <p class="empty-state" id="emptyState">${t('Здесь появится текст разговора. Каждый собеседник получит свой цвет. Нажмите на имя над репликой, чтобы подписать человека, — программа запомнит его голос.')}</p>
            <div id="turns" aria-live="polite"></div>
          </div>
          <form class="composer" id="composer" autocomplete="off">
            <div class="reply-preview" id="replyPreview" hidden>
              <div class="reply-body"><strong id="replyName"></strong><span id="replyText"></span></div>
              <button type="button" class="row-icon" id="replyCancel" aria-label="${t('Отменить ответ')}" title="${t('Отменить ответ')}">${icon('close')}</button>
            </div>
            <div class="composer-row">
              <span class="message-avatar own-avatar" aria-hidden="true">${escapeHtml(myInitial())}</span>
              <textarea id="composerInput" rows="1" maxlength="2000" enterkeyhint="send" placeholder="${t('Напишите собеседнику…')}" aria-label="${t('Сообщение собеседнику')}"></textarea>
              <button type="submit" class="composer-send" id="composerSend" aria-label="${t('Отправить')}" title="${t('Отправить')}">${icon('send')}</button>
            </div>
          </form>
          <footer class="transcript-footer">
            <span id="footerStatus"></span>
            <div class="footer-tools">
              <button class="icon-button text-size" type="button" data-action="text-smaller" aria-label="${t('Уменьшить текст')}">A−</button>
              <button class="icon-button text-size" type="button" data-action="text-bigger" aria-label="${t('Увеличить текст')}">A+</button>
              <button class="icon-button" type="button" data-action="copy-transcript" aria-label="${t('Скопировать весь текст разговора')}" title="${t('Скопировать текст')}">${icon('copy')}</button>
            </div>
          </footer>
        </section>
      </main>
    </div>
  `;
}

function updateListenCard() {
  if (!$('#listenCard')) return;
  const s = cap.state;
  const busy = s.running || s.starting || s.finishing;
  $('#listenTitle').textContent = s.running ? t('Слушаю') : s.starting ? t('Запускаю…') : s.finishing ? t('Дописываю…') : t('Готов слушать');
  const touch = matchMedia('(hover: none)').matches; // на телефоне пробела нет
  $('#listenHint').textContent = s.finishing ? t('распознавание дописывает последние слова') : busy ? (touch ? t('нажмите ■, чтобы остановить') : t('кнопка ■ или пробел — стоп')) : (touch ? t('нажмите ▶, чтобы начать') : t('кнопка ▶ или пробел — начать'));
  $('#listenCard').classList.toggle('is-busy', busy);
  const orb = $('#toggleBtn');
  orb.classList.toggle('idle', !busy);
  orb.setAttribute('aria-label', busy ? t('Остановить') : t('Начать слушать'));
  orb.title = busy ? t('Остановить') : t('Начать слушать');
  const status = $('#statusText');
  status.textContent = s.status || t('Положите ноутбук или телефон между собеседниками и нажмите кнопку ▶.');
  status.classList.toggle('error', !!s.error);
  $('#quietNote').hidden = !(s.running && s.quiet);
  startWave();
  $('#langSelect').disabled = busy;
  $('#footerStatus').innerHTML = s.running ? `<i class="live-dot"></i>${t('Слушаю в реальном времени')}` : `<i class="live-dot off"></i>${t('Не слушаю')}`;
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
const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
const setClass = (el, v) => { if (el.className !== v) el.className = v; };
const setHidden = (el, v) => { if (el.hidden !== v) el.hidden = v; };
const setAttr = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };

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

function renderParticipants() {
  const listEl = $('#participantList');
  if (!listEl) return;
  if (state.renaming) { state.pending = true; return; }
  const ids = speakerIds();
  const live = cap.state.live;
  $('#participantsCount').textContent = ids.length ? `${ids.length} ${tp(ids.length, ['голос', 'голоса', 'голосов'])}` : '';
  const html = ids.length ? ids.map((id) => {
    const sp = cap.getSpeaker(id);
    const active = live.text && cap.personOf(live.speaker) === id;
    const meta = describeVoiceCached(id, speakerStats(id)) + (sp.known ? t(' · узнан') : '');
    const name = escapeHtml(label(id));
    const rename = sp.known
      ? `<button class="row-icon participant-check" type="button" data-rename="${id}" title="${t('Голос знаком. Нажмите, чтобы переименовать')}" aria-label="${t('Переименовать:')} ${name}">${icon('check')}</button>`
      : `<button class="subscribe-button" type="button" data-rename="${id}">${t('Подписать')}</button>`;
    const remove = `<button class="row-icon danger" type="button" data-remove="${id}" title="${t('Удалить из разговора')}" aria-label="${t('Удалить из разговора:')} ${name}">${icon('trash')}</button>`;
    return `<div class="participant ${colorClass(id)} ${active ? 'active' : ''}" data-sp="${id}"><span class="participant-avatar">${escapeHtml(avatarText(id))}</span><span class="participant-info"><strong>${name}</strong><small>${escapeHtml(meta)}</small></span><span class="participant-actions">${rename}${remove}</span></div>`;
  }).join('') : `<p class="participants-empty">${t('Собеседники появятся здесь, как только кто-нибудь заговорит.')}</p>`;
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

function mountApp() {
  $('#langSelect').addEventListener('change', (e) => updateSetting('language', e.target.value));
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
  ];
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
    <div class="settings-note">${icon('info')}<span>${t('Шумоподавление и автоусиление браузера выключены специально: они «съедают» тихую и дальнюю речь и портят отпечаток голоса. Тихие голоса Voxly усиливает сам (до ×30). Внешний USB-микрофон или петличка заметно лучше встроенного.')}</span></div>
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
    <div class="settings-note">${icon('info')}<span>${t('Устройство не знает расстояния, но чем дальше человек, тем тише его голос доходит до микрофона. Более тихая речь скрывается из чата — не удаляется: выберите «Вся комната», и она снова появится. Лучше всего радиус работает с выносным или направленным микрофоном, который стоит ближе к нужным людям.')}</span></div>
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
    <div class="select-control"><label for="languageSelect">${t('Язык')}</label><select id="languageSelect">${languages().map(([v, label]) => `<option value="${v}" ${state.settings.language === v ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
    <p class="settings-inline-hint" id="langHint"></p>
    <div class="settings-note">${icon('sparkle')}<span>${t('Текст распознаёт Gemini: он сам определяет язык и понимает смешанную речь. «Только русский» или «Только English» немного точнее, если разговор идёт на одном языке. Редкие имена и термины впишите в файл keyterms.txt — по одному в строке.')}</span></div>
  </section>`;
}

function renderVoiceSettings() {
  return `<section class="settings-card">
    <div class="card-heading"><span class="card-heading-icon voice">${icon('users')}</span><div><h2>${t('Голоса')}</h2><p>${t('Подписи участников и знакомые голоса')}</p></div></div>
    <h3 class="settings-subtitle">${t('В этом разговоре')}</h3>
    <div class="voice-grid" id="sessionVoices"></div>
    <h3 class="settings-subtitle">${t('Знакомые голоса')} <small>${t('хранятся в voices.json на устройстве с Voxly')}</small></h3>
    <div class="voice-grid" id="knownVoices"><p class="settings-inline-hint">${t('Загружаю…')}</p></div>
    <div class="settings-note">${icon('info')}<span>${t('Чтобы Voxly запомнил голос, подпишите человека во время разговора. Корзина убирает собеседника только из этого разговора (например, если шум приняли за человека), а «Забыть» стирает знакомый голос насовсем. Если один человек определился несколькими голосами, подпишите их одним именем.')}</span></div>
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
function savedCode() {
  try { return localStorage.getItem('voxlyCode') || ''; } catch { return ''; }
}

function inviteLink(code) {
  return `${new URL('.', location.href).href}?code=${encodeURIComponent(code)}#app`;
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
    <div class="settings-note">${icon('info')}<span>${t('Распечатайте QR-код или отправьте ссылку в чат мероприятия. Гость открывает её — и сразу может запускать разговор, код запомнится в его браузере. Чтобы после мероприятия закрыть доступ, заведите для него отдельный код: в ACCESS_CODE на Railway можно указать несколько кодов через запятую, а потом удалить лишний.')}</span></div>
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

function renderSettingsContent() {
  if (state.activeSettings === 'microphone') return renderMicrophoneSettings() + renderRadiusSettings();
  if (state.activeSettings === 'recognition') return renderRecognitionSettings();
  if (state.activeSettings === 'voices') return renderVoiceSettings();
  if (state.activeSettings === 'data') return renderDataSettings();
  if (state.activeSettings === 'events') return renderEventSettings();
  return renderTextSettings();
}

function renderSettings() {
  return `<div class="settings-page page-enter">
    <header class="settings-topbar">
      <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}">${brandMarkup()}</a>
      <a class="app-back" href="#app">${icon('arrowLeft')}${t('К разговору')}</a>
      <span class="app-topbar-spacer"></span>
      ${langSwitch()}
      <span class="save-status">${icon('check')}<span>${t('Изменения сохраняются сразу')}</span></span>
    </header>
    <div class="settings-heading"><h1>${t('Настройки')}</h1></div>
    <div class="settings-layout">
      ${renderSettingsNav()}
      <main class="settings-content">${renderSettingsContent()}</main>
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
  }).join('') : `<p class="settings-inline-hint">${t('Пока никто не говорил. Начните разговор на странице «Чат».')}</p>`;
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
      const res = await fetch(`api/voices?name=${encodeURIComponent(name)}&code=${encodeURIComponent(code)}`, { method: 'DELETE' });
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
  try { code = localStorage.getItem('voxlyCode') || ''; } catch {}
  try {
    const res = await fetch(`api/voices?code=${encodeURIComponent(code)}`);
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
  const titles = { home: t('Voxly — речь, которую видно'), app: t('Разговор · Voxly'), settings: t('Настройки · Voxly') };
  document.title = titles[state.route] || titles.home;
}

function render({ keepScroll = false } = {}) {
  const prevRoute = state.route;
  state.route = routeFromHash();
  if (state.route !== 'settings' || state.activeSettings !== 'microphone') stopMicTest();
  state.renaming = false;
  if (state.route === 'app') app.innerHTML = renderApp();
  else if (state.route === 'settings') app.innerHTML = renderSettings();
  else app.innerHTML = renderHome();
  document.body.dataset.route = state.route;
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
  if (state.route === 'home') { brandWords(document.querySelector('.landing')); mountHero(); mountScrollFx(); }
  if (state.route === 'settings') {
    renderSettingsLiveBits();
    if (state.activeSettings === 'microphone') { fillMicrophones(); drawSignal(cap.state.running ? cap.state.level : 0); }
    if (state.activeSettings === 'voices') loadKnownVoices();
    if (state.activeSettings === 'events') mountEventSettings();
  }
}

// «Voxly» в заголовках и тексте главной — рукописным шрифтом логотипа
function brandWords(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.includes('Voxly') && n.parentElement.closest('h1, h2, h3, p, .footer-copy')
      && !n.parentElement.closest('.brand, .vx, .hero-lines, a, button') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const frag = document.createDocumentFragment();
    node.nodeValue.split(/(Voxly)/).forEach((part) => {
      if (part === 'Voxly') { const s = document.createElement('span'); s.className = 'vx'; s.textContent = part; frag.append(s); }
      else if (part) frag.append(part);
    });
    node.replaceWith(frag);
  }
}

// Окно «Тарифы в разработке»: закрывается крестиком, «Понятно», фоном и Esc
function showSoonModal() {
  document.querySelector('.modal-backdrop')?.remove();
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="soonTitle" aria-describedby="soonText">
    <button type="button" class="modal-close" data-close aria-label="${t('Закрыть')}">${icon('close')}</button>
    <span class="modal-icon">${icon('sparkle')}</span>
    <h2 id="soonTitle">${t('Тарифы в разработке')}</h2>
    <p id="soonText">${t('Платные планы и оплата скоро появятся. Пока Voxly можно пользоваться бесплатно.')}</p>
    <div class="modal-actions">
      <button type="button" class="dark-button" data-close>${t('Понятно')}</button>
      <a class="ghost-button" href="#app" data-close>${t('Открыть чат')}</a>
    </div>
  </div>`;
  const opener = document.activeElement;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    back.classList.remove('visible');
    setTimeout(() => back.remove(), 220);
    opener?.focus?.({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(back);
  requestAnimationFrame(() => back.classList.add('visible'));
  back.querySelector('.dark-button').focus({ preventScroll: true });
}

function showToast(message, action = null) {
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
      if (action === 'pricing-soon') { showSoonModal(); return; }
      if (action === 'copy-invite') {
        const code = $('#eventCode')?.value.trim();
        if (!code) return;
        navigator.clipboard.writeText(inviteLink(code)).then(() => showToast(t('Ссылка скопирована'))).catch(() => showToast(t('Не удалось скопировать — браузер запретил доступ к буферу')));
        return;
      }
      if (action === 'download-qr') { downloadQr(); return; }
      if (action === 'radius-calibrate') { calibrateRadius(); return; }
      if (action === 'toggle-menu') {
        const nav = document.querySelector('#siteNav');
        const open = nav.classList.toggle('menu-open');
        element.setAttribute('aria-expanded', String(open));
        element.innerHTML = icon(open ? 'close' : 'menu');
        return;
      }
      if (action === 'toggle-listening') return toggleListening();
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
window.addEventListener('pagehide', () => { if (cap.state.running) cap.stop(); });

// Ссылка-приглашение с мероприятия: ?code=… запоминаем и сразу убираем из адреса
try {
  const params = new URLSearchParams(location.search);
  const invited = (params.get('code') || '').trim();
  if (invited) {
    try { localStorage.setItem('voxlyCode', invited); } catch {}
    params.delete('code');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + (location.hash || '#app'));
  }
} catch {}

render();
