/**
 * Инвентарь: предметы и наборы (§69 ТЗ, Р-266).
 *
 * Проверяется то, ради чего он заведён: счёт штук, наборы, которые собираются
 * один раз, честный вес набора при неизвестных килограммах и защита от
 * испорченной записи — она приезжает и из облака, и из чужой копии.
 */

import { describe, it, equal, assert } from '../runner.js';
import { inventory, LIMITS } from '../../js/core/inventory.js';

const NOW = new Date(2026, 11, 15, 12).getTime();

/** Инвентарь из пяти трубчатых резинок по две штуки и замкнутой чёрной. */
function с() {
    let inv = inventory.normalize(null);

    for (const [color, kg] of [['yellow', 2.5], ['red', 4.5], ['green', 5.5], ['blue', 7.5], ['black', 13.5]]) {
        inv = inventory.add(inv, { kind: 'tube', color, total: 2, kg }, NOW).inventory;
    }

    inv = inventory.add(inv, { kind: 'loop', color: 'black', name: 'чёрная (ноги)', total: 1, kg: 20 }, NOW).inventory;

    return inv;
}

const id = (inv, color, kind = 'tube') => inv.items.find((i) => i.color === color && i.kind === kind).id;

describe('Предметы', () => {

    it('пустой инвентарь не сказан и пуст', () => {
        const inv = inventory.normalize(null);

        equal(inv.items, []);
        equal(inv.bundles, []);
        assert(!inventory.filled(inv));
    });

    it('предмет называют словом или цветом, а без обоих — нечем', () => {
        const пустое = inventory.normalize(null);

        assert(inventory.add(пустое, { kind: 'tube', total: 1 }, NOW) === null, 'безымянный и бесцветный пропал бы из списка');
        equal(inventory.add(пустое, { kind: 'weight', name: 'гиря', total: 1, kg: 16 }, NOW).inventory.items[0].name, 'гиря');
        equal(inventory.add(пустое, { kind: 'tube', color: 'red', total: 1 }, NOW).inventory.items[0].color, 'red');
    });

    it('штук всего: по умолчанию одна, от нуля до потолка', () => {
        const добавлено = (total) => inventory.add(inventory.normalize(null), { name: 'x', total }, NOW).inventory.items[0].total;

        equal(добавлено(undefined), 1, 'не сказал — значит одна');
        equal(добавлено(-5), 0);
        equal(добавлено(1000), LIMITS.total);
        equal(добавлено(2.6), 3, 'целое: полрезинки не бывает');
    });

    it('килограммы необязательны: пусто и мусор значат «не знаю», а не ноль', () => {
        const kg = (v) => inventory.add(inventory.normalize(null), { name: 'x', kg: v }, NOW).inventory.items[0].kg;

        equal(kg(''), null);
        equal(kg(undefined), null);
        equal(kg('много'), null);
        equal(kg(-3), null);
        equal(kg(0), 0, 'ноль — это сказанное число');
        equal(kg('2,5'), null, 'запятую превращает в точку экран, ядро чисел с запятой не толкует');
        equal(kg(2.567), 2.57);
    });

    it('шаг «＋» и «−» меняет количество, ниже нуля и выше потолка не уходит', () => {
        const inv = с();
        const жёлтая = id(inv, 'yellow');

        equal(inventory.find(inventory.step(inv, жёлтая, 1), жёлтая).total, 3);
        equal(inventory.find(inventory.step(inv, жёлтая, -1), жёлтая).total, 1);
        equal(inventory.find(inventory.step(inventory.step(inventory.step(inv, жёлтая, -1), жёлтая, -1), жёлтая, -1), жёлтая).total, 0, 'ниже нуля не бывает');

        const потолок = inventory.update(inv, жёлтая, { total: LIMITS.total });
        equal(inventory.find(inventory.step(потолок, жёлтая, 1), жёлтая).total, LIMITS.total);
    });

    it('правка не стирает название: безымянный и бесцветный предмет пропал бы', () => {
        const inv = inventory.add(inventory.normalize(null), { kind: 'weight', name: 'гиря', total: 1 }, NOW);
        const после = inventory.update(inv.inventory, inv.id, { name: '   ' });

        equal(inventory.find(после, inv.id).name, 'гиря');
    });

    it('правка чужого идентификатора ничего не меняет', () => {
        const inv = с();

        equal(inventory.update(inv, 'нет-такого', { name: 'x' }), inv);
        equal(inventory.step(inv, 'нет-такого', 1), inv);
    });

    it('два предмета, заведённые в одну миллисекунду, получают разные идентификаторы', () => {
        const inv = с();
        const ids = inv.items.map((i) => i.id);

        equal(new Set(ids).size, ids.length, 'иначе правка одной резинки правила бы другую');
    });

    it('штук по видам считается отдельно', () => {
        const inv = с();

        equal(inventory.pieces(inv, 'tube'), 10);
        equal(inventory.pieces(inv, 'loop'), 1);
        equal(inventory.pieces(inv), 11);
    });
});

describe('Наборы', () => {

    function связка() {
        const inv = с();

        return inventory.addBundle(inv, {
            name: 'Связка',
            parts: ['yellow', 'red', 'green', 'blue'].map((c) => ({ item: id(inv, c), count: 1 }))
        }, NOW);
    }

    it('набор собирается один раз и хранит части со штуками', () => {
        const { inventory: inv, id: bid } = связка();
        const набор = inv.bundles.find((b) => b.id === bid);

        equal(набор.name, 'Связка');
        equal(набор.parts.length, 4);
        equal(набор.parts.every((p) => p.count === 1), true);
    });

    it('набор без названия не заводится', () => {
        assert(inventory.addBundle(с(), { name: '  ', parts: [] }, NOW) === null);
    });

    it('одна и та же часть, названная дважды, — одна часть с двумя штуками', () => {
        const inv = с();
        const красная = id(inv, 'red');
        const { inventory: после } = inventory.addBundle(inv, { name: 'Две красных', parts: [{ item: красная, count: 1 }, { item: красная, count: 1 }] }, NOW);

        equal(после.bundles[0].parts, [{ item: красная, count: 2 }]);
    });

    it('часть, которой нет среди предметов, в набор не попадает', () => {
        const { inventory: после } = inventory.addBundle(с(), { name: 'X', parts: [{ item: 'нет', count: 1 }] }, NOW);

        equal(после.bundles[0].parts, []);
    });

    it('убранный предмет уходит и из наборов: ссылка на ушедшее — ошибка', () => {
        const { inventory: inv } = связка();
        const жёлтая = id(inv, 'yellow');
        const после = inventory.remove(inv, жёлтая);

        equal(после.items.some((i) => i.id === жёлтая), false);
        equal(после.bundles[0].parts.some((p) => p.item === жёлтая), false);
        equal(после.bundles[0].parts.length, 3);
    });

    it('набор говорит, когда в наличии стало меньше, чем в нём нужно', () => {
        const { inventory: inv, id: bid } = связка();
        const красная = id(inv, 'red');

        equal(inventory.short(inv, inv.bundles[0]), [], 'у каждой резинки по две, в связке по одной');

        const меньше = inventory.update(inv, красная, { total: 0 });
        equal(inventory.short(меньше, меньше.bundles.find((b) => b.id === bid)), [{ id: красная, need: 1, have: 0 }]);
    });

    it('вес набора — сумма, и только когда известен вес каждой части', () => {
        const { inventory: inv } = связка();

        const полный = inventory.kg(inv, inv.bundles[0]);
        equal(полный.kg, 20);
        equal(полный.complete, true);

        const без = inventory.update(inv, id(inv, 'green'), { kg: null });
        const частичный = inventory.kg(без, без.bundles[0]);

        equal(частичный.kg, 14.5, 'известное складывается');
        equal(частичный.complete, false, 'но сумма с неизвестным слагаемым — не вес набора');
    });

    it('вес учитывает штуки в наборе', () => {
        const inv = с();
        const { inventory: после } = inventory.addBundle(inv, { name: 'Две жёлтых', parts: [{ item: id(inv, 'yellow'), count: 2 }] }, NOW);

        equal(inventory.kg(после, после.bundles[0]).kg, 5);
    });

    it('пустой набор не имеет веса', () => {
        const { inventory: после } = inventory.addBundle(с(), { name: 'Пока пуст', parts: [] }, NOW);

        equal(inventory.kg(после, после.bundles[0]).complete, false);
    });

    it('правка набора меняет название и состав, а пустое название не стирает старое', () => {
        const { inventory: inv, id: bid } = связка();
        const после = inventory.updateBundle(inv, bid, { name: '', parts: [{ item: id(inv, 'black'), count: 1 }] });

        equal(после.bundles[0].name, 'Связка');
        equal(после.bundles[0].parts.length, 1);
    });

    it('набор удаляется, предметы остаются', () => {
        const { inventory: inv, id: bid } = связка();
        const после = inventory.removeBundle(inv, bid);

        equal(после.bundles, []);
        equal(после.items.length, inv.items.length);
    });
});

describe('Резинки по цветам одним нажатием', () => {

    it('предлагает только то, чего ещё нет', () => {
        equal(inventory.missingPreset(inventory.normalize(null)), ['yellow', 'red', 'green', 'blue', 'black']);
        equal(inventory.missingPreset(с()), [], 'все пять трубчатых уже заведены');
    });

    it('замкнутая резинка того же цвета трубчатой не заменяет', () => {
        const inv = inventory.add(inventory.normalize(null), { kind: 'loop', color: 'yellow', total: 1 }, NOW).inventory;

        assert(inventory.missingPreset(inv).includes('yellow'));
    });
});

describe('Испорченная запись', () => {

    it('приведённое к норме переживает мусор вместо списков', () => {
        equal(inventory.normalize({ items: 'нет', bundles: 5 }), { items: [], bundles: [] });
        equal(inventory.normalize([1, 2]), { items: [], bundles: [] });
        equal(inventory.normalize('строка'), { items: [], bundles: [] });
    });

    it('предмет с неизвестным видом и цветом остаётся «другим» без цвета', () => {
        const inv = inventory.normalize({ items: [{ id: 'a', kind: 'ядро', color: 'фиолетовый', name: 'шар', total: 1 }] });

        equal(inv.items[0].kind, 'other');
        equal(inv.items[0].color, '');
    });

    it('повторяющиеся идентификаторы разводятся, а не склеиваются', () => {
        const inv = inventory.normalize({ items: [{ id: 'a', name: 'раз', total: 1 }, { id: 'a', name: 'два', total: 2 }] });

        equal(inv.items.length, 2);
        assert(inv.items[0].id !== inv.items[1].id);
    });

    it('набор ссылается только на живые предметы и положительные штуки', () => {
        const inv = inventory.normalize({
            items: [{ id: 'a', name: 'раз', total: 1 }],
            bundles: [{ id: 'b', name: 'Н', parts: [{ item: 'a', count: 0 }, { item: 'a', count: 2 }, { item: 'зря', count: 1 }, 'мусор'] }]
        });

        equal(inv.bundles[0].parts, [{ item: 'a', count: 2 }]);
    });

    it('предметов и наборов не больше потолка', () => {
        const много = { items: Array.from({ length: 200 }, (_, n) => ({ id: `i${n}`, name: `п${n}`, total: 1 })) };

        equal(inventory.normalize(много).items.length, LIMITS.items);
    });

    it('длинное название обрезается, чтобы настройка не раздувалась', () => {
        const inv = inventory.normalize({ items: [{ id: 'a', name: 'я'.repeat(500), total: 1 }] });

        equal(inv.items[0].name.length, LIMITS.name);
    });

    it('после добавления в полный инвентарь ничего не теряется и не растёт', () => {
        const полный = { items: Array.from({ length: LIMITS.items }, (_, n) => ({ id: `i${n}`, name: `п${n}`, total: 1 })) };

        assert(inventory.add(полный, { name: 'ещё', total: 1 }, NOW) === null);
    });
});

describe('Для сводки тренеру', () => {

    const слова = {
        tube: 'Резинки трубчатые', loop: 'Резинки замкнутые', weight: 'Веса', other: 'Другое', bundles: 'Наборы', kg: 'кг',
        colors: { yellow: 'жёлтая', red: 'красная', green: 'зелёная', blue: 'синяя', black: 'чёрная' }
    };

    it('пустой инвентарь молчит', () => {
        equal(inventory.describe(inventory.normalize(null), слова), []);
    });

    it('предметы по видам, со штуками и оценкой килограммов, цвет вместо названия', () => {
        const строки = inventory.describe(с(), слова);

        equal(строки[0], 'Резинки трубчатые: жёлтая × 2 (≈ 2,5 кг), красная × 2 (≈ 4,5 кг), зелёная × 2 (≈ 5,5 кг), синяя × 2 (≈ 7,5 кг), чёрная × 2 (≈ 13,5 кг)');
        equal(строки[1], 'Резинки замкнутые: чёрная (ноги) × 1 (≈ 20 кг)');
    });

    it('предмет без оценки килограммов называется без скобок', () => {
        const inv = inventory.add(inventory.normalize(null), { kind: 'tube', color: 'red', total: 1 }, NOW).inventory;

        equal(inventory.describe(inv, слова), ['Резинки трубчатые: красная × 1']);
    });

    /*
     * Десятичный разделитель — дело языка, а ядро языка не знает: число для
     * подписи ему отдаёт вызывающий. Иначе английская сводка тренеру писала бы
     * «2,5 kg» — запятую среди точек остальных чисел.
     */
    it('дробь пишется так, как её отдаёт вызывающий, а по умолчанию — запятой', () => {
        const inv = inventory.add(inventory.normalize(null), { kind: 'tube', color: 'red', total: 1, kg: 4.5 }, NOW).inventory;

        equal(inventory.describe(inv, слова)[0], 'Резинки трубчатые: красная × 1 (≈ 4,5 кг)');
        equal(inventory.describe(inv, { ...слова, number: String })[0], 'Резинки трубчатые: красная × 1 (≈ 4.5 кг)');
    });

    it('набор называется составом: «связка = жёлтая + красная…»', () => {
        const inv = с();
        const { inventory: после } = inventory.addBundle(inv, {
            name: 'связка',
            parts: [{ item: id(inv, 'yellow'), count: 1 }, { item: id(inv, 'red'), count: 2 }]
        }, NOW);

        const строки = inventory.describe(после, слова);

        equal(строки[строки.length - 1], 'Наборы: связка = жёлтая + красная × 2');
    });
});
