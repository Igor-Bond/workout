/**
 * Инвентарь: предметы и наборы (§69 ТЗ, Р-266).
 *
 * В профиле инвентарь лежал словами — «резинки, коврик»: тренеру этого хватает,
 * приложению нет. Приложение не знает, сколько у человека жёлтых резинок и
 * хватит ли их на ступень, которую назвал план; а ступень без того, из чего она
 * складывается, остаётся строкой, которую приходится расшифровывать самому.
 *
 * Здесь предмет — это вид, цвет, сколько всего и сколько весит один, а набор —
 * названная группа предметов: «связка» из четырёх резинок собирается один раз и
 * дальше называется одним словом. Ядро только хранит и считает: в базу оно не
 * ходит, названий не переводит и о медицине не судит.
 *
 * Килограммы необязательны. Человек резинки не взвешивал, и вписанное число —
 * его оценка, а не замер: пустое «≈ кг» — полноценный ответ, и ничего из-за него
 * не прячется. Поэтому набор, где вес известен не у всех частей, говорит об этом
 * (`complete: false`), а не выдаёт сумму известного за вес набора.
 *
 * Ограничения (колено, локоть) сюда не переезжают: они временные и медицинские,
 * живут в профиле и исполняются правилом (§58).
 */

/** Виды предметов: ключи, а не подписи — подписи переводятся при показе. */
export const KINDS = ['tube', 'loop', 'weight', 'other'];

/** Цвета резинок. Хранится ключ; как он выглядит, решает стиль. */
export const COLORS = ['yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'green', 'gray', 'black', 'white'];

/** Резинки по цветам одним нажатием: самые ходовые, по одной штуке. */
export const PRESET_TUBES = ['yellow', 'red', 'green', 'blue', 'black'];

/** Потолки, чтобы поломанная или чужая запись не раздула настройку. */
export const LIMITS = { items: 60, bundles: 20, parts: 20, total: 99, name: 60 };

export const EMPTY = { items: [], bundles: [] };

const обычный = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Целое от нуля до потолка; нечисло — запасное значение. */
const целое = (v, запасное, потолок) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return запасное;
    return Math.min(Math.max(n, 0), потолок);
};

/** Вес предмета: число от нуля, с точностью до сотой; пусто и мусор значат «не знаю». */
const вес = (v) => {
    if (v === null || v === undefined || v === '') return null;

    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

const имя = (v) => String(v ?? '').trim().slice(0, LIMITS.name);

/** Свободный идентификатор: по времени, а при совпадении — дальше по счёту. */
function новыйId(префикс, занятые, now = Date.now()) {
    const база = `${префикс}-${now.toString(36)}`;
    if (!занятые.has(база)) return база;

    for (let n = 2; ; n++) {
        if (!занятые.has(`${база}-${n}`)) return `${база}-${n}`;
    }
}

function предмет(сырой, занятые) {
    if (!обычный(сырой)) return null;

    const color = COLORS.includes(сырой.color) ? сырой.color : '';
    const name = имя(сырой.name);

    // Без названия и без цвета предмет не назвать — и показать нечем
    if (!name && !color) return null;

    const id = typeof сырой.id === 'string' && сырой.id && !занятые.has(сырой.id)
        ? сырой.id
        : новыйId('it', занятые);

    занятые.add(id);

    return {
        id,
        kind: KINDS.includes(сырой.kind) ? сырой.kind : 'other',
        name,
        color,
        total: целое(сырой.total, 1, LIMITS.total),
        kg: вес(сырой.kg)
    };
}

function части(сырые, предметы) {
    const ids = new Set(предметы.map((i) => i.id));
    const сумма = new Map();

    for (const часть of Array.isArray(сырые) ? сырые : []) {
        if (!обычный(часть) || !ids.has(часть.item)) continue;

        const сколько = целое(часть.count, 0, LIMITS.total);
        if (сколько < 1) continue;

        // Одна и та же резинка, названная дважды, — одна часть с двумя штуками
        сумма.set(часть.item, Math.min((сумма.get(часть.item) || 0) + сколько, LIMITS.total));
    }

    return [...сумма].map(([item, count]) => ({ item, count })).slice(0, LIMITS.parts);
}

// ================== РЕЗИНКА В ПОДХОДЕ (Р-267) ==================

/**
 * Корни русских названий цветов — для чтения ступени плана.
 *
 * Ступень пишет человек, и пишет в любом падеже: «жёлтая», «жёлтую», «жёлтой».
 * По корню узнаётся любой; ё и е не различаются, как и в названиях упражнений.
 */
const КОРНИ = {
    yellow: 'желт', orange: 'оранж', red: 'красн', pink: 'розов', purple: 'фиолет',
    blue: 'син', green: 'зелен', gray: 'сер', black: 'черн', white: 'бел'
};

const ЧИСЛА = { одна: 1, одну: 1, одно: 1, две: 2, два: 2, три: 3, четыре: 4 };

/** Слово для сравнения: без регистра, без ё, без скобок и лишних пробелов. */
const слово = (s) => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[().]/g, ' ').replace(/\s+/g, ' ').trim();

/** Одно ли слово с точностью до окончания: «связка» и «связку». */
function сродни(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;

    const короткое = Math.min(a.length, b.length);
    if (короткое < 4) return false;

    let n = 0;
    while (n < короткое && a[n] === b[n]) n++;

    return n >= короткое - 2;
}

/** Ключ предмета для сравнения со снимком: вид, цвет, название. */
const ключПредмета = (item) => `${item.kind}|${item.color || ''}|${слово(item.name)}`;
const ключСнимка = (e) => `${e.kind}|${e.color || ''}|${слово(e.name)}`;

/** Запись снимка: вид, штуки и то, что у предмета есть. Пустых ключей нет — облако их не любит. */
function запись(item, count) {
    const e = { kind: item.kind, count };

    if (item.color) e.color = item.color;
    if (item.name) e.name = item.name;

    return e;
}

export const inventory = {

    KINDS,
    COLORS,
    PRESET_TUBES,
    LIMITS,
    EMPTY,

    /**
     * Инвентарь с исправленными полями: хранимое могло быть частичным, старым
     * или испорченным, а приходит оно ещё и из облака, и из чужой копии.
     */
    normalize(stored) {
        const занятые = new Set();

        const items = (Array.isArray(stored?.items) ? stored.items : [])
            .map((сырой) => предмет(сырой, занятые))
            .filter(Boolean)
            .slice(0, LIMITS.items);

        const bundles = [];
        const занятыеНаборы = new Set();

        for (const сырой of Array.isArray(stored?.bundles) ? stored.bundles : []) {
            if (!обычный(сырой) || bundles.length >= LIMITS.bundles) continue;

            const name = имя(сырой.name);
            if (!name) continue;

            const id = typeof сырой.id === 'string' && сырой.id && !занятыеНаборы.has(сырой.id)
                ? сырой.id
                : новыйId('bn', занятыеНаборы);

            занятыеНаборы.add(id);
            bundles.push({ id, name, parts: части(сырой.parts, items) });
        }

        return { items, bundles };
    },

    /** Сказано ли хоть что-нибудь. */
    filled(inv) {
        const i = inventory.normalize(inv);
        return i.items.length > 0 || i.bundles.length > 0;
    },

    /** Предмет по идентификатору. */
    find(inv, id) {
        return (inv?.items || []).find((i) => i.id === id) || null;
    },

    /** Предметы одного вида в порядке, в каком их завели. */
    ofKind(inv, kind) {
        return (inv?.items || []).filter((i) => i.kind === kind);
    },

    /** Сколько штук всего — для строки «резинок 10». */
    pieces(inv, kind = null) {
        return (inv?.items || [])
            .filter((i) => !kind || i.kind === kind)
            .reduce((сумма, i) => сумма + i.total, 0);
    },

    /**
     * Добавить предмет. Возвращает { inventory, id } или null, если назвать
     * предмет нечем: ни слова, ни цвета.
     */
    add(inv, spec, now = Date.now()) {
        const текущий = inventory.normalize(inv);
        if (текущий.items.length >= LIMITS.items) return null;

        const занятые = new Set(текущий.items.map((i) => i.id));
        const новый = предмет({ ...spec, id: undefined }, занятые);
        if (!новый) return null;

        // Идентификатор по времени, а не из `предмет`: там он без отметки момента
        новый.id = новыйId('it', new Set(текущий.items.map((i) => i.id)), now);

        return { inventory: { ...текущий, items: [...текущий.items, новый] }, id: новый.id };
    },

    /** Поправить предмет. Названия не стереть: безымянный и бесцветный пропал бы из списка. */
    update(inv, id, patch) {
        const текущий = inventory.normalize(inv);
        const старый = inventory.find(текущий, id);
        if (!старый) return текущий;

        const склеенный = предмет({ ...старый, ...patch, id: старый.id }, new Set());
        if (!склеенный) return текущий;

        return { ...текущий, items: текущий.items.map((i) => (i.id === id ? склеенный : i)) };
    },

    /** Всего штук — по шагам «−» и «＋», от нуля до потолка. */
    step(inv, id, delta) {
        const item = inventory.find(inv, id);
        if (!item) return inventory.normalize(inv);

        return inventory.update(inv, id, { total: целое(item.total + Number(delta), item.total, LIMITS.total) });
    },

    /** Убрать предмет вместе с его местом в наборах: ссылка на ушедшее — это ошибка. */
    remove(inv, id) {
        const текущий = inventory.normalize(inv);

        return {
            items: текущий.items.filter((i) => i.id !== id),
            bundles: текущий.bundles.map((b) => ({ ...b, parts: b.parts.filter((p) => p.item !== id) }))
        };
    },

    /** Завести набор. Без названия набора нет. */
    addBundle(inv, { name, parts }, now = Date.now()) {
        const текущий = inventory.normalize(inv);
        const название = имя(name);

        if (!название || текущий.bundles.length >= LIMITS.bundles) return null;

        const id = новыйId('bn', new Set(текущий.bundles.map((b) => b.id)), now);

        return {
            inventory: { ...текущий, bundles: [...текущий.bundles, { id, name: название, parts: части(parts, текущий.items) }] },
            id
        };
    },

    /** Поправить набор: название и состав. */
    updateBundle(inv, id, { name, parts }) {
        const текущий = inventory.normalize(inv);
        const набор = текущий.bundles.find((b) => b.id === id);
        if (!набор) return текущий;

        const название = имя(name) || набор.name;

        return {
            ...текущий,
            bundles: текущий.bundles.map((b) => (b.id === id
                ? { id, name: название, parts: части(parts ?? b.parts, текущий.items) }
                : b))
        };
    },

    removeBundle(inv, id) {
        const текущий = inventory.normalize(inv);
        return { ...текущий, bundles: текущий.bundles.filter((b) => b.id !== id) };
    },

    /**
     * Чего в наборе не хватает: части, которых в наборе больше, чем у человека
     * в наличии. Человек уменьшил «всего» — набор, собранный раньше, должен об
     * этом сказать, а не молча остаться невозможным.
     */
    short(inv, набор) {
        return (набор?.parts || [])
            .map((part) => ({ item: inventory.find(inv, part.item), need: part.count }))
            .filter(({ item, need }) => item && need > item.total)
            .map(({ item, need }) => ({ id: item.id, need, have: item.total }));
    },

    /**
     * Вес набора, сколько известно.
     *
     * `complete` — известен вес каждой части. Сумма с неизвестным слагаемым —
     * нижняя граница, а не вес, и выдавать её за вес нельзя.
     */
    kg(inv, набор) {
        let сумма = 0;
        let complete = (набор?.parts || []).length > 0;

        for (const part of набор?.parts || []) {
            const item = inventory.find(inv, part.item);

            if (item && item.kg !== null) сумма += item.kg * part.count;
            else complete = false;
        }

        return { kg: Math.round(сумма * 100) / 100, complete };
    },

    /**
     * Что из PRESET_TUBES ещё не заведено как трубчатая резинка этого цвета.
     * Повторное нажатие «резинки по цветам» не плодит двойников.
     */
    missingPreset(inv) {
        const есть = new Set((inv?.items || []).filter((i) => i.kind === 'tube').map((i) => i.color));
        return PRESET_TUBES.filter((c) => !есть.has(c));
    },

    /**
     * Прочитать ступень плана по инвентарю: «связка + жёлтая» → части.
     *
     * Возвращает { parts: [{item, count}], unknown: [слова] }. Набор раскрывается
     * в свои части, цвет и название узнаются по корню. «Красная вместо жёлтой»
     * читается как красная: после «вместо» названо то, что снимают, а не берут.
     * Что не узнано, не теряется, а попадает в unknown — экран всё равно покажет
     * строку плана как она написана.
     */
    resolve(inv, текст) {
        const i = inventory.normalize(inv);
        const части = new Map();
        const неузнанные = [];

        const добавить = (id, n) => части.set(id, Math.min((части.get(id) || 0) + n, LIMITS.total));

        /*
         * Названия, в которых есть запятая, плюс или «и», вырезаются целиком до
         * разбора: иначе «связка, четыре цвета и добавка» рвалась бы на три куска
         * и не узнавалась ни в одном. Вырезанное заменяется плюсом, чтобы соседние
         * слова не слиплись.
         */
        let исходный = String(текст ?? '');

        const составные = [
            ...i.bundles.map((b) => ({ имя: b.name, свои: (n) => b.parts.forEach((p) => добавить(p.item, p.count * n)) })),
            ...i.items.filter((it) => it.name).map((it) => ({ имя: it.name, свои: (n) => добавить(it.id, n) }))
        ]
            .map((x) => ({ ...x, имя: x.имя.toLowerCase().replace(/ё/g, 'е').trim() }))
            .filter((x) => /[,;+]|\sи\s/.test(x.имя))
            .sort((a, b) => b.имя.length - a.имя.length);

        for (const { имя: н, свои } of составные) {
            const сравнимый = исходный.toLowerCase().replace(/ё/g, 'е');
            const at = сравнимый.indexOf(н);
            if (at < 0) continue;

            // Только слова целиком: «связка» не вырезается из «связкаА»
            const до = сравнимый[at - 1];
            const после = сравнимый[at + н.length];
            if ((до && /[\p{L}\d]/u.test(до)) || (после && /[\p{L}\d]/u.test(после))) continue;

            свои(1);
            исходный = `${исходный.slice(0, at)} + ${исходный.slice(at + н.length)}`;
        }

        for (const кусок of исходный.split(/\s*(?:\+|,|;|\sи\s)\s*/)) {
            let t = слово(кусок).split(/\s+вместо\s+/)[0].replace(/\s+вместе$/, '').trim();
            if (!t) continue;

            let n = 1;
            const счёт = t.match(/^(\d+|одну|одна|одно|две|два|три|четыре)\s+(.+)$/);

            if (счёт) {
                n = ЧИСЛА[счёт[1]] ?? Number(счёт[1]);
                t = счёт[2];
                n = Math.min(Math.max(Math.round(n) || 1, 1), LIMITS.total);
            }

            const набор = i.bundles.find((b) => сродни(слово(b.name), t));

            if (набор) {
                for (const p of набор.parts) добавить(p.item, p.count * n);
                continue;
            }

            // Точное название; потом цвет, и из нескольких одного цвета трубчатая
            // раньше замкнутой, без названия раньше с названием; и только потом
            // название «с точностью до окончания»: иначе «чёрная» плана находила бы
            // замкнутую «чёрная (ноги)» раньше простой трубчатой чёрной
            const найден = i.items.find((it) => it.name && слово(it.name) === t)
                || i.items
                    .filter((it) => it.color && t.startsWith(КОРНИ[it.color]) && t.length <= КОРНИ[it.color].length + 4)
                    .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.name ? 1 : 0) - (b.name ? 1 : 0))[0]
                || i.items.find((it) => it.name && сродни(слово(it.name), t));

            if (найден) добавить(найден.id, n);
            else неузнанные.push(кусок.trim());
        }

        return { parts: [...части].map(([item, count]) => ({ item, count })), unknown: неузнанные };
    },

    /**
     * Снимок резинок для записи в подход: вид, цвет, название, штуки.
     *
     * Без номеров предметов: предмет могут удалить или завести заново, а подход
     * остаётся, и по снимку он по-прежнему читается и сравнивается.
     */
    toGear(inv, parts) {
        return inventory.cleanGear((parts || [])
            .map(({ item, count }) => {
                const найден = inventory.find(inv, item);
                return найден ? запись(найден, count) : null;
            })
            .filter(Boolean));
    },

    /**
     * Снимок, приведённый к норме: хранимое приезжает и из облака, и из чужой
     * копии. Повторы складываются, потолки соблюдаются, без цвета и без
     * названия записи нет.
     */
    cleanGear(сырое) {
        const сумма = new Map();

        for (const e of Array.isArray(сырое) ? сырое : []) {
            if (!обычный(e)) continue;

            const color = COLORS.includes(e.color) ? e.color : '';
            const name = имя(e.name);
            if (!color && !name) continue;

            const count = целое(e.count, 0, LIMITS.total);
            if (count < 1) continue;

            const kind = KINDS.includes(e.kind) ? e.kind : 'other';
            const ключ = ключСнимка({ kind, color, name });
            const было = сумма.get(ключ);

            if (было) было.count = Math.min(было.count + count, LIMITS.total);
            else сумма.set(ключ, запись({ kind, color, name }, count));
        }

        return [...сумма.values()].slice(0, LIMITS.parts);
    },

    /** Одно и то же ли снаряжение; порядок записей не важен, «пусто» и «не сказано» — одно. */
    sameGear(a, b) {
        const вид = (g) => inventory.cleanGear(g).map((e) => `${ключСнимка(e)}×${e.count}`).sort().join(';');
        return вид(a) === вид(b);
    },

    /**
     * Разбор снимка: какой набор в нём целиком и что сверху.
     *
     * Набор берётся один — с наибольшим числом штук из тех, что покрыты целиком.
     * Нужен и для названия («связка + жёлтая»), и для окна выбора, где набор
     * стоит отдельным полем, а остальное — числами.
     */
    decompose(inv, gear) {
        const i = inventory.normalize(inv);
        const остаток = new Map(inventory.cleanGear(gear).map((e) => [ключСнимка(e), e.count]));
        const порядок = inventory.cleanGear(gear);

        let лучший = null;

        for (const b of i.bundles) {
            if (!b.parts.length) continue;

            const целиком = b.parts.every((p) => {
                const item = inventory.find(i, p.item);
                return item && (остаток.get(ключПредмета(item)) || 0) >= p.count;
            });

            const штук = b.parts.reduce((s, p) => s + p.count, 0);
            if (целиком && (!лучший || штук > лучший.штук)) лучший = { b, штук };
        }

        if (лучший) {
            for (const p of лучший.b.parts) {
                const ключ = ключПредмета(inventory.find(i, p.item));
                остаток.set(ключ, остаток.get(ключ) - p.count);
            }
        }

        const extras = порядок
            .map((e) => ({ ...e, count: остаток.get(ключСнимка(e)) || 0 }))
            .filter((e) => e.count > 0);

        return { bundle: лучший?.b || null, extras };
    },

    /** Снаряжение словами: «связка + жёлтая», «жёлтая × 2 + красная». Пустое — пустая строка. */
    describeGear(inv, gear, colors = {}) {
        const { bundle, extras } = inventory.decompose(inv, gear);

        return [
            bundle?.name,
            ...extras.map((e) => {
                const название = e.name || colors[e.color] || e.color;
                return e.count > 1 ? `${название} × ${e.count}` : название;
            })
        ].filter(Boolean).join(' + ');
    },

    /**
     * Хватает ли штук на ступень плана (Р-268).
     *
     * Ступень — слова, а в инвентаре — штуки. Читаем слова так же, как для
     * подхода, и сверяем с «всего» каждого предмета: набор и добавка считаются
     * вместе, потому что жёлтая в связке и жёлтая сверху — это две штуки, а не одна.
     *
     * Возвращает { short: [{item, need, have}], unknown: [слова] }. Неузнанное —
     * не «не хватает», а «в инвентаре такого нет»: это разные поправки (докупить
     * или поправить строку плана), и смешивать их значило бы путать человека.
     */
    lack(inv, текст) {
        const i = inventory.normalize(inv);
        const { parts, unknown } = inventory.resolve(i, текст);

        const short = parts
            .map(({ item, count }) => ({ item: inventory.find(i, item), need: count }))
            .filter(({ item, need }) => item && need > item.total)
            .map(({ item, need }) => ({ item, need, have: item.total }));

        return { short, unknown };
    },

    /**
     * Выше ли ступень, чем была: 'up', 'down', 'same', 'other' или null (Р-268).
     *
     * Повторения на разных резинках не сравнить: 42 на жёлтой — не то же, что 42 на
     * красной. Поэтому стрелка говорит о ступени, а не о числах. Но выдумывать порядок
     * цветов нельзя: у трубчатых он зависит от производителя, а килограммов человек не
     * знает. Поэтому:
     *
     *  — если одна ступень содержит всю другую и ещё что-то, она выше без всяких
     *    килограммов: «связка + жёлтая» поверх «связки»;
     *  — при перестановке («красная вместо жёлтой») — по килограммам, но только если
     *    вес известен у каждой резинки с обеих сторон: неизвестное не равно нулю;
     *  — иначе 'other': ступень сменилась, а выше или ниже — приложение не скажет.
     *
     * null — сравнивать не с чем: у одной из сторон резинки нет (старая тренировка
     * до инвентаря), и «выше» было бы выдумкой.
     */
    compare(inv, было, стало) {
        const а = inventory.cleanGear(было);
        const б = inventory.cleanGear(стало);

        if (!а.length || !б.length) return null;
        if (inventory.sameGear(а, б)) return 'same';

        const счёт = (g) => new Map(g.map((e) => [ключСнимка(e), e.count]));
        const содержит = (большой, малый) => [...малый].every(([k, n]) => (большой.get(k) || 0) >= n);

        const ма = счёт(а);
        const мб = счёт(б);

        if (содержит(мб, ма)) return 'up';
        if (содержит(ма, мб)) return 'down';

        const i = inventory.normalize(inv);

        const вес = (g) => {
            let сумма = 0;

            for (const e of g) {
                const item = i.items.find((it) => ключПредмета(it) === ключСнимка(e));
                if (!item || item.kg === null) return null;

                сумма += item.kg * e.count;
            }

            return сумма;
        };

        const было_ = вес(а);
        const стало_ = вес(б);

        if (было_ === null || стало_ === null || Math.abs(стало_ - было_) < 0.005) return 'other';

        return стало_ > было_ ? 'up' : 'down';
    },

    /**
     * Что на самом деле значит изменение повторений при этой смене ступени (Р-268, Р-269).
     *
     * Одно правило для всех, кто сравнивает два подхода: экрана выполнения («к прошлому
     * разу») и «Месяца» («с начала окна»). Разойдись они — одно и то же изменение у
     * одного читалось бы прибавкой, у другого провалом.
     *
     * delta — то, что вернул `records.delta`. Оценка (`better`) остаётся, только если
     * ступень не менялась или менялась в ту же сторону, что и повторения: больше
     * повторений на ступени выше — прибавка, меньше на ступени ниже — спад. Спад на
     * ступени выше — не провал, а прирост на ступени ниже — не заслуга, и тут оценки нет.
     * Без записанной резинки у обеих сторон ступени нет вовсе — и оценка прежняя.
     *
     * Возвращает { куда: 'up'|'down'|'same'|'other'|null, ступень: менялась ли, better }.
     */
    verdict(inv, delta, было, стало) {
        // Без записанной резинки у любой из сторон сравнивать не с чем — compare вернёт null
        const куда = inventory.compare(inv, было, стало);
        const ступень = куда === 'up' || куда === 'down' || куда === 'other';

        const better = !delta ? null
            : ступень && !((куда === 'up' && delta.better === true) || (куда === 'down' && delta.better === false))
                ? null
                : delta.better;

        return { куда, ступень, better };
    },

    /** Собрать снимок из набора и добавок: { bundle: id|null, extras: [{item, count}] }. */
    build(inv, { bundle = null, extras = [] } = {}) {
        const i = inventory.normalize(inv);
        const части = [];

        const набор = i.bundles.find((b) => b.id === bundle);
        if (набор) части.push(...набор.parts);

        for (const { item, count } of extras) {
            if (inventory.find(i, item) && count > 0) части.push({ item, count });
        }

        return inventory.toGear(i, части);
    },

    /** Ключ предмета и записи снимка — по нему окно выбора находит, что уже надето. */
    itemKey: ключПредмета,
    gearKey: ключСнимка,

    /**
     * Инвентарь словами — для сводки тренеру (§55).
     *
     * Подписи собирает тот, кто показывает: ядро не переводит. words —
     * { tube, loop, weight, other, bundles, colors: {ключ: подпись}, kg, number },
     * где number — форматирование дроби по языку (необязательно).
     * Предмет без названия называется цветом, как и на экране.
     */
    describe(inv, words = {}) {
        const i = inventory.normalize(inv);
        const строки = [];

        const название = (item) => item.name || words.colors?.[item.color] || item.color;

        // Разделитель дроби зависит от языка, а язык ядру не известен: число
        // форматирует тот, кто вызывает. Без него — русская запятая.
        const число = words.number || ((v) => String(v).replace('.', ','));

        const пишем = (item) => {
            const части = [`${название(item)} × ${item.total}`];
            if (item.kg !== null) части.push(`≈ ${число(item.kg)} ${words.kg}`);

            return части.length > 1 ? `${части[0]} (${части[1]})` : части[0];
        };

        for (const kind of KINDS) {
            const список = inventory.ofKind(i, kind);
            if (список.length) строки.push(`${words[kind]}: ${список.map(пишем).join(', ')}`);
        }

        if (i.bundles.length) {
            const наборы = i.bundles.map((b) => {
                const состав = b.parts
                    .map((p) => inventory.find(i, p.item))
                    .map((item, n) => (item ? `${название(item)}${b.parts[n].count > 1 ? ` × ${b.parts[n].count}` : ''}` : null))
                    .filter(Boolean)
                    .join(' + ');

                return состав ? `${b.name} = ${состав}` : b.name;
            });

            строки.push(`${words.bundles}: ${наборы.join('; ')}`);
        }

        return строки;
    }
};
