/**
 * Своя строка состояния в полном экране (§31).
 *
 * Проверяется то, что можно проверить без телефона: что в строке написано и
 * что она появляется только там, где системной строки нет.
 */

import { describe, it, equal } from '../runner.js';
import { statusline, lineText, lineHtml, netKind } from '../../js/core/statusline.js';

describe('Строка состояния в полном экране', () => {

    it('часы с ведущими нулями, без заряда — одни часы', () => {
        equal(lineText(new Date(2026, 0, 5, 7, 3), null), '07:03');
    });

    it('заряд в процентах, зарядка помечена', () => {
        const время = new Date(2026, 0, 5, 21, 47);

        equal(lineText(время, { level: 0.35, charging: false }), '21:47  ·  35 %');
        equal(lineText(время, { level: 1, charging: true }), '21:47  ·  ⚡ 100 %');
    });

    it('сеть называется только тогда, когда браузер её сообщил', () => {
        equal(netKind(true, 'wifi'), 'wifi');
        equal(netKind(true, 'cellular'), 'cell');
        equal(netKind(false, 'wifi'), 'off', 'без связи тип сети неважен');
        equal(netKind(true, undefined), '', 'неизвестное не выдаётся за Wi-Fi');
    });

    it('в разметке часы и батарея', () => {
        const html = lineHtml(new Date(2026, 0, 5, 21, 47), { level: 0.35, charging: false }, 'wifi');

        equal(html.includes('<span class="sl-time">21:47</span>'), true);
        equal(html.includes('sl-off'), false, 'пока связь есть, о сети строка молчит');
        equal(html.includes('class="sl-bat-i"'), true, 'контур батареи');
        equal(html.includes('>35<'), false, 'числа рядом с батареей нет — уровень виден по заливке');
        equal(lineHtml(new Date(), null, 'off').includes('sl-off'), true, 'без связи — знак');
        equal(lineHtml(new Date(), { level: 0.1, charging: false }, '').includes('is-low'), true, 'низкий заряд помечен');
        equal(lineHtml(new Date(), null, '').includes('sl-bat'), false, 'без сведений о заряде батареи нет');
    });

    it('в обычном окне строки нет, в полном экране — есть', () => {
        const real = window.matchMedia;
        let fs = false;

        window.matchMedia = (query) => (
            query.includes('display-mode: fullscreen')
                ? { matches: fs, media: query, addEventListener() {} }
                : real.call(window, query)
        );

        try {
            statusline.init();
            const node = document.querySelector('.statusline');

            equal(node.hidden, true, 'системная строка на месте — своя не нужна');
            equal(document.documentElement.classList.contains('fs-line'), false);

            fs = true;
            document.dispatchEvent(new Event('fullscreenchange'));

            equal(node.hidden, false);
            equal(document.documentElement.classList.contains('fs-line'), true);
            equal(/^\d\d:\d\d/.test(node.textContent), true, 'в строке часы');
        } finally {
            statusline.destroy();
            window.matchMedia = real;
        }
    });
});
