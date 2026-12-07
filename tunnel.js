// Voxly — tunnel.js
// Запасной канал для хостингов, которые не пропускают WebSocket (nginx без
// заголовка Upgrade). Браузер (public/net.js) несколько раз в секунду шлёт
// накопленный звук или кадры обычным POST, а в ответе забирает сообщения сервера.
//
//   POST /api/tunnel/open/captions?lang=…&code=…  → {id}
//   POST /api/tunnel/send/<id>/<номер>            → {messages: [...], close?: {code, reason}}
//        тело: кадры подряд, [1 байт: 0 — текст, 1 — двоичный][4 байта: длина][данные]
//   POST /api/tunnel/close/<id>
//
// Для остального сервера TunnelSocket выглядит как обычное соединение ws.

import express from 'express';
import { EventEmitter } from 'events';
import { randomUUID } from 'crypto';
import { log } from './log.js';

const IDLE_MS = 15000;   // запросов нет столько — браузер пропал
const LINGER_MS = 15000; // сколько закрытое соединение ждёт, чтобы браузер узнал причину
const MAX_SOCKETS = 200;
const MAX_BODY = '1mb';

class TunnelSocket extends EventEmitter {
  readyState = 1; // как у WebSocket: 1 — открыто, 3 — закрыто
  out = [];
  closed = null;
  seq = 0;        // номер последнего принятого запроса
  reply = null;   // и ответ на него: браузер мог его не получить и повторить запрос
  seenAt = Date.now();

  send(data) { if (this.readyState === 1) this.out.push(String(data)); }
  close(code = 1005, reason = '') {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.closed = { code, reason };
    setImmediate(() => this.emit('close', code, Buffer.from(reason)));
  }
  terminate() { this.close(1006); }
}

// Тело запроса → [{binary, data}]; null — тело испорчено
function parseFrames(body) {
  const frames = [];
  for (let o = 0; o < body.length;) {
    if (o + 5 > body.length) return null;
    const binary = body[o] === 1, size = body.readUInt32LE(o + 1);
    o += 5;
    if (o + size > body.length) return null;
    frames.push({ binary, data: body.subarray(o, o + size) });
    o += size;
  }
  return frames;
}

// targets: {captions: WebSocketServer, sign: WebSocketServer}
export function attachTunnel(app, targets) {
  const sockets = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [id, s] of sockets) {
      if (s.readyState === 1) { if (now - s.seenAt > IDLE_MS) { s.terminate(); s.seenAt = now; } }
      else if (now - s.seenAt > LINGER_MS) sockets.delete(id);
    }
  }, 2000).unref();

  app.use('/api/tunnel', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.post('/api/tunnel/open/:name', (req, res) => {
    const name = req.params.name;
    if (!Object.hasOwn(targets, name)) return res.status(404).json({ error: 'no-target' });
    if (sockets.size >= MAX_SOCKETS) return res.status(503).json({ error: 'busy' });
    const id = randomUUID(), sock = new TunnelSocket();
    sockets.set(id, sock);
    const at = req.url.indexOf('?');
    targets[name].emit('connection', sock, { url: `/${name}${at < 0 ? '' : req.url.slice(at)}`, headers: req.headers });
    res.json({ id });
  });

  app.post('/api/tunnel/send/:id/:seq', express.raw({ type: () => true, limit: MAX_BODY }), (req, res) => {
    const sock = sockets.get(req.params.id), seq = Number(req.params.seq);
    if (!sock) return res.status(404).json({ error: 'no-socket' });
    sock.seenAt = Date.now();
    if (seq === sock.seq && sock.reply) return res.json(sock.reply); // повтор: данные уже приняты
    const frames = seq === sock.seq + 1 ? parseFrames(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)) : null;
    if (!frames) return res.status(400).json({ error: 'bad-request' });
    sock.seq = seq;
    for (const f of frames) {
      if (sock.readyState !== 1) break;
      try { sock.emit('message', f.data, f.binary); } catch (err) { log('ошибка', err?.stack || String(err)); }
    }
    sock.reply = { messages: sock.out, ...(sock.closed && { close: sock.closed }) };
    sock.out = [];
    res.json(sock.reply);
  });

  app.post('/api/tunnel/close/:id', (req, res) => {
    const sock = sockets.get(req.params.id);
    sockets.delete(req.params.id);
    sock?.close(1005);
    res.sendStatus(204);
  });
}
