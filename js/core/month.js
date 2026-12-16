/**
 * Месяц — четыре последние недели одним взглядом (§70 ТЗ, Р-269).
 *
 * Здесь нет своих выводов. Всё, что экран «Месяц» говорит, приложение уже умеет
 * говорить в других местах: исполнение плана и недобор по числам («Как идёт
 * программа», §63), ход тела и питания («Кондиции», §66), результат упражнения к
 * прошлому разу (§15.1). Этот модуль лишь режет те же данные на четыре недели
 * и раскладывает рядом, чтобы не собирать ответ из пяти экранов самому.
 *
 * Единственный расчёт, которого раньше не было, — прогресс по упражнению за окно:
 * лучший подход первого занятия против лучшего подхода последнего. Но и он собран из
 * готового: лучший подход и разницу даёт `records`, а то, что повторения на другой
 * резинке не сравнить, решает `inventory.verdict` — то же правило, что у строки
 * «к прошлому разу» на экране подхода.
 *
 * Расчёты чистые: данные приносят снаружи, в базу модуль не ходит.
 */

import { dates } from './dates.js';
import { records } from './records.js';
import { inventory } from './inventory.js';
import { progress } from './progress.js';
import { stats } from './stats.js';
import { isBackground } from './rhythm.js';
import { health } from './health.js';
import { intake } from './intake.js';
import { plan as planCore } from './plan.js';

/** Сколько недель в окне. Четыре: сказано им самим («последние четыре недели»). */
export const WEEKS = 4;

/**
 * Что меньше этого — разброс, а не перемена.
 *
 * Те же два повторения и пять секунд, что у перевыполнения плана (§63, Р-220). Разные пороги у двух экранов значили бы, что одно и то же
 * упражнение на одном «выросло», а на другом «без перемен».
 */
export const NOISE = { повторений: 2, секунд: 5 };

/** Порядок строк прогресса: сперва новость, потом то, что стоит на месте. */
const ПОРЯДОК = { up: 0, down: 1, other: 2, same: 3 };

/** Есть ли у подходов записанная резинка. */
const сРезинкой = (sets) => sets.some((s) => Array.isArray(s?.gear) && s.gear.length > 0);

/** Годные замеры тела по времени вперёд: без нуля, мусора и пустых дат. */
const годныеЗамеры = (weights = []) => weights
    .filter((r) => r && Number.isFinite(r.at) && Number(r.weight) > 0)
    .sort((a, b) => a.at - b.at);

export const month = {

    WEEKS,
    NOISE,

    /**
     * Окно: четыре недели по семь полных дней, последним — вчерашний (Р-73).
     *
     * Сегодняшний день не входит: он не кончился, и неделя с половиной занятия
     * объявляла бы спад ровно в тот день, когда человек собирался заниматься.
     * Недели не календарные (с понедельника), а скользящие: последняя — это
     * семь дней до сегодняшнего, как в «Как идёт программа». Границы считаются
     * календарными днями, а не кратными 86 400 секундам (Р-218).
     *
     * Возвращает { today, from, to, weeks: [{ from, to }] }; конец исключён.
     */
    window(now = Date.now()) {
        const today = dates.startOfDay(now);
        const from = dates.addDays(today, -7 * WEEKS);

        const weeks = Array.from({ length: WEEKS }, (_, i) => ({
            from: dates.addDays(from, 7 * i),
            to: dates.addDays(from, 7 * (i + 1))
        }));

        return { today, from, to: today, weeks };
    },

    /**
     * Дни плана внутри окна — для «исполнения по неделям».
     *
     * План развёртывается от начала окна, но не раньше своего начала и не позже
     * своего конца: до начала дней плана нет, и «пропущенным» их объявлять нельзя.
     * Развёртка идёт вперёд на заданное число дней, а будущий план начинается уже
     * за окном — поэтому берутся только прошедшие дни окна (§63).
     *
     * Идёт ли план «прямо сейчас», не спрашивается: план, закончившийся на прошлой
     * неделе, свои дни в окне прожил, и стереть их из месяца значило бы соврать,
     * что человеку ничего не задавали.
     */
    planDays(план, window) {
        if (!план?.text) return [];

        return planCore.expand(план, { from: window.from, days: 7 * WEEKS })
            .map((d) => ({ day: dates.startOfDay(d.at), session: d.session }))
            .filter((d) => d.day >= window.from && d.day < window.to);
    },

    /**
     * Таблица по неделям: занятия, подходы, вес, съеденное.
     *
     * entries — сводки тренировок; sets — все подходы; days — дни плана из
     * `planDays`; weights — замеры тела; meals — записи еды; goal — куда хорошо
     * идти весу ('down' | 'up' | null).
     *
     * Краска только там, где есть с чем сравнить (§66, Р-134):
     *  — «Занятий» — с планом: все дни закрыты — хорошо, два и больше пропуска за
     *    неделю — стоит посмотреть, один — жизнь, о нём молчим (§63);
     *  — «Вес» — со своим ходом и целью: без цели и меньше шума — без краски;
     *  — «Подходов» и «Съедено» без краски. У подходов нет нормы: неделя могла
     *    быть лёгкой по плану. Съеденное без ограничителя сравнивать не с чем, а с
     *    ограничителем оно сравнивается на «Кондициях».
     *
     * Зарядка в счёт не идёт — как везде (Р-33, Р-64, Р-66).
     */
    weekly({ window, entries = [], sets = [], days = [], weights = [], meals = [], goal = null } = {}) {
        const рабочиеСводки = entries.filter((e) => e?.workout && !isBackground(e.workout));
        const фоновые = new Set(entries.filter((e) => e?.workout && isBackground(e.workout)).map((e) => e.workout.id));
        const работа = sets.filter((s) => s && !s.deletedAt && !фоновые.has(s.workoutId));

        const сделаноВ = new Set(рабочиеСводки.map((e) => dates.startOfDay(e.workout.startedAt)));
        const разбор = days.some((d) => d.session)
            ? progress.adherence(days, сделаноВ, { from: window.from, to: window.to })
            : null;
        const закрытые = new Set(разбор?.closed || []);

        const замеры = годныеЗамеры(weights);

        // С чем сравнивается вес первой недели: с последним замером до окна, если он был
        let прежний = [...замеры].reverse().find((r) => r.at < window.from)?.weight ?? null;
        if (прежний !== null) прежний = Number(прежний);

        const недели = window.weeks.map((w) => {
            const внутри = (ts) => ts >= w.from && ts < w.to;

            const занятий = рабочиеСводки.filter((e) => внутри(e.workout.startedAt)).length;
            const дниПлана = days.filter((d) => d.session && внутри(d.day));
            const запланировано = дниПлана.length || null;
            const закрыто = запланировано ? дниПлана.filter((d) => закрытые.has(d.day)).length : null;

            const состояние = запланировано === null ? null
                : закрыто >= запланировано ? health.ХОРОШО
                : запланировано - закрыто >= progress.MISSED ? health.СМОТРЕТЬ
                : health.СПРАВКА;

            const взвешивания = замеры.filter((r) => внутри(r.at));
            const вес = взвешивания.length ? Number(взвешивания[взвешивания.length - 1].weight) : null;

            const ход = вес !== null && прежний !== null
                ? health.trend(прежний, вес, { goodDirection: goal, noise: health.ШУМ.weight })
                : null;

            if (вес !== null) прежний = вес;

            return {
                from: w.from,
                to: w.to,
                workouts: занятий,
                planned: запланировано,
                closed: закрыто,
                state: состояние,
                sets: работа.filter((s) => внутри(s.performedAt)).length,
                weight: вес,
                weightTrend: ход,
                intake: intake.average(meals, { now: w.to, days: 7 })
            };
        });

        const сумма = (поле) => недели.reduce((a, w) => a + (w[поле] || 0), 0);
        const естьПлан = недели.some((w) => w.planned !== null);

        return {
            weeks: недели,
            totals: {
                workouts: сумма('workouts'),
                sets: сумма('sets'),
                planned: естьПлан ? сумма('planned') : null,
                closed: естьПлан ? сумма('closed') : null
            },
            shifted: разбор?.shifted || 0
        };
    },

    /**
     * Прогресс по упражнениям: первое занятие окна против последнего.
     *
     * Сравниваются лучшие подходы занятий (`records.best`), а не средние и не суммы:
     * так же, как на карточке упражнения. Меньше двух занятий в окне — сравнивать не
     * с чем; такие упражнения называются отдельно, а не молчанием (`single`).
     *
     * Вердикт: 'up' | 'down' | 'other' | 'same'. Меньше порога (`NOISE`) — 'same'.
     * 'other' — изменилось, но оценки нет: ступень резинки другая, и повторения на ней
     * не сравнить (`inventory.verdict`), либо вес вырос, а повторения упали. Одинаковое
     * число на другой ступени тоже 'other': это новость, и «без перемен» её бы спрятало.
     *
     * `record` — лучший подход окна побил всё, что было до него. Не ставится там, где
     * записана резинка: рекорд на жёлтой и рекорд на красной — разные рекорды, а
     * делить их по ступеням приложение пока не умеет.
     *
     * exercises — id → упражнение (с `name` и `kind`); inv — инвентарь для ступеней.
     */
    exercises({ window, entries = [], sets = [], exercises = {}, inv = null } = {}) {
        const фоновые = new Set(entries.filter((e) => e?.workout && isBackground(e.workout)).map((e) => e.workout.id));
        const по = new Map();

        for (const s of sets) {
            if (!s || s.deletedAt || фоновые.has(s.workoutId)) continue;

            if (!по.has(s.exerciseId)) по.set(s.exerciseId, []);
            по.get(s.exerciseId).push(s);
        }

        const items = [];
        const single = [];

        for (const [id, все] of по) {
            const внутри = все.filter((s) => s.performedAt >= window.from && s.performedAt < window.to);
            if (!внутри.length) continue;

            const упр = exercises[id] || {};
            const имя = упр.name || '';
            const занятия = records.sessions(внутри);

            if (занятия.length < 2) {
                single.push({ exerciseId: id, name: имя });
                continue;
            }

            const первое = занятия[0];
            const последнее = занятия[занятия.length - 1];
            const kind = упр.kind;

            const было = records.best(первое.sets, kind);
            const стало = records.best(последнее.sets, kind);
            if (!было || !стало) continue;

            const measure = records.measure([...первое.sets, ...последнее.sets], kind);
            const delta = records.delta(стало, было, measure);
            const существенно = delta && delta.parts.length > 0 && значима(measure, стало, было);

            // Ниже порога разброса оценки нет — судить о ступени всё равно можно
            const { куда, better } = inventory.verdict(inv, существенно ? delta : null, было.gear, стало.gear);

            let verdict = !существенно ? 'same'
                : better === true ? 'up'
                : better === false ? 'down'
                : 'other';

            // Те же повторения на другой ступени — новость, а не «без перемен»
            const ступень = куда === 'up' || куда === 'down' || куда === 'other' ? куда : null;
            if (verdict === 'same' && ступень) verdict = 'other';

            const до = все.filter((s) => s.performedAt < window.from);
            const лучшийДо = records.best(до, kind);
            const сравнить = records.COMPARE[records.measure(все, kind)] || records.COMPARE.weight;

            const рекорд = !!лучшийДо && !сРезинкой(внутри) && !сРезинкой(до)
                && сравнить(records.best(внутри, kind), лучшийДо) > 0;

            items.push({
                exerciseId: id,
                name: имя,
                kind: measure,
                sessions: занятия,
                was: { at: первое.performedAt, set: было },
                now: { at: последнее.performedAt, set: стало },
                parts: delta?.parts || [],
                verdict,
                step: ступень,
                record: рекорд
            });
        }

        items.sort((a, b) => ПОРЯДОК[a.verdict] - ПОРЯДОК[b.verdict]
            || b.sessions.length - a.sessions.length
            || a.name.localeCompare(b.name, 'ru'));

        single.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

        return { items, single };
    },

    /**
     * Где за окно план не выполнен по числам и где перевыполнен — по занятиям.
     *
     * Тот же разбор, что в «Как идёт программа» (§63, Р-216, Р-220), но не по
     * последнему занятию, а по каждому занятию окна: за месяц вопрос другой — не
     * «что поправить сейчас», а «как часто». «Ниже плана 3 раза из 5» говорит о
     * привычке, одно «ниже плана» — об усталости в один день.
     *
     * Показывать ли «поправить план» — не здесь: эти строки справочные.
     *
     * Возвращает { under: [{ exerciseId, name, times, count }], over: [...] },
     * где times — сколько занятий окна это упражнение вообще делали по плану.
     */
    gaps({ window, entries = [], sets = [], exercises = {} } = {}) {
        const имена = Object.fromEntries(Object.entries(exercises).map(([id, e]) => [id, e.name]));

        const занятия = entries
            .map((e) => e?.workout)
            .filter((w) => w && !isBackground(w) && w.plan?.length && w.startedAt >= window.from && w.startedAt < window.to);

        const по = new Map();

        for (const w of занятия) {
            const свои = sets.filter((s) => s && s.workoutId === w.id && !s.deletedAt);

            // Упражнения на время в минутах не меряем (Р-220): подход записан в секундах
            const меряем = w.plan.filter((п) => exercises[п.exerciseId]?.timeUnit !== 'min');

            const ниже = new Set(progress.shortfall(меряем, свои, { names: имена }).map((н) => н.exerciseId));
            const выше = new Set(progress.overshoot(меряем, свои, { names: имена }).map((н) => н.exerciseId));

            const учтено = new Set();

            for (const п of w.plan) {
                if (!п || п.skipped || учтено.has(п.exerciseId)) continue;
                if (!свои.some((s) => s.exerciseId === п.exerciseId)) continue;

                учтено.add(п.exerciseId);

                const запись = по.get(п.exerciseId) || { exerciseId: п.exerciseId, name: имена[п.exerciseId] || '', times: 0, under: 0, over: 0 };

                запись.times += 1;
                if (ниже.has(п.exerciseId)) запись.under += 1;
                if (выше.has(п.exerciseId)) запись.over += 1;

                по.set(п.exerciseId, запись);
            }
        }

        const все = [...по.values()];

        const сказать = (поле) => все
            .filter((з) => з[поле] > 0)
            .map((з) => ({ exerciseId: з.exerciseId, name: з.name, times: з.times, count: з[поле] }))
            .sort((a, b) => b.count / b.times - a.count / a.times || b.count - a.count || a.name.localeCompare(b.name, 'ru'));

        return { under: сказать('under'), over: сказать('over') };
    },

    /**
     * Ход упражнения за окно для графика: одна точка — одно занятие (Р-270).
     *
     * Величина та же, что на карточке упражнения (`stats.exerciseSeries`, «рабочий
     * результат» занятия), а не своя: две линии одного упражнения с разными числами
     * были бы третьим голосом.
     *
     * Линия рвётся в двух случаях, и оба — честность, а не оформление:
     *  — молчание дольше трёх недель (`stats.GAP_MS`): прямая через пропуск изображает
     *    ход там, где его не было (§25);
     *  — смена ступени резинки, выше, ниже или другая (`inventory.compare`): 42 на жёлтой —
     *    не то же, что 42 на красной (§69, Р-268), и линия, их соединяющая, нарисовала бы
     *    спад или рост, которого оценкой мы не называем. Запись без резинки с одной из
     *    сторон ступень не меняет: сравнивать не с чем.
     *
     * item — упражнение из `exercises`; inv — инвентарь для ступеней.
     * Возвращает { unit, segments: [[{ at, value, workoutId }]], stepBreaks }, где
     * stepBreaks — сколько разрывов из-за резинки (о них экран говорит словами).
     */
    trend(item, inv = null) {
        const занятия = item?.sessions || [];
        const ряд = stats.exerciseSeries(занятия.flatMap((s) => s.sets), item?.kind);

        const резинка = new Map(занятия.map((s) => [
            s.workoutId,
            s.sets.find((p) => Array.isArray(p?.gear) && p.gear.length > 0)?.gear || null
        ]));

        const segments = [];
        let текущий = [];
        let stepBreaks = 0;

        for (const точка of ряд) {
            const прежняя = текущий[текущий.length - 1];

            if (прежняя) {
                const пропуск = точка.at - прежняя.at > stats.GAP_MS;
                const куда = inventory.compare(inv, резинка.get(прежняя.workoutId), резинка.get(точка.workoutId));
                const ступень = куда === 'up' || куда === 'down' || куда === 'other';

                if (пропуск || ступень) {
                    segments.push(текущий);
                    текущий = [];
                    if (ступень) stepBreaks += 1;
                }
            }

            текущий.push({ at: точка.at, value: точка.top, workoutId: точка.workoutId });
        }

        if (текущий.length) segments.push(текущий);

        return { unit: item?.kind, segments, stepBreaks };
    },

    /**
     * Замеры веса внутри окна для графика: по времени вперёд, без сегодняшнего.
     *
     * Те же замеры, что режутся на недели в таблице (`годныеЗамеры`); линия рисует их
     * все, а не недельные «последние», — так видно, куда вес шёл между неделями.
     */
    weights({ window, weights = [] } = {}) {
        return годныеЗамеры(weights)
            .filter((r) => r.at >= window.from && r.at < window.to)
            .map((r) => ({ at: r.at, weight: Number(r.weight) }));
    }
};

/**
 * Значимо ли различие двух подходов — выше порога разброса.
 *
 * У времени — секунды, у силового и повторений — вес (любая прибавка веса) или
 * повторения не меньше порога, у дистанции — любая разница (порога у метров нет).
 */
function значима(measure, стало, было) {
    const вес = (стало.weight ?? 0) - (было.weight ?? 0);
    const повторения = (стало.reps ?? 0) - (было.reps ?? 0);
    const секунды = (стало.duration ?? 0) - (было.duration ?? 0);

    if (measure === 'time') return Math.abs(секунды) >= NOISE.секунд;
    if (measure === 'distance') return true;

    return Math.abs(вес) >= 0.001 || Math.abs(повторения) >= NOISE.повторений;
}
