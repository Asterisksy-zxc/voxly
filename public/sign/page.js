// Voxly — sign/page.js
// Экран «Жесты» (#sign) и вкладка «Жесты» в настройках.
// Движок — engine.js (камера, распознавание, фраза), голос — voice.js;
// здесь только внешний вид. app.js вызывает:
//   renderSignPage() → HTML, mountSignPage({toggleListening}) — после вставки,
//   leaveSignPage() — уходим со страницы (камера выключается);
//   renderSignSettings() / mountSignSettings() — вкладка в настройках.

import { t } from '../i18n.js';
import * as cap from '../captions.js';
import * as engine from './engine.js';
import * as voice from './voice.js';
import {
  icon, brandMarkup, langSwitch, themeToggle, modeTabs, $, escapeHtml, setText, setClass, colorClass, label, liveSpeaker,
  myName, formatClock, showToast, runEqualizer, dbLevel,
} from '../ui.js';

const CATS = [['all', 'Все'], ['общение', 'Общение'], ['люди', 'Люди'], ['вопросы', 'Вопросы'], ['нужды', 'Нужды и помощь'], ['время', 'Время'], ['места', 'Места и дела']];
const view = { cat: 'all', query: '', preview: null, vocab: null, shown: new Set(), ctx: {} };
const pct = (p) => `${Math.round((p || 0) * 100)}%`;
const mounted = () => !!document.getElementById('signPage');
const vocabSize = () => (engine.settings.mode === 'all' ? 1598 : view.vocab?.words.length || 79);

/* =====================================================================
   Разметка
   ===================================================================== */
export function renderSignPage() {
  return `
    <div class="app-page sign-page page-enter" id="signPage">
      <header class="app-topbar">
        <a class="brand" href="#home" aria-label="${t('Voxly, на главную')}" title="${t('На главную')}">${brandMarkup()}</a>
        ${modeTabs('sign')}
        <div class="session-strip" aria-label="${t('Состояние')}">
          <span class="strip-item strip-status" id="signStrip"></span>
          <span class="strip-item strip-mono" id="signModeTag"></span>
          <span class="strip-item strip-mono" id="signMs"></span>
        </div>
        <span class="app-topbar-spacer"></span>
        ${themeToggle()}
        ${langSwitch()}
        <a class="settings-button" href="#settings" aria-label="${t('Открыть настройки')}">${icon('gear')}<span>${t('Настройки')}</span></a>
      </header>
      <main class="app-layout">
        <section class="app-stage sign-stage" aria-label="${t('Жесты')}">
          <div class="sign-scroll">
            <div class="sign-column">
              <section class="viewer">
                <div class="cam-card" id="camCard">
                  <video id="camVideo" playsinline muted></video>
                  <div class="cam-empty" id="camEmpty">
                    <span class="kicker">${t('Жесты → голос')} · ${t('РЖЯ')}</span>
                    <h1>${t('Покажите жест — Voxly скажет его вслух')}</h1>
                    <button class="dark-button" type="button" data-sign-action="camera">${icon('camera')}${t('Включить камеру')}</button>
                    <div class="cam-frame" aria-hidden="true">
                      <i></i><i></i><i></i><i></i>
                      <svg viewBox="0 0 200 200" fill="none"><circle cx="100" cy="64" r="30"/><path d="M30 200c0-52 30-86 70-86s70 34 70 86"/></svg>
                    </div>
                    <span class="cam-spec">224×224 · 30 ${t('к/с')}</span>
                  </div>
                  <div class="cam-hud" id="camHud" hidden>
                    <span class="hud-chip" id="camState"></span>
                    <button class="hud-stop" type="button" data-sign-action="camera" aria-label="${t('Выключить камеру')}" title="${t('Выключить камеру')}">${icon('stop')}</button>
                  </div>
                  <div class="guess-panel" id="guessPanel" hidden aria-hidden="true"></div>
                  <div class="rec-overlay" id="recOverlay" hidden role="status" aria-live="assertive"></div>
                </div>
                <div class="phrase-bar" aria-label="${t('Фраза')}">
                  <span class="kicker phrase-label">${t('Фраза')}</span>
                  <div class="phrase-words" id="phraseWords" aria-live="polite"></div>
                  <div class="phrase-actions">
                    <button class="icon-button" type="button" data-sign-action="back" id="backBtn" aria-label="${t('Стереть слово')}" title="${t('Стереть слово')}">${icon('backspace')}</button>
                    <button class="icon-button" type="button" data-sign-action="clear" id="clearBtn" aria-label="${t('Очистить')}" title="${t('Очистить')}">${icon('trash')}</button>
                    <button class="dark-button" type="button" data-sign-action="say" id="sayBtn">${icon('volume')}<span>${t('Озвучить')}</span></button>
                  </div>
                  <div class="phrase-alts" id="phraseAlts"></div>
                </div>
              </section>

              <section class="talk-console" aria-label="${t('Разговор')}">
                <div class="tc-bar">
                  <span class="eq-live" id="tcLive"></span>
                  <span class="eq-who" id="tcWho"></span>
                  <button class="tc-listen" type="button" data-sign-action="listen" id="replyListen"></button>
                </div>
                <div class="eq-bars" id="signEq" aria-hidden="true"></div>
                <div class="tc-lines" id="tcLines" aria-live="polite"></div>
                <div class="tc-status">
                  <span>easy_sign <b id="tcVocab"></b></span>
                  <span>${t('окно')} <b>32 ${t('кадра')}</b></span>
                  <span>${t('модель')} <b id="tcMs">—</b></span>
                  <span>${t('голос')} <b id="tcVoice"></b></span>
                </div>
              </section>
            </div>
          </div>
        </section>

        <aside class="app-panel sign-panel" aria-label="${t('Управление')}">
          <section class="control-card" id="signCard">
            <div class="panel-head"><span class="kicker">${t('Камера')}</span></div>
            <button class="listen-button idle" type="button" data-sign-action="camera" id="camBtn"><span class="orb-icon"></span><span id="camTitle"></span></button>
            <p id="signStatus" role="status" aria-live="polite"></p>
          </section>

          <section class="dict-card" aria-label="${t('Словарь жестов')}">
            <div class="panel-head"><span class="kicker">${t('Словарь')}</span><span class="panel-count" id="dictCount"></span></div>
            <input class="dict-search" id="dictSearch" type="search" placeholder="${t('Найти жест')}" aria-label="${t('Найти жест')}" value="${escapeHtml(view.query)}">
            <div class="dict-cats" role="tablist">${CATS.map(([v, l]) => `<button type="button" role="tab" data-sign-action="cat" data-cat="${v}" class="${view.cat === v ? 'active' : ''}" aria-selected="${view.cat === v}">${t(l)}</button>`).join('')}</div>
            <div class="dict-preview" id="dictPreview" hidden></div>
            <div class="dict-words" id="dictWords"></div>
          </section>

          <section class="mine-card" aria-label="${t('Свои жесты')}">
            <div class="panel-head"><span class="kicker">${t('Свои жесты')}</span><span class="panel-count" id="mineCount"></span></div>
            <form class="teach-row" id="teachForm" autocomplete="off">
              <input id="teachWord" maxlength="60" placeholder="${t('Слово, например «кофе»')}" aria-label="${t('Слово для своего жеста')}">
              <button class="ghost-button" type="submit" id="teachBtn">${icon('record')}<span>${t('Записать')}</span></button>
            </form>
            <ul class="mine-list" id="mineList"></ul>
          </section>

          <p class="sign-credit">${t('Модель жестов — easy_sign (ai-forever, CC BY-SA 4.0). Образцы — набор Slovo (SberDevices).')}</p>
        </aside>
      </main>
    </div>
  `;
}

/* =====================================================================
   Страница на экране
   ===================================================================== */
export function mountSignPage(ctx = {}) {
  view.ctx = ctx;
  const root = $('#signPage');
  root.addEventListener('click', onClick);
  $('#dictSearch').addEventListener('input', (e) => { view.query = e.target.value; renderDict(); });
  $('#teachForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const word = $('#teachWord').value.trim();
    if (!word) return $('#teachWord').focus();
    if (!engine.state.running) return showToast(t('Сначала включите камеру'));
    engine.recordSign(word);
    $('#teachWord').value = '';
  });
  // камера уже работает (перерисовали страницу при смене языка) — то же видео
  if (engine.isRunning()) engine.attach($('#camVideo'));
  engine.loadVocab().then((v) => { view.vocab = v; if (mounted()) { renderDict(); updateCamera(); updateConsoleStatus(); } });
  // эквалайзер: белые столбики — голос Voxly, цветные — собеседник
  runEqualizer($('#signEq'), () => {
    if (voice.state.speaking) return { level: voice.level(), cls: 'me' };
    if (!cap.state.running) return { level: 0, cls: 'off' };
    const who = liveSpeaker();
    return { level: dbLevel(cap.liveDb()), cls: who === null ? 'q' : colorClass(who) };
  }, { bars: 56, onTick: updateConsoleHead });
  renderPhrase();
  renderMine();
  renderRecording();
  renderTalk();
  updateCamera();
  updateListenButton();
  updateConsoleStatus();
}

// Ушли со страницы — камера и голос выключаются, видео «в фоне» не идёт
export function leaveSignPage() {
  if (engine.isRunning()) engine.stop();
  voice.stop();
}

function onClick(e) {
  const el = e.target.closest('[data-sign-action]');
  if (!el) return;
  const action = el.dataset.signAction;
  if (action === 'camera') return engine.isRunning() ? engine.stop() : engine.start($('#camVideo'));
  if (action === 'say') return engine.sayPhrase();
  if (action === 'back') return engine.backspace();
  if (action === 'clear') return engine.clearWords();
  if (action === 'listen') return view.ctx.toggleListening?.();
  if (action === 'remove-word') return engine.removeWord(el.dataset.key);
  if (action === 'alt') return engine.replaceWord(el.dataset.key, el.dataset.word);
  if (action === 'again') { const h = engine.state.history.find((x) => x.key === el.dataset.key); if (h) engine.say(h.text); return; }
  if (action === 'cat') { view.cat = el.dataset.cat; renderDict(); return; }
  if (action === 'word') { view.preview = view.preview === el.dataset.label ? null : el.dataset.label; renderDict(); return; }
  if (action === 'add-word') return engine.addWord(el.dataset.word);
  if (action === 'teach') return engine.recordSign(el.dataset.word);
  if (action === 'forget') { engine.removeCustom(el.dataset.word); showToast(t('Жест забыт')); return; }
  if (action === 'rec-cancel') return engine.cancelRecording();
}

/* ---------- Камера и что видит модель ---------- */
function updateCamera() {
  if (!mounted()) return;
  const s = engine.state;
  const busy = engine.isRunning();
  setText($('#camTitle'), s.starting ? t('Включаю…') : busy ? t('Выключить камеру') : t('Включить камеру'));
  const btn = $('#camBtn');
  btn.classList.toggle('idle', !busy);
  btn.setAttribute('aria-label', busy ? t('Выключить камеру') : t('Включить камеру'));
  const status = $('#signStatus');
  setText(status, s.status || '');
  status.classList.toggle('error', !!s.error);
  $('#camEmpty').hidden = busy;
  $('#camHud').hidden = !busy;
  $('#camCard').classList.toggle('on', busy);
  const strip = $('#signStrip');
  setClass(strip, `strip-item strip-status ${s.running ? 'on' : s.error ? 'error' : ''}`);
  strip.innerHTML = s.running ? `<i class="live-dot"></i>${t('Смотрю на жесты')}` : s.starting ? `<i class="live-dot off"></i>${t('Включаю камеру…')}` : `<i class="live-dot off"></i>${t('Камера выключена')}`;
  setText($('#signModeTag'), `${t('РЖЯ')} · ${vocabSize()}`);
  $('#camState').innerHTML = s.running ? `<i class="live-dot"></i>${t('Смотрю')}` : `<i class="live-dot off"></i>${t('Подключаюсь')}`;
  $('#teachBtn').disabled = !s.running || !!s.recording;
  updateGuess();
}

// Три лучших слова поверх видео — что модель видит прямо сейчас
function updateGuess() {
  const panel = $('#guessPanel');
  if (!panel) return;
  const g = engine.state.guess;
  const show = engine.state.running && g && !engine.state.recording;
  panel.hidden = !show;
  if (show) {
    const idle = g.idle >= (g.top[0]?.p || 0);
    panel.innerHTML = `<div class="guess-head"><span>${idle ? t('жду жест') : t('вижу')}</span><code>${g.ms} ${t('мс')}</code></div>` +
      g.top.map((x, i) => `<div class="guess-row ${i === 0 && !idle ? 'lead' : ''}"><span class="guess-word">${escapeHtml(x.word)}${x.custom ? ` <em>${t('свой')}</em>` : ''}</span><span class="guess-bar"><i style="width:${Math.round(x.p * 100)}%"></i></span><code>${pct(x.p)}</code></div>`).join('');
  }
  setText($('#signMs'), engine.state.running && g ? `${g.ms} ${t('мс')}` : '');
}

/* ---------- Фраза ---------- */
function renderPhrase() {
  const box = $('#phraseWords');
  if (!box) return;
  const s = engine.state;
  // плавно появляется только новое слово, а не вся фраза заново
  // пока слов нет — три пустых места под слова
  if (!s.words.length && !s.assembling) box.innerHTML = '<span class="phrase-slot" aria-hidden="true"></span>'.repeat(3);
  else box.innerHTML = s.words.map((w) => `<span class="word-chip ${w.custom ? 'custom' : ''} ${view.shown.has(w.key) ? '' : 'new'}"><span>${escapeHtml(w.word)}</span>${w.p != null ? `<code>${pct(w.p)}</code>` : ''}<button type="button" data-sign-action="remove-word" data-key="${w.key}" aria-label="${t('Убрать слово')} ${escapeHtml(w.word)}" title="${t('Убрать')}">${icon('close')}</button></span>`).join('') +
    (s.assembling ? `<span class="phrase-empty">${t('Собираю фразу…')}</span>` : '');
  view.shown = new Set(s.words.map((w) => w.key));
  const last = s.words[s.words.length - 1];
  $('#phraseAlts').innerHTML = last && last.alts?.length
    ? `<span>${t('или:')}</span>${last.alts.map((a) => `<button type="button" data-sign-action="alt" data-key="${last.key}" data-word="${escapeHtml(a)}">${escapeHtml(a)}</button>`).join('')}`
    : '';
  const empty = !s.words.length;
  $('#sayBtn').disabled = empty || s.assembling;
  $('#backBtn').disabled = empty;
  $('#clearBtn').disabled = empty;
}

/* ---------- Словарь ---------- */
function renderDict() {
  const box = $('#dictWords');
  if (!box || !view.vocab) return;
  document.querySelectorAll('[data-sign-action="cat"]').forEach((b) => { const on = b.dataset.cat === view.cat; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
  const q = view.query.trim().toLowerCase();
  const words = view.vocab.words.filter((w) => (view.cat === 'all' || w.cat === view.cat) && (!q || w.word.toLowerCase().includes(q) || w.label.includes(q)));
  setText($('#dictCount'), String(view.vocab.words.length));
  box.innerHTML = words.length
    ? words.map((w) => `<button type="button" class="dict-word ${view.preview === w.label ? 'active' : ''}" data-sign-action="word" data-label="${escapeHtml(w.label)}">${escapeHtml(w.word)}${w.sample ? '<i aria-hidden="true"></i>' : ''}</button>`).join('')
    : `<span class="dict-none">${t('Такого жеста нет в базовом словаре. Попробуйте режим «Все жесты» или запишите свой.')}</span>`;
  renderPreview();
}

function renderPreview() {
  const el = $('#dictPreview');
  const w = view.vocab?.words.find((x) => x.label === view.preview);
  el.hidden = !w;
  if (!w) return;
  el.innerHTML = `
    ${w.sample ? `<div class="sample-frame" role="img" aria-label="${t('Как показывают жест')} «${escapeHtml(w.word)}»"><div class="sample-sprite" style="background-image:url('${engine.sampleUrl(w.sample)}')"></div></div>` : `<div class="sample-frame none"><span>${t('Образца пока нет')}</span></div>`}
    <div class="sample-info">
      <strong>${escapeHtml(w.word)}</strong>
      <div class="sample-actions">
        <button type="button" class="ghost-button" data-sign-action="add-word" data-word="${escapeHtml(w.word)}">${icon('plus')}<span>${t('Во фразу')}</span></button>
        <button type="button" class="ghost-button" data-sign-action="teach" data-word="${escapeHtml(w.word)}" ${engine.state.running ? '' : 'disabled'}>${icon('record')}<span>${t('Свой вариант')}</span></button>
      </div>
    </div>`;
}

/* ---------- Свои жесты ---------- */
function renderMine() {
  const list = $('#mineList');
  if (!list) return;
  setText($('#mineCount'), String(engine.custom.length));
  list.innerHTML = engine.custom.map((c) => `<li><span>${escapeHtml(c.word)}</span><code>×${c.samples.length}</code><button class="row-icon" type="button" data-sign-action="forget" data-word="${escapeHtml(c.word)}" aria-label="${t('Забыть жест')} ${escapeHtml(c.word)}" title="${t('Забыть жест')}">${icon('trash')}</button></li>`).join('');
}

// Запись своего жеста: отсчёт 3-2-1 поверх видео
function renderRecording() {
  const el = $('#recOverlay');
  if (!el) return;
  const r = engine.state.recording;
  el.hidden = !r;
  $('#camCard').classList.toggle('recording', !!r);
  $('#teachBtn').disabled = !engine.state.running || !!r;
  if (!r) return;
  const dots = Array.from({ length: r.need }, (_, i) => `<i class="${i < r.done ? 'done' : ''}"></i>`).join('');
  const big = r.step === 'count' ? `<b class="rec-count">${r.count}</b>` : r.step === 'show' ? `<b class="rec-now">${t('Покажите жест')}</b>` : `<b class="rec-now">${t('Готово, ещё раз')}</b>`;
  el.innerHTML = `<span class="kicker">${t('Свой жест')} · ${r.done + 1}/${r.need}</span><strong>«${escapeHtml(r.word)}»</strong>${big}<div class="rec-dots">${dots}</div><button type="button" class="ghost-button" data-sign-action="rec-cancel">${t('Отмена')}</button>`;
}

/* ---------- Консоль разговора ---------- */
// Фразы, сказанные жестами (голос Voxly), и ответы собеседника — по времени,
// последние четыре. Голос самого Voxly микрофон тоже слышит — такие реплики
// собеседника не показываем.
const wordsOf = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
function isEcho(text, at) {
  const w = wordsOf(text);
  if (!w.length) return false;
  return engine.state.history.some((h) => {
    if (Math.abs((at || Date.now()) - h.at) > 60000) return false;
    const hw = new Set(wordsOf(h.text));
    return w.filter((x) => hw.has(x)).length / w.length >= 0.6;
  });
}

function renderTalk() {
  const box = $('#tcLines');
  if (!box) return;
  const mine = engine.state.history.map((h) => ({ at: h.at, me: true, key: h.key, text: h.text }));
  const theirs = cap.turns().map((x) => ({ at: x.at, speaker: x.speaker, text: x.items.map((i) => i.text).join(' ') })).filter((x) => !isEcho(x.text, x.at));
  const rows = [...mine, ...theirs].sort((a, b) => a.at - b.at).slice(-4).map((x) => {
    if (x.me) {
      const now = voice.state.speaking && voice.state.text === x.text;
      return `<div class="tc-line me"><div class="tc-meta"><span class="tc-name">${t('Вы')} · ${t('жесты')}</span><code>${formatClock(x.at)}</code><span class="tc-state ${now ? 'on' : ''}">${now ? t('звучит') : t('озвучено')}</span><button type="button" class="tc-again" data-sign-action="again" data-key="${x.key}" aria-label="${t('Произнести ещё раз')}" title="${t('Произнести ещё раз')}">${icon('volume')}</button></div><p>${escapeHtml(x.text)}</p></div>`;
    }
    return `<div class="tc-line ${colorClass(x.speaker)}"><div class="tc-meta"><span class="tc-name">${escapeHtml(label(x.speaker))}</span><code>${formatClock(x.at)}</code></div><p>${escapeHtml(x.text)}</p></div>`;
  });
  const live = cap.state.live;
  if (live?.text && cap.nearNow() && !isEcho(live.text)) {
    const who = liveSpeaker();
    rows.push(`<div class="tc-line live ${who === null ? 'q' : colorClass(who)}"><div class="tc-meta"><span class="tc-name">${escapeHtml(who === null ? t('Говорит…') : label(who))}</span><span class="tc-state">${t('черновик')}</span></div><p>${escapeHtml(live.text)}</p></div>`);
  }
  box.innerHTML = rows.join('');
}

function updateListenButton() {
  const btn = $('#replyListen');
  if (!btn) return;
  const s = cap.state;
  const busy = s.running || s.starting || s.finishing;
  btn.innerHTML = busy ? `<i class="live-dot"></i><span>${s.finishing ? t('Дописываю…') : t('Остановить')}</span>` : `${icon('mic')}<span>${t('Слушать ответ')}</span>`;
  btn.classList.toggle('on', busy);
}

// Шапка консоли: кто звучит прямо сейчас (обновляется вместе с эквалайзером)
function updateConsoleHead() {
  const live = $('#tcLive');
  if (!live) return;
  const speaking = voice.state.speaking;
  const listening = cap.state.running;
  setClass(live, `eq-live ${speaking ? 'me' : listening ? 'on' : ''}`);
  setText(live, speaking ? t('говорит Voxly') : listening ? t('в эфире') : t('тишина'));
  const who = speaking ? null : liveSpeaker();
  const tag = $('#tcWho');
  setClass(tag, `eq-who ${who === null ? '' : colorClass(who)}`);
  setText(tag, who === null ? '' : label(who));
}

function updateConsoleStatus() {
  if (!$('#tcVocab')) return;
  setText($('#tcVocab'), String(vocabSize()));
  const g = engine.state.guess;
  setText($('#tcMs'), engine.state.running && g ? `${g.ms} ${t('мс')}` : '—');
  setText($('#tcVoice'), voice.usesServer(engine.settings.voice) ? 'Gemini TTS' : t('системный'));
}

/* ---------- Подписки: движок, голос, субтитры ---------- */
let guessFrame = 0;
engine.subscribe((kind) => {
  if (!mounted()) return;
  if (kind === 'guess') {
    if (!guessFrame) guessFrame = requestAnimationFrame(() => { guessFrame = 0; updateGuess(); updateConsoleStatus(); });
    return;
  }
  if (kind === 'state') updateCamera();
  if (kind === 'words') renderPhrase();
  if (kind === 'history') renderTalk();
  if (kind === 'custom') renderMine();
  if (kind === 'record') { renderRecording(); updateGuess(); renderMine(); }
  if (kind === 'settings') { updateCamera(); updateConsoleStatus(); }
});
voice.subscribe(() => { if (mounted()) { renderTalk(); updateConsoleStatus(); } });

let talkFrame = 0;
cap.subscribe((kind) => {
  if (!mounted() || kind === 'level') return;
  if (kind === 'status' || kind === 'running') updateListenButton();
  if (!talkFrame) talkFrame = requestAnimationFrame(() => { talkFrame = 0; renderTalk(); });
});

// Фраза прозвучала — она же появляется в разговоре «Субтитров», от имени человека
engine.onPhraseSaid((item) => {
  if (engine.settings.toChat) cap.addNote(item.text, { author: `${myName()} · ${t('жесты')}` });
});

/* =====================================================================
   Вкладка «Жесты» в настройках
   ===================================================================== */
function toggleRow(key, title) {
  const on = Boolean(engine.settings[key]);
  return `<div class="setting-row"><div class="setting-label"><strong>${title}</strong></div><button class="toggle ${on ? 'on' : ''}" type="button" data-sign-setting="${key}" aria-pressed="${on}" aria-label="${escapeHtml(title)}"></button></div>`;
}

function voiceOptions() {
  const voices = voice.russianVoices();
  const cur = engine.settings.voice;
  const opts = [['auto', voices.length ? t('Авто — голос системы') : t('Авто — голос Gemini (в системе нет русского)')], ...voices.map((v) => [v.voiceURI, v.name]), ['gemini', t('Gemini — облако, ~2 с')]];
  return opts.map(([v, l]) => `<option value="${escapeHtml(v)}" ${v === cur ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
}

export function renderSignSettings() {
  const s = engine.settings;
  return `<section class="settings-card" id="signSettings">
    <div class="card-heading"><span class="card-heading-icon">${icon('hand')}</span><div><h2>${t('Жесты')}</h2><p>${t('Распознавание жестов и голос')}</p></div></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Какие жесты узнавать')}</strong></div><select class="row-select" id="signModeSelect" aria-label="${t('Какие жесты узнавать')}">
      <option value="basic" ${s.mode === 'basic' ? 'selected' : ''}>${t('Базовые — 79 жестов, точнее')}</option>
      <option value="all" ${s.mode === 'all' ? 'selected' : ''}>${t('Все — 1598 жестов')}</option>
    </select></div>
    <div class="setting-row"><div class="setting-label"><strong>${t('Голос')}</strong></div><select class="row-select" id="signVoice" aria-label="${t('Голос')}">${voiceOptions()}</select></div>
    ${toggleRow('autoSpeak', t('Озвучивать после паузы'))}
    ${toggleRow('smart', t('Собирать предложение'))}
    ${toggleRow('toChat', t('Добавлять в чат'))}
  </section>`;
}

export function mountSignSettings() {
  const card = $('#signSettings');
  if (!card) return;
  $('#signModeSelect').addEventListener('change', (e) => engine.setSetting('mode', e.target.value));
  $('#signVoice').addEventListener('change', (e) => engine.setSetting('voice', e.target.value));
  card.querySelectorAll('[data-sign-setting]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.signSetting;
    engine.setSetting(key, !engine.settings[key]);
    b.classList.toggle('on', engine.settings[key]);
    b.setAttribute('aria-pressed', String(engine.settings[key]));
  }));
  // голоса системы подгружаются не сразу
  const offVoices = voice.subscribe(() => {
    const sel = $('#signVoice');
    if (!sel) return offVoices();
    sel.innerHTML = voiceOptions();
  });
}
