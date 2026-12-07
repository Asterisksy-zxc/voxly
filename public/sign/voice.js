// Voxly — sign/voice.js
// Голос Voxly: произносит фразу, сказанную жестами.
//  • системный голос (speechSynthesis) — мгновенно и без интернета;
//  • голос Gemini (/api/sign/speak) — если русского голоса в системе нет
//    (так бывает в Android WebView) или его выбрали в настройках.
// В приложении (APK, EXE) этот модуль можно заменить родным голосом
// платформы — остальной раздел «Жесты» от этого не меняется.

import { apiUrl, accessCode } from '../config.js';

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) { try { fn(); } catch (err) { console.error(err); } } }

export const state = { speaking: false, text: '' };

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
export function russianVoices() {
  return (synth?.getVoices?.() || []).filter((v) => /^ru(-|_|$)/i.test(v.lang));
}
synth?.addEventListener?.('voiceschanged', emit);

// Каким голосом будет говорить настройка voice: 'auto' | 'gemini' | voiceURI
export const usesServer = (voice) => voice === 'gemini' || (voice === 'auto' && !russianVoices().length);

let audio = null, audioCtx = null, analyser = null;
let speakStart = 0, lastBoundary = 0;
const abuf = new Float32Array(512);

// Произнести text. opts: {voice, rate}. Обещание выполняется, когда фраза
// прозвучала, и отклоняется, если озвучить не удалось.
export function speak(text, { voice = 'auto', rate = 1 } = {}) {
  if (!text) return Promise.resolve();
  stop();
  state.speaking = true;
  state.text = text;
  speakStart = 0;
  emit();
  const done = () => { state.speaking = false; state.text = ''; emit(); };
  if (usesServer(voice)) {
    return speakServer(text, rate).then(done, (err) => { done(); throw err; });
  }
  return new Promise((resolve, reject) => {
    const voices = russianVoices();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ru-RU';
    u.rate = rate;
    const chosen = voices.find((v) => v.voiceURI === voice) || voices.find((v) => /google|natural|online/i.test(v.name)) || voices[0];
    if (chosen) u.voice = chosen;
    u.onstart = () => { speakStart = performance.now(); };
    u.onboundary = () => { lastBoundary = performance.now(); };
    u.onend = () => { done(); resolve(); };
    u.onerror = (e) => { done(); reject(e.error || e); };
    synth.speak(u);
  });
}

async function speakServer(text, rate) {
  const r = await fetch(apiUrl('api/sign/speak'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, code: accessCode() }),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const url = URL.createObjectURL(await r.blob());
  audio = new Audio(url);
  audio.playbackRate = rate;
  speakStart = performance.now();
  // звук идёт через анализатор, только если AudioContext уже работает: иначе
  // (браузер ещё не разрешил звук) голос пропал бы — тогда играем напрямую
  analyser = null;
  try {
    audioCtx = audioCtx || new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (audioCtx.state === 'running') {
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      const src = audioCtx.createMediaElementSource(audio);
      src.connect(analyser);
      analyser.connect(audioCtx.destination);
    }
  } catch { analyser = null; }
  try {
    await new Promise((resolve, reject) => {
      audio.onended = resolve;
      audio.onerror = reject;
      audio.play().catch(reject);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function stop() {
  synth?.cancel?.();
  if (audio) { audio.pause(); audio = null; }
  if (state.speaking) { state.speaking = false; state.text = ''; emit(); }
}

// Громкость голоса Voxly (0…1) — для эквалайзера. Голос Gemini меряем
// по-настоящему; системный голос громкость не отдаёт — там слоги примерно
// 4 в секунду и толчок на каждом новом слове (событие boundary).
export function level() {
  if (!state.speaking) return 0;
  if (analyser && audio && !audio.paused) {
    analyser.getFloatTimeDomainData(abuf);
    let e = 0;
    for (const v of abuf) e += v * v;
    const db = 10 * Math.log10(e / abuf.length + 1e-12);
    return Math.max(0, Math.min(1, (db + 50) / 38));
  }
  if (!speakStart) return 0.05;
  const now = performance.now();
  const syllable = Math.abs(Math.sin(((now - speakStart) / 1000) * Math.PI * 4.2));
  const word = Math.exp(-(now - lastBoundary) / 160);
  return Math.min(1, 0.2 + 0.55 * syllable * (0.55 + 0.45 * Math.random()) + 0.35 * word);
}
