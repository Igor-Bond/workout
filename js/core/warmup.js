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

/** Настройка: id шаблона, который запускает плашка зарядки. Едет между устройствами. */
export const MAIN_KEY = 'warmupMain';

const DAY = 86400000;

/** Ключ состава: те же упражнения в любом порядке — тот же состав. */
const ключ = (items = []) => [...new Set(items.map((i) => i.exerciseId))].sort().join('|');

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
