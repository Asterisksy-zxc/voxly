// Voxly — server.js
// Живые субтитры: что говорят — расшифровывает Gemini, кто говорит —
// определяет этот компьютер по голосу. Две части работают раздельно:
//
//   браузер ──звук 16 кГц──▶ сервер ─┬─ gemini.js: весь звук как есть → текст
//                                   │   (фразы и пунктуацию решает сам Gemini)
//                                   └─ voice.js: кто говорит (на этом компьютере)
//   align.js сводит их по времени: каждое слово — тому, чей голос звучал.
//
// Установка: npm install; скопируйте .env.example в .env, впишите GEMINI_API_KEY
// Запуск:    npm start → http://localhost:3000
// Проверка на настоящем Gemini: npm run livetest
// Ключ API остаётся на сервере и никогда не попадает в браузер.

import 'dotenv/config';
import express from 'express';
import { readFileSync, writeFileSync, renameSync, createWriteStream, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { ensureModels, loadEngine, SpeakerBook, VoiceTracker, P } from './voice.js';
import { GeminiLive } from './gemini.js';
import { Aligner } from './align.js';
import { attachTunnel } from './tunnel.js';
import { log } from './log.js';
import { attachSign, ensureSignModel } from './sign/index.js';

// Папка проекта: файлы находятся, даже если сервер запущен из другой папки
const HERE = dirname(fileURLToPath(import.meta.url));
// DATA_DIR — где хранить voices.json и logs/ (на Railway — подключённый диск /data)
const DATA = process.env.DATA_DIR || HERE;

const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-transcribe-live';
// VERBATIM — дословно, с пунктуацией. Для разговора нескольких людей — только он.
// SMART — «чистовик» для диктовки одного человека: убирает «э-э» и повторы, но
// реплики других людей считает лишними — на проверке выбросил все вопросы
// второго собеседника из диалога (15 слов из 58).
const GEMINI_MODE = (process.env.GEMINI_MODE || 'VERBATIM').toUpperCase();

if (!GEMINI_KEY && !process.env.GEMINI_URL && !process.argv.includes('--models-only')) {
  console.error('Не найден GEMINI_API_KEY. Скопируйте .env.example в .env и впишите ключ с https://aistudio.google.com/apikey');
  process.exit(1);
}

// Редкие слова: имена, названия, термины. По одному в строке в keyterms.txt.
// Файл читается при каждом подключении — достаточно обновить страницу.
function loadKeyterms() {
  try {
    return readFileSync(join(HERE, 'keyterms.txt'), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*$/, '').trim())
      .filter(Boolean)
      .slice(0, 100);
  } catch {
    return [];
  }
}


const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);
const RATE = 16000;
// Через сколько секунд тишины фраза считается законченной и Gemini сразу
// присылает её готовый текст (наш детектор речи подсказывает ему конец фразы).
// 0 — не подсказывать: Gemini ждёт длинной паузы, готовый текст приходит
// через 2–20 с. Больше 0,5 — в живом разговоре фразы снова слипаются.
const PHRASE_PAUSE = String(process.env.PHRASE_PAUSE ?? '').trim() === '' ? 0.35 : Math.max(0, Number(process.env.PHRASE_PAUSE) || 0);
// Звук не приходит столько секунд — браузер «завис» или пропал: разговор
// закрывается, чтобы не держать соединение с Gemini (оно на счету у ключа)
const NO_AUDIO_SEC = 20;
// RECORD=1 — сохранять звук разговоров и ответы Gemini в logs/ (для разбора ошибок)
const RECORD = !!process.env.RECORD;
function startRecording() {
  const base = join(DATA, 'logs', 'rec-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
  try { mkdirSync(join(DATA, 'logs'), { recursive: true }); } catch {}
  const pcm = createWriteStream(base + '.pcm');
  const ev = createWriteStream(base + '.jsonl');
  log('сессия', 'запись разговора: ' + base + '.pcm');
  return { audio: (b) => pcm.write(b), event: (o) => ev.write(JSON.stringify(o) + '\n'), close: () => { pcm.end(); ev.end(); } };
}

// ---------- Сервер ----------
const app = express();
// Приложения (APK, EXE) открывают сайт со своего адреса и обращаются к этому
// серверу — разрешаем запросы к /api с любого адреса (CORS_ORIGIN — сузить).
// Защиту даёт код доступа в самом запросе, а не cookies, поэтому это безопасно.
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.static(join(HERE, 'public')));
// BASE_PATH — если сайт открыт не в корне домена (…/hosting/p/voxly/), а хостинг
// передаёт адрес вместе с этой частью, убираем её
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
function stripBase(req) {
  if (BASE_PATH && (req.url + '/').startsWith(BASE_PATH + '/')) req.url = req.url.slice(BASE_PATH.length) || '/';
}
const server = createServer((req, res) => { stripBase(req); app(req, res); });
// Два потока на одном порту: /captions — звук разговора, /sign — кадры камеры
// с жестами (весь раздел «Жесты» — в папке sign/). Звук приходит кусками
// по ~1 КБ, кадр JPEG 224×224 — ~10 КБ.
const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
let signWss = null; // появится ниже, когда известна проверка кода доступа
server.on('upgrade', (req, socket, head) => {
  stripBase(req);
  const path = new URL(req.url, 'http://localhost').pathname;
  const target = path === '/captions' ? wss : path === '/sign' ? signWss : null;
  if (!target) { socket.destroy(); return; }
  target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req));
});

const LANGS = { ru: ['ru-RU'], kk: ['kk-KZ'], en: ['en-US'], multi: [] }; // пусто = язык определяется сам

// Смена говорящего почти всегда приходится на конец предложения, а время слов
// известно лишь примерно (±0,2 с) — на стыке двух людей одно-два слова иногда
// доставались не тому: «кто плохо | Слышит. Да, именно…». Если стык лёг рядом
// с концом предложения, эти слова переносятся к своему предложению.
// pieces: [{part, words, times, start, end}] — куски фразы с разными голосами
const SENT_END = /[.!?…]["»”')\]]*$/;
function snapToSentences(pieces) {
  for (let i = 0; i + 1 < pieces.length; i++) {
    const a = pieces[i], b = pieces[i + 1];
    if (!a.part || !b.part || a.part.speaker === b.part.speaker) continue;
    if (SENT_END.test(a.words[a.words.length - 1])) continue; // стык и так на конце предложения
    // b начинается с хвоста предложения a: «кто плохо | слышит. Да…». Переносим,
    // только если человек b говорит и дальше: одно «Да.» в ответ — его реплика
    const next = pieces[i + 2];
    const bGoesOn = !!next?.part && next.part.speaker === b.part.speaker;
    const k = b.words.findIndex((w) => SENT_END.test(w));
    if (k >= 0 && k <= 1 && (k < b.words.length - 1 || bGoesOn) && b.times[k] - a.end < 1) {
      a.words.push(...b.words.splice(0, k + 1));
      a.times.push(...b.times.splice(0, k + 1));
      if (!b.words.length) pieces.splice(i + 1, 1);
    } else {
      // a кончается началом предложения b: «…умеет? Она | показывает…»
      let j = a.words.length - 1;
      while (j >= 0 && !SENT_END.test(a.words[j])) j--;
      if (j >= 0 && a.words.length - 1 - j <= 2 && b.start - a.times[j + 1] < 1) {
        b.words.unshift(...a.words.splice(j + 1));
        b.times.unshift(...a.times.splice(j + 1));
      }
    }
    for (const x of [a, b]) if (x.words.length) { x.start = x.times[0]; x.end = x.times[x.times.length - 1]; }
  }
}

// Код доступа. Если сайт открыт в интернете, без него любой, кто узнает
// адрес, сможет тратить ваш ключ Gemini. Задаётся в ACCESS_CODE; пусто — без кода.
// Можно несколько через запятую: свой постоянный + отдельный для мероприятия,
// который потом просто удаляют из списка — ссылки и QR с ним перестают работать.
const ACCESS_CODES = (process.env.ACCESS_CODE || '').split(',').map((c) => c.trim()).filter(Boolean);
const ACCESS_CODE = ACCESS_CODES.length > 0;
const codeOk = (c) => !ACCESS_CODE || ACCESS_CODES.includes(String(c || '').trim());

// Список знакомых голосов для страницы «Настройки → Голоса» (только имена,
// без отпечатков). Сами голоса запоминаются и забываются во время разговора.
app.get('/api/voices', (req, res) => {
  if (!codeOk(req.query.code)) return res.status(401).json({ error: 'bad-code' });
  let list = [];
  try {
    list = JSON.parse(readFileSync(join(DATA, 'voices.json'), 'utf8'))
      .filter((p) => p && p.name)
      .map((p) => ({ name: String(p.name), seconds: Number(p.weight) || 0, updated: p.updated || null }));
  } catch {}
  res.set('Cache-Control', 'no-store').json(list);
});

// Забыть знакомый голос насовсем: убрать из voices.json и из идущих разговоров
const books = new Set(); // SpeakerBook открытых подключений (и ждущих переподключения)

// Связь с браузером оборвалась посреди разговора (Wi-Fi, телефон сменил сеть):
// голоса собеседников ждут его RESUME_SEC секунд. Если браузер переподключится
// с тем же resume-номером, разговор продолжится с теми же людьми и номерами.
const RESUME_SEC = 120;
const paused = new Map(); // resume → {book, lag, lags, sentenceDone, timer}
// resume → закрыть это подключение. При обрыве Wi-Fi сервер может десятки
// секунд не знать, что браузера уже нет; если тот переподключился, прежнее
// соединение закрываем сами — его голоса сразу достаются новому
const live = new Map();
function closeBook(book) {
  try { book.close(); } catch (err) { log('ошибка', err?.stack || String(err)); } // уточнить отпечатки знакомых
  books.delete(book);
}
function pauseBook(rid, book, align, sentenceDone) {
  const prev = paused.get(rid);
  if (prev) { clearTimeout(prev.timer); paused.delete(rid); if (prev.book !== book) closeBook(prev.book); }
  if (paused.size >= 50) { const [old, x] = paused.entries().next().value; clearTimeout(x.timer); paused.delete(old); closeBook(x.book); }
  const timer = setTimeout(() => { if (paused.get(rid)?.book === book) paused.delete(rid); closeBook(book); }, RESUME_SEC * 1000);
  timer.unref();
  paused.set(rid, { book, lag: align.lag, lags: align.lags, sentenceDone, timer });
}
app.delete('/api/voices', (req, res) => {
  if (!codeOk(req.query.code)) return res.status(401).json({ error: 'bad-code' });
  const name = String(req.query.name || '').trim().toLowerCase();
  if (!name) return res.status(400).json({ error: 'no-name' });
  const same = (p) => String(p?.name || '').trim().toLowerCase() === name;
  // Сначала в открытых разговорах: иначе при закрытии они записали бы голос обратно
  for (const book of books) {
    for (const [id, info] of book.names) if (info.profile && same(info.profile)) book.forget(id);
    book.profiles = book.profiles.filter((p) => !same(p));
  }
  const file = join(DATA, 'voices.json');
  let list = [];
  try { list = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  if (Array.isArray(list) && list.some(same)) {
    writeFileSync(file + '.tmp', JSON.stringify(list.filter((p) => !same(p))));
    renameSync(file + '.tmp', file);
  }
  log('голоса', `Голос «${req.query.name}» удалён (voices.json)`);
  res.json({ ok: true });
});

// ---------- Жесты ----------
signWss = attachSign(app, { codeOk, geminiKey: GEMINI_KEY }).wss;

// Хостинг не пропускает WebSocket — те же разговоры и жесты через обычные запросы
attachTunnel(app, { captions: wss, sign: signWss });

wss.on('connection', (client, req) => {
  const q = new URL(req.url, 'http://localhost').searchParams;
  if (!codeOk(q.get('code'))) {
    client.close(4001, 'bad-code');
    return;
  }
  const lang = Object.hasOwn(LANGS, q.get('lang') || '') ? q.get('lang') : 'multi';
  const keyterms = loadKeyterms();

  const tell = (obj) => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(obj)); };
  const startedAt = Date.now();
  const lat = { final: [], first: [] }; // для отчёта о скорости в конце
  let received = 0;                    // сколько сэмплов звука пришло
  const now = () => received / RATE;   // время разговора по звуку, с
  // Ошибка в одном разговоре не должна ронять сервер (и все остальные разговоры)
  let errors = 0;
  const safe = (fn) => (...args) => {
    try { return fn(...args); } catch (err) { if (++errors <= 5) log('ошибка', err?.stack || String(err)); }
  };

  // Переподключение после обрыва: продолжаем с теми же голосами
  const rid = String(q.get('resume') || '').slice(0, 64);
  if (rid && live.has(rid)) live.get(rid)(); // прежнее соединение ещё числится живым — закрываем его
  const kept = rid ? paused.get(rid) : null;
  if (kept) { paused.delete(rid); clearTimeout(kept.timer); kept.book.removeAllListeners(); }

  log('сессия', `[язык: ${lang}] ${kept ? 'переподключение — разговор продолжается' : 'новое подключение'}` + (keyterms.length ? `, подсказки (${keyterms.length}): ${keyterms.join(', ')}` : ''));

  const book = kept ? kept.book : new SpeakerBook();
  books.add(book);
  const voice = new VoiceTracker({ book });
  const stt = new GeminiLive({ key: GEMINI_KEY, model: GEMINI_MODEL, languageCodes: LANGS[lang], vocabulary: keyterms, mode: GEMINI_MODE });
  const align = new Aligner();
  if (kept) { align.lag = kept.lag; align.lags = kept.lags; } // задержка слов уже подобрана
  const rec = RECORD ? startRecording() : null;
  // Первым делом браузер узнаёт, продолжается ли разговор: от этого зависят номера собеседников
  tell({ type: 'hello', resumed: !!kept });

  client.on('error', (err) => log('сессия', 'ошибка соединения с браузером: ' + err.message));
  book.on('speaker', (info) => tell({ type: 'speaker', ...info }));
  stt.on('ready', safe(() => { log('сессия', `Gemini подключён (${GEMINI_MODEL}, ${GEMINI_MODE})`); tell({ type: 'ready' }); }));
  stt.on('fatal', safe((why) => {
    log('сессия', 'Распознавание остановлено: ' + why);
    tell({ type: 'error', message: why });
    client.close(1011, 'stt-error');
  }));

  // ---- «Кто говорит» (на этом компьютере) ----
  // Детектор голосов режет речь на фразы по паузам и смене голоса и сам
  // решает, чей это голос. С Gemini он больше никак не связан.
  const parts = []; // куски речи с известным голосом: {start, end, spans, speaker (getter), ref, item}
  const addSeg = (seg) => {
    const spans = seg.spans.map(([a, b]) => [a / RATE, (b ?? seg.end * RATE) / RATE]);
    for (const x of seg.parts) {
      parts.push({ start: x.start, end: x.end, spans: spans.filter(([a, b]) => b > x.start && a < x.end), get speaker() { return x.speaker; }, ref: x.ref, item: x.item });
    }
    while (parts.length > 400) parts.shift();
    resolvePending();
  };
  voice.on('cut', addSeg);
  voice.on('close', addSeg);
  voice.on('hint', () => showInterim());

  // Где в промежутке [a, b] была речь (по детектору)
  const speechIn = (a, b) => {
    const out = [];
    for (const p of parts) for (const [x, y] of p.spans) if (y > a && x < b) out.push([Math.max(a, x), Math.min(b, y)]);
    const open = voice.seg;
    if (open) for (const [x, y] of open.spans) { const xs = x / RATE, ys = (y ?? voice.total) / RATE; if (ys > a && xs < b) out.push([Math.max(a, xs), Math.min(b, ys)]); }
    return out;
  };
  const lastSpeechEnd = (before) => {
    let e = null;
    for (const [a, b] of speechIn(Math.max(0, before - 15), before)) e = Math.max(e ?? 0, b);
    return e;
  };
  // Расстояние от момента t до речи куска p — по детектору речи, а не по
  // границам куска: кусок следующего человека начинается сразу после паузы
  // прошлого, и последнее слово фразы (его время известно с точностью ±0,3 с)
  // часто попадало к следующему говорящему. Теперь слово в паузе между двумя
  // людьми достаётся тому, чья речь ближе.
  const distTo = (p, t) => {
    let d = Infinity;
    for (const [a0, b0] of p.spans) {
      const a = Math.max(a0, p.start), b = Math.min(b0, p.end);
      if (b > a) d = Math.min(d, t < a ? a - t : t > b ? t - b : 0);
    }
    if (d === Infinity) d = t < p.start ? p.start - t : t > p.end ? t - p.end : 0; // в куске нет речи
    return d;
  };
  // Чей голос звучал в момент t. null — фраза ещё звучит, голос уточнится.
  const partAt = (t) => {
    let best = null, bd = Infinity;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.end < t - 20) break;
      const d = distTo(p, t);
      if (d < bd) { bd = d; best = p; }
    }
    const open = voice.seg;
    if (open && t >= open.start / RATE - 0.2 && (!best || bd > 0)) return null;
    return best;
  };
  const guessSpeaker = () => voice.seg?.hint ?? voice.lastSpeaker ?? null;

  // ---- «Что сказал» (Gemini) ----
  // Каждая готовая фраза Gemini — отдельная реплика в ленте. Её слова
  // раскладываются по говорящим по времени.
  const texts = []; // {id, toks: [{tok, t}], pieces}
  let nextText = 1;
  let interim = '';

  function build(tx) {
    const pieces = [];
    for (const { tok, t } of tx.toks) {
      const p = partAt(t);
      const last = pieces[pieces.length - 1];
      if (last && last.part === p) { last.words.push(tok); last.times.push(t); last.end = Math.max(last.end, t); continue; }
      pieces.push({ part: p, words: [tok], times: [t], start: t, end: t });
    }
    snapToSentences(pieces);
    tx.pieces = pieces;
    tx.pending = pieces.some((x) => !x.part);
    // в журнал (только в файл): как слова фразы разложились по людям
    log('слова', `#${tx.id} ` + pieces.map((x) => `[${x.part ? x.part.speaker : '?'} ${x.start.toFixed(2)}–${x.end.toFixed(2)}${x.part ? ` речь ${x.part.spans.map(([a, b]) => `${a.toFixed(2)}–${b.toFixed(2)}`).join(',')}` : ''}] ${x.words.join(' ')}`).join(' | '), true);
  }
  const msg = (tx) => ({
    type: 'segment',
    id: tx.id,
    done: !tx.pending,
    upTo: tx.upTo, // звук до этого места (с) расшифрован
    parts: tx.pieces.map((x, i) => ({
      speaker: x.part ? x.part.speaker : guessSpeaker(),
      start: x.part ? Math.min(x.part.start, x.start) : x.start - 0.3,
      end: x.part ? Math.max(x.part.end, x.end) : x.end,
      text: i && who(x) !== who(tx.pieces[i - 1]) ? cap(x.words.join(' ')) : x.words.join(' '), // реплика другого человека — с заглавной
      unsure: !x.part || !x.part.ref || !!x.part.ref.short,
    })),
  });
  function resolvePending() {
    for (const tx of texts) if (tx.pending) { build(tx); tell(msg(tx)); }
  }

  const who = (x) => (x.part ? x.part.speaker : guessSpeaker());
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const showInterim = () => tell({ type: 'interim', text: interim, speaker: guessSpeaker() });

  stt.on('interim', safe((text) => {
    if (text && !interim) {
      const onset = voice.seg?.spans?.[0]?.[0];
      if (onset !== undefined) lat.first.push(Math.round((now() - onset / RATE) * 1000));
    }
    interim = text || '';
    align.interim(interim, now());
    rec?.event({ type: 'interim', t: now(), text });
    showInterim();
  }));
  // В дословном режиме Gemini иногда начинает фразу со строчной («пять»,
  // «должна услышать…»). Если прошлая фраза закончила предложение — это
  // начало нового.
  let sentenceDone = kept ? kept.sentenceDone : true; // после обрыва — как кончилась прошлая фраза
  stt.on('final', safe((text) => {
    const t = now();
    rec?.event({ type: 'final', t, text });
    // Gemini иногда теряет пробел между предложениями: «умеет?Она», «программа?интересно»
    const fixed = String(text || '').replace(/([!?…])(?=\p{L})/gu, '$1 ').replace(/(\.)(?=\p{Lu})/gu, '$1 ');
    const toks = align.final(fixed, t, speechIn);
    // Фразу закончила наша подсказка — значит, все её слова прозвучали до паузы.
    // Время слов известно примерно, и последнее слово иногда «уезжало» за паузу,
    // к следующему говорящему («мы её и | Делаем.»)
    const endOk = phraseEndT !== null && toks.length > 0 && toks[0].t <= phraseEndT;
    if (endOk) { const lim = phraseEndT - Math.max(PHRASE_PAUSE, P.pause) + 0.05; for (const x of toks) if (x.t > lim) x.t = Math.max(lim, toks[0].t); }
    if (toks.length) {
      if (sentenceDone) toks[0].tok = cap(toks[0].tok);
      sentenceDone = SENT_END.test(toks[toks.length - 1].tok);
    }
    // До какого места звука текст теперь готов: до паузы, на которой мы
    // попросили Gemini дописать фразу. По этому месту браузер после обрыва
    // связи решает, с какого места отправить звук ещё раз.
    const upTo = endOk ? phraseEndT : (toks.length ? toks[toks.length - 1].t : null);
    phraseEndT = null;
    const end = lastSpeechEnd(t);
    if (end !== null) {
      lat.final.push(Math.round((t - end) * 1000));
      if (align.lastArrival !== null) align.calibrate(align.lastArrival, end);
    }
    interim = '';
    showInterim();
    if (!toks.length) return;
    const tx = { id: nextText++, toks, upTo };
    build(tx);
    texts.push(tx);
    if (texts.length > 150) texts.shift();
    tell(msg(tx));
  }));

  // Голоса пересчитаны задним числом — пересобираем затронутые реплики: стык
  // двух людей мог появиться там, где раньше был один человек, и слова на
  // стыке нужно заново выровнять по концу предложения
  book.on('relabel', (changes) => {
    const items = new Set(changes.map((c) => c.item));
    for (const tx of texts) if (tx.pieces.some((x) => x.part && items.has(x.part.item))) { build(tx); tell(msg(tx)); }
  });

  // Конец фразы: наш детектор речи слышит, что человек замолчал, — просим
  // Gemini сразу прислать готовый текст, не дожидаясь его длинной паузы.
  // Детектор отпускает речь через P.pause тишины, поэтому тишина с конца
  // речи = (сейчас − последний кадр речи) + P.pause.
  let heard = false; // была речь после прошлой подсказки
  let phraseEndT = null; // где (с) мы попросили Gemini дописать фразу, а готовый текст ещё не пришёл
  const checkPhraseEnd = () => {
    if (!PHRASE_PAUSE) return;
    if (voice.speaking) { heard = true; return; }
    if (heard && (voice.total - voice.lastSpeech) / RATE + P.pause >= PHRASE_PAUSE) {
      heard = false;
      stt.endPhrase();
      phraseEndT = now();
      rec?.event({ type: 'phrase-end', t: phraseEndT });
    }
  };

  let lastAudioAt = Date.now();
  client.on('message', safe((data, isBinary) => {
    if (isBinary) {
      if (finishing || data.length < 2) return;
      lastAudioAt = Date.now();
      const buf = data.length % 2 ? data.subarray(0, data.length - 1) : data;
      const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
      received += pcm.length;
      stt.audio(pcm);   // в Gemini — как есть
      voice.push(buf);  // детектору голосов — отдельно
      checkPhraseEnd();
      rec?.audio(buf);
      return;
    }
    let m = null;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'stop') finishSession();
    else if (m.type === 'rename') book.rename(Number(m.speaker), m.name);
    else if (m.type === 'forget') book.forget(Number(m.speaker));
  }));

  // Браузер пропал, не закрыв соединение (уснул ноутбук, оборвался Wi-Fi):
  // звук перестал приходить — закрываем разговор и соединение с Gemini.
  // Раз в 2 с — «пульс» браузеру: по его пропаже браузер быстро понимает, что
  // связь оборвалась, даже если соединение ещё не закрылось
  let beat = 0;
  const watchdog = setInterval(() => {
    if (++beat % 2 === 0) tell({ type: 'ping' });
    if (finishing || Date.now() - lastAudioAt < NO_AUDIO_SEC * 1000) return;
    log('сессия', `звук не приходит ${NO_AUDIO_SEC} с — разговор закрыт`);
    cleanup();
    client.close(4002, 'no-audio');
    setTimeout(() => client.terminate(), 5000).unref();
  }, 1000);

  // «Остановить»: микрофон уже выключен. Просим Gemini дописать последнюю
  // фразу и ждём её (до 6 с), потом говорим браузеру, что можно закрываться.
  let finishing = false;
  function finishSession() {
    if (finishing) return;
    finishing = true;
    voice.flush();
    stt.end();
    const from = Date.now();
    let quietSince = interim ? null : Date.now();
    const check = () => {
      if (interim) quietSince = null; else if (quietSince === null) quietSince = Date.now();
      const settled = quietSince !== null && Date.now() - quietSince > 1200;
      if (settled || Date.now() - from > 6000 || client.readyState !== WebSocket.OPEN) {
        if (interim) stt.emit('final', interim); // готовый текст так и не пришёл — оставляем, что было видно
        resolvePending();
        tell({ type: 'finished' });
        return;
      }
      setTimeout(check, 100);
    };
    check();
  }

  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    if (rid && live.get(rid) === takeover) live.delete(rid);
    clearInterval(watchdog);
    try { voice.release(); } catch (err) { log('ошибка', err?.stack || String(err)); }
    stt.close();
    // Разговор закончили кнопкой «Остановить» — закрываем; связь оборвалась —
    // голоса ждут переподключения
    if (rid && !finishing) pauseBook(rid, book, align, sentenceDone);
    else closeBook(book);
    rec?.close();
    const sec = Math.round((Date.now() - startedAt) / 1000);
    const people = new Set(book.items.map((x) => x.speaker)).size;
    log('сессия', `Сессия закончена: ${sec} с, звука ${Math.round(now())} с, собеседников: ${people}`);
    const f = median(lat.final), s = median(lat.first);
    if (f !== null) log('сессия', `скорость: готовый текст через ${f} мс после конца речи` + (s !== null ? `, первые слова через ${s} мс после начала` : '') + ` (медианы; задержка слов ${Math.round(align.lag * 1000)} мс)`);
  }
  client.on('close', cleanup);
  // Браузер переподключился с тем же resume, а это соединение ещё не закрылось
  const takeover = () => { log('сессия', 'браузер переподключился — прежнее соединение закрыто'); cleanup(); client.terminate(); };
  if (rid) live.set(rid, takeover);
});

const PORT = process.env.PORT || 3000;
// npm run models — только скачать модели (так делает сборка на Render)
if (process.argv.includes('--models-only')) {
  await ensureModels();
  await ensureSignModel();
  console.log('Модели готовы');
  process.exit(0);
}

try {
  await ensureModels();
  loadEngine();
} catch (err) {
  console.error('Не удалось подготовить модели голоса:', err.message);
  console.error('Проверьте интернет (модели скачиваются один раз) и что выполнена команда npm install.');
  process.exit(1);
}
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Порт ${PORT} занят: Voxly уже запущен в другом окне? Закройте его или впишите другой PORT в .env`);
  else console.error('Сервер не запустился:', err.message);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log(`Voxly запущен: http://localhost:${PORT}`);
  console.log(`Текст: ${GEMINI_MODEL} (${GEMINI_MODE}${PHRASE_PAUSE ? `, конец фразы через ${PHRASE_PAUSE} с тишины` : ''}); голоса: определяются на этом компьютере`);
  if (ACCESS_CODE) console.log('Вход по коду доступа (ACCESS_CODE)');
});
