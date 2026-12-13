/**
 * Оформление на телефоне: меню, таблица подходов, календарь, поля (Р-260).
 *
 * Пакет П9 аудита от 8.12.2026. Всё здесь — о том, что человек видит и во что
 * попадает пальцем, и ничто из этого не видно в разметке: правильная разметка
 * бывает и у меню, из которого вкладка «Профиль» ушла за край экрана.
 *
 * Меряется настоящее: рама со стилями приложения, как в `layout.test.js`.
 */

import { describe, it, assert } from '../runner.js';
import { наТелефоне, менюПриМасштабе, докРамы, опустить } from '../helpers/layout.js';
import { seed, workout } from '../helpers/dom.js';
import { summary } from '../../js/modules/summary.js';
import { dbService } from '../../js/services/db.js';
import { app } from '../../js/app.js';
import { i18n } from '../../js/core/i18n.js';
import { sources } from '../helpers/source.js';
import { recordsScreen } from '../../js/modules/records.js';
import { history } from '../../js/modules/history.js';

/** Яркость цвета по WCAG: от неё считается отношение контраста. */
function яркость(rgb) {
    const [r, g, b] = (rgb.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map((v) => {
        const c = v / 255;

        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Отношение контраста двух цветов, как их называет браузер: `rgb(r, g, b)`. */
function контраст(a, b) {
    const [светлее, темнее] = [яркость(a), яркость(b)].sort((x, y) => y - x);

    return (светлее + 0.05) / (темнее + 0.05);
}

/** Вычисленный стиль элемента, которого нет ни в каком экране: он собран здесь. */
async function стиль(html, селектор, свойство) {
    await наТелефоне(html);

    const док = await докРамы();
    const узел = док.querySelector(селектор);

    return док.defaultView.getComputedStyle(узел)[свойство];
}

/*
 * Широкий шрифт для замера таблицы (Р-260).
 *
 * Ширина колонок зависит от шрифта: у самого телефона Roboto, у разработчика
 * Segoe UI, а на бегунке CI ни того ни другого, и браузер берёт запасной
 * широкий — таблица, влезавшая у разработчика на 318 точек, там давала 327.
 * Проверка поэтому идёт самым широким из обычных шрифтов: тесное в нём тесно и
 * в узком, а наоборот не бывает.
 */
const ШИРОКИЙ = "Verdana, 'DejaVu Sans', sans-serif";

describe('Оформление на телефоне', () => {

    /*
     * При крупном шрифте в настройках телефона нижнее меню разъезжалось:
     * подпись «Профиль» стояла за правым краем, и через неё идут язык,
     * отдых и резервная копия. Меряется по настоящему меню из `index.html`.
     */
    for (const масштаб of [100, 130, 150, 200]) {
        it(`нижнее меню при шрифте ${масштаб} %: все вкладки на экране`, async () => {
            const { ширина, кнопки } = await менюПриМасштабе(масштаб);

            assert(кнопки.length === 4, `вкладок должно быть четыре, а их ${кнопки.length}`);

            for (const к of кнопки) {
                assert(к.left >= -0.5 && к.right <= ширина + 0.5,
                    `«${к.имя}» за краем экрана: ${Math.round(к.left)}…${Math.round(к.right)} из ${ширина}`);

                assert(к.width >= 44,
                    `«${к.имя}» уже 44 точек: ${Math.round(к.width)}, пальцем не попасть`);
            }
        });
    }

    it('нижнее меню: при обычном шрифте подписи читаются целиком', async () => {
        const { кнопки } = await менюПриМасштабе(100);

        const обрезаны = кнопки.filter((к) => к.обрезана).map((к) => к.имя);

        assert(обрезаны.length === 0, `подписи обрезаны: ${обрезаны.join(', ')}`);
    });

    /*
     * Таблица подходов в итогах шире карточки: «×» торчала полоской у края, и
     * до неё можно было дойти только свайпом без подсказки.
     */
    for (const ширина of [360, 375]) {
        for (const kind of ['weight', 'reps']) {
            it(`итоги на ${ширина}: таблица подходов (${kind}) помещается в карточку`, async () => {
                const e = await seed({ name: 'Подтягивания', kind });
                const w = await workout(e, [[12, 60], [10, 62.5], [8, 65]]);

                const { тесно, впритык } = await наТелефоне(await summary.render([w.id]), ширина, ШИРОКИЙ);

                assert(тесно.length === 0, 'таблице тесно: ' + тесно.join('; '));
                assert(впритык.length === 0, 'таблица впритык, в запасном шрифте не влезет: ' + впритык.join('; '));
            });
        }

        // Самый широкий случай: у подходов записаны и повторения, и вес, и время
        it(`итоги на ${ширина}: таблица с тремя величинами помещается в карточку`, async () => {
            const e = await seed({ name: 'Подтягивания', kind: 'reps' });
            const w = await workout(e, [[12, 60], [10, 62.5]]);

            for (const подход of await dbService.listSets(w.id)) {
                await dbService.updateSet(подход.id, { duration: 95 });
            }

            const { тесно, впритык } = await наТелефоне(await summary.render([w.id]), ширина, ШИРОКИЙ);

            assert(тесно.length === 0, 'таблице тесно: ' + тесно.join('; '));
            assert(впритык.length === 0, 'таблица впритык, в запасном шрифте не влезет: ' + впритык.join('; '));
        });
    }

    /*
     * Кнопка в строке меньше пальца, а область нажатия — выше: она задана
     * псевдоэлементом. Размер псевдоэлемента браузер отдаёт тем же
     * вычисленным стилем, что и у обычного.
     *
     * В высоту область доходит до сорока четырёх, в ширину — только до
     * половины зазора к соседней кнопке: наружу, к краю ячейки, ей идти
     * нельзя, иначе у таблицы появляется своя прокрутка.
     */
    it('итоги: правка и удаление подхода нажимаются с запасом, область не ниже 44 точек', async () => {
        const e = await seed({ name: 'Подтягивания', kind: 'weight' });
        const w = await workout(e, [[12, 60], [10, 62.5]]);

        await наТелефоне(await summary.render([w.id]));

        const док = await докРамы();
        const кнопки = [...док.querySelectorAll('td.cell-tools .icon-btn')];

        assert(кнопки.length >= 2, 'кнопки правки и удаления есть в каждой строке');

        for (const к of кнопки) {
            const вид = к.getBoundingClientRect();
            const область = док.defaultView.getComputedStyle(к, '::after');

            const ширина = parseFloat(область.width);
            const высота = parseFloat(область.height);

            assert(высота >= 44, `область нажатия ${ширина}×${высота}: ниже 44`);
            assert(ширина >= вид.width, `область нажатия ${ширина} уже самой кнопки ${вид.width}`);
        }

        // Соседние области не заходят друг на друга: промахнуться на удаление нельзя
        const [первая, вторая] = кнопки.map((к) => к.getBoundingClientRect());
        const зазор = вторая.left - первая.right;

        assert(зазор >= 12, `между кнопками ${Math.round(зазор)} точек, а области шире кнопок на 12`);
    });

    /*
     * Календарь: первая ступень отличалась от пустой клетки в 1,12 раза, и
     * зарядка на четыре подхода выглядела днём без занятий.
     */
    it('календарь: ступени различимы между собой и от пустого дня', async () => {
        await наТелефоне(`
            <div class="cal-cell" id="c0">1</div>
            <div class="cal-cell is-l1" id="c1">2</div>
            <div class="cal-cell is-l2" id="c2">3</div>
            <div class="cal-cell is-l3" id="c3">4</div>
            <div class="cal-cell is-l4" id="c4">5</div>`);

        const док = await докРамы();
        const фон = (id) => док.defaultView.getComputedStyle(док.getElementById(id)).backgroundColor;

        for (let i = 1; i <= 4; i++) {
            const отношение = контраст(фон(`c${i}`), фон(`c${i - 1}`));

            assert(отношение >= 1.4, `ступень ${i} отличается от ступени ${i - 1} лишь в ${отношение.toFixed(2)} раза`);
        }
    });

    it('календарь: число в клетке читается на любой ступени', async () => {
        await наТелефоне(`
            <div class="cal-cell is-l1" id="c1">2</div>
            <div class="cal-cell is-l2" id="c2">3</div>
            <div class="cal-cell is-l3" id="c3">4</div>
            <div class="cal-cell is-l4" id="c4">5</div>`);

        const док = await докРамы();

        for (let i = 1; i <= 4; i++) {
            const стили = док.defaultView.getComputedStyle(док.getElementById(`c${i}`));
            const отношение = контраст(стили.color, стили.backgroundColor);

            assert(отношение >= 4.5, `на ступени ${i} число читается с контрастом ${отношение.toFixed(2)}`);
        }
    });

    /*
     * Граница поля ввода — часть того, что отличает поле от фона (WCAG 1.4.11,
     * три к одному). Прежняя границы почти не было видно: 1,27.
     */
    it('поле ввода: граница видна на карточке', async () => {
        const html = '<div class="card" id="к"><input type="text" id="п"></div>';
        const граница = await стиль(html, '#п', 'borderTopColor');

        const док = await докРамы();
        const фон = док.defaultView.getComputedStyle(док.getElementById('к')).backgroundColor;

        const отношение = контраст(граница, фон);

        assert(отношение >= 3, `граница поля к фону карточки: ${отношение.toFixed(2)}`);
    });

    /*
     * Подсказка в поле — серый цвет самого браузера, #757575: на фоне поля
     * это 3,54 при нужных 4,5 (ОФ-08, Р-260). Подсказка стоит там, где человек
     * решает, что писать, и читать её надо без напряжения.
     */
    it('подсказка в поле читается: контраст не меньше 4,5', async () => {
        await наТелефоне('<div class="card"><input type="text" id="п" placeholder="например, 85"></div>');

        const док = await докРамы();
        const поле = док.getElementById('п');
        const окно = док.defaultView;

        const подсказка = окно.getComputedStyle(поле, '::placeholder').color;
        const фон = окно.getComputedStyle(поле).backgroundColor;
        const отношение = контраст(подсказка, фон);

        assert(отношение >= 4.5, `подсказка ${подсказка} на ${фон}: ${отношение.toFixed(2)}`);
    });

    /*
     * Цель нажатия — не меньше 44 точек: чипы стояли над «Выполнено» и были
     * по 36.
     */
    it('чип: цель нажатия не меньше 44 точек', async () => {
        await наТелефоне('<button class="chip" id="ч">почти отказ</button>');

        const док = await докРамы();
        const { height } = док.getElementById('ч').getBoundingClientRect();

        assert(height >= 44, `чип ${Math.round(height)} точек высотой`);
    });

    it('подписи в стилях не мельче 12 точек', async () => {
        const css = await (await fetch(new URL('../css/style.css', location.href).href, { cache: 'no-store' })).text();

        const мелкие = [...css.matchAll(/font-size:\s*(0\.(?:[0-6]\d*|7(?:[0-4]\d*)?)rem|(?:[0-9]|1[01])px)/g)]
            .map((m) => m[1]);

        assert(мелкие.length === 0, `мельче 12 точек: ${[...new Set(мелкие)].join(', ')}`);
    });

    /*
     * Имя ориентира читалка с экрана произносит голосом языка страницы
     * (ДОС-15, Р-260). Русская подпись меню при языке en или de звучала
     * бы английским голосом по буквам.
     */
    it('подпись меню для чтеца с экрана переводится вместе с языком', async () => {
        const страница = await (await fetch(new URL('../index.html', location.href).href, { cache: 'no-store' })).text();
        const меню = страница.match(/<nav class="nav"[^>]*>/)[0];

        assert(меню.includes('data-t-aria'), 'в index.html меню помечено на перевод подписи');

        const узел = document.createElement('nav');

        узел.setAttribute('data-t-aria', '');
        узел.setAttribute('aria-label', 'Разделы приложения');
        document.body.appendChild(узел);

        const было = i18n.setting;

        try {
            i18n.set('en');
            app.translateStatic();
            assert(узел.getAttribute('aria-label') === 'App sections', `en: «${узел.getAttribute('aria-label')}»`);

            i18n.set('de');
            app.translateStatic();
            assert(!/[А-Яа-я]/.test(узел.getAttribute('aria-label')), `de: «${узел.getAttribute('aria-label')}»`);

            i18n.set('ru');
            app.translateStatic();
            assert(узел.getAttribute('aria-label') === 'Разделы приложения', 'по-русски — исходная подпись');
        } finally {
            i18n.set(было);
            узел.remove();
        }
    });

    /*
     * Выбранный вариант (ДОС-04, Р-260): класс `is-active` виден глазом, но не
     * чтецу с экрана — для него кнопка «Нагрузка» и та же кнопка выбранная
     * звучат одинаково. Выбранность названа и атрибутом.
     */
    it('выбранный вариант назван атрибутом, а не только классом', async () => {
        await workout(await seed(), [[10, 60]]);

        const узел = document.createElement('div');

        узел.innerHTML = await recordsScreen.render();

        const варианты = [...узел.querySelectorAll('[data-action="prs-sort"]')];

        assert(варианты.length >= 2, 'вариантов сортировки несколько');

        for (const в of варианты) {
            const выбран = в.classList.contains('is-active');

            assert(в.getAttribute('aria-pressed') === String(выбран),
                `«${в.textContent.trim()}»: класс ${выбран}, атрибут «${в.getAttribute('aria-pressed')}»`);
        }

        assert(варианты.filter((в) => в.getAttribute('aria-pressed') === 'true').length === 1,
            'выбран ровно один');
    });

    it('переключатель «Список / Календарь» — текущая страница, а не нажатая кнопка', async () => {
        await workout(await seed(), [[10, 60]]);

        const узел = document.createElement('div');

        узел.innerHTML = await history.render();

        const текущая = узел.querySelector('.chip.is-active[data-action="nav"]');

        assert(текущая, 'текущая вкладка есть');
        assert(текущая.getAttribute('aria-current') === 'page', 'названа текущей страницей');
    });

    it('в коде ни один выбираемый вариант не набран только классом', async () => {
        const без = [];

        for (const { path, code } of await sources()) {
            const теги = code.match(/<button[^>]*class="(?:chip|opt) \$\{[^}]*'(?:is-active|is-on)'[^}]*\}"[^>]*>/g) || [];

            for (const тег of теги) {
                if (!/aria-pressed/.test(тег)) без.push(`${path}: ${тег.replace(/\s+/g, ' ').slice(0, 90)}`);
            }
        }

        assert(без.length === 0, `выбор только классом — ${без.length}:\n${без.join('\n')}`);
    });

    it('рама убрана', () => {
        опустить();
    });
});
