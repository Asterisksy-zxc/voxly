// Voxly — gemini.js
// Речь → текст через Gemini Live (модель для живой расшифровки).
//
// Границы фраз ставит не Gemini, а voice.js (activityStart / activityEnd):
// по коротким паузам и по смене голоса. Поэтому каждая готовая фраза от
// Gemini совпадает с куском звука, для которого уже известно, чей это голос.
// Пока идёт разговор, звук идёт непрерывно — граница фразы не создаёт «дыр».
//
// Сессия Gemini живёт не дольше 10 минут, поэтому соединение незаметно
// меняется на новое в паузе между фразами.

import { EventEmitter } from 'events';
import WebSocket from 'ws';

const URL_BASE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const ROTATE_AFTER = 8.5 * 60 * 1000; // сменить соединение в ближайшей паузе
const FORCE_ROTATE = 9.6 * 60 * 1000; // сменить, даже если человек говорит
const CHUNK = 1024 * 2;               // 64 мс звука, 16 кГц × 16 бит (Gemini просит 64–128 мс)

export class GeminiLive extends EventEmitter {
  // opts: {key, model, languageCodes, vocabulary, mode}
  constructor(opts) {
    super();
    this.opts = opts;
    this.features = { vocabulary: opts.vocabulary?.length > 0, mode: !!opts.mode };
    this.conn = null;       // текущее соединение
    this.active = false;    // сейчас идёт фраза
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.failures = 0;
    this.connect();
  }

  setupMessage() {
    const t = { languageCodes: this.opts.languageCodes || [] };
    if (this.features.mode) t.mode = this.opts.mode;
    if (this.features.vocabulary) t.customVocabulary = this.opts.vocabulary;
    return {
      setup: {
        model: `models/${this.opts.model}`,
        generationConfig: { responseModalities: ['TEXT'] },
        inputAudioTranscription: t,
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
      },
    };
  }

  connect() {
    const url = process.env.GEMINI_URL || `${URL_BASE}?key=${encodeURIComponent(this.opts.key)}`;
    const ws = new WebSocket(url);
    const conn = { ws, ready: false, queue: [], openedAt: Date.now(), draining: false };
    const old = this.conn;
    this.conn = conn;

    ws.on('open', () => ws.send(JSON.stringify(this.setupMessage())));

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.setupComplete) {
        conn.ready = true;
        this.failures = 0;
        if (!old) this.emit('ready');
        conn.queue.forEach((x) => ws.send(x));
        conn.queue = [];
        // старое соединение ещё немного слушаем: вдруг последняя фраза не пришла
        if (old) { old.draining = true; setTimeout(() => old.ws.close(), 5000); }
        return;
      }
      const sc = m.serverContent;
      if (process.env.DEBUG_STT && sc) console.log('[gemini]', JSON.stringify(sc).slice(0, 300));
      if (sc?.interimInputTranscription?.text !== undefined) this.emit('interim', sc.interimInputTranscription.text);
      if (sc?.inputTranscription?.text) this.emit('final', sc.inputTranscription.text);
      if (m.goAway) {
        // сервер предупредил, что скоро закроет соединение
        if (conn === this.conn) this.rotate(true);
      }
      if (m.error) console.error('Gemini:', JSON.stringify(m.error).slice(0, 300));
    });

    ws.on('close', (code, reasonBuf) => {
      const reason = reasonBuf?.toString() || '';
      if (conn !== this.conn || this.closed) return; // это старое соединение или мы закрыли сами
      if (!conn.ready && code === 1006 && ++this.failures <= 3) {
        // Нет связи (интернет моргнул) — пробуем ещё раз
        console.warn(`Gemini: нет связи, пробую ещё раз (${this.failures}/3)…`);
        return setTimeout(() => { if (!this.closed) this.connect(); }, 1000 * this.failures);
      }
      if (!conn.ready) {
        // Сервер не принял настройки. Пробуем попроще, а не сдаёмся.
        console.warn(`Gemini отказал при подключении: ${code} ${reason}`);
        if (this.features.vocabulary && /vocab|custom/i.test(reason + ' ' + code)) {
          this.features.vocabulary = false;
          console.warn('Пробую без подсказок из keyterms.txt…');
          return this.connect();
        }
        if (this.features.mode && /mode|invalid|unknown/i.test(reason)) {
          this.features.mode = false;
          console.warn('Пробую без режима SMART…');
          return this.connect();
        }
        if (this.features.vocabulary) { this.features.vocabulary = false; return this.connect(); }
        this.emit('fatal', explain(code, reason));
        return;
      }
      // Обрыв посреди разговора — переподключаемся
      if (++this.failures > 5) return this.emit('fatal', explain(code, reason));
      console.warn(`Gemini: соединение прервано (${code} ${reason}), переподключаюсь…`);
      setTimeout(() => { if (!this.closed) { this.connect(); if (this.active) this.send({ realtimeInput: { activityStart: {} } }); } }, 300 * this.failures);
    });

    ws.on('error', (err) => console.error('Gemini:', err.message));
  }

  send(obj) {
    const s = JSON.stringify(obj);
    const c = this.conn;
    if (c.ready && c.ws.readyState === WebSocket.OPEN) c.ws.send(s);
    else c.queue.push(s);
  }

  rotate(force = false) {
    if (this.closed) return;
    if (this.active && !force) { this.rotatePending = true; return; }
    if (this.active) this.activityEnd();
    this.rotatePending = false;
    this.connect();
  }

  activityStart() {
    const age = Date.now() - this.conn.openedAt;
    if (age > ROTATE_AFTER || this.rotatePending) this.rotate();
    this.active = true;
    this.send({ realtimeInput: { activityStart: {} } });
  }

  audio(int16) {
    if (!this.active) return;
    this.buf = Buffer.concat([this.buf, Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength)]);
    while (this.buf.length >= CHUNK) {
      this.sendAudio(this.buf.subarray(0, CHUNK));
      this.buf = this.buf.subarray(CHUNK);
    }
    if (Date.now() - this.conn.openedAt > FORCE_ROTATE) {
      this.activityEnd();
      this.rotate(true);
      this.activityStart();
    }
  }

  sendAudio(b) {
    this.send({ realtimeInput: { audio: { data: Buffer.from(b).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
  }

  // Граница фразы: закончить текущую и сразу начать следующую. Звук при
  // этом не прерывается, поэтому слова на стыке не теряются.
  boundary() {
    if (!this.active) return this.activityStart();
    this.activityEnd();
    this.activityStart();
  }

  activityEnd() {
    if (!this.active) return;
    if (this.buf.length) { this.sendAudio(this.buf); this.buf = Buffer.alloc(0); }
    this.active = false;
    this.send({ realtimeInput: { activityEnd: {} } });
  }

  close() {
    this.closed = true;
    try { this.activityEnd(); } catch {}
    const ws = this.conn?.ws;
    setTimeout(() => ws?.close(), 3000); // даём дойти последней фразе
  }
}

function explain(code, reason) {
  const r = reason.toLowerCase();
  if (/api key|api_key|permission|unauth|401|403/.test(r)) return `неверный или неподходящий GEMINI_API_KEY (${reason})`;
  if (/not found|not supported|model/.test(r)) return `модель не найдена: проверьте GEMINI_MODEL в .env (${reason})`;
  if (/quota|exhaust|429|rate/.test(r)) return `исчерпан лимит запросов Gemini (${reason})`;
  return `Gemini закрыл соединение: ${code} ${reason}`;
}
