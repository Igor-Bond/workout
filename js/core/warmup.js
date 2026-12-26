/**
 * Наборы зарядки и основной из них (§73, Р-277).
 *
 * Зарядка в приложении — тип тренировки (§7, §29.1), а набор зарядки — обычный
 * шаблон этого типа. Своего хранилища у наборов нет, и заводить его незачем:
 * всё, что нужно, шаблон уже умеет — состав, подходы, правку, копию, запуск.
 * Не хватало другого: места, где наборы лежат отдельно от вечерних шаблонов, и
 * понятия «основной» — того, что запускает плашка зарядки на главной.
 *
 * Без «основного» плашки строились по составам из истории: два набора давали
 * две плашки, и утром приходилось вспоминать, какую из них нажимать. Основной
 * один на все дни — так владелец и сказал: переключать зарядку по дням недели
 * он не хочет, а воскресенье без сгибаний — отдельный набор, который он
 * включает сам.
 *
 * Чистые функции: экран и главная отдают сюда то, что прочли из базы.
 */

import { isBackground } from './rhythm.js';
import { startOfDay } from './days.js';
import { searchKey } from './search.js';

/** Настройка: id шаблона, который запускает плашка зарядки. Едет между устройствами. */
export const MAIN_KEY = 'warmupMain';

const DAY = 86400000;

/**
 * Готовая зарядка «С гирей» (Р-278–Р-282): один круг, по одному подходу, одна
 * пауза. Объём один и тот же каждый день: ни воскресной копии, ни пропусков по
 * дням, ни роста доз.
 *
 * Порядок бережит поясницу и локоть: махи первыми (разогрев), наклонов подряд
 * нет, пуловер стоит на свежих руках до отжиманий, пресс последний. Числа —
 * по факту первого дня (26.12.2026) с запасом, потолки и прибавка — в Р-282.
 * «На руку» — число на каждую руку. Вес гири — только у гиревых упражнений.
 * Разминка стоя в набор не входит: у неё нет подходов.
 */
export const KETTLEBELL = {
    name: 'С гирей',
    weight: 16,

    /** Одна пауза; круг один, так что между кругами она не нужна. */
    rest: 20,
    roundRest: 20,
    sequence: 'circuit',

    items: [
        { name: 'Махи гирей', kind: 'weight', group: 'Ноги', sets: 1, reps: 15 },
        { name: 'Гоблет-приседания', kind: 'weight', group: 'Ноги', sets: 1, reps: 15 },
        { name: 'Пуловер с гирей стоя', kind: 'weight', group: 'Руки', sets: 1, reps: 8 },
        { name: 'Тяга гири в наклоне', kind: 'weight', group: 'Спина', sets: 1, reps: 10 },
        { name: 'Отжимания', kind: 'reps', group: 'Грудь', sets: 1, reps: 40 },
        { name: 'Становая тяга с гирей', kind: 'weight', group: 'Спина', sets: 1, reps: 12 },
        { name: 'Сгибание рук с гирей', kind: 'weight', group: 'Руки', sets: 1, reps: 12 },
        { name: 'Пресс', kind: 'reps', group: 'Пресс', sets: 1, reps: 50 }
    ],

    /** Составы прежних версий: набор «С гирей» с точно таким составом предлагают заменить. 3.152.0 и 3.153.0. */
    oldVersions: [
        [
            'Отжимания', 'Сгибание рук с резинкой', 'Пресс', 'Приседания',
            'Ягодичный мостик с гирей', 'Становая тяга с гирей', 'Гоблет-приседания',
            'Сгибание рук с гирей', 'Чемодан с гирей'
        ],
        [
            'Гоблет-приседания', 'Тяга гири в наклоне', 'Жим гири стоя',
            'Становая тяга с гирей', 'Подъём коленей с гирей', 'Чемодан с гирей'
        ]
    ]
};

/** Ключ состава: те же упражнения в любом порядке — тот же состав. */
const ключ = (items = []) => [...new Set(items.map((i) => i.exerciseId))].sort().join('|');

/** То же по названиям упражнений. */
const ключНазваний = (names = []) => [...new Set(names.map(searchKey))].sort().join('|');

export const warmup = {

    /** Наборы зарядки — шаблоны типа «Зарядка», по имени. */
    sets(templates = []) {
        return templates
            .filter((tpl) => isBackground(tpl))
            .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    },

    /**
     * Основной набор.
     *
     * Выбранный, если он ещё жив и всё ещё зарядка. Удалённый или переведённый в
     * другой тип молча перестаёт быть основным — и тогда единственный набор
     * подхватывает роль сам: один набор не нужно выбирать, выбирать не из чего.
     * Из нескольких без выбора основной не угадывается: догадка запускала бы
     * утром не тот состав.
     */
    main(templates = [], mainId = null) {
        const sets = warmup.sets(templates);
        const chosen = sets.find((tpl) => tpl.id === mainId);

        if (chosen) return chosen;

        return sets.length === 1 ? sets[0] : null;
    },

    /**
     * Состав шаблона из подходов проведённой тренировки.
     *
     * В шаблон идёт фактически сделанное, а не задуманное: пропущенное
     * упражнение набору не нужно. Тот же расчёт, что у «Сохранить как шаблон»
     * в итогах, — он живёт здесь, чтобы два места не разошлись.
     */
    itemsFromSets(sets = []) {
        const byExercise = new Map();

        for (const set of sets) {
            byExercise.set(set.exerciseId, [...(byExercise.get(set.exerciseId) || []), set]);
        }

        return [...byExercise.entries()].map(([exerciseId, own]) => ({
            exerciseId,
            plannedSets: own.length,
            targetReps: own[0].reps ?? null,
            weight: own[0].weight || 0
        }));
    },

    /**
     * Состав «С гирей» по порядку: описания без идентификаторов, упражнения ещё
     * надо найти в справочнике или завести.
     */
    kettlebellSpec() {
        return KETTLEBELL.items.map((e) => ({
            name: e.name,
            kind: e.kind,
            group: e.group,
            plannedSets: e.sets,
            targetReps: e.reps,
            targetDuration: null,
            weight: e.kind === 'weight' ? KETTLEBELL.weight : 0
        }));
    },

    /**
     * Набор «С гирей» уже есть среди зарядок: по названию (names — оно же на
     * языке приложения) или по составу под любым другим названием — набор могли
     * переименовать, и предложение не должно возвращаться (Р-282). keyOf —
     * название упражнения по его идентификатору.
     */
    hasKettlebell(templates = [], names = [], keyOf = null) {
        const want = [KETTLEBELL.name, ...names].map(searchKey);
        const состав = ключНазваний(KETTLEBELL.items.map((e) => e.name));

        return warmup.sets(templates).some((tpl) => want.includes(searchKey(tpl.name))
            || (keyOf && ключНазваний((tpl.items || []).map((i) => keyOf(i.exerciseId))) === состав));
    },

    /** Набор «С гирей» точного состава одной из прежних версий; поправленный руками — уже его, его не трогаем. */
    oldKettlebell(templates = [], keyOf = () => '', names = []) {
        const want = [KETTLEBELL.name, ...names].map(searchKey);
        const old = KETTLEBELL.oldVersions.map((версия) => версия.map(searchKey).sort().join('|'));

        return warmup.sets(templates).find((tpl) => want.includes(searchKey(tpl.name))
            && old.includes([...new Set((tpl.items || []).map((i) => keyOf(i.exerciseId)))].sort().join('|'))) || null;
    },

    /** Есть ли среди наборов тот же состав. */
    hasComposition(templates = [], items = []) {
        const want = ключ(items);

        return warmup.sets(templates).some((tpl) => ключ(tpl.items) === want);
    },

    /** Последняя проведённая зарядка — её и предлагают сохранить набором. */
    lastDone(workouts = []) {
        return workouts
            .filter((w) => isBackground(w) && w.status === 'done')
            .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0] || null;
    },

    /**
     * Сколько календарных дней назад была последняя зарядка: 0 — сегодня,
     * null — ни разу.
     *
     * Календарных, а не суток по секундам: перевод часов делает день
     * двадцатитрёхчасовым, и вечерняя зарядка накануне стала бы «сегодня» (Р-218).
     */
    daysSince(workouts = [], now = Date.now()) {
        const last = warmup.lastDone(workouts);

        if (!last) return null;

        return Math.round((startOfDay(now) - startOfDay(last.finishedAt || last.startedAt)) / DAY);
    }
};
