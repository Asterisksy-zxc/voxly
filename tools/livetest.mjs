// Voxly — проверка на настоящем Gemini.
// Запуск (в папке voxly, PowerShell):  npm run livetest
//
// Запускает сервер Voxly на отдельном порту и «говорит» в него записанными
// голосами (tools/audio: короткие слова, представление, диалог, монолог,
// тихая речь) — в реальном времени, как микрофон. Потом сравнивает, что
// появилось бы на экране, с тем, что на самом деле сказано.
// Итог — в tools/livetest-result.txt (и в окне).

import { spawn } from 'child_process';
import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import WebSocket from 'ws';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PORT = 3917;
const only = process.argv.slice(2);
// [имя, файл в tools/audio, язык распознавания]
const ALL = [['short', 'short', 'ru'], ['name', 'name', 'ru'], ['dialog', 'dialog', 'ru'], ['mono', 'mono', 'ru'], ['quiet', 'quiet', 'ru'],
  ['kazakh', 'kazakh', 'kk'], ['kazakh-auto', 'kazakh', 'multi']];
const tests = ALL.filter(([n]) => !only.length || only.includes(n));

const NUM = { '4': 'четыре', '5': 'пять', '42': 'сорок два', '40': 'сорок', '2': 'два', '6': 'алты' };
const norm = (t) => (String(t).toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) || []).flatMap((w) => (NUM[w] || w).split(' '));
function lcs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const map = new Array(n).fill(-1); let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { map[i] = j; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++; }
  return map;
}

const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), ACCESS_CODE: '' } });
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
await new Promise((r, j) => {
  const t = setTimeout(() => j(new Error('сервер не запустился:\n' + log)), 60000);
  const i = setInterval(() => { if (log.includes('Voxly запущен')) { clearInterval(i); clearTimeout(t); r(); } }, 100);
});

const report = [];
const say = (s) => { console.log(s); report.push(s); };
say(`Проверка Voxly на настоящем Gemini — ${new Date().toLocaleString('ru-RU')}`);
let totalWords = 0, totalLost = 0, totalExtra = 0;

for (const [name, file, lang] of tests) {
  const script = JSON.parse(readFileSync(join(HERE, 'audio', file + '.json'), 'utf8'));
  const pcm = readFileSync(join(HERE, 'audio', file + '.pcm'));
  const ws = new WebSocket(`ws://localhost:${PORT}/captions?lang=${lang}&code=`);
  ws.binaryType = 'arraybuffer';
  const segs = new Map(); const events = []; let finished = false, ready = false, error = null;
  let T0 = 0;
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    const at = (Date.now() - T0) / 1000;
    if (m.type === 'ready') ready = true;
    if (m.type === 'segment') { segs.set(m.id, m); events.push({ at, type: 'segment', id: m.id, text: m.parts.map((p) => p.text).join(' ') }); }
    if (m.type === 'interim' && m.text) events.push({ at, type: 'interim', text: m.text });
    if (m.type === 'finished') finished = true;
    if (m.type === 'error') error = m.message;
  });
  await new Promise((r) => ws.on('open', r));
  const w0 = Date.now(); while (!ready && !error && Date.now() - w0 < 15000) await new Promise((r) => setTimeout(r, 50));
  if (error || !ready) { say(`\n[${name}] Gemini не подключился: ${error || 'нет ответа 15 с'}`); ws.close(); continue; }
  T0 = Date.now();
  let off = 0, k = 0;
  await new Promise((r) => {
    const tick = () => {
      const due = Math.floor((Date.now() - T0) / 32) + 1;
      while (k < due && off < pcm.length) { ws.send(pcm.subarray(off, off + 1024)); off += 1024; k++; }
      if (off >= pcm.length) return r();
      setTimeout(tick, 8);
    };
    tick();
  });
  const stopAt = Date.now();
  ws.send(JSON.stringify({ type: 'stop' }));
  while (!finished && Date.now() - stopAt < 12000) await new Promise((r) => setTimeout(r, 50));
  ws.close();

  // что на экране
  const shown = [...segs.values()].sort((a, b) => a.id - b.id);
  const said = script.words.map((w) => norm(w.w)[0]);
  const got = shown.flatMap((s) => s.parts.flatMap((p) => norm(p.text).map((w) => ({ w, speaker: p.speaker }))));
  const map = lcs(said, got.map((x) => x.w));
  const lost = script.words.filter((_, i) => map[i] < 0).map((w) => w.w);
  const extra = got.length - map.filter((x) => x >= 0).length;
  // голоса: номер → кто по сценарию
  const votes = {};
  script.words.forEach((w, i) => { if (map[i] >= 0) { const s = got[map[i]].speaker; votes[s] = votes[s] || {}; votes[s][w.spk] = (votes[s][w.spk] || 0) + 1; } });
  const who = {}; for (const [s, v] of Object.entries(votes)) who[s] = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0];
  let wrong = 0, tot = 0; script.words.forEach((w, i) => { if (map[i] >= 0) { tot++; if (who[got[map[i]].speaker] !== w.spk) wrong++; } });
  // задержка готового текста после конца каждой реплики
  const lats = [];
  for (const u of script.utt) {
    const uw = norm(u.text);
    const ev = events.find((e) => e.type === 'segment' && e.at > u.s && norm(e.text).some((w) => uw.includes(w)));
    if (ev) lats.push(Math.round((ev.at - u.e) * 1000));
  }
  lats.sort((a, b) => a - b);
  totalWords += said.length; totalLost += lost.length; totalExtra += extra;
  say(`\n[${name}, язык ${lang}] сказано ${said.length} слов: потеряно ${lost.length}, лишних ${extra}, чужому голосу ${tot ? Math.round((100 * wrong) / tot) : 0}%, говорящих ${Object.keys(votes).length} (ждали ${new Set(script.words.map((w) => w.spk)).size}), готовый текст через ${lats.length ? lats[lats.length >> 1] : '—'} мс после реплики (медиана), дописал после «Стоп» за ${Date.now() - stopAt} мс`);
  if (lost.length) say(`  потеряно: ${lost.join(' ')}`);
  say('  по сценарию: ' + script.utt.map((u) => `${u.spk}: ${u.text}`).join(' | '));
  say('  на экране:   ' + shown.map((s) => s.parts.map((p) => `${p.speaker}: ${p.text}`).join(' | ')).join(' || '));
}
say(`\nИТОГО: ${totalWords} слов, потеряно ${totalLost}, лишних ${totalExtra}`);
const errs = log.split('\n').filter((l) => /ошибка|закрыто: (?!100[05])|отказал|fatal|Error/i.test(l));
if (errs.length) { say('\nОшибки Gemini из журнала:'); for (const e of errs.slice(0, 20)) say('  ' + e); }
writeFileSync(join(HERE, 'livetest-result.txt'), report.join('\n') + '\n\n--- журнал сервера ---\n' + log);
srv.kill();
process.exit(0);
