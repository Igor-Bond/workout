/**
 * Экран «Составить план» (Р-276, §72).
 *
 * Здесь план не пишут, а собирают из правил. Вводится то, что меняется от плана
 * к плану: с какого понедельника, сколько недель, были ли болезнь и вход после
 * неё, когда вводить жёлтую и красную резинки и какие числа на связке. Паузы,
 * порядок упражнений и повторения на ступени человек не вводит — они выводятся.
 *
 * Результат пересчитывается при каждом изменении поля. Выдаётся только план,
 * прошедший проверку (planrules): пока ввод не годится или проверка находит
 * замечание, на экране причина, а кнопок «взять» и «скопировать» нет.
 *
 * Готовое уходит в поле экрана «План» черновиком, а не сразу в действующий
 * план: утверждает человек, как и всегда (§60).
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';
import { plangen } from '../core/plangen.js';
import { planrules } from '../core/planrules.js';
import { putDraft } from './planner.js';
import { t } from '../core/i18n.js';
import { app } from '../app.js';

/** Форма живёт в модуле: экран перерисовывается после каждого изменения поля. */
let форма = null;

const дд = (n) => String(n).padStart(2, '0');

/** Ближайший понедельник, считая сегодняшний: план начинается с понедельника. */
function ближайшийПонедельник(от = new Date()) {
    const d = new Date(от.getFullYear(), от.getMonth(), от.getDate());

    while (d.getDay() !== 1) d.setDate(d.getDate() + 1);

    return d.getTime();
}

/** Метка времени в значение поля date: 2026-12-07. */
function вДату(at) {
    const d = new Date(at);

    return `${d.getFullYear()}-${дд(d.getMonth() + 1)}-${дд(d.getDate())}`;
}

/** Значение поля date в метку времени местной полуночи; не дата — NaN. */
function изДаты(текст) {
    const [г, м, д] = String(текст).split('-').map(Number);

    return г && м && д ? new Date(г, м - 1, д).getTime() : NaN;
}

/**
 * Форма при первом открытии: правила и числа владельца, начало — ближайший
 * понедельник, а «возвращение после болезни» выключено.
 *
 * Включённым оно было в плане, с которого всё началось, но в следующем плане
 * лёгкая неделя, которой человек не просил, была бы тихой ошибкой: план
 * выглядел бы чистым и был бы чужим.
 */
function начальная() {
    return { ...plangen.defaults(), start: ближайшийПонедельник(), returnWeek: false };
}

/** Записать значение по пути «bases.curl.a». */
function положить(объект, путь, значение) {
    const звенья = путь.split('.');
    const последнее = звенья.pop();
    const цель = звенья.reduce((о, к) => о[к], объект);

    цель[последнее] = значение;
}

const число = (подпись, путь, значение, мин, макс) => ui.html`
    <div class="field">
        <label for="g-${путь}">${подпись}</label>
        <input id="g-${путь}" type="number" inputmode="numeric" min="${мин}" max="${макс}"
               value="${Number.isFinite(значение) ? значение : ''}" data-change="gen-field" data-key="${путь}">
    </div>
`;

export const plangenScreen = {

    title: 'Составить план',
    nav: 'workout',

    async render() {
        форма = форма || начальная();

        const итог = plangen.generate(форма);
        const б = форма.bases;

        return ui.html`
            ${ui.raw(ui.title(t('Составить план'),
                t('Паузы, порядок и повторения на ступени не вводятся: они выводятся из ваших правил, а готовый план проходит проверку')))}

            <div class="card">
                <div class="card-title">${t('Когда и сколько')}</div>

                <div class="field">
                    <label for="g-start">${t('Начало плана — понедельник')}</label>
                    <input id="g-start" type="date" value="${вДату(форма.start)}" data-change="gen-field" data-key="start">
                </div>

                ${число(t('Недель в плане'), 'weeks', форма.weeks, 4, 12)}

                <label class="setting">
                    <span class="setting-text">
                        <span class="setting-label">${t('Первая неделя — возвращение после болезни')}</span>
                        <span class="setting-hint">${t('Лёгкая неделя, а следующая на пятнадцать процентов ниже обычной')}</span>
                        ${форма.returnWeek ? ui.html`<span class="setting-hint">${t('Первая неделя записана готовым текстом: числа на связке на неё не влияют.')}</span>` : ''}
                    </span>
                    <input type="checkbox" data-change="gen-field" data-key="returnWeek" ${ui.raw(форма.returnWeek ? 'checked' : '')}>
                </label>
            </div>

            <div class="card">
                <div class="card-title">${t('Резинка')}</div>
                <p class="hint">${t('Новая резинка вводится сразу на всех резиночных упражнениях. Жёлтая — не раньше недели 3, красная — не раньше, чем жёлтая отработает две недели.')}</p>

                ${число(t('Жёлтая добавкой — с недели'), 'yellowFrom', форма.yellowFrom, 3, 99)}
                ${число(t('Красная вместо жёлтой — с недели'), 'redFrom', форма.redFrom, 5, 99)}
            </div>

            <div class="card">
                <div class="card-title">${t('Числа на связке')}</div>
                <p class="hint">${t('Сколько повторений вы делаете на связке. На жёлтую и красную они пересчитываются сами.')}</p>

                ${число(t('Сгибание — понедельник «Недели А»'), 'bases.curl.a', б.curl.a, 1, 200)}
                ${число(t('Сгибание — понедельник «Недели Б»'), 'bases.curl.b', б.curl.b, 1, 200)}
                ${число(t('Пресс — понедельник «Недели А»'), 'bases.abs.a', б.abs.a, 1, 200)}
                ${число(t('Пресс — понедельник «Недели Б»'), 'bases.abs.b', б.abs.b, 1, 200)}
                ${число(t('Отжимания Тайсона'), 'bases.tyson', б.tyson, 1, 200)}
                ${число(t('Жим вверх, махи и подъём — лёгкий день'), 'bases.light3', б.light3, 1, 200)}
                ${число(t('Махи — тяжёлый день'), 'bases.mahi', б.mahi, 1, 200)}
                ${число(t('Тяга к поясу — тяжёлый день'), 'bases.row.heavy', б.row.heavy, 1, 200)}
                ${число(t('Тяга к поясу — лёгкий день'), 'bases.row.light', б.row.light, 1, 200)}
                ${число(t('Разведение — тяжёлый день'), 'bases.fly.heavy', б.fly.heavy, 1, 200)}
                ${число(t('Разведение — лёгкий день'), 'bases.fly.light', б.fly.light, 1, 200)}
                ${число(t('Тяга сверху (ступеней нет)'), 'bases.top', б.top, 1, 200)}
            </div>

            ${итог.ok ? ui.html`
                <div class="card">
                    <div class="card-title">${t('План собран')}</div>
                    <p class="hint is-accent">${t('Проверка по вашим правилам нарушений не нашла.')}</p>

                    <textarea id="gen-text" class="report-text" rows="14" readonly data-keep-lang
                              aria-label="${t('Собранный план')}">${итог.text}</textarea>

                    <div class="row-links">
                        <button class="btn btn-accent" data-action="gen-take">${t('Взять в «План»')}</button>
                        <button class="btn btn-ghost" data-action="gen-copy">${t('Скопировать')}</button>
                    </div>
                </div>
            ` : ui.html`
                <div class="card">
                    <div class="card-title">${t('План не собирается')}</div>
                    <p class="hint is-bad">${t('Пока ниже есть что исправить, плана на копирование нет.')}</p>

                    ${итог.errors.map((е) => ui.html`<div class="plan-day"><span class="plan-day-body">${е}</span></div>`)}
                    ${planrules.collapse(итог.findings).map((с) => ui.html`
                        <div class="plan-day"><span class="plan-day-body">${planrules.describe(с)}</span></div>
                    `)}
                </div>
            `}

            <button class="btn btn-ghost" data-action="nav" data-screen="planner">${t('← К плану')}</button>
        `;
    }
};

actions.onChange('gen-field', async (el) => {
    форма = форма || начальная();

    const путь = el.dataset.key;

    if (el.type === 'checkbox') положить(форма, путь, el.checked);
    else if (путь === 'start') положить(форма, путь, изДаты(el.value));
    else положить(форма, путь, el.value === '' ? NaN : Number(el.value));

    await app.render();
});

actions.on('gen-take', async () => {
    const итог = plangen.generate(форма || начальная());

    // Кнопка есть только у чистого плана, но форма могла измениться между рисованием и нажатием
    if (!итог.ok) return;

    // Вместе с текстом уходят входные данные: экран «План» сверяет план с теми правилами, по которым он собран
    putDraft(итог.text, JSON.parse(JSON.stringify(форма)));
    app.go('planner');
});

actions.on('gen-copy', async () => {
    const итог = plangen.generate(форма || начальная());

    // Как и «Взять»: копируется то, что собрано сейчас и прошло проверку, а не то, что осталось в поле
    if (!итог.ok) return;

    // Сначала выделяем: буфер обмена доступен не везде, а выделенное копируют пальцем
    document.getElementById('gen-text')?.select();

    try {
        await navigator.clipboard.writeText(итог.text);
        await dialog.alert({ title: t('Скопировано'), text: t('Текст в буфере обмена — вставьте его на экране «План».') });
    }
    catch (e) {
        console.warn('[Составить план] Буфер обмена недоступен:', e);
        await dialog.alert({
            title: t('Не вышло скопировать'),
            text: t('Браузер не дал доступ к буферу. Текст уже выделен — скопируйте его сами.')
        });
    }
});
