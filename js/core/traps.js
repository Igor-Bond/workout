/**
 * Ловушки упавшего (§54).
 *
 * Молча потерянный подход — худшее, что может сделать журнал тренировок:
 * пользователь решит, что промахнулся по кнопке, и запишет его ещё раз или
 * не запишет вовсе. Поэтому упавшее действие обязано быть видно, а всё
 * остальное упавшее — попасть в журнал.
 *
 * Жили в main.js, который при подключении запускает всё приложение, и
 * проверить их там было нечем (ПРО-04, Р-257): вынесены сюда, цель
 * подписки подставляется.
 */

import { actions } from './actions.js';
import { journal } from './journal.js';
import { dialog } from './dialog.js';
import { t } from './i18n.js';

/**
 * Включает ловушки. Возвращает способ их снять — нужен проверкам, приложению
 * нет: оно ловит до закрытия страницы.
 *
 * Через `actions.onError` проходят только действия. Ошибка при отрисовке,
 * отвалившийся динамический импорт, необработанное обещание — всё это жило
 * ровно до закрытия консоли, то есть не жило вовсе: консоль на телефоне не
 * открывают. Их ловят события страницы.
 */
export function installTraps(target = window) {
    actions.onError((error, name) => {
        journal.add(error, name);

        dialog.alert({
            title: t('Не удалось выполнить действие'),
            text: `${error?.message || error}\n\n${t('Если это повторяется — проверьте, есть ли место на устройстве и не открыто ли приложение в другой вкладке.')}`
        });
    });

    const onError = (e) => journal.add(e.error || e.message, 'страница');
    const onRejection = (e) => journal.add(e.reason, 'обещание');

    /*
     * Отказ политики безопасности страницы (Р-259). Запрещённый запрос не
     * уходит молча, и без этой записи ошибка в списке разрешённых адресов
     * проявилась бы только жалобой «обмен не идёт».
     */
    const onPolicy = (e) => journal.add(
        `[CSP] политика страницы запретила: ${e.violatedDirective} — ${e.blockedURI || 'inline'}`,
        'CSP'
    );

    target.addEventListener('error', onError);
    target.addEventListener('unhandledrejection', onRejection);
    target.addEventListener('securitypolicyviolation', onPolicy);

    return () => {
        target.removeEventListener('error', onError);
        target.removeEventListener('unhandledrejection', onRejection);
        target.removeEventListener('securitypolicyviolation', onPolicy);
        actions.onError(null);
    };
}
