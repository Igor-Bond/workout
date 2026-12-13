/**
 * История тренировок (§21 ТЗ).
 *
 * Карточка отдельной тренировки — это экран итогов (#/summary/<id>): данные
 * те же, второй раз их рисовать незачем.
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { format } from '../core/format.js';
import { dates } from '../core/dates.js';
import { t } from '../core/i18n.js';
import { searchKey } from '../core/search.js';
import { stats as calc } from '../core/stats.js';
import { estimate } from '../core/estimate.js';
import { WORKOUT_TYPES } from './plan.js';
import { app } from '../app.js';

/** Фильтры переживают уход на карточку тренировки и возврат назад. */
let filter = { type: 'all', exerciseId: null, query: '' };

/**
 * Сколько тренировок показано (§21.2).
 *
 * За пять лет занятий история — это восемьсот карточек: почти пять тысяч
 * узлов разметки и страница высотой в восемьдесят метров. Нужную строку в
 * ней всё равно ищут фильтром, а не прокруткой.
 */
const PAGE = 30;
let shown = PAGE;

/** Любая смена отбора начинает показ заново: иначе счётчик врёт. */
function resetPage() {
    shown = PAGE;
}

function item(entry, names) {
    const { workout } = entry;

    const exercises = entry.exerciseIds
        .map((id) => names[id] || t('упражнение'))
        .join(', ');

    const duration = workout.finishedAt ? workout.finishedAt - workout.startedAt : 0;

    return ui.html`
        <button class="history-item" data-action="nav-summary" data-id="${workout.id}">
            <span class="h-date">
                <span>${dates.formatDayLabel(workout.startedAt)}, ${dates.formatTime(workout.startedAt)}</span>
                <!--
                    Тип нажимается и правится прямо здесь (Р-50). Он решает
                    не только подпись: «Зарядку» приложение считает фоном и в
                    очередь не ставит, — а поправить ошибку было негде.

                    Значок стоит внутри кнопки строки, и это не ошибка:
                    обработчик берёт ближайший data-action, поэтому нажатие на
                    него не открывает карточку.
                -->
                <span class="h-badge" data-action="hist-retype" data-id="${workout.id}">${t(workout.type)}</span>
            </span>
            <span class="h-name">${exercises || t('Без упражнений')}</span>
            <!--
                Ноль не печатается: тоннаж и так показывался только при
                наличии, а повторения печатались всегда — и у интервальной
                тренировки, где их не считают, карточка сообщала
                «0 повторений». Ноль здесь не сведение, а его отсутствие.
            -->
            <span class="h-stats">
                ${[
                    format.count(entry.sets, format.WORDS.set),
                    entry.reps ? format.count(entry.reps, format.WORDS.rep) : null,
                    entry.volume ? `${format.load(entry.volume)} ${t('кг')}` : null,
                    duration >= 1000 ? format.duration(duration) : null
                ].filter(Boolean).join(' · ')}
            </span>
            ${workout.note ? ui.html`<span class="h-note">${workout.note}</span>` : ''}
        </button>
    `;
}

/** Отбор в памяти: история личная, тысяч записей в ней не бывает. */
function apply(entries, names) {
    // Тот же ключ, что в справочнике и окне выбора: «легкая» находит «Лёгкая» (ЛОК-01, Р-261)
    const query = searchKey(filter.query);

    return entries.filter((entry) => {
        if (filter.type !== 'all' && entry.workout.type !== filter.type) return false;
        if (filter.exerciseId && !entry.exerciseIds.includes(filter.exerciseId)) return false;

        if (!query) return true;

        const haystack = [
            entry.workout.type,
            entry.workout.note || '',
            ...entry.exerciseIds.map((id) => names[id] || '')
        ].join(' ');

        return searchKey(haystack).includes(query);
    });
}

export const history = {

    title: 'История',
    nav: 'history',

    async render() {
        const [сводки, exercises, подходы, вес] = await Promise.all([
            dbService.listWorkoutSummaries(),
            dbService.listExercises({ includeArchived: true }),
            dbService.allSets(),
            dbService.listBodyWeight()
        ]);

        // Тоннаж в строке — вся нагрузка, вместе с собственным весом (Р-52).
        // Без этого тренировка на своём весе не показывала в истории ни
        // одного килограмма, как будто в ней ничего не поднимали
        const entries = calc.withBodyLoad(
            сводки, подходы,
            Object.fromEntries(exercises.map((e) => [e.id, e])),
            вес,
            (exercise) => estimate.shareOf(exercise)
        );

        const names = Object.fromEntries(exercises.map((e) => [e.id, e.name]));
        const types = [...new Set(entries.map((e) => e.workout.type))];

        const matched = apply(entries, names);
        const page = matched.slice(0, shown);
        const rest = matched.length - page.length;

        const typeChips = ['all', ...types].map((type) => ui.html`
            <button class="chip ${filter.type === type ? 'is-active' : ''}" aria-pressed="${filter.type === type ? 'true' : 'false'}"
                    data-action="hist-type" data-type="${type}">${type === 'all' ? t('Все') : t(type)}</button>
        `);

        return ui.html`
            ${ui.title(t('История'))}

            <div class="chips">
                <button class="chip is-active" aria-current="page" data-action="nav" data-screen="history">${t('Список')}</button>
                <button class="chip" data-action="nav" data-screen="calendar">${t('Календарь')}</button>
            </div>

            ${entries.length === 0 ? ui.empty(t('Проведённых тренировок пока нет.')) : ui.html`
                <div class="field">
                    <!--
                        Имя поля своё, а не из подсказки внутри (Р-150):
                        подсказка исчезает от первой же буквы, то есть ровно
                        тогда, когда в поле и работают.
                    -->
                    <input type="text" id="hist-search" aria-label="${t('Поиск по истории')}"
                           placeholder="${t('Поиск по упражнению, типу или заметке')}"
                           value="${filter.query}" data-change="hist-search" autocomplete="off">
                </div>

                <div class="chips">${typeChips}</div>

                <div class="chips">
                    <button class="chip ${filter.exerciseId ? 'is-active' : ''}" aria-pressed="${filter.exerciseId ? 'true' : 'false'}" data-action="hist-exercise">
                        ${filter.exerciseId ? t('Упражнение: {что}', { что: names[filter.exerciseId] }) : t('Фильтр по упражнению')}
                    </button>
                    ${filter.exerciseId || filter.type !== 'all' || filter.query
                        ? ui.html`<button class="chip" data-action="hist-reset">${t('Сбросить')}</button>`
                        : ''}
                </div>

                <div class="hist-count">
                    ${matched.length === entries.length
                        ? format.count(entries.length, format.WORDS.workout)
                        : t('Подходит: {сколько} из {всего}', {
                            сколько: matched.length, всего: entries.length
                        })}
                </div>

                ${page.length
                    ? ui.html`<div class="grid-2">${page.map((entry) => item(entry, names))}</div>`
                    : ui.empty(t('Под фильтры ничего не подходит.'))}

                ${rest > 0 ? ui.html`
                    <button class="btn btn-ghost" data-action="hist-more">
                        ${t('Показать ещё {n} из {всего}', { n: Math.min(PAGE, rest), всего: rest })}
                    </button>
                ` : ''}
            `}
        `;
    },

    /** Возврат фокуса и курсора в поле поиска после перерисовки. */
    mount() {
        const field = document.getElementById('hist-search');
        if (!field || !filter.query) return;

        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }
};

/**
 * Правка типа проведённой тренировки (Р-50).
 *
 * Тип решает не только подпись: «Зарядка» считается фоном и в очередь
 * составов не попадает (§29.1), а по типу же идёт отбор в истории. Ошибиться
 * им легко — он выбирается первым делом, до того как станет ясно, чем
 * тренировка окажется, — а поправить его было негде вовсе.
 *
 * Хранится подпись на языке того, кто проводил тренировку (§53), поэтому
 * выбранный ключ переводится перед записью, а нынешний тип узнаётся
 * сравнением с переводом.
 */
actions.on('hist-retype', async (el) => {
    const workout = await dbService.getWorkout(el.dataset.id);
    if (!workout) return;

    const свой = !WORKOUT_TYPES.some((key) => t(key) === workout.type);

    const choice = await dialog.choose({
        title: t('Тип тренировки'),
        text: t('От типа зависит очередь: «Зарядку» приложение считает фоном и в ряд не ставит.'),
        options: [
            ...WORKOUT_TYPES.map((key) => ({
                value: key,
                label: t(key),
                hint: t(key) === workout.type ? t('сейчас') : ''
            })),
            { value: 'Своё', label: t('Своё'), hint: свой ? workout.type : t('вписать своё название') }
        ]
    });

    if (!choice) return;

    let type = t(choice);

    if (choice === 'Своё') {
        const values = await dialog.form({
            title: t('Тип тренировки'),
            fields: [{ name: 'type', label: t('Название'), required: true, value: свой ? workout.type : '' }]
        });

        if (!values) return;
        type = values.type.trim();
    }

    if (!type || type === workout.type) return;

    await dbService.updateWorkout(workout.id, { type });
    app.render();
});

// ================== ФИЛЬТРЫ ==================

actions.on('hist-type', (el) => {
    filter.type = el.dataset.type;
    resetPage();
    app.render();
});

let searchDelay = 0;

actions.onChange('hist-search', (el) => {
    filter.query = el.value;
    resetPage();
    app.render();
});

// Событие change приходит только по потере фокуса — для поиска это слишком
// поздно, поэтому список обновляется и по вводу, но не на каждой букве
document.addEventListener('input', (e) => {
    if (e.target.id !== 'hist-search') return;

    filter.query = e.target.value;
    resetPage();
    clearTimeout(searchDelay);
    searchDelay = setTimeout(() => app.render(), 250);
});

actions.on('hist-more', () => {
    shown += PAGE;

    // Перерисовка на месте прокрутку сохраняет, поэтому список
    // достраивается там, где пользователь остановился
    app.render();
});

actions.on('hist-exercise', async () => {
    resetPage();

    if (filter.exerciseId) {
        filter.exerciseId = null;
        return app.render();
    }

    const all = await dbService.listExercises({ includeArchived: true });

    const chosen = await dialog.pick({
        title: t('Фильтр по упражнению'),
        items: all.map((e) => ({ value: e.id, label: e.name, hint: e.group })),
        placeholder: t('Название упражнения')
    });

    if (!chosen || chosen.create) return;

    filter.exerciseId = chosen;
    app.render();
});

actions.on('hist-reset', () => {
    filter = { type: "all", exerciseId: null, query: "" };
    resetPage();
    app.render();
});
