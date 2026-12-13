/**
 * Настройки при запрещённом хранилище (§31, Р-95).
 *
 * `localStorage` доступен не всегда: браузер с запретом на данные сайтов
 * бросает исключение на первое же обращение, а не возвращает пусто. У Firefox
 * это обычная строгая защита от слежения, и включают её люди, не подозревая о
 * последствиях.
 *
 * Настройки читаются при самой первой отрисовке, поэтому необёрнутое
 * обращение роняло не настройку, а всё приложение: экран оставался на
 * «Загрузка…». Проверяется здесь именно это — что приложение работает и
 * тогда, когда писать некуда.
 */

import { describe, it, equal, assert } from '../runner.js';
import { config } from '../../js/config.js';
import { PREFIX } from '../../js/core/prefix.js';
import { i18n } from '../../js/core/i18n.js';

/** Хранилище, которое запрещает всё, — как в браузере с блокировкой данных. */
function запретить() {
    const было = Object.getOwnPropertyDescriptor(window, 'localStorage');

    const кидать = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };

    Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get: () => ({ getItem: кидать, setItem: кидать, removeItem: кидать })
    });

    return () => {
        if (было) Object.defineProperty(window, 'localStorage', было);
        else delete window.localStorage;
    };
}

describe('Настройки без хранилища', () => {

    it('чтение возвращает умолчание, а не падает', () => {
        const вернуть = запретить();

        try {
            equal(config.get('restSeconds'), config.DEFAULTS.restSeconds);
        } finally {
            вернуть();
        }
    });

    it('записанное держится в памяти до перезагрузки', () => {
        const вернуть = запретить();

        try {
            config.set('restSeconds', 137);
            equal(config.get('restSeconds'), 137, 'настройка обязана работать и без диска');
        } finally {
            вернуть();
        }
    });

    it('сброс не падает и убирает запомненное', () => {
        const вернуть = запретить();

        try {
            config.set('restSeconds', 222);
            config.reset();

            equal(config.get('restSeconds'), config.DEFAULTS.restSeconds);
        } finally {
            вернуть();
        }
    });

    /*
     * Главное следствие: экран должен собираться. Разметка тянет настройки
     * десятками — режим обхода, звук, вибрацию, — и одно исключение посреди
     * этого оставляет человека с «Загрузка…» навсегда.
     */
    it('все настройки читаются подряд без исключений', () => {
        const вернуть = запретить();

        try {
            const всё = config.getAll();

            assert(Object.keys(всё).length > 5, 'настроек должно быть много');
            assert(Object.keys(всё).every((k) => всё[k] !== undefined), 'ни одна не должна пропасть');
        } finally {
            вернуть();
        }
    });
});

/**
 * Страница проверок не трогает настройки живого приложения (КОД-04, Р-249).
 *
 * Страница проверок лежит на том же адресе, что и приложение, а localStorage
 * у них один. Проверки включали и выключали облачный обмен, менять длительность
 * отдыха, сбрасывали настройки целиком, и всё это — под теми же ключами «wt_…»,
 * что и у настоящего приложения. Открыл человек страницу проверок — и обмен
 * у него выключен, а отдых другой. База уже была отдельной (WorkoutTrackerTestDB),
 * настройки — нет.
 */
describe('Настройки страницы проверок отделены от живых', () => {

    it('запись идёт не под ключами живого приложения', () => {
        const живой = 'wt_restSeconds';
        const было = localStorage.getItem(живой);
        const прежнее = config.get('restSeconds');

        try {
            config.set('restSeconds', 143);

            equal(localStorage.getItem(живой), было, 'ключ живого приложения не тронут');
            equal(config.get('restSeconds'), 143, 'а сама настройка работает');
        } finally {
            config.set('restSeconds', прежнее);
            if (было === null) localStorage.removeItem(живой); else localStorage.setItem(живой, было);
        }
    });

    /*
     * Сброс настоящий, и он стирает всё своё — в том числе язык страницы проверок.
     * Поэтому проверка возвращает на место и ключи, и сам язык: без этого следующие
     * проверки уходили в язык браузера, а в CI он английский (локально русский, и
     * провал был не виден, пока бегунок не закрепил локаль, Р-249).
     */
    it('сброс не стирает живые настройки', () => {
        const живой = 'wt_syncEnabled';
        const было = localStorage.getItem(живой);

        const свои = Object.keys(localStorage)
            .filter((k) => k.startsWith(PREFIX))
            .map((k) => [k, localStorage.getItem(k)]);
        const язык = i18n.setting;

        localStorage.setItem(живой, 'true');

        try {
            config.reset();

            equal(localStorage.getItem(живой), 'true', 'настройка настоящего приложения пережила сброс страницы проверок');
        } finally {
            if (было === null) localStorage.removeItem(живой); else localStorage.setItem(живой, было);

            for (const [ключ, значение] of свои) localStorage.setItem(ключ, значение);
            i18n.set(язык);
        }
    });
});
