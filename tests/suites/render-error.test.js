/**
 * Ошибка отрисовки экрана попадает в журнал (КОД-09, Р-262).
 *
 * Экран, упавший при отрисовке, писал ошибку в консоль и просил открыть её на
 * экране. Консоли на телефоне нет: человек видел «Подробности в консоли», а
 * журнал ошибок, куда он и заглядывает, оставался пустым — жалоба «раздел не
 * открывается» приходила без единого следа.
 */

import { describe, it, assert, equal } from '../runner.js';
import { seed } from '../helpers/dom.js';
import { app } from '../../js/app.js';
import { journal } from '../../js/core/journal.js';
import { history } from '../../js/modules/history.js';

describe('Упавшая отрисовка экрана', () => {

    /** Отрисовать «История» так, будто её render упал; вернуть, что осталось на странице. */
    async function упавший(ошибка) {
        await seed();

        location.hash = '#/home';
        await app.render();

        const было = history.render;
        const консоль = console.error;

        journal.clear?.();

        history.render = async () => { throw ошибка; };
        console.error = () => {};

        try {
            location.hash = '#/history';
            await app.render();
        } finally {
            history.render = было;
            console.error = консоль;
        }

        return document.getElementById('screen').textContent.replace(/\s+/g, ' ').trim();
    }

    it('ошибка записана в журнал с названием раздела', async () => {
        await упавший(new Error('сломалась проба'));

        const записи = journal.list().filter((r) => r.message.includes('сломалась проба'));

        equal(записи.length, 1, 'ошибка отрисовки есть в журнале, а не только в консоли');
        assert(records(записи[0]).includes('history'), `в записи назван раздел: ${записи[0].where}`);
    });

    it('на экране не просят открыть консоль, которой на телефоне нет', async () => {
        const текст = await упавший(new Error('ещё одна проба'));

        assert(!/консол/i.test(текст), `текст на экране: ${текст}`);
        assert(/журнал/i.test(текст), `текст на экране отсылает к журналу ошибок: ${текст}`);
    });
});

/** Где записана ошибка: подпись раздела. */
const records = (запись) => String(запись.where || '');
