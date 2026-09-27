// Voxly — log.js
// Журнал работы в папке logs/: что пришло от Gemini, ошибки, переподключения.
// По нему можно понять, что пошло не так, не повторяя разговор.
// Подробные строки (каждый ответ Gemini) пишутся только в файл;
// DEBUG_STT=1 — печатать их и в окно сервера.

import { appendFile, appendFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const DIR = join(process.env.DATA_DIR || dirname(fileURLToPath(import.meta.url)), 'logs');
try { mkdirSync(DIR, { recursive: true }); } catch {}

let pending = [];
let timer = 0;
const file = () => join(DIR, `voxly-${new Date().toISOString().slice(0, 10)}.log`);

export function log(tag, msg, verbose = false) {
  const line = `${new Date().toISOString().slice(11, 23)} [${tag}] ${msg}`;
  if (!verbose || process.env.DEBUG_STT) console.log(line);
  pending.push(line);
  if (!timer) timer = setTimeout(flush, 500);
}

function flush() {
  timer = 0;
  const text = pending.join('\n') + '\n';
  pending = [];
  appendFile(file(), text, () => {});
}
process.on('exit', () => { if (pending.length) { try { appendFileSync(file(), pending.join('\n') + '\n'); } catch {} } });
