// Voxly — align.js
// Кто сказал какие слова.
//
// Gemini присылает текст без времени слов и без говорящих. Время слова мы
// узнаём сами: промежуточный текст приходит, пока человек говорит, и каждое
// новое слово в нём появляется примерно через «задержку» после того, как
// было сказано. Готовый текст сверяется с промежуточным (одинаковые слова),
// слова получают время, а по времени — говорящего из детектора голосов
// (voice.js), который работает на этом компьютере отдельно от Gemini.

export const wordsOf = (t) => (String(t || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
const norm = (tok) => wordsOf(tok).join('');

// Выравнивание двух списков слов (наибольшая общая подпоследовательность):
// для каждого слова a — номер такого же слова в b или -1
export function lcsMap(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] && a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const map = new Array(n).fill(-1);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] && a[i] === b[j]) { map[i] = j; i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return map;
}

export class Aligner {
  constructor({ lag = 0.5 } = {}) {
    this.lag = lag;          // через сколько секунд после слова оно появляется в промежуточном тексте
    this.lags = [];
    this.words = [];         // слова текущей фразы Gemini: {w, t}
    this.prevEnd = 0;        // где кончилась прошлая готовая фраза, с
  }

  // Промежуточный текст фразы (целиком, с начала фразы). now — время звука, с.
  interim(text, now) {
    const ws = wordsOf(text);
    const old = this.words;
    const next = [];
    // слова, которые уже были, сохраняют своё время; новые — «сейчас минус задержка»
    const map = lcsMap(ws, old.map((x) => x.w));
    for (let i = 0; i < ws.length; i++) next.push(map[i] >= 0 ? old[map[i]] : { w: ws[i], t: Math.max(this.prevEnd, now - this.lag), at: now });
    this.words = next;
  }

  // Готовый текст. Возвращает [{tok, t}] — слова с пунктуацией и временем.
  // speech(a, b) → [[start, end]] — где в этом промежутке была речь (для фраз без промежуточного текста)
  final(text, now, speech) {
    const toks = String(text).trim().split(/\s+/).filter(Boolean);
    const keys = toks.map(norm);
    const known = this.words;
    this.lastArrival = known.length ? Math.max(...known.map((x) => x.at)) : null;
    const map = lcsMap(keys, known.map((x) => x.w));
    let times = map.map((j) => (j >= 0 ? known[j].t : null));
    const end = Math.max(this.prevEnd, now - this.lag);
    if (times.every((t) => t === null)) {
      // Промежуточного текста не было (короткая фраза) — раскладываем слова по речи
      const spans = speech(this.prevEnd, end);
      times = spreadOver(toks.length, spans.length ? spans : [[Math.max(this.prevEnd, end - 0.4 * toks.length), end]]);
    } else {
      // слова, которых не было в промежуточном, — между соседями
      for (let i = 0; i < times.length; i++) {
        if (times[i] !== null) continue;
        let a = i - 1; while (a >= 0 && times[a] === null) a--;
        let b = i + 1; while (b < times.length && times[b] === null) b++;
        const ta = a >= 0 ? times[a] : Math.max(this.prevEnd, (b < times.length ? times[b] : end) - 0.3 * (b - i));
        const tb = b < times.length ? times[b] : end;
        times[i] = ta + ((tb - ta) * (i - a)) / (b - a);
      }
    }
    // время не идёт назад
    for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) times[i] = times[i - 1];
    this.words = [];
    this.prevEnd = Math.max(this.prevEnd, times.length ? times[times.length - 1] : end);
    return toks.map((tok, i) => ({ tok, t: times[i] }));
  }

  // Уточнить задержку: последнее слово фразы появилось в промежуточном тексте
  // в момент arrived, а речь по детектору кончилась в speechEnd
  calibrate(arrived, speechEnd) {
    const d = arrived - speechEnd;
    if (!(d > 0.05 && d < 2)) return;
    this.lags.push(d);
    if (this.lags.length > 15) this.lags.shift();
    const s = [...this.lags].sort((a, b) => a - b);
    this.lag = Math.min(1.2, Math.max(0.15, s[s.length >> 1]));
  }
}

function spreadOver(n, spans) {
  const total = spans.reduce((s, [a, b]) => s + Math.max(0.05, b - a), 0);
  const out = [];
  for (let i = 0; i < n; i++) {
    let x = ((i + 0.5) / n) * total;
    for (const [a, b] of spans) {
      const len = Math.max(0.05, b - a);
      if (x <= len) { out.push(a + x); break; }
      x -= len;
    }
    if (out.length < i + 1) out.push(spans[spans.length - 1][1]);
  }
  return out;
}
