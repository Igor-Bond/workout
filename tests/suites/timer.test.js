/**
 * Таймер отдыха (§16 ТЗ).
 *
 * Проверяется только арифметика сдвига: отсчёт ведётся по часам, и ждать
 * его в проверках нечего — а вот укоротить отдых в ноль можно случайно,
 * и тогда отсчёт оборвётся без сигнала там, где ждали кнопку.
 */

import { describe, it, equal, assert } from '../runner.js';
import { restTimer, REST_KEY } from '../../js/core/timer.js';
import { config } from '../../js/config.js';
import { press } from '../helpers/dom.js';

// Действия отдыха живут на экране выполнения: без импорта их некому
// зарегистрировать, и нажатие ушло бы в пустоту
import '../../js/modules/session.js';

/** Таймер молча не запускается, если отдых выключен в настройках. */
function запустить(seconds) {
    config.set('restEnabled', true);
    return restTimer.start(seconds);
}

describe('Сдвиг отдыха', () => {

    it('плюс продлевает', () => {
        запустить(60);
        const было = restTimer.remaining;

        restTimer.extend(30);

        assert(restTimer.remaining >= было + 29, `ожидалось около ${было + 30}, вышло ${restTimer.remaining}`);
        restTimer.stop();
    });

    it('минус укорачивает', () => {
        запустить(90);
        restTimer.extend(-30);

        assert(restTimer.remaining <= 61 && restTimer.remaining >= 59,
            `ожидалось около 60, вышло ${restTimer.remaining}`);
        restTimer.stop();
    });

    /*
     * Укоротить отдых до нуля — это «Пропустить», но без сигнала и без
     * нажатия на кнопку с этим словом. Пользователь, отнимающий последние
     * секунды, ждёт короткого отдыха, а не оборванного.
     */
    it('в ноль не укорачивает', () => {
        запустить(20);
        restTimer.extend(-30);

        assert(restTimer.running, 'отсчёт должен остаться');
        equal(restTimer.remaining, restTimer.SHORTEST);

        restTimer.stop();
    });

    it('несколько минусов подряд не уводят в минус', () => {
        запустить(60);
        restTimer.extend(-30);
        restTimer.extend(-30);
        restTimer.extend(-30);

        equal(restTimer.remaining, restTimer.SHORTEST);
        restTimer.stop();
    });

    it('остановленный таймер сдвигать нечего', () => {
        restTimer.stop();
        restTimer.extend(30);

        equal(restTimer.running, false, 'иначе кнопка воскрешала бы законченный отдых');
    });
});

/**
 * Границы длительности отдыха (§16).
 *
 * Длительность задаётся из двух мест — из профиля и с выполнения, — и
 * границы у них обязаны быть одни. Разъехавшись, они дали бы отдых, который
 * с одной стороны задать можно, а с другой нельзя.
 */
describe('Границы отдыха', () => {

    it('пустое и мусор — это «не задано», а не ноль', () => {
        for (const value of ['', null, undefined, 0, -30, 'полторы минуты']) {
            equal(restTimer.clamp(value), null, String(value));
        }
    });

    it('слишком короткое поднимается до наименьшего', () => {
        equal(restTimer.clamp(1), restTimer.SHORTEST);
        equal(restTimer.clamp(restTimer.SHORTEST), restTimer.SHORTEST);
    });

    /*
     * Опечатка в поле, где ждут «90», однажды даёт «900» и дальше. Полчаса —
     * граница смысловая: дольше это уже не отдых между подходами.
     */
    it('слишком длинное срезается до получаса', () => {
        equal(restTimer.clamp(99999), restTimer.LONGEST);
        equal(restTimer.LONGEST, 1800);
    });

    it('обычные значения проходят как есть', () => {
        equal(restTimer.clamp(90), 90);
        equal(restTimer.clamp('480'), 480, 'из поля приходит строка');
        equal(restTimer.clamp(600.4), 600, 'дробные секунды округляются');
    });

    /*
     * Ползунок кончался на пяти минутах, и тем, кто тянет тяжёлое, его не
     * хватало: добирать приходилось кнопкой «+30 с» посреди отдыха. Длинный
     * отдых обязан доезжать до самого отсчёта, а не только до настроек.
     */
    it('длинный отдых доходит до отсчёта', () => {
        const было = config.get('restEnabled');

        try {
            config.set('restEnabled', true);
            restTimer.start(restTimer.clamp(600));

            assert(restTimer.running, 'отсчёт должен идти');
            assert(restTimer.remaining > 590, `осталось ${restTimer.remaining} с вместо десяти минут`);
        } finally {
            restTimer.stop();
            config.set('restEnabled', было);
        }
    });
});


/**
 * Ввод длительности во время идущего отсчёта (§16, Р-81).
 *
 * Человек вспоминает про паузу посреди неё и вводит её целиком — «сегодня же
 * десять минут», — а не остаток сверх прошедшего. Считать надо от начала
 * отдыха, и проверять это часами: сдвиг на разницу дал бы те же числа при
 * нулевом прошедшем времени и разошёлся бы только на настоящей паузе.
 */
describe('Вся длительность отдыха', () => {

    /** Часы под управлением: ждать настоящие полторы минуты в проверке нечего. */
    function часы(from = 1700000000000) {
        const было = Date.now;
        let сейчас = from;

        Date.now = () => сейчас;

        return {
            вперёд: (ms) => { сейчас += ms; },
            вернуть: () => { Date.now = было; }
        };
    }

    it('введённое считается всей паузой, а не остатком', () => {
        const clock = часы();

        try {
            запустить(600);
            clock.вперёд(90000);

            equal(restTimer.retotal(120), true);
            equal(restTimer.remaining, 30,
                'две минуты от последнего подхода: полторы прошли, осталось полминуты');

            restTimer.retotal(600);
            equal(restTimer.remaining, 510,
                'второй ввод тоже считается от начала, а не от первого ввода');
        } finally {
            restTimer.stop();
            clock.вернуть();
        }
    });

    /*
     * Прошедшее уже больше введённого — отдых кончился. Оборвать его молча
     * нельзя: человек ждёт звука, а не тишины, и «Пропустить» он не нажимал.
     */
    it('уже прошедшая пауза кончается сигналом, и ровно одним', async () => {
        const clock = часы();
        let финишей = 0;
        const off = restTimer.on('finish', () => { финишей += 1; });

        try {
            запустить(600);
            clock.вперёд(20000);

            equal(restTimer.retotal(10), true);
            equal(restTimer.running, false, 'десять секунд отдыха давно прошли');

            // Отсчёт проверяет часы четыре раза в секунду
            await new Promise((r) => setTimeout(r, 400));

            equal(финишей, 1);
        } finally {
            off();
            restTimer.stop();
            clock.вернуть();
        }
    });

    it('границы те же, что у всякой длительности', () => {
        const clock = часы();

        try {
            запустить(600);

            restTimer.retotal(99999);
            equal(restTimer.remaining, restTimer.LONGEST, 'опечатка не даёт часовой паузы');

            equal(restTimer.retotal('полторы минуты'), false, 'мусор не трогает отсчёт');
            equal(restTimer.remaining, restTimer.LONGEST);
        } finally {
            restTimer.stop();
            clock.вернуть();
        }
    });

    it('законченному отдыху задавать нечего', () => {
        restTimer.stop();

        equal(restTimer.retotal(120), false, 'иначе ввод воскрешал бы законченный отдых');
        equal(restTimer.running, false);
    });
});


/**
 * Сигнал окончания выкладывается заранее (§16).
 *
 * Раньше звук играли в момент срабатывания, и это не работало дважды: на
 * iPhone контекст, созданный не по нажатию, стартует спящим, а свёрнутому
 * приложению браузер придерживает интервалы, к которым сигнал был привязан.
 */
describe('Сигнал отдыха', () => {

    const Ctx = window.AudioContext || window.webkitAudioContext;

    /** На какие моменты вперёд выложены тоны при таком-то действии. */
    function записать(действие) {
        const было = Ctx.prototype.createOscillator;
        const моменты = [];

        Ctx.prototype.createOscillator = function () {
            const osc = было.call(this);
            const start = osc.start.bind(osc);

            osc.start = (at) => {
                моменты.push(at - this.currentTime);
                return start(at);
            };

            return osc;
        };

        try { действие(); } finally { Ctx.prototype.createOscillator = было; }

        return моменты;
    }

    it('выкладывается на момент окончания, а не играется в конце', () => {
        config.set('restSound', true);

        const моменты = записать(() => запустить(30));
        restTimer.stop();

        assert(моменты.length > 0, 'при запуске отдыха звук должен быть уже выложен');
        assert(Math.abs(моменты[0] - 30) < 1, `первый тон ожидался около 30 с, вышло ${моменты[0]}`);
    });

    /*
     * Выложенное держится на своём сроке и не знает, что отдых продлили.
     * Без переклада сигнал прозвучал бы посреди паузы.
     */
    it('перекладывается при продлении', () => {
        config.set('restSound', true);
        запустить(30);

        const моменты = записать(() => restTimer.extend(60));
        restTimer.stop();

        assert(моменты.length > 0, 'продление обязано переложить сигнал');
        assert(моменты[0] > 80, `после +60 с первый тон ожидался около 90 с, вышло ${моменты[0]}`);
    });

    it('без звука в настройках ничего не выкладывается', () => {
        config.set('restSound', false);

        const моменты = записать(() => запустить(30));
        restTimer.stop();
        config.set('restSound', true);

        equal(моменты.length, 0);
    });
});

/**
 * Громкость сигнала отдыха (§16).
 *
 * Он звучит в тех же условиях, что сигналы интервальной программы, и должен
 * быть слышен так же. Раньше был втрое тише: средний уровень 0,028 против
 * 0,088 у «начали». Ухо слышит средний уровень, а не пик, — и разницу
 * слышало именно такой.
 */
describe('Громкость отдыха', () => {

    it('слышен наравне с сигналами программы и не срезается', async () => {
        const было = window.AudioContext;
        const contexts = [];

        class Offline extends OfflineAudioContext {
            constructor() {
                super(2, 44100 * 3, 44100);
                contexts.push(this);
            }
        }

        window.AudioContext = Offline;

        try {
            config.set('restEnabled', true);
            config.set('restSound', true);

            // Свежий модуль: звуковой контекст он заводит один раз и держит,
            // а нам нужен подменённый
            const { restTimer: fresh } = await import('../../js/core/timer.js?volume');

            fresh.start(1);

            const buffer = await contexts[contexts.length - 1].startRendering();

            let peak = 0;
            let square = 0;
            let count = 0;

            for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
                const data = buffer.getChannelData(channel);

                for (let i = 0; i < data.length; i++) {
                    const value = Math.abs(data[i]);
                    if (value > peak) peak = value;
                    square += value * value;
                    count += 1;
                }
            }

            const rms = Math.sqrt(square / count);

            assert(peak <= 0.95, `пик ${peak.toFixed(2)} — дорожка срежет верхушку`);
            assert(rms >= 0.05, `средний уровень ${rms.toFixed(3)} — тише сигналов программы`);
        } finally {
            window.AudioContext = было;
        }
    });
});

/**
 * Отдых переживает перезапуск (ЭР-03, Р-247).
 *
 * Время конца жило в переменных модуля. Телефон на паузе в пять-десять минут
 * убирают, систему выгружает приложение — и после возвращения полосы нет,
 * сигнал не прозвучит, а отдых растягивается без напоминания.
 *
 * Перезапуск здесь — это пустая память при уцелевшей записи в хранилище: то
 * есть ровно то, что остаётся от закрытого приложения.
 */
describe('Отдых после перезапуска', () => {

    /** Заводит отдых, запоминает запись и обнуляет память — как закрытое приложение. */
    function перезапустить(правка = (запись) => запись) {
        запустить(90);
        const запись = JSON.parse(localStorage.getItem(REST_KEY) || 'null');
        assert(запись, 'запуск отдыха обязан оставлять запись в хранилище');

        restTimer.stop();
        localStorage.setItem(REST_KEY, JSON.stringify(правка(запись)));
    }

    it('идущий отдых возвращается с оставшимся временем', () => {
        перезапустить((з) => ({ ...з, exerciseId: 'e1' }));
        equal(restTimer.running, false, 'после «закрытия» память пуста');

        equal(restTimer.restore(), true);
        assert(restTimer.running, 'отсчёт идёт');
        assert(restTimer.remaining >= 88 && restTimer.remaining <= 90, `осталось ${restTimer.remaining}`);
        equal(restTimer.exerciseId, 'e1');

        restTimer.stop();
    });

    it('кончившийся недавно отдых помнится как «закончился N назад»', () => {
        перезапустить((з) => ({ ...з, startedAt: з.startedAt - 270000, endsAt: Date.now() - 180000 }));

        equal(restTimer.restore(), false, 'идти уже нечему');
        equal(restTimer.running, false);
        assert(restTimer.lapsed >= 179 && restTimer.lapsed <= 185, `прошло ${restTimer.lapsed} с`);

        restTimer.stop();
        equal(restTimer.lapsed, 0, 'нажали «Понятно» — напоминание ушло');
        equal(localStorage.getItem(REST_KEY), null, 'и запись не осталась');
    });

    it('давно кончившийся отдых не воскресает', () => {
        перезапустить((з) => ({ ...з, startedAt: з.startedAt - 4000000, endsAt: Date.now() - 2400000 }));

        equal(restTimer.restore(), false);
        equal(restTimer.lapsed, 0, 'сорок минут назад — это уже не отдых между подходами');
        equal(localStorage.getItem(REST_KEY), null, 'запись убрана');
    });

    it('испорченная запись ничего не ломает', () => {
        localStorage.setItem(REST_KEY, '{не json');
        equal(restTimer.restore(), false);

        localStorage.setItem(REST_KEY, JSON.stringify({ endsAt: 'завтра' }));
        equal(restTimer.restore(), false);
        equal(localStorage.getItem(REST_KEY), null);
    });

    it('продление и «Пропустить» попадают в запись', () => {
        запустить(90);
        const до = JSON.parse(localStorage.getItem(REST_KEY)).endsAt;

        restTimer.extend(30);
        const после = JSON.parse(localStorage.getItem(REST_KEY)).endsAt;
        assert(после >= до + 29000, 'иначе после перезапуска вернётся прежний срок');

        restTimer.stop();
        equal(localStorage.getItem(REST_KEY), null, 'пропущенный отдых не возвращается');
    });

    it('новый подход гасит напоминание о прошлом отдыхе', () => {
        перезапустить((з) => ({ ...з, startedAt: з.startedAt - 270000, endsAt: Date.now() - 180000 }));
        restTimer.restore();
        assert(restTimer.lapsed > 0);

        запустить(60);
        equal(restTimer.lapsed, 0);
        restTimer.stop();
    });
});
