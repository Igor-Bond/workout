/**
 * Своя строка состояния в полном экране (§31).
 *
 * Проверяется то, что можно проверить без телефона: что в строке написано и
 * что она появляется только там, где системной строки нет.
 */

import { describe, it, equal } from '../runner.js';
import { statusline, lineText } from '../../js/core/statusline.js';

describe('Строка состояния в полном экране', () => {

    it('часы с ведущими нулями, без заряда — одни часы', () => {
        equal(lineText(new Date(2026, 0, 5, 7, 3), null), '07:03');
    });

    it('заряд в процентах, зарядка помечена', () => {
        const время = new Date(2026, 0, 5, 21, 47);

        equal(lineText(время, { level: 0.35, charging: false }), '21:47  ·  35 %');
        equal(lineText(время, { level: 1, charging: true }), '21:47  ·  ⚡ 100 %');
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
