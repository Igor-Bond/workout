/**
 * Экран «Инвентарь»: предметы и наборы (§69 ТЗ, Р-266).
 *
 * В «О себе» инвентарь лежит словами — тренеру их хватает. Здесь то, чего не
 * хватало приложению: сколько у человека жёлтых резинок, сколько весит одна,
 * из чего собрана «связка». На это опираются следующие шаги — выбор на подходе
 * и проверка, хватает ли предметов на ступень плана, — а пока экран сам по себе
 * полезен: он уходит в сводку тренеру и избавляет от записи «две жёлтые, две
 * красные» в заметках.
 *
 * Килограммы необязательны, и экран это говорит: резинки никто не взвешивал,
 * вписанное число — оценка. Пустое поле — полноценный ответ.
 *
 * Ограничения (колено, локоть) сюда не переехали и не переедут: они временные
 * и медицинские, живут в «О себе» и исполняются правилом (§58).
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { inventory, KINDS, COLORS, PRESET_TUBES } from '../core/inventory.js';
import { haptics } from '../core/haptics.js';
import { format } from '../core/format.js';
import { t } from '../core/i18n.js';
import { app } from '../app.js';
import { currentAthlete } from './athlete.js';

/** Ключ настройки, под которым лежит инвентарь. Синхронизируется (§39.1). */
export const INVENTORY_KEY = 'inventory';

/** Прочитать инвентарь. Всегда полный и исправный: хранимый мог быть частичным или чужим. */
export const currentInventory = async () => inventory.normalize(await dbService.getSetting(INVENTORY_KEY, null));

async function сохранить(inv) {
    await dbService.setSetting(INVENTORY_KEY, inv);
    haptics.tap();
    await app.render();
}

/**
 * Подписи видов и цветов собираются здесь, а не в ядре: ядро не переводит.
 * Функциями, а не константами — язык может смениться уже после загрузки модуля.
 */
export const kindLabels = () => ({
    tube: t('Трубчатые резинки'),
    loop: t('Замкнутые резинки'),
    weight: t('Веса и утяжелители'),
    other: t('Другое')
});

const kindOptions = () => ({
    tube: t('Трубчатая резинка'),
    loop: t('Замкнутая резинка'),
    weight: t('Вес: гиря, утяжелитель'),
    other: t('Другое')
});

export const colorLabels = () => ({
    yellow: t('жёлтая'),
    orange: t('оранжевая'),
    red: t('красная'),
    pink: t('розовая'),
    purple: t('фиолетовая'),
    blue: t('синяя'),
    green: t('зелёная'),
    gray: t('серая'),
    black: t('чёрная'),
    white: t('белая')
});

/** Как предмет называется на экране: словом, а без слова — цветом. */
export const itemName = (item) => item.name || colorLabels()[item.color] || '';

/**
 * Резинки подходов упражнения одной строкой (Р-267): в итогах и в истории упражнения.
 *
 * Одинаковые подряд сливаются: «Резинка: связка + жёлтая», если она одна на все
 * подходы, и «1–2: связка + жёлтая; 3: связка» — если менялась. Подходы без резинки
 * (до того, как завели инвентарь, или с выбором «без резинки») в списке стоят прочерком,
 * а если резинки нет ни в одном, строки нет вовсе.
 */
export function резинкиПодходов(sets, inv) {
    const группы = [];

    for (const set of sets) {
        const gear = inventory.cleanGear(set.gear);
        const последняя = группы[группы.length - 1];

        if (последняя && inventory.sameGear(последняя.gear, gear)) последняя.до = set.setNumber;
        else группы.push({ gear, от: set.setNumber, до: set.setNumber });
    }

    if (!группы.some((g) => g.gear.length)) return '';

    const назвать = (gear) => inventory.describeGear(inv, gear, colorLabels()) || '—';

    if (группы.length === 1) return t('Резинка: {что}', { что: назвать(группы[0].gear) });

    return t('Резинка по подходам: {что}', {
        что: группы.map((g) => `${g.от === g.до ? g.от : `${g.от}–${g.до}`}: ${назвать(g.gear)}`).join('; ')
    });
}

/** Цветная точка. Одним цветом ничего не сообщается: рядом всегда стоит название. */
const точка = (color) => ui.html`<span class="gear-dot gear-${color || 'none'}" aria-hidden="true"></span>`;

const кг = (value) => `≈ ${format.weight(value)} ${t('кг')}`;

function строкаПредмета(item) {
    const название = itemName(item);

    return ui.html`
        <div class="gear-row">
            ${точка(item.color)}
            <button class="gear-name" data-action="inv-edit" data-id="${item.id}"
                    aria-label="${t('Изменить: {название}', { название })}">
                <span class="gear-title">${название}</span>
                ${item.kg !== null ? ui.html`<span class="gear-kg">${кг(item.kg)}</span>` : ''}
            </button>
            <span class="gear-count">
                <button class="gear-step" data-action="inv-step" data-id="${item.id}" data-delta="-1"
                        aria-label="${t('Меньше: {название}', { название })}">−</button>
                <span class="gear-total">${t('всего {n}', { n: item.total })}</span>
                <button class="gear-step" data-action="inv-step" data-id="${item.id}" data-delta="1"
                        aria-label="${t('Больше: {название}', { название })}">＋</button>
            </span>
        </div>
    `;
}

function строкаНабора(inv, набор) {
    const нехватка = inventory.short(inv, набор);
    const вес = inventory.kg(inv, набор);

    return ui.html`
        <div class="limit">
            <div class="limit-head">
                <strong>${набор.name}</strong>
                ${вес.complete
                    ? ui.html`<span class="hint">${кг(вес.kg)}</span>`
                    : набор.parts.length ? ui.html`<span class="hint">${t('вес известен не у всех частей')}</span>` : ''}
            </div>

            ${набор.parts.length ? ui.html`
                <div class="gear-parts">
                    ${набор.parts.map((part) => {
                        const item = inventory.find(inv, part.item);
                        return ui.html`<span class="gear-part">${точка(item.color)}${itemName(item)}${part.count > 1 ? ` × ${part.count}` : ''}</span>`;
                    })}
                </div>
            ` : ui.html`<p class="hint">${t('Пока пуст: нажмите «Изменить» и укажите состав.')}</p>`}

            ${нехватка.map(({ id, need, have }) => ui.html`
                <p class="hint is-bad">${t('Не хватает: {название} — в наборе {need}, в наличии {have}', {
                    название: itemName(inventory.find(inv, id)), need, have
                })}</p>
            `)}

            <div class="row-links">
                <button class="link-btn" data-action="inv-bundle-edit" data-id="${набор.id}">${t('Изменить')}</button>
                <button class="link-btn is-danger" data-action="inv-bundle-drop" data-id="${набор.id}">${t('Удалить')}</button>
            </div>
        </div>
    `;
}

export const inventoryScreen = {

    title: 'Инвентарь',
    nav: 'profile',

    async render() {
        const inv = await currentInventory();
        const профиль = await currentAthlete();
        const подписи = kindLabels();
        const цветаДляПресета = inventory.missingPreset(inv);

        return ui.html`
            ${ui.raw(ui.title(t('Инвентарь'),
                t('Резинки, веса и наборы: сколько всего и сколько весит. Килограммы необязательны — это ваша оценка, а не замер.')))}

            ${KINDS.map((kind) => {
                const список = inventory.ofKind(inv, kind);
                if (!список.length) return '';

                return ui.html`
                    <div class="card">
                        <div class="card-title">${подписи[kind]}</div>
                        ${список.map(строкаПредмета)}
                    </div>
                `;
            })}

            ${inv.items.length === 0 ? ui.html`<p class="hint">${t('Пока ничего не заведено.')}</p>` : ''}

            <div class="card">
                ${цветаДляПресета.length === PRESET_TUBES.length ? ui.html`
                    <button class="btn btn-ghost" data-action="inv-preset">${t('＋ Резинки по цветам')}</button>
                    <p class="hint">${t('Жёлтая, красная, зелёная, синяя и чёрная — по одной штуке. Количество и вес поправите после.')}</p>
                ` : ''}

                <button class="btn btn-accent" data-action="inv-add">${t('＋ Предмет')}</button>
            </div>

            <!--
                Наборы — названная группа предметов (Р-266): «связка» собирается
                один раз и дальше называется одним словом. Без предметов собирать
                нечего, и кнопка вместо молчаливого пустого окна говорит почему.
            -->
            <div class="card">
                <div class="card-title">${t('Наборы')}</div>
                <p class="hint">${t('Собираются один раз и дальше называются одним словом, например «связка».')}</p>

                ${inv.bundles.map((набор) => строкаНабора(inv, набор))}

                ${inv.items.length
                    ? ui.html`<button class="btn btn-ghost" data-action="inv-bundle-add">${t('＋ Набор')}</button>`
                    : ui.html`<p class="hint">${t('Сначала заведите предметы.')}</p>`}
            </div>

            ${профиль.equipment.length ? ui.html`
                <p class="hint">${t('В профиле словами: {список}. Это по-прежнему уходит в сводку.', { список: профиль.equipment.join(', ') })}</p>
            ` : ''}

            <button class="btn btn-ghost" data-action="nav" data-screen="athlete">${t('← О себе')}</button>
        `;
    }
};

// ================== ДЕЙСТВИЯ ==================

/**
 * Вес из поля — числом или «не знаю».
 *
 * Поле текстовое, а не числовое, и это не оплошность: числовое поле диалога
 * превращает пустое в ноль, а ноль — это сказанное число. Для килограммов,
 * которых человек не знает, «пусто» и «ноль» — разные ответы. Заодно запятая
 * принимается как точка.
 */
const вес = (value) => {
    const текст = String(value ?? '').trim().replace(',', '.');
    return текст === '' ? null : Number(текст);
};

/** Форма предмета: одна на «добавить» и «изменить». */
async function формаПредмета(item = null) {
    const виды = kindOptions();
    const цвета = colorLabels();

    return dialog.form({
        title: item ? t('Изменить: {название}', { название: itemName(item) }) : t('Предмет'),
        fields: [
            {
                name: 'kind', label: t('Что это'), type: 'select', value: item?.kind || 'tube',
                options: KINDS.map((k) => ({ value: k, label: виды[k] }))
            },
            {
                name: 'name', label: t('Название'), value: item?.name || '',
                placeholder: t('например: гиря, коврик; у резинки можно только цвет')
            },
            {
                name: 'color', label: t('Цвет'), type: 'select', value: item?.color || '',
                options: [{ value: '', label: t('без цвета') }, ...COLORS.map((c) => ({ value: c, label: цвета[c] }))]
            },
            { name: 'total', label: t('Всего штук'), type: 'number', value: item?.total ?? 1 },
            {
                name: 'kg', label: t('Вес одной штуки, кг (приблизительно, можно оставить пустым)'),
                value: item?.kg ?? '', placeholder: '—'
            }
        ],
        extra: item ? t('Удалить') : null
    });
}

actions.on('inv-add', async () => {
    const ответ = await формаПредмета();
    if (!ответ) return;

    const добавлено = inventory.add(await currentInventory(), {
        kind: ответ.kind, name: ответ.name, color: ответ.color, total: ответ.total, kg: вес(ответ.kg)
    });

    // Без названия и без цвета предмет не назвать: молча не заводим
    if (!добавлено) return;

    await сохранить(добавлено.inventory);
});

actions.on('inv-edit', async (el) => {
    const inv = await currentInventory();
    const item = inventory.find(inv, el.dataset.id);
    if (!item) return;

    const ответ = await формаПредмета(item);
    if (!ответ) return;

    if (ответ.extra) {
        const ok = await dialog.confirm({
            title: t('Удалить «{название}»?', { название: itemName(item) }),
            text: t('Предмет уйдёт и из наборов, где он стоял.'),
            confirmText: t('Удалить'),
            danger: true
        });

        if (ok) await сохранить(inventory.remove(inv, item.id));
        return;
    }

    await сохранить(inventory.update(inv, item.id, {
        kind: ответ.kind, name: ответ.name, color: ответ.color, total: ответ.total, kg: вес(ответ.kg)
    }));
});

actions.on('inv-step', async (el) => {
    await сохранить(inventory.step(await currentInventory(), el.dataset.id, Number(el.dataset.delta)));
});

/** Резинки по цветам: только те, чего ещё нет, — повторное нажатие двойников не плодит. */
actions.on('inv-preset', async () => {
    let inv = await currentInventory();

    for (const color of inventory.missingPreset(inv)) {
        inv = inventory.add(inv, { kind: 'tube', color, total: 1 }).inventory;
    }

    await сохранить(inv);
});

/**
 * Форма набора: название и по полю на каждый предмет — сколько штук входит.
 *
 * Одним окном, а не перебором «выберите предмет — укажите число»: связку из
 * четырёх резинок собирают за четыре цифры, а не за восемь нажатий.
 */
async function формаНабора(inv, набор = null) {
    const текущие = new Map((набор?.parts || []).map((p) => [p.item, p.count]));

    const ответ = await dialog.form({
        title: набор ? t('Изменить: {название}', { название: набор.name }) : t('Набор'),
        text: t('Сколько штук каждого предмета входит в набор. Ноль — не входит.'),
        fields: [
            { name: 'name', label: t('Название'), value: набор?.name || '', required: true, placeholder: t('например: связка') },
            ...inv.items.map((item, n) => ({
                name: `part-${n}`,
                label: t('{название} — всего {n}', { название: itemName(item), n: item.total }),
                type: 'number',
                value: текущие.get(item.id) || 0
            }))
        ]
    });

    if (!ответ) return null;

    return {
        name: ответ.name,
        parts: inv.items
            .map((item, n) => ({ item: item.id, count: Math.min(Math.max(Math.round(ответ[`part-${n}`]) || 0, 0), item.total) }))
            .filter((p) => p.count > 0)
    };
}

actions.on('inv-bundle-add', async () => {
    const inv = await currentInventory();
    const набор = await формаНабора(inv);
    if (!набор) return;

    const добавлено = inventory.addBundle(inv, набор);
    if (!добавлено) return;

    await сохранить(добавлено.inventory);
});

actions.on('inv-bundle-edit', async (el) => {
    const inv = await currentInventory();
    const набор = inv.bundles.find((b) => b.id === el.dataset.id);
    if (!набор) return;

    const новый = await формаНабора(inv, набор);
    if (!новый) return;

    await сохранить(inventory.updateBundle(inv, набор.id, новый));
});

/** Набор удаляется с вопросом, предметы остаются: удалить набор — не значит выбросить резинки. */
actions.on('inv-bundle-drop', async (el) => {
    const inv = await currentInventory();
    const набор = inv.bundles.find((b) => b.id === el.dataset.id);
    if (!набор) return;

    const ok = await dialog.confirm({
        title: t('Удалить «{название}»?', { название: набор.name }),
        text: t('Предметы останутся, исчезнет только их общее имя.'),
        confirmText: t('Удалить'),
        danger: true
    });

    if (!ok) return;

    await сохранить(inventory.removeBundle(inv, набор.id));
});
