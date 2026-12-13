/**
 * Сервис-воркер: перехват запросов и стратегии кэша (§46, ПРО-04, Р-251).
 *
 * Измеренное покрытие показало: из sw.js проверки исполняли только установку,
 * активацию и сообщения, а сам перехват, обе стратегии («сначала сеть» с
 * таймаутом и «сначала кэш») и сверка запаса не исполнялись вовсе. Поломка там
 * не даёт красной сборки: в сети всё работает, а без сети приложение не
 * открывается, и узнаётся это в зале, где связи нет.
 *
 * Настоящий sw.js исполняется на подделках: сеть, кэш и таймер подменены. Кэш
 * подделки ищет по адресу как по строке, без разбора относительных путей
 * (запасное «index.html» в настоящем кэше разворачивается от области воркера),
 * и это единственное, чем подделка проще настоящего.
 */

import { describe, it, equal, assert } from '../runner.js';

const ИСТОЧНИК = 'https://igor-bond.github.io';
const БАЗА = `${ИСТОЧНИК}/workout/`;

const адрес = (путь) => `${БАЗА}${путь}`;

/** Запрос в том виде, в каком его видит обработчик fetch. */
const запрос = (путь, { метод = 'GET', режим = 'cors', url = адрес(путь) } = {}) => ({ method: метод, url, mode: режим });

const ключ = (x) => (typeof x === 'string' ? x : x.url);

const текст = (r) => r.text();

/**
 * Настоящий sw.js с подделанными сетью, кэшем и таймером.
 *
 * `сеть` — вместо fetch (по умолчанию отказывает). `склад` — что лежит в кэше
 * до начала: адрес → ответ. `таймаутСрабатывает` — подделанный таймер
 * срабатывает сразу, иначе молчит (медленная сеть = сеть, которая не отвечает).
 */
async function воркер({ сеть, склад = {}, таймаутСрабатывает = false } = {}) {
    const код = await (await fetch('../sw.js', { cache: 'no-store' })).text();

    const обработчики = {};
    const хранилище = new Map(Object.entries(склад));
    const положено = [];
    const вызовыСети = [];
    const задержки = [];

    const кэш = {
        match: async (x) => хранилище.get(ключ(x)),
        put: async (x, ответ) => { положено.push(ключ(x)); хранилище.set(ключ(x), ответ); },
        keys: async () => [...хранилище.keys()].map((url) => ({ url }))
    };

    const caches = { open: async () => кэш, keys: async () => [], delete: async () => true };

    const self = {
        addEventListener: (type, fn) => { обработчики[type] = fn; },
        skipWaiting: async () => {},
        clients: { claim: async () => {}, matchAll: async () => [] },
        location: { origin: ИСТОЧНИК }
    };

    const отказ = async () => { throw new Error('нет сети'); };

    const fetchПодделка = (r, init) => {
        вызовыСети.push(ключ(r));
        return (сеть || отказ)(r, init);
    };

    const таймер = (fn, мс) => {
        задержки.push(мс);
        if (таймаутСрабатывает) fn();
        return 0;
    };

    const { PRECACHE_URLS, NETWORK_TIMEOUT } = new Function('self', 'caches', 'fetch', 'setTimeout',
        `${код}\nreturn { PRECACHE_URLS, NETWORK_TIMEOUT };`)(self, caches, fetchПодделка, таймер);

    /** Запрос в обработчик: перехвачен ли и что воркер ответил. */
    const перехват = async (r) => {
        let ответ = null;
        let перехвачен = false;

        обработчики.fetch({ request: r, respondWith: (p) => { перехвачен = true; ответ = p; } });

        return { перехвачен, ответ: перехвачен ? await ответ : undefined };
    };

    /** Сообщение «проверь запас»: что воркер ответил странице. */
    const проверитьЗапас = async () => {
        const сообщения = [];
        let ждать = null;

        обработчики.message({
            data: { type: 'verify-precache' },
            source: { postMessage: (m) => сообщения.push(m) },
            waitUntil: (p) => { ждать = p; }
        });

        await ждать;
        return сообщения;
    };

    return { перехват, проверитьЗапас, хранилище, положено, вызовыСети, задержки, PRECACHE_URLS, NETWORK_TIMEOUT };
}

describe('Сервис-воркер: что перехватывается', () => {

    it('записи и чужие домены воркер не трогает', async () => {
        const w = await воркер({ сеть: async () => new Response('x') });

        equal((await w.перехват(запрос('index.html', { метод: 'POST' }))).перехвачен, false,
            'запись в обход воркера: кэшировать её нельзя');
        equal((await w.перехват(запрос('', { url: 'https://firestore.googleapis.com/v1/projects' }))).перехвачен, false,
            'Firebase и шрифты — не наше дело');
        equal(w.вызовыСети.length, 0);
    });

    it('свои страницы, скрипты и картинки перехватываются', async () => {
        const w = await воркер({ сеть: async () => new Response('x') });

        for (const путь of ['index.html', 'js/app.js', 'css/style.css', 'assets/icon.png', 'vendor/dexie.js', 'manifest.json']) {
            assert((await w.перехват(запрос(путь))).перехвачен, `${путь} обязан идти через воркер`);
        }
    });
});

describe('Сервис-воркер: «сначала сеть»', () => {

    it('страница берётся из сети и запоминается', async () => {
        const w = await воркер({ сеть: async () => new Response('из сети') });
        const r = запрос('', { режим: 'navigate' });

        equal(await текст((await w.перехват(r)).ответ), 'из сети');
        equal(w.положено, [r.url], 'свежая копия ложится в кэш под своим адресом');
    });

    it('без сети страница берётся из кэша', async () => {
        const r = запрос('', { режим: 'navigate' });
        const w = await воркер({ склад: { [r.url]: new Response('из кэша') } });

        equal(await текст((await w.перехват(r)).ответ), 'из кэша');
    });

    it('без сети и без своей копии открывается запасная страница index.html', async () => {
        const w = await воркер({ склад: { 'index.html': new Response('запасная') } });

        equal(await текст((await w.перехват(запрос('stats', { режим: 'navigate' }))).ответ), 'запасная',
            'иначе офлайн на неизвестном адресе покажет ошибку браузера');
    });

    it('без сети и без копии — 503 с понятным текстом', async () => {
        const w = await воркер();
        const { ответ } = await w.перехват(запрос('', { режим: 'navigate' }));

        equal(ответ.status, 503);
        assert((await текст(ответ)).includes('Нет соединения'));
    });

    it('скрипт или стиль без сети и без копии не подменяются страницей', async () => {
        const w = await воркер({ склад: { 'index.html': new Response('<html>') } });

        for (const путь of ['js/app.js', 'css/style.css']) {
            const { ответ } = await w.перехват(запрос(путь));

            equal(ответ.status, 503,
                `${путь}: HTML вместо скрипта ломает приложение хуже, чем честный отказ`);
        }
    });

    it('ответ с ошибкой отдаётся как есть и в кэш не ложится', async () => {
        const w = await воркер({ сеть: async () => new Response('нет такого', { status: 404 }) });
        const { ответ } = await w.перехват(запрос('js/нет.js'));

        equal(ответ.status, 404);
        equal(w.положено, [], 'закэшированная ошибка пережила бы и починку');
    });

    it('медленная сеть уступает кэшу через NETWORK_TIMEOUT', async () => {
        const r = запрос('js/app.js');

        const w = await воркер({
            сеть: () => new Promise(() => {}),
            склад: { [r.url]: new Response('из кэша') },
            таймаутСрабатывает: true
        });

        equal(await текст((await w.перехват(r)).ответ), 'из кэша');
        equal(w.задержки, [w.NETWORK_TIMEOUT], 'ждёт ровно NETWORK_TIMEOUT');
        assert(w.NETWORK_TIMEOUT > 0 && w.NETWORK_TIMEOUT <= 5000,
            'дольше нескольких секунд ждать нельзя: рабочая копия лежит в кэше');
    });
});

describe('Сервис-воркер: «сначала кэш»', () => {

    it('картинка из кэша берётся без сети', async () => {
        const r = запрос('assets/icon.png');
        const w = await воркер({ склад: { [r.url]: new Response('из кэша') } });

        equal(await текст((await w.перехват(r)).ответ), 'из кэша');
        equal(w.вызовыСети.length, 0, 'сети не касаемся: это и есть «сначала кэш»');
    });

    it('при промахе идёт в сеть, запоминает и второй раз берёт из кэша', async () => {
        const r = запрос('vendor/dexie.js');
        const w = await воркер({ сеть: async () => new Response('из сети') });

        equal(await текст((await w.перехват(r)).ответ), 'из сети');
        equal(w.положено, [r.url]);

        equal(await текст((await w.перехват(r)).ответ), 'из сети');
        equal(w.вызовыСети.length, 1, 'второй раз — из кэша, без сети');
    });

    it('ответ с ошибкой в кэш не ложится', async () => {
        const w = await воркер({ сеть: async () => new Response('нет', { status: 404 }) });
        const { ответ } = await w.перехват(запрос('assets/нет.png'));

        equal(ответ.status, 404);
        equal(w.положено, []);
    });
});

describe('Сервис-воркер: сверка запаса', () => {

    const ответы = async () => new Response('файл');

    it('полный запас подтверждается без докачки', async () => {
        const w = await воркер({ сеть: ответы });

        for (let i = 0; i < w.PRECACHE_URLS.length; i++) w.хранилище.set(`файл-${i}`, new Response('x'));

        const сообщения = await w.проверитьЗапас();

        equal(сообщения.map((m) => m.type), ['precache-ok']);
        equal(w.вызовыСети.length, 0, 'докачивать нечего');
    });

    it('не хватает даже одного адреса — запас докачивается', async () => {
        const w = await воркер({ сеть: ответы });

        for (let i = 0; i < w.PRECACHE_URLS.length - 1; i++) w.хранилище.set(`файл-${i}`, new Response('x'));

        const сообщения = await w.проверитьЗапас();

        equal(сообщения.map((m) => m.type), ['precache-restored']);
        equal(сообщения[0].have, w.PRECACHE_URLS.length - 1);
        assert(w.вызовыСети.length >= w.PRECACHE_URLS.length, 'каждый адрес запрашивается заново');
    });

    it('растерянный запас восстанавливается целиком', async () => {
        const w = await воркер({ сеть: ответы });
        const сообщения = await w.проверитьЗапас();

        equal(сообщения[0].type, 'precache-restored');
        equal(сообщения[0].restored, w.PRECACHE_URLS.length,
            'после докачки в кэше всё, что значится в списке');
    });
});
