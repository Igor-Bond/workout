/**
 * Резервная копия, экспорт и импорт (§41 ТЗ).
 *
 * Работает независимо от облака: файл на диске не зависит от того, жив ли
 * проект Firebase, оплачен ли он и не сменил ли пользователь учётную
 * запись. Для личных данных за годы это единственная копия, которая целиком
 * во власти владельца.
 */

import { dbService } from './db.js';
import { migrations } from './migrations.js';
import { sync } from './sync.js';
import { merge, SYNCED, SYNCED_SETTINGS } from '../core/merge.js';
import { config } from '../config.js';
import { t } from '../core/i18n.js';
import { format } from '../core/format.js';

/**
 * Версия формата файла. Растёт, когда меняется состав или смысл полей.
 *
 * 2 — в файл добавлено то, что человек сказал о себе сам: профиль, план,
 * журнал решений и цель по шагам (Р-152). Файл второй версии старое
 * приложение не примет и скажет обновиться — это честнее, чем принять его и
 * молча восстановить всё, кроме человека.
 */
const FORMAT = 2;

/** Чей это файл. Пишется при выгрузке и сверяется при загрузке — одно слово на оба места. */
const APP = 'workout';

/** Как назвать таблицу человеку. Имена в базе английские и служебные. */
const TABLE_WORDS = {
    exercises:  format.WORDS.exercise,
    templates:  format.WORDS.template,
    workouts:   format.WORDS.workout,
    bodyWeight: format.WORDS.weighIn,
    intake:     format.WORDS.meal
};

/** Запись из JSON: объект, но не массив и не пустота. */
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Ключ записи: непустая строка или число. Объект или пустота ключом не бывают. */
const годныйКлюч = (v) => (typeof v === 'string' && v !== '') || (typeof v === 'number' && Number.isFinite(v));

/** Поле-объект с признаком разметки: такого в наших записях не бывает (БЕЗ-01). */
const разметка = (v) => plain(v) && '__raw' in v;

/**
 * Копия значения без полей-разметки.
 *
 * Вывод на экран это уже не исполняет (ui.render признаёт разметкой только
 * то, что помечено клеймом приложения), но запись из файла не должна и
 * лежать в базе с такой начинкой: её прочитает ещё кто-нибудь, кроме
 * ui.render. Счёт отброшенного ведётся в `счёт.n` — человеку о находке
 * говорится вслух.
 */
function отсеять(value, счёт) {
    if (Array.isArray(value)) {
        const kept = value.filter((v) => {
            if (!разметка(v)) return true;

            счёт.n += 1;
            return false;
        });

        return kept.map((v) => отсеять(v, счёт));
    }

    if (!plain(value)) return value;

    const result = {};

    for (const [key, v] of Object.entries(value)) {
        // __proto__ из JSON приходит обычным ключом, а присвоенный — подменил бы прототип
        if (key === '__proto__') continue;

        if (разметка(v)) {
            счёт.n += 1;
            continue;
        }

        result[key] = отсеять(v, счёт);
    }

    return result;
}

export const backup = {

    FORMAT,

    /** Всё содержимое базы одним объектом. */
    async collect() {
        const data = {};

        for (const name of SYNCED) {
            data[name] = await dbService.changedSince(name, -1);
        }

        return {
            format: FORMAT,
            app: APP,
            exportedAt: Date.now(),
            data,

            /*
             * Сказанное о себе — вровень с историей (§41, Р-152).
             *
             * Профиль, план, журнал решений и цель по шагам лежат не в
             * таблицах, а в настройках, и в копию не попадали вовсе.
             * Восстановившись из файла, человек получал назад все свои
             * подходы и ни слова о себе: ни возраста, ни цели, ни плана, ни
             * записей о том, что и почему в программе меняли.
             *
             * Берутся те же строки, что уезжают в облако, и с теми же
             * отметками времени: так у файла и у обмена одно правило, чья
             * запись свежее.
             */
            state: await dbService.changedSettings(-1),

            // Только переносимые: длительность отдыха и режим выполнения
            // человек подбирает под себя один раз, и восстанавливать их
            // вручную на новом устройстве — лишняя работа (§41)
            settings: config.getPortable()
        };
    },

    /** Имя файла с датой: копии за разные дни не должны затирать друг друга. */
    fileName(at = Date.now()) {
        const d = new Date(at);
        const pad = (n) => String(n).padStart(2, '0');

        return `workout-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    },

    /** Выгрузка файлом. */
    async download() {
        const payload = await backup.collect();
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = backup.fileName(payload.exportedAt);
        document.body.appendChild(link);
        link.click();
        link.remove();

        // Отпускаем память не сразу: часть браузеров ещё читает ссылку
        setTimeout(() => URL.revokeObjectURL(url), 10000);

        // Когда сделана последняя копия, нужно знать, чтобы напомнить, когда
        // пора следующую (ДАН-08, Р-256): о давности копии больше сказать нечем
        config.set('lastBackupAt', payload.exportedAt);

        return payload;
    },

    /**
     * Разбор файла с проверками.
     *
     * Принимаются два вида файлов:
     *
     *   - копия этого приложения — { format, data: { ... } };
     *   - выгрузка версии 1 — массив истории из localStorage, как его
     *     достаёт tools/export-v1.html. Он нужен, чтобы забрать историю из
     *     другого браузера или профиля, где приложение открывалось раньше:
     *     localStorage привязан к источнику, и иначе те данные не достать.
     *
     * Файл более новой версии отклоняется: молча пропустить незнакомые поля
     * значит потерять их при следующей выгрузке.
     */
    parse(text) {
        let parsed;

        try {
            parsed = JSON.parse(text);
        } catch {
            throw new Error(t('Файл не разбирается: это не JSON'));
        }

        // Выгрузка версии 1: голый массив либо обёртка с полем v1
        const v1 = Array.isArray(parsed) ? parsed
            : Array.isArray(parsed?.v1) ? parsed.v1
            : null;

        if (v1) {
            if (v1.length === 0) throw new Error(t('В файле нет ни одной тренировки'));
            return { kind: 'v1', app: APP, v1 };
        }

        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
            throw new Error(t('Не похоже на резервную копию трекера'));
        }

        if (parsed.app && parsed.app !== APP) {
            throw new Error(t('Файл от другого приложения'));
        }

        if (Number(parsed.format) > FORMAT) {
            throw new Error(t('Файл сделан более новой версией приложения — обновите его'));
        }

        return { kind: 'full', ...parsed };
    },

    /**
     * Что в файле, одной строкой — для окна подтверждения.
     *
     * Таблицы названы словами, а не именами из базы: «workouts: 12» —
     * это внутренность приложения, показанная человеку, и по-русски она
     * читалась не лучше, чем по-немецки. Незнакомая таблица (файл из
     * будущей версии) остаётся под своим именем: соврать про неё нечем.
     */
    describe(payload) {
        if (payload.kind === 'v1') {
            return t('{сколько} из прошлой версии', {
                сколько: format.count(payload.v1.length, format.WORDS.workout)
            });
        }

        const части = Object.entries(payload.data)
            .map(([name, list]) => {
                const количество = Array.isArray(list) ? list.length : 0;
                const слово = TABLE_WORDS[name];

                return слово ? format.count(количество, слово) : `${name}: ${количество}`;
            });

        /*
         * Про сказанное о себе говорится словами, а не числом (Р-152).
         *
         * «4 настройки» человеку не значат ничего: настройки — это слово из
         * внутренностей. А восстанавливая копию поверх своих данных, он
         * вправе знать, что вместе с историей приедут его профиль и план.
         */
        if (Array.isArray(payload.state) && payload.state.length) {
            части.push(t('сказанное о себе и план'));
        }

        return части.join(', ');
    },

    /**
     * Загрузка истории версии 1 (§37).
     *
     * Преобразование то же, что при обновлении с версии 1, и упражнения так
     * же склеиваются по названию с уже существующими.
     *
     * Тренировка с тем же временем начала считается уже загруженной:
     * повторный выбор того же файла не должен удваивать историю.
     */
    async restoreV1(records) {
        const known = await dbService.listExercises({ includeArchived: true });
        const existing = await dbService.listWorkouts({ status: null });
        const taken = new Set(existing.map((w) => w.startedAt));

        const result = migrations.convertV1(records, {
            newId: dbService.newId,
            knownExercises: known.map((e) => ({ id: e.id, nameKey: e.nameKey, kind: e.kind }))
        });

        const fresh = result.workouts.filter((w) => !taken.has(w.startedAt));
        const freshIds = new Set(fresh.map((w) => w.id));

        // Упражнения, созданные только ради пропущенных тренировок, тоже не нужны
        const usedExercises = new Set(
            result.sets.filter((s) => freshIds.has(s.workoutId)).map((s) => s.exerciseId)
        );

        await dbService.bulkImport({
            exercises: result.exercises.filter((e) => usedExercises.has(e.id)),
            workouts: fresh,
            sets: result.sets.filter((s) => freshIds.has(s.workoutId))
        });

        return {
            workouts: fresh.length,
            skipped: result.workouts.length - fresh.length,
            unreadable: result.skipped.length
        };
    },

    /**
     * Разбор файла до первой записи в базу (ДАН-01).
     *
     * Читает файл целиком и возвращает готовый к записи набор, ничего не
     * пишет и не стирает. Негодный файл отклоняется здесь — пока терять нечего.
     *
     * Строгость зависит от режима, и это не прихоть:
     *
     *   - «Заменить всё» — всё или ничего. Запись, которую пропустили при
     *     замене, пропала бы насовсем: прежняя история уже стёрта.
     *   - «Объединить» — по возможности. Прежняя история на месте, и
     *     негодную запись можно пропустить, назвав число пропущенных.
     *
     * Структурная порча (раздел не списком) отклоняет файл в обоих режимах:
     * так не выглядит ни один файл, который мы выгружали.
     */
    async prepare(payload, { mode = 'merge' } = {}) {
        const replace = mode === 'replace';
        const данные = payload.data;

        const порча = () => new Error(t('Файл повреждён: разделы устроены не так, как у копии трекера.'));

        if (!plain(данные)) throw порча();
        if (payload.state != null && !Array.isArray(payload.state)) throw порча();
        if (payload.settings != null && !plain(payload.settings)) throw порча();

        const plan = {
            replace,
            state: [],
            tables: {},
            workouts: [],
            settings: payload.settings || null,
            counts: {},
            skipped: 0,
            cleaned: 0
        };

        const счёт = { n: 0 };
        let записейВФайле = 0;

        /*
         * Сказанное о себе кладётся по тому же правилу, что и записи
         * (Р-152): при замене — как есть, при слиянии — только если
         * входящее свежее здешнего.
         */
        for (const row of payload.state || []) {
            if (!plain(row) || !SYNCED_SETTINGS.includes(row.key)) continue;

            записейВФайле += 1;

            const local = replace ? null : await dbService.getSettingRow(row.key);
            if (merge.resolve(local, row) !== 'take-remote') continue;

            plan.state.push({ key: row.key, value: отсеять(row.value, счёт), updatedAt: row.updatedAt });
        }

        for (const name of SYNCED) {
            const records = данные[name];

            if (records === undefined || records === null) continue;
            if (!Array.isArray(records)) throw порча();

            const accepted = [];
            const workouts = [];

            for (const record of records) {
                записейВФайле += 1;

                if (!backup.recordFits(name, record)) {
                    plan.skipped += 1;
                    continue;
                }

                const local = replace ? null : await dbService.getRaw(name, record.id);
                if (merge.resolve(local, record) !== 'take-remote') continue;

                const clean = отсеять(record, счёт);

                if (name === 'workouts') workouts.push(merge.unpackWorkout(clean));
                else accepted.push(clean);
            }

            plan.tables[name] = accepted;
            plan.workouts.push(...workouts);
            plan.counts[name] = accepted.length + workouts.length;
        }

        plan.cleaned = счёт.n;

        if (replace && plan.skipped) {
            console.warn('[Копия] Повреждённых записей:', plan.skipped);

            throw new Error(t(
                'В файле повреждённых записей: {сколько}. «Объединить» пропустит их и загрузит остальное.',
                { сколько: plan.skipped }
            ));
        }

        // Замена пустым файлом — стирание под видом восстановления
        if (replace && записейВФайле === 0) {
            throw new Error(t('В файле нет ни одной записи, заменять нечем.'));
        }

        return plan;
    },

    /**
     * Годится ли запись для базы: то, без чего она не ляжет или сломает чтение.
     *
     * Не полная проверка схемы, а пороги, на которых всё падало: ключ,
     * отметка времени и у тренировки — список подходов, каждый со своим
     * ключом. Тренировка с sets: null роняла разбор (деструктуризация не
     * подставляет [] вместо null), а подход без ключа не ложился в базу
     * после того, как база уже была стёрта.
     */
    recordFits(name, record) {
        if (!plain(record) || !годныйКлюч(record.id)) return false;

        if (record.updatedAt != null && !Number.isFinite(record.updatedAt)) return false;

        if (name !== 'workouts' || record.sets === undefined) return true;

        return Array.isArray(record.sets)
            && record.sets.every((set) => plain(set) && годныйКлюч(set.id));
    },

    /**
     * Загрузка данных из файла.
     *
     * mode = 'merge' — по тому же правилу, что и облако: побеждает запись с
     * большим updatedAt. mode = 'replace' — прежние данные стираются.
     *
     * Порядок важен и не случаен (ДАН-01): сначала файл разбирается целиком,
     * потом одной транзакцией стирается и пишется. Негодный файл или сбой
     * посреди записи не стоят ни одной записи.
     */
    async restore(payload, { mode = 'merge' } = {}) {
        if (payload.kind === 'v1') return backup.restoreV1(payload.v1);

        const plan = await backup.prepare(payload, { mode });

        await dbService.applySnapshot({
            replace: plan.replace,
            state: plan.state,
            tables: plan.tables,
            workouts: plan.workouts
        });

        // Настройки не версионируются метками времени, поэтому правило
        // «побеждает свежее» к ним неприменимо: раз файл выбран, берём то,
        // что в нём. Хранятся они не в базе, откатить их нельзя — потому
        // после записи, а не до
        if (plan.settings) plan.counts.settings = config.setPortable(plan.settings);

        /*
         * Отметки обмена после загрузки устарели (ДАН-05).
         *
         * Принятые из файла записи несут свои старые updatedAt, которые
         * меньше отметки последнего обмена: отбор «изменённое позже» их не
         * видел, и восстановленная история оставалась только на этом
         * устройстве. При замене курсор приёма, наоборот, стоял там, где
         * стоял до стирания, и свежее из облака не приезжало.
         *
         * Сброс означает полный проход в обе стороны, где свежесть решает
         * updatedAt записи, а не её положение относительно отметки. Поднимать
         * updatedAt загруженным записям нельзя: файл старого дня победил бы
         * правку, сделанную на втором устройстве после него.
         */
        sync.reset();

        return { ...plan.counts, skipped: plan.skipped, cleaned: plan.cleaned };
    }
};
