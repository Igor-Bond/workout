/**
 * Сведения об экране (Р-239).
 *
 * Телефона с его версиями Android и Chrome в проверках нет, поэтому модулю
 * подсовывается окно с теми ответами, какие даёт настоящий телефон. Смотрим,
 * что цифры доходят до окошка без искажений и что отсутствие подробных данных
 * не ломает окно: у многих браузеров их нет вовсе.
 */

import { describe, it, equal, assert } from '../runner.js';
import { screenInfo, watchWindow, windowLog, paintProbe } from '../../js/core/screeninfo.js';
import { dialog } from '../../js/core/dialog.js';
import { press } from '../helpers/dom.js';

// Действие живёт в профиле; без импорта его некому зарегистрировать
import '../../js/modules/profile.js';

/** Окно, похожее на настоящее: свои размеры, режим и подробные данные браузера. */
function окно({ режим = 'standalone', подробно = null, вид = {}, ua = '' } = {}) {
    const realWin = window;
    return {
        navigator: {
            userAgent: ua,
            userAgentData: подробно && {
                platform: 'Android',
                getHighEntropyValues: async () => подробно
            }
        },
        document: realWin.document,
        matchMedia: (q) => ({
            matches: q === `(display-mode: ${режим})` || (q === '(prefers-color-scheme: dark)' && !!вид.тёмная)
        }),
        innerWidth: 412, innerHeight: 850,
        screen: { width: 412, height: 915 },
        devicePixelRatio: 2.625,
        visualViewport: { width: 412, height: 850 }
    };
}

describe('Сведения об экране', () => {
    it('доносит версии Android и Chrome и режим окна', async () => {
        const w = окно({
            режим: 'fullscreen',
            подробно: {
                platformVersion: '15.0.0', model: 'Pixel 9',
                fullVersionList: [{ brand: 'Not.A/Brand', version: '99.0.0.0' }, { brand: 'Google Chrome', version: '156.0.7400.12' }]
            }
        });
        const i = await screenInfo(w);

        equal(i.система, 'Android');
        equal(i.версияСистемы, '15.0.0');
        equal(i.модель, 'Pixel 9');
        equal(i.браузер, '156.0.7400.12', 'версия берётся у Chrome, а не у случайного бренда из списка');
        equal(i.режим, 'fullscreen');
    });

    it('без подробных данных берёт версию из строки браузера и не падает', async () => {
        const i = await screenInfo(окно({ ua: 'Mozilla/5.0 (Linux; Android 10; K) Chrome/139.0.0.0 Mobile Safari/537.36' }));

        equal(i.браузер, '139.0.0.0');
        equal(i.версияСистемы, '');
        equal(i.модель, '');
    });

    it('отказ браузера отдать подробные данные не ломает окно', async () => {
        const w = окно({ подробно: {} });
        w.navigator.userAgentData.getHighEntropyValues = async () => { throw new Error('запрещено'); };

        const i = await screenInfo(w);
        equal(i.версияСистемы, '');
    });

    it('считает, сколько экрана занято системой, и различает тему', async () => {
        const i = await screenInfo(окно({ вид: { тёмная: true } }));

        equal(i.занятоСистемой, 65, 'экран 915, окно 850 — 65 точек на строку состояния и нижнюю панель');
        equal(i.тёмная, true);
        equal(i.окно[1], 850);
        equal(i.масштаб, 2.625);
    });

    it('окно без вырезов даёт нулевые отступы, а не пустоту', async () => {
        const i = await screenInfo(окно());

        equal(i.отступСверху, 0);
        equal(i.отступСнизу, 0);
    });
});

describe('Окошко «Сведения об экране»', () => {
    it('открывается из профиля и показывает строки по одной', async () => {
        const былоAlert = dialog.alert;
        let показано = null;
        dialog.alert = async (окно) => { показано = окно; return true; };

        try {
            await press('screen-info');
        } finally {
            dialog.alert = былоAlert;
        }

        assert(показано, 'окно открылось');
        equal(показано.lines, true, 'строки не склеиваются в одну');
        assert(/\n/.test(показано.text), 'в тексте есть переносы');
        assert(/×/.test(показано.text), 'размеры окна и экрана показаны парами');
        assert(/Окно: \d+ × \d+/.test(показано.text), 'размер окна показан парой чисел');
    });

    it('окно со списком строк не склеивает их в одну', async () => {
        const root = document.getElementById('dialog-root');
        const ждём = dialog.alert({ title: 'Т', text: 'раз\nдва', lines: true });

        try {
            const текст = root.querySelector('.dialog-text');
            assert(текст.classList.contains('dialog-text-lines'), 'у текста есть признак списка строк');

            // Страница проверок стили приложения не подключает: смотрим само правило
            const css = await (await fetch('../css/style.css')).text();
            assert(/\.dialog-text-lines\s*\{[^}]*white-space:\s*pre-line/.test(css),
                'в стилях перенос строки остаётся переносом');
        } finally {
            root.querySelector('[data-value="true"]')?.click();
            await ждём;
        }
    });
});

describe('Журнал перемен окна', () => {
    /** Окно, которому можно «пошевелить» размер и видимость; документ настоящий лишь для замера отступов. */
    function подвижное() {
        const слушатели = new Map();
        const цель = (имя) => ({
            addEventListener: (e, h) => { слушатели.set(`${имя}:${e}`, h); },
            removeEventListener: (e) => { слушатели.delete(`${имя}:${e}`); }
        });
        const doc = {
            ...цель('doc'),
            visibilityState: 'visible',
            createElement: (t) => document.createElement(t),
            body: document.body,
            defaultView: window
        };
        const win = { ...цель('win'), document: doc, innerWidth: 360, innerHeight: 800, visualViewport: { ...цель('vv'), height: 800 } };
        return { win, doc, слушатели, сработало: (ключ) => слушатели.get(ключ)?.() };
    }

    /** Время идёт: записи, пришедшие чаще паузы, считаются одной. */
    async function пауза() { await new Promise((r) => setTimeout(r, 140)); }

    it('записывает старт, перемену размера и уход приложения в фон', async () => {
        const m = подвижное();
        const стоп = watchWindow(m.win);

        try {
            equal(windowLog().map((z) => z.событие), ['start']);

            m.win.innerHeight = 761;
            m.сработало('win:resize');
            await пауза();

            m.doc.visibilityState = 'hidden';
            m.сработало('doc:visibilitychange');

            const журнал = windowLog();
            equal(журнал.map((z) => z.событие), ['start', 'resize', 'hidden']);
            equal(журнал[1].окно, [360, 761], 'виден размер окна в момент перемены');
            equal(typeof журнал[1].сверху, 'number', 'и верхний отступ под вырез');
            equal(журнал[1].видимая, 800, 'и высота видимой области: расхождение с окном видно сразу');
            equal(журнал[1].вставка, 0, 'и на сколько приложение укоротило каркас');
        } finally {
            стоп();
        }
    });

    it('серия событий подряд — одна запись, а память ограничена', async () => {
        const m = подвижное();
        const стоп = watchWindow(m.win);

        try {
            for (let i = 0; i < 5; i += 1) m.сработало('win:resize');
            equal(windowLog().filter((z) => z.событие === 'resize').length, 1, 'пять подряд — одна');

            for (let i = 0; i < 14; i += 1) {
                await пауза();
                m.сработало('win:resize');
            }
            assert(windowLog().length <= 10, 'старые записи вытесняются');
        } finally {
            стоп();
        }
    });

    it('второй запуск ничего не удваивает, остановка стирает записи', () => {
        const m = подвижное();
        const стоп = watchWindow(m.win);

        equal(watchWindow(подвижное().win), стоп, 'уже идёт — новая запись не нужна');

        стоп();
        equal(windowLog(), []);
        equal(m.слушатели.size, 0, 'слушатели сняты');
    });
});

describe('Проба «чья полоска снизу»', () => {
    /** Страница с каркасом и цветом темы, чтобы пробе было что закрашивать. */
    function страница() {
        const meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        meta.setAttribute('content', '#14110f');
        document.head.appendChild(meta);

        const shell = document.createElement('div');
        shell.className = 'shell';
        document.body.appendChild(shell);

        return { meta, shell, убрать: () => { meta.remove(); shell.remove(); } };
    }

    it('сперва закрашивает страницу, потом чернит панель, потом возвращает всё как было', async () => {
        const p = страница();
        const былоRoot = document.documentElement.style.background;

        try {
            const ждём = paintProbe({ ms: 60 });

            equal(document.documentElement.style.background.length > 0, true, 'фон страницы закрашен');
            equal(p.shell.style.visibility, 'hidden', 'каркас убран, чтобы под ним был красный');
            equal(p.meta.getAttribute('content'), '#e00000', 'цвет темы тоже');

            await new Promise((r) => setTimeout(r, 90));

            equal(p.shell.style.visibility, '', 'второй шаг: страница снова обычная');
            equal(p.meta.getAttribute('content'), '#000000', 'второй шаг: панель чёрная');

            await ждём;

            equal(document.documentElement.style.background, былоRoot);
            equal(p.shell.style.visibility, '');
            equal(p.meta.getAttribute('content'), '#14110f', 'цвет темы вернулся прежним');
        } finally {
            p.убрать();
        }
    });

    it('кнопка в профиле спрашивает, прежде чем закрасить экран', async () => {
        const былоConfirm = dialog.confirm;
        let спросили = null;
        dialog.confirm = async (окно) => { спросили = окно; return false; };

        try {
            await press('edge-probe');
        } finally {
            dialog.confirm = былоConfirm;
        }

        assert(спросили, 'окно с вопросом открылось');
        assert(спросили.text.includes('семь секунд'), 'сказано, на сколько станет красным');
    });
});

describe('Цвета панелей в окне приложения (Р-242)', () => {
    /*
     * Нижняя панель красится по манифесту и на лету не меняется, строка
     * состояния идёт за <meta name="theme-color"> страницы. Два цвета разные
     * намеренно: «выровнять» их по привычке значило бы вернуть панели прежний
     * цвет и потерять пробу с чёрной панелью.
     */
    it('манифест чёрный, а строка состояния остаётся цвета страницы', async () => {
        const манифест = await (await fetch('../manifest.json')).json();
        const страница = await (await fetch('../index.html')).text();

        equal(манифест.theme_color, '#000000', 'панель навигации красится отсюда');
        equal(манифест.background_color, '#000000');
        assert(страница.includes('<meta name="theme-color" content="#14110f">'),
            'строка состояния идёт за цветом страницы, а не за манифестом');
    });
});
