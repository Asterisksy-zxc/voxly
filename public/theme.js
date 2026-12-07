// Voxly — theme.js
// Тема до того, как страница нарисуется, — без белой вспышки в тёмной теме.
// Подключается обычным <script> в <head> (не модулем). Выбор хранится в
// localStorage 'voxly-theme': 'auto' (как в системе) | 'light' | 'dark'.
// Переключение — в ui.js (кнопка в шапке и «Настройки → Текст»).
(function () {
  var pick = 'auto';
  try { pick = localStorage.getItem('voxly-theme') || 'auto'; } catch (e) {}
  var dark = pick === 'dark' || (pick === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
