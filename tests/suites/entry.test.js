/**
 * Точка входа на подделках: ловушки, воркер, уборка, напоминание (ПРО-04, Р-257).
 *
 * Измеренное покрытие main.js было нулевым: запуск, регистрация воркера и
 * ловушки ошибок не исполнялись ни одной проверкой, и поломка любой из них не
 * дала бы красной сборки. Сам main.js поднимать нельзя — вместе с ним
 * поднялось бы всё приложение, — поэтому всё, что в нём решало что-то, вынесено
 * в модули с подставляемым окружением (core/traps.js, core/pwa.js,
 * services/cleanup.js, modules/care.js), и здесь они гоняются на подделках.
 */

import { describe, it, equal, assert } from '../runner.js';
import { db, dbService } from '../../js/services/db.js';
import { sync } from '../../js/services/sync.js';
import { config } from '../../js/config.js';
import { app } from '../../js/app.js';
import { journal } from '../../js/core/journal.js';
import { dialog } from '../../js/core/dialog.js';
import { updater } from '../../js/core/updater.js';
import { installTraps } from '../../js/core/traps.js';
import { registerServiceWorker } from '../../js/core/pwa.js';
import { суточнаяУборка } from '../../js/services/cleanup.js';
import { напомнитьПроСохранность, ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС } from '../../js/modules/care.js';
import { actions } from '../../js/core/actions.js';
import { дождаться, осесть, press } from '../helpers/dom.js';
import { fakeCloud, connect } from '../helpers/cloud.js';

const СУТКИ = 86400000;

// ================== ЛОВУШКИ ==================

describe('Ловушки упавшего', () => {

    /** Окно «Не удалось выполнить действие»: записывает, что собиралось показать. */
    function подменитьОкно() {
        const было = dialog.alert;
        const показано = [];

        dialog.alert = (options) => { показано.push(options); return Promise.resolve(true); };

        return { показано, вернуть: () => { dialog.alert = было; } };
    }

    it('упавшее действие попадает в журнал и на экран', async () => {
        journal.clear();
        const окно = подменитьОкно();
        const снять = installTraps(new EventTarget());

        try {
            actions.on('проба-ловушки', async () => { throw new Error('подход не записался'); });
            await press('проба-ловушки');

            const записи = journal.list();

            equal(записи.length, 1, 'журнал: одна запись');
            equal(записи[0].where, 'проба-ловушки', 'записано, какое действие упало');
            assert(записи[0].message.includes('подход не записался'));

            equal(окно.показано.length, 1, 'человек увидел окно');
            assert(окно.показано[0].text.includes('подход не записался'), 'в окне — причина');
        } finally {
            снять();
            окно.вернуть();
            journal.clear();
        }
    });

    it('ошибка страницы попадает в журнал', () => {
        journal.clear();
        const цель = new EventTarget();
        const снять = installTraps(цель);

        try {
            const событие = new Event('error');
            событие.error = new Error('отрисовка упала');
            цель.dispatchEvent(событие);

            const записи = journal.list();

            equal(записи.length, 1);
            equal(записи[0].where, 'страница');
            assert(записи[0].message.includes('отрисовка упала'));
        } finally {
            снять();
            journal.clear();
        }
    });

    it('ошибка без объекта записывается по тексту', () => {
        journal.clear();
        const цель = new EventTarget();
        const снять = installTraps(цель);

        try {
            // Ошибка из чужого скрипта приходит без объекта, только с текстом
            const событие = new Event('error');
            событие.message = 'Script error.';
            цель.dispatchEvent(событие);

            equal(journal.list().length, 1);
            assert(journal.list()[0].message.includes('Script error.'));
        } finally {
            снять();
            journal.clear();
        }
    });

    /*
     * Политика безопасности страницы режет молча (Р-259): запрещённый запрос
     * просто не уходит, а человек видит, что «обмен не идёт» или «вход не
     * открылся». Единственный след — событие страницы, и если его никто не
     * слушает, ошибка в списке разрешённых адресов находится только по
     * жалобе. В журнале она видна: какая директива и какой адрес.
     */
    it('отказ политики страницы попадает в журнал', () => {
        journal.clear();
        const цель = new EventTarget();
        const снять = installTraps(цель);

        try {
            const событие = new Event('securitypolicyviolation');
            событие.violatedDirective = 'connect-src';
            событие.blockedURI = 'https://sync.example.net/x';
            цель.dispatchEvent(событие);

            const записи = journal.list();

            equal(записи.length, 1);
            equal(записи[0].where, 'CSP');
            assert(записи[0].message.includes('connect-src'), 'названа директива');
            assert(записи[0].message.includes('https://sync.example.net/x'), 'назван запрещённый адрес');
        } finally {
            снять();
            journal.clear();
        }
    });

    it('после снятия ловушек отказ политики в журнал не идёт', () => {
        journal.clear();
        const цель = new EventTarget();

        installTraps(цель)();

        const событие = new Event('securitypolicyviolation');
        событие.violatedDirective = 'script-src';
        цель.dispatchEvent(событие);

        equal(journal.list().length, 0);
        journal.clear();
    });

    it('необработанное обещание попадает в журнал', () => {
        journal.clear();
        const цель = new EventTarget();
        const снять = installTraps(цель);

        try {
            const событие = new Event('unhandledrejection');
            событие.reason = new Error('динамический импорт отвалился');
            цель.dispatchEvent(событие);

            const записи = journal.list();

            equal(записи.length, 1);
            equal(записи[0].where, 'обещание');
            assert(записи[0].message.includes('динамический импорт отвалился'));
        } finally {
            снять();
            journal.clear();
        }
    });

    it('снятые ловушки молчат', async () => {
        journal.clear();
        const окно = подменитьОкно();
        const цель = new EventTarget();
        const снять = installTraps(цель);

        try {
            снять();

            const событие = new Event('error');
            событие.error = new Error('после снятия');
            цель.dispatchEvent(событие);

            actions.on('проба-снятой', async () => { throw new Error('и это тоже'); });
            await press('проба-снятой');

            equal(journal.list().length, 0, 'в журнал ничего не легло');
            equal(окно.показано.length, 0, 'окно не показано');
        } finally {
            окно.вернуть();
            journal.clear();
        }
    });
});

// ================== ВОРКЕР ==================

describe('Регистрация сервис-воркера', () => {

    /**
     * Подделка navigator: ровно то, чего касается registerServiceWorker.
     * `controller` — стояла ли страница под управлением воркера до загрузки.
     */
    function fakeNav({ controller = null, waiting = null, fail = false } = {}) {
        const слушатели = {};
        const отправлено = [];
        const регистрация = {
            waiting,
            installing: null,
            active: { postMessage: (m) => отправлено.push(m) },
            слушатели: {},
            addEventListener(type, fn) { (this.слушатели[type] ||= []).push(fn); },
            async update() {}
        };

        const nav = {
            serviceWorker: {
                controller,
                регистрация,
                зарегистрировано: [],
                register(url) {
                    this.зарегистрировано.push(url);
                    return fail ? Promise.reject(new Error('нельзя')) : Promise.resolve(регистрация);
                },
                ready: Promise.resolve(регистрация),
                addEventListener: (type, fn) => { (слушатели[type] ||= []).push(fn); }
            },
            слушатели,
            отправлено
        };

        return nav;
    }

    const подделкаАдреса = () => ({ перезагрузок: 0, reload() { this.перезагрузок += 1; } });

    /** Дать обещанию регистрации и ready доработать. */
    const доработать = async (запуск) => { await запуск; await осесть(5); };

    it('без поддержки воркеров ничего не делает и не падает', () => {
        equal(registerServiceWorker({ nav: {}, loc: подделкаАдреса() }), null);
    });

    it('регистрирует sw.js, подключает проверку обновлений и просит сверить запас', async () => {
        updater.use(null);
        const nav = fakeNav();

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса() }));

            equal(nav.serviceWorker.зарегистрировано, ['sw.js']);
            equal(updater.available, true, 'проверка обновлений получила регистрацию');
            equal(nav.отправлено, [{ type: 'verify-precache' }], 'воркера просят сверить запас для офлайна');
        } finally {
            updater.use(null);
        }
    });

    it('не удалось зарегистрировать — приложение продолжает работать', async () => {
        updater.use(null);
        const nav = fakeNav({ fail: true });
        const было = console.error;
        console.error = () => {};

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса() }));

            equal(updater.available, false);
        } finally {
            console.error = было;
            updater.use(null);
        }
    });

    it('скачанная ранее версия показывает полосу сразу', async () => {
        const nav = fakeNav({ controller: {}, waiting: { postMessage() {} } });
        let полос = 0;

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса(), onUpdate: () => { полос += 1; } }));

            equal(полос, 1, 'иначе полоса не появилась бы, пока её не нажмут из профиля');
        } finally {
            updater.use(null);
        }
    });

    it('первая установка полосу не показывает', async () => {
        const nav = fakeNav({ controller: null, waiting: { postMessage() {} } });
        let полос = 0;

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса(), onUpdate: () => { полос += 1; } }));

            equal(полос, 0, 'обновлять нечего: прежней версии не было');
        } finally {
            updater.use(null);
        }
    });

    it('найденная версия показывает полосу, когда докачалась', async () => {
        const nav = fakeNav({ controller: {} });
        let полос = 0;

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса(), onUpdate: () => { полос += 1; } }));

            const рег = nav.serviceWorker.регистрация;
            const sw = { state: 'installing', слушатели: [], addEventListener(_, fn) { this.слушатели.push(fn); } };

            рег.installing = sw;
            рег.слушатели.updatefound.forEach((fn) => fn());

            sw.state = 'installing';
            sw.слушатели.forEach((fn) => fn());
            equal(полос, 0, 'пока качается, полосы нет');

            sw.state = 'installed';
            sw.слушатели.forEach((fn) => fn());
            equal(полос, 1, 'докачалась — и полоса есть');
        } finally {
            updater.use(null);
        }
    });

    it('смена воркера перезагружает страницу один раз', async () => {
        const nav = fakeNav({ controller: {} });
        const адрес = подделкаАдреса();

        try {
            await доработать(registerServiceWorker({ nav, loc: адрес }));

            nav.слушатели.controllerchange.forEach((fn) => fn());
            nav.слушатели.controllerchange.forEach((fn) => fn());

            equal(адрес.перезагрузок, 1, 'два события подряд — одна перезагрузка');
        } finally {
            updater.use(null);
        }
    });

    it('первый воркер страницу не перезагружает', async () => {
        const nav = fakeNav({ controller: null });
        const адрес = подделкаАдреса();

        try {
            await доработать(registerServiceWorker({ nav, loc: адрес }));

            nav.слушатели.controllerchange.forEach((fn) => fn());

            equal(адрес.перезагрузок, 0, 'без этой проверки самая первая установка перезагрузила бы страницу');
        } finally {
            updater.use(null);
        }
    });

    it('«Обновить»: ожидающая версия получает просьбу и запасной срок на перезагрузку', async () => {
        const просьбы = [];
        const nav = fakeNav({ controller: {}, waiting: { postMessage: (m) => просьбы.push(m) } });
        const адрес = подделкаАдреса();
        const сроки = [];

        try {
            await доработать(registerServiceWorker({
                nav, loc: адрес, onUpdate() {},
                later: (fn, мс) => сроки.push({ fn, мс })
            }));

            await press('apply-update');

            equal(просьбы, [{ type: 'skip-waiting' }]);
            equal(сроки.length, 1);
            equal(сроки[0].мс, 4000, 'если controllerchange не придёт, кнопка всё равно что-то сделает');

            сроки[0].fn();
            equal(адрес.перезагрузок, 1);
        } finally {
            updater.use(null);
        }
    });

    it('«Обновить», когда ждать некому, просто перечитывает страницу', async () => {
        const nav = fakeNav({ controller: {}, waiting: null });
        const адрес = подделкаАдреса();
        const сроки = [];

        try {
            await доработать(registerServiceWorker({ nav, loc: адрес, later: (fn, мс) => сроки.push({ fn, мс }) }));

            await press('apply-update');

            equal(адрес.перезагрузок, 1, 'полоса осталась, а версия уже встала на место');
            equal(сроки.length, 0, 'запасной срок не нужен');
        } finally {
            updater.use(null);
        }
    });

    it('воркер спрашивает, ждать ли кнопки, и страница отвечает', async () => {
        const nav = fakeNav({ controller: {} });

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса() }));

            let ответ = null;
            const порт = { postMessage: (m) => { ответ = m; } };

            nav.слушатели.message.forEach((fn) => fn({ data: { type: 'can-wait-for-button' }, ports: [порт] }));

            equal(ответ, { ok: true }, 'без ответа воркер не дождался бы нажатия и встал сам');
        } finally {
            updater.use(null);
        }
    });

    it('чужие сообщения воркера не ломают страницу', async () => {
        const nav = fakeNav({ controller: {} });
        const было = console.log;
        let сказано = '';
        console.log = (...a) => { сказано += a.join(' '); };

        try {
            await доработать(registerServiceWorker({ nav, loc: подделкаАдреса() }));

            nav.слушатели.message.forEach((fn) => fn({ data: undefined, ports: [] }));
            nav.слушатели.message.forEach((fn) => fn({ data: { type: 'precache-restored', have: 3, restored: 9 }, ports: [] }));

            assert(сказано.includes('было 3, стало 9'), 'восстановление запаса названо в консоли');
        } finally {
            console.log = было;
            updater.use(null);
        }
    });
});

// ================== УБОРКА ==================

describe('Суточная уборка', () => {

    async function clean() {
        await дождаться(() => !sync.inProgress);

        await dbService.open();
        await dbService.wipe();
        sync.setLastSync(0);
    }

    /** Тренировка, удалённая указанное число суток назад. */
    async function похороненная(сутокНазад) {
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.finishWorkout(w.id);
        await dbService.deleteWorkout(w.id);

        await db.workouts.update(w.id, { deletedAt: Date.now() - сутокНазад * СУТКИ });
        return w;
    }

    it('убирает надгробие старше девяноста суток тому, кто облаком не пользуется', async () => {
        await clean();
        const w = await похороненная(100);

        const итог = await суточнаяУборка();

        equal(итог.skipped, undefined);
        equal(итог.removed.workouts, 1);
        equal(await db.workouts.get(w.id), undefined);
    });

    it('не убирает свежее удаление', async () => {
        await clean();
        const w = await похороненная(10);

        await суточнаяУборка();

        assert(await db.workouts.get(w.id), 'иначе удаление не доедет до другого устройства');
    });

    it('раз в сутки: повторный запуск ничего не делает', async () => {
        await clean();
        const w = await похороненная(100);

        await суточнаяУборка();
        const w2 = await похороненная(100);

        const итог = await суточнаяУборка();

        equal(итог, { skipped: true });
        assert(await db.workouts.get(w2.id), 'вторая уборка за сутки не должна была сработать');
        equal(await db.workouts.get(w.id), undefined, 'а первая своё сделала');
    });

    it('через сутки уборка снова работает', async () => {
        await clean();
        await суточнаяУборка();

        const w = await похороненная(100);
        const итог = await суточнаяУборка({ now: Date.now() + СУТКИ + 1000 });

        equal(итог.skipped, undefined);
        equal(await db.workouts.get(w.id), undefined);
    });

    it('при облаке не новее последнего обмена: удаление, не доехавшее до него, остаётся', async () => {
        await clean();
        const восстановить = connect(fakeCloud());

        try {
            const w = await похороненная(100);

            // Обмена ещё не было: граница нулевая, убирать нечего
            await суточнаяУборка();
            assert(await db.workouts.get(w.id), 'до первого обмена надгробие трогать нельзя');
        } finally {
            восстановить();
        }
    });

    it('после обмена убирается то, что старше и срока, и обмена', async () => {
        await clean();
        const восстановить = connect(fakeCloud());

        try {
            const старое = await похороненная(100);

            sync.setLastSync(Date.now());
            await суточнаяУборка();

            equal(await db.workouts.get(старое.id), undefined, 'обмен был уже после удаления');
        } finally {
            восстановить();
        }
    });

    it('обмен был до удаления: надгробие ждёт следующего обмена', async () => {
        await clean();
        const восстановить = connect(fakeCloud());

        try {
            const w = await похороненная(100);

            // Последний обмен прошёл 200 суток назад — удаление после него и не уезжало
            sync.setLastSync(Date.now() - 200 * СУТКИ);
            await суточнаяУборка();

            assert(await db.workouts.get(w.id));
        } finally {
            восстановить();
        }
    });
});

// ================== НАПОМИНАНИЕ ==================

describe('Напоминание о сохранности', () => {

    async function clean() {
        await дождаться(() => !sync.inProgress);

        await dbService.open();
        await dbService.wipe();

        sync.setLastSync(0);
        sync.clearProblem();
        config.set('careUntil', 0);
        config.set('lastBackupAt', 0);
        config.set('syncEnabled', false);

        document.querySelector('[data-banner="care"]')?.remove();
    }

    /** Тренировка, которой столько-то суток: «давно пользуется». */
    async function старожил(суток) {
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.finishWorkout(w.id);
        await db.workouts.update(w.id, { startedAt: Date.now() - суток * СУТКИ });
    }

    const полоса = () => document.querySelector('[data-banner="care"]');

    it('новичку и пустой базе молчит', async () => {
        await clean();

        equal(await напомнитьПроСохранность(), null);
        equal(полоса(), null);
    });

    it('давнему пользователю без облака и без файла говорит о копии', async () => {
        await clean();
        await старожил(45);

        const итог = await напомнитьПроСохранность();

        equal(итог.kind, 'no-backup');
        assert(полоса(), 'плашка на экране');
        assert(полоса().textContent.includes('Копия в файл'));
        assert(полоса().querySelector('[data-action="care-later"]'));
        assert(полоса().querySelector('[data-action="care-open"]'));

        полоса().remove();
    });

    it('свежая копия молчание возвращает', async () => {
        await clean();
        await старожил(45);
        config.set('lastBackupAt', Date.now() - 2 * СУТКИ);

        equal(await напомнитьПроСохранность(), null);
        equal(полоса(), null);
    });

    it('вход перестал действовать — об этом и плашка', async () => {
        await clean();
        sync.markProblem({ kind: 'signed-out' });

        const итог = await напомнитьПроСохранность();

        equal(итог.kind, 'signed-out');
        assert(полоса().textContent.includes('Обмен с облаком выключен'));

        полоса().remove();
        sync.clearProblem();
    });

    it('обмен молчит больше недели — плашка называет, сколько', async () => {
        await clean();
        const восстановить = connect(fakeCloud());

        try {
            sync.setLastSync(Date.now() - 9 * СУТКИ);

            const итог = await напомнитьПроСохранность();

            equal(итог.kind, 'sync-stale');
            assert(полоса().textContent.includes('9 дн'), `сказано, сколько: ${полоса().textContent}`);

            полоса().remove();
        } finally {
            восстановить();
        }
    });

    it('повторный вызов не плодит плашки', async () => {
        await clean();
        await старожил(45);

        await напомнитьПроСохранность();
        await напомнитьПроСохранность();

        equal(document.querySelectorAll('[data-banner="care"]').length, 1);

        полоса().remove();
    });

    it('«Позже» убирает плашку и откладывает её на три дня', async () => {
        await clean();
        await старожил(45);
        await напомнитьПроСохранность();

        const до = Date.now();
        await press('care-later');

        equal(полоса(), null, 'плашки нет');

        const отложено = Number(config.get('careUntil'));
        assert(отложено >= до + ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС && отложено <= Date.now() + ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС,
            `отложено на три дня: ${отложено - до}`);

        equal(await напомнитьПроСохранность(), null, 'в эти три дня не возвращается');
        equal(полоса(), null);
    });

    it('«В профиль» убирает плашку и ведёт в профиль', async () => {
        await clean();
        await старожил(45);
        await напомнитьПроСохранность();

        const было = app.go;
        let ушли = null;
        app.go = (экран) => { ушли = экран; };

        try {
            await press('care-open');

            equal(ушли, 'profile');
            equal(полоса(), null);
        } finally {
            app.go = было;
        }
    });
});
