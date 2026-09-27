// Voxly — i18n.js
// Язык сайта: русский, қазақша, English. Ключ — русский текст (он же
// запасной вариант): t('Настройки') → 'Settings' / 'Баптаулар'.
// Язык распознавания речи выбирается отдельно (в чате и настройках).

const STORE = 'voxly-site-lang';

export const LANGS = [
  ['ru', 'Рус', 'Русский'],
  ['kk', 'Қаз', 'Қазақша'],
  ['en', 'Eng', 'English'],
];

const LOCALES = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-GB' };

function initial() {
  try { const s = localStorage.getItem(STORE); if (LOCALES[s]) return s; } catch {}
  const nav = (navigator.languages || [navigator.language || 'ru']).map((x) => String(x).toLowerCase());
  for (const l of nav) { if (l.startsWith('kk')) return 'kk'; if (l.startsWith('ru')) return 'ru'; if (l.startsWith('en')) return 'en'; }
  return 'ru';
}

let lang = 'ru'; // задаётся в конце файла, когда словарь готов

export const getLang = () => lang;
export const locale = () => LOCALES[lang];

export function setLang(next) {
  if (!LOCALES[next] || next === lang) return false;
  lang = next;
  try { localStorage.setItem(STORE, lang); } catch {}
  applyDocument();
  return true;
}

function applyDocument() {
  document.documentElement.lang = lang;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = t('Voxly — живые субтитры разговора: видно, кто и что сказал. Для глухих и слабослышащих.');
}

export function t(ru) {
  if (lang === 'ru') return ru;
  const v = DICT[lang][ru];
  return v === undefined ? ru : v;
}

// Текст с разметкой (заголовки со словом рукописным шрифтом)
export function th(key) {
  return HTML[lang][key] ?? HTML.ru[key];
}

// Число + слово: tp(5, ['участник', 'участника', 'участников'])
export function tp(n, forms) {
  if (lang === 'ru') {
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? forms[0] : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? forms[1] : forms[2];
  }
  if (lang === 'kk') return DICT.kk[forms[0]] ?? forms[0]; // в казахском после числа форма не меняется
  return n === 1 ? DICT.en[forms[0]] : DICT.en[forms[2]];
}

// Сцена на главной: разговор на языке сайта
const HERO = {
  ru: [
    { who: 0, name: 'Анна', text: 'Друзья, все меня слышат?' },
    { who: 1, name: 'Марат', text: 'Да, отлично видно субтитры!' },
    { who: 0, name: 'Анна', text: 'Тогда начнём: сегодня три вопроса.' },
    { who: 1, name: 'Марат', text: 'Записываю, продолжай.' },
    { who: 0, name: 'Анна', text: 'Первый — расписание на следующую неделю.' },
    { who: 1, name: 'Марат', text: 'Мне удобно в среду после обеда.' },
  ],
  kk: [
    { who: 0, name: 'Айгерім', text: 'Достар, бәріңіз мені естисіз бе?' },
    { who: 1, name: 'Марат', text: 'Иә, субтитрлер жақсы көрінеді!' },
    { who: 0, name: 'Айгерім', text: 'Онда бастайық: бүгін үш сұрақ бар.' },
    { who: 1, name: 'Марат', text: 'Жазып отырмын, жалғастыр.' },
    { who: 0, name: 'Айгерім', text: 'Біріншісі — келесі аптаның кестесі.' },
    { who: 1, name: 'Марат', text: 'Маған сәрсенбі түстен кейін ыңғайлы.' },
  ],
  en: [
    { who: 0, name: 'Anna', text: 'Hi everyone, can you all hear me?' },
    { who: 1, name: 'Mark', text: 'Yes, the captions look great!' },
    { who: 0, name: 'Anna', text: 'Then let’s start: three topics today.' },
    { who: 1, name: 'Mark', text: 'Taking notes, go ahead.' },
    { who: 0, name: 'Anna', text: 'First — next week’s schedule.' },
    { who: 1, name: 'Mark', text: 'Wednesday afternoon works for me.' },
  ],
};
export const heroScript = () => HERO[lang];

const HTML = {
  ru: {
    'title.see': 'Речь, которую <span class="script">видно</span>',
    'intro.title': 'Voxly слышит разговор, <span class="highlight">определяет говорящих</span> и показывает субтитры <span class="highlight gold">без задержек</span> — понятно, кто и что сказал.',
    'cta.title': 'Сделаем разговор <span class="script">понятным</span> для всех',
  },
  kk: {
    'title.see': '<span class="script">Көзге</span> көрінетін сөз',
    'intro.title': 'Voxly әңгімені естиді, <span class="highlight">кім сөйлеп тұрғанын ажыратады</span> және субтитрлерді <span class="highlight gold">кідіріссіз</span> көрсетеді — кім не айтқаны бірден түсінікті.',
    'cta.title': 'Әңгімені барлығына <span class="script">түсінікті</span> етейік',
  },
  en: {
    'title.see': 'Speech you can <span class="script">see</span>',
    'intro.title': 'Voxly hears the conversation, <span class="highlight">tells speakers apart</span> and shows captions <span class="highlight gold">with no delay</span> — so you know who said what.',
    'cta.title': 'Let’s make every conversation <span class="script">clear</span> for everyone',
  },
};

const DICT = { en: {}, kk: {} };
// [русский, English, қазақша]
const ROWS = [
  ['Voxly — живые субтитры разговора: видно, кто и что сказал. Для глухих и слабослышащих.', 'Voxly — live captions for conversations: see who said what. For deaf and hard-of-hearing people.', 'Voxly — әңгімеге арналған тікелей субтитрлер: кім не айтқаны көрініп тұрады. Естімейтін және нашар еститін адамдарға арналған.'],
  ['Язык сайта', 'Site language', 'Сайт тілі'],
  ['Voxly, на главную', 'Voxly, home', 'Voxly, басты бет'],
  ['Основная навигация', 'Main navigation', 'Негізгі мәзір'],
  ['Возможности', 'Features', 'Мүмкіндіктер'],
  ['Как это работает', 'How it works', 'Қалай жұмыс істейді'],
  ['Отзывы', 'Reviews', 'Пікірлер'],
  ['Тарифы', 'Pricing', 'Тарифтер'],
  ['Контакты', 'Contact', 'Байланыс'],
  ['Настройки', 'Settings', 'Баптаулар'],
  ['Открыть чат', 'Open chat', 'Чатты ашу'],
  ['Открыть меню', 'Open menu', 'Мәзірді ашу'],
  ['Вокси — маскот Voxly', 'Voxie — the Voxly mascot', 'Вокси — Voxly маскоты'],
  ['Собеседник', 'Speaker', 'Сөйлеуші'],
  ['Роли по именам', 'Name every voice', 'Әр дауысқа — есім'],
  ['Подпишите собеседника — «учитель», «врач», «мама». Voxly запомнит голос и узнает его в следующий раз.', 'Label a speaker — “teacher”, “doctor”, “mom”. Voxly remembers the voice and recognises it next time.', 'Сөйлеушіге ат беріңіз — «мұғалім», «дәрігер», «анам». Voxly дауысты есте сақтап, келесі жолы таниды.'],
  ['Нажмите «Подписать» рядом с человеком и впишите имя или роль.', 'Click “Label” next to a person and type a name or role.', 'Адамның жанындағы «Атау» батырмасын басып, есімін не рөлін жазыңыз.'],
  ['Голос запоминается на этом компьютере — в следующий раз подпись появится сама, с галочкой ✓.', 'The voice is stored on this computer — next time the label appears by itself, with a ✓.', 'Дауыс осы компьютерде сақталады — келесі жолы атау өзі ✓ белгісімен шығады.'],
  ['Скажите «меня зовут Анна» — имя подставится автоматически.', 'Say “my name is Anna” — the name fills in automatically.', '«Менің атым Айгерім» деңіз — есім өзі қойылады.'],
  ['Если один человек разделился на два голоса, подпишите их одним именем — они станут одним собеседником.', 'If one person was split into two voices, give them the same name — they become one speaker.', 'Бір адам екі дауысқа бөлініп кетсе, екеуіне бір есім беріңіз — олар бір сөйлеушіге айналады.'],
  ['Работает всюду', 'Works anywhere', 'Кез келген жерде'],
  ['На встречах, лекциях, в магазине и дома. Хватит микрофона ноутбука или телефона.', 'At meetings, lectures, in shops and at home. A laptop or phone microphone is enough.', 'Кездесуде, дәрісте, дүкенде және үйде. Ноутбук не телефон микрофоны жеткілікті.'],
  ['Любой язык и смешанная речь — язык определяется сам.', 'Any language, even mixed — detected automatically.', 'Кез келген тіл, аралас сөйлеу де — тіл өзі анықталады.'],
  ['Тихий или дальний голос автоматически усиливается.', 'Quiet or distant voices are boosted automatically.', 'Ақырын не алыстағы дауыс өзі күшейтіледі.'],
  ['Крупный текст до 56 px, у каждого собеседника свой цвет.', 'Large text up to 56 px, a colour for each speaker.', '56 px-ге дейін ірі мәтін, әр сөйлеушінің өз түсі бар.'],
  ['Открывается в браузере: ноутбук, телефон, планшет — ничего устанавливать не нужно.', 'Runs in the browser: laptop, phone, tablet — nothing to install.', 'Браузерде ашылады: ноутбук, телефон, планшет — ештеңе орнатудың қажеті жоқ.'],
  ['Голоса — на вашем устройстве', 'Voices stay on your device', 'Дауыстар — өз құрылғыңызда'],
  ['Отпечатки голосов хранятся только у вас. Записи разговоров нигде не сохраняются.', 'Voice prints are kept only by you. Conversations are never recorded.', 'Дауыс іздері тек сізде сақталады. Әңгімелер ешқайда жазылмайды.'],
  ['Кто говорит, определяется прямо на компьютере, без интернета.', 'Who is speaking is worked out right on the computer, offline.', 'Кім сөйлеп тұрғаны интернетсіз, тікелей компьютерде анықталады.'],
  ['В интернет уходит только звук для расшифровки текста — и нигде не сохраняется.', 'Only the audio for transcription goes online — and it is not stored.', 'Интернетке тек мәтінге айналдыруға арналған дыбыс кетеді — ол сақталмайды.'],
  ['Ключ Gemini остаётся на сервере и не попадает в браузер.', 'The Gemini key stays on the server and never reaches the browser.', 'Gemini кілті серверде қалады, браузерге түспейді.'],
  ['История разговора хранится только в вашем браузере, её можно очистить в один клик.', 'Conversation history lives only in your browser and can be cleared in one click.', 'Әңгіме тарихы тек браузеріңізде сақталады, оны бір басумен өшіруге болады.'],
  ['Слушаем', 'We listen', 'Тыңдаймыз'],
  ['Приложение слушает разговор через микрофон ноутбука, телефона или внешний микрофон.', 'The app listens through a laptop, phone or external microphone.', 'Қосымша әңгімені ноутбук, телефон не сыртқы микрофон арқылы тыңдайды.'],
  ['Распознаём', 'We recognise', 'Танимыз'],
  ['Определяем, сколько человек говорит, и отличаем один голос от другого.', 'We work out how many people are talking and tell one voice from another.', 'Қанша адам сөйлеп тұрғанын анықтап, дауыстарды бір-бірінен ажыратамыз.'],
  ['Показываем', 'We show', 'Көрсетеміз'],
  ['На экране появляется текст с указанием, кто именно сейчас говорит.', 'Text appears on screen showing exactly who is speaking.', 'Экранда дәл қазір кім сөйлеп тұрғаны көрсетілген мәтін шығады.'],
  ['Больше не переспрашиваю по три раза — сразу вижу, кто и что сказал.', 'I no longer ask people to repeat themselves three times — I see who said what right away.', 'Енді үш рет қайта сұрамаймын — кім не айтқанын бірден көремін.'],
  ['Марина К.', 'Marina K.', 'Марина К.'],
  ['преподаватель русского языка', 'language teacher', 'тіл мұғалімі'],
  ['МК', 'MK', 'МК'],
  ['Дочь стала увереннее общаться на групповых встречах.', 'My daughter is more confident in group meetings now.', 'Қызым топтық кездесулерде өзін сенімдірек сезінетін болды.'],
  ['Дмитрий О.', 'Dmitry O.', 'Дмитрий О.'],
  ['родитель ребёнка с нарушением слуха', 'parent of a child with hearing loss', 'есту қабілеті бұзылған баланың ата-анасы'],
  ['ДО', 'DO', 'ДО'],
  ['Использую на лекциях — студенты с нарушением слуха ничего не пропускают.', 'I use it in lectures — students with hearing loss don’t miss a thing.', 'Дәрістерде қолданамын — есту қабілеті нашар студенттер ештеңені жібермейді.'],
  ['Анна В.', 'Anna V.', 'Анна В.'],
  ['преподаватель', 'lecturer', 'оқытушы'],
  ['АВ', 'AV', 'АВ'],
  ['Бесплатно', 'Free', 'Тегін'],
  ['Чтобы попробовать основные возможности', 'To try the core features', 'Негізгі мүмкіндіктерді байқап көру үшін'],
  ['До 2 говорящих', 'Up to 2 speakers', '2 сөйлеушіге дейін'],
  ['Субтитры в реальном времени', 'Real-time captions', 'Нақты уақыттағы субтитрлер'],
  ['История разговоров 7 дней', '7-day conversation history', '7 күндік әңгіме тарихы'],
  ['Попробовать бесплатно', 'Try it free', 'Тегін байқап көру'],
  ['Плюс', 'Plus', 'Плюс'],
  ['Для регулярного использования', 'For regular use', 'Тұрақты қолдануға'],
  ['До 6 говорящих', 'Up to 6 speakers', '6 сөйлеушіге дейін'],
  ['Безлимитная история и экспорт', 'Unlimited history and export', 'Шексіз тарих және экспорт'],
  ['Работа офлайн на устройстве', 'Works offline on the device', 'Құрылғыда офлайн жұмыс'],
  ['Выбрать план', 'Choose plan', 'Жоспарды таңдау'],
  ['популярный', 'popular', 'танымал'],
  ['Свой план', 'Custom plan', 'Жеке жоспар'],
  ['Соберите план под свои задачи', 'Build a plan around your needs', 'Жоспарды өз қажетіңізге қарай құрыңыз'],
  ['от 5 990 ₸', 'from 5 990 ₸', '5 990 ₸-ден'],
  ['Выберите число говорящих и языков', 'Pick the number of speakers and languages', 'Сөйлеушілер мен тілдер санын таңдаңыз'],
  ['Подключайте только нужные функции', 'Turn on only the features you need', 'Тек қажет функцияларды қосыңыз'],
  ['Оплата по фактическому использованию', 'Pay for what you actually use', 'Нақты пайдаланғаныңыз үшін төлем'],
  ['Настроить план', 'Set up plan', 'Жоспарды баптау'],
  ['гибкий', 'flexible', 'икемді'],
  ['Ответим в течение рабочего дня', 'We reply within one working day', 'Бір жұмыс күні ішінде жауап береміз'],
  ['Онлайн-чат', 'Live chat', 'Онлайн-чат'],
  ['Прямо на сайте, без звонков', 'Right on the site, no calls', 'Тікелей сайтта, қоңыраусыз'],
  ['Пн–Пт, 9:00–20:00', 'Mon–Fri, 9:00–20:00', 'Дс–Жм, 9:00–20:00'],
  ['Быстрые ответы в мессенджере', 'Quick answers in the messenger', 'Мессенджерде жылдам жауап'],
  ['Voxly — живая расшифровка разговора', 'Voxly — live conversation transcription', 'Voxly — әңгіменің тікелей мәтіні'],
  ['Бета', 'Beta', 'Бета'],
  ['Точно', 'Accurate', 'Дәл'],
  ['Голос виден, а не только слышен', 'A voice you can see, not just hear', 'Дауыс естіліп қана қоймай, көрінеді'],
  ['Voxly распознаёт голоса участников разговора и показывает субтитры с указанием, кто говорит, — просто и без задержек.', 'Voxly recognises the voices in a conversation and shows captions that say who is speaking — simply and with no delay.', 'Voxly әңгімеге қатысушылардың дауысын танып, кім сөйлеп тұрғанын көрсететін субтитрлер шығарады — оңай әрі кідіріссіз.'],
  ['Без задержек', 'No delay', 'Кідіріссіз'],
  ['Для встреч', 'For meetings', 'Кездесулерге'],
  ['Голос распознан', 'Voice recognised', 'Дауыс танылды'],
  ['прямой эфир', 'live', 'тікелей эфир'],
  ['Технология, которая помогает быть в диалоге, а не угадывать слова по губам.', 'Technology that keeps you in the conversation instead of lip-reading guesses.', 'Сөзді ерннен оқып тапқаннан гөрі, әңгімеге толық қатысуға көмектесетін технология.'],
  ['Подробнее', 'More', 'Толығырақ'],
  ['Свернуть', 'Less', 'Жасыру'],
  ['Три простых шага до ясного разговора', 'Three simple steps to a clear conversation', 'Түсінікті әңгімеге дейін үш қарапайым қадам'],
  ['От сказанного слова до текста на экране — меньше секунды.', 'From spoken word to text on screen — under a second.', 'Айтылған сөзден экрандағы мәтінге дейін — бір секундтан аз.'],
  ['Что говорят те, кто уже пользуется Voxly', 'What Voxly users say', 'Voxly-ді қолданушылар не дейді'],
  ['Начните бесплатно — переходите на другой план, когда понадобится', 'Start free — switch plans whenever you need', 'Тегін бастаңыз — қажет болғанда басқа жоспарға өтіңіз'],
  ['/ мес', '/ mo', '/ ай'],
  ['Связаться с нами', 'Get in touch', 'Бізбен байланыс'],
  ['Мы на связи в текстовом формате — звонить не нужно', 'We’re reachable in writing — no calls needed', 'Бізбен жазбаша байланысуға болады — қоңырау шалудың қажеті жоқ'],
  ['Положите телефон или ноутбук между собеседниками — и читайте разговор.', 'Put a phone or laptop between the speakers — and read the conversation.', 'Телефонды не ноутбукты сөйлесушілердің ортасына қойыңыз — әңгімені оқи беріңіз.'],
  ['Сегодня', 'Today', 'Бүгін'],
  ['Вчера', 'Yesterday', 'Кеше'],
  ['На главную', 'Home', 'Басты бет'],
  ['Открыть настройки', 'Open settings', 'Баптауларды ашу'],
  ['Почти не слышно — проверьте микрофон в настройках.', 'Barely audible — check the microphone in settings.', 'Әрең естіледі — баптаулардан микрофонды тексеріңіз.'],
  ['Язык разговора', 'Conversation language', 'Әңгіме тілі'],
  ['Участники', 'Participants', 'Қатысушылар'],
  ['совет', 'tip', 'кеңес'],
  ['Нажмите «Подписать» или на имя над репликой и впишите, например, «Врач» или «Мама» — Voxly запомнит голос и узнает его в следующий раз. В первые 10–20 секунд программа знакомится с голосами.', 'Click “Label” or the name above a message and type, say, “Doctor” or “Mom” — Voxly remembers the voice and recognises it next time. It takes 10–20 seconds to get to know the voices.', '«Атау» батырмасын не сөйлем үстіндегі есімді басып, мысалы, «Дәрігер» не «Анам» деп жазыңыз — Voxly дауысты есте сақтап, келесі жолы таниды. Алғашқы 10–20 секундта бағдарлама дауыстармен танысады.'],
  ['Живые субтитры', 'Live captions', 'Тікелей субтитрлер'],
  ['Голоса узнаются на этом устройстве', 'Voices are recognised on this device', 'Дауыстар осы құрылғыда танылады'],
  ['Здесь появится текст разговора. Каждый собеседник получит свой цвет. Нажмите на имя над репликой, чтобы подписать человека, — программа запомнит его голос.', 'The conversation will appear here. Each speaker gets a colour. Click the name above a message to label the person — Voxly will remember the voice.', 'Әңгіме мәтіні осында шығады. Әр сөйлеушіге өз түсі беріледі. Адамға ат беру үшін сөйлем үстіндегі есімді басыңыз — бағдарлама дауысын есте сақтайды.'],
  ['Уменьшить текст', 'Smaller text', 'Мәтінді кішірейту'],
  ['Увеличить текст', 'Larger text', 'Мәтінді үлкейту'],
  ['Скопировать весь текст разговора', 'Copy the whole conversation', 'Әңгіменің бүкіл мәтінін көшіру'],
  ['Скопировать текст', 'Copy text', 'Мәтінді көшіру'],
  ['Слушаю', 'Listening', 'Тыңдап тұрмын'],
  ['Запускаю…', 'Starting…', 'Іске қосылуда…'],
  ['Дописываю…', 'Finishing…', 'Аяқтап жатырмын…'],
  ['Готов слушать', 'Ready to listen', 'Тыңдауға дайын'],
  ['распознавание дописывает последние слова', 'finishing the last words', 'соңғы сөздер жазылып жатыр'],
  ['нажмите ■, чтобы остановить', 'tap ■ to stop', 'тоқтату үшін ■ басыңыз'],
  ['кнопка ■ или пробел — стоп', '■ button or Space — stop', '■ батырмасы не бос орын — тоқтату'],
  ['нажмите ▶, чтобы начать', 'tap ▶ to start', 'бастау үшін ▶ басыңыз'],
  ['кнопка ▶ или пробел — начать', '▶ button or Space — start', '▶ батырмасы не бос орын — бастау'],
  ['Остановить', 'Stop', 'Тоқтату'],
  ['Начать слушать', 'Start listening', 'Тыңдауды бастау'],
  ['Положите ноутбук или телефон между собеседниками и нажмите кнопку ▶.', 'Put the laptop or phone between the speakers and press ▶.', 'Ноутбукты не телефонды сөйлесушілердің ортасына қойып, ▶ батырмасын басыңыз.'],
  ['Слушаю в реальном времени', 'Listening live', 'Нақты уақытта тыңдап тұрмын'],
  ['Не слушаю', 'Not listening', 'Тыңдамай тұрмын'],
  ['Голос знаком программе. Нажмите, чтобы переименовать; сотрите имя, чтобы забыть голос', 'Voxly knows this voice. Click to rename; clear the name to forget the voice', 'Бағдарлама бұл дауысты таниды. Атын өзгерту үшін басыңыз; дауысты ұмыту үшін есімді өшіріңіз'],
  ['Имя распознано из речи. Нажмите, чтобы исправить — голос запомнится', 'Name picked up from speech. Click to correct — the voice will be remembered', 'Есім сөзден танылды. Түзету үшін басыңыз — дауыс есте сақталады'],
  ['Нажмите, чтобы подписать — голос запомнится', 'Click to label — the voice will be remembered', 'Ат беру үшін басыңыз — дауыс есте сақталады'],
  ['сейчас', 'now', 'қазір'],
  ['Говорит…', 'Speaking…', 'Сөйлеп тұр…'],
  [' · узнан', ' · recognised', ' · танылды'],
  ['Голос знаком. Нажмите, чтобы переименовать', 'Known voice. Click to rename', 'Таныс дауыс. Атын өзгерту үшін басыңыз'],
  ['Переименовать:', 'Rename:', 'Атын өзгерту:'],
  ['Подписать', 'Label', 'Атау'],
  ['Удалить из разговора', 'Remove from conversation', 'Әңгімеден алып тастау'],
  ['Удалить из разговора:', 'Remove from conversation:', 'Әңгімеден алып тастау:'],
  ['Собеседники появятся здесь, как только кто-нибудь заговорит.', 'Speakers will appear here as soon as someone talks.', 'Біреу сөйлей бастаған бойда сөйлеушілер осында шығады.'],
  ['Имя собеседника', 'Speaker name', 'Сөйлеушінің есімі'],
  ['Имя сохранено. Чтобы Voxly запомнил голос, подписывайте человека во время разговора.', 'Name saved. For Voxly to remember the voice, label people during a conversation.', 'Есім сақталды. Voxly дауысты есте сақтауы үшін адамға әңгіме кезінде ат беріңіз.'],
  ['Секунду — дописываю последние слова', 'One second — finishing the last words', 'Бір сәт — соңғы сөздерді жазып жатырмын'],
  ['Пока нечего копировать', 'Nothing to copy yet', 'Әзірге көшіретін ештеңе жоқ'],
  ['Текст разговора скопирован', 'Conversation copied', 'Әңгіме мәтіні көшірілді'],
  ['Не удалось скопировать — браузер запретил доступ к буферу', 'Couldn’t copy — the browser blocked clipboard access', 'Көшіру мүмкін болмады — браузер буферге рұқсат бермеді'],
  ['Браузер не разрешает копирование — используйте «Экспорт» в настройках', 'The browser doesn’t allow copying — use “Export” in settings', 'Браузер көшіруге рұқсат бермейді — баптаулардағы «Экспортты» қолданыңыз'],
  ['Текст', 'Text', 'Мәтін'],
  ['Микрофон', 'Microphone', 'Микрофон'],
  ['Распознавание', 'Recognition', 'Тану'],
  ['Голоса', 'Voices', 'Дауыстар'],
  ['Данные', 'Data', 'Деректер'],
  ['Разделы настроек', 'Settings sections', 'Баптаулар бөлімдері'],
  ['Как выглядят субтитры в чате', 'How captions look in the chat', 'Чаттағы субтитрлердің көрінісі'],
  ['Размер шрифта', 'Font size', 'Қаріп өлшемі'],
  ['Показывать время у реплик', 'Show message times', 'Сөйлемдердің уақытын көрсету'],
  ['Время справа от сообщения', 'Time to the right of the message', 'Уақыт хабарламаның оң жағында'],
  ['Показывать описание голоса', 'Show voice description', 'Дауыс сипаттамасын көрсету'],
  ['Тембр и высота рядом с именем', 'Timbre and pitch next to the name', 'Тембр мен биіктік есімнің жанында'],
  ['Предпросмотр', 'Preview', 'Алдын ала қарау'],
  ['Адам', 'Adam', 'Адам'],
  ['Меня зовут Адам.', 'My name is Adam.', 'Менің атым Адам.'],
  ['Откуда Voxly слышит разговор', 'Where Voxly hears the conversation from', 'Voxly әңгімені қайдан естиді'],
  ['Устройство', 'Device', 'Құрылғы'],
  ['Микрофон по умолчанию', 'Default microphone', 'Әдепкі микрофон'],
  ['Уровень сигнала', 'Signal level', 'Сигнал деңгейі'],
  ['Проверить микрофон', 'Test microphone', 'Микрофонды тексеру'],
  ['Остановить проверку', 'Stop test', 'Тексеруді тоқтату'],
  ['Шумоподавление и автоусиление браузера выключены специально: они «съедают» тихую и дальнюю речь и портят отпечаток голоса. Тихие голоса Voxly усиливает сам (до ×30). Внешний USB-микрофон или петличка заметно лучше встроенного.', 'The browser’s noise suppression and auto-gain are off on purpose: they swallow quiet and distant speech and spoil voice prints. Voxly boosts quiet voices itself (up to ×30). An external USB or clip-on mic works noticeably better than a built-in one.', 'Браузердің шуды басу және автокүшейту функциялары әдейі өшірілген: олар ақырын және алыстағы сөзді «жұтып», дауыс ізін бұзады. Ақырын дауыстарды Voxly өзі күшейтеді (×30-ға дейін). Сыртқы USB-микрофон не қыстырма микрофон кіріктірілгеннен әлдеқайда жақсы.'],
  ['Язык', 'Language', 'Тіл'],
  ['Текст распознаёт Gemini: он сам определяет язык и понимает смешанную речь. «Только русский» или «Только English» немного точнее, если разговор идёт на одном языке. Редкие имена и термины впишите в файл keyterms.txt — по одному в строке.', 'Text is recognised by Gemini: it detects the language itself and understands mixed speech. Picking a single language is slightly more accurate when the whole conversation is in it. Add rare names and terms to keyterms.txt, one per line.', 'Мәтінді Gemini таниды: ол тілді өзі анықтап, аралас сөйлеуді түсінеді. Әңгіме бір тілде жүрсе, сол тілді ғана таңдау сәл дәлірек. Сирек есімдер мен терминдерді keyterms.txt файлына әр жолға бір-бірден жазыңыз.'],
  ['Подписи участников и знакомые голоса', 'Participant labels and known voices', 'Қатысушы атаулары және таныс дауыстар'],
  ['В этом разговоре', 'In this conversation', 'Осы әңгімеде'],
  ['Знакомые голоса', 'Known voices', 'Таныс дауыстар'],
  ['хранятся в voices.json на устройстве с Voxly', 'stored in voices.json on the Voxly device', 'Voxly құрылғысындағы voices.json файлында сақталады'],
  ['Загружаю…', 'Loading…', 'Жүктелуде…'],
  ['Чтобы Voxly запомнил голос, подпишите человека во время разговора. Корзина убирает собеседника только из этого разговора (например, если шум приняли за человека), а «Забыть» стирает знакомый голос насовсем. Если один человек определился несколькими голосами, подпишите их одним именем.', 'To make Voxly remember a voice, label the person during a conversation. The bin removes a speaker from this conversation only (e.g. if noise was taken for a person), while “Forget” erases a known voice for good. If one person was split into several voices, give them the same name.', 'Voxly дауысты есте сақтауы үшін адамға әңгіме кезінде ат беріңіз. Себет сөйлеушіні тек осы әңгімеден алып тастайды (мысалы, шуды адам деп қабылдаса), ал «Ұмыту» таныс дауысты біржола өшіреді. Бір адам бірнеше дауыс болып анықталса, оларға бір есім беріңіз.'],
  ['История разговора в этом браузере', 'Conversation history in this browser', 'Осы браузердегі әңгіме тарихы'],
  ['Экспорт истории', 'Export history', 'Тарихты экспорттау'],
  ['Скачать текст разговора в TXT', 'Download the conversation as TXT', 'Әңгіме мәтінін TXT түрінде жүктеу'],
  ['Очистить историю', 'Clear history', 'Тарихты тазалау'],
  ['Удалить текст разговора с экрана и из браузера', 'Remove the conversation from the screen and the browser', 'Әңгіме мәтінін экраннан және браузерден өшіру'],
  ['Хранить историю в этом браузере', 'Keep history in this browser', 'Тарихты осы браузерде сақтау'],
  ['Текст разговора останется после перезагрузки страницы. На сервер он не сохраняется', 'The conversation stays after reloading the page. It is not saved on the server', 'Бетті қайта жүктегеннен кейін де әңгіме мәтіні қалады. Ол серверге сақталмайды'],
  ['К разговору', 'Back to chat', 'Әңгімеге оралу'],
  ['Изменения сохраняются сразу', 'Changes are saved instantly', 'Өзгерістер бірден сақталады'],
  ['Изменения сохранены', 'Changes saved', 'Өзгерістер сақталды'],
  ['Язык меняется, когда разговор остановлен.', 'The language can be changed when the conversation is stopped.', 'Тілді әңгіме тоқтағанда ауыстыруға болады.'],
  ['Идёт разговор — уровень показан по живому звуку. Другой микрофон включится при следующем запуске.', 'A conversation is running — the level shows live sound. Another mic will be used next time you start.', 'Әңгіме жүріп жатыр — деңгей тікелей дыбыс бойынша көрсетілген. Басқа микрофон келесі іске қосқанда қосылады.'],
  ['Скажите что-нибудь — столбики должны доходить до середины.', 'Say something — the bars should reach the middle.', 'Бірдеңе айтыңыз — бағандар ортасына дейін жетуі керек.'],
  ['Изменить', 'Edit', 'Өзгерту'],
  ['Пока никто не говорил. Начните разговор на странице «Чат».', 'Nobody has spoken yet. Start a conversation on the “Chat” page.', 'Әзірге ешкім сөйлеген жоқ. Әңгімені «Чат» бетінде бастаңыз.'],
  ['» удалён из разговора', '” removed from the conversation', '» әңгімеден алынды'],
  ['Вернуть', 'Undo', 'Қайтару'],
  ['Точно удалить?', 'Really delete?', 'Шынымен өшіру керек пе?'],
  ['Забыть', 'Forget', 'Ұмыту'],
  ['Голос «', 'Voice “', '«'],
  ['» забыт — Voxly больше не будет его узнавать', '” forgotten — Voxly won’t recognise it any more', '» дауысы ұмытылды — Voxly оны енді танымайды'],
  ['Не удалось удалить голос — сервер Voxly запущен?', 'Couldn’t delete the voice — is the Voxly server running?', 'Дауысты өшіру мүмкін болмады — Voxly сервері қосулы ма?'],
  ['Нужен код доступа — он спрашивается при первом запуске разговора.', 'An access code is needed — you’ll be asked for it when you first start a conversation.', 'Кіру коды керек — ол әңгімені алғаш бастағанда сұралады.'],
  ['с речи в отпечатке', 's of speech in the voice print', 'с сөз дауыс ізінде'],
  ['отпечаток голоса сохранён', 'voice print saved', 'дауыс ізі сақталды'],
  ['Забыть голос', 'Forget voice', 'Дауысты ұмыту'],
  ['Пока нет. Подпишите человека во время разговора — его голос появится здесь.', 'None yet. Label someone during a conversation — their voice will appear here.', 'Әзірге жоқ. Әңгіме кезінде адамға ат беріңіз — оның дауысы осында шығады.'],
  ['Не удалось получить список — сервер Voxly запущен?', 'Couldn’t load the list — is the Voxly server running?', 'Тізімді алу мүмкін болмады — Voxly сервері қосулы ма?'],
  ['Микрофон доступен только по https:// или на localhost', 'The microphone only works over https:// or on localhost', 'Микрофон тек https:// арқылы не localhost-та жұмыс істейді'],
  ['Нет доступа к микрофону. Разрешите его в настройках браузера.', 'No microphone access. Allow it in the browser settings.', 'Микрофонға рұқсат жоқ. Оны браузер баптауларында рұқсат етіңіз.'],
  ['Выбранный ранее (сейчас не подключён)', 'Previously selected (not connected now)', 'Бұрын таңдалған (қазір қосылмаған)'],
  ['Нажмите «Проверить микрофон» и разрешите доступ — появятся названия устройств.', 'Click “Test microphone” and allow access — device names will appear.', '«Микрофонды тексеру» батырмасын басып, рұқсат беріңіз — құрылғылардың атаулары шығады.'],
  ['Voxly — речь, которую видно', 'Voxly — speech you can see', 'Voxly — көзге көрінетін сөз'],
  ['Разговор · Voxly', 'Chat · Voxly', 'Әңгіме · Voxly'],
  ['Настройки · Voxly', 'Settings · Voxly', 'Баптаулар · Voxly'],
  ['История будет храниться в этом браузере', 'History will be kept in this browser', 'Тарих осы браузерде сақталады'],
  ['История больше не хранится в браузере', 'History is no longer kept in the browser', 'Тарих енді браузерде сақталмайды'],
  ['Новый микрофон включится при следующем запуске', 'The new microphone will be used next time you start', 'Жаңа микрофон келесі іске қосқанда қосылады'],
  ['Пока нечего сохранять — разговор пуст', 'Nothing to save yet — the conversation is empty', 'Әзірге сақтайтын ештеңе жоқ — әңгіме бос'],
  ['Файл с текстом разговора скачан', 'Conversation file downloaded', 'Әңгіме мәтіні бар файл жүктелді'],
  ['Нажмите ещё раз, чтобы удалить', 'Click again to delete', 'Өшіру үшін тағы басыңыз'],
  ['История разговора удалена', 'Conversation history deleted', 'Әңгіме тарихы өшірілді'],
  ['голос определяется…', 'analysing voice…', 'дауыс анықталуда…'],
  ['низкий', 'low', 'төмен'],
  ['средний', 'medium', 'орташа'],
  ['высокий', 'high', 'жоғары'],
  ['глухой', 'muted', 'күңгірт'],
  ['мягкий', 'soft', 'жұмсақ'],
  ['звонкий', 'bright', 'жарқын'],
  ['резкий', 'sharp', 'өткір'],
  [' тембр', ' timbre', ' тембр'],
  [' с придыханием', ', breathy', ', демікпелі'],
  [' · речь ровная', ' · even speech', ' · сөзі бірқалыпты'],
  [' · речь с перепадами', ' · expressive speech', ' · сөзі құбылмалы'],
  [' голос', ' voice', ' дауыс'],
  ['Гц', 'Hz', 'Гц'],
  ['громко', 'loud', 'қатты'],
  ['тихо', 'quiet', 'ақырын'],
  ['Слушаю. Разные голоса получают разные цвета. Подпишите человека — в следующий раз Voxly узнает его сам.', 'Listening. Each voice gets its own colour. Label a person — next time Voxly will recognise them.', 'Тыңдап тұрмын. Әр дауысқа өз түсі беріледі. Адамға ат беріңіз — келесі жолы Voxly оны өзі таниды.'],
  ['Ошибка распознавания: ', 'Recognition error: ', 'Тану қатесі: '],
  ['Браузер даёт микрофон только по https:// или на http://localhost. Откройте Voxly по такому адресу.', 'The browser only allows the microphone over https:// or on http://localhost. Open Voxly at such an address.', 'Браузер микрофонды тек https:// не http://localhost арқылы береді. Voxly-ді осындай мекенжаймен ашыңыз.'],
  ['Жду разрешения на микрофон…', 'Waiting for microphone permission…', 'Микрофонға рұқсат күтілуде…'],
  ['Нет доступа к микрофону. Разрешите его в настройках браузера (значок замка слева от адреса).', 'No microphone access. Allow it in the browser settings (the lock icon left of the address).', 'Микрофонға рұқсат жоқ. Оны браузер баптауларында рұқсат етіңіз (мекенжайдың сол жағындағы құлып белгісі).'],
  ['Подключаюсь к распознаванию…', 'Connecting to recognition…', 'Тануға қосылуда…'],
  ['Неверный код доступа.', 'Wrong access code.', 'Кіру коды қате.'],
  ['Нужен код доступа.', 'Access code required.', 'Кіру коды керек.'],
  ['Неверный код. Введите код доступа:', 'Wrong code. Enter the access code:', 'Код қате. Кіру кодын енгізіңіз:'],
  ['Введите код доступа к Voxly:', 'Enter the Voxly access code:', 'Voxly кіру кодын енгізіңіз:'],
  ['Сервер недоступен. Он запущен? (окно с npm start не должно быть закрыто)', 'The server is unavailable. Is it running? (keep the npm start window open)', 'Сервер қолжетімсіз. Ол қосулы ма? (npm start терезесі жабылмауы керек)'],
  ['Не удалось включить обработку звука в этом браузере. Откройте Voxly в свежем Chrome, Edge или Firefox.', 'Couldn’t start audio processing in this browser. Open Voxly in an up-to-date Chrome, Edge or Firefox.', 'Бұл браузерде дыбысты өңдеуді қосу мүмкін болмады. Voxly-ді жаңа Chrome, Edge не Firefox-та ашыңыз.'],
  ['Дописываю последние слова…', 'Finishing the last words…', 'Соңғы сөздерді жазып жатырмын…'],
  ['Остановлено. Текст разговора сохранён на экране.', 'Stopped. The conversation stays on screen.', 'Тоқтатылды. Әңгіме мәтіні экранда сақталды.'],
  ['Любой язык, можно вперемешку', 'Any language, mixed is fine', 'Кез келген тіл, аралас та болады'],
  ['Только русский', 'Russian only', 'Тек орысша'],
  ['Только қазақша', 'Kazakh only', 'Тек қазақша'],
  ['Только English', 'English only', 'Тек ағылшынша'],
  ['участник', 'participant', 'қатысушы'],
  ['участника', 'participants', 'қатысушы'],
  ['участников', 'participants', 'қатысушы'],
  ['голос', 'voice', 'дауыс'],
  ['голоса', 'voices', 'дауыс'],
  ['голосов', 'voices', 'дауыс'],
  ['В разработке', 'In development', 'Әзірленуде'],
  ['Тарифы в разработке', 'Plans are in development', 'Тарифтер әзірленуде'],
  ['Платные планы и оплата скоро появятся. Пока Voxly можно пользоваться бесплатно.', 'Paid plans and payments are coming soon. For now, Voxly is free to use.', 'Ақылы жоспарлар мен төлем жақында қосылады. Әзірге Voxly-ды тегін қолдануға болады.'],
  ['Понятно', 'Got it', 'Түсінікті'],
  ['Закрыть', 'Close', 'Жабу'],
  ['Мероприятия', 'Events', 'Іс-шаралар'],
  ['Для мероприятий', 'For events', 'Іс-шараларға арналған'],
  ['Ссылка и QR-код — гостям не нужно вводить код', 'A link and QR code — guests don’t need to type the code', 'Сілтеме мен QR-код — қонақтарға код енгізудің қажеті жоқ'],
  ['Код доступа', 'Access code', 'Кіру коды'],
  ['Например, 768341', 'For example, 768341', 'Мысалы, 768341'],
  ['QR-код со ссылкой на чат', 'QR code with a link to the chat', 'Чатқа сілтемесі бар QR-код'],
  ['Скопировать ссылку', 'Copy link', 'Сілтемені көшіру'],
  ['Скачать QR-код', 'Download QR code', 'QR-кодты жүктеп алу'],
  ['Распечатайте QR-код или отправьте ссылку в чат мероприятия. Гость открывает её — и сразу может запускать разговор, код запомнится в его браузере. Чтобы после мероприятия закрыть доступ, заведите для него отдельный код: в ACCESS_CODE на Railway можно указать несколько кодов через запятую, а потом удалить лишний.', 'Print the QR code or send the link to the event chat. A guest opens it and can start a conversation right away — the code is remembered in their browser. To close access after the event, give it its own code: ACCESS_CODE on Railway accepts several codes separated by commas, and you can remove the extra one later.', 'QR-кодты басып шығарыңыз немесе сілтемені іс-шара чатына жіберіңіз. Қонақ оны ашады да, бірден сөйлесуді бастай алады — код оның браузерінде сақталады. Іс-шарадан кейін кіруді жабу үшін оған бөлек код жасаңыз: Railway-дегі ACCESS_CODE ішінде бірнеше кодты үтір арқылы жазуға болады, кейін артығын өшіресіз.'],
  ['Впишите код доступа — появятся ссылка и QR-код', 'Enter the access code to get a link and QR code', 'Кіру кодын жазыңыз — сілтеме мен QR-код пайда болады'],
  ['Не удалось загрузить QR-код', 'Couldn’t load the QR code', 'QR-кодты жүктеу мүмкін болмады'],
  ['QR-код скачан', 'QR code downloaded', 'QR-код жүктелді'],
  ['Ссылка скопирована', 'Link copied', 'Сілтеме көшірілді'],
];
for (const [ru, en, kk] of ROWS) { DICT.en[ru] = en; DICT.kk[ru] = kk; }

lang = initial();
applyDocument();
