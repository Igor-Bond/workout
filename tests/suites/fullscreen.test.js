/**
 * Полноэкранный режим (§31 ТЗ).
 *
 * Настоящий полный экран браузер выдаёт только по действию пользователя, и
 * в проверках его не получить. Проверяется то, что от этого не зависит:
 * режим включается по настройке, а не сам по себе, и молча уживается с
 * браузером, который его не умеет, — на iPhone это обычное дело.
 */

import { describe, it, equal, assert } from '../runner.js';
import { fullscreen } from '../../js/core/fullscreen.js';
import { config } from '../../js/config.js';
import { PREFIX } from '../../js/core/prefix.js';
import { press, screen, text } from '../helpers/dom.js';

// Действие «выйти сейчас» живёт в профиле; без импорта его некому
// зарегистрировать, и нажатие ушло бы в пустоту
import { profile } from '../../js/modules/profile.js';

/** Подменяет то, чем пользуется модуль, и возвращает способ всё вернуть. */
function stub({ supported = true, fails = false } = {}) {
    const root = document.documentElement;

    const realRequest = root.requestFullscreen;
    const realExit = document.exitFullscreen;
    const realElement = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement');

    let active = null;
    const calls = { enter: 0, exit: 0 };

    if (supported) {
        root.requestFullscreen = async () => {
            calls.enter += 1;
            if (fails) throw new Error('отказано без действия пользователя');
            active = root;
        };
    } else {
        root.requestFullscreen = undefined;
    }

    document.exitFullscreen = async () => { calls.exit += 1; active = null; };
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active });

    return {
        calls,

        /** Браузер вышел из режима сам — так это выглядит после Esc. */
        leave() { active = null; },

        restore() {
            root.requestFullscreen = realRequest;
            document.exitFullscreen = realExit;
            delete document.fullscreenElement;
            if (realElement) Object.defineProperty(Document.prototype, 'fullscreenElement', realElement);
        }
    };
}

describe('Полноэкранный режим', () => {

    it('браузер без поддержки не ломает ничего', async () => {
        const s = stub({ supported: false });

        try {
            equal(fullscreen.supported, false);
            equal(await fullscreen.enter(), false, 'отсутствие поддержки — не ошибка');
            equal(fullscreen.wanted, false, 'просить нечего, даже если настройка включена');
        } finally {
            s.restore();
        }
    });

    it('включается и выключается', async () => {
        const s = stub();

        try {
            equal(await fullscreen.enter(), true);
            equal(fullscreen.active, true);

            await fullscreen.exit();
            equal(fullscreen.active, false);
            equal(s.calls.exit, 1);
        } finally {
            s.restore();
        }
    });

    /*
     * Браузер отказывает, когда вызов не связан с действием пользователя.
     * Это штатный случай, а не поломка: приложение перерисовывается и без
     * нажатий, и падать на каждой перерисовке оно не должно.
     */
    it('отказ браузера не роняет приложение', async () => {
        const s = stub({ fails: true });

        try {
            equal(await fullscreen.enter(), false);
            equal(fullscreen.active, false);
        } finally {
            s.restore();
        }
    });

    it('без настройки не включается сам', async () => {
        const s = stub();
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', false);
            equal(await fullscreen.enterIfWanted(), false);
            equal(s.calls.enter, 0, 'прятать системные панели без спроса нельзя');

            config.set('fullscreen', true);
            equal(await fullscreen.enterIfWanted(), true);
            equal(s.calls.enter, 1);
        } finally {
            config.set('fullscreen', было);
            s.restore();
        }
    });

    it('повторный вход лишнего запроса не делает', async () => {
        const s = stub();

        try {
            await fullscreen.enter();
            await fullscreen.enter();

            equal(s.calls.enter, 1);
        } finally {
            await fullscreen.exit();
            s.restore();
        }
    });

    it('выход из выключенного режима ничего не трогает', async () => {
        const s = stub();

        try {
            await fullscreen.exit();
            equal(s.calls.exit, 0);
        } finally {
            s.restore();
        }
    });
});

describe('Полный экран при запуске', () => {

    /*
     * Само по себе приложение в полный экран не пустят: браузер требует
     * действия пользователя, а при запуске его ещё не было. Первое касание —
     * самый ранний момент, когда это законно.
     */
    it('включается на первом касании', async () => {
        const s = stub();
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', true);
            fullscreen.watch();

            document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 30));

            equal(s.calls.enter, 1);
        } finally {
            config.set('fullscreen', было);
            await fullscreen.exit();
            s.restore();
        }
    });

    /*
     * Режим слетает сам: от переключения на другое приложение, от
     * системного окна, от возврата по кнопке «назад». Поэтому его
     * возвращает любое следующее касание, а не только первое.
     */
    it('слетевший режим возвращается следующим касанием', async () => {
        const s = stub();
        const было = config.get('fullscreen');
        const касание = async () => {
            document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 20));
        };

        try {
            config.set('fullscreen', true);
            fullscreen.watch();

            await касание();
            equal(s.calls.enter, 1);

            // Пока режим держится, лишних запросов нет
            await касание();
            equal(s.calls.enter, 1, 'повторять уже включённое незачем');

            // Так режим слетает сам: другое приложение, системное окно,
            // кнопка «назад»
            await fullscreen.exit();
            await касание();

            equal(s.calls.enter, 2, 'вернуть его должно первое же касание');
        } finally {
            config.set('fullscreen', было);
            await fullscreen.exit();
            s.restore();
        }
    });

    it('с выключенной настройкой касание ничего не включает', async () => {
        const s = stub();
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', false);
            fullscreen.watch();

            document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 30));

            equal(s.calls.enter, 0);
        } finally {
            config.set('fullscreen', было);
            s.restore();
        }
    });
});

/*
 * Полный экран из манифеста (§31).
 *
 * Просить его у браузера нужно не всегда: `display: fullscreen` разворачивает
 * приложение сам, с первого запуска и без касания. Запрашивать поверх этого
 * нечего, и настройка в профиле там ни при чём.
 */
describe('Полный экран из манифеста', () => {

    /** Подменяет ответ на вопрос о режиме отображения. */
    function mode(value) {
        const real = window.matchMedia;

        window.matchMedia = (query) => (
            query.includes('display-mode')
                ? { matches: query.includes(value), media: query }
                : real.call(window, query)
        );

        return () => { window.matchMedia = real; };
    }

    it('видно, что система уже развернула приложение', () => {
        const restore = mode('fullscreen');

        try {
            equal(fullscreen.byManifest, true);
        } finally {
            restore();
        }
    });

    it('в таком режиме у браузера ничего не просим', () => {
        const s = stub();
        const restore = mode('fullscreen');
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', true);
            equal(fullscreen.wanted, false, 'просить нечего — режим уже есть');
        } finally {
            config.set('fullscreen', было);
            restore();
            s.restore();
        }
    });

    it('в оконном режиме просить по-прежнему надо', () => {
        const restore = mode('standalone');
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', true);
            equal(fullscreen.byManifest, false);
        } finally {
            config.set('fullscreen', было);
            restore();
        }
    });
});

/**
 * Значение по умолчанию и выход (§31).
 *
 * Полный экран задуман против системной панели навигации. На компьютере
 * такой панели нет, зато окно во весь экран прячет вкладки и панель задач,
 * а приложение там обычно одно из нескольких открытых.
 */
describe('Полный экран на компьютере', () => {

    /** Подменяет вид указателя: палец или мышь. */
    function pointer(value) {
        const real = window.matchMedia;

        window.matchMedia = (query) => (
            query.includes('pointer')
                ? { matches: query.includes(value), media: query }
                : real.call(window, query)
        );

        return () => { window.matchMedia = real; };
    }

    it('с мышью по умолчанию выключен, с пальцем включён', () => {
        const было = localStorage.getItem(`${PREFIX}fullscreen`);
        localStorage.removeItem(`${PREFIX}fullscreen`);

        let restore = pointer('coarse');
        try {
            equal(config.get('fullscreen'), true, 'на телефоне режим нужен');
        } finally { restore(); }

        restore = pointer('fine');
        try {
            equal(config.get('fullscreen'), false, 'на компьютере прятать нечего');
        } finally {
            restore();
            if (было !== null) localStorage.setItem(`${PREFIX}fullscreen`, было);
        }
    });

    /*
     * Выход обязан выключать настройку.
     *
     * Пока она включена, любое касание возвращает режим — иначе он слетал бы
     * от каждого системного окна. Выход «на время» поэтому невозможен, и
     * кнопка в профиле выключает настройку явно.
     */
    it('после выхода режим не просится обратно', async () => {
        const s = stub();
        const было = localStorage.getItem(`${PREFIX}fullscreen`);

        try {
            config.set('fullscreen', true);
            await fullscreen.enter();
            equal(fullscreen.active, true);

            await press('fs-off');

            equal(config.get('fullscreen'), false, 'настройка выключена');
            equal(fullscreen.active, false, 'режим снят');
            equal(fullscreen.wanted, false, 'обратно не просится');
        } finally {
            if (было === null) localStorage.removeItem(`${PREFIX}fullscreen`); else localStorage.setItem(`${PREFIX}fullscreen`, было);
            s.restore();
        }
    });
});

/**
 * Из полного экрана должен быть выход (§31).
 *
 * Одно нажатие даёт два повода войти — сторож на pointerdown и сама кнопка
 * на click, — и оба они соревновались с выходом. Человек, включивший режим
 * на компьютере, оставался в нём: выключатель звал exit() раньше, чем
 * завершался вход, и полный экран возвращался сам собой.
 */
describe('Выход из полного экрана', () => {

    it('второй вход поверх начатого не запрашивается', async () => {
        const s = stub();

        try {
            const оба = await Promise.all([fullscreen.enter(), fullscreen.enter()]);

            equal(оба, [true, true], 'оба вызова считают, что вошли');
            equal(s.calls.enter, 1, 'у браузера спрошено один раз');
        } finally {
            await fullscreen.exit();
            s.restore();
        }
    });

    it('выход дожидается начатого входа', async () => {
        const s = stub();

        try {
            // Вход не ждём — ровно так и получается при одном нажатии:
            // сторож начал, обработчик кнопки уже выключает
            const вход = fullscreen.enter();
            await fullscreen.exit();
            await вход;

            equal(fullscreen.active, false, 'после выхода режим не должен вернуться');
            equal(s.calls.exit, 1, 'выход состоялся, а не прошёл впустую');
        } finally {
            s.restore();
        }
    });
});

/**
 * На компьютере Esc — это выход, а не помеха (§31).
 *
 * На телефоне режим слетает сам: от системного окна, от перехода в другое
 * приложение, от кнопки «назад», — и сторож обязан его возвращать. На
 * компьютере ничто не выводит из полного экрана, кроме самого человека, и
 * возврат следующим же кликом читается как сломанный выход: нажал Esc,
 * панели вернулись, ткнул мышью — и снова полный экран.
 */
describe('Выход с клавиатуры на компьютере', () => {

    /** Подменяет вид указателя: палец или мышь. */
    function pointer(value) {
        const real = window.matchMedia;

        window.matchMedia = (query) => (
            query.includes('pointer')
                ? { matches: query.includes(value), media: query }
                : real.call(window, query)
        );

        return () => { window.matchMedia = real; };
    }

    /** Браузер вышел из режима сам — так это выглядит после Esc. */
    function escape(s) {
        s.leave();
        document.dispatchEvent(new Event('fullscreenchange'));
    }

    it('с мышью выход выключает настройку', async () => {
        const s = stub();
        const restore = pointer('fine');
        const было = localStorage.getItem(`${PREFIX}fullscreen`);

        try {
            fullscreen.watch();
            config.set('fullscreen', true);
            await fullscreen.enter();

            escape(s);
            await new Promise((r) => setTimeout(r, 20));

            equal(config.get('fullscreen'), false, 'иначе следующий клик вернёт режим');
            equal(fullscreen.wanted, false);
        } finally {
            if (было === null) localStorage.removeItem(`${PREFIX}fullscreen`);
            else localStorage.setItem(`${PREFIX}fullscreen`, было);

            restore();
            s.restore();
        }
    });

    it('с пальцем настройка остаётся: режим слетел, а не выключен', async () => {
        const s = stub();
        const restore = pointer('coarse');
        const было = localStorage.getItem(`${PREFIX}fullscreen`);

        try {
            fullscreen.watch();
            config.set('fullscreen', true);
            await fullscreen.enter();

            escape(s);
            await new Promise((r) => setTimeout(r, 20));

            equal(config.get('fullscreen'), true, 'системное окно — не повод выключать режим');
        } finally {
            if (было === null) localStorage.removeItem(`${PREFIX}fullscreen`);
            else localStorage.setItem(`${PREFIX}fullscreen`, было);

            restore();
            s.restore();
        }
    });
});

/*
 * Окно приложения со своей строкой состояния (Р-240).
 *
 * Манифест просит `standalone`: строка состояния сверху на месте, и экран не
 * перестраивается на разблокировке, когда полосы то прячутся, то появляются.
 * Полный экран через браузер поверх такого окна по умолчанию не включается, но
 * остаётся выбором человека — он нужен тем, кому полосы мешают.
 */
describe('Полный экран и окно приложения', () => {
    /** Подменяет matchMedia: «да» отвечает только на названные запросы. */
    function режимы(...да) {
        const было = window.matchMedia;
        window.matchMedia = (q) => ({
            matches: да.includes(q), media: q, addEventListener() {}, removeEventListener() {}
        });
        return () => { window.matchMedia = было; };
    }

    /** Умолчание, а не выбор человека: сохранённое на время стирается. */
    function безВыбора() {
        const было = localStorage.getItem(`${PREFIX}fullscreen`);
        localStorage.removeItem(`${PREFIX}fullscreen`);
        return () => {
            if (было === null) localStorage.removeItem(`${PREFIX}fullscreen`);
            else localStorage.setItem(`${PREFIX}fullscreen`, было);
        };
    }

    it('на телефоне в браузере по умолчанию включён, а в окне приложения нет', () => {
        const вернуть = безВыбора();

        try {
            let снять = режимы('(pointer: coarse)', '(display-mode: browser)');
            equal(config.get('fullscreen'), true, 'вкладка браузера: как раньше');
            снять();

            снять = режимы('(pointer: coarse)', '(display-mode: standalone)');
            equal(config.get('fullscreen'), false, 'в окне со строкой состояния прятать её незачем');
            снять();
        } finally {
            вернуть();
        }
    });

    it('явный выбор человека сильнее умолчания', () => {
        const вернуть = безВыбора();
        const снять = режимы('(pointer: coarse)', '(display-mode: standalone)');

        try {
            config.set('fullscreen', true);
            equal(config.get('fullscreen'), true, 'включил сам — значит, так и надо');
        } finally {
            снять();
            вернуть();
        }
    });

    it('полный экран, включённый самим приложением, не принимается за решение манифеста', async () => {
        const s = stub();
        const снять = режимы('(display-mode: fullscreen)');

        try {
            equal(fullscreen.byManifest, true, 'система открыла приложение во весь экран сама');

            await fullscreen.enter();

            // Браузер и теперь отвечает «fullscreen», но решил это уже не манифест
            equal(fullscreen.byManifest, false,
                'иначе пропали бы выключатель и кнопка выхода — ровно когда они нужны');
        } finally {
            await fullscreen.exit();
            снять();
            s.restore();
        }
    });
});

describe('Цвета панелей в окне приложения (Р-242)', () => {
    /*
     * Нижняя панель красится по манифесту и на лету не меняется, строка
     * состояния идёт за <meta name="theme-color"> страницы. Два цвета разные
     * намеренно: «выровнять» их по привычке значило бы потерять чёрную панель.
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

describe('Полный экран в окне приложения на телефоне (Р-244)', () => {
    /** Подменяет matchMedia: «да» отвечает только на названные запросы. */
    function режимы(...да) {
        const было = window.matchMedia;
        window.matchMedia = (q) => ({
            matches: да.includes(q), media: q, addEventListener() {}, removeEventListener() {}
        });
        return () => { window.matchMedia = было; };
    }

    /*
     * Выбор, сохранённый до окна: на телефоне полный экран когда-то был
     * включён по умолчанию, и один щелчок по выключателю оставлял «включён»
     * в памяти навсегда. После каждой разблокировки такое приложение
     * возвращало полный экран первым касанием, и окно прыгало.
     */
    it('сохранённый выбор в окне на телефоне полный экран не включает', async () => {
        const s = stub();
        const снять = режимы('(pointer: coarse)', '(display-mode: standalone)');
        const было = config.get('fullscreen');

        try {
            config.set('fullscreen', true);
            equal(fullscreen.inWindow, true);
            equal(fullscreen.wanted, false, 'выбор остался от времён до окна');

            fullscreen.watch();
            document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 30));

            equal(s.calls.enter, 0, 'касание после разблокировки экран не перестраивает');
        } finally {
            config.set('fullscreen', было);
            снять();
            s.restore();
        }
    });

    /*
     * Окно приложения профиль не объясняет: человек выбрал его сам, и
     * абзац под строкой состояния был лишним (Р-244).
     */
    it('в окне профиль показывает режим одной строкой, без пояснений', async () => {
        const снять = режимы('(pointer: coarse)', '(display-mode: standalone)');

        try {
            const вид = text(await screen(profile));

            assert(вид.includes('в окне приложения'), 'строка состояния остаётся');
            assert(!вид.includes('Приложение открыто в окне'), 'пояснения под ней нет');
            assert(!вид.includes('Полноэкранный режим'), 'выключателя в окне нет');
        } finally {
            снять();
        }
    });

    it('во вкладке браузера и на компьютере окна приложения нет', () => {
        let снять = режимы('(pointer: coarse)', '(display-mode: browser)');
        equal(fullscreen.inWindow, false, 'во вкладке окна нет');
        снять();

        снять = режимы('(display-mode: standalone)');
        equal(fullscreen.inWindow, false, 'окно на компьютере: касания нет, возвращать нечего');
        снять();
    });
});
