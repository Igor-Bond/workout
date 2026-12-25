/**
 * Ничего не торчит за край телефона (§45, Р-182).
 *
 * Три дефекта за два дня были об одном и том же: экран, правильный в
 * разметке и сломанный в вёрстке. Кнопка «Закончить» не там, журнал подходов
 * сцеплялся с браузером, заметка о еде вылезала из карточки и уводила всё
 * окно вбок за пальцем. Ни один из них не видно ни в разметке, ни в тексте —
 * только глазом на узком экране, а глаз есть не у каждого прогона.
 *
 * Здесь экраны показываются по-настоящему: в отдельном окне шириной 375
 * точек, с тем же `css/style.css` и тем же каркасом. Вопрос один и тот же ко
 * всем: не шире ли содержимое окна.
 *
 * Текст всюду длинный намеренно. Короткий помещается в любую вёрстку, и
 * проверка на нём отчитывалась бы об успехе ровно до того дня, когда человек
 * запишет настоящую заметку.
 */

import { describe, it, assert, equal } from '../runner.js';
import { наТелефоне, наШироком, самопроверка, опустить, докРамы, ТЕЛЕФОН } from '../helpers/layout.js';
import { seed, workout, screen } from '../helpers/dom.js';
import { dbService } from '../../js/services/db.js';
import { config } from '../../js/config.js';
import { restTimer } from '../../js/core/timer.js';
import { ICU_STEPS_GOAL, ICU_ACTS, ICU_DATA, ICU_KEY, ICU_ATHLETE } from '../../js/services/icu.js';

import { home } from '../../js/modules/home.js';
import { history } from '../../js/modules/history.js';
import { stats } from '../../js/modules/stats.js';
import { condition } from '../../js/modules/condition.js';
import { monthScreen, monthPanel } from '../../js/modules/month.js';
import { summary } from '../../js/modules/summary.js';
import { session } from '../../js/modules/session.js';
import { intervalScreen } from '../../js/modules/interval.js';
import { exercises } from '../../js/modules/exercises.js';
import { recordsScreen } from '../../js/modules/records.js';
import { templates } from '../../js/modules/templates.js';
import { profile } from '../../js/modules/profile.js';
import { auth } from '../../js/services/auth.js';
import { athleteScreen } from '../../js/modules/athlete.js';
import { inventoryScreen, INVENTORY_KEY } from '../../js/modules/inventory.js';
import { inventory } from '../../js/core/inventory.js';
import { dates } from '../../js/core/dates.js';
import { plan as planCore } from '../../js/core/plan.js';
import { calendar } from '../../js/modules/calendar.js';
import { coach } from '../../js/modules/coach.js';
import { exercise } from '../../js/modules/exercise.js';
import { guide } from '../../js/modules/guide.js';
import { planner, PLAN_KEY } from '../../js/modules/planner.js';
import { plangenScreen } from '../../js/modules/plangen.js';
import { warmupsScreen } from '../../js/modules/warmups.js';
import { program } from '../../js/modules/program.js';
import { report } from '../../js/modules/report.js';
import { shares } from '../../js/modules/shares.js';
import { surveyScreen } from '../../js/modules/survey.js';
import { watch } from '../../js/modules/watch.js';
import { intro } from '../../js/modules/intro.js';

/** Заметка такой длины, какую пишет разбор фотографии (§68). */
const ДЛИННАЯ = '0.5 светлого нефильтрованного, орешки криспы 100 гр, мороженое в вафельном стаканчике';

/** Название, какое заводит собеседник по плану от тренера. */
const ДЛИННОЕ_ИМЯ = 'Сгибание рук с резинкой на бицепс стоя, хват снизу, с паузой в верхней точке';

const проверить = async (модуль, params = [], { кнопки = false } = {}) => {
    const { лишку, торчат, вразнобой, переносы, слиплись } = await наТелефоне(await модуль.render(params));

    assert(лишку === 0,
        `шире экрана на ${лишку} точек: ${торчат.join('; ') || 'кто именно — не видно'}`);

    /*
     * Поля одного ряда — одной высоты (Р-187). Родной список выше поля ввода,
     * и рядом они стояли вразнобой: в «Кто вы» пол выбирают списком, а год и
     * рост набирают, и одно окно выпирало.
     */
    assert(вразнобой.length === 0,
        `в ряду поля разной высоты: ${вразнобой.join(' | ')}`);

    // Число в ячейке таблицы «Месяца» не переносится (Р-272)
    assert(переносы.length === 0,
        `в ячейках таблицы число переехало на вторую строку: ${переносы.join('; ')}`);

    // Кнопки столбиком не слипаются (Р-272). Включается там, где это был живой дефект: на других
    // экранах (выполнение, план, «Кондиции») кнопки стоят вплотную сознательно
    assert(!кнопки || слиплись.length === 0,
        `кнопки или ряды кнопок ближе восьми точек друг к другу: ${слиплись.join(' | ')}`);
};

describe(`Вёрстка на ширине ${ТЕЛЕФОН}`, () => {

    it('главная с длинным названием упражнения', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        await workout(e, [[12, 60], [10, 62.5]]);

        await проверить(home);
    });

    it('история', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        await workout(e, [[12, 60]]);

        await проверить(history);
    });

    it('статистика', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        await workout(e, [[12, 60], [10, 62.5], [8, 65]]);

        await проверить(stats, [], { кнопки: true });
    });

    it('справочник упражнений', async () => {
        await seed({ name: ДЛИННОЕ_ИМЯ });

        await проверить(exercises);
    });

    it('рекорды', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        await workout(e, [[12, 60]]);

        await проверить(recordsScreen);
    });

    it('шаблоны', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });

        await dbService.saveTemplate({
            name: 'Полная тренировка верха тела с резинкой и гантелями',
            type: 'Силовая',
            items: [{ exerciseId: e.id, plannedSets: 3, targetReps: 12, weight: 14 }]
        });

        await проверить(templates);
    });

    it('профиль', async () => {
        await seed();

        await проверить(profile);
    });

    /*
     * Адрес почты приходит извне и бывает какой угодно длины (Р-194).
     *
     * Это единственная строка приложения, которой человек не назначал длину:
     * ни название упражнения, ни заметку он не может сделать длиннее, чем
     * набрал, а почту ему выдали. Семьдесят знаков без единого пробела
     * распирали карточку синхронизации на две сотни точек.
     */
    it('профиль с длинным адресом почты', async () => {
        await seed();

        const настоящий = Object.getOwnPropertyDescriptor(auth, 'isSignedIn');
        const былПользователь = Object.getOwnPropertyDescriptor(auth, 'user');
        const былаНастройка = auth.isConfigured;

        Object.defineProperty(auth, 'isSignedIn', { get: () => true, configurable: true });
        Object.defineProperty(auth, 'user', {
            get: () => ({ email: 'aleksandr.konstantinovich.testirovshchik@bolshayakompaniya.example.com' }),
            configurable: true
        });
        auth.isConfigured = () => true;

        try {
            await проверить(profile);
        } finally {
            Object.defineProperty(auth, 'isSignedIn', настоящий);
            Object.defineProperty(auth, 'user', былПользователь);
            auth.isConfigured = былаНастройка;
        }
    });

    /*
     * «Рамки» — самый плотный ряд полей в приложении: три числа в строку
     * (Р-185). На узком экране он и обязан переноситься, а не распирать.
     */
    it('о себе с целями и ограничениями', async () => {
        await seed();

        await dbService.setSetting(ICU_STEPS_GOAL, 12000);

        await проверить(athleteScreen);
    });

    /*
     * Инвентарь (Р-266): длинное название не должно оттеснять счёт «− всего N ＋»
     * за край — сжимается название, а не кнопки; три цвета в строке состава
     * набора переносятся.
     */
    it('инвентарь с длинным названием и набором', async () => {
        await seed();

        let inv = inventory.add(null, { kind: 'weight', name: 'Гиря чугунная с резиновым основанием для упражнений дома', color: '', total: 12, kg: 16 }, 1).inventory;

        for (const color of ['yellow', 'red', 'green', 'blue', 'black']) {
            inv = inventory.add(inv, { kind: 'tube', color, total: 2, kg: 2.5 }, 2).inventory;
        }

        inv = inventory.addBundle(inv, {
            name: 'Связка из четырёх резинок для упражнений на плечи и спину',
            parts: inv.items.map((i) => ({ item: i.id, count: 1 }))
        }, 3).inventory;

        await dbService.setSetting(INVENTORY_KEY, inv);

        try {
            await проверить(inventoryScreen);
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
        }
    });

    /*
     * Тот самый случай (Р-182): заметка в полсотни слов не ужималась ни на
     * точку, вылезала из карточки и уводила всё окно вбок за пальцем.
     */
    it('кондиции с длинной заметкой о еде', async () => {
        await seed();

        config.set('profile', { sex: 'male', height: 176, birthYear: 1985 });

        await dbService.setBodyWeight({ at: Date.now() - 40 * 86400000, weight: 93, waist: 93 });
        await dbService.setBodyWeight({ at: Date.now(), weight: 83.3, waist: 90.3 });

        await dbService.addIntake({ kcal: 810 });
        await dbService.addIntake({ kcal: 950, note: ДЛИННАЯ });

        /*
         * Полосы разбора нагрузки — самая узкая строка экрана (Р-188): имя
         * вида, полоса и доля в один ряд на 375 точках.
         */
        const ДЕНЬ = 86400000;
        const занятие = (n, type, load) => ({
            id: `a${n}`, name: type, type,
            start: Date.now() - n * ДЕНЬ, end: Date.now() - n * ДЕНЬ + 3600000,
            seconds: 3600, avgHr: 128, maxHr: 165, calories: 520, load
        });

        await dbService.setSetting(ICU_ACTS, { at: Date.now(), rows: [
            занятие(1, 'Basketball', 96),
            занятие(2, 'WeightTraining', 41),
            занятие(3, 'Бег по пересечённой местности зимой', 18)
        ]});

        await dbService.setSetting(ICU_DATA, { at: Date.now(), rows: [
            { date: Date.now() - ДЕНЬ, ctl: 47, atl: 66, sleepSecs: 25200, restingHr: 54 }
        ]});

        await проверить(condition);
    });

    it('итоги с длинной заметкой к подходу', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        const w = await workout(e, [[12, 60], [10, 62.5], [8, 65]]);

        const [подход] = await dbService.listSets(w.id);
        await dbService.updateSet(подход.id, { note: ДЛИННАЯ });

        await проверить(summary, [w.id]);
    });

    it('выполнение с длинным названием', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });

        await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: e.id, plannedSets: 3, targetReps: 12, weight: 14, skipped: false }]
        });

        await проверить(session);
    });

    /*
     * Резинка подхода (Р-267): десять точек, длинное название набора и две ссылки в
     * одной строке. Подпись сжимается и переносится, а точки и «другая…» остаются в
     * экране, а не вылезают за него.
     */
    it('выполнение с длинной резинкой и десятью точками', async () => {
        const e = await seed({ name: 'Сгибание рук с резинкой' });

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red', 'green', 'blue', 'black', 'orange', 'pink', 'purple', 'gray', 'white']) {
            inv = inventory.add(inv, { kind: 'tube', color, total: 3 }, 1).inventory;
        }

        inv = inventory.addBundle(inv, {
            name: 'Связка из десяти резинок для упражнений на плечи, спину и руки',
            parts: inv.items.map((i) => ({ item: i.id, count: 1 }))
        }, 2).inventory;

        await dbService.setSetting(INVENTORY_KEY, inv);

        await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: e.id, plannedSets: 3, targetReps: 12, skipped: false, step: 'связка из десяти резинок для упражнений на плечи, спину и руки + жёлтая' }]
        });

        try {
            const вид = await screen(session);
            equal(вид.querySelectorAll('.sess-gear .gear-dot').length, 10, 'строка с резинкой прочитала набор и показала десять точек');

            await проверить(session);
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
        }
    });

    /*
     * Карточка дня говорит, чего не хватает, и подход сравнивает ступени (Р-268).
     *
     * Строки длинные по природе: название упражнения, название резинки и цифры в одной
     * фразе. На сорока точках они обязаны переноситься, а не уезжать за экран.
     */
    it('главная: карточка дня с нехваткой и длинными названиями', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });
        await workout(e, [[10, 60]], { at: Date.now() - 21 * 86400000 });

        const длинная = 'Связка из десяти резинок для упражнений на плечи, спину и руки';

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red', 'green']) {
            inv = inventory.add(inv, { kind: 'tube', color, name: `Очень длинное название резинки ${color} для проверки переноса`, total: 1 }, 1).inventory;
        }

        inv = inventory.addBundle(inv, { name: длинная, parts: inv.items.map((i) => ({ item: i.id, count: 1 })) }, 2).inventory;
        await dbService.setSetting(INVENTORY_KEY, inv);

        const сегодня = new Date();
        const два = (n) => String(n).padStart(2, '0');
        const начало = new Date(сегодня.getFullYear(), сегодня.getMonth(), сегодня.getDate() - ((сегодня.getDay() + 6) % 7) - 14);
        const день = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][сегодня.getDay()];
        const имя = ДЛИННОЕ_ИМЯ;

        const текст = [
            `С ${два(начало.getDate())}.${два(начало.getMonth() + 1)}.${начало.getFullYear()}, 8 недель`,
            'Этап 1 (недели 1–2): раньше',
            `${день} ${имя} 6 × 10 (${длинная})`,
            'Этап 2 (недели 3–8): теперь',
            `${день} ${имя} 6 × 10 (${длинная} + 3 жёлтые + 2 красные)`
        ].join('\n');

        await dbService.setSetting('plan', { ...planCore.parse(текст), text: текст });

        try {
            const вид = await screen(home);
            const карточка = вид.querySelector('[data-action="today-start"]');

            assert(карточка, 'карточка дня на месте');
            assert(карточка.querySelector('.rep-meta.is-bad'), 'нехватка названа предупреждением');

            await проверить(home);
        } finally {
            await dbService.setSetting('plan', null);
            await dbService.setSetting(INVENTORY_KEY, null);
        }
    });

    it('выполнение: прошлый раз на другой ступени с длинным названием резинки', async () => {
        const e = await seed({ name: 'Сгибание рук с резинкой' });

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red']) {
            inv = inventory.add(inv, { kind: 'tube', color, name: `Очень длинное название резинки ${color} для проверки переноса`, total: 2 }, 1).inventory;
        }

        await dbService.setSetting(INVENTORY_KEY, inv);

        const вчера = await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: e.id, plannedSets: 3, targetReps: 30, skipped: false }]
        });

        await dbService.addSet({
            workoutId: вчера.id, exerciseId: e.id, order: 1, setNumber: 1, reps: 30,
            performedAt: Date.now() - 86400000,
            gear: inventory.toGear(inv, [{ item: inv.items[0].id, count: 1 }])
        });
        await dbService.finishWorkout(вчера.id);

        const сегодня = await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: e.id, plannedSets: 3, targetReps: 30, skipped: false, step: `очень длинное название резинки yellow для проверки переноса + красная вместо жёлтой` }]
        });

        await dbService.addSet({
            workoutId: сегодня.id, exerciseId: e.id, order: 1, setNumber: 1, reps: 22,
            gear: inventory.toGear(inv, [{ item: inv.items[1].id, count: 1 }])
        });

        try {
            const вид = await screen(session);

            assert(вид.querySelector('.rec-brief').textContent.includes('резинка'), 'в кратком ориентире сказано про резинку');
            assert(вид.querySelector('.sess-delta'), 'строка «к прошлому разу» на месте');

            await проверить(session);
        } finally {
            await dbService.finishWorkout(сегодня.id);
            await dbService.setSetting(INVENTORY_KEY, null);
        }
    });

    /*
     * Отсчёт отдыха — самое крупное на экране между подходами (ОФ-02, Р-246).
     *
     * Он стоял мельче всего остального: восемнадцать точек против сорока четырёх
     * у числа повторений, а смотрят на него с вытянутой руки, пять–десять минут
     * подряд. Крупнее нельзя вернуться к трём рядам и уехать под нижнее меню
     * (Р-130), поэтому заодно держится потолок высоты полосы.
     */
    it('отсчёт отдыха крупный, а полоса не распухает', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });

        await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: e.id, plannedSets: 3, targetReps: 12, weight: 14, skipped: false }]
        });

        restTimer.start(90, e.id);

        try {
            const { лишку, торчат } = await наТелефоне(await session.render());
            const док = await докРамы();
            const число = док.getElementById('rest-remaining');
            const полоса = док.querySelector('.rest-bar');

            assert(число && полоса, 'полоса отдыха на экране есть');

            const кегль = parseFloat(док.defaultView.getComputedStyle(число).fontSize);
            const высота = полоса.getBoundingClientRect().height;

            assert(кегль >= 24 && кегль <= 32, `отсчёт набран ${кегль} точек: нужно от 24 до 32 — заметно крупнее прежних 18, но мельче сорока, на которых он сказал «мельче» (Р-252)`);
            assert(высота <= 150, `полоса высотой ${Math.round(высота)} точек уедет под нижнее меню (Р-130)`);
            assert(лишку === 0, `шире экрана на ${лишку} точек: ${торчат.join('; ')}`);
        } finally {
            restTimer.stop();
        }
    });

    it('интервальная программа с длинными названиями', async () => {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ });

        const w = await dbService.createWorkout({
            type: 'Табата',
            plan: [{ exerciseId: e.id, plannedSets: 8, skipped: false }]
        });

        await dbService.updateWorkout(w.id, {
            interval: { work: 20, rest: 10, rounds: 8, roundRest: 60, lead: 10 },
            run: { state: 'idle', elapsed: 0, startedAt: null }
        });

        await проверить(intervalScreen);
    });

    /*
     * Остальные экраны — списком (Р-197).
     *
     * Одиннадцать из двадцати четырёх не мерились вовсе, и ровно там ревизия
     * нашла живой дефект: название занятия с часов распирало каркас на
     * полторы сотни точек. Там, где экрану нужны особые данные, у него своя
     * проверка выше; здесь — пустая база и длинное название упражнения,
     * потому что на пустой вёрстка ломается не реже.
     */
    const ОСТАЛЬНЫЕ = [
        ['календарь', calendar],
        ['тренер', coach],
        ['карточка упражнения', exercise],
        ['справка', guide],
        ['план', planner],
        ['составить план', plangenScreen],
        ['зарядки', warmupsScreen],
        ['программа', program],
        ['сводка тренеру', report],
        ['обмен списками', shares],
        ['анкета', surveyScreen],
        ['с часов', watch],
        ['знакомство', intro]
    ];

    for (const [имя, экран] of ОСТАЛЬНЫЕ) {
        it(имя, async () => {
            const e = await seed({ name: ДЛИННОЕ_ИМЯ });
            await workout(e, [[12, 60], [10, 62.5]]);

            /*
             * Название занятия приходит от Intervals.icu, и длину ему
             * назначаем не мы (Р-197). Это та самая строка, на которой
             * экран «С часов» и ломался.
             */
            /*
             * Ключ и спортсмен — иначе экран «С часов» показывает не
             * привезённое, а приглашение привязаться, и проверка мерила бы
             * не то, ради чего написана.
             */
            await dbService.setSetting(ICU_KEY, 'поддельный');
            await dbService.setSetting(ICU_ATHLETE, 'i1');

            await dbService.setSetting(ICU_ACTS, { at: Date.now(), rows: [{
                id: 'a1',
                name: 'ОченьДлинноеНазваниеЗанятияКотороеПришлоСЧасовБезЕдиногоПробела',
                type: 'WeightTraining',
                start: Date.now() - 86400000,
                end: Date.now() - 86400000 + 3600000,
                seconds: 3600, avgHr: 128, maxHr: 165, calories: 520, load: 54
            }]});

            await проверить(экран, [e.id]);
        });
    }

    /*
     * Полоса обновления не сдвигает экран (ОФ-03).
     *
     * Вставленная в поток, она отодвигала всё ниже на свою высоту: на экране
     * выполнения «Выполнено» уезжала на 68 точек как раз тогда, когда по ней
     * собирались нажать.
     */
    it('полоса обновления лежит поверх содержимого и ничего не сдвигает', async () => {
        await наТелефоне('<p id="проба" style="margin: 0">Экран выполнения</p>');

        const док = await докРамы();

        // Хозяин полос стоит в каркасе перед экраном — как в index.html
        const хозяин = док.createElement('div');
        хозяин.id = 'banners';
        хозяин.className = 'banners';
        док.querySelector('.content').insertBefore(хозяин, док.getElementById('screen'));

        const проба = док.getElementById('проба');
        const до = проба.getBoundingClientRect().top;

        const полоса = док.createElement('div');
        полоса.className = 'banner';
        полоса.dataset.banner = 'update';
        полоса.innerHTML = '<span>Доступна новая версия</span>'
            + '<span class="banner-actions"><button class="banner-btn banner-btn-quiet">Позже</button>'
            + '<button class="banner-btn">Обновить</button></span>';
        хозяин.appendChild(полоса);

        const после = проба.getBoundingClientRect().top;
        const рамка = полоса.getBoundingClientRect();

        // Вид читается до того, как полосу уберут: у снятого с дерева узла
        // живой стиль пуст, и проверка падала бы на ровном месте
        const положение = док.defaultView.getComputedStyle(полоса).position;

        хозяин.remove();

        equal(после, до, 'содержимое под полосой не должно сдвинуться');
        equal(положение, 'fixed', 'полоса поверх содержимого, а не в его потоке');
        assert(рамка.left >= 0 && рамка.right <= ТЕЛЕФОН,
            `полоса торчит за край: ${рамка.left}…${рамка.right}`);
        assert(рамка.top >= 0, 'и не уходит выше окна');
    });

    /*
     * «Месяц» (Р-269): таблица по неделям, строки упражнений и «откуда числа».
     *
     * Длинное название упражнения стоит слева, а справа — «↑ 34 повт. → 41 повт. · резинка
     * выше»: вместе они на узкий экран в одну строку не помещаются, и строка обязана
     * переноситься. Таблица с планом, весом и едой — пять строк по четыре недели — не
     * шире окна: колонки одной ширины, а лишнее прокручивается внутри обёртки.
     */
    it('«Месяц»: длинные названия, резинка, таблица с планом, весом и едой', async () => {
        await засеятьМесяц();

        try {
            const вид = await screen(monthScreen);

            assert(вид.querySelector('.month-ex'), 'строка упражнения на месте — иначе мерить нечего');
            assert(вид.querySelector('.month-table'), 'и таблица по неделям тоже');
            assert([...вид.querySelectorAll('.month-cell')].some((c) => /\d+\/\d+/.test(c.textContent)),
                'в таблице есть ячейка «закрыто/в плане» — иначе перенос в ней мерить нечем');

            await проверить(monthScreen, [], { кнопки: true });
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    const ЭКРАН_ДЛЯ_ШИРИНЫ = '<div class="card"><div class="card-title">Главный экран</div><p>Основная колонка: её ширина не должна зависеть от боковой.</p><div style="height: 3000px"></div></div>';

    /*
     * Колонка «Месяц» на широком окне (Р-271).
     *
     * Каркас берётся из настоящего index.html, а стили — из настоящего style.css: колонка
     * живёт в их взаимодействии, и свой каркас в проверке можно подогнать под вёрстку.
     * Меряется то, ради чего всё затевалось: основная колонка не сдвинулась и не сузилась,
     * колонка встала справа и ничего не вынесла за край, а на окне уже порога её нет вовсе.
     */
    it('Колонка «Месяц»: основная колонка не сдвигается, справа встаёт колонка и не торчит', async () => {
        await засеятьМесяц();

        try {
            const колонка = String(await monthPanel());
            const экран = ЭКРАН_ДЛЯ_ШИРИНЫ;

            assert(колонка.includes('month-card'), 'колонка собрана — иначе мерить нечего');

            const без = await наШироком({ экран, ширина: 1600 });
            const с = await наШироком({ экран, колонка, ширина: 1600 });

            assert(с.колонкаВидна, 'на широком окне колонка видна');
            equal(Math.round(с.экран.width), Math.round(без.экран.width),
                `основная колонка с боковой стала ${с.экран.width}, а без неё была ${без.экран.width}`);
            equal(Math.round(с.экран.left), Math.round(без.экран.left), 'и с места не сдвинулась');
            equal(Math.round(с.колонка.left - с.экран.right), 28,
                `колонка стоит вплотную к экрану через зазор в 28, а не у края окна: экран до ${с.экран.right}, колонка с ${с.колонка.left}`);
            assert(с.колонка.right <= с.поле.right + 1, `колонка вылезла за каркас: ${с.колонка.right} при ${с.поле.right}`);
            assert(с.колонка.width >= 340 && с.колонка.width <= 400, `ширина колонки ${с.колонка.width}`);
            equal(с.лишку, 0, 'каркас не должен получить горизонтальную прокрутку');
            assert(с.прокручено > 0, 'каркас прокручивается — иначе липкость не проверить');
            equal(с.колонкаСверху.после, Math.round(с.экран.top - с.поле.top),
                `колонка при прокрутке стоит не вровень с заголовком экрана: на ${с.колонкаСверху.после}, а экран на ${Math.round(с.экран.top - с.поле.top)}`);
            equal(с.торчатВКолонке.join(', '), '', 'ничто в колонке не торчит за её край');
            equal(с.тесноВКолонке.join(', '), '', 'и таблица в колонке не прокручивается вбок');
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    /*
     * Колонка длиннее окна: прокручивается сама, а не уезжает и не обрезается.
     *
     * Без своей высоты липкая колонка выше окна встаёт верхом к верху, а низ её остаётся
     * за краем и недоступен: прокрутить нечем. Длина нарочная — настоящая колонка в этой
     * проверке может оказаться и короче окна, и тогда она ничего бы не доказала.
     */
    it('Колонка «Месяц»: длиннее окна — прокручивается сама и не уезжает с прокруткой экрана', async () => {
        const длинная = '<div class="card">начало</div><div style="height: 3000px"></div><div class="card">конец</div>';

        const с = await наШироком({ экран: ЭКРАН_ДЛЯ_ШИРИНЫ, колонка: длинная, ширина: 1600 });
        const окно = с.поле.height;

        assert(с.колонка.height <= окно - 63,
            `колонка выше окна и обрезана: ${с.колонка.height} при окне ${окно} и отступах каркаса по 32`);
        assert(с.колонка.height > 500, `колонка слишком низкая, чтобы что-то доказать: ${с.колонка.height}`);
        assert(с.прокручено > 0, 'каркас прокручивается — иначе липкость не проверить');
        equal(с.колонкаСверху.после, Math.round(с.экран.top - с.поле.top),
            'и стоит вровень с заголовком экрана, а не ниже него');
    });

    it('Колонка «Месяц»: на окне уже порога и без класса каркаса её нет, а экран прежний', async () => {
        await засеятьМесяц();

        try {
            const колонка = String(await monthPanel());
            const экран = ЭКРАН_ДЛЯ_ШИРИНЫ;

            const узкое = await наШироком({ экран, колонка, ширина: 1400 });
            const прежнее = await наШироком({ экран, ширина: 1400 });

            assert(!узкое.колонкаВидна, 'ниже порога колонка скрыта стилем, даже если приложение не успело её убрать');
            equal(Math.round(узкое.экран.width), Math.round(прежнее.экран.width), 'экран прежней ширины');

            const безКласса = await наШироком({ экран, колонка, ширина: 1600, класс: false });

            assert(!безКласса.колонкаВидна, 'без класса у каркаса колонка не встаёт и на широком');
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    async function засеятьМесяц() {
        const e = await seed({ name: ДЛИННОЕ_ИМЯ, kind: 'reps' });
        const жёлтая = [{ kind: 'tube', color: 'yellow', count: 1 }];
        const красная = [{ kind: 'tube', color: 'red', count: 1 }];

        const день = (n) => dates.addDays(dates.startOfDay(Date.now()), -n) + 12 * 3600000;

        for (const [n, reps, gear] of [[20, 342, жёлтая], [2, 418, [...жёлтая, ...красная]]]) {
            const w = await dbService.createWorkout({
                type: 'Силовая',
                plan: [{ exerciseId: e.id, plannedSets: 2, targetReps: reps, skipped: false }]
            });

            for (let i = 0; i < 2; i++) {
                await dbService.addSet({
                    workoutId: w.id, exerciseId: e.id, order: i + 1, setNumber: i + 1,
                    reps, gear, performedAt: день(n) + i * 60000
                });
            }

            await dbService.updateWorkout(w.id, { startedAt: день(n) });
            await dbService.finishWorkout(w.id, день(n) + 1800000);
        }

        await dbService.setBodyWeight({ at: день(25), weight: 84.6 });
        await dbService.setBodyWeight({ at: день(3), weight: 1183.5 });
        await dbService.addIntake({ at: день(10), kcal: 22310 });

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red']) inv = inventory.add(inv, { kind: 'tube', color, total: 2 }, 1).inventory;
        await dbService.setSetting(INVENTORY_KEY, inv);

        // План на десять недель с понедельника шесть недель назад: окно «Месяца» целиком внутри него,
        // и в таблице появляются ячейки «Дней плана» (Р-272) — без плана там одни прочерки
        const сегодня = dates.startOfDay(Date.now());
        const понедельник = dates.addDays(dates.addDays(сегодня, -42), -((new Date(dates.addDays(сегодня, -42)).getDay() + 6) % 7));
        const д = new Date(понедельник);
        const метка = `${String(д.getDate()).padStart(2, '0')}.${String(д.getMonth() + 1).padStart(2, '0')}.${д.getFullYear()}`;

        await dbService.setSetting(PLAN_KEY, {
            text: `С ${метка}, 10 недель\nПн ${ДЛИННОЕ_ИМЯ} 3 × 15, пауза 1.5 мин\nСр ${ДЛИННОЕ_ИМЯ} 3 × 15, пауза 1.5 мин\nПт ${ДЛИННОЕ_ИМЯ} 3 × 15, пауза 1.5 мин`,
            from: понедельник,
            weeks: 10,
            days: {}
        });
    }

    /*
     * Проверка обязана уметь падать: рама, которая ничего не меряет, о любой
     * вёрстке отчитается одинаково хорошо.
     */
    it('замер переносов и просветов вправду видит число на второй строке и слипшиеся кнопки (Р-272)', async () => {
        const тесная = '<table class="month-table" style="width: 60px"><thead><tr><th style="width: 30px">Неделя</th>'
            + '<th style="width: 30px">18.11</th></tr></thead>'
            + '<tbody><tr><th>Дней плана</th><td>✓ 22 из 22</td></tr></tbody></table>';

        const { переносы } = await наТелефоне(тесная);

        assert(переносы.length === 1, `ячейка в тридцать точек с «✓ 22 из 22» обязана быть замечена: ${переносы.join('; ') || 'ничего'}`);

        const { слиплись } = await наТелефоне('<div class="row-links"><button class="btn">Раз</button><button class="btn">Два</button></div>'
            + '<div class="chips"><button class="chip">Месяц</button></div>');

        assert(слиплись.length >= 1, 'ряд кнопок вплотную к ряду чипов обязан быть замечен');
    });

    it('замер и вправду видит вылезшее', async () => {
        const { лишку, торчат } = await самопроверка();

        assert(лишку > 400, `девятисотточечный блок обязан быть замечен, а лишку вышло ${лишку}`);
        assert(торчат.length > 0, 'и виновник обязан быть назван');

        опустить();
    });
});
