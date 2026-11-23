// Voxly — sign/model.js
// Модель жестов easy_sign: скачать файлы, прочитать список жестов и словарь,
// запустить модель в отдельном потоке (thread.js) и отдавать ей окна кадров.
//
// Модель: easy_sign (S3D) от ai-forever (Сбер) — 1598 жестов РЖЯ, обучена на
// ~180 000 видео, лицензия CC BY-SA 4.0. Скачивается один раз (39 МБ).
// На вход — 32 кадра 224×224 (~1,07 с при 30 к/с), на выход — 1599 чисел:
// насколько окно похоже на каждый жест и на «ничего не показано» (no).

import { existsSync, mkdirSync, renameSync, createWriteStream, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { cpus } from 'os';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { Worker } from 'worker_threads';
import { log } from '../log.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS_DIR = join(ROOT, 'models');
// Базовый словарь общий с сайтом: там же образцы жестов для показа
const VOCAB_FILE = join(ROOT, 'public', 'sign', 'vocab.json');
// Ссылки на конкретную версию: если автор обновит модель, у нас ничего не сломается
const HF = 'https://huggingface.co/maximazzik/easy_sign/resolve/3185349db1537cde90f5fd8ac3d85da9f7373cab';
export const SIGN_FILES = {
  model: { file: 'easy_sign_S3D.onnx', url: `${HF}/S3D.onnx` },
  classes: { file: 'easy_sign_classes.txt', url: `${HF}/RSL_class_list.txt` },
};

export const T = 32;          // кадров в окне
export const SIDE = 224;      // сторона кадра
export const PIX = SIDE * SIDE;
const THREADS = Math.max(1, Math.min(4, Number(process.env.SIGN_THREADS) || Math.floor(cpus().length / 2) || 1));

// Скачать модель и список жестов, если их ещё нет (npm run models делает это заранее)
export async function ensureSignModel() {
  if (!existsSync(MODELS_DIR)) mkdirSync(MODELS_DIR, { recursive: true });
  for (const m of Object.values(SIGN_FILES)) {
    const path = join(MODELS_DIR, m.file);
    if (existsSync(path)) continue;
    console.log(`Скачиваю модель жестов ${m.file} (один раз)…`);
    const res = await fetch(m.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`не удалось скачать ${m.url}: HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(path + '.part'));
    renameSync(path + '.part', path);
  }
}

// Загруженная модель: {labels, NO, basicIds, wordOf(id), infer(frames)}
let loading = null;
export function loadModel() {
  if (!loading) {
    loading = (async () => {
      await ensureSignModel();
      const labels = readFileSync(join(MODELS_DIR, SIGN_FILES.classes.file), 'utf8').split(/\r?\n/)
        .filter((l) => l.includes('\t')).map((l) => l.split('\t').slice(1).join('\t').trim());
      const index = new Map(labels.map((l, i) => [l, i]));
      const vocab = JSON.parse(readFileSync(VOCAB_FILE, 'utf8')).words;
      const basicIds = vocab.map((v) => index.get(v.label)).filter((i) => i !== undefined);
      if (basicIds.length !== vocab.length) log('жесты', 'в словаре есть слова, которых модель не знает');
      const byLabel = new Map(vocab.map((v) => [v.label, v.word]));
      const thread = await startThread();
      log('жесты', `модель готова: ${labels.length} жестов, базовый словарь ${basicIds.length}, потоков ${THREADS}`);

      // Распознавания идут по очереди: одна модель на весь сервер
      let queue = Promise.resolve();
      const infer = (frames) => {
        const job = queue.then(() => {
          const pixels = new Uint8Array(T * PIX * 3);
          for (let t = 0; t < T; t++) pixels.set(frames[t], t * PIX * 3);
          return thread.run(pixels);
        });
        queue = job.catch(() => {});
        return job;
      };
      return {
        labels,
        NO: labels.indexOf('no'),
        basicIds,
        // для словарных слов — как в словаре («понимать» → «понимаю»)
        wordOf: (id) => byLabel.get(labels[id]) ?? labels[id].replace(/\//g, ' / '),
        infer,
      };
    })().catch((err) => { loading = null; throw err; });
  }
  return loading;
}

// Модель в своём потоке: считает ~0,45 с и всё это время держит поток,
// а основной поток процесса тем временем принимает и распаковывает кадры
function startThread() {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./thread.js', import.meta.url), {
      workerData: { model: join(MODELS_DIR, SIGN_FILES.model.file), threads: THREADS, T, SIDE },
    });
    const waiting = new Map(); // id → {resolve, reject}
    let seq = 0, ready = false;
    const api = {
      run(pixels) {
        return new Promise((res, rej) => {
          const id = ++seq;
          waiting.set(id, { resolve: res, reject: rej });
          w.postMessage({ id, pixels }, [pixels.buffer]);
        });
      },
    };
    w.on('message', (m) => {
      if (m.type === 'ready') { ready = true; resolve(api); return; }
      const job = waiting.get(m.id);
      if (!job) return;
      waiting.delete(m.id);
      if (m.error) job.reject(new Error(m.error)); else job.resolve({ logits: m.logits, ms: m.ms });
    });
    const fail = (err) => {
      for (const job of waiting.values()) job.reject(err);
      waiting.clear();
      if (!ready) reject(err);
      else { log('жесты', 'поток модели остановился: ' + err.message); process.exit(1); } // host.js запустит процесс заново
    };
    w.on('error', fail);
    w.on('exit', (code) => fail(new Error('exit ' + code)));
  });
}
