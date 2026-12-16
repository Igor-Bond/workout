/**
 * Боковая колонка «Месяц» на широком экране (§70 ТЗ, Р-271).
 *
 * Колонка — тот же «Месяц», а не его копия: карточки собирает одна функция, а приложение
 * лишь решает, где и когда её поставить. Решает оно по четырём вопросам — широкое ли окно,
 * не экран ли это, где нужно сосредоточиться, есть ли что показать, не устарел ли ответ, —
 * и каждому из них здесь есть своя проверка.
 *
 * Ширина окна в проверках не меняется (страница проверок узкая), поэтому «широко» или
 * «узко» передаётся явно: настоящую вёрстку на ширине компьютера меряет layout.test.js.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { monthPanel, monthScreen } from '../../js/modules/month.js';
import { condition } from '../../js/modules/condition.js';
import { home } from '../../js/modules/home.js';
import { stats } from '../../js/modules/stats.js';
import { history } from '../../js/modules/history.js';
import { session } from '../../js/modules/session.js';
import { intervalScreen } from '../../js/modules/interval.js';
import { intro } from '../../js/modules/intro.js';
import { surveyScreen } from '../../js/modules/survey.js';
import { dates } from '../../js/core/dates.js';
import { journal } from '../../js/core/journal.js';
import { seed, text, workout } from '../helpers/dom.js';
import { inLang, leftovers, TARGETS } from '../helpers/lang.js';

const назад = (n) => dates.addDays(dates.startOfDay(Date.now()), -n) + 12 * 3600000;

/** Каркас и место колонки на странице проверок: то же, что в index.html. */
function поставить() {
    const каркас = document.createElement('div');
    const место = document.createElement('aside');

    каркас.className = 'content';
    место.hidden = true;
    каркас.appendChild(место);
    document.body.appendChild(каркас);

    return { каркас, место, убрать: () => каркас.remove() };
}

async function сДанными() {
    const присед = await seed({ name: 'Присед', kind: 'reps', group: 'Ноги' });

    await workout(присед, [[15], [14]], { at: назад(20) });
    await workout(присед, [[20], [18]], { at: назад(2) });

    return присед;
}

async function вызвать(screen, настройки = {}, { место, каркас }) {
    const { app } = await import('../../js/app.js');

    return app.renderSide(screen, { wide: true, место, каркас, ...настройки });
}

describe('Колонка «Месяц»: что в ней', () => {

    it('есть данные за месяц — карточки без шапки экрана и со ссылкой «открыть шире»', async () => {
        await сДанными();

        const узел = document.createElement('div');
        узел.innerHTML = String(await monthPanel());

        assert(узел.querySelectorAll('.month-card').length >= 2, text(узел));
        assert(узел.querySelector('[data-action="nav"][data-screen="month"]'), 'дорога к полному экрану');
        assert(!узел.querySelector('[data-screen="stats"]'), 'кнопки «К статистике» в колонке не нужны: она рядом с экраном, а не вместо него');
        assert(text(узел).includes('Месяц'), 'у колонки свой заголовок');
    });

    it('за месяц ничего не записано — колонки нет вовсе', async () => {
        await dbService.open();
        await dbService.wipe();

        equal(String(await monthPanel()), '', 'пустой столбец с «записей нет» на каждом экране — шум');
    });

});

describe('Колонка «Месяц»: где она стоит', () => {

    it('на обзорном экране и в широком окне — стоит, и каркас об этом знает', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            await вызвать(home, {}, { место, каркас });

            assert(!место.hidden, 'колонка показана');
            assert(каркас.classList.contains('has-side'), 'каркас перестраивается под неё');
            assert(место.querySelector('.month-card'), 'и в ней карточки');
        } finally {
            убрать();
        }
    });

    it('в узком окне колонки нет, а класса у каркаса — тем более', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            await вызвать(home, {}, { место, каркас });
            await вызвать(home, { wide: false }, { место, каркас });

            assert(место.hidden, 'скрыта');
            equal(место.innerHTML, '', 'и пуста: чужие карточки на телефоне не копятся');
            assert(!каркас.classList.contains('has-side'));
        } finally {
            убрать();
        }
    });

    it('на экранах, где нужно сосредоточиться или те же числа уже на странице, колонки нет: выполнение, интервалы, знакомство, опрос, «Кондиции» и сам «Месяц»', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            for (const [имя, экран] of [
                ['выполнение', session], ['интервальная программа', intervalScreen], ['«Кондиции»', condition],
                ['знакомство', intro], ['опрос', surveyScreen], ['«Месяц»', monthScreen]
            ]) {
                await вызвать(home, {}, { место, каркас });
                assert(!место.hidden, 'для проверки колонка сначала стоит');

                await вызвать(экран, {}, { место, каркас });

                assert(место.hidden, `на экране «${имя}» колонка мешает`);
                assert(!каркас.classList.contains('has-side'), имя);
            }
        } finally {
            убрать();
        }
    });

    it('на остальных обзорных экранах она есть', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            for (const [имя, экран] of [['статистика', stats], ['история', history], ['главная', home]]) {
                await вызвать(экран, {}, { место, каркас });
                assert(!место.hidden, имя);
            }
        } finally {
            убрать();
        }
    });

    it('данных за месяц нет — колонка не показывается и не оставляет пустого места', async () => {
        await dbService.open();
        await dbService.wipe();
        const { каркас, место, убрать } = поставить();

        try {
            await вызвать(home, {}, { место, каркас });

            assert(место.hidden);
            assert(!каркас.classList.contains('has-side'), 'без колонки каркас не делится на две части');
        } finally {
            убрать();
        }
    });

});

describe('Колонка «Месяц»: обновление', () => {

    it('те же данные — колонку не пересобирают, и раскрытое остаётся раскрытым', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            await вызвать(home, {}, { место, каркас });

            const карточка = место.querySelector('details.month-why');
            карточка.open = true;

            await вызвать(home, {}, { место, каркас });

            assert(место.querySelector('details.month-why') === карточка, 'тот же узел: разметка не подставлялась заново, и браузеру нечего перерисовывать (Р-76)');
            assert(карточка.open, 'человек раскрыл «Откуда числа» — перерисовка его не закрывает');
        } finally {
            убрать();
        }
    });

    it('данные изменились — колонка пересобирается, а раскрытое остаётся раскрытым', async () => {
        const присед = await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            await вызвать(home, {}, { место, каркас });

            место.querySelector('details.month-why').open = true;
            const было = место.innerHTML;

            await workout(присед, [[22], [20]], { at: назад(1) });
            await вызвать(home, {}, { место, каркас });

            assert(место.innerHTML !== было, 'новое занятие отразилось в колонке');
            assert(место.querySelector('details.month-why').open, 'и раскрытое осталось раскрытым');
        } finally {
            убрать();
        }
    });

    it('поздний ответ побеждает: ушли на другой экран, пока колонка собиралась, — она не появляется', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();

        try {
            const первая = вызвать(home, {}, { место, каркас });
            const вторая = вызвать(session, {}, { место, каркас });

            await Promise.all([первая, вторая]);

            assert(место.hidden, 'первая отрисовка закончилась позже, но устарела: на выполнении колонки нет');
            assert(!каркас.classList.contains('has-side'));
        } finally {
            убрать();
        }
    });

});

describe('Колонка «Месяц»: сбой', () => {

    it('сбой при сборке колонки не роняет отрисовку: колонка скрыта, а причина записана в журнал', async () => {
        await сДанными();
        const { каркас, место, убрать } = поставить();
        const getSetting = dbService.getSetting;
        const error = console.error;

        journal.clear();

        try {
            await вызвать(home, {}, { место, каркас });
            assert(!место.hidden, 'для проверки колонка сначала стоит');

            dbService.getSetting = async () => { throw new Error('сбой для проверки'); };
            console.error = () => {};

            await вызвать(home, {}, { место, каркас });

            assert(место.hidden, 'без данных колонку не показывают');
            assert(!каркас.classList.contains('has-side'));
            assert(journal.list().some((e) => e.where === '[Колонка] Месяц' && e.message.includes('сбой для проверки')),
                'на телефоне консоли нет: причина должна лежать в журнале ошибок (Р-262)');
        } finally {
            dbService.getSetting = getSetting;
            console.error = error;
            journal.clear();
            убрать();
        }
    });

});

describe('Колонка «Месяц»: слова и разметка', () => {

    for (const lang of TARGETS) {
        it(`на языке ${lang} ничего не осталось по-русски`, async () => {
            const присед = await seed({ name: 'Squat', kind: 'reps', group: 'Legs' });
            await workout(присед, [[15], [14]], { at: назад(20) });
            await workout(присед, [[20], [18]], { at: назад(2) });

            const { каркас, место, убрать } = поставить();

            try {
                const остатки = await inLang(lang, async () => {
                    await вызвать(home, {}, { место, каркас });
                    return leftovers(место);
                });

                assert(остатки.length === 0, `не переведено: ${остатки.join(' | ')}`);
            } finally {
                убрать();
            }
        });
    }

    it('порог ширины в приложении и в стилях один: иначе колонка есть в стилях, а приложение о ней не знает', async () => {
        const код = await (await fetch(new URL('../js/app.js', location.href).href, { cache: 'no-store' })).text();
        const css = await (await fetch(new URL('../css/style.css', location.href).href, { cache: 'no-store' })).text();

        const вКоде = код.match(/ШИРОКО = '\(min-width: (\d+)px\)'/);
        const вСтилях = css.match(/@media \(min-width: (\d+)px\) \{\s*\.content\.has-side \{/);

        assert(вКоде, 'в app.js нет порога ШИРОКО');
        assert(вСтилях, 'в стилях нет правил колонки под порогом');
        equal(вКоде[1], вСтилях[1]);
    });

    it('в index.html место под колонку есть и подписано для читалки с экрана', async () => {
        const страница = await (await fetch(new URL('../index.html', location.href).href, { cache: 'no-store' })).text();
        const место = страница.match(/<aside[^>]*id="side"[^>]*>/);

        assert(место, 'нет <aside id="side">');
        assert(/aria-label=/.test(место[0]), 'без подписи читалка скажет просто «сведения»');
        assert(/\bhidden\b/.test(место[0]), 'до первой отрисовки колонка скрыта');
    });

});
