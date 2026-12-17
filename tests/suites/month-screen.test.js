/**
 * Экран «Месяц» (§70 ТЗ, Р-269).
 *
 * Считает ядро и проверяется в month.test.js; здесь — что человек видит: заголовки,
 * строки, «откуда числа» и слова на трёх языках. Экран говорит чужими словами только
 * там, где их отдаёт общая функция («Что изменилось»), и своих выводов не вводит.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { monthScreen } from '../../js/modules/month.js';
import { stats } from '../../js/modules/stats.js';
import { INVENTORY_KEY } from '../../js/modules/inventory.js';
import { PLAN_KEY } from '../../js/modules/planner.js';
import { inventory } from '../../js/core/inventory.js';
import { dates } from '../../js/core/dates.js';
import { seed, text, screen, workout } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';

const has = (node, часть) => text(node).includes(часть);

/** Полдень дня, отстоящего от сегодня на n дней: календарно, а не «n × 24 часа» (Р-218). */
const назад = (n) => dates.addDays(dates.startOfDay(Date.now()), -n) + 12 * 3600000;

describe('Экран «Месяц»: пусто', () => {

    it('нет ни занятий, ни веса, ни еды — сказано прямо, с дорогой назад', async () => {
        await dbService.open();
        await dbService.wipe();

        const вид = await screen(monthScreen);

        assert(has(вид, 'За последние четыре недели записей нет'), text(вид));
        assert(вид.querySelector('[data-screen="stats"]'), 'дорога назад к статистике');
        assert(!вид.querySelector('table'), 'пустая таблица с прочерками экрану не нужна');
    });

});

describe('Экран «Месяц»: с данными', () => {

    async function сПрогрессом() {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });

        await workout(присед, [[15], [14]], { at: назад(20) });
        await workout(присед, [[20], [18]], { at: назад(2) });

        return присед;
    }

    it('таблица по неделям, прогресс и «откуда числа»', async () => {
        await сПрогрессом();

        const вид = await screen(monthScreen);

        assert(has(вид, 'По неделям'));
        assert(has(вид, 'Прогресс по упражнениям'));

        const строки = [...вид.querySelectorAll('.month-table tbody th')].map((th) => text(th));
        assert(строки.includes('Занятий'), строки.join());
        assert(строки.includes('Подходов'));
        assert(!строки.includes('Дней плана'), 'плана нет — «из скольких» не бывает');
        assert(!строки.includes('Вес, кг'), 'не взвешивался — строки с прочерками нет');

        equal([...вид.querySelectorAll('.month-table thead th')].length, 5, 'подпись и четыре недели');

        const карточки = [...вид.querySelectorAll('.card-title')].map((e) => text(e));
        assert(!карточки.includes('План'), 'плана нет и расхождений нет — пустой карточки не рисуем');

        const занятий = [...вид.querySelectorAll('.month-table tbody tr')][0];
        equal([...занятий.querySelectorAll('td')].map((td) => text(td)).join(), '0,1,0,1',
            'двадцать дней назад — вторая неделя окна, два дня назад — четвёртая');

        const строка = вид.querySelector('.month-ex');
        assert(строка, 'у упражнения своя раскрывающаяся строка');
        assert(has(строка, 'Присед'), text(строка));
        assert(has(строка, '↑ 15 повт. → 20 повт.'), text(строка));
        assert(строка.querySelector('.month-value.is-good'), 'зелёное — и со стрелкой, цвет один не говорит');

        assert(has(строка, 'Занятий в окне: 2'), 'расчёт под строкой: сколько занятий и что с чем сравнивалось');
        assert(вид.querySelectorAll('details.month-why').length >= 2, 'у карточек есть «откуда числа»');
    });

    it('упражнение, которое делали один раз, названо отдельно, а не молчанием', async () => {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });
        await workout(присед, [[15]], { at: назад(3) });

        const вид = await screen(monthScreen);

        assert(has(вид, 'Один раз за месяц, сравнивать не с чем: Присед'), text(вид));
        assert(has(вид, 'каждое упражнение за месяц делали один раз'), 'и общий итог карточки');
    });

    it('резинка другой ступени: оценки нет, ступень названа словами', async () => {
        const тяга = await seed({ name: 'Тяга', kind: 'reps', group: 'Спина' });
        const жёлтая = [{ kind: 'tube', color: 'yellow', count: 1 }];
        const красная = [{ kind: 'tube', color: 'red', count: 1 }];

        // Подход с резинкой пишет только addSet: правка подхода поле gear не меняет
        const записать = async (n, reps, gear) => {
            const at = назад(n);

            const w = await dbService.createWorkout({
                type: 'Силовая',
                plan: [{ exerciseId: тяга.id, plannedSets: 2, targetReps: reps, skipped: false }]
            });

            for (let i = 0; i < 2; i++) {
                await dbService.addSet({
                    workoutId: w.id, exerciseId: тяга.id, order: i + 1, setNumber: i + 1,
                    reps, gear, performedAt: at + i * 60000
                });
            }

            await dbService.updateWorkout(w.id, { startedAt: at });
            await dbService.finishWorkout(w.id, at + 1800000);
        };

        await записать(20, 42, жёлтая);
        await записать(2, 38, [...жёлтая, ...красная]);

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red']) inv = inventory.add(inv, { kind: 'tube', color, total: 2 }).inventory;
        await dbService.setSetting(INVENTORY_KEY, inv);

        const вид = await screen(monthScreen);
        const строка = вид.querySelector('.month-ex');

        assert(строка, text(вид));
        assert(has(строка, 'резинка выше'), text(строка));
        assert(!строка.querySelector('.month-value.is-watch'), 'спад на ступени выше не краснеет как провал');
        assert(!has(строка, 'рекорд'), 'рекорда по ступеням нет');

        await dbService.setSetting(INVENTORY_KEY, null);
    });

});

describe('Экран «Месяц»: графики', () => {

    /** Занятие с подходами на указанный день назад. */
    async function провести(упражнение, дней, подходы) {
        const at = назад(дней);

        const w = await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: упражнение.id, plannedSets: подходы.length, targetReps: 10, skipped: false }]
        });

        for (let i = 0; i < подходы.length; i++) {
            await dbService.addSet({
                workoutId: w.id, exerciseId: упражнение.id, order: i + 1, setNumber: i + 1,
                ...подходы[i], performedAt: at + i * 60000
            });
        }

        await dbService.updateWorkout(w.id, { startedAt: at });
        await dbService.finishWorkout(w.id, at + 1800000);
    }

    const подписи = (вид) => [...вид.querySelectorAll('.month-charts .chart-title')].map((e) => text(e));

    it('по неделям: столбики занятий и подходов, по одному на неделю', async () => {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });
        await провести(присед, 20, [{ reps: 15 }, { reps: 14 }]);
        await провести(присед, 13, [{ reps: 16 }]);
        await провести(присед, 2, [{ reps: 20 }, { reps: 18 }]);

        const вид = await screen(monthScreen);

        equal(подписи(вид).join('|'), 'Занятий|Подходов');

        for (const график of вид.querySelectorAll('.month-charts svg.chart')) {
            equal(график.querySelectorAll('rect').length, 4, 'четыре недели — четыре столбца, даже нулевые');
        }

        assert(вид.querySelector('.month-charts svg.chart').getAttribute('aria-label'),
            'у картинки есть имя для читалки: цифры в таблице рядом, но без имени график — «изображение»');
    });

    it('вес: линия появляется со второго взвешивания, не раньше', async () => {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });
        await провести(присед, 5, [{ reps: 15 }]);

        await dbService.setBodyWeight({ at: назад(10), weight: 84.0 });
        const одно = await screen(monthScreen);

        assert(!подписи(одно).includes('Вес, кг'), 'одна точка — ещё не ход');

        await dbService.setBodyWeight({ at: назад(3), weight: 83.4 });
        const два = await screen(monthScreen);

        assert(подписи(два).includes('Вес, кг'), подписи(два).join());
        assert(два.querySelector('.month-charts path'), 'линия нарисована');
    });

    it('нет ни занятий, ни веса — графиков нет вовсе', async () => {
        await dbService.open();
        await dbService.wipe();

        await dbService.addIntake({ at: назад(3), kcal: 2100 });

        const вид = await screen(monthScreen);

        assert(!вид.querySelector('.month-charts'), 'пустые оси ничего не говорят');
    });

    it('в строке упражнения — линия хода: по занятию одна точка', async () => {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });
        await провести(присед, 20, [{ reps: 15 }]);
        await провести(присед, 10, [{ reps: 18 }]);
        await провести(присед, 2, [{ reps: 20 }]);

        const вид = await screen(monthScreen);
        const строка = вид.querySelector('.month-ex .month-ex-body');

        assert(строка?.querySelector('svg.chart'), 'линия под развёрнутой строкой');
        equal(строка.querySelectorAll('svg.chart circle').length, 3, 'три занятия — три точки');
        assert(has(строка, 'Лучший результат занятия: повторений'), text(строка));
        assert(!has(строка, 'Линия разорвана'), 'резинки нет — и разрывов по ступени нет');
    });

    it('смена ступени рвёт линию, и это сказано', async () => {
        const тяга = await seed({ name: 'Тяга', kind: 'reps', group: 'Спина' });
        const жёлтая = [{ kind: 'tube', color: 'yellow', count: 1 }];
        const красная = [{ kind: 'tube', color: 'red', count: 1 }];

        await провести(тяга, 20, [{ reps: 42, gear: жёлтая }]);
        await провести(тяга, 10, [{ reps: 44, gear: жёлтая }]);
        await провести(тяга, 2, [{ reps: 38, gear: [...жёлтая, ...красная] }]);

        let inv = inventory.normalize(null);
        for (const color of ['yellow', 'red']) inv = inventory.add(inv, { kind: 'tube', color, total: 2 }, 1).inventory;
        await dbService.setSetting(INVENTORY_KEY, inv);

        try {
            const вид = await screen(monthScreen);
            const строка = вид.querySelector('.month-ex .month-ex-body');

            equal(строка.querySelectorAll('svg.chart path').length, 1, 'линия только у пары на одной ступени; одинокая точка — кружком');
            assert(has(строка, 'Линия разорвана там, где менялась резинка'), text(строка));
        } finally {
            await dbService.setSetting(INVENTORY_KEY, null);
        }
    });

});

describe('Экран «Месяц»: дни плана в таблице (Р-272)', () => {

    /** План на десять недель с понедельника шесть недель назад: окно «Месяца» целиком внутри него. */
    async function сПланом() {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });

        const сегодня = dates.startOfDay(Date.now());
        const шестьНедель = dates.addDays(сегодня, -42);
        const понедельник = dates.addDays(шестьНедель, -((new Date(шестьНедель).getDay() + 6) % 7));
        const д = new Date(понедельник);
        const метка = `${String(д.getDate()).padStart(2, '0')}.${String(д.getMonth() + 1).padStart(2, '0')}.${д.getFullYear()}`;

        await dbService.setSetting(PLAN_KEY, {
            text: `С ${метка}, 10 недель\nПн Присед 3 × 15, пауза 1.5 мин\nСр Присед 3 × 15, пауза 1.5 мин\nПт Присед 3 × 15, пауза 1.5 мин`,
            from: понедельник,
            weeks: 10,
            days: {}
        });

        await workout(присед, [[15], [14], [13]], { at: назад(20) });
        await workout(присед, [[20], [18], [16]], { at: назад(2) });
    }

    /** Ячейки строки «Дней плана»: только те, где есть счёт, а не прочерк. */
    const счёт = (вид) => [...вид.querySelectorAll('.month-cell')].filter((c) => /\d+\/\d+/.test(c.textContent));

    it('«закрыто/в плане» одним коротким числом, а слова — для чтеца с экрана', async () => {
        await сПланом();

        try {
            const вид = await screen(monthScreen);
            const ячейки = счёт(вид);

            assert(ячейки.length > 0, `в таблице нет ячейки со счётом дней плана: ${text(вид)}`);

            for (const ячейка of ячейки) {
                assert(!/ из /.test(ячейка.textContent), `в ячейке слова: «${ячейка.textContent.trim()}»`);
                assert(/ из /.test(ячейка.getAttribute('aria-label') || ''),
                    `у ячейки «${ячейка.textContent.trim()}» нет слов для чтеца: ${ячейка.getAttribute('aria-label')}`);
            }
        } finally {
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    for (const lang of TARGETS) {
        it(`на языке ${lang} ячейка не длиннее, чем по-русски: слова только для чтеца`, async () => {
            await сПланом();

            try {
                const вид = await inLang(lang, () => screen(monthScreen));
                const ячейки = счёт(вид);

                assert(ячейки.length > 0, 'ячейка со счётом есть');
                assert(ячейки.every((c) => /^[✓! ]*\d+\/\d+$/.test(c.textContent.trim())),
                    `в ячейке не только число: ${ячейки.map((c) => c.textContent.trim()).join(' | ')}`);
                assert(ячейки.every((c) => /(of|von)/.test(c.getAttribute('aria-label') || '')),
                    `слова для чтеца не переведены: ${ячейки.map((c) => c.getAttribute('aria-label')).join(' | ')}`);
            } finally {
                await dbService.setSetting(PLAN_KEY, null);
            }
        });
    }

});

describe('Экран «Месяц»: вход и языки', () => {

    it('со статистики есть кнопка «Месяц»', async () => {
        const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });
        await workout(присед, [[15]], { at: назад(3) });

        const вид = await screen(stats);
        const кнопка = вид.querySelector('[data-action="nav"][data-screen="month"]');

        assert(кнопка, 'без дороги экран есть, а человека к нему не приведёт');
        assert(has(кнопка, 'Месяц'), text(кнопка));
    });

    it('маршрут #/month открывает именно этот экран', async () => {
        const { app } = await import('../../js/app.js');
        await seed();

        const былХеш = location.hash;

        try {
            location.hash = '#/month';
            await app.render();

            equal(app.route.name, 'month', 'экран не зарегистрирован — маршрут откатывается на главный');
        } finally {
            location.hash = былХеш;
        }
    });

    for (const lang of TARGETS) {
        it(`на языке ${lang} ничего не осталось по-русски`, async () => {
            const присед = await seed({ name: 'Squat', kind: 'reps', group: 'Legs' });
            await workout(присед, [[15], [14]], { at: назад(20) });
            await workout(присед, [[20], [18]], { at: назад(2) });

            const остатки = await inLang(lang, async () => leftovers(await screen(monthScreen)));

            assert(остатки.length === 0, `не переведено: ${остатки.join(' | ')}`);
        });
    }

    it('пустой экран тоже переведён', async () => {
        await dbService.open();
        await dbService.wipe();

        for (const lang of TARGETS) {
            const остатки = await inLang(lang, async () => leftovers(await screen(monthScreen)));

            assert(остатки.length === 0, `${lang}: ${остатки.join(' | ')}`);
        }
    });

});
