/**
 * Сервис хранилища (§33–§37 ТЗ).
 *
 * Работает на отдельной базе: имя подменяется в tests/index.html до первого
 * импорта db.js. Настоящий справочник и история при запуске проверок не
 * затрагиваются.
 */

import { describe, it, equal, assert, throws } from '../runner.js';
import { db, dbService } from '../../js/services/db.js';
import { migrations } from '../../js/services/migrations.js';
import { HOW_TO, howTo } from '../../js/services/howto.js';
import { localizeExercise } from '../../js/i18n/exercises.js';

/** Чистая база перед каждой проверкой: порядок наборов не должен влиять. */
async function reset() {
    await dbService.open();
    await dbService.wipe();
}

/** Базовый справочник кладётся событием populate, при wipe он пропадает. */
async function withBaseExercises() {
    const now = Date.now();

    await db.exercises.bulkAdd(migrations.BASE_EXERCISES.map((e) => ({
        id: dbService.newId(),
        name: e.name,
        nameKey: migrations.normalizeName(e.name),
        kind: e.kind,
        group: e.group,
        archived: false,
        createdAt: now,
        updatedAt: now
    })));
}

describe('Идентификаторы', () => {

    it('уникальны и имеют вид UUID', () => {
        const ids = new Set(Array.from({ length: 500 }, () => dbService.newId()));

        equal(ids.size, 500);
        assert(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test([...ids][0]),
            'идентификатор должен быть UUID');
    });
});

describe('Справочник упражнений', () => {

    it('упражнение находится по названию в любом написании', async () => {
        await reset();
        await dbService.createExercise({ name: 'Жим лёжа', kind: 'weight' });

        assert(await dbService.findExerciseByName('жим лежа'), 'должно находиться без «ё» и в нижнем регистре');
        assert(await dbService.findExerciseByName('  ЖИМ  ЛЁЖА '), 'лишние пробелы не должны мешать');
    });

    it('ensureExercise не плодит одинаковые записи', async () => {
        await reset();

        const first = await dbService.ensureExercise({ name: 'Приседания' });
        const second = await dbService.ensureExercise({ name: 'приседания' });

        equal(first.id, second.id);
        equal((await dbService.listExercises()).length, 1);
    });

    it('переименование обновляет ключ поиска', async () => {
        await reset();
        const created = await dbService.createExercise({ name: 'Жим' });

        await dbService.updateExercise(created.id, { name: 'Жим стоя' });

        assert(await dbService.findExerciseByName('жим стоя'), 'должно находиться по новому названию');
        equal(await dbService.findExerciseByName('Жим'), null, 'по старому названию находиться не должно');
    });

    it('название без содержимого не принимается', async () => {
        await reset();
        await throws(() => dbService.createExercise({ name: '   ' }));
    });

    it('архивное упражнение остаётся в базе, но исчезает из списка', async () => {
        await reset();
        const created = await dbService.createExercise({ name: 'Планка', kind: 'time' });

        await dbService.setExerciseArchived(created.id, true);

        equal((await dbService.listExercises()).length, 0);
        equal((await dbService.listExercises({ includeArchived: true })).length, 1);
        assert(await dbService.getExercise(created.id), 'запись обязана остаться — на неё ссылается история');
    });

    it('упражнение из истории удалить нельзя', async () => {
        await reset();
        const created = await dbService.createExercise({ name: 'Тяга' });
        const workout = await dbService.createWorkout({ type: 'Силовая' });

        await dbService.addSet({
            workoutId: workout.id, exerciseId: created.id,
            order: 1, setNumber: 1, reps: 10, weight: 50
        });

        await throws(() => dbService.deleteExercise(created.id),
            'удаление использованного упражнения разорвало бы историю');
    });

    it('неиспользованное упражнение удаляется', async () => {
        await reset();
        const created = await dbService.createExercise({ name: 'Лишнее' });

        await dbService.deleteExercise(created.id);
        equal(await dbService.getExercise(created.id), null);
    });

    it('базовый справочник не содержит повторов', async () => {
        await reset();
        await withBaseExercises();

        const all = await dbService.listExercises();
        const keys = new Set(all.map((e) => e.nameKey));

        equal(keys.size, all.length, 'каждое базовое упражнение должно быть уникальным');
    });
});

describe('Уборка давно удалённых записей', () => {

    const DAY = 86400000;

    /** Тренировка с подходом, удалённая указанное количество дней назад. */
    async function buried(daysAgo) {
        const ex = await dbService.createExercise({ name: `Упражнение ${daysAgo}` });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 10 });
        await dbService.finishWorkout(w.id);
        await dbService.deleteWorkout(w.id);

        // Отодвигаем отметку удаления в прошлое
        const at = Date.now() - daysAgo * DAY;
        await db.workouts.update(w.id, { deletedAt: at });

        for (const key of await db.sets.where('workoutId').equals(w.id).primaryKeys()) {
            await db.sets.update(key, { deletedAt: at });
        }

        return w;
    }

    it('надгробие старше срока убирается совсем', async () => {
        await reset();
        const w = await buried(100);

        await dbService.purgeDeleted({ before: Date.now() - 90 * DAY });

        equal(await db.workouts.get(w.id), undefined, 'записи больше нет физически');
        equal((await db.sets.where('workoutId').equals(w.id).count()), 0, 'подходы тоже убраны');
    });

    it('свежее удаление не трогается', async () => {
        await reset();
        const w = await buried(10);

        await dbService.purgeDeleted({ before: Date.now() - 90 * DAY });

        assert(await db.workouts.get(w.id), 'иначе удаление не доедет до второго устройства');
    });

    it('живые записи не задеваются', async () => {
        await reset();
        const ex = await dbService.createExercise({ name: 'Живое' });

        await dbService.purgeDeleted({ before: Date.now() });

        assert(await dbService.getExercise(ex.id));
    });

    it('нулевая граница ничего не убирает', async () => {
        await reset();
        const w = await buried(1000);

        // Так выглядит «синхронизация включена, но обмена ещё не было»
        equal(await dbService.purgeDeleted({ before: 0 }), {});
        assert(await db.workouts.get(w.id), 'до первого обмена надгробия трогать нельзя');
    });

    it('сообщает, что и сколько убрано', async () => {
        await reset();
        await buried(100);
        await buried(200);

        const removed = await dbService.purgeDeleted({ before: Date.now() - 90 * DAY });

        equal(removed.workouts, 2);
        equal(removed.sets, 2);
    });

    /*
     * Свёртка давних дней (§68, Р-165).
     *
     * Год даёт около полутора тысяч записей о еде, а смысл у старого дня
     * остаётся ровно один — сколько всего съедено.
     */
    it('давний день сворачивается в одно число', async () => {
        await reset();

        const год = Date.now() - 400 * DAY;
        const день = new Date(new Date(год).setHours(12, 0, 0, 0)).getTime();

        await dbService.addIntake({ at: день, kcal: 820, note: 'завтрак' });
        await dbService.addIntake({ at: день + 4 * 3600000, kcal: 640, note: 'обед' });
        await dbService.addIntake({ at: день + 8 * 3600000, kcal: 500, note: 'ужин' });

        const итог = await dbService.foldIntake({ before: Date.now() - 365 * DAY });

        equal(итог.days, 1);
        equal(итог.removed, 2);

        const живые = (await dbService.listIntake()).filter((r) => r.at < Date.now() - 365 * DAY);

        equal(живые.length, 1, 'от дня осталась одна запись');
        equal(живые[0].kcal, 1960, 'и она равна сумме дня');
        equal(живые[0].note, 'завтрак; обед; ужин',
            'заметки склеиваются: через год к дневному итогу один вопрос — «почему столько»');
    });

    /*
     * В сегодняшний день дописывают весь день, и два устройства переписали бы
     * друг другу сумму. Год назад дописывать нечего — на этом свёртка и стоит.
     */
    it('свежие дни не трогаются', async () => {
        await reset();

        await dbService.addIntake({ kcal: 820 });
        await dbService.addIntake({ kcal: 640 });

        const итог = await dbService.foldIntake({ before: Date.now() - 365 * DAY });

        equal(итог.days, 0);
        equal((await dbService.listIntake()).length, 2, 'сегодняшний день неприкосновенен');
    });

    /*
     * Свёртка на двух устройствах порознь обязана давать один и тот же
     * результат: остаётся самая ранняя запись дня, с её же номером.
     */
    it('свёртка повторима и на второй раз ничего не меняет', async () => {
        await reset();

        const день = new Date(new Date(Date.now() - 400 * DAY).setHours(9, 0, 0, 0)).getTime();

        const первая = await dbService.addIntake({ at: день, kcal: 300 });
        await dbService.addIntake({ at: день + 3600000, kcal: 700 });

        await dbService.foldIntake({ before: Date.now() - 365 * DAY });
        const второй = await dbService.foldIntake({ before: Date.now() - 365 * DAY });

        equal(второй.days, 0, 'второй проход сворачивать уже нечего');

        const живые = await dbService.listIntake();

        equal(живые.length, 1);
        equal(живые[0].id, первая.id, 'остаётся самая ранняя запись — её номер знают оба устройства');
        equal(живые[0].kcal, 1000);
    });

    it('до первого обмена не сворачиваем ничего', async () => {
        await reset();

        const день = new Date(new Date(Date.now() - 400 * DAY).setHours(9, 0, 0, 0)).getTime();

        await dbService.addIntake({ at: день, kcal: 300 });
        await dbService.addIntake({ at: день + 3600000, kcal: 700 });

        equal(await dbService.foldIntake({ before: 0 }), { days: 0, removed: 0 },
            'надгробия свёртки обязаны доехать, а до обмена ехать некуда');

        equal((await dbService.listIntake()).length, 2);
    });

    /*
     * Записей о еде больше, чем всех остальных вместе: три-пять в день против
     * трёх тренировок в неделю. Забытые надгробия копились бы быстрее всего
     * именно здесь (§68).
     */
    it('съеденное тоже убирается', async () => {
        await reset();

        const запись = await dbService.addIntake({ kcal: 820, note: 'завтрак' });

        await db.intake.update(запись.id, {
            deletedAt: Date.now() - 200 * DAY,
            updatedAt: Date.now() - 200 * DAY
        });

        const removed = await dbService.purgeDeleted({ before: Date.now() - 90 * DAY });

        equal(removed.intake, 1);
        equal(await db.intake.get(запись.id), undefined, 'надгробие своё отслужило');
    });
});

describe('Слияние упражнений', () => {

    /** Два упражнения-дубля, у каждого своя история. */
    async function pair() {
        await reset();

        const right = await dbService.createExercise({ name: 'Отжимания', kind: 'reps' });
        const typo = await dbService.createExercise({ name: 'Отжымания', kind: 'reps' });

        const w1 = await dbService.createWorkout({ type: 'Дома', plan: [
            { exerciseId: right.id, plannedSets: 2, targetReps: 20, weight: 0, skipped: false }
        ]});
        await dbService.addSet({ workoutId: w1.id, exerciseId: right.id, order: 1, setNumber: 1, reps: 20 });
        await dbService.addSet({ workoutId: w1.id, exerciseId: right.id, order: 2, setNumber: 2, reps: 18 });
        await dbService.finishWorkout(w1.id);

        const w2 = await dbService.createWorkout({ type: 'Дома', plan: [
            { exerciseId: typo.id, plannedSets: 1, targetReps: 25, weight: 0, skipped: false }
        ]});
        await dbService.addSet({ workoutId: w2.id, exerciseId: typo.id, order: 1, setNumber: 1, reps: 25 });
        await dbService.finishWorkout(w2.id);

        return { right, typo, w1, w2 };
    }

    it('подходы переходят к целевому упражнению', async () => {
        const { right, typo } = await pair();

        const result = await dbService.mergeExercises(typo.id, right.id);

        equal(result.sets, 1);
        equal((await dbService.listSetsByExercise(right.id)).length, 3, 'история собралась воедино');
        equal((await dbService.listSetsByExercise(typo.id)).length, 0);
    });

    it('исходное упражнение исчезает из справочника', async () => {
        const { right, typo } = await pair();

        await dbService.mergeExercises(typo.id, right.id);

        equal(await dbService.getExercise(typo.id), null);
        equal((await dbService.listExercises()).map((e) => e.name), ['Отжимания']);
    });

    it('ссылки в планах тренировок переписываются', async () => {
        const { right, typo, w2 } = await pair();

        await dbService.mergeExercises(typo.id, right.id);
        const workout = await dbService.getWorkout(w2.id);

        equal(workout.plan[0].exerciseId, right.id, 'иначе план ссылался бы в пустоту');
    });

    it('ссылки в шаблонах переписываются', async () => {
        const { right, typo } = await pair();
        const tpl = await dbService.saveTemplate({ name: 'Домашняя', items: [
            { exerciseId: typo.id, plannedSets: 3, targetReps: 20, weight: 0 }
        ]});

        const result = await dbService.mergeExercises(typo.id, right.id);

        equal(result.templates, 1);
        equal((await dbService.getTemplate(tpl.id)).items[0].exerciseId, right.id);
    });

    it('в одной тренировке два упражнения сливаются в одну строку плана', async () => {
        const { right, typo } = await pair();

        // Оба попали в одну тренировку — так бывает, если опечатку заметили
        // не сразу и добавили упражнение второй раз
        const w = await dbService.createWorkout({ type: 'Дома', plan: [
            { exerciseId: right.id, plannedSets: 2, targetReps: 20, weight: 0, skipped: false },
            { exerciseId: typo.id, plannedSets: 3, targetReps: 20, weight: 0, skipped: false }
        ]});

        await dbService.mergeExercises(typo.id, right.id);
        const plan = (await dbService.getWorkout(w.id)).plan;

        equal(plan.length, 1, 'две строки об одном упражнении считали бы прогресс дважды');
        equal(plan[0].plannedSets, 5, 'подходы складываются');
    });

    it('перенесённые записи получают новую метку времени', async () => {
        const { right, typo, w2 } = await pair();
        const было = (await dbService.getWorkout(w2.id)).updatedAt;

        await new Promise((r) => setTimeout(r, 5));
        await dbService.mergeExercises(typo.id, right.id);

        assert((await dbService.getWorkout(w2.id)).updatedAt > было,
            'без этого слияние не доедет до других устройств');
    });

    it('упражнение нельзя объединить с самим собой', async () => {
        const { right } = await pair();

        await throws(() => dbService.mergeExercises(right.id, right.id));
    });

    it('несуществующее упражнение не сливается', async () => {
        const { right } = await pair();

        await throws(() => dbService.mergeExercises('нет-такого', right.id));
        await throws(() => dbService.mergeExercises(right.id, 'нет-такого'));
    });

    /*
     * Удаление мягкое: обмен сводит записи по идентификатору и о бесследно
     * исчезнувшем упражнении не узнает — второе устройство прислало бы его
     * обратно, и двойник вернулся бы после каждой синхронизации.
     */
    it('объединённое упражнение оставляет надгробие', async () => {
        const { right, typo } = await pair();

        await dbService.mergeExercises(typo.id, right.id);

        const raw = await dbService.getRaw('exercises', typo.id);

        assert(raw, 'запись должна остаться в таблице');
        assert(raw.deletedAt, 'с отметкой удаления, иначе оно не уедет');
        equal(await dbService.getExercise(typo.id), null, 'но приложению его больше не видно');
    });

    it('надгробие не мешает найти живое упражнение по названию', async () => {
        await reset();

        const первое = await dbService.createExercise({ name: 'Планка', kind: 'time' });
        await dbService.updateExercise(первое.id, { name: 'Планка на локтях' });

        const второе = await dbService.createExercise({ name: 'Планка', kind: 'time' });
        await dbService.updateExercise(первое.id, { name: 'Планка' });
        await dbService.mergeExercises(первое.id, второе.id);

        equal((await dbService.findExerciseByName('Планка'))?.id, второе.id,
            'иначе приложение решит, что упражнения нет, и заведёт третье');
    });
});

describe('Сведение двойников по названию', () => {

    /*
     * Двойники берутся не из опечаток, а из устройств: базовый справочник
     * кладётся при создании базы со случайными идентификаторами, поэтому у
     * каждого устройства свой набор тех же упражнений. Обмен складывает
     * наборы, и справочник раздваивается.
     */
    async function двойники() {
        await reset();

        const свой = await dbService.createExercise({ name: 'Жим лёжа', kind: 'weight' });

        // Так выглядит запись, пришедшая с другого устройства
        await dbService.applyRemote('exercises', [{
            ...свой, id: 'чужой', updatedAt: Date.now()
        }]);

        return свой;
    }

    it('одинаковые названия сводятся к одному', async () => {
        await двойники();

        const merged = await dbService.dedupeExercises();

        equal(merged, ['Жим лёжа']);
        equal((await dbService.listExercises({ includeArchived: true })).length, 1);
    });

    it('выживает меньший идентификатор — устройства решают это одинаково', async () => {
        const свой = await двойники();
        await dbService.dedupeExercises();

        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.id, [свой.id, 'чужой'].sort()[0]);
    });

    /*
     * Отметка архива не должна выбирать победителя: устройства сводят
     * двойников на разных данных — сведение идёт и при запуске, до обмена, —
     * и, пока отметка не доехала, видят её по-разному. Выбери они по ней,
     * слили бы записи навстречу друг другу и обменялись надгробиями:
     * упражнение исчезло бы целиком, вместе с обоими.
     */
    it('победителя выбирает только идентификатор', async () => {
        const свой = await двойники();

        const меньший = [свой.id, 'чужой'].sort()[0];
        await dbService.setExerciseArchived(меньший, true);

        await dbService.dedupeExercises();
        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.id, меньший, 'архив выбор не меняет');
    });

    it('но действующим упражнение остаётся', async () => {
        const свой = await двойники();

        const меньший = [свой.id, 'чужой'].sort()[0];
        await dbService.setExerciseArchived(меньший, true);

        await dbService.dedupeExercises();
        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.archived, false, 'иначе упражнение ушло бы в архив само собой');
    });

    it('архивным остаётся то, что убрано везде', async () => {
        const свой = await двойники();

        await dbService.setExerciseArchived(свой.id, true);
        await dbService.setExerciseArchived('чужой', true);

        await dbService.dedupeExercises();
        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.archived, true, 'решение пользователя не отменяется');
    });

    it('история двойников собирается воедино', async () => {
        const свой = await двойники();

        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.addSet({ workoutId: w.id, exerciseId: свой.id, order: 1, setNumber: 1, reps: 10, weight: 60 });
        await dbService.addSet({ workoutId: w.id, exerciseId: 'чужой', order: 2, setNumber: 1, reps: 8, weight: 60 });
        await dbService.finishWorkout(w.id);

        await dbService.dedupeExercises();
        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal((await dbService.listSetsByExercise(остался.id)).length, 2, 'подходы не должны разъехаться');
    });

    it('без двойников ничего не трогается', async () => {
        await reset();
        await dbService.createExercise({ name: 'Жим лёжа', kind: 'weight' });
        await dbService.createExercise({ name: 'Приседания', kind: 'weight' });

        equal(await dbService.dedupeExercises(), []);
        equal((await dbService.listExercises()).length, 2);
    });
});

describe('Тренировки и подходы', () => {

    it('активная тренировка находится и завершается', async () => {
        await reset();
        const workout = await dbService.createWorkout({ type: 'Силовая' });

        assert(await dbService.getActiveWorkout(), 'начатая тренировка должна быть активной');

        await dbService.finishWorkout(workout.id);

        equal(await dbService.getActiveWorkout(), null);
        equal((await dbService.getWorkout(workout.id)).status, 'done');
    });

    /*
     * Объявление о завершении (§39). На нём висит отправка в облако, и
     * висит оно здесь, а не в пяти местах, откуда тренировку завершают.
     */
    it('о завершении объявляется, и к этому мгновению тренировка уже закрыта', async () => {
        await reset();

        // Слушателя зовут, но не ждут — обмен не должен задерживать переход к
        // итогам. Поэтому чтение начинается в момент вызова, а сверяется потом
        const позвали = [];
        const отписаться = dbService.onWorkoutFinished((id) => {
            позвали.push(dbService.getWorkout(id).then((w) => ({ id, status: w.status })));
        });

        try {
            const workout = await dbService.createWorkout({ type: 'Силовая' });
            await dbService.finishWorkout(workout.id);

            equal(позвали.length, 1);

            const [первый] = await Promise.all(позвали);

            equal(первый.id, workout.id);
            equal(первый.status, 'done', 'слушатель отправляет её в облако — активная туда не поедет');
        } finally {
            отписаться();
        }

        const вторая = await dbService.createWorkout({ type: 'Кардио' });
        await dbService.finishWorkout(вторая.id);

        equal(позвали.length, 1, 'после отписки не зовут');
    });

    /*
     * Упавший слушатель не должен ронять завершение: тренировка человека
     * важнее любого, кто на неё подписался.
     */
    it('ошибка слушателя не мешает завершить тренировку', async () => {
        await reset();

        const отписаться = dbService.onWorkoutFinished(() => { throw new Error('нарочно'); });

        try {
            const workout = await dbService.createWorkout({ type: 'Силовая' });
            await dbService.finishWorkout(workout.id);

            equal((await dbService.getWorkout(workout.id)).status, 'done');
        } finally {
            отписаться();
        }
    });

    /*
     * Удаление мягкое (§21) и статус не трогает, поэтому брошенная
     * тренировка остаётся «активной» в индексе. Пока удалённые не
     * отсеивались до выбора первой, одна такая закрывала собой все
     * следующие: главный экран не показывал незавершённую, а §18 не
     * замечал, что тренировка уже идёт.
     */
    /*
     * Правка проведённой тренировки (§21.1). До неё исправить «60» вместо
     * «6» было нечем: оставалось удалить подход и потерять его место.
     */
    it('записанный подход правится, и сводка пересчитывается', async () => {
        await reset();
        const ex = await dbService.createExercise({ name: 'Жим', kind: 'weight' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 60, weight: 10 });
        await dbService.finishWorkout(w.id);

        await dbService.updateSet((await dbService.listSets(w.id))[0].id, { reps: 6, weight: 100 });

        const [подход] = await dbService.listSets(w.id);
        equal(подход.reps, 6);
        equal(подход.weight, 100);

        const [{ workout }] = await dbService.listWorkoutSummaries();
        equal(workout.summary.reps, 6, 'иначе история покажет прежние числа рядом с исправленными');
        equal(workout.summary.volume, 600);
    });

    it('пустое значение убирает величину, а не записывает ноль', async () => {
        await reset();
        const ex = await dbService.createExercise({ name: 'Планка', kind: 'time' });
        const w = await dbService.createWorkout({ type: 'Дома', plan: [] });

        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, duration: 60, weight: 5 });
        const [до] = await dbService.listSets(w.id);

        await dbService.updateSet(до.id, { weight: '' });
        const [после] = await dbService.listSets(w.id);

        equal('weight' in после, false, 'ноль килограммов и отсутствие веса — разные вещи для рекордов');
        equal(после.duration, 60, 'нетронутое остаётся как было');
    });

    it('правка доезжает до других устройств', async () => {
        await reset();
        const ex = await dbService.createExercise({ name: 'Жим', kind: 'weight' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 10, weight: 60 });

        const [до] = await dbService.listSets(w.id);
        const было = до.updatedAt;

        await new Promise((r) => setTimeout(r, 2));
        await dbService.updateSet(до.id, { weight: 65 });

        const [после] = await dbService.listSets(w.id);
        assert(после.updatedAt > было, 'без новой метки обмен правку не заметит');
    });

    it('удалённый подход не правится', async () => {
        await reset();
        const ex = await dbService.createExercise({ name: 'Жим', kind: 'weight' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 10, weight: 60 });

        const [подход] = await dbService.listSets(w.id);
        await dbService.deleteSet(подход.id);

        await throws(() => dbService.updateSet(подход.id, { reps: 8 }));
    });

    /*
     * Загрузка копии с заменой обязана стирать всё, что в копию входит.
     * Вес тела уезжает наравне с тренировками, но из очистки выпадал — и
     * старые взвешивания смешивались с восстановленными.
     */
    it('полная очистка не оставляет вес тела', async () => {
        await reset();

        await dbService.setBodyWeight({ weight: 80 });
        await dbService.wipe();

        equal((await dbService.listBodyWeight()).length, 0);
    });

    /**
     * Обхват талии живёт в той же записи, что и вес (Р-88).
     *
     * Мерят их одним утром, а схему хранилища трогать нельзя (§35). Главное
     * здесь — что взвешивание без ленты не стирает прошлый замер: человек
     * встаёт на весы чаще, чем берёт сантиметр.
     */
    it('талия пишется рядом с весом и не теряется без неё', async () => {
        await reset();

        await dbService.setBodyWeight({ weight: 93, waist: 90 });
        equal((await dbService.lastBodyWeight()).waist, 90);

        await dbService.setBodyWeight({ weight: 84.5 });
        const запись = await dbService.lastBodyWeight();

        equal(запись.weight, 84.5);
        equal(запись.waist, 90, 'взвесился без ленты — прежний замер обязан остаться');
    });

    it('удалённая тренировка не заслоняет собой новую активную', async () => {
        await reset();

        const dropped = await dbService.createWorkout({ type: 'Силовая' });
        await dbService.deleteWorkout(dropped.id);

        equal(await dbService.getActiveWorkout(), null, 'удалённая активной не считается');

        const fresh = await dbService.createWorkout({ type: 'Ноги' });

        equal((await dbService.getActiveWorkout())?.id, fresh.id);
    });

    it('подходы возвращаются в фактическом порядке выполнения', async () => {
        await reset();
        const bench = await dbService.createExercise({ name: 'Жим' });
        const abs = await dbService.createExercise({ name: 'Пресс', kind: 'reps' });
        const workout = await dbService.createWorkout({ type: 'Силовая' });

        // Чередование упражнений — тот самый свободный порядок из §14
        await dbService.addSet({ workoutId: workout.id, exerciseId: bench.id, order: 1, setNumber: 1, reps: 10, weight: 60 });
        await dbService.addSet({ workoutId: workout.id, exerciseId: abs.id,   order: 2, setNumber: 1, reps: 20 });
        await dbService.addSet({ workoutId: workout.id, exerciseId: bench.id, order: 3, setNumber: 2, reps: 8,  weight: 60 });

        const sets = await dbService.listSets(workout.id);

        equal(sets.map((s) => s.order), [1, 2, 3]);
        equal(sets.map((s) => s.exerciseId), [bench.id, abs.id, bench.id]);
    });

    it('незаполненные величины не сохраняются', async () => {
        await reset();
        const plank = await dbService.createExercise({ name: 'Планка', kind: 'time' });
        const workout = await dbService.createWorkout({});

        await dbService.addSet({
            workoutId: workout.id, exerciseId: plank.id,
            order: 1, setNumber: 1, duration: 60, weight: 0
        });

        const [set] = await dbService.listSets(workout.id);

        equal(set.duration, 60);
        equal('weight' in set, false, 'нулевой вес — это отсутствие величины, а не ноль');
        equal('reps' in set, false);
    });

    it('подходы упражнения отдаются свежими вперёд', async () => {
        await reset();
        const bench = await dbService.createExercise({ name: 'Жим' });
        const workout = await dbService.createWorkout({});

        const base = Date.parse('2026-08-01T10:00:00.000Z');
        for (let i = 0; i < 3; i++) {
            await dbService.addSet({
                workoutId: workout.id, exerciseId: bench.id,
                order: i + 1, setNumber: i + 1, reps: 10 - i, weight: 60,
                performedAt: base + i * 60000
            });
        }

        const sets = await dbService.listSetsByExercise(bench.id);

        equal(sets.map((s) => s.reps), [8, 9, 10], 'последний выполненный подход должен идти первым');
        equal((await dbService.listSetsByExercise(bench.id, { limit: 1 })).length, 1);
    });

    it('удаление тренировки мягкое и уносит её подходы', async () => {
        await reset();
        const bench = await dbService.createExercise({ name: 'Жим' });
        const workout = await dbService.createWorkout({});

        await dbService.addSet({ workoutId: workout.id, exerciseId: bench.id, order: 1, setNumber: 1, reps: 10, weight: 60 });
        await dbService.finishWorkout(workout.id);
        await dbService.deleteWorkout(workout.id);

        equal(await dbService.getWorkout(workout.id), null, 'из приложения тренировка исчезает');
        equal((await dbService.listSets(workout.id)).length, 0, 'её подходы тоже');
        equal((await dbService.listSetsByExercise(bench.id)).length, 0, 'и в рекорды они не попадают');

        // Но физически запись на месте — иначе удаление не доедет до облака
        assert(await db.workouts.get(workout.id), 'запись обязана остаться с отметкой deletedAt');
        assert((await db.workouts.get(workout.id)).deletedAt, 'должна стоять отметка удаления');
    });

    it('у каждой записи есть метка времени изменения', async () => {
        await reset();
        const exercise = await dbService.createExercise({ name: 'Жим' });
        const workout = await dbService.createWorkout({});
        const set = await dbService.addSet({ workoutId: workout.id, exerciseId: exercise.id, order: 1, setNumber: 1, reps: 5 });

        for (const record of [exercise, workout, set]) {
            assert(Number.isFinite(record.updatedAt), 'без updatedAt невозможен обмен с облаком');
        }
    });
});


/**
 * Правка и удаление замера (§26.3, Р-98).
 *
 * Ошибиться в весе на цифру — обычное дело, и без правки такую запись
 * оставалось только удалить: вписать её задним числом было нечем, замер
 * всегда шёл сегодняшним днём.
 */
describe('Правка замера', () => {

    const DAY = 86400000;

    it('вес и заметка правятся на месте', async () => {
        await reset();

        const { id } = await dbService.setBodyWeight({ weight: 39.1, waist: 90 });
        await dbService.updateBodyWeight(id, { weight: 85.1, waist: 90, note: 'утро' });

        const запись = await dbService.lastBodyWeight();

        equal(запись.weight, 85.1);
        equal(запись.note, 'утро');
        equal((await dbService.listBodyWeight()).length, 1, 'правка не плодит записей');
    });

    it('пустая талия убирает обхват', async () => {
        await reset();

        const { id } = await dbService.setBodyWeight({ weight: 93, waist: 90 });
        await dbService.updateBodyWeight(id, { weight: 93 });

        const запись = await dbService.lastBodyWeight();

        equal(запись.waist, undefined,
            'в правке пустое поле значит пусто, иначе ошибочный обхват нечем убрать');
    });

    it('замер переезжает на выбранный день', async () => {
        await reset();

        const вчера = Date.now() - DAY;
        const { id } = await dbService.setBodyWeight({ weight: 93 });

        await dbService.updateBodyWeight(id, { at: вчера, weight: 93 });

        const все = await dbService.listBodyWeight();

        equal(все.length, 1, 'запись одна, просто другим днём');
        equal(await dbService.getBodyWeightOn(Date.now()), null, 'сегодняшней больше нет');
        equal((await dbService.getBodyWeightOn(вчера)).weight, 93);
    });

    it('переезд на занятый день оставляет одну запись', async () => {
        await reset();

        const вчера = Date.now() - DAY;

        await dbService.setBodyWeight({ at: вчера, weight: 92 });
        const { id } = await dbService.setBodyWeight({ weight: 93 });

        await dbService.updateBodyWeight(id, { at: вчера, weight: 93 });

        const все = await dbService.listBodyWeight();

        equal(все.length, 1, 'на день по-прежнему одна: две точки в одном дне — шум');
        equal(все[0].weight, 93, 'побеждает то, что правили');
    });

    it('удаление мягкое и убирает из списка', async () => {
        await reset();

        const { id } = await dbService.setBodyWeight({ weight: 93 });
        await dbService.deleteBodyWeight(id);

        equal((await dbService.listBodyWeight()).length, 0);
        assert(await db.bodyWeight.get(id), 'надгробие остаётся: иначе второе устройство вернёт запись');
    });

    it('чужой идентификатор ничего не портит', async () => {
        await reset();
        await dbService.setBodyWeight({ weight: 93 });

        equal(await dbService.updateBodyWeight('нет-такого', { weight: 1 }), null);
        equal((await dbService.listBodyWeight()).length, 1);
    });
});

describe('Сводка внутри тренировки', () => {

    /*
     * Денормализация опасна ровно одним: сводка расходится с фактом.
     * Поэтому проверяется каждый путь, где подходы меняются.
     */
    async function done(sets = [[10, 60], [8, 60]]) {
        await reset();

        const ex = await dbService.createExercise({ name: 'Жим', kind: 'weight' });
        const workout = await dbService.createWorkout({ type: 'Силовая', plan: [
            { exerciseId: ex.id, plannedSets: sets.length, targetReps: 10, weight: 60, skipped: false }
        ]});

        for (let i = 0; i < sets.length; i++) {
            await dbService.addSet({ workoutId: workout.id, exerciseId: ex.id,
                order: i + 1, setNumber: i + 1, reps: sets[i][0], weight: sets[i][1] });
        }

        await dbService.finishWorkout(workout.id);
        return { ex, workout };
    }

    const entryFor = async (id) =>
        (await dbService.listWorkoutSummaries()).find((e) => e.workout.id === id);

    it('считается при завершении тренировки', async () => {
        const { workout, ex } = await done();
        const saved = await dbService.getWorkout(workout.id);

        equal(saved.summary.sets, 2);
        equal(saved.summary.reps, 18);
        equal(saved.summary.volume, 1080);
        equal(saved.summary.exerciseIds, [ex.id]);
    });

    it('список истории отдаёт её без чтения подходов', async () => {
        const { workout } = await done();
        const entry = await entryFor(workout.id);

        equal({ sets: entry.sets, reps: entry.reps, volume: entry.volume }, { sets: 2, reps: 18, volume: 1080 });
    });

    it('пересчитывается при удалении подхода', async () => {
        const { workout } = await done();
        const [first] = await dbService.listSets(workout.id);

        await dbService.deleteSet(first.id);
        const entry = await entryFor(workout.id);

        equal(entry.sets, 1, 'иначе история и итоги той же тренировки разошлись бы');
        equal(entry.reps, 8);
        equal(entry.volume, 480);
    });

    it('переживает перенос версии 1 и загрузку копии', async () => {
        await reset();

        const ex = await dbService.createExercise({ name: 'Отжимания', kind: 'reps' });
        const id = dbService.newId();

        await dbService.bulkImport({
            workouts: [{ id, type: 'Дома', status: 'done', startedAt: 1000, finishedAt: 2000,
                plan: [], updatedAt: 1000 }],
            sets: [
                { id: dbService.newId(), workoutId: id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 20, updatedAt: 1000 },
                { id: dbService.newId(), workoutId: id, exerciseId: ex.id, order: 2, setNumber: 2, reps: 18, updatedAt: 1000 }
            ]
        });

        const entry = await entryFor(id);

        equal(entry.sets, 2);
        equal(entry.reps, 38);
    });

    it('считается для тренировки, пришедшей из облака', async () => {
        await reset();

        const id = dbService.newId();
        await dbService.applyRemoteWorkout(
            { id, type: 'Силовая', status: 'done', startedAt: 1000, finishedAt: 2000, plan: [], updatedAt: 1000 },
            [{ id: dbService.newId(), workoutId: id, exerciseId: 'e1', order: 1, setNumber: 1, reps: 12, weight: 50, updatedAt: 1000 }]
        );

        const entry = await entryFor(id);

        equal(entry.sets, 1);
        equal(entry.volume, 600, 'сводка считается на месте, а не берётся из облака');
    });

    it('после объединения упражнений ссылается на целевое', async () => {
        const { workout, ex } = await done();
        const target = await dbService.createExercise({ name: 'Жим лёжа', kind: 'weight' });

        await dbService.mergeExercises(ex.id, target.id);
        const entry = await entryFor(workout.id);

        equal(entry.exerciseIds, [target.id], 'иначе история показывала бы исчезнувшее упражнение');
        equal(entry.sets, 2, 'подходы при этом никуда не делись');
    });

    it('удалённые подходы в сводку не попадают', async () => {
        const { workout } = await done([[10, 60], [8, 60], [6, 60]]);
        const sets = await dbService.listSets(workout.id);

        await dbService.deleteSet(sets[0].id);
        await dbService.deleteSet(sets[1].id);

        equal((await entryFor(workout.id)).sets, 1);
    });

    it('тренировка без подходов даёт нули, а не отсутствие сводки', async () => {
        await reset();

        const workout = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.finishWorkout(workout.id);

        const saved = await dbService.getWorkout(workout.id);
        equal(saved.summary, { sets: 0, reps: 0, volume: 0, exerciseIds: [] });
    });
});

describe('Разовый перенос версии 1', () => {

    const storage = (value) => ({ getItem: () => value });

    it('переносит историю и отмечает, что уже перенёс', async () => {
        await reset();

        const raw = JSON.stringify([{
            date: '2026-08-20T18:00:00.000Z', type: 'Силовая', durationMs: 1800000,
            exercises: [{ name: 'Жим лёжа', weight: 60, sets: [{ set: 1, reps: 10, weight: 60 }] }]
        }]);

        const summary = await migrations.runV1Import(dbService, storage(raw));

        equal(summary.workouts, 1);
        equal(summary.sets, 1);
        equal((await dbService.listWorkouts()).length, 1);

        // Второй запуск обязан ничего не делать, иначе история удвоится
        equal(await migrations.runV1Import(dbService, storage(raw)), null);
        equal((await dbService.listWorkouts()).length, 1);
    });

    it('переносимое упражнение склеивается с уже имеющимся', async () => {
        await reset();
        await withBaseExercises();

        const before = (await dbService.listExercises()).length;

        const raw = JSON.stringify([{
            date: '2026-08-20T18:00:00.000Z', type: 'Силовая', durationMs: 600000,
            exercises: [{ name: 'жим лежа', weight: 60, sets: [{ set: 1, reps: 10, weight: 60 }] }]
        }]);

        await migrations.runV1Import(dbService, storage(raw));

        equal((await dbService.listExercises()).length, before,
            '«жим лежа» должен найти базовый «Жим лёжа», а не создать второй');
    });

    it('пустое хранилище отмечается как перенесённое', async () => {
        await reset();

        equal(await migrations.runV1Import(dbService, storage(null)), null);
        assert(await dbService.getSetting('v1ImportedAt'), 'проверять localStorage при каждом запуске незачем');
    });
});

describe('Правка на всё упражнение', () => {

    /** Тренировка с тремя подходами жима и одним подходом другого упражнения. */
    async function тренировка() {
        await reset();

        const жим = await dbService.createExercise({ name: 'Жим', kind: 'weight' });
        const тяга = await dbService.createExercise({ name: 'Тяга', kind: 'weight' });

        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        for (let i = 1; i <= 3; i++) {
            await dbService.addSet({ workoutId: w.id, exerciseId: жим.id, order: i, setNumber: i, reps: 10, weight: 60 });
        }
        await dbService.addSet({ workoutId: w.id, exerciseId: тяга.id, order: 4, setNumber: 1, reps: 12, weight: 40 });

        await dbService.finishWorkout(w.id);
        return { w, жим, тяга };
    }

    it('правка расходится по остальным подходам того же упражнения', async () => {
        const { w, жим } = await тренировка();
        const [первый] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === жим.id);

        equal(await dbService.applySetToRest(первый.id, { weight: 62.5 }), 2, 'остальных два');

        const веса = (await dbService.listSets(w.id))
            .filter((s) => s.exerciseId === жим.id)
            .map((s) => s.weight);

        equal(веса, [60, 62.5, 62.5], 'сам подход правится отдельно — здесь только остальные');
    });

    it('чужое упражнение не задевается', async () => {
        const { w, жим, тяга } = await тренировка();
        const [первый] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === жим.id);

        await dbService.applySetToRest(первый.id, { weight: 62.5 });

        const [подход] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === тяга.id);
        equal(подход.weight, 40);
    });

    it('другая тренировка не задевается', async () => {
        const { w, жим } = await тренировка();

        const вторая = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.addSet({ workoutId: вторая.id, exerciseId: жим.id, order: 1, setNumber: 1, reps: 10, weight: 60 });
        await dbService.finishWorkout(вторая.id);

        const [первый] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === жим.id);
        await dbService.applySetToRest(первый.id, { weight: 62.5 });

        const [чужой] = await dbService.listSets(вторая.id);
        equal(чужой.weight, 60, 'правится текущая тренировка, а не история упражнения');
    });

    it('сводка тренировки пересчитывается', async () => {
        const { w, жим } = await тренировка();
        const [первый] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === жим.id);

        await dbService.updateSet(первый.id, { reps: 8 });
        await dbService.applySetToRest(первый.id, { reps: 8 });

        const workout = await dbService.getWorkout(w.id);
        equal(workout.summary.reps, 8 * 3 + 12);
    });

    it('единственному подходу расходиться некуда', async () => {
        const { w, тяга } = await тренировка();
        const [один] = (await dbService.listSets(w.id)).filter((s) => s.exerciseId === тяга.id);

        equal(await dbService.applySetToRest(один.id, { weight: 45 }), 0);
    });
});

describe('Доставка новых базовых упражнений', () => {

    /*
     * Базовый список кладётся при создании базы. У тех, кто пользуется
     * давно, база уже есть — новые упражнения к ним иначе не попадут никогда.
     *
     * Сделано настройкой, а не миграцией схемы: миграция подняла бы версию
     * базы, и прежняя версия приложения её уже не открыла бы — то есть
     * откат перестал бы работать.
     */
    it('добавляет то, чего ещё не было', async () => {
        await reset();
        await dbService.setSetting('baseInstalled', 0);

        const added = await dbService.installBaseExercises();

        equal(added.length, migrations.BASE_EXERCISES.length, 'пустой базе доставляется всё');
        equal((await dbService.listExercises()).length, migrations.BASE_EXERCISES.length);
    });

    it('повторно не доставляет', async () => {
        await reset();
        await dbService.setSetting('baseInstalled', 0);

        await dbService.installBaseExercises();
        equal(await dbService.installBaseExercises(), [], 'отметка о доставке уже стоит');
    });

    it('доставляется только новая часть списка', async () => {
        await reset();

        // Так выглядит база, созданная до появления интервальных упражнений
        await dbService.setSetting('baseInstalled', 31);
        const added = await dbService.installBaseExercises();

        equal(added.length, migrations.BASE_EXERCISES.length - 31);
        assert(added.includes('Альпинист'), 'интервальные должны приехать');
    });

    /*
     * Гиревые упражнения (Р-232): владелец собирается добавить гирю к резинке.
     * Доезжают тем, у кого база уже создана, — отметка о доставке стояла на
     * прежней длине списка.
     */
    it('гиревые упражнения доезжают тем, у кого база уже есть, с описанием техники', async () => {
        await reset();

        const прежних = migrations.BASE_EXERCISES.length - 18;
        await dbService.setSetting('baseInstalled', прежних);

        const все16 = await dbService.installBaseExercises();
        const added = все16.slice(0, 6);

        equal(added, [
            'Сгибание рук с гирей', 'Французский жим с гирей', 'Жим гири лёжа',
            'Румынская тяга с гирей', 'Ягодичный мостик с гирей', 'Русский твист с гирей'
        ]);

        const все = await dbService.listExercises();

        for (const имя of added) {
            const e = все.find((x) => x.name === имя);

            assert(e && e.kind === 'weight', `${имя}: гиря — это вес в килограммах`);
            assert(e.howTo && e.howTo.length > 30, `${имя}: у упражнения есть описание техники`);
        }
    });

    /*
     * Гиревые упражнения для зарядки (Р-280): владелец попросил справочник
     * пошире — орбита, вращения, выпады. Каждое приезжает с видом, группой,
     * описанием техники и переводом на оба языка.
     */
    const ГИРЕВЫЕ_Р280 = [
        ['Пуловер с гирей стоя', 'weight', 'Руки'],
        ['Орбита с гирей', 'weight', 'Пресс'],
        ['Гало с гирей', 'weight', 'Плечи'],
        ['Восьмёрка с гирей', 'weight', 'Ноги'],
        ['Выпады вперёд с гирей', 'weight', 'Ноги'],
        ['Обратные выпады с гирей', 'weight', 'Ноги'],
        ['Приседания «сумо» с гирей', 'weight', 'Ноги'],
        ['Подъём коленей с гирей', 'weight', 'Пресс'],
        ['Чемодан с гирей', 'time', 'Пресс'],
        ['Прогулка фермера с гирей', 'time', 'Всё тело'],
        ['Подъём на носки с гирей', 'weight', 'Ноги'],
        ['Приседания с гирей к стулу', 'weight', 'Ноги']
    ];

    it('новые гиревые упражнения доезжают с видом, группой и описанием техники', async () => {
        await reset();
        await dbService.setSetting('baseInstalled', migrations.BASE_EXERCISES.length - ГИРЕВЫЕ_Р280.length);

        const added = await dbService.installBaseExercises();

        equal(added, ГИРЕВЫЕ_Р280.map(([имя]) => имя));

        const все = await dbService.listExercises();

        for (const [имя, вид, группа] of ГИРЕВЫЕ_Р280) {
            const e = все.find((x) => x.name === имя);

            assert(e, `${имя}: заведено`);
            equal([e.kind, e.group], [вид, группа], `${имя}: вид и группа`);
            assert(e.howTo && e.howTo.length > 60, `${имя}: у упражнения есть описание техники`);
        }
    });

    it('у новых гиревых описание и название есть на английском и немецком', () => {
        for (const [имя, , группа] of ГИРЕВЫЕ_Р280) {
            for (const язык of ['en', 'de']) {
                const local = localizeExercise({ name: имя, group: группа }, язык, 'без перевода');

                assert(local.name !== имя, `${имя}: название на ${язык}`);
                assert(local.howTo !== 'без перевода' && local.howTo.length > 60, `${имя}: описание на ${язык}`);
            }
        }
    });

    it('пуловер за головой описан без рывка, выпады — с оговоркой про колено, у каждого тревожного упражнения есть пометка', () => {
        assert(howTo(migrations.normalizeName('Пуловер с гирей стоя')).includes('без рывка'), 'гиря идёт медленно, а не забрасывается');
        assert(howTo(migrations.normalizeName('Выпады вперёд с гирей')).includes('колен'), 'у выпадов сказано про боль в колене');
        assert(howTo(migrations.normalizeName('Обратные выпады с гирей')).includes('колен'));

        const пометки = {
            'Пуловер с гирей стоя': 'Осторожно: локоть и поясница.', 'Гало с гирей': 'Осторожно: локоть.',
            'Чемодан с гирей': 'Осторожно: локоть.', 'Прогулка фермера с гирей': 'Осторожно: локоть.',
            'Восьмёрка с гирей': 'Осторожно: поясница.', 'Выпады вперёд с гирей': 'Осторожно: колено.',
            'Обратные выпады с гирей': 'Осторожно: колено.', 'Приседания «сумо» с гирей': 'Осторожно: колено.'
        };

        for (const [имя, пометка] of Object.entries(пометки)) {
            assert(howTo(migrations.normalizeName(имя)).startsWith(пометка), `${имя}: пометка «${пометка}» стоит первой, её видно до тренировки`);
        }
    });

    it('своё упражнение с тем же названием не задваивается', async () => {
        await reset();
        await dbService.setSetting('baseInstalled', 31);
        await dbService.createExercise({ name: 'Альпинист', kind: 'reps' });

        const added = await dbService.installBaseExercises();

        assert(!added.includes('Альпинист'));
        equal((await dbService.listExercises()).filter((e) => e.name === 'Альпинист').length, 1);
    });

    /*
     * Возвращать то, что пользователь убрал сам, приложение не вправе —
     * даже если это упражнение из базового списка.
     */
    it('удалённое не воскресает', async () => {
        await reset();
        await dbService.setSetting('baseInstalled', 31);

        const свой = await dbService.createExercise({ name: 'Русский твист', kind: 'reps' });
        await dbService.deleteExercise(свой.id);
        await dbService.setSetting('baseInstalled', 31);

        /*
         * Раньше запись стиралась совсем, и базовое упражнение, убранное
         * человеком, возвращалось с первой же доставкой списка: проверка
         * закрепляла это как «вернуть нечем». Теперь удаление мягкое (Р-256),
         * след остаётся, и название проверки наконец правда.
         */
        const added = await dbService.installBaseExercises();
        equal(added.includes('Русский твист'), false, 'убранное человеком не возвращается');
    });

    it('в базовом списке нет повторов по названию', async () => {
        const keys = migrations.BASE_EXERCISES.map((e) => migrations.normalizeName(e.name));

        equal(new Set(keys).size, keys.length);
    });

    /*
     * Описание ищется по нормализованному ключу, а ключи в словаре пишутся
     * руками (Р-83). Одна буква «ё» в ключе — и описание не найдётся никогда:
     * поиск идёт по «е», совпадения нет, упражнение приезжает без техники, и
     * молча. Именно так и было у «Подъёма резинки перед собой».
     */
    it('ключи описаний нормализованы, иначе они недостижимы', () => {
        const кривые = Object.keys(HOW_TO).filter((k) => k !== migrations.normalizeName(k));

        equal(кривые.length, 0, `не найдутся никогда: ${кривые.join(', ')}`);
    });

    it('у каждого базового упражнения есть описание', () => {
        const без = migrations.BASE_EXERCISES
            .filter((e) => !howTo(migrations.normalizeName(e.name)))
            .map((e) => e.name);

        equal(без.length, 0, `приедут без техники: ${без.join(', ')}`);
    });

    it('интервальные упражнения не требуют снаряда', async () => {
        // Именно интервальный блок, а не весь хвост списка: после него
        // дописаны домашний набор и гиря, а у гири снаряд как раз есть
        const свои = migrations.BASE_EXERCISES.slice(...migrations.INTERVAL_BLOCK);

        assert(свои.length > 0, 'интервальные должны быть в списке');
        assert(свои.every((e) => e.kind === 'reps' || e.kind === 'time'),
            'вес между отрезками вводить некогда — только повторения и время');

        // Границы блока заданы числами, и без сверки они разъедутся с
        // содержимым при первой же вставке
        equal(свои[0].name, 'Прыжки «звёздочка»', 'блок начинается не там, где сказано');
        equal(свои[свои.length - 1].name, 'Приседания «сумо»', 'блок кончается не там, где сказано');
    });
});

/**
 * Свойства при сведении двойников (§5.1).
 *
 * Победителя выбирает идентификатор, и раньше он же приносил группу и вид, а
 * чужие пропадали. У базовых упражнений идентификатор начинается с `base-`,
 * у самодельных это UUID — то есть выбор делала монетка. С появлением отдыха
 * мышц (§29.1) группа стала двигать то, что приложение предлагает делать.
 */
describe('Свойства при сведении', () => {

    it('непустое побеждает пустое', async () => {
        await reset();

        const пустой = await dbService.createExercise({ name: 'Тяга', kind: 'weight', group: '' });

        await dbService.applyRemote('exercises', [{
            ...пустой, id: 'aaa-с-группой', group: 'Спина', updatedAt: Date.now()
        }]);

        await dbService.dedupeExercises();

        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.group, 'Спина', 'группа не должна пропадать из-за того, чей id меньше');
    });

    /*
     * Человек, проставивший группу руками, знает про своё упражнение больше,
     * чем список из коробки: базовые «Отжимания» лежат в «Груди», а тот, кто
     * считает их трицепсом, имеет на это основания.
     */
    it('при двух непустых побеждает пользовательское', async () => {
        await reset();

        const свой = await dbService.createExercise({ name: 'Отжимания', kind: 'reps', group: 'Трицепс' });

        // Базовое: идентификатор выведен из названия, значит меньше UUID,
        // начинающихся с c–f, и больше начинающихся с 0–b
        await dbService.applyRemote('exercises', [{
            ...свой, id: 'base-отжимания', group: 'Грудь', updatedAt: Date.now()
        }]);

        await dbService.dedupeExercises();

        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.group, 'Трицепс', 'своё описание важнее списка из коробки');
    });

    /*
     * Пауза, довес и единица — такое же сказанное об упражнении, как группа
     * (Р-100). Владелец объединил «Бицепс резинка» со «Сгибанием рук с
     * резинкой», и на следующей зарядке пауза оказалась чужой: помнилась она
     * за исчезнувшей записью, а победителю не досталась.
     */
    it('пауза, довес и единица переезжают к победителю', async () => {
        await reset();

        const свой = await dbService.createExercise({ name: 'Сгибание рук с резинкой', kind: 'reps' });
        const цель = await dbService.createExercise({ name: 'Сгибание рук', kind: 'reps' });

        await dbService.updateExercise(свой.id, {
            restSeconds: 600, defaultWeight: 20, timeUnit: 'min', bodyShare: 0.4
        });

        const { from } = await dbService.mergeExercises(свой.id, цель.id);
        const остался = await dbService.getExercise(цель.id);

        equal(from, 'Сгибание рук с резинкой');
        equal(остался.restSeconds, 600, 'пауза упражнения обязана пережить объединение');
        equal(остался.defaultWeight, 20);
        equal(остался.timeUnit, 'min');
        equal(остался.bodyShare, 0.4);
    });

    it('своё не затирается пустым у победителя', async () => {
        await reset();

        const источник = await dbService.createExercise({ name: 'Тяга', kind: 'reps' });
        const цель = await dbService.createExercise({ name: 'Тяга резинки', kind: 'reps' });

        await dbService.updateExercise(источник.id, { restSeconds: 90 });
        await dbService.updateExercise(цель.id, { restSeconds: 300 });

        await dbService.mergeExercises(источник.id, цель.id);

        equal((await dbService.getExercise(цель.id)).restSeconds, 300,
            'у победителя своё значение, и чужое его не перебивает');
    });

    it('базовое не перебивает пользовательское своим видом', async () => {
        await reset();

        const свой = await dbService.createExercise({ name: 'Планка', kind: 'time' });

        await dbService.applyRemote('exercises', [{
            ...свой, id: 'base-планка', kind: 'reps', updatedAt: Date.now()
        }]);

        await dbService.dedupeExercises();

        const [остался] = await dbService.listExercises({ includeArchived: true });

        equal(остался.kind, 'time');
    });
});

/*
 * Чистка дополнительного веса (§15.2, Р-49).
 *
 * Нужна тем, кто вписывал в это поле общую прикидку нагрузки, пока оно
 * называлось «вес»: теперь такое число считается железом, которого не было.
 */
describe('Уборка дополнительного веса из подходов', () => {

    it('убирается из всех подходов, и сводка тренировки пересчитывается', async () => {
        await reset();

        const ex = await dbService.createExercise({ name: 'Отжимания Тайсона', kind: 'reps' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        for (let i = 1; i <= 3; i++) {
            await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: i, setNumber: i, reps: 25, weight: 45 });
        }

        await dbService.finishWorkout(w.id);

        equal(await dbService.countWeightedSets(ex.id), 3);
        equal((await dbService.getWorkout(w.id)).summary.volume, 3375, '25 × 45 × 3 — железа, которого не было');

        const итог = await dbService.clearSetWeights(ex.id);

        equal(итог, { sets: 3, workouts: 1 });
        equal(await dbService.countWeightedSets(ex.id), 0);
        equal((await dbService.getWorkout(w.id)).summary.volume, 0, 'сводка обязана сойтись с фактом');

        const [подход] = await dbService.listSets(w.id);
        equal(подход.reps, 25, 'повторения не тронуты — убирается только вес');
    });

    it('чужие упражнения не трогаются', async () => {
        await reset();

        const свой = await dbService.createExercise({ name: 'Отжимания', kind: 'reps' });
        const чужой = await dbService.createExercise({ name: 'Подтягивания', kind: 'reps' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        await dbService.addSet({ workoutId: w.id, exerciseId: свой.id, order: 1, setNumber: 1, reps: 20, weight: 40 });
        await dbService.addSet({ workoutId: w.id, exerciseId: чужой.id, order: 2, setNumber: 1, reps: 10, weight: 20 });

        await dbService.clearSetWeights(свой.id);

        equal(await dbService.countWeightedSets(свой.id), 0);
        equal(await dbService.countWeightedSets(чужой.id), 1, 'пояс на подтягиваниях — настоящий');
    });

    it('без записанного веса ничего не делает', async () => {
        await reset();

        const ex = await dbService.createExercise({ name: 'Пресс', kind: 'reps' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30 });

        equal(await dbService.clearSetWeights(ex.id), { sets: 0, workouts: 0 });
    });

    /*
     * Своя доля живёт свободным полем: схему хранилища трогать нельзя (§35).
     * Сброс пишет ноль, а не пустоту, — иначе он не доехал бы до второго
     * устройства, обмен выкидывает пустые поля перед отправкой.
     */
    it('своя доля хранится у упражнения и сбрасывается нулём', async () => {
        await reset();

        const ex = await dbService.createExercise({ name: 'Отжимания Тайсона', kind: 'reps' });

        await dbService.updateExercise(ex.id, { bodyShare: 0.75 });
        equal((await dbService.getExercise(ex.id)).bodyShare, 0.75);

        await dbService.updateExercise(ex.id, { bodyShare: 0 });
        equal((await dbService.getExercise(ex.id)).bodyShare, 0);
    });
});

describe('Настройки в обмене (§39.1)', () => {

    it('синхронизируемая настройка получает отметку времени', async () => {
        await reset();

        await dbService.setSetting('plan', { from: 1, weeks: 8 });
        const row = await dbService.getSettingRow('plan');

        assert(row.updatedAt > 0, 'без отметки обмену нечем сравнивать, чья запись свежее');
    });

    it('настройка устройства отметки не получает', async () => {
        await reset();

        await dbService.setSetting('restSeconds', 90);
        const row = await dbService.getSettingRow('restSeconds');

        equal(row.updatedAt, undefined, 'длительность отдыха настраивают под то устройство, что в руках');
    });

    it('на отправку идёт только изменившееся', async () => {
        await reset();

        await dbService.setSetting('plan', { weeks: 8 });
        const row = await dbService.getSettingRow('plan');

        equal((await dbService.changedSettings(row.updatedAt - 1)).length, 1);
        equal((await dbService.changedSettings(row.updatedAt)).length, 0, 'уже отправленное второй раз не едет');
    });

    it('настройка устройства на отправку не идёт никогда', async () => {
        await reset();

        await dbService.setSetting('restSeconds', 90);
        await dbService.setSetting('syncCursor', 12345);

        equal(await dbService.changedSettings(0), [], 'курсор обмена в облаке разрушил бы приём');
    });

    /*
     * План, объявленный до появления обмена настройками, лежит без отметки.
     * Без этого он не уехал бы никогда: человек ждал бы его на телефоне, а
     * тот молчал бы, потому что отправлять «нечего».
     */
    it('план без отметки получает её и уезжает', async () => {
        await reset();

        await db.settings.put({ key: 'plan', value: { weeks: 8 } });
        equal((await dbService.getSettingRow('plan')).updatedAt, undefined);

        const changed = await dbService.changedSettings(Date.now() - 1000);

        equal(changed.length, 1, 'иначе прежний план не доедет ни до одного устройства');
        assert((await dbService.getSettingRow('plan')).updatedAt > 0, 'отметка проставилась');
    });

    it('пришедшая настройка кладётся с чужой отметкой', async () => {
        await reset();

        await dbService.applyRemoteSetting({ key: 'plan', value: { weeks: 4 }, updatedAt: 777 });
        const row = await dbService.getSettingRow('plan');

        equal(row.value, { weeks: 4 });
        equal(row.updatedAt, 777, 'своя отметка отправила бы её обратно как новую');
    });
});
