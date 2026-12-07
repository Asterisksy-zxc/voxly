// Voxly — sign/session.js
// Одно подключение камеры: последние 32 кадра → модель → «слово показано».
//
// Сообщения от браузера: двоичные — кадр JPEG 224×224 (30 в секунду);
//   {type:'config', mode:'basic'|'all', custom:[{word, samples:[base64]}]}
//   {type:'record', word} — следующее окно сохранить как образец своего жеста
//   {type:'reset'}        — начать с чистого листа
// Ответы: guess (каждое распознавание: три лучших слова), sign (слово засчитано),
// sample (отпечаток для своего жеста), error.
//
// Видео никуда не сохраняется: в памяти только последние 32 кадра.

import { createRequire } from 'module';
import { T, SIDE } from './model.js';
import { log } from '../log.js';

const require = createRequire(import.meta.url);
const jpeg = require('jpeg-js');

const STRIDE = 8; // распознавать не чаще, чем раз в 8 новых кадров

// Когда слово считается показанным: одно окно с вероятностью от HI или два окна
// подряд с одним словом от LO. Подобрано на 645 видео Slovo (docs/sign-language.md):
// 0,5/0,3 — 79 % жестов засчитаны верно, 4 % ошибок, на «чужие» жесты вне
// словаря срабатывает в 7 % случаев, на «ничего не показано» — ни разу.
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);
export const SP = {
  hi: num(process.env.SIGN_HI, 0.5),
  lo: num(process.env.SIGN_LO, 0.3),
  refractory: 24,      // кадров после слова, пока следующее не засчитывается (окна перекрываются)
  // Свои жесты: похожесть «отпечатка» окна на записанный образец (−1…1).
  // На видео Slovo один и тот же жест у РАЗНЫХ людей — в среднем 0,74, разные
  // жесты — 0,18 (выше 0,69 лишь 1 из 1000). У одного человека похожесть выше.
  customHi: num(process.env.SIGN_CUSTOM_HI, 0.75), // одно окно — точно он
  customLo: num(process.env.SIGN_CUSTOM_LO, 0.65), // …или два окна подряд
};

function softmax(z) {
  let m = -Infinity;
  for (const v of z) if (v > m) m = v;
  const p = new Float32Array(z.length);
  let s = 0;
  for (let i = 0; i < z.length; i++) s += (p[i] = Math.exp(z[i] - m));
  for (let i = 0; i < z.length; i++) p[i] /= s;
  return p;
}

// «Отпечаток» окна для своих жестов: ответ модели без среднего, длиной 1
export function embed(logits) {
  let mean = 0;
  for (const v of logits) mean += v;
  mean /= logits.length;
  const e = new Float32Array(logits.length);
  let n = 0;
  for (let i = 0; i < e.length; i++) { e[i] = logits[i] - mean; n += e[i] * e[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < e.length; i++) e[i] /= n;
  return e;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const toB64 = (f32) => Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength).toString('base64');
function fromB64(s, len) {
  const b = Buffer.from(String(s || ''), 'base64');
  if (b.length !== len * 4) return null;
  const f = new Float32Array(len);
  for (let i = 0; i < len; i++) f[i] = b.readFloatLE(i * 4);
  return f;
}

export class SignSession {
  // model — из loadModel(), send(msg) — ответ браузеру
  constructor(model, send) {
    this.model = model;
    this.send = send;
    this.frames = [];          // последние T кадров RGB
    this.total = 0;            // всего кадров с начала
    this.lastRun = -STRIDE;    // номер кадра, на котором было последнее распознавание
    this.busy = false;
    this.mode = 'basic';
    this.custom = [];          // [{word, samples: Float32Array[]}]
    this.prev = null;          // лучшее слово прошлого окна
    this.lastSign = { key: null, at: -1e9 };
    this.released = true;      // можно ли засчитать то же слово ещё раз
    this.recording = null;     // {word, from}
    this.closed = false;
    this.tickQueued = false;
    this.stats = { runs: 0, ms: 0, skipped: 0 };
  }

  config(msg) {
    if (msg.mode === 'all' || msg.mode === 'basic') this.mode = msg.mode;
    if (Array.isArray(msg.custom)) {
      const len = this.model.labels.length;
      this.custom = msg.custom.slice(0, 200).map((c) => ({
        word: String(c.word || '').trim().slice(0, 60),
        samples: (Array.isArray(c.samples) ? c.samples : []).slice(0, 10).map((s) => fromB64(s, len)).filter(Boolean).map(embed),
      })).filter((c) => c.word && c.samples.length);
    }
  }

  reset() {
    this.frames = [];
    this.prev = null;
    this.lastSign = { key: null, at: -1e9 };
    this.released = true;
    this.lastRun = this.total - STRIDE;
  }

  record(word) {
    // образец — окно, которое целиком снято после этой команды
    this.recording = { word: String(word || '').trim().slice(0, 60), from: this.total };
  }

  // Кадры могут прийти пачкой: сначала забираем все, а модель запускаем потом
  // (setImmediate) — на самых свежих 32. Пока модель занята, новые кадры просто
  // копятся в окне, и следующее распознавание берёт последние.
  frame(buf) {
    let img;
    try { img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 64 }); } catch { return; }
    if (img.width !== SIDE || img.height !== SIDE) return;
    this.frames.push(img.data);
    if (this.frames.length > T) this.frames.shift();
    this.total++;
    this.schedule();
  }

  schedule() {
    if (this.tickQueued) return;
    this.tickQueued = true;
    setImmediate(() => this.tick());
  }

  tick() {
    this.tickQueued = false;
    if (this.closed || this.frames.length < T || this.busy) return;
    const rec = this.recording && this.total - this.recording.from >= T;
    if (!rec && this.total - this.lastRun < STRIDE) return;
    this.stats.skipped += Math.max(0, this.total - this.lastRun - STRIDE);
    this.run(rec);
  }

  async run(isRecording) {
    this.busy = true;
    this.lastRun = this.total;
    const at = this.total;
    const rec = isRecording ? this.recording : null;
    if (rec) this.recording = null;
    try {
      const { logits, ms } = await this.model.infer(this.frames.slice());
      if (this.closed) return;
      this.stats.runs++; this.stats.ms += ms;
      if (rec) this.send({ type: 'sample', word: rec.word, vec: toB64(logits), top: this.top(softmax(logits), null, 3) });
      else this.decide(logits, at, ms);
    } catch (err) {
      log('жесты', 'ошибка распознавания: ' + (err?.message || err));
      this.send({ type: 'error', message: 'recognition-failed' });
    } finally {
      this.busy = false;
      this.schedule();
    }
  }

  // Лучшие слова окна: из словаря (или всех жестов) и из своих образцов
  top(p, e, k) {
    const { basicIds, NO, wordOf } = this.model;
    const out = [];
    const consider = (id) => {
      if (id === NO) return;
      const prob = p[id];
      if (out.length < k || prob > out[out.length - 1].p) {
        out.push({ key: 'm' + id, word: wordOf(id), p: prob });
        out.sort((a, b) => b.p - a.p);
        if (out.length > k) out.pop();
      }
    };
    if (this.mode === 'all') for (let id = 0; id < p.length; id++) consider(id);
    else for (const id of basicIds) consider(id);
    if (e) {
      for (const c of this.custom) {
        let best = -1;
        for (const s of c.samples) best = Math.max(best, dot(e, s));
        // похожесть 0,5…0,9 переводим в «вероятность» 0…1, чтобы сравнивать со словами модели
        const pseudo = Math.max(0, Math.min(1, (best - 0.5) / 0.4));
        out.push({ key: 'c' + c.word.toLowerCase(), word: c.word, p: pseudo, sim: best, custom: true });
      }
      out.sort((a, b) => b.p - a.p);
      out.length = Math.min(out.length, k);
    }
    return out;
  }

  decide(logits, at, ms) {
    const p = softmax(logits);
    const e = this.custom.length ? embed(logits) : null;
    const top = this.top(p, e, 3);
    const best = top[0];
    const idle = p[this.model.NO];
    this.send({ type: 'guess', top: top.map(({ word, p: prob, custom }) => ({ word, p: +prob.toFixed(3), custom: !!custom })), idle: +idle.toFixed(3), ms });
    if (!best) return;
    const strong = best.custom ? best.sim >= SP.customHi : best.p >= SP.hi;
    const okLo = (x) => (x.custom ? x.sim >= SP.customLo : x.p >= SP.lo);
    const steady = this.prev && this.prev.key === best.key && okLo(best) && okLo(this.prev);
    const better = best.p > idle; // «ничего не показано» не перевешивает
    this.prev = best;
    // То же слово ещё раз — только если между ними руки опускались или уверенно
    // показали другой жест: многие жесты сами состоят из повторов движения («идти»)
    if (!better || (best.key !== this.lastSign.key && strong)) this.released = true;
    if (!better || !(strong || steady)) return;
    // окна перекрываются: одно движение не засчитываем дважды
    if (at - this.lastSign.at < SP.refractory) return;
    if (best.key === this.lastSign.key && !this.released) return;
    this.lastSign = { key: best.key, at };
    this.released = false;
    this.prev = null;
    this.send({ type: 'sign', word: best.word, p: +best.p.toFixed(3), custom: !!best.custom, alts: top.slice(1).map((x) => x.word) });
  }

  close() {
    this.closed = true;
    this.frames = [];
    if (this.stats.runs) log('жесты', `сеанс закрыт: распознаваний ${this.stats.runs}, в среднем ${Math.round(this.stats.ms / this.stats.runs)} мс, кадров пропущено, пока модель думала: ${this.stats.skipped}`);
  }
}
