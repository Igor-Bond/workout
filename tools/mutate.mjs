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
    M38: ['js/services/backup.js', 'сколько: format.count(payload.v1.length, format.WORDS.workout)', 'сколько: format.count(payload.v1.length + 1, format.WORDS.workout)']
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
