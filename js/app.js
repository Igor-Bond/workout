/**
 * Экраны, маршрутизация и полосы уведомлений.
 *
 * Маршрут живёт в адресной строке после решётки: #/history/abc. Так работает
 * кнопка «назад» браузера, так переживает перезагрузку открытая карточка, и
 * так приложение остаётся набором статических файлов — без серверных правил
 * переписывания путей, которых на GitHub Pages нет.
 */

import { ui } from './core/ui.js';
import { install } from './core/install.js';
import { i18n, t } from './core/i18n.js';
import { journal } from './core/journal.js';

import { home } from './modules/home.js';
import { templates } from './modules/templates.js';
import { warmupsScreen } from './modules/warmups.js';
import { plan } from './modules/plan.js';
import { session } from './modules/session.js';
import { intervalScreen } from './modules/interval.js';
import { summary } from './modules/summary.js';
import { history } from './modules/history.js';
import { calendar } from './modules/calendar.js';
import { stats } from './modules/stats.js';
import { exercise } from './modules/exercise.js';
import { exercises } from './modules/exercises.js';
import { shares } from './modules/shares.js';
import { condition } from './modules/condition.js';
import { monthScreen, monthPanel } from './modules/month.js';
import { planner } from './modules/planner.js';
import { plangenScreen } from './modules/plangen.js';
import { athleteScreen } from './modules/athlete.js';
import { inventoryScreen } from './modules/inventory.js';
import { coach } from './modules/coach.js';
import { report } from './modules/report.js';
import { recordsScreen } from './modules/records.js';
import { profile } from './modules/profile.js';
import { guide } from './modules/guide.js';
import { surveyScreen } from './modules/survey.js';
import { program } from './modules/program.js';
import { intro, знакомствоЖдёт } from './modules/intro.js';
import { watch } from './modules/watch.js';

/**
 * Список экранов собирается при первом обращении, а не при загрузке модуля.
 *
 * Здесь круговая зависимость: app.js импортирует экраны, а каждый экран
 * импортирует app.js ради перехода и перерисовки. Модули ES такое допускают,
 * но пока модуль не доисполнен, его переменные недоступны.
 *
 * Пока приложение запускается через main.js, первым исполняется app.js, и
 * порядок сходится. Стоит же импортировать любой экран первым — как это
 * делают проверки, — и сборка списка прямо в теле модуля падает с
 * «Cannot access 'home' before initialization», причём падает весь запуск.
 *
 * Отложенная сборка снимает зависимость от порядка: к первому render() все
 * модули уже исполнены.
 */
let SCREENS = null;

function screens() {
    if (!SCREENS) {
        SCREENS = {
            home, templates, plan, session, summary,
            warmups: warmupsScreen,
            interval: intervalScreen,
            history, calendar, stats, exercise, exercises, shares, report,
            planner,
            plangen: plangenScreen,
            athlete: athleteScreen,
            inventory: inventoryScreen,
            coach,
            records: recordsScreen,
            profile, guide,
            survey: surveyScreen,
            intro, watch, program, condition,
            month: monthScreen
        };
    }

    return SCREENS;
}

const DEFAULT_SCREEN = 'home';

/**
 * Через сколько показывать «Загрузка…» при переходе (Р-59, Р-76).
 *
 * Четыреста миллисекунд. Двести оказалось мало: на телефоне переход, который
 * на разработке занимает тридцать миллисекунд, длится дольше порога — и
 * заглушка успевает мелькнуть и исчезнуть. Мелькнувшая заглушка хуже её
 * отсутствия: человек видит не переход, а вспышку, и считает, что приложение
 * подгружает несколько экранов подряд.
 *
 * Порог заодно и есть определение «долго»: всё, что быстрее, человек читает
 * как мгновенное, и объявлять там загрузку не о чем.
 */
const PLACEHOLDER_DELAY = 400;


let current = null;

/*
 * Номер последней начатой отрисовки и её заглушка (КОД-05, Р-245).
 *
 * Отрисовка экрана асинхронна: итоги и статистика ждут базу и бывают долгими.
 * Пока она идёт, человек успевает нажать другой пункт меню, и тогда в работе
 * две отрисовки сразу. Раньше побеждала та, что закончит позже, а не та, что
 * начата последней: в адресе стоял профиль, а на странице ложилась
 * статистика или «Загрузка…» от прерванного перехода.
 *
 * Теперь каждая отрисовка запоминает свой номер и после ожидания сверяется:
 * если за это время началась другая, её результат выбрасывается целиком — не
 * подставляется разметка, не меняется current, не вызывается mount.
 */
let поколение = 0;
let заглушка = 0;

/**
 * С какой ширины окна справа от экрана встаёт колонка «Месяц» (Р-271).
 *
 * Считается от того, что должно поместиться: меню 230, поля по 28, основная колонка
 * 760 (её ширину колонка не отнимает ни у кого), зазор 28 и сама колонка 380. Всего
 * 1454, с запасом на полосу прокрутки и дробный масштаб — 1480. Число то же, что в
 * css/style.css у `.side`: там оно прячет колонку, если окно сузилось быстрее, чем
 * приложение успело это заметить.
 */
const ШИРОКО = '(min-width: 1480px)';

/** Окно достаточно широкое для колонки. Без matchMedia — нет: телефон по умолчанию. */
const широко = () => typeof matchMedia === 'function' && matchMedia(ШИРОКО).matches;

/** Номер последней начатой отрисовки колонки — как у экрана: устаревший ответ выбрасывается. */
let поколениеКолонки = 0;

/**
 * Что в колонке поставлено последним. Сравнивать с `innerHTML` нельзя: браузер переписывает
 * разметку по-своему, а раскрытое человеком добавляет в неё `open`, и «та же» разметка
 * никогда не совпала бы сама с собой.
 */
const поставлено = new WeakMap();

/** Разбор адреса: #/exercise/abc → { name: 'exercise', params: ['abc'] } */
function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean).map(decodeURIComponent);
    const name = parts.shift() || DEFAULT_SCREEN;

    return screens()[name]
        ? { name, params: parts }
        : { name: DEFAULT_SCREEN, params: [] };
}

export const app = {

    /** Текущий экран: { name, params }. */
    get route() {
        return current;
    },

    /** Переход: app.go('exercise', id). */
    go(name, ...params) {
        const path = [name, ...params.map(encodeURIComponent)].join('/');
        const next = `#/${path}`;

        // Повторный переход на тот же адрес события не вызывает —
        // перерисовываем вручную, иначе кнопка «обновить» на экране мертва
        if (location.hash === next) return app.render();
        location.hash = next;
    },

    async render() {
        const route = parseRoute();
        const screen = screens()[route.name];
        const host = document.getElementById('screen');
        const моя = ++поколение;

        // Заглушка прерванной отрисовки не должна выскочить поверх новой
        clearTimeout(заглушка);

        /*
         * Переход на другой экран начинается сверху, перерисовка на месте —
         * с того места, где пользователь стоял.
         *
         * Разница существенная: render() вызывается после каждого действия —
         * записи подхода, архивации упражнения, показа следующей страницы
         * истории. Без этой проверки каждое такое действие выбрасывало бы
         * наверх, и до нужной строки приходилось бы доскролливать заново.
         */
        const navigated = !current
            || current.name !== route.name
            || current.params.join('/') !== route.params.join('/');

        // Прокручивается содержимое каркаса, а не страница (Р-70): страница
        // стоит на месте, и её scrollTop всегда ноль
        const полоса = document.querySelector('.content') || document.scrollingElement;
        const scroll = navigated ? 0 : полоса.scrollTop;

        current?.screen?.unmount?.();

        // Уход с экрана — не то же, что перерисовка: unmount вызывается перед
        // каждой, а leave только когда экран правда покидают. Отсчёт подхода
        // (§57) держится на этой разнице
        if (navigated) current?.screen?.leave?.();

        /*
         * «Загрузка…» — только при переходе на другой экран, и не сразу
         * (Р-47, Р-59).
         *
         * Перерисовка того же экрана случается часто и по мелким поводам:
         * записан подход, сменился полноэкранный режим, обновилась полоса.
         * Стирать ради этого содержимое значит мигать — поэтому на месте
         * старая разметка держится до готовности новой.
         *
         * При переходе заглушка честнее: там и правда пока нечего
         * показывать. Но выставленная тотчас, она мелькала на быстрых
         * переходах: итоги тренировки готовятся полсотни миллисекунд, и
         * человек видел не переход, а вспышку между двумя экранами.
         *
         * Отсюда задержка. Успел экран отрисоваться раньше — заглушки не
         * будет вовсе; не успел — она появится и честно скажет, что идёт
         * загрузка. Порог заодно и есть определение «долго».
         */
        /*
         * Нажатый раздел подсвечивается сразу (Р-255).
         *
         * Подсветка стояла в конце отрисовки, и пока статистика или итоги
         * готовились, меню оставалось прежним: нажатие выглядело мёртвым, и
         * палец нажимал ещё раз. Теперь меню откликается тут же, а содержимое
         * приходит, когда готово.
         */
        if (navigated) app.syncNav(screen?.nav || route.name);

        let ожидание = 0;

        if (navigated) {
            ожидание = заглушка = setTimeout(() => {
                host.innerHTML = ui.html`<div class="loading">${i18n.t('Загрузка…')}</div>`;
            }, PLACEHOLDER_DELAY);
        }

        try {
            const разметка = await screen.render(route.params);

            // Гасим заглушку до подстановки, а не после: между двумя
            // соседними строками таймеру не вклиниться
            clearTimeout(ожидание);

            // Пока ждали, началась другая отрисовка: итог этой устарел
            if (моя !== поколение) return;

            /*
             * Одинаковую разметку не подставляем заново (Р-76).
             *
             * Перерисовка случается по многим поводам — приехал обмен,
             * сменился полноэкранный режим, закрылось окно, — и часть из них
             * ничего не меняет на экране. Замена innerHTML на точно такой же
             * всё равно стоит браузеру перерисовки: на телефоне это видно
             * вспышкой, а человеку выглядит как «подгружается ещё один
             * экран».
             */
            if (host.innerHTML !== разметка) host.innerHTML = разметка;

        } catch (e) {
            clearTimeout(ожидание);
            console.error(`[Экран] Ошибка отрисовки «${route.name}»:`, e);

            // В журнал, а не только в консоль: на телефоне консоли нет (КОД-09, Р-262)
            journal.add(e, `[Экран] ${route.name}`);

            // Ошибка устаревшей отрисовки новый экран не затирает
            if (моя !== поколение) return;

            host.innerHTML = ui.html`
                <div class="card">
                    <div class="empty-note">${i18n.t('Не удалось открыть раздел. Причина записана в журнал ошибок: Профиль → Журнал ошибок.')}</div>
                </div>
            `;
        }

        current = { ...route, screen };

        // Меню живёт вне экрана и само по себе не перерисовывается. Переводить
        // его в одном лишь обработчике смены языка — значит забыть про любой
        // другой способ языку смениться
        app.translateStatic();

        app.syncNav(screen.nav || route.name);
        document.title = screen.title
            ? `${i18n.t(screen.title)} · ${i18n.t('Трекер')}`
            : i18n.t('Трекер тренировок');

        /*
         * Прокрутка возвращается после вставки разметки: до неё высота
         * страницы ещё прежняя, и браузер обрежет значение по ней
         */
        полоса.scrollTop = scroll;

        /*
         * Клавиши прокручивают только то, что в фокусе (Р-78).
         *
         * Страница не двигается вовсе — двигается содержимое каркаса, — и
         * пока фокус на теле документа, Page Down и стрелки не делают ничего.
         * Отдаём фокус области прокрутки, но только если он ни на чём: у
         * человека, набирающего заметку, отбирать его нельзя.
         */
        if (document.activeElement === document.body) полоса.focus({ preventScroll: true });


        screen.mount?.(route.params);

        // Колонка справа собирается отдельно и не задерживает экран: она готова позже
        // или не нужна вовсе, а экран перед ней виноват быть не должен (Р-271)
        app.renderSide(screen);

        // Полоса возврата к знакомству (Р-94): человек ушёл с него на чужой
        // экран, и без неё остальные шаги ему больше не встретятся
        app.renderIntroBanner(route.name);
    },

    /**
     * Знакомство отправило человека на другой экран и ждёт его назад (Р-94).
     *
     * Полоса живёт ровно между уходом и возвращением: на самом знакомстве её
     * нет, у прошедшего его — тоже. Ничего не спрашивает и не мешает —
     * говорит, на каком человек шаге, и предлагает вернуться.
     */
    async renderIntroBanner(screenName) {
        if (screenName === 'intro') return app.hideBanner('intro');

        const ждёт = await знакомствоЖдёт().catch(() => null);

        if (!ждёт) return app.hideBanner('intro');

        const текст = t('Знакомство: шаг {n} из {всего}', { n: ждёт.номер, всего: ждёт.всего });

        /*
         * Номер меняется, пока полоса висит: человек заполнил профиль — и он
         * уже на втором шаге, не сходя с экрана. Полосу при этом не
         * пересоздаём: она мигала бы при каждой перерисовке.
         */
        const висит = document.querySelector('[data-banner="intro"] span');

        if (висит) {
            if (висит.textContent !== текст) висит.textContent = текст;
            return;
        }

        app.showBanner('intro', ui.html`
            <span>${текст}</span>
            <button class="banner-btn" data-action="nav" data-screen="intro">${t('Вернуться')}</button>
        `);
    },

    /** Подсветка активного раздела в меню. */
    syncNav(section) {
        document.querySelectorAll('[data-nav]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.nav === section);
            btn.setAttribute('aria-current', btn.dataset.nav === section ? 'page' : 'false');
        });
    },

    // ================== ПОЛОСЫ УВЕДОМЛЕНИЙ ==================

    /**
     * Новая версия уже скачана и ждёт перезагрузки. Сама не применяется:
     * перезагрузка посреди записанного подхода стоит дороже, чем задержка
     * обновления на несколько минут.
     *
     * Полоса лежит поверх содержимого, а не в его потоке (ОФ-03, css): вставленная
     * в поток, она сдвигала экран на свою высоту, и нажатие «Выполнено» в этот
     * миг попадало мимо. «Позже» убирает её с экрана; вернётся при следующем
     * запуске или по кнопке проверки в профиле.
     */
    showUpdateBanner() {
        app.showBanner('update', ui.html`
            <span>${t('Доступна новая версия')}</span>
            <span class="banner-actions">
                <button class="banner-btn banner-btn-quiet" data-action="dismiss-banner" data-banner="update">${t('Позже')}</button>
                <button class="banner-btn" data-action="apply-update">${t('Обновить')}</button>
            </span>
        `);
    },

    /** Предложение установить приложение. Показывается, пока доступно. */
    renderInstallBanner() {
        if (install.available && !install.installed) {
            app.showBanner('install', ui.html`
                <span>${t('Установить приложение на главный экран')}</span>
                <button class="banner-btn" data-action="install">${t('Установить')}</button>
            `);
        } else {
            app.hideBanner('install');
        }
    },

    showBanner(id, innerHtml) {
        const host = document.getElementById('banners');
        if (host.querySelector(`[data-banner="${id}"]`)) return;

        const el = document.createElement('div');
        el.className = 'banner';
        el.dataset.banner = id;
        el.innerHTML = innerHtml;
        host.appendChild(el);
    },

    hideBanner(id) {
        document.querySelector(`[data-banner="${id}"]`)?.remove();
    },

    /**
     * Перевод разметки, набранной прямо в index.html (§53).
     *
     * Меню и надпись «Загрузка…» существуют до первой отрисовки — их не
     * через что пропустить. Помеченные `data-t` узлы переводятся на месте:
     * в разметке остаётся русский, а не имя ключа, и без JavaScript экран
     * читается по-русски, а не пустотой.
     */
    translateStatic() {
        document.querySelectorAll('[data-t]').forEach((el) => {
            const source = el.dataset.tSource || el.textContent.trim();

            el.dataset.tSource = source;
            el.textContent = i18n.t(source);
        });

        /*
         * Подписи для чтеца с экрана (ДОС-15, Р-260): «Разделы приложения» у меню. Имя ориентира читалка
         * произносит голосом языка страницы, и русская подпись при языке en
         * или de звучала бы английским голосом по буквам.
         */
        document.querySelectorAll('[data-t-aria]').forEach((el) => {
            const source = el.dataset.tAriaSource || el.getAttribute('aria-label') || '';

            el.dataset.tAriaSource = source;
            el.setAttribute('aria-label', i18n.t(source));
        });
    },

    /**
     * Боковая колонка «Месяц» (§70, Р-271).
     *
     * Стоит справа, когда окно широкое, экран не из тех, где нужно сосредоточиться
     * (выполнение, интервалы, знакомство, опрос, сам «Месяц» и «Кондиции», где те же
     * строки уже на экране), и за месяц есть что сказать. Во всех остальных случаях её
     * нет, и каркас не оставляет под неё места.
     *
     * Настройки нужны проверкам: они передают окно, место и каркас сами и не зависят
     * ни от ширины страницы проверок, ни от разметки приложения.
     */
    async renderSide(screen, { wide = широко(), место = document.getElementById('side'), каркас = document.querySelector('.content') } = {}) {
        if (!место || !каркас) return;

        const моя = ++поколениеКолонки;

        const спрятать = () => {
            место.hidden = true;
            место.innerHTML = '';
            поставлено.delete(место);
            каркас.classList.remove('has-side');
        };

        if (!wide || screen?.panel === false) return спрятать();

        let разметка = '';

        try {
            разметка = String(await monthPanel());
        } catch (e) {
            // Колонка — довесок: её сбой не должен ломать экран, но и молчать о нём нельзя
            console.error('[Колонка] Ошибка отрисовки «Месяца»:', e);
            journal.add(e, '[Колонка] Месяц');
        }

        // Пока собиралась, началась другая отрисовка: этот ответ устарел
        if (моя !== поколениеКолонки) return;

        if (!разметка) return спрятать();

        /*
         * Одинаковую разметку не подставляем заново, а на новой раскрытое остаётся
         * раскрытым (Р-76, Р-142).
         *
         * Колонка стоит на каждом экране и обновляется после каждого действия.
         * Человек раскрыл «Откуда числа» — перерисовка, ничего в колонке не
         * изменившая, не вправе его закрывать. Изменившая — тоже: раскрытое
         * запоминается по номеру и раскрывается снова.
         */
        if (поставлено.get(место) !== разметка) {
            const раскрыто = [...место.querySelectorAll('details')]
                .map((d, i) => (d.open ? i : -1))
                .filter((i) => i >= 0);

            место.innerHTML = разметка;

            const списки = место.querySelectorAll('details');

            for (const i of раскрыто) if (списки[i]) списки[i].open = true;

            поставлено.set(место, разметка);
        }

        // Имя ориентира для читалки с экрана — голосом языка страницы (Р-260)
        место.setAttribute('aria-label', t('Сведения за месяц'));

        место.hidden = false;
        каркас.classList.add('has-side');
    },

    init() {
        app.translateStatic();

        window.addEventListener('hashchange', () => app.render());

        // Окно расширилось или сузилось: колонка появляется или уходит без перехода
        if (typeof matchMedia === 'function') {
            matchMedia(ШИРОКО).addEventListener?.('change', () => {
                if (current) app.renderSide(current.screen);
            });
        }

        install.onChange(() => app.renderInstallBanner());

        app.renderInstallBanner();
        app.render();
    }
};
