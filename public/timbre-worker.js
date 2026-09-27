// Voxly — timbre-worker.js
// Тембр голоса: высота тона, «окраска» (центр тяжести спектра), доля высоких
// частот, громкость. Считается в отдельном потоке браузера: звук приходит
// прямо из звукового узла, мимо страницы и мимо распознавания речи, поэтому
// анализ тембра никак не может задержать текст — и наоборот.
//
// Вход: Int16 16 кГц кусками (как уходит на сервер). Выход раз в 100 мс:
// {t, f0, rms, centroid, high}; t — секунды от начала записи, как на сервере.

const RATE = 16000;
const WIN = 1024;          // 64 мс
const HOP = 1600;          // 100 мс
const ring = new Float32Array(WIN);
let filled = 0, total = 0, sinceHop = 0;

// Окно Ханна и таблицы для БПФ
const hann = new Float32Array(WIN);
for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
const re = new Float32Array(WIN), im = new Float32Array(WIN);

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

// Высота тона по YIN: устойчиво к октавным ошибкам, 70–400 Гц
const MIN_LAG = Math.floor(RATE / 400), MAX_LAG = Math.ceil(RATE / 70);
const d = new Float32Array(MAX_LAG + 1);
function pitch(x) {
  const W = x.length - MAX_LAG;
  for (let tau = 1; tau <= MAX_LAG; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const v = x[i] - x[i + tau]; s += v * v; }
    d[tau] = s;
  }
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= MAX_LAG; tau++) { run += d[tau]; d[tau] = run ? (d[tau] * tau) / run : 1; }
  for (let tau = MIN_LAG; tau <= MAX_LAG; tau++) {
    if (d[tau] < 0.15) {
      while (tau + 1 <= MAX_LAG && d[tau + 1] < d[tau]) tau++;
      // уточнение между отсчётами
      const a = d[tau - 1], b = d[tau], c = d[Math.min(MAX_LAG, tau + 1)];
      const den = a + c - 2 * b;
      const shift = den ? (a - c) / (2 * den) : 0;
      return RATE / (tau + Math.max(-1, Math.min(1, shift)));
    }
  }
  return null;
}

function analyse(t) {
  const x = new Float32Array(WIN);
  for (let i = 0; i < WIN; i++) x[i] = ring[(filled + i) % WIN];
  let e = 0;
  for (const v of x) e += v * v;
  const rms = Math.sqrt(e / WIN);
  if (rms < 0.01) return { t, f0: null, rms, centroid: null, high: null };
  const f0 = pitch(x);
  for (let i = 0; i < WIN; i++) { re[i] = x[i] * hann[i]; im[i] = 0; }
  fft(re, im);
  const hz = RATE / WIN;
  let sum = 0, weighted = 0, high = 0;
  for (let k = 1; k < WIN / 2; k++) {
    const f = k * hz;
    if (f < 80 || f > 7000) continue; // выше 7 кГц звук срезан фильтром
    const m = Math.hypot(re[k], im[k]);
    sum += m; weighted += f * m;
    if (f > 2000) high += m;
  }
  return { t, f0, rms, centroid: sum ? weighted / sum : null, high: sum ? high / sum : null };
}

let port = null;
let out = [];
function onAudio(buf) {
  const s = new Int16Array(buf);
  for (let i = 0; i < s.length; i++) {
    ring[filled] = s[i] / 32768;
    filled = (filled + 1) % WIN;
    total++;
    if (++sinceHop >= HOP && total >= WIN) {
      sinceHop = 0;
      out.push(analyse((total - WIN / 2) / RATE));
    }
  }
  if (out.length) { self.postMessage(out); out = []; }
}

self.onmessage = (e) => {
  if (e.data?.port) {
    // звук идёт прямо из звукового узла
    port = e.data.port;
    port.onmessage = (m) => onAudio(m.data);
    filled = 0; total = 0; sinceHop = 0;
  } else if (e.data?.reset) {
    filled = 0; total = 0; sinceHop = 0; ring.fill(0);
  }
};
