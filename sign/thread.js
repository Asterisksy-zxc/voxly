// Voxly — sign/thread.js
// Поток с моделью жестов (worker_threads внутри процесса process.js).
// Модель считает ~0,45 с и всё это время держит свой поток. Поэтому она живёт
// отдельно: основной поток процесса тем временем принимает и распаковывает
// кадры камеры, и модель всегда получает самые свежие.
// Вход: {id, pixels} — 32 кадра RGB 224×224 подряд; ответ: {id, logits, ms}.

import { parentPort, workerData } from 'worker_threads';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-node');
const { model, threads, T, SIDE } = workerData;
const PIX = SIDE * SIDE;

const session = await ort.InferenceSession.create(model, {
  intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all',
});
const inputName = session.inputNames[0];
const input = new Float32Array(3 * T * PIX);
parentPort.postMessage({ type: 'ready' });

parentPort.on('message', async ({ id, pixels }) => {
  try {
    // кадры RGB (t, h, w, c) → вход модели (1, c, t, h, w), яркость 0…1
    for (let t = 0; t < T; t++) {
      const base = t * PIX * 3;
      const r = t * PIX, g = (T + t) * PIX, b = (2 * T + t) * PIX;
      for (let i = 0, j = base; i < PIX; i++, j += 3) {
        input[r + i] = pixels[j] / 255;
        input[g + i] = pixels[j + 1] / 255;
        input[b + i] = pixels[j + 2] / 255;
      }
    }
    const t0 = performance.now();
    const out = await session.run({ [inputName]: new ort.Tensor('float32', input, [1, 3, T, SIDE, SIDE]) });
    const logits = Float32Array.from(out[session.outputNames[0]].data);
    parentPort.postMessage({ id, logits, ms: Math.round(performance.now() - t0) }, [logits.buffer]);
  } catch (err) {
    parentPort.postMessage({ id, error: String(err?.message || err) });
  }
});
