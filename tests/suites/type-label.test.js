/**
 * Тип тренировки показывается на языке интерфейса (ЛОК-05, Р-261).
 *
 * Тип хранится словом: «Силовая», «Зарядка». Слово пишется в запись при
 * проведении, и вся прежняя история владельца — по-русски. На восьми экранах
 * оно выводилось как есть, и в en и de среди английского текста стояли
 * русские слова: «Силовая · 23 Sep». Через перевод проходит показ, а не
 * запись: сама запись остаётся как была, и история читается на любом языке.
 */

import { describe, it, assert, equal } from '../runner.js';
import { screen, seed, workout } from '../helpers/dom.js';
import { inLang } from '../helpers/lang.js';
import { sources } from '../helpers/source.js';
import { history } from '../../js/modules/history.js';
import { summary } from '../../js/modules/summary.js';

describe('Тип тренировки на экранах', () => {

    it('в en в истории «Strength», а не «Силовая»', async () => {
        const e = await seed();

        await workout(e, [[10, 60]], { type: 'Силовая' });

        await inLang('en', async () => {
            const вид = await screen(history);
            const метки = [...вид.querySelectorAll('.h-badge')].map((n) => n.textContent.trim());

            assert(метки.includes('Strength'), `метки типов: ${метки.join(', ')}`);
            assert(!метки.some((м) => /[А-Яа-я]/.test(м)), 'русских слов среди меток нет');
        });
    });

    it('по-русски остаётся «Силовая»', async () => {
        const e = await seed();

        await workout(e, [[10, 60]], { type: 'Силовая' });

        const вид = await screen(history);
        const метки = [...вид.querySelectorAll('.h-badge')].map((n) => n.textContent.trim());

        assert(метки.includes('Силовая'), `метки типов: ${метки.join(', ')}`);
    });

    it('своё название типа не теряется и не искажается', async () => {
        const e = await seed();

        await workout(e, [[10, 60]], { type: 'Ноги и спина' });

        await inLang('de', async () => {
            const вид = await screen(history);
            const метки = [...вид.querySelectorAll('.h-badge')].map((n) => n.textContent.trim());

            assert(метки.includes('Ноги и спина'), `метки типов: ${метки.join(', ')}`);
        });
    });

    it('в en итоги называют тип по-английски', async () => {
        const e = await seed();
        const w = await workout(e, [[10, 60]], { type: 'Зарядка' });

        await inLang('en', async () => {
            const вид = await screen(summary, [w.id]);

            assert(вид.textContent.includes('Morning routine'), 'в заголовке итогов английское название типа');
        });
    });

    /*
     * Ни один экран не печатает тип словом из записи. Выводов восемь, и
     * девятый добавят так же, как добавляли эти: взяв `workout.type`.
     */
    it('в разметке экранов тип проходит через t()', async () => {
        const сырые = [];

        for (const { path, code } of await sources()) {
            if (!path.startsWith('js/modules/')) continue;

            for (const m of code.matchAll(/\$\{[^}]*\.type\}/g)) {
                сырые.push(`${path}: ${m[0]}`);
            }
        }

        equal(сырые.length, 0, `тип выведен как есть — ${сырые.length}:\n${сырые.join('\n')}`);
    });
});
