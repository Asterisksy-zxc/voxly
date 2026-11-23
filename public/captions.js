// Voxly — captions.js
// Движок живых субтитров в браузере: микрофон → звук 16 кГц → сервер,
// а обратно — фразы с указанием, кто говорит.
//
// Логика перенесена из прежнего public/index.html (он остался как classic.html)
// без изменений: те же настройки микрофона (без шумодава и автоусиления
// браузера), тот же AudioWorklet с фильтром 7 кГц, тот же протокол /captions.
// Здесь только данные и звук — внешний вид рисует app.js.

import { t, locale } from './i18n.js';
import { wsUrl, accessCode, saveAccessCode } from './config.js';

/* ---------- Состояние ---------- */
const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind) { for (const fn of listeners) { try { fn(kind); } catch (err) { console.error(err); } } }

// Лента пересчитывается только когда что-то изменилось (новая фраза, имя,
// удаление), а не при каждом промежуточном слове: иначе с длинной историей
// страница начинала «тормозить» — сотни пересчётов в секунду.
let version = 0;
export function touch() { version++; }
function memo(fn) {
  let at = -1, value;
  return () => { if (at !== version) { value = fn(); at = version; } return value; };
}

export const state = {
  running: false,
  starting: false,
  finishing: false,     // микрофон выключен, дописываются последние слова
  status: '',           // строка состояния для человека
  error: false,         // status — ошибка
  level: 0,             // громкость микрофона 0..1 (для индикатора)
  quiet: false,         // долго почти тишина — возможно, не тот микрофон
  startedAt: null,      // когда началась текущая запись (Date.now())
  stoppedAt: null,
  live: { text: '', speaker: null }, // то, что говорится прямо сейчас
};

let ws, stream, audioCtx, waveAnalyser, worklet, sink, timbre, wakeLock, workletUrl;
const waveBuf = new Float32Array(512);

// Переподключение: если связь с сервером оборвалась посреди разговора
// (Wi-Fi, перезапуск сервера), микрофон не выключается — звук копится и уходит
// на новое соединение, как только оно откроется. Фраза, которую сервер не
// успел дописать до обрыва, отправляется ещё раз — с паузы после последней
// готовой фразы, поэтому слова не теряются и не повторяются.
const CHUNK_SEC = 512 / 16000;               // один кусок звука от AudioWorklet
const KEEP = Math.round(12 / CHUNK_SEC);     // помним/копим не больше ~12 с звука
// Звук перестал уходить: в очереди браузера больше ~5 с (32 КБ/с). При обрыве
// Wi-Fi соединение часто не закрывается само ещё десятки секунд — считаем его
// оборванным сразу и переподключаемся
const STALL_BYTES = 5 * 32000;
// Сервер шлёт «пульс» раз в 2 с; если от него ничего нет 8 с — связь оборвалась
const SILENT_MS = 8000;
const RETRY_DELAYS = [500, 1000, 2000, 3000, 5000, 5000, 5000, 5000]; // ~26 с попыток
let backlog = [];   // звук, который ещё предстоит отправить: {i, data}
let sent = [];      // последние отправленные куски звука: {i, data}
let captured = 0;   // сколько кусков звука записано с начала записи
let confirmed = 0;  // номер куска звука, до которого текст уже пришёл готовым
let retries = 0;
let retryTimer = 0;

// Громкость прямо сейчас (0…1) — для волны на панели записи, 60 раз в секунду
export function liveLevel() {
  if (!waveAnalyser || !state.running) return 0;
  waveAnalyser.getFloatTimeDomainData(waveBuf);
  let e = 0;
  for (const v of waveBuf) e += v * v;
  return Math.min(1, Math.sqrt(Math.sqrt(e / waveBuf.length)) * 2.2);
}

// Громкость прямо сейчас в дБ (тишина ≈ −60, речь у микрофона ≈ −25…−15) —
// для эквалайзера: у столбиков нужен честный диапазон, а не сжатый
export function liveDb() {
  if (!waveAnalyser || !state.running) return -120;
  waveAnalyser.getFloatTimeDomainData(waveBuf);
  let e = 0;
  for (const v of waveBuf) e += v * v;
  return 10 * Math.log10(e / waveBuf.length + 1e-12);
}
let samples = [];            // замеры голоса раз в 100 мс: {t, f0, rms, centroid, high}
export const speakers = new Map();  // номер → {name, known, manual, auto}
export const segs = new Map();      // фразы от сервера: id → {parts, stats, at}
export const order = [];            // порядок фраз

/* ---------- Тембр голоса ---------- */
// Высота тона, окраска и громкость считаются в отдельном потоке
// (timbre-worker.js): звук идёт туда прямо из звукового узла, мимо страницы
// и мимо распознавания речи. Здесь — только описание словами.
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

// Замеры за время одной реплики
/* ---------- Радиус распознавания ---------- */
// Один микрофон не знает расстояния, но чем дальше человек, тем тише его голос
// доходит до микрофона (шумоподавление и автоусиление браузера выключены).
// У каждой реплики есть громкость голоса (lvl, дБ); тише порога — «издалека»,
// такая речь не показывается. В Gemini звук идёт весь, как раньше, — текст не
// рвётся, а скрытое снова видно, если выбрать «Вся комната».
export const toDb = (rms) => (rms > 0 ? Math.round(20 * Math.log10(rms) * 10) / 10 : -120);
const pct = (arr, q) => { const v = [...arr].sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(v.length * q))]; };
let radiusDb = null; // null — вся комната
let farCount = 0;
export function setRadius(db) {
  const next = Number.isFinite(db) ? db : null;
  if (next === radiusDb) return;
  radiusDb = next;
  touch();
  emit('transcript');
}
export const isFar = (st) => radiusDb !== null && !!st && Number.isFinite(st.lvl) && st.lvl < radiusDb;
export const farHidden = () => { pieces(); return farCount; };
// Громкость голоса по кускам по 100 мс: берём звонкие (с высотой тона) и громкие
function voiceLevel(win) {
  const voiced = win.filter((s) => s.f0 && s.rms >= 0.01);
  const use = voiced.length >= 2 ? voiced : win.filter((s) => s.rms >= 0.01);
  if (use.length) return toDb(pct(use.map((s) => s.rms), 0.75));
  return win.length ? toDb(Math.max(...win.map((s) => s.rms))) : undefined;
}
// Говорит ли кто-то близко прямо сейчас (для строки «сейчас»)
export function nearNow() {
  if (radiusDb === null || !samples.length) return true;
  const last = samples[samples.length - 1].t;
  const lvl = voiceLevel(samples.filter((s) => s.t >= last - 1.2));
  return lvl === undefined || lvl >= radiusDb;
}

function measure(start, end) {
  const win = samples.filter((s) => s.t >= start - 0.1 && s.t <= end + 0.1);
  const loud = win.filter((s) => s.rms >= 0.01);
  // округляем: так история в браузере в разы меньше и сохраняется быстрее
  return {
    pitches: win.filter((s) => s.f0).map((s) => Math.round(s.f0)),
    centroids: win.filter((s) => s.f0 && s.centroid).map((s) => Math.round(s.centroid)),
    highs: win.filter((s) => s.f0 && s.high).map((s) => Math.round(s.high * 1000) / 1000),
    rms: loud.length ? Math.round(loud.reduce((a, s) => a + s.rms, 0) / loud.length * 1e5) / 1e5 : 0,
    lvl: voiceLevel(win),
  };
}

export function describeVoice(stats) {
  const pitches = stats.flatMap((s) => s.pitches || []);
  if (pitches.length < 15) return t('голос определяется…');
  const f0 = median(pitches);
  const height = f0 < 150 ? t('низкий') : f0 < 210 ? t('средний') : t('высокий');
  const centroids = stats.flatMap((s) => s.centroids || []);
  let color = '';
  if (centroids.length >= 10) {
    const ratio = median(centroids) / f0;
    color = (ratio < 6 ? t('глухой') : ratio < 11 ? t('мягкий') : ratio < 18 ? t('звонкий') : t('резкий')) + t(' тембр');
    if (median(stats.flatMap((s) => s.highs || [])) > 0.5) color += t(' с придыханием');
  }
  const spread = pitches.length >= 8 ? median(pitches.map((v) => Math.abs(v - f0))) / f0 : null;
  const manner = spread === null ? '' : spread < 0.08 ? t(' · речь ровная') : spread > 0.2 ? t(' · речь с перепадами') : '';
  return `${height}${color ? ', ' + color : t(' голос')} · ${Math.round(f0)} ${t('Гц')}${manner}`;
}

/* ---------- Говорящие ---------- */
// Номера выдаёт сервер, он узнаёт людей по отпечатку голоса. При каждом
// запуске сервер считает заново, поэтому номера прошлых запусков сдвигаем.
let base = 0;
const local = (id) => (id === null || id === undefined ? null : base + id);
const remote = (id) => id - base;
export const defaultName = (id) => `Собеседник ${id + 1}`;

export function getSpeaker(id) {
  if (!speakers.has(id)) { speakers.set(id, { name: defaultName(id), known: false, manual: false, auto: false }); touch(); }
  return speakers.get(id);
}

// Один человек может получить от сервера несколько номеров: голос звучал
// по-разному (тихо, далеко, короткие фразы), и сервер пока не уверен, что
// это один голос. Если у номеров одно и то же имя — подписанное вручную или
// узнанное по сохранённому голосу, — на экране это один собеседник.
// Сама группировка голосов на сервере не меняется.
const named = (sp) => sp && (sp.known || sp.manual);
const nameKey = (sp) => sp.name.trim().toLowerCase();

const personMap = memo(() => {
  const first = new Map(); // имя → наименьший номер
  const map = new Map();
  for (const id of [...speakers.keys()].sort((a, b) => a - b)) {
    const sp = speakers.get(id);
    if (!named(sp)) { map.set(id, id); continue; }
    const k = nameKey(sp);
    if (!first.has(k)) first.set(k, id);
    map.set(id, first.get(k));
  }
  return map;
});

export function personOf(id) {
  if (id === null || id === undefined) return id;
  return personMap().get(id) ?? id;
}

// Все номера, которые показываются как этот собеседник
export function membersOf(id) {
  const map = personMap();
  const person = map.get(id) ?? id;
  const list = [...map.entries()].filter(([, p]) => p === person).map(([x]) => x);
  return list.length ? list : [id];
}

function send(obj) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
export const connected = () => ws?.readyState === WebSocket.OPEN;

// Подписать человека (голос запомнится) или, если имя стёрто, забыть голос.
export function renameSpeaker(id, rawName) {
  touch();
  const name = String(rawName || '').trim().slice(0, 60);
  // Имя меняется у всех номеров этого собеседника. Сервер запоминает голос по
  // последнему присланному номеру, поэтому номер с самой длинной речью — последним.
  const speech = new Map();
  for (const p of pieces()) speech.set(p.raw, (speech.get(p.raw) || 0) + Math.max(0, p.end - p.start));
  const members = membersOf(id).sort((a, b) => (speech.get(a) || 0) - (speech.get(b) || 0));
  if (!name) {
    // стёрли имя — забываем голос
    for (const m of members) {
      const sp = getSpeaker(m);
      if (sp.known) send({ type: 'forget', speaker: remote(m) });
      Object.assign(sp, { known: false, manual: false, auto: false, name: defaultName(m) });
    }
  } else {
    for (const m of members) {
      const sp = getSpeaker(m);
      sp.manual = true;               // дальше подпись сами не меняем
      sp.name = name;
      if (m >= base) send({ type: 'rename', speaker: remote(m), name }); // номера прошлых запусков сервер не знает
    }
  }
  touch();
  saveSoon();
  emit('transcript');
}

/* ---------- Человек представился — подписываем его сам ---------- */
const NAME_PATTERNS = [
  /(?:меня\s+зовут|меня\s+звать|мо[ёе]\s+имя)\s*[-—:]?\s*([^\s.,!?;:]+)/i,
  /\b(?:[Mm]y\s+name\s+is|[Tt]his\s+is|[Ii]\s+am|[Ii]'m)\s+([A-Z][A-Za-z'’-]+)/,
  /(?:^|[.!?,;]\s*)[Яя]\s+([А-ЯЁ][а-яё'’-]{2,})(?!\p{L})/u,
  /(?:менің\s+атым|атым)\s*[-—:]?\s*([^\s.,!?;:]+)/i,
];
const NOT_NAME = new Set(['не','тут','здесь','просто','уже','сейчас','очень','рад','рада','сам','сама','тоже','вас','тебя','его','её','ее','их','как','что','это','этот','тот','думаю','хочу','буду','был','была','говорю','слушаю']);

function detectName(text) {
  for (const re of NAME_PATTERNS) {
    const m = text.match(re);
    if (!m) continue;
    const n = m[1].replace(/[^\p{L}\p{M}'’-]/gu, '');
    if (n.length < 2 || NOT_NAME.has(n.toLowerCase())) continue;
    return n[0].toUpperCase() + n.slice(1);
  }
  return null;
}

// Имя из речи — по первому представлению каждого собеседника. Считается
// заново по всей ленте: если голоса на время «слиплись» (сервер ещё мало
// слышал людей) и потом разделились, имя не остаётся у чужого человека.
// Раньше подпись бралась из последней фразы с «меня зовут…», и после такого
// слипания оба собеседника могли оказаться «Аннами».
function refreshAutoNames() {
  const found = new Map(); // номер собеседника → имя
  for (const id of order) {
    const s = segs.get(id);
    if (!s?.parts) continue;
    s.parts.forEach((p, i) => {
      if (p.speaker === null || p.speaker === undefined || !p.text || found.has(p.speaker) || removed.has(`${id}.${i}`)) return;
      const name = detectName(p.text);
      if (name) found.set(p.speaker, name);
    });
  }
  for (const [id, sp] of speakers) {
    if (sp.manual || sp.known) continue; // подписанных вручную и знакомых не трогаем
    const name = found.get(id);
    if (name) { sp.name = name; sp.auto = true; }
    else if (sp.auto) { sp.name = defaultName(id); sp.auto = false; }
  }
}

/* ---------- Лента ---------- */
// Вся лента строится из списка фраз: подряд идущие куски одного человека
// складываются в одну реплику. Если сервер позже уточнил, кто говорил,
// лента просто перестраивается — нужные куски переезжают к нужному человеку.
// Куски фраз, которые человек удалил вместе с собеседником: `${id фразы}.${номер куска}`
const removed = new Set();

export const pieces = memo(() => {
  const out = [];
  const map = personMap();
  farCount = 0;
  for (const id of order) {
    const s = segs.get(id);
    if (!s) continue;
    s.parts.forEach((p, i) => {
      const key = `${id}.${i}`;
      if (p.text && p.speaker !== null && s.stats[i] && !removed.has(key)) {
        if (isFar(s.stats[i])) { farCount++; return; }
        out.push({ key, at: s.at, ...p, raw: p.speaker, speaker: map.get(p.speaker) ?? p.speaker, stats: s.stats[i] });
      }
    });
  }
  return out;
});

// Порядковые номера для «Собеседник N»: по порядку появления в разговоре,
// не меняются, если кого-то удалили (удалённые фразы тоже учитываются)
// «Собеседник 1, 2, 3…» считаются только среди неподписанных, кого сейчас
// видно в разговоре: подписанные («Адам») и удалённые номер не занимают.
export const speakerOrder = memo(() => {
  const seen = [];
  for (const p of pieces()) {
    if (seen.includes(p.speaker) || named(speakers.get(p.speaker))) continue;
    seen.push(p.speaker);
  }
  return new Map(seen.map((id, i) => [id, i + 1]));
});

// Удалить собеседника из разговора: его реплики пропадают с экрана и из
// истории, подпись сбрасывается. Если человек заговорит снова, новые реплики
// появятся — речь никогда не скрывается молча. Возвращает функцию «Вернуть».
export function removeSpeaker(id) {
  const person = personOf(id);
  const keys = pieces().filter((p) => p.speaker === person).map((p) => p.key);
  keys.forEach((k) => removed.add(k));
  touch();
  if (personOf(state.live.speaker) === person) state.live = { text: '', speaker: null };
  saveSoon();
  emit('transcript');
  return () => {
    keys.forEach((k) => removed.delete(k));
    touch();
    saveSoon();
    emit('transcript');
  };
}

export const turns = memo(() => {
  const list = [];
  let ni = 0; // написанные сообщения, которые уже «прошли» по времени
  for (const p of pieces()) {
    // сообщение, написанное между кусками речи, разрывает реплику: ответ встаёт
    // в ленте ровно туда, где его написали
    let cut = false;
    while (ni < notes.length && notes[ni].at <= p.at) { ni++; cut = true; }
    const last = list[list.length - 1];
    if (!cut && last && last.speaker === p.speaker && last.run === p.run && p.start - last.end < 20 && !p.stats.tone) { last.items.push(p); last.end = p.end; }
    else list.push({ key: p.key, speaker: p.speaker, run: p.run, items: [p], end: p.end, at: p.at });
  }
  return list;
});

/* ---------- Сообщения, которые человек пишет сам ---------- */
// Глухой отвечает собеседникам текстом прямо в чате. Сообщение может быть
// ответом на реплику собеседника (цитата сверху). Звук, распознавание и
// определение голосов это никак не трогает — только лента и история.
export const notes = []; // {key, at, text, author, reply: {key, speaker, name, text} | null}
let noteSeq = 0;

export function addNote(text, { author = '', reply = null } = {}) {
  const clean = String(text || '').replace(/\s+$/, '').replace(/^\s+/, '').slice(0, 2000);
  if (!clean) return null;
  const note = {
    key: `n${Date.now().toString(36)}${(noteSeq++).toString(36)}`,
    at: Date.now(),
    text: clean,
    author: String(author || ''),
    reply: reply ? { key: String(reply.key), speaker: reply.speaker ?? null, name: String(reply.name || ''), text: String(reply.text || '').slice(0, 300) } : null,
  };
  notes.push(note);
  touch();
  saveSoon();
  emit('transcript');
  return note;
}

// Лента целиком: реплики собеседников и написанные сообщения по времени
export const feed = memo(() => {
  const out = [];
  const ts = turns();
  let i = 0, j = 0;
  while (i < ts.length || j < notes.length) {
    if (j >= notes.length || (i < ts.length && ts[i].at < notes[j].at)) out.push(ts[i++]);
    else out.push({ ...notes[j++], note: true });
  }
  return out;
});

let run = 0; // номер запуска: время у фраз разных запусков считается с нуля

// zero — с какой секунды записи считает время сервер этого соединения
// (после переподключения сервер начинает счёт заново, а тембр — нет)
function handleSegment(m, zero = 0) {
  touch();
  let s = segs.get(m.id);
  if (!s) { s = { stats: [], at: Date.now() }; segs.set(m.id, s); order.push(m.id); }
  s.parts = m.parts.map((p) => ({ ...p, run, speaker: local(p.speaker), text: (p.text || '').trim() }));
  s.parts.forEach((p, i) => {
    // замеры тембра за время этого куска (кусок мог уточниться — тогда заново)
    const span = `${p.start.toFixed(2)}-${p.end.toFixed(2)}`;
    if (!s.stats[i] || (s.stats[i].span !== span && state.running)) {
      // громко или тихо относительно обычной манеры этого человека
      const st = measure(p.start + zero, p.end + zero);
      st.span = span;
      const person = personOf(p.speaker);
      const mine = pieces().filter((x) => x.speaker === person && x.stats.rms);
      const usual = mine.length >= 3 ? mine.reduce((a, x) => a + x.stats.rms, 0) / mine.length : 0;
      st.tone = usual && st.rms ? (st.rms / usual > 1.8 ? 'громко' : st.rms / usual < 0.5 ? 'тихо' : '') : '';
      s.stats[i] = st;
    }
    getSpeaker(p.speaker ?? 0);
  });
  refreshAutoNames();
  touch();
  saveSoon();
  emit('transcript');
}

function setStatus(text, error = false) { state.status = text; state.error = error; emit('status'); }

function handleMessage(msg, zero = 0) {
  switch (msg.type) {
    case 'ready':
      retries = 0; // связь с распознаванием есть — счётчик попыток сначала
      setStatus(t('Слушаю'));
      break;
    case 'speaker': {
      const sp = getSpeaker(local(msg.id));
      sp.known = msg.known;
      if (msg.name) { sp.name = msg.name; sp.manual = msg.known || sp.manual; }
      touch();
      saveSoon();
      emit('transcript');
      break;
    }
    case 'segment': handleSegment(msg, zero); break;
    case 'interim':
      state.live = { text: msg.text || '', speaker: local(msg.speaker) };
      emit('live');
      break;
    case 'error': setStatus(t('Ошибка распознавания: ') + msg.message, true); break;
  }
}

/* ---------- Индикатор микрофона ---------- */
let quietTicks = 0;
function showLevel(rms) {
  state.level = Math.min(1, Math.sqrt(rms) * 2.5);
  quietTicks = rms < 0.005 ? quietTicks + 1 : 0;
  state.quiet = quietTicks > 50;
  emit('level');
}

/* ---------- Звук для сервера: 16 кГц, 16 бит, моно, кусками по 32 мс ---------- */
// Перед понижением частоты срезаем всё выше ~7 кГц, иначе высокие звуки
// «отразятся» вниз и исказят речь.
const WORKLET = `
class Pcm16k extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    const N = 63, fc = Math.min(7200, sampleRate / 2 * 0.9) / sampleRate;
    this.h = new Float32Array(N);
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const x = i - (N - 1) / 2;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      this.h[i] = sinc * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (N - 1)));
      sum += this.h[i];
    }
    for (let i = 0; i < N; i++) this.h[i] /= sum;
    this.ring = new Float32Array(N); this.ri = 0; this.pos = 0;
    this.out = new Int16Array(512); this.n = 0;
    this.side = null; // второй адресат — поток анализа тембра
    this.port.onmessage = (e) => { if (e.data && e.data.port) this.side = e.data.port; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const N = this.h.length;
    for (let i = 0; i < ch.length; i++) {
      this.ring[this.ri] = ch[i]; this.ri = (this.ri + 1) % N;
      if (++this.pos < this.ratio) continue;
      this.pos -= this.ratio;
      let y = 0;
      for (let k = 0; k < N; k++) y += this.h[k] * this.ring[(this.ri + k) % N];
      this.out[this.n++] = Math.max(-32768, Math.min(32767, Math.round(y * 32767)));
      if (this.n === this.out.length) {
        if (this.side) this.side.postMessage(this.out.slice().buffer); // копия — для тембра
        this.port.postMessage(this.out.buffer, [this.out.buffer]);      // оригинал — на распознавание
        this.out = new Int16Array(512); this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16k', Pcm16k);`;

// Шумоподавление, эхоподавление и автоусиление браузера выключены намеренно:
// они «съедают» тихую и дальнюю речь и портят отпечаток голоса.
// Громкость выравнивает сервер (voice.js).
export function micConstraints(micId) {
  const audio = { noiseSuppression: false, echoCancellation: false, autoGainControl: false, channelCount: 1 };
  if (micId) audio.deviceId = { ideal: micId };
  return { audio };
}

async function requestWakeLock() {
  try { if (state.running && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
// Экран не гаснет; после сворачивания вкладки блокировку нужно взять заново
document.addEventListener('visibilitychange', () => { if (state.running && document.visibilityState === 'visible') requestWakeLock(); });

/* ---------- Запуск и остановка ---------- */
// opts: {lang: 'multi'|'ru'|'en', micId}
export async function start(opts = {}) {
  if (state.running || state.starting) return;
  if (state.finishing) dropFinishing(); // предыдущий разговор ещё дописывался — закрываем его
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setStatus(t('Браузер даёт микрофон только по https:// или на http://localhost. Откройте Voxly по такому адресу.'), true);
    return;
  }
  state.starting = true;
  const token = ++startToken;
  emit('running');
  setStatus(t('Жду разрешения на микрофон…'));
  let got;
  try {
    got = await navigator.mediaDevices.getUserMedia(micConstraints(opts.micId));
  } catch {
    if (token !== startToken) return;
    state.starting = false;
    emit('running');
    setStatus(t('Нет доступа к микрофону. Разрешите его в настройках браузера (значок замка слева от адреса).'), true);
    return;
  }
  // Пока браузер спрашивал разрешение, человек нажал «Остановить»
  if (token !== startToken) { got.getTracks().forEach((tr) => tr.stop()); return; }
  stream = got;

  try {
    audioCtx = new AudioContext({ latencyHint: 'interactive' });
    const src = audioCtx.createMediaStreamSource(stream);
    // отдельный анализатор только для рисования волны — распознавание его не касается
    waveAnalyser = audioCtx.createAnalyser();
    waveAnalyser.fftSize = 512;
    src.connect(waveAnalyser);
    workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await audioCtx.audioWorklet.addModule(workletUrl);
    if (token !== startToken) return; // остановили во время подготовки

    const code = accessCode();
    const lang = ['multi', 'ru', 'kk', 'en'].includes(opts.lang) ? opts.lang : 'multi';
    state.running = true;
    state.starting = false;
    state.startedAt = Date.now();
    state.stoppedAt = null;
    run = Date.now();
    retries = 0;
    backlog = [];
    setStatus(t('Подключаюсь к распознаванию…'));
    emit('running');
    // Микрофон отключили (выдернули USB-микрофон) — звук больше не придёт
    for (const tr of got.getAudioTracks()) {
      tr.onended = () => { if (state.running && stream === got) stop(t('Микрофон отключился. Подключите его и нажмите «Начать слушать» ещё раз.'), true); };
    }
    // resume — номер разговора: по нему сервер после обрыва связи продолжит его с теми же голосами
    const resume = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    connect({ src, lang, code, opts, resume, opened: false, freshBase: 0 });
  } catch (err) {
    console.error(err);
    if (token !== startToken) return;
    stop(t('Не удалось включить обработку звука в этом браузере. Откройте Voxly в свежем Chrome, Edge или Firefox.'), true);
    return;
  }

  requestWakeLock();
}

// Соединение с сервером. Если связь оборвалась посреди разговора, микрофон
// не выключается: соединение открывается заново, а звук, накопленный за
// время обрыва (до ~12 с), уходит на него первым. Сервер продолжает тот же
// разговор (те же голоса и номера), если сам не перезапускался; иначе
// начинает новый — подписанных людей он узнаёт по голосу снова.
// ctx: {src, lang, code, opts, resume, opened, freshBase}
function connect(ctx) {
  const sock = new WebSocket(wsUrl(`captions?lang=${ctx.lang}&code=${encodeURIComponent(ctx.code)}&resume=${ctx.resume}`));
  sock.binaryType = 'arraybuffer';
  ws = sock;
  let zero = 0; // с какой секунды записи считает время сервер этого соединения
  sock.onopen = () => {
    if (ws !== sock) return;
    sock.heardAt = Date.now();
    // номера собеседников нового разговора начинаются после уже известных
    ctx.freshBase = speakers.size ? Math.max(...speakers.keys()) + 1 : 0;
    if (!ctx.opened) base = ctx.freshBase;
    ctx.opened = true;
    run = Date.now(); // время фраз у каждого соединения считается с нуля
    if (!worklet) startAudio(ctx.src);
    // время сервера 0 — первый кусок, который он получит по этому соединению
    zero = (backlog.length ? backlog[0].i : captured) * CHUNK_SEC;
    for (const c of backlog) { sock.send(c.data); sent.push(c); }
    if (sent.length > KEEP) sent.splice(0, sent.length - KEEP);
    backlog = [];
  };
  // номера фраз у каждого соединения свои
  const prefix = Date.now() + ':';
  sock.onmessage = (e) => {
    sock.heardAt = Date.now();
    try {
      const m = JSON.parse(e.data);
      if (m.type === 'ping') return;
      // первое сообщение: сервер продолжил прежний разговор или начал новый
      if (m.type === 'hello') { if (!m.resumed) base = ctx.freshBase; return; }
      if (m.type === 'segment') {
        m.id = prefix + m.id;
        // звук до upTo (пауза в конце этой фразы) расшифрован — после обрыва его не повторяем
        if (Number.isFinite(m.upTo)) confirmed = Math.max(confirmed, Math.floor((zero + m.upTo) / CHUNK_SEC));
      }
      handleMessage(m, zero);
    } catch (err) { console.error(err); }
  };
  sock.onclose = (e) => sock.lost(e);
  // связь пропала: закрылось само или «зависло» (см. STALL_BYTES)
  sock.lost = (e) => {
    if (!state.running || ws !== sock) return;
    if (e.code === 4001) {
      // На сервере включён код доступа
      stop(ctx.code ? t('Неверный код доступа.') : t('Нужен код доступа.'), true);
      const entered = prompt(ctx.code ? t('Неверный код. Введите код доступа:') : t('Введите код доступа к Voxly:'));
      if (entered) { saveAccessCode(entered); start(ctx.opts); }
      return;
    }
    if (e.reason === 'stt-error') return stop(state.status, true); // ошибку уже прислал сервер
    if (e.code === 4002) return stop(t('Звук с микрофона перестал доходить до сервера. Проверьте микрофон и нажмите «Начать слушать» ещё раз.'), true);
    if (ctx.opened && retries < RETRY_DELAYS.length) {
      // связь была и оборвалась — переподключаемся, микрофон продолжает писать.
      // Звук после последней готовой фразы сервер, скорее всего, не дописал —
      // он уйдёт по новому соединению первым
      ws = null;
      backlog = sent.filter((c) => c.i >= confirmed).concat(backlog).slice(-KEEP);
      sent = [];
      state.live = { text: '', speaker: null }; // недописанная строка этого соединения уже не допишется
      emit('live');
      setStatus(t('Связь с сервером прервалась — переподключаюсь…'), true);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { if (state.running && !ws) connect(ctx); }, RETRY_DELAYS[retries++]);
      return;
    }
    stop(t('Сервер недоступен. Он запущен? (окно с npm start не должно быть закрыто)'), true);
  };
}

// Звуковой граф: микрофон → AudioWorklet (16 кГц) → сервер и поток тембра.
// Строится один раз, при первом соединении, и живёт до «Остановить».
function startAudio(src) {
  worklet = new AudioWorkletNode(audioCtx, 'pcm16k');
  worklet.port.onmessage = (e) => {
    const chunk = { i: captured++, data: e.data };
    if (ws?.readyState === WebSocket.OPEN && (ws.bufferedAmount > STALL_BYTES || Date.now() - ws.heardAt > SILENT_MS)) {
      // соединение «зависло»: закрываем и переподключаемся (звук из очереди уйдёт заново)
      const dead = ws;
      dead.onclose = null;
      try { dead.close(); } catch {}
      dead.lost({ code: 1006, reason: 'stall' });
    }
    if (ws?.readyState === WebSocket.OPEN) { ws.send(chunk.data); sent.push(chunk); if (sent.length > KEEP) sent.shift(); }
    else if (state.running) { backlog.push(chunk); if (backlog.length > KEEP) backlog.shift(); }
  };
  sink = audioCtx.createGain(); sink.gain.value = 0; // узел должен быть подключён, чтобы работать
  src.connect(worklet); worklet.connect(sink); sink.connect(audioCtx.destination);
  samples = [];
  captured = 0;
  confirmed = 0;
  backlog = [];
  sent = [];
  // Тембр — в отдельном потоке, звук туда идёт напрямую из звукового узла
  try {
    timbre = new Worker(new URL('./timbre-worker.js', import.meta.url));
    const ch = new MessageChannel();
    timbre.postMessage({ port: ch.port2 }, [ch.port2]);
    worklet.port.postMessage({ port: ch.port1 }, [ch.port1]);
    timbre.onmessage = (e) => {
      for (const x of e.data) samples.push(x);
      if (samples.length > 6000) samples.splice(0, 1000);
      if (e.data.length) showLevel(e.data[e.data.length - 1].rms);
    };
  } catch (err) { console.error('тембр не считается:', err); }
}

let startToken = 0;
// «Остановить» от человека: микрофон выключается сразу, но соединение живёт,
// пока сервер не дошлёт текст последних фраз (иначе последнее предложение,
// сказанное перед нажатием, пропадало бы). Не дольше 10 секунд.
let finishingSocket = null;
let finishTimer = 0;

export function finish() {
  if (!state.running || !ws || ws.readyState !== WebSocket.OPEN) return stop();
  const sock = ws;
  ws = null; // новые запуски не трогают это соединение
  releaseAudio();
  state.running = false;
  state.starting = false;
  state.finishing = true;
  state.stoppedAt = Date.now();
  state.level = 0;
  finishingSocket = sock;
  setStatus(t('Дописываю последние слова…'));
  emit('running');
  try { sock.send(JSON.stringify({ type: 'stop' })); } catch {}
  const done = () => {
    if (finishingSocket !== sock) return;
    clearTimeout(finishTimer);
    finishingSocket = null;
    state.finishing = false;
    state.live = { text: '', speaker: null };
    try { sock.close(); } catch {}
    setStatus(t('Остановлено'));
    saveNow();
    emit('running');
    emit('transcript');
  };
  finishTimer = setTimeout(done, 10000);
  sock.addEventListener('message', (e) => {
    try { if (JSON.parse(e.data).type === 'finished') done(); } catch {}
  });
  sock.addEventListener('close', done);
}

function dropFinishing() {
  const sock = finishingSocket;
  finishingSocket = null;
  clearTimeout(finishTimer);
  state.finishing = false;
  try { sock?.close(); } catch {}
}

function releaseAudio() {
  startToken++;
  clearTimeout(retryTimer);
  backlog = [];
  sent = [];
  timbre?.terminate(); timbre = null;
  if (worklet?.port) worklet.port.onmessage = null;
  stream?.getTracks().forEach((tr) => tr.stop());
  audioCtx?.close().catch(() => {});
  wakeLock?.release?.().catch(() => {});
  if (workletUrl) URL.revokeObjectURL(workletUrl);
  worklet = sink = stream = audioCtx = wakeLock = workletUrl = waveAnalyser = null;
  quietTicks = 0;
  state.quiet = false;
}

export function stop(message, error = false) {
  startToken++;
  clearTimeout(retryTimer);
  backlog = [];
  sent = [];
  if (state.finishing) dropFinishing();
  const wasActive = state.running || state.starting;
  state.running = false;
  state.starting = false;
  timbre?.terminate(); timbre = null;
  if (worklet?.port) worklet.port.onmessage = null;
  stream?.getTracks().forEach((tr) => tr.stop());
  audioCtx?.close().catch(() => {});
  if (ws && ws.readyState <= WebSocket.OPEN) ws.close();
  wakeLock?.release?.().catch(() => {});
  if (workletUrl) URL.revokeObjectURL(workletUrl);
  worklet = sink = stream = audioCtx = ws = wakeLock = workletUrl = waveAnalyser = null;
  state.live = { text: '', speaker: null };
  state.level = 0;
  state.quiet = false;
  quietTicks = 0;
  if (wasActive) state.stoppedAt = Date.now();
  setStatus(message || t('Остановлено'), error);
  saveNow();
  emit('running');
  emit('transcript');
}

/* ---------- История разговора в этом браузере ---------- */
const HISTORY_KEY = 'voxly-history';
let keepHistory = true;
let saveTimer = 0;

export function setKeepHistory(on) {
  keepHistory = !!on;
  if (keepHistory) saveNow();
  else { try { localStorage.removeItem(HISTORY_KEY); } catch {} }
}

// Сохраняем не чаще раза в 4 с: запись истории — не самое быстрое дело
function saveSoon() { if (keepHistory && !saveTimer) saveTimer = setTimeout(saveNow, 4000); }
// закрывают вкладку — дописываем то, что ещё не успели сохранить
window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });

function saveNow() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!keepHistory) return;
  try {
    const ids = order.slice(-400);
    const keep = new Set(ids.map(String));
    const data = { v: 1, speakers: [...speakers.entries()], segs: ids.map((id) => [id, segs.get(id)]), notes: notes.slice(-200), removed: [...removed].filter((k) => keep.has(k.slice(0, k.lastIndexOf('.')))) };
    localStorage.setItem(HISTORY_KEY, JSON.stringify(data));
  } catch {}
}

// После перезагрузки страницы остаются только подписанные собеседники и их
// реплики. Неподписанные и удалённые уходят насовсем, а номера собеседников
// пересчитываются с нуля — список не разрастается от разговора к разговору.
export function loadHistory() {
  try {
    const data = JSON.parse(localStorage.getItem(HISTORY_KEY) || 'null');
    if (!data || data.v !== 1) return;
    const old = new Map(data.speakers.map(([id, sp]) => [Number(id), sp]));
    const wasRemoved = new Set(data.removed || []);
    const newId = new Map(); // старый номер → новый
    const byName = new Map(); // одно имя — один собеседник
    for (const [id, sp] of [...old.entries()].sort((a, b) => a[0] - b[0])) {
      if (!sp || !(sp.known || sp.manual) || !sp.name) continue;
      const key = sp.name.trim().toLowerCase();
      if (!byName.has(key)) {
        byName.set(key, byName.size);
        speakers.set(byName.get(key), { name: sp.name, known: !!sp.known, manual: !!sp.manual, auto: false });
      }
      newId.set(id, byName.get(key));
    }
    for (const [id, s] of data.segs) {
      if (!s?.parts) continue;
      const parts = [], stats = [];
      s.parts.forEach((p, i) => {
        if (wasRemoved.has(`${id}.${i}`) || !newId.has(p.speaker) || !s.stats?.[i]) return;
        parts.push({ ...p, speaker: newId.get(p.speaker) });
        stats.push(s.stats[i]);
      });
      if (!parts.length) continue;
      segs.set(id, { ...s, parts, stats });
      order.push(id);
    }
    for (const n of data.notes || []) {
      if (!n?.text || !n.at) continue;
      const reply = n.reply ? { ...n.reply, speaker: newId.has(n.reply.speaker) ? newId.get(n.reply.speaker) : null } : null;
      notes.push({ key: String(n.key), at: n.at, text: String(n.text), author: String(n.author || ''), reply });
    }
    notes.sort((a, b) => a.at - b.at);
    touch();
    saveSoon();
  } catch {}
}

export function clearHistory() {
  segs.clear();
  order.length = 0;
  notes.length = 0;
  removed.clear();
  // говорящие текущего разговора нужны, чтобы номера с сервера совпадали
  if (!state.running) speakers.clear();
  touch();
  try { localStorage.removeItem(HISTORY_KEY); } catch {}
  saveNow();
  emit('transcript');
}

/* ---------- Текст для копирования и экспорта ---------- */
export function transcriptText({ times = true, nameOf = (id) => getSpeaker(id).name, replyName = (r) => r.name } = {}) {
  return feed().map((item) => {
    const time = times && item.at ? `[${new Date(item.at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}] ` : '';
    if (item.note) {
      const r = item.reply;
      const quote = r ? ` (${t('в ответ')} ${replyName(r)}: «${r.text.length > 80 ? r.text.slice(0, 80) + '…' : r.text}»)` : '';
      return `${time}${item.author || t('Я')} ✎${quote}: ${item.text}`;
    }
    return `${time}${nameOf(item.speaker)}: ${item.items.map((p) => p.text).join(' ')}`;
  }).join('\n');
}

/* ---------- Список микрофонов ---------- */
export async function listMicrophones() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  } catch { return []; }
}
