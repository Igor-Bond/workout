/**
 * Зарядки: наборы утренней зарядки и основной из них (§73, Р-277).
 *
 * Набор — шаблон типа «Зарядка» (§8), поэтому правится, дублируется, удаляется
 * и запускается теми же действиями, что и любой шаблон; здесь они лишь
 * собраны отдельно от вечерних. Нового — «основной»: плашка «Зарядка» на
 * главной запускает его, а не гадает по истории.
 *
 * Состав набора владелец собирает сам. Приложение предлагает сохранить
 * последнюю проведённую зарядку одним нажатием — чтобы не набирать заново то,
 * что он делает каждое утро, — и собрать готовую зарядку «С гирей» (Р-278–Р-280).
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { format } from '../core/format.js';
import { t, i18n } from '../core/i18n.js';
import { localizeExercise, canonicalName } from '../i18n/exercises.js';
import { warmup, MAIN_KEY, KETTLEBELL } from '../core/warmup.js';
import { searchKey } from '../core/search.js';
import { migrations } from '../services/migrations.js';
import { howTo } from '../services/howto.js';
import { BACKGROUND } from '../core/rhythm.js';
import { app } from '../app.js';

function card(set, names, isMain) {
    const list = set.items
        .map((item) => names[item.exerciseId] || t('упражнение'))
        .join(', ');

    const totalSets = set.items.reduce((sum, i) => sum + (i.plannedSets || 0), 0);

    return ui.html`
        <div class="card">
            <div class="tpl-head">
                <div class="tpl-name">
                    ${set.name}
                    ${isMain ? ui.html`<span class="wm-badge">${t('Основной')}</span>` : ''}
                </div>
                <div class="tpl-meta">
                    ${format.count(set.items.length, format.WORDS.exercise)}
                    · ${format.count(totalSets, format.WORDS.set)}
                </div>
            </div>

            <p class="tpl-list">${list || t('Пусто')}</p>

            <button class="btn btn-accent" data-action="tpl-start" data-id="${set.id}">${t('Начать')}</button>

            ${isMain ? '' : ui.html`
                <button class="btn btn-ghost" data-action="wm-main" data-id="${set.id}">${t('Сделать основным')}</button>
            `}

            <div class="sess-tools">
                <button class="btn btn-ghost btn-sm" data-action="tpl-edit" data-id="${set.id}">${t('Изменить')}</button>
                <button class="btn btn-ghost btn-sm" data-action="tpl-copy" data-id="${set.id}">${t('Дублировать')}</button>
                <button class="btn btn-danger btn-sm" data-action="tpl-delete" data-id="${set.id}">${t('Удалить')}</button>
            </div>
        </div>
    `;
}

/** Последняя проведённая зарядка и её состав — если такого набора ещё нет. */
async function lastToSave(templates) {
    const last = warmup.lastDone(await dbService.listWorkouts());

    if (!last) return null;

    const items = warmup.itemsFromSets(await dbService.listSets(last.id));

    if (!items.length || warmup.hasComposition(templates, items)) return null;

    return items;
}

/**
 * Ключ названия упражнения для узнавания набора прежней версии: русское название
 * в нижнем регистре. Справочник на другом языке держит те же упражнения под
 * чужими именами, поэтому имена прежних версий известны и в переводе.
 */
function oldVersionKeys() {
    const карта = new Map();

    for (const ru of new Set(KETTLEBELL.oldVersions.flat())) {
        for (const имя of [ru, t(ru), localizeExercise({ name: ru }, i18n.lang).name]) карта.set(searchKey(имя), searchKey(ru));
    }

    return карта;
}

/** Набор прежней версии среди зарядок — или null. */
function findOldVersion(templates, exercises) {
    const карта = oldVersionKeys();
    const имена = new Map(exercises.map((e) => [e.id, searchKey(canonicalName(e.name) || e.name)]));

    return warmup.oldKettlebell(templates, (id) => карта.get(имена.get(id)) ?? имена.get(id) ?? '', [t(KETTLEBELL.name)]);
}

export const warmupsScreen = {

    title: 'Зарядки',
    nav: 'workout',

    async render() {
        const [templates, exercises, mainId] = await Promise.all([
            dbService.listTemplates(),
            dbService.listExercises({ includeArchived: true }),
            dbService.getSetting(MAIN_KEY, null)
        ]);

        const names = Object.fromEntries(exercises.map((e) => [e.id, e.name]));
        const sets = warmup.sets(templates);
        const main = warmup.main(templates, mainId);
        const toSave = await lastToSave(templates);
        const oldVersion = findOldVersion(templates, exercises);

        return ui.html`
            ${ui.title(t('Зарядки'), t('Наборы утренней зарядки: основной запускается плашкой «Зарядка» на главной'))}

            ${warmup.hasKettlebell(templates, [t(KETTLEBELL.name)]) ? '' : ui.html`
                <div class="card">
                    <div class="tpl-name">${t('Готовая зарядка с гирей')}</div>
                    <p class="tpl-list">${t('Один круг, по одному подходу, пауза 20 с: махи гирей двумя руками 10, гоблет-приседания 12, пуловер с гирей стоя 8, тяга гири в наклоне 8 на руку, отжимания 55, становая тяга 10, сгибание рук с гирей 8 и пресс 50. Около 12 минут с разминкой, каждый день одно и то же. Махи с первого дня, но в первую неделю без рывка и не выше груди: гиря идёт от таза, а не от рук.')}</p>
                    <p class="tpl-list">${t('Разминка стоя, около двух минут, без записи: поклоны тазом назад 8, круги плечами 8, сжатия кулаков 10, подъём прямых рук без груза 8. Боль в локте, колене или пояснице выше 3 из 10 — это упражнение в этот день пропускается; для колена в гоблете порог ниже: выше 2 из 10.')}</p>
                    <button class="btn btn-accent" data-action="wm-kettlebell">${t('Добавить «С гирей» и сделать основным')}</button>
                </div>
            `}

            ${oldVersion ? ui.html`
                <div class="card">
                    <div class="tpl-name">${t('Заменить состав «С гирей» на новый')}</div>
                    <p class="tpl-list">${t('Набор собран по прежней версии. Теперь утро — один круг по одному подходу: махи гирей, гоблет-приседания, пуловер с гирей стоя, тяга гири в наклоне, отжимания, становая тяга, сгибание рук с гирей и пресс. Состав набора заменится, название и «основной» останутся.')}</p>
                    <button class="btn btn-accent" data-action="wm-kettlebell-update">${t('Заменить состав и сделать основным')}</button>
                </div>
            ` : ''}

            ${sets.length
                ? ui.html`<div class="grid-2">${sets.map((set) => card(set, names, set.id === main?.id))}</div>`
                : ui.empty(t('Наборов зарядки пока нет. Сохраните последнюю зарядку одним нажатием или создайте набор.'))}

            ${toSave ? ui.html`
                <button class="btn btn-accent" data-action="wm-save-last">${t('Сохранить последнюю зарядку как набор')}</button>
            ` : ''}

            <button class="btn btn-ghost" data-action="wm-new">${t('+ Создать набор')}</button>
            <button class="btn btn-ghost" data-action="nav" data-screen="home">${t('← На главную')}</button>
        `;
    }
};

// ================== ДЕЙСТВИЯ ==================

/**
 * Основным становится первый заведённый набор — и только если основного ещё
 * нет: второй набор не должен отнимать у первого место, которое тот занимал
 * каждое утро.
 */
async function adopt(template) {
    const templates = await dbService.listTemplates();
    const mainId = await dbService.getSetting(MAIN_KEY, null);

    const current = warmup.main(templates.filter((tpl) => tpl.id !== template.id), mainId);

    if (!current) await dbService.setSetting(MAIN_KEY, template.id);
}

actions.on('wm-main', async (el) => {
    await dbService.setSetting(MAIN_KEY, el.dataset.id);
    app.render();
});

/**
 * Упражнения набора «С гирей» по порядку: свои из справочника, недостающие заводятся.
 *
 * Своё упражнение ищется по русскому названию, а новое заводится на языке
 * приложения, с описанием из справочника: справочник, поставленный на другом
 * языке, содержит те же упражнения под чужими именами, и двойник по-русски
 * был бы лишним.
 */
async function kettlebellItems() {
    const items = [];

    for (const spec of warmup.kettlebellSpec()) {
        const local = localizeExercise({ name: spec.name, group: spec.group }, i18n.lang, howTo(migrations.normalizeName(spec.name)));
        const exercise = await dbService.findExerciseByName(spec.name)
            || await dbService.ensureExercise({
                name: t(local.name),
                kind: spec.kind,
                group: local.group,
                howTo: local.howTo
            });

        items.push({
            exerciseId: exercise.id,
            plannedSets: spec.plannedSets,
            targetReps: spec.targetReps,
            targetDuration: spec.targetDuration,
            weight: spec.weight
        });
    }

    return items;
}

/** Паузы и порядок набора «С гирей»: проход по упражнениям, одна пауза. */
const KETTLEBELL_PAUSES = { rest: KETTLEBELL.rest, roundRest: KETTLEBELL.roundRest, sequence: KETTLEBELL.sequence };

/**
 * Собрать «С гирей» и сделать основным — одним нажатием.
 *
 * Повторное нажатие ничего не плодит: набор узнаётся по названию. Основным он
 * становится сразу, даже если основной уже был: человек просил именно этого, а
 * прежний набор остаётся в списке и возвращается одним нажатием «Сделать
 * основным».
 */
actions.on('wm-kettlebell', async () => {
    const templates = await dbService.listTemplates();

    if (warmup.hasKettlebell(templates, [t(KETTLEBELL.name)])) return;

    const items = await kettlebellItems();
    const template = await dbService.saveTemplate({ name: t(KETTLEBELL.name), type: t(BACKGROUND), items, ...KETTLEBELL_PAUSES });

    await dbService.setSetting(MAIN_KEY, template.id);
    app.render();
});

/**
 * Заменить состав набора прежней версии на новый (Р-279, Р-280).
 *
 * Набор тот же — id, название, положение в списке; меняются упражнения и паузы.
 * Только если состав в точности прежней версии, первой или второй: поправленный
 * руками набор человек считает своим.
 */
actions.on('wm-kettlebell-update', async () => {
    const [templates, exercises] = await Promise.all([
        dbService.listTemplates(),
        dbService.listExercises({ includeArchived: true })
    ]);

    const old = findOldVersion(templates, exercises);

    if (!old) return;

    const items = await kettlebellItems();

    await dbService.saveTemplate({ id: old.id, name: old.name, type: old.type, items, ...KETTLEBELL_PAUSES });
    await dbService.setSetting(MAIN_KEY, old.id);
    app.render();
});

actions.on('wm-new', async () => {
    const values = await dialog.form({
        title: t('Новый набор зарядки'),
        fields: [{ name: 'name', label: t('Название'), required: true, placeholder: t('С гирей') }],
        confirmText: t('Создать')
    });

    if (!values) return;

    const template = await dbService.saveTemplate({ name: values.name, type: t(BACKGROUND), items: [] });

    await adopt(template);
    app.go('plan', 'template', template.id);
});

actions.on('wm-save-last', async () => {
    const templates = await dbService.listTemplates();
    const items = await lastToSave(templates);

    if (!items) return;

    const values = await dialog.form({
        title: t('Сохранить последнюю зарядку как набор'),
        fields: [{
            name: 'name',
            label: t('Название'),
            required: true,
            value: warmup.sets(templates).length ? t('Зарядка') : t('Обычная')
        }],
        confirmText: t('Сохранить')
    });

    if (!values) return;

    const template = await dbService.saveTemplate({ name: values.name, type: t(BACKGROUND), items });

    await adopt(template);
    app.render();
});
