/**
 * «Убрать» у подсказок (§71 ТЗ, Р-273).
 *
 * Три блока с подсказками — «Как идёт программа» на статистике, «Что изменилось» на
 * «Кондициях» и в «Месяце» (и в его колонке) — раньше умели только «спросить тренера».
 * Тут общая кнопка «убрать», общая строка «Убрано на две недели: 2 · показать» и
 * хранение. Правила — в core/hints.js.
 *
 * Хранится настройкой, которая ездит между устройствами (§39.1): убрал на телефоне —
 * на компьютере тоже не видно. Это решение человека, а не свойство экрана.
 */

import { ui } from '../core/ui.js';
import { actions } from '../core/actions.js';
import { hints } from '../core/hints.js';
import { haptics } from '../core/haptics.js';
import { t } from '../core/i18n.js';
import { dbService } from '../services/db.js';
import { app } from '../app.js';

/** Ключ настройки с убранными подсказками. Синхронизируется (§39.1). */
export const HINTS_KEY = 'hintsHidden';

/** Прочитать убранные подсказки. */
export const currentHints = () => dbService.getSetting(HINTS_KEY, null);

/** Кнопка «убрать» в ряду кнопок строки. */
export const кнопкаУбрать = (текст) => ui.html`
    <button class="link-btn" data-action="hint-hide" data-text="${текст}">${t('убрать')}</button>
`;

/**
 * Строка под блоком: сколько убрано и как вернуть. Пустая, если убранного нет.
 *
 * Не молчит: блок, из которого убрали всё, остаётся на экране вместе с этой строкой,
 * иначе вернуть было бы нечем.
 */
export const строкаУбранного = (убрано) => убрано.length ? ui.html`
    <p class="hint">
        ${t('Убрано на две недели: {n}', { n: убрано.length })}
        <button class="link-btn" data-action="hint-show"
                data-texts="${JSON.stringify(убрано.map((с) => с.text))}">${t('показать')}</button>
    </p>
` : '';

actions.on('hint-hide', async (el) => {
    await dbService.setSetting(HINTS_KEY, hints.hide(await currentHints(), el.dataset.text));

    haptics.tap();
    await app.render();
});

actions.on('hint-show', async (el) => {
    let тексты = [];

    try {
        тексты = JSON.parse(el.dataset.texts || '[]');
    } catch {
        // Испорченный список — нечего возвращать, а экран всё равно перерисуется
    }

    await dbService.setSetting(HINTS_KEY, hints.restore(await currentHints(), тексты));

    haptics.tap();
    await app.render();
});
