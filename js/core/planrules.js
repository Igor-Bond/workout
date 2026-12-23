/**
 * Проверка плана по правилам владельца (Р-276, §72).
 *
 * Читает план так, как его прочтёт приложение, — через разбор и развёртку по
 * неделям, — и сверяет с правилами из `planrules-data.js`. Не с текстом плана
 * и не с тем, что хотел написать составитель: промах «написано одно, приложение
 * поняло другое» ловится только на разобранном.
 *
 * Ничего не правит и никого не останавливает сама: возвращает список
 * замечаний, а что с ним делать — решает вызывающий. Экран «План» показывает
 * их до «Утвердить», сборщик плана (plangen) не выдаёт текст, пока они есть.
 *
 * Замечание — это код и параметры, а не готовая фраза: фраза собирается на
 * языке читателя в `describe`, а одинаковые замечания разных недель сходятся в
 * одну строку в `collapse`. Иначе один и тот же промах вторника недель Б читался
 * бы тремя одинаковыми строками.
 */

import { plan as ядро } from './plan.js';
import { OWNER_RULES, ключ } from './planrules-data.js';
import { dates } from './dates.js';
import { t } from './i18n.js';

/** Пауза строки или дня; без неё — null, а не 0, чтобы «нет» не путалось с нулём. */
const пауза = (с) => (Number.isFinite(с) && с > 0 ? с : null);

/** Ступень, которую правила требуют в этой неделе: последняя, что уже началась. */
function ступеньНедели(правила, неделя) {
    const ступени = правила.bands.steps;
    let найдена = ступени[0];

    for (const с of ступени) if (с.from <= неделя) найдена = с;

    return найдена;
}

export const planrules = {

    /**
     * Все нарушения правил в разобранном плане.
     *
     * Только нарушения: что проверка не взялась оценить, спрашивают у `review`.
     */
    check(разобран, параметры) {
        return planrules.review(разобран, параметры).findings;
    },

    /**
     * Проверка с отчётом: нарушения и то, чего она не оценивала.
     *
     * «Нарушений нет» ничего не стоит, если часть дней проверка пропустила молча:
     * день из двух упражнений по пять подходов не тяжёлый и не лёгкий, и о его
     * порядке правила ничего не говорят. Чего не судила, она называет — иначе
     * чистая карточка читается как «всё сходится», а сошлось только то, что
     * проверено.
     *
     * groupOf — группа мышц из справочника приложения для того, чего нет в
     * таблице правил. Не знает ни он, ни справочник — упражнение из проверок
     * группы выпадает (и попадает в `skipped`): судить о том, чего не знаешь, значит
     * ругаться зря, а проверка, которая ругается зря, приучает не читать её вовсе.
     * То же, когда одна группа названа в правилах, а другая взята из справочника:
     * у них разные слова, и по ним не видно, одна это мышца или две.
     */
    review(разобран, { rules = OWNER_RULES, groupOf = () => null } = {}) {
        if (!разобран?.from) return { findings: [], skipped: [] };

        const дни = ядро.expand(разобран, { from: разобран.from, days: (разобран.weeks || 8) * 7 });
        const находки = [];
        const пропущено = [];

        const группа = (имя) => {
            const своя = rules.groups[ключ(имя)];

            if (своя) return { g: своя, own: true };

            const справочная = ключ(groupOf(имя));

            return справочная ? { g: справочная, own: false } : null;
        };
        const резиночные = new Set(rules.bands.exercises.map(ключ));
        const безСтупени = new Set(rules.bands.noStep.map(ключ));

        for (const д of дни) {
            const день = д.session;
            const строки = день?.items;

            if (!строки?.length) continue;

            const weekday = new Date(д.at).getDay();
            const week = д.week;
            const добавить = (code, параметры = {}) => находки.push({ code, week, weekday, ...параметры });
            const пропустить = (code, параметры = {}) => пропущено.push({ code, week, weekday, ...параметры });
            const подряд = день.sequence === 'linear';
            const суббота = weekday === rules.saturday.weekday && строки.length >= rules.saturday.minItems;

            /*
             * Порядок и паузы. Вид дня задают подходы: два упражнения по
             * шесть — тяжёлый, три по четыре — лёгкий. Что иное, то порядка
             * не требует: у первой недели свои числа, и о ней владелец сказал
             * «пусть будет как есть». Но молча такой день не пропускается.
             */
            const тяжёлый = строки.length === 2 && строки.every((у) => у.sets === rules.heavySets);
            const лёгкий = лёгкийДень(строки, rules);

            /*
             * Пауза между кругами — та, что услышит экран выполнения: «между
             * кругами» из плана, а без неё — пауза последнего упражнения, а без
             * неё — пауза дня. Пауза, приписанная последнему упражнению, круг
             * молча перебивает: так круг и пропадает.
             */
            const междуКругами = () => пауза(день.roundRest) ?? пауза(строки[строки.length - 1].rest) ?? пауза(день.rest);

            const поОдному = () => {
                if (пауза(день.rest) !== rules.oneByOne.rest) {
                    добавить('linear-rest', { have: пауза(день.rest), want: rules.oneByOne.rest });
                }

                const своих = строки.filter((у) => у.rest != null).length;
                if (своих) добавить('linear-own-rests', { count: своих, want: rules.oneByOne.rest });
            };

            if (тяжёлый) {
                const [a, b] = строки;
                const ga = группа(a.name);
                const gb = группа(b.name);

                if (!ga || !gb) {
                    пропустить('skip-group-unknown', { names: [!ga && a.name, !gb && b.name].filter(Boolean).join('», «') });
                } else if (ga.g === gb.g) {
                    if (!подряд) добавить('needs-linear', { a: a.name, b: b.name, g: ga.g, want: rules.oneByOne.rest });
                    else поОдному();
                } else if (ga.own !== gb.own) {
                    пропустить('skip-group-mixed', { a: a.name, ga: ga.g, b: b.name, gb: gb.g });
                } else if (подряд) {
                    добавить('needs-circuit', {
                        a: a.name, b: b.name, ga: ga.g, gb: gb.g,
                        first: rules.circuit.firstRest, round: rules.circuit.roundRest
                    });
                } else {
                    if (пауза(a.rest) !== rules.circuit.firstRest) {
                        добавить('circuit-first-rest', { name: a.name, have: пауза(a.rest), want: rules.circuit.firstRest });
                    }

                    if (b.rest != null) добавить('circuit-second-rest', { name: b.name });

                    if (междуКругами() !== rules.circuit.roundRest) {
                        добавить('circuit-round-rest', { have: междуКругами(), want: rules.circuit.roundRest });
                    }
                }
            } else if (лёгкий) {
                if (!подряд) добавить('light-needs-linear', { names: строки.map((у) => у.name).join(' + '), want: rules.oneByOne.rest });
                else поОдному();
            } else if (!суббота && строки.length >= 2) {
                пропустить('skip-shape', { shape: строки.map((у) => у.sets).join(' + ') });
            }

            /*
             * Ступень и повторения. Ступень стоит на каждом резиночном
             * упражнении недели и ровно та, что по календарю: новая резинка
             * вводится сразу на всех (22.12.2026). Где её не бывает — тяга
             * сверху, ноги, — её и нет. О том, чего правила не знают, они молчат.
             */
            const ступень = ступеньНедели(rules, week);
            const буква = rules.weeks.A.includes(week) ? 'A' : rules.weeks.B.includes(week) ? 'B' : null;

            for (const у of строки) {
                const k = ключ(у.name);

                if (!резиночные.has(k)) {
                    if (у.step) {
                        if (безСтупени.has(k) || rules.groups[k]) добавить('step-forbidden', { name: у.name, have: у.step });
                        else пропустить('skip-step', { name: у.name });
                    }

                    continue;
                }

                if (week < rules.bands.fromWeek) continue;

                if (у.step !== ступень.label) {
                    добавить('step-wrong', { name: у.name, have: у.step || null, want: ступень.label });
                    continue;
                }

                if (week < rules.bands.repsFromWeek) continue;

                /*
                 * Допустимое число — от того же упражнения в такой же день (по
                 * подходам) и в такую же неделю («А» или «Б»). Лёгкое число в
                 * тяжёлом дне и «Неделя Б» на месте «Недели А» — нарушения.
                 */
                const допустимо = [...new Set((rules.reps[k] || [])
                    .filter((в) => в.sets === у.sets && (!в.letter || в.letter === буква))
                    .map((в) => в.byStep[у.step]))];

                if (допустимо.length && !допустимо.includes(у.reps)) {
                    добавить('reps', { name: у.name, sets: у.sets, reps: у.reps, step: у.step, allowed: допустимо });
                }
            }

            /* Группы, которые в один день не ставятся: бицепс и трицепс. */
            for (const [x, y] of rules.apart) {
                const первое = строки.find((у) => группа(у.name)?.g === x);
                const второе = строки.find((у) => группа(у.name)?.g === y);

                if (первое && второе) добавить('apart', { a: первое.name, ga: x, b: второе.name, gb: y });
            }

            /* Суббота: круг, 5 секунд на переход, 3 минуты между кругами. */
            if (суббота) {
                if (подряд) добавить('saturday-order');

                for (const у of строки.slice(0, -1)) {
                    if (пауза(у.rest) !== rules.saturday.rowRest) {
                        добавить('saturday-row-rest', { name: у.name, have: пауза(у.rest), want: rules.saturday.rowRest });
                    }
                }

                if (междуКругами() !== rules.saturday.roundRest) {
                    добавить('saturday-round-rest', { have: междуКругами(), want: rules.saturday.roundRest });
                }
            }
        }

        return { findings: находки, skipped: пропущено };
    },

    /**
     * Одинаковые замечания разных недель — в одну строку.
     *
     * Ключ — код, день недели и всё, кроме недели и ступени-как-есть: тот же
     * промах во вторник недель 3, 5 и 7 читается одной строкой «недели 3, 5, 7».
     */
    collapse(находки) {
        const группы = new Map();

        for (const { week, ...остальное } of находки) {
            const k = JSON.stringify(остальное);

            if (!группы.has(k)) группы.set(k, { ...остальное, weeks: [] });
            if (!группы.get(k).weeks.includes(week)) группы.get(k).weeks.push(week);
        }

        return [...группы.values()]
            .map((с) => ({ ...с, weeks: с.weeks.sort((a, b) => a - b) }))
            .sort((a, b) => a.weeks[0] - b.weeks[0] || a.weekday - b.weekday);
    },

    /** Фраза замечания для человека, на его языке. */
    describe(строка) {
        const с = строка;
        const метка = `${недели(с.weeks)} · ${день(с.weekday)}`;

        return `${метка}: ${текстЗамечания(с)}`;
    }
};

/** Лёгкий день: три упражнения по четыре подхода. */
function лёгкийДень(строки, правила) {
    return строки.length === правила.lightItems && строки.every((у) => у.sets === правила.lightSets);
}

/** День недели по Date.getDay — в короткой подписи на языке интерфейса. */
function день(weekday) {
    return dates.WEEKDAYS_SHORT[weekday === 0 ? 6 : weekday - 1];
}

/**
 * «Неделя 3» или «Недели 3, 5, 7»; подряд идущие — диапазоном: «Недели 3–5».
 * Две подряд оставляются списком: «3, 4» короче и честнее «3–4».
 */
function недели(список) {
    if (список.length === 1) return t('Неделя {n}', { n: список[0] });

    const части = [];
    let i = 0;

    while (i < список.length) {
        let j = i;
        while (j + 1 < список.length && список[j + 1] === список[j] + 1) j++;

        if (j - i >= 2) части.push(`${список[i]}–${список[j]}`);
        else for (let k = i; k <= j; k++) части.push(String(список[k]));

        i = j + 1;
    }

    return t('Недели {n}', { n: части.join(', ') });
}

/** Пауза словами: «5 мин», «1 мин 30 с», «10 с»; нет паузы — «нет». */
function паузой(сек) {
    if (!сек) return t('нет');
    if (сек < 60) return t('{n} с', { n: сек });

    const м = Math.floor(сек / 60);
    const с = сек % 60;

    return с ? t('{n} мин {s} с', { n: м, s: с }) : t('{n} мин', { n: м });
}

function текстЗамечания(с) {
    switch (с.code) {
        case 'needs-linear':
            return t('«{a}» и «{b}» — одна группа мышц ({g}): по правилам «по одному» и {rest} между подходами, а в плане круг', {
                a: с.a, b: с.b, g: с.g, rest: паузой(с.want)
            });

        case 'needs-circuit':
            return t('«{a}» и «{b}» — разные группы мышц ({ga} и {gb}): по правилам круг, {first} у первого и {round} между кругами, а в плане «по одному»', {
                a: с.a, b: с.b, ga: с.ga, gb: с.gb, first: паузой(с.first), round: паузой(с.round)
            });

        case 'light-needs-linear':
            return t('Лёгкий день ({names}): по правилам «по одному» и {rest} между подходами, а в плане круг', {
                names: с.names, rest: паузой(с.want)
            });

        case 'circuit-first-rest':
            return t('Круг: у «{name}» пауза {have}, по правилам {want}', {
                name: с.name, have: паузой(с.have), want: паузой(с.want)
            });

        case 'circuit-second-rest':
            return t('Круг: у «{name}» своя пауза не нужна — он идёт в паузу первого упражнения', { name: с.name });

        case 'circuit-round-rest':
            return t('Круг: между кругами {have}, по правилам {want}', { have: паузой(с.have), want: паузой(с.want) });

        case 'linear-rest':
            return t('По одному: между подходами {have}, по правилам {want}', { have: паузой(с.have), want: паузой(с.want) });

        case 'linear-own-rests':
            return t('По одному: у упражнений в строке стоят свои паузы — они встанут между всеми подходами вместо {want}', {
                want: паузой(с.want)
            });

        case 'step-wrong':
            return t('«{name}»: ступень — {have}, а по календарю плана «{want}»', {
                name: с.name, have: с.have ? `«${с.have}»` : t('нет'), want: с.want
            });

        case 'step-forbidden':
            return t('«{name}»: ступени у него не бывает, а в плане «{have}»', { name: с.name, have: с.have });

        case 'skip-shape':
            return t('Порядок и паузы не проверялись: подходы {shape} — это не тяжёлый день (6 + 6) и не лёгкий (4 + 4 + 4)', { shape: с.shape });

        case 'skip-group-unknown':
            return t('Порядок и паузы не проверялись: у «{names}» нет группы мышц ни в правилах, ни в справочнике', { names: с.names });

        case 'skip-group-mixed':
            return t('Порядок и паузы не проверялись: группа «{a}» ({ga}) взята из правил, а «{b}» ({gb}) — из справочника, и одна ли это мышца, приложение не знает', {
                a: с.a, ga: с.ga, b: с.b, gb: с.gb
            });

        case 'skip-step':
            return t('Ступень у «{name}» не проверялась: такого упражнения нет в правилах', { name: с.name });

        case 'reps':
            return t('«{name}» {sets} × {reps} на «{step}»: по правилам {allowed} — повторения пересчитываются от числа на связке', {
                name: с.name, sets: с.sets, reps: с.reps, step: с.step, allowed: с.allowed.join(` ${t('или')} `)
            });

        case 'apart':
            return t('«{a}» ({ga}) и «{b}» ({gb}) в один день: эти группы вместе не ставятся', {
                a: с.a, ga: с.ga, b: с.b, gb: с.gb
            });

        case 'saturday-order':
            return t('Суббота идёт кругом, а в плане «по одному»');

        case 'saturday-row-rest':
            return t('Суббота: у «{name}» пауза {have}, по правилам {want} на переход', {
                name: с.name, have: паузой(с.have), want: паузой(с.want)
            });

        case 'saturday-round-rest':
            return t('Суббота: между кругами {have}, по правилам {want}', { have: паузой(с.have), want: паузой(с.want) });

        default:
            return с.code;
    }
}
