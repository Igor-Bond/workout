/**
 * Загрузка копии из файла: сначала проверка, потом стирание (§41 ТЗ, П1 аудита).
 *
 * «Заменить всё» стирало базу до того, как файл был прочитан до конца:
 * дефектная запись посреди файла превращала восстановление в потерю всей
 * истории, а сообщение об ошибке приходило уже после стирания. Здесь
 * проверяется не то, что хороший файл читается (это в merge.test.js), а то,
 * что плохой ничего не трогает.
 */

import { describe, it, equal, assert } from '../runner.js';
import { backup } from '../../js/services/backup.js';
import { dbService } from '../../js/services/db.js';
import { sync } from '../../js/services/sync.js';
import { ui } from '../../js/core/ui.js';

/** Одна тренировка с одним подходом и одно упражнение: есть что терять. */
async function засеять() {
    await dbService.open();
    await dbService.wipe();

    const ex = await dbService.createExercise({ name: 'Жим лёжа', kind: 'weight', group: 'Грудь' });

    const w = await dbService.createWorkout({
        type: 'Силовая',
        plan: [{ exerciseId: ex.id, plannedSets: 1, targetReps: 10, weight: 60, skipped: false }]
    });

    await dbService.addSet({
        workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1,
        reps: 10, weight: 60, performedAt: Date.now()
    });

    await dbService.finishWorkout(w.id, Date.now() + 1800000);
    await dbService.setBodyWeight({ weight: 84.9 });
}

/** Что лежит в базе, одной строкой для сравнения до и после. */
async function снимок() {
    return {
        упражнения: (await dbService.listExercises({ includeArchived: true })).length,
        тренировки: (await dbService.listWorkoutSummaries()).length,
        подходы: (await dbService.allSets()).length,
        вес: (await dbService.listBodyWeight()).length
    };
}

/** Хороший файл с текущим содержимым — из него делаются испорченные. */
async function файл() {
    return JSON.parse(JSON.stringify(await backup.collect()));
}

/** Результат попытки: текст ошибки или пустая строка, если ошибки не было. */
async function осечка(payload, mode) {
    try {
        await backup.restore(payload, { mode });
        return '';
    } catch (e) {
        return e.message || 'ошибка без текста';
    }
}

describe('Загрузка копии: сначала проверка, потом стирание', () => {

    it('тренировка с sets: null не стирает базу при замене', async () => {
        await засеять();
        const до = await снимок();

        const плохой = await файл();
        плохой.data.workouts[0].sets = null;

        const message = await осечка(плохой, 'replace');

        assert(message, 'файл с дефектной тренировкой должен быть отклонён');
        equal(await снимок(), до, 'отказ не должен стоить ни одной записи');
    });

    it('файл без единой записи не заменяет историю нулём', async () => {
        await засеять();
        const до = await снимок();

        const message = await осечка({ kind: 'full', format: 2, app: 'workout', data: {} }, 'replace');

        assert(message, 'пустая замена — это стирание под видом восстановления');
        equal(await снимок(), до);
    });

    it('запись без id отклоняет файл целиком при замене', async () => {
        await засеять();
        const до = await снимок();

        const плохой = await файл();
        плохой.data.exercises.push({ name: 'без номера' });

        const message = await осечка(плохой, 'replace');

        assert(message, 'пропустить её молча значило бы потерять запись навсегда');
        equal(await снимок(), до);
    });

    it('а при слиянии такая запись пропускается и считается', async () => {
        await засеять();

        const файлик = await файл();
        файлик.data.exercises.push({ name: 'без номера' });

        const counts = await backup.restore(файлик, { mode: 'merge' });

        equal(counts.skipped, 1, 'человеку надо сказать, что часть файла не принята');
    });

    it('таблица не списком отклоняет файл и при слиянии', async () => {
        await засеять();
        const до = await снимок();

        const плохой = await файл();
        плохой.data.exercises = { не: 'список' };

        assert(await осечка(плохой, 'merge'), 'так не выглядит ни один файл, который мы выгружали');
        assert(await осечка(плохой, 'replace'));
        equal(await снимок(), до);
    });

    it('подход без id отклоняет файл при замене', async () => {
        await засеять();
        const до = await снимок();

        const плохой = await файл();
        delete плохой.data.workouts[0].sets[0].id;

        assert(await осечка(плохой, 'replace'));
        equal(await снимок(), до);
    });

    it('хороший файл по-прежнему заменяет всё', async () => {
        await засеять();

        const хороший = await файл();
        const до = await снимок();

        await dbService.createExercise({ name: 'Лишнее', kind: 'weight', group: 'Спина' });

        const counts = await backup.restore(хороший, { mode: 'replace' });

        equal(await снимок(), до, 'лишнее упражнение должно исчезнуть, остальное вернуться');
        assert(counts.exercises >= 1);
    });

    /*
     * Проверка файла ловит то, о чём знает. Сбой, которого не предвидели
     * (место кончилось, вкладку закрыли, запись не удалась на тысячной
     * строке), обязан откатить и стирание тоже.
     */
    it('сбой посреди записи откатывает и стирание', async () => {
        await засеять();
        const до = await снимок();

        assert(typeof dbService.applySnapshot === 'function', 'запись копии должна быть одной операцией базы');

        let упало = false;

        try {
            await dbService.applySnapshot({
                replace: true,
                tables: { exercises: [{ id: { не: 'ключ' } }] },
                workouts: [],
                state: []
            });
        } catch {
            упало = true;
        }

        assert(упало, 'запись с негодным ключом должна не пройти');
        equal(await снимок(), до, 'стёртое вернулось: стирание и запись — одна транзакция');
    });
});

describe('Загрузка копии: разметка из файла не исполняется', () => {

    const ЯД = '<img src=x onerror=alert(1)>';

    it('объект с полем __raw из данных выводится как текст, а не как разметка', () => {
        const вывод = ui.render({ __raw: true, value: ЯД });

        assert(!вывод.includes('<img'), `разметка из данных дошла до страницы: ${вывод}`);
    });

    it('разметка, помеченная приложением, по-прежнему не экранируется', () => {
        equal(ui.render(ui.raw('<b>да</b>')), '<b>да</b>');
        equal(ui.html`<p>${ui.raw('<i>x</i>')}</p>`.toString(), '<p><i>x</i></p>');
    });

    it('обычная строка с теми же знаками экранируется, как и раньше', () => {
        equal(ui.render(ЯД), '&lt;img src=x onerror=alert(1)&gt;');
    });

    it('поле-объект с признаком разметки отсеивается при загрузке', async () => {
        await засеять();

        const файлик = await файл();
        файлик.data.exercises.push({
            id: 'хитрое', kind: 'weight', group: { __raw: true, value: ЯД },
            name: 'Подмена', nameKey: 'подмена', updatedAt: Date.now() + 1000
        });

        const counts = await backup.restore(файлик, { mode: 'merge' });
        const записано = await dbService.getRaw('exercises', 'хитрое');

        assert(записано, 'сама запись принимается: она не виновата');
        assert(!('group' in записано) || typeof записано.group !== 'object',
            'а объект-разметку в базу класть нельзя');
        assert(counts.cleaned >= 1, 'человеку надо сказать, что в файле нашлось лишнее');
    });
});

describe('Загрузка копии и обмен с облаком', () => {

    /** Отметки обмена ставятся заведомо «далеко» и возвращаются на место. */
    async function сПометками(fn) {
        const былоОбмен = sync.getLastSync();
        const былоГраница = sync.getCursor();

        try {
            sync.setLastSync(1_000_000_000_000);
            sync.setCursor(1_000_000_000_000);
            await fn();
        } finally {
            sync.setLastSync(былоОбмен);
            sync.setCursor(былоГраница);
        }
    }

    it('после загрузки обмен начинается заново', async () => {
        await засеять();

        await сПометками(async () => {
            await backup.restore(await файл(), { mode: 'replace' });

            equal(sync.getLastSync(), 0, 'иначе отметка сообщит, что всё давно уехало');
            equal(sync.getCursor(), 0, 'иначе новое из облака не приедет');
        });
    });

    it('принятая из файла старая запись попадает в отправку', async () => {
        await засеять();

        await сПометками(async () => {
            const файлик = await файл();
            файлик.data.exercises.push({
                id: 'старое', kind: 'weight', group: 'Ноги', name: 'Старое', nameKey: 'старое', updatedAt: 5
            });

            await backup.restore(файлик, { mode: 'merge' });

            const уедет = await dbService.changedSince('exercises', sync.getLastSync());

            assert(уедет.some((e) => e.id === 'старое'),
                'запись старше отметки обмена до сих пор оставалась только на этом устройстве');
        });
    });
});

/**
 * Имя файла и версия формата (ПРО-02, Р-250).
 *
 * Обе строки не исполнялись ни одной проверкой, и сдвиг месяца в имени или
 * порога версии проходил зелёным: файл за декабрь назывался ноябрьским, а
 * файл «из будущего» принимался вместо отказа с просьбой обновить приложение.
 */
describe('Копия: имя файла и версия формата', () => {

    it('в имени файла месяц от единицы и с нулём впереди', () => {
        // Конструктор с полями — по местному времени, часовой пояс не мешает
        equal(backup.fileName(new Date(2026, 0, 9, 12).getTime()), 'workout-2026-01-09.json');
        equal(backup.fileName(new Date(2026, 11, 13, 12).getTime()), 'workout-2026-12-13.json');
    });

    const файлВерсии = (format) => JSON.stringify({ app: 'workout', format, exportedAt: 1, data: {} });

    it('файл текущей и прежней версии принимается', () => {
        equal(backup.parse(файлВерсии(backup.FORMAT)).kind, 'full');
        equal(backup.parse(файлВерсии(backup.FORMAT - 1)).kind, 'full');
    });

    it('файл версией новее приложения отклоняется со словом «обновите»', () => {
        let отказ = null;

        try {
            backup.parse(файлВерсии(backup.FORMAT + 1));
        } catch (e) {
            отказ = e;
        }

        assert(отказ, 'файл следующей версии нельзя принимать: часть данных в нём приложению незнакома');
        assert(отказ.message.includes('обновите'), 'и человек должен узнать, что делать');
    });
});


/**
 * Что сказано в окне подтверждения и как грузится история версии 1
 * (ПРО-04, Р-253).
 *
 * Окно подтверждения — последнее, что человек читает перед «Заменить всё», а
 * загрузка файла из первой версии идёт мимо общего разбора и до сих пор
 * держалась только преобразованием в миграциях. Правки M35–M38 в
 * `tools/mutate.mjs` оставляли все прежние проверки зелёными.
 */
describe('Окно подтверждения копии', () => {

    const ЗАПИСЬ = (date, name = 'Жим лёжа') => ({
        date, type: 'Силовая', durationMs: 3600000,
        exercises: [{ name, weight: 60, sets: [{ set: 1, reps: 10, weight: 60 }, { set: 2, reps: 8, weight: 60 }] }]
    });

    it('про файл версии 1 называет число тренировок', () => {
        const файл = backup.parse(JSON.stringify([ЗАПИСЬ('2024-03-01T10:00:00Z'), ЗАПИСЬ('2024-03-03T10:00:00Z')]));

        equal(файл.kind, 'v1');
        equal(backup.describe(файл), '2 тренировки из прошлой версии');
    });

    it('про современный файл называет таблицы словами, чужую — под её именем', () => {
        const что = backup.describe({
            kind: 'v2',
            data: { exercises: [{}, {}], workouts: [{}], таблицаИзБудущего: [{}, {}, {}] }
        });

        equal(что, '2 упражнения, 1 тренировка, таблицаИзБудущего: 3');
    });

    it('сказанное о себе и план называет словами, а пустое — молчанием', () => {
        const с = backup.describe({ kind: 'v2', data: { workouts: [{}] }, state: [{ key: 'lang', value: 'ru' }] });
        const без = backup.describe({ kind: 'v2', data: { workouts: [{}] }, state: [] });

        equal(с, '1 тренировка, сказанное о себе и план');
        equal(без, '1 тренировка');
    });
});

describe('Загрузка истории версии 1', () => {

    const ЗАПИСЬ = (date, name = 'Жим лёжа') => ({
        date, type: 'Силовая', durationMs: 3600000,
        exercises: [{ name, weight: 60, sets: [{ set: 1, reps: 10, weight: 60 }, { set: 2, reps: 8, weight: 60 }] }]
    });

    async function чисто() {
        await dbService.open();
        await dbService.wipe();
    }

    it('грузит тренировки, а нечитаемые считает отдельно', async () => {
        await чисто();

        const итог = await backup.restoreV1([
            ЗАПИСЬ('2024-03-01T10:00:00Z'),
            ЗАПИСЬ('2024-03-03T10:00:00Z'),
            ЗАПИСЬ('не дата')
        ]);

        equal(итог, { workouts: 2, skipped: 0, unreadable: 1 });
        equal((await dbService.listWorkouts({ status: null })).length, 2);
        equal((await dbService.listExercises({ includeArchived: true })).length, 1, 'упражнение одно на две тренировки');
    });

    it('повторная загрузка того же файла историю не удваивает', async () => {
        await чисто();

        const файл = [ЗАПИСЬ('2024-03-01T10:00:00Z'), ЗАПИСЬ('2024-03-03T10:00:00Z')];

        await backup.restoreV1(файл);

        const вторая = await backup.restoreV1(файл);

        equal(вторая, { workouts: 0, skipped: 2, unreadable: 0 }, 'обе тренировки названы уже загруженными');
        equal((await dbService.listWorkouts({ status: null })).length, 2, 'в истории по-прежнему две');
    });

    it('упражнение, заведённое только ради пропущенной тренировки, не остаётся', async () => {
        await чисто();

        await backup.restoreV1([ЗАПИСЬ('2024-03-01T10:00:00Z', 'Жим лёжа')]);

        // Та же дата, другое упражнение: тренировка пропускается как уже загруженная
        const итог = await backup.restoreV1([ЗАПИСЬ('2024-03-01T10:00:00Z', 'Присед')]);

        equal(итог.workouts, 0);
        equal(итог.skipped, 1);

        const названия = (await dbService.listExercises({ includeArchived: true })).map((e) => e.name);

        assert(!названия.includes('Присед'), `«Присед» без тренировки не нужен: ${названия.join(', ')}`);
    });
});
