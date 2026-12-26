/**
 * Наборы зарядки и основной из них (§73, Р-277).
 *
 * Владелец завёл гирю и захотел несколько зарядок: обычную, с гирей, без
 * сгибаний по воскресеньям. Плашка «Зарядка» на главной должна запускать ту,
 * что выбрана основной, а не гадать по истории: два набора давали две плашки.
 */

import { describe, it, equal, assert } from '../runner.js';
import { screen, text, hasAction, press, seed, workout } from '../helpers/dom.js';
import { warmup, MAIN_KEY } from '../../js/core/warmup.js';
import { warmupsScreen } from '../../js/modules/warmups.js';
import { home } from '../../js/modules/home.js';
import { dbService } from '../../js/services/db.js';
import { dialog } from '../../js/core/dialog.js';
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

// ===== Готовая зарядка «С гирей» (Р-278) =====

describe('Зарядка «С гирей»: состав', () => {

    const tpl = (id, name, type = 'Зарядка') => ({ id, name, type, items: [] });

    it('без своей зарядки — четыре обычных упражнения с прежними числами, затем гиря', () => {
        const спец = warmup.kettlebellSpec(new Map());

        equal(
            спец.map((s) => [s.name, s.plannedSets, s.targetReps, s.targetDuration, s.weight]),
            [
                ['Отжимания', 1, 65, null, 0],
                ['Сгибание рук с резинкой', 1, 55, null, 0],
                ['Пресс', 1, 50, null, 0],
                ['Приседания', 1, 55, null, 0],
                ['Ягодичный мостик с гирей', 2, 10, null, 16],
                ['Становая тяга с гирей', 2, 6, null, 16],
                ['Гоблет-приседания', 1, 6, null, 16],
                ['Сгибание рук с гирей', 1, 8, null, 16],
                ['Чемодан с гирей', 2, null, 20, 0]
            ]
        );
    });

    it('«чемодан» — упражнение на время, остальные с гирей — силовые: у каждого своя величина', () => {
        const спец = warmup.kettlebellSpec(new Map());
        const по = (имя) => спец.find((s) => s.name === имя);

        equal(по('Чемодан с гирей').kind, 'time');
        equal(по('Чемодан с гирей').group, 'Всё тело');
        assert(по('Чемодан с гирей').howTo.length > 20, 'как держать — в самом упражнении');
        equal(по('Становая тяга с гирей').kind, 'weight');
        equal(по('Отжимания').kind, 'reps');
    });

    it('числа его нынешней зарядки берутся как есть: сколько он делает, столько и в наборе', () => {
        const текущая = new Map([
            ['отжимания', { targetReps: 60, plannedSets: 2, weight: 5 }],
            ['сгибание рук с резинкой', { targetReps: 42, plannedSets: 1, weight: 0 }]
        ]);
        const спец = warmup.kettlebellSpec(текущая);

        equal(спец[0].targetReps, 60);
        equal(спец[0].plannedSets, 2);
        equal(спец[0].weight, 5, 'вес в его зарядке — тоже его');
        equal(спец[1].targetReps, 42);
        equal(спец[2].targetReps, 50, 'чего у него нет — прежнее число из правил');
        equal(спец.length, 9);
    });

    it('чужое упражнение из его зарядки в набор не переезжает', () => {
        const спец = warmup.kettlebellSpec(new Map([['планка', { targetReps: 60, plannedSets: 1, weight: 0 }]]));

        assert(!спец.some((s) => s.name === 'Планка'));
    });

    it('набор «С гирей» узнаётся по названию среди зарядок, но не среди других шаблонов', () => {
        assert(warmup.hasKettlebell([tpl('a', 'С гирей')]));
        assert(warmup.hasKettlebell([tpl('a', 'с  гирей')]), 'регистр и пробелы значения не имеют');
        assert(!warmup.hasKettlebell([tpl('a', 'С гирей', 'Силовая')]), 'вечерний шаблон набором зарядки не считается');
        assert(!warmup.hasKettlebell([tpl('a', 'Обычная')]));
        assert(!warmup.hasKettlebell([]));
    });
});

describe('Зарядка «С гирей»: экран', () => {

    const плашки = (view) => view.querySelectorAll('.chip.is-full');
    const названия = async () => (await dbService.listExercises({ includeArchived: true })).map((e) => e.name);
    const собрать = async () => { await press('wm-kettlebell'); return (await dbService.listTemplates()).find((x) => x.name === 'С гирей'); };

    it('пока набора нет — предлагает собрать его одним нажатием и называет состав', async () => {
        await seed();

        const view = await screen(warmupsScreen);

        assert(hasAction(view, 'wm-kettlebell'));
        assert(has(view, 'мостик с гирей 2 × 10'));
        assert(has(view, 'Около 15 минут'), 'сколько времени — сказано до нажатия');
    });

    it('нажатие собирает набор типа «Зарядка» и делает его основным', async () => {
        await seed();

        const набор1 = await собрать();
        const имена = new Map((await dbService.listExercises()).map((e) => [e.id, e.name]));

        equal(набор1.type, 'Зарядка');
        equal(набор1.items.map((i) => имена.get(i.exerciseId)), [
            'Отжимания', 'Сгибание рук с резинкой', 'Пресс', 'Приседания',
            'Ягодичный мостик с гирей', 'Становая тяга с гирей', 'Гоблет-приседания',
            'Сгибание рук с гирей', 'Чемодан с гирей'
        ]);
        equal(набор1.items[4], { exerciseId: набор1.items[4].exerciseId, plannedSets: 2, targetReps: 10, targetDuration: null, weight: 16 });
        equal(набор1.items[8].targetDuration, 20);
        equal(await dbService.getSetting(MAIN_KEY, null), набор1.id);

        const view = await screen(warmupsScreen);

        assert(has(view, 'Основной'));
        assert(!hasAction(view, 'wm-kettlebell'), 'собранный набор второй раз не предлагается');
    });

    it('чего нет в справочнике — заводится с нужным видом, что есть — не дублируется', async () => {
        await seed({ name: 'Ягодичный мостик с гирей', kind: 'weight', group: 'Ноги' });
        await собрать();

        const все = await названия();

        equal(все.filter((n) => n === 'Ягодичный мостик с гирей').length, 1, 'готовое упражнение не двоится');
        assert(все.includes('Чемодан с гирей'));

        const чемодан = (await dbService.listExercises()).find((e) => e.name === 'Чемодан с гирей');

        equal([чемодан.kind, чемодан.group], ['time', 'Всё тело']);
        assert(чемодан.howTo.length > 20, 'как держать — в самом упражнении, а не в голове');
    });

    it('числа берутся из его основного набора', async () => {
        const { пресс, отжимания } = await два();
        const обычная = await dbService.saveTemplate({
            name: 'Обычная',
            type: 'Зарядка',
            items: [
                { exerciseId: отжимания.id, plannedSets: 1, targetReps: 70, weight: 0 },
                { exerciseId: пресс.id, plannedSets: 1, targetReps: 45, weight: 0 }
            ]
        });

        await dbService.setSetting(MAIN_KEY, обычная.id);

        const набор1 = await собрать();

        equal(набор1.items[0], { exerciseId: отжимания.id, plannedSets: 1, targetReps: 70, targetDuration: null, weight: 0 }, 'те же отжимания, то же число');
        equal(набор1.items[2].targetReps, 45);
        equal(набор1.items[1].targetReps, 55, 'сгибания в его зарядке нет — число из правил');
    });

    it('нет набора, но зарядки в истории есть — числа с последней', async () => {
        const { отжимания } = await два();

        await workout(отжимания, [[64, 0]], { type: 'Зарядка', at: Date.now() - DAY });

        const набор1 = await собрать();

        equal(набор1.items[0].targetReps, 64);
        equal(набор1.items[0].exerciseId, отжимания.id);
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
        equal((await названия()).filter((n) => n === 'Чемодан с гирей').length, 1);
    });

    it('набор «С гирей», собранный руками, предложение гасит', async () => {
        const { пресс } = await два();

        await набор('С гирей', [пресс]);

        assert(!hasAction(await screen(warmupsScreen), 'wm-kettlebell'));
    });

    it('плашка «Зарядка» на главной после этого запускает именно его', async () => {
        await seed();

        const набор1 = await собрать();
        const [плашка] = плашки(await screen(home));

        equal([плашка.dataset.action, плашка.dataset.id], ['home-template', набор1.id]);
    });

    it('набор не меняется от недели к неделе: числа в нём одни и те же при любой дате', async () => {
        await seed();

        const сейчас = await собрать();
        const снова = warmup.kettlebellSpec(new Map());

        equal(
            сейчас.items.slice(4).map((i) => [i.plannedSets, i.targetReps, i.targetDuration, i.weight]),
            снова.slice(4).map((s) => [s.plannedSets, s.targetReps, s.targetDuration, s.weight])
        );
    });
});
