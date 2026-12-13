/**
 * Цифры и расчёты (П7, ДАН-09, ДАН-12, ДАН-18, Р-258).
 *
 * Среднее съеденного — в intake.test.js (ДАН-10). Здесь три тихих неверных
 * числа: подходы в профиле, вес с лишней цифрой и чужая строка плана, которую
 * «Принять» переписывает вместо своей.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { plan } from '../../js/core/plan.js';
import { stats as calc } from '../../js/core/stats.js';
import { plausible } from '../../js/core/plausible.js';
import { dialog } from '../../js/core/dialog.js';
import { stats as statsScreen } from '../../js/modules/stats.js';
import { дождаться, press } from '../helpers/dom.js';
import { sync } from '../../js/services/sync.js';

// Подключает действие «body-add»: оно регистрируется самим подключением экрана
void statsScreen;

async function clean() {
    await дождаться(() => !sync.inProgress);

    await dbService.open();
    await dbService.wipe();
}

// ================== ДАН-12: подходы в профиле ==================

describe('Профиль: сколько чего лежит', () => {

    it('подходы считаются по живым, как и всё остальное', async () => {
        await clean();

        const ex = await dbService.createExercise({ name: 'Отжимания', kind: 'reps' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });

        const a = await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 1, reps: 10 });
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 2, reps: 10 });
        await dbService.addSet({ workoutId: w.id, exerciseId: ex.id, order: 1, setNumber: 3, reps: 10 });
        await dbService.finishWorkout(w.id);

        equal((await dbService.stats()).sets, 3);

        // Отменённый подход гасится надгробием, но строка в таблице остаётся
        await dbService.deleteSet(a.id);

        const итог = await dbService.stats();

        equal(итог.sets, 2, 'погашенный в счёт не идёт: тренировки, упражнения и шаблоны считаются так же');
        equal(итог.workouts, 1);
    });
});

// ================== ДАН-18: вес и талия ==================

describe('Вес тела: правдоподобие', () => {

    /** Окно веса отвечает значениями, подтверждение — по сценарию. */
    async function ввод(values, подтвердить) {
        const было = { form: dialog.form, confirm: dialog.confirm, alert: dialog.alert };
        const спросили = [];

        dialog.form = async () => values;
        dialog.confirm = async (options) => { спросили.push(options); return подтвердить; };
        dialog.alert = async () => true;

        try {
            await press('body-add');
        } finally {
            Object.assign(dialog, было);
        }

        return спросили;
    }

    it('обычный вес записывается без вопросов', async () => {
        await clean();

        const спросили = await ввод({ weight: 84.6, waist: 93, note: '' }, false);

        equal(спросили.length, 0);
        equal((await dbService.listBodyWeight()).length, 1);
    });

    it('«8,5» вместо «85» не записывается молча', async () => {
        await clean();

        const спросили = await ввод({ weight: 8.5, waist: '', note: '' }, false);

        equal(спросили.length, 1, 'приложение переспросило');
        assert(спросили[0].text.includes('8,5'), `в вопросе названо число: ${спросили[0].text}`);
        equal((await dbService.listBodyWeight()).length, 0, 'отказ — и записи нет');
    });

    it('осознанное необычное значение записывается после подтверждения', async () => {
        await clean();

        await ввод({ weight: 8.5, waist: '', note: '' }, true);

        equal((await dbService.listBodyWeight()).length, 1, 'человек сказал «записать как есть»');
    });

    it('талия «950» вместо «95» тоже переспрашивается', async () => {
        await clean();

        const спросили = await ввод({ weight: 84.6, waist: 950, note: '' }, false);

        equal(спросили.length, 1);
        assert(спросили[0].text.includes('950'));
        equal((await dbService.listBodyWeight()).length, 0);
    });

    it('отрицательное число переспрашивается тоже', async () => {
        await clean();

        const спросили = await ввод({ weight: -85, waist: '', note: '' }, false);

        equal(спросили.length, 1);
        equal((await dbService.listBodyWeight()).length, 0);
    });
});

// ================== ДАН-09: «Принять» правит свою строку ==================

describe('Прибавка в тексте плана правит только своё упражнение', () => {

    const вдвое = (r) => r + 1;

    it('своя строка правится', () => {
        equal(plan.retune('Пн Подтягивания 3 × 8', 'Подтягивания', вдвое), 'Пн Подтягивания 3 × 9');
    });

    it('название без дня в начале строки правится тоже', () => {
        equal(plan.retune('Подтягивания 3 × 8', 'Подтягивания', вдвое), 'Подтягивания 3 × 9');
    });

    it('чужое упражнение, в чьё название входит искомое, не правится', () => {
        const текст = 'Пн Негативные подтягивания 3 × 6';

        equal(plan.retune(текст, 'Подтягивания', вдвое), текст,
            '«Подтягивания» входят в «Негативные подтягивания» окончанием, но это другое упражнение');
    });

    it('из двух упражнений дня правится только названное', () => {
        equal(
            plan.retune('Пн Подтягивания 3 × 8 + Негативные подтягивания 3 × 6', 'Подтягивания', вдвое),
            'Пн Подтягивания 3 × 9 + Негативные подтягивания 3 × 6'
        );

        equal(
            plan.retune('Пн Негативные подтягивания 3 × 6 + Подтягивания 3 × 8', 'Подтягивания', вдвое),
            'Пн Негативные подтягивания 3 × 6 + Подтягивания 3 × 9',
            'и второе после плюса — тоже своё'
        );
    });

    it('короткое имя не трогает длинное с общим началом', () => {
        const текст = 'Пн Пресс стоя 3 × 10 + Пресс 3 × 20';

        equal(plan.retune(текст, 'Пресс', вдвое), 'Пн Пресс стоя 3 × 10 + Пресс 3 × 21');
    });

    it('все недели одного упражнения правятся', () => {
        equal(
            plan.retune('Пн Подтягивания 3 × 8\nСр Приседания 3 × 10\nПт Подтягивания 3 × 8', 'Подтягивания', вдвое),
            'Пн Подтягивания 3 × 9\nСр Приседания 3 × 10\nПт Подтягивания 3 × 9'
        );
    });
});

describe('Правдоподобие веса и талии', () => {

    const поля = (r) => r.map((p) => p.field);

    it('обычные значения вопросов не вызывают', () => {
        equal(plausible.check({ weight: 84.6, waist: 93 }), []);
        equal(plausible.check({ weight: '84,6', waist: '93,5' }), [], 'запятая — тоже число');
    });

    it('границы входят в правдоподобное', () => {
        equal(plausible.check({ weight: plausible.WEIGHT.min, waist: plausible.WAIST.min }), []);
        equal(plausible.check({ weight: plausible.WEIGHT.max, waist: plausible.WAIST.max }), []);
    });

    it('за границей — вопрос', () => {
        equal(поля(plausible.check({ weight: 19.9 })), ['weight']);
        equal(поля(plausible.check({ weight: 400.1 })), ['weight']);
        equal(поля(plausible.check({ weight: 84, waist: 29 })), ['waist']);
        equal(поля(plausible.check({ weight: 84, waist: 251 })), ['waist']);
    });

    it('пустая и нулевая талия — «не мерил», а не опечатка', () => {
        equal(plausible.check({ weight: 84, waist: '' }), []);
        equal(plausible.check({ weight: 84, waist: 0 }), []);
        equal(plausible.check({ weight: 84 }), []);
    });

    it('вопрос называет число и границы', () => {
        const текст = plausible.message(plausible.check({ weight: 8.5, waist: 950 }));

        assert(текст.includes('8,5') && текст.includes('950'), текст);
        assert(текст.includes('20') && text(текст), текст);
    });
});

const text = (s) => String(s).length > 0;

// ================== ПРФ-04: вес тела на момент подхода ==================

describe('Вес тела на момент подхода', () => {

    /** Прежний линейный поиск: то, что двоичный обязан повторять во всём. */
    function линейный(записи) {
        const sorted = [...записи].sort((a, b) => a.at - b.at);
        if (!sorted.length) return () => null;

        return (ts) => {
            let found = null;
            for (const entry of sorted) {
                if (entry.at > ts) break;
                found = entry;
            }
            return (found || sorted[0]).weight;
        };
    }

    const ДЕНЬ = 86400000;

    it('даёт тот же ответ, что линейный, на любых данных', () => {
        // Псевдослучайно, но одинаково при каждом прогоне
        let зерно = 12345;
        const случайное = () => { зерно = (зерно * 1103515245 + 12345) % 2147483648; return зерно / 2147483648; };

        const записи = Array.from({ length: 300 }, (_, i) => ({
            at: Math.floor(случайное() * 400) * ДЕНЬ,
            weight: 70 + i / 10
        }));

        const быстрый = calc.bodyWeightLookup(записи);
        const прежний = линейный(записи);

        for (let i = -5; i < 420; i++) {
            for (const сдвиг of [-1, 0, 1, ДЕНЬ / 2]) {
                const ts = i * ДЕНЬ + сдвиг;
                equal(быстрый(ts), прежний(ts), `в момент ${ts}`);
            }
        }
    });

    it('до первого взвешивания — первое', () => {
        const искать = calc.bodyWeightLookup([{ at: 10 * ДЕНЬ, weight: 80 }, { at: 20 * ДЕНЬ, weight: 78 }]);

        equal(искать(0), 80);
    });

    it('после последнего — последнее', () => {
        const искать = calc.bodyWeightLookup([{ at: 10 * ДЕНЬ, weight: 80 }, { at: 20 * ДЕНЬ, weight: 78 }]);

        equal(искать(99 * ДЕНЬ), 78);
    });

    it('в день взвешивания — оно само', () => {
        const искать = calc.bodyWeightLookup([{ at: 10 * ДЕНЬ, weight: 80 }, { at: 20 * ДЕНЬ, weight: 78 }]);

        equal(искать(20 * ДЕНЬ), 78);
        equal(искать(20 * ДЕНЬ - 1), 80);
    });

    it('без взвешиваний — ничего', () => {
        equal(calc.bodyWeightLookup([])(5), null);
    });
});
