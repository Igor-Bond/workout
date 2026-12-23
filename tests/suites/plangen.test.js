/**
 * Сборка плана по правилам владельца (Р-276).
 *
 * Главное, что проверяется: план, который сборщик выдал, не может нарушать
 * правила, — потому что паузы, порядок, ступени и повторения в нём не пишутся
 * руками, а выводятся, и потому что готовый текст ещё раз проходит фильтр. И
 * обратное: то, что правила не пропускают, сборщик не выдаёт, а называет.
 */

import { describe, it, equal, assert } from '../runner.js';
import { screen, text, hasAction, press, change, seed, осесть } from '../helpers/dom.js';
import { dialog } from '../../js/core/dialog.js';
import { dbService } from '../../js/services/db.js';
import { planner, putDraft, PLAN_KEY } from '../../js/modules/planner.js';
import { plangenScreen } from '../../js/modules/plangen.js';
import { plan } from '../../js/core/plan.js';
import { plangen } from '../../js/core/plangen.js';
import { planrules } from '../../js/core/planrules.js';
import { OWNER_INPUTS, rulesFor } from '../../js/core/planrules-data.js';
import { rulesBlock } from '../../js/core/plangen-text.js';
import { V16, V17_FULL } from '../helpers/plan-fixtures.js';

/** Понедельник, 7 декабря 2026. */
const ПН = new Date(2026, 11, 7).getTime();

const вход = (правка = {}) => ({ ...plangen.defaults(), start: ПН, ...правка });

describe('Сборка плана: план владельца', () => {

    /*
     * Образец — настоящий план от 22.12.2026, а не сочинённый: сборщик с
     * входными данными по умолчанию обязан выдать его дословно. Любая правка
     * правил или шаблона, которая меняет вывод, видна здесь сразу.
     */
    it('при входных данных по умолчанию выдаёт план v17 дословно', () => {
        const итог = plangen.generate(вход());

        equal(итог.ok, true);
        equal(итог.errors, []);
        equal(итог.findings, []);
        equal(итог.text, V17_FULL);
    });

    it('выданный план приложение читает без непонятых строк, а правила находят в нём ноль замечаний', () => {
        const разобран = plan.parse(plangen.generate(вход()).text);

        equal(разобран.problems, []);
        equal(разобран.weeks, 8);
        equal(planrules.check(разобран), []);
    });

    it('этапы читаются так, как записаны: срок берётся из заголовка', () => {
        const р = plan.parse(plangen.generate(вход()).text);
        const этап = (неделя) => {
            const s = plan.stageAt(р, р.from + (неделя - 1) * 7 * 86400000 + 3600000);

            return [s.from, s.to];
        };

        equal(этап(1), [1, 1]);
        equal(этап(2), [2, 3]);
        equal(этап(3), [2, 3]);
        equal(этап(5), [4, 5]);
        equal(этап(7), [6, 7]);
        equal(этап(8), [8, 8]);
    });
});

describe('Сборка плана: любой допустимый ввод даёт чистый план', () => {

    const ПОНЕДЕЛЬНИКИ = [
        new Date(2026, 11, 7).getTime(),
        new Date(2027, 1, 1).getTime(),
        new Date(2027, 2, 1).getTime()
    ];

    /*
     * Перебор, а не пара примеров: ошибка сборки обычно прячется в соседней
     * комбинации — в другом числе недель, в сдвинутой ступени, без недели
     * после болезни, — и пара примеров её не заденет. Всё, что ввод допускает,
     * обязано выдавать чистый план.
     */
    it('число недель, вход после болезни, недели ступеней и даты — ни одного замечания', () => {
        let собрано = 0;

        for (const start of ПОНЕДЕЛЬНИКИ) {
            for (const returnWeek of [true, false]) {
                for (let weeks = 4; weeks <= 12; weeks++) {
                    for (const [yellowFrom, redFrom] of [[3, 6], [3, 5], [4, 7], [5, 8], [3, 99]]) {
                        const итог = plangen.generate({ ...plangen.defaults(), start, returnWeek, weeks, yellowFrom, redFrom });

                        if (plangen.validate({ ...plangen.defaults(), start, returnWeek, weeks, yellowFrom, redFrom }).length) {
                            equal(итог.ok, false);
                            continue;
                        }

                        const метка = `${new Date(start).toISOString().slice(0, 10)} недель ${weeks}, после болезни ${returnWeek}, ступени ${yellowFrom}/${redFrom}`;

                        assert(итог.ok, `${метка}: ${JSON.stringify(итог.errors)} ${JSON.stringify(итог.findings.slice(0, 2))}`);

                        /*
                         * Независимо от проверки по правилам, прямо по тексту: то, что
                         * проверку и сборку пишет один и тот же код, не должно делать
                         * их согласными в ошибке. Ступень в плане есть, только если
                         * она по календарю успевает начаться, и суббота идёт кругом.
                         */
                        const дни = итог.text.split('\nПравила')[0];

                        assert(дни.includes('(связка + жёлтая)') === (yellowFrom <= weeks), `${метка}: жёлтая в тексте не по календарю`);
                        assert(дни.includes('связка + красная') === (redFrom <= weeks), `${метка}: красная в тексте не по календарю`);
                        assert(дни.split('\n').filter((с) => с.startsWith('Сб ')).every((с) => с.includes('пауза 3 мин') && !с.includes('по одному')),
                            `${метка}: суббота не кругом`);
                        assert(дни.split('\n').filter((с) => с.startsWith('Вс ')).every((с) => с === 'Вс отдых'), `${метка}: воскресенье не отдых`);
                        собрано++;
                    }
                }
            }
        }

        assert(собрано > 100, `допустимых вариантов всего ${собрано}: перебор ничего не доказывает`);
    });

    it('числа на связке можно менять — повторения на ступенях пересчитываются вместе с ними', () => {
        const итог = plangen.generate(вход({
            bases: { ...plangen.defaults().bases, curl: { a: 60, b: 40 }, row: { heavy: 36, light: 24 } }
        }));

        equal(итог.ok, true);

        // 60 × 0,85 = 51, 40 × 0,85 = 34, 36 × 0,85 = 30,6 → 31, 24 × 0,85 = 20,4 → 20
        assert(итог.text.includes('Сгибание рук с резинкой 6 × 51 (связка + жёлтая)'), 'сгибание на жёлтой не пересчитано');
        assert(итог.text.includes('Сгибание рук с резинкой 6 × 34 (связка + жёлтая)'));
        assert(итог.text.includes('Тяга резинки к поясу 6 × 31 (связка + жёлтая)'));
        assert(итог.text.includes('Тяга резинки к поясу 4 × 20 (связка + жёлтая)'));
    });

    it('без недели после болезни план идёт парами с первой недели, и понедельник — круг на всех', () => {
        const итог = plangen.generate(вход({ returnWeek: false, weeks: 8 }));

        equal(итог.ok, true);
        assert(итог.text.includes('Этап 1 (недели 1–2)'), 'первый этап — пара недель');
        assert(!итог.text.includes('возвращение после болезни'), 'неделя после болезни осталась');
        assert(!итог.text.includes('кроме первой'), 'правило про понедельник говорит о неделе, которой нет');
        assert(!итог.text.includes('в том числе в неделе 1'));
    });
});

describe('Сборка плана: правила в тексте идут за вводом', () => {

    const правила = (правка) => rulesBlock(вход(правка)).join('\n');

    it('недели смены ступени в строках правил — те, что введены', () => {
        const текст = правила({ yellowFrom: 4, redFrom: 8 });

        assert(текст.includes('жёлтая с недели 4, красная вместо жёлтой с недели 8'), 'в правилах прежние недели');
        assert(!текст.includes('с недели 3'), 'осталась неделя 3 из чужого плана');
        assert(!текст.includes('с недели 6'), 'осталась неделя 6 из чужого плана');
    });

    it('списки недель «А» и «Б» следуют за числом недель', () => {
        const текст = правила({ weeks: 10 });

        assert(текст.includes('недели 2, 4, 6, 8, 10 — «Неделя А»'), 'недели «А» не продолжены');
        assert(текст.includes('недели 3, 5, 7, 9 — «Неделя Б»'), 'недели «Б» не продолжены');
    });

    it('числа в правилах — выведенные из тех, что введены', () => {
        const текст = правила({ bases: { ...plangen.defaults().bases, curl: { a: 60, b: 40 } } });

        assert(текст.includes('сгибание 60 в понедельник «Недели А» и 40 в понедельник «Недели Б» (на жёлтой 51 и 34, на красной 45 и 30)'),
            'числа сгибания в правилах не пересчитаны');
    });

    it('в шаблоне нет слота без значения', () => {
        // Любой плейсхолдер, оставшийся в тексте, означает слот, который никто не заполнил
        assert(!/\{\w+\}/.test(правила({})), 'в тексте правил остались фигурные скобки');
    });
});

describe('Сборка плана: границы ввода', () => {

    const ошибки = (правка) => plangen.validate(вход(правка));

    it('допустимое с краю: четыре и двенадцать недель, число 1 и 200', () => {
        equal(ошибки({ weeks: 4 }), []);
        equal(ошибки({ weeks: 12 }), []);
        equal(ошибки({ bases: { ...plangen.defaults().bases, top: 200 } }), []);
        equal(ошибки({ bases: { ...plangen.defaults().bases, top: 1 } }), []);
    });

    it('недопустимое с краю: три и тринадцать недель, 0 и 201', () => {
        assert(ошибки({ weeks: 3 }).length > 0);
        assert(ошибки({ weeks: 13 }).length > 0);
        assert(ошибки({ bases: { ...plangen.defaults().bases, top: 201 } }).length > 0);
        assert(ошибки({ bases: { ...plangen.defaults().bases, top: 0 } }).length > 0);
    });

    it('красная — не раньше, чем жёлтая отработала две недели: четвёртая и пятая — мало, четвёртая и шестая — можно', () => {
        assert(ошибки({ yellowFrom: 4, redFrom: 5 }).some((е) => /красная/i.test(е)), 'красная через одну неделю после жёлтой');
        equal(ошибки({ yellowFrom: 4, redFrom: 6 }), []);
    });

    it('«Неделя А» — с большим числом повторений: сгибание и пресс', () => {
        const б = plangen.defaults().bases;

        assert(ошибки({ bases: { ...б, curl: { a: 30, b: 35 } } }).length > 0, 'сгибание А меньше Б');
        assert(ошибки({ bases: { ...б, abs: { a: 15, b: 20 } } }).length > 0, 'пресс А меньше Б');
        equal(ошибки({ bases: { ...б, curl: { a: 35, b: 35 } } }), [], 'поровну — можно');
    });
});

describe('Сборка плана: текст правил не остаётся с чужими числами', () => {

    const правила = (правка) => rulesBlock(вход(правка)).join('\n');

    it('тяга сверху: числа в правилах — от введённого', () => {
        const текст = правила({ bases: { ...plangen.defaults().bases, top: 40 } });

        assert(текст.includes('(40 → 42), потолок 48, а если на 42 «почти отказ» — вернуться на 40'), 'числа тяги сверху не пересчитаны');
        assert(!текст.includes('(28 → 30)'), 'осталось число из чужого плана');
    });

    it('без возвращения после болезни в правилах нет описания лёгкой первой недели', () => {
        const текст = правила({ returnWeek: false });

        assert(!текст.includes('силовые дни первой недели короче и легче'), 'описана неделя, которой в плане нет');
        assert(текст.includes('пропуск внутри недели не переносится'), 'правило про пропуск пропало');
    });

    it('с возвращением оно на месте', () => {
        assert(правила({ returnWeek: true }).includes('силовые дни первой недели короче и легче'));
    });
});

describe('Сборка плана: жёсткий отказ', () => {

    it('начало не в понедельник — плана нет', () => {
        const итог = plangen.generate(вход({ start: ПН + 86400000 }));

        equal(итог.ok, false);
        equal(итог.text, '');
        assert(итог.errors.length === 1 && /понедельник/i.test(итог.errors[0]), итог.errors.join('; '));
    });

    it('красная раньше, чем жёлтая отработала две недели — плана нет', () => {
        const итог = plangen.generate(вход({ yellowFrom: 3, redFrom: 4 }));

        equal(итог.ok, false);
        assert(итог.errors.some((e) => /красная/i.test(e)), итог.errors.join('; '));
    });

    it('жёлтая раньше недели 3 — плана нет: связка отрабатывает две недели', () => {
        equal(plangen.generate(вход({ yellowFrom: 2 })).ok, false);
    });

    it('мало и много недель, сломанные числа — плана нет', () => {
        equal(plangen.generate(вход({ weeks: 3 })).ok, false);
        equal(plangen.generate(вход({ weeks: 13 })).ok, false);
        equal(plangen.generate(вход({ bases: { ...plangen.defaults().bases, curl: { a: 0, b: 35 } } })).ok, false);
        equal(plangen.generate(вход({ bases: { ...plangen.defaults().bases, top: 'много' } })).ok, false);
    });

    /*
     * Фильтр — не украшение: если сборщик когда-нибудь ошибётся, а проверка
     * заметит, плана на выдачу быть не должно. Ошибку сборщика здесь изображает
     * проверка, которая находит замечание.
     */
    it('замечание фильтра запрещает выдачу', () => {
        const было = planrules.check;

        planrules.check = () => [{ code: 'linear-rest', week: 3, weekday: 2, have: 180, want: 300 }];

        try {
            const итог = plangen.generate(вход());

            equal(итог.ok, false);
            equal(итог.findings.length, 1);
        } finally {
            planrules.check = было;
        }
    });

    it('правила для другого ввода считают ступени и числа от этого ввода', () => {
        const п = rulesFor(вход({ yellowFrom: 4, redFrom: 8 }));

        equal(п.bands.steps.map((с) => с.from), [1, 4, 8]);
        equal(п.reps['сгибание рук с резинкой'].find((в) => в.letter === 'A').byStep['связка + жёлтая'], 42, 'исключение 50 → 42 пропало');
    });
});

/** Дата «дд.мм.гггг» ближайшего понедельника после сегодняшнего дня: начало, которое не «уже идёт». */
function будущийПонедельник() {
    const d = new Date();

    d.setDate(d.getDate() + 1);
    while (d.getDay() !== 1) d.setDate(d.getDate() + 1);

    const две = (n) => String(n).padStart(2, '0');

    return `${две(d.getDate())}.${две(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** Первая строка плана заменяется на будущую дату — с прошлой утверждение спрашивает «уже идёт?». */
const сБудущейДатой = (текст) => текст.replace(/^С \d\d\.\d\d\.\d{4}/, `С ${будущийПонедельник()}`);

/** Поставить или снять флажок «после болезни» так, как это делает человек. */
async function флажокПослеБолезни(значение) {
    const флажок = document.createElement('input');

    флажок.type = 'checkbox';
    флажок.dataset.change = 'gen-field';
    флажок.dataset.key = 'returnWeek';
    флажок.checked = значение;
    document.body.appendChild(флажок);
    флажок.dispatchEvent(new Event('change', { bubbles: true }));
    await осесть();
    флажок.remove();
}

describe('Экран «Составить план»', () => {

    /** Поля формы живут в модуле: каждая проверка возвращает то, что трогала. */
    const вернуть = async () => {
        await change('gen-field', '2026-12-07', { key: 'start' });
        await change('gen-field', 8, { key: 'weeks' });
        await change('gen-field', 3, { key: 'yellowFrom' });
        await change('gen-field', 6, { key: 'redFrom' });
        await флажокПослеБолезни(false);
    };

    it('открывается сразу с готовым планом: он собран, прошёл проверку, его можно взять и скопировать', async () => {
        await seed();

        const view = await screen(plangenScreen);

        assert(text(view).includes('План собран'), 'нет карточки готового плана');
        assert(text(view).includes('нарушений не нашла'), 'не сказано, что проверка пройдена');
        assert(hasAction(view, 'gen-take') && hasAction(view, 'gen-copy'), 'нет кнопок «взять» и «скопировать»');
        assert(/^С \d\d\.\d\d\.\d{4}, 8 недель/.test(view.querySelector('#gen-text').value), 'план не начинается с даты');
    });

    it('с датой начала 07.12.2026 текст на экране — тот самый план v17', async () => {
        await seed();
        await change('gen-field', '2026-12-07', { key: 'start' });
        await флажокПослеБолезни(true);

        try {
            const view = await screen(plangenScreen);

            equal(view.querySelector('#gen-text').value, V17_FULL);
        } finally {
            await вернуть();
        }
    });

    it('ввод, который правила не пропускают, плана не даёт: вместо него причина, кнопок «взять» и «скопировать» нет', async () => {
        await seed();
        await change('gen-field', 3, { key: 'weeks' });

        try {
            const view = await screen(plangenScreen);

            assert(text(view).includes('План не собирается'), 'нет объяснения');
            assert(text(view).includes('Недель в плане от 4 до 12'), 'не названа причина');
            assert(!hasAction(view, 'gen-take'), 'плана нет, а «взять» есть');
            assert(!hasAction(view, 'gen-copy'), 'плана нет, а «скопировать» есть');
            equal(view.querySelector('#gen-text'), null);
        } finally {
            await вернуть();
        }
    });

    it('начало не в понедельник — причина названа', async () => {
        await seed();
        await change('gen-field', '2026-12-08', { key: 'start' });

        try {
            const view = await screen(plangenScreen);

            assert(text(view).includes('понедельник'), text(view).slice(0, 300));
            assert(!hasAction(view, 'gen-take'));
        } finally {
            await вернуть();
        }
    });

    it('число на связке меняет план: сгибание 60 даёт 51 на жёлтой', async () => {
        await seed();
        await change('gen-field', '2026-12-07', { key: 'start' });
        await change('gen-field', 60, { key: 'bases.curl.a' });

        try {
            const view = await screen(plangenScreen);

            assert(view.querySelector('#gen-text').value.includes('Сгибание рук с резинкой 6 × 51 (связка + жёлтая)'));
        } finally {
            await change('gen-field', 50, { key: 'bases.curl.a' });
            await вернуть();
        }
    });

    it('по умолчанию возвращения после болезни нет, а флажок добавляет лёгкую неделю', async () => {
        await seed();

        const без = await screen(plangenScreen);

        assert(!без.querySelector('#gen-text').value.includes('возвращение после болезни'), 'неделя, о которой не просили');
        assert(без.querySelector('#gen-text').value.includes('Этап 1 (недели 1–2)'));
        assert(!без.querySelector('#gen-text').value.includes('кроме первой'));

        await флажокПослеБолезни(true);

        try {
            const с = await screen(plangenScreen);

            assert(с.querySelector('#gen-text').value.includes('возвращение после болезни'));
        } finally {
            await флажокПослеБолезни(false);
        }
    });

    it('«Взять» передаёт правила, по которым план собран: свои недели ступеней не делают его нарушителем', async () => {
        await seed();
        await change('gen-field', 4, { key: 'yellowFrom' });
        await change('gen-field', 7, { key: 'redFrom' });

        const былХеш = location.hash;

        try {
            await press('gen-take');

            const view = await screen(planner);

            assert(text(view).includes('Нарушений нет'), text(view).slice(0, 300));
        } finally {
            await вернуть();
            location.hash = былХеш;
            putDraft('');
        }
    });

    it('«Взять в «План»» кладёт собранное в черновик плана и ведёт на экран плана', async () => {
        await seed();

        const былХеш = location.hash;

        try {
            await press('gen-take');

            equal(location.hash, '#/planner');

            const view = await screen(planner);

            assert(/^С \d\d\.\d\d\.\d{4}, 8 недель/.test(view.querySelector('#plan-text').value), 'в черновике не план');
            assert(text(view).includes('Нарушений нет'), 'собранный план на экране плана должен проходить ту же проверку');
        } finally {
            location.hash = былХеш;
            putDraft('');
        }
    });
});

describe('Экран «Составить план»: нечистое не берётся', () => {

    it('«Взять» при вводе, который не годится, ничего не кладёт в черновик и никуда не ведёт', async () => {
        await seed();
        putDraft('');
        await change('gen-field', 3, { key: 'weeks' });

        const былХеш = location.hash;

        location.hash = '#/home';

        try {
            await press('gen-take');

            equal(location.hash, '#/home');
            equal((await screen(planner)).querySelector('#plan-text').value, '', 'в черновик попало то, что собрать нельзя');
        } finally {
            await change('gen-field', 8, { key: 'weeks' });
            location.hash = былХеш;
            putDraft('');
        }
    });
});

describe('Экран «План»: проверка по правилам', () => {

    const лишнее = () => putDraft('');

    it('план v17 проходит проверку: карточка говорит, что нарушений нет', async () => {
        await seed();
        putDraft(V17_FULL);

        try {
            const view = await screen(planner);

            assert(text(view).includes('Проверка по правилам'), 'нет карточки');
            assert(text(view).includes('Нарушений нет'), text(view).slice(0, 400));
        } finally {
            лишнее();
        }
    });

    it('прежний план v16 — с тем, о чём жаловался владелец: карточка называет нарушения', async () => {
        await seed();
        putDraft(V16);

        try {
            const view = await screen(planner);
            const карточка = [...view.querySelectorAll('.card')].find((c) => c.textContent.includes('Проверка по правилам'));

            assert(карточка, 'нет карточки');
            assert(/Нарушений: \d+/.test(карточка.textContent), карточка.textContent.slice(0, 300));
            assert(карточка.querySelectorAll('.plan-day').length >= 3, 'нарушения не перечислены');
            assert(!/undefined|NaN|\{/.test(карточка.textContent), 'в тексте замечаний остались заглушки');
        } finally {
            лишнее();
        }
    });

    it('негодный черновик проверке не подлежит: карточки нет, пока план не прочитан', async () => {
        await seed();
        putDraft('какой-то текст без даты и дней');

        try {
            const view = await screen(planner);

            assert(!text(view).includes('Проверка по правилам'));
        } finally {
            лишнее();
        }
    });

    /** Нажать «Утвердить», ответив на вопросы так, как велено; вернуть, какие вопросы были заданы. */
    async function утвердить(текст, отвечать) {
        const было = { alert: dialog.alert, confirm: dialog.confirm };
        const былХеш = location.hash;
        const вопросы = [];

        dialog.alert = async () => true;
        dialog.confirm = async (параметры) => {
            вопросы.push(параметры.title);

            return отвечать(параметры.title);
        };

        putDraft(текст);

        try {
            await press('sheet-apply');
        } finally {
            dialog.alert = было.alert;
            dialog.confirm = было.confirm;
            location.hash = былХеш;
            putDraft('');
        }

        return вопросы;
    }

    it('план с нарушениями утверждается только с согласия: отказ — и ничего не сохранено', async () => {
        await seed();
        await dbService.setSetting(PLAN_KEY, null);

        const вопросы = await утвердить(сБудущейДатой(V16), () => false);

        equal(вопросы, ['План нарушает ваши правила']);
        equal(await dbService.getSetting(PLAN_KEY, null), null, 'отказ не должен сохранять план');
    });

    it('согласие — и план сохранён: правила пишет сам человек, и решает он', async () => {
        await seed();
        await dbService.setSetting(PLAN_KEY, null);

        try {
            const вопросы = await утвердить(сБудущейДатой(V16), () => true);

            equal(вопросы, ['План нарушает ваши правила']);
            assert((await dbService.getSetting(PLAN_KEY, null))?.text, 'согласие не сохранило план');
        } finally {
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    it('чистый план утверждается без вопроса про правила', async () => {
        await seed();
        await dbService.setSetting(PLAN_KEY, null);

        try {
            const вопросы = await утвердить(сБудущейДатой(V17_FULL), () => true);

            equal(вопросы, []);
            assert((await dbService.getSetting(PLAN_KEY, null))?.text);
        } finally {
            await dbService.setSetting(PLAN_KEY, null);
        }
    });

    /*
     * Правила проверки — те, по которым план собран. План с жёлтой с недели 4
     * нельзя сверять с календарём «с недели 3»: составитель выдал его чистым,
     * а экран «План» объявил бы нарушителем.
     */
    describe('план со своими неделями ступеней', () => {
        const ВВОД = { ...plangen.defaults(), start: ПН, yellowFrom: 4, redFrom: 7, returnWeek: false };

        it('собран чисто, а без своих правил экран счёл бы его нарушителем', async () => {
            await seed();

            const итог = plangen.generate(ВВОД);

            equal(итог.ok, true);

            try {
                putDraft(итог.text);
                assert(text(await screen(planner)).includes('Нарушений:'), 'по правилам по умолчанию этот план нарушает календарь');

                putDraft(итог.text, ВВОД);
                assert(text(await screen(planner)).includes('Нарушений нет'), text(await screen(planner)).slice(0, 300));
            } finally {
                putDraft('');
            }
        });

        it('утверждается без вопроса про правила и запоминает, по каким правилам собран', async () => {
            await seed();
            await dbService.setSetting(PLAN_KEY, null);

            const итог = plangen.generate(ВВОД);
            const было = { alert: dialog.alert, confirm: dialog.confirm };
            const вопросы = [];
            const былХеш = location.hash;

            dialog.alert = async () => true;
            dialog.confirm = async (п) => {
                вопросы.push(п.title);

                return true;
            };

            try {
                putDraft(сБудущейДатой(итог.text), ВВОД);
                await press('sheet-apply');

                equal(вопросы, [], 'чистый по своим правилам план спросил про нарушения');
                equal((await dbService.getSetting(PLAN_KEY, null)).rulesInputs.yellowFrom, 4);

                // Утверждённый план на экране — тоже чист, хотя черновика уже нет
                assert(text(await screen(planner)).includes('Нарушений нет'));
            } finally {
                dialog.alert = было.alert;
                dialog.confirm = было.confirm;
                location.hash = былХеш;
                putDraft('');
                await dbService.setSetting(PLAN_KEY, null);
            }
        });

        it('вставленный руками план проверяется по правилам по умолчанию и своих не запоминает', async () => {
            await seed();
            await dbService.setSetting(PLAN_KEY, null);

            const было = { alert: dialog.alert, confirm: dialog.confirm };
            const былХеш = location.hash;

            dialog.alert = async () => true;
            dialog.confirm = async () => true;

            try {
                putDraft(сБудущейДатой(V17_FULL));
                await press('sheet-apply');

                equal((await dbService.getSetting(PLAN_KEY, null)).rulesInputs, undefined);
            } finally {
                dialog.alert = было.alert;
                dialog.confirm = было.confirm;
                location.hash = былХеш;
                putDraft('');
                await dbService.setSetting(PLAN_KEY, null);
            }
        });
    });

    it('на экране плана есть переход к составителю', async () => {
        await seed();

        const view = await screen(planner);

        assert([...view.querySelectorAll('[data-action="nav"]')].some((b) => b.dataset.screen === 'plangen'));
    });
});
