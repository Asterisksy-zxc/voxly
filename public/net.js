// Voxly — net.js
// Соединение с сервером: WebSocket, а если хостинг его не пропускает — обычные
// HTTP-запросы (серверная часть — tunnel.js). Снаружи VoxlySocket ведёт себя как
// WebSocket: onopen / onmessage / onclose, send, close, readyState, bufferedAmount.

import { apiUrl, wsUrl } from './config.js';

const OPEN_MS = 6000;         // WebSocket не открылся за это время — пробуем HTTP
const GAP_MS = 150;           // не чаще одного запроса за это время
const REQUEST_MS = 8000;      // ответа на запрос нет столько — повторяем
const GIVE_UP_MS = 12000;     // столько подряд не выходит — связь потеряна
const MAX_BATCH = 512 * 1024; // у nginx по умолчанию предел запроса 1 МБ

let httpOnly = false; // WebSocket не прошёл, а HTTP прошёл: до перезагрузки страницы сразу HTTP

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_MS);
  try {
    const res = await fetch(apiUrl(`api/tunnel/${path}`), {
      method: 'POST', body, signal: ctrl.signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    return { status: res.status, data: res.ok ? await res.json() : null };
  } finally {
    clearTimeout(timer);
  }
}

// path: 'captions?lang=ru&code=…'
export class VoxlySocket extends EventTarget {
  onopen = null;
  onmessage = null;
  onclose = null;
  readyState = WebSocket.CONNECTING;
  #path;
  #ws = null;
  #id = '';
  #queue = [];   // {binary, data: Uint8Array}
  #queued = 0;   // байт в очереди (без запроса, который уже в пути)
  #wake = null;
  #leave = () => this.#bye();

  constructor(path) {
    super();
    this.#path = path;
    if (httpOnly) this.#openHttp(); else this.#openWs();
  }

  get bufferedAmount() { return this.#ws ? this.#ws.bufferedAmount : this.#queued; }

  send(data) {
    if (this.readyState !== WebSocket.OPEN) return;
    if (this.#ws) return this.#ws.send(data);
    const binary = typeof data !== 'string';
    const bytes = binary ? new Uint8Array(data) : new TextEncoder().encode(data);
    this.#queue.push({ binary, data: bytes });
    this.#queued += bytes.length;
    this.#wake?.(false);
  }

  close() {
    if (this.readyState >= WebSocket.CLOSING) return;
    const wasOpen = this.readyState === WebSocket.OPEN;
    this.readyState = WebSocket.CLOSING;
    if (this.#ws) this.#ws.close();       // дальше сработает ws.onclose
    else if (wasOpen) this.#wake?.(true); // #pump дошлёт очередь и закроет
  }

  #emit(event) {
    try { this['on' + event.type]?.(event); } catch (err) { console.error(err); }
    this.dispatchEvent(event);
  }

  #opened() {
    this.readyState = WebSocket.OPEN;
    this.#emit(new Event('open'));
  }

  #closed(code, reason = '') {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    window.removeEventListener('pagehide', this.#leave);
    this.#queue = [];
    this.#queued = 0;
    this.#emit(new CloseEvent('close', { code, reason }));
  }

  /* ---------- WebSocket ---------- */
  #openWs() {
    const ws = new WebSocket(wsUrl(this.#path));
    ws.binaryType = 'arraybuffer';
    this.#ws = ws;
    const fallback = () => {
      clearTimeout(timer);
      ws.onopen = ws.onclose = null;
      try { ws.close(); } catch {}
      this.#ws = null;
      if (this.readyState === WebSocket.CONNECTING) this.#openHttp(); else this.#closed(1006);
    };
    const timer = setTimeout(fallback, OPEN_MS);
    ws.onclose = fallback;
    ws.onopen = () => {
      clearTimeout(timer);
      ws.onmessage = (e) => this.#emit(new MessageEvent('message', { data: e.data }));
      ws.onclose = (e) => this.#closed(e.code, e.reason);
      this.#opened();
    };
  }

  /* ---------- HTTP ---------- */
  async #openHttp() {
    let id = '';
    try { id = (await post(`open/${this.#path}`)).data?.id || ''; } catch {}
    if (!id) return this.#closed(1006);
    this.#id = id;
    if (this.readyState !== WebSocket.CONNECTING) { this.#bye(); return this.#closed(1005); } // закрыли, пока открывалось
    httpOnly = true;
    window.addEventListener('pagehide', this.#leave); // вкладку закрыли — сервер узнаёт сразу
    this.#opened();
    this.#pump();
  }

  #bye() { try { navigator.sendBeacon(apiUrl(`api/tunnel/close/${this.#id}`)); } catch {} }

  #takeBatch() {
    let n = 0, size = 0;
    while (n < this.#queue.length && (!n || size + this.#queue[n].data.length + 5 <= MAX_BATCH)) size += this.#queue[n++].data.length + 5;
    const body = new Uint8Array(size), view = new DataView(body.buffer);
    let o = 0;
    for (const { binary, data } of this.#queue.splice(0, n)) {
      body[o] = binary ? 1 : 0;
      view.setUint32(o + 1, data.length, true);
      body.set(data, o + 5);
      o += data.length + 5;
      this.#queued -= data.length;
    }
    return body;
  }

  // Запросы идут строго по одному, поэтому порядок не нарушается. Не дошедший
  // запрос повторяется с тем же номером — сервер не примет его дважды.
  async #pump() {
    for (let seq = 1; this.readyState === WebSocket.OPEN || this.#queue.length; seq++) {
      const startedAt = Date.now();
      const reply = await this.#deliver(seq, this.#takeBatch());
      if (!reply) { this.#bye(); return this.#closed(1006); }
      for (const data of reply.messages) this.#emit(new MessageEvent('message', { data }));
      if (reply.close) return this.#closed(reply.close.code, reply.close.reason);
      if (this.readyState === WebSocket.OPEN) await this.#pause(startedAt + GAP_MS);
    }
    this.#bye();
    this.#closed(1005);
  }

  async #deliver(seq, body) {
    const since = Date.now();
    for (let wait = 200; ; wait = Math.min(wait * 2, 2000)) {
      try {
        const { status, data } = await post(`send/${this.#id}/${seq}`, body);
        if (data) return data;
        if (status === 404 || status === 400) return null; // сервер перезапустился — это соединение он не знает
      } catch {}
      if (Date.now() - since > GIVE_UP_MS || this.readyState !== WebSocket.OPEN) return null;
      await sleep(wait);
    }
  }

  // Ждать до момента until. В фоновой вкладке таймеры срабатывают раз в секунду,
  // поэтому ожидание заканчивает и новый кусок звука (send)
  #pause(until) {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(timer); this.#wake = null; resolve(); };
      const timer = setTimeout(done, Math.max(0, until - Date.now()));
      this.#wake = (now) => { if (now || Date.now() >= until) done(); };
    });
  }
}
