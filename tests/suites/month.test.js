/**
 * Месяц — четыре последние недели (§70 ТЗ, Р-269).
 *
 * Расчёты чистые: данные собираются руками, а не берутся из базы. Ошибка здесь
 * говорит уверенно — «неделя пропущена», когда её не было, или «выросло», когда
 * это разброс, — поэтому границы окна, пороги и честность сравнения проверяются на
 * точных числах, отдельно от того, откуда они взялись.
 */

import { describe, it, equal, assert } from '../runner.js';
import { month } from '../../js/core/month.js';
import { progress } from '../../js/core/progress.js';
import { inventory } from '../../js/core/inventory.js';
import { dates } from '../../js/core/dates.js';
import { health } from '../../js/core/health.js';
import { plan as planCore } from '../../js/core/plan.js';

/** 16 декабря 2026, полдень: окно — с 18 ноября по 15 декабря включительно. */
const NOW = new Date(2026, 11, 16, 12).getTime();
const ОКНО = month.window(NOW);

/** Полдень дня, отстоящего от сегодня на n дней (минус — назад). */
const деньN = (n, час = 12) => dates.addDays(ОКНО.today, n) + час * 3600000;

let номер = 0;
const занятие = (ts, extra = {}) => ({ workout: { id: `w${++номер}`, startedAt: ts, type: 'Силовая', ...extra } });

function подход(workoutId, exerciseId, performedAt, поля = {}) {
    return { workoutId, exerciseId, performedAt, order: 1, setNumber: 1, ...поля };
}

/** Занятие и его подходы: sets — [{ reps, weight, duration, gear }]. */
function провести(ts, exerciseId, sets, { plan = null, type = 'Силовая' } = {}) {
    const e = занятие(ts, { type, ...(plan ? { plan } : {}) });

    const подходы = sets.map((s, i) => подход(e.workout.id, exerciseId, ts + i * 60000, {
        order: i + 1, setNumber: i + 1, ...s
    }));

    return { e, подходы };
}

const собрать = (список) => ({
    entries: список.map((x) => x.e),
    sets: список.flatMap((x) => x.подходы)
});

describe('Месяц: окно', () => {

    it('четыре недели по семь полных дней, последний — вчерашний', () => {
        equal(ОКНО.weeks.length, 4);
        equal(ОКНО.to, ОКНО.today, 'конец окна — сегодняшняя полночь, сам день не входит');

        for (const w of ОКНО.weeks) equal(dates.daysBetween(w.from, w.to), 7, 'в неделе семь календарных дней');

        for (let i = 1; i < 4; i++) equal(ОКНО.weeks[i].from, ОКНО.weeks[i - 1].to, 'недели вплотную, без щелей');

        equal(dates.daysBetween(ОКНО.from, ОКНО.today), 28);
        equal(dates.formatShort(ОКНО.from), '18.11');
        equal(dates.formatShort(dates.addDays(ОКНО.to, -1)), '15.12', 'последний день окна — вчера');
    });

    it('границы — полночи, и после перевода часов тоже (Р-218)', () => {
        // Конец октября: окно с 6 октября по 2 ноября накрывает ночь перевода часов
        const осень = month.window(new Date(2026, 10, 3, 12).getTime());

        for (const w of осень.weeks) {
            equal(w.from, dates.startOfDay(w.from), 'начало недели — полночь');
            equal(dates.daysBetween(w.from, w.to), 7);
        }

        equal(осень.from, dates.startOfDay(осень.from));
    });

});

describe('Месяц: дни плана внутри окна', () => {

    const ПЛАН_СТРОКИ = ['Пн Присед 3 × 15', 'Чт Жим 2 × 8', 'Сб Планка 2 × 60', 'Вт отдых', 'Ср отдых', 'Пт отдых', 'Вс отдых'];

    /** План с началом в заданный день: «С 16.11.2026, 8 недель». */
    const планС = (начало, недель = 8) => {
        const text = [`С ${начало}, ${недель} недель`, ...ПЛАН_СТРОКИ].join('\n');

        return { ...planCore.parse(text), text };
    };

    const тренировочные = (дни) => дни.filter((d) => d.session);

    it('нет плана — нет и дней', () => {
        equal(month.planDays(null, ОКНО).length, 0);
        equal(month.planDays({}, ОКНО).length, 0);
    });

    it('идущий план даёт дни всего окна: три тренировки в неделю — двенадцать', () => {
        const дни = month.planDays(планС('16.11.2026'), ОКНО);

        equal(тренировочные(дни).length, 12);
        assert(дни.every((d) => d.day >= ОКНО.from && d.day < ОКНО.to), 'ни дня вне окна, и сегодня среди них нет');
    });

    it('давно закончившийся план дней в окне не даёт', () => {
        equal(month.planDays(планС('01.09.2026'), ОКНО).length, 0);
    });

    it('план, закончившийся внутри окна, прожил свои дни: они остаются, а после конца дней нет', () => {
        // С 20.10 на восемь недель — по воскресенье 13.12, а сегодня 16.12
        const дни = month.planDays(планС('20.10.2026'), ОКНО);
        const конец = new Date(2026, 11, 13).getTime();

        equal(тренировочные(дни).length, 11);
        assert(дни.every((d) => d.day <= конец), 'после последнего дня плана дней нет');
    });

    it('план, который ещё не начался, в окно не попадает', () => {
        equal(month.planDays(планС('20.12.2026'), ОКНО).length, 0);
    });

    it('план, начавшийся посреди окна, даёт дни только со своего начала', () => {
        const дни = month.planDays(планС('01.12.2026'), ОКНО);
        const начало = new Date(2026, 11, 1).getTime();

        equal(тренировочные(дни).length, 6);
        assert(дни.every((d) => d.day >= начало), 'до начала плана «пропущенных» дней нет');
    });

});

describe('Месяц: по неделям', () => {

    it('занятие относится к своей неделе; сегодняшнее и до окна не считаются', () => {
        const все = собрать([
            провести(деньN(-29), 'e', [{ reps: 10 }]),      // за день до окна
            провести(деньN(-28, 0), 'e', [{ reps: 10 }]),   // ровно начало окна — первая неделя
            провести(деньN(-21), 'e', [{ reps: 10 }]),      // вторая неделя
            провести(деньN(-1), 'e', [{ reps: 10 }]),       // вчера — четвёртая
            провести(деньN(0, 8), 'e', [{ reps: 10 }])      // сегодня — не в счёт
        ]);

        const т = month.weekly({ window: ОКНО, ...все });

        equal(т.weeks.map((w) => w.workouts).join(','), '1,1,0,1');
        equal(т.totals.workouts, 3);
        equal(т.weeks.map((w) => w.sets).join(','), '1,1,0,1', 'подходы — по тем же неделям');
    });

    it('зарядка не считается ни занятием, ни подходом', () => {
        const все = собрать([
            провести(деньN(-3), 'e', [{ reps: 10 }, { reps: 10 }]),
            провести(деньN(-2), 'z', [{ reps: 40 }], { type: 'Зарядка' })
        ]);

        const т = month.weekly({ window: ОКНО, ...все });

        equal(т.totals.workouts, 1);
        equal(т.totals.sets, 2, 'сорок повторений зарядки не стали подходами');
    });

    it('удалённый подход в счёт не идёт', () => {
        const все = собрать([провести(деньN(-3), 'e', [{ reps: 10 }, { reps: 10 }])]);
        все.sets[1].deletedAt = деньN(-2);

        equal(month.weekly({ window: ОКНО, ...все }).totals.sets, 1);
    });

    describe('по плану', () => {

        /** Дни плана: каждый день из списка n — тренировочный. */
        const дниПлана = (...ns) => ns.map((n) => ({ day: dates.addDays(ОКНО.today, n), session: { name: 'Сила' } }));

        /** Занятия в указанные дни. */
        const вДни = (...ns) => собрать(ns.map((n) => провести(деньN(n), 'e', [{ reps: 10 }])));

        it('все дни закрыты — хорошо', () => {
            const т = month.weekly({
                window: ОКНО, days: дниПлана(-27, -25), ...вДни(-27, -25)
            });

            equal(т.weeks[0].planned, 2);
            equal(t0(т).closed, 2);
            equal(т.weeks[0].state, health.ХОРОШО);
        });

        it('один пропуск за неделю — жизнь: без краски', () => {
            const т = month.weekly({
                window: ОКНО, days: дниПлана(-27, -25), ...вДни(-27)
            });

            equal(т.weeks[0].closed, 1);
            equal(т.weeks[0].state, health.СПРАВКА, 'один пропуск не отчитывается жёлтым');
        });

        it('два пропуска за неделю — стоит посмотреть', () => {
            const т = month.weekly({
                window: ОКНО, days: дниПлана(-27, -25, -23), ...вДни(-27)
            });

            equal(т.weeks[0].closed, 1);
            equal(т.weeks[0].state, health.СМОТРЕТЬ);
        });

        it('без плана «из скольких» не бывает вовсе', () => {
            const т = month.weekly({ window: ОКНО, ...вДни(-5) });

            equal(т.weeks[3].planned, null);
            equal(т.weeks[3].closed, null);
            equal(т.weeks[3].state, null, 'сравнивать не с чем — краски нет');
            equal(т.totals.planned, null);
        });

        it('неделя, где дней плана нет, не краснеет', () => {
            const т = month.weekly({ window: ОКНО, days: дниПлана(-5), ...вДни(-5) });

            equal(т.weeks[0].planned, null, 'план начался позже — «пропущенного» до него нет');
            equal(т.weeks[0].state, null);
        });

        it('тренировка на стыке недель закрывает день плана один раз', () => {
            // 24 ноября — последний день первой недели, 25-е — первый второй.
            // Занятие одно, 25-го: считай недели порознь, оно закрыло бы оба дня.
            const т = month.weekly({
                window: ОКНО, days: дниПлана(-22, -21), ...вДни(-21)
            });

            equal(т.totals.closed, 1, 'одна тренировка — один день плана');
            equal(т.weeks[0].closed, 0);
            equal(т.weeks[1].closed, 1);
        });

        it('сдвиг на сутки называется сдвигом', () => {
            const т = month.weekly({ window: ОКНО, days: дниПлана(-10), ...вДни(-9) });

            equal(т.weeks[2].closed, 1);
            equal(т.shifted, 1);
        });

    });

    describe('вес и еда', () => {

        const замер = (n, weight) => ({ at: деньN(n, 8), weight });
        const еда = (n, kcal) => ({ at: деньN(n, 13), kcal });

        it('вес недели — её последнее взвешивание, ход — к предыдущей неделе с весом', () => {
            const т = month.weekly({
                window: ОКНО,
                weights: [замер(-27, 85), замер(-24, 84.6), замер(-20, 84.0), замер(-5, 83.0), замер(-2, 82.5)],
                goal: 'down'
            });

            equal(JSON.stringify(т.weeks.map((w) => w.weight)), '[84.6,84,null,82.5]');
            equal(т.weeks[0].weightTrend, null, 'сравнивать не с чем: до окна замера не было');
            equal(т.weeks[1].weightTrend.state, health.ХОРОШО, '84,6 → 84,0: минус шестьсот граммов, шум — пятьсот, цель вниз');
        });

        it('неделя без взвешивания не рвёт ряд: сравнивается с последней, где вес был', () => {
            const т = month.weekly({
                window: ОКНО,
                weights: [замер(-27, 85), замер(-2, 83.9)],
                goal: 'down'
            });

            equal(т.weeks[1].weight, null);
            equal(т.weeks[3].weightTrend.delta, -1.1, 'с 85 на 83,9, мимо пустых недель');
            equal(т.weeks[3].weightTrend.state, health.ХОРОШО);
        });

        it('первая неделя сравнивается с последним замером до окна', () => {
            const т = month.weekly({
                window: ОКНО,
                weights: [замер(-40, 86), замер(-26, 85)],
                goal: 'down'
            });

            equal(т.weeks[0].weightTrend.delta, -1);
            equal(т.weeks[0].weightTrend.state, health.ХОРОШО);
        });

        it('без цели вес не красится; ниже шума — тоже', () => {
            const без = month.weekly({ window: ОКНО, weights: [замер(-27, 85), замер(-20, 84)], goal: null });
            equal(без.weeks[1].weightTrend.state, health.СПРАВКА, 'цель не названа — решать за человека нечем');

            const шум = month.weekly({ window: ОКНО, weights: [замер(-27, 85), замер(-20, 84.6)], goal: 'down' });
            equal(шум.weeks[1].weightTrend.state, health.СПРАВКА, '400 граммов — это вода');
        });

        it('вес не в ту сторону — стоит посмотреть', () => {
            const т = month.weekly({ window: ОКНО, weights: [замер(-27, 85), замер(-20, 86.2)], goal: 'down' });

            equal(т.weeks[1].weightTrend.state, health.СМОТРЕТЬ);
        });

        it('съеденное — среднее по дням с записями, и сколько их было', () => {
            const т = month.weekly({
                window: ОКНО,
                meals: [еда(-6, 1000), еда(-6, 1200), еда(-5, 2000), еда(-4, 2400)]
            });

            equal(т.weeks[3].intake.kcal, Math.round((2200 + 2000 + 2400) / 3));
            equal(т.weeks[3].intake.days, 3, 'четыре записи — это три дня');
            equal(т.weeks[3].intake.of, 7);
            equal(т.weeks[0].intake, null, 'не записывали — не ноль');
        });

        it('сегодняшние записи в неделю не попадают', () => {
            const т = month.weekly({ window: ОКНО, meals: [еда(0, 500)] });

            equal(т.weeks[3].intake, null, 'завтрак в десять утра — начало дня, а не «съел за день пятьсот»');
        });

    });

});

/** Последняя неделя с планом — для короткой записи проверок. */
function t0(т) {
    return { closed: т.totals.closed, planned: т.totals.planned };
}

describe('Месяц: прогресс по упражнениям', () => {

    const ПРИСЕДАНИЯ = { id: 'sq', name: 'Приседания', kind: 'reps' };
    const словарь = { sq: ПРИСЕДАНИЯ };

    /** Два занятия окна: первое и последнее. */
    function пара(было, стало, поля = {}, упр = ПРИСЕДАНИЯ) {
        const все = собрать([
            провести(деньN(-20), упр.id, было.map((s) => ({ ...s, ...(поля.первое || {}) }))),
            провести(деньN(-2), упр.id, стало.map((s) => ({ ...s, ...(поля.последнее || {}) })))
        ]);

        return month.exercises({
            window: ОКНО, ...все, exercises: { [упр.id]: упр }, inv: поля.inv || null
        });
    }

    it('выросло на пять повторений — вверх, со словом «было → стало»', () => {
        const { items } = пара([{ reps: 15 }, { reps: 14 }], [{ reps: 20 }, { reps: 18 }]);

        equal(items.length, 1);
        equal(items[0].verdict, 'up');
        equal(items[0].was.set.reps, 15, 'берётся лучший подход занятия');
        equal(items[0].now.set.reps, 20);
        equal(items[0].sessions.length, 2);
    });

    it('на одно повторение — разброс; на два — уже перемена', () => {
        equal(пара([{ reps: 15 }], [{ reps: 16 }]).items[0].verdict, 'same');
        equal(пара([{ reps: 15 }], [{ reps: 17 }]).items[0].verdict, 'up');
        equal(пара([{ reps: 15 }], [{ reps: 13 }]).items[0].verdict, 'down');
        equal(пара([{ reps: 15 }], [{ reps: 14 }]).items[0].verdict, 'same');
    });

    it('у силового любая прибавка веса — перемена; повторения при том же весе — по порогу', () => {
        const ЖИМ = { id: 'bp', name: 'Жим', kind: 'weight' };

        equal(пара([{ reps: 8, weight: 60 }], [{ reps: 8, weight: 62.5 }], {}, ЖИМ).items[0].verdict, 'up');
        equal(пара([{ reps: 8, weight: 60 }], [{ reps: 9, weight: 60 }], {}, ЖИМ).items[0].verdict, 'same');
        equal(пара([{ reps: 8, weight: 60 }], [{ reps: 10, weight: 60 }], {}, ЖИМ).items[0].verdict, 'up');
        equal(пара([{ reps: 8, weight: 60 }], [{ reps: 8, weight: 57.5 }], {}, ЖИМ).items[0].verdict, 'down');
    });

    it('у времени порог — пять секунд', () => {
        const ПЛАНКА = { id: 'pl', name: 'Планка', kind: 'time' };

        equal(пара([{ duration: 60 }], [{ duration: 64 }], {}, ПЛАНКА).items[0].verdict, 'same');
        equal(пара([{ duration: 60 }], [{ duration: 65 }], {}, ПЛАНКА).items[0].verdict, 'up');
        equal(пара([{ duration: 60 }], [{ duration: 50 }], {}, ПЛАНКА).items[0].verdict, 'down');
    });

    it('у дистанции порога нет: любая разница — перемена', () => {
        const БЕГ = { id: 'run', name: 'Бег', kind: 'distance' };

        equal(пара([{ distance: 5000 }], [{ distance: 5100 }], {}, БЕГ).items[0].verdict, 'up');
        equal(пара([{ distance: 5000 }], [{ distance: 4900 }], {}, БЕГ).items[0].verdict, 'down');
        equal(пара([{ distance: 5000 }], [{ distance: 5000 }], {}, БЕГ).items[0].verdict, 'same');
    });

    it('одно занятие в окне — сравнивать не с чем, и это сказано', () => {
        const все = собрать([провести(деньN(-3), 'sq', [{ reps: 15 }])]);
        const { items, single } = month.exercises({ window: ОКНО, ...все, exercises: словарь });

        equal(items.length, 0);
        equal(single.map((s) => s.name).join(), 'Приседания');
    });

    it('занятия до окна не считаются «первым»', () => {
        const все = собрать([
            провести(деньN(-40), 'sq', [{ reps: 30 }]),
            провести(деньN(-3), 'sq', [{ reps: 15 }])
        ]);

        const { items, single } = month.exercises({ window: ОКНО, ...все, exercises: словарь });

        equal(items.length, 0, 'в окне занятие одно: «упало с 30 до 15» — выдумка');
        equal(single.length, 1);
    });

    it('зарядка в прогресс не идёт', () => {
        const все = собрать([
            провести(деньN(-20), 'sq', [{ reps: 40 }], { type: 'Зарядка' }),
            провести(деньN(-2), 'sq', [{ reps: 20 }], { type: 'Зарядка' })
        ]);

        const { items, single } = month.exercises({ window: ОКНО, ...все, exercises: словарь });

        equal(items.length + single.length, 0);
    });

    it('сперва новость, потом то, что стоит на месте', () => {
        const А = { id: 'a', name: 'А', kind: 'reps' };
        const Б = { id: 'b', name: 'Б', kind: 'reps' };
        const В = { id: 'v', name: 'В', kind: 'reps' };
        const Г = { id: 'g', name: 'Г', kind: 'reps' };

        const все = собрать([
            провести(деньN(-20), 'a', [{ reps: 10 }]), провести(деньN(-2), 'a', [{ reps: 10 }]),
            провести(деньN(-20), 'b', [{ reps: 10 }]), провести(деньN(-2), 'b', [{ reps: 5 }]),
            провести(деньN(-20), 'v', [{ reps: 10 }]), провести(деньN(-2), 'v', [{ reps: 20 }]),
            провести(деньN(-20), 'g', [{ reps: 10 }]), провести(деньN(-2), 'g', [{ reps: 10 }])
        ]);

        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { a: А, b: Б, v: В, g: Г } });

        equal(items.map((x) => x.verdict).join(), 'up,down,same,same');
        equal(items[0].name, 'В');
        equal(items[1].name, 'Б');
    });

    describe('рекорд', () => {

        it('лучший подход окна лучше всего, что было до него', () => {
            const все = собрать([
                провести(деньN(-60), 'sq', [{ reps: 18 }]),
                провести(деньN(-20), 'sq', [{ reps: 15 }]),
                провести(деньN(-2), 'sq', [{ reps: 20 }])
            ]);

            const { items } = month.exercises({ window: ОКНО, ...все, exercises: словарь });

            equal(items[0].record, true);
        });

        it('не побил прежнего — не рекорд; прежнего нет — тоже не рекорд', () => {
            const раньше = собрать([
                провести(деньN(-60), 'sq', [{ reps: 30 }]),
                провести(деньN(-20), 'sq', [{ reps: 15 }]),
                провести(деньN(-2), 'sq', [{ reps: 20 }])
            ]);

            equal(month.exercises({ window: ОКНО, ...раньше, exercises: словарь }).items[0].record, false);

            const впервые = пара([{ reps: 15 }], [{ reps: 20 }]);
            equal(впервые.items[0].record, false, 'до окна ничего не было — первый результат не рекорд');
        });

        it('там, где записана резинка, рекорда нет: на жёлтой и на красной он разный', () => {
            const gear = [{ kind: 'tube', color: 'yellow', count: 1 }];

            const все = собрать([
                провести(деньN(-60), 'sq', [{ reps: 18 }]),
                провести(деньN(-20), 'sq', [{ reps: 15, gear }]),
                провести(деньN(-2), 'sq', [{ reps: 20, gear }])
            ]);

            equal(month.exercises({ window: ОКНО, ...все, exercises: словарь }).items[0].record, false);
        });

        it('резинка была до окна, а в окне её нет — рекорда тоже нет', () => {
            const gear = [{ kind: 'tube', color: 'yellow', count: 1 }];

            const все = собрать([
                провести(деньN(-60), 'sq', [{ reps: 10, gear }]),
                провести(деньN(-20), 'sq', [{ reps: 15 }]),
                провести(деньN(-2), 'sq', [{ reps: 20 }])
            ]);

            equal(month.exercises({ window: ОКНО, ...все, exercises: словарь }).items[0].record, false,
                'прежний результат на резинке: сравнивать с ним значит сравнивать разные ступени');
        });

        it('повторил прежний лучший результат — не побил, рекорда нет', () => {
            const все = собрать([
                провести(деньN(-60), 'sq', [{ reps: 20 }]),
                провести(деньN(-20), 'sq', [{ reps: 15 }]),
                провести(деньN(-2), 'sq', [{ reps: 20 }])
            ]);

            equal(month.exercises({ window: ОКНО, ...все, exercises: словарь }).items[0].record, false);
        });

    });

    describe('резинка: повторения на другой ступени не сравнить', () => {

        const ЖЁЛТАЯ = [{ kind: 'tube', color: 'yellow', count: 1 }];
        const КРАСНАЯ = [{ kind: 'tube', color: 'red', count: 1 }];
        const ЖЁЛТАЯ_И_КРАСНАЯ = [...ЖЁЛТАЯ, ...КРАСНАЯ];

        const инв = inventory.normalize(null);

        const с = (было, стало, gearА, gearБ) => пара(
            [{ reps: было }], [{ reps: стало }],
            { первое: { gear: gearА }, последнее: { gear: gearБ }, inv: инв }
        ).items[0];

        it('та же ступень — оценка обычная', () => {
            equal(с(42, 38, ЖЁЛТАЯ, ЖЁЛТАЯ).verdict, 'down');
            equal(с(38, 42, ЖЁЛТАЯ, ЖЁЛТАЯ).verdict, 'up');
            equal(с(42, 42, ЖЁЛТАЯ, ЖЁЛТАЯ).verdict, 'same');
        });

        it('спад на ступени выше — не провал: оценки нет, ступень названа', () => {
            const x = с(42, 38, ЖЁЛТАЯ, ЖЁЛТАЯ_И_КРАСНАЯ);

            equal(x.verdict, 'other');
            equal(x.step, 'up');
        });

        it('прирост на ступени выше — прибавка', () => {
            const x = с(38, 42, ЖЁЛТАЯ, ЖЁЛТАЯ_И_КРАСНАЯ);

            equal(x.verdict, 'up');
            equal(x.step, 'up');
        });

        it('прирост на ступени ниже — не заслуга, спад на ступени ниже — спад', () => {
            equal(с(38, 42, ЖЁЛТАЯ_И_КРАСНАЯ, ЖЁЛТАЯ).verdict, 'other');
            equal(с(42, 38, ЖЁЛТАЯ_И_КРАСНАЯ, ЖЁЛТАЯ).verdict, 'down');
        });

        it('красная вместо жёлтой без килограммов: выше или ниже — не известно', () => {
            const x = с(42, 38, ЖЁЛТАЯ, КРАСНАЯ);

            equal(x.verdict, 'other');
            equal(x.step, 'other');
        });

        it('те же повторения на другой ступени — не «без перемен»', () => {
            const x = с(42, 42, ЖЁЛТАЯ, ЖЁЛТАЯ_И_КРАСНАЯ);

            equal(x.verdict, 'other', 'новость спрятало бы «без перемен»');
            equal(x.step, 'up');
        });

        it('у одной стороны резинки нет — ступень не выдумывается', () => {
            const x = с(42, 38, undefined, ЖЁЛТАЯ);

            equal(x.verdict, 'down');
            equal(x.step, null);
        });

    });

});

describe('Месяц: недобор и перевыполнение по занятиям', () => {

    const УПР = { sq: { id: 'sq', name: 'Приседания', kind: 'reps' } };

    /** Занятие с планом «цель повторений» и тем, что вышло. */
    const сПланом = (n, цель, вышло, id = 'sq', extra = {}) => провести(
        деньN(n), id, вышло.map((reps) => ({ reps })),
        { plan: [{ exerciseId: id, plannedSets: вышло.length, targetReps: цель, skipped: false, ...extra }] }
    );

    it('считает занятия окна: недобор три из пяти', () => {
        const все = собрать([
            сПланом(-25, 20, [20, 20, 20]),
            сПланом(-20, 20, [20, 10, 10]),
            сПланом(-15, 20, [20, 12, 12]),
            сПланом(-10, 20, [20, 10, 10]),
            сПланом(-5, 20, [20, 19, 20])
        ]);

        const { under, over } = month.gaps({ window: ОКНО, ...все, exercises: УПР });

        equal(under.length, 1);
        equal(under[0].name, 'Приседания');
        equal(under[0].count, 3);
        equal(under[0].times, 5, 'из пяти занятий, где упражнение делали по плану');
        equal(over.length, 0);
    });

    it('перевыполнение — зеркало недобора', () => {
        const все = собрать([
            сПланом(-10, 15, [15, 20, 20]),
            сПланом(-5, 15, [15, 15, 15])
        ]);

        const { under, over } = month.gaps({ window: ОКНО, ...все, exercises: УПР });

        equal(over[0].count, 1);
        equal(over[0].times, 2);
        equal(under.length, 0);
    });

    it('занятия вне окна и зарядка не считаются', () => {
        const все = собрать([
            сПланом(-40, 20, [20, 10, 10]),
            сПланом(0, 20, [20, 10, 10])
        ]);

        const { under } = month.gaps({ window: ОКНО, ...все, exercises: УПР });

        equal(under.length, 0);
    });

    it('упражнение на время в минутах не меряется', () => {
        const БАСКЕТБОЛ = { bb: { id: 'bb', name: 'Баскетбол', kind: 'time', timeUnit: 'min' } };

        const все = собрать([
            сПланом(-5, 90, [10, 10], 'bb', { targetReps: 90 }),
            сПланом(-4, 90, [10, 10], 'bb', { targetReps: 90 })
        ]);

        const { under } = month.gaps({ window: ОКНО, ...все, exercises: БАСКЕТБОЛ });

        equal(under.length, 0, 'в плане минуты, а подход записан в секундах');
    });

    it('упражнение, отмеченное в плане пропущенным, в «из скольких» не входит', () => {
        const все = собрать([
            сПланом(-10, 20, [20, 10, 10]),
            сПланом(-5, 20, [20, 20, 20], 'sq', { skipped: true })
        ]);

        const { under } = month.gaps({ window: ОКНО, ...все, exercises: УПР });

        equal(under[0].times, 1, 'пропущенное по плану — не «раз, когда делали по плану»');
        equal(under[0].count, 1);
    });

    it('упражнение, которого в занятии не делали, в «из скольких» не входит', () => {
        const все = собрать([
            сПланом(-10, 20, [20, 10, 10]),
            провести(деньN(-5), 'other', [{ reps: 10 }], {
                plan: [{ exerciseId: 'sq', plannedSets: 3, targetReps: 20, skipped: false }]
            })
        ]);

        const { under } = month.gaps({ window: ОКНО, ...все, exercises: { ...УПР, other: { id: 'other', name: 'Другое' } } });

        equal(under[0].times, 1);
        equal(under[0].count, 1);
    });

});

describe('Исполнение плана отдаёт закрытые дни', () => {

    it('closed — те дни плана, что закрыты, с допуском в день', () => {
        const день = (n) => dates.addDays(ОКНО.today, n);
        const дни = [-5, -4, -3].map((n) => ({ day: день(n), session: { name: 'С' } }));
        const сделано = new Set([день(-5), день(-2)]); // -5 в свой день, -2 закрывает соседний -3

        const итог = progress.adherence(дни, сделано);

        equal(итог.closed.length, итог.done);
        assert(итог.closed.includes(день(-5)));
        assert(итог.closed.includes(день(-3)), 'сосед закрыт соседней тренировкой');
        assert(!итог.closed.includes(день(-4)));
    });

    it('пусто — closed пустой массив, а не undefined', () => {
        equal(progress.adherence([], new Set()).closed.length, 0);
    });

});

describe('Честная ступень: одно правило для подхода и для месяца', () => {

    const ЖЁЛТАЯ = [{ kind: 'tube', color: 'yellow', count: 1 }];
    const ЕЩЁ_КРАСНАЯ = [...ЖЁЛТАЯ, { kind: 'tube', color: 'red', count: 1 }];
    const инв = inventory.normalize(null);

    const лучше = { better: true, parts: ['+4 повт.'] };
    const хуже = { better: false, parts: ['−4 повт.'] };

    it('без резинки у обеих сторон ступени нет, оценка прежняя', () => {
        const v = inventory.verdict(инв, лучше, undefined, undefined);

        equal(v.куда, null);
        equal(v.ступень, false);
        equal(v.better, true);
    });

    it('резинка записана только у одной стороны — ступени нет, оценка прежняя', () => {
        const до = inventory.verdict(инв, лучше, undefined, ЕЩЁ_КРАСНАЯ);
        const после = inventory.verdict(инв, лучше, ЖЁЛТАЯ, []);

        equal(до.куда, null, 'прошлый раз без записи — «выше» было бы выдумкой');
        equal(до.better, true);
        equal(после.куда, null);
        equal(после.better, true);
    });

    it('выше и больше повторений — прибавка; выше и меньше — не провал', () => {
        equal(inventory.verdict(инв, лучше, ЖЁЛТАЯ, ЕЩЁ_КРАСНАЯ).better, true);
        equal(inventory.verdict(инв, хуже, ЖЁЛТАЯ, ЕЩЁ_КРАСНАЯ).better, null);
    });

    it('ниже и меньше повторений — спад; ниже и больше — не заслуга', () => {
        equal(inventory.verdict(инв, хуже, ЕЩЁ_КРАСНАЯ, ЖЁЛТАЯ).better, false);
        equal(inventory.verdict(инв, лучше, ЕЩЁ_КРАСНАЯ, ЖЁЛТАЯ).better, null);
    });

    it('та же ступень — оценка не трогается', () => {
        equal(inventory.verdict(инв, хуже, ЖЁЛТАЯ, ЖЁЛТАЯ).better, false);
        equal(inventory.verdict(инв, хуже, ЖЁЛТАЯ, ЖЁЛТАЯ).ступень, false);
    });

    it('без разбора повторений (delta = null) оценки нет, ступень называется', () => {
        const v = inventory.verdict(инв, null, ЖЁЛТАЯ, ЕЩЁ_КРАСНАЯ);

        equal(v.better, null);
        equal(v.куда, 'up');
        equal(v.ступень, true);
    });

});

describe('Месяц: ход упражнения для графика', () => {

    const ПРИСЕДАНИЯ = { id: 'sq', name: 'Приседания', kind: 'reps' };
    const ЖЁЛТАЯ = [{ kind: 'tube', color: 'yellow', count: 1 }];
    const ЕЩЁ_КРАСНАЯ = [...ЖЁЛТАЯ, { kind: 'tube', color: 'red', count: 1 }];
    const инв = inventory.normalize(null);

    /** Ход упражнения по занятиям: [день, подходы] — день отсчитывается назад от сегодня. */
    function ход(занятия, упр = ПРИСЕДАНИЯ, inv = null) {
        const все = собрать(занятия.map(([n, подходы]) => провести(деньN(n), упр.id, подходы)));
        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { [упр.id]: упр }, inv });

        return month.trend(items[0], inv);
    }

    const значения = (т) => т.segments.map((сегмент) => сегмент.map((p) => p.value));

    it('одна точка — одно занятие, рабочий результат лучшего подхода, от старых к свежим', () => {
        const т = ход([
            [-2, [{ reps: 20 }, { reps: 18 }]],
            [-20, [{ reps: 15 }, { reps: 14 }]],
            [-10, [{ reps: 18 }]]
        ]);

        equal(JSON.stringify(значения(т)), '[[15,18,20]]');
        assert(т.segments[0].every((p, i, все) => i === 0 || p.at > все[i - 1].at), 'по времени вперёд');
        equal(т.unit, 'reps');
        equal(т.stepBreaks, 0);
    });

    it('у времени — секунды, у силового — вес, у дистанции — метры', () => {
        const ПЛАНКА = { id: 'pl', name: 'Планка', kind: 'time' };
        const ЖИМ = { id: 'bp', name: 'Жим', kind: 'weight' };
        const БЕГ = { id: 'run', name: 'Бег', kind: 'distance' };

        equal(JSON.stringify(значения(ход([[-20, [{ duration: 60 }, { duration: 55 }]], [-2, [{ duration: 75 }]]], ПЛАНКА))), '[[60,75]]');
        equal(JSON.stringify(значения(ход([[-20, [{ reps: 8, weight: 60 }]], [-2, [{ reps: 8, weight: 62.5 }]]], ЖИМ))), '[[60,62.5]]');
        equal(JSON.stringify(значения(ход([[-20, [{ distance: 5000 }]], [-2, [{ distance: 5200 }]]], БЕГ))), '[[5000,5200]]');
        equal(ход([[-20, [{ duration: 60 }]], [-2, [{ duration: 75 }]]], ПЛАНКА).unit, 'time');
    });

    it('молчание дольше трёх недель рвёт линию: прямая через пропуск не ход', () => {
        const рвётся = ход([[-27, [{ reps: 15 }]], [-2, [{ reps: 20 }]]]);
        const держится = ход([[-27, [{ reps: 15 }]], [-6, [{ reps: 20 }]]]);

        equal(рвётся.segments.length, 2);
        equal(рвётся.stepBreaks, 0, 'причина — пропуск, а не резинка');
        equal(держится.segments.length, 1, 'ровно три недели — ещё не пропуск');
    });

    it('смена ступени резинки рвёт линию и считается: 42 на жёлтой — не то же, что 42 на красной', () => {
        const все = собрать([
            провести(деньN(-20), 'sq', [{ reps: 42, gear: ЖЁЛТАЯ }]),
            провести(деньN(-10), 'sq', [{ reps: 44, gear: ЖЁЛТАЯ }]),
            провести(деньN(-2), 'sq', [{ reps: 38, gear: ЕЩЁ_КРАСНАЯ }])
        ]);

        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { sq: ПРИСЕДАНИЯ }, inv: инв });
        const т = month.trend(items[0], инв);

        equal(JSON.stringify(значения(т)), '[[42,44],[38]]');
        equal(т.stepBreaks, 1);
    });

    it('ступень ниже тоже рвёт линию, а та же ступень — нет', () => {
        const ступени = (первая, вторая) => {
            const все = собрать([
                провести(деньN(-20), 'sq', [{ reps: 40, gear: первая }]),
                провести(деньN(-2), 'sq', [{ reps: 40, gear: вторая }])
            ]);
            const { items } = month.exercises({ window: ОКНО, ...все, exercises: { sq: ПРИСЕДАНИЯ }, inv: инв });

            return month.trend(items[0], инв);
        };

        equal(ступени(ЕЩЁ_КРАСНАЯ, ЖЁЛТАЯ).segments.length, 2, 'вниз');
        equal(ступени(ЖЁЛТАЯ, ЖЁЛТАЯ).segments.length, 1, 'та же');
    });

    it('красная вместо жёлтой — ступень «другая»: выше или ниже не сказать, но сравнивать нельзя, и линия рвётся', () => {
        const КРАСНАЯ = [{ kind: 'tube', color: 'red', count: 1 }];

        const все = собрать([
            провести(деньN(-20), 'sq', [{ reps: 40, gear: ЖЁЛТАЯ }]),
            провести(деньN(-2), 'sq', [{ reps: 40, gear: КРАСНАЯ }])
        ]);

        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { sq: ПРИСЕДАНИЯ }, inv: инв });
        const т = month.trend(items[0], инв);

        equal(т.segments.length, 2);
        equal(т.stepBreaks, 1);
    });

    it('запись без резинки с одной стороны линию не рвёт: сравнивать не с чем, а не не то', () => {
        const все = собрать([
            провести(деньN(-20), 'sq', [{ reps: 40 }]),
            провести(деньN(-2), 'sq', [{ reps: 42, gear: ЖЁЛТАЯ }])
        ]);

        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { sq: ПРИСЕДАНИЯ }, inv: инв });

        equal(month.trend(items[0], инв).segments.length, 1);
    });

    it('занятие до окна в ход не идёт', () => {
        const все = собрать([
            провести(деньN(-40), 'sq', [{ reps: 30 }]),
            провести(деньN(-20), 'sq', [{ reps: 15 }]),
            провести(деньN(-2), 'sq', [{ reps: 20 }])
        ]);

        const { items } = month.exercises({ window: ОКНО, ...все, exercises: { sq: ПРИСЕДАНИЯ } });

        equal(JSON.stringify(значения(month.trend(items[0]))), '[[15,20]]');
    });

});

describe('Месяц: вес в окне для графика', () => {

    const замер = (n, weight, час = 8) => ({ at: деньN(n, час), weight });

    it('замеры окна — по времени вперёд; до окна и сегодняшний не идут', () => {
        const ряд = month.weights({
            window: ОКНО,
            weights: [замер(0, 83.0), замер(-2, 83.4), замер(-40, 90), замер(-27, 85.0), замер(-10, 84.2)]
        });

        equal(ряд.map((p) => p.weight).join(), '85,84.2,83.4');
        assert(ряд.every((p, i, все) => i === 0 || p.at > все[i - 1].at));
    });

    it('мусор и нули не идут в график', () => {
        const ряд = month.weights({
            window: ОКНО,
            weights: [замер(-5, 0), замер(-4, NaN), { at: NaN, weight: 80 }, замер(-3, 83.1), null]
        });

        equal(ряд.length, 1);
        equal(ряд[0].weight, 83.1);
    });

    it('замеров нет — пустой ряд', () => {
        equal(month.weights({ window: ОКНО, weights: [] }).length, 0);
        equal(month.weights({ window: ОКНО }).length, 0);
    });

});

