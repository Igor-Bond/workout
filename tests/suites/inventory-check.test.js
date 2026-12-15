/**
 * Хватает ли резинок на ступень и выше ли она прошлой (§69 ТЗ, Р-268).
 *
 * Ступень в плане — слова, а в инвентаре — штуки. Пока их не сверяли, план мог
 * потребовать «две красные» у человека с одной, и узнавал он об этом посреди
 * тренировки, с резинкой в руках. А сравнить «42 на жёлтой» с «42 на красной»
 * по одним повторениям нельзя: стрелка «прибавка» должна говорить о ступени.
 */

import { describe, it, equal, assert } from '../runner.js';
import { inventory } from '../../js/core/inventory.js';

const NOW = new Date(2026, 12 - 1, 15, 12).getTime();

/** Две жёлтые, по одной красной, зелёной и синей, чёрная; связка из четырёх цветов. */
function с({ красных = 1, кг = false } = {}) {
    let inv = inventory.normalize(null);

    const вес = { yellow: 2.5, red: 4.5, green: 5.5, blue: 7.5, black: 13.5 };
    const всего = { yellow: 2, red: красных, green: 1, blue: 1, black: 1 };

    for (const color of Object.keys(всего)) {
        inv = inventory.add(inv, { kind: 'tube', color, total: всего[color], ...(кг ? { kg: вес[color] } : {}) }, NOW).inventory;
    }

    const id = (color) => inv.items.find((i) => i.color === color).id;

    return inventory.addBundle(inv, {
        name: 'связка',
        parts: ['yellow', 'red', 'green', 'blue'].map((c) => ({ item: id(c), count: 1 }))
    }, NOW).inventory;
}

const gear = (inv, ...пары) => inventory.build(inv, {
    bundle: пары[0] === 'связка' ? inv.bundles[0].id : null,
    extras: пары.filter((p) => p !== 'связка').map(([color, count]) => ({ item: inv.items.find((i) => i.color === color).id, count }))
});

describe('Хватает ли резинок на ступень', () => {

    it('хватает — нехватки нет', () => {
        const р = inventory.lack(с(), 'связка + жёлтая');

        equal(р.short.length, 0);
        equal(р.unknown.length, 0);
    });

    it('«связка + красная × 2» при одной красной: связка берёт одну, сверху нужна ещё одна — не хватает', () => {
        const р = inventory.lack(с({ красных: 1 }), 'связка + 2 красные');

        equal(р.short.length, 1);
        equal(р.short[0].item.color, 'red');
        equal(р.short[0].need, 3, 'одна в связке и две сверху');
        equal(р.short[0].have, 1);
    });

    it('набор сам не собирается, если часть уменьшили: «всего» стало меньше, чем в связке', () => {
        let inv = с();
        const жёлтая = inv.items.find((i) => i.color === 'yellow');

        // Одну жёлтую потеряли, а связка и жёлтая сверху просят две
        inv = inventory.update(inv, жёлтая.id, { total: 1 });

        const р = inventory.lack(inv, 'связка + жёлтая');

        equal(р.short.length, 1);
        equal(р.short[0].need, 2);
        equal(р.short[0].have, 1);
    });

    it('слово, которого в инвентаре нет, — отдельно: не «не хватает», а «нет такой»', () => {
        const р = inventory.lack(с(), 'связка + оранжевая');

        equal(р.short.length, 0);
        equal(р.unknown.length, 1);
        assert(р.unknown[0].includes('оранж'), р.unknown[0]);
    });

    it('без ступени и без инвентаря нечего проверять', () => {
        equal(inventory.lack(с(), '').short.length, 0);
        equal(inventory.lack(inventory.normalize(null), 'связка').short.length, 0);
        equal(inventory.lack(null, undefined).unknown.length, 0);
    });
});

describe('Ступень выше или ниже прошлой', () => {

    it('то же снаряжение — «то же»', () => {
        const inv = с();

        equal(inventory.compare(inv, gear(inv, 'связка'), gear(inv, 'связка')), 'same');
    });

    it('связка + жёлтая после связки — выше; наоборот — ниже', () => {
        const inv = с();

        equal(inventory.compare(inv, gear(inv, 'связка'), gear(inv, 'связка', ['yellow', 1])), 'up');
        equal(inventory.compare(inv, gear(inv, 'связка', ['yellow', 1]), gear(inv, 'связка')), 'down');
    });

    it('красная вместо жёлтой без веса — не сравнить: «другое», а не выдуманная стрелка', () => {
        const inv = с();

        equal(inventory.compare(inv, gear(inv, 'связка', ['yellow', 1]), gear(inv, 'связка', ['red', 1])), 'other');
    });

    it('красная вместо жёлтой с весом — выше по килограммам', () => {
        const inv = с({ кг: true });

        equal(inventory.compare(inv, gear(inv, 'связка', ['yellow', 1]), gear(inv, 'связка', ['red', 1])), 'up');
        equal(inventory.compare(inv, gear(inv, 'связка', ['red', 1]), gear(inv, 'связка', ['yellow', 1])), 'down');
    });

    it('вес известен не у всех — килограммами не сравниваем, неизвестное не считается нулём', () => {
        let inv = с({ кг: true });
        const красная = inv.items.find((i) => i.color === 'red');

        inv = inventory.update(inv, красная.id, { kg: '' });

        equal(inventory.compare(inv, gear(inv, 'связка', ['yellow', 1]), gear(inv, 'связка', ['red', 1])), 'other');
    });

    it('перестановка с тем же весом — «другое»: ни выше, ни ниже', () => {
        let inv = с({ кг: true });
        const красная = inv.items.find((i) => i.color === 'red');

        // Красная весит столько же, сколько жёлтая
        inv = inventory.update(inv, красная.id, { kg: 2.5 });

        equal(inventory.compare(inv, gear(inv, 'связка', ['yellow', 1]), gear(inv, 'связка', ['red', 1])), 'other');
    });

    it('сравнивать не с чем: прошлого раза без резинки нет — null, а не «выше»', () => {
        const inv = с();

        equal(inventory.compare(inv, [], gear(inv, 'связка')), null);
        equal(inventory.compare(inv, gear(inv, 'связка'), []), null);
        equal(inventory.compare(inv, undefined, undefined), null);
    });

    it('порядок записей и прошлый предмет, которого уже нет, сравнению не мешают', () => {
        const inv = с();
        const было = [...gear(inv, 'связка', ['yellow', 1])].reverse();

        equal(inventory.compare(inv, было, gear(inv, 'связка', ['yellow', 1])), 'same');

        // Снимок помнит цвет и вид, а не номер: предмет пересоздали — подход всё ещё читается
        const пересозданный = inventory.add(inventory.remove(inv, inv.items[0].id), { kind: 'tube', color: 'yellow', total: 2 }, NOW).inventory;

        equal(inventory.compare(пересозданный, gear(inv, 'связка'), gear(inv, 'связка', ['yellow', 1])), 'up');
    });
});
