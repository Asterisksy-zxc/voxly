// Voxly — server.js
// Живые субтитры: кто говорит — определяет компьютер по голосу,
// что говорит — расшифровывает Gemini.
//
// Установка: npm install
// Запуск:    скопируйте .env.example в .env, впишите GEMINI_API_KEY, затем npm start
//            → http://localhost:3000
//
//   браузер ──звук 16 кГц──▶ сервер
//                            ├─ voice.js: где речь, где кончилась фраза, чей голос
//                            └─ gemini.js: звук разговора → текст
//   сервер склеивает «кто» и «что» и отправляет браузеру готовые реплики.
// Ключ API остаётся на сервере и никогда не попадает в браузер.

import 'dotenv/config';
import express from 'express';
import { readFileSync } from 'fs';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { ensureModels, loadEngine, SpeakerBook, VoiceTracker } from './voice.js';
import { GeminiLive } from './gemini.js';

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
    return readFileSync('keyterms.txt', 'utf8')
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*$/, '').trim())
      .filter(Boolean)
      .slice(0, 100);
  } catch {
    return [];
  }
}

// Текст фразы, в которой сменился голос, делим между частями: примерно по
// времени, но стараемся резать по концу предложения.
function splitText(text, parts) {
  if (parts.length < 2 || !text) return parts.map((_, i) => (i === 0 ? text : ''));
  const words = text.split(/\s+/).filter(Boolean);
  const dur = parts.map((p) => Math.max(0.1, p.end - p.start));
  const f = dur[0] / dur.reduce((a, b) => a + b, 0);
  const total = words.join(' ').length;
  let best = { k: Math.round(words.length * f), score: Infinity }, pos = 0;
  for (let k = 1; k < words.length; k++) {
    pos += words[k - 1].length + 1;
    const w = words[k - 1];
    const bonus = /[.?!…]$/.test(w) ? 0.2 : /[,;:—-]$/.test(w) ? 0.08 : 0;
    const score = Math.abs(pos / total - f) - bonus;
    if (score < best.score) best = { k, score };
  }
  const k = Math.max(0, Math.min(words.length, best.k));
  return [words.slice(0, k).join(' '), words.slice(k).join(' ')];
}

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null);

// ---------- Сервер ----------
const app = express();
app.use(express.static('public'));
const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/captions' });

const LANGS = { ru: ['ru-RU'], en: ['en-US'], multi: [] }; // пусто = язык определяется сам

// Код доступа. Если сайт открыт в интернете, без него любой, кто узнает
// адрес, сможет тратить ваш ключ Gemini. Задаётся в ACCESS_CODE; пусто — без кода.
const ACCESS_CODE = (process.env.ACCESS_CODE || '').trim();

wss.on('connection', (client, req) => {
  const q = new URL(req.url, 'http://localhost').searchParams;
  if (ACCESS_CODE && q.get('code') !== ACCESS_CODE) {
    client.close(4001, 'bad-code');
    return;
  }
  const lang = q.get('lang') in LANGS ? q.get('lang') : 'multi';
  const keyterms = loadKeyterms();

  const tell = (obj) => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(obj)); };
  const startedAt = Date.now();
  let seconds = 0;
  const lat = { final: [], first: [] }; // для отчёта о скорости в конце

  console.log(`[язык: ${lang}] новое подключение` + (keyterms.length ? `, подсказки (${keyterms.length}): ${keyterms.join(', ')}` : ''));

  const book = new SpeakerBook();
  const voice = new VoiceTracker({ book });
  const stt = new GeminiLive({ key: GEMINI_KEY, model: GEMINI_MODEL, languageCodes: LANGS[lang], vocabulary: keyterms, mode: GEMINI_MODE });

  book.on('speaker', (info) => tell({ type: 'speaker', ...info }));

  stt.on('ready', () => { console.log(`Gemini подключён (${GEMINI_MODEL}, ${GEMINI_MODE})`); tell({ type: 'ready' }); });
  stt.on('fatal', (why) => {
    console.error('Распознавание остановлено:', why);
    tell({ type: 'error', message: why });
    client.close(1011, 'stt-error');
  });

  // ---- Склейка «кто сказал» и «что сказал» ----
  // Каждая фраза — отдельный кусок в Gemini (activity). Голос известен, как
  // только фраза закончилась; текст приходит чуть позже. Браузер получает
  // фразу несколько раз: с голосом, с текстом, с исправленным голосом.
  const phrases = [];       // по порядку
  let open = null;          // фраза, которая звучит сейчас
  let interim = '', hint = null;

  const newPhrase = () => {
    const p = { id: phrases.length ? phrases[phrases.length - 1].id + 1 : 1, text: '', done: false, ended: false, seg: null, openedAt: Date.now() };
    phrases.push(p);
    if (phrases.length > 80) phrases.shift();
    return p;
  };

  const msg = (p) => {
    const parts = p.seg.parts;
    const texts = splitText(p.text, parts);
    return {
      type: 'segment',
      id: p.id,
      done: p.done,
      parts: parts.map((x, i) => ({ speaker: x.speaker, start: x.start, end: x.end, text: texts[i], unsure: !x.ref || x.ref.short })),
    };
  };

  const seal = (p) => {
    if (p.done) return;
    p.done = true;
    clearTimeout(p.timer);
    if (p.seg && (p.text || p.shown)) tell(msg(p));
  };

  const showInterim = () => tell({ type: 'interim', text: [open?.text, interim].filter(Boolean).join(' '), speaker: hint });

  function endPhrase(p, seg) {
    p.seg = seg;
    p.ended = true;
    p.endedAt = Date.now();
    if (seg.speech < 0.15 && !p.text) {
      // В куске не было речи (тишина перед паузой) — ждём текст совсем недолго
      p.timer = setTimeout(() => seal(p), 800);
      return;
    }
    p.shown = true;
    tell(msg(p));
    p.timer = setTimeout(() => seal(p), p.text ? 700 : 5000);
  }

  voice.on('open', () => {
    open = newPhrase();
    stt.activityStart();
  });
  voice.on('audio', (pcm) => { seconds += pcm.length / 16000; stt.audio(pcm); });
  voice.on('hint', (id) => { hint = id; showInterim(); });
  voice.on('cut', (seg) => {
    const p = open;
    stt.boundary();
    open = newPhrase();
    interim = '';
    endPhrase(p, seg);
    showInterim();
  });
  voice.on('close', (seg) => {
    const p = open;
    stt.activityEnd();
    open = null;
    interim = '';
    hint = null;
    endPhrase(p, seg);
    showInterim();
  });

  stt.on('interim', (text) => {
    if (open && !open.firstAt && text) { open.firstAt = Date.now(); lat.first.push(open.firstAt - open.openedAt); }
    interim = text;
    showInterim();
  });
  stt.on('final', (text) => {
    // Готовый текст относится к самой ранней закончившейся фразе, которая
    // ещё ждёт текста; если таких нет — к той, что звучит сейчас.
    // Фраза, которая уже получила свой текст, уступает следующей закончившейся:
    // обычно Gemini присылает по одному готовому куску на фразу.
    const waiting = phrases.filter((p) => p.ended && !p.done);
    const target = waiting.find((p) => !p.gotAt) || waiting[waiting.length - 1] || open || phrases[phrases.length - 1];
    if (!target) return;
    target.text = (target.text ? target.text + ' ' : '') + text.trim();
    if (target.ended) {
      if (!target.gotAt) { target.gotAt = Date.now(); lat.final.push(target.gotAt - target.endedAt); }
      target.shown = true;
      tell(msg(target));
      clearTimeout(target.timer);
      target.timer = setTimeout(() => seal(target), 700);
    } else {
      interim = '';
      showInterim();
    }
  });

  // Голоса пересчитаны задним числом — обновляем затронутые фразы
  book.on('relabel', (changes) => {
    const items = new Set(changes.map((c) => c.item));
    for (const p of phrases) if (p.seg && p.shown && p.seg.parts.some((x) => items.has(x.item))) tell(msg(p));
  });

  client.on('message', (data, isBinary) => {
    if (isBinary) {
      if (data.length >= 2) voice.push(data.length % 2 ? data.subarray(0, data.length - 1) : data);
      return;
    }
    let m = null;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'rename') book.rename(Number(m.speaker), m.name);
    else if (m.type === 'forget') book.forget(Number(m.speaker));
  });

  client.on('close', () => {
    voice.flush();
    stt.close();
    book.close();
    const sec = Math.round((Date.now() - startedAt) / 1000);
    const people = new Set(book.items.map((x) => x.speaker)).size;
    console.log(`Сессия закончена: ${sec} с, в распознавание ушло ${Math.round(seconds)} с звука, собеседников: ${people}`);
    const f = median(lat.final), s = median(lat.first);
    if (f !== null) console.log(`  скорость: готовый текст через ${f} мс после конца фразы` + (s !== null ? `, первые слова через ${s} мс после начала речи` : '') + ' (медианы)');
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
