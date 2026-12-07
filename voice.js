// Voxly — voice.js
// «Уши» программы. Работают на этом компьютере, без интернета.
//
//  1. Автоусиление: тихий или дальний голос поднимается до нормальной громкости.
//  2. Детектор речи (Silero VAD v5) решает, когда кто-то говорит. На текст
//     он не влияет: звук в Gemini идёт весь, без пропусков (server.js).
//  3. Разговор режется на фразы по коротким паузам и по смене голоса.
//  4. Для каждой фразы считается отпечаток голоса (CAM++, 192 числа).
//     Все отпечатки разговора заново группируются после каждой фразы, поэтому
//     ранние ошибки («один человек стал двумя») исправляются задним числом.
//  5. Голоса, которым дали имя, запоминаются в voices.json.

import { EventEmitter } from 'events';
import { createRequire } from 'module';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, createWriteStream, unlinkSync } from 'fs';
import { execFileSync } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import unbzip2 from 'unbzip2-stream';

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = join(HERE, 'models');
// DATA_DIR — где хранить voices.json (на Railway — подключённый диск /data); по умолчанию папка проекта
const DATA_DIR = process.env.DATA_DIR || HERE;
try { mkdirSync(DATA_DIR, { recursive: true }); } catch {}
const VOICES_FILE = join(DATA_DIR, 'voices.json');
const RATE = 16000;
const FRAME = 512; // 32 мс

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
export const MODELS = {
  vad: { file: 'silero_vad_v5.onnx', url: `${BASE}/asr-models/silero_vad_v5.onnx` },
  speaker: {
    file: '3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx',
    url: `${BASE}/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`,
  },
  // Модель, которая отмечает, где в последних секундах звучит какой голос —
  // по ней находим момент, когда собеседник перехватил слово без паузы
  segmentation: {
    file: 'sherpa-onnx-pyannote-segmentation-3-0/model.onnx',
    url: `${BASE}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2`,
    archive: true,
  },
};

// ---------- Настройки ----------
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);
// Значения подобраны на записях настоящих разговоров (в том числе с эхом,
// шумом и тихим микрофоном). Менять стоит только VOICE_MATCH и VAD_THRESHOLD.
export const P = {
  vadThreshold: num(process.env.VAD_THRESHOLD, 0.25), // ниже — слышит тише, но чаще принимает шум за речь
  pause: num(process.env.PAUSE, 0.3), // пауза, после которой фраза закрывается и её текст сразу уходит на расшифровку, с
  hold: num(process.env.HOLD, 3.0),       // после стольких секунд тишины разговор считается прерванным, с
  preroll: num(process.env.PREROLL, 1.0), // звук до срабатывания детектора, с
  maxPhrase: 12,       // длиннее фраза режется в ближайшем тихом месте
  agcTarget: 0.1,      // уровень, до которого поднимается громкость речи
  agcMax: 30,          // но не больше чем в 30 раз (~30 дБ)
  window: 1.5,         // окно для подсказки цвета, пока человек говорит, с
  hop: 0.5,            // как часто проверять смену голоса, с
  look: 5,             // сколько последних секунд смотрит детектор смены голоса
  local: 0.7,          // порог внутри этого детектора (как у sherpa-onnx)
  minTurn: 0.5,        // реплики короче этого смену голоса не вызывают
  same: num(process.env.VOICE_MATCH, 0.45), // похожесть голосов, выше которой это один человек
  minItem: 0.8,        // фразы короче — отпечаток ненадёжен, в группировке не участвуют
  knownMargin: 0.1,    // насколько увереннее нужно быть, чтобы узнать знакомого
  anchorTrust: num(process.env.ANCHOR_TRUST, 3), // когда у знакомого набралось столько секунд речи в разговоре, запас больше не нужен
  cannotPenalty: 0.3,  // «штраф» за склейку кусков, которые детектор счёл разными людьми
  minCluster: 3,       // секунд речи, чтобы маленькая группа точно считалась отдельным человеком
  smallSlack: 0.1,     // насколько менее похожую маленькую группу можно присоединить к большой
};

// ---------- Модели ----------
export async function ensureModels() {
  if (!existsSync(MODELS_DIR)) mkdirSync(MODELS_DIR, { recursive: true });
  for (const m of Object.values(MODELS)) {
    const path = join(MODELS_DIR, m.file);
    if (existsSync(path)) continue;
    console.log(`Скачиваю модель ${m.file} (один раз)…`);
    const res = await fetch(m.url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`не удалось скачать ${m.url}: HTTP ${res.status}`);
    const body = Readable.fromWeb(res.body);
    if (m.archive) {
      // .bz2 распаковываем сами: на хостинге программы bzip2 может не быть,
      // а без неё tar такие архивы не открывает. Обычный .tar открывает любой tar
      const tar = join(MODELS_DIR, 'download.tar');
      await pipeline(body, unbzip2(), createWriteStream(tar));
      // --no-same-owner: на хостинге под root нельзя назначить файлам владельца из архива
      execFileSync('tar', ['--no-same-owner', '-xf', 'download.tar'], { cwd: MODELS_DIR });
      unlinkSync(tar);
    } else {
      await pipeline(body, createWriteStream(path + '.part'));
      renameSync(path + '.part', path);
    }
  }
}

// Модели загружаются один раз на весь сервер, а не на каждый разговор:
// раньше каждое подключение держало свою копию (~60 МБ), и память закрытых
// разговоров освобождалась лишь когда-нибудь потом.
let sherpa, extractor, segmenter;
export function loadEngine() {
  if (extractor) return;
  sherpa = require('sherpa-onnx-node');
  // Один поток: на фразах в 1–3 с так быстрее, чем два, и второй поток
  // не «крутится» вхолостую, отнимая процессор у других разговоров
  extractor = new sherpa.SpeakerEmbeddingExtractor({ model: join(MODELS_DIR, MODELS.speaker.file), numThreads: 1, debug: false });
  // Детектор смены голоса не помнит прошлых вызовов — одна копия на всех
  segmenter = new sherpa.OfflineSpeakerDiarization({
    segmentation: { pyannote: { model: join(MODELS_DIR, MODELS.segmentation.file) }, numThreads: 1 },
    embedding: { model: join(MODELS_DIR, MODELS.speaker.file), numThreads: 1 },
    clustering: { numClusters: -1, threshold: P.local },
    minDurationOn: 0.1,
    minDurationOff: 0.1,
  });
}

// Детектор речи помнит, что звучало только что, поэтому у каждого разговора
// свой. После разговора он сбрасывается и достаётся следующему (~12 МБ каждый).
const spareVads = [];
function takeVad() {
  return spareVads.pop() || new sherpa.Vad({
    sileroVad: {
      model: join(MODELS_DIR, MODELS.vad.file),
      threshold: P.vadThreshold,
      minSilenceDuration: P.pause,
      minSpeechDuration: 0.1,
      windowSize: FRAME,
      maxSpeechDuration: 30,
    },
    sampleRate: RATE,
    numThreads: 1,
    debug: false,
  }, 60);
}

function embed(samples) {
  const s = extractor.createStream();
  s.acceptWaveform({ sampleRate: RATE, samples });
  s.inputFinished();
  // false — обычный буфер вместо внешнего: Electron (Voxly для Windows) внешние запрещает
  return normalize(Float32Array.from(extractor.compute(s, false)));
}
function normalize(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}
const cos = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };
function mean(list) { // [{e, w}] → нормированный взвешенный центр
  const c = new Float32Array(list[0].e.length);
  for (const { e, w } of list) for (let i = 0; i < c.length; i++) c[i] += e[i] * w;
  return normalize(c);
}

// ---------- Запомненные голоса ----------
function loadProfiles() {
  try {
    return JSON.parse(readFileSync(VOICES_FILE, 'utf8'))
      .filter((p) => p.name && Array.isArray(p.emb))
      .map((p) => ({ name: p.name, weight: p.weight || 5, emb: normalize(Float32Array.from(p.emb)) }));
  } catch {
    return [];
  }
}
function saveProfiles(list) {
  const data = list.map((p) => ({ name: p.name, weight: Math.round(p.weight * 10) / 10, updated: new Date().toISOString(), emb: Array.from(p.emb, (x) => Math.round(x * 1e5) / 1e5) }));
  writeFileSync(VOICES_FILE + '.tmp', JSON.stringify(data));
  renameSync(VOICES_FILE + '.tmp', VOICES_FILE);
}

// ---------- Кто есть кто ----------
// Каждая фраза (или её часть) — «элемент» с отпечатком голоса. После каждой
// новой фразы все элементы разговора группируются заново (агломеративная
// кластеризация). Номера говорящих при этом сохраняются: новая группа
// получает номер той старой, с которой у неё больше всего общего.
// События: speaker {id, name, known}, relabel [{item, speaker}]
export class SpeakerBook extends EventEmitter {
  constructor({ profiles = true } = {}) {
    super();
    this.items = [];     // {id, e, w, speaker, short}
    this.names = new Map(); // id говорящего → {name, profile}
    this.profiles = profiles ? loadProfiles() : [];
    this.nextSpeaker = 0;
    this.nextItem = 0;
    if (this.profiles.length) console.log(`Знакомые голоса: ${this.profiles.map((p) => p.name).join(', ')}`);
  }

  centroids() {
    const by = new Map();
    for (const it of this.items) if (!it.short && it.speaker !== null) { if (!by.has(it.speaker)) by.set(it.speaker, []); by.get(it.speaker).push(it); }
    for (const [id, info] of this.names) if (info.profile && !by.has(id)) by.set(id, [{ e: info.profile.emb, w: 4 }]);
    return [...by.entries()].map(([id, list]) => ({ id, c: mean(list.map((x) => ({ e: x.e, w: Math.min(x.w, 6) }))) }));
  }

  // Подсказка для цвета, пока человек ещё говорит
  peek(e) {
    let best = null;
    for (const { id, c } of this.centroids()) { const s = cos(e, c); if (!best || s > best.sim) best = { id, sim: s }; }
    return best && best.sim >= P.same ? best.id : null;
  }

  // Добавить фразу; возвращает номер говорящего
  // cannot — фраза, про которую точно известно, что это другой человек
  // (детектор смены голоса разрезал их на границе)
  add(e, seconds, prevSpeaker, cannot = null) {
    const it = { id: this.nextItem++, e, w: seconds, speaker: null, short: seconds < P.minItem, cannot: new Set() };
    if (cannot) { it.cannot.add(cannot.id); cannot.cannot.add(it.id); }
    this.items.push(it);
    this.recluster(prevSpeaker);
    return it;
  }

  recluster(prevSpeaker = null) {
    const long = this.items.filter((x) => !x.short).slice(-200);
    // Группы: сначала каждый элемент сам по себе; знакомые голоса — готовые «якоря»
    let groups = long.map((x) => ({ members: [x], anchor: null, e: x.e, w: Math.min(x.w, 6), ids: new Set([x.id]), cannot: new Set(x.cannot) }));
    for (const p of this.profiles) groups.push({ members: [], anchor: p, e: p.emb, w: 6, ids: new Set(), cannot: new Set() });
    const n = groups.length;
    const S = new Float32Array(n * n).fill(-2);
    const alive = new Uint8Array(n).fill(1);
    const can = (i, j) => !(groups[i].anchor && groups[j].anchor); // двух знакомых не склеиваем
    // Если в группах есть фразы, разрезанные на смене голоса, склеивать их можно
    // только при очень большой похожести
    const conflict = (a, b) => { for (const id of a.cannot) if (b.ids.has(id)) return true; return false; };
    // Узнать знакомого из прошлых разговоров можно только при уверенном сходстве:
    // чужое имя над репликой хуже, чем «Собеседник 3»
    // Запас нужен, только пока знакомый голос не прозвучал в этом разговоре:
    // отпечаток из voices.json записан другим микрофоном и в другой комнате.
    // Когда человек уже узнан и наговорил несколько секунд, его новые фразы
    // сравниваются как у всех — иначе он «распадается» на новых собеседников.
    const margin = (g) => (g.anchor && g.members.reduce((s, m) => s + Math.min(m.w, 6), 0) < P.anchorTrust ? P.knownMargin : 0);
    const link = (i, j) => (can(i, j) ? cos(groups[i].e, groups[j].e) - (conflict(groups[i], groups[j]) ? P.cannotPenalty : 0) - Math.max(margin(groups[i]), margin(groups[j])) : -2);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) S[i * n + j] = S[j * n + i] = link(i, j);
    // Слияние самых похожих групп, пока похожесть выше порога.
    // Похожесть групп — средняя похожесть их фраз попарно («средняя связь»):
    // у группы хранится среднее отпечатков БЕЗ нормировки, и cos(a.e, b.e)
    // равно средней похожести фраз из a и из b. Раньше среднее нормировалось,
    // и похожесть больших групп завышалась: у двух разных людей она
    // поднималась с 0,34 (по фразам) до 0,44–0,46 — к самому порогу, и
    // минуте на второй разговора все реплики «слипались» в одного человека.
    for (;;) {
      let bi = -1, bj = -1, bs = -2;
      for (let i = 0; i < n; i++) if (alive[i]) for (let j = i + 1; j < n; j++) if (alive[j] && S[i * n + j] > bs) { bs = S[i * n + j]; bi = i; bj = j; }
      if (bs < P.same) break;
      const a = groups[bi], b = groups[bj];
      const w = a.w + b.w;
      const e = new Float32Array(a.e.length);
      for (let k = 0; k < e.length; k++) e[k] = (a.e[k] * a.w + b.e[k] * b.w) / w;
      groups[bi] = { members: a.members.concat(b.members), anchor: a.anchor || b.anchor, e, w, ids: new Set([...a.ids, ...b.ids]), cannot: new Set([...a.cannot, ...b.cannot]) };
      alive[bj] = 0;
      for (let k = 0; k < n; k++) if (alive[k] && k !== bi) S[bi * n + k] = S[k * n + bi] = link(bi, k);
    }
    groups = groups.filter((g, i) => alive[i]);
    // Совсем маленькая группа (пара коротких фраз) — скорее всего, тот же
    // человек, сказавший что-то иначе. Присоединяем её к похожей большой.
    const big = groups.filter((g) => g.anchor || g.w >= P.minCluster);
    for (const g of groups) {
      if (g.anchor || g.w >= P.minCluster || !big.length) continue;
      let best = null;
      for (const b of big) { const x = cos(g.e, b.e) - (conflict(g, b) ? P.cannotPenalty : 0) - margin(b); if (!best || x > best.x) best = { x, b }; }
      if (best.x >= P.same - P.smallSlack) { best.b.members.push(...g.members); for (const id of g.ids) best.b.ids.add(id); for (const id of g.cannot) best.b.cannot.add(id); g.members = []; }
    }
    groups = groups.filter((g) => g.members.length);

    // Сохраняем номера: группа получает номер, с которым у неё больше всего общего
    const score = [];
    groups.forEach((g, gi) => {
      const votes = new Map();
      for (const m of g.members) if (m.speaker !== null) votes.set(m.speaker, (votes.get(m.speaker) || 0) + m.w);
      if (g.anchor) for (const [id, info] of this.names) if (info.profile === g.anchor) votes.set(id, (votes.get(id) || 0) + 1000);
      for (const [id, v] of votes) score.push({ gi, id, v });
    });
    score.sort((x, y) => y.v - x.v);
    const gid = new Map(), used = new Set();
    for (const { gi, id, v } of score) if (!gid.has(gi) && !used.has(id)) { gid.set(gi, id); used.add(id); }
    const changed = [];
    groups.forEach((g, gi) => {
      let id = gid.get(gi);
      if (id === undefined) {
        id = this.nextSpeaker++;
        this.names.set(id, { name: g.anchor?.name || null, profile: g.anchor || null });
        this.emit('speaker', this.info(id));
      } else if (g.anchor && !this.names.get(id)?.profile) {
        this.names.set(id, { name: g.anchor.name, profile: g.anchor });
        this.emit('speaker', this.info(id));
      }
      for (const m of g.members) if (m.speaker !== id) { if (m.speaker !== null) changed.push(m); m.speaker = id; }
    });

    // Короткие фразы — к ближайшему голосу; если никто не похож, к предыдущему говорящему
    const cents = this.centroids();
    for (const it of this.items.slice(-300)) {
      if (!it.short) continue;
      let best = null;
      for (const { id, c } of cents) { const s = cos(it.e, c); if (!best || s > best.sim) best = { id, sim: s }; }
      // Если похожего голоса нет — к прежнему или предыдущему говорящему, но только
      // если он ещё существует. Иначе короткие «ох», «да» так и оставались
      // отдельным несуществующим собеседником, созданным в первые секунды.
      const alive = (x) => (x !== null && x !== undefined && cents.some((c) => c.id === x) ? x : null);
      let id = best && best.sim >= P.same * 0.75 ? best.id : (alive(it.speaker) ?? alive(prevSpeaker) ?? best?.id ?? it.speaker ?? prevSpeaker ?? null);
      if (id === null) { id = this.nextSpeaker++; this.names.set(id, { name: null, profile: null }); this.emit('speaker', this.info(id)); }
      if (it.speaker !== id) { if (it.speaker !== null) changed.push(it); it.speaker = id; }
    }
    if (changed.length) this.emit('relabel', changed.map((m) => ({ item: m.id, speaker: m.speaker })));
  }

  info(id) {
    const n = this.names.get(id) || {};
    return { id, name: n.name || null, known: !!n.profile };
  }

  // Человеку дали имя — запоминаем голос насовсем
  rename(id, name) {
    name = String(name || '').trim().slice(0, 60);
    const mine = this.items.filter((x) => x.speaker === id && !x.short);
    if (!name) return;
    const info = this.names.get(id) || { name: null, profile: null };
    let p = info.profile || this.profiles.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const e = mine.length ? mean(mine.map((x) => ({ e: x.e, w: Math.min(x.w, 6) }))) : p?.emb;
    if (!e) return;
    if (!p) { p = { name, emb: e, weight: 0 }; this.profiles.push(p); }
    p.name = name;
    p.emb = e;
    p.weight = mine.reduce((s, x) => s + x.w, 0);
    this.names.set(id, { name, profile: p });
    saveProfiles(this.profiles);
    console.log(`Голос «${name}» запомнен (voices.json)`);
    this.emit('speaker', this.info(id));
  }

  forget(id) {
    const info = this.names.get(id);
    if (!info?.profile) return;
    this.profiles = this.profiles.filter((p) => p !== info.profile);
    saveProfiles(this.profiles);
    console.log(`Голос «${info.profile.name}» забыт`);
    this.names.set(id, { name: null, profile: null });
    this.emit('speaker', this.info(id));
  }

  // В конце разговора уточняем отпечатки знакомых
  close() {
    let dirty = false;
    for (const [id, info] of this.names) {
      if (!info.profile) continue;
      const mine = this.items.filter((x) => x.speaker === id && !x.short);
      const sec = mine.reduce((s, x) => s + x.w, 0);
      if (sec < 5) continue;
      info.profile.emb = mean(mine.map((x) => ({ e: x.e, w: Math.min(x.w, 6) })));
      info.profile.weight = sec;
      dirty = true;
    }
    if (dirty) saveProfiles(this.profiles);
  }
}

// ---------- Поток звука одного подключения ----------
// События:
//   open               — началась речь
//   cut  seg           — граница фразы (пауза, смена голоса, слишком длинная фраза)
//   close seg          — наступила тишина
//   hint id            — пока человек говорит, похоже, что это id
// seg = {id, start, end, speech, parts: [{item, start, end, speaker}]}
//   время в секундах от начала; speech — сколько в фразе речи;
//   parts — куски фразы с разными голосами (обычно один)
export class VoiceTracker extends EventEmitter {
  constructor({ book }) {
    super();
    this.book = book;
    this.pause = P.pause;
    this.vad = takeVad();
    this.pending = new Float32Array(0);
    this.ring = [];              // последние кадры до начала речи
    this.total = 0;              // обработано сэмплов
    this.levels = [];            // громкость кадров за 3 с — для автоусиления
    this.gain = 1;
    this.streaming = false;
    this.seg = null;
    this.speaking = false;
    this.lastSpeech = -1e9;
    this.nextSeg = 0;
    this.lastSpeaker = null;
    this.lastItem = null;
  }

  // Int16 little-endian 16 кГц моно
  push(buf) {
    if (!this.vad) return; // разговор уже закрыт
    const n = buf.length >> 1;
    const f = new Float32Array(this.pending.length + n);
    f.set(this.pending);
    for (let i = 0; i < n; i++) f[this.pending.length + i] = buf.readInt16LE(i * 2) / 32768;
    let off = 0;
    for (; off + FRAME <= f.length; off += FRAME) this.frame(f.slice(off, off + FRAME));
    this.pending = f.slice(off);
  }

  // Автоусиление: держим громкость речи на ровном уровне, не больше чем в 30 раз
  agc(x) {
    let e = 0;
    for (const v of x) e += v * v;
    e = Math.sqrt(e / x.length);
    this.levels.push(e);
    if (this.levels.length > 94) this.levels.shift();
    const p90 = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length * 0.9)];
    const target = Math.min(P.agcMax, Math.max(1, P.agcTarget / Math.max(p90, 1e-4)));
    this.gain += (target - this.gain) * (target < this.gain ? 0.3 : 0.05);
    const out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) { const v = x[i] * this.gain; out[i] = v > 0.9 || v < -0.9 ? Math.tanh(v) : v; }
    return out;
  }

  frame(raw) {
    const x = this.agc(raw);
    this.vad.acceptWaveform(x);
    while (!this.vad.isEmpty()) this.vad.pop();
    const speaking = this.vad.isDetected();
    const t = this.total; // начало кадра, в сэмплах
    this.total += FRAME;

    if (speaking) this.lastSpeech = this.total;
    if (speaking && !this.streaming) this.openStream(t);

    if (this.streaming) {
      this.addAudio(x, t);
      const seg = this.seg;
      if (speaking && !this.speaking) seg.spans.push([Math.max(seg.start, t - 0.25 * RATE), null]); // детектор срабатывает с опозданием
      if (!speaking && this.speaking) {
        const last = seg.spans[seg.spans.length - 1];
        if (last && last[1] === null) last[1] = Math.max(last[0], this.total - this.pause * RATE);
        this.cut('pause'); // пауза — граница фразы
      } else if (speaking) {
        this.checkChange();
        if (this.total - seg.start > P.maxPhrase * RATE && this.quietNow()) this.cut('long');
      } else if (this.total - this.lastSpeech > P.hold * RATE) {
        this.closeStream();
      }
    } else {
      this.ring.push(x);
      if (this.ring.length > Math.round(P.preroll * RATE / FRAME)) this.ring.shift();
    }
    this.speaking = speaking;
  }

  openStream(t) {
    this.streaming = true;
    const pre = this.ring.splice(0);
    this.newSeg(t - pre.length * FRAME);
    this.emit('open', { t: this.seg.start / RATE });
    let tt = this.seg.start;
    for (const x of pre) { this.addAudio(x, tt); tt += FRAME; }
  }

  newSeg(start) {
    this.seg = { id: ++this.nextSeg, start, chunks: [], length: 0, spans: [], checked: 0, splitAt: null, hint: null };
  }

  addAudio(x) {
    this.seg.chunks.push(x);
    this.seg.length += x.length;
  }

  // Кадр достаточно тихий, чтобы резать длинную фразу
  quietNow() {
    const n = this.levels.length;
    const cur = this.levels[n - 1];
    const sorted = [...this.levels].sort((a, b) => a - b);
    return cur <= sorted[Math.floor(n * 0.3)] || this.total - this.seg.start > (P.maxPhrase + 4) * RATE;
  }

  samples(seg, from, to) {
    from = Math.max(0, Math.round(from)); to = Math.min(seg.length, Math.round(to));
    const out = new Float32Array(Math.max(0, to - from));
    let pos = 0;
    for (const c of seg.chunks) {
      const a = Math.max(from - pos, 0), b = Math.min(to - pos, c.length);
      if (b > a) out.set(c.subarray(a, b), pos + a - from);
      pos += c.length;
      if (pos >= to) break;
    }
    return out;
  }

  // Только речь фразы (без тишины), в пределах [from, to) относительно начала
  speechOf(seg, from = 0, to = seg.length) {
    const spans = seg.spans.map(([a, b]) => [Math.max(a - seg.start, from), Math.min((b ?? this.total) - seg.start, to)]).filter(([a, b]) => b > a);
    if (!spans.length) return new Float32Array(0); // тишина: отпечаток не считаем
    const parts = spans.map(([a, b]) => this.samples(seg, a, b));
    const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // Сменился ли голос посреди фразы (собеседник ответил без паузы)?
  // Модель сегментации размечает последние секунды по голосам; если в них
  // один голос сменился другим и новый звучит до сих пор — режем фразу.
  checkChange() {
    const seg = this.seg, len = seg.length;
    if (len - seg.checked < P.hop * RATE) return;
    seg.checked = len;
    const from = seg.splitAt ?? 0;
    if (len - from < 1.5 * RATE) return;

    if (len - (seg.hinted || 0) >= RATE && len >= P.window * RATE) {
      seg.hinted = len;
      const hint = this.book.peek(embed(this.samples(seg, len - P.window * RATE, len)));
      if (hint !== null && hint !== seg.hint) { seg.hint = hint; this.emit('hint', hint); }
    }

    const a = Math.max(from, len - P.look * RATE);
    const turns = segmenter.process(this.samples(seg, a, len)).map((t) => ({ s: a + t.start * RATE, e: a + t.end * RATE, k: t.speaker }));
    if (turns.length < 2) return;
    // последний говорящий: тот, кто звучит в самом конце окна
    const tail = turns.filter((t) => t.e > len - 0.3 * RATE).sort((x, y) => y.e - x.e)[0];
    if (!tail) return;
    const start = Math.min(...turns.filter((t) => t.k === tail.k && t.e > tail.s - 0.3 * RATE).map((t) => t.s));
    const before = turns.filter((t) => t.k !== tail.k && t.s < start);
    const beforeSec = before.reduce((s, t) => s + Math.min(t.e, start) - t.s, 0) / RATE;
    if (beforeSec < P.minTurn || (len - start) / RATE < P.minTurn || start - from < P.minTurn * RATE) return;
    seg.splitAt = Math.round(start);
    this.cut('change');
  }

  // Граница фразы (для определения голоса).
  cut(reason) {
    const seg = this.seg;
    const end = this.total;
    this.finish(seg, end);
    this.newSeg(end);
    if (reason !== 'pause') this.seg.spans.push([end, null]); // человек продолжает говорить
    this.emit('cut', seg, reason);
  }

  closeStream() {
    const seg = this.seg;
    this.finish(seg, this.total);
    this.streaming = false;
    this.seg = null;
    this.emit('close', seg);
  }

  finish(seg, end) {
    const last = seg.spans[seg.spans.length - 1];
    if (last && last[1] === null) last[1] = end;
    const speech = seg.spans.reduce((s, [a, b]) => s + (b - a), 0) / RATE;
    seg.end = end;
    seg.speech = speech;
    const cuts = seg.splitAt ? [[0, seg.splitAt], [seg.splitAt, seg.length]] : [[0, seg.length]];
    seg.parts = [];
    for (const [a, b] of cuts) {
      const x = this.speechOf(seg, a, b);
      const sec = Math.min(x.length / RATE, (b - a) / RATE);
      if (sec < 0.25) {
        if (!seg.parts.length) {
          // Слишком мало речи для отпечатка — это тот же человек, что говорил перед этим.
          // Номер берётся у его фразы, поэтому после перегруппировки он тоже обновится.
          const follow = this.lastItem;
          seg.parts.push({ item: follow ? follow.id : null, start: (seg.start + a) / RATE, end: (seg.start + b) / RATE, get speaker() { return follow ? follow.speaker : null; }, seconds: sec, ref: null });
        }
        else seg.parts[seg.parts.length - 1].end = (seg.start + b) / RATE;
        continue;
      }
      const prev = seg.parts[seg.parts.length - 1]?.ref || null;
      const it = this.book.add(embed(x), sec, this.lastSpeaker, prev);
      // speaker читается из элемента: после перегруппировки он может измениться
      seg.parts.push({ item: it.id, start: (seg.start + a) / RATE, end: (seg.start + b) / RATE, get speaker() { return it.speaker; }, seconds: sec, ref: it });
      this.lastSpeaker = it.speaker;
      this.lastItem = it;
    }
    seg.start /= RATE;
    seg.end /= RATE;
    delete seg.chunks;
  }

  // Сколько речи уже прозвучало в текущей фразе, с
  speechNow() {
    const seg = this.seg;
    if (!seg) return 0;
    return seg.spans.reduce((s, [a, b]) => s + Math.max(0, (b ?? this.total) - a), 0) / RATE;
  }

  flush() {
    if (this.streaming) this.closeStream();
  }

  // Разговор закончен: детектор речи — следующему подключению
  release() {
    if (!this.vad) return;
    this.flush();
    this.vad.reset();
    spareVads.push(this.vad);
    this.vad = null;
  }
}
