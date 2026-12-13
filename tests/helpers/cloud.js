/**
 * Подставное облако и подключение к нему (§45.1).
 *
 * Раньше жило в e2e.test.js, но обмен проверяют уже несколько наборов, и
 * каждому нужен тот же Firestore в памяти: два списка операторов и лимитов
 * разошлись бы, а подставное облако, которое знает не всё, и было дефектом
 * ПРО-03. Здесь оно одно.
 */

import { sync } from '../../js/services/sync.js';
import { auth } from '../../js/services/auth.js';
import { config } from '../../js/config.js';

// ================== ОБЛАКО В ПАМЯТИ ==================

/** Больше операций в одном пакете Firestore не берёт. */
const ЛИМИТ_ПАКЕТА = 500;

/**
 * Сравнение, как его понимает запрос Firestore.
 *
 * Незнакомый оператор — ошибка, а не «всегда подходит»: молча принятый
 * оператор и был дефектом подставного облака (ПРО-03).
 */
function сравнить(a, op, b) {
    switch (op) {
        case '>': return a > b;
        case '>=': return a >= b;
        case '<': return a < b;
        case '<=': return a <= b;
        case '==': return a === b;
        default: throw new Error(`подставное облако не знает оператора «${op}»`);
    }
}

/** Значение условия: метка времени сводится к миллисекундам, остальное как есть. */
const число = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);

/**
 * Подставное хранилище вместо Firestore.
 *
 * Повторяет ровно ту часть API, которой пользуется sync.js: коллекции,
 * запрос по updatedAt, пакетную запись и setDoc. `fail` заставляет его
 * падать — так проверяется поведение без сети.
 */
export function fakeCloud({ uid = 'проверка' } = {}) {
    const data = new Map();          // «коллекция» → Map(id → документ)

    // readsBy — сколько документов вернулось по каждой коллекции, batches —
    // сколько операций было в каждом закрытом пакете
    const state = { fail: false, reads: 0, readsBy: {}, writes: 0, batches: [] };

    // Часы сервера: только растут и с часами устройства не связаны — ровно
    // это свойство и делает границу приёма надёжной
    let serverClock = 1_000_000;

    const collection = (name) => {
        if (!data.has(name)) data.set(name, new Map());
        return data.get(name);
    };

    const guard = () => {
        if (state.fail) throw new Error('нет соединения');
    };

    /** Проставляет серверное время вместо метки-заглушки. */
    const stamp = (value) => {
        const copy = structuredClone(value);
        if (copy.syncedAt?.__server) copy.syncedAt = (serverClock += 1);
        return copy;
    };

    const fs = {
        collection: (_db, _users, _uid, name) => ({ name }),
        doc: (target, ...rest) => (target?.name
            ? { collection: target.name, id: rest[0] }
            : { collection: '__profile__', id: rest.join('/') }),

        query: (ref, ...conditions) => ({ ref, conditions }),
        where: (field, op, value) => ({ field, op, value }),

        serverTimestamp: () => ({ __server: true }),
        Timestamp: { fromMillis: (ms) => ({ toMillis: () => ms }) },

        getDocs: async ({ ref, conditions }) => {
            guard();

            // Документ без отметки сервера обычному отбору невидим — так же,
            // как в настоящем Firestore: у поля, которого нет, нет и порядка.
            // Оператор читается всякий раз (ПРО-03, Р-250): раньше он
            // запоминался и игнорировался, и «новее» ничем не отличалось от
            // «старше», так что направление границы приёма не проверялось
            const docs = [...collection(ref.name).values()]
                .filter((d) => conditions.every((c) =>
                    d[c.field] !== undefined && сравнить(d[c.field], c.op, число(c.value))))
                .map((d) => ({ data: () => structuredClone(d) }));

            state.reads += docs.length;
            state.readsBy[ref.name] = (state.readsBy[ref.name] || 0) + docs.length;
            return { docs };
        },

        setDoc: async (ref, value) => {
            guard();
            state.writes += 1;
            collection(ref.collection).set(ref.id, stamp(value));
        },

        writeBatch: () => {
            const pending = [];
            return {
                set: (ref, value) => pending.push([ref, value]),
                commit: async () => {
                    guard();

                    // Настоящий Firestore отказывает пакету больше пятисот
                    // операций целиком, а не по частям (ПРО-03, Р-250)
                    if (pending.length > ЛИМИТ_ПАКЕТА) {
                        throw new Error(`Firestore: в пакете ${pending.length} операций, а можно не больше ${ЛИМИТ_ПАКЕТА}`);
                    }

                    state.batches.push(pending.length);

                    for (const [ref, value] of pending) {
                        state.writes += 1;
                        collection(ref.collection).set(ref.id, stamp(value));
                    }
                }
            };
        }
    };

    return {
        state,
        ctx: { fs, db: {}, uid },
        /*
         * `put` кладёт документ как есть — в том числе без отметки сервера.
         * Такими были документы до того, как syncedAt появился, и обычному
         * отбору они невидимы: на этом держится проверка «переклеймить всё».
         */
        put: (name, record) => collection(name).set(record.id, structuredClone(record)),

        /**
         * Запись «с другого устройства» — с отметкой сервера, как её
         * поставил бы Firestore.
         *
         * Нужна там, где обменов в сценарии больше одного. Без отметки
         * документ виден только полному проходу, а граница приёма к тому
         * времени уже сдвинулась — и чужая правка тихо не приезжала. Ловилось
         * это не как дефект приложения, а как загадка: первый обмен работал,
         * третий нет.
         */
        write: (name, record) => collection(name)
            .set(record.id, structuredClone({ ...record, syncedAt: (serverClock += 1) })),
        get: (name, id) => collection(name).get(id),
        all: (name) => [...collection(name).values()]
    };
}

/** Включает обмен с подставным облаком и возвращает способ всё вернуть. */
export function connect(cloud) {
    const realContext = auth.context;
    const realConfigured = auth.isConfigured;
    const realInit = auth.init;

    auth.context = async () => cloud.ctx;
    auth.isConfigured = () => true;
    auth.init = async () => {};

    const descriptor = Object.getOwnPropertyDescriptor(auth, 'isSignedIn');
    Object.defineProperty(auth, 'isSignedIn', { configurable: true, get: () => true });

    config.set('syncEnabled', true);
    sync.reset();
    config.set('syncUid', null);
    sync.clearProblem();

    return () => {
        auth.context = realContext;
        auth.isConfigured = realConfigured;
        auth.init = realInit;
        Object.defineProperty(auth, 'isSignedIn', descriptor);
        config.set('syncEnabled', false);
        sync.reset();
        config.set('syncUid', null);
        sync.clearProblem();
    };
}
