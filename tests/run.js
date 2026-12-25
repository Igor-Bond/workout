/**
 * Запуск всех наборов проверок.
 *
 * Вынесено из index.html отдельным модулем не для красоты: страница обязана
 * снять сервис-воркер прежде, чем начнёт грузить хоть один модуль (см.
 * комментарий в index.html), а статический тег `<script type="module">`
 * начинает грузиться при разборе страницы, до того как успеет отработать
 * что бы то ни было. Отсюда динамический импорт этого файла.
 */

import { run } from './runner.js';
import { actions } from '../js/core/actions.js';

// Делегирование событий нужно поднять: проверки на него нажимают
// настоящие кнопки, а слушатели вешает именно init()
actions.init();

// Наборы регистрируют проверки самим фактом импорта
await import('./suites/config.test.js');
await import('./suites/network.test.js');
await import('./suites/i18n.test.js');
await import('./suites/days.test.js');
await import('./suites/duration.test.js');
await import('./suites/actions.test.js');
await import('./suites/wakelock.test.js');
await import('./suites/updater.test.js');
await import('./suites/sw.test.js');
await import('./suites/sw-fetch.test.js');
await import('./suites/workflow.test.js');
await import('./suites/timer.test.js');
await import('./suites/interval.test.js');
await import('./suites/fullscreen.test.js');
await import('./suites/engine.test.js');
await import('./suites/records.test.js');
await import('./suites/rhythm.test.js');
await import('./suites/estimate.test.js');
await import('./suites/stats.test.js');
await import('./suites/report.test.js');
await import('./suites/plan.test.js');
await import('./suites/planrules.test.js');
await import('./suites/plangen.test.js');
await import('./suites/warmups.test.js');
await import('./suites/scale.test.js');
await import('./suites/hold.test.js');
await import('./suites/athlete.test.js');
await import('./suites/inventory.test.js');
await import('./suites/inventory-screen.test.js');
await import('./suites/inventory-gear.test.js');
await import('./suites/inventory-check.test.js');
await import('./suites/inventory-card.test.js');
await import('./suites/inventory-session.test.js');
await import('./suites/month.test.js');
await import('./suites/month-screen.test.js');
await import('./suites/hints.test.js');
await import('./suites/journal-send.test.js');
await import('./suites/side-panel.test.js');
await import('./suites/reserve.test.js');
await import('./suites/prompt.test.js');
await import('./suites/ai.test.js');
await import('./suites/merge.test.js');
await import('./suites/backup.test.js');
await import('./suites/viewport.test.js');
await import('./suites/migrations.test.js');
await import('./suites/db.test.js');
await import('./suites/screens.test.js');
await import('./suites/intro.test.js');
await import('./suites/recovery.test.js');
await import('./suites/schedule.test.js');
await import('./suites/ical.test.js');
await import('./suites/progress.test.js');
await import('./suites/journal-plan.test.js');
await import('./suites/kinds.test.js');
await import('./suites/health.test.js');
await import('./suites/chart.test.js');
await import('./suites/goal.test.js');
await import('./suites/intake.test.js');
await import('./suites/photo.test.js');
await import('./suites/digest.test.js');
await import('./suites/pace.test.js');
await import('./suites/css.test.js');
await import('./suites/layout.test.js');
await import('./suites/phone-look.test.js');
await import('./suites/docs.test.js');
await import('./suites/journal.test.js');
await import('./suites/guide.test.js');
await import('./suites/lang-coverage.test.js');
await import('./suites/lang-source.test.js');
await import('./suites/lang-dialogs.test.js');
await import('./suites/sync-safety.test.js');
await import('./suites/entry.test.js');
await import('./suites/exercise-menu.test.js');
await import('./suites/numbers.test.js');
await import('./suites/security.test.js');
await import('./suites/search.test.js');
await import('./suites/scale-text.test.js');
await import('./suites/type-label.test.js');
await import('./suites/render-error.test.js');
await import('./suites/budget.test.js');
await import('./suites/e2e.test.js');

/*
 * Проверки идут по-русски, каким бы ни был выбранный язык.
 *
 * Ожидаемые строки в них написаны по-русски, и после переключения
 * приложения на немецкий проваливалось разом полсотни проверок — не
 * потому, что что-то сломалось, а потому, что ответ пришёл на другом
 * языке. Настройка общая с приложением, поэтому её возвращаем на место.
 */
const { i18n } = await import('../js/core/i18n.js');
const выбранный = i18n.setting;
i18n.set('ru');

try {
    const summary = await run(document.getElementById('results'));

    /*
     * Итог кладётся в globalThis, а не только в консоль: снаружи браузера
     * проверки запускает CI, и ему нужно значение, а не строка в журнале.
     */
    globalThis.__RESULT__ = summary;
    console.log('[Проверки]', summary);
} finally {
    i18n.set(выбранный);
}
