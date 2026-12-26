/**
 * Трекер тренировок — сервис-воркер (§42 ТЗ).
 *
 * Стратегии:
 *   - переходы по страницам (HTML) → сначала сеть, при неудаче кэш index.html
 *   - код приложения (js, css)     → сначала сеть, чтобы правки доезжали сразу
 *   - иконки и vendor              → сначала кэш, меняются вместе с версией
 *   - запросы к серверам Firebase  → не перехватываются вообще
 *
 * Firebase SDK лежит в vendor и кэшируется при первом обращении, но в
 * предварительный кэш не входит: почти мегабайт, нужный только тем, кто
 * вошёл в учётную запись. Кто работает локально, его не скачивает вовсе.
 *
 * У «сначала сеть» есть таймаут: без него запуск на плохой мобильной связи
 * ждал бы ответа до срабатывания таймаута самого браузера, хотя рабочая копия
 * лежит в кэше. Через NETWORK_TIMEOUT берём кэш и не заставляем ждать.
 *
 * ВАЖНО: при изменении состава файлов или стратегий поднимать APP_VERSION,
 * иначе у пользователей останется старый кэш.
 */

const APP_VERSION = 'v356';

// По префиксу активация отличает свои прежние кэши от кэшей соседей по
// адресу — см. там
const CACHE_PREFIX = 'workout-';
const CACHE_NAME = `${CACHE_PREFIX}${APP_VERSION}`;

const NETWORK_TIMEOUT = 3000;

/*
 * Медленная сеть (ПРФ-01, Р-263).
 *
 * Запуск — цепочка из дюжины файлов, и каждый ждал сеть свои NETWORK_TIMEOUT, прежде
 * чем отдать кэш: на связи, которая не обрывается, а еле дышит, «Загрузка…» длилась
 * полминуты при полной копии в кэше. Первый же файл, не дождавшийся сети, объявляет её
 * медленной на это время, и остальные файлы, лежащие в кэше, берутся оттуда сразу.
 *
 * Окно конечно: связь вернулась — следующий запуск снова идёт в сеть за свежим. Открывает
 * его только таймаут. Обрыв связи совсем отказывает мгновенно, и ждать там нечего.
 */
const МЕДЛЕННАЯ_СЕТЬ_МС = 20000;
let медленнаяДо = 0;

const PRECACHE_URLS = [
    './',
    'index.html',
    'manifest.json',
    'css/style.css',
    'boot-watch.js',

    'assets/icon-192.png',
    'assets/icon-512.png',
    'assets/icon-maskable-192.png',
    'assets/icon-maskable-512.png',

    'js/main.js',
    'js/app.js',
    'js/config.js',
    'js/i18n/de.js',
    'js/i18n/exercises.js',
    'js/i18n/guide.js',
    'js/i18n/en.js',
    'js/version.js',

    'js/core/actions.js',
    'js/core/days.js',
    'js/core/duration.js',
    'js/core/dates.js',
    'js/core/digest.js',
    'js/core/dialog.js',
    'js/core/format.js',
    'js/core/fold.js',
    'js/core/goal.js',
    'js/core/intake.js',
    'js/core/health.js',
    'js/core/merge.js',
    'js/core/pace.js',
    'js/core/plausible.js',
    'js/core/search.js',
    'js/core/num.js',
    'js/core/photo.js',
    'js/core/engine.js',
    'js/core/i18n.js',
    'js/core/install.js',
    'js/core/fullscreen.js',
    'js/core/estimate.js',
    'js/core/interval.js',
    'js/core/kinds.js',
    'js/core/journal.js',
    'js/core/safety.js',
    'js/core/pwa.js',
    'js/core/traps.js',
    'js/core/prefix.js',
    'js/core/beeper.js',
    'js/core/updater.js',
    'js/core/chart.js',
    'js/core/plan.js',
    'js/core/planrules.js',
    'js/core/planrules-data.js',
    'js/core/plangen.js',
    'js/core/plangen-text.js',
    'js/core/warmup.js',
    'js/core/presets.js',
    'js/core/records.js',
    'js/core/report.js',
    'js/core/rhythm.js',
    'js/core/stats.js',
    'js/core/survey.js',
    'js/core/timer.js',
    'js/core/hold.js',
    'js/core/reserve.js',
    'js/core/prompt.js',
    'js/core/haptics.js',
    'js/core/athlete.js',
    'js/core/inventory.js',
    'js/core/month.js',
    'js/core/hints.js',
    'js/core/ui.js',
    'js/core/viewport.js',
    'js/core/voice.js',
    'js/core/wakelock.js',

    'js/services/db.js',
    'js/services/feedback.js',
    'js/services/migrations.js',
    'js/services/howto.js',
    'js/services/scale.js',
    'js/services/auth.js',
    'js/services/sync.js',
    'js/services/storage.js',
    'js/services/cleanup.js',
    'js/services/ai.js',
    'js/services/backup.js',
    'js/firebase.config.js',

    'vendor/dexie.min.js',

    'js/modules/calendar.js',
    'js/modules/care.js',
    'js/modules/exercise.js',
    'js/modules/exercises.js',
    'js/modules/guide.js',
    'js/modules/history.js',
    'js/modules/interval.js',
    'js/modules/home.js',
    'js/modules/plan.js',
    'js/modules/planner.js',
    'js/modules/plangen.js',
    'js/modules/warmups.js',
    'js/modules/athlete.js',
    'js/modules/inventory.js',
    'js/modules/hints.js',
    'js/modules/coach.js',
    'js/modules/condition.js',
    'js/modules/month.js',
    'js/modules/profile.js',
    'js/modules/records.js',
    'js/modules/session.js',
    'js/modules/shares.js',
    'js/modules/report.js',
    'js/modules/stats.js',
    'js/modules/survey.js',
    'js/modules/intro.js',
    'js/modules/watch.js',
    'js/modules/program.js',
    'js/services/icu.js',
    'js/core/recovery.js',
    'js/core/effort.js',
    'js/core/schedule.js',
    'js/core/ical.js',
    'js/core/progress.js',
    'js/core/journal-plan.js',
    'js/services/howgoing.js',
    'js/services/dossier.js',
    'js/modules/summary.js',
    'js/modules/templates.js'
];

// ================== УСТАНОВКА ==================

/**
 * Поштучно, а не addAll: тот падает целиком из-за одного файла, и тогда
 * офлайн не работает вообще ничего.
 *
 * Запрос с no-cache, а не обычный: GitHub Pages отдаёт файлы с max-age, и
 * запас новой версии мог бы собраться из вчерашних копий, лежащих в кэше
 * самого браузера. Проверка идёт условными запросами, поэтому платим за неё
 * заголовками, а не трафиком, и один раз на выпуск.
 */
async function precache() {
    const cache = await caches.open(CACHE_NAME);
    const failed = [];

    await Promise.all(PRECACHE_URLS.map(async (url) => {
        try {
            const response = await fetch(url, { cache: 'no-cache' });
            if (!response.ok) throw new Error(`ответ ${response.status}`);
            await cache.put(url, response);
        } catch (e) {
            failed.push(url);
            console.warn('[SW] Не удалось закэшировать', url, e);
        }
    }));

    return { total: (await cache.keys()).length, failed };
}

/**
 * Установка либо полная, либо никакая (ПРФ-03).
 *
 * Поштучная докачка выше нужна затем, чтобы один файл не уносил остальные.
 * Но это про кэш, а не про установку: воркер, у которого в запасе не всё,
 * не имеет права занимать место прежнего. Прежний держит полный запас, и
 * пока новый не собрал свой целиком, прежний и должен работать. Бросок
 * ошибки здесь означает именно это: установка не состоялась, старая
 * версия продолжает, а следующая проверка обновления попробует снова.
 *
 * Новая версия ждёт, пока человек не нажмёт «Обновить» (КОД-03):
 * перезагрузка посреди подхода стоила бы введённого числа и идущего отдыха.
 * Просьба занять место приходит сообщением ниже. Если прежнего воркера нет
 * (первая установка), ждать нечего — браузер активирует новый сам.
 *
 * Но ждать можно только тех, кто умеет нажимать. Страница прежней версии
 * показывает полосу, чья кнопка лишь перезагружает страницу, а ожидающего
 * воркера этим не разбудить: версия застряла бы, пока приложение не закроют
 * из списка запущенных, — а выглядит это как «обновление не пришло». Поэтому
 * воркер спрашивает открытые страницы, и если хоть одна не ответила, что
 * умеет ждать кнопки, ведёт себя по-старому и занимает место сразу.
 */
const PAGE_REPLY_TIMEOUT = 800;

/** Ответила ли страница, что умеет ждать кнопки «Обновить». */
function pageCanWait(client) {
    return new Promise((resolve) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => resolve(false), PAGE_REPLY_TIMEOUT);

        channel.port1.onmessage = () => {
            clearTimeout(timer);
            resolve(true);
        };

        client.postMessage({ type: 'can-wait-for-button' }, [channel.port2]);
    });
}

async function somePageCannotWait() {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const replies = await Promise.all(pages.map(pageCanWait));

    return replies.includes(false);
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const { failed } = await precache();

        if (failed.length) {
            throw new Error(`Запас неполный: не скачано ${failed.length} из ${PRECACHE_URLS.length}`);
        }

        if (await somePageCannotWait()) await self.skipWaiting();
    })());
});

// ================== АКТИВАЦИЯ ==================

/**
 * Удаляются только прежние версии трекера — по префиксу.
 *
 * Хранилище кэшей у браузера одно на источник, а не на каталог: на
 * igor-bond.github.io в нём же лежат кэши «Нот», шахмат и wortschatz.
 * Прежнее «всё, кроме своего» стирало их при каждом обновлении трекера, и
 * соседи без сети переставали открываться (Р-213).
 */
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys
                    .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
                    .map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

// ================== ВОССТАНОВЛЕНИЕ КЭША ==================

/**
 * Проверка запаса по просьбе страницы.
 *
 * Предварительный кэш собирается один раз — при установке воркера. Но
 * установка запускается только когда меняется сам файл воркера, а
 * содержимое кэша браузер может вытеснить в любой момент: при нехватке
 * места, при чистке данных сайта, по решению самого браузера.
 *
 * После такого приложение продолжает работать в сети, а офлайн молча
 * отказывает — и остаётся отказывать до следующего изменения версии, то
 * есть неопределённо долго. Поэтому страница при запуске просит проверить
 * запас, и недостающее докачивается.
 */
self.addEventListener('message', (event) => {
    // Человек нажал «Обновить»: ожидающая версия занимает место прежней
    if (event.data?.type === 'skip-waiting') {
        event.waitUntil(self.skipWaiting());
        return;
    }

    if (event.data?.type !== 'verify-precache') return;

    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        const have = (await cache.keys()).length;

        // Небольшая недостача — обычное дело: часть адресов могла осесть
        // под другим ключом. Восстанавливаем, только когда запас явно
        // растерян.
        if (have >= PRECACHE_URLS.length) {
            return event.source?.postMessage({ type: 'precache-ok', have });
        }

        console.warn(`[SW] В кэше ${have} из ${PRECACHE_URLS.length}, докачиваю`);

        const { total: restored } = await precache();
        event.source?.postMessage({ type: 'precache-restored', have, restored });
    })());
});

// ================== СТРАТЕГИИ ==================

async function networkFirst(request, fallbackUrl) {
    const cache = await caches.open(CACHE_NAME);

    // Сеть только что не ответила вовремя: не ждём её заново, если есть что отдать
    if (Date.now() < медленнаяДо) {
        const быстро = await cache.match(request)
            || (fallbackUrl ? await cache.match(fallbackUrl) : null);

        if (быстро) return быстро;
    }

    try {
        const response = await Promise.race([
            fetch(request),
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT))
        ]);

        if (response && response.ok) cache.put(request, response.clone());
        return response;
    } catch (e) {
        if (e && e.message === 'timeout') медленнаяДо = Date.now() + МЕДЛЕННАЯ_СЕТЬ_МС;

        const cached = await cache.match(request)
            || (fallbackUrl ? await cache.match(fallbackUrl) : null);

        if (cached) return cached;

        return new Response('Нет соединения и нет сохранённой копии', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
}

// ================== ПЕРЕХВАТ ==================

self.addEventListener('fetch', (event) => {
    const { request } = event;

    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    // Чужие домены не наше дело: Firebase, шрифты и всё остальное
    if (url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(networkFirst(request, 'index.html'));
        return;
    }

    if (url.pathname.includes('/js/') || url.pathname.endsWith('.css')) {
        event.respondWith(networkFirst(request));
        return;
    }

    if (url.pathname.includes('/assets/') || url.pathname.includes('/vendor/')) {
        event.respondWith(cacheFirst(request));
        return;
    }

    event.respondWith(networkFirst(request));
});
