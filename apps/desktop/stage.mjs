// Собирает сервер Voxly в apps/desktop/server: его electron-builder кладёт
// в установщик (resources/server), а main.cjs запускает как обычный node.
// Берём только то, что нужно серверу; из onnxruntime-node — только Windows x64.
import { cpSync, rmSync, mkdirSync, existsSync, statSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, 'server');

const FILES = ['server.js', 'voice.js', 'gemini.js', 'align.js', 'tunnel.js', 'log.js', 'keyterms.txt', 'package.json'];
const DIRS = ['sign', 'public', 'models', 'node_modules'];

for (const d of ['models', 'node_modules']) {
  if (!existsSync(join(ROOT, d))) {
    console.error(`Нет папки ${d}: в корне проекта выполните npm install и npm run models`);
    process.exit(1);
  }
}

const foreign = /onnxruntime-node[\\/]bin[\\/]napi-v\d+[\\/](darwin|linux|win32[\\/]arm64)([\\/]|$)/;
const junk = /\.(part|tmp|map|md|ts)$|[\\/]\.package-lock\.json$/i;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const f of FILES) cpSync(join(ROOT, f), join(OUT, f));
for (const d of DIRS) {
  cpSync(join(ROOT, d), join(OUT, d), {
    recursive: true,
    filter: (src) => !foreign.test(src) && !(d === 'node_modules' && junk.test(src)) && !/\.(part|tmp)$/.test(src),
  });
}

const size = (p) => statSync(p).isDirectory() ? readdirSync(p).reduce((s, n) => s + size(join(p, n)), 0) : statSync(p).size;
console.log(`Сервер собран: ${OUT} (${(size(OUT) / 1048576).toFixed(0)} МБ)`);
