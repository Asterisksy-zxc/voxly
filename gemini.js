// Voxly — gemini.js
// Речь → текст через Gemini Live (gemini-3.5-transcribe-live).
//
// Звук разговора идёт в Gemini непрерывно, как есть. Где кончается фраза,
// решает сам Gemini (встроенный детектор речи): когда человек сделал паузу,
// он присылает готовый текст фразы с пунктуацией, а пока человек говорит —
// промежуточный. Раньше границы ставили мы сами по паузе 0,3 с, и Gemini
// получал обрывки по одному слову — на них он «додумывал» («окей», «всё
// понял») и рвал текст на куски с точками.
//
// Сессия Gemini живёт не дольше 10 минут, поэтому соединение незаметно
// меняется на новое сразу после очередной готовой фразы.
//
// События: ready, interim(text), final(text), fatal(why)

import { EventEmitter } from 'events';
import WebSocket from 'ws';
import { log } from './log.js';

const URL_BASE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const ROTATE_AFTER = 8 * 60 * 1000;   // сменить соединение после ближайшей готовой фразы
const FORCE_ROTATE = 9.5 * 60 * 1000; // сменить, даже если человек говорит
const CHUNK = 3200;                   // 100 мс звука, 16 кГц × 16 бит (так советует Google)

export class GeminiLive extends EventEmitter {
  // opts: {key, model, languageCodes, vocabulary, mode, silenceMs}
  constructor(opts) {
    super();
    this.opts = opts;
    this.features = { vocabulary: opts.vocabulary?.length > 0, mode: !!opts.mode };
    this.conn = null;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.failures = 0;
    this.lastFinalAt = 0;
    this.speaking = false; // есть промежуточный текст, которого ещё нет в готовом
    this.connect();
  }

  setupMessage() {
    const t = { languageCodes: this.opts.languageCodes || [] };
    if (this.features.mode) t.mode = this.opts.mode;
    if (this.features.vocabulary) t.customVocabulary = this.opts.vocabulary;
    const aad = { disabled: false };
    if (this.opts.silenceMs) aad.silenceDurationMs = this.opts.silenceMs;
    return {
      setup: {
        model: `models/${this.opts.model}`,
        generationConfig: { responseModalities: ['TEXT'] },
        inputAudioTranscription: t,
        realtimeInputConfig: { automaticActivityDetection: aad },
      },
    };
  }

  connect() {
    const url = process.env.GEMINI_URL || `${URL_BASE}?key=${encodeURIComponent(this.opts.key)}`;
    const ws = new WebSocket(url);
    const conn = { ws, ready: false, queue: [], openedAt: Date.now(), id: (this.connId = (this.connId || 0) + 1) };
    const old = this.conn;
    this.conn = conn;
    log('gemini', `соединение #${conn.id}${old ? ' (замена)' : ''}`);

    ws.on('open', () => ws.send(JSON.stringify(this.setupMessage())));

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.setupComplete) {
        conn.ready = true;
        this.failures = 0;
        if (!old) this.emit('ready');
        for (const x of conn.queue) ws.send(x);
        conn.queue = [];
        // старое соединение ещё немного слушаем: вдруг последняя фраза не пришла
        if (old) { try { old.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); } catch {} setTimeout(() => old.ws.close(), 4000); }
        return;
      }
      const sc = m.serverContent;
      if (sc) log('gemini', `#${conn.id} ${JSON.stringify(sc).slice(0, 400)}`, true);
      if (sc?.interimInputTranscription?.text !== undefined) {
        this.speaking = !!sc.interimInputTranscription.text;
        this.emit('interim', sc.interimInputTranscription.text);
      }
      if (sc?.inputTranscription?.text) {
        this.speaking = false;
        this.lastFinalAt = Date.now();
        this.emit('final', sc.inputTranscription.text);
        if (conn === this.conn && Date.now() - conn.openedAt > ROTATE_AFTER) this.rotate();
      }
      if (m.goAway) { log('gemini', `#${conn.id} goAway ${JSON.stringify(m.goAway)}`); if (conn === this.conn) this.rotate(); }
      if (m.error) log('gemini', `#${conn.id} ошибка ${JSON.stringify(m.error).slice(0, 300)}`);
    });

    ws.on('close', (code, reasonBuf) => {
      const reason = reasonBuf?.toString() || '';
      log('gemini', `#${conn.id} закрыто: ${code} ${reason}`);
      if (conn !== this.conn || this.closed) return; // старое соединение или закрыли сами
      if (!conn.ready && code === 1006 && ++this.failures <= 3) {
        log('gemini', `нет связи, пробую ещё раз (${this.failures}/3)`);
        return setTimeout(() => { if (!this.closed) this.connect(); }, 1000 * this.failures);
      }
      if (!conn.ready) {
        // Сервер не принял настройки — пробуем попроще, а не сдаёмся
        if (this.features.vocabulary) { this.features.vocabulary = false; log('gemini', 'пробую без keyterms.txt'); return this.connect(); }
        if (this.features.mode && /mode|invalid|unknown/i.test(reason)) { this.features.mode = false; log('gemini', 'пробую без SMART'); return this.connect(); }
        this.emit('fatal', explain(code, reason));
        return;
      }
      // Обрыв посреди разговора — переподключаемся, звук копится в очереди
      if (++this.failures > 5) return this.emit('fatal', explain(code, reason));
      setTimeout(() => { if (!this.closed) this.connect(); }, 300 * this.failures);
    });

    ws.on('error', (err) => log('gemini', `#${conn.id} ${err.message}`));
  }

  send(obj) {
    const s = JSON.stringify(obj);
    const c = this.conn;
    if (c.ready && c.ws.readyState === WebSocket.OPEN) c.ws.send(s);
    else if (c.queue.length < 400) c.queue.push(s); // ~40 с звука, пока нет связи
  }

  rotate() {
    if (this.closed) return;
    this.flushBuf();
    this.connect();
  }

  // Звук 16 кГц Int16 — как есть, без усиления
  audio(int16) {
    if (this.closed) return;
    this.buf = Buffer.concat([this.buf, Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength)]);
    while (this.buf.length >= CHUNK) {
      this.sendAudio(this.buf.subarray(0, CHUNK));
      this.buf = this.buf.subarray(CHUNK);
    }
    if (Date.now() - this.conn.openedAt > FORCE_ROTATE) this.rotate();
  }

  flushBuf() {
    if (this.buf.length) { this.sendAudio(this.buf); this.buf = Buffer.alloc(0); }
  }

  sendAudio(b) {
    this.send({ realtimeInput: { audio: { data: Buffer.from(b).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } });
  }

  // Микрофон выключили: попросить Gemini дописать то, что уже слышно
  end() {
    this.flushBuf();
    this.send({ realtimeInput: { audioStreamEnd: true } });
  }

  close() {
    if (this.closed) return;
    try { this.end(); } catch {}
    this.closed = true;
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
