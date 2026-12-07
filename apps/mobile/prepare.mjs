// Кладёт сайт Voxly (public/) в www/ — его Capacitor упаковывает в APK.
// Страница узнаёт, что она в приложении, по window.VOXLY_APP = 'android':
// тогда адрес сервера берётся из «Настройки → Подключение», а не из адреса страницы.
//
// androidScheme 'http' (capacitor.config.json): страница открыта как
// http://localhost — это «безопасный» адрес, микрофон и камера работают,
// и ей можно обращаться к серверу в Wi‑Fi по http:// и ws:// (без https).
import { cpSync, rmSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, '..', '..', 'public');
const WWW = join(HERE, 'www');

rmSync(WWW, { recursive: true, force: true });
cpSync(PUBLIC, WWW, { recursive: true });

const index = join(WWW, 'index.html');
let html = readFileSync(index, 'utf8');
const marker = '<script src="theme.js"></script>';
if (!html.includes(marker)) throw new Error('index.html: не найден theme.js — некуда вставить VOXLY_APP');
html = html.replace(marker, `<script>window.VOXLY_APP = 'android';</script>\n    ${marker}`);
// без viewport-fit=cover Capacitor сам отодвигает страницу от строки состояния
// и кнопок навигации — вёрстку сайта под вырезы экрана менять не нужно
html = html.replace(', viewport-fit=cover', '');
writeFileSync(index, html);
console.log('www готов:', WWW);
