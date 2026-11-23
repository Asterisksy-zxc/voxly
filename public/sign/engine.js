// Voxly — sign/engine.js
// Движок раздела «Жесты»: камера → сервер → слова → фраза → голос.
// Без внешнего вида — экран рисует page.js. Одинаково работает на сайте,
// в APK (WebView) и EXE (Electron): от платформы нужны только камера
// (getUserMedia), WebSocket и адрес сервера (config.js).
//
//   камера: 30 кадров/с, каждый целиком сжат в 224×224 JPEG
//      └─ WebSocket /sign ─▶ сервер ─▶ {guess} каждые ~0,5 с, {sign} — слово засчитано
//   слова → фраза; руки опущены 2,5 с → /api/sign/phrase (предложение) → voice.js
//
// События (subscribe): state, guess, words, history, custom, record, settings.

import { t } from '../i18n.js';
import { wsUrl, apiUrl, accessCode } from '../config.js';
import * as voice from './voice.js';

const SIDE = 224;
const FPS = 30;                  // модель обучена на видео 30 к/с — держим тот же темп
const MAX_BUFFERED = 256 * 1024; // сеть не успевает — пропускаем кадр, а не копим очередь

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind) { for (const fn of listeners) { try { fn(kind); } catch (err) { console.error(err); } } }

export const state = {
  running: false,
  starting: false,
  status: '',
  error: false,
  guess: null,           // {top: [{word, p, custom}], idle, ms}
  words: [],             // текущая фраза: [{key, word, p, alts, custom}]
  assembling: false,     // Gemini собирает предложение
  lastWordAt: 0,
  history: [],           // сказанное: [{key, at, text, words}]
  recording: null,       // запись своего жеста: {word, step: 'count'|'show'|'wait', count, done, need}
};
export const stats = { sent: 0, skipped: 0 };
const newKey = () => Math.random().toString(36).slice(2);

/* ---------- Хранилище этого устройства ---------- */
const SETTINGS_KEY = 'voxly-sign-settings';
const CUSTOM_KEY = 'voxly-sign-custom';
const HISTORY_KEY = 'voxly-sign-history';
function readJson(key, d) { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) ?? d : d; } catch { return d; } }
function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

// mode: 'basic' (79 слов) | 'all' (1598); voice: 'auto' | 'gemini' | voiceURI
export const settings = Object.assign(
  { mode: 'basic', autoSpeak: true, pause: 2.5, voice: 'auto', rate: 1, smart: true, toChat: true },
  readJson(SETTINGS_KEY, {}),
);
export function setSetting(key, value) {
  settings[key] = value;
  writeJson(SETTINGS_KEY, settings);
  if (key === 'mode') sendConfig();
  emit('settings');
}

// Свои жесты: [{word, samples: [base64 «отпечатков»]}] — только в этом браузере
export let custom = readJson(CUSTOM_KEY, []).filter((c) => c && c.word && Array.isArray(c.samples));
function saveCustom() { writeJson(CUSTOM_KEY, custom); sendConfig(); emit('custom'); }
export function removeCustom(word) { custom = custom.filter((c) => c.word !== word); saveCustom(); }

state.history = readJson(HISTORY_KEY, []).slice(0, 50);
function saveHistory() { writeJson(HISTORY_KEY, state.history.slice(0, 50)); }
export function clearHistory() { state.history = []; saveHistory(); emit('history'); }

/* ---------- Словарь (лежит рядом с этим файлом) ---------- */
let vocabPromise = null;
export function loadVocab() {
  if (!vocabPromise) {
    vocabPromise = fetch(new URL('./vocab.json', import.meta.url)).then((r) => r.json())
      .catch(() => { vocabPromise = null; return { words: [], categories: [] }; });
  }
  return vocabPromise;
}
export const sampleUrl = (file) => new URL(`./samples/${file}`, import.meta.url).href;

/* ---------- Камера и соединение ---------- */
let stream = null, video = null, ws = null, timer = 0, canvas = null, ctx2d = null;
let sendChain = Promise.resolve();

function setStatus(text, error = false) { state.status = text; state.error = error; emit('state'); }
export const isRunning = () => state.running || state.starting;

export async function start(videoEl) {
  if (isRunning()) return;
  state.starting = true;
  setStatus(t('Включаю камеру…'));
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    state.starting = false;
    setStatus(t('Камера доступна только по https или на localhost.'), true);
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: false,
    });
  } catch (err) {
    state.starting = false;
    const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
    setStatus(denied ? t('Нет доступа к камере — разрешите его в адресной строке браузера.') : t('Камера не найдена или занята другой программой.'), true);
    return;
  }
  attach(videoEl);
  canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  ctx2d = canvas.getContext('2d');
  stream.getVideoTracks()[0]?.addEventListener('ended', () => stop(t('Камера отключилась.'), true));
  connect();
}

// Показать видео в элементе (страница перерисовалась — то же видео в новом окошке)
export function attach(videoEl) {
  if (!stream || !videoEl) return;
  video = videoEl;
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.play().catch(() => {});
}

function connect() {
  const sock = new WebSocket(wsUrl(`sign?code=${encodeURIComponent(accessCode())}`));
  sock.binaryType = 'arraybuffer';
  ws = sock;
  setStatus(t('Загружаю модель жестов…'));
  sock.onopen = () => sendConfig();
  sock.onmessage = (ev) => {
    if (ws !== sock) return;
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    onMessage(msg);
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    if (!isRunning()) return;
    if (ev.code === 4001) stop(t('Неверный код доступа — откройте ссылку-приглашение ещё раз.'), true);
    else if (ev.code === 4003) stop(t('Модель жестов не загрузилась на сервере. Попробуйте позже.'), true);
    else stop(t('Связь с сервером прервалась. Включите камеру ещё раз.'), true);
  };
}

function sendConfig() {
  if (ws?.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ type: 'config', mode: settings.mode, custom }));
}

function onMessage(msg) {
  if (msg.type === 'ready') {
    state.starting = false;
    state.running = true;
    setStatus(t('Смотрю на жесты'));
    clearInterval(timer);
    // ровно 30 кадров в секунду, даже если камера в темноте отдаёт меньше:
    // темп движения должен совпадать с тем, на чём училась модель
    timer = setInterval(grab, 1000 / FPS);
  } else if (msg.type === 'guess') {
    state.guess = msg;
    // руки опущены: модель уверена, что жеста сейчас нет
    if (msg.idle >= 0.5) { if (!idleSince) idleSince = Date.now(); } else idleSince = 0;
    emit('guess');
  } else if (msg.type === 'sign') {
    if (state.recording) return; // во время записи образца слова не добавляем
    pushWord({ word: msg.word, p: msg.p, alts: msg.alts || [], custom: !!msg.custom });
  } else if (msg.type === 'sample') {
    onSample(msg);
  } else if (msg.type === 'error') {
    setStatus(t('Сбой распознавания на сервере — продолжаю.'), true);
  }
}

function grab() {
  if (!ws || ws.readyState !== WebSocket.OPEN || !video || video.readyState < 2) return;
  if (ws.bufferedAmount > MAX_BUFFERED) { stats.skipped++; return; }
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return;
  // Кадр целиком, сжатый в квадрат 224×224 — так училась модель. Проверено на
  // горизонтальных видео Slovo: целый кадр — 80 % верных слов, середина 3:4 — 72 %
  ctx2d.drawImage(video, 0, 0, w, h, 0, 0, SIDE, SIDE);
  const blob = new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  const sock = ws;
  // кадры уходят строго по порядку
  sendChain = sendChain.then(() => blob).then(async (b) => {
    if (!b || sock.readyState !== WebSocket.OPEN) return;
    sock.send(await b.arrayBuffer());
    stats.sent++;
  }).catch(() => {});
}

export function stop(message = '', error = false) {
  clearInterval(timer);
  timer = 0;
  if (ws) { const s = ws; ws = null; try { s.close(); } catch {} }
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
  if (video) video.srcObject = null;
  state.running = false;
  state.starting = false;
  state.guess = null;
  if (state.recording) { state.recording = null; emit('record'); }
  setStatus(message, error);
}

/* ---------- Фраза ---------- */
// Фраза звучит сама, когда человек закончил: после последнего слова прошло
// 2,5 с и руки опущены (модель ~1 с видит «ничего не показано»). Если руки
// так и не опустились — всё равно через 6 с, чтобы фраза не зависла.
let idleSince = 0, pauseTimer = 0;
const IDLE_MS = 900, MAX_WAIT_MS = 6000;
function schedulePause() {
  clearInterval(pauseTimer);
  if (!settings.autoSpeak) return;
  pauseTimer = setInterval(() => {
    if (!state.words.length || state.recording || state.assembling) return;
    const since = Date.now() - state.lastWordAt;
    const handsDown = idleSince && Date.now() - idleSince >= IDLE_MS;
    if (since >= settings.pause * 1000 && (handsDown || !state.running || since >= MAX_WAIT_MS)) {
      clearInterval(pauseTimer);
      sayPhrase();
    }
  }, 200);
}

function pushWord(w) {
  state.words.push({ key: newKey(), alts: [], custom: false, p: null, ...w });
  state.lastWordAt = Date.now();
  schedulePause();
  emit('words');
}
export const addWord = (word) => pushWord({ word, manual: true });
export function removeWord(key) { state.words = state.words.filter((w) => w.key !== key); emit('words'); }
export function replaceWord(key, alt) {
  const w = state.words.find((x) => x.key === key);
  if (w) { w.alts = [w.word, ...w.alts.filter((a) => a !== alt)].slice(0, 3); w.word = alt; w.p = null; }
  schedulePause();
  emit('words');
}
export function backspace() { state.words.pop(); emit('words'); }
export function clearWords() { clearInterval(pauseTimer); state.words = []; emit('words'); }

// Слова жестов → обычное предложение. РЖЯ — свой язык со своим порядком слов
// и без окончаний: «я хотеть пить» → «Я хочу пить.» Собирает Gemini на сервере;
// если не ответил — слова как есть. Варианты одного жеста («сейчас / сегодня»)
// вслух — через «или»; есть вопросительное слово — в конце «?».
const QUESTION = new Set(['что', 'где', 'когда', 'кто', 'сколько', 'почему', 'как', 'куда', 'зачем', 'какой']);
const plain = (words) => {
  const s = words.join(' ').replace(/\s*\/\s*/g, ' или ').replace(/\s+/g, ' ').trim();
  const ask = words.some((w) => QUESTION.has(String(w).toLowerCase()));
  return s ? s[0].toUpperCase() + s.slice(1) + (/[.!?…]$/.test(s) ? '' : ask ? '?' : '.') : '';
};
async function assemble(words) {
  if (!settings.smart || words.length < 2) return plain(words);
  try {
    const r = await fetch(apiUrl('api/sign/phrase'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ words, code: accessCode() }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    // Gemini не ответил (лимит, сбой) — сервер вернул слова как есть: оформляем сами
    return j.source === 'gemini' && String(j.text || '').trim() ? String(j.text).trim() : plain(words);
  } catch {
    return plain(words);
  }
}

// Кому сообщить, что фраза прозвучала (page.js кладёт её в разговор «Субтитров»)
let onSaid = null;
export function onPhraseSaid(fn) { onSaid = fn; }

export async function sayPhrase() {
  clearInterval(pauseTimer);
  const taken = state.words.slice();
  const words = taken.map((w) => w.word);
  if (!words.length || state.assembling) return;
  state.assembling = true;
  emit('words');
  const text = await assemble(words);
  state.assembling = false;
  // пока собиралась фраза, человек мог показать следующее слово — оно остаётся
  state.words = state.words.filter((w) => !taken.includes(w));
  if (state.words.length) schedulePause();
  const item = { key: newKey(), at: Date.now(), text, words };
  state.history.unshift(item);
  saveHistory();
  emit('words');
  emit('history');
  try { onSaid?.(item); } catch {}
  say(text);
}

// Произнести (в том числе ещё раз из истории)
export function say(text) {
  voice.speak(text, settings).catch(() => setStatus(t('Не получилось озвучить — проверьте звук или выберите другой голос.'), true));
}

/* ---------- Свои жесты: записать образец ---------- */
// Человек трижды показывает жест: отсчёт 3-2-1, затем ~1,1 с съёмки.
// Сервер возвращает «отпечаток» окна, он хранится только в этом браузере.
const SAMPLES_NEEDED = 3;
let recTimer = 0;
export function recordSign(word) {
  word = String(word || '').trim();
  if (!word || !state.running) return;
  clearInterval(pauseTimer);
  state.recording = { word, step: 'count', count: 3, done: 0, need: SAMPLES_NEEDED, samples: [] };
  countdown();
}
function countdown() {
  const rec = state.recording;
  if (!rec) return;
  rec.step = 'count';
  rec.count = 3;
  emit('record');
  clearInterval(recTimer);
  recTimer = setInterval(() => {
    if (state.recording !== rec) return clearInterval(recTimer);
    rec.count--;
    if (rec.count > 0) return emit('record');
    clearInterval(recTimer);
    rec.step = 'show';
    emit('record');
    ws?.send(JSON.stringify({ type: 'record', word: rec.word }));
  }, 800);
}
function onSample(msg) {
  const rec = state.recording;
  if (!rec || msg.word !== rec.word) return;
  rec.samples.push(msg.vec);
  rec.done++;
  if (rec.done < rec.need) { rec.step = 'wait'; emit('record'); setTimeout(countdown, 700); return; }
  const existing = custom.find((c) => c.word.toLowerCase() === rec.word.toLowerCase());
  if (existing) existing.samples = [...existing.samples, ...rec.samples].slice(-9);
  else custom.push({ word: rec.word, samples: rec.samples });
  state.recording = null;
  saveCustom();
  emit('record');
}
export function cancelRecording() {
  clearInterval(recTimer);
  state.recording = null;
  emit('record');
}
