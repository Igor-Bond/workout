/**
 * Месяц — четыре последние недели одним экраном (§70 ТЗ, Р-269).
 *
 * Сюда приходят с вопросом «как прошёл месяц» — и раньше собирали ответ из трёх
 * экранов или из таблицы. Здесь он лежит рядом: по неделям, по плану, по упражнениям
 * и то, что изменилось в теле и питании.
 *
 * Своих слов экран не вводит. Строки про тело, питание, забытую группу и разгон —
 * те же, что стоят первыми на «Кондициях» (§66): их отдаёт одна и та же функция.
 * Недобор и перевыполнение плана считает тот же разбор, что «Как идёт программа»
 * (§63), только не по последнему занятию, а по каждому занятию окна. Сравнение
 * повторений на другой резинке — то же правило, что у строки «к прошлому разу» на
 * экране подхода (§69). Два экрана, говорящие об одном разными словами, хуже
 * одного неверного (Р-159, Р-162).
 *
 * За каждым числом есть объяснение: «Откуда числа» раскрывается на месте и ничего
 * не перерисовывает (§66, Р-142) — это обычный <details>, ему состояние не нужно.
 *
 * Те же карточки стоят и боковой колонкой на широком экране (§70, Р-271). Собирает их
 * одна функция: колонка не знает ни одного числа, которого нет на экране, и разойтись
 * им негде.
 */

import { ui } from '../core/ui.js';
import { chart } from '../core/chart.js';
import { month } from '../core/month.js';
import { health } from '../core/health.js';
import { НЕДОБОР_СТРОК } from '../core/progress.js';
import { records } from '../core/records.js';
import { inventory } from '../core/inventory.js';
import { dates } from '../core/dates.js';
import { format } from '../core/format.js';
import { t } from '../core/i18n.js';
import { currentPlan } from './planner.js';
import { currentInventory, colorLabels } from './inventory.js';
import { итогСтроками } from './condition.js';
import { currentHints, кнопкаУбрать, строкаУбранного } from './hints.js';
import { hints } from '../core/hints.js';

/** Сколько строк каждого рода называть по имени; остальные — одной строкой (§63, Р-207). */
const СТРОК = { up: 5, down: 3, other: 3 };

/** Первые n и остаток: срезанное без слова читалось бы как «больше ничего нет». */
function первые(список, n) {
    return { shown: список.slice(0, n), rest: список.slice(n) };
}

const имена = (список) => список.map((x) => x.name).join(', ');

/** Стрелка и слово вместе: цвет сам по себе ничего не говорит (§66). */
const СТРЕЛКА = { up: '↑', down: '↓', other: '↔', same: '=' };

const ПОМЕТКА = { [health.ХОРОШО]: 'is-good', [health.СМОТРЕТЬ]: 'is-watch' };

/** Короткая подпись недели: день, с которого она начинается. */
const неделя = (w) => dates.formatShort(w.from);

/** Последний день недели — для подписи диапазона. */
const конец = (w) => dates.formatShort(dates.addDays(w.to, -1));

function ячейкаДней(w) {
    if (w.planned === null) return ui.html`<td class="month-cell">—</td>`;

    const знак = w.state === health.ХОРОШО ? '✓ ' : w.state === health.СМОТРЕТЬ ? '! ' : '';

    /*
     * «2/2», а не «2 из 2» (Р-272): колонка недели в таблице — шестая часть карточки, и
     * «✓ 2 из 2» в неё не влезало, а «✓ 2 of 2» и «✓ 2 von 2» не влезли бы тем более.
     * Слова остаются для чтеца с экрана и под таблицей («закрыто 7 из 8»).
     */
    return ui.html`
        <td class="month-cell ${ПОМЕТКА[w.state] || ''}" aria-label="${знак}${t('{сделано} из {всего}', { сделано: w.closed, всего: w.planned })}">
            ${знак}${w.closed}/${w.planned}
        </td>
    `;
}

function ячейкаВеса(w) {
    if (w.weight === null) return ui.html`<td class="month-cell">—</td>`;

    const ход = w.weightTrend;
    const стрелка = ход && ход.delta > 0 && ход.state !== health.СПРАВКА ? '↑ '
        : ход && ход.delta < 0 && ход.state !== health.СПРАВКА ? '↓ ' : '';

    return ui.html`
        <td class="month-cell ${ход ? ПОМЕТКА[ход.state] || '' : ''}">${стрелка}${format.decimal(w.weight, 1)}</td>
    `;
}

function ячейкаЕды(w) {
    if (!w.intake) return ui.html`<td class="month-cell">—</td>`;

    return ui.html`<td class="month-cell">${format.decimal(w.intake.kcal, 0)}</td>`;
}

/**
 * Графики по неделям: столбики занятий и подходов и линия веса (Р-270).
 *
 * Рисуют те же числа, что таблица рядом, и ничего не прибавляют: оценки, краски и слов
 * у них нет, они отвечают на «куда идёт», а «сколько именно» читается в таблице. Нулевая
 * неделя остаётся пустым столбцом: пропуск — тоже ответ. Линия веса — от второго
 * взвешивания: одна точка ещё не ход, а рисовать по ней наклон значило бы выдумать его.
 */
function графики({ weeks, totals }, веса) {
    const занятий = totals.workouts > 0;
    const подходов = totals.sets > 0;
    const вес = веса.length >= 2;

    if (!занятий && !подходов && !вес) return '';

    const столбцы = (поле) => weeks.map((w) => ({ label: неделя(w), value: w[поле] }));
    const последняя = weeks.length - 1;

    return ui.html`
        <div class="month-charts">
            ${занятий ? ui.html`
                <div class="month-chart">
                    <div class="chart-title">${t('Занятий')}</div>
                    ${chart.bars(столбцы('workouts'), { height: 110, highlight: последняя, label: t('Занятий') })}
                </div>
            ` : ''}

            ${подходов ? ui.html`
                <div class="month-chart">
                    <div class="chart-title">${t('Подходов')}</div>
                    ${chart.bars(столбцы('sets'), { height: 110, highlight: последняя, label: t('Подходов') })}
                </div>
            ` : ''}

            ${вес ? ui.html`
                <div class="month-chart">
                    <div class="chart-title">${t('Вес, кг')}</div>
                    ${chart.line([{
                        color: 'var(--purple)',
                        segments: [веса.map((p) => ({
                            x: p.at, y: p.weight, key: String(p.at), label: dates.formatShort(p.at)
                        }))]
                    }], { height: 130, unit: t('кг'), minSpan: 2, label: t('Вес, кг') })}
                </div>
            ` : ''}
        </div>
    `;
}

function потаблица({ weeks, totals, shifted }, планЕсть, веса = []) {
    const строкаЕды = weeks.some((w) => w.intake);
    const строкаВеса = weeks.some((w) => w.weight !== null);

    return ui.html`
        <div class="card month-card">
            <div class="card-title">${t('По неделям')}</div>

            <div class="month-scroll">
                <table class="month-table">
                    <thead>
                        <tr>
                            <th scope="col">${t('Неделя с')}</th>
                            ${weeks.map((w) => ui.html`<th scope="col">${неделя(w)}</th>`)}
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <th scope="row">${t('Занятий')}</th>
                            ${weeks.map((w) => ui.html`<td class="month-cell">${w.workouts}</td>`)}
                        </tr>
                        ${планЕсть ? ui.html`
                            <tr>
                                <th scope="row">${t('Дней плана')}</th>
                                ${weeks.map(ячейкаДней)}
                            </tr>
                        ` : ''}
                        <tr>
                            <th scope="row">${t('Подходов')}</th>
                            ${weeks.map((w) => ui.html`<td class="month-cell">${w.sets}</td>`)}
                        </tr>
                        ${строкаВеса ? ui.html`
                            <tr>
                                <th scope="row">${t('Вес, кг')}</th>
                                ${weeks.map(ячейкаВеса)}
                            </tr>
                        ` : ''}
                        ${строкаЕды ? ui.html`
                            <tr>
                                <th scope="row">${t('Съедено, ккал')}</th>
                                ${weeks.map(ячейкаЕды)}
                            </tr>
                        ` : ''}
                    </tbody>
                </table>
            </div>

            ${графики({ weeks, totals }, веса)}

            <p class="hint">
                ${t('За четыре недели: занятий {занятий}, подходов {подходов}.', {
                    занятий: totals.workouts, подходов: totals.sets
                })}
                ${totals.planned !== null ? t('Дней плана закрыто {сделано} из {всего}.', {
                    сделано: totals.closed, всего: totals.planned
                }) : ''}
            </p>

            <p class="hint">
                ${t('Зарядка не считается. Зелёное — всё по плану или вес идёт к цели, жёлтое — пропущено два дня и больше либо вес идёт от цели. Подходы и съеденное не красятся: нормы нет, неделя могла быть лёгкой по плану.')}
            </p>

            ${объяснение(t('Откуда числа'), ui.html`
                <p>${t('Окно — четыре недели по семь полных дней, сегодняшний не считается: он ещё не кончился. Недели скользящие, последняя — семь дней до сегодня.')}</p>

                ${планЕсть ? ui.html`
                    <p>${t('День плана закрыт, если в этот день была тренировка или в соседний, когда сосед не свой день другому дню плана. Это тот же счёт, что в «Как идёт программа».')}
                    ${shifted ? t('Со сдвигом на сутки закрыто дней: {n}.', { n: shifted }) : ''}</p>
                ` : ''}

                <p>${t('Вес недели — последнее взвешивание этой недели; цвет — по сравнению с предыдущей неделей, где вес был, и только если разница больше полукилограмма и в профиле названа цель.')}</p>

                ${строкаЕды ? ui.html`
                    <p>${t('Съедено — среднее за дни недели, когда еду записывали; дни без записей не считаются нулём.')}</p>
                    <ul class="month-facts">
                        ${weeks.map((w) => ui.html`
                            <li>${неделя(w)}–${конец(w)}: ${w.intake
                                ? t('записи за {дни} из {всего}', { дни: format.count(w.intake.days, format.WORDS.day), всего: w.intake.of })
                                : t('записей нет')}</li>
                        `)}
                    </ul>
                ` : ''}
            `)}
        </div>
    `;
}

/** Раскрывашка «откуда числа»: обычный <details>, состояние ему не нужно (Р-142). */
function объяснение(заголовок, содержимое) {
    return ui.html`
        <details class="guide month-why">
            <summary>${заголовок}</summary>
            <div class="guide-body">${содержимое}</div>
        </details>
    `;
}

function поПлану({ gaps, totals, shifted }, планЕсть) {
    const под = первые(gaps.under, НЕДОБОР_СТРОК);
    const над = первые(gaps.over, НЕДОБОР_СТРОК);

    if (!планЕсть && !под.shown.length && !над.shown.length) return '';

    return ui.html`
        <div class="card month-card">
            <div class="card-title">${t('План')}</div>

            ${планЕсть && totals.planned ? ui.html`
                <div class="month-line">
                    <span>${t('Дней плана закрыто')}</span>
                    <span class="month-value">${t('{сделано} из {всего}', { сделано: totals.closed, всего: totals.planned })}</span>
                </div>
            ` : ''}

            ${под.shown.map((г) => ui.html`
                <div class="month-line">
                    <span>${г.name}</span>
                    <span class="month-value is-watch">${t('ниже плана {раз} из {всего}', { раз: г.count, всего: г.times })}</span>
                </div>
            `)}

            ${под.rest.length ? ui.html`
                <p class="hint">${t('Ниже плана и у других: {имена}', { имена: имена(под.rest) })}</p>
            ` : ''}

            ${над.shown.map((г) => ui.html`
                <div class="month-line">
                    <span>${г.name}</span>
                    <span class="month-value is-good">${t('выше плана {раз} из {всего}', { раз: г.count, всего: г.times })}</span>
                </div>
            `)}

            ${над.rest.length ? ui.html`
                <p class="hint">${t('Выше плана и у других: {имена}', { имена: имена(над.rest) })}</p>
            ` : ''}

            ${!под.shown.length && !над.shown.length ? ui.html`
                <p class="hint">${t('Расхождений с числами плана за месяц нет.')}</p>
            ` : ''}

            <p class="hint">
                ${t('Поправить число в плане можно в «Как идёт программа» на статистике.')}
                ${shifted ? t('Дней, закрытых соседними, было {n}.', { n: shifted }) : ''}
            </p>

            ${объяснение(t('Откуда числа'), ui.html`
                <p>${t('Каждое занятие месяца сверяется с планом по тому же правилу, что в «Как идёт программа»: недобор — когда не меньше половины сделанных подходов (и не меньше двух) ниже восьми десятых цели; перевыполнение — когда они выше цели на пятую часть и не меньше чем на два повторения (у времени — на пять секунд).')}</p>
                <p>${t('«Ниже плана 3 из 5» — три занятия из пяти, где это упражнение делали по плану. Одно такое — усталость в один день, три — привычка.')}</p>
            `)}
        </div>
    `;
}

/** Резинка на другой ступени — словами, рядом с цифрами (Р-268, Р-269). */
function ступень(step) {
    if (step === 'up') return t('резинка выше');
    if (step === 'down') return t('резинка ниже');
    if (step === 'other') return t('резинка другая');
    return '';
}

/** Единица линии хода — по тому, что в подходах записано; те же слова, что у карточки упражнения. */
const ЕДИНИЦА = { reps: 'повторений', weight: 'кг', time: 'секунд', distance: 'метров' };

/**
 * Линия хода упражнения под развёрнутой строкой: одна точка — одно занятие окна (Р-270).
 *
 * Рвётся там, где менялась резинка или было долгое молчание (`month.trend`); о разрыве
 * из-за резинки сказано словами, а не оставлено догадке: иначе пустое место между двумя
 * кусками читалось бы как потеря данных.
 */
function линияХода(x, inv) {
    const ход = month.trend(x, inv);

    const единица = t(ЕДИНИЦА[ход.unit] || 'повторений');
    const подпись = t('Лучший результат занятия: {единица}', { единица });

    return ui.html`
        <div class="chart-title">${подпись}</div>
        ${chart.line([{
            color: 'var(--accent)',
            segments: ход.segments.map((кусок) => кусок.map((p) => ({
                x: p.at, y: p.value, key: p.workoutId, label: dates.formatShort(p.at)
            })))
        }], { height: 110, scale: true, floor: 0, label: `${x.name}. ${подпись}` })}

        ${ход.stepBreaks ? ui.html`
            <p class="hint">${t('Линия разорвана там, где менялась резинка: результаты на разных ступенях не сравнить.')}</p>
        ` : ''}
    `;
}

function строкаУпражнения(x, inv) {
    const вид = x.kind;
    const было = records.describe(x.was.set, вид);
    const стало = records.describe(x.now.set, вид);
    const пометка = ступень(x.step);

    const знак = СТРЕЛКА[x.verdict];
    const цвет = x.verdict === 'up' ? 'is-good' : x.verdict === 'down' ? 'is-watch' : '';

    return ui.html`
        <details class="month-ex">
            <summary>
                <span class="month-name">${x.name}${x.record ? ui.html` <span class="month-record">· ${t('рекорд')}</span>` : ''}</span>
                <span class="month-value ${цвет}">
                    ${знак} ${было} → ${стало}${пометка ? ` · ${пометка}` : ''}
                </span>
            </summary>

            <div class="month-ex-body">
                ${линияХода(x, inv)}

                <p class="hint">
                    ${t('Занятий в окне: {n}. Сравниваются лучшие подходы первого занятия ({первое}) и последнего ({последнее}).', {
                        n: x.sessions.length,
                        первое: dates.formatShort(x.was.at),
                        последнее: dates.formatShort(x.now.at)
                    })}
                </p>

                <ul class="month-facts">
                    ${x.sessions.map((s) => {
                        const резинка = inventory.describeGear(inv, s.sets.find((p) => p.gear?.length)?.gear || [], colorLabels());
                        return ui.html`
                            <li>${dates.formatShort(s.performedAt)} — ${records.describeSession(s.sets, вид)}${резинка ? ` · ${резинка}` : ''}</li>
                        `;
                    })}
                </ul>

                <p class="hint">${t('Меньше двух повторений (пяти секунд у времени) разницей не считается: это разброс.')}</p>
            </div>
        </details>
    `;
}

function прогресс({ items, single }, inv) {
    if (!items.length && !single.length) return '';

    const группы = ['up', 'down', 'other'].map((вердикт) => ({
        вердикт,
        ...первые(items.filter((x) => x.verdict === вердикт), СТРОК[вердикт])
    }));

    const прежние = items.filter((x) => x.verdict === 'same');

    return ui.html`
        <div class="card month-card">
            <div class="card-title">${t('Прогресс по упражнениям')}</div>

            ${items.length ? '' : ui.html`<p class="hint">${t('Сравнить пока не с чем: каждое упражнение за месяц делали один раз.')}</p>`}

            ${группы.map((г) => ui.html`
                ${г.shown.map((x) => строкаУпражнения(x, inv))}

                ${г.rest.length ? ui.html`
                    <p class="hint">${t('И ещё: {имена}', { имена: имена(г.rest) })}</p>
                ` : ''}
            `)}

            ${прежние.length ? ui.html`
                <p class="hint">${t('Без перемен: {имена}', { имена: имена(прежние) })}</p>
            ` : ''}

            ${single.length ? ui.html`
                <p class="hint">${t('Один раз за месяц, сравнивать не с чем: {имена}', { имена: имена(single) })}</p>
            ` : ''}

            ${объяснение(t('Откуда числа'), ui.html`
                <p>${t('Для каждого упражнения берутся первое и последнее занятие в окне и лучший подход каждого — так же, как на карточке упражнения. Упражнение, которое делали один раз, не сравнивается.')}</p>
                <p>${t('Повторения на разных резинках не сравнить: 42 на жёлтой — не то же, что 42 на красной. Поэтому на другой ступени оценки нет, а ступень названа словами; те же повторения на другой ступени — не «без перемен».')}</p>
                <p>${t('«Рекорд» — лучший подход месяца лучше всего, что было до него. Там, где записана резинка, рекорд не ставится: для каждой ступени он был бы свой, а делить их приложение пока не умеет.')}</p>
            `)}
        </div>
    `;
}

function изменилось(все, убранные) {
    if (!все.length) return '';

    // Убранные не показываются, но и не пропадают молча (Р-273): те же строки, что на «Кондициях»
    const { shown: строки, hidden: убрано } = hints.split(убранные, все);

    return ui.html`
        <div class="card month-card">
            <div class="card-title">${t('Что изменилось')}</div>

            ${строки.map((с) => ui.html`
                <div class="plan-rule note-${с.kind}">
                    ${с.text}

                    <span class="row-links">
                        <button class="link-btn" data-action="ask-coach" data-text="${с.text}">
                            ${t('спросить тренера')}
                        </button>

                        ${кнопкаУбрать(с.text)}
                    </span>
                </div>
            `)}

            ${строкаУбранного(убрано)}

            <p class="hint">
                ${t('Те же строки, что на «Кондициях»: считает одна и та же функция. Там окно тридцать дней, а не двадцать восемь, поэтому числа могут отличаться на сотню граммов.')}
            </p>
        </div>
    `;
}

/**
 * Карточки месяца: окно, пусто ли в нём и готовая разметка четырёх карточек.
 *
 * Общая часть экрана и колонки (Р-271). Шапка и ссылки у них свои: экран ведёт назад к
 * статистике и к «Кондициям», колонка — только вперёд, на экран целиком.
 */
async function собрать() {
    const [итог, план, предметы, убранные] = await Promise.all([
        итогСтроками(),
        currentPlan(),
        currentInventory(),
        currentHints()
    ]);

    const { сводки, подходы, упражнения, замеры, еда } = итог;
    const окно = month.window(Date.now());
    const словарь = Object.fromEntries(упражнения.map((e) => [e.id, e]));
    const дни = month.planDays(план, окно);
    const планЕсть = дни.some((d) => d.session);

    const таблица = month.weekly({
        window: окно, entries: сводки, sets: подходы, days: дни,
        weights: замеры, meals: еда, goal: итог.цель
    });

    const упр = month.exercises({ window: окно, entries: сводки, sets: подходы, exercises: словарь, inv: предметы });
    const расхождения = month.gaps({ window: окно, entries: сводки, sets: подходы, exercises: словарь });

    return {
        окно,
        пусто: пустоЗаМесяц(таблица),
        карточки: ui.html`
            ${потаблица(таблица, планЕсть, month.weights({ window: окно, weights: замеры }))}
            ${поПлану({ gaps: расхождения, totals: таблица.totals, shifted: таблица.shifted }, планЕсть)}
            ${прогресс(упр, предметы)}
            ${изменилось(итог.строки, убранные)}
        `
    };
}

export const monthScreen = {

    title: 'Месяц',
    nav: 'stats',

    // Сам «Месяц» колонкой не дублируется: на нём то же самое, только шире (Р-271)
    panel: false,

    async render() {
        const { окно, пусто, карточки } = await собрать();

        const шапка = ui.title(t('Месяц'), t('{от} – {до}: четыре недели по семь полных дней, сегодня не считается', {
            от: dates.formatShort(окно.from),
            до: dates.formatShort(dates.addDays(окно.to, -1))
        }));

        // Обычными кнопками столбиком: в ряду зазор четыре точки, и широкие кнопки слипаются (Р-272)
        const ссылки = ui.html`
            <button class="btn btn-ghost" data-action="nav" data-screen="condition">${t('Кондиции и нагрузка')}</button>
            <button class="btn btn-ghost" data-action="nav" data-screen="stats">${t('← К статистике')}</button>
        `;

        if (пусто) {
            return ui.html`
                ${шапка}
                ${ui.empty(t('За последние четыре недели записей нет: ни тренировок, ни веса, ни еды.'))}
                ${ссылки}
            `;
        }

        return ui.html`
            ${шапка}

            ${карточки}

            ${ссылки}
        `;
    }
};

/**
 * Боковая колонка «Месяц» (§70, Р-271): те же карточки без шапки экрана и без ссылок
 * назад, зато со ссылкой на экран целиком. За месяц ничего не записано — пустая строка:
 * колонка с «записей нет» на каждом экране была бы шумом, а не ответом.
 */
export async function monthPanel() {
    const { окно, пусто, карточки } = await собрать();

    if (пусто) return '';

    return ui.html`
        <div class="side-head">
            <div>
                <div class="side-title">${t('Месяц')}</div>
                <div class="side-sub">${dates.formatShort(окно.from)} – ${dates.formatShort(dates.addDays(окно.to, -1))}</div>
            </div>
            <button class="btn btn-ghost side-open" data-action="nav" data-screen="month">${t('Открыть целиком')}</button>
        </div>

        ${карточки}
    `;
}

/** Пусто ли за все четыре недели: ни занятий, ни веса, ни еды. */
function пустоЗаМесяц({ weeks, totals }) {
    return totals.workouts === 0 && !weeks.some((w) => w.weight !== null || w.intake);
}
