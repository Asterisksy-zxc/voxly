// Voxly — sign/speech.js
// Слова жестов → обычное предложение → голос. Обе части — через Gemini:
//  • предложение: РЖЯ — отдельный язык со своим порядком слов и без окончаний
//    («я хотеть пить»); Gemini расставляет формы слов, ничего не добавляя от себя;
//  • голос: для устройств без русского голоса (в Android WebView его нет).
// Без ключа или при сбое предложение — просто слова как есть.

import { log } from '../log.js';

const TEXT_MODEL = process.env.SIGN_TEXT_MODEL || 'gemini-3.5-flash-lite';
const TTS_MODEL = process.env.SIGN_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
const TTS_VOICE = process.env.SIGN_TTS_VOICE || 'Kore';

const PHRASE_PROMPT = `Ты переводчик с русского жестового языка (РЖЯ). Тебе дают слова, которые распознаны по жестам глухого человека, в порядке показа. Составь из них одно короткое естественное предложение на русском языке от первого лица говорящего.
Правила:
- Используй только смысл этих слов. Не добавляй новых фактов, имён, чисел, вежливых оборотов.
- Можно менять порядок, формы слов (род, число, падеж, время) и добавлять служебные слова (предлоги, союзы, «мне», «у меня»).
- Если слова похожи на вопрос («где», «что», «сколько», «когда», «кто», «почему», «как»), сделай вопрос.
- Варианты через «/» — выбери подходящий по смыслу.
- Сохрани каждое слово по смыслу, в том числе приветствие и обращение.
- Если смысл неясен, просто поставь слова в правильные формы — ничего не придумывай и не объясняй причин.
- Ответь одним вариантом: только предложение, без кавычек, многоточий и пояснений.`;

async function gemini(key, model, body, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

// words → {text, source: 'gemini' | 'plain'}
export async function assemblePhrase(words, key) {
  const plain = words.join(' ');
  if (!words.length || !key) return { text: plain, source: 'plain' };
  const t0 = Date.now();
  try {
    const j = await gemini(key, TEXT_MODEL, {
      systemInstruction: { parts: [{ text: PHRASE_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: words.join(' | ') }] }],
      // без «размышлений»: ответ за ~0,5 с вместо 2–5
      generationConfig: { temperature: 0.2, maxOutputTokens: 120, thinkingConfig: { thinkingLevel: 'minimal' } },
    }, 4000);
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').replace(/\s+/g, ' ').trim().replace(/^["«]|["»]$/g, '');
    log('жесты', `фраза: ${plain} → ${text} (${Date.now() - t0} мс)`);
    return text ? { text, source: 'gemini' } : { text: plain, source: 'plain' };
  } catch (err) {
    log('жесты', 'фраза не собрана: ' + (err?.message || err));
    return { text: plain, source: 'plain' };
  }
}

const wavOf = (pcm, rate) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};

// text → WAV (Buffer). Бросает ошибку, если Gemini не ответил звуком
export async function synthesize(text, key) {
  const j = await gemini(key, TTS_MODEL, {
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } } },
  }, 15000);
  const part = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
  if (!part) throw new Error('нет звука в ответе');
  const mime = part.inlineData.mimeType || '';
  const raw = Buffer.from(part.inlineData.data, 'base64');
  // приходит готовый WAV или «сырой» звук (audio/L16;rate=24000) — его оборачиваем
  return /wav/i.test(mime) ? raw : wavOf(raw, Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000);
}
