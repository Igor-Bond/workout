/**
 * Зарядки: наборы утренней зарядки и основной из них (§73, Р-277).
 *
 * Набор — шаблон типа «Зарядка» (§8), поэтому правится, дублируется, удаляется
 * и запускается теми же действиями, что и любой шаблон; здесь они лишь
 * собраны отдельно от вечерних. Нового — «основной»: плашка «Зарядка» на
 * главной запускает его, а не гадает по истории.
 *
 * Состав набора владелец собирает сам. Приложение предлагает только
 * сохранить последнюю проведённую зарядку одним нажатием — чтобы не набирать
 * заново то, что он делает каждое утро.
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { dbService } from '../services/db.js';
import { format } from '../core/format.js';
import { t, i18n } from '../core/i18n.js';
import { localizeExercise } from '../i18n/exercises.js';
import { warmup, MAIN_KEY, KETTLEBELL } from '../core/warmup.js';
import { searchKey } from '../core/search.js';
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
 * Нынешняя зарядка человека: основной набор, а если его нет — последняя
 * проведённая. Ключ названия упражнения → строка (подходы, повторения, вес).
 */
async function currentRoutine(templates, mainId, exercises) {
    const names = new Map(exercises.map((e) => [e.id, searchKey(e.name)]));
    let items = warmup.main(templates, mainId)?.items;

    if (!items?.length) {
        const last = warmup.lastDone(await dbService.listWorkouts());

        items = last ? warmup.itemsFromSets(await dbService.listSets(last.id)) : [];
    }

    return new Map(items
        .filter((item) => names.has(item.exerciseId))
        .map((item) => [names.get(item.exerciseId), item]));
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

        return ui.html`
            ${ui.title(t('Зарядки'), t('Наборы утренней зарядки: основной запускается плашкой «Зарядка» на главной'))}

            ${warmup.hasKettlebell(templates) ? '' : ui.html`
                <div class="card">
                    <div class="tpl-name">${t('Готовая зарядка с гирей')}</div>
                    <p class="tpl-list">${t('Ваши четыре обычных упражнения, затем мостик с гирей 2 × 10, становая тяга 2 × 6, гоблет-приседания 1 × 6, сгибание рук с гирей 1 × 8 и «чемодан» 2 × 20 с (по руке). Около 15 минут, объём один и тот же каждый день.')}</p>
                    <button class="btn btn-accent" data-action="wm-kettlebell">${t('Добавить «С гирей» и сделать основным')}</button>
                </div>
            `}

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
 * Собрать «С гирей» и сделать основным — одним нажатием.
 *
 * Упражнения, которых нет в справочнике, заводятся с нужным видом; что есть —
 * берётся как есть, без двойников. Повторное нажатие ничего не плодит: набор
 * узнаётся по названию. Основным он становится сразу, даже если основной уже
 * был: человек просил именно этого, а прежний набор остаётся в списке и
 * возвращается одним нажатием «Сделать основным».
 */
actions.on('wm-kettlebell', async () => {
    const [templates, exercises, mainId] = await Promise.all([
        dbService.listTemplates(),
        dbService.listExercises({ includeArchived: true }),
        dbService.getSetting(MAIN_KEY, null)
    ]);

    if (warmup.hasKettlebell(templates)) return;

    const current = await currentRoutine(templates, mainId, exercises);
    const items = [];

    for (const spec of warmup.kettlebellSpec(current)) {
        /*
         * Своё упражнение ищется по русскому названию, а новое заводится на языке
         * приложения: справочник, поставленный на другом языке, содержит те же
         * упражнения под чужими именами, и двойник по-русски был бы лишним.
         */
        const local = localizeExercise({ name: spec.name, group: spec.group }, i18n.lang);
        const exercise = await dbService.findExerciseByName(spec.name)
            || await dbService.ensureExercise({
                name: t(local.name),
                kind: spec.kind,
                group: local.group,
                howTo: spec.howTo ? t(spec.howTo) : ''
            });

        items.push({
            exerciseId: exercise.id,
            plannedSets: spec.plannedSets,
            targetReps: spec.targetReps,
            targetDuration: spec.targetDuration,
            weight: spec.weight
        });
    }

    const template = await dbService.saveTemplate({ name: t(KETTLEBELL.name), type: t(BACKGROUND), items });

    await dbService.setSetting(MAIN_KEY, template.id);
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
