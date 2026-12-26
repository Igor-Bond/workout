/**
 * Наборы зарядки и основной из них (§73, Р-277).
 *
 * Владелец завёл гирю и захотел несколько зарядок: обычную, с гирей, без
 * сгибаний по воскресеньям. Плашка «Зарядка» на главной должна запускать ту,
 * что выбрана основной, а не гадать по истории: два набора давали две плашки.
 */

import { describe, it, equal, assert } from '../runner.js';
import { screen, text, hasAction, press, seed, workout } from '../helpers/dom.js';
import { warmup, MAIN_KEY, KETTLEBELL } from '../../js/core/warmup.js';
import { searchKey } from '../../js/core/search.js';
import { warmupsScreen } from '../../js/modules/warmups.js';
import { home } from '../../js/modules/home.js';
import { dbService } from '../../js/services/db.js';
import { dialog } from '../../js/core/dialog.js';
import { i18n, t } from '../../js/core/i18n.js';
import { SYNCED_SETTINGS } from '../../js/core/merge.js';

const DAY = 86400000;
const has = (node, part) => text(node).includes(part);

const набор = (name, exercises, type = 'Зарядка') => dbService.saveTemplate({
    name,
    type,
    items: exercises.map((e) => ({ exerciseId: e.id, plannedSets: 1, targetReps: 20, weight: 0 }))
});

/** Подменить окно ввода заготовленным ответом на время тела. */
async function сОтветом(values, тело) {
    const было = dialog.form;
    const показано = [];

    dialog.form = (options) => { показано.push(options); return Promise.resolve(values); };

    try {
        await тело(показано);
    } finally {
        dialog.form = было;
    }
}

/** Адрес возвращается на место: действия переходят на экран правки. */
async function безПерехода(тело) {
    const былХеш = location.hash;

    try {
        await тело();
    } finally {
        location.hash = былХеш;
    }
}

async function два() {
    await seed({ name: 'Пресс', kind: 'reps', group: 'Пресс' });

    const [пресс] = await dbService.listExercises();
    const отжимания = await dbService.createExercise({ name: 'Отжимания', kind: 'reps', group: 'Грудь' });

    return { пресс, отжимания };
}

describe('Наборы зарядки: ядро', () => {

    const tpl = (id, name, type = 'Зарядка') => ({ id, name, type, items: [] });

    it('наборами считаются шаблоны типа «Зарядка», по имени', () => {
        const список = [tpl('a', 'Яркая'), tpl('b', 'Силовой день', 'Силовая'), tpl('c', 'Бодрая')];

        equal(warmup.sets(список).map((s) => s.id), ['c', 'a']);
    });

    it('основной — выбранный, пока он жив и остаётся зарядкой', () => {
        const список = [tpl('a', 'Обычная'), tpl('b', 'С гирей')];

        equal(warmup.main(список, 'b').id, 'b');
    });

    it('единственный набор основной сам, из нескольких без выбора — никакой', () => {
        equal(warmup.main([tpl('a', 'Обычная')], null).id, 'a');
        equal(warmup.main([tpl('a', 'Обычная'), tpl('b', 'С гирей')], null), null);
        equal(warmup.main([], null), null);
    });

    it('выбранный, но удалённый или ставший другим типом, основным не остаётся', () => {
        // Удалённого в списке нет вовсе: жив один набор — он и основной
        equal(warmup.main([tpl('a', 'Обычная')], 'удалённый').id, 'a');

        // Был зарядкой, стал силовой: из двух оставшихся без выбора не угадать
        const список = [tpl('a', 'Обычная'), tpl('b', 'С гирей'), tpl('c', 'Бывшая', 'Силовая')];

        equal(warmup.main(список, 'c'), null);
    });

    it('состав набора — из фактически сделанных подходов', () => {
        const items = warmup.itemsFromSets([
            { exerciseId: 'x', reps: 65, weight: 0 },
            { exerciseId: 'y', reps: 55, weight: 0 },
            { exerciseId: 'y', reps: 50, weight: 0 },
            { exerciseId: 'z', reps: 12, weight: 16 }
        ]);

        equal(items, [
            { exerciseId: 'x', plannedSets: 1, targetReps: 65, weight: 0 },
            { exerciseId: 'y', plannedSets: 2, targetReps: 55, weight: 0 },
            { exerciseId: 'z', plannedSets: 1, targetReps: 12, weight: 16 }
        ]);
    });

    it('тот же состав в другом порядке — тот же состав', () => {
        const список = [{ id: 'a', name: 'Обычная', type: 'Зарядка', items: [{ exerciseId: 'x' }, { exerciseId: 'y' }] }];

        assert(warmup.hasComposition(список, [{ exerciseId: 'y' }, { exerciseId: 'x' }]));
        assert(!warmup.hasComposition(список, [{ exerciseId: 'x' }]));
        assert(!warmup.hasComposition(список, [{ exerciseId: 'x' }, { exerciseId: 'y' }, { exerciseId: 'z' }]));
    });

    it('состав силового шаблона набором не считается', () => {
        const список = [{ id: 'a', name: 'Силовой', type: 'Силовая', items: [{ exerciseId: 'x' }] }];

        assert(!warmup.hasComposition(список, [{ exerciseId: 'x' }]));
    });

    it('последняя зарядка — по времени, а не по порядку в списке; недоделанная и чужого типа не в счёт', () => {
        const список = [
            { id: '1', type: 'Зарядка', status: 'done', startedAt: 100 },
            { id: '2', type: 'Зарядка', status: 'done', startedAt: 300 },
            { id: '3', type: 'Зарядка', status: 'active', startedAt: 900 },
            { id: '4', type: 'Силовая', status: 'done', startedAt: 800 }
        ];

        equal(warmup.lastDone(список).id, '2');
        equal(warmup.lastDone([]), null);
    });

    it('сколько дней назад была зарядка — календарных: вчерашним вечером это уже «вчера»', () => {
        const сейчас = new Date(2026, 11, 28, 7, 0).getTime();
        const вчераВечером = new Date(2026, 11, 27, 21, 30).getTime();
        const сегодняРано = new Date(2026, 11, 28, 6, 10).getTime();

        equal(warmup.daysSince([{ type: 'Зарядка', status: 'done', startedAt: вчераВечером }], сейчас), 1);
        equal(warmup.daysSince([{ type: 'Зарядка', status: 'done', startedAt: сегодняРано }], сейчас), 0);
        equal(warmup.daysSince([], сейчас), null);
    });

    it('основной набор едет между устройствами: без этого выбранное на телефоне не появится на компьютере', () => {
        assert(SYNCED_SETTINGS.includes(MAIN_KEY));
    });
});

describe('Наборы зарядки: экран «Зарядки»', () => {

    it('на пустой базе объясняет и предлагает создать набор', async () => {
        await seed();

        const view = await screen(warmupsScreen);

        assert(has(view, 'Наборов зарядки пока нет'));
        assert(hasAction(view, 'wm-new'));
        assert(!hasAction(view, 'wm-save-last'), 'сохранять нечего: зарядок в истории нет');
    });

    it('в истории есть зарядка, а наборов нет — предлагает сохранить её одним нажатием', async () => {
        const { пресс } = await два();

        await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - DAY });

        const view = await screen(warmupsScreen);

        assert(hasAction(view, 'wm-save-last'));
    });

    it('сохранение кладёт набор типа «Зарядка» с её составом и делает его основным', async () => {
        const { пресс } = await два();

        await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - DAY });

        await сОтветом({ name: 'Обычная' }, async (показано) => {
            await press('wm-save-last');

            equal(показано[0].fields[0].value, 'Обычная', 'название подставлено, набирать не нужно');
        });

        const [сохранён] = await dbService.listTemplates();

        equal([сохранён.name, сохранён.type], ['Обычная', 'Зарядка']);
        equal(сохранён.items, [{ exerciseId: пресс.id, plannedSets: 1, targetReps: 50, weight: 0 }]);
        equal(await dbService.getSetting(MAIN_KEY, null), сохранён.id);

        const view = await screen(warmupsScreen);

        assert(has(view, 'Основной'));
        assert(!hasAction(view, 'wm-save-last'), 'тот же состав второй раз не предлагается');
    });

    it('отказ в окне названия ничего не сохраняет', async () => {
        const { пресс } = await два();

        await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - DAY });
        await сОтветом(null, () => press('wm-save-last'));

        equal(await dbService.listTemplates(), []);
        equal(await dbService.getSetting(MAIN_KEY, null), null);
    });

    it('второй набор не отбирает у первого звание основного', async () => {
        const { пресс, отжимания } = await два();

        await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - 2 * DAY });
        await сОтветом({ name: 'Обычная' }, () => press('wm-save-last'));
        await workout(отжимания, [[65, 0]], { type: 'Зарядка', at: Date.now() - DAY });
        await сОтветом({ name: 'С отжиманиями' }, () => press('wm-save-last'));

        const имена = (await dbService.listTemplates()).map((x) => x.name);
        const основной = (await dbService.listTemplates()).find((x) => x.name === 'Обычная');

        equal(имена.sort(), ['Обычная', 'С отжиманиями']);
        equal(await dbService.getSetting(MAIN_KEY, null), основной.id);
    });

    it('у основного метка, у остальных кнопка «Сделать основным», и она работает', async () => {
        const { пресс, отжимания } = await два();
        const а = await набор('Обычная', [пресс]);
        const б = await набор('С гирей', [пресс, отжимания]);

        await dbService.setSetting(MAIN_KEY, а.id);

        let view = await screen(warmupsScreen);

        equal(view.querySelectorAll('[data-action="wm-main"]').length, 1);
        assert(view.querySelector(`[data-action="wm-main"][data-id="${б.id}"]`), 'кнопка — у неосновного');
        assert(!view.querySelector(`[data-action="wm-main"][data-id="${а.id}"]`), 'у основного её нет');

        await press('wm-main', { id: б.id });

        equal(await dbService.getSetting(MAIN_KEY, null), б.id);

        view = await screen(warmupsScreen);
        assert(view.querySelector(`[data-action="wm-main"][data-id="${а.id}"]`), 'теперь кнопка у бывшего основного');
    });

    it('в списке только зарядки: вечерние шаблоны сюда не попадают', async () => {
        const { пресс } = await два();

        await набор('Обычная', [пресс]);
        await набор('Грудь и трицепс', [пресс], 'Силовая');

        const view = await screen(warmupsScreen);

        assert(has(view, 'Обычная'));
        assert(!has(view, 'Грудь и трицепс'));
    });

    it('карточка набора перечисляет упражнения и умеет начать, изменить, дублировать и удалить', async () => {
        const { пресс, отжимания } = await два();
        const а = await набор('С гирей', [пресс, отжимания]);
        const view = await screen(warmupsScreen);

        assert(has(view, 'Пресс'));
        assert(has(view, 'Отжимания'));

        for (const действие of ['tpl-start', 'tpl-edit', 'tpl-copy', 'tpl-delete']) {
            assert(view.querySelector(`[data-action="${действие}"][data-id="${а.id}"]`), действие);
        }
    });

    it('«Создать набор» заводит шаблон типа «Зарядка»', async () => {
        await seed();

        await безПерехода(async () => {
            await сОтветом({ name: 'Лёгкая' }, () => press('wm-new'));
        });

        const [новый] = await dbService.listTemplates();

        equal([новый.name, новый.type, новый.items], ['Лёгкая', 'Зарядка', []]);
    });

    it('первый заведённый набор становится основным, второй — нет', async () => {
        await seed();

        await безПерехода(async () => {
            await сОтветом({ name: 'Первая' }, () => press('wm-new'));
            await сОтветом({ name: 'Вторая' }, () => press('wm-new'));
        });

        const первая = (await dbService.listTemplates()).find((x) => x.name === 'Первая');

        equal(await dbService.getSetting(MAIN_KEY, null), первая.id);
    });
});

describe('Наборы зарядки: плашка на главной', () => {

    const плашки = (view) => view.querySelectorAll('.chip.is-full');

    async function сИсториейДвухСоставов() {
        const { пресс, отжимания } = await два();

        for (const daysAgo of [1, 2, 3]) {
            await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - daysAgo * DAY });
            await workout(отжимания, [[65, 0]], { type: 'Зарядка', at: Date.now() - daysAgo * DAY - 3600000 });
        }

        return { пресс, отжимания };
    }

    it('без наборов всё как прежде: плашка на каждый состав из истории', async () => {
        await сИсториейДвухСоставов();

        const view = await screen(home);

        equal(плашки(view).length, 2);
        assert([...плашки(view)].every((p) => p.dataset.action === 'home-like'));
    });

    it('с основным набором плашка одна, называется набором и запускает его', async () => {
        const { пресс, отжимания } = await сИсториейДвухСоставов();
        const а = await набор('С гирей', [пресс, отжимания]);

        await dbService.setSetting(MAIN_KEY, а.id);

        const view = await screen(home);
        const [плашка] = плашки(view);

        equal(плашки(view).length, 1, 'две плашки по составам заменены одной по набору');
        equal(плашка.dataset.action, 'home-template');
        equal(плашка.dataset.id, а.id);
        assert(плашка.textContent.includes('С гирей'));
    });

    it('сделанная сегодня зарядка — любая, не только основного набора — красит плашку «сегодня»', async () => {
        const { пресс, отжимания } = await два();
        const а = await набор('Обычная', [пресс]);

        await набор('С гирей', [отжимания]);
        await dbService.setSetting(MAIN_KEY, а.id);
        await workout(отжимания, [[65, 0]], { type: 'Зарядка', at: Date.now() - 600000 });

        const view = await screen(home);

        assert(плашки(view)[0].classList.contains('is-done'));
        assert(плашки(view)[0].textContent.includes('сегодня'));
    });

    it('не делали сегодня — «N дн», а набор, которого ещё не делали, — «ещё не было»', async () => {
        const { пресс } = await два();
        const а = await набор('Обычная', [пресс]);

        await dbService.setSetting(MAIN_KEY, а.id);

        let view = await screen(home);

        assert(плашки(view)[0].classList.contains('is-todo'));
        assert(плашки(view)[0].textContent.includes('ещё не было'));

        await workout(пресс, [[50, 0]], { type: 'Зарядка', at: Date.now() - 3 * DAY });

        view = await screen(home);
        assert(плашки(view)[0].textContent.includes('3 дн'), плашки(view)[0].textContent);
    });

    it('несколько наборов и ни одного выбранного: плашка зовёт выбрать, а не запускает наугад', async () => {
        const { пресс, отжимания } = await два();

        await набор('Обычная', [пресс]);
        await набор('С гирей', [отжимания]);

        const view = await screen(home);
        const [плашка] = плашки(view);

        equal(плашка.dataset.action, 'nav');
        equal(плашка.dataset.screen, 'warmups');
        assert(плашка.textContent.includes('Выбрать зарядку'));
    });

    it('из раздела есть ход на экран наборов — и с наборами, и без них', async () => {
        const { пресс } = await сИсториейДвухСоставов();
        const ссылка = (view) => view.querySelector('[data-action="nav"][data-screen="warmups"]');

        assert(ссылка(await screen(home)), 'без наборов');

        const а = await набор('Обычная', [пресс]);

        await dbService.setSetting(MAIN_KEY, а.id);

        assert(ссылка(await screen(home)), 'с набором');
    });

    it('набор есть, а зарядок в истории ещё не было — плашка всё равно стоит', async () => {
        const { пресс } = await два();
        const а = await набор('Обычная', [пресс]);

        await dbService.setSetting(MAIN_KEY, а.id);

        const view = await screen(home);

        assert(has(view, 'Чаще всего'));
        equal(плашки(view)[0].dataset.id, а.id);
    });

    it('раздела нет вовсе там, где нет ни зарядок, ни наборов', async () => {
        await seed();

        assert(!has(await screen(home), 'Чаще всего'));
    });

    it('удалили основной набор — плашка не ведёт в пустоту', async () => {
        const { пресс, отжимания } = await два();
        const а = await набор('Обычная', [пресс]);

        await набор('С гирей', [отжимания]);
        await набор('Лёгкая', [отжимания]);
        await dbService.setSetting(MAIN_KEY, а.id);
        await dbService.deleteTemplate(а.id);

        const [плашка] = плашки(await screen(home));

        equal(плашка.dataset.action, 'nav', 'выбранного нет, наборов два — зовёт выбрать');
    });
});

// ===== Готовая зарядка «С гирей» (Р-278, Р-279, Р-280) =====

/** Первая версия (3.152.0): четыре обычных упражнения и блок с гирей после них. */
const ПЕРВАЯ_ВЕРСИЯ = [
    ['Отжимания', 'reps', 'Грудь', 1, 65],
    ['Сгибание рук с резинкой', 'reps', 'Руки', 1, 55],
    ['Пресс', 'reps', 'Пресс', 1, 50],
    ['Приседания', 'reps', 'Ноги', 1, 55],
    ['Ягодичный мостик с гирей', 'weight', 'Ноги', 2, 10],
    ['Становая тяга с гирей', 'weight', 'Спина', 2, 6],
    ['Гоблет-приседания', 'weight', 'Ноги', 1, 6],
    ['Сгибание рук с гирей', 'weight', 'Руки', 1, 8],
    ['Чемодан с гирей', 'time', 'Всё тело', 2, 20]
];

/** Вторая версия (3.153.0): зарядка владельца в два круга. */
const ВТОРАЯ_ВЕРСИЯ = [
    ['Гоблет-приседания', 'weight', 'Ноги', 2, 12],
    ['Тяга гири в наклоне', 'weight', 'Спина', 2, 8],
    ['Жим гири стоя', 'weight', 'Плечи', 2, 8],
    ['Становая тяга с гирей', 'weight', 'Спина', 2, 10],
    ['Подъём коленей с гирей', 'weight', 'Пресс', 2, 8],
    ['Чемодан с гирей', 'time', 'Всё тело', 2, 20]
];

const ПРЕЖНИЕ = [['первой', ПЕРВАЯ_ВЕРСИЯ], ['второй', ВТОРАЯ_ВЕРСИЯ]];

/** Упражнения, которых нет в справочнике у того, кто собрал прежнюю версию. */
const НОВЫЕ = {
    первой: ['Махи гирей', 'Пуловер с гирей стоя', 'Тяга гири в наклоне'],
    второй: ['Махи гирей', 'Отжимания', 'Пресс', 'Пуловер с гирей стоя', 'Сгибание рук с гирей']
};

const СОСТАВ = [
    'Махи гирей', 'Гоблет-приседания', 'Пуловер с гирей стоя', 'Тяга гири в наклоне',
    'Отжимания', 'Становая тяга с гирей', 'Сгибание рук с гирей', 'Пресс'
];

describe('Зарядка «С гирей»: состав', () => {

    const tpl = (id, name, type = 'Зарядка') => ({ id, name, type, items: [] });

    it('состав — один круг: по одному подходу, числа постоянные, гиря 16 кг только у гиревых', () => {
        const спец = warmup.kettlebellSpec();

        equal(
            спец.map((s) => [s.name, s.plannedSets, s.targetReps, s.targetDuration, s.weight]),
            [
                ['Махи гирей', 1, 15, null, 16],
                ['Гоблет-приседания', 1, 15, null, 16],
                ['Пуловер с гирей стоя', 1, 8, null, 16],
                ['Тяга гири в наклоне', 1, 10, null, 16],
                ['Отжимания', 1, 40, null, 0],
                ['Становая тяга с гирей', 1, 12, null, 16],
                ['Сгибание рук с гирей', 1, 12, null, 16],
                ['Пресс', 1, 50, null, 0]
            ]
        );
    });

    // Факт первого дня, 26.12.2026; цели ниже него на запас, потолки первой недели — от врача (Р-282).
    it('числа зарядки не выше факта первого дня и в потолках врача', () => {
        const факт = { 'Махи гирей': 20, 'Гоблет-приседания': 20, 'Пуловер с гирей стоя': 12, 'Тяга гири в наклоне': 15, 'Отжимания': 40, 'Становая тяга с гирей': 20, 'Сгибание рук с гирей': 20, 'Пресс': 50 };
        const цели = Object.fromEntries(warmup.kettlebellSpec().map((s) => [s.name, s.targetReps]));

        for (const [имя, число] of Object.entries(факт)) {
            assert(цели[имя] <= число, `${имя}: цель ${цели[имя]} не выше того, что он уже сделал (${число})`);
        }

        assert(цели['Сгибание рук с гирей'] <= 15, 'сгибание: локоть, потолок 15');
        assert(цели['Пуловер с гирей стоя'] <= 10, 'пуловер: плечо и локоть, потолок 10');
        assert(цели['Тяга гири в наклоне'] <= 12, 'тяга: потолок 12 на руку');

        const наклоны = цели['Махи гирей'] + цели['Тяга гири в наклоне'] * 2 + цели['Становая тяга с гирей'];

        equal(наклоны, 47, 'наклонов с гирей за утро: махи + тяга на обе руки + становая');
        assert(наклоны <= 50, 'поясница: не больше его прежних 50 наклонов');
    });

    it('в утреннем наборе нет резинок, жима над головой, подъёма коленей и «чемодана»', () => {
        const имена = warmup.kettlebellSpec().map((s) => s.name);

        for (const лишнее of ['Жим гири стоя', 'Подъём коленей с гирей', 'Чемодан с гирей', 'Сгибание рук с резинкой', 'Приседания']) {
            assert(!имена.includes(лишнее), `«${лишнее}» в наборе не нужно`);
        }

        assert(!имена.some((n) => n.toLowerCase().includes('резин')), 'резинок в утре нет совсем');
        equal(имена, СОСТАВ);
    });

    it('порядок бережёт поясницу и локоть: махи первые, пуловер до тяги, наклоны не соседствуют, пресс последний', () => {
        const имена = warmup.kettlebellSpec().map((s) => s.name);
        const где = (имя) => имена.indexOf(имя);

        equal(имена[0], 'Махи гирей');
        equal(имена[1], 'Гоблет-приседания');
        assert(где('Пуловер с гирей стоя') < где('Тяга гири в наклоне'), 'пуловер идёт на свежих руках, до тяги и отжиманий');
        assert(где('Пуловер с гирей стоя') < где('Отжимания'), 'после отжиманий трицепс устал, и гиря за головой роняется');
        assert(где('Сгибание рук с гирей') > где('Становая тяга с гирей'), 'хват добивается после тяг');

        for (const [а, б] of [['Махи гирей', 'Тяга гири в наклоне'], ['Тяга гири в наклоне', 'Становая тяга с гирей'], ['Махи гирей', 'Становая тяга с гирей']]) {
            assert(Math.abs(где(а) - где(б)) >= 2, `«${а}» и «${б}» — два наклона, подряд их не ставят`);
        }

        equal(имена[имена.length - 1], 'Пресс');
    });

    it('одна пауза 20 с на всё: приложение умеет одну, врач просил её не сокращать', () => {
        equal([KETTLEBELL.rest, KETTLEBELL.roundRest, KETTLEBELL.sequence], [20, 20, 'circuit']);
        equal(KETTLEBELL.weight, 16);
    });

    it('вид и группа заданы: гиря — вес, отжимания и пресс — повторения без веса', () => {
        const спец = warmup.kettlebellSpec();
        const по = (имя) => спец.find((s) => s.name === имя);

        equal([по('Пуловер с гирей стоя').kind, по('Пуловер с гирей стоя').group], ['weight', 'Руки']);
        equal([по('Махи гирей').kind, по('Махи гирей').group], ['weight', 'Ноги']);
        equal([по('Отжимания').kind, по('Отжимания').group], ['reps', 'Грудь']);
        equal([по('Пресс').kind, по('Пресс').group], ['reps', 'Пресс']);
        equal([по('Тяга гири в наклоне').kind, по('Тяга гири в наклоне').group], ['weight', 'Спина']);
    });

    it('состав не зависит ни от истории, ни от даты: это одни и те же числа каждый раз', () => {
        equal(warmup.kettlebellSpec(), warmup.kettlebellSpec());
    });

    it('набор «С гирей» узнаётся по названию среди зарядок, но не среди других шаблонов', () => {
        assert(warmup.hasKettlebell([tpl('a', 'С гирей')]));
        assert(warmup.hasKettlebell([tpl('a', 'с  гирей')]), 'регистр и пробелы значения не имеют');
        assert(warmup.hasKettlebell([tpl('a', 'With a kettlebell')], ['With a kettlebell']), 'название на языке приложения тоже');
        assert(!warmup.hasKettlebell([tpl('a', 'С гирей', 'Силовая')]), 'вечерний шаблон набором зарядки не считается');
        assert(!warmup.hasKettlebell([tpl('a', 'Обычная')]));
        assert(!warmup.hasKettlebell([]));
    });

    it('набор прежней версии, первой или второй, узнаётся по составу под названием «С гирей»', () => {
        for (const [номер, версия] of ПРЕЖНИЕ) {
            const имена = версия.map(([name]) => searchKey(name));
            const прежний = { ...tpl('a', 'С гирей'), items: имена.map((_, n) => ({ exerciseId: 'e' + n })) };
            const ключ = (id) => имена[Number(id.slice(1))] ?? '';

            equal(warmup.oldKettlebell([прежний], ключ)?.id, 'a', `${номер}: узнан`);
            equal(warmup.oldKettlebell([{ ...прежний, name: 'Моя' }], ключ), null, `${номер}: другое название — другой набор`);
            equal(warmup.oldKettlebell([{ ...прежний, name: 'With a kettlebell' }], ключ, ['With a kettlebell'])?.id, 'a');
            equal(warmup.oldKettlebell([{ ...прежний, type: 'Силовая' }], ключ), null, `${номер}: не зарядка — не трогаем`);
            equal(warmup.oldKettlebell([{ ...прежний, items: прежний.items.slice(0, -1) }], ключ), null, `${номер}: он правил состав сам`);
            equal(warmup.oldKettlebell([{ ...прежний, items: прежний.items.slice(1) }], ключ), null);
        }

        equal(warmup.oldKettlebell([], () => ''), null);
    });

    it('новый состав прежней версией не считается: его заменять нельзя', () => {
        const имена = СОСТАВ.map((n) => searchKey(n));
        const новый = { ...tpl('a', 'С гирей'), items: имена.map((_, n) => ({ exerciseId: 'e' + n })) };

        equal(warmup.oldKettlebell([новый], (id) => имена[Number(id.slice(1))] ?? ''), null);
    });
});

describe('Зарядка «С гирей»: экран', () => {

    const плашки = (view) => view.querySelectorAll('.chip.is-full');
    const названия = async () => (await dbService.listExercises({ includeArchived: true })).map((e) => e.name);
    const собрать = async () => { await press('wm-kettlebell'); return (await dbService.listTemplates()).find((x) => x.name === 'С гирей'); };

    it('пока набора нет — предлагает собрать его одним нажатием и называет состав, паузу и время', async () => {
        await seed();

        const view = await screen(warmupsScreen);

        assert(hasAction(view, 'wm-kettlebell'));
        assert(has(view, 'Один круг, по одному подходу, пауза 20 с'));
        assert(has(view, 'махи гирей двумя руками 15'));
        assert(has(view, 'пуловер с гирей стоя 8'));
        assert(has(view, 'отжимания 40'));
        assert(has(view, 'пресс 50'));
        assert(has(view, 'Около 12 минут с разминкой'), 'сколько времени — сказано до нажатия');
        assert(has(view, 'Махи с первого дня'), 'махи входят с первого дня, как он решил');
        assert(has(view, 'не выше груди'), 'техника махов на первой неделе — на экране');
        assert(!has(view, 'лучше пропустить'), 'совета пропустить махи нет: он решил делать с первого дня');
        assert(has(view, 'выше 3 из 10'), 'его правило боли — на экране');
        assert(has(view, 'выше 2 из 10'), 'порог колена в гоблете ниже — тоже');
        assert(has(view, 'поклоны тазом назад'), 'разминка — на экране, хотя в наборе её нет');
        assert(has(view, 'подъём прямых рук без груза'), 'проба плеч перед пуловером — часть разминки');
    });

    for (const [язык, фраза, нет, число] of [
        ['en', 'Swings from the first day', 'better to skip the swings', 'push-ups 40'],
        ['de', 'Swings ab dem ersten Tag', 'besser auslassen', 'Liegestütze 40']
    ]) {
        it(`на языке «${язык}» карточка говорит про махи с первого дня, а не про пропуск`, async () => {
            const было = i18n.setting;

            i18n.set(язык);

            try {
                await seed();

                const view = await screen(warmupsScreen);

                assert(has(view, фраза), 'перевод совета про технику на месте');
                assert(has(view, число), 'числа в переводе те же, что в наборе');
                assert(!has(view, нет), 'совета пропустить махи нет');
                assert(!/[а-яё]{4,}/i.test(text(view).replace(/«С гирей»/g, '')), 'по-русски на экране не осталось ничего');
            } finally {
                i18n.set(было);
            }
        });
    }

    it('нажатие собирает набор типа «Зарядка», по кругу, с его паузами, и делает основным', async () => {
        await seed();

        const набор1 = await собрать();
        const имена = new Map((await dbService.listExercises()).map((e) => [e.id, e.name]));

        equal(набор1.type, 'Зарядка');
        equal(набор1.items.map((i) => имена.get(i.exerciseId)), СОСТАВ);
        equal(набор1.items[0], { exerciseId: набор1.items[0].exerciseId, plannedSets: 1, targetReps: 15, targetDuration: null, weight: 16 });
        equal(набор1.items[4], { exerciseId: набор1.items[4].exerciseId, plannedSets: 1, targetReps: 40, targetDuration: null, weight: 0 });
        equal(набор1.items[7].targetReps, 50);
        equal([набор1.rest, набор1.roundRest, набор1.sequence], [20, 20, 'circuit']);
        equal(await dbService.getSetting(MAIN_KEY, null), набор1.id);

        const view = await screen(warmupsScreen);

        assert(has(view, 'Основной'));
        assert(!hasAction(view, 'wm-kettlebell'), 'собранный набор второй раз не предлагается');
    });

    it('чего нет в справочнике — заводится с нужным видом и описанием, что есть — не дублируется', async () => {
        await seed({ name: 'Гоблет-приседания', kind: 'weight', group: 'Ноги' });
        await dbService.createExercise({ name: 'Отжимания', kind: 'reps', group: 'Грудь' });
        await собрать();

        const все = await названия();

        for (const уже of ['Гоблет-приседания', 'Отжимания']) {
            equal(все.filter((n) => n === уже).length, 1, `готовое «${уже}» не двоится`);
        }

        for (const имя of СОСТАВ) assert(все.includes(имя), `«${имя}» заведено`);

        const упражнения = await dbService.listExercises();
        const по = (имя) => упражнения.find((e) => e.name === имя);

        equal([по('Пуловер с гирей стоя').kind, по('Пуловер с гирей стоя').group], ['weight', 'Руки']);
        equal([по('Махи гирей').kind, по('Махи гирей').group], ['weight', 'Ноги']);
        equal([по('Пресс').kind, по('Пресс').group], ['reps', 'Пресс']);
        assert(по('Пуловер с гирей стоя').howTo.length > 60, 'как делать — в самом упражнении, а не в голове');
        assert(по('Махи гирей').howTo.length > 30);
    });

    it('история и прежняя зарядка на состав не влияют: числа заданы набором, отжимания — те же, что были', async () => {
        const { отжимания } = await два();

        await workout(отжимания, [[64, 0]], { type: 'Зарядка', at: Date.now() - DAY });

        const набор1 = await собрать();
        const имена = new Map((await dbService.listExercises()).map((e) => [e.id, e.name]));

        equal(набор1.items.map((i) => имена.get(i.exerciseId)), СОСТАВ);
        equal(набор1.items.find((i) => i.exerciseId === отжимания.id).targetReps, 40, 'вчерашние 64 на число не влияют');
        equal((await названия()).filter((n) => n === 'Отжимания').length, 1, 'его отжимания в набор переезжают, а не двоятся');
    });

    it('прежний основной набор остаётся обычным набором, основным становится новый', async () => {
        const { пресс } = await два();
        const обычная = await набор('Обычная', [пресс]);

        await dbService.setSetting(MAIN_KEY, обычная.id);

        const новый = await собрать();
        const view = await screen(warmupsScreen);

        equal(await dbService.getSetting(MAIN_KEY, null), новый.id);
        assert(has(view, 'Обычная'), 'старый набор не пропал');
        assert(hasAction(view, 'wm-main'), 'его можно вернуть основным');
    });

    it('второе нажатие ничего не плодит', async () => {
        await seed();
        await собрать();
        await press('wm-kettlebell');

        equal((await dbService.listTemplates()).filter((x) => x.name === 'С гирей').length, 1);
        equal((await названия()).filter((n) => n === 'Пуловер с гирей стоя').length, 1);
    });

    it('набор «С гирей», собранный руками, предложение гасит', async () => {
        const { пресс } = await два();

        await набор('С гирей', [пресс]);

        const view = await screen(warmupsScreen);

        assert(!hasAction(view, 'wm-kettlebell'));
        assert(!hasAction(view, 'wm-kettlebell-update'), 'руками собранное не переписывается');
    });

    it('тот же состав под другим названием: предложение не возвращается и набор не плодится', async () => {
        await seed();

        const собранный = await собрать();

        await dbService.saveTemplate({ ...собранный, name: 'Зарядка с гирей' });

        const view = await screen(warmupsScreen);

        assert(!hasAction(view, 'wm-kettlebell'), 'переименованный набор — тот же набор');
        assert(!has(view, 'Готовая зарядка с гирей'), 'и длинный текст предложения не занимает экран');

        await press('wm-kettlebell');

        equal((await dbService.listTemplates()).filter((x) => x.type === 'Зарядка').length, 1, 'ничего не создано');
    });

    it('другой состав под тем же названием не гасит предложение', async () => {
        const { пресс } = await два();

        await набор('Зарядка с гирей', [пресс]);

        assert(hasAction(await screen(warmupsScreen), 'wm-kettlebell'));
    });

    it('плашка «Зарядка» на главной после этого запускает именно его', async () => {
        await seed();

        const набор1 = await собрать();
        const [плашка] = плашки(await screen(home));

        equal([плашка.dataset.action, плашка.dataset.id], ['home-template', набор1.id]);
    });
});

describe('Зарядка «С гирей»: замена прежних версий', () => {

    /** Набор, каким его собирала прежняя версия приложения. */
    async function прежний(версия, отжиманий = 65) {
        await seed();

        const items = [];

        for (const [name, kind, group, sets, число] of версия) {
            const e = await dbService.ensureExercise({ name, kind, group });

            items.push(kind === 'time'
                ? { exerciseId: e.id, plannedSets: sets, targetReps: null, targetDuration: число, weight: 0 }
                : { exerciseId: e.id, plannedSets: sets, targetReps: name === 'Отжимания' ? отжиманий : число, weight: kind === 'weight' ? 16 : 0 });
        }

        const паузы = версия === ВТОРАЯ_ВЕРСИЯ ? { rest: 20, roundRest: 60, sequence: 'circuit' } : {};
        const набор1 = await dbService.saveTemplate({ name: 'С гирей', type: 'Зарядка', items, ...паузы });

        await dbService.setSetting(MAIN_KEY, набор1.id);

        return набор1;
    }

    const имена = async (набор1) => {
        const карта = new Map((await dbService.listExercises({ includeArchived: true })).map((e) => [e.id, e.name]));

        return набор1.items.map((i) => карта.get(i.exerciseId));
    };

    for (const [номер, версия] of ПРЕЖНИЕ) {
        it(`набор ${номер} версии предлагают заменить на новый состав, а не собрать заново`, async () => {
            await прежний(версия);

            const view = await screen(warmupsScreen);

            assert(hasAction(view, 'wm-kettlebell-update'));
            assert(!hasAction(view, 'wm-kettlebell'), 'второй набор с тем же названием не плодится');
            assert(has(view, 'один круг по одному подходу'), 'сказано, каким станет утро');
        });

        it(`замена набора ${номер} версии меняет состав и паузы: тот же набор, то же название, он по-прежнему основной`, async () => {
            const старый = await прежний(версия);

            await press('wm-kettlebell-update');

            const после = (await dbService.listTemplates()).filter((x) => x.name === 'С гирей');

            equal(после.length, 1, 'набор не двоится');
            equal(после[0].id, старый.id, 'тот же набор, а не новый');
            equal(await имена(после[0]), СОСТАВ);
            equal(после[0].items.map((i) => [i.plannedSets, i.targetReps, i.weight]), [[1, 15, 16], [1, 15, 16], [1, 8, 16], [1, 10, 16], [1, 40, 0], [1, 12, 16], [1, 12, 16], [1, 50, 0]]);
            equal([после[0].rest, после[0].roundRest, после[0].sequence], [20, 20, 'circuit'], 'старая минута между кругами уходит');
            equal(await dbService.getSetting(MAIN_KEY, null), старый.id);
        });

        it(`при замене набора ${номер} версии заводятся только недостающие упражнения`, async () => {
            await прежний(версия);

            const было = await dbService.listExercises({ includeArchived: true });

            await press('wm-kettlebell-update');

            const стало = await dbService.listExercises({ includeArchived: true });
            const новые = стало.filter((e) => !было.some((b) => b.id === e.id)).map((e) => e.name).sort();

            equal(новые, НОВЫЕ[номер]);
        });
    }

    it('основным он становится, даже если основным был другой набор', async () => {
        const старый = await прежний(ВТОРАЯ_ВЕРСИЯ);
        const { id } = await dbService.saveTemplate({ name: 'Обычная', type: 'Зарядка', items: [] });

        await dbService.setSetting(MAIN_KEY, id);
        await press('wm-kettlebell-update');

        equal(await dbService.getSetting(MAIN_KEY, null), старый.id);
    });

    it('после замены предложений больше нет, а второе нажатие ничего не меняет', async () => {
        await прежний(ВТОРАЯ_ВЕРСИЯ);
        await press('wm-kettlebell-update');

        const после = (await dbService.listTemplates()).find((x) => x.name === 'С гирей');
        const view = await screen(warmupsScreen);

        assert(!hasAction(view, 'wm-kettlebell-update'));
        assert(!hasAction(view, 'wm-kettlebell'));

        await press('wm-kettlebell-update');

        equal((await dbService.listTemplates()).find((x) => x.name === 'С гирей').items, после.items);
    });

    for (const [номер, версия] of ПРЕЖНИЕ) {
        it(`набор ${номер} версии, собранный при английском интерфейсе, тоже узнаётся и заменяется`, async () => {
            const было = i18n.setting;

            i18n.set('en');

            try {
                await seed();

                const items = [];

                for (const [name, kind, group, sets, число] of версия) {
                    const e = await dbService.ensureExercise({ name: t(name), kind, group });

                    items.push({ exerciseId: e.id, plannedSets: sets, targetReps: kind === 'time' ? null : число, weight: 0 });
                }

                const старый = await dbService.saveTemplate({ name: t('С гирей'), type: 'Зарядка', items });

                assert(hasAction(await screen(warmupsScreen), 'wm-kettlebell-update'), 'английские названия узнаны');

                await press('wm-kettlebell-update');

                const после = (await dbService.listTemplates()).filter((x) => x.name === t('С гирей'));

                equal(после.length, 1, 'набор не двоится');
                equal(после[0].id, старый.id);
                equal(после[0].items.length, 8);
            } finally {
                i18n.set(было);
            }
        });
    }

    it('набор, который он правил руками, не трогается и не предлагается', async () => {
        for (const [, версия] of ПРЕЖНИЕ) {
            const старый = await прежний(версия);

            await dbService.saveTemplate({ id: старый.id, name: старый.name, type: старый.type, items: старый.items.slice(0, -1) });

            const view = await screen(warmupsScreen);

            assert(!hasAction(view, 'wm-kettlebell-update'));

            await press('wm-kettlebell-update');

            equal((await dbService.listTemplates()).find((x) => x.name === 'С гирей').items.length, версия.length - 1, 'руками правленное не переписывается');
        }
    });
});
