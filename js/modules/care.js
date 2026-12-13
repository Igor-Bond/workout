/**
 * Напоминание о сохранности (§39, ДАН-08, Р-256).
 *
 * Обмен с облаком и копия в файл молчат, и отказ их тоже молчалив. Решение,
 * пора ли сказать, лежит в core/safety.js; здесь сбор того, что известно, и
 * плашка. Жило в main.js; вынесено, чтобы проверять без запуска приложения
 * (ПРО-04, Р-257).
 */

import { app } from '../app.js';
import { actions } from '../core/actions.js';
import { safety } from '../core/safety.js';
import { format } from '../core/format.js';
import { ui } from '../core/ui.js';
import { t } from '../core/i18n.js';
import { config } from '../config.js';
import { dbService } from '../services/db.js';
import { sync } from '../services/sync.js';

/**
 * «Позже» запоминается: плашка, которая возвращается при каждом запуске, учит
 * её не читать, а тому, кто копий делать не собирается, она просто мешает.
 */
export const ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС = 3 * 86400000;

actions.on('care-later', () => {
    config.set('careUntil', Date.now() + ОТЛОЖИТЬ_НАПОМИНАНИЕ_МС);
    app.hideBanner('care');
});

actions.on('care-open', () => {
    app.hideBanner('care');
    app.go('profile');
});

/**
 * Сказать, если обмен или копия давно молчат.
 *
 * После обмена, а не до: на запуске он как раз и идёт, и «не проходил девять
 * дней» перед обменом, который сейчас пройдёт, было бы ложной тревогой.
 */
export async function напомнитьПроСохранность() {
    const предупреждение = safety.warning({
        now: Date.now(),
        syncOn: sync.available,
        syncSignedOut: sync.problem()?.kind === 'signed-out',
        lastSync: sync.getLastSync(),
        lastBackup: Number(config.get('lastBackupAt') || 0),
        firstWorkoutAt: await dbService.firstWorkoutAt(),
        snoozedUntil: Number(config.get('careUntil') || 0)
    });

    if (!предупреждение) return null;

    const { kind, days } = предупреждение;

    const text = kind === 'signed-out'
        ? t('Обмен с облаком выключен: вход перестал действовать. Войдите заново в профиле.')
        : kind === 'sync-stale'
            ? t('Обмен с облаком не проходил уже {сколько}. Проверьте связь или войдите заново.', {
                сколько: format.count(days, format.WORDS.day)
            })
            : days === null
                ? t('Копия в файл ещё ни разу не делалась. Если телефон потеряется, история пропадёт.')
                : t('Копия в файл не делалась уже {сколько}. Если телефон потеряется, история пропадёт.', {
                    сколько: format.count(days, format.WORDS.day)
                });

    app.showBanner('care', ui.html`
        <span>${text}</span>
        <span class="banner-actions">
            <button class="banner-btn banner-btn-quiet" data-action="care-later">${t('Позже')}</button>
            <button class="banner-btn" data-action="care-open">${t('В профиль')}</button>
        </span>
    `);

    return предупреждение;
}
