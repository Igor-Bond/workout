/**
 * Обмен и сохранность: тихие расхождения (П5, ДАН-03, 04, 06, 07, 08, Р-256).
 *
 * Пять находок аудита одного рода: данные расходятся с облаком или пропадают,
 * а ни один экран об этом не говорит. Каждая проверена на подставном облаке
 * (helpers/cloud.js) тем сценарием, которым её нашли: часы убежали, двойник
 * упражнения влился на другом устройстве, вход сменился, браузер вытеснил
 * хранилище, обмен месяц молчал.
 */

import { describe, it, equal, assert } from '../runner.js';
import { dbService } from '../../js/services/db.js';
import { sync } from '../../js/services/sync.js';
import { auth } from '../../js/services/auth.js';
import { config } from '../../js/config.js';
import { merge } from '../../js/core/merge.js';
import { migrations } from '../../js/services/migrations.js';
import { backup } from '../../js/services/backup.js';
import { storageGuard } from '../../js/services/storage.js';
import { safety } from '../../js/core/safety.js';
import { profile } from '../../js/modules/profile.js';
import { dialog } from '../../js/core/dialog.js';
import { дождаться, press } from '../helpers/dom.js';
import { fakeCloud, connect } from '../helpers/cloud.js';

const СУТКИ = 86400000;
const МИНУТА = 60000;

/** Чистая база и обмен, доигравший до конца (как в e2e.test.js). */
async function clean() {
    await дождаться(() => !sync.inProgress);

    await dbService.open();
    await dbService.wipe();
}

/** Упражнение «с другого устройства»: как оно лежит в облаке. */
const чужое = (id, name, updatedAt) => ({
    id, name, nameKey: migrations.normalizeName(name),
    kind: 'weight', group: '', howTo: '', archived: false,
    createdAt: updatedAt, updatedAt
});

// ================== ДАН-03: часы устройств ==================

describe('Обмен: часы устройств расходятся (ДАН-03)', () => {

    it('чужая запись из будущего не двигает отметку отправки вперёд', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            // Часы другого устройства убежали на месяц вперёд
            cloud.write('exercises', чужое('чужое-1', 'Из будущего', Date.now() + 30 * СУТКИ));

            await sync.run({ silent: true });

            const уехала = Math.round((sync.getLastSync() - Date.now()) / СУТКИ);
            assert(sync.getLastSync() <= Date.now(), `отметка последнего обмена ушла в будущее на ${уехала} суток`);

            // То, что записано после обмена, обязано уехать, а не застрять за чужой отметкой
            const новое = await dbService.createExercise({ name: 'Записано после обмена' });
            await sync.run({ silent: true });

            assert(cloud.get('exercises', новое.id), 'новое упражнение не уехало в облако');
        } finally {
            restore();
        }
    });

    it('принятая запись из будущего ложится с настоящим временем', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            cloud.write('exercises', чужое('чужое-1', 'Из будущего', Date.now() + 30 * СУТКИ));

            await sync.run({ silent: true });

            const строка = await dbService.getRaw('exercises', 'чужое-1');

            assert(строка, 'запись принята');
            assert(строка.updatedAt <= Date.now() + 10 * МИНУТА,
                'метка из будущего осталась бы победителем во всех будущих спорах с этой записью');
        } finally {
            restore();
        }
    });

    it('небольшое расхождение часов принимается как есть', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const метка = Date.now() + МИНУТА;
            cloud.write('exercises', чужое('чужое-1', 'Часы чуть вперёд', метка));

            await sync.run({ silent: true });

            equal((await dbService.getRaw('exercises', 'чужое-1')).updatedAt, метка,
                'минута вперёд — обычное дело, порядок правок не трогаем');
        } finally {
            restore();
        }
    });

    it('часы откатились назад: записанное после отката всё равно уезжает', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            await dbService.createExercise({ name: 'До отката' });
            await sync.run({ silent: true });

            // Часы сбросили на месяц назад: прошлый обмен теперь «в будущем»
            sync.setLastSync(Date.now() + 30 * СУТКИ);

            const новое = await dbService.createExercise({ name: 'После отката часов' });
            await sync.run({ silent: true });

            assert(cloud.get('exercises', новое.id), 'запись, сделанная после отката часов, не уехала');
            assert(sync.getLastSync() <= Date.now(), 'и отметка вернулась к настоящему');
        } finally {
            restore();
        }
    });

    it('отметка не уходит дальше начала обмена, сколько бы ни было принято', () => {
        const принято = [{ updatedAt: 1000 + 30 * СУТКИ }, { updatedAt: 1500 }];

        equal(merge.nextSince(1000, принято), 1000);
    });

    it('метка из будущего приводится к «сейчас», а обычная не трогается', () => {
        const сейчас = 1_000_000;

        equal(merge.tame({ id: 'a', updatedAt: сейчас + 30 * СУТКИ }, сейчас).updatedAt, сейчас);
        equal(merge.tame({ id: 'a', updatedAt: сейчас + МИНУТА }, сейчас).updatedAt, сейчас + МИНУТА);
        equal(merge.tame({ id: 'a', updatedAt: сейчас - СУТКИ }, сейчас).updatedAt, сейчас - СУТКИ);
        equal(merge.tame({ id: 'a' }, сейчас).updatedAt, undefined, 'у записи без метки метки и не появляется');
    });
});

// ================== ДАН-04: двойник упражнения ==================

describe('Обмен: во что влился двойник (ДАН-04)', () => {

    /** Двойник с подходом и победитель; в облаке двойник уже надгробие. */
    async function сДвойником(cloud) {
        const двойник = await dbService.createExercise({ name: 'Двойник', kind: 'reps' });
        const победитель = await dbService.createExercise({ name: 'Победитель', kind: 'reps' });

        const w = await dbService.createWorkout({ type: 'Силовая', plan: [
            { exerciseId: двойник.id, plannedSets: 1, targetReps: 10, weight: 0, skipped: false }
        ]});

        await dbService.addSet({ workoutId: w.id, exerciseId: двойник.id, order: 1, setNumber: 1, reps: 10 });
        await dbService.finishWorkout(w.id);

        const t = Date.now() + 1000;

        cloud.write('exercises', { ...победитель });
        cloud.write('exercises', { ...двойник, deletedAt: t, updatedAt: t, mergedInto: победитель.id });

        return { двойник, победитель, w };
    }

    it('слияние пишет в надгробие, во что упражнение влилось', async () => {
        await clean();

        const исходное = await dbService.createExercise({ name: 'Исходное' });
        const цель = await dbService.createExercise({ name: 'Цель' });

        await dbService.mergeExercises(исходное.id, цель.id);

        const надгробие = await dbService.getRaw('exercises', исходное.id);

        assert(надгробие.deletedAt, 'исходное упражнение гасится');
        equal(надгробие.mergedInto, цель.id, 'и сказано, во что оно влилось');
    });

    it('подходы с устройства, не знавшего о слиянии, переезжают к победителю', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const { двойник, победитель, w } = await сДвойником(cloud);

            await sync.run({ silent: true });

            equal((await dbService.listSetsByExercise(победитель.id)).length, 1,
                'история двойника обязана оказаться у победителя');
            equal((await dbService.listSetsByExercise(двойник.id)).length, 0,
                'и не остаться на погашенном');

            const тренировка = await dbService.getWorkout(w.id);
            equal(тренировка.plan[0].exerciseId, победитель.id, 'план тренировки тоже');
            assert(тренировка.summary.exerciseIds.includes(победитель.id), 'и сводка');

            equal(cloud.get('workouts', w.id).sets[0].exerciseId, победитель.id,
                'переписанное уезжает в облако тем же обменом');
        } finally {
            restore();
        }
    });

    it('цепочка слияний ведёт к последнему победителю', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const первый = await dbService.createExercise({ name: 'Первый' });
            const средний = await dbService.createExercise({ name: 'Средний' });
            const последний = await dbService.createExercise({ name: 'Последний' });

            const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
            await dbService.addSet({ workoutId: w.id, exerciseId: первый.id, order: 1, setNumber: 1, reps: 5 });
            await dbService.finishWorkout(w.id);

            const t = Date.now() + 1000;

            cloud.write('exercises', { ...последний });
            cloud.write('exercises', { ...средний, deletedAt: t, updatedAt: t, mergedInto: последний.id });
            cloud.write('exercises', { ...первый, deletedAt: t, updatedAt: t, mergedInto: средний.id });

            await sync.run({ silent: true });

            equal((await dbService.listSetsByExercise(последний.id)).length, 1);
        } finally {
            restore();
        }
    });

    /*
     * Каждая ссылка проверяется отдельно: найдя любую, перенос переписывает
     * сразу всё, и общий сценарий не заметил бы, что одна из двух проверок
     * сломана (мутанты M52 и M53).
     */
    it('шаблон с двойником переписывается, даже когда ни подходов, ни планов нет', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const двойник = await dbService.createExercise({ name: 'Двойник', kind: 'reps' });
            const победитель = await dbService.createExercise({ name: 'Победитель', kind: 'reps' });

            const шаблон = await dbService.saveTemplate({
                name: 'С двойником',
                items: [{ exerciseId: двойник.id, plannedSets: 2, targetReps: 10, weight: 0, skipped: false }]
            });

            const t = Date.now() + 1000;

            cloud.write('exercises', { ...победитель });
            cloud.write('exercises', { ...двойник, deletedAt: t, updatedAt: t, mergedInto: победитель.id });

            await sync.run({ silent: true });

            equal((await dbService.getTemplate(шаблон.id)).items[0].exerciseId, победитель.id);
        } finally {
            restore();
        }
    });

    it('план тренировки с двойником переписывается, даже когда подходов на нём нет', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const двойник = await dbService.createExercise({ name: 'Двойник', kind: 'reps' });
            const победитель = await dbService.createExercise({ name: 'Победитель', kind: 'reps' });
            const другое = await dbService.createExercise({ name: 'Другое', kind: 'reps' });

            // План ссылается на двойника, а подходы записаны на другом упражнении
            const w = await dbService.createWorkout({ type: 'Силовая', plan: [
                { exerciseId: двойник.id, plannedSets: 1, targetReps: 10, weight: 0, skipped: false },
                { exerciseId: другое.id, plannedSets: 1, targetReps: 10, weight: 0, skipped: false }
            ]});
            await dbService.addSet({ workoutId: w.id, exerciseId: другое.id, order: 1, setNumber: 1, reps: 5 });
            await dbService.finishWorkout(w.id);

            const t = Date.now() + 1000;

            cloud.write('exercises', { ...победитель });
            cloud.write('exercises', { ...двойник, deletedAt: t, updatedAt: t, mergedInto: победитель.id });

            await sync.run({ silent: true });

            equal((await dbService.getWorkout(w.id)).plan[0].exerciseId, победитель.id);
        } finally {
            restore();
        }
    });

    it('тренировка с двойником приезжает уже после слияния — тоже переезжает', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const двойник = await dbService.createExercise({ name: 'Двойник', kind: 'reps' });
            const победитель = await dbService.createExercise({ name: 'Победитель', kind: 'reps' });

            const t = Date.now() + 1000;

            cloud.write('exercises', { ...победитель });
            cloud.write('exercises', { ...двойник, deletedAt: t, updatedAt: t, mergedInto: победитель.id });

            // Тренировка со второго устройства, которое слияния ещё не видело
            cloud.write('workouts', {
                id: 'чужая-тренировка', type: 'Силовая', name: '', templateId: null,
                status: 'done', note: '', startedAt: Date.now() - 3600000,
                finishedAt: Date.now() - 1800000, updatedAt: Date.now() - 1000,
                plan: [{ exerciseId: двойник.id, plannedSets: 1, targetReps: 10, weight: 0, skipped: false }],
                sets: [{
                    id: 'чужой-подход', workoutId: 'чужая-тренировка', exerciseId: двойник.id,
                    order: 1, setNumber: 1, reps: 12, performedAt: Date.now() - 3000000, updatedAt: Date.now() - 1000
                }]
            });

            await sync.run({ silent: true });

            equal((await dbService.listSetsByExercise(победитель.id)).length, 1,
                'подход пришёл в одном обмене со слиянием и обязан оказаться у победителя');
            equal((await dbService.getWorkout('чужая-тренировка')).plan[0].exerciseId, победитель.id);
        } finally {
            restore();
        }
    });
});

// ================== ДАН-06: смена учётной записи ==================

describe('Обмен: другая учётная запись (ДАН-06)', () => {

    it('при смене аккаунта вся локальная история уезжает в новое облако', async () => {
        await clean();
        const облакоА = fakeCloud({ uid: 'u1' });
        const restore = connect(облакоА);

        try {
            const старое = await dbService.createExercise({ name: 'Записано под первым аккаунтом' });
            await sync.run({ silent: true });
            assert(облакоА.get('exercises', старое.id), 'под первым аккаунтом уехало');

            const облакоБ = fakeCloud({ uid: 'u2' });
            auth.context = async () => облакоБ.ctx;

            const новое = await dbService.createExercise({ name: 'Записано под вторым аккаунтом' });
            const итог = await sync.run({ silent: true });

            assert(облакоБ.get('exercises', новое.id), 'новое уехало');
            assert(облакоБ.get('exercises', старое.id),
                'и старое тоже: иначе в облаке второго аккаунта почти ничего нет');
            equal(итог.account, 'changed', 'обмен сказал, что аккаунт другой');
        } finally {
            restore();
        }
    });

    it('тот же аккаунт ничего не сбрасывает', async () => {
        await clean();
        const облако = fakeCloud({ uid: 'u1' });
        const restore = connect(облако);

        try {
            await dbService.createExercise({ name: 'Одно' });
            await sync.run({ silent: true });

            const второй = await sync.run({ silent: true });

            equal(второй.sent, 0, 'менять было нечего');
            assert(второй.account !== 'changed');
        } finally {
            restore();
        }
    });

    it('устройство, не помнившее аккаунта, привязывается к нему и ничего не сбрасывает', async () => {
        await clean();
        const облако = fakeCloud({ uid: 'u1' });
        const restore = connect(облако);

        try {
            const давнее = await dbService.createExercise({ name: 'Давнее' });

            // Обмен был до появления привязки: отметка есть, аккаунта в памяти нет
            sync.setLastSync(Date.now());
            config.set('syncStamped', true);
            config.set('syncUid', null);

            const итог = await sync.run({ silent: true });

            equal(облако.get('exercises', давнее.id), undefined, 'старое не перекладывается без нужды');
            assert(итог.account !== 'changed');
            equal(config.get('syncUid'), 'u1', 'аккаунт запомнен');
        } finally {
            restore();
        }
    });

    it('sync.accountChanged знает чужой аккаунт', () => {
        config.set('syncUid', 'u1');

        equal(sync.accountChanged('u1'), false);
        equal(sync.accountChanged('u2'), true);

        config.set('syncUid', null);
        equal(sync.accountChanged('u2'), false, 'ни о каком аккаунте не помним — спорить не с чем');
    });
});

describe('Вход под другой учётной записью: подтверждение (ДАН-06)', () => {

    /** Вход подменён: аккаунт `новый`, ответ человека `ответ`; обмен и выход считаются. */
    async function сВходом(привязан, новый, ответ, проход) {
        const было = {
            signIn: auth.signIn, signOut: auth.signOut, run: sync.run,
            confirm: dialog.confirm, waiting: dialog.waiting, say: dialog.say, close: dialog.close,
            enabled: config.get('syncEnabled'), uid: config.get('syncUid')
        };
        const счёт = { вопросов: 0, запусков: 0, выходов: 0 };

        config.set('syncEnabled', false);
        config.set('syncUid', привязан);

        auth.signIn = async () => ({ uid: новый, email: 'проверка@example.com' });
        auth.signOut = async () => { счёт.выходов++; };
        sync.run = async () => { счёт.запусков++; return {}; };
        dialog.confirm = async () => { счёт.вопросов++; return ответ; };
        dialog.waiting = () => {};
        dialog.say = () => {};
        dialog.close = () => {};

        try {
            await проход(счёт);
        } finally {
            Object.assign(auth, { signIn: было.signIn, signOut: было.signOut });
            sync.run = было.run;
            Object.assign(dialog, { confirm: было.confirm, waiting: было.waiting, say: было.say, close: было.close });
            config.set('syncEnabled', было.enabled);
            config.set('syncUid', было.uid);
        }
    }

    it('другая запись: спрашивает, и отказ выходит без обмена', async () => {
        await сВходом('u1', 'u2', false, async (счёт) => {
            await press('sync-in');

            equal(счёт.вопросов, 1, 'человека спросили');
            equal(счёт.выходов, 1, 'отказ — выход из чужой записи');
            equal(счёт.запусков, 0, 'обмена не было');
            equal(config.get('syncEnabled'), false, 'и облако не включилось');
        });
    });

    it('другая запись: согласие запускает обмен', async () => {
        await сВходом('u1', 'u2', true, async (счёт) => {
            await press('sync-in');

            equal(счёт.вопросов, 1);
            equal(счёт.выходов, 0);
            equal(счёт.запусков, 1);
            equal(config.get('syncEnabled'), true);
        });
    });

    it('та же запись и первый вход не спрашивают', async () => {
        await сВходом('u1', 'u1', false, async (счёт) => {
            await press('sync-in');

            equal(счёт.вопросов, 0, 'та же запись — спрашивать нечего');
            equal(счёт.запусков, 1);
        });

        await сВходом(null, 'u9', false, async (счёт) => {
            await press('sync-in');

            equal(счёт.вопросов, 0, 'раньше ни под какой записью не обменивались');
            equal(счёт.запусков, 1);
        });
    });
});

// ================== ДАН-08: обмен молчал ==================

describe('Обмен: молчание видно (ДАН-08)', () => {

    it('тихое отключение входа записывается', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            Object.defineProperty(auth, 'isSignedIn', { configurable: true, get: () => false });

            const итог = await sync.run({ silent: true });

            equal(итог.skipped, 'signed-out');
            equal(config.get('syncEnabled'), false);
            equal(sync.problem()?.kind, 'signed-out', 'причину остановки можно прочитать');
            assert(sync.problem().at > 0);
        } finally {
            restore();
        }
    });

    it('осечка обмена запоминается, а удачный обмен её снимает', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            cloud.state.fail = true;
            await sync.run({ silent: true });

            equal(sync.problem()?.kind, 'error');
            equal(sync.problem()?.message, 'нет соединения');

            cloud.state.fail = false;
            await sync.run({ silent: true });

            equal(sync.problem(), null, 'удалось — значит, жалоб больше нет');
        } finally {
            restore();
        }
    });

    it('надгробия не убираются, если обмен был, а теперь выключен', () => {
        const было = { enabled: config.get('syncEnabled'), last: sync.getLastSync() };

        try {
            const срок = 5_000_000;

            // Обмен включён: не новее последнего обмена
            config.set('syncEnabled', true);
            sync.setLastSync(3_000_000);
            equal(sync.purgeBound(срок), 3_000_000);

            // Обмен тихо выключился, но был: удаления после него в облако не уехали
            config.set('syncEnabled', false);
            equal(sync.purgeBound(срок), 3_000_000, 'убрать надгробие значило бы вернуть удалённое из облака');

            // Облаком не пользовались вовсе: границы нет
            sync.setLastSync(0);
            equal(sync.purgeBound(срок), срок);
        } finally {
            config.set('syncEnabled', было.enabled);
            sync.setLastSync(было.last);
        }
    });

    it('выгрузка в файл запоминает время', async () => {
        await clean();
        const клик = HTMLAnchorElement.prototype.click;
        const было = config.get('lastBackupAt');

        // Файл на диск в проверке не нужен
        HTMLAnchorElement.prototype.click = function () {};

        try {
            config.set('lastBackupAt', 0);
            const до = Date.now();

            await backup.download();

            assert(Number(config.get('lastBackupAt')) >= до, 'когда сделана последняя копия — сказать нечем');
        } finally {
            HTMLAnchorElement.prototype.click = клик;
            config.set('lastBackupAt', было);
        }
    });
});

describe('Напоминание о копии: когда пора сказать (ДАН-08)', () => {

    const сейчас = 1_800_000_000_000;
    const база = {
        now: сейчас, syncOn: true, syncSignedOut: false,
        lastSync: сейчас - СУТКИ, lastBackup: 0,
        firstWorkoutAt: сейчас - 200 * СУТКИ, snoozedUntil: 0
    };

    it('всё в порядке — молчим', () => {
        equal(safety.warning(база), null);
    });

    it('вход перестал действовать — говорим первым', () => {
        const w = safety.warning({ ...база, syncOn: false, syncSignedOut: true, lastSync: сейчас - 40 * СУТКИ });

        equal(w?.kind, 'signed-out');
    });

    it('обмен включён, а не проходил больше недели', () => {
        const w = safety.warning({ ...база, lastSync: сейчас - 10 * СУТКИ });

        equal(w?.kind, 'sync-stale');
        equal(w?.days, 10);
    });

    it('обмен только включён и ещё не было — не пугаем', () => {
        equal(safety.warning({ ...база, lastSync: 0 }), null);
    });

    it('облака нет, а копия в файл давно не делалась', () => {
        const w = safety.warning({ ...база, syncOn: false, lastBackup: сейчас - 35 * СУТКИ });

        equal(w?.kind, 'no-backup');
        equal(w?.days, 35);
    });

    it('облака нет и копии не было ни разу', () => {
        const w = safety.warning({ ...база, syncOn: false });

        equal(w?.kind, 'no-backup');
        equal(w?.days, null);
    });

    it('свежая копия или свежее начало — молчим', () => {
        equal(safety.warning({ ...база, syncOn: false, lastBackup: сейчас - 5 * СУТКИ }), null);
        equal(safety.warning({ ...база, syncOn: false, firstWorkoutAt: сейчас - 3 * СУТКИ }), null,
            'у человека, который пользуется три дня, копий не требуют');
        equal(safety.warning({ ...база, syncOn: false, firstWorkoutAt: null }), null, 'данных нет — беречь нечего');
    });

    it('исправный обмен заменяет копию в файл', () => {
        equal(safety.warning({ ...база, syncOn: true, lastBackup: 0 }), null);
    });

    it('отложенное напоминание молчит до срока', () => {
        const задержка = { ...база, syncOn: false, snoozedUntil: сейчас + СУТКИ };

        equal(safety.warning(задержка), null);
        equal(safety.warning({ ...задержка, snoozedUntil: сейчас - 1 })?.kind, 'no-backup');
    });
});

// ================== ДАН-07: хранилище браузера ==================

describe('Хранилище браузера: закреплено ли (ДАН-07)', () => {

    /** Подменяет navigator.storage на время проверки. */
    async function сХранилищем(fake, проход) {
        Object.defineProperty(navigator, 'storage', { configurable: true, value: fake });

        try {
            return await проход();
        } finally {
            delete navigator.storage;
        }
    }

    it('просит закрепить, если ещё не закреплено', async () => {
        let просили = 0;

        await сХранилищем({
            persisted: async () => false,
            persist: async () => { просили++; return true; },
            estimate: async () => ({ usage: 5e6, quota: 5e8 })
        }, async () => {
            const состояние = await storageGuard.ask();

            equal(просили, 1);
            equal(состояние.persisted, true);
        });
    });

    it('уже закреплено — второй раз не просит', async () => {
        let просили = 0;

        await сХранилищем({
            persisted: async () => true,
            persist: async () => { просили++; return true; }
        }, async () => {
            const состояние = await storageGuard.ask();

            equal(просили, 0);
            equal(состояние.persisted, true);
        });
    });

    it('браузер отказал — это не ошибка, а состояние', async () => {
        await сХранилищем({
            persisted: async () => false,
            persist: async () => false
        }, async () => {
            const состояние = await storageGuard.ask();

            equal(состояние.supported, true);
            equal(состояние.persisted, false);
        });
    });

    it('без поддержки браузера не падает', async () => {
        await сХранилищем(undefined, async () => {
            const состояние = await storageGuard.ask();

            equal(состояние.supported, false);
        });
    });

    it('сбой внутри браузерного вызова не роняет запуск', async () => {
        await сХранилищем({
            persisted: async () => { throw new Error('нет доступа'); },
            persist: async () => { throw new Error('нет доступа'); }
        }, async () => {
            const состояние = await storageGuard.ask();

            equal(состояние.persisted, false);
        });
    });
});

// ================== Профиль: что видно человеку ==================

describe('Профиль: сохранность на виду (ДАН-07, ДАН-08)', () => {

    /** Профиль со входом, который уже проверен, и заданным состоянием обмена. */
    async function сВходом(настроить, проход) {
        const было = {
            configured: auth.isConfigured,
            enabled: config.get('syncEnabled'),
            last: sync.getLastSync(),
            backup: config.get('lastBackupAt'),
            ready: Object.getOwnPropertyDescriptor(auth, 'ready'),
            signed: Object.getOwnPropertyDescriptor(auth, 'isSignedIn')
        };

        auth.isConfigured = () => true;
        Object.defineProperty(auth, 'ready', { configurable: true, get: () => true });

        try {
            await настроить();
            return await проход();
        } finally {
            auth.isConfigured = было.configured;
            config.set('syncEnabled', было.enabled);
            sync.setLastSync(было.last);
            config.set('lastBackupAt', было.backup);
            Object.defineProperty(auth, 'ready', было.ready);
            Object.defineProperty(auth, 'isSignedIn', было.signed);
            sync.clearProblem?.();
        }
    }

    const вошёл = () => Object.defineProperty(auth, 'isSignedIn', { configurable: true, get: () => true });
    const невошёл = () => Object.defineProperty(auth, 'isSignedIn', { configurable: true, get: () => false });

    it('показано, закреплено ли хранилище, и можно попросить закрепить', async () => {
        await clean();

        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: { persisted: async () => false, persist: async () => false, estimate: async () => ({ usage: 1e6, quota: 1e9 }) }
        });

        try {
            const разметка = String(await profile.render());

            assert(разметка.includes('Хранилище браузера'), 'строка про хранилище есть');
            assert(разметка.includes('не закреплено'), 'и сказано, что не закреплено');
            assert(разметка.includes('data-action="storage-persist"'), 'и есть кнопка «Закрепить»');
        } finally {
            delete navigator.storage;
        }
    });

    it('закреплённому хранилищу кнопка не нужна', async () => {
        await clean();

        Object.defineProperty(navigator, 'storage', {
            configurable: true,
            value: { persisted: async () => true, persist: async () => true, estimate: async () => ({ usage: 1e6, quota: 1e9 }) }
        });

        try {
            const разметка = String(await profile.render());

            assert(разметка.includes('Хранилище браузера'));
            assert(!разметка.includes('не закреплено'));
            assert(!разметка.includes('data-action="storage-persist"'));
        } finally {
            delete navigator.storage;
        }
    });

    it('в резервной копии написано, когда выгружали в последний раз', async () => {
        await clean();

        await сВходом(() => { config.set('lastBackupAt', 0); }, async () => {
            const никогда = String(await profile.render());
            assert(никогда.includes('Последняя выгрузка'), 'строка есть');
            assert(никогда.includes('ещё не было'), 'и честно сказано, что ни разу');
        });

        await сВходом(() => { config.set('lastBackupAt', Date.now() - 3 * СУТКИ); }, async () => {
            const была = String(await profile.render());
            assert(была.includes('Последняя выгрузка'));
            assert(!была.includes('ещё не было'), 'вместо «ещё не было» стоит дата');
        });
    });

    it('давно не проходивший обмен назван, а не спрятан за датой', async () => {
        await clean();

        await сВходом(() => { config.set('syncEnabled', true); sync.setLastSync(Date.now() - 10 * СУТКИ); вошёл(); }, async () => {
            const разметка = String(await profile.render());

            assert(разметка.includes('Обмен не проходил уже 10 дней'), 'возраст обмена сказан словами');
        });
    });

    it('осечка обмена видна в профиле', async () => {
        await clean();

        await сВходом(() => {
            config.set('syncEnabled', true);
            sync.setLastSync(Date.now() - СУТКИ);
            вошёл();
            sync.markProblem?.({ kind: 'error', message: 'нет соединения' });
        }, async () => {
            const разметка = String(await profile.render());

            assert(разметка.includes('Последняя попытка не удалась: нет соединения'));
        });
    });

    it('тихое отключение входа видно там, где предлагают войти', async () => {
        await clean();

        await сВходом(() => {
            config.set('syncEnabled', false);
            невошёл();
            sync.markProblem?.({ kind: 'signed-out' });
        }, async () => {
            const разметка = String(await profile.render());

            assert(разметка.includes('вход перестал действовать'), 'человеку сказано, почему обмен встал');
            assert(разметка.includes('data-action="sync-in"'), 'и есть чем войти заново');
        });
    });
});

// ================== Мягкое удаление упражнения ==================

describe('Удаление упражнения не должно вернуться из облака', () => {

    it('удалённое упражнение остаётся надгробием, а не исчезает', async () => {
        await clean();

        const лишнее = await dbService.createExercise({ name: 'Заведено по ошибке' });
        await dbService.deleteExercise(лишнее.id);

        const строка = await dbService.getRaw('exercises', лишнее.id);

        assert(строка?.deletedAt, 'без надгробия второе устройство вернуло бы его обратно');
        equal((await dbService.listExercises({ includeArchived: true })).some((e) => e.id === лишнее.id), false,
            'в справочнике его уже нет');
    });

    it('надгробие уезжает в облако', async () => {
        await clean();
        const cloud = fakeCloud();
        const restore = connect(cloud);

        try {
            const лишнее = await dbService.createExercise({ name: 'Заведено по ошибке' });
            await sync.run({ silent: true });
            assert(cloud.get('exercises', лишнее.id), 'сперва оно в облаке');

            await dbService.deleteExercise(лишнее.id);
            await sync.run({ silent: true });

            assert(cloud.get('exercises', лишнее.id)?.deletedAt, 'удаление доехало надгробием');
        } finally {
            restore();
        }
    });

    it('то же название можно завести заново', async () => {
        await clean();

        const первое = await dbService.createExercise({ name: 'Повторное имя' });
        await dbService.deleteExercise(первое.id);

        const второе = await dbService.ensureExercise({ name: 'Повторное имя' });

        assert(второе.id !== первое.id, 'заведено новое, а не воскрешено погашенное');
        equal((await dbService.findExerciseByName('Повторное имя')).id, второе.id);
    });

    it('упражнение с историей по-прежнему не удаляется', async () => {
        await clean();

        const e = await dbService.createExercise({ name: 'С историей' });
        const w = await dbService.createWorkout({ type: 'Силовая', plan: [] });
        await dbService.addSet({ workoutId: w.id, exerciseId: e.id, order: 1, setNumber: 1, reps: 5 });

        let ошибка = null;
        try { await dbService.deleteExercise(e.id); } catch (err) { ошибка = err; }

        assert(ошибка, 'удалять упражнение с подходами нельзя');
        assert(!(await dbService.getRaw('exercises', e.id)).deletedAt);
    });
});
