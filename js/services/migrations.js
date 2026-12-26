/**
 * Наполнение справочника и перенос данных версии 1 (§5, §37 ТЗ).
 *
 * Здесь только чистые преобразования — ни одного обращения к базе. Так их
 * можно прогнать тестами на выдуманных данных, не создавая хранилище и не
 * рискуя настоящей историей. Записывает результат в базу сервис db.js.
 */

import { searchKey } from '../core/search.js';

/** Ключ, под которым версия 1 хранила историю в localStorage. */
export const V1_KEY = 'workout_history_v2';

/**
 * Где в базовом списке лежат интервальные упражнения (§50).
 *
 * Список растёт только с конца (иначе поедет доливка), и блоки в нём идут по
 * порядку появления: зал и своё тело, интервальные, домашний набор с
 * резинкой, гиря. Границы интервального блока названы здесь, потому что к
 * нему есть требование, которого нет у остальных: снаряда в этих упражнениях
 * быть не должно — вес между двадцатисекундными отрезками вводить некогда.
 */
export const INTERVAL_BLOCK = [31, 45];

/**
 * Базовый справочник упражнений. Появляется при первом запуске, чтобы
 * составление плана не начиналось с пустого экрана.
 *
 * Вид определяет, какие поля показываются при вводе подхода (§6).
 */
export const BASE_EXERCISES = [
    // Грудь
    { name: 'Жим лёжа',                 kind: 'weight',   group: 'Грудь' },
    { name: 'Жим гантелей лёжа',        kind: 'weight',   group: 'Грудь' },
    { name: 'Разведение гантелей',      kind: 'weight',   group: 'Грудь' },
    { name: 'Отжимания',                kind: 'reps',     group: 'Грудь' },
    { name: 'Брусья',                   kind: 'reps',     group: 'Грудь' },

    // Спина
    { name: 'Подтягивания',             kind: 'reps',     group: 'Спина' },
    { name: 'Тяга верхнего блока',      kind: 'weight',   group: 'Спина' },
    { name: 'Тяга штанги в наклоне',    kind: 'weight',   group: 'Спина' },
    { name: 'Тяга горизонтального блока', kind: 'weight', group: 'Спина' },
    { name: 'Становая тяга',            kind: 'weight',   group: 'Спина' },

    // Ноги
    { name: 'Приседания со штангой',    kind: 'weight',   group: 'Ноги' },
    { name: 'Приседания',               kind: 'reps',     group: 'Ноги' },
    { name: 'Жим ногами',               kind: 'weight',   group: 'Ноги' },
    { name: 'Выпады',                   kind: 'weight',   group: 'Ноги' },
    { name: 'Разгибание ног',           kind: 'weight',   group: 'Ноги' },
    { name: 'Сгибание ног',             kind: 'weight',   group: 'Ноги' },
    { name: 'Подъём на носки',          kind: 'weight',   group: 'Ноги' },

    // Плечи и руки
    { name: 'Жим стоя',                 kind: 'weight',   group: 'Плечи' },
    { name: 'Махи гантелями в стороны', kind: 'weight',   group: 'Плечи' },
    { name: 'Подъём штанги на бицепс',  kind: 'weight',   group: 'Руки' },
    { name: 'Подъём гантелей на бицепс', kind: 'weight',  group: 'Руки' },
    { name: 'Французский жим',          kind: 'weight',   group: 'Руки' },

    // Пресс
    { name: 'Пресс',                    kind: 'reps',     group: 'Пресс' },
    { name: 'Скручивания',              kind: 'reps',     group: 'Пресс' },
    { name: 'Подъём ног в висе',        kind: 'reps',     group: 'Пресс' },
    { name: 'Планка',                   kind: 'time',     group: 'Пресс' },

    // Кардио
    { name: 'Бег',                      kind: 'distance', group: 'Кардио' },
    { name: 'Ходьба',                   kind: 'distance', group: 'Кардио' },
    { name: 'Велотренажёр',             kind: 'distance', group: 'Кардио' },
    { name: 'Скакалка',                 kind: 'time',     group: 'Кардио' },
    { name: 'Берпи',                    kind: 'reps',     group: 'Всё тело' },

    /*
     * Для интервальных тренировок (§50).
     *
     * Список выше собирался под силовую тренировку в зале: снаряды, подходы,
     * вес. Табата — другое: двадцать секунд своим весом, без инвентаря, и
     * из прежнего списка ей годились только отжимания, приседания, бёрпи и
     * скакалка. Здесь то, из чего её обычно и складывают.
     *
     * Все на повторения или на время — снаряда в них нет, а значит нет и
     * веса, который пришлось бы вводить между отрезками.
     */
    { name: 'Прыжки «звёздочка»',       kind: 'reps',     group: 'Всё тело' },
    { name: 'Альпинист',                kind: 'reps',     group: 'Всё тело' },
    { name: 'Бег на месте',             kind: 'time',     group: 'Кардио' },
    { name: 'Высокое поднимание колен', kind: 'time',     group: 'Кардио' },
    { name: 'Выпрыгивания из приседа',  kind: 'reps',     group: 'Ноги' },
    { name: 'Прыжки в выпадах',         kind: 'reps',     group: 'Ноги' },
    { name: 'Ягодичный мостик',         kind: 'reps',     group: 'Ноги' },
    { name: 'Планка с касанием плеч',   kind: 'reps',     group: 'Пресс' },
    { name: 'Боковая планка',           kind: 'time',     group: 'Пресс' },
    { name: 'Русский твист',            kind: 'reps',     group: 'Пресс' },
    { name: 'Велосипед',                kind: 'reps',     group: 'Пресс' },
    { name: 'Складка',                  kind: 'reps',     group: 'Пресс' },
    { name: 'Медвежья походка',         kind: 'time',     group: 'Всё тело' },
    { name: 'Приседания «сумо»',        kind: 'reps',     group: 'Ноги' },

    /*
     * Дальше — домашний набор: резинка, турник, брусья (§5).
     *
     * Дописано в конец и только в конец. Доливка тем, у кого база уже
     * создана, берёт хвост списка по числу уже доставленных: вставка в
     * середину сдвинула бы отсчёт, и человеку приехало бы не то.
     *
     * Первые сорок шесть упражнений — зал и своё тело, а дома с резинкой на
     * весь верх приходилось три упражнения на руки и два на плечи. Тому, кто
     * тренируется дома, справочник предлагал заводить всё самому.
     */
    { name: 'Тяга резинки к поясу',     kind: 'reps',     group: 'Спина' },
    { name: 'Тяга резинки сверху',      kind: 'reps',     group: 'Спина' },
    { name: 'Разведение резинки',       kind: 'reps',     group: 'Спина' },
    { name: 'Жим резинки от груди',     kind: 'reps',     group: 'Грудь' },
    { name: 'Сведение рук с резинкой',  kind: 'reps',     group: 'Грудь' },
    { name: 'Жим резинки вверх',        kind: 'reps',     group: 'Плечи' },
    { name: 'Махи с резинкой в стороны', kind: 'reps',    group: 'Плечи' },
    { name: 'Подъём резинки перед собой', kind: 'reps',   group: 'Плечи' },
    { name: 'Сгибание рук с резинкой',  kind: 'reps',     group: 'Руки' },
    { name: 'Разгибание рук с резинкой', kind: 'reps',    group: 'Руки' },
    { name: 'Приседания с резинкой',    kind: 'reps',     group: 'Ноги' },
    { name: 'Отведение ноги с резинкой', kind: 'reps',    group: 'Ноги' },
    { name: 'Австралийские подтягивания', kind: 'reps',   group: 'Спина' },
    { name: 'Подтягивания обратным хватом', kind: 'reps', group: 'Руки' },
    { name: 'Отжимания узким хватом',   kind: 'reps',     group: 'Руки' },
    { name: 'Обратные отжимания',       kind: 'reps',     group: 'Руки' },
    { name: 'Отжимания в наклоне',      kind: 'reps',     group: 'Плечи' },
    { name: 'Вис на турнике',           kind: 'time',     group: 'Спина' },

    /*
     * Гиря — дописано в конец, как и всё остальное (§5).
     *
     * Дома с резинкой не получить двух вещей: работы задней цепи с высоким
     * пульсом и настоящего веса в руке. Гиря даёт обе, стоит дешевле любого
     * набора гантелей и занимает угол. Шесть упражнений — это весь домашний
     * гиревой минимум: мах, присед, тяга, жим, становая и подъём.
     */
    { name: 'Махи гирей',               kind: 'weight',   group: 'Ноги' },
    { name: 'Гоблет-приседания',        kind: 'weight',   group: 'Ноги' },
    { name: 'Становая тяга с гирей',    kind: 'weight',   group: 'Спина' },
    { name: 'Тяга гири в наклоне',      kind: 'weight',   group: 'Спина' },
    { name: 'Жим гири стоя',            kind: 'weight',   group: 'Плечи' },
    { name: 'Турецкий подъём',          kind: 'weight',   group: 'Всё тело' },

    /*
     * Дописано в конец следом за гирей (§5).
     *
     * Отжимания Тайсона — обычное домашнее упражнение, которого в списке не
     * хватало: владелец завёл его руками, а с ним и группу «Трицепс», которой
     * в приложении нет. Группа здесь «Грудь», как у прочих отжиманий: акцент
     * тот же, а разная группа у одного движения ломает и отдых мышц, и объём
     * по группам (§29.1, §26.1).
     *
     * Баскетбол — игра, а не упражнение, и всё же место ему здесь: для того,
     * кто играет, это главная нагрузка недели. Группа «Кардио»: ноги игра
     * утомляет, но не тренирует, и пометить её ногами значило бы сказать
     * приложению, что день ног закрыт.
     */
    { name: 'Отжимания Тайсона',        kind: 'reps',     group: 'Грудь' },
    { name: 'Баскетбол',                kind: 'time',     group: 'Кардио' },

    /*
     * Гиря дальше — дописано в конец, как и всё остальное (§5).
     *
     * Первые шесть гиревых упражнений — минимум для дома: мах, присед, тяга,
     * жим, становая и подъём. Владелец собирается добавить гирю к резинке
     * (Р-232), и в справочнике не хватало движений, которые резинка делает, а
     * гиря — с настоящим весом в руке: сгибание и разгибание рук, жим лёжа,
     * тяга на прямых ногах и два упражнения на таз и корпус. Все — на колено
     * без осевой нагрузки: ни выпадов, ни прыжков, ни рывка.
     */
    { name: 'Сгибание рук с гирей',    kind: 'weight',   group: 'Руки' },
    { name: 'Французский жим с гирей', kind: 'weight',   group: 'Руки' },
    { name: 'Жим гири лёжа',           kind: 'weight',   group: 'Грудь' },
    { name: 'Румынская тяга с гирей',  kind: 'weight',   group: 'Ноги' },
    { name: 'Ягодичный мостик с гирей', kind: 'weight',   group: 'Ноги' },
    { name: 'Русский твист с гирей',   kind: 'weight',   group: 'Пресс' },

    /*
     * Гиря для зарядки (Р-280) — дописано в конец, как и всё остальное (§5).
     *
     * Владелец собрал утреннюю зарядку с гирей и попросил справочник пошире:
     * орбиту, вращения, выпады. Здесь то, что можно делать дома с одной гирей
     * без рывка, толчка и прыжков; описания проверены врачом и тренером. Выпады и подъём коленей — на колено, которое
     * недавно болело: описание говорит об этом прямо, а мягкий вариант (обратные
     * выпады) стоит рядом. «Махи гирей» уже были в списке выше и сюда не повторены.
     */
    { name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки' },
    { name: 'Орбита с гирей', kind: 'weight', group: 'Пресс' },
    { name: 'Гало с гирей', kind: 'weight', group: 'Плечи' },
    { name: 'Восьмёрка с гирей', kind: 'weight', group: 'Ноги' },
    { name: 'Выпады вперёд с гирей', kind: 'weight', group: 'Ноги' },
    { name: 'Обратные выпады с гирей', kind: 'weight', group: 'Ноги' },
    { name: 'Приседания «сумо» с гирей', kind: 'weight', group: 'Ноги' },
    { name: 'Подъём коленей с гирей', kind: 'weight', group: 'Пресс' },
    { name: 'Чемодан с гирей', kind: 'time', group: 'Пресс' },
    { name: 'Прогулка фермера с гирей', kind: 'time', group: 'Всё тело' },
    { name: 'Подъём на носки с гирей', kind: 'weight', group: 'Ноги' },
    { name: 'Приседания с гирей к стулу', kind: 'weight', group: 'Ноги' }
];

export const migrations = {

    V1_KEY,
    BASE_EXERCISES,
    INTERVAL_BLOCK,

    /**
     * Ключ для поиска упражнения по названию.
     *
     * «Жим лёжа», «жим лежа» и «Жим  лёжа» должны находить одну и ту же
     * запись, иначе история упражнения рассыпается на несколько (§5).
     */
    normalizeName(name) {
        // Тот же ключ, которым ищут окно выбора и история (ЛОК-01, Р-261)
        return searchKey(name);
    },

    /**
     * Вид упражнения по его подходам из версии 1.
     *
     * Там были только повторения и вес, поэтому различить можно ровно два
     * вида: есть хоть где-то вес — силовое, нет — собственный вес.
     */
    detectKind(sets) {
        const withWeight = (sets || []).some((s) => Number(s.weight) > 0);
        return withWeight ? 'weight' : 'reps';
    },

    /**
     * Преобразование истории версии 1 в записи новой схемы.
     *
     * Чистая функция: идентификаторы приходят снаружи (newId), уже известные
     * упражнения — тоже (knownExercises). Ничего не пишет и ничего не читает
     * из окружения, поэтому проверяется тестами напрямую.
     *
     * @param {Array}  records         содержимое workout_history_v2
     * @param {Object} ctx
     * @param {Function} ctx.newId     генератор идентификаторов
     * @param {Array}  ctx.knownExercises  [{ id, nameKey, kind }]
     * @returns {{exercises, workouts, sets, skipped}}
     */
    convertV1(records, { newId, knownExercises = [] }) {
        const exercises = [];
        const workouts = [];
        const sets = [];
        const skipped = [];

        // Справочник пополняется по ходу, поэтому копия, а не ссылка
        const known = new Map(knownExercises.map((e) => [e.nameKey, e]));

        const resolveExercise = (rawName, kind, createdAt) => {
            const name = String(rawName || '').trim() || 'Без названия';
            const nameKey = migrations.normalizeName(name);

            const found = known.get(nameKey);
            if (found) return found;

            const created = {
                id: newId(),
                name,
                nameKey,
                kind,
                group: '',
                archived: false,
                createdAt,
                updatedAt: createdAt
            };

            known.set(nameKey, created);
            exercises.push(created);
            return created;
        };

        for (const record of records || []) {
            const startedAt = Date.parse(record?.date);

            // Запись без разбираемой даты переносить некуда: она не встанет
            // ни в историю, ни в статистику, ни в календарь
            if (!Number.isFinite(startedAt)) {
                skipped.push({ record, reason: 'Неразбираемая дата' });
                continue;
            }

            const durationMs = Number(record.durationMs) > 0 ? Number(record.durationMs) : 0;
            const sourceExercises = Array.isArray(record.exercises) ? record.exercises : [];

            // Сколько всего подходов — нужно, чтобы разложить их по времени
            const totalSets = sourceExercises.reduce(
                (sum, ex) => sum + (Array.isArray(ex.sets) ? ex.sets.length : 0), 0
            );

            if (totalSets === 0) {
                skipped.push({ record, reason: 'Нет ни одного подхода' });
                continue;
            }

            const workoutId = newId();
            const plan = [];
            let order = 0;

            for (const source of sourceExercises) {
                const sourceSets = Array.isArray(source.sets) ? source.sets : [];
                if (sourceSets.length === 0) continue;

                const kind = migrations.detectKind(sourceSets);
                const exercise = resolveExercise(source.name, kind, startedAt);

                plan.push({
                    exerciseId: exercise.id,
                    plannedSets: sourceSets.length,
                    targetReps: null,
                    weight: Number(source.weight) || 0,
                    skipped: false
                });

                sourceSets.forEach((s, i) => {
                    order += 1;

                    // Точного времени подхода версия 1 не хранила. Раскладываем
                    // равномерно по длительности: порядок получается верный,
                    // а на нём держатся рекорды и график динамики.
                    const performedAt = totalSets > 1 && durationMs > 0
                        ? startedAt + Math.round((durationMs * (order - 1)) / totalSets)
                        : startedAt;

                    const set = {
                        id: newId(),
                        workoutId,
                        exerciseId: exercise.id,
                        order,
                        setNumber: Number(s.set) || i + 1,
                        performedAt,
                        reps: Number(s.reps) || 0,
                        updatedAt: startedAt
                    };

                    if (Number(s.weight) > 0) set.weight = Number(s.weight);

                    sets.push(set);
                });
            }

            workouts.push({
                id: workoutId,
                type: String(record.type || 'Тренировка'),
                name: '',
                templateId: null,
                status: 'done',
                note: '',
                startedAt,
                finishedAt: startedAt + durationMs,
                plan,
                importedFrom: 'v1',
                updatedAt: startedAt
            });
        }

        return { exercises, workouts, sets, skipped };
    },

    /**
     * Разовый перенос истории версии 1 в базу (§37).
     *
     * Сервис базы приходит параметром, а не импортом: так этот файл остаётся
     * свободным от зависимости на хранилище, а тесты подставляют свой.
     *
     * Возвращает сводку переноса или null, если переносить нечего.
     */
    async runV1Import(dbService, storage = localStorage) {
        if (await dbService.getSetting('v1ImportedAt')) return null;

        const records = migrations.readV1(storage);

        if (records.length === 0) {
            // Отмечаем и в этом случае: проверять localStorage при каждом
            // запуске незачем, данным версии 1 взяться уже неоткуда
            await dbService.setSetting('v1ImportedAt', Date.now());
            return null;
        }

        const known = await dbService.listExercises({ includeArchived: true });

        const result = migrations.convertV1(records, {
            newId: dbService.newId,
            knownExercises: known.map((e) => ({ id: e.id, nameKey: e.nameKey, kind: e.kind }))
        });

        await dbService.bulkImport(result);

        const summary = {
            workouts: result.workouts.length,
            sets: result.sets.length,
            exercises: result.exercises.length,
            skipped: result.skipped.length
        };

        await dbService.setSetting('v1ImportedAt', Date.now());
        await dbService.setSetting('v1ImportSummary', summary);

        // Исходные данные в localStorage не трогаем (§37): это единственная
        // копия до того, как заработает выгрузка и синхронизация
        return summary;
    },

    /** Чтение истории версии 1. Пустой массив, если её нет или она испорчена. */
    readV1(storage = localStorage) {
        try {
            const raw = storage.getItem(V1_KEY);
            if (!raw) return [];

            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
};
