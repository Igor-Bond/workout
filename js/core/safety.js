/**
 * Когда пора напомнить о сохранности данных (§39, ДАН-08, Р-256).
 *
 * Обмен с облаком и копия в файл работают молча, и отказ их тоже молчалив:
 * вход перестал действовать, связь пропала, телефон неделями не открывали на
 * wifi. Человек узнаёт об этом, когда терять уже нечего. Здесь — решение, пора
 * ли сказать, без обращений к базе и к экрану: на вход подаётся всё, что
 * известно, на выходе — одно напоминание или ничего.
 *
 * Говорится о самом важном и один раз за раз: три плашки подряд — это шум, и
 * на плашку перестают смотреть.
 */

const DAY = 86400000;

export const safety = {

    /** Через сколько дней молчания обмен считается заглохшим. */
    SYNC_STALE_DAYS: 7,

    /** Через сколько дней без файла напоминать о копии тому, у кого нет облака. */
    BACKUP_STALE_DAYS: 30,

    /**
     * Что сказать сейчас: `{ kind, days }` или null.
     *
     *   - `signed-out` — вход перестал действовать, обмен выключился сам;
     *   - `sync-stale` — обмен включён, но не проходил дольше недели;
     *   - `no-backup` — облака нет, а копии в файл давно нет (или ни разу).
     *
     * Исправный обмен заменяет файл: напоминать о копии тому, чья история и
     * так лежит в облаке, незачем. А новичку копии не нужны вовсе: до тридцати
     * дней пользования и пока нет ни одной тренировки молчим.
     */
    warning({ now, syncOn, syncSignedOut, lastSync, lastBackup, firstWorkoutAt, snoozedUntil = 0 }) {
        if (now < snoozedUntil) return null;

        if (syncSignedOut && !syncOn) return { kind: 'signed-out', days: null };

        if (syncOn) {
            if (lastSync > 0 && now - lastSync > safety.SYNC_STALE_DAYS * DAY) {
                return { kind: 'sync-stale', days: Math.floor((now - lastSync) / DAY) };
            }

            return null;
        }

        if (!firstWorkoutAt || now - firstWorkoutAt < safety.BACKUP_STALE_DAYS * DAY) return null;

        if (!lastBackup) return { kind: 'no-backup', days: null };

        if (now - lastBackup > safety.BACKUP_STALE_DAYS * DAY) {
            return { kind: 'no-backup', days: Math.floor((now - lastBackup) / DAY) };
        }

        return null;
    }
};
