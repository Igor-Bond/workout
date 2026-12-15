/**
 * Итоги тренировки (§19 ТЗ).
 *
 * Этим же экраном открывается карточка тренировки из истории: данные те же,
 * различается только набор действий внизу.
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { effort } from '../core/effort.js';
import { currentActivities } from './watch.js';
import { progress } from '../core/progress.js';
import { расхождения, observations } from '../services/howgoing.js';
import { currentPlan } from './planner.js';
import { engine } from '../core/engine.js';
import { inventory } from '../core/inventory.js';
import { currentInventory, colorLabels } from './inventory.js';
import { records } from '../core/records.js';
import { kindFields } from '../core/kinds.js';
import { format } from '../core/format.js';
import { dates } from '../core/dates.js';
import { t } from '../core/i18n.js';
import { stats as calc } from '../core/stats.js';
import { estimate } from '../core/estimate.js';
import { app } from '../app.js';

/** Как называются правимые величины подхода — для вопроса об остальных. */
const FIELD_LABEL = {
    reps: 'повторения',
    weight: 'вес',
    duration: 'длительность',
    distance: 'дистанция'
};

/** Подписи полей в окне правки и порядок, в котором они идут. */
const FIELD_INPUT = {
    reps:     'Повторения',
    weight:   'Вес, кг',
    duration: 'Длительность, секунд',
    distance: 'Дистанция, м'
};

/**
 * Как называется вес у этого вида упражнения (Р-57).
 *
 * У собственного веса в подходе записан не вес упражнения, а довес — пояс,
 * гантель между стоп. На выполнении он так и подписан, а в итогах столбец и
 * поле правки называли его просто весом: одно и то же число под двумя
 * именами, причём второе неверное.
 *
 * Слово короткое намеренно: это заголовок узкого столбца в таблице, и
 * «дополнительный вес» занял бы её целиком.
 */
const weightLabel = (kind, labels) => (kind === 'reps' ? labels.довес : labels.вес);

const FIELD_ORDER = ['reps', 'weight', 'distance', 'duration'];

/**
 * Какие поля показывать при правке подхода (§21.1).
 *
 * Поля вида упражнения плюс всё, что в подходе уже записано.
 *
 * Только по записанному нельзя: подход силового упражнения, у которого вес
 * забыли указать, состоял бы из одних повторений — и добавить вес было бы
 * нечем. Ровно на это и жаловались.
 *
 * Только по виду тоже нельзя: вид можно поменять в справочнике, а записанное
 * от этого не меняется. Тогда в подходе оказывается величина, которой по
 * нынешнему виду быть не должно, и спрятать её значит лишить возможности её
 * исправить.
 */
function editableFields(set, kind) {
    const wanted = new Set(kindFields(kind));

    for (const field of FIELD_ORDER) {
        if (set[field] !== undefined) wanted.add(field);
    }

    return FIELD_ORDER.filter((field) => wanted.has(field));
}

/**
 * Заголовки колонок журнала.
 *
 * Единица стоит в заголовке там, где она постоянна: килограммы у веса,
 * повторения у повторений. У дистанции она меняется — 800 м и 1,2 км, —
 * поэтому там единица идёт в самой клетке, а заголовок её не называет.
 */
const COLUMN_HEAD = {
    reps:     'Повторения',
    weight:   'Вес, кг',
    distance: 'Дистанция',
    duration: 'Время'
};

/** Значение величины в клетке — без повторения единицы в каждой строке. */
const CELL = {
    reps:     (s) => String(s.reps),
    weight:   (s) => format.weight(s.weight),
    distance: (s) => format.distance(s.distance),
    duration: (s) => format.seconds(s.duration)
};

/**
 * Какие колонки нужны упражнению (§6).
 *
 * Раньше колонок было две на все виды сразу — «значение» и «вес /
 * дистанция», — и под одним заголовком оказывались килограммы, метры и
 * секунды. Размерность нагрузки у каждого вида своя, и называть её общим
 * словом значит не называть вовсе.
 *
 * Состав — как при правке подхода: величины вида упражнения плюс всё, что
 * в подходах записано. Вид меняют в справочнике, записанное от этого не
 * меняется, и спрятать несоответствующую величину значило бы её потерять.
 */
function columnsOf(block) {
    const wanted = new Set(kindFields(block.kind));

    for (const set of block.sets) {
        for (const field of FIELD_ORDER) {
            if (set[field] !== undefined) wanted.add(field);
        }
    }

    return FIELD_ORDER.filter((field) => wanted.has(field));
}

function setRow(set, recordId, kind, columns) {
    return ui.html`
        <tr class="${set.id === recordId ? 'is-record' : ''}">
            <td>${String(set.setNumber)}${set.id === recordId
                ? ui.raw(` <span class="record-mark" title="${ui.esc(t('Новый рекорд'))}">★</span>`)
                : ''}</td>

            ${columns.map((field) => ui.html`
                <td>${set[field] === undefined ? '—' : CELL[field](set)}</td>
            `)}

            <td class="cell-tools">
                <button class="icon-btn" data-action="summary-edit-set" data-id="${set.id}"
                        data-kind="${kind || 'weight'}" title="${t('Изменить подход')}">✎</button>
                <button class="icon-btn is-danger" data-action="summary-drop-set" data-id="${set.id}"
                        title="${t('Удалить подход')}">×</button>
            </td>
        </tr>
        ${set.note ? ui.html`
            <tr class="log-note"><td colspan="${String(columns.length + 2)}">${set.note}</td></tr>
        ` : ''}
    `;
}

/**
 * Резинки подходов упражнения одной строкой (Р-267).
 *
 * Одинаковые подряд сливаются: «Резинка: связка + жёлтая», если она одна на все
 * подходы, и «1–2: связка + жёлтая; 3: связка» — если менялась. Подходы без резинки
 * (до того, как завели инвентарь, или с выбором «без резинки») в списке стоят прочерком,
 * а если резинки нет ни в одном, строки нет вовсе.
 */
function резинкиБлока(sets, inv) {
    const группы = [];

    for (const set of sets) {
        const gear = inventory.cleanGear(set.gear);
        const последняя = группы[группы.length - 1];

        if (последняя && inventory.sameGear(последняя.gear, gear)) последняя.до = set.setNumber;
        else группы.push({ gear, от: set.setNumber, до: set.setNumber });
    }

    if (!группы.some((g) => g.gear.length)) return '';

    const назвать = (gear) => inventory.describeGear(inv, gear, colorLabels()) || '—';

    if (группы.length === 1) return t('Резинка: {что}', { что: назвать(группы[0].gear) });

    return t('Резинка по подходам: {что}', {
        что: группы.map((g) => `${g.от === g.до ? g.от : `${g.от}–${g.до}`}: ${назвать(g.gear)}`).join('; ')
    });
}

function block(b, note, inv) {
    const columns = columnsOf(b);

    const резинки = резинкиБлока(b.sets, inv);

    const line = [
        format.count(b.sets.length, format.WORDS.set),
        b.reps ? format.count(b.reps, format.WORDS.rep) : null,
        b.volume ? `${format.load(b.volume)} ${t('кг')}` : null,
        !b.reps && b.duration ? format.seconds(b.duration) : null,
        b.distance ? format.distance(b.distance) : null
    ].filter(Boolean).join(' · ');

    return ui.html`
        <div class="ex-block">
            <div class="ex-block-title">
                <!--
                    Название открывает карточку упражнения (Р-49). Из истории
                    к упражнению не вело ничего: увидев в записи не тот вид
                    или не ту нагрузку, человек не мог отсюда ни посмотреть на
                    упражнение целиком, ни поправить его.
                -->
                <button class="ex-name" data-action="summary-open-exercise" data-id="${b.exerciseId}">
                    ${b.name}
                </button>
                <span class="sub">${line}</span>
            </div>

            ${резинки ? ui.html`<div class="ex-gear">${резинки}</div>` : ''}

            ${b.record ? ui.html`
                <div class="record-line">★ ${t('Новый рекорд: {результат}', { результат: records.describe(b.record, b.kind) })}</div>
            ` : ''}

            <div class="table-scroll">
                <table class="log">
                    <thead>
                        <tr>
                            <th>${t('Подход')}</th>
                            ${columns.map((field) => ui.html`<th>${field === 'weight'
                                ? weightLabel(b.kind, { вес: t('Вес, кг'), довес: t('Довес, кг') })
                                : t(COLUMN_HEAD[field])}</th>`)}
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>${b.sets.map((s) => setRow(s, b.record?.id, b.kind, columns))}</tbody>
                </table>
            </div>

            ${note ? ui.html`<p class="note-shown">${note}</p>` : ''}

            <!--
                Проставить повторения разом (§50.3).

                Нужно интервальной программе: она пишет подходы сама, а
                повторения оставляет пустыми — считать их, не трогая телефон,
                нельзя. Проставлять их по одному значило бы открыть двадцать
                четыре окна подряд, и на этом всё и кончалось: числа не
                попадали в базу вовсе, а без них молчат и рекорды, и
                подсказка темпа на самом интервальном экране.

                Показывается по состоянию подходов, а не по виду тренировки:
                обычный подход без повторений — та же дыра, просто реже.
            -->
            ${пустые(b) ? ui.html`
                <button class="link-btn" data-action="summary-fill-reps" data-exercise="${b.exerciseId}">
                    ${t('проставить повторения')}
                </button>
            ` : ''}

            <button class="link-btn" data-action="summary-note-exercise" data-exercise="${b.exerciseId}">
                ${note ? t('изменить заметку') : t('＋ заметка к упражнению')}
            </button>
        </div>
    `;
}

/**
 * Есть ли у упражнения подходы без повторений (§50.3).
 *
 * Два условия, и оба нужны. Повторения должны быть свойственны виду — у
 * кардио их не бывает вовсе, и звать вписать их туда значило бы предложить
 * записать несуществующее. И подходов должно быть больше одного: ради
 * единственного открывать отдельное окно незачем, его правят на месте.
 */
function пустые(b) {
    return b.sets.length > 1
        && kindFields(b.kind).includes('reps')
        && b.sets.some((s) => !Number.isFinite(s.reps));
}

function tile(label, value) {
    return ui.html`<div class="tile"><strong>${value}</strong><span>${label}</span></div>`;
}

export const summary = {

    title: 'Итоги',
    nav: 'workout',

    async render(params) {
        const id = params[0];

        /*
         * Экран открыт сразу после тренировки, а не из истории.
         *
         * Отличать обязательно: только что законченной тренировке нужно
         * сказать, что она записана, и дать выход, а листающему историю
         * это ни к чему — он и так знает, что смотрит прошлое.
         *
         * Признаком служит адрес, а не время окончания: на итогах сидят
         * подолгу — правят подходы, дописывают заметки, — и любой порог по
         * времени рано или поздно соврал бы.
         */
        const fresh = params[1] === 'done';

        const workout = id ? await dbService.getWorkout(id) : null;

        if (!workout) {
            return ui.html`
                ${ui.title(t('Итоги тренировки'))}
                ${ui.empty(t('Тренировка не найдена — возможно, она была удалена.'))}
                <button class="btn btn-ghost" data-action="nav" data-screen="history">${t('← В историю')}</button>
            `;
        }

        const [sets, list, weights] = await Promise.all([
            dbService.listSets(workout.id),
            dbService.listExercises({ includeArchived: true }),
            dbService.listBodyWeight()
        ]);

        const exercises = Object.fromEntries(list.map((e) => [e.id, e]));
        const предметы = await currentInventory();

        // Занятие с часов, отвечающее этой тренировке (§62.2): сопоставляется
        // по времени — названия у часов и у приложения совпасть не могут
        const снаружи = effort.match(workout, await currentActivities());

        // Нагрузка собственным весом (§15.2): без неё тренировка целиком на
        // своём весе показывала на итогах пустоту вместо счёта
        const bodyVolume = calc.bodyVolume(sets, exercises, weights, null,
            (exercise) => estimate.shareOf(exercise));

        const durationMs = workout.finishedAt
            ? workout.finishedAt - workout.startedAt
            : 0;

        const { blocks, totals } = engine.summarize({
            plan: workout.plan, sets, exercises, durationMs
        });

        // Рекорд ищется в подходах, сделанных до этой тренировки: сравнивать
        // её саму с собой бессмысленно (§15)
        await Promise.all(blocks.map(async (b) => {
            const history = await dbService.listSetsByExercise(b.exerciseId);
            const before = history.filter((s) => s.workoutId !== workout.id);

            b.record = records.recordSet(b.sets, records.best(before, b.kind), b.kind);
        }));

        const notes = Object.fromEntries(
            (workout.plan || []).map((p) => [p.exerciseId, p.note])
        );

        /*
         * План и факт рядом — сразу после тренировки (§63, Р-216).
         *
         * Не осилил упражнение — это видно здесь и сейчас, а не через неделю на
         * статистике. Те же строки и та же кнопка, что у «Как идёт программа»:
         * считает одна функция, показывает одна разметка.
         */
        const { недобор, перебор } = await расхождения({ workoutId: workout.id });

        const строкиПлана = progress
            .describe({ shortfalls: недобор, overshoots: перебор })
            .filter((с) => с.topic === 'plan');

        /*
         * И первые разы — тут же (Р-219): «легко» или «на грани» у упражнения,
         * которого человек не делал. Число для него составитель плана взял из
         * головы, и правка нужна сейчас, пока подходы в памяти, а не после
         * второго занятия, когда приложение дозреет само.
         */
        const имена = new Set(blocks.map((b) => exercises[b.exerciseId]?.name).filter(Boolean));

        // Кнопка прибавки правит план — без плана ей нечего делать и показывать её нельзя
        const планЕсть = !!(await currentPlan())?.text;

        /*
         * Про упражнение, у которого уже есть строка «план и факт», запас не
         * повторяется (Р-220): число плана и число факта конкретнее и говорят о том
         * же, а две кнопки прибавки рядом спорили бы друг с другом.
         */
        const названные = new Set([...недобор, ...перебор].map((н) => н.name));

        for (const с of (await observations()).filter((x) => x.topic === 'reserve' && x.first && имена.has(x.name) && !названные.has(x.name))) {
            строкиПлана.push(с);
        }

        return ui.html`
            ${ui.title(t('Итоги тренировки'),
                `${t(workout.type)} · ${dates.formatDateTime(workout.startedAt)}`)}

            <!--
                Тренировка записана ещё до того, как открылся этот экран, —
                кнопки «Сохранить» здесь нет и быть не может. Но без прямой
                строки об этом экран читается незаконченным: показывает
                итоги, предлагает править и ничем не подтверждает, что
                записанное уцелеет, если просто уйти.
            -->
            ${fresh ? ui.html`
                <div class="saved-strip">
                    <span class="saved-mark">✓</span>
                    <span>${t('Тренировка записана. Всё сохранено — можно закрывать.')}</span>
                </div>
            ` : ''}

            ${blocks.length
                ? blocks.map((b) => block(b, notes[b.exerciseId], предметы))
                : ui.empty(t('Ни одного подхода не записано.'))}

            <div class="card">
                <div class="tiles">
                    ${tile(t('Упражнений'), String(totals.exercises))}
                    ${tile(t('Подходов'), String(totals.sets))}
                    ${tile(t('Повторений'), String(totals.reps))}
                    ${tile(t('Время'), format.duration(totals.durationMs))}
                    <!--
                        Тоннаж — вся нагрузка вместе с собственным весом
                        (Р-52). Разбивка здесь не нужна: у отдельного
                        упражнения она тривиальна — со снарядом железо, со
                        своим весом тело, — а смешанная тренировка тем и
                        интересна, что складывает одно с другим.
                    -->
                    ${totals.volume + bodyVolume > 0
                        ? tile(t('Тоннаж, кг'), format.decimal(totals.volume + bodyVolume, 0))
                        : ''}
                    ${tile(t('Повт. на подход'), totals.avgReps ? format.decimal(totals.avgReps) : '—')}

                    <!--
                        Пульс и потраченное приходят с часов (§62.2) и стоят
                        рядом с подходами намеренно: приложение знает, что
                        человек сделал, часы — чего это ему стоило, и вместе
                        они отвечают на вопрос «не слишком ли тяжело», ради
                        которого план и правят. Нет часов — нет и плиток.
                    -->
                    ${снаружи?.avgHr ? tile(t('Пульс'), String(Math.round(снаружи.avgHr))) : ''}
                    ${снаружи?.maxHr ? tile(t('Пульс макс.'), String(Math.round(снаружи.maxHr))) : ''}
                    ${снаружи?.calories ? tile(t('Ккал'), String(Math.round(снаружи.calories))) : ''}

                </div>
            </div>

            ${строкиПлана.length ? ui.html`
                <div class="card">
                    <div class="card-title">${t('План и факт')}</div>

                    ${строкиПлана.map((с) => ui.html`
                        <div class="plan-rule note-${с.kind}">
                            ${с.text}

                            ${с.action?.type === 'harder' && планЕсть ? ui.html`
                                <span class="row-links">
                                    <button class="link-btn" data-action="accept-harder"
                                            data-name="${с.action.name}" data-step="${с.action.step || 'weight'}">
                                        ${t('принять прибавку')}
                                    </button>
                                </span>
                            ` : ''}

                            ${['lower', 'raise'].includes(с.action?.type) ? ui.html`
                                <span class="row-links">
                                    <button class="link-btn" data-action="accept-target"
                                            data-name="${с.action.name}" data-from="${String(с.action.from)}"
                                            data-to="${String(с.action.to)}" data-done="${с.action.done.join(', ')}">
                                        ${t('поправить план')}
                                    </button>
                                </span>
                            ` : ''}
                        </div>
                    `)}
                </div>
            ` : ''}

            <div class="card">
                <div class="card-title">${t('Заметка к тренировке')}</div>
                ${workout.note ? ui.html`<p>${workout.note}</p>` : ui.empty(t('Не заполнена.'))}
                <button class="btn btn-ghost btn-sm" data-action="summary-note" data-id="${workout.id}">
                    ${workout.note ? t('Изменить') : t('Добавить заметку')}
                </button>
            </div>

            <!--
                Ярким — всегда выход с экрана, а не следующее дело.
                Раньше им была «Новая тренировка», и сразу после занятия она
                звала ровно туда, куда никто не собирается; закончить же
                было нечем, отчего экран и казался недоделанным.
            -->
            ${fresh
                ? ui.html`<button class="btn btn-accent btn-lg" data-action="nav" data-screen="home">${t('Готово')}</button>`
                : ui.html`<button class="btn btn-accent" data-action="nav" data-screen="history">${t('← В историю')}</button>`}

            <!--
                Повтор живёт здесь, а не на главной (§29.1). Там его место
                заняла очередь: она предлагает то, к чему пора вернуться, а
                повтор звал сделать ровно то, что делали вчера. Но иногда
                нужен именно он — не доделал, хочешь тот же состав, — и
                тогда за ним идут в историю, к нужной тренировке.
            -->
            ${fresh ? '' : ui.html`
                <button class="btn btn-ghost" data-action="summary-repeat" data-id="${workout.id}">${t('Повторить эту тренировку')}</button>
            `}

            <button class="btn btn-ghost" data-action="summary-as-template" data-id="${workout.id}">${t('Сохранить как шаблон')}</button>
            ${fresh ? ui.html`<button class="btn btn-ghost" data-action="nav" data-screen="history">${t('В историю')}</button>` : ''}
            <button class="btn btn-danger" data-action="summary-delete" data-id="${workout.id}">${t('Удалить тренировку')}</button>
        `;
    }
};

/**
 * Правка проведённой тренировки ограничена удалением подхода и заметками
 * (§21.1): всё остальное задевает рекорды, статистику и обмен с облаком, и
 * это отдельная работа.
 */
actions.on('summary-drop-set', async (el) => {
    const ok = await dialog.confirm({
        title: t('Удалить подход?'),
        text: t('Итоги, рекорды и статистика пересчитаются.'),
        confirmText: t('Удалить'),
        danger: true
    });

    if (!ok) return;

    await dbService.deleteSet(el.dataset.id);
    app.render();
});

/**
 * Правка записанного подхода (§21.1).
 *
 * Поля — по тому, что в подходе записано, а не по нынешнему виду
 * упражнения: вид можно поменять в справочнике, а записанное от этого не
 * меняется, и правка силового подхода полем «длительность» стёрла бы вес.
 */
actions.on('summary-edit-set', async (el) => {
    const set = await dbService.getSet(el.dataset.id);
    if (!set) return;

    const kind = el.dataset.kind;

    const fields = editableFields(set, kind).map((name) => ({
        name,
        label: name === 'weight'
            ? weightLabel(kind, { вес: t('Вес, кг'), довес: t('Дополнительный вес, кг') })
            : t(FIELD_INPUT[name]),
        type: 'number',
        value: set[name] ?? ''
    }));

    const values = await dialog.form({
        title: t('Подход {n}', { n: set.setNumber }),
        text: t('Итоги, рекорды и статистика пересчитаются.'),
        fields: [...fields, { name: 'note', label: t('Заметка к подходу'), value: set.note || '' }],
        confirmText: t('Сохранить')
    });

    if (!values) return;

    await dbService.updateSet(set.id, values);

    /*
     * Ошибаются обычно во всём упражнении сразу, а не в одном подходе: вес
     * был 62,5, а записан 60 — и так все три раза. Поэтому после правки
     * спрашиваем, применить ли её к остальным, и перечисляем, что именно
     * изменилось: соглашаться вслепую пользователю не с чем.
     */
    const changed = {};

    for (const [field, label] of Object.entries(FIELD_LABEL)) {
        if (!(field in values)) continue;

        const before = set[field];
        const after = values[field] === '' || values[field] === null ? undefined : Number(values[field]);

        if (before === after) continue;

        changed[field] = {
            label: field === 'weight'
                ? weightLabel(kind, { вес: t('вес'), довес: t('дополнительный вес') })
                : t(label),
            before,
            after
        };
    }

    const keys = Object.keys(changed);

    if (keys.length) {
        const rest = (await dbService.listSets(set.workoutId))
            .filter((s) => s.exerciseId === set.exerciseId && s.id !== set.id);

        if (rest.length) {
            const exercise = await dbService.getExercise(set.exerciseId);

            // Числа через format.weight: в русском тексте разделитель —
            // запятая, и «62.5» рядом с «62,5 кг» на экране читается как
            // другая величина
            const было = (v) => (v === undefined ? '—' : format.weight(v));

            const lines = keys.map((field, i) => {
                const { label, before, after } = changed[field];
                const name = i === 0 ? label[0].toUpperCase() + label.slice(1) : label;

                return `${name}: ${было(before)} → ${было(after)}`;
            });

            const ok = await dialog.confirm({
                title: t('Применить к остальным подходам?'),
                text: t('{упражнение}, ещё {подходы}. {изменения}. Заметка останется только у этого подхода.', { упражнение: exercise?.name || t('Упражнение'), подходы: format.count(rest.length, format.WORDS.set), изменения: lines.join(', ') }),
                confirmText: t('Применить ко всем')
            });

            if (ok) {
                await dbService.applySetToRest(set.id, Object.fromEntries(
                    keys.map((field) => [field, values[field]])
                ));
            }
        }
    }

    app.render();
});

actions.on('summary-open-exercise', (el) => app.go('exercise', el.dataset.id));

/**
 * Повторения всех подходов упражнения одним окном (§50.3).
 *
 * Круги в интервальной программе тем и интересны, что числа в них разные:
 * 15, 16, 17 — это не «примерно шестнадцать», а ответ на вопрос, дошёл ли
 * человек до предела. Поэтому не «применить ко всем», а поле на каждый круг.
 *
 * Пустое поле оставляет подход как был. Number('') даёт ноль (Р-134), и
 * отличить «не заполнил» от «ноль повторений» здесь нечем — но нулевых
 * подходов не бывает, и толковать ноль как пропуск безопасно. Стереть
 * записанное можно правкой самого подхода, где ноль такого смысла не имеет.
 */
actions.on('summary-fill-reps', async (el) => {
    const id = app.route.params[0];
    const workout = id ? await dbService.getWorkout(id) : null;
    if (!workout) return;

    const exerciseId = el.dataset.exercise;

    const sets = (await dbService.listSets(workout.id))
        .filter((s) => s.exerciseId === exerciseId)
        .sort((a, b) => (a.setNumber || 0) - (b.setNumber || 0));

    if (sets.length === 0) return;

    const exercise = await dbService.getExercise(exerciseId);

    // В интервальной программе подход — это круг, и называть его надо тем
    // словом, которое человек только что слышал и видел на отсчёте
    const кругами = !!workout.interval;

    const values = await dialog.form({
        title: exercise?.name || t('Повторения'),
        text: t('Числа по кругам — то, ради чего всё и считается. Пустое поле оставит подход как есть.'),
        fields: sets.map((s, i) => ({
            name: String(s.id),
            label: кругами
                ? t('Круг {n}', { n: String(i + 1) })
                : t('Подход {n}', { n: String(i + 1) }),
            type: 'number',
            value: Number.isFinite(s.reps) ? String(s.reps) : ''
        }))
    });

    if (!values) return;

    for (const s of sets) {
        const n = Number(values[String(s.id)]);

        if (!Number.isFinite(n) || n <= 0 || n === s.reps) continue;

        await dbService.updateSet(s.id, { reps: n });
    }

    /*
     * Итоги пересчитываются целиком: повторения входят в объём и в тоннаж,
     * и строка сводки, оставшаяся прежней, читалась бы как «не записалось».
     */
    await dbService.recomputeSummary(workout.id);

    app.render();
});

actions.on('summary-note-exercise', async (el) => {
    const id = app.route.params[0];
    const workout = await dbService.getWorkout(id);
    if (!workout) return;

    const exerciseId = el.dataset.exercise;
    const item = workout.plan.find((p) => p.exerciseId === exerciseId);

    const values = await dialog.form({
        title: t('Заметка к упражнению'),
        fields: [{ name: 'note', label: t('Заметка'), type: 'textarea', value: item?.note || '' }]
    });

    if (!values) return;

    // Упражнения могло не быть в плане — его добавили по ходу тренировки
    const plan = item
        ? workout.plan.map((p) => (p.exerciseId === exerciseId ? { ...p, note: values.note || undefined } : p))
        : [...workout.plan, { exerciseId, plannedSets: 0, targetReps: null, weight: 0, note: values.note }];

    await dbService.updateWorkout(workout.id, { plan });
    app.render();
});

actions.on('summary-repeat', (el) => app.go('plan', 'repeat', el.dataset.id));

actions.on('summary-as-template', async (el) => {
    const workout = await dbService.getWorkout(el.dataset.id);
    const sets = await dbService.listSets(workout.id);

    // В шаблон уходит фактически выполненное, а не задуманное: пропущенное
    // упражнение в шаблоне никому не нужно
    const byExercise = new Map();
    for (const set of sets) {
        byExercise.set(set.exerciseId, [...(byExercise.get(set.exerciseId) || []), set]);
    }

    if (byExercise.size === 0) return;

    const values = await dialog.form({
        title: t('Сохранить как шаблон'),
        fields: [{ name: 'name', label: t('Название'), required: true, value: workout.type }]
    });

    if (!values) return;

    await dbService.saveTemplate({
        name: values.name,
        type: workout.type,
        items: [...byExercise.entries()].map(([exerciseId, own]) => ({
            exerciseId,
            plannedSets: own.length,
            targetReps: own[0].reps ?? null,
            weight: own[0].weight || 0
        }))
    });

    await dialog.alert({ title: t('Шаблон сохранён'), text: t('«{название}» теперь в списке шаблонов.', { название: values.name }) });
});

actions.on('summary-note', async (el) => {
    const workout = await dbService.getWorkout(el.dataset.id);
    if (!workout) return;

    const values = await dialog.form({
        title: t('Заметка к тренировке'),
        text: t('Самочувствие, общие впечатления, что учесть в следующий раз.'),
        fields: [{ name: 'note', label: t('Заметка'), type: 'textarea', value: workout.note || '' }]
    });

    if (!values) return;

    await dbService.updateWorkout(workout.id, { note: values.note });
    app.render();
});

actions.on('summary-delete', async (el) => {
    const ok = await dialog.confirm({
        title: t('Удалить тренировку?'),
        text: t('Она исчезнет из истории и статистики.'),
        confirmText: t('Удалить'),
        danger: true
    });

    if (!ok) return;

    await dbService.deleteWorkout(el.dataset.id);
    app.go('history');
});
