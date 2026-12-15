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
