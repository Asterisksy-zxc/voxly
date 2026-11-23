// Voxly — sign/process.js
// Отдельный процесс для модели жестов (его запускает host.js). Здесь своя
// библиотека onnxruntime и тяжёлые вычисления: в одном процессе с моделями
// голоса (sherpa-onnx держит другую версию той же библиотеки) они мешали бы
// друг другу, а распознавание речи не должно тормозить из-за камеры.
// Сообщения от главного процесса: {op, id, …}; ответы: {id, msg}.

import { loadModel } from './model.js';
import { SignSession } from './session.js';

const sessions = new Map(); // id → {sess, early}
const reply = (id) => (msg) => { if (process.connected) process.send({ id, msg }); };

process.on('message', (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.op === 'open') {
    const item = { sess: null, early: [] };
    sessions.set(m.id, item);
    loadModel().then((model) => {
      if (sessions.get(m.id) !== item) return;
      item.sess = new SignSession(model, reply(m.id));
      for (const msg of item.early) item.sess.config(msg);
      reply(m.id)({ type: 'ready' });
    }, (err) => reply(m.id)({ type: 'fatal', message: String(err?.message || err) }));
    return;
  }
  const item = sessions.get(m.id);
  if (!item) return;
  if (m.op === 'close') { item.sess?.close(); sessions.delete(m.id); return; }
  if (m.op === 'config' && !item.sess) { item.early.push(m.msg); return; }
  const sess = item.sess;
  if (!sess) return; // модель ещё грузится — кадры не нужны
  if (m.op === 'config') sess.config(m.msg);
  else if (m.op === 'frame') sess.frame(m.buf);
  else if (m.op === 'record') sess.record(m.word);
  else if (m.op === 'reset') sess.reset();
});

// главный процесс закрылся — уходим и мы
process.on('disconnect', () => process.exit(0));
