/**
 * «Убрать» у подсказок (§71 ТЗ, Р-273).
 *
 * Под строками «Как идёт программа» и «Что изменилось» стоял только «спросить тренера».
 * Здесь проверяется то, что можно убрать, не потеряв дорогу назад: убранное не
 * исчезает молча, сроки считаются календарно, а блок, из которого убрали всё, остаётся
 * на экране — иначе вернуть было бы нечем.
 */

import { describe, it, equal, assert } from '../runner.js';
import { hints } from '../../js/core/hints.js';
import { dates } from '../../js/core/dates.js';
import { plan as planCore } from '../../js/core/plan.js';
import { merge, SYNCED_SETTINGS } from '../../js/core/merge.js';
import { dbService } from '../../js/services/db.js';
import { stats } from '../../js/modules/stats.js';
import { condition } from '../../js/modules/condition.js';
import { monthScreen, monthPanel } from '../../js/modules/month.js';
import { HINTS_KEY, currentHints } from '../../js/modules/hints.js';
import { PLAN_KEY } from '../../js/modules/planner.js';
import { ATHLETE_KEY } from '../../js/modules/athlete.js';
import { seed, text, screen, hasAction, press, parse, workout } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';

const DAY = 86400000;

/** Полдень дня, отстоящего от сегодня на n дней: календарно, а не «n × 24 часа» (Р-218). */
const назад = (n) => dates.addDays(dates.startOfDay(Date.now()), -n) + 12 * 3600000;

const строки = (...тексты) => тексты.map((text) => ({ text }));

describe('Убранные подсказки: ядро', () => {

    it('ключ — текст без чисел: сдвинулась десятая доля, а подсказка та же', () => {
        equal(hints.key('вес −1,5 кг за месяц'), hints.key('вес −1,2 кг за месяц'));
        equal(hints.key('в плане 4 × 25, сделано 16, 14 — на 46 % меньше'), 'в плане # × #, сделано #, # — на # % меньше');
    });

    it('знак остаётся ключом: «−1,5» и «+0,3» — разные подсказки', () => {
        assert(hints.key('вес −1,5 кг') !== hints.key('вес +0,3 кг'), 'вес упал и вес вырос — не одно и то же');
    });

    it('регистр и пробелы ключа не различают', () => {
        equal(hints.key('  Запас   большой '), hints.key('запас большой'));
    });

    it('убранное не видно, остальное видно, порядок прежний', () => {
        const сейчас = Date.now();
        const после = hints.hide(null, 'запас большой', сейчас);

        const { shown, hidden } = hints.split(после, строки('шаги упали', 'запас большой', 'вес стоит'), сейчас);

        equal(shown.map((с) => с.text), ['шаги упали', 'вес стоит']);
        equal(hidden.map((с) => с.text), ['запас большой']);
    });

    it('убрана на сегодня и ещё четырнадцать календарных дней: до полуночи пятнадцатого', () => {
        const сейчас = назад(0);
        const до = hints.until(hints.hide(null, 'запас большой', сейчас), 'запас большой', сейчас);

        equal(до, dates.addDays(dates.startOfDay(сейчас), 15));
    });

    it('срок вышел — подсказка вернулась, и сам срок не накапливается в записи', () => {
        const сегодня = назад(0);
        const после = hints.hide(null, 'запас большой', сегодня);
        const потом = dates.addDays(сегодня, 15);

        equal(hints.until(после, 'запас большой', dates.addDays(сегодня, 14)) > 0, true, 'за день до срока ещё убрана');
        equal(hints.until(после, 'запас большой', потом), 0, 'в день срока уже на экране');

        // Следующая убранная подсказка выметает вышедшие
        const ещё = hints.hide(после, 'вес стоит', потом);
        equal(Object.keys(ещё.hidden), [hints.key('вес стоит')]);
    });

    it('срок — календарные дни, а не 15 × 24 часа: в ночь перевода часов он не съезжает на час', () => {
        // Последняя суббота октября 2026: в ночь на воскресенье Европа переводит часы назад
        const сейчас = new Date(2026, 9, 24, 12, 0, 0).getTime();
        const до = new Date(hints.until(hints.hide(null, 'запас большой', сейчас), 'запас большой', сейчас));

        equal([до.getMonth(), до.getDate(), до.getHours(), до.getMinutes()], [10, 8, 0, 0]);
    });

    it('вернуть можно названную подсказку, остальные остаются', () => {
        const сейчас = Date.now();
        let состояние = hints.hide(null, 'запас большой', сейчас);
        состояние = hints.hide(состояние, 'вес стоит', сейчас);

        состояние = hints.restore(состояние, ['Запас большой'], сейчас);

        equal(hints.until(состояние, 'запас большой', сейчас), 0);
        assert(hints.until(состояние, 'вес стоит', сейчас) > 0, 'вторая осталась убранной');
    });

    it('пустой текст ничего не убирает: иначе «убрано» стало бы ключом «ничего» для всего', () => {
        const сейчас = Date.now();

        equal(Object.keys(hints.hide(null, '', сейчас).hidden), []);
        equal(Object.keys(hints.hide(null, '  ', сейчас).hidden), []);
        equal(Object.keys(hints.hide(null, undefined, сейчас).hidden), []);
    });

    it('испорченная запись — как пустая: не падает и ничего не прячет', () => {
        const сейчас = Date.now();

        for (const мусор of [null, undefined, 'строка', 5, [], { hidden: null }, { hidden: [1, 2] }, { hidden: 'x' }, { hidden: { x: 'не число' } }]) {
            equal(hints.until(мусор, 'запас большой', сейчас), 0);
            equal(hints.split(мусор, строки('а', 'б'), сейчас).shown.length, 2);
            assert(Object.keys(hints.hide(мусор, 'а', сейчас).hidden).length === 1, 'после мусора запись снова исправна');
        }
    });
});

describe('Убранные подсказки: хранение и обмен', () => {

    it('настройка едет между устройствами, как инвентарь', () => {
        assert(SYNCED_SETTINGS.includes(HINTS_KEY), 'без этого убранное на телефоне вернётся на компьютере');
    });

    it('запись получает метку времени, по которой обмен решает, чья свежее', async () => {
        await seed();
        await dbService.setSetting(HINTS_KEY, hints.hide(null, 'запас большой'));

        const строка = await dbService.getSettingRow(HINTS_KEY);

        assert(Number.isFinite(строка.updatedAt) && строка.updatedAt > 0, 'без метки запись для обмена невидима');
        assert(merge.SYNCED, 'обмен знает свои таблицы');
    });
});

/** План на два занятия и тренировка с недобором: на статистике появляется строка «в плане… сделано…». */
async function недобор() {
    const ПЛАН = [
        'С {дата}, 12 недель',
        'Этап 1 (недели 1–6): а',
        'Пн Отжимания в наклоне 4 × 25',
        'Вс отдых',
        'Этап 2 (недели 7–12): б',
        'Пн Отжимания в наклоне 4 × 15',
        'Вс отдых'
    ].join('\n');

    const наклон = await seed({ name: 'Отжимания в наклоне', kind: 'reps', group: 'Плечи' });

    const d = new Date(Date.now() - 2 * DAY);
    const две = (n) => String(n).padStart(2, '0');
    const текст = ПЛАН.replace('{дата}', `${две(d.getDate())}.${две(d.getMonth() + 1)}.${d.getFullYear()}`);

    await dbService.setSetting(PLAN_KEY, { ...planCore.parse(текст), text: текст });

    const w = await dbService.createWorkout({
        type: 'Силовая',
        plan: [{ exerciseId: наклон.id, plannedSets: 4, targetReps: 25, skipped: false }]
    });

    const at = Date.now() - 3600000;

    for (const [i, reps] of [16, 14, 14, 10].entries()) {
        await dbService.addSet({ workoutId: w.id, exerciseId: наклон.id, order: i + 1, setNumber: i + 1, reps, performedAt: at + i * 60000 });
    }

    await dbService.updateWorkout(w.id, { startedAt: at });
    await dbService.finishWorkout(w.id, at + 1800000);
}

/**
 * Рост, год рождения и два взвешивания: у «Кондиций» появляется «Что изменилось».
 * «Месяц» считает окно в четыре недели без сегодняшнего дня, и пустым экраном он строк
 * не покажет: поэтому ещё одно занятие внутри окна.
 */
async function итог() {
    const упражнение = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });

    await dbService.setSetting(ATHLETE_KEY, {
        sex: 'male', birthYear: 1983, height: 176, goal: 'убрать живот',
        limits: [], equipment: []
    });

    await dbService.setBodyWeight({ at: Date.now() - 30 * DAY, weight: 86.1, waist: 95 });
    await dbService.setBodyWeight({ at: назад(20), weight: 85.9, waist: 94.8 });
    await dbService.setBodyWeight({ at: назад(2), weight: 84.7, waist: 93.6 });
    await dbService.setBodyWeight({ weight: 84.6, waist: 93.5 });

    await workout(упражнение, [[15], [14]], { at: назад(20) });
    await workout(упражнение, [[20], [18]], { at: назад(2) });
}

/** Карточка по заголовку: так видно, что блок на экране, даже когда строк в нём не осталось. */
const карточка = (вид, заголовок) => [...вид.querySelectorAll('.card')]
    .find((к) => text(к.querySelector('.card-title, [data-key]') || к).startsWith(заголовок) || text(к).startsWith(заголовок));

const строкиКарточки = (кар) => [...кар.querySelectorAll('.plan-rule')];

describe('Убранные подсказки: «Как идёт программа»', () => {

    it('у каждой строки есть «убрать» рядом с «спросить тренера»', async () => {
        await недобор();

        const кар = карточка(await screen(stats), 'Как идёт программа');
        const ряд = строкиКарточки(кар);

        assert(ряд.length > 0, text(кар));

        for (const строка of ряд) {
            const кнопка = строка.querySelector('[data-action="hint-hide"]');

            assert(кнопка, `у строки нет «убрать»: ${text(строка)}`);
            assert(строка.textContent.includes(кнопка.dataset.text), 'убирается именно эта строка');
            assert(строка.querySelector('[data-action="ask-coach"]'), '«спросить тренера» на месте');
        }

        await dbService.setSetting(PLAN_KEY, null);
    });

    it('убрал — строки нет, а под блоком сказано, сколько убрано, и есть «показать»', async () => {
        await недобор();

        const до = await screen(stats);
        const было = строкиКарточки(карточка(до, 'Как идёт программа'));
        const цель = было[0].querySelector('[data-action="hint-hide"]').dataset.text;

        await press('hint-hide', { text: цель });

        const после = карточка(await screen(stats), 'Как идёт программа');

        assert(после, 'блок остался: вернуть иначе нечем');
        assert(!text(после).includes(цель), `строка осталась: ${text(после)}`);
        assert(text(после).includes('Убрано на две недели: 1'), text(после));
        assert(hasAction(после, 'hint-show'), '«показать» обязано быть');

        await dbService.setSetting(PLAN_KEY, null);
    });

    it('«показать» возвращает строку', async () => {
        await недобор();

        const было = строкиКарточки(карточка(await screen(stats), 'Как идёт программа'));
        const цель = было[0].querySelector('[data-action="hint-hide"]').dataset.text;

        await press('hint-hide', { text: цель });

        const убрано = карточка(await screen(stats), 'Как идёт программа').querySelector('[data-action="hint-show"]');

        await press('hint-show', { texts: убрано.dataset.texts });

        const после = карточка(await screen(stats), 'Как идёт программа');

        assert(text(после).includes(цель), 'строка вернулась');
        assert(!text(после).includes('Убрано на две недели'), 'убранного не осталось — и строки об этом нет');

        await dbService.setSetting(PLAN_KEY, null);
    });

    it('убран срок вышел — строка снова на экране без чьих-либо нажатий', async () => {
        await недобор();

        const было = строкиКарточки(карточка(await screen(stats), 'Как идёт программа'));
        const цель = было[0].querySelector('[data-action="hint-hide"]').dataset.text;

        await dbService.setSetting(HINTS_KEY, { hidden: { [hints.key(цель)]: Date.now() - 1000 } });

        const после = карточка(await screen(stats), 'Как идёт программа');

        assert(text(после).includes(цель), 'срок вышел, строка вернулась');
        assert(!text(после).includes('Убрано на две недели'), text(после));

        await dbService.setSetting(PLAN_KEY, null);
    });

    it('убранное хранится настройкой, а не пропадает вместе с экраном', async () => {
        await недобор();

        const цель = строкиКарточки(карточка(await screen(stats), 'Как идёт программа'))[0]
            .querySelector('[data-action="hint-hide"]').dataset.text;

        await press('hint-hide', { text: цель });

        const хранится = await currentHints();

        assert(hints.until(хранится, цель) > 0, JSON.stringify(хранится));

        await dbService.setSetting(PLAN_KEY, null);
    });

    it('испорченный список в «показать» не роняет экран', async () => {
        await недобор();

        await press('hint-show', { texts: '{не json' });

        assert(карточка(await screen(stats), 'Как идёт программа'), 'экран на месте');

        await dbService.setSetting(PLAN_KEY, null);
    });
});

describe('Убранные подсказки: «Что изменилось»', () => {

    it('на «Кондициях» убрать и вернуть можно, и блок не пропадает, пока убрано всё', async () => {
        await итог();

        const до = карточка(await screen(condition), 'Что изменилось');
        const ряд = строкиКарточки(до);

        assert(ряд.length > 0, text(до));

        for (const строка of ряд) assert(строка.querySelector('[data-action="hint-hide"]'), `нет «убрать»: ${text(строка)}`);

        // Убрать все строки по очереди: блок остаётся, и вернуть есть чем
        for (const строка of ряд) await press('hint-hide', { text: строка.querySelector('[data-action="hint-hide"]').dataset.text });

        const после = карточка(await screen(condition), 'Что изменилось');

        assert(после, 'блок исчез вместе с последней строкой — вернуть было бы нечем');
        equal(строкиКарточки(после).length, 0);
        assert(text(после).includes(`Убрано на две недели: ${ряд.length}`), text(после));

        const вернуть = после.querySelector('[data-action="hint-show"]');
        await press('hint-show', { texts: вернуть.dataset.texts });

        equal(строкиКарточки(карточка(await screen(condition), 'Что изменилось')).length, ряд.length);
    });

    it('в «Месяце» то же самое, и убранное на «Кондициях» убрано и там: строки общие', async () => {
        await итог();

        const цель = строкиКарточки(карточка(await screen(condition), 'Что изменилось'))[0]
            .querySelector('[data-action="hint-hide"]').dataset.text;

        const месяцДо = карточка(await screen(monthScreen), 'Что изменилось');

        assert(месяцДо, `в «Месяце» нет «Что изменилось»: ${text(await screen(monthScreen))}`);
        assert(text(месяцДо).includes(цель), 'строка в «Месяце» есть');
        assert(hasAction(месяцДо, 'hint-hide'), 'и «убрать» есть');

        await press('hint-hide', { text: цель });

        const месяцПосле = карточка(await screen(monthScreen), 'Что изменилось');

        assert(!text(месяцПосле).includes(цель), 'в «Месяце» осталась');
        assert(text(месяцПосле).includes('Убрано на две недели'), text(месяцПосле));
    });

    it('колонка справа — те же строки и та же кнопка', async () => {
        await итог();

        const колонка = parse(String(await monthPanel()));
        const кар = карточка(колонка, 'Что изменилось');

        assert(кар, `в колонке нет «Что изменилось»: ${text(колонка).slice(0, 300)}`);
        assert(hasAction(кар, 'hint-hide'), 'в колонке «убрать» обязано быть: смотрят на неё, не открывая экран');
    });
});

describe('Убранные подсказки: языки', () => {

    /**
     * Ключ подсказки — показанный текст, поэтому убирать и проверять надо на одном языке:
     * на другом это другие слова, и убранное вернулось бы (Р-273, «чего не делает»).
     */
    for (const lang of TARGETS) {
        it(`на языке ${lang} кнопка и строка об убранном переведены`, async () => {
            await итог();

            await inLang(lang, async () => {
                const до = await screen(condition);
                const цель = до.querySelector('[data-action="hint-hide"]')?.dataset.text;

                assert(цель, 'на этом языке у строки есть «убрать»');

                await press('hint-hide', { text: цель });

                const вид = await screen(condition);
                const кар = [...вид.querySelectorAll('.card')].find((к) => hasAction(к, 'hint-show'));

                assert(кар, 'блок с «показать» есть');
                equal(leftovers(кар), [], `непереведённое: ${leftovers(кар).join(' | ')}`);
                assert(/(Hidden for two weeks|für zwei Wochen ausgeblendet)/i.test(text(кар)), text(кар));
            });
        });
    }
});
