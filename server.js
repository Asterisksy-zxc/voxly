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
import { ensureModels, loadEngine, SpeakerBook, VoiceTracker } from './voice.js';
import { GeminiLive } from './gemini.js';
import { Aligner } from './align.js';
import { log } from './log.js';

// Папка проекта: файлы находятся, даже если сервер запущен из другой папки
const HERE = dirname(fileURLToPath(import.meta.url));
// DATA_DIR — где хранить voices.json и logs/ (на Railway — подключённый диск /data)
const DATA = process.env.DATA_DIR || HERE;

const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-transcribe-live';
// SMART — убирает «э-э», повторы и оговорки, ставит знаки препинания.
// VERBATIM — дословно, со всеми запинками.
const GEMINI_MODE = (process.env.GEMINI_MODE || 'SMART').toUpperCase();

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
// Сколько тишины Gemini ждёт, прежде чем закончить фразу, мс (пусто — как решит Gemini)
const SILENCE_MS = Number(process.env.SILENCE_MS) || 0;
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
app.use(express.static(join(HERE, 'public')));
// BASE_PATH — если сайт открыт не в корне домена (…/hosting/p/voxly/), а хостинг
// передаёт адрес вместе с этой частью, убираем её
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');
function stripBase(req) {
  if (BASE_PATH && (req.url + '/').startsWith(BASE_PATH + '/')) req.url = req.url.slice(BASE_PATH.length) || '/';
}
const server = createServer((req, res) => { stripBase(req); app(req, res); });
server.on('upgrade', stripBase); // до WebSocketServer: он проверяет путь /captions
const wss = new WebSocketServer({ server, path: '/captions' });

const LANGS = { ru: ['ru-RU'], kk: ['kk-KZ'], en: ['en-US'], multi: [] }; // пусто = язык определяется сам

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
const books = new Set(); // SpeakerBook открытых подключений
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

  log('сессия', `[язык: ${lang}] новое подключение` + (keyterms.length ? `, подсказки (${keyterms.length}): ${keyterms.join(', ')}` : ''));

  const book = new SpeakerBook();
  books.add(book);
  const voice = new VoiceTracker({ book });
  const stt = new GeminiLive({ key: GEMINI_KEY, model: GEMINI_MODEL, languageCodes: LANGS[lang], vocabulary: keyterms, mode: GEMINI_MODE, silenceMs: SILENCE_MS });
  const align = new Aligner();
  const rec = RECORD ? startRecording() : null;

  book.on('speaker', (info) => tell({ type: 'speaker', ...info }));
  stt.on('ready', () => { log('сессия', `Gemini подключён (${GEMINI_MODEL}, ${GEMINI_MODE})`); tell({ type: 'ready' }); });
  stt.on('fatal', (why) => {
    log('сессия', 'Распознавание остановлено: ' + why);
    tell({ type: 'error', message: why });
    client.close(1011, 'stt-error');
  });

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
  // Чей голос звучал в момент t. null — фраза ещё звучит, голос уточнится.
  const partAt = (t) => {
    let best = null, bd = Infinity;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.end < t - 20) break;
      const d = t < p.start ? p.start - t : t > p.end ? t - p.end : 0;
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
      if (last && last.part === p) { last.words.push(tok); last.end = Math.max(last.end, t); continue; }
      pieces.push({ part: p, words: [tok], start: t, end: t });
    }
    tx.pieces = pieces;
    tx.pending = pieces.some((x) => !x.part);
  }
  const msg = (tx) => ({
    type: 'segment',
    id: tx.id,
    done: !tx.pending,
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

  stt.on('interim', (text) => {
    if (text && !interim) {
      const onset = voice.seg?.spans?.[0]?.[0];
      if (onset !== undefined) lat.first.push(Math.round((now() - onset / RATE) * 1000));
    }
    interim = text || '';
    align.interim(interim, now());
    rec?.event({ type: 'interim', t: now(), text });
    showInterim();
  });
  stt.on('final', (text) => {
    const t = now();
    rec?.event({ type: 'final', t, text });
    const toks = align.final(text, t, speechIn);
    const end = lastSpeechEnd(t);
    if (end !== null) {
      lat.final.push(Math.round((t - end) * 1000));
      if (align.lastArrival !== null) align.calibrate(align.lastArrival, end);
    }
    interim = '';
    showInterim();
    if (!toks.length) return;
    const tx = { id: nextText++, toks };
    build(tx);
    texts.push(tx);
    if (texts.length > 150) texts.shift();
    tell(msg(tx));
  });

  // Голоса пересчитаны задним числом — обновляем затронутые реплики
  book.on('relabel', (changes) => {
    const items = new Set(changes.map((c) => c.item));
    for (const tx of texts) if (tx.pieces.some((x) => x.part && items.has(x.part.item))) tell(msg(tx));
  });

  client.on('message', (data, isBinary) => {
    if (isBinary) {
      if (finishing || data.length < 2) return;
      const buf = data.length % 2 ? data.subarray(0, data.length - 1) : data;
      const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
      received += pcm.length;
      stt.audio(pcm);   // в Gemini — как есть
      voice.push(buf);  // детектору голосов — отдельно
      rec?.audio(buf);
      return;
    }
    let m = null;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'stop') finishSession();
    else if (m.type === 'rename') book.rename(Number(m.speaker), m.name);
    else if (m.type === 'forget') book.forget(Number(m.speaker));
  });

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

  client.on('close', () => {
    voice.release();
    stt.close();
    book.close();
    books.delete(book);
    rec?.close();
    const sec = Math.round((Date.now() - startedAt) / 1000);
    const people = new Set(book.items.map((x) => x.speaker)).size;
    log('сессия', `Сессия закончена: ${sec} с, звука ${Math.round(now())} с, собеседников: ${people}`);
    const f = median(lat.final), s = median(lat.first);
    if (f !== null) log('сессия', `скорость: готовый текст через ${f} мс после конца речи` + (s !== null ? `, первые слова через ${s} мс после начала` : '') + ` (медианы; задержка слов ${Math.round(align.lag * 1000)} мс)`);
  });
});

const PORT = process.env.PORT || 3000;
// npm run models — только скачать модели (так делает сборка на Render)
if (process.argv.includes('--models-only')) {
  await ensureModels();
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
server.listen(PORT, () => {
  console.log(`Voxly запущен: http://localhost:${PORT}`);
  console.log(`Текст: ${GEMINI_MODEL} (${GEMINI_MODE}); голоса: определяются на этом компьютере`);
  if (ACCESS_CODE) console.log('Вход по коду доступа (ACCESS_CODE)');
});
