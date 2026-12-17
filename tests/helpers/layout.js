/**
 * Замер вёрстки на ширине телефона (§45, Р-182).
 *
 * Остальные проверки экранов смотрят на разметку: есть ли кнопка, то ли
 * число. Разметка при этом бывает совершенно правильной, а экран — сломанным:
 * заметка в полсотни слов вылезает из карточки, распирает прокрутку каркаса,
 * и всё окно начинает ездить вбок за пальцем. В строке разметки этого не
 * видно вообще ничем.
 *
 * Поэтому здесь экран показывается по-настоящему: в отдельном окне шириной с
 * телефон, с тем же самым `css/style.css` и тем же каркасом, что и в
 * приложении. И спрашивается одно — не торчит ли что-нибудь за край.
 *
 * Окно одно на все замеры: поднять раму со стилями стоит дороже, чем сам
 * замер, а замеров десятки.
 */

/** Ширина, на которой меряем. Айфон SE — самый узкий из живых. */
export const ТЕЛЕФОН = 375;

/**
 * Насколько запасной шрифт на устройстве может оказаться шире проверочного.
 *
 * Проверочный — Verdana, а там, где её нет (бегунок CI), DejaVu Sans, и он
 * сам на шесть процентов шире Verdana. Поэтому запас нужен только при Verdana:
 * в DejaVu самый широкий случай уже измерен, и множить его ещё раз значило бы
 * требовать невозможного.
 */
const ЗАПАС_ПРИ_VERDANA = 1.06;

function запасШрифта() {
    const холст = document.createElement('canvas').getContext('2d');

    холст.font = '16px monospace';

    const без = холст.measureText('Повторения Подход').width;

    холст.font = '16px Verdana, monospace';

    return холст.measureText('Повторения Подход').width === без ? 1 : ЗАПАС_ПРИ_VERDANA;
}

let рама = null;
let готова = null;

/**
 * Рама с настоящими стилями и каркасом приложения.
 *
 * Стили кладутся внутрь строкой, а не ссылкой, и это важно. Ссылка грузится
 * своим чередом, и ждать её пришлось бы таймером — а в свёрнутой вкладке
 * браузер растягивает таймеры до секунды, и прогон вставал бы намертво там,
 * где проверок больше десятка. Ни `requestAnimationFrame` по той же причине:
 * в невидимой вкладке он не срабатывает вовсе.
 */
function поднять() {
    if (готова) return готова;

    готова = (async () => {
        const адрес = new URL('../css/style.css', location.href).href;
        const css = await (await fetch(адрес, { cache: 'no-store' })).text();

        рама = document.createElement('iframe');

        рама.width = String(ТЕЛЕФОН);
        рама.height = '812';

        // Убрана с глаз, но не `display: none`: у скрытой рамы нет разметки
        // вовсе, и все замеры вернули бы нули
        рама.style.cssText = 'position:fixed;left:-9999px;top:0;border:0;';

        рама.srcdoc = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8">
            <style>${css}</style>
            </head><body><div class="shell">
            <div class="content" tabindex="0"><main id="screen" class="screen"></main></div>
            </div></body></html>`;

        await new Promise((resolve) => {
            рама.addEventListener('load', resolve, { once: true });
            document.body.appendChild(рама);
        });

        return рама;
    })();

    return готова;
}

/**
 * Показать разметку экрана и померить, что торчит за край.
 *
 * Возвращает { лишку, торчат, вразнобой } — на сколько точек содержимое шире
 * окна, кто именно виноват и в каких рядах поля разной высоты.
 *
 * Ждать после вставки нечего: `getBoundingClientRect` сам заставляет браузер
 * посчитать разметку, а своих шрифтов у приложения нет — системные готовы
 * сразу, и мерить после них нечего.
 */
export async function наТелефоне(html, ширина = ТЕЛЕФОН, шрифт = '') {
    await поднять();

    // Ширина — свойство рамы, и она одна на все замеры: возвращаем на место
    рама.width = String(ширина);

    const док = рама.contentWindow.document;

    // Шрифт — тоже свойство рамы: тесное в широком шрифте тесно и в узком, наоборот не бывает
    док.body.style.fontFamily = шрифт;

    const экран = док.getElementById('screen');
    экран.innerHTML = String(html);

    /*
     * Свёрнутое разворачивается перед замером (Р-197).
     *
     * Свёрнутый `<details>` не рисуется вовсе, и замер по нему отчитывался
     * об успехе, ничего не померив. Ровно там и сидел живой дефект: список
     * привезённого с часов лежит под «Что привезено», и название занятия
     * длиной в шестьдесят знаков распирало каркас только в развёрнутом виде.
     *
     * Свёрнутое — это спрятанное, а не отсутствующее: человек его откроет.
     */
    for (const узел of экран.querySelectorAll('details')) узел.open = true;

    const каркас = док.querySelector('.content');
    const край = каркас.getBoundingClientRect().right;

    const торчат = [...экран.querySelectorAll('*')]
        .filter((el) => el.getBoundingClientRect().right > край + 1)
        .map((el) => {
            const имя = el.className
                ? `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`
                : el.tagName.toLowerCase();

            return `${имя} («${el.textContent.trim().slice(0, 30)}»)`;
        });

    /*
     * Поля одного ряда — одной высоты (Р-187).
     *
     * Родной список выше поля ввода, и рядом они стоят вразнобой: в «Кто вы»
     * пол выбирают списком, а год и рост набирают, и одно окно выпирало.
     * Глазом это видно сразу, в разметке — ничем.
     */
    const вразнобой = [];

    for (const ряд of экран.querySelectorAll('.plan-row-fields')) {
        const высоты = [...ряд.querySelectorAll('input, select')]
            .filter((el) => !['checkbox', 'range', 'file'].includes(el.type))
            .map((el) => Math.round(el.getBoundingClientRect().height));

        if (new Set(высоты).size > 1) вразнобой.push(высоты.join(', '));
    }

    /*
     * Таблица, которой тесно в своей прокрутке (Р-260).
     *
     * Журнал подходов лежит в `.table-scroll`, и когда он шире карточки, в
     * ней появляется горизонтальная прокрутка: красная «×» удаления торчит
     * полоской у края, а дойти до неё можно только свайпом без подсказки. На
     * каркас это не влияет, и замер `лишку` о таком молчит.
     */
    const тесно = [...экран.querySelectorAll('.table-scroll')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => `${el.scrollWidth} в ${el.clientWidth} (колонки: ${[...el.querySelectorAll('th')]
            .map((th) => Math.round(th.getBoundingClientRect().width)).join(' + ')})`);

    /*
     * Таблица впритык (Р-260).
     *
     * Влезть сейчас мало: ширина колонок зависит от шрифта, и таблица, едва
     * поместившаяся в одном, в другом вылезает. На бегунке CI запасной шрифт на
     * шесть процентов шире Verdana, и журнал в 308 точек стал там 327 при 318
     * в карточке. Естественная ширина (как если бы места было сколько угодно)
     * должна влезать с запасом в эти шесть процентов.
     */
    const впритык = [...экран.querySelectorAll('.table-scroll')].flatMap((el) => {
        const таблица = el.querySelector('table');

        if (!таблица) return [];

        const было = таблица.style.width;

        таблица.style.width = 'max-content';

        const естественная = таблица.offsetWidth;

        таблица.style.width = было;

        const запас = запасШрифта();

        return естественная * запас > el.clientWidth
            ? [`${естественная} × ${запас} при ${el.clientWidth}`]
            : [];
    });

    /*
     * Ячейка таблицы «Месяца», в которой число переехало на вторую строку (Р-272).
     *
     * Таблица не выходит за край — ширина колонок у неё одна, — и замер `лишку` о ней
     * молчит. А «✓ 2 из 2» в колонке недели тем временем ломалось на «✓ 2 из» и «2»: число
     * разорвано, и столбец перестаёт читаться сверху вниз. Подпись строки слева переносить
     * можно, цифры и отметки — нет.
     */
    const переносы = [...экран.querySelectorAll('.month-table tbody td, .month-table thead th:not(:first-child)')]
        .filter((ячейка) => {
            const диапазон = док.createRange();

            диапазон.selectNodeContents(ячейка);

            return new Set([...диапазон.getClientRects()].map((r) => Math.round(r.top))).size > 1;
        })
        .map((ячейка) => `«${ячейка.textContent.replace(/\s+/g, ' ').trim()}»`);

    /*
     * Кнопки и ряды кнопок столбиком, между которыми меньше восьми точек (Р-272).
     *
     * Соседи в одной колонке: следующий стоит ниже предыдущего целиком. Ряд `row-links`
     * отдаёт нижний отступ кнопкам и ставит между ними четыре точки; две широкие кнопки
     * в нём слипались, а переключатель периода упирался в нижнюю.
     */
    const слиплись = [];

    for (const родитель of [экран, ...экран.querySelectorAll('*')]) {
        const дети = [...родитель.children].filter((el) => el.matches('.btn, .chips, .row-links'));

        for (let i = 1; i < дети.length; i++) {
            const выше = дети[i - 1].getBoundingClientRect();
            const ниже = дети[i].getBoundingClientRect();

            if (ниже.top >= выше.bottom - 1 && ниже.top - выше.bottom < 8) {
                слиплись.push(`${дети[i - 1].textContent.replace(/\s+/g, ' ').trim().slice(0, 24)} → ${дети[i].textContent.replace(/\s+/g, ' ').trim().slice(0, 24)}: ${Math.round(ниже.top - выше.bottom)}`);
            }
        }
    }

    return {
        лишку: Math.max(0, каркас.scrollWidth - каркас.clientWidth),
        вразнобой,
        тесно,
        впритык,
        переносы,
        слиплись,

        // Повторы убраны: у вылезшей кнопки торчат и все её потомки, и список
        // из десяти строк об одной ошибке читать нельзя
        торчат: [...new Set(торчат)].slice(0, 6)
    };
}

/** Проверить, что рама вообще меряет: без этого она о любой вёрстке молчит. */
export async function самопроверка() {
    return наТелефоне('<div style="width: 900px; height: 20px">нарочно широкий</div>');
}

/**
 * Нижнее меню при крупном шрифте (Р-260).
 *
 * Меню лежит не в экране, а в каркасе страницы, поэтому берётся из настоящего
 * `index.html`: свою разметку в проверке можно подогнать под вёрстку, а
 * вёрстку — под неё, и обе будут в порядке, а в приложении окажется иначе.
 *
 * Масштаб — это размер шрифта корня в процентах, как при крупном шрифте в
 * настройках телефона (Р-112): всё в `rem` растёт вместе с ним.
 */
export async function менюПриМасштабе(масштаб, ширина = 360) {
    const css = await (await fetch(new URL('../css/style.css', location.href).href, { cache: 'no-store' })).text();
    const страница = await (await fetch(new URL('../index.html', location.href).href, { cache: 'no-store' })).text();
    const меню = страница.match(/<nav class="nav"[\s\S]*?<\/nav>/)[0];

    const окно = document.createElement('iframe');

    окно.width = String(ширина);
    окно.height = '800';
    окно.style.cssText = 'position:fixed;left:-9999px;top:0;border:0;';

    окно.srcdoc = `<!DOCTYPE html><html lang="ru" style="font-size:${масштаб}%"><head><meta charset="UTF-8">
        <style>${css}</style></head><body><div class="shell">${меню}</div></body></html>`;

    await new Promise((resolve) => {
        окно.addEventListener('load', resolve, { once: true });
        document.body.appendChild(окно);
    });

    const док = окно.contentWindow.document;

    const кнопки = [...док.querySelectorAll('.nav-btn')].map((кнопка) => {
        const { left, right, width } = кнопка.getBoundingClientRect();
        const подпись = кнопка.querySelector('span');

        return {
            имя: подпись.textContent.trim(),
            left,
            right,
            width,
            обрезана: подпись.scrollWidth > подпись.clientWidth + 1
        };
    });

    окно.remove();

    return { ширина, кнопки };
}

/** Документ рамы: для замеров, которым нужно потрогать каркас самому. */
export async function докРамы() {
    await поднять();
    return рама.contentWindow.document;
}

/** Убрать раму: держать её после набора незачем. */
export function опустить() {
    рама?.remove();
    рама = null;
    готова = null;
}


/**
 * Каркас на ширине компьютера с боковой колонкой (Р-271).
 *
 * Каркас берётся из настоящего `index.html`, как у меню выше: своей разметкой колонку
 * можно подогнать под вёрстку, а вёрстку — под неё, и в приложении окажется иначе. Экран
 * и колонка подставляются так же, как это делает приложение: разметка внутрь, а
 * каркасу — класс `has-side`, когда колонка есть.
 *
 * Возвращает ширины и края того, что должно остаться на месте: основной колонки (её
 * ширину не трогаем) и самой боковой, и сколько содержимого торчит за окно.
 */
export async function наШироком({ экран = '', колонка = '', ширина = 1500, класс = true } = {}) {
    const css = await (await fetch(new URL('../css/style.css', location.href).href, { cache: 'no-store' })).text();
    const страница = await (await fetch(new URL('../index.html', location.href).href, { cache: 'no-store' })).text();
    const каркас = страница.match(/<div class="shell">[\s\S]*?(?=<div id="dialog-root">)/)[0];

    const окно = document.createElement('iframe');

    окно.width = String(ширина);
    окно.height = '900';
    окно.style.cssText = 'position:fixed;left:-9999px;top:0;border:0;';

    окно.srcdoc = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8">
        <style>${css}</style></head><body>${каркас}</body></html>`;

    await new Promise((resolve) => {
        окно.addEventListener('load', resolve, { once: true });
        document.body.appendChild(окно);
    });

    const док = окно.contentWindow.document;
    const место = док.getElementById('screen');
    const бок = док.getElementById('side');
    const поле = док.querySelector('.content');

    место.innerHTML = String(экран);

    if (колонка) {
        бок.innerHTML = String(колонка);
        бок.hidden = false;
        if (класс) поле.classList.add('has-side');
    }

    for (const узел of док.querySelectorAll('#screen details, #side details')) узел.open = true;

    const сверху = () => бок.getBoundingClientRect().top - поле.getBoundingClientRect().top;
    const доПрокрутки = сверху();

    // Прокручивается каркас, а не страница (Р-70): колонка, что липнет к краю, остаётся на месте
    поле.scrollTop = 500;

    const послеПрокрутки = сверху();
    const прокручено = поле.scrollTop;

    поле.scrollTop = 0;

    const рамка = (el) => {
        const { left, right, width, top, height } = el.getBoundingClientRect();
        return { left, right, width, top, height };
    };

    const итог = {
        экран: рамка(место),
        колонка: рамка(бок),
        колонкаВидна: окно.contentWindow.getComputedStyle(бок).display !== 'none',
        колонкаСверху: { до: Math.round(доПрокрутки), после: Math.round(послеПрокрутки) },
        прокручено,
        поле: рамка(поле),
        лишку: Math.max(0, поле.scrollWidth - поле.clientWidth),
        // Таблице тесно в своей прокрутке — как `тесно` у телефона (Р-260)
        тесноВКолонке: [...бок.querySelectorAll('.month-scroll, .table-scroll')]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => `${el.scrollWidth} в ${el.clientWidth}`),
        торчатВКолонке: [...бок.querySelectorAll('*')]
            .filter((el) => el.getBoundingClientRect().right > бок.getBoundingClientRect().right + 1)
            .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`)
            .slice(0, 6)
    };

    окно.remove();

    return итог;
}
