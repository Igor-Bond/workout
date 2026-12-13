/**
 * Поиск не различает е и ё (ЛОК-01, Р-261).
 *
 * На телефонной клавиатуре ё набирают долгим нажатием, поэтому её обычно
 * пропускают: «жим лежа». Справочник это знал и находил «Жим лёжа»; окно
 * выбора упражнения на тренировке и поиск по истории — нет. Нужное
 * упражнение «не находилось» посреди тренировки, человек листал список или
 * жал «Создать».
 *
 * Ключ один на все три места: в справочнике, окне выбора и истории. Свой у
 * каждого он разошёлся бы так же, как разошёлся.
 */

import { describe, it, assert, equal } from '../runner.js';
import { searchKey } from '../../js/core/search.js';
import { migrations } from '../../js/services/migrations.js';
import { dialog } from '../../js/core/dialog.js';
import { history } from '../../js/modules/history.js';
import { dbService } from '../../js/services/db.js';
import { seed, workout, press, change, screen } from '../helpers/dom.js';

const ПУНКТЫ = [
    { value: 'a', label: 'Жим лёжа' },
    { value: 'b', label: 'Подъём на носки' },
    { value: 'c', label: 'Приседания' }
];

/** Набрать запрос в настоящем окне выбора и вернуть, что осталось в списке. */
async function подобрать(запрос) {
    const ожидание = dialog.pick({ title: 'Выбор', items: ПУНКТЫ, createLabel: 'Создать' });
    const поле = document.querySelector('.dialog-search');

    поле.value = запрос;
    поле.dispatchEvent(new Event('input'));

    const найдено = [...document.querySelectorAll('.dialog-option-label')].map((n) => n.textContent.trim());

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await ожидание;

    return найдено;
}

describe('Ключ поиска', () => {

    it('е и ё — одна буква, регистр и лишние пробелы не важны', () => {
        equal(searchKey('Жим  Лёжа '), 'жим лежа');
        equal(searchKey('ЁЛКА'), 'елка');
        equal(searchKey(undefined), '');
        equal(searchKey(null), '');
    });

    it('справочник пользуется тем же ключом, а не своим', () => {
        for (const название of ['Жим лёжа', 'жим  лежа', 'ПОДЪЁМ']) {
            equal(migrations.normalizeName(название), searchKey(название), название);
        }
    });
});

describe('Окно выбора упражнения', () => {

    it('«жим лежа» находит «Жим лёжа»', async () => {
        const найдено = await подобрать('жим лежа');

        equal(найдено.length, 1);
        equal(найдено[0], 'Жим лёжа');
    });

    it('«жим лёжа» тоже находит его', async () => {
        const найдено = await подобрать('жим лёжа');

        equal(найдено.length, 1);
    });

    it('«ПОДЪЕМ» находит «Подъём на носки»", а «подъём» — тоже', async () => {
        equal((await подобрать('ПОДЪЕМ'))[0], 'Подъём на носки');
        equal((await подобрать('подъём'))[0], 'Подъём на носки');
    });

    it('чужое по-прежнему не находится', async () => {
        const найдено = await подобрать('тяга');

        equal(найдено.length, 0);
    });
});

describe('Поиск по истории', () => {

    /** Тренировка с заметкой и ещё одна без: «Подходит» показывает, сколько нашлось. */
    async function подготовить() {
        const e = await seed({ name: 'Жим' });
        const w = await workout(e, [[10, 60]]);

        await dbService.updateWorkout(w.id, { note: 'Лёгкая тренировка' });
        await workout(e, [[10, 60]], { at: Date.now() - 86400000 });

        await press('hist-reset');
    }

    it('«легкая» находит тренировку с заметкой «Лёгкая»', async () => {
        await подготовить();
        await change('hist-search', 'легкая');

        const вид = await screen(history);

        equal(вид.querySelectorAll('.history-item').length, 1);
        assert(вид.textContent.includes('Подходит: 1 из 2'), 'найдена по написанию без ё');

        await press('hist-reset');
    });

    it('«лёгкая» находит её же', async () => {
        await подготовить();
        await change('hist-search', 'лёгкая');

        const вид = await screen(history);

        equal(вид.querySelectorAll('.history-item').length, 1);

        await press('hist-reset');
    });

    it('чужое слово не находит ничего', async () => {
        await подготовить();
        await change('hist-search', 'тяжёлая');

        const вид = await screen(history);

        equal(вид.querySelectorAll('.history-item').length, 0);

        await press('hist-reset');
    });
});
