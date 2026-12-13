/**
 * Меню упражнения: архив, возврат, удаление, объединение (ПРО-04, Р-257).
 *
 * В измеренном покрытии exercises.js держался на 53 %: меню открывалось, но ни
 * одно из его действий не исполнялось. А это как раз те действия, которые
 * необратимо меняют справочник: объединение переписывает историю, удаление
 * убирает запись. Здесь меню нажимается по-настоящему, а окна отвечают по
 * сценарию: что выбрать, что подтвердить, и что при этом показано человеку.
 */

import { describe, it, equal, assert } from '../runner.js';
import { db, dbService } from '../../js/services/db.js';
import { dialog } from '../../js/core/dialog.js';
import { exercises } from '../../js/modules/exercises.js';
import { PLAN_KEY } from '../../js/modules/planner.js';
import { дождаться, press } from '../helpers/dom.js';
import { sync } from '../../js/services/sync.js';

// Подключает действия меню: они регистрируются самим подключением экрана
void exercises;

async function clean() {
    await дождаться(() => !sync.inProgress);

    await dbService.open();
    await dbService.wipe();
    await dbService.setSetting(PLAN_KEY, null);
}

/**
 * Ответы окон по сценарию. Всё показанное записывается: проверка спрашивает
 * не только «что случилось», но и «что сказано человеку».
 */
async function сценарий({ выбор = null, цель = null, подтвердить = true }, действие) {
    const было = { choose: dialog.choose, pick: dialog.pick, confirm: dialog.confirm, alert: dialog.alert };
    const видел = { меню: null, подтверждения: [], сообщения: [] };

    dialog.choose = async (options) => { видел.меню = options; return выбор; };
    dialog.pick = async () => цель;
    dialog.confirm = async (options) => { видел.подтверждения.push(options); return подтвердить; };
    dialog.alert = async (options) => { видел.сообщения.push(options); return true; };

    try {
        await действие();
    } finally {
        Object.assign(dialog, было);
    }

    return видел;
}

const меню = (упражнение, ответы) => сценарий(ответы, () => press('ex-menu', { id: упражнение.id }));

/** Упражнение с подходами: `сколько` подходов в одной законченной тренировке. */
async function сПодходами(name, сколько) {
    const ex = await dbService.createExercise({ name, kind: 'reps' });
    const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

    for (let i = 1; i <= сколько; i++) {
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: i, reps: 10 });
    }

    await dbService.finishWorkout(w.id);
    return ex;
}

describe('Меню упражнения: архив', () => {

    it('«Убрать в архив» убирает и говорит, куда делось', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Подтягивания узким', kind: 'reps' });

        const видел = await меню(ex, { выбор: 'archive' });

        equal((await dbService.getExercise(ex.id)).archived, true);
        equal(видел.сообщения.length, 1, 'человеку сказано');
        assert(видел.сообщения[0].text.includes('ушло в архив'), видел.сообщения[0].text);
        assert(видел.сообщения[0].text.includes('История цела'), 'и что история цела (Р-114)');
    });

    it('«Вернуть из архива» возвращает', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Подтягивания широким', kind: 'reps' });
        await dbService.setExerciseArchived(ex.id, true);

        const видел = await меню(ex, { выбор: 'restore' });

        equal((await dbService.getExercise(ex.id)).archived, false);
        assert(видел.меню.options.some((o) => o?.value === 'restore'), 'у архивного пункт возврата, а не архива');
        assert(!видел.меню.options.some((o) => o?.value === 'archive'));
    });

    it('упражнение из действующего плана: сначала спрашивает, и отказ ничего не трогает', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Сгибание рук с резиной на бицепс', kind: 'reps' });

        await dbService.setSetting(PLAN_KEY, {
            text: 'С 07.09.2026, 8 недель\nПн Сгибание рук с резиной на бицепс 3 × 15, пауза 1.5 мин',
            from: new Date(2026, 8, 7).getTime(),
            weeks: 8,
            days: {}
        });

        const видел = await меню(ex, { выбор: 'archive', подтвердить: false });

        equal(видел.подтверждения.length, 1, 'план зовёт упражнение — спросили');
        assert(видел.подтверждения[0].title.includes('План зовёт'));
        equal((await dbService.getExercise(ex.id)).archived, false, 'отказ: упражнение на месте');
        equal(видел.сообщения.length, 0, 'и «ушло в архив» не сказано');
    });

    it('упражнение из плана уходит в архив после согласия', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Сгибание рук с резиной на бицепс', kind: 'reps' });

        await dbService.setSetting(PLAN_KEY, {
            text: 'С 07.09.2026, 8 недель\nПн Сгибание рук с резиной на бицепс 3 × 15, пауза 1.5 мин',
            from: new Date(2026, 8, 7).getTime(),
            weeks: 8,
            days: {}
        });

        await меню(ex, { выбор: 'archive', подтвердить: true });

        equal((await dbService.getExercise(ex.id)).archived, true);
    });

    it('закрытое меню ничего не меняет', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Выпады', kind: 'reps' });

        const видел = await меню(ex, { выбор: null });

        equal((await dbService.getExercise(ex.id)).archived, false);
        equal(видел.подтверждения.length + видел.сообщения.length, 0);
    });
});

describe('Меню упражнения: удаление', () => {

    it('с историей удалить нельзя: пункт объясняет почему и ничего не делает', async () => {
        await clean();
        const ex = await сПодходами('Отжимания', 3);

        const видел = await меню(ex, { выбор: '' });

        const пункт = видел.меню.options.filter(Boolean).find((o) => o.label === 'Удалить нельзя');

        assert(пункт, 'вместо «Удалить навсегда» — объяснение');
        assert(пункт.hint.includes('3 подхода'), `сказано, сколько висит: ${пункт.hint}`);
        assert(await dbService.getExercise(ex.id));
    });

    it('без истории «Удалить навсегда» спрашивает и удаляет', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Лишнее', kind: 'reps' });

        const видел = await меню(ex, { выбор: 'delete', подтвердить: true });

        equal(await dbService.getExercise(ex.id), null);
        equal(видел.подтверждения.length, 1);
        assert(видел.подтверждения[0].danger, 'окно красное');
    });

    it('отказ в подтверждении оставляет упражнение', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Оставить', kind: 'reps' });

        await меню(ex, { выбор: 'delete', подтвердить: false });

        assert(await dbService.getExercise(ex.id));
    });

    it('упавшее удаление показывает причину, а не молчит', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Не удалится', kind: 'reps' });

        const было = dbService.deleteExercise;
        dbService.deleteExercise = async () => { throw new Error('на нём висит история'); };

        try {
            const видел = await меню(ex, { выбор: 'delete', подтвердить: true });

            equal(видел.сообщения.length, 1);
            equal(видел.сообщения[0].title, 'Не удалось удалить');
            assert(видел.сообщения[0].text.includes('на нём висит история'));
        } finally {
            dbService.deleteExercise = было;
        }
    });
});

describe('Меню упражнения: объединение', () => {

    it('подходы переезжают, лишнее исчезает, итог назван', async () => {
        await clean();
        const дубль = await сПодходами('Отжимания узко', 2);
        const цель = await dbService.createExercise({ name: 'Отжимания узким хватом', kind: 'reps' });

        const видел = await меню(дубль, { выбор: 'merge', цель: цель.id, подтвердить: true });

        equal(await dbService.getExercise(дубль.id), null, 'дубля нет');
        equal(await dbService.countSetsOfExercise(цель.id), 2, 'подходы у победителя');
        equal(await dbService.countSetsOfExercise(дубль.id), 0);

        const надгробие = await db.exercises.get(дубль.id);
        equal(надгробие.mergedInto, цель.id, 'надгробие помнит, куда влилось (ДАН-04)');

        const итог = видел.сообщения.find((m) => m.title === 'Объединено');
        assert(итог, 'итог показан');
        assert(итог.text.includes('Перенесено подходов: 2'), итог.text);
    });

    it('в подтверждении сказано, сколько подходов перейдёт', async () => {
        await clean();
        const дубль = await сПодходами('Приседания 1', 4);
        const цель = await dbService.createExercise({ name: 'Приседания', kind: 'reps' });

        const видел = await меню(дубль, { выбор: 'merge', цель: цель.id, подтвердить: false });

        assert(видел.подтверждения[0].text.includes('перейдёт подходов: 4'), видел.подтверждения[0].text);
    });

    it('отказ в подтверждении ничего не переносит', async () => {
        await clean();
        const дубль = await сПодходами('Планка 1', 2);
        const цель = await dbService.createExercise({ name: 'Планка', kind: 'reps' });

        await меню(дубль, { выбор: 'merge', цель: цель.id, подтвердить: false });

        assert(await dbService.getExercise(дубль.id), 'дубль на месте');
        equal(await dbService.countSetsOfExercise(дубль.id), 2);
        equal(await dbService.countSetsOfExercise(цель.id), 0);
    });

    it('закрытый выбор цели ничего не делает', async () => {
        await clean();
        const дубль = await сПодходами('Скручивания 1', 1);
        await dbService.createExercise({ name: 'Скручивания', kind: 'reps' });

        const видел = await меню(дубль, { выбор: 'merge', цель: null });

        assert(await dbService.getExercise(дубль.id));
        equal(видел.подтверждения.length, 0, 'ничего не выбрали — ни о чём не спрашивали');
    });

    it('единственное упражнение объединять не с чем', async () => {
        await clean();
        const ex = await dbService.createExercise({ name: 'Одно', kind: 'reps' });

        equal((await dbService.listExercises({ includeArchived: true })).length, 1, 'в справочнике одно');

        const видел = await меню(ex, { выбор: 'merge' });

        equal(видел.сообщения.length, 1);
        equal(видел.сообщения[0].title, 'Объединять не с чем');
    });
});
