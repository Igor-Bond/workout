/**
 * Составление плана (§10 ТЗ) — и он же редактор шаблона (§8).
 *
 * Экран один на два случая: и там и там это список упражнений с количеством
 * подходов, целевыми повторениями и весом. Разница только в том, что
 * получается на выходе — начатая тренировка или сохранённый шаблон.
 *
 * Маршруты:
 *   #/plan                     новая тренировка с нуля
 *   #/plan/from/<id>           новая тренировка по шаблону
 *   #/plan/repeat              повтор прошлой тренировки (§9)
 *   #/plan/due                 из того, чему пора по периодичности (§26.2.3)
 *   #/plan/template/<id>       правка шаблона
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { records } from '../core/records.js';
import { rhythm } from '../core/rhythm.js';
import { athlete } from '../core/athlete.js';
import { currentAthlete } from './athlete.js';
import { estimate } from '../core/estimate.js';
import { interval } from '../core/interval.js';
import { kindHint, KINDS } from '../core/kinds.js';
import { format } from '../core/format.js';
import { config } from '../config.js';
import { t } from '../core/i18n.js';
import { app } from '../app.js';

/** Тип, у которого не подходы, а отрезки времени (§50). Ключ, не подпись. */
const INTERVAL = 'Табата';

/**
 * Типы тренировок. Ключи, а не подписи: в записанную тренировку уходит
 * подпись на языке того, кто её проводил (§53).
 *
 * Экспортируются ради истории: тип правится и оттуда (Р-50), а два списка
 * одних и тех же слов разошлись бы при первом же добавлении.
 */
export const WORKOUT_TYPES = ['Силовая', 'Зарядка', INTERVAL, 'Кардио', 'Растяжка', 'Дома без инвентаря'];

const TYPES = WORKOUT_TYPES;

/**
 * Признак интервального типа (§50).
 *
 * Проверяется по типу, а не по отдельному признаку: тип пользователь и так
 * выбирает первым делом, и заводить рядом с ним второй переключатель «а это
 * интервальная?» значило бы спрашивать одно и то же дважды.
 *
 * Сравнивается ключ, а не подпись. Подпись переводится: по-немецки тип
 * называется Tabata, и сравнение с «Табата» переставало совпадать —
 * интервальный режим на других языках не включался вовсе. Ни настроек
 * отрезков, ни программы: «Табата» заводила обычную тренировку.
 */
const isInterval = (key) => key === INTERVAL;

/**
 * Ключ типа по сохранённой подписи (§53).
 *
 * В плане тип живёт ключом — русским словом из TYPES, — а в записанную
 * тренировку уходит подписью на языке того, кто её проводил. Открывая свой
 * же шаблон, англичанин видит в нём «Strength», и без обратного поиска
 * приложение сочло бы это чужим типом и предложило бы «Своё».
 */
const typeKey = (stored) => TYPES.find((key) => key === stored || t(key) === stored) || null;

/**
 * Группы упражнений для отбора в окне выбора.
 *
 * Берутся из самих упражнений, а не из списка в коде: пользователь заводит
 * свои группы, и захардкоженный перечень их не показал бы.
 */
const groupsOf = (list) => [...new Set(list.map((e) => e.group).filter(Boolean))].sort();

/**
 * Черновик живёт в модуле, а не в разметке: экран перерисовывается после
 * каждого действия, и значения из полей иначе терялись бы.
 */
let draft = null;

/** Для какого маршрута собран черновик — чтобы не пересобирать его при каждой отрисовке. */
let loadedFor = null;

/**
 * Прикидка стартового веса для упражнения без истории (§10.1).
 *
 * Только при нулевой истории: там, где есть факт, догадка не нужна. И
 * только когда вес тела отмечен — иначе прикидывать не от чего.
 */
async function guessWeight(exercise, last) {
    if (!exercise || last) return null;

    const body = await dbService.lastBodyWeight();

    return estimate.startWeight({
        nameKey: exercise.nameKey,
        group: exercise.group,
        kind: exercise.kind,
        bodyWeight: body?.weight
    });
}

/**
 * Подходы и повторения по чередованию, а не «как в прошлый раз» (Р-58).
 *
 * Приложение подставляло последнее выполнение, и для чередующегося объёма
 * это неверно ровно через раз: сделал бицепс на 6 подходов — предлагалось
 * снова 6, хотя по кругу идёт 12, и человек правил руками каждый второй
 * повтор.
 *
 * Правило включается, только когда цикл виден в самой истории (§10.2).
 * Не виден — остаётся прежнее поведение: подставляется прошлый раз.
 *
 * Подходы и повторения проверяются порознь: чередовать можно и то, и
 * другое, и по отдельности. Вес не трогаем — он ходит за самочувствием, а
 * не по кругу, и подставить его «через раз» значило бы гадать.
 */
async function поЧередованию(exerciseId, прошлое, подходы = null) {
    const own = подходы || await dbService.listSetsByExercise(exerciseId);
    const занятия = records.sessions(own);

    if (занятия.length < 2) return { ...прошлое, byCycle: false };

    /*
     * Цикл ищется по паре целиком, а не по двум рядам порознь (Р-60).
     *
     * Лёгкий и тяжёлый день у человека различаются сразу обоими числами:
     * 6 подходов по 50 повторений против 12 по 35. Порознь ряды дают тот же
     * ответ, пока пара меняется в такт, — но стоит одному разу выпасть из
     * ритма, и подставится небывалая смесь: 6 подходов по 35.
     */
    const ряд = занятия.map((з) => `${з.sets.length}|${з.sets[0]?.reps ?? ''}`);
    const цикл = rhythm.cycle(ряд);

    if (!цикл) return { ...прошлое, byCycle: false };

    const [наборы, повторы] = цикл.next.split('|');

    const plannedSets = Number(наборы) || прошлое.plannedSets;
    const targetReps = повторы === '' ? прошлое.targetReps : Number(повторы);

    return {
        plannedSets,
        targetReps,

        // Отмечаем только то, что правда предсказано и отличается от прошлого
        // раза: совпало — и говорить не о чем
        byCycle: plannedSets !== прошлое.plannedSets || targetReps !== прошлое.targetReps
    };
}

/**
 * Дополнение упражнения тем, что лежит в базе: название, вид и прошлый
 * результат. В шаблоне хранится только идентификатор — остальное могло
 * измениться с прошлого раза.
 */
async function decorate(items) {
    return Promise.all(items.map(async (item) => {
        const exercise = await dbService.getExercise(item.exerciseId);
        const history = await dbService.listSetsByExercise(item.exerciseId);
        const last = records.lastSession(history);

        const guess = item.weight ? null : await guessWeight(exercise, last);

        const kind = exercise?.kind || 'weight';

        return {
            ...item,
            name: exercise?.name || t('Упражнение'),
            kind,

            /*
             * У упражнения со своим весом плановый вес не берётся ниоткуда
             * (Р-49). В старых шаблонах он может лежать — там его вписывали,
             * пока поле называлось «вес», — а поля в плане больше нет. Оставь
             * его, и он подставился бы на выполнении как дополнительный вес:
             * невидимое, но действующее число, ровно то, от чего уходим.
             */
            weight: kind === 'reps' ? 0 : (item.weight || guess || 0),
            estimated: !!guess,
            lastLine: last ? records.describeSession(last.sets, exercise?.kind) : null
        };
    }));
}

async function build(params) {
    const [what, id] = params;

    if (what === 'template' || what === 'from') {
        const template = await dbService.getTemplate(id);

        if (template) {
            return {
                mode: what === 'template' ? 'template' : 'workout',
                templateId: template.id,
                name: template.name,
                type: typeKey(template.type) || 'Своё',
                customType: typeKey(template.type) ? '' : template.type,
                interval: template.interval || undefined,

                // Паузы шаблона возвращаются в поля: иначе «сохранить» их
                // запоминает, а «открыть» показывает пустоту (Р-172)
                rest: template.rest || undefined,
                roundRest: template.roundRest || undefined,
                sequence: template.sequence || undefined,

                items: await decorate(template.items)
            };
        }
    }

    /*
     * Повтор тренировки (§9): за основу берётся фактически выполненное, а
     * не то, что планировалось.
     *
     * Без идентификатора повторяется последняя — это кнопка «Повторить
     * прошлую». С идентификатором — названная: плашки частых составов на
     * главном ведут сюда же (§29.1), и повторять они должны именно свою.
     */
    if (what === 'repeat') {
        const last = id
            ? await dbService.getWorkout(id)
            : (await dbService.listWorkouts({ limit: 1 }))[0];

        if (last) {
            const sets = await dbService.listSets(last.id);
            const byExercise = new Map();

            for (const set of sets) {
                const own = byExercise.get(set.exerciseId) || [];
                own.push(set);
                byExercise.set(set.exerciseId, own);
            }

            const items = await Promise.all([...byExercise.entries()].map(async ([exerciseId, own]) => ({
                exerciseId,
                ...await поЧередованию(exerciseId, {
                    plannedSets: own.length,
                    targetReps: own[0].reps ?? null
                }),

                // Планка в повторе — это те же секунды, что были: без них
                // повтор упражнения на время приходит пустым
                targetDuration: own[0].duration ?? null,
                weight: own[0].weight || 0
            })));

            return {
                mode: 'workout',
                templateId: null,
                name: '',
                type: typeKey(last.type) || 'Своё',
                customType: typeKey(last.type) ? '' : last.type,

                /*
                 * Повтор повторяет тренировку целиком, а не один её состав
                 * (Р-172). Отрезки табаты и паузы круговой — такая же часть
                 * того дня, как список упражнений: без них «повторить
                 * прошлую» отдавало прежние упражнения с чужими числами.
                 */
                interval: last.interval || undefined,
                rest: last.restSeconds || undefined,
                roundRest: last.roundRest || undefined,
                sequence: last.sequence || undefined,

                items: await decorate(items)
            };
        }
    }

    /*
     * Тренировка из того, чему пора (§26.2.3).
     *
     * Состав берётся по периодичности каждого упражнения, а веса и
     * повторения — из последнего раза, как при повторе: предлагать
     * упражнение без ориентира значит заставлять вспоминать его самому.
     */
    if (what === 'due') {
        const entries = await dbService.listWorkoutSummaries();

        // Архивное не предлагается: архив и есть отказ от упражнения,
        // а просрочено оно сильнее всего (§26.2.3)
        const все = await dbService.listExercises({ includeArchived: true });
        const архив = new Set(все.filter((e) => e.archived).map((e) => e.id));

        /*
         * Исключённое ограничением — тоже (§58, Р-118).
         *
         * Главный экран ограничения исполнял, а этот их не знал вовсе — и
         * именно исключённые упражнения просрочены сильнее всего, потому что
         * человек их не делает. Значит, в собранный состав они вставали
         * первыми: он нажимал на главном то, что выглядит безопасным, и через
         * один переход получал тренировку с тем самым, от чего приложение и
         * предупреждал.
         *
         * Ограничение, исполняемое на одном экране и забытое на соседнем, хуже
         * ограничения-заметки: заметке не доверяют, а этому уже поверили.
         */
        const исключено = athlete.excluded(await currentAthlete());
        const мимо = new Set([...архив, ...исключено]);

        const due = rhythm.dueExercises(entries, Date.now(), { skip: мимо });

        const items = [];

        for (const { exerciseId } of due) {
            const own = await dbService.listSetsByExercise(exerciseId, { limit: 20 });
            const last = records.lastSession(own);

            if (!last) continue;

            items.push({
                exerciseId,
                ...await поЧередованию(exerciseId, {
                    plannedSets: last.sets.length,
                    targetReps: last.sets[0].reps ?? null
                }, own),
                targetDuration: last.sets[0].duration ?? null,
                weight: last.sets[0].weight || 0
            });
        }

        /*
         * Выбранное на листалке — первым (Р-118).
         *
         * Состав собирается из всего забытого, и порядок в нём — по давности.
         * Но пришли сюда с плашки, где человек пролистал до определённого
         * упражнения: не найдя его сверху, он решит, что нажатие не
         * сработало, а не что оно сработало шире, чем он думал.
         */
        const выбран = items.findIndex((i) => i.exerciseId === id);

        if (выбран > 0) items.unshift(...items.splice(выбран, 1));

        if (items.length) {
            return {
                mode: 'workout',
                templateId: null,
                name: '',
                type: TYPES[0],
                customType: '',
                items: await decorate(items)
            };
        }
    }

    return { mode: 'workout', templateId: null, name: '', type: TYPES[0], customType: '', items: [] };
}

const typeLabel = () => (draft.type === 'Своё' ? draft.customType.trim() || t('Тренировка') : t(draft.type));

/**
 * Настройки интервальной программы (§50).
 *
 * Отдельной карточкой над упражнениями, а не полем у каждого: отрезки в
 * табате общие для всей программы, и повторять их в каждой строке значило бы
 * предлагать разное там, где разного не бывает.
 */
function intervalCard() {
    const c = draft.interval;
    const phases = interval.build(c, toItems());

    const поле = (key, label, hint) => ui.html`
        <div class="field">
            <label for="iv-${key}">${label}</label>
            <input id="iv-${key}" type="number" inputmode="numeric"
                   min="${String(interval.LIMITS[key].min)}" max="${String(interval.LIMITS[key].max)}"
                   value="${String(c[key])}" data-change="plan-interval" data-key="${key}">
            ${hint ? ui.html`<div class="hint">${hint}</div>` : ''}
        </div>
    `;

    const presets = interval.PRESETS.map((p) => ui.html`
        <button class="chip ${c.work === p.work && c.rest === p.rest ? 'is-active' : ''}" aria-pressed="${c.work === p.work && c.rest === p.rest ? 'true' : 'false'}"
                data-action="plan-preset" data-preset="${p.key}">${t(p.label)}</button>
    `);

    return ui.html`
        <div class="card">
            <div class="card-title">${t('Отрезки')}</div>

            <div class="chips">${presets}</div>

            <div class="plan-row-fields">
                ${поле('work', t('Работа, с'))}
                ${поле('rest', t('Отдых, с'))}
                ${поле('rounds', t('Кругов'))}
                ${поле('roundRest', t('Между кругами, с'))}
            </div>

            ${phases.length ? ui.html`
                <p class="hint">
                    ${format.count(interval.workCount(phases), format.WORDS.set)}
                    · ${t('всего {время}', { время: format.seconds(interval.total(phases)) })}
                </p>
            ` : ui.html`<p class="hint">${t('Добавь упражнения — и здесь появится длительность программы.')}</p>`}
        </div>
    `;
}

/**
 * Паузы тренировки — задаются при сборе (§16.1, Р-170).
 *
 * Отдых жил одной настройкой на всё приложение, и поправить его можно было
 * только во время самой тренировки: лезть в профиль, стоя между подходами.
 * У интервальной программы такие поля есть с самого начала (§50), и довод
 * там тот же — во время работы набирать некогда.
 *
 * Пустое поле значит «как обычно»: подсказкой стоит нынешняя общая
 * настройка, и не тронув полей человек получает прежнее поведение.
 *
 * Круг здесь — проход по всем упражнениям плана, и бывает он только в
 * круговом режиме. Поле показывается всё равно: спрятанное по чужой
 * настройке, оно заставило бы гадать, куда делось.
 */
function restCard() {
    const общая = config.get('restSeconds');

    const поле = (key, label) => ui.html`
        <div class="field">
            <label for="pr-${key}">${label}</label>
            <input id="pr-${key}" type="number" min="5" max="3600" inputmode="numeric"
                   placeholder="${String(общая)}" value="${draft[key] ?? ''}"
                   data-change="plan-rest" data-key="${key}">
        </div>
    `;

    return ui.html`
        <div class="card">
            <div class="card-title">${t('Отдых')}</div>

            <div class="plan-row-fields">
                ${поле('rest', t('Между подходами, с'))}
                ${поле('roundRest', t('Между кругами, с'))}
            </div>

            <p class="hint">
                ${t('Пусто — как в настройках, сейчас это {n} с. В круговом режиме пауза между подходами это же и пауза между упражнениями, а круг кончается, когда пройдены все.', { n: общая })}
            </p>

            <!--
                Порядок тоже задаётся при сборе (Р-215). Круг хорош, пока
                соседние упражнения грузят разные мышцы; у трёх видов
                отжиманий он только заставляет переключаться, и порядок
                приходилось менять руками на каждой такой тренировке.
            -->
            <div class="field">
                <label>${t('Порядок')}</label>
                <div class="chips">
                    ${[['', t('Как в настройках')], ['circuit', t('По кругу')], ['linear', t('По одному')]].map(([value, label]) => ui.html`
                        <button class="chip ${(draft.sequence || '') === value ? 'is-active' : ''}" aria-pressed="${(draft.sequence || '') === value ? 'true' : 'false'}"
                                data-action="plan-sequence" data-value="${value}">${label}</button>
                    `)}
                </div>
            </div>
        </div>
    `;
}

function itemRow(item, index, total, timed = false) {
    return ui.html`
        <div class="plan-row">
            <div class="plan-row-head">
                <div class="plan-row-title">
                    <div class="plan-row-name">${item.name}</div>
                    ${item.lastLine
                        ? ui.html`<div class="plan-row-last">${t('Последний раз: {что}', { что: item.lastLine })}</div>`
                        : item.estimated
                            ? ui.html`<div class="plan-row-last is-guess">${t('Вес прикинут от веса тела — поправьте под себя')}</div>`
                            : ''}

                    <!--
                        Подставленное по чередованию отличается от прошлого
                        раза, и без пометки это выглядит ошибкой: «в прошлый
                        раз было 6, откуда 12?» (Р-58).
                    -->
                    ${item.byCycle
                        ? ui.html`<div class="plan-row-last is-guess">${t('Подставлено по чередованию — в прошлый раз было иначе')}</div>`
                        : ''}
                </div>
                <div class="plan-row-tools">
                    <button class="icon-btn" data-action="plan-up" data-index="${index}"
                            ${ui.raw(index === 0 ? 'disabled' : '')} title="${t('Выше')}">↑</button>
                    <button class="icon-btn" data-action="plan-down" data-index="${index}"
                            ${ui.raw(index === total - 1 ? 'disabled' : '')} title="${t('Ниже')}">↓</button>
                    <button class="icon-btn is-danger" data-action="plan-remove" data-index="${index}" title="${t('Убрать')}">×</button>
                </div>
            </div>

            <!--
                В интервальной программе полей у строки нет вовсе: подходы,
                повторения и вес там задаёт не упражнение, а отрезки времени,
                общие для всей программы (§50). Строка остаётся списком
                порядка — и только им.
            -->
            ${timed ? '' : ui.html`
            <div class="plan-row-fields">
                <div class="field">
                    <label for="p-sets-${index}">${t('Подходы')}</label>
                    <input id="p-sets-${index}" type="number" min="1" inputmode="numeric"
                           value="${item.plannedSets}"
                           data-change="plan-field" data-index="${index}" data-key="plannedSets">
                </div>

                <!--
                    Повторения — там, где их считают: силовое и свой вес.
                -->
                ${item.kind === 'time' || item.kind === 'distance' ? '' : ui.html`
                    <div class="field">
                        <label for="p-reps-${index}">${t('Повторения')}</label>
                        <input id="p-reps-${index}" type="number" min="0" inputmode="numeric"
                               placeholder="—" value="${item.targetReps ?? ''}"
                               data-change="plan-field" data-index="${index}" data-key="targetReps">
                    </div>
                `}

                <!--
                    Секунды — у всех, кроме силового с весом (Р-169).

                    Сначала поле стояло только у упражнений на время: планка
                    входила в план одними подходами, и «сколько держать»
                    приходилось помнить самому. У кардио его не было нарочно —
                    «там две величины сразу, время и дистанция, и задавать
                    одну без другой бессмысленно», — а у своего веса не было
                    потому, что времени в подходе не было вовсе.

                    Оба довода оказались неверны, и разбила их разминка.
                    «Походить две минуты» — задание, в котором дистанция это
                    ровно то, чего не знают; «тридцать секунд альпиниста» —
                    обычное дело, а не подмена повторений. Задать время должен
                    тот, кто собирает тренировку, а не тот, кто её выполняет:
                    во время подхода набирать некогда.

                    У силового с весом поля нет и не будет: жим на сорок пять
                    секунд — это не жим.
                -->
                ${item.kind === 'weight' ? '' : ui.html`
                    <div class="field">
                        <label for="p-secs-${index}">${t('Секунд')}</label>
                        <input id="p-secs-${index}" type="number" min="0" inputmode="numeric"
                               placeholder="—" value="${item.targetDuration ?? ''}"
                               data-change="plan-field" data-index="${index}" data-key="targetDuration">
                    </div>
                `}

                <!--
                    У упражнения со своим весом поля здесь нет (Р-49).
                    Оно значит дополнительный вес — пояс, гантель между стоп, —
                    а это редкость, и при сборе плана оно только звало вписать
                    в него общую прикидку нагрузки. Кому пояс нужен, тот
                    добавит его на выполнении, когда наденет.
                -->
                ${item.kind === 'weight' ? ui.html`
                    <div class="field">
                        <label for="p-weight-${index}">${t('Вес, кг')}</label>
                        <input id="p-weight-${index}" type="number" min="0" step="0.5" inputmode="decimal"
                               placeholder="—" value="${item.weight || ''}"
                               data-change="plan-field" data-index="${index}" data-key="weight">
                    </div>
                ` : ''}
            </div>
            `}
        </div>
    `;
}

export const plan = {

    title: 'План',
    nav: 'workout',

    async render(params) {
        const key = params.join('/');

        if (!draft || loadedFor !== key) {
            draft = await build(params);
            draft.interval = interval.normalize(draft.interval);
            loadedFor = key;
        }

        const isTemplate = draft.mode === 'template';
        const timed = isInterval(draft.type);

        const chips = [...TYPES, 'Своё'].map((key) => ui.html`
            <button class="chip ${draft.type === key ? 'is-active' : ''}" aria-pressed="${draft.type === key ? 'true' : 'false'}"
                    data-action="plan-type" data-type="${key}">${t(key)}</button>
        `);

        return ui.html`
            ${ui.title(
                isTemplate ? t('Шаблон') : t('План тренировки'),
                isTemplate
                    ? t('Изменения не тронут уже проведённые тренировки — их план сохранён внутри них')
                    : t('Порядок можно будет нарушить: приложение считает подходы, а не командует'))}

            <div class="card">
                ${isTemplate ? ui.html`
                    <div class="field">
                        <label for="p-name">${t('Название шаблона')}</label>
                        <input id="p-name" type="text" value="${draft.name}"
                               placeholder="${t('Грудь + трицепс')}" data-change="plan-name">
                    </div>
                ` : ''}

                <div class="card-title">${t('Тип тренировки')}</div>
                <div class="chips">${chips}</div>

                ${draft.type === 'Своё' ? ui.html`
                    <div class="field">
                        <label for="p-custom">${t('Название типа')}</label>
                        <input id="p-custom" type="text" value="${draft.customType}"
                               placeholder="${t('Например: йога')}" data-change="plan-custom">
                    </div>
                ` : ''}
            </div>

            ${timed ? intervalCard() : restCard()}

            <div class="card">
                <div class="card-title">${t('Упражнения — {n}', { n: draft.items.length })}</div>

                ${draft.items.length
                    ? draft.items.map((item, i) => itemRow(item, i, draft.items.length, timed))
                    : ui.empty(t('Пока пусто. Добавь хотя бы одно упражнение.'))}

                <button class="btn btn-ghost" data-action="plan-add">${t('+ Добавить упражнение')}</button>
            </div>

            ${isTemplate ? ui.html`
                <button class="btn btn-accent btn-lg" data-action="plan-save-template">${t('Сохранить шаблон')}</button>
                <button class="btn btn-ghost" data-action="nav" data-screen="templates">${t('← К шаблонам')}</button>
            ` : ui.html`
                <button class="btn btn-accent btn-lg" data-action="plan-start"
                        ${ui.raw(draft.items.length ? '' : 'disabled')}>
                    ${t('Начать тренировку')}
                </button>
                <button class="btn btn-ghost" data-action="plan-as-template"
                        ${ui.raw(draft.items.length ? '' : 'disabled')}>
                    ${t('Сохранить как шаблон')}
                </button>
                <button class="btn btn-ghost" data-action="nav" data-screen="home">${t('← На главную')}</button>
            `}
        `;
    },

    /**
     * Начать тренировку по тому же составу, что собрал бы экран сборки, не
     * открывая его (ЭР-01, Р-252).
     *
     * Карточка «На очереди» на главном начинает тренировку сразу, а сборка
     * осталась второй ссылкой. Путь старта один и тот же, что у кнопки
     * «Начать тренировку»: окно про незавершённую тренировку, паузы, порядок
     * дня и интервальный экран не пишутся второй раз.
     *
     * Чужой черновик не трогается: человек мог собирать свою тренировку и
     * уйти на главный, а нажатие на карточку не должно её стирать. Поэтому
     * черновик подменяется на время старта и возвращается на место, начался
     * старт или нет.
     *
     * Ложь — начинать нечего (тренировки с таким номером нет или в ней ни
     * одного подхода): вызывающий открывает сборку, а не пустую тренировку.
     */
    async startFrom(params) {
        const собранный = await build(params);

        if (!собранный.items.length) return false;

        собранный.interval = interval.normalize(собранный.interval);

        const прежний = { draft, loadedFor };

        draft = собранный;
        loadedFor = params.join('/');

        try {
            await startDraft();
        } finally {
            draft = прежний.draft;
            loadedFor = прежний.loadedFor;
        }

        return true;
    },

    /*
     * Полоса «Убрано … · Вернуть» не переживает ухода с экрана (Р-119).
     *
     * Черновик уход переживает — это задумано, — а предложение вернуть строку
     * нет: висящее на главном или в истории, оно звало бы назад в план,
     * которого человек в эту минуту не собирает. Сам черновик при этом цел, и
     * убранное вернётся правкой вручную.
     */
    leave() {
        убрано = null;
        app.hideBanner('plan-undo');
    }
};

/** Черновик сбрасывается после того, как из него что-то получилось. */
function reset() {
    draft = null;
    loadedFor = null;

    // Возвращать некуда: черновика больше нет
    убрано = null;
    app.hideBanner('plan-undo');
}

/** Состав шаблона: в нём хранятся только идентификаторы и числа. */
const toItems = () => draft.items.map((item) => ({
    exerciseId: item.exerciseId,
    plannedSets: item.plannedSets,
    targetReps: item.targetReps,
    targetDuration: item.targetDuration ?? null,
    weight: item.weight || 0
}));

// ================== ПОЛЯ ==================

actions.on('plan-type', (el) => {
    draft.type = el.dataset.type;
    app.render();
});

/*
 * Паузы черновика. Пустое поле снимает своё значение: «как обычно» — это не
 * ноль, а отсутствие числа, и ноль записался бы отключённым отдыхом.
 */
actions.onChange('plan-rest', (el) => {
    const seconds = Math.round(Number(el.value));

    draft[el.dataset.key] = Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
});

actions.on('plan-sequence', (el) => {
    draft.sequence = el.dataset.value || undefined;
    app.render();
});

actions.on('plan-preset', (el) => {
    const preset = interval.PRESETS.find((p) => p.key === el.dataset.preset);
    if (preset) draft.interval = interval.normalize({ ...draft.interval, ...preset });

    app.render();
});

/*
 * Поля отрезков не перерисовывают экран: правка идёт посреди набора, и
 * перерисовка забирала бы фокус на каждой цифре. Границы применяются
 * позже — при построении программы.
 */
actions.onChange('plan-interval', (el) => {
    draft.interval = { ...draft.interval, [el.dataset.key]: el.value };
});

// Без перерисовки: она бы забрала фокус из поля посреди набора
actions.onChange('plan-custom', (el) => { draft.customType = el.value; });
actions.onChange('plan-name', (el) => { draft.name = el.value; });

actions.onChange('plan-field', (el) => {
    const item = draft.items[Number(el.dataset.index)];
    const key = el.dataset.key;
    const value = el.value.trim();

    if (key === 'plannedSets') {
        item.plannedSets = Math.max(1, parseInt(value, 10) || 1);
        el.value = item.plannedSets;
        return;
    }

    // Пустое поле — это «не задано», а не ноль: целевых повторений может
    // не быть, и подставлять вместо них ноль неправильно
    item[key] = value === '' ? null : Number(value);
});

// ================== СОСТАВ ==================

/**
 * Завести упражнение, не уходя из плана (§5, §10).
 *
 * Спрашивается то же, что в справочнике: название, вид, группа. Раньше
 * бралось одно название, и получался полуфабрикат — вид всегда «вес», группа
 * пуста. Вид решает, какие поля человек увидит на выполнении: заведённая
 * отсюда планка просила бы вес и повторения вместо секунд. Группа
 * участвует в расчёте отдыха мышц (§29.1) — без неё упражнение в нём
 * невидимо. Доделывать это пришлось бы посреди тренировки.
 *
 * «Как делать» не спрашивается: оно дописывается позже и тренировке не
 * мешает, а форма из четырёх полей посреди сборки плана — уже анкета.
 */
async function createFromPlan(name) {
    const existing = await dbService.findExerciseByName(name);

    /*
     * Совпадение называется вслух, а не разрешается молча.
     *
     * Прежний ensureExercise просто возвращал найденное, и человек не
     * понимал, что упражнение не создалось, а подобралось. С архивным
     * выходило страннее всего: в план вставало то, от чего он сам отказался.
     */
    if (existing) {
        const ok = await dialog.confirm({
            title: t('Такое упражнение уже есть'),
            text: existing.archived
                ? t('«{имя}» лежит в архиве. Добавить его в тренировку?', { имя: existing.name })
                : t('«{имя}» уже в справочнике. Добавить его в тренировку?', { имя: existing.name }),
            confirmText: t('Добавить')
        });

        return ok ? existing : null;
    }

    const values = await dialog.form({
        title: t('Новое упражнение'),
        fields: [
            { name: 'name', label: t('Название'), required: true, value: name },
            { name: 'kind', label: t('Вид'), type: 'select', value: 'weight',
              options: KINDS.map((k) => ({ value: k.value, label: `${t(k.label)} — ${t(k.hint)}` })) },
            { name: 'group', label: t('Группа мышц (необязательно)'), placeholder: t('Грудь') },
            { name: 'howTo', label: t('Как выполнять (необязательно)'), type: 'textarea' }
        ],
        confirmText: t('Добавить')
    });

    if (!values) return null;

    return dbService.createExercise(values);
}

actions.on('plan-add', async () => {
    const all = await dbService.listExercises();

    /*
     * Исключённое ограничением остаётся в выборе, но названо (§58, Р-118).
     *
     * Прятать его нельзя: человек вправе сделать это сознательно — сегодня
     * колено не болит, сегодня он решил. Прятать значило бы решать за него и
     * заодно врать, что упражнения нет.
     *
     * А вот молчать тоже нельзя: список выглядит одинаково ровным, и в
     * собранный план исключённое попадает наравне со всем прочим — не потому
     * что человек передумал, а потому что забыл.
     */
    const исключено = athlete.excluded(await currentAthlete());

    const chosen = await dialog.pick({
        title: t('Добавить упражнение'),
        items: all.map((e) => ({
            value: e.id,
            label: e.name,
            group: e.group,
            hint: [
                исключено.has(e.id) ? t('исключено ограничением') : null,
                kindHint(e.kind),
                e.group
            ].filter(Boolean).join(' · ')
        })),
        groups: groupsOf(all),
        placeholder: t('Название упражнения'),
        createLabel: t('Создать')
    });

    if (!chosen) return;

    const exercise = chosen.create
        ? await createFromPlan(chosen.create)
        : all.find((e) => e.id === chosen);

    if (!exercise) return;

    // Прошлый результат подставляется в исходный вес, чтобы не начинать
    // каждую тренировку с подбора числа заново (§10).
    //
    // Берётся первый подход прошлого раза, а не последний: последний обычно
    // самый лёгкий — сил к концу упражнения меньше, вес сбрасывают. Подставив
    // его, приложение каждый раз предлагало бы начинать слабее, чем в прошлый.
    const history = await dbService.listSetsByExercise(exercise.id);
    const last = records.lastSession(history);
    const previous = last?.sets[0];

    // У зарядки по смыслу один подход на упражнение — подставлять три и
    // заставлять исправлять каждую строку незачем
    const defaultSets = draft.type === 'Зарядка' ? 1 : 3;

    draft.items.push({
        exerciseId: exercise.id,
        name: exercise.name,
        kind: exercise.kind,
        plannedSets: last?.sets.length || defaultSets,
        targetReps: previous?.reps ?? null,
        targetDuration: previous?.duration ?? null,
        weight: previous?.weight || (await guessWeight(exercise, last)) || 0,
        estimated: !last && !!(await guessWeight(exercise, last)),
        lastLine: last ? records.describeSession(last.sets, exercise.kind) : null
    });

    app.render();
});

/**
 * Последняя убранная строка — чтобы её можно было вернуть (Р-119).
 *
 * Одна, а не стопка: «вернуть» нужно сразу после промаха, и предлагать
 * откат на пять шагов назад значило бы обещать историю правок, которой у
 * экрана нет.
 */
let убрано = null;

/*
 * Убранное возвращается, а не восстанавливается по памяти (§10, Р-119).
 *
 * Вместе со строкой уходят подходы, повторения и вес, вписанные руками
 * минуту назад. Спрашивать перед каждым «убрать» нельзя — состав собирают и
 * разбирают, это обычное движение, — а вот путь назад обязателен.
 */
actions.on('plan-remove', (el) => {
    const index = Number(el.dataset.index);
    const [строка] = draft.items.splice(index, 1);

    убрано = { index, строка };

    // Полоса пересоздаётся: showBanner молча уходит, если такая уже висит, а
    // назвать она должна последнее убранное, а не первое
    app.hideBanner('plan-undo');
    app.showBanner('plan-undo', String(ui.html`
        <span>${t('Убрано: {что}', { что: строка.name })}</span>
        <button class="banner-btn" data-action="plan-undo">${t('Вернуть')}</button>
    `));

    app.render();
});

actions.on('plan-undo', () => {
    if (!убрано || !draft) return app.hideBanner('plan-undo');

    // На прежнее место, а не в конец: строка стояла там не случайно — порядок
    // упражнений в тренировке и есть то, что на этом экране настраивают
    draft.items.splice(Math.min(убрано.index, draft.items.length), 0, убрано.строка);

    убрано = null;
    app.hideBanner('plan-undo');
    app.render();
});

actions.on('plan-up', (el) => {
    const i = Number(el.dataset.index);
    [draft.items[i - 1], draft.items[i]] = [draft.items[i], draft.items[i - 1]];
    app.render();
});

actions.on('plan-down', (el) => {
    const i = Number(el.dataset.index);
    [draft.items[i + 1], draft.items[i]] = [draft.items[i], draft.items[i + 1]];
    app.render();
});

// ================== ШАБЛОНЫ ==================

actions.on('plan-save-template', async () => {
    if (!draft.name.trim()) {
        const values = await dialog.form({
            title: t('Название шаблона'),
            fields: [{ name: 'name', label: t('Название'), required: true }]
        });

        if (!values) return;
        draft.name = values.name;
    }

    await dbService.saveTemplate({
        id: draft.templateId,
        name: draft.name,
        type: typeLabel(),
        items: toItems(),

        // Отрезки — часть шаблона наравне с составом: табата без своих
        // двадцати и десяти это уже не та тренировка (§50)
        interval: isInterval(draft.type) ? interval.normalize(draft.interval) : undefined,

        // И паузы по той же мерке (§16.1, Р-172)
        rest: draft.rest || null,
        roundRest: draft.roundRest || null,
        sequence: draft.sequence || null
    });

    reset();
    app.go('templates');
});

actions.on('plan-as-template', async () => {
    const values = await dialog.form({
        title: t('Сохранить как шаблон'),
        text: t('Состав и подходы запомнятся, тренировка при этом не начнётся.'),
        fields: [{ name: 'name', label: t('Название'), required: true, value: typeLabel() }]
    });

    if (!values) return;

    await dbService.saveTemplate({
        name: values.name,
        type: typeLabel(),
        items: toItems(),
        interval: isInterval(draft.type) ? interval.normalize(draft.interval) : undefined,
        rest: draft.rest || null,
        roundRest: draft.roundRest || null,
        sequence: draft.sequence || null
    });

    await dialog.alert({ title: t('Шаблон сохранён'), text: t('«{имя}» теперь в списке шаблонов.', { имя: values.name }) });
});

// ================== СТАРТ ==================

async function startDraft() {
    if (draft.items.length === 0) return;

    // Активная тренировка всегда одна (§18): начать вторую поверх первой
    // означало бы потерять уже записанные подходы
    const active = await dbService.getActiveWorkout();

    if (active) {
        const choice = await dialog.choose({
            title: t('Есть незавершённая тренировка'),
            text: t('Одновременно может идти только одна.'),
            options: [
                { value: 'continue', label: t('Вернуться к ней'), hint: t('Новая не начнётся') },
                { value: 'finish', label: t('Завершить её и начать новую'), hint: t('Записанные подходы сохранятся') }
            ]
        });

        if (!choice) return;

        // Интервальная живёт на своём экране (Р-117): там отсчёт, а не поля
        // ввода, и session про interval не знает вовсе
        if (choice === 'continue') return app.go(active.interval ? 'interval' : 'session');
        await dbService.finishWorkout(active.id);
    }

    const workout = await dbService.createWorkout({
        type: typeLabel(),
        templateId: draft.templateId,
        plan: toItems().map((item) => ({ ...item, skipped: false }))
    });

    /*
     * Паузы переезжают на тренировку свободными полями (§16.1).
     *
     * Только заданные: undefined внутри записи доезжал до облака и ронял
     * весь обмен (Р-97), а ноль означал бы отключённый отдых вместо «как
     * обычно».
     */
    const паузы = {};

    if (draft.rest > 0) паузы.restSeconds = draft.rest;
    if (draft.roundRest > 0) паузы.roundRest = draft.roundRest;

    // Порядок — тем же порядком, что паузы (Р-215)
    if (draft.sequence) паузы.sequence = draft.sequence;

    if (Object.keys(паузы).length) await dbService.updateWorkout(workout.id, паузы);

    // Интервальная тренировка идёт на своём экране: там нет полей ввода,
    // потому что вводить между отрезками нечего и некогда (§50)
    if (isInterval(draft.type)) {
        await dbService.updateWorkout(workout.id, {
            interval: interval.normalize(draft.interval),
            run: { state: 'idle', elapsed: 0, startedAt: null }
        });

        reset();
        return app.go('interval');
    }

    reset();
    app.go('session', workout.id);
}

actions.on('plan-start', startDraft);
