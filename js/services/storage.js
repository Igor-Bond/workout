/**
 * Закреплено ли хранилище браузера (§34, ДАН-07, Р-256).
 *
 * По умолчанию данные сайта вытесняемы: при нехватке места или чистке браузер
 * вправе стереть их целиком, и вместе с историей пропала бы идущая тренировка.
 * Закрепление (`navigator.storage.persist`) просит этого не делать. Браузер
 * решает сам: Chrome соглашается тихо, если приложением пользуются или оно
 * установлено, Firefox спрашивает человека. Отказ — не ошибка, а состояние:
 * приложение работает так же, а защитой остаются облако и файл.
 *
 * Ничто здесь не бросает: хранилище нужно приложению всегда, а закрепление —
 * удобство, и из-за него запуск падать не должен.
 */

export const storageGuard = {

    /** Что известно сейчас: поддерживается ли закрепление и закреплено ли. */
    async state() {
        const storage = typeof navigator === 'undefined' ? null : navigator.storage;

        if (!storage?.persisted) return { supported: false, persisted: false };

        try {
            return { supported: true, persisted: !!(await storage.persisted()) };
        } catch (e) {
            console.warn('[Хранилище] Не удалось узнать, закреплено ли:', e);
            return { supported: true, persisted: false };
        }
    },

    /** Просит закрепить, если ещё не закреплено, и говорит, чем кончилось. */
    async ask() {
        const now = await storageGuard.state();
        if (!now.supported || now.persisted) return now;

        try {
            return { supported: true, persisted: !!(await navigator.storage.persist()) };
        } catch (e) {
            console.warn('[Хранилище] Закрепить не удалось:', e);
            return { supported: true, persisted: false };
        }
    }
};
