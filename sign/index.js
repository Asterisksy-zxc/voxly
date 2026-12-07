// Voxly — sign/index.js
// Раздел «Жесты» на сервере: подключается к server.js одной строкой.
//
//   камера ──WebSocket /sign: кадры JPEG 224×224, 30 в секунду──▶ host.js
//      ▲                                         └─ process.js (свой процесс)
//      │                                               ├─ session.js: окно 32 кадра → «слово показано»
//      │                                               └─ thread.js: модель easy_sign (onnxruntime)
//      └──── {guess} каждые ~0,5 с, {sign} — слово засчитано
//
//   POST /api/sign/phrase {words, code}  → {text}  — слова → предложение (speech.js)
//   POST /api/sign/speak  {text, code}   → audio/wav — голос Gemini
//
// Протокол один для сайта, будущих APK и EXE: приложению нужно только знать
// адрес сервера.

import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { openSign } from './host.js';
import { assemblePhrase, synthesize } from './speech.js';
import { log } from '../log.js';

export { ensureSignModel } from './model.js';

// app — express; codeOk(code) — проверка кода доступа; geminiKey — ключ (может быть пустым).
// Возвращает WebSocketServer для /sign — server.js направляет туда подключения.
export function attachSign(app, { codeOk, geminiKey }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 << 10 });

  wss.on('connection', (client, req) => {
    const q = new URL(req.url, 'http://localhost').searchParams;
    if (!codeOk(q.get('code'))) { client.close(4001, 'bad-code'); return; }
    const sess = openSign((msg) => {
      if (msg.type === 'fatal') {
        log('жесты', 'модель жестов недоступна: ' + (msg.message || ''));
        sess?.close();
        if (client.readyState === WebSocket.OPEN) client.close(4003, 'model');
        return;
      }
      if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(msg));
    });
    client.on('message', (data, isBinary) => {
      if (isBinary) { sess.frame(data); return; }
      let msg;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (msg.type === 'config') sess.config(msg);
      else if (msg.type === 'record') sess.record(msg.word);
      else if (msg.type === 'reset') sess.reset();
    });
    client.on('close', () => sess.close());
    client.on('error', (err) => log('жесты', 'ошибка соединения: ' + err.message));
  });

  const body = express.json({ limit: '8kb' });

  app.post('/api/sign/phrase', body, async (req, res) => {
    if (!codeOk(req.body?.code)) return res.status(401).json({ error: 'bad-code' });
    const words = (Array.isArray(req.body?.words) ? req.body.words : []).map((w) => String(w).trim().slice(0, 60)).filter(Boolean).slice(0, 30);
    res.json(await assemblePhrase(words, geminiKey));
  });

  app.post('/api/sign/speak', body, async (req, res) => {
    if (!codeOk(req.body?.code)) return res.status(401).json({ error: 'bad-code' });
    const text = String(req.body?.text || '').trim().slice(0, 400);
    if (!text || !geminiKey) return res.status(400).json({ error: 'no-text' });
    try {
      res.set('Content-Type', 'audio/wav').set('Cache-Control', 'no-store').send(await synthesize(text, geminiKey));
    } catch (err) {
      log('жесты', 'озвучка не удалась: ' + (err?.message || err));
      res.status(502).json({ error: 'tts' });
    }
  });

  return { wss };
}
