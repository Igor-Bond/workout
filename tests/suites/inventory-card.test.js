/**
 * Резинки на карточке дня и в истории (§69 ТЗ, Р-268).
 *
 * Карточка «Сегодня по плану» узнаёт, хватает ли резинок на ступень, до того как
 * человек нажал «начать»: иначе «две красные» при одной он обнаружит с резинкой
 * в руках. История называет резинку рядом с результатом, а «на такой же резинке»
 * отвечает на вопрос, который без неё не решить: 42 на жёлтой — не то же, что 42
 * на красной.
 *
 * Стрелка «выше» и «ниже» говорит о ступени, а не о повторениях, и не выдумывается:
 * там, где порядок неизвестен, ступень названа «была: …» и без стрелки.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { home } from '../../js/modules/home.js';
import { session } from '../../js/modules/session.js';
import { exercise as exerciseCard } from '../../js/modules/exercise.js';
import { INVENTORY_KEY } from '../../js/modules/inventory.js';
import { plan as planCore } from '../../js/core/plan.js';
import { inventory } from '../../js/core/inventory.js';
import { seed, text, screen, workout } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';

const NOW = new Date(2026, 11, 15, 12).getTime();
const DAY = 86400000;
const ДНИ_НЕДЕЛИ = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const has = (node, part) => text(node).includes(part);

function датой(ts) {
    const d = new Date(ts);
    const два = (n) => String(n).padStart(2, '0');

    return `${два(d.getDate())}.${два(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Две жёлтые, красных сколько сказано, по одной зелёной и синей; набор «связка». */
async function сИнвентарём({ красных = 1, кг = false, латиницей = false } = {}) {
    let inv = inventory.normalize(null);
    const вес = { yellow: 2.5, red: 4.5, green: 5.5, blue: 7.5 };
    const всего = { yellow: 2, red: красных, green: 1, blue: 1 };
    const имена = { yellow: 'Yellow', red: 'Red', green: 'Green', blue: 'Blue' };

    for (const color of Object.keys(всего)) {
        inv = inventory.add(inv, {
            kind: 'tube', color, total: всего[color],
            ...(латиницей ? { name: имена[color] } : {}),
            ...(кг ? { kg: вес[color] } : {})
        }, NOW).inventory;
    }

    const id = (c) => inv.items.find((i) => i.color === c).id;

    inv = inventory.addBundle(inv, {
        name: латиницей ? 'Bundle' : 'связка',
        parts: ['yellow', 'red', 'green', 'blue'].map((c) => ({ item: id(c), count: 1 }))
    }, NOW).inventory;

    await dbService.setSetting(INVENTORY_KEY, inv);

    return inv;
}

/** План, в котором сегодня третья неделя: этап 1 — ступень «было», этап 2 — «стало». */
async function планСоСтупенью(было, стало) {
    const ex = await seed({ name: 'Bench', kind: 'weight' });
    const now = Date.now();

    for (const d of [21, 14, 7]) await workout(ex, [[10, 60]], { at: now - d * DAY });
    await dbService.createExercise({ name: 'Fly', kind: 'weight' });

    const сегодня = new Date();
    const понедельник = new Date(сегодня.getFullYear(), сегодня.getMonth(),
        сегодня.getDate() - ((сегодня.getDay() + 6) % 7) - 14);
    const день = ДНИ_НЕДЕЛИ[сегодня.getDay()];

    const строка = (ступень) => `${день} Bench 6 × 10 (${ступень}) + Fly 3 × 12`;

    const текст = [
        `С ${датой(понедельник.getTime())}, 8 недель`,
        'Этап 1 (недели 1–2): раньше',
        строка(было),
        'Этап 2 (недели 3–8): теперь',
        строка(стало)
    ].join('\n');

    await dbService.setSetting('plan', { ...planCore.parse(текст), text: текст });

    return ex;
}

async function карточка() {
    const вид = await screen(home);
    const узел = вид.querySelector('[data-action="today-start"]');

    assert(узел, 'карточка «сегодня по плану» на месте');

    return узел;
}

async function прибрать() {
    await dbService.setSetting('plan', null);
    await dbService.setSetting(INVENTORY_KEY, null);
}

describe('Карточка дня: хватает ли резинок', () => {

    it('не хватает — сказано до начала: сколько нужно и сколько есть', async () => {
        await планСоСтупенью('связка', 'связка + 2 красные');
        await сИнвентарём({ красных: 1 });

        const узел = await карточка();

        assert(has(узел, 'Резинок не хватает'), text(узел));
        assert(has(узел, 'Bench'), 'названо упражнение');
        assert(has(узел, 'красная: нужно 3, в наличии 1'), text(узел));
        assert(узел.querySelector('.rep-meta.is-bad'), 'и отмечена предупреждением');

        await прибрать();
    });

    it('хватает — строки нет вовсе', async () => {
        await планСоСтупенью('связка', 'связка + жёлтая');
        await сИнвентарём({ красных: 1 });

        const узел = await карточка();

        assert(!has(узел, 'не хватает'), text(узел));
        assert(!узел.querySelector('.rep-meta.is-bad'), 'без шума там, где всё в порядке');

        await прибрать();
    });

    it('слова нет в инвентаре — это отдельная поправка, не «не хватает»', async () => {
        await планСоСтупенью('связка', 'связка + оранжевая');
        await сИнвентарём();

        const узел = await карточка();

        assert(has(узел, 'оранжевая'), text(узел));
        assert(has(узел, 'нет в инвентаре'), text(узел));
        assert(!has(узел, 'нужно'), 'нехватки нет: нечего считать');

        await прибрать();
    });

    it('без инвентаря карточка прежняя: проверять не с чем', async () => {
        await планСоСтупенью('связка', 'связка + 2 красные');

        const узел = await карточка();

        assert(!has(узел, 'не хватает'), text(узел));
        assert(has(узел, 'связка + 2 красные'), 'ступень названа, как была');

        await прибрать();
    });
});

describe('Карточка дня: ступень выше или ниже', () => {

    it('выше прошлой — «выше» со стрелкой и «была»', async () => {
        await планСоСтупенью('связка', 'связка + жёлтая');
        await сИнвентарём();

        const узел = await карточка();

        assert(has(узел, 'Новая ступень'), text(узел));
        assert(has(узел, '↑ выше'), text(узел));
        assert(has(узел, 'была: связка'), text(узел));

        await прибрать();
    });

    it('ниже прошлой — это откат, и сказано «ниже», а не прибавкой', async () => {
        await планСоСтупенью('связка + жёлтая', 'связка');
        await сИнвентарём();

        const узел = await карточка();

        assert(has(узел, '↓ ниже'), text(узел));
        assert(!has(узел, '↑'), 'откат стрелкой вверх не называется');

        await прибрать();
    });

    it('красная вместо жёлтой без килограммов — стрелки нет, «была» есть', async () => {
        await планСоСтупенью('связка + жёлтая', 'связка + красная вместо жёлтой');
        await сИнвентарём();

        const узел = await карточка();

        assert(has(узел, 'была: связка + жёлтая'), text(узел));
        assert(!has(узел, '↑') && !has(узел, '↓'), 'порядок неизвестен — стрелку не выдумываем');

        await прибрать();
    });

    it('с килограммами красная вместо жёлтой — выше', async () => {
        await планСоСтупенью('связка + жёлтая', 'связка + красная вместо жёлтой');
        await сИнвентарём({ кг: true });

        const узел = await карточка();

        assert(has(узел, '↑ выше'), text(узел));

        await прибрать();
    });

    it('без инвентаря стрелки нет: ступень прежняя, «была: …»', async () => {
        await планСоСтупенью('связка', 'связка + жёлтая');

        const узел = await карточка();

        assert(has(узел, 'была: связка'), text(узел));
        assert(!has(узел, '↑'), 'читать ступень нечем — не угадываем');

        await прибрать();
    });
});

// ================== ПРОШЛЫЙ РАЗ «ПРИ ТОЙ ЖЕ СТУПЕНИ» ==================

/**
 * Упражнение с историей и сегодняшней тренировкой.
 *
 * `прошлые` — от новых к старым: { дней назад, резинка словами ступени или null, повторения }.
 * Резинка null — подход записан до инвентаря, без резинки.
 */
async function сИсторией({ сегодня, прошлые = [], инвентарь = true, кг = false, латиницей = false }) {
    const ex = await seed({ name: 'Band curl', kind: 'reps', group: 'Arms' });
    const inv = инвентарь ? await сИнвентарём({ кг, латиницей }) : null;

    for (const { дней, резинка, повторения } of прошлые) {
        const w = await dbService.createWorkout({
            type: 'Силовая',
            plan: [{ exerciseId: ex.id, plannedSets: 3, targetReps: 30, skipped: false }]
        });

        await dbService.addSet({
            workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: повторения,
            performedAt: Date.now() - дней * DAY,
            ...(резинка && inv ? { gear: inventory.toGear(inv, inventory.resolve(inv, резинка).parts) } : {})
        });

        await dbService.finishWorkout(w.id);
    }

    const w = await dbService.createWorkout({
        type: 'Силовая',
        plan: [{ exerciseId: ex.id, plannedSets: 3, targetReps: 30, skipped: false, ...(сегодня ? { step: сегодня } : {}) }]
    });

    return { ex, inv, w };
}

const краткоНаЭкране = async () => text((await screen(session)).querySelector('.rec-brief'));

async function закрыть(w) {
    await dbService.finishWorkout(w.id);
    await прибрать();
}

describe('Выполнение: прошлый раз при той же ступени', () => {

    it('ступень выше прошлой: сказано «выше» и что на такой ещё не делали', async () => {
        const { w } = await сИсторией({ сегодня: 'связка + жёлтая', прошлые: [{ дней: 2, резинка: 'связка', повторения: 42 }] });

        const кратко = await краткоНаЭкране();

        assert(кратко.includes('Последний раз 42'), кратко);
        assert(кратко.includes('↑ резинка выше прошлого раза'), кратко);
        assert(кратко.includes('на такой же ещё не делали'), кратко);

        await закрыть(w);
    });

    it('на такой ступени уже делали — называется тот результат, а не прошлый', async () => {
        const { w } = await сИсторией({
            сегодня: 'связка',
            прошлые: [
                { дней: 2, резинка: 'связка + жёлтая', повторения: 30 },
                { дней: 9, резинка: 'связка', повторения: 38 }
            ]
        });

        const кратко = await краткоНаЭкране();

        assert(кратко.includes('↓ резинка ниже прошлого раза'), кратко);
        assert(кратко.includes('на такой же: 38'), кратко);

        await закрыть(w);
    });

    it('прошлый раз на той же ступени — ни слова лишнего', async () => {
        const { w } = await сИсторией({ сегодня: 'связка', прошлые: [{ дней: 2, резинка: 'связка', повторения: 42 }] });

        const кратко = await краткоНаЭкране();

        assert(кратко.includes('Последний раз 42'), кратко);
        assert(!кратко.includes('резинка') && !кратко.includes('на такой'), кратко);

        await закрыть(w);
    });

    it('прошлый раз записан до инвентаря — не судим: «выше» было бы выдумкой', async () => {
        const { w } = await сИсторией({ сегодня: 'связка + жёлтая', прошлые: [{ дней: 2, резинка: null, повторения: 42 }] });

        const кратко = await краткоНаЭкране();

        assert(!кратко.includes('↑') && !кратко.includes('на такой'), кратко);

        await закрыть(w);
    });

    it('красная вместо жёлтой без килограммов — «резинка другая», без стрелки', async () => {
        const { w } = await сИсторией({
            сегодня: 'связка + красная вместо жёлтой',
            прошлые: [{ дней: 2, резинка: 'связка + жёлтая', повторения: 42 }]
        });

        const кратко = await краткоНаЭкране();

        assert(кратко.includes('резинка другая, чем в прошлый раз'), кратко);
        assert(!кратко.includes('↑') && !кратко.includes('↓'), кратко);

        await закрыть(w);
    });

    it('без инвентаря экран прежний', async () => {
        const { w } = await сИсторией({ сегодня: 'связка + жёлтая', инвентарь: false, прошлые: [{ дней: 2, резинка: 'связка', повторения: 42 }] });

        const кратко = await краткоНаЭкране();

        assert(кратко.includes('Последний раз 42'), кратко);
        assert(!кратко.includes('резинка') && !кратко.includes('на такой'), кратко);

        await закрыть(w);
    });

    it('в разборе — строка «при такой же резинке» с результатом', async () => {
        const { w } = await сИсторией({
            сегодня: 'связка',
            прошлые: [
                { дней: 2, резинка: 'связка + жёлтая', повторения: 30 },
                { дней: 9, резинка: 'связка', повторения: 38 }
            ]
        });

        const вид = await screen(session);
        const разбор = text(вид.querySelector('#rec-details'));

        assert(разбор.includes('При такой же резинке'), разбор);
        assert(разбор.includes('38'), разбор);

        await закрыть(w);
    });
});

describe('Выполнение: подход на другой ступени не «хуже» и не «лучше»', () => {

    /** Подход, уже записанный сегодня, и экран с чертой «к прошлому разу». */
    async function сПодходом({ сегодня, прошлая, повторения }) {
        const { w, ex, inv } = await сИсторией({ сегодня, прошлые: [{ дней: 2, резинка: прошлая, повторения: 40 }] });

        await dbService.addSet({
            workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: повторения,
            gear: inventory.toGear(inv, inventory.resolve(inv, сегодня).parts)
        });

        return { w, вид: await screen(session) };
    }

    it('на ступень выше и повторений меньше — не красное «хуже», а пояснение про резинку', async () => {
        const { w, вид } = await сПодходом({ сегодня: 'связка + жёлтая', прошлая: 'связка', повторения: 34 });
        const строка = вид.querySelector('.sess-delta');

        assert(строка, 'строка есть');
        assert(!строка.classList.contains('is-down'), 'на ступени выше спад — не провал');
        assert(has(строка, '↑ резинка выше прошлого раза'), text(строка));

        await закрыть(w);
    });

    it('на ступень выше и повторений больше — это настоящая прибавка, остаётся зелёной', async () => {
        const { w, вид } = await сПодходом({ сегодня: 'связка + жёлтая', прошлая: 'связка', повторения: 44 });
        const строка = вид.querySelector('.sess-delta');

        assert(строка.classList.contains('is-up'), text(строка));
        assert(has(строка, '↑ резинка выше прошлого раза'), text(строка));

        await закрыть(w);
    });

    it('на ступень выше и те же повторения — «как в прошлый раз», и это тоже прибавка', async () => {
        const { w, вид } = await сПодходом({ сегодня: 'связка + жёлтая', прошлая: 'связка', повторения: 40 });
        const строка = вид.querySelector('.sess-delta');

        assert(строка.classList.contains('is-same'), text(строка));
        assert(has(строка, 'как в прошлый раз'), text(строка));
        assert(has(строка, '↑ резинка выше прошлого раза'), 'те же повторения на резинке выше — не топтание на месте');

        await закрыть(w);
    });

    it('на ступень ниже и повторений больше — не «лучше»: резинка легче', async () => {
        const { w, вид } = await сПодходом({ сегодня: 'связка', прошлая: 'связка + жёлтая', повторения: 46 });
        const строка = вид.querySelector('.sess-delta');

        assert(!строка.classList.contains('is-up'), 'лёгкая ступень — не заслуга');
        assert(has(строка, '↓ резинка ниже прошлого раза'), text(строка));

        await закрыть(w);
    });

    it('та же резинка — строка прежняя, без пояснений', async () => {
        const { w, вид } = await сПодходом({ сегодня: 'связка', прошлая: 'связка', повторения: 34 });
        const строка = вид.querySelector('.sess-delta');

        assert(строка.classList.contains('is-down'), 'на той же резинке спад остаётся спадом');
        assert(!has(строка, 'резинка'), text(строка));

        await закрыть(w);
    });
});

describe('Карточка упражнения: резинка в истории', () => {

    const строки = (вид) => [...вид.querySelectorAll('.ex-hist-row')];

    it('у тренировки с резинкой в строке истории она названа', async () => {
        const { ex, w } = await сИсторией({
            сегодня: null,
            прошлые: [
                { дней: 2, резинка: 'связка + жёлтая', повторения: 30 },
                { дней: 9, резинка: 'связка', повторения: 38 }
            ]
        });

        await dbService.finishWorkout(w.id);

        const вид = await screen(exerciseCard, [ex.id]);
        const ряды = строки(вид).map((r) => text(r));

        equal(ряды.length, 2);
        assert(ряды[0].includes('Резинка: связка + жёлтая'), ряды[0]);
        assert(ряды[1].includes('Резинка: связка'), ряды[1]);
        assert(!ряды[1].includes('жёлтая'), 'вторая строка о своей резинке, а не о соседней');

        await прибрать();
    });

    it('запись до инвентаря резинки не имеет — строки нет, а не прочерк', async () => {
        const { ex, w } = await сИсторией({ сегодня: null, прошлые: [{ дней: 2, резинка: null, повторения: 30 }] });

        await dbService.finishWorkout(w.id);

        const вид = await screen(exerciseCard, [ex.id]);

        assert(!has(вид, 'Резинка'), text(вид));
        equal(вид.querySelectorAll('.ex-hist-gear').length, 0);

        await прибрать();
    });

    it('инвентарь стёрли — подход называется по своему снимку, а не пропадает', async () => {
        const { ex, w } = await сИсторией({ сегодня: null, прошлые: [{ дней: 2, резинка: 'связка', повторения: 30 }] });

        await dbService.finishWorkout(w.id);

        // Набор в инвентаре уже не назвать, но снимок в подходе хранит цвет и вид
        await dbService.setSetting(INVENTORY_KEY, null);

        const вид = await screen(exerciseCard, [ex.id]);

        assert(has(вид, 'Резинка: жёлтая + красная + зелёная + синяя'), text(вид));

        await прибрать();
    });
});

describe('Резинки на карточке, в подходе и в истории: языки', () => {

    const чужое = (список) => список.length ? список.slice(0, 5).join(' · ') : '';

    for (const lang of TARGETS) {
        it(`карточка дня на «${lang}»: «не хватает» и «выше» переведены`, async () => {
            await планСоСтупенью('Bundle', 'Bundle + 2 Red');
            await сИнвентарём({ красных: 1, латиницей: true });

            const остатки = await inLang(lang, async () => leftovers(await screen(home)));

            assert(остатки.length === 0, `не переведено: ${чужое(остатки)}`);

            await прибрать();
        });
    }

    it('на английском карточка говорит словами: сколько нужно и сколько есть', async () => {
        await планСоСтупенью('Bundle', 'Bundle + 2 Red');
        await сИнвентарём({ красных: 1, латиницей: true });

        await inLang('en', async () => {
            const узел = await карточка();

            assert(has(узел, 'Not enough bands: Bench — Red: need 3, have 1'), text(узел));
        });

        await прибрать();
    });

    it('на немецком — тоже словами, и стрелка рядом с «war»', async () => {
        await планСоСтупенью('Bundle', 'Bundle + Yellow');
        await сИнвентарём({ латиницей: true });

        await inLang('de', async () => {
            const узел = await карточка();

            assert(has(узел, '↑ höher (war: Bundle)'), text(узел));
        });

        await прибрать();
    });

    for (const lang of TARGETS) {
        it(`подход и история на «${lang}»: прошлый раз при той же ступени, итоги и карточка упражнения`, async () => {
            const { ex, inv, w } = await сИсторией({
                латиницей: true,
                сегодня: 'Bundle + Yellow',
                прошлые: [
                    { дней: 2, резинка: 'Bundle', повторения: 30 },
                    { дней: 9, резинка: 'Bundle + Yellow', повторения: 38 }
                ]
            });

            await dbService.addSet({
                workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 20,
                gear: inventory.toGear(inv, inventory.resolve(inv, 'Bundle + Yellow').parts)
            });

            const остатки = await inLang(lang, async () => [
                ...leftovers(await screen(session)).map((x) => `подход: ${x}`),
                ...leftovers(await screen(exerciseCard, [ex.id])).map((x) => `история: ${x}`)
            ]);

            assert(остатки.length === 0, `не переведено: ${чужое(остатки)}`);

            await закрыть(w);
        });
    }

    it('на английском: «выше», «на такой же» и пояснение к спаду числа', async () => {
        const { ex, inv, w } = await сИсторией({
            латиницей: true,
            сегодня: 'Bundle + Yellow',
            прошлые: [
                { дней: 2, резинка: 'Bundle', повторения: 30 },
                { дней: 9, резинка: 'Bundle + Yellow', повторения: 38 }
            ]
        });

        await dbService.addSet({
            workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 20,
            gear: inventory.toGear(inv, inventory.resolve(inv, 'Bundle + Yellow').parts)
        });

        await inLang('en', async () => {
            const вид = await screen(session);

            assert(has(вид.querySelector('.rec-brief'), '↑ band is higher than last time'), text(вид.querySelector('.rec-brief')));
            assert(has(вид.querySelector('.rec-brief'), 'on the same band: 38'), text(вид.querySelector('.rec-brief')));
            assert(has(вид.querySelector('#rec-details'), 'On the same band'), text(вид.querySelector('#rec-details')));
            assert(has(вид.querySelector('.sess-delta'), '↑ band is higher than last time'), text(вид.querySelector('.sess-delta')));
        });

        await закрыть(w);
    });
});
