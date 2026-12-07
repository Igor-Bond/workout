/**
 * Запас в подходе и правило прогрессии (§59 ТЗ).
 *
 * Главное, что проверяется: правило срабатывает по двум занятиям подряд и не
 * обрывается о занятие, где человек промолчал. Молчание — не ответ, но и не
 * отрицание: обнуляй ряд на каждом пропуске, и правило не сработает никогда.
 */

import { describe, it, equal, assert } from '../runner.js';
import { reserve, LOW, TARGET, HIGH } from '../../js/core/reserve.js';

/** Занятие: подходы с отметками запаса; null — подход без ответа. */
const занятие = (...rir) => rir.map((r) => (r === null ? { reps: 10 } : { reps: 10, rir: r }));

describe('Запас занятия', () => {

    it('берётся с последнего подхода', () => {
        equal(reserve.of(занятие(HIGH, TARGET, LOW)), LOW);
    });

    it('берётся с последнего отмеченного, а не с последнего вообще', () => {
        equal(reserve.of(занятие(HIGH, TARGET, TARGET, null)), TARGET,
            'молчание не ответ и сказанного не отменяет');
    });

    it('без единой отметки запаса нет', () => {
        equal(reserve.of(занятие(null, null)), null);
        equal(reserve.of([]), null);
    });

    it('мусор за отметку не принимается', () => {
        equal(reserve.of([{ reps: 10, rir: 7 }]), null);
        equal(reserve.of([{ reps: 10, rir: 'много' }]), null);
    });

});

/**
 * Ответ из первой половины занятия запасом не считается (Р-228).
 *
 * Человек отвечает на вопрос на первом подходе и дальше его не трогает:
 * «легко» на первом из шести — это разминка, а не нагрузка. У владельца так
 * вышло с разведением, мостиком и приседаниями, и сводка называла их «запас
 * большой».
 */
describe('Запас занятия: ответ с первых подходов', () => {

    it('ответ только на первом подходе из нескольких запасом не считается', () => {
        equal(reserve.of(занятие(HIGH, null, null, null, null, null)), null,
            'в первом подходе запас велик у всех');
        equal(reserve.of(занятие(TARGET, null, null, null)), null);
    });

    it('граница — вторая половина: из четырёх считаются третий и четвёртый', () => {
        equal(reserve.of(занятие(null, HIGH, null, null)), null, 'второй из четырёх — ровно половина, ещё рано');
        equal(reserve.of(занятие(null, null, HIGH, null)), HIGH);
        equal(reserve.of(занятие(null, null, null, LOW)), LOW);
    });

    it('из шести — четвёртый и позже', () => {
        equal(reserve.of(занятие(HIGH, HIGH, HIGH, null, null, null)), null);
        equal(reserve.of(занятие(HIGH, null, null, TARGET, null, null)), TARGET);
    });

    it('один подход из одного — это и есть последний', () => {
        equal(reserve.of(занятие(HIGH)), HIGH);
    });

    it('из двух считается только второй', () => {
        equal(reserve.of(занятие(HIGH, null)), null);
        equal(reserve.of(занятие(null, HIGH)), HIGH);
    });

    it('если ответ был и в начале, и в конце, берётся конец', () => {
        equal(reserve.of(занятие(HIGH, null, null, null, null, LOW)), LOW);
    });

    it('правило прогрессии не верит ответам с первых подходов', () => {
        const сеансы = [
            занятие(HIGH, null, null, null),
            занятие(HIGH, null, null, null)
        ];

        equal(reserve.verdict(сеансы).verdict, null, 'два «легко» на разминке — не повод брать резинку жёстче');
        equal(reserve.verdict(сеансы).seen, 0, 'и в счёт ответов они не идут');
    });

    it('а ответы с последних подходов правило слушает, как и раньше', () => {
        const сеансы = [
            занятие(HIGH, null, null, HIGH),
            занятие(null, null, HIGH, HIGH)
        ];

        equal(reserve.verdict(сеансы).verdict, 'harder');
    });
});

describe('Правило прогрессии', () => {

    it('два занятия подряд с большим запасом — пора тяжелее', () => {
        const итог = reserve.verdict([занятие(TARGET), занятие(HIGH), занятие(HIGH)]);

        equal(итог.verdict, 'harder');
        equal(итог.streak, 2);
    });

    it('одного занятия мало', () => {
        equal(reserve.verdict([занятие(TARGET), занятие(HIGH)]).verdict, null,
            'одно занятие — это самочувствие, а не нагрузка');
    });

    it('два подряд почти до отказа — пора легче', () => {
        equal(reserve.verdict([занятие(LOW), занятие(LOW)]).verdict, 'easier');
    });

    it('смешанный ряд молчит', () => {
        equal(reserve.verdict([занятие(HIGH), занятие(LOW)]).verdict, null);
        equal(reserve.verdict([занятие(TARGET), занятие(TARGET)]).verdict, null,
            'попадание в цель — это не повод что-то менять');
    });

    /*
     * Занятие без отметки пропускается, а не обрывает ряд. Иначе одно
     * забытое нажатие обнуляло бы наблюдение, и правило не срабатывало бы
     * никогда у того, кто отвечает не всегда, — то есть у всех.
     */
    it('занятие без ответа ряд не обрывает', () => {
        const итог = reserve.verdict([занятие(HIGH), занятие(null, null), занятие(HIGH)]);

        equal(итог.verdict, 'harder');
    });

    it('пока ответов меньше двух — молчит и говорит, сколько их', () => {
        const итог = reserve.verdict([занятие(HIGH), занятие(null)]);

        equal(итог.verdict, null);
        equal(итог.seen, 1, 'по этому числу видно, что правило не молчит, а ещё копит');
    });

    it('пустая история молчит', () => {
        equal(reserve.verdict([]).verdict, null);
    });

    it('смотрит на свежие занятия, а не на первые', () => {
        const итог = reserve.verdict([занятие(LOW), занятие(LOW), занятие(HIGH), занятие(HIGH)]);

        equal(итог.verdict, 'harder', 'прошлогодний ряд к сегодняшней резинке отношения не имеет');
    });

});

describe('Повторения после смены сопротивления', () => {

    it('снижаются на пятую часть', () => {
        equal(reserve.lighter(50), 40);
        equal(reserve.lighter(35), 28);
    });

    it('округляются, а не оставляют дробь', () => {
        equal(reserve.lighter(22), 18, 'в подходе не бывает 17,6 повторения');
    });

    it('ниже одного не опускаются', () => {
        equal(reserve.lighter(1), 1);
    });

    it('пустое остаётся пустым', () => {
        equal(reserve.lighter(null), null);
        equal(reserve.lighter(0), null);
        equal(reserve.lighter('много'), null);
    });

});

/**
 * Чем прибавлять (§59, Р-206).
 *
 * Совет писался под резинку и говорил «увеличьте сопротивление, повторения
 * вниз» всем подряд. Приседания своим весом, исполнив его в точности,
 * облегчали работу: резинки нет, а повторений меньше.
 */
describe('Способ прибавки', () => {

    it('у снаряда — вес', () => {
        equal(reserve.step({ kind: 'weight', name: 'Жим лёжа', nameKey: 'жим лежа' }), 'weight');
    });

    it('приседания своим весом — повторения, а не резинка', () => {
        equal(reserve.step({ kind: 'reps', name: 'Приседания', nameKey: 'приседания' }, [[{ reps: 20 }]]), 'reps');
    });

    it('отжимания и незнакомое упражнение своим весом — тоже повторения', () => {
        equal(reserve.step({ kind: 'reps', name: 'Отжимания', nameKey: 'отжимания' }), 'reps');
        equal(reserve.step({ kind: 'reps', name: 'Что-то своё', nameKey: 'что-то своё' }), 'reps');
    });

    it('резинка, где тело не поднимается, — резинка: доля своего веса ноль', () => {
        equal(reserve.step({ kind: 'reps', name: 'Сгибание рук с резинкой', nameKey: 'сгибание рук с резинкой' }), 'resistance');
    });

    it('приседания с резинкой — резинка, хоть тело и поднимается: так говорит название', () => {
        equal(reserve.step({ kind: 'reps', name: 'Приседания с резинкой', nameKey: 'приседания с резинкой' }), 'resistance');
        equal(reserve.step({ kind: 'reps', name: 'Бицепс резинка', nameKey: 'бицепс резинка' }), 'resistance');
    });

    it('довес у своего веса — пояс, рюкзак — прибавляют довесом', () => {
        const занятия = [[{ reps: 8, weight: 10 }], [{ reps: 8, weight: 10 }]];

        equal(reserve.step({ kind: 'reps', name: 'Подтягивания', nameKey: 'подтягивания' }, занятия), 'weight');
    });

    it('на время — время; кардио — ничем: повторения в запасе к нему не относятся', () => {
        equal(reserve.step({ kind: 'time', name: 'Планка' }), 'time');
        equal(reserve.step({ kind: 'distance', name: 'Бег' }), null);
    });

    it('без вида — снаряд, как и везде в приложении', () => {
        equal(reserve.step({}), 'weight');
        equal(reserve.step(null), 'weight');
    });
});

describe('Прибавка повторениями', () => {

    it('на десятую часть', () => {
        equal(reserve.more(20), 22);
        equal(reserve.more(50), 55);
    });

    it('но не меньше чем на одно: у пяти подтягиваний десятая часть — половина', () => {
        equal(reserve.more(5), 6);
        equal(reserve.more(1), 2);
    });

    it('пустое остаётся пустым', () => {
        equal(reserve.more(null), null);
        equal(reserve.more(0), null);
    });

    it('способ решает, куда пойдут повторения', () => {
        equal(reserve.next('reps', 20), 22, 'своим весом — вверх');
        equal(reserve.next('time', 60), 66, 'на время — вверх');
        equal(reserve.next('resistance', 20), 16, 'резинка жёстче — вниз');
        equal(reserve.next('weight', 20), 16, 'вес больше — вниз');
    });
});

describe('Чуть легче (Р-219)', () => {

    it('минус десятая часть, но не меньше одного повторения', () => {
        equal(reserve.eased(25), 22);
        equal(reserve.eased(10), 9);
        equal(reserve.eased(5), 4);
    });

    it('единица и пустое — не к чему уступать', () => {
        equal(reserve.eased(1), null);
        equal(reserve.eased(0), null);
        equal(reserve.eased(null), null);
    });

    it('ниже прежней цели всегда', () => {
        for (const n of [2, 3, 8, 15, 30, 50, 100]) assert(reserve.eased(n) < n, `для ${n}: ${reserve.eased(n)}`);
    });
});

/**
 * Прибавлять время можно секундами, а не минутами (Р-222): баскетбол девяносто
 * минут не «удлиняют на десятую часть», у него растёт интенсивность.
 */
describe('Способ прибавки у упражнения на время', () => {

    it('в секундах — прибавляют секунды', () => {
        equal(reserve.step({ kind: 'time', name: 'Планка' }), 'time');
        equal(reserve.step({ kind: 'time', name: 'Планка', timeUnit: 'sec' }), 'time');
    });

    it('в минутах — прибавлять нечем: совета нет', () => {
        equal(reserve.step({ kind: 'time', name: 'Баскетбол', timeUnit: 'min' }), null);
    });

    it('единица времени на повторения и вес не влияет', () => {
        equal(reserve.step({ kind: 'weight', name: 'Жим лёжа', timeUnit: 'min' }), 'weight');
    });
});


/**
 * Смена нагрузки обрывает ряд (Р-231).
 *
 * Человек добавил резинку (или вес): подходы теперь тяжелее, и два «легко» на
 * прежней нагрузке к новой отношения не имеют. Но занятие без ответа правило
 * пропускает, а человек отвечает не всегда — и совет «пора взять жёстче»
 * оставался на экране после того, как резинку уже взяли.
 */
describe('Правило прогрессии: смена нагрузки', () => {

    /** Занятие с доп. весом (резинка — тоже доп. вес); null — подход без ответа. */
    const с = (вес, ...rir) => rir.map((r) => (r === null ? { reps: 10, weight: вес } : { reps: 10, weight: вес, rir: r }));

    it('до смены совет есть: два «легко» на одной нагрузке', () => {
        equal(reserve.verdict([с(20, HIGH), с(20, HIGH)]).verdict, 'harder');
    });

    it('резинку добавили, а ответа на новой ещё нет — совета «жёстче» уже нет', () => {
        equal(reserve.verdict([с(20, HIGH), с(20, HIGH), с(33.5, null)]).verdict, null,
            'совет исполнен, и повторять его нечего');
    });

    it('на новой нагрузке нужны свои два занятия', () => {
        equal(reserve.verdict([с(20, HIGH), с(20, HIGH), с(33.5, HIGH)]).verdict, null, 'один ответ на новой — мало');
        equal(reserve.verdict([с(20, HIGH), с(20, HIGH), с(33.5, HIGH), с(33.5, HIGH)]).verdict, 'harder');
    });

    it('вес сняли — это тоже смена: старые ответы не в счёт', () => {
        equal(reserve.verdict([с(33.5, HIGH), с(33.5, HIGH), с(20, null)]).verdict, null);
    });

    it('«почти отказ» на новой нагрузке тоже считается только с неё', () => {
        equal(reserve.verdict([с(20, LOW), с(20, LOW), с(33.5, null)]).verdict, null);
        equal(reserve.verdict([с(20, HIGH), с(33.5, LOW), с(33.5, LOW)]).verdict, 'easier');
    });

    it('без веса у всех занятий правило работает, как раньше', () => {
        equal(reserve.verdict([занятие(HIGH), занятие(HIGH)]).verdict, 'harder');
    });

    it('разминочный подход легче рабочего сменой не считается: смотрит на самый тяжёлый', () => {
        const день = (рабочий) => [{ reps: 10, weight: 10 }, { reps: 10, weight: рабочий, rir: HIGH }];

        equal(reserve.verdict([день(20), день(20)]).verdict, 'harder');
        equal(reserve.verdict([день(20), день(25)]).verdict, null, 'а 20 → 25 — смена');
    });

    it('нагрузка сравнивается до сотых: 13,5 — это 13,50', () => {
        equal(reserve.verdict([с(13.5, HIGH), с(13.500000001, HIGH)]).verdict, 'harder');
    });

    it('считается число ответов на нынешней нагрузке, а не всех', () => {
        equal(reserve.verdict([с(20, HIGH), с(20, HIGH), с(33.5, HIGH)]).seen, 1);
    });
});
