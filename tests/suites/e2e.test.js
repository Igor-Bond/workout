/**
 * Сквозные проверки (§45.1 ТЗ).
 *
 * Остальные наборы проверяют части по отдельности: движок без базы,
 * хранилище без экранов, экраны без обмена. Здесь проходятся целые
 * пользовательские пути — те, на которых ошибка проявляется только на
 * стыке, а по частям всё выглядит исправным.
 *
 * Сценарии взяты из разбора: тренировка в свободном порядке, прерванная
 * тренировка, отправка в облако, приём чужих изменений вместе с удалением,
 * работа без сети с последующим обменом.
 *
 * Firestore подменяется хранилищем в памяти: настоящая сеть в проверках не
 * нужна, а проверить надо именно свою логику обмена.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { дождаться } from '../helpers/dom.js';
import { engine } from '../../js/core/engine.js';
import { records } from '../../js/core/records.js';
import { pace } from '../../js/core/pace.js';
import { sync } from '../../js/services/sync.js';
import { auth } from '../../js/services/auth.js';
import { config } from '../../js/config.js';
import { migrations } from '../../js/services/migrations.js';

// ================== ОБЛАКО В ПАМЯТИ ==================

/** Больше операций в одном пакете Firestore не берёт. */
const ЛИМИТ_ПАКЕТА = 500;

/**
 * Сравнение, как его понимает запрос Firestore.
 *
 * Незнакомый оператор — ошибка, а не «всегда подходит»: молча принятый
 * оператор и был дефектом подставного облака (ПРО-03).
 */
function сравнить(a, op, b) {
    switch (op) {
        case '>': return a > b;
        case '>=': return a >= b;
        case '<': return a < b;
        case '<=': return a <= b;
        case '==': return a === b;
        default: throw new Error(`подставное облако не знает оператора «${op}»`);
    }
}

/** Значение условия: метка времени сводится к миллисекундам, остальное как есть. */
const число = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);

/**
 * Подставное хранилище вместо Firestore.
 *
 * Повторяет ровно ту часть API, которой пользуется sync.js: коллекции,
 * запрос по updatedAt, пакетную запись и setDoc. `fail` заставляет его
 * падать — так проверяется поведение без сети.
 */
function fakeCloud() {
    const data = new Map();          // «коллекция» → Map(id → документ)

    // readsBy — сколько документов вернулось по каждой коллекции, batches —
    // сколько операций было в каждом закрытом пакете
    const state = { fail: false, reads: 0, readsBy: {}, writes: 0, batches: [] };

    // Часы сервера: только растут и с часами устройства не связаны — ровно
    // это свойство и делает границу приёма надёжной
    let serverClock = 1_000_000;

    const collection = (name) => {
        if (!data.has(name)) data.set(name, new Map());
        return data.get(name);
    };

    const guard = () => {
        if (state.fail) throw new Error('нет соединения');
    };

    /** Проставляет серверное время вместо метки-заглушки. */
    const stamp = (value) => {
        const copy = structuredClone(value);
        if (copy.syncedAt?.__server) copy.syncedAt = (serverClock += 1);
        return copy;
    };

    const fs = {
        collection: (_db, _users, _uid, name) => ({ name }),
        doc: (target, ...rest) => (target?.name
            ? { collection: target.name, id: rest[0] }
            : { collection: '__profile__', id: rest.join('/') }),

        query: (ref, ...conditions) => ({ ref, conditions }),
        where: (field, op, value) => ({ field, op, value }),

        serverTimestamp: () => ({ __server: true }),
        Timestamp: { fromMillis: (ms) => ({ toMillis: () => ms }) },

        getDocs: async ({ ref, conditions }) => {
            guard();

            // Документ без отметки сервера обычному отбору невидим — так же,
            // как в настоящем Firestore: у поля, которого нет, нет и порядка.
            // Оператор читается всякий раз (ПРО-03, Р-250): раньше он
            // запоминался и игнорировался, и «новее» ничем не отличалось от
            // «старше», так что направление границы приёма не проверялось
            const docs = [...collection(ref.name).values()]
                .filter((d) => conditions.every((c) =>
                    d[c.field] !== undefined && сравнить(d[c.field], c.op, число(c.value))))
                .map((d) => ({ data: () => structuredClone(d) }));

            state.reads += docs.length;
            state.readsBy[ref.name] = (state.readsBy[ref.name] || 0) + docs.length;
            return { docs };
        },

        setDoc: async (ref, value) => {
            guard();
            state.writes += 1;
            collection(ref.collection).set(ref.id, stamp(value));
        },

        writeBatch: () => {
            const pending = [];
            return {
                set: (ref, value) => pending.push([ref, value]),
                commit: async () => {
                    guard();

                    // Настоящий Firestore отказывает пакету больше пятисот
                    // операций целиком, а не по частям (ПРО-03, Р-250)
                    if (pending.length > ЛИМИТ_ПАКЕТА) {
                        throw new Error(`Firestore: в пакете ${pending.length} операций, а можно не больше ${ЛИМИТ_ПАКЕТА}`);
                    }

                    state.batches.push(pending.length);

                    for (const [ref, value] of pending) {
                        state.writes += 1;
                        collection(ref.collection).set(ref.id, stamp(value));
                    }
                }
            };
        }
    };

    return {
        state,
        ctx: { fs, db: {}, uid: 'проверка' },
        /*
         * `put` кладёт документ как есть — в том числе без отметки сервера.
         * Такими были документы до того, как syncedAt появился, и обычному
         * отбору они невидимы: на этом держится проверка «переклеймить всё».
         */
        put: (name, record) => collection(name).set(record.id, structuredClone(record)),

        /**
         * Запись «с другого устройства» — с отметкой сервера, как её
         * поставил бы Firestore.
         *
         * Нужна там, где обменов в сценарии больше одного. Без отметки
         * документ виден только полному проходу, а граница приёма к тому
         * времени уже сдвинулась — и чужая правка тихо не приезжала. Ловилось
         * это не как дефект приложения, а как загадка: первый обмен работал,
         * третий нет.
         */
        write: (name, record) => collection(name)
            .set(record.id, structuredClone({ ...record, syncedAt: (serverClock += 1) })),
        get: (name, id) => collection(name).get(id),
        all: (name) => [...collection(name).values()]
    };
}

/** Включает обмен с подставным облаком и возвращает способ всё вернуть. */
function connect(cloud) {
    const realContext = auth.context;
    const realConfigured = auth.isConfigured;
    const realInit = auth.init;

    auth.context = async () => cloud.ctx;
    auth.isConfigured = () => true;
    auth.init = async () => {};

    const descriptor = Object.getOwnPropertyDescriptor(auth, 'isSignedIn');
    Object.defineProperty(auth, 'isSignedIn', { configurable: true, get: () => true });

    config.set('syncEnabled', true);
    sync.reset();

    return () => {
        auth.context = realContext;
        auth.isConfigured = realConfigured;
        auth.init = realInit;
        Object.defineProperty(auth, 'isSignedIn', descriptor);
        config.set('syncEnabled', false);
        sync.reset();
    };
}

// ================== ПОДГОТОВКА ==================

/**
 * Чистая база — и обмен, доигравший до конца.
 *
 * Обмен запускается не только проверкой: его дёргает подписка на завершение
 * тренировки, и `sync.now()` обещания не ждёт — по замыслу, вызвавшему оно
 * нужно только чтобы перерисовать экран. Поэтому предыдущий сценарий вполне
 * может уйти, оставив `inProgress` поднятым, а следующий получит на первом же
 * `sync.now()` пустоту: обмен «уже идёт».
 *
 * Ловилось это через раз и зависело от того, насколько занята машина, — то
 * есть от чего угодно, кроме проверяемого. Ждём покоя здесь, один раз на все
 * сценарии: проверка обязана начинаться с известного состояния.
 */
async function clean() {
    await дождаться(() => !sync.inProgress);

    await dbService.open();
    await dbService.wipe();
}

/** Три упражнения, как в обычной силовой тренировке. */
async function threeExercises() {
    return {
        biceps: await dbService.createExercise({ name: 'Бицепс', kind: 'weight', group: 'Руки' }),
        abs: await dbService.createExercise({ name: 'Пресс', kind: 'reps', group: 'Пресс' }),
        shoulders: await dbService.createExercise({ name: 'Плечи', kind: 'weight', group: 'Плечи' })
    };
}

const записать = (workout, exercise, order, setNumber, values) =>
    dbService.addSet({ workoutId: workout.id, exerciseId: exercise.id, order, setNumber, ...values });

/*
 * Ожидание фонового обмена — `дождаться` из помощников (Р-201): обмен
 * запускается без ожидания, и подловить его можно только по следу в
 * подставном облаке. Опрос идёт оборотами очереди, а не по часам: в свёрнутой
 * вкладке опрос «раз в пять миллисекунд» превращался в пять попыток вместо
 * тысячи, обмен не успевал доиграть, и следующий сценарий получал стёртую
 * посреди работы базу.
 */

// ================== СЦЕНАРИИ ==================

describe('Сквозной путь: тренировка в свободном порядке', () => {

    it('от плана до истории и рекордов', async () => {
        await clean();
        const { biceps, abs, shoulders } = await threeExercises();

        const workout = await dbService.createWorkout({
            type: 'Силовая',
            plan: [biceps, abs, shoulders].map((e) => ({
                exerciseId: e.id, plannedSets: 3, targetReps: 10, weight: 14, skipped: false
            }))
        });

        // Тот самый чередующийся порядок из §3 ТЗ
        await записать(workout, biceps, 1, 1, { reps: 12, weight: 14 });
        await записать(workout, abs, 2, 1, { reps: 20 });
        await записать(workout, biceps, 3, 2, { reps: 10, weight: 14 });
        await записать(workout, shoulders, 4, 1, { reps: 12, weight: 10 });
        await записать(workout, abs, 5, 2, { reps: 18 });
        await записать(workout, biceps, 6, 3, { reps: 8, weight: 14 });

        // Прогресс по ходу — то, что видно на экране выполнения
        const sets = await dbService.listSets(workout.id);
        const rows = engine.progress(workout.plan, sets);

        equal(rows.map((r) => `${r.done}/${r.planned}`), ['3/3', '2/3', '1/3']);
        equal(engine.nextStep(workout.plan, sets).exerciseId, abs.id, 'бицепс закрыт, дальше пресс');

        await dbService.finishWorkout(workout.id);

        // История: сводка сошлась с фактом
        const [entry] = await dbService.listWorkoutSummaries();

        equal(entry.workout.id, workout.id);
        equal(entry.sets, 6);
        equal(entry.reps, 80);
        equal(entry.exerciseIds.length, 3);

        // Итоги: порядок упражнений — плановый, подходы — фактические
        const exercises = Object.fromEntries(
            (await dbService.listExercises()).map((e) => [e.id, e])
        );
        const { blocks, totals } = engine.summarize({
            plan: workout.plan, sets, exercises, durationMs: 3600000
        });

        equal(blocks.map((b) => b.name), ['Бицепс', 'Пресс', 'Плечи']);
        equal(totals.sets, 6);
        equal(totals.volume, 14 * 30 + 10 * 12, 'пресс без веса в тоннаж не идёт');

        // Рекорд по упражнению виден сразу после завершения
        const best = records.best(await dbService.listSetsByExercise(biceps.id), 'weight');
        equal(records.describe(best, 'weight'), '14 кг × 12');
    });
});

describe('Сквозной путь: прерванная тренировка', () => {

    it('переживает закрытие приложения и продолжается', async () => {
        await clean();
        const { biceps, abs } = await threeExercises();

        const workout = await dbService.createWorkout({
            type: 'Силовая',
            plan: [
                { exerciseId: biceps.id, plannedSets: 3, targetReps: 10, weight: 14, skipped: false },
                { exerciseId: abs.id, plannedSets: 2, targetReps: 20, weight: 0, skipped: false }
            ]
        });

        await записать(workout, biceps, 1, 1, { reps: 12, weight: 14 });
        await записать(workout, abs, 2, 1, { reps: 20 });

        /*
         * Закрытие приложения: в памяти не остаётся ничего, всё состояние
         * лежит в базе. Поэтому «перезапуск» — это просто чтение заново.
         */
        const restored = await dbService.getActiveWorkout();

        assert(restored, 'незавершённая тренировка обязана найтись');
        equal(restored.id, workout.id);

        const sets = await dbService.listSets(restored.id);
        equal(sets.length, 2, 'записанные подходы на месте');
        equal(sets.map((s) => s.order), [1, 2], 'и в том же порядке');

        // Продолжаем с того места, где остановились
        const next = engine.nextStep(restored.plan, sets);
        equal(next.exerciseId, biceps.id);
        equal(next.setNumber, 2);

        await записать(restored, biceps, engine.nextOrder(sets), next.setNumber, { reps: 10, weight: 14 });
        await dbService.finishWorkout(restored.id);

        equal(await dbService.getActiveWorkout(), null);
        equal((await dbService.listWorkoutSummaries())[0].sets, 3);
    });
});

describe('Сквозной путь: обмен с облаком', () => {

    it('своё уезжает, а активная тренировка остаётся дома', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { biceps } = await threeExercises();

            const done = await dbService.createWorkout({ type: 'Силовая', plan: [
                { exerciseId: biceps.id, plannedSets: 1, targetReps: 10, weight: 14, skipped: false }
            ]});
            await записать(done, biceps, 1, 1, { reps: 12, weight: 14 });
            await dbService.finishWorkout(done.id);

            // Незавершённая — она уезжать не должна (§39)
            const active = await dbService.createWorkout({ type: 'Кардио', plan: [] });

            const result = await sync.run({ silent: true });

            assert(result.sent > 0, 'что-то должно было уехать');
            equal(cloud.all('workouts').map((w) => w.id), [done.id]);
            equal(cloud.get('workouts', active.id), undefined,
                'активная тренировка живёт только на своём устройстве');

            // Подходы уехали внутри документа тренировки, а не отдельно
            equal(cloud.get('workouts', done.id).sets.length, 1);
            equal(cloud.all('sets').length, 0);

            equal(cloud.all('exercises').length, 3);
        } finally {
            restore();
        }
    });

    /*
     * Отправка по завершении тренировки (§39).
     *
     * Раньше единственным поводом отправить был уход со страницы, и на
     * компьютере тренировка не уезжала никуда: браузер обрывает запросы
     * вместе со страницей. Здесь проверяется, что явного обмена не нужно
     * вовсе — достаточно нажать «Готово».
     */
    it('законченная тренировка уезжает сама, без ухода со страницы', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        // Ровно та связка, что заведена в main.js
        const отписаться = dbService.onWorkoutFinished(() => sync.now());

        try {
            const { biceps } = await threeExercises();

            const workout = await dbService.createWorkout({ type: 'Силовая', plan: [] });
            await записать(workout, biceps, 1, 1, { reps: 12, weight: 14 });

            equal(cloud.get('workouts', workout.id), undefined, 'пока идёт — дома');

            await dbService.finishWorkout(workout.id);
            await дождаться(() => cloud.get('workouts', workout.id));

            /*
             * Документ появился — но обмен ещё доигрывает: пишет метку
             * последней отправки и опускает `inProgress`. Отсоединять
             * поддельное облако на этом месте значило бы выдёргивать стол
             * из-под пишущего.
             */
            await дождаться(() => !sync.inProgress);

            const уехала = cloud.get('workouts', workout.id);

            assert(уехала, 'после «Готово» тренировка должна быть в облаке без всякого ухода');
            equal(уехала.status, 'done');
            equal(уехала.sets.length, 1, 'подходы уехали внутри неё');
        } finally {
            отписаться();
            restore();
        }
    });

    /*
     * Придержка частых поводов. Возвращение в приложение случается при
     * каждом снятии блокировки — за тренировку это два десятка раз, и
     * обмениваться столько же незачем.
     */
    it('частые поводы придерживаются, важный проходит всегда', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            await dbService.createExercise({ name: 'Бицепс', kind: 'weight' });

            await sync.run({ silent: true });
            const было = cloud.state.reads;

            /*
             * Ответ спрашивается у самого обмена, а не у часов (Р-146).
             *
             * Здесь стояло ожидание до пяти секунд: обмен запускали и ждали,
             * пока в поддельном облаке вырастет счётчик чтений. Под полным
             * набором проверка изредка не дожидалась и падала — одна из
             * девяти прогонов. Падающая через раз проверка хуже
             * отсутствующей: на неё перестают смотреть.
             *
             * Ждать нечего: sync.now отдаёт обещание, а придержанный обмен
             * возвращает пусто прямо на месте.
             */
            equal(sync.now({ notSooner: 60000 }), null, 'только что обменивались — второй раз незачем');
            equal(cloud.state.reads, было, 'и в облако никто не ходил');

            // Без придержки повод проходит: так уезжает завершённая тренировка
            await sync.now();

            assert(cloud.state.reads > было, 'важный повод придержкой не гасится');
        } finally {
            restore();
        }
    });

    it('второй обмен подряд ничего не отправляет', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { biceps } = await threeExercises();
            const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
            await записать(w, biceps, 1, 1, { reps: 10, weight: 20 });
            await dbService.finishWorkout(w.id);

            await sync.run({ silent: true });
            const писалиПосле = cloud.state.writes;

            const second = await sync.run({ silent: true });

            equal(second.sent, 0, 'менять было нечего');
            equal(cloud.state.writes, писалиПосле,
                'и документ профиля впустую не переписывался');
        } finally {
            restore();
        }
    });

    /*
     * Съеденное ездит наравне с тренировками (§68, §39).
     *
     * Дневник еды заводят на телефоне за столом, а смотрят на дефицит где
     * придётся: не уезжающий дневник — это не дневник. Проверяется обе
     * стороны: своё уезжает, чужое приезжает, удаление доезжает тоже.
     */
    it('съеденное уезжает и приезжает', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const своя = await dbService.addIntake({ kcal: 820, note: 'завтрак' });

            await sync.run({ silent: true });

            const уехала = cloud.get('intake', своя.id);

            assert(уехала, 'запись о еде обязана быть в облаке');
            equal(уехала.kcal, 820);
            equal(уехала.note, 'завтрак');

            const t = Date.now();
            const чужая = dbService.newId();

            cloud.write('intake', { id: чужая, at: t - 3600000, kcal: 640, note: 'обед', updatedAt: t + 1000 });

            await sync.run({ silent: true });

            const дома = await dbService.listIntake();

            equal(дома.length, 2, `обе записи дома: ${дома.map((r) => r.kcal).join(', ')}`);
            assert(дома.some((r) => r.id === чужая && r.kcal === 640), 'чужая запись приехала');

            // И удаление доезжает: иначе съеденное воскресало бы при каждом обмене
            cloud.write('intake', { ...cloud.get('intake', чужая), deletedAt: t + 2000, updatedAt: t + 2000 });

            await sync.run({ silent: true });

            equal((await dbService.listIntake()).length, 1, 'убранное на том устройстве уходит и здесь');
        } finally {
            restore();
        }
    });

    /*
     * Таблица, появившаяся позже устройства (§68, Р-160).
     *
     * Граница приёма одна на все таблицы и двигается по самому свежему, что
     * устройство видело. Появляется новая таблица — а граница на уже
     * работавшем устройстве стоит дальше, чем отметки у её записей, и обычный
     * отбор «новее границы» не находит в ней ничего. Не «пока не появятся
     * новые», а навсегда для всего, что легло в облако до обновления.
     */
    it('таблица, о которой устройство не знало, читается целиком', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const t = Date.now();
            const давняя = dbService.newId();

            // Запись легла в облако до обновления: отметка сервера у неё ранняя
            cloud.put('intake', {
                id: давняя, at: t - 86400000, kcal: 1900, note: 'вчера',
                updatedAt: t, syncedAt: 5
            });

            /*
             * Устройство, которое обменивалось до появления съеденного:
             * граница ушла далеко вперёд, а про таблицу оно ещё не слышало.
             */
            config.set('syncCursor', 900_000);
            config.set('syncStamped', true);
            config.set('syncPulled', ['exercises', 'templates', 'workouts', 'bodyWeight']);

            await sync.run({ silent: true });

            const дома = await dbService.listIntake();

            equal(дома.length, 1, 'давняя запись обязана доехать, хотя её отметка старше границы');
            equal(дома[0].kcal, 1900);

            // Второй раз таблицу целиком не перечитываем: она уже читана
            const было = cloud.state.reads;
            await sync.run({ silent: true });

            assert(cloud.state.reads - было < 4,
                `полный проход делается один раз, а не каждый обмен: прочитано ${cloud.state.reads - было}`);
        } finally {
            restore();
        }
    });

    it('чужие изменения приезжают, включая удаление', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { biceps } = await threeExercises();

            /*
             * Метки времени идут от «сейчас», а не от условных единиц.
             * Обмен забирает только записи новее последнего обмена, а он
             * ставится по текущим часам, — с метками вроде 2000 (это 1970
             * год) чужая запись навсегда осталась бы «старой».
             */
            const t = Date.now();

            const remoteId = dbService.newId();
            cloud.put('workouts', {
                id: remoteId, type: 'Силовая', status: 'done', note: 'с телефона',
                startedAt: t - 3600000, finishedAt: t, plan: [], updatedAt: t + 1000,
                sets: [{ id: dbService.newId(), workoutId: remoteId, exerciseId: biceps.id,
                    order: 1, setNumber: 1, performedAt: t - 3000000, reps: 15, weight: 16,
                    updatedAt: t + 1000 }]
            });

            await sync.run({ silent: true });

            const local = await dbService.getWorkout(remoteId);
            assert(local, 'тренировка с другого устройства должна появиться');
            equal(local.note, 'с телефона');
            equal((await dbService.listSets(remoteId)).length, 1, 'вместе с подходами');
            equal((await dbService.listWorkoutSummaries())[0].sets, 1, 'и со сводкой');

            // На том устройстве её удалили — мягко, с отметкой
            cloud.put('workouts', {
                ...cloud.get('workouts', remoteId),
                deletedAt: t + 2000, updatedAt: t + 2000
            });

            await sync.run({ silent: true });

            equal(await dbService.getWorkout(remoteId), null,
                'удаление обязано доехать, иначе оно бессмысленно');
            equal((await dbService.listWorkoutSummaries()).length, 0);
        } finally {
            restore();
        }
    });

    it('своё удаление уезжает в облако', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { biceps } = await threeExercises();
            const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
            await записать(w, biceps, 1, 1, { reps: 10, weight: 20 });
            await dbService.finishWorkout(w.id);

            await sync.run({ silent: true });
            await dbService.deleteWorkout(w.id);
            await sync.run({ silent: true });

            assert(cloud.get('workouts', w.id).deletedAt,
                'иначе на втором устройстве тренировка осталась бы жива');
        } finally {
            restore();
        }
    });
});

describe('Сквозной путь: без сети', () => {

    it('накопленное уезжает после восстановления связи', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { biceps } = await threeExercises();

            // Сети нет
            cloud.state.fail = true;

            const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
            await записать(w, biceps, 1, 1, { reps: 10, weight: 20 });
            await dbService.finishWorkout(w.id);

            const failed = await sync.run({ silent: true });

            assert(failed.error, 'обмен без сети обязан честно сообщить об ошибке');
            equal(sync.getLastSync(), 0,
                'метка не сдвигается: иначе неотправленное пропало бы навсегда');
            equal(cloud.all('workouts').length, 0);

            // Тренировка при этом записана: запись в базу от сети не зависит
            equal((await dbService.listWorkoutSummaries()).length, 1);

            // Связь появилась
            cloud.state.fail = false;
            const ok = await sync.run({ silent: true });

            assert(ok.sent > 0);
            equal(cloud.all('workouts').map((x) => x.id), [w.id]);
        } finally {
            restore();
        }
    });
});

describe('Сквозной путь: два устройства с одинаковым справочником', () => {

    /*
     * Базовый справочник кладётся при создании базы, а идентификаторы у
     * записей случайные (§35). Значит на каждом устройстве получается свой
     * набор из тех же тридцати одного упражнения, но с другими
     * идентификаторами, — и обмен, который сводит записи по идентификатору,
     * складывает оба набора вместо того, чтобы их узнать.
     *
     * Пользователь видит справочник, где каждое упражнение дважды, а
     * история разрезана: часть подходов на одном «Жиме лёжа», часть на
     * другом.
     */
    it('одинаковые названия с разных устройств не удваиваются', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const свой = await dbService.createExercise({
                name: 'Жим лёжа', kind: 'weight', group: 'Грудь'
            });

            // Второе устройство завело то же упражнение самостоятельно
            cloud.put('exercises', {
                id: 'второе-устройство',
                name: 'Жим лёжа',
                nameKey: migrations.normalizeName('Жим лёжа'),
                kind: 'weight',
                group: 'Грудь',
                archived: false,
                createdAt: Date.now(),
                updatedAt: Date.now()
            });

            await sync.run({ silent: true });

            const все = await dbService.listExercises({ includeArchived: true });
            const жимы = все.filter((e) => e.name === 'Жим лёжа');

            equal(жимы.length, 1, 'справочник не должен раздваиваться после обмена');

            // Который именно выживет, неважно — важно, что оба устройства
            // решат это одинаково, а одинаково они могут решить только по
            // самому идентификатору
            const ожидаемый = [свой.id, 'второе-устройство'].sort()[0];
            equal(жимы[0].id, ожидаемый, 'выживает меньший идентификатор');

            // Проигравший обязан уехать надгробием: без него второе
            // устройство прислало бы его обратно, и двойник бы вернулся
            const проигравший = [свой.id, 'второе-устройство'].sort()[1];
            assert(cloud.get('exercises', проигравший)?.deletedAt, 'удаление должно уехать в облако');
        } finally {
            restore();
        }
    });
});

describe('Сквозной путь: упражнение, заведённое на другом устройстве', () => {

    it('доезжает целиком, со своим видом, группой и описанием', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const свой = await dbService.createExercise({
                name: 'Тяга верхнего блока', kind: 'weight', group: 'Спина'
            });
            await dbService.updateExercise(свой.id, { howTo: 'Тянуть к груди, лопатки вниз.' });

            await sync.run({ silent: true });

            // Второе устройство: своя пустая база и свои отметки обмена
            await dbService.wipe();
            sync.reset();
            await sync.run({ silent: true });

            const приехало = await dbService.findExerciseByName('Тяга верхнего блока');

            assert(приехало, 'упражнение должно приехать');
            equal(приехало.id, свой.id);
            equal(приехало.kind, 'weight');
            equal(приехало.group, 'Спина');
            equal(приехало.howTo, 'Тянуть к груди, лопатки вниз.', 'описание — часть упражнения, а не настройка устройства');
        } finally {
            restore();
        }
    });

    /*
     * Второе устройство завело своё упражнение с тем же названием — как это
     * и происходит с базовым справочником. После обмена должно остаться одно
     * упражнение, а подходы обоих — на нём.
     */
    it('сходится с одноимённым местным, не теряя ни одного подхода', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const местное = await dbService.createExercise({ name: 'Приседания', kind: 'weight' });

            const w = await dbService.createWorkout({ type: 'Ноги', plan: [] });
            await записать(w, местное, 1, 1, { reps: 10, weight: 80 });
            await dbService.finishWorkout(w.id);

            // Чужое устройство: то же название, другой идентификатор, своя тренировка
            const чужое = {
                id: 'чужое-приседания', name: 'Приседания',
                nameKey: migrations.normalizeName('Приседания'),
                kind: 'weight', group: '', archived: false,
                createdAt: Date.now(), updatedAt: Date.now()
            };
            cloud.put('exercises', чужое);
            cloud.put('workouts', {
                id: 'чужая-тренировка', type: 'Ноги', name: '', templateId: null,
                status: 'done', note: '', startedAt: Date.now() - 3600000,
                finishedAt: Date.now() - 1800000, plan: [], updatedAt: Date.now(),
                sets: [{
                    id: 'чужой-подход', workoutId: 'чужая-тренировка', exerciseId: чужое.id,
                    order: 1, setNumber: 1, reps: 12, weight: 70,
                    performedAt: Date.now() - 3000000, updatedAt: Date.now()
                }]
            });

            const итог = await sync.run({ silent: true });

            const все = await dbService.listExercises({ includeArchived: true });
            const приседания = все.filter((e) => e.name === 'Приседания');

            equal(приседания.length, 1, 'одно упражнение, а не два');
            equal(итог.merged, 1, 'обмен обязан сказать, что сводил двойников');

            const подходы = await dbService.listSetsByExercise(приседания[0].id);
            equal(подходы.length, 2, 'подходы обоих устройств должны сойтись на одном упражнении');

            // История обеих тренировок цела
            equal((await dbService.listWorkoutSummaries()).length, 2);
        } finally {
            restore();
        }
    });
});

describe('Сквозной путь: запись, выложенная позже, чем сделана', () => {

    /*
     * Метка обмена бралась по своим часам — моменту начала синхронизации.
     * Но updatedAt у записи — это когда её изменили, а не когда выложили.
     * Второе устройство могло завести упражнение утром, а выйти на связь
     * вечером: к этому времени наша метка давно перешагнула утро, и запрос
     * «изменённое позже метки» такую запись не вернёт уже никогда.
     *
     * Ровно этот случай и наблюдался: упражнение с компьютера не появлялось
     * на телефоне, «Синхронизировать» на обоих устройствах не помогало, а
     * «Полный обмен заново» — помогал, потому что обнулял метку.
     */
    it('доезжает, хотя изменена раньше нашего прошлого обмена', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            // Первый обмен: пустое облако, метка уходит вперёд
            await sync.run({ silent: true });

            // Второе устройство завело упражнение час назад, а выложило сейчас
            cloud.put('exercises', {
                id: 'заведено-раньше',
                name: 'Тяга штанги',
                nameKey: migrations.normalizeName('Тяга штанги'),
                kind: 'weight', group: 'Спина', archived: false,
                createdAt: Date.now() - 3600000,
                updatedAt: Date.now() - 3600000
            });

            await sync.run({ silent: true });

            assert(await dbService.findExerciseByName('Тяга штанги'),
                'иначе упражнение не появится никогда — до полного обмена заново');
        } finally {
            restore();
        }
    });
});

/*
 * Границы обмена (ПРО-02, ПРО-03, Р-250).
 *
 * Подставное облако не знало операторов запроса и лимита пакета, поэтому
 * направление границы приёма и разбиение на пакеты по 400 по существу не
 * проверялись: ручная мутационная проверка (из тринадцати поломок проверки
 * не заметили шесть) оставила в живых «каждая четырёхсотая запись теряется»
 * и «граница приёма смотрит назад». Здесь обе ловятся.
 */
describe('Сквозной путь: границы обмена', () => {

    it('подставное облако знает операторы и лимит пакета', async () => {
        const cloud = fakeCloud();
        const { collection, query, where, getDocs, Timestamp, writeBatch, doc } = cloud.ctx.fs;

        cloud.write('exercises', { id: 'а' });
        cloud.write('exercises', { id: 'б' });

        const ref = collection({}, 'users', 'u', 'exercises');
        const границаА = cloud.get('exercises', 'а').syncedAt;
        const границаБ = cloud.get('exercises', 'б').syncedAt;

        const ids = async (op, ms) => (await getDocs(query(ref, where('syncedAt', op, Timestamp.fromMillis(ms)))))
            .docs.map((d) => d.data().id);

        equal(await ids('>', границаА), ['б']);
        equal(await ids('>=', границаА), ['а', 'б']);
        equal(await ids('<', границаБ), ['а']);
        equal(await ids('<=', границаА), ['а']);
        equal(await ids('==', границаБ), ['б']);

        let отказ = null;
        try { await ids('!=', границаА); } catch (e) { отказ = e; }
        assert(отказ, 'незнакомый оператор не должен молча считаться «подходит»');

        const пакет = (n) => {
            const batch = writeBatch(cloud.ctx.db);
            for (let i = 0; i < n; i++) batch.set(doc(ref, `е${i}`), { id: `е${i}` });
            return batch.commit();
        };

        await пакет(500);
        equal(cloud.state.batches, [500]);

        let перебор = null;
        try { await пакет(501); } catch (e) { перебор = e; }
        assert(перебор, 'пакет больше пятисот операций обязан отклоняться целиком');
        equal(cloud.state.batches, [500], 'отклонённый пакет в счёт не идёт');
    });

    it('801 запись уходит пакетами 400+400+1, и ни одна не теряется', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            for (let i = 1; i <= 801; i++) {
                await dbService.createExercise({ name: `Упражнение ${i}`, kind: 'reps', group: 'Пресс' });
            }

            await sync.run({ silent: true });

            const ушло = cloud.all('exercises');

            equal(ушло.length, 801, 'каждая запись обязана уйти');
            equal(new Set(ушло.map((e) => e.id)).size, 801, 'и каждая своя, без дублей');
            equal(cloud.state.batches, [400, 400, 1], 'пакетами по 400, остаток отдельно');
        } finally {
            restore();
        }
    });

    it('граница приёма: второй обмен читает только то, что новее прошлого', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const t = Date.now();

            const чужое = (id, name) => ({
                id, name, nameKey: migrations.normalizeName(name),
                kind: 'weight', group: 'Спина', archived: false, createdAt: t, updatedAt: t
            });

            cloud.write('exercises', чужое('чужое-1', 'Тяга одной рукой'));
            await sync.run({ silent: true });

            assert(await dbService.findExerciseByName('Тяга одной рукой'), 'первый обмен забирает всё');

            // Первый обмен ещё и отмечает полученное в облаке, и эта отметка
            // возвращается эхом на втором. Второй обмен пропускается вхолостую:
            // считать надо с покоя, а не с эха
            await sync.run({ silent: true });
            const после = cloud.state.readsBy.exercises;

            cloud.write('exercises', чужое('чужое-2', 'Шраги'));
            await sync.run({ silent: true });

            assert(await dbService.findExerciseByName('Шраги'),
                'новое после границы обязано приехать: иначе граница смотрит не туда');
            equal(cloud.state.readsBy.exercises - после, 1,
                'и читается только оно: уже полученное второй раз не запрашивается');
        } finally {
            restore();
        }
    });
});

/*
 * Табата: от пустых подходов до подсказки темпа (§50.3, Р-178).
 *
 * Дорога здесь длиннее всего, что есть в приложении, и каждый её отрезок
 * лежит в своём модуле: интервальный экран пишет подходы без повторений,
 * итоги дают их проставить, а следующая табата читает их обратно. По частям
 * всё исправно и по частям же бесполезно — подсказка появляется только если
 * дорога цела целиком.
 */
describe('Сквозной путь: табата подсказывает темп', () => {

    /** Как пишет подходы интервальный экран: время есть, повторений нет. */
    const кругами = async (workout, exercise, сколько) => {
        for (let i = 1; i <= сколько; i++) {
            await записать(workout, exercise, i, i, { duration: 20 });
        }
    };

    it('от пустых кругов до числа на экране следующей табаты', async () => {
        await clean();

        const приседания = await dbService.createExercise({
            name: 'Приседания', kind: 'reps', group: 'Ноги'
        });

        // ---------- первая табата ----------
        const первая = await dbService.createWorkout({
            type: 'Табата',
            plan: [{ exerciseId: приседания.id, plannedSets: 3, skipped: false }]
        });

        await кругами(первая, приседания, 3);
        await dbService.finishWorkout(первая.id);

        const следующая = await dbService.createWorkout({
            type: 'Табата',
            plan: [{ exerciseId: приседания.id, plannedSets: 3, skipped: false }]
        });

        /*
         * Пока числа не проставлены, подсказки нет — и это не сбой, а
         * обычное дело: экран табаты повторений не пишет вовсе.
         */
        equal(
            pace.read(await dbService.listSetsByExercise(приседания.id), { exclude: следующая.id }),
            null,
            'пустая подсказка хуже отсутствующей'
        );

        // ---------- итоги: числа проставлены по кругам ----------
        const прошлые = (await dbService.listSets(первая.id))
            .sort((a, b) => a.setNumber - b.setNumber);

        equal(прошлые.length, 3);

        const числа = [15, 16, 17];

        for (let i = 0; i < прошлые.length; i++) {
            await dbService.updateSet(прошлые[i].id, { reps: числа[i] });
        }

        // ---------- следующая табата читает их обратно ----------
        const темп = pace.read(
            await dbService.listSetsByExercise(приседания.id),
            { exclude: следующая.id }
        );

        equal(темп.numbers, числа, 'круги пришли в том порядке, в каком были сделаны');
        equal(темп.trend, 'rise', 'до предела не дошли ни разу');
        equal(темп.last, 17);

        assert(pace.line(темп).includes('17'), pace.line(темп));

        /*
         * И главное: свои же пустые круги подсказку не сбивают.
         *
         * Их пишут по ходу программы, и они те же самые — время без
         * повторений. Отличить их от прошлых нечем, кроме тренировки, и
         * промах здесь стоил бы подсказки ровно в тот момент, когда она
         * нужна.
         */
        await кругами(следующая, приседания, 2);

        const посреди = pace.read(
            await dbService.listSetsByExercise(приседания.id),
            { exclude: следующая.id }
        );

        equal(посреди.numbers, числа, 'подсказка смотрит на прошлый раз, а не на текущий круг');
    });

    /*
     * Силовая тренировка между двумя табатами подсказку не подменяет.
     *
     * Приседания живут и в программе, и в табате, и числа у них там разные
     * по существу: в подходе их делают до отказа с паузой в три минуты, а в
     * табате — сколько успел за двадцать секунд. Подставить одно вместо
     * другого значит дать недостижимую цель и сослаться на прошлый раз,
     * которого не было.
     *
     * Отбор идёт по тренировке, а не по подходу: по самому подходу отличить
     * их нечем — и там и там повторения.
     */
    it('силовая тренировка того же упражнения в счёт не идёт', async () => {
        await clean();

        const приседания = await dbService.createExercise({
            name: 'Приседания', kind: 'reps', group: 'Ноги'
        });

        const план = [{ exerciseId: приседания.id, plannedSets: 3, skipped: false }];

        // Табата: три круга по двадцать секунд
        const табата = await dbService.createWorkout({ type: 'Табата', plan: план });

        for (const [i, reps] of [15, 16, 17].entries()) {
            await записать(табата, приседания, i + 1, i + 1, { duration: 20, reps });
        }

        await dbService.updateWorkout(табата.id, {
            interval: { work: 20, rest: 10, rounds: 3, roundRest: 60, lead: 10 }
        });
        await dbService.finishWorkout(табата.id);

        // Силовая — позже и с совсем другими числами
        const силовая = await dbService.createWorkout({ type: 'Силовая', plan: план });

        for (const [i, reps] of [40, 38, 35].entries()) {
            await записать(силовая, приседания, i + 1, i + 1, { reps });
        }

        await dbService.finishWorkout(силовая.id);

        const сегодня = await dbService.createWorkout({ type: 'Табата', plan: план });
        await dbService.updateWorkout(сегодня.id, { interval: { work: 20, rest: 10, rounds: 3, roundRest: 60, lead: 10 } });

        const все = await dbService.listSetsByExercise(приседания.id);

        // Отбор — тот самый, которым пользуется экран (Р-209), а не его пересказ
        const темп = pace.read(
            pace.comparable(все, await тренировкиПодходов(все), await dbService.getWorkout(сегодня.id)),
            { exclude: сегодня.id }
        );

        equal(темп.numbers, [15, 16, 17], 'цель берётся у прошлой табаты, а не у ближайшей тренировки');

        equal(
            pace.read(все, { exclude: сегодня.id }).numbers,
            [40, 38, 35],
            'а без отбора взялась бы силовая — ради этого отбор и нужен'
        );
    });

    /*
     * Сорок секунд работы — не двадцать (Р-209).
     *
     * Готовых наборов три, и подсказка брала прошлую интервальную тренировку,
     * какой бы она ни была: число с сорокасекундных отрезков становилось целью
     * для двадцатисекундных.
     */
    it('табата с другой длиной работы в счёт не идёт', async () => {
        await clean();

        const приседания = await dbService.createExercise({
            name: 'Приседания', kind: 'reps', group: 'Ноги'
        });

        const план = [{ exerciseId: приседания.id, plannedSets: 3, skipped: false }];

        /** Прошедшая табата с этими числами и этой длиной работы. */
        const табата = async (work, числа) => {
            const w = await dbService.createWorkout({ type: 'Табата', plan: план });

            for (const [i, reps] of числа.entries()) {
                await записать(w, приседания, i + 1, i + 1, { duration: work, reps });
            }

            await dbService.updateWorkout(w.id, { interval: { work, rest: work / 2, rounds: 3, roundRest: 60, lead: 10 } });
            await dbService.finishWorkout(w.id);
        };

        await табата(20, [15, 16, 17]);
        await табата(40, [30, 28, 27]);

        const сегодня = await dbService.createWorkout({ type: 'Табата', plan: план });
        await dbService.updateWorkout(сегодня.id, { interval: { work: 20, rest: 10, rounds: 3, roundRest: 60, lead: 10 } });

        const все = await dbService.listSetsByExercise(приседания.id);
        const тренировки = await тренировкиПодходов(все);

        const темп = pace.read(pace.comparable(все, тренировки, await dbService.getWorkout(сегодня.id)), { exclude: сегодня.id });

        equal(темп.numbers, [15, 16, 17], 'двадцать секунд сравниваются с двадцатью, хоть сорок и были позже');

        // А сорокасекундная — со своей
        await dbService.updateWorkout(сегодня.id, { interval: { work: 40, rest: 20, rounds: 3, roundRest: 60, lead: 10 } });

        const сорок = pace.read(pace.comparable(все, тренировки, await dbService.getWorkout(сегодня.id)), { exclude: сегодня.id });

        equal(сорок.numbers, [30, 28, 27]);
    });
});

/** Тренировки, к которым относятся подходы: id → запись. */
async function тренировкиПодходов(подходы) {
    const итог = new Map();

    for (const s of подходы) {
        if (s.workoutId && !итог.has(s.workoutId)) итог.set(s.workoutId, await dbService.getWorkout(s.workoutId));
    }

    return итог;
}
