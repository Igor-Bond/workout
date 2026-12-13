/**
 * Регистрация сервис-воркера и разговор с ним (§42).
 *
 * Жила в main.js, который при подключении запускает всё приложение, и
 * проверить её там было нечем (ПРО-04, Р-257). Окружение — навигатор,
 * адрес, отсрочка и показ полосы обновления — подставляется: приложение
 * отдаёт настоящие, проверка — подделки.
 */

import { actions } from './actions.js';
import { updater } from './updater.js';

/**
 * Обновление не применяется само: перезагрузка посреди записанного подхода
 * стоит дороже, чем задержка обновления. Пользователь нажимает «Обновить»
 * в полосе уведомления, и только тогда новая версия берёт управление.
 *
 * Так задумано с самого начала, но до Р-238 код делал обратное: воркер
 * занимал место сразу после скачивания, и страница перезагружалась через
 * секунду-две, где бы человек ни был.
 *
 * `onUpdate` — показать полосу «Доступна новая версия».
 */
export function registerServiceWorker({
    nav = navigator,
    loc = location,
    later = (fn, ms) => setTimeout(fn, ms),
    onUpdate = () => {}
} = {}) {
    if (!('serviceWorker' in nav)) return null;

    // Была ли страница под управлением воркера до этой загрузки. Без этой
    // проверки самая первая установка вызвала бы лишнюю перезагрузку.
    const hadController = !!nav.serviceWorker.controller;

    const registered = nav.serviceWorker.register('sw.js')
        .then((reg) => {
            // Установленное приложение страницу не перезагружает, а значит и
            // не сверяет воркера. Проверка при возвращении закрывает это
            updater.use(reg);
            updater.watch();

            // Версия, скачанная раньше и дождавшаяся нас: событие о ней
            // прошло до этой загрузки, и без этой строки полоса не
            // появилась бы никогда, пока её не нажмут из профиля
            if (reg.waiting && nav.serviceWorker.controller) onUpdate();

            reg.addEventListener('updatefound', () => {
                const sw = reg.installing;
                if (!sw) return;

                sw.addEventListener('statechange', () => {
                    if (sw.state === 'installed' && nav.serviceWorker.controller) {
                        onUpdate();
                    }
                });
            });
        })
        .catch((e) => console.error('[PWA] Не удалось зарегистрировать сервис-воркер:', e));

    let reloading = false;

    const reloadOnce = () => {
        if (reloading) return;
        reloading = true;
        loc.reload();
    };

    nav.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return;
        reloadOnce();
    });

    /*
     * «Обновить» в полосе: ожидающая версия занимает место, и страница
     * перезагружается по controllerchange выше. Если ждать некому (версия уже
     * заняла место, а полоса осталась на экране), страницу просто перечитываем.
     *
     * Запасной срок на случай, когда controllerchange не пришёл: кнопка,
     * которая ничего не делает, хуже перезагрузки.
     */
    actions.on('apply-update', () => {
        if (!updater.apply()) return reloadOnce();

        later(reloadOnce, 4000);
    });

    /*
     * Просьба проверить запас для офлайна.
     *
     * Кэш собирается при установке воркера, а установка запускается только
     * при изменении его файла. Содержимое же браузер может вытеснить когда
     * угодно — при нехватке места или чистке данных сайта. После этого
     * офлайн молча отказывает и сам не чинится: файл воркера прежний,
     * устанавливать нечего.
     */
    nav.serviceWorker.ready.then((reg) => {
        reg.active?.postMessage({ type: 'verify-precache' });
    });

    nav.serviceWorker.addEventListener('message', (e) => {
        // Воркер спрашивает, ждать ли ему кнопки «Обновить» (sw.js, install):
        // отвечает только страница, которая умеет её обрабатывать
        if (e.data?.type === 'can-wait-for-button') {
            e.ports[0]?.postMessage({ ok: true });
            return;
        }

        if (e.data?.type === 'precache-restored') {
            console.log(`[PWA] Запас для офлайна восстановлен: было ${e.data.have}, стало ${e.data.restored}`);
        }
    });

    // Обещание регистрации — только для проверок: приложение его не ждёт
    return registered;
}
