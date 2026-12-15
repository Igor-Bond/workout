/**
 * Резинка в подходе: от слов ступени плана до записи в подходе (§69 ТЗ, Р-267).
 *
 * Ступень в плане — свободный текст человека: «связка + жёлтая», «связка +
 * красная вместо жёлтой». Ядро читает её по инвентарю, и то, что прочитано, ложится в
 * подход снимком: по цвету и названию, а не по номеру предмета, потому что
 * предмет через месяц могут удалить или завести заново, а подход остаётся.
 */

import { describe, it, equal, assert } from '../runner.js';
import { inventory, LIMITS } from '../../js/core/inventory.js';
import { dbService } from '../../js/services/db.js';
import { merge } from '../../js/core/merge.js';
import { seed } from '../helpers/dom.js';

const NOW = new Date(2026, 12 - 1, 15, 12).getTime();

const ЦВЕТА = {
    yellow: 'жёлтая', red: 'красная', green: 'зелёная', blue: 'синяя', black: 'чёрная', orange: 'оранжевая'
};

/** Две жёлтые, по две остальных, замкнутая чёрная «ноги», связка из четырёх цветов. */
function с() {
    let inv = inventory.normalize(null);

    for (const color of ['yellow', 'red', 'green', 'blue', 'black']) {
        inv = inventory.add(inv, { kind: 'tube', color, total: 2 }, NOW).inventory;
    }

    inv = inventory.add(inv, { kind: 'loop', color: 'black', name: 'чёрная (ноги)', total: 1 }, NOW).inventory;
    inv = inventory.add(inv, { kind: 'weight', name: 'Гиря', total: 1, kg: 16 }, NOW).inventory;

    const id = (color) => inv.items.find((i) => i.color === color && i.kind === 'tube').id;

    inv = inventory.addBundle(inv, {
        name: 'связка',
        parts: ['yellow', 'red', 'green', 'blue'].map((c) => ({ item: id(c), count: 1 }))
    }, NOW).inventory;

    return inv;
}

const сколько = (inv, разбор, color, kind = 'tube') => {
    const it = inv.items.find((i) => i.color === color && i.kind === kind);
    return разбор.parts.find((p) => p.item === it.id)?.count || 0;
};

describe('Ступень плана читается по инвентарю', () => {

    it('«связка» — части набора, по одной штуке', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'связка');

        equal(р.parts.length, 4);
        equal(сколько(inv, р, 'yellow'), 1);
        equal(сколько(inv, р, 'black'), 0, 'чёрной в связке нет');
        equal(р.unknown.length, 0);
    });

    it('«связка + жёлтая» — вторая жёлтая сверху', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'связка + жёлтая');

        equal(сколько(inv, р, 'yellow'), 2);
        equal(сколько(inv, р, 'red'), 1);
        equal(р.unknown.length, 0);
    });

    it('падеж и регистр не мешают: «Связку + жёлтую», «желтая» без ё', () => {
        const inv = с();

        equal(сколько(inv, inventory.resolve(inv, 'Связку + жёлтую'), 'yellow'), 2);
        equal(сколько(inv, inventory.resolve(inv, 'связка + желтая'), 'yellow'), 2);
    });

    it('«красная вместо жёлтой» — это красная; «вместо» говорит о том, что снимают, а не берут', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'связка + красная вместо жёлтой');

        equal(сколько(inv, р, 'red'), 2, 'красная сверху');
        equal(сколько(inv, р, 'yellow'), 1, 'жёлтая только в связке: запасную сняли');
    });

    it('«жёлтая и красная вместе» — обе, слово «вместе» не названием', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'связка + жёлтая и красная вместе');

        equal(сколько(inv, р, 'yellow'), 2);
        equal(сколько(inv, р, 'red'), 2);
        equal(р.unknown.length, 0, `лишнего нет: ${р.unknown.join(', ')}`);
    });

    it('число перед названием: «2 жёлтые», «две красные»', () => {
        const inv = с();

        equal(сколько(inv, inventory.resolve(inv, '2 жёлтые'), 'yellow'), 2);
        equal(сколько(inv, inventory.resolve(inv, 'две красные'), 'red'), 2);
    });

    it('слово, которого в инвентаре нет, остаётся неузнанным, а узнанное читается', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'связка + оранжевая');

        equal(р.parts.length, 4, 'связка прочитана');
        equal(р.unknown.join('|'), 'оранжевая');
    });

    it('по названию: «гиря» находит гирю', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'гиря');

        equal(р.parts.length, 1);
        equal(р.parts[0].item, inv.items.find((i) => i.name === 'Гиря').id);
    });

    it('«чёрная» — трубчатая, а не замкнутая с тем же цветом: трубчатая стоит первой', () => {
        const inv = с();
        const р = inventory.resolve(inv, 'чёрная');

        equal(сколько(inv, р, 'black', 'tube'), 1);
        equal(сколько(inv, р, 'black', 'loop'), 0);
    });

    it('название набора с запятой или «и» читается целиком, а не рвётся на куски', () => {
        let inv = с();
        const части = inv.bundles[0].parts;

        inv = inventory.updateBundle(inv, inv.bundles[0].id, { name: 'связка, четыре цвета и добавка', parts: части });

        const р = inventory.resolve(inv, 'связка, четыре цвета и добавка + жёлтая');

        equal(сколько(inv, р, 'yellow'), 2, 'набор и жёлтая сверху');
        equal(сколько(inv, р, 'red'), 1);
        equal(р.unknown.length, 0, `ничего лишнего: ${р.unknown.join(' | ')}`);
    });

    it('пустое, без инвентаря и без ступени — ничего не читается и не падает', () => {
        equal(inventory.resolve(с(), '').parts.length, 0);
        equal(inventory.resolve(с(), null).parts.length, 0);
        equal(inventory.resolve(null, 'связка').parts.length, 0);
        equal(inventory.resolve(null, 'связка').unknown.join('|'), 'связка');
    });
});

describe('Резинки в подходе — снимок', () => {

    it('снимок хранит вид, цвет, название и штуки, без номеров и без пустых ключей', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка + жёлтая').parts);

        const жёлтая = gear.find((g) => g.color === 'yellow');

        equal(жёлтая.count, 2);
        equal(жёлтая.kind, 'tube');
        equal(Object.keys(жёлтая).sort().join(), 'color,count,kind', 'у резинки без названия нет ключа name');

        const гиря = inventory.toGear(inv, inventory.resolve(inv, 'гиря').parts)[0];
        equal(Object.keys(гиря).sort().join(), 'count,kind,name', 'у гири нет ключа color');

        assert(!JSON.stringify(gear).includes('"id"'), 'номера предметов в подход не едут');
    });

    it('испорченное приводится к норме: мусор, пустые, повторы, потолок и счёт', () => {
        const г = inventory.cleanGear([
            null, 5, 'x',
            { kind: 'tube', color: 'yellow', count: 1 },
            { kind: 'tube', color: 'yellow', count: 2 },
            { kind: 'tube', color: 'нет-такого', count: 1 },
            { kind: 'tube', color: 'red', count: 0 },
            { kind: 'tube', color: 'blue', count: 500 },
            { kind: 'странный', name: 'коврик', count: 1 }
        ]);

        equal(г.find((e) => e.color === 'yellow').count, 3, 'одна и та же резинка складывается');
        equal(г.some((e) => e.color === 'red'), false, 'ноль штук — не снаряжение');
        equal(г.find((e) => e.color === 'blue').count, LIMITS.total, 'потолок');
        equal(г.find((e) => e.name === 'коврик').kind, 'other', 'неизвестный вид — «другое»');
        equal(г.length, 3, 'без цвета и без названия — не снаряжение');
    });

    it('не массив и не больше положенного: пусто и потолок частей', () => {
        equal(inventory.cleanGear(null).length, 0);
        equal(inventory.cleanGear('жёлтая').length, 0);

        const много = Array.from({ length: LIMITS.parts + 5 }, (_, n) => ({ kind: 'other', name: `п${n}`, count: 1 }));
        equal(inventory.cleanGear(много).length, LIMITS.parts);
    });
});

describe('Резинки в подходе — как назвать и как собрать', () => {

    it('набор и сверху одна жёлтая называются как в плане: «связка + жёлтая»', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка + жёлтая').parts);

        equal(inventory.describeGear(inv, gear, ЦВЕТА), 'связка + жёлтая');
    });

    it('только набор — одним словом', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка').parts);

        equal(inventory.describeGear(inv, gear, ЦВЕТА), 'связка');
    });

    it('штуки больше одной пишутся числом: «связка + красная × 2»', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка + 2 красные').parts);

        equal(inventory.describeGear(inv, gear, ЦВЕТА), 'связка + красная × 2');
    });

    it('набора нет в инвентаре (удалили) — подход называется по резинкам, а не пропадает', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка + жёлтая').parts);
        const без = inventory.removeBundle(inv, inv.bundles[0].id);

        equal(inventory.describeGear(без, gear, ЦВЕТА), 'жёлтая × 2 + красная + зелёная + синяя');
    });

    it('не весь набор покрыт — набор не называется, части называются поимённо', () => {
        const inv = с();
        const gear = inventory.cleanGear([{ kind: 'tube', color: 'yellow', count: 1 }, { kind: 'tube', color: 'red', count: 1 }]);

        equal(inventory.describeGear(inv, gear, ЦВЕТА), 'жёлтая + красная');
    });

    it('пустое снаряжение — пустая строка', () => {
        equal(inventory.describeGear(с(), [], ЦВЕТА), '');
        equal(inventory.describeGear(с(), null, ЦВЕТА), '');
    });

    it('разбор: набор отдельно, остальное — «сверху»', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'связка + жёлтая').parts);
        const р = inventory.decompose(inv, gear);

        equal(р.bundle.name, 'связка');
        equal(р.extras.length, 1);
        equal(р.extras[0].color, 'yellow');
        equal(р.extras[0].count, 1);
    });

    it('сборка из набора и добавок даёт тот же снимок, что и чтение плана', () => {
        const inv = с();
        const жёлтая = inv.items.find((i) => i.color === 'yellow').id;

        const собранное = inventory.build(inv, { bundle: inv.bundles[0].id, extras: [{ item: жёлтая, count: 1 }] });
        const прочитанное = inventory.toGear(inv, inventory.resolve(inv, 'связка + жёлтая').parts);

        equal(inventory.describeGear(inv, собранное, ЦВЕТА), inventory.describeGear(inv, прочитанное, ЦВЕТА));
        equal(собранное.find((g) => g.color === 'yellow').count, 2);
    });

    it('без набора и без добавок — пусто; несуществующие номера пропускаются', () => {
        const inv = с();

        equal(inventory.build(inv, { bundle: null, extras: [] }).length, 0);
        equal(inventory.build(inv, { bundle: 'нет', extras: [{ item: 'нет', count: 2 }] }).length, 0);
    });

    it('переименованный после подхода предмет: подход остаётся названным по снимку', () => {
        const inv = с();
        const gear = inventory.toGear(inv, inventory.resolve(inv, 'гиря').parts);
        const после = inventory.update(inv, inv.items.find((i) => i.name === 'Гиря').id, { name: 'Гиря чугунная' });

        equal(inventory.describeGear(после, gear, ЦВЕТА), 'Гиря', 'названа так, как называлась в подходе');
    });

    it('одинаковое снаряжение узнаётся независимо от порядка записей', () => {
        const a = [{ kind: 'tube', color: 'red', count: 1 }, { kind: 'tube', color: 'yellow', count: 2 }];
        const b = [{ kind: 'tube', color: 'yellow', count: 2 }, { kind: 'tube', color: 'red', count: 1 }];

        equal(inventory.sameGear(a, b), true);
        equal(inventory.sameGear(a, [{ kind: 'tube', color: 'red', count: 1 }]), false);
        equal(inventory.sameGear([], null), true, 'пусто и «не сказано» — одно и то же');
    });
});

describe('Подход хранит резинки', () => {

    /** Тренировка с одним упражнением; возвращает её и упражнение. */
    async function тренировка() {
        const ex = await seed({ name: 'Сгибание рук с резинкой', kind: 'reps', group: 'Руки' });
        const w = await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: ex.id, plannedSets: 3, targetReps: 30, skipped: false }]
        });

        return { ex, w };
    }

    const ЖЁЛТАЯ = [{ kind: 'tube', color: 'yellow', count: 2 }];

    it('резинки ложатся в подход снимком', async () => {
        const { ex, w } = await тренировка();
        const подход = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30, gear: ЖЁЛТАЯ });

        equal(подход.gear.length, 1);
        equal(подход.gear[0].color, 'yellow');
        equal(подход.gear[0].count, 2);

        const записанный = (await dbService.listSets(w.id))[0];
        equal(inventory.sameGear(записанный.gear, ЖЁЛТАЯ), true, 'и в базе лежит то же');

        await dbService.finishWorkout(w.id);
    });

    it('без резинок ключа gear нет вовсе: пустое значение в облако не едет', async () => {
        const { ex, w } = await тренировка();

        const без = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30 });
        const мусор = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 2, setNumber: 2, reps: 30, gear: [{ color: 'нет' }, null] });
        const пусто = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 3, setNumber: 3, reps: 30, gear: [] });

        for (const подход of [без, мусор, пусто]) {
            equal(Object.keys(подход).includes('gear'), false);
        }

        await dbService.finishWorkout(w.id);
    });

    it('правка подхода резинок не теряет', async () => {
        const { ex, w } = await тренировка();
        const подход = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30, gear: ЖЁЛТАЯ });

        const после = await dbService.updateSet(подход.id, { reps: 31 });

        equal(после.reps, 31);
        equal(inventory.sameGear(после.gear, ЖЁЛТАЯ), true);

        await dbService.finishWorkout(w.id);
    });

    it('в облако и обратно едет вместе с тренировкой', async () => {
        const { ex, w } = await тренировка();
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 30, gear: ЖЁЛТАЯ });

        const сборка = merge.packWorkout(w, await dbService.listSets(w.id));
        const туда = JSON.parse(JSON.stringify(сборка));
        const { sets } = merge.unpackWorkout(туда);

        equal(inventory.sameGear(sets[0].gear, ЖЁЛТАЯ), true);
        assert(!JSON.stringify(сборка).includes('undefined'));

        await dbService.finishWorkout(w.id);
    });
});
