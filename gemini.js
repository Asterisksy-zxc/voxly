// Voxly — gemini.js
// Речь → текст через Gemini Live (gemini-3.5-transcribe-live).
//
// Звук разговора идёт в Gemini непрерывно, как есть, одним потоком. Пока
// человек говорит, Gemini присылает промежуточный текст, а в конце фразы —
// готовый, с пунктуацией.
//
// Конец фразы подсказывает наш детектор речи (voice.js): как только человек
// замолчал (~0,35 с), server.js вызывает endPhrase() — Gemini получает
// audioStreamEnd и сразу дописывает фразу («hybrid VAD» из документации
// Google). Сам Gemini ждёт длинной паузы, и в живом разговоре с короткими
// паузами готовый текст приходил через 10–20 с — или только после «Стоп».
// Звук при этом не режется: подсказка лишь просит дописать уже услышанное
// (раньше фразы отправлялись обрывками, и Gemini «додумывал» слова).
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
  // opts: {key, model, languageCodes, vocabulary, mode}
  constructor(opts) {
    super();
    this.opts = opts;
    this.features = { vocabulary: opts.vocabulary?.length > 0, mode: !!opts.mode };
    this.conn = null;
    this.buf = Buffer.alloc(0);
    this.closed = false;
    this.failures = 0;
    this.quotaRetries = 0;
    this.lastFinalAt = 0;
    this.speaking = false; // есть промежуточный текст, которого ещё нет в готовом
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
        // Детектор речи Gemini включён: он находит начало речи. Конец фразы
        // подсказываем сами (endPhrase), а если не подсказали — найдёт он.
        realtimeInputConfig: { automaticActivityDetection: { disabled: false } },
      },
    };
  }

  connect() {
    const url = process.env.GEMINI_URL || `${URL_BASE}?key=${encodeURIComponent(this.opts.key)}`;
    const ws = new WebSocket(url);
    const old = this.conn;
    // Звук, который не успел уйти по прежнему соединению (оно оборвалось или
    // не открылось), уходит по новому — слова из паузы на переподключение не теряются
    const conn = { ws, ready: false, queue: old ? old.queue.splice(0) : [], openedAt: Date.now(), id: (this.connId = (this.connId || 0) + 1) };
    this.conn = conn;
    log('gemini', `соединение #${conn.id}${old ? ' (замена)' : ''}`);

    ws.on('open', () => ws.send(JSON.stringify(this.setupMessage())));

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.setupComplete) {
        conn.ready = true;
        this.failures = 0;
        this.quotaRetries = 0;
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
        // Лимит ключа (на бесплатном ключе — несколько разговоров одновременно):
        // предыдущий разговор мог ещё закрываться — пробуем через пару секунд
        if (QUOTA.test(reason)) {
          if (++this.quotaRetries <= 2) { log('gemini', `лимит ключа, пробую ещё раз (${this.quotaRetries}/2)`); return setTimeout(() => { if (!this.closed) this.connect(); }, 2500 * this.quotaRetries); }
          return this.emit('fatal', explain(code, reason));
        }
        // Сервер не принял настройки — пробуем попроще, а не сдаёмся
        if (this.features.vocabulary) { this.features.vocabulary = false; log('gemini', 'пробую без keyterms.txt'); return this.connect(); }
        if (this.features.mode && /mode|invalid|unknown/i.test(reason)) { this.features.mode = false; log('gemini', `пробую без режима ${this.opts.mode}`); return this.connect(); }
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

  // Наш детектор речи услышал паузу: попросить Gemini сразу прислать готовый
  // текст фразы. Звук после этого идёт дальше по тому же соединению.
  endPhrase() {
    if (this.closed) return;
    this.flushBuf();
    this.send({ realtimeInput: { audioStreamEnd: true } });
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

const QUOTA = /quota|exhaust|429|rate limit/i;

function explain(code, reason) {
  const r = reason.toLowerCase();
  if (QUOTA.test(r)) return 'превышен лимит ключа Gemini: слишком много разговоров одновременно или запросов за минуту. Подождите минуту; для постоянной работы включите оплату ключа в Google AI Studio';
  if (/api key|api_key|permission|unauth|401|403/.test(r)) return `неверный или неподходящий GEMINI_API_KEY (${reason})`;
  if (/not found|not supported|model/.test(r)) return `модель не найдена: проверьте GEMINI_MODEL в .env (${reason})`;
  return `Gemini закрыл соединение: ${code} ${reason}`;
}
