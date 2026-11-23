# Voxly для Windows и Android

| | Что внутри | Где сервер |
|---|---|---|
| **Voxly.exe** (`apps/desktop`) | Electron + сервер Voxly + модели голоса и жестов | на этом же компьютере |
| **Voxly.apk** (`apps/mobile`) | Capacitor: интерфейс из `public/` | Voxly.exe на компьютере в той же Wi‑Fi сети или сервер в интернете |

Интерфейс один и тот же — `public/`. Приложения берут его при сборке, отдельно ничего не правится.

## Windows (.exe)

```
cd apps/desktop
npm install
node node_modules/electron/install.js   # npm 11 не скачивает Electron сам
npm run dist                            # → dist/Voxly-Setup-5.0.0.exe
```

`npm run dist` сначала собирает сервер в `apps/desktop/server` (`stage.mjs`: server.js, sign/, public/, models/, node_modules без чужих платформ), затем electron-builder делает установщик. Модели должны быть скачаны в корне (`npm run models`).

- Ключ Gemini вводится при первом запуске, хранится в `%APPDATA%\Voxly\settings.json`, зашифрованный Windows (DPAPI). В установщик ключ не попадает. Для переносной установки можно положить `.env` с `GEMINI_API_KEY` рядом с `Voxly.exe`.
- Код доступа генерируется при первом запуске (6 цифр). Голоса, журналы и `server.log` лежат там же, в `%APPDATA%\Voxly`.
- Сервер слушает порт 3000 (если он занят — следующий свободный) на всех сетевых адресах, поэтому к нему подключается телефон. Адрес и код показаны в «Настройки → Подключение».
- `npm start` запускает приложение без сборки установщика.

## Android (.apk)

Нужны Android SDK (platform 36, build-tools 36) и JDK 21+.

```
cd apps/mobile
npm install
npm run apk        # → dist/Voxly-5.0.0.apk (отладочная подпись)
```

`build-apk.mjs` копирует `public/` в `www/` (`prepare.mjs` добавляет `window.VOXLY_APP = 'android'`), выполняет `cap sync` и `gradlew assembleDebug`. SDK ищется в `ANDROID_HOME` или `%LOCALAPPDATA%\Android\Sdk`, JDK — в `JAVA_HOME` или `C:\Program Files\Java`.

Страница в приложении открыта как `http://localhost` — это безопасный адрес для WebView, поэтому работают микрофон и камера, и при этом можно ходить к серверу в Wi‑Fi по `http://` и `ws://`.

При первом запуске приложение открывает «Настройки → Подключение»: адрес сервера (например, `192.168.1.5:3000`) и код доступа.
