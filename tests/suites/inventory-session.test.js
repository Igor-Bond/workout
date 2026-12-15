/**
 * Резинка на экране выполнения (§69 ТЗ, Р-267).
 *
 * Резинка подставляется сама — из ступени плана, а если её там нет, из прошлого
 * раза, — и записывается вместе с подходом тем же нажатием «Выполнено»: подтверждать
 * приходится только то, что отличается. Отличается — «другая…» открывает окно.
 *
 * Строка появляется только у тех, кто завёл инвентарь: у остальных экран выглядит как
 * прежде, и лишних нажатий у них не прибавилось.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dialog } from '../../js/core/dialog.js';
import { dbService } from '../../js/services/db.js';
import { restTimer } from '../../js/core/timer.js';
import { session } from '../../js/modules/session.js';
import { INVENTORY_KEY } from '../../js/modules/inventory.js';
import { inventory } from '../../js/core/inventory.js';
import { seed, text, press, screen } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';
import { watchDialogs } from '../helpers/dialogs.js';

const NOW = new Date(2026, 11, 15, 12).getTime();
const пауза = (мс) => new Promise((r) => setTimeout(r, мс));

const ЦВЕТА = { yellow: 'жёлтая', red: 'красная', green: 'зелёная', blue: 'синяя', black: 'чёрная' };

/** Две жёлтые и по одной остальных; набор «связка» из четырёх цветов. */
async function сИнвентарём() {
    let inv = inventory.normalize(null);

    for (const color of ['yellow', 'red', 'green', 'blue', 'black']) {
        inv = inventory.add(inv, { kind: 'tube', color, total: color === 'yellow' ? 2 : 1 }, NOW).inventory;
    }

    const id = (c) => inv.items.find((i) => i.color === c).id;

    inv = inventory.addBundle(inv, {
        name: 'связка',
        parts: ['yellow', 'red', 'green', 'blue'].map((c) => ({ item: id(c), count: 1 }))
    }, NOW).inventory;

    await dbService.setSetting(INVENTORY_KEY, inv);

    return inv;
}

/** Тренировка из одного упражнения; ступень плана необязательна. */
async function тренировка({ step, name = 'Сгибание рук с резинкой', ex = null } = {}) {
    const упражнение = ex || await seed({ name, kind: 'reps', group: 'Руки' });

    const w = await dbService.createWorkout({
        type: 'Силовая',
        plan: [{ exerciseId: упражнение.id, plannedSets: 3, targetReps: 30, skipped: false, ...(step ? { step } : {}) }]
    });

    return { ex: упражнение, w };
}

/** Экран в настоящем документе, чтобы поля и кнопки были живыми. */
async function наЭкране(тело) {
    const host = document.getElementById('screen');
    const было = host.innerHTML;

    host.innerHTML = await session.render();
    session.mounted?.();

    try {
        await тело(host);
    } finally {
        session.unmount?.();
        host.innerHTML = было;
        restTimer.stop();
    }
}

/** Подменить окно заготовленными ответами; вернуть то, что оно собиралось показать. */
async function сОтветами(ответы, тело) {
    const было = dialog.form;
    const показано = [];
    const очередь = [...ответы];

    dialog.form = (options) => { показано.push(options); return Promise.resolve(очередь.length ? очередь.shift() : null); };

    try {
        await тело();
    } finally {
        dialog.form = было;
    }

    return показано;
}

const записать = async (host, повторения = 30) => {
    document.getElementById('f-reps').value = String(повторения);
    await press('sess-done');
    await пауза(1300);
    host.innerHTML = await session.render();
};

const чем = (inv, gear) => inventory.describeGear(inv, gear, ЦВЕТА);

describe('Выполнение: строка с резинкой', () => {

    it('без инвентаря строки нет, даже если в плане есть ступень', async () => {
        await seed();
        const { w } = await тренировка({ step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            equal(host.querySelector('.sess-gear'), null, 'у тех, кто инвентарь не заводил, экран прежний');
        });

        await dbService.finishWorkout(w.id);
    });

    it('ступень плана читается по инвентарю: название и по точке на каждую штуку', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            const строка = host.querySelector('.sess-gear');

            assert(строка, 'строка есть');
            assert(text(строка).includes('Резинка: связка + жёлтая'), text(строка));
            equal(строка.querySelectorAll('.gear-dot').length, 5, 'жёлтая × 2, красная, зелёная, синяя');
            assert(строка.querySelector('.gear-dot.gear-yellow'), 'цвет точки по резинке');
            assert(строка.querySelector('[data-action="sess-gear"]'), 'и дорога к другой');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('у резиночного упражнения без ступени и без прошлого раза: «не выбрана» и «выбрать»', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        await сИнвентарём();
        const { w } = await тренировка({ ex });

        await наЭкране(async (host) => {
            const строка = host.querySelector('.sess-gear');

            assert(строка, 'у упражнения с резинкой строка есть и без ступени');
            assert(text(строка).includes('Резинка не выбрана'), text(строка));
            equal(строка.querySelectorAll('.gear-dot').length, 0);
            assert(text(строка.querySelector('[data-action="sess-gear"]')).includes('выбрать'));
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('у упражнения без резинки и без ступени строки нет: отжимания резинкой не мерят', async () => {
        const ex = await seed({ name: 'Отжимания', kind: 'reps', group: 'Грудь' });
        await сИнвентарём();
        const { w } = await тренировка({ ex });

        await наЭкране(async (host) => {
            equal(host.querySelector('.sess-gear'), null);
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('ступень, которой в инвентаре нет, строку не ломает: «не выбрана», а слова плана остаются', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'оранжевая' });

        await наЭкране(async (host) => {
            assert(text(host.querySelector('.sess-gear')).includes('Резинка не выбрана'));
            assert(text(host.querySelector('.sess-step')).includes('оранжевая'), 'строка плана как написана');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });
});

describe('Выполнение: резинка едет в подход', () => {

    it('«Выполнено» пишет резинку из плана без лишних нажатий', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            await записать(host);

            const [подход] = await dbService.listSets(w.id);

            equal(чем(inv, подход.gear), 'связка + жёлтая');
            equal(подход.gear.find((g) => g.color === 'yellow').count, 2);
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('без инвентаря подход пишется как прежде, без ключа gear', async () => {
        await seed();
        const { w } = await тренировка({ step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            await записать(host);

            const [подход] = await dbService.listSets(w.id);

            equal(Object.keys(подход).includes('gear'), false);
        });

        await dbService.finishWorkout(w.id);
    });

    it('«другая…» открывает окно с тем, что надето: набор отдельно, остальное числами', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async () => {
            const окна = await сОтветами([null], async () => { await press('sess-gear'); });

            equal(окна.length, 1);

            const поля = Object.fromEntries(окна[0].fields.map((f) => [f.name, f]));

            equal(поля.bundle.value, inv.bundles[0].id, 'набор «связка» выбран');
            equal(поля['item-0'].value, 1, 'жёлтая сверху — одна');
            equal(поля['item-1'].value, 0, 'красная только в связке, сверху нет');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('выбранная в окне резинка уходит в подход и остаётся на следующие', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            // Связка и сверху красная вместо жёлтой
            await сОтветами([{ bundle: inv.bundles[0].id, 'item-0': 0, 'item-1': 1, 'item-2': 0, 'item-3': 0, 'item-4': 0 }], async () => {
                await press('sess-gear');
            });

            host.innerHTML = await session.render();
            assert(text(host.querySelector('.sess-gear')).includes('связка + красная'), text(host.querySelector('.sess-gear')));

            await записать(host);
            await записать(host);

            const подходы = await dbService.listSets(w.id);

            equal(подходы.length, 2);
            equal(чем(inv, подходы[0].gear), 'связка + красная');
            equal(чем(inv, подходы[1].gear), 'связка + красная', 'выбор держится до конца упражнения');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('«без резинки» в окне — подход пишется без gear, и строка говорит «не выбрана»', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            await сОтветами([{ bundle: '', 'item-0': 0, 'item-1': 0, 'item-2': 0, 'item-3': 0, 'item-4': 0 }], async () => {
                await press('sess-gear');
            });

            host.innerHTML = await session.render();
            assert(text(host.querySelector('.sess-gear')).includes('Резинка не выбрана'));

            await записать(host);

            equal(Object.keys((await dbService.listSets(w.id))[0]).includes('gear'), false);
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('в окне нельзя надеть больше, чем есть: лишнее срезается до «всего»', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            // Жёлтых две; просят пять, красную просят минус три
            await сОтветами([{ bundle: '', 'item-0': 5, 'item-1': -3, 'item-2': 0, 'item-3': 0, 'item-4': 0 }], async () => {
                await press('sess-gear');
            });

            host.innerHTML = await session.render();
            await записать(host);

            const gear = (await dbService.listSets(w.id))[0].gear;

            equal(gear.length, 1, 'красной минус три — не снаряжение');
            equal(gear[0].count, 2, 'у человека две жёлтые');
            equal(чем(inv, gear), 'жёлтая × 2');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('отказ от окна выбор не меняет', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex, step: 'связка + жёлтая' });

        await наЭкране(async (host) => {
            await сОтветами([null], async () => { await press('sess-gear'); });
            await записать(host);

            equal(чем(inv, (await dbService.listSets(w.id))[0].gear), 'связка + жёлтая');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });
});

describe('Выполнение: резинка из прошлого раза', () => {

    /** Прошлая тренировка с резинкой «связка» и сегодняшняя без ступени в плане. */
    async function послеПрошлой(ступеньСегодня) {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();

        const вчера = await тренировка({ ex });
        await dbService.addSet({
            workoutId: вчера.w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30,
            performedAt: Date.now() - 86400000,
            gear: inventory.toGear(inv, inventory.resolve(inv, 'связка').parts)
        });
        await dbService.finishWorkout(вчера.w.id);

        const сегодня = await тренировка({ ex, step: ступеньСегодня });

        return { ex, inv, w: сегодня.w };
    }

    it('зарядка без ступени: резинка вчерашняя, и одно касание записывает её', async () => {
        const { inv, w } = await послеПрошлой();

        await наЭкране(async (host) => {
            assert(text(host.querySelector('.sess-gear')).includes('Резинка: связка'), text(host.querySelector('.sess-gear')));

            await записать(host);

            equal(чем(inv, (await dbService.listSets(w.id))[0].gear), 'связка');
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('ступень плана главнее прошлого раза', async () => {
        const { w } = await послеПрошлой('связка + красная вместо жёлтой');

        await наЭкране(async (host) => {
            assert(text(host.querySelector('.sess-gear')).includes('связка + красная'), text(host.querySelector('.sess-gear')));
        });

        await dbService.finishWorkout(w.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });
});

describe('Итоги: резинки подходов', () => {

    const summary = async () => (await import('../../js/modules/summary.js')).summary;

    /** Законченная тренировка из подходов с заданным снаряжением. */
    async function сПодходами(списки) {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex });

        let n = 0;
        for (const gear of списки) {
            n += 1;
            await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: n, setNumber: n, reps: 30, gear });
        }

        await dbService.finishWorkout(w.id);

        return { inv, w };
    }

    const строка = (inv, текст) => inventory.toGear(inv, inventory.resolve(inv, текст).parts);

    it('одна резинка на все подходы — одной строкой', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex });

        for (const n of [1, 2, 3]) {
            await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: n, setNumber: n, reps: 30, gear: строка(inv, 'связка + жёлтая') });
        }
        await dbService.finishWorkout(w.id);

        const вид = await screen(await summary(), [w.id]);

        assert(text(вид).includes('Резинка: связка + жёлтая'), text(вид).slice(0, 400));
        equal(вид.querySelectorAll('.ex-gear').length, 1);

        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('менялась посреди упражнения — по подходам, одинаковые подряд слиты', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const inv = await сИнвентарём();
        const { w } = await тренировка({ ex });

        const списки = [строка(inv, 'связка + жёлтая'), строка(inv, 'связка + жёлтая'), строка(inv, 'связка')];
        for (const [n, gear] of списки.entries()) {
            await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: n + 1, setNumber: n + 1, reps: 30, gear });
        }
        await dbService.finishWorkout(w.id);

        const вид = await screen(await summary(), [w.id]);

        assert(text(вид).includes('Резинка по подходам: 1–2: связка + жёлтая; 3: связка'), text(вид).slice(0, 500));

        await dbService.setSetting(INVENTORY_KEY, null);
    });

    it('подходы без резинки строки не дают', async () => {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        await сИнвентарём();
        const { w } = await тренировка({ ex });

        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30 });
        await dbService.finishWorkout(w.id);

        const вид = await screen(await summary(), [w.id]);

        equal(вид.querySelector('.ex-gear'), null);

        await dbService.setSetting(INVENTORY_KEY, null);
    });
});

describe('Резинка: языки', () => {

    /** Латинские данные: русское название упражнения или набора проверка приняла бы за недоделанный перевод. */
    async function латиницей() {
        const ex = await seed({ name: 'Band curl', kind: 'reps', group: 'Arms' });

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red']) inv = inventory.add(inv, { kind: 'tube', color, total: 2 }, NOW).inventory;
        inv = inventory.addBundle(inv, { name: 'Bundle', parts: inv.items.map((i) => ({ item: i.id, count: 1 })) }, NOW).inventory;
        await dbService.setSetting(INVENTORY_KEY, inv);

        const вчера = await тренировка({ ex });
        await dbService.addSet({
            workoutId: вчера.w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30,
            performedAt: Date.now() - 86400000,
            gear: inventory.toGear(inv, [{ item: inv.items[0].id, count: 2 }, { item: inv.items[1].id, count: 1 }])
        });
        await dbService.addSet({
            workoutId: вчера.w.id, exerciseId: ex.id, order: 2, setNumber: 2, reps: 30,
            performedAt: Date.now() - 86400000 + 1000,
            gear: inventory.toGear(inv, [{ item: inv.items[0].id, count: 1 }])
        });
        await dbService.finishWorkout(вчера.w.id);

        const сегодня = await тренировка({ ex });

        return { вчера: вчера.w, сегодня: сегодня.w };
    }

    for (const lang of TARGETS) {
        it(`строка, окно и итоги на «${lang}» переведены`, async () => {
            const { вчера, сегодня } = await латиницей();
            const остатки = [];

            await inLang(lang, async () => {
                const строка = leftovers(await screen(session));
                if (строка.length) остатки.push(`экран: ${строка.slice(0, 5).join(' · ')}`);

                const итоги = leftovers(await screen(await import('../../js/modules/summary.js').then((m) => m.summary), [вчера.id]));
                if (итоги.length) остатки.push(`итоги: ${итоги.slice(0, 5).join(' · ')}`);

                await session.render();

                const окна = await watchDialogs(async () => { await press('sess-gear'); });
                if (окна.length) остатки.push(`окно: ${окна.slice(0, 5).join(' · ')}`);
            });

            await dbService.finishWorkout(сегодня.id);
            await dbService.setSetting(INVENTORY_KEY, null);

            assert(остатки.length === 0, `не переведено:\n${остатки.join('\n')}`);
        });
    }

    it('на английском цвета названы по-английски, и в строке тоже', async () => {
        const { вчера, сегодня } = await латиницей();

        await inLang('en', async () => {
            const вид = await screen(session);

            // Подставляется резинка последнего подхода: вчера он шёл на одной жёлтой
            assert(text(вид.querySelector('.sess-gear')).includes('Band: yellow'), text(вид.querySelector('.sess-gear')));

            const итоги = await screen(await import('../../js/modules/summary.js').then((m) => m.summary), [вчера.id]);

            assert(text(итоги).includes('Band by set: 1: Bundle + yellow; 2: yellow'), text(итоги).slice(0, 500));
        });

        await dbService.finishWorkout(сегодня.id);
        await dbService.setSetting(INVENTORY_KEY, null);
    });
});
