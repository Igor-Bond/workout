/**
 * Политика безопасности и границы (П8, БЕЗ-03, БЕЗ-06, Р-259).
 *
 * Здесь не проверяется, что браузер исполняет политику: это дело браузера.
 * Проверяется то, что держится на нас: политика есть, она не размыта, список
 * адресов назван поимённо, страница не несёт встроенных скриптов, которые
 * политика всё равно бы отвергла (и приложение тогда молча не запустилось бы).
 */

import { describe, it, equal, assert } from '../runner.js';

const страница = await (await fetch('../index.html', { cache: 'no-store' })).text();
const сторож = await (await fetch('../boot-watch.js', { cache: 'no-store' })).text();
const правила = await (await fetch('../docs/firestore.rules', { cache: 'no-store' })).text();

/** Разобранная политика: директива → список источников. */
function политика() {
    const found = страница.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
    if (!found) return null;

    return Object.fromEntries(found[1].split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => {
            const [имя, ...источники] = d.split(/\s+/);
            return [имя, источники];
        }));
}

describe('Политика безопасности страницы', () => {

    it('задана метой в самом начале <head>', () => {
        assert(политика(), 'в index.html нет Content-Security-Policy');

        const политикаВ = страница.indexOf('Content-Security-Policy');
        const первыйСкрипт = страница.indexOf('<script');
        const первыйСтиль = страница.indexOf('<link rel="stylesheet"');

        assert(политикаВ < первыйСкрипт && политикаВ < первыйСтиль,
            'правило действует только на то, что разобрано после него');
    });

    it('по умолчанию — только свой источник', () => {
        equal(политика()['default-src'], ["'self'"]);
    });

    it('скрипты — свои и окно входа Google, без eval и без встроенных', () => {
        const скрипты = политика()['script-src'];

        equal([...скрипты].sort(), ["'self'", 'https://apis.google.com']);
        assert(!скрипты.includes("'unsafe-inline'") && !скрипты.includes("'unsafe-eval'"));
    });

    it('в index.html нет встроенных скриптов и обработчиков в атрибутах', () => {
        // Политика отвергла бы их, и приложение не запустилось бы
        const встроенные = [...страница.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].map((m) => m[0]);

        equal(встроенные, [], 'каждый <script> — с src');
        assert(!/\son[a-z]+\s*=/i.test(страница), 'обработчики onclick и подобные не нужны: действия делегируются');
    });

    it('отправлять данные можно только названным адресам', () => {
        equal([...политика()['connect-src']].sort(), [
            "'self'",
            'https://*.googleapis.com',
            'https://intervals.icu',
            'https://workout-tracker-456fc.firebaseapp.com'
        ]);
    });

    it('рамки — только вход Firebase и Google', () => {
        equal([...политика()['frame-src']].sort(), [
            'https://*.googleapis.com',
            'https://accounts.google.com',
            'https://workout-tracker-456fc.firebaseapp.com'
        ]);
    });

    it('плагины и подмена базового адреса закрыты', () => {
        equal(политика()['object-src'], ["'none'"]);
        equal(политика()['base-uri'], ["'self'"]);
        equal(политика()['form-action'], ["'self'"]);
    });

    it('ни одна директива не открыта всем', () => {
        for (const [имя, источники] of Object.entries(политика())) {
            assert(!источники.includes('*'), `${имя}: звёздочка открывает всем`);
            assert(!источники.includes('http:'), `${имя}: http: пускает незащищённое`);
        }
    });

    it('сторож запуска лежит файлом и подключён обычным скриптом до модуля', () => {
        const сторожем = страница.indexOf('<script src="boot-watch.js"></script>');
        const модулем = страница.indexOf('<script type="module" src="js/main.js"></script>');

        assert(сторожем > 0 && модулем > сторожем, 'сторож стоит до модуля: он обязан сработать, если модуль упал');
    });
});

describe('Чужая рамка', () => {

    it('страница узнаёт, что её встроили в окно чужого сайта, и прячется', () => {
        assert(сторож.includes('window.top !== window.self'), 'проверка рамки на месте');
        assert(сторож.includes('window.top.location.href'), 'чужой источник узнаётся по отказу обратиться к верхнему окну');
        assert(сторож.includes('document.documentElement.hidden = true'), 'в чужой рамке содержимое не показывается');
    });
});

describe('Правила Firestore', () => {

    it('записать своё может только владелец, названный в одном месте', () => {
        assert(/function\s+owner\(\)\s*\{[^}]*ВАШ_UID[^}]*\}/.test(правила),
            'владелец назван один раз, в функции: подставить его надо в одном месте');

        const пользователи = правила.slice(правила.indexOf('match /users/{userId}'), правила.indexOf('match /feedback/'));

        assert(пользователи.includes('owner()'), 'правило users спрашивает владельца');

        /*
         * Каждое разрешение спрашивает владельца по отдельности. Достаточно
         * забыть его в одном, например в чтении, и посторонний читает чужое,
         * а то, что владельца спрашивают записи, этого не прикрывает.
         */
        const разрешения = пользователи.match(/allow[^;]*;/g) || [];

        assert(разрешения.length >= 4, `разрешений в блоке users должно быть не меньше четырёх, найдено ${разрешения.length}`);

        for (const р of разрешения) {
            assert(р.includes('owner()'), `разрешение без вопроса о владельце: ${р.replace(/\s+/g, ' ')}`);
        }

        assert((правила.match(/ВАШ_UID/g) || []).length === 1, 'вписывать UID — один раз');
    });

    it('число полей документа ограничено', () => {
        assert(/request\.resource\.data\.keys\(\)\.size\(\)\s*<=\s*\d+/.test(правила),
            'документ пользователя ограничен по числу полей');
    });

    it('анкета без входа по-прежнему только создаётся и ограничена размером строк', () => {
        const анкета = правила.slice(правила.indexOf('match /feedback/'));

        assert(анкета.includes('allow create:'));
        assert(анкета.includes('allow update, delete: if false;'));
        assert(/answers\.size\(\)\s*<=\s*40/.test(анкета));
    });
});

/*
 * Сторож запуска не пишет «undefined» (СОВ-04, Р-261).
 *
 * Он нужен ровно тогда, когда модуль не загрузился: файл не нашёлся, не пустил
 * CORS, движок старый. Событие `error` у скрипта не несёт ни сообщения, ни
 * имени файла: `e.message` пусто, и на экране вместо причины стояло слово
 * «undefined». Показывается тот, кто не загрузился.
 *
 * Сам сторож запускается здесь на подставных окне и странице: настоящие
 * ждали бы восемь секунд и показывали бы тревогу поверх прогона.
 */
describe('Сторож запуска показывает причину', () => {

    /** Запустить сторож на подставных окне и странице; вернуть то, что он показал. */
    function прогнать(событиеОшибки, событиеОбещания = null) {
        const слушатели = {};
        const окно = { addEventListener: (имя, обработчик) => { слушатели[имя] = обработчик; } };

        окно.top = окно;
        окно.self = окно;

        const строки = [];
        const место = { className: '', textContent: 'Загрузка…', appendChild: (p) => строки.push(p.textContent) };

        const страницаПодставная = {
            documentElement: {},
            querySelector: () => место,
            createElement: () => ({ className: '', textContent: '' })
        };

        let отложенное = null;

        new Function('window', 'document', 'navigator', 'setTimeout', сторож)(
            окно, страницаПодставная, { userAgent: 'проба' }, (fn) => { отложенное = fn; }
        );

        if (событиеОшибки) слушатели.error(событиеОшибки);
        if (событиеОбещания) слушатели.unhandledrejection(событиеОбещания);

        отложенное();

        return строки.join('\n');
    }

    it('файл не загрузился: названо, какой', () => {
        const текст = прогнать({ target: { src: 'https://пример.рф/js/main.js' } });

        assert(!/undefined/.test(текст), `слово «undefined» на экране: ${текст}`);
        assert(текст.includes('https://пример.рф/js/main.js'), `не назван файл: ${текст}`);
    });

    it('ошибка без текста: тоже без «undefined»', () => {
        const текст = прогнать({ target: null });

        assert(!/undefined/.test(текст), `слово «undefined» на экране: ${текст}`);
    });

    it('обычная ошибка со строкой и файлом называется как раньше', () => {
        const текст = прогнать({ message: 'Unexpected token', filename: 'js/app.js', lineno: 12 });

        assert(текст.includes('Unexpected token — js/app.js:12'), текст);
    });

    it('обещание без причины тоже не даёт «undefined»', () => {
        const текст = прогнать(null, { reason: undefined });

        assert(!/undefined/.test(текст), `слово «undefined» на экране: ${текст}`);
    });
});
