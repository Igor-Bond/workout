/**
 * Ручная мутационная проверка: ловят ли проверки поломки, которые не должны
 * проходить (ПРО-02, Р-250).
 *
 * Зелёные проверки говорят лишь, что они ничего не нашли. Мутация отвечает на
 * обратный вопрос: если в код внести типичную поломку (сдвиг на единицу,
 * обратное направление сравнения, округление не туда), заметят ли проверки её?
 * Скрипт вносит ровно одну поломку в рабочее дерево, гонит весь набор через
 * `tools/ci-tests.mjs`, возвращает файл и пишет, «убит» мутант или «выжил».
 * Выживший мутант — дыра в проверках: на ней и надо дописать тест.
 *
 * Меняет файлы в рабочем дереве на время прогона, поэтому дерево должно быть
 * чистым, а прогон — не прерываться (файл возвращается в `finally`; если
 * процесс убили, `git checkout -- js` вернёт всё).
 *
 * Нужен запущенный локальный сервер (`tools/serve.ps1`), как для `ci-tests.mjs`.
 *
 * Запуск:  node tools/mutate.mjs [M5 M12 ...]   (без аргументов — все)
 * Адрес:   переменная MUTATE_URL, по умолчанию http://localhost:4173/tests/index.html
 * Ответ:   0 — все мутанты убиты и контроль M0 прошёл, 1 — иначе.
 */

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const КОРЕНЬ = fileURLToPath(new URL('../', import.meta.url));
const АДРЕС = process.env.MUTATE_URL || 'http://localhost:4173/tests/index.html';

/**
 * Мутанты: [файл, что заменить, на что]. Замена обязана находиться в файле
 * ровно один раз, иначе мутант считается устаревшим и прогон останавливается:
 * код ушёл вперёд, а мутант смотрит в пустоту.
 */
const МУТАНТЫ = {
    // Контроль: без изменений прогон обязан пройти, иначе «убит» ничего не значит
    M0: null,

    // Стартовый вес округляется вниз, а не к ближайшему шагу
    M2: ['js/core/estimate.js', 'Math.round(raw / STEP) * STEP', 'Math.floor(raw / STEP) * STEP'],

    // Каждая четырёхсотая запись теряется при отправке пакетом
    M5: ['js/services/sync.js', 'outgoing.slice(i, i + 400)', 'outgoing.slice(i, i + 399)'],

    // Месяц в имени файла копии считается от нуля
    M8: ['js/services/backup.js', 'pad(d.getMonth() + 1)', 'pad(d.getMonth())'],

    // Порог «есть вес» при переносе v1: теряются 1 кг и 0,5 кг
    M10: ['js/services/migrations.js', 'if (Number(s.weight) > 0) set.weight', 'if (Number(s.weight) > 1) set.weight'],
    M10b: ['js/services/migrations.js', 'if (Number(s.weight) > 0) set.weight', 'if (Number(s.weight) > 0.5) set.weight'],

    // Граница приёма смотрит назад, либо перечитывает уже полученное
    M12: ['js/services/sync.js', "where('syncedAt', '>', Timestamp.fromMillis(cursor))", "where('syncedAt', '<', Timestamp.fromMillis(cursor))"],
    M12b: ['js/services/sync.js', "where('syncedAt', '>', Timestamp.fromMillis(cursor))", "where('syncedAt', '>=', Timestamp.fromMillis(cursor))"],

    // Порог версии файла копии сдвинут: файл «из будущего» принимается
    M13: ['js/services/backup.js', 'Number(parsed.format) > FORMAT', 'Number(parsed.format) > FORMAT + 1'],

    // ----- Сервис-воркер: перехват запросов и стратегии (ПРО-04, Р-251) -----

    // Воркер перехватывает и записи (POST и прочее), а не только чтения
    M20: ['sw.js', "if (request.method !== 'GET') return;", 'if (false) return;'],

    // Воркер перехватывает чужие домены: Firebase, шрифты
    M21: ['sw.js', 'if (url.origin !== self.location.origin) return;', 'if (false) return;'],

    // «Сначала сеть» кладёт в кэш и ответ с ошибкой
    M22: ['sw.js', '\n        if (response && response.ok) cache.put(request, response.clone());\n        return response;\n    } catch {',
        '\n        if (response) cache.put(request, response.clone());\n        return response;\n    } catch {'],

    // «Сначала кэш» не смотрит в кэш
    M23: ['sw.js', 'const cached = await cache.match(request);\n    if (cached) return cached;\n\n    const response = await fetch(request);',
        'const cached = await cache.match(request);\n    if (false) return cached;\n\n    const response = await fetch(request);'],

    // Запас считается целым, когда не хватает одного адреса
    M24: ['sw.js', 'if (have >= PRECACHE_URLS.length) {', 'if (have >= PRECACHE_URLS.length - 1) {'],

    // Файл скрипта или стиля при отказе сети подменяется страницей index.html
    M25: ['sw.js', "if (url.pathname.includes('/js/') || url.pathname.endsWith('.css')) {\n        event.respondWith(networkFirst(request));",
        "if (url.pathname.includes('/js/') || url.pathname.endsWith('.css')) {\n        event.respondWith(networkFirst(request, 'index.html'));"],

    // Таймаут «сначала сети» растянут на два порядка: медленная сеть кэшу не уступает
    M26: ['sw.js', "setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT))", "setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT * 100))"],

    // «Сначала кэш» кладёт в кэш и ответ с ошибкой
    M27: ['sw.js', '\n    if (response && response.ok) cache.put(request, response.clone());\n    return response;\n}',
        '\n    if (response) cache.put(request, response.clone());\n    return response;\n}'],

    // ----- Завершение тренировки с экрана и загрузка копии (ПРО-04, Р-253) -----

    // «Завершить тренировку?»: отказ в окне не останавливает завершение
    M30: ['js/modules/session.js', 'if (!ok) return;\n\n    await finishWorkout(workout);', 'if (false) return;\n\n    await finishWorkout(workout);'],

    // Тренировка без подходов удаляется, что бы человек ни выбрал в окне
    M31: ['js/modules/session.js', "if (choice !== 'delete') return;\n\n        await dbService.deleteWorkout(workout.id);",
        "if (false) return;\n\n        await dbService.deleteWorkout(workout.id);"],

    // Закрытая тренировка оставляет идущий отдых
    M32: ['js/modules/session.js', 'haptics.tap();\n\n    restTimer.stop();\n    currentId = null;', 'haptics.tap();\n\n    currentId = null;'],

    // «Завершить» в разговоре после закрытого плана ничего не завершает
    M33: ['js/modules/session.js', "if (choice === 'finish') await finishWorkout(workout);\n        return;\n    }", "if (choice === 'finish') return;\n        return;\n    }"],

    // После завершения человек не попадает в итоги
    M34: ['js/modules/session.js', "    app.go('summary', workout.id, 'done');\n}", "    app.go('home');\n}"],

    // Окно подтверждения копии молчит о сказанном о себе
    M35: ['js/services/backup.js', 'if (Array.isArray(payload.state) && payload.state.length) {', 'if (false) {'],

    // Загрузка истории версии 1 не отличает уже загруженные тренировки
    M36: ['js/services/backup.js', 'result.workouts.filter((w) => !taken.has(w.startedAt))', 'result.workouts.filter(() => true)'],

    // Загрузка истории версии 1 заводит упражнения от пропущенных тренировок
    M37: ['js/services/backup.js', 'exercises: result.exercises.filter((e) => usedExercises.has(e.id)),', 'exercises: result.exercises,'],

    // Окно подтверждения называет на одну тренировку больше, чем в файле версии 1
    M38: ['js/services/backup.js', 'сколько: format.count(payload.v1.length, format.WORDS.workout)', 'сколько: format.count(payload.v1.length + 1, format.WORDS.workout)'],

    // Отметка отправки прыгает вперёд, как только чужие часы убежали (ДАН-03)
    M40: ['js/core/merge.js', 'nextSince(startedAt) {\n        return startedAt;', 'nextSince(startedAt) {\n        return startedAt + 86400000;'],

    // Метка из будущего принимается как есть (ДАН-03)
    M41: ['js/core/merge.js', 'if (!(stamp > now + CLOCK_SLACK)) return record;', 'if (true) return record;'],

    // Запас на расхождение часов отсутствует: минута вперёд уже «из будущего» (ДАН-03)
    M42: ['js/core/merge.js', 'if (!(stamp > now + CLOCK_SLACK)) return record;', 'if (!(stamp > now)) return record;'],

    // Приём не приводит метку из будущего к «сейчас» (ДАН-03)
    M43: ['js/services/sync.js', 'const remote = merge.tame(doc.data(), сейчас);', 'const remote = doc.data();'],

    // Откат часов назад не замечается (ДАН-03)
    M44: ['js/services/sync.js', 'const clockBack = sync.getLastSync() > startedAt + CLOCK_SLACK;', 'const clockBack = false;'],

    // Смена аккаунта не сбрасывает отметки обмена (ДАН-06)
    M45: ['js/services/sync.js', 'if (accountChanged) sync.reset();', 'if (false) sync.reset();'],

    // Слияния из облака не доводятся до конца (ДАН-04)
    M46: ['js/services/sync.js', 'await dbService.repointMerged();', ''],

    // Удачный обмен не снимает запись о неудаче (ДАН-08)
    M47: ['js/services/sync.js', 'sync.clearProblem();\n', '\n'],

    // Граница уборки надгробий забывает, что обмен был, когда он выключен (ДАН-08)
    M48: ['js/services/sync.js', '(sync.available || метка > 0)', 'sync.available'],

    // Надгробие не говорит, во что упражнение влилось (ДАН-04)
    M49: ['js/services/db.js', '{ deletedAt: now, updatedAt: now, mergedInto: targetId }', '{ deletedAt: now, updatedAt: now }'],

    // Цепочка слияний обрывается на первом же надгробии (ДАН-04)
    M50: ['js/services/db.js', 'id = row.mergedInto;', 'return null;'],

    // Удаление упражнения снова стирает запись совсем (Р-256)
    M51: ['js/services/db.js', 'await db.exercises.update(id, { deletedAt: now, updatedAt: now });', 'await db.exercises.delete(id);'],

    // Слияние не ищет ссылки в шаблонах (ДАН-04)
    M52: ['js/services/db.js', 'for (const t of await db.templates.toArray()) ссылки(t.items);', ''],

    // Слияние не ищет ссылки в планах тренировок (ДАН-04)
    M53: ['js/services/db.js', '            ссылки(w.plan);\n', ''],

    // Вход под другой записью не спрашивает подтверждения (ДАН-06)
    M54: ['js/modules/profile.js', 'if (sync.accountChanged(user.uid)) {', 'if (false) {'],

    // Просьба закрепить хранилище не уходит, даже если оно не закреплено (ДАН-07)
    M55: ['js/services/storage.js', 'if (!now.supported || now.persisted) return now;', 'return now;'],

    // Напоминание о копии не учитывает отложенное (ДАН-08)
    M56: ['js/core/safety.js', 'if (now < snoozedUntil) return null;', ''],

    // Исправный обмен не заменяет копию в файл (ДАН-08)
    M57: ['js/core/safety.js', '            return null;\n        }\n\n        if (!firstWorkoutAt', '        }\n\n        if (!firstWorkoutAt'],

    // Выгрузка в файл не запоминает время (ДАН-08)
    M58: ['js/services/backup.js', 'config.set(\'lastBackupAt\', payload.exportedAt);', ''],

    // Точка входа на подделках (ПРО-04, Р-257)
    // Ловушки: упавшее действие не пишется в журнал
    M59: ['js/core/traps.js', '    actions.onError((error, name) => {\n        journal.add(error, name);', '    actions.onError((error, name) => {'],
    // Ловушки: упавшее действие не показывается человеку
    M60: ['js/core/traps.js', '        dialog.alert({', '        void ({'],
    // Ловушки: ошибка страницы не пишется
    M61: ['js/core/traps.js', "const onError = (e) => journal.add(e.error || e.message, 'страница');", 'const onError = () => {};'],
    // Ловушки: необработанное обещание не пишется
    M62: ['js/core/traps.js', "target.addEventListener('unhandledrejection', onRejection);", ''],
    // Ловушки: снятые продолжают ловить
    M63: ['js/core/traps.js', "target.removeEventListener('error', onError);", ''],
    // Воркер: первая установка перезагружает страницу
    M64: ['js/core/pwa.js', 'if (!hadController) return;', ''],
    // Воркер: два controllerchange подряд — две перезагрузки
    M65: ['js/core/pwa.js', 'if (reloading) return;', ''],
    // Воркер: первая установка показывает полосу «Обновить»
    M66: ['js/core/pwa.js', 'if (reg.waiting && nav.serviceWorker.controller) onUpdate();', 'if (reg.waiting) onUpdate();'],
    // Воркер: «Обновить» не ставит запасной срок
    M67: ['js/core/pwa.js', 'later(reloadOnce, 4000);', ''],
    // Воркер: не отвечает, что страница ждёт кнопки
    M68: ['js/core/pwa.js', 'e.ports[0]?.postMessage({ ok: true });', ''],
    // Воркер: не просит сверить запас
    M69: ['js/core/pwa.js', "reg.active?.postMessage({ type: 'verify-precache' });", ''],
    // Уборка: раз в сутки не держится
    M70: ['js/services/cleanup.js', 'if (now - lastRun < DAY) return { skipped: true };', ''],
    // Уборка: граница не учитывает обмен
    M71: ['js/services/cleanup.js', 'const докуда = (срок) => sync.purgeBound(срок);', 'const докуда = (срок) => срок;'],
    // Уборка: не помнит, когда была
    M72: ['js/services/cleanup.js', "await dbService.setSetting('lastPurgeAt', now);", ''],
    // Напоминание: «Позже» не откладывает
    M73: ['js/modules/care.js', "config.set('careUntil', Date.now() + ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС);", ''],
    // Напоминание: «Позже» не убирает плашку
    M74: ['js/modules/care.js', "ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС);\n    app.hideBanner('care');", 'ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС);'],
    // Напоминание: «В профиль» не ведёт в профиль
    M75: ['js/modules/care.js', "app.go('profile');", ''],
    // Меню упражнения: архивирование без вопроса о плане
    M76: ['js/modules/exercises.js', 'if (!await убратьМожно(exercise)) return;', ''],
    // Меню упражнения: удаление без подтверждения
    M77: ['js/modules/exercises.js', '    if (!ok) return;\n\n    try {\n        await dbService.deleteExercise', '    try {\n        await dbService.deleteExercise'],
    // Меню упражнения: объединение без подтверждения
    M78: ['js/modules/exercises.js', '    if (!ok) return;\n\n    const result = await dbService.mergeExercises', '    const result = await dbService.mergeExercises'],

    // Цифры и расчёты (П7, Р-258)
    // Среднее съеденного снова считает сегодняшний недописанный день (ДАН-10)
    M79: ['js/core/intake.js', 'for (let i = 1; i <= days; i++) {', 'for (let i = 0; i <= days; i++) {'],
    // Окно среднего — шесть дней вместо семи
    M80: ['js/core/intake.js', 'for (let i = 1; i <= days; i++) {', 'for (let i = 1; i < days; i++) {'],
    // Подходы в профиле снова считают погашенные (ДАН-12)
    M81: ['js/services/db.js', 'db.sets.filter(alive).count(),', 'db.sets.count(),'],
    // Вес вне границ не переспрашивается (ДАН-18)
    M82: ['js/core/plausible.js', "if (Number.isFinite(вес) && вне(вес, ВЕС)) найдено.push({ field: 'weight', value: вес });", ''],
    // Пустая талия считается опечаткой
    M83: ['js/core/plausible.js', 'талия !== 0 && ', ''],
    // Окно веса пишет без вопроса
    M84: ['js/modules/stats.js', '        if (!ok) return;\n    }\n\n    await dbService.setBodyWeight({ weight: values.weight', '    }\n\n    await dbService.setBodyWeight({ weight: values.weight'],
    // Знакомство пишет странный вес
    M85: ['js/modules/intro.js', " && !странное.includes('weight')) {", ') {'],
    // Прибавка правит любое вхождение названия (ДАН-09)
    M86: ['js/core/plan.js', 'if (!объём || !началоУпражнения(норма.slice(0, at))) {', 'if (!объём) {'],
    // Упражнение после «+» не узнаётся как начало
    M87: ['js/core/plan.js', 'if (/^\\s*$/.test(до) || /\\+\\s*$/.test(до)) return true;', 'if (/^\\s*$/.test(до)) return true;'],
    // Упражнение после метки дня не узнаётся как начало
    M88: ['js/core/plan.js', 'return !!метка && деньНедели(метка[1]) !== null;', 'return false;'],
    // Двоичный поиск веса: граница «не позже» стала «строго раньше»
    M89: ['js/core/stats.js', 'if (sorted[середина].at > ts) до = середина;', 'if (sorted[середина].at >= ts) до = середина;'],
    // Двоичный поиск веса: до первого взвешивания ничего
    M90: ['js/core/stats.js', 'return (от > 0 ? sorted[от - 1] : sorted[0]).weight;', 'return sorted[от - 1].weight;'],

    // Безопасность (П8, Р-259)
    // Политика страницы: встроенные скрипты снова разрешены
    M91: ['index.html', "script-src 'self' https://apis.google.com;", "script-src 'self' 'unsafe-inline' https://apis.google.com;"],
    // Политика страницы: плагины снова разрешены
    M92: ['index.html', "object-src 'none'", "object-src 'self'"],
    // Политика страницы: отправка данных на любой адрес
    M93: ['index.html', 'https://intervals.icu; frame-src', 'https://intervals.icu *; frame-src'],
    // Политика страницы: нет умолчания
    M94: ['index.html', "default-src 'self'; ", ''],
    // Сторож: чужая рамка больше не прячет страницу
    M95: ['boot-watch.js', 'document.documentElement.hidden = true;', ''],
    // Сторож: проверка рамки вычеркнута
    M96: ['boot-watch.js', 'if (window.top !== window.self) void window.top.location.href;', ';'],
    // Правила: читать и удалять может любой вошедший
    M97: ['docs/firestore.rules', 'match /users/{userId} {\n      allow read, delete: if owner() &&', 'match /users/{userId} {\n      allow read, delete: if request.auth != null &&'],
    // Правила: владелец — любой вошедший
    M98: ['docs/firestore.rules', "return request.auth != null && request.auth.uid == 'ВАШ_UID';", 'return request.auth != null;'],
    // CI: действие снова закреплено тегом, а не хешем
    M99: ['.github/workflows/tests.yml', 'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444 # v5', 'actions/setup-node@v5'],
    // CI: права по умолчанию — запись
    M100: ['.github/workflows/tests.yml', '\npermissions:\n  contents: read\n', '\npermissions:\n  contents: write\n'],
    // Ловушки: отказ политики в журнал не идёт
    M101: ['js/core/traps.js', "    target.addEventListener('securitypolicyviolation', onPolicy);\n", ''],
    // Ловушки: после снятия отказ политики всё ещё пишется
    M102: ['js/core/traps.js', "        target.removeEventListener('securitypolicyviolation', onPolicy);\n", ''],

    // Оформление на телефоне (П9, Р-260)
    // Меню: вкладка снова не может стать уже своей подписи
    M103: ['css/style.css', '    min-width: 0;\n    overflow: hidden;\n}', '}'],
    // Журнал подходов снова не выходит к краям карточки
    M104: ['css/style.css', '.ex-block .table-scroll { margin: 0 -12px; }', '.ex-block .table-scroll { margin: 0; }'],
    // Заголовки колонок снова прописными с разрядкой
    M105: ['css/style.css', 'letter-spacing: 0.01em;\n    padding: 6px 2px;', 'letter-spacing: 0.06em;\n    text-transform: uppercase;\n    padding: 6px 2px;'],
    // Календарь: первая ступень снова почти не отличается от пустого дня
    M106: ['css/style.css', '.cal-cell.is-l1 { background: var(--heat-1);', '.cal-cell.is-l1 { background: #3a2418;'],
    // Граница поля снова слабая
    M107: ['css/style.css', '--field-line:#786b5f;', '--field-line:#332c26;'],
    // Чип снова ниже 44
    M108: ['css/style.css', '    min-height: 44px;\n}\n\n.chip.is-active', '    min-height: 36px;\n}\n\n.chip.is-active'],
    // Область нажатия кнопок строки снова равна самой кнопке
    M109: ['css/style.css', 'inset: -8px -6px -8px 0;', 'inset: 0;'],
    // Подсказка в поле снова браузерным серым
    M110: ['css/style.css', '::placeholder {\n    color: var(--text-dim);\n    opacity: 1;\n}', '::placeholder {\n    opacity: 1;\n}'],
    // Подпись меню снова мельче 12 точек
    M111: ['css/style.css', 'font-size: 0.75rem;\n    letter-spacing: 0.02em;', 'font-size: 0.6875rem;\n    letter-spacing: 0.02em;'],
    // Подпись ориентира не переводится
    M112: ['js/app.js', "el.setAttribute('aria-label', i18n.t(source));", "el.setAttribute('aria-label', source);"],
    // Меню не помечено на перевод подписи
    M113: ['index.html', 'aria-label="Разделы приложения" data-t-aria>', 'aria-label="Разделы приложения">'],
    // Выбранный вариант сортировки не назван атрибутом
    M114: ['js/modules/records.js', 'aria-pressed="${sort === s.key ? \'true\' : \'false\'}"', 'aria-pressed="false"'],
    // Текущая страница в списке не названа
    M115: ['js/modules/history.js', 'class="chip is-active" aria-current="page" data-action="nav" data-screen="history"', 'class="chip is-active" data-action="nav" data-screen="history"'],
    // Число на третьей ступени календаря снова белое
    M116: ['css/style.css', '.cal-cell.is-l3 { background: var(--heat-3); color: var(--bg); }', '.cal-cell.is-l3 { background: var(--heat-3); color: #fff; }'],

    // Язык и совместимость (П10, Р-261)
    // Ключ поиска снова различает е и ё
    M117: ['js/core/search.js', '        .replace(/ё/g, Е)\n', ''],
    // Окно выбора ищет по-старому
    M118: ['js/core/dialog.js', '&& (!query || searchKey(i.label).includes(query)));', '&& (!query || i.label.toLowerCase().includes(query)));'],
    // История ищет по-старому
    M119: ['js/modules/history.js', 'return searchKey(haystack).includes(query);', 'return haystack.toLowerCase().includes(query);'],
    // Статус весов идёт в окно сырым
    M120: ['js/modules/stats.js', 'dialog.say(t(шаг, подстановки))', 'dialog.say(шаг)'],
    // Ошибка весов идёт в окно сырой
    M121: ['js/modules/stats.js', 'text: t(e.message) }', 'text: e.message }'],
    // Метка типа в истории — словом из записи
    M122: ['js/modules/history.js', 'data-id="${workout.id}">${t(workout.type)}</span>', 'data-id="${workout.id}">${workout.type}</span>'],
    // Заголовок итогов — словом из записи
    M123: ['js/modules/summary.js', '`${t(workout.type)} · ', '`${workout.type} · '],
    // Шкала графика по ru-RU при любом языке
    M124: ['js/core/chart.js', '.toLocaleString(format.locale(), { minimumFractionDigits', ".toLocaleString('ru-RU', { minimumFractionDigits"],
    // Имя графика по ru-RU при любом языке
    M125: ['js/core/chart.js', '.toLocaleString(format.locale())\n    .replace', ".toLocaleString('ru-RU')\n    .replace"],
    // Английский язык чисел — как русский
    M126: ['js/core/format.js', "return i18n.lang === 'en' ? 'en-US' :", "return i18n.lang === 'en' ? 'ru-RU' :"],
    // Сторож: ошибка без текста снова даёт «undefined»
    M127: ['boot-watch.js', "(e.message || 'Неизвестная ошибка')", '(e.message)'],
    // Сторож: не загрузившийся файл не называется
    M128: ['boot-watch.js', "var цель = e.target && e.target !== window ? (e.target.src || e.target.href || '') : '';", "var цель = '';"],
    // Сторож: обещание без причины снова даёт «undefined»
    M129: ['boot-watch.js', " || 'Отклонено без причины'", ''],

    // Сопровождение (П11, Р-262)
    // Ошибка отрисовки экрана не пишется в журнал
    M130: ['js/app.js', '            journal.add(e, `[Экран] ${route.name}`);\n', ''],
    // На экране снова просят открыть консоль
    M131: ['js/app.js', "i18n.t('Не удалось открыть раздел. Причина записана в журнал ошибок: Профиль → Журнал ошибок.')", "i18n.t('Не удалось открыть раздел. Подробности в консоли.')"],
    // Сверка версий не запускается
    M132: ['.github/workflows/tests.yml', 'node tools/check-version-bump.mjs "$BASE"', 'echo "$BASE"'],
    // Сверке версий нечем сравнивать: история не берётся целиком
    M133: ['.github/workflows/tests.yml', 'fetch-depth: 0', 'fetch-depth: 1'],
    // README снова обещает «без Node»
    M134: ['README.md', 'Само приложение не использует Node', 'Node в проекте не используется'],
    // В описании нет места, куда входит новый экран
    M135: ['docs/ARCHITECTURE.md', '`tests/suites/lang-coverage.test.js` и', 'тесты и'],

    // Запуск на слабой связи и бюджеты (П12, Р-263)
    // Воркер не помнит, что сеть медленная
    M136: ['sw.js', 'if (Date.now() < медленнаяДо) {', 'if (false) {'],
    // Таймаут не открывает окно медленной сети
    M137: ['sw.js', "if (e && e.message === 'timeout') медленнаяДо = Date.now() + МЕДЛЕННАЯ_СЕТЬ_МС;", "if (e && e.message === 'timeout') медленнаяДо = 0;"],
    // Окно медленной сети не кончается
    M138: ['sw.js', 'const МЕДЛЕННАЯ_СЕТЬ_МС = 20000;', 'const МЕДЛЕННАЯ_СЕТЬ_МС = 2000000000;'],
    // Приговор сторожа приходит раньше срока
    M139: ['boot-watch.js', '}, 22000);', '}, 1000);'],
    // Пойманная ошибка ждёт, а не приговаривает сразу
    M140: ['boot-watch.js', 'if (беда) {\n            показатьПоломку(место);', 'if (false) {\n            показатьПоломку(место);'],
    // На восьмой секунде вместо «медленно» — приговор
    M141: ['boot-watch.js', "'Загрузка идёт медленно, подождите… / Loading is slow, please wait…'", "'Приложение не запустилось. / The app did not start.'"],
    // Стили вдвое распухают сверх бюджета
    M142: ['css/style.css', '--radius:    10px;', '--radius:    10px; --балласт: ' + 'ы'.repeat(100000) + ';'],

    // Ступень нагрузки в плане (Р-264)
    // Скобка в конце строки больше не читается ступенью
    M143: ["js/core/plan.js", "} else if (объём && внутри.trim()) {", "} else if (false && внутри.trim()) {"],
    // Сравнение с прошлым разом всегда говорит «ступень новая»
    M144: ["js/core/plan.js", "return (было.step || '') === упражнение.step ? null : (было.step || '');", "return false ? null : (было.step || '');"],
    // «+» внутри скобок режет упражнение пополам
    M145: ["js/core/plan.js", "else if (c === '+' && глубина === 0) {", "else if (c === '+') {"],
    // Строка без ступени получает пустой ключ step
    M146: ["js/modules/home.js", "...(упражнение.step ? { step: упражнение.step } : {}),", "step: упражнение.step,"],
    // Новая ступень на экране выполнения не выделена
    M147: ["js/modules/session.js", "typeof planItem.stepWas === 'string' ? ' is-new' : ''", "false ? ' is-new' : ''"],
    // Описание дня теряет ступень
    M148: ["js/core/plan.js", "const ступень = упражнение?.step ?", "const ступень = false ?"],
    // Сравнение идёт с самим сегодняшним днём, а не с прошлым
    M149: ["js/core/plan.js", "let день = addDays(startOfDay(at), -1)", "let день = addDays(startOfDay(at), 0)"],
    // Без объёма скобка уходит из названия
    M150: ["js/core/plan.js", "const объём = /\\d$/.test(текст);", "const объём = true;"],
    // Прошлая ступень не доезжает до тренировки
    M151: ["js/modules/home.js", "упражнение.step && typeof упражнение.stepWas === 'string'", "false"],
    // Карточка дня не знает о смене ступени
    M152: ["js/modules/home.js", "const было = planCore.stepWas(план, у, Date.now());", "const было = null;"],

    // Вопрос после закрытого упражнения «по одному» (Р-265)
    // «Следующее упражнение» оставляет на закрытом
    M153: ["js/modules/session.js", "        if (next) currentId = next.exerciseId;\n        app.render();\n        return;", "        app.render();\n        return;"],
    // Вопрос после закрытого упражнения не задаётся
    M154: ["js/modules/session.js", "(mode === 'linear' && justClosed && workout.plan.length > 1) ? 'exercise'", "(false && justClosed && workout.plan.length > 1) ? 'exercise'"],
    // В круговом тоже спрашивает
    M155: ["js/modules/session.js", "(mode === 'linear' && justClosed && workout.plan.length > 1) ? 'exercise'", "(justClosed && workout.plan.length > 1) ? 'exercise'"],

    // Инвентарь не едет в облако и в копию
    M156: ["js/core/merge.js", "'goals', 'inventory',", "'goals',"],

    // Счёт штук уходит ниже нуля
    M157: ["js/core/inventory.js", "return Math.min(Math.max(n, 0), потолок);", "return Math.min(n, потолок);"],

    // Набор жалуется на нехватку, когда частей ровно столько, сколько есть
    M158: ["js/core/inventory.js", ".filter(({ item, need }) => item && need > item.total)", ".filter(({ item, need }) => item && need >= item.total)"],

    // Пустой набор выдаёт вес за известный
    M159: ["js/core/inventory.js", "let complete = (набор?.parts || []).length > 0;", "let complete = true;"],

    // Часть без веса не мешает выдать сумму за вес набора
    M160: ["js/core/inventory.js", "            else complete = false;", "            else complete = complete;"],

    // Удалённый предмет остаётся в наборах
    M161: ["js/core/inventory.js", "parts: b.parts.filter((p) => p.item !== id) }))", "parts: b.parts }))"],

    // Резинки по цветам: замкнутая того же цвета считается трубчатой
    M162: ["js/core/inventory.js", ".filter((i) => i.kind === 'tube').map((i) => i.color));", ".map((i) => i.color));"],

    // В набор можно положить больше штук, чем есть
    M163: ["js/modules/inventory.js", "Math.min(Math.max(Math.round(ответ[`part-${n}`]) || 0, 0), item.total)", "Math.max(Math.round(ответ[`part-${n}`]) || 0, 0)"],

    // Пустое поле килограммов читается нулём
    M164: ["js/modules/inventory.js", "return текст === '' ? null : Number(текст);", "return Number(текст);"],

    // Запятая в килограммах не принимается
    M165: ["js/modules/inventory.js", "String(value ?? '').trim().replace(',', '.')", "String(value ?? '').trim()"],

    // Сводка тренеру пишет дробь запятой на любом языке
    M166: ["js/services/dossier.js", "number: format.plain", "number: undefined"],

    // Предмет удаляется без согласия
    M167: ["js/modules/inventory.js", "if (ok) await сохранить(inventory.remove(inv, item.id));", "await сохранить(inventory.remove(inv, item.id));"],

    // Набор молчит о нехватке
    M168: ["js/modules/inventory.js", "const нехватка = inventory.short(inv, набор);", "const нехватка = [];"],

    // Совпавший номер предмета не заменяется
    M169: ["js/core/inventory.js", "const id = typeof сырой.id === 'string' && сырой.id && !занятые.has(сырой.id)", "const id = typeof сырой.id === 'string' && сырой.id"],

    // Потолок штук снят
    M170: ["js/core/inventory.js", "total: целое(сырой.total, 1, LIMITS.total),", "total: целое(сырой.total, 1, Infinity),"],

    // Кнопка «−» увеличивает
    M171: ["js/modules/inventory.js", "el.dataset.id, Number(el.dataset.delta)));", "el.dataset.id, 1));"],

    // Кнопка в «О себе» ведёт не на инвентарь
    M172: ["js/modules/athlete.js", "data-screen=\"inventory\">${t('Предметы и наборы')}", "data-screen=\"athlete\">${t('Предметы и наборы')}"],

    // Ступень «красная вместо жёлтой» читается вместе с тем, что снимают
    M173: ["js/core/inventory.js", ".split(/\\s+вместо\\s+/)[0]", ""],

    // Слово «вместе» читается как название
    M174: ["js/core/inventory.js", ".replace(/\\s+вместе$/, '')", ""],

    // Повторная резинка в снимке не складывается
    M175: ["js/core/inventory.js", "if (было) было.count = Math.min(было.count + count, LIMITS.total);", "if (было) было.count = count;"],

    // Ноль штук попадает в снимок
    M176: ["js/core/inventory.js", "            if (count < 1) continue;\n\n            const kind", "            const kind"],

    // Штуки больше одной не называются числом
    M177: ["js/core/inventory.js", "return e.count > 1 ? `${название} × ${e.count}` : название;", "return название;"],

    // Набор в разборе не вычитается из снимка, и его части повторяются «сверху»
    M178: ["js/core/inventory.js", "остаток.set(ключ, остаток.get(ключ) - p.count);", "остаток.set(ключ, остаток.get(ключ));"],

    // Название набора с запятой рвётся на куски
    M179: ["js/core/inventory.js", ".filter((x) => /[,;+]|\\sи\\s/.test(x.имя))", ".filter(() => false)"],

    // Одинаковое снаряжение в другом порядке считается другим
    M180: ["js/core/inventory.js", ".map((e) => `${ключСнимка(e)}×${e.count}`).sort().join(';')", ".map((e) => `${ключСнимка(e)}×${e.count}`).join(';')"],

    // Подход пишется с пустым gear
    M181: ["js/services/db.js", "if (резинки.length) record.gear = резинки;", "record.gear = резинки;"],

    // В подход идёт непроверенное снаряжение
    M182: ["js/services/db.js", "const резинки = inventory.cleanGear(gear);", "const резинки = Array.isArray(gear) ? gear : [];"],

    // Выбор человека в окне не действует
    M183: ["js/modules/session.js", "if (снаряжение.выбор.has(currentId)) return", "if (false) return"],

    // Резинка прошлого раза не подставляется
    M184: ["js/modules/session.js", "const прошлый = (view.history || []).find((x) => Array.isArray(x.gear) && x.gear.length);", "const прошлый = null;"],

    // Ступень плана не подставляется
    M185: ["js/modules/session.js", "if (gear.length) return { gear, откуда: 'plan' };", "if (false) return { gear, откуда: 'plan' };"],

    // Резинка не записывается с подходом
    M186: ["js/modules/session.js", "gear: снаряжениеСейчас()?.gear,", "gear: undefined,"],

    // Строка с резинкой показывается и без инвентаря
    M187: ["js/modules/session.js", "if (!inventory.filled(inv)) return null;", "if (false) return null;"],

    // У резиночного упражнения без ступени строки нет
    M188: ["js/modules/session.js", "if (строка?.step || estimate.external(view.exercises[currentId] || {})) return", "if (строка?.step) return"],

    // В окне можно надеть больше штук, чем есть
    M189: ["js/modules/session.js", "Math.min(Math.max(Math.round(ответ[`item-${n}`]) || 0, 0), item.total)", "Math.max(Math.round(ответ[`item-${n}`]) || 0, 0)"],

    // Окно выбора не помнит, что уже надето
    M190: ["js/modules/session.js", "value: надето.get(inventory.itemKey(item)) || 0", "value: 0"],

    // Окно выбора не помнит набор
    M191: ["js/modules/session.js", "name: 'bundle', label: t('Набор'), type: 'select', value: bundle?.id || '',", "name: 'bundle', label: t('Набор'), type: 'select', value: '',"],

    // Одинаковые подряд резинки в итогах не сливаются
    M192: ["js/modules/inventory.js", "if (последняя && inventory.sameGear(последняя.gear, gear)) последняя.до = set.setNumber;", "if (false) последняя.до = set.setNumber;"],

    // Итоги пишут строку и там, где резинок не было
    M193: ["js/modules/inventory.js", "if (!группы.some((g) => g.gear.length)) return '';", ""],

    // Сколько нужно на ступень — всегда одна штука
    M194: ["js/core/inventory.js", "need: count }))", "need: 1 }))"],

    // Слова, которых нет в инвентаре, не возвращаются
    M195: ["js/core/inventory.js", "return { short, unknown };", "return { short, unknown: [] };"],

    // Ровно столько, сколько есть, считается нехваткой
    M196: ["js/core/inventory.js", ".filter(({ item, need }) => item && need > item.total)\n            .map(({ item, need }) => ({ item, need, have", ".filter(({ item, need }) => item && need >= item.total)\n            .map(({ item, need }) => ({ item, need, have"],

    // Сравнение с пустой резинкой даёт ответ вместо «не знаю»
    M197: ["js/core/inventory.js", "if (!а.length || !б.length) return null;", ""],

    // То же снаряжение не узнаётся как «то же»
    M198: ["js/core/inventory.js", "if (inventory.sameGear(а, б)) return 'same';", ""],

    // Больше резинок называется «ниже»
    M199: ["js/core/inventory.js", "if (содержит(мб, ма)) return 'up';", "if (содержит(мб, ма)) return 'down';"],

    // Меньше резинок называется «выше»
    M200: ["js/core/inventory.js", "if (содержит(ма, мб)) return 'down';", "if (содержит(ма, мб)) return 'up';"],

    // Неизвестный вес считается нулём
    M201: ["js/core/inventory.js", "if (!item || item.kg === null) return null;", "if (!item) return null;"],

    // Одинаковый вес при перестановке называется «ниже»
    M202: ["js/core/inventory.js", "if (было_ === null || стало_ === null || Math.abs(стало_ - было_) < 0.005) return", "if (было_ === null || стало_ === null) return"],

    // По килограммам выше и ниже наоборот
    M203: ["js/core/inventory.js", "return стало_ > было_ ? 'up' : 'down';", "return стало_ > было_ ? 'down' : 'up';"],

    // Карточка дня не называет ступень выше
    M204: ["js/modules/home.js", "if (там === 'up') return t(", "if (false) return t("],

    // Карточка дня не называет ступень ниже
    M205: ["js/modules/home.js", "if (там === 'down') return t(", "if (false) return t("],

    // Без инвентаря карточка считает нехватку
    M206: ["js/modules/home.js", "const нехватка = !знаем ? [] :", "const нехватка = false ? [] :"],

    // Слова, которых нет в инвентаре, на карточке молчат
    M207: ["js/modules/home.js", "...unknown.map((слово) =>", "...[].map((слово) =>"],

    // Нехватка на карточке без предупреждающего оформления
    M208: ["js/modules/home.js", "<span class=\"rep-meta is-bad\">", "<span class=\"rep-meta\">"],


    // На экране подхода «на такой же» говорится и когда резинка та же
    M210: ["js/modules/session.js", "if (куда !== 'up' && куда !== 'down' && куда !== 'other') return null;", ""],

    // История «при такой же» берёт и подходы на другой резинке
    M211: ["js/modules/session.js", "const те = (view.history || []).filter((x) => inventory.sameGear(x.gear, сейчас.gear));", "const те = (view.history || []);"],

    // Спад на ступени выше краснеет как провал
    M212: ["js/core/inventory.js", ": ступень && !((куда === 'up' && delta.better === true) || (куда === 'down' && delta.better === false))\n                ? null\n                : delta.better;", ": delta.better;"],

    // Меньше повторений на ступени выше считается прибавкой
    M213: ["js/core/inventory.js", "(куда === 'up' && delta.better === true)", "(куда === 'up')"],

    // Больше повторений на ступени ниже считается спадом
    M214: ["js/core/inventory.js", "(куда === 'down' && delta.better === false)", "(куда === 'down')"],

    // «Как в прошлый раз» молчит о ступени
    M215: ["js/modules/session.js", "${t('как в прошлый раз')}${ступень ? ` · ${ступень}` : ''}", "${t('как в прошлый раз')}"],

    // В разборе нет строки «при такой же резинке»
    M216: ["js/modules/session.js", "${резинка?.сессия ? ui.html`", "${false ? ui.html`"],

    // В кратком ориентире не сказано, выше ли резинка
    M217: ["js/modules/session.js", "резинка ? смена()[резинка.куда] : '',", "'',"],

    // Строки «на такой же» и «ещё не делали» поменялись местами
    M218: ["js/modules/session.js", "? (резинка.сессия\n", "? (!резинка.сессия\n"],

    // В истории упражнения резинки нет
    M219: ["js/modules/exercise.js", "const резинка = резинкиПодходов(ordered, предметы);", "const резинка = '';"],

    // История упражнения не знает набора и называет резинки по цветам
    M220: ["js/modules/exercise.js", "dbService.listWorkouts(),\n            currentInventory()", "dbService.listWorkouts(),\n            null"],

    // В истории пустая строка резинки у записей без неё
    M221: ["js/modules/exercise.js", "${резинка ? ui.html`<span class=\"ex-hist-gear\">${резинка}</span>` : ''}", "<span class=\"ex-hist-gear\">${резинка}</span>"],

    // «Месяц» (Р-269): окно, неделя, порог, ступень

    // Окно начинается на день позже: первая неделя неполная
    M222: ["js/core/month.js", "const from = dates.addDays(today, -7 * WEEKS);", "const from = dates.addDays(today, -7 * WEEKS + 1);"],

    // Сегодняшний день входит в окно
    M223: ["js/core/month.js", "return { today, from, to: today, weeks };", "return { today, from, to: dates.addDays(today, 1), weeks };"],

    // Дни будущего плана попадают в окно
    M224: ["js/core/month.js", ".filter((d) => d.day >= window.from && d.day < window.to);", ".filter((d) => d.day >= window.from);"],

    // Зарядка считается занятием
    M225: ["js/core/month.js", ".filter((e) => e?.workout && !isBackground(e.workout));\n        const фоновые", ".filter((e) => e?.workout);\n        const фоновые"],

    // Удалённые подходы идут в счёт
    M226: ["js/core/month.js", "const работа = sets.filter((s) => s && !s.deletedAt && !фоновые.has(s.workoutId));", "const работа = sets.filter((s) => s && !фоновые.has(s.workoutId));"],

    // Два пропуска за неделю — ещё не «смотреть»
    M227: ["js/core/month.js", "запланировано - закрыто >= progress.MISSED ? health.СМОТРЕТЬ", "запланировано - закрыто > progress.MISSED ? health.СМОТРЕТЬ"],

    // Неделя, закрытая целиком, не хорошая
    M228: ["js/core/month.js", "закрыто >= запланировано ? health.ХОРОШО", "закрыто > запланировано ? health.ХОРОШО"],

    // Вес недели не становится точкой отсчёта для следующей
    M229: ["js/core/month.js", "if (вес !== null) прежний = вес;", ""],

    // Шум веса не учитывается
    M230: ["js/core/month.js", "noise: health.ШУМ.weight", "noise: 0"],

    // Цель веса не учитывается
    M231: ["js/core/month.js", "goodDirection: goal", "goodDirection: null"],

    // Съеденное считается по одной и той же неделе
    M232: ["js/core/month.js", "intake.average(meals, { now: w.to, days: 7 })", "intake.average(meals, { now: window.to, days: 7 })"],

    // Одно занятие сравнивается само с собой
    M233: ["js/core/month.js", "if (занятия.length < 2) {", "if (занятия.length < 1) {"],

    // Рекорд ставится при резинке в прошлом
    M234: ["js/core/month.js", "&& !сРезинкой(внутри) && !сРезинкой(до)", "&& !сРезинкой(внутри)"],

    // Повтор прежнего результата — уже рекорд
    M235: ["js/core/month.js", "&& сравнить(records.best(внутри, kind), лучшийДо) > 0;", "&& сравнить(records.best(внутри, kind), лучшийДо) >= 0;"],

    // Те же повторения на другой ступени — «без перемен»
    M236: ["js/core/month.js", "if (verdict === 'same' && ступень) verdict = 'other';", ""],

    // Ровно два повторения — ещё разброс
    M237: ["js/core/month.js", "Math.abs(повторения) >= NOISE.повторений", "Math.abs(повторения) > NOISE.повторений"],

    // Ровно пять секунд — ещё разброс
    M238: ["js/core/month.js", "Math.abs(секунды) >= NOISE.секунд", "Math.abs(секунды) > NOISE.секунд"],

    // Любая разница в дистанции — разброс
    M239: ["js/core/month.js", "if (measure === 'distance') return true;", "if (measure === 'distance') return false;"],

    // Прибавка веса при тех же повторениях не замечена
    M240: ["js/core/month.js", "return Math.abs(вес) >= 0.001 || Math.abs(повторения) >= NOISE.повторений;", "return Math.abs(повторения) >= NOISE.повторений;"],

    // Упражнения в минутах меряются секундами
    M241: ["js/core/month.js", "const меряем = w.plan.filter((п) => exercises[п.exerciseId]?.timeUnit !== 'min');", "const меряем = w.plan;"],

    // Пропущенное в плане упражнение считается сделанным по плану
    M242: ["js/core/month.js", "if (!п || п.skipped || учтено.has(п.exerciseId)) continue;", "if (!п || учтено.has(п.exerciseId)) continue;"],

    // Не сделанное вовсе тоже считается «разом»
    M243: ["js/core/month.js", "if (!свои.some((s) => s.exerciseId === п.exerciseId)) continue;", ""],

    // Недобор считается и по сегодняшнему занятию
    M244: ["js/core/month.js", "w.startedAt < window.to);", "w.startedAt < window.to + 86400000);"],

    // Дни плана никогда не закрыты
    M245: ["js/core/month.js", "const закрытые = new Set(разбор?.closed || []);", "const закрытые = new Set();"],

    // inventory.verdict и закрытые дни

    // Другая ступень без стрелки не считается сменой
    M246: ["js/core/inventory.js", "const ступень = куда === 'up' || куда === 'down' || куда === 'other';", "const ступень = куда === 'up' || куда === 'down';"],

    // Все дни плана отдаются закрытыми
    M248: ["js/core/progress.js", "const закрытые = прошедшие.filter((_, i) => закрыт[i]).map((d) => d.day);", "const закрытые = прошедшие.map((d) => d.day);"],

    // Карточка плана рисуется и когда сказать нечего
    M249: ["js/modules/month.js", "if (!планЕсть && !под.shown.length && !над.shown.length) return '';", ""],

    // «Месяц»: графики (Р-270)

    // Линия не рвётся на «другой» ступени
    M250: ["js/core/month.js", "const ступень = куда === 'up' || куда === 'down' || куда === 'other';", "const ступень = куда === 'up' || куда === 'down';"],

    // Ровно три недели молчания уже рвут линию
    M251: ["js/core/month.js", "const пропуск = точка.at - прежняя.at > stats.GAP_MS;", "const пропуск = точка.at - прежняя.at >= stats.GAP_MS;"],

    // Долгое молчание линию не рвёт
    M252: ["js/core/month.js", "if (пропуск || ступень) {", "if (ступень) {"],

    // Разрыв из-за пропуска назван разрывом из-за резинки
    M253: ["js/core/month.js", "if (ступень) stepBreaks += 1;", "stepBreaks += 1;"],

    // Сегодняшний вес попадает в график
    M254: ["js/core/month.js", ".filter((r) => r.at >= window.from && r.at < window.to)", ".filter((r) => r.at >= window.from && r.at < window.to + 86400000)"],

    // Вес до окна попадает в график
    M255: ["js/core/month.js", ".filter((r) => r.at >= window.from && r.at < window.to)", ".filter((r) => r.at < window.to)"],

    // Линия хода рисует объём, а не рабочий результат
    M256: ["js/core/month.js", "value: точка.top, workoutId", "value: точка.volume, workoutId"],

    // Линия веса рисуется по одному замеру
    M257: ["js/modules/month.js", "const вес = веса.length >= 2;", "const вес = веса.length >= 1;"],

    // О разрыве из-за резинки говорится и когда его не было
    M258: ["js/modules/month.js", "${ход.stepBreaks ? ui.html`", "${1 ? ui.html`"],

    // Пустые графики рисуются, когда данных нет
    M259: ["js/modules/month.js", "if (!занятий && !подходов && !вес) return '';", ""],

    // Столбики занятий рисуются без занятий
    M260: ["js/modules/month.js", "const занятий = totals.workouts > 0;", "const занятий = true;"],

    // ===== Боковая колонка «Месяц» (§70, Р-271) =====

    // Колонка стоит и на экранах, где нужно сосредоточиться
    M261: ["js/app.js", "if (!wide || screen?.panel === false) return спрятать();", "if (!wide) return спрятать();"],

    // Колонка стоит и в узком окне
    M262: ["js/app.js", "if (!wide || screen?.panel === false) return спрятать();", "if (screen?.panel === false) return спрятать();"],

    // Устаревший ответ колонки перекрывает свежий
    M263: ["js/app.js", "if (моя !== поколениеКолонки) return;", ""],

    // Пустой месяц оставляет пустую колонку и место под неё
    M264: ["js/app.js", "if (!разметка) return спрятать();", ""],

    // Одинаковую разметку колонки подставляют заново
    M265: ["js/app.js", "if (поставлено.get(место) !== разметка) {", "if (true) {"],

    // Раскрытое в колонке закрывается при новых данных
    M266: ["js/app.js", "for (const i of раскрыто) if (списки[i]) списки[i].open = true;", ""],

    // Каркас не узнаёт, что колонка есть
    M267: ["js/app.js", "        каркас.classList.add('has-side');\n    },", "    },"],

    // Колонка прячется, но каркас остаётся поделённым надвое
    M268: ["js/app.js", "            каркас.classList.remove('has-side');\n", ""],

    // Сам «Месяц» тоже получает колонку
    M269: ["js/modules/month.js", "    panel: false,\n", ""],

    // Колонка уезжает вместе с экраном или встаёт ниже заголовка
    M270: ["css/style.css", "        position: sticky;\n        top: 0;\n        max-height: calc(var(--app-height)", "        position: sticky;\n        top: 32px;\n        max-height: calc(var(--app-height)"],

    // Правила колонки включаются на окне уже порога
    M271: ["css/style.css", "@media (min-width: 1480px) {\n    .content.has-side {", "@media (min-width: 1000px) {\n    .content.has-side {"],

    // Без класса каркаса колонка видна всегда
    M272: ["css/style.css", ".side { display: none; }", ".side { display: block; }"],

    // Основная колонка отдаёт ширину боковой
    M273: ["css/style.css", "grid-template-columns: minmax(0, var(--content)) 380px;", "grid-template-columns: 1fr 380px;"],

    // Колонка забывает про собственную высоту и выезжает за окно
    M274: ["css/style.css", "        max-height: calc(var(--app-height) - var(--keyboard-inset) - 64px);\n        overflow-y: auto;", "        overflow-y: auto;"],

    // Порог в приложении расходится со стилями
    M275: ["js/app.js", "const ШИРОКО = '(min-width: 1480px)';", "const ШИРОКО = '(min-width: 1200px)';"],

    // Ошибка сборки колонки роняет отрисовку и не попадает в журнал
    M276: ["js/app.js", "            journal.add(e, '[Колонка] Месяц');\n", ""],

    // ===== По скринам 17.12.2026 (Р-272) =====

    // Кнопки столбиком слипаются: нижнего отступа нет
    M277: ["css/style.css", "    cursor: pointer;\n    margin-bottom: 10px;\n    min-height: 44px;\n}", "    cursor: pointer;\n    margin-bottom: 0;\n    min-height: 44px;\n}"],

    // В ячейке «Дней плана» снова слова: «✓ 2 из 2» не влезает в колонку недели
    M278: ["js/modules/month.js", "            ${знак}${w.closed}/${w.planned}", "            ${знак}${t('{сделано} из {всего}', { сделано: w.closed, всего: w.planned })}"],

    // У ячейки нет слов для чтеца с экрана
    M279: ["js/modules/month.js", " aria-label=\"${знак}${t('{сделано} из {всего}', { сделано: w.closed, всего: w.planned })}\">", ">"],

    // ===== «Убрать» у подсказок (Р-273) =====

    M280: ["js/core/hints.js", "    .replace(/\\d+(?:[.,]\\d+)?/g, '#')\n", ""],
    M281: ["js/core/hints.js", "dates.addDays(dates.startOfDay(now), ДНЕЙ + 1)", "dates.addDays(dates.startOfDay(now), ДНЕЙ)"],
    M282: ["js/core/hints.js", "dates.addDays(dates.startOfDay(now), ДНЕЙ + 1)", "dates.startOfDay(now) + (ДНЕЙ + 1) * 86400000"],
    M283: ["js/core/hints.js", "return Number.isFinite(до) && до > now ? до : 0;", "return Number.isFinite(до) && до > 0 ? до : 0;"],
    M284: ["js/modules/stats.js", "hints.split(убранные, все)", "hints.split(null, все)"],
    M285: ["js/modules/stats.js", "const { shown: наблюдения, hidden: убрано } = hints.split(убранные, все);\n", "const { shown: наблюдения, hidden: убрано } = hints.split(убранные, все);\n    if (!наблюдения.length) return '';\n"],
    M286: ["js/core/merge.js", "'inventory', 'hintsHidden',", "'inventory',"],
    M287: ["js/modules/hints.js", "export const строкаУбранного = (убрано) => убрано.length ? ui.html`", "export const строкаУбранного = (убрано) => false ? ui.html`"],
    M288: ["js/modules/hints.js", "hints.restore(await currentHints(), тексты)", "hints.restore(await currentHints(), [])"],
    M289: ["js/modules/condition.js", "убранные: await currentHints()", "убранные: null"],
    M290: ["js/modules/month.js", "${изменилось(итог.строки, убранные)}", "${изменилось(итог.строки, null)}"],
    M291: ["js/core/hints.js", "for (const текст of тексты || []) delete hidden[ключ(текст)];\n\n        return { hidden };", "for (const текст of тексты || []) delete hidden[ключ(текст)];\n\n        return { hidden: {} };"],
    M292: ["js/core/hints.js", "    .trim()\n    .toLowerCase();", "    .trim();"],
    M293: ["js/core/hints.js", ".replace(/\\d+(?:[.,]\\d+)?/g, '#')", ".replace(/[−+-]?\\d+(?:[.,]\\d+)?/g, '#')"],
    M294: ["js/core/hints.js", "if (k) hidden[k] =", "hidden[k] ="],
    M295: ["js/modules/stats.js", "${кнопкаУбрать(н.text)}", ""],
    M296: ["js/modules/condition.js", "${кнопкаУбрать(с.text)}", ""],
    M297: ["js/modules/month.js", "${кнопкаУбрать(с.text)}", ""],
    M298: ["js/modules/hints.js", "hints.hide(await currentHints(), el.dataset.text)", "hints.hide(await currentHints(), '')"],

    // ===== Журнал ошибок: вынести из приложения (Р-274) =====

    M299: ["js/core/dialog.js", "class=\"dialog-text dialog-text-scroll\"", "class=\"dialog-text\""],
    M300: ["css/style.css", "max-height: calc(var(--app-height) * 0.3);", "max-height: none;"],
    M301: ["js/modules/profile.js", "at: new Date().toISOString(),", "at: Date.now(),"],
    M302: ["js/modules/profile.js", "    if (выбор === 'copy') return скопироватьЖурнал(await журналСоСведениями(текст));\n", ""],
    M303: ["js/modules/profile.js", "return `${сведения.join('\\n')}\\n\\n${текст}`;", "return текст;"],
    M304: ["js/modules/profile.js", "        if (e?.name === 'AbortError') return;\n", ""],
    M305: ["js/modules/profile.js", "        await скопироватьЖурнал(текст);\n    }\n}", "    }\n}"],
    M306: ["js/modules/profile.js", "if (typeof navigator.share === 'function') {", "if (true) {"],
    M307: ["js/modules/profile.js", "скопируйте его сами.')}\\n\\n${текст}`", "скопируйте его сами.')}`"],
    M308: ["js/modules/profile.js", "text: `${e.message}\\n\\n${t('Выберите «Скопировать» и пришлите журнал сами.')}`", "text: e.message"],
    M309: ["css/style.css","margin-bottom: 16px; white-space: pre-line; }","margin-bottom: 16px; }"],
    M310: ["js/modules/session.js", "{ background: isBackground, shape: true }", "{ background: isBackground }"],
    M311: ["js/core/engine.js", "? 'rows' : 'plain';", "? 'plain' : 'plain';"],
    M312: ["js/core/engine.js", "&& (!shape || engine.shape(w) === вид))", "&& true)"],
    M313: ["js/core/engine.js", "return engine.sameDays(workout, workouts, { background, shape })[0] || null;", "return engine.sameDays(workout, workouts, { background })[0] || null;"],
    M314: ["js/core/engine.js", "(workout?.plan || []).some((p) => Number(p?.restSeconds) > 0)", "(workout?.plan || []).some((p) => Number(p?.restSeconds) > 0) || workout?.sequence === 'linear'"],

    // ----- Правила плана и составитель (Р-276) -----
    // Круг: пауза первого упражнения проверяется только на «есть ли», а не на величину
    M315: ["js/core/planrules.js", "if (пауза(a.rest) !== rules.circuit.firstRest) {", "if (пауза(a.rest) == null) {"],
    // Круг: своя пауза у добора не считается ошибкой, а её отсутствие — считается
    M316: ["js/core/planrules.js", "if (b.rest != null) добавить('circuit-second-rest'", "if (b.rest == null) добавить('circuit-second-rest'"],
    // Круг: между кругами сверяется с пятью минутами вместо десяти
    M317: ["js/core/planrules.js", "if (междуКругами() !== rules.circuit.roundRest) {", "if (междуКругами() !== rules.oneByOne.rest) {"],
    // Ступень не требуется в первой неделе, где она уже обязана стоять
    M318: ["js/core/planrules.js", "if (week < rules.bands.fromWeek) continue;", "if (week <= rules.bands.fromWeek) continue;"],
    // Повторения на ступени не проверяются в первой неделе, где они обязаны сходиться
    M319: ["js/core/planrules.js", "if (week < rules.bands.repsFromWeek) continue;", "if (week <= rules.bands.repsFromWeek) continue;"],
    // Лёгкий день: ошибкой считается «по одному», а не круг
    M320: ["js/core/planrules.js", "if (!подряд) добавить('light-needs-linear'", "if (подряд) добавить('light-needs-linear'"],
    // Суббота: ошибкой считается верная пауза между кругами
    M321: ["js/core/planrules.js", "if (междуКругами() !== rules.saturday.roundRest) {", "if (междуКругами() === rules.saturday.roundRest) {"],
    // Повторения на ступени округляются вниз, а не «.5» вверх
    M322: ["js/core/planrules-data.js", "Math.floor(база * коэффициент + 0.5)", "Math.floor(база * коэффициент)"],
    // Исключение сгибания 50 на жёлтой даёт 43 вместо 42
    M323: ["js/core/planrules-data.js", "{ 50: { 0.85: 42 } }", "{ 50: { 0.85: 43 } }"],
    // Две подряд недели сворачиваются в диапазон («3–4»), хотя договорено от трёх
    M324: ["js/core/planrules.js", "if (j - i >= 2) части.push(", "if (j - i >= 1) части.push("],
    // Красная допускается через одну неделю после жёлтой, а не через две
    M325: ["js/core/plangen.js", "вход.redFrom < вход.yellowFrom + 2", "вход.redFrom < вход.yellowFrom + 1"],
    // Верхняя граница чисел ввода не включена
    M326: ["js/core/plangen.js", "Number.isInteger(n) && n >= от && n <= до", "Number.isInteger(n) && n >= от && n < до"],
    // Началом плана допускается воскресенье вместо понедельника
    M327: ["js/core/plangen.js", "дата.getDay() !== 1", "дата.getDay() !== 0"],
    // Утверждение плана с нарушениями не спрашивает согласия
    M328: ["js/modules/planner.js", "if (нарушения.length) {", "if (false && нарушения.length) {"],
    // Недели «А» и «Б» поменяны местами
    M329: ["js/core/plangen-text.js", "const вариантА = недели.includes(номер);", "const вариантА = !недели.includes(номер);"],
    // Числа на жёлтой в правилах считаются по красной
    M330: ["js/core/plangen-text.js", "const Y = LADDER.yellow.factor;", "const Y = LADDER.red.factor;"],
    // Собранный план не проходит проверку по правилам
    M331: ["js/core/plangen.js", "const замечания = несходится.length ? [] : planrules.check(разобран, { rules: правила, groupOf });", "const замечания = [];"],
    // Замечания проверки не запрещают выдачу плана
    M332: ["js/core/plangen.js", "ok: !несходится.length && !замечания.length,", "ok: !несходится.length,"],
    // Сверка с разбором ругается на воскресенье без занятия
    M333: ["js/core/plangen.js", "if (wd === 0 && д.session)", "if (wd === 0 && !д.session)"],
    // Кнопка «Взять» кладёт в черновик и нечистый план
    M334: ["js/modules/plangen.js", "const итог = plangen.generate(форма || начальная());\n\n    // Кнопка есть только у чистого плана, но форма могла измениться между рисованием и нажатием\n    if (!итог.ok) return;", "const итог = plangen.generate(форма || начальная());"],
    // Пауза между кругами берётся только из паузы дня, «между кругами» и пауза последнего упражнения не слышны
    M335: ["js/core/planrules.js", "const междуКругами = () => пауза(день.roundRest) ?? пауза(строки[строки.length - 1].rest) ?? пауза(день.rest);", "const междуКругами = () => пауза(день.rest);"],
    // Число сгибания не привязано к неделе «А» или «Б»
    M336: ["js/core/planrules.js", "(!в.letter || в.letter === буква)", "(!в.letter || true)"],
    // День странной формы молча выпадает из проверки и не попадает в отчёт
    M337: ["js/core/planrules.js", "} else if (!суббота && строки.length >= 2) {", "} else if (false) {"],
    // Упражнение, которого правила не знают, объявляется нарушителем из-за ступени
    M338: ["js/core/planrules.js", "if (безСтупени.has(k) || rules.groups[k]) добавить('step-forbidden'", "if (true) добавить('step-forbidden'"],
    // Группа из правил и группа из справочника сравниваются между собой
    M339: ["js/core/planrules.js", "} else if (ga.own !== gb.own) {", "} else if (false) {"],
    // Утверждение проверяет и сохраняет план по правилам по умолчанию, а не по тем, с которыми он собран
    M340: ["js/modules/planner.js", "const ввод = черновик ? правилаЧерновика : (прежний?.rulesInputs ?? null);", "const ввод = null;"],
    // Пресс «Недели А» может быть меньше пресса «Недели Б»
    M341: ["js/core/plangen.js", "б.curl.a < б.curl.b || б.abs.a < б.abs.b", "б.curl.a < б.curl.b"],
    // В правилах тяга сверху растёт на три повторения вместо двух
    M343: ["js/core/plangen-text.js", "top2: b.top + 2,", "top2: b.top + 3,"],
    // Без недели после болезни правило про пропуск внутри недели исчезает
    M344: ["js/core/plangen-text.js", "'; пропуск внутри недели не переносится'", "''"],
    // Экран составителя не передаёт правила плана на экран «План»
    M345: ["js/modules/plangen.js", "putDraft(итог.text, JSON.parse(JSON.stringify(форма)));", "putDraft(итог.text);"],
    // ----- Наборы зарядки (Р-277) -----
    // Из нескольких наборов без выбора основным объявляется первый, и утром запускается наугад
    M346: ["js/core/warmup.js", "return sets.length === 1 ? sets[0] : null;", "return sets[0] ?? null;"],
    // Выбранный набор остаётся основным, даже став вечерним шаблоном
    M347: ["js/core/warmup.js", "const chosen = sets.find((tpl) => tpl.id === mainId);", "const chosen = templates.find((tpl) => tpl.id === mainId);"],
    // Любой шаблон считается набором зарядки
    M348: ["js/core/warmup.js", ".filter((tpl) => isBackground(tpl))", ".filter((tpl) => tpl)"],
    // Состав вечернего шаблона мешает сохранить такую же зарядку набором
    M349: ["js/core/warmup.js", "return warmup.sets(templates).some((tpl) => ключ(tpl.items) === want);", "return templates.some((tpl) => ключ(tpl.items) === want);"],
    // Набор из последней зарядки теряет число подходов
    M350: ["js/core/warmup.js", "plannedSets: own.length,", "plannedSets: 1,"],
    // Дни считаются секундами, а не календарём: вечерняя зарядка накануне становится «сегодня»
    M351: ["js/core/warmup.js", "Math.round((startOfDay(now) - startOfDay(last.finishedAt || last.startedAt)) / DAY)", "Math.floor((now - (last.finishedAt || last.startedAt)) / DAY)"],
    // Каждый новый набор отнимает у прежнего звание основного
    M352: ["js/modules/warmups.js", "if (!current) await dbService.setSetting(MAIN_KEY, template.id);", "await dbService.setSetting(MAIN_KEY, template.id);"],
    // Новый набор сам себя считает основным, и выбор не записывается
    M353: ["js/modules/warmups.js", ".filter((tpl) => tpl.id !== template.id)", ""],
    // Главная игнорирует наборы и строит плашки по истории
    M354: ["js/modules/home.js", "${зарядки?.sets.length ? зарядкаПлашка(зарядки) : ежедневное.map", "${false ? зарядкаПлашка(зарядки) : ежедневное.map"],
    // Плашка зарядки зелёная при любой давности
    M355: ["js/modules/home.js", "const сделана = дней === 0;", "const сделана = дней !== null;"],
    // Плашка основного набора запускает прошлую тренировку по id шаблона
    M356: ["js/modules/home.js", "data-action=\"home-template\" data-id=\"${main.id}\"", "data-action=\"home-like\" data-id=\"${main.id}\""],
    // Выбранный на телефоне основной набор не доезжает до компьютера
    M357: ["js/core/merge.js", "'warmupMain',", "'warmupMainX',"],
    // Сохранить последнюю зарядку предлагается и когда такой набор уже есть
    M358: ["js/modules/warmups.js", "if (!items.length || warmup.hasComposition(templates, items)) return null;", "if (!items.length) return null;"],
    // «Сделать основным» ничего не выбирает
    M359: ["js/modules/warmups.js", "await dbService.setSetting(MAIN_KEY, el.dataset.id);", "await dbService.setSetting(MAIN_KEY, null);"],

    // ----- Зарядка «С гирей» и справочник гиревых (Р-278–Р-282) -----
    // махи 15 → 6
    M360: ["js/core/warmup.js", "{ name: 'Махи гирей', kind: 'weight', group: 'Ноги', sets: 1, reps: 15 }", "{ name: 'Махи гирей', kind: 'weight', group: 'Ноги', sets: 1, reps: 6 }"],
    // вес гири не пишется
    M361: ["js/core/warmup.js", "weight: e.kind === 'weight' ? KETTLEBELL.weight : 0", "weight: 0"],
    // отжимания 40 → 55 (то, что в этом порядке недостижимо)
    M362: ["js/core/warmup.js", "{ name: 'Отжимания', kind: 'reps', group: 'Грудь', sets: 1, reps: 40 }", "{ name: 'Отжимания', kind: 'reps', group: 'Грудь', sets: 1, reps: 55 }"],
    // пауза между упражнениями пропала
    M363: ["js/core/warmup.js", "    rest: 20,", "    rest: 0,"],
    // вторая пауза не 20 с
    M364: ["js/core/warmup.js", "    roundRest: 20,", "    roundRest: 60,"],
    // не по кругу, а по одному
    M365: ["js/core/warmup.js", "    sequence: 'circuit',", "    sequence: 'linear',"],
    // гоблет 15 → 8
    M366: ["js/core/warmup.js", "{ name: 'Гоблет-приседания', kind: 'weight', group: 'Ноги', sets: 1, reps: 15 }", "{ name: 'Гоблет-приседания', kind: 'weight', group: 'Ноги', sets: 1, reps: 8 }"],
    // пуловер после тяги
    M367: ["js/core/warmup.js", "        { name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки', sets: 1, reps: 8 },\n        { name: 'Тяга гири в наклоне', kind: 'weight', group: 'Спина', sets: 1, reps: 10 },", "        { name: 'Тяга гири в наклоне', kind: 'weight', group: 'Спина', sets: 1, reps: 10 },\n        { name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки', sets: 1, reps: 8 },"],
    // набор на языке приложения не узнаётся
    M368: ["js/core/warmup.js",".some((tpl) => want.includes(searchKey(tpl.name))\n            || (keyOf",".some((tpl) => searchKey(tpl.name) === searchKey(KETTLEBELL.name)\n            || (keyOf"],
    // прежняя версия узнаётся наоборот
    M369: ["js/core/warmup.js", "&& old.includes(", "&& !old.includes("],
    // пресс 50 → 40
    M370: ["js/core/warmup.js", "{ name: 'Пресс', kind: 'reps', group: 'Пресс', sets: 1, reps: 50 }", "{ name: 'Пресс', kind: 'reps', group: 'Пресс', sets: 1, reps: 40 }"],
    // второе нажатие плодит набор
    M371: ["js/modules/warmups.js","if (hasKettlebell(templates, exercises)) return;\n",""],
    // собранный набор без пауз и круга
    M372: ["js/modules/warmups.js", "type: t(BACKGROUND), items, ...KETTLEBELL_PAUSES });", "type: t(BACKGROUND), items });"],
    // замена не ставит паузы и круг
    M373: ["js/modules/warmups.js", "type: old.type, items, ...KETTLEBELL_PAUSES });", "type: old.type, items });"],
    // после замены набор не основной
    M374: ["js/modules/warmups.js", "    await dbService.setSetting(MAIN_KEY, old.id);", ""],
    // описание упражнения теряется
    M375: ["js/modules/warmups.js", "howTo: local.howTo", "howTo: ''"],
    // замену прежней версии не предлагают
    M376: ["js/modules/warmups.js", "${oldVersion ? ui.html`", "${false ? ui.html`"],
    // правленный руками набор переписывается
    M377: ["js/modules/warmups.js", "    const old = findOldVersion(templates, exercises);\n\n    if (!old) return;", "    const old = findOldVersion(templates, exercises) || templates.find((x) => x.name === 'С гирей');\n\n    if (!old) return;"],
    // время в предложении неверное
    M378: ["js/modules/warmups.js", "Около 12 минут с разминкой", "Около 11 минут с разминкой"],
    // прежняя версия на чужом языке не узнаётся
    M379: ["js/modules/warmups.js", "for (const имя of [ru, t(ru), localizeExercise({ name: ru }, i18n.lang).name]) карта.set(searchKey(имя), searchKey(ru));", "for (const имя of [ru]) карта.set(searchKey(имя), searchKey(ru));"],
    // вторая версия не узнаётся
    M380: ["js/core/warmup.js", "KETTLEBELL.oldVersions.map(", "KETTLEBELL.oldVersions.slice(0, 1).map("],
    // тяга 10 → 14
    M381: ["js/core/warmup.js", "{ name: 'Тяга гири в наклоне', kind: 'weight', group: 'Спина', sets: 1, reps: 10 }", "{ name: 'Тяга гири в наклоне', kind: 'weight', group: 'Спина', sets: 1, reps: 14 }"],
    // отжимания считаются с весом гири
    M382: ["js/core/warmup.js", "{ name: 'Отжимания', kind: 'reps',", "{ name: 'Отжимания', kind: 'weight',"],
    // у пуловера пропала пометка про локоть
    M383: ["js/services/howto.js", "'Осторожно: локоть и поясница. Стоя, ноги на ширине плеч", "'Стоя, ноги на ширине плеч"],
    // пуловер описан с рывком
    M384: ["js/services/howto.js", "Медленно, без рывка и заброса, заводить", "Быстро, заводить"],
    // выпады вперёд попали не в ту группу
    M385: ["js/services/migrations.js", "{ name: 'Выпады вперёд с гирей', kind: 'weight', group: 'Ноги' }", "{ name: 'Выпады вперёд с гирей', kind: 'weight', group: 'Пресс' }"],
    // «чемодан» стал упражнением на вес
    M386: ["js/services/migrations.js", "{ name: 'Чемодан с гирей', kind: 'time', group: 'Пресс' }", "{ name: 'Чемодан с гирей', kind: 'weight', group: 'Пресс' }"],
    // пуловер на немецком не переведён
    M387: ["js/i18n/exercises.js", "'Пуловер с гирей стоя': 'Pullover mit Kettlebell im Stand'", "'Пуловер с гирей стоя': 'Пуловер с гирей стоя'"],
    // совет про махи: прежний совет «пропустить первую неделю» вернулся на экран
    M388: ["js/modules/warmups.js", "Махи с первого дня, но в первую неделю без рывка и не выше груди: гиря идёт от таза, а не от рук.", "Махи в первую неделю лучше пропустить и освоить по видео: так советует врач."],
    // английский перевод совета остался прежним
    M389: ["js/i18n/en.js", "Swings from the first day, but in the first week with no jerk and no higher than the chest: the bell moves from the hips, not the arms.", "In the first week it is better to skip the swings and learn the technique from a video: that is the doctor’s advice."],
    // числа по факту первого дня (Р-282): сгибание выше потолка врача
    M390: ["js/core/warmup.js", "{ name: 'Сгибание рук с гирей', kind: 'weight', group: 'Руки', sets: 1, reps: 12 }", "{ name: 'Сгибание рук с гирей', kind: 'weight', group: 'Руки', sets: 1, reps: 20 }"],
    // становая выше принятого числа
    M391: ["js/core/warmup.js", "{ name: 'Становая тяга с гирей', kind: 'weight', group: 'Спина', sets: 1, reps: 12 }", "{ name: 'Становая тяга с гирей', kind: 'weight', group: 'Спина', sets: 1, reps: 20 }"],
    // пуловер на уровне факта, а не врача
    M392: ["js/core/warmup.js", "{ name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки', sets: 1, reps: 8 }", "{ name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки', sets: 1, reps: 12 }"],
    // махи выше принятого: наклонов больше потолка
    M393: ["js/core/warmup.js", "{ name: 'Махи гирей', kind: 'weight', group: 'Ноги', sets: 1, reps: 15 }", "{ name: 'Махи гирей', kind: 'weight', group: 'Ноги', sets: 1, reps: 20 }"],
    // английская карточка показывает прежние отжимания
    M394: ["js/i18n/en.js", "push-ups 40", "push-ups 55"],
    // на экране прежние отжимания
    M395: ["js/modules/warmups.js", "отжимания 40,", "отжимания 55,"],
    // состав под другим названием предложение не гасит
    M396: ["js/core/warmup.js", "|| (keyOf && ключНазваний((tpl.items || []).map((i) => keyOf(i.exerciseId))) === состав));", "|| false);"],
    // состав сравнивается без учёта названий: любой набор гасит предложение
    M397: ["js/core/warmup.js", "|| (keyOf && ключНазваний((tpl.items || []).map((i) => keyOf(i.exerciseId))) === состав));", "|| (keyOf && true));"]
};

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(МУТАНТЫ);

function прогон() {
    try {
        const вывод = execFileSync('node', ['tools/ci-tests.mjs', АДРЕС], {
            cwd: КОРЕНЬ, encoding: 'utf8', timeout: 170000, stdio: ['ignore', 'pipe', 'pipe']
        });
        return { код: 0, вывод };
    } catch (e) {
        return { код: e.status ?? 1, вывод: `${e.stdout || ''}${e.stderr || ''}` };
    }
}

let плохо = 0;

for (const id of ids) {
    const м = МУТАНТЫ[id];

    if (м === undefined) {
        console.log(`${id}: неизвестный мутант`);
        плохо += 1;
        continue;
    }

    let файл = null;
    let исходное = null;

    try {
        if (м) {
            файл = КОРЕНЬ + м[0];
            исходное = fs.readFileSync(файл, 'utf8');

            const i = исходное.indexOf(м[1]);
            if (i < 0 || исходное.indexOf(м[1], i + 1) >= 0) {
                throw new Error(`${id}: место не найдено или не единственно — мутант устарел`);
            }

            fs.writeFileSync(файл, исходное.slice(0, i) + м[2] + исходное.slice(i + м[1].length));
        }

        const { код, вывод } = прогон();
        const провалено = (вывод.match(/Провалено (\d+) из/) || [])[1];
        const строки = вывод.split('\n').filter((l) => l.includes('✗')).slice(0, 3).map((l) => l.trim().slice(0, 110));

        // Контроль обязан пройти, мутант — упасть
        const ожидалось = м ? код !== 0 : код === 0;

        console.log(`${id}: ${м ? (код === 0 ? 'ВЫЖИЛ' : 'убит') : (код === 0 ? 'контроль прошёл' : 'КОНТРОЛЬ УПАЛ')}${провалено ? ` (провалено ${провалено})` : ''}`);
        for (const строка of строки) console.log(`    ${строка}`);

        if (!ожидалось) плохо += 1;
    } finally {
        if (файл && исходное !== null) fs.writeFileSync(файл, исходное);
    }
}

if (плохо) {
    console.error(`\nМутационная проверка не пройдена: ${плохо}.`);
    process.exit(1);
}

console.log('\nВсе мутанты убиты, контроль прошёл.');
