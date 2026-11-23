// Voxly — sign/host.js
// Запускает движок жестов (process.js) в отдельном процессе при первом
// подключении камеры и пересылает ему кадры. Если процесс упал, открытые
// подключения получают {type:'fatal'}, а следующее запустит его заново.

import { fork } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { log } from '../log.js';

const HERE = dirname(fileURLToPath(import.meta.url));
let child = null;
const sessions = new Map(); // id → onMessage
let seq = 0;

function worker() {
  if (child) return child;
  const proc = fork(join(HERE, 'process.js'), [], { serialization: 'advanced', stdio: 'inherit' });
  proc.on('message', (m) => sessions.get(m?.id)?.(m.msg));
  proc.on('exit', (code, signal) => {
    if (child !== proc) return;
    child = null;
    if (sessions.size) log('жесты', `процесс жестов остановился (${signal || code}) — открытые подключения закрыты`);
    for (const onMessage of sessions.values()) onMessage({ type: 'fatal', message: 'worker-exit' });
    sessions.clear();
  });
  proc.on('error', (err) => log('жесты', 'процесс жестов: ' + err.message));
  child = proc;
  return proc;
}

// onMessage(msg) — ответы движка: ready, guess, sign, sample, error, fatal
export function openSign(onMessage) {
  const id = ++seq;
  const proc = worker();
  sessions.set(id, onMessage);
  const post = (m) => { if (child === proc && proc.connected) proc.send(m); };
  post({ op: 'open', id });
  return {
    frame: (buf) => post({ op: 'frame', id, buf }),
    config: (msg) => post({ op: 'config', id, msg }),
    record: (word) => post({ op: 'record', id, word }),
    reset: () => post({ op: 'reset', id }),
    close: () => { if (sessions.delete(id)) post({ op: 'close', id }); },
  };
}
