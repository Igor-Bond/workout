/**
 * Экран «Инвентарь»: от нажатия до записи (§69 ТЗ, Р-266).
 *
 * Ядро проверено отдельно (inventory.test.js). Здесь — то, что ядро знать не
 * может: что человек видит, что нажимает, куда это ложится, едет ли в облако и
 * в сводку и переведено ли это на другие языки.
 *
 * Окна заменяются заготовленным ответом, как в проверках перевода окон: настоящее
 * окно ждёт человека, а нам нужно знать, что экран сделает с его ответом.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dialog } from '../../js/core/dialog.js';
import { dbService } from '../../js/services/db.js';
import { backup } from '../../js/services/backup.js';
import { merge, SYNCED_SETTINGS } from '../../js/core/merge.js';
import { сводкаДела } from '../../js/services/dossier.js';
import { inventoryScreen, currentInventory, INVENTORY_KEY } from '../../js/modules/inventory.js';
import { athleteScreen, ATHLETE_KEY } from '../../js/modules/athlete.js';
import { program } from '../../js/modules/program.js';
import { inventory } from '../../js/core/inventory.js';
import { seed, screen, press, text, hasAction } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';
import { watchDialogs } from '../helpers/dialogs.js';

/** Подменить окна заготовленными ответами на время тела. */
async function сОтветами(ответы, тело) {
    const было = { form: dialog.form, confirm: dialog.confirm };
    const очередь = [...(ответы.form || [])];

    dialog.form = () => Promise.resolve(очередь.length ? очередь.shift() : null);
    dialog.confirm = () => Promise.resolve(ответы.confirm ?? false);

    try {
        await тело();
    } finally {
        Object.assign(dialog, было);
    }
}

async function очистить() {
    await dbService.setSetting(INVENTORY_KEY, null);
    await dbService.setSetting(ATHLETE_KEY, null);
}

const предмет = (inv, color) => inv.items.find((i) => i.color === color);

async function сПятьюРезинками() {
    await press('inv-preset');
    return currentInventory();
}

describe('Экран: инвентарь', () => {

    it('на пустой базе не пустует, а объясняет и предлагает начать', async () => {
        await seed();
        await очистить();

        const view = await screen(inventoryScreen);

        assert(text(view).includes('Пока ничего не заведено'), 'сказано, что пусто');
        assert(hasAction(view, 'inv-preset'), 'резинки по цветам одним нажатием');
        assert(hasAction(view, 'inv-add'), 'и по одному');
        assert(!hasAction(view, 'inv-bundle-add'), 'набор из ничего не собрать');
        assert(text(view).includes('Сначала заведите предметы'), 'и сказано почему');
    });

    it('«резинки по цветам» заводит пять трубчатых по одной штуке, а кнопка потом исчезает', async () => {
        await seed();
        await очистить();

        const inv = await сПятьюРезинками();

        equal(inv.items.length, 5);
        equal(inv.items.every((i) => i.kind === 'tube' && i.total === 1 && i.kg === null), true,
            'килограммы человек не называл — приложение их не выдумывает');

        const view = await screen(inventoryScreen);

        assert(!hasAction(view, 'inv-preset'), 'второй раз нажимать нечего: двойников не будет');
        assert(hasAction(view, 'inv-bundle-add'), 'теперь набор собрать есть из чего');
    });

    it('шаги «−» и «＋» правят количество и не уводят ниже нуля', async () => {
        await seed();
        await очистить();

        let inv = await сПятьюРезинками();
        const жёлтая = предмет(inv, 'yellow');

        await press('inv-step', { id: жёлтая.id, delta: '1' });
        equal(предмет(await currentInventory(), 'yellow').total, 2);

        await press('inv-step', { id: жёлтая.id, delta: '-1' });
        await press('inv-step', { id: жёлтая.id, delta: '-1' });
        await press('inv-step', { id: жёлтая.id, delta: '-1' });

        equal(предмет(await currentInventory(), 'yellow').total, 0, 'ниже нуля не бывает');
    });

    it('строка предмета: цветная точка, название-кнопка, оценка килограммов и счёт с подписями для читалки', async () => {
        await seed();
        await очистить();

        const добавлено = inventory.add(null, { kind: 'tube', color: 'yellow', total: 2, kg: 2.5 });
        await dbService.setSetting(INVENTORY_KEY, добавлено.inventory);

        const view = await screen(inventoryScreen);
        const строка = view.querySelector('.gear-row');

        assert(строка.querySelector('.gear-dot.gear-yellow'), 'точка цвета');
        assert(строка.querySelector('[data-action="inv-edit"]'), 'название открывает правку');
        assert(text(строка).includes('жёлтая'), 'цвет назван и словом: одной точке доверять нельзя');
        assert(text(строка).includes('≈ 2,5 кг'), 'оценка с «≈»: это не замер');
        assert(text(строка).includes('всего 2'));

        const подписи = [...строка.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || text(b));
        assert(подписи.every(Boolean) && подписи.some((п) => п.includes('Больше')), `у кнопок есть имена: ${подписи.join(' | ')}`);
    });

    it('предмет заводится из окна: вид, название, цвет, штуки и килограммы', async () => {
        await seed();
        await очистить();

        await сОтветами({ form: [{ kind: 'weight', name: 'гиря', color: '', total: 1, kg: '16' }] }, async () => {
            await press('inv-add');
        });

        const [гиря] = (await currentInventory()).items;

        equal(гиря.kind, 'weight');
        equal(гиря.name, 'гиря');
        equal(гиря.kg, 16);
    });

    it('запятая в килограммах принимается, а пустое поле значит «не знаю», а не ноль', async () => {
        await seed();
        await очистить();

        await сОтветами({ form: [
            { kind: 'tube', name: '', color: 'red', total: 2, kg: '4,5' },
            { kind: 'tube', name: '', color: 'green', total: 2, kg: '' }
        ] }, async () => {
            await press('inv-add');
            await press('inv-add');
        });

        const inv = await currentInventory();

        equal(предмет(inv, 'red').kg, 4.5);
        equal(предмет(inv, 'green').kg, null, 'пусто — не знаю: ноль выдал бы себя за вес');
    });

    it('предмет без названия и без цвета не заводится', async () => {
        await seed();
        await очистить();

        await сОтветами({ form: [{ kind: 'other', name: '  ', color: '', total: 1, kg: '' }] }, async () => {
            await press('inv-add');
        });

        equal((await currentInventory()).items.length, 0);
    });

    it('отказ от окна ничего не пишет', async () => {
        await seed();
        await очистить();

        await сОтветами({ form: [null] }, async () => { await press('inv-add'); });

        equal((await currentInventory()).items.length, 0);
        equal(await dbService.getSetting(INVENTORY_KEY, null), null, 'не записана даже пустая настройка');
    });

    it('правка меняет предмет, а «Удалить» в окне спрашивает и убирает его из наборов', async () => {
        await seed();
        await очистить();

        let inv = await сПятьюРезинками();
        const красная = предмет(inv, 'red');

        await сОтветами({ form: [{ kind: 'tube', name: 'красная', color: 'red', total: 2, kg: '4,5' }] }, async () => {
            await press('inv-edit', { id: красная.id });
        });

        inv = await currentInventory();
        equal(предмет(inv, 'red').total, 2);
        equal(предмет(inv, 'red').name, 'красная');

        // Набор с красной, затем удаление красной
        await dbService.setSetting(INVENTORY_KEY, inventory.addBundle(inv, { name: 'н', parts: [{ item: красная.id, count: 1 }] }).inventory);

        await сОтветами({ form: [{ extra: 'extra' }], confirm: false }, async () => { await press('inv-edit', { id: красная.id }); });
        assert(предмет(await currentInventory(), 'red'), 'без согласия предмет остался');

        await сОтветами({ form: [{ extra: 'extra' }], confirm: true }, async () => { await press('inv-edit', { id: красная.id }); });

        inv = await currentInventory();
        assert(!предмет(inv, 'red'), 'предмет ушёл');
        equal(inv.bundles[0].parts.length, 0, 'и из набора тоже');
    });
});

describe('Экран: наборы', () => {

    async function связка() {
        const inv = await сПятьюРезинками();
        const ответ = { name: 'связка' };

        // Поля частей идут по порядку предметов: жёлтая, красная, зелёная, синяя, чёрная
        inv.items.forEach((_, n) => { ответ[`part-${n}`] = n < 4 ? 1 : 0; });

        await сОтветами({ form: [ответ] }, async () => { await press('inv-bundle-add'); });

        return currentInventory();
    }

    it('связка собирается одним окном из четырёх цифр', async () => {
        await seed();
        await очистить();

        const inv = await связка();

        equal(inv.bundles.length, 1);
        equal(inv.bundles[0].name, 'связка');
        equal(inv.bundles[0].parts.length, 4);
    });

    it('частей в наборе не больше, чем всего: лишнее срезается', async () => {
        await seed();
        await очистить();

        const inv = await сПятьюРезинками();
        const ответ = { name: 'жадный' };
        inv.items.forEach((_, n) => { ответ[`part-${n}`] = n === 0 ? 5 : 0; });

        await сОтветами({ form: [ответ] }, async () => { await press('inv-bundle-add'); });

        equal((await currentInventory()).bundles[0].parts[0].count, 1, 'у человека одна жёлтая — больше в набор не положить');
    });

    it('вес набора показан, когда известен у всех частей, и честно не показан, когда нет', async () => {
        await seed();
        await очистить();

        let inv = await связка();

        let view = await screen(inventoryScreen);
        assert(text(view).includes('вес известен не у всех частей'), 'килограммов не задано — сумму не выдумывает');
        assert(!text(view).includes('≈ 0'), 'и нуль вместо неизвестного не рисует');

        for (const [color, kg] of [['yellow', 2.5], ['red', 4.5], ['green', 5.5], ['blue', 7.5]]) {
            inv = inventory.update(inv, предмет(inv, color).id, { kg });
        }

        await dbService.setSetting(INVENTORY_KEY, inv);

        view = await screen(inventoryScreen);
        assert(text(view).includes('≈ 20 кг'), `вес связки: ${text(view).slice(0, 300)}`);
    });

    it('набор говорит, что чего-то не хватает, когда «всего» уменьшили', async () => {
        await seed();
        await очистить();

        let inv = await связка();
        const красная = предмет(inv, 'red');

        let view = await screen(inventoryScreen);
        assert(!text(view).includes('Не хватает'), 'пока всего хватает — молчит');

        inv = inventory.update(inv, красная.id, { total: 0 });
        await dbService.setSetting(INVENTORY_KEY, inv);

        view = await screen(inventoryScreen);
        assert(text(view).includes('Не хватает: красная — в наборе 1, в наличии 0'), text(view).slice(0, 400));
    });

    it('удаление набора спрашивает, а предметы остаются', async () => {
        await seed();
        await очистить();

        const inv = await связка();

        await сОтветами({ confirm: false }, async () => { await press('inv-bundle-drop', { id: inv.bundles[0].id }); });
        equal((await currentInventory()).bundles.length, 1, 'без согласия набор остался');

        await сОтветами({ confirm: true }, async () => { await press('inv-bundle-drop', { id: inv.bundles[0].id }); });

        const после = await currentInventory();
        equal(после.bundles.length, 0);
        equal(после.items.length, 5, 'резинки на месте: пропало только общее имя');
    });

    it('правка состава набора сохраняет название, а нулевая часть выходит из набора', async () => {
        await seed();
        await очистить();

        const inv = await связка();
        const ответ = { name: 'связка' };
        inv.items.forEach((_, n) => { ответ[`part-${n}`] = n === 0 ? 1 : 0; });

        await сОтветами({ form: [ответ] }, async () => { await press('inv-bundle-edit', { id: inv.bundles[0].id }); });

        const после = await currentInventory();
        equal(после.bundles[0].parts.length, 1);
        equal(после.bundles[0].name, 'связка');
    });
});

describe('Инвентарь: дороги к экрану и от него', () => {

    it('«О себе» ведёт к предметам и наборам, слова остаются', async () => {
        await seed();
        await очистить();
        await dbService.setSetting(ATHLETE_KEY, { equipment: ['резинки', 'коврик'], limits: [] });

        const view = await screen(athleteScreen);
        const куда = [...view.querySelectorAll('[data-action="nav"]')].map((b) => b.dataset.screen);

        assert(куда.includes('inventory'), 'дорога есть');
        assert(text(view).includes('резинки') && text(view).includes('коврик'), 'написанное словами никуда не делось');
    });

    it('в «Программе и тренере» есть строка «Инвентарь»', async () => {
        await seed();

        const view = await screen(program);
        const куда = [...view.querySelectorAll('[data-action="nav"]')].map((b) => b.dataset.screen);

        assert(куда.includes('inventory'), `дороги: ${куда.join(', ')}`);
    });

    it('слова из профиля видны на экране инвентаря: их не потерять из виду', async () => {
        await seed();
        await очистить();
        await dbService.setSetting(ATHLETE_KEY, { equipment: ['турник нет'], limits: [] });

        const view = await screen(inventoryScreen);

        assert(text(view).includes('В профиле словами: турник нет'), text(view).slice(0, 300));
    });
});

describe('Инвентарь: облако, копия, сводка', () => {

    async function наполнить() {
        let inv = inventory.add(null, { kind: 'tube', color: 'yellow', total: 2, kg: 2.5 }, 1000).inventory;
        inv = inventory.add(inv, { kind: 'weight', name: 'гиря', total: 1, kg: 16 }, 2000).inventory;

        const жёлтая = inv.items[0].id;
        inv = inventory.addBundle(inv, { name: 'связка', parts: [{ item: жёлтая, count: 1 }] }, 3000).inventory;

        await dbService.setSetting(INVENTORY_KEY, inv);

        return inv;
    }

    it('ключ едет в облако: без этого на втором устройстве связки не будет', async () => {
        assert(SYNCED_SETTINGS.includes(INVENTORY_KEY), 'инвентарь в белом списке настроек');
    });

    it('запись получает метку времени, по которой обмен решает, чья свежее', async () => {
        await seed();
        await наполнить();

        const строка = await dbService.getSettingRow(INVENTORY_KEY);

        assert(Number.isFinite(строка.updatedAt) && строка.updatedAt > 0, 'без метки запись для обмена невидима');
    });

    it('переживает полный оборот копии: предметы, наборы и ссылки между ними', async () => {
        await seed();
        const было = await наполнить();

        const файл = JSON.stringify(await backup.collect());

        await dbService.wipe();
        await backup.restore(JSON.parse(файл), { mode: 'replace' });

        const стало = await currentInventory();

        equal(стало.items.length, было.items.length);
        equal(стало.bundles[0].name, 'связка');
        equal(стало.bundles[0].parts[0].item, было.items[0].id, 'ссылка набора на предмет сохранилась');
    });

    it('испорченное из облака приводится к норме, а не роняет экран', async () => {
        await seed();
        await dbService.setSetting(INVENTORY_KEY, { items: 'мусор', bundles: [{ parts: 5 }] });

        const view = await screen(inventoryScreen);

        assert(text(view).includes('Пока ничего не заведено'));
    });

    it('в сводку для тренера уходят предметы со штуками и килограммами и наборы составом', async () => {
        await seed();
        await наполнить();

        const сводка = await сводкаДела({ withRequest: false });

        assert(сводка.includes('Трубчатые резинки: жёлтая × 2 (≈ 2,5 кг)'), сводка.slice(0, 600));
        assert(сводка.includes('Веса и утяжелители: гиря × 1 (≈ 16 кг)'));
        assert(сводка.includes('Наборы: связка = жёлтая'));
    });

    it('пустой инвентарь в сводку не лезет', async () => {
        await seed();
        await очистить();

        const сводка = await сводкаДела({ withRequest: false });

        assert(!сводка.includes('Трубчатые резинки'));
        assert(!сводка.includes('Наборы:'));
    });

    it('слияние берёт свежее: на втором устройстве победит позднее правленное', () => {
        const старое = { key: INVENTORY_KEY, value: { items: [] }, updatedAt: 1000 };
        const новое = { key: INVENTORY_KEY, value: { items: [{ id: 'a', name: 'x' }] }, updatedAt: 2000 };

        equal(merge.resolve(старое, новое), 'take-remote');
        equal(merge.resolve(новое, старое), 'keep-local');
    });
});

describe('Инвентарь: языки и вёрстка', () => {

    async function наполнено() {
        let inv = inventory.normalize(null);

        for (const [color, kg] of [['yellow', 2.5], ['red', 4.5], ['green', 5.5], ['blue', 7.5]]) {
            inv = inventory.add(inv, { kind: 'tube', color, total: 2, kg }, 1000).inventory;
        }

        inv = inventory.add(inv, { kind: 'loop', color: 'white', total: 1 }, 2000).inventory;
        inv = inventory.add(inv, { kind: 'weight', color: '', name: 'Kettlebell', total: 1, kg: 16 }, 3000).inventory;
        inv = inventory.add(inv, { kind: 'other', color: '', name: 'Mat', total: 1 }, 4000).inventory;

        inv = inventory.addBundle(inv, {
            name: 'Bundle',
            parts: inv.items.slice(0, 4).map((i) => ({ item: i.id, count: 1 }))
        }, 5000).inventory;

        // Одной части не хватает — чтобы и строка о нехватке попала в проверку языка
        inv = inventory.update(inv, inv.items[1].id, { total: 0 });

        await dbService.setSetting(INVENTORY_KEY, inv);
    }

    for (const lang of TARGETS) {
        it(`экран на «${lang}» переведён целиком, и с предметами тоже`, async () => {
            await seed({ name: 'Bench press', kind: 'weight', group: 'Chest' });
            await dbService.setSetting(ATHLETE_KEY, { equipment: ['bands'], limits: [] });

            const остатки = [];

            await inLang(lang, async () => {
                const пустой = leftovers(await screen(inventoryScreen));
                if (пустой.length) остатки.push(`пустой: ${пустой.slice(0, 5).join(' · ')}`);

                await наполнено();

                const полный = leftovers(await screen(inventoryScreen));
                if (полный.length) остатки.push(`с предметами: ${полный.slice(0, 5).join(' · ')}`);
            });

            await dbService.setSetting(INVENTORY_KEY, null);

            assert(остатки.length === 0, `не переведено:\n${остатки.join('\n')}`);
        });
    }

    it('окна предмета и набора, удаления и пресет переведены', async () => {
        await seed({ name: 'Bench press', kind: 'weight', group: 'Chest' });
        await наполнено();

        const inv = await currentInventory();
        const остатки = [];

        for (const lang of TARGETS) {
            await inLang(lang, async () => {
                const найдено = await watchDialogs(async () => {
                    await press('inv-add');
                    await press('inv-edit', { id: inv.items[0].id });
                    await press('inv-bundle-add');
                    await press('inv-bundle-edit', { id: inv.bundles[0].id });
                    await press('inv-bundle-drop', { id: inv.bundles[0].id });
                });

                if (найдено.length) остатки.push(`${lang}: ${найдено.slice(0, 6).join(' · ')}`);
            });
        }

        await dbService.setSetting(INVENTORY_KEY, null);

        assert(остатки.length === 0, `не переведено в окнах:\n${остатки.join('\n')}`);
    });

    it('сводка тренеру тоже говорит на языке интерфейса', async () => {
        await seed({ name: 'Bench press', kind: 'weight', group: 'Chest' });
        await наполнено();

        await inLang('en', async () => {
            const сводка = await сводкаДела({ withRequest: false });

            assert(сводка.includes('Tube bands: yellow × 2 (≈ 2.5 kg)'), `точка, а не запятая: ${сводка.slice(0, 700)}`);
            assert(сводка.includes('Sets: Bundle = '), 'набор назван по-английски');
        });

        await dbService.setSetting(INVENTORY_KEY, null);
    });
});
