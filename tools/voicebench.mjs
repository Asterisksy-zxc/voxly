// Voxly — проверка «кто говорит» без интернета.
// Запуск (в папке voxly):  npm run voicebench   (или: npm run voicebench -- dialog fast-name)
//
// Прогоняет записи из tools/audio через определение голосов (voice.js) —
// без Gemini, ключ не тратится — и показывает:
//   %ядра    — сколько процессора уходит на один разговор;
//   голосов  — сколько людей нашлось / сколько было на самом деле;
//   не тому  — доля слов, приписанных не тому человеку.
// Кроме записей как есть:
//   fast-* — те же реплики встык, без пауз (собеседник отвечает сразу);
//   long   — все записи подряд 4 раза (~9 минут): растёт ли нагрузка.
// Запомненные голоса (voices.json) не используются и не меняются.

import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RATE = 16000;
// voices.json и logs/ — во временную папку, чтобы не трогать настоящие
const DATA = mkdtempSync(join(tmpdir(), 'voxly-bench-'));
process.env.DATA_DIR = DATA;
const { ensureModels, loadEngine, SpeakerBook, VoiceTracker } = await import('../voice.js');
await ensureModels();
loadEngine();

const load = (name) => ({
  pcm: readFileSync(join(HERE, 'audio', name + '.pcm')),
  words: JSON.parse(readFileSync(join(HERE, 'audio', name + '.json'), 'utf8')).words,
});

// Реплики по разметке вырезаются и склеиваются без пауз
function spliced(name) {
  const { pcm } = load(name);
  const { utt, words: all } = JSON.parse(readFileSync(join(HERE, 'audio', name + '.json'), 'utf8'));
  const chunks = [Buffer.alloc(RATE)], words = [];
  let t = 0.5;
  for (const u of utt) {
    const a = Math.max(0, Math.round((u.s - 0.05) * RATE)), b = Math.min(pcm.length / 2, Math.round((u.e + 0.05) * RATE));
    chunks.push(pcm.subarray(a * 2, b * 2));
    for (const w of all) if (w.s >= u.s - 0.01 && w.e <= u.e + 0.01) words.push({ ...w, s: w.s - a / RATE + t, e: w.e - a / RATE + t });
    t += (b - a) / RATE;
  }
  return { pcm: Buffer.concat(chunks), words };
}

const FILES = ['short', 'name', 'dialog', 'mono', 'quiet', 'kazakh'];
const CASES = Object.fromEntries([
  ...FILES.map((n) => [n, () => load(n)]),
  ...['dialog', 'name', 'quiet', 'kazakh'].map((n) => ['fast-' + n, () => spliced(n)]),
  ['long', () => {
    const parts = [];
    for (let k = 0; k < 4; k++) for (const n of FILES) parts.push(load(n).pcm, Buffer.alloc(RATE * 2));
    return { pcm: Buffer.concat(parts), words: [] };
  }],
]);
const only = process.argv.slice(2);
const names = only.length ? only.filter((n) => CASES[n]) : Object.keys(CASES);
if (!names.length) { console.log('Нет таких записей. Есть: ' + Object.keys(CASES).join(', ')); process.exit(1); }

// Каждому слову разметки — чей голос звучал в его середине; потом каждому
// настоящему человеку сопоставляется найденный номер, у которого больше всего его слов
function score(words, parts) {
  const at = (t) => {
    let best = null, bd = Infinity;
    for (const p of parts) { const d = t < p.start ? p.start - t : t > p.end ? t - p.end : 0; if (d < bd) { bd = d; best = p; } }
    return best && bd < 1.5 ? best.speaker : null;
  };
  const got = words.map((w) => at((w.s + w.e) / 2));
  const votes = new Map();
  words.forEach((w, i) => { if (got[i] !== null) { const k = w.spk + '\0' + got[i]; votes.set(k, (votes.get(k) || 0) + 1); } });
  const map = new Map(), used = new Set();
  for (const [k] of [...votes].sort((a, b) => b[1] - a[1])) {
    const [real, found] = k.split('\0');
    if (!map.has(real) && !used.has(found)) { map.set(real, found); used.add(found); }
  }
  const wrong = words.filter((w, i) => got[i] === null || map.get(w.spk) !== String(got[i])).length;
  return { wrong, found: new Set(got.filter((x) => x !== null)).size, real: new Set(words.map((w) => w.spk)).size };
}

console.log('Проверка определения голосов (без интернета)…');
const rows = [];
let audio = 0, cpu = 0, words = 0, wrong = 0;
for (const name of names) {
  const c = CASES[name]();
  const book = new SpeakerBook({ profiles: false });
  const voice = new VoiceTracker({ book });
  const parts = [];
  const add = (seg) => parts.push(...seg.parts);
  voice.on('cut', add);
  voice.on('close', add);
  const t0 = process.cpuUsage();
  for (let off = 0; off < c.pcm.length; off += 1024) voice.push(c.pcm.subarray(off, off + 1024)); // кусками по 32 мс, как из браузера
  voice.push(Buffer.alloc(RATE * 2 * 4)); // тишина в конце — фраза закрывается
  voice.release();
  const used = process.cpuUsage(t0);
  const ms = (used.user + used.system) / 1000;
  const sec = c.pcm.length / 2 / RATE;
  audio += sec; cpu += ms;
  const s = c.words.length ? score(c.words, parts) : null;
  if (s) { words += c.words.length; wrong += s.wrong; }
  rows.push({
    'запись': name,
    'звук, с': Math.round(sec * 10) / 10,
    '%ядра': Math.round((ms / 10 / sec) * 10) / 10,
    'голосов': s ? `${s.found} из ${s.real}` : String(new Set(parts.map((p) => p.speaker)).size),
    'не тому, %': s ? Math.round((s.wrong / c.words.length) * 1000) / 10 : '',
  });
}
console.table(rows);
console.log(`Итого: ${Math.round(audio)} с звука, процессор ${(cpu / 10 / audio).toFixed(1)} % одного ядра на разговор` +
  (words ? `, слов не тому человеку: ${wrong} из ${words} (${((wrong / words) * 100).toFixed(1)} %)` : '') +
  `, память ${Math.round(process.memoryUsage().rss / 1e6)} МБ`);
rmSync(DATA, { recursive: true, force: true });
