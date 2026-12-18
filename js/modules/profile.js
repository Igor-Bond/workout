/**
 * Профиль и настройки (§28 ТЗ).
 *
 * Единственный раздел, который на этапе 1 работает целиком: настройки живут
 * в localStorage и базы не требуют. Синхронизация и резервная копия появятся
 * на этапе 8.
 */

import { ui } from '../core/ui.js';
import { config, MODES, appleMobile } from '../config.js';
import { install } from '../core/install.js';
import { updater } from '../core/updater.js';
import { fullscreen } from '../core/fullscreen.js';
import { voice } from '../core/voice.js';
import { i18n, t } from '../core/i18n.js';
import { format } from '../core/format.js';
import { VERSION } from '../version.js';
import { dbService } from '../services/db.js';
import { auth } from '../services/auth.js';
import { sync } from '../services/sync.js';
import { backup } from '../services/backup.js';
import { storageGuard } from '../services/storage.js';
import { safety } from '../core/safety.js';
import { dates } from '../core/dates.js';
import { restTimer } from '../core/timer.js';
import { journal } from '../core/journal.js';
import { feedback } from '../services/feedback.js';
import { app } from '../app.js';
import { actions } from '../core/actions.js';
import { dialog } from '../core/dialog.js';

/**
 * Осечка обмена своими словами (Р-115).
 *
 * Раньше в окно шла строка самого Firestore: «Failed to get document because
 * the client is offline», «Missing or insufficient permissions». Заголовок
 * по-русски, английская техническая строка под ним — и всё.
 *
 * Когда обмен падает, у человека ровно один вопрос: пропали ли тренировки.
 * Окно отвечало на вопрос разработчика. Приложение ответ знает — в самом
 * обмене записано, что неотправленное уедет при следующей попытке, а не
 * пропадёт, — и сказать это обязано здесь.
 *
 * Техническая строка остаётся под своей: она нужна, когда причина не из
 * знакомых, и без неё разбираться было бы не с чем.
 */
function осечкаОбмена(сырое) {
    const текст = String(сырое || '');

    const свои = /offline|network|unavailable|failed to fetch|timeout/i.test(текст)
        ? t('Похоже, нет связи. Записанное осталось на устройстве и уедет при следующем обмене — ничего не пропало.')
        : /permission|unauthenticated|unauthorized|denied/i.test(текст)
            ? t('Облако отказало в доступе. Попробуйте выйти и войти снова — записанное на устройстве цело.')
            : t('Записанное осталось на устройстве и уедет при следующем обмене.');

    return текст ? `${свои}\n\n${текст}` : свои;
}

/**
 * Докуда достаёт ползунок отдыха.
 *
 * Обычные десять минут — и дальше ровно настолько, насколько человек сам
 * вписал в поле. Растягивать ползунок до получаса «на всякий случай» нельзя:
 * шаг остался бы прежним, а полторы минуты пришлось бы ловить в первой
 * двадцатой его длины.
 */
const SLIDER_MAX = 600;

/**
 * Откуда начинается ползунок.
 *
 * Четверть минуты — разумное начало: короче отдыхают между разминочными
 * подходами, и подбирать такое ползунком незачем. Но если в поле вписали
 * меньше, начало опускается следом: ползунок, застрявший на пятнадцати там,
 * где настройка равна пяти, показывал бы неправду.
 */
const SLIDER_MIN = 15;

function restCeiling(seconds) {
    return Math.max(SLIDER_MAX, Math.ceil(seconds / 15) * 15);
}

/**
 * Показать длительность отдыха, не перерисовывая экран.
 *
 * Значение видно в двух местах сразу — минутами в строке и положением
 * ползунка, — и разойтись им нельзя. Перерисовывать же весь экран ради
 * одной цифры, пока ползунок под пальцем, незачем.
 */
function showRest(seconds) {
    const label = document.getElementById('rest-value');
    if (label) label.textContent = format.seconds(seconds);

    const slider = document.getElementById('set-rest');
    if (!slider) return;

    if (Number(slider.value) !== seconds) slider.value = String(seconds);

    // Читалка произносит valuetext, а не голое число секунд (Р-147)
    slider.setAttribute('aria-valuetext', format.seconds(seconds));
}

/** Переключатель настройки. */
function toggle(key, label, hint) {
    const value = config.get(key);
    return ui.html`
        <label class="setting">
            <span class="setting-text">
                <span class="setting-label">${label}</span>
                ${hint ? ui.raw(`<span class="setting-hint">${ui.esc(hint)}</span>`) : ''}
            </span>
            <input type="checkbox" data-change="setting" data-key="${key}" ${ui.raw(value ? 'checked' : '')}>
        </label>
    `;
}

/**
 * Синхронизация (§38, §39).
 *
 * Три состояния: не настроена, настроена но без входа, работает. Приложение
 * полностью работоспособно во всех трёх — вход включает обмен и не меняет
 * ничего другого.
 */
/*
 * Проверка входа идёт в фоне (Р-255).
 *
 * Профиль раньше ждал подъёма Firebase, а тот ходит наружу (apis.google.com,
 * firebaseapp.com): на хорошей связи секунда, на плохой экран держался, пока
 * внешний запрос не сдастся, и в консоль падала ошибка загрузки. Теперь экран
 * открывается сразу, вместо входа сказано «проверяем», а когда ответ пришёл,
 * профиль перерисовывается.
 *
 * Состояния: «нет» — проверка не идёт (готова либо не нужна), «идёт», «сорвалась».
 * Сорвавшаяся не повторяется на каждой отрисовке: её же перерисовка и запустила бы
 * заново, и так по кругу. Повтор — при следующем заходе в профиль не раньше чем
 * через полминуты.
 */
const ВХОД = { нет: 0, идёт: 1, сорвалась: 2 };
let проверкаВхода = ВХОД.нет;
let попыткаВхода = 0;

const ЖДАТЬ_ВХОД_МС = 10000;
const ПОВТОР_ВХОДА_МС = 30000;

function перерисоватьПрофиль() {
    if (app.route?.name === 'profile') app.render();
}

function проверитьВход() {
    if (!sync.available || auth.ready || проверкаВхода === ВХОД.идёт) return;
    if (проверкаВхода === ВХОД.сорвалась && Date.now() - попыткаВхода < ПОВТОР_ВХОДА_МС) return;

    проверкаВхода = ВХОД.идёт;
    попыткаВхода = Date.now();

    // Связь есть, а ответа нет: человеку лучше знать, чем смотреть на «проверяем»
    const сдаться = setTimeout(() => {
        if (проверкаВхода !== ВХОД.идёт) return;

        проверкаВхода = ВХОД.сорвалась;
        перерисоватьПрофиль();
    }, ЖДАТЬ_ВХОД_МС);

    auth.init()
        .then(() => { проверкаВхода = ВХОД.нет; }, () => { проверкаВхода = ВХОД.сорвалась; })
        .finally(() => {
            clearTimeout(сдаться);
            перерисоватьПрофиль();
        });
}

function syncBlock() {
    if (!auth.isConfigured()) {
        return ui.html`
            ${ui.empty(t('Не настроена. Приложение работает локально: тренировки, история и статистика на месте, просто не переносятся между устройствами.'))}
            <p class="hint">${t('Чтобы включить — заполнить')} <code>js/firebase.config.js</code>. ${t('Порядок в')} <code>docs/DEPLOY.md</code>.</p>
        `;
    }

    // Облако включено, а ответ о входе ещё не пришёл: «не выполнен» было бы неправдой
    if (sync.available && !auth.ready) {
        return ui.html`
            <div class="info-row">
                <span>${t('Учётная запись')}</span>
                <strong>${проверкаВхода === ВХОД.сорвалась ? t('вход не проверен: нет связи') : t('проверяем вход…')}</strong>
            </div>
        `;
    }

    if (!auth.isSignedIn) {
        /*
         * Обмен выключился сам, потому что вход перестал действовать, и сказать
         * об этом надо здесь (ДАН-08, Р-256): иначе человек видит прежнее
         * «вход не выполнен» и не знает, что до этого обмен работал и встал.
         */
        const встал = sync.problem()?.kind === 'signed-out';

        return ui.html`
            ${ui.empty(встал
                ? t('Обмен выключен: вход перестал действовать. Войдите заново — локальные данные на месте и объединятся с облачными.')
                : t('Вход не выполнен. Локальные данные при входе не стираются — они объединятся с облачными.'))}
            <button class="btn btn-accent" data-action="sync-in">${t('Войти через Google')}</button>
        `;
    }

    const last = sync.getLastSync();
    const problem = sync.problem();

    // Давность называется словами, а не оставляется за датой: «Последний обмен:
    // 3 ноября» не говорит, что это давно (ДАН-08, Р-256)
    const дней = last ? Math.floor((Date.now() - last) / 86400000) : 0;

    return ui.html`
        <div class="info-row"><span>${t('Учётная запись')}</span><strong>${auth.user?.email || t('вход выполнен')}</strong></div>
        <div class="info-row">
            <span>${t('Последний обмен')}</span>
            <strong>${last ? dates.formatDateTime(last) : t('ещё не было')}</strong>
        </div>
        ${дней >= safety.SYNC_STALE_DAYS ? ui.html`
            <p class="hint is-warn">${t('Обмен не проходил уже {сколько}.', { сколько: format.count(дней, format.WORDS.day) })}</p>
        ` : ''}
        ${problem?.kind === 'error' ? ui.html`
            <p class="hint is-warn">${t('Последняя попытка не удалась: {причина}', { причина: problem.message || t('причина неизвестна') })}</p>
        ` : ''}

        <button class="btn btn-accent" data-action="sync-now">${t('Синхронизировать')}</button>
        <button class="btn btn-ghost" data-action="sync-full">${t('Полный обмен заново')}</button>
        <button class="btn btn-ghost" data-action="sync-out">${t('Выйти')}</button>
        <p class="hint">${t('Выход не удаляет локальные данные. Незавершённая тренировка в облако не уезжает — она живёт только на этом устройстве.')}</p>
    `;
}

function installBlock() {
    if (install.installed) {
        return ui.empty(t('Приложение уже установлено.'));
    }
    if (install.available) {
        return ui.html`<button class="btn btn-accent" data-action="install">${t('Установить приложение')}</button>`;
    }
    if (install.supported) {
        return ui.empty(t('Браузер пока не предложил установку. Она станет доступна после нескольких заходов.'));
    }
    return ui.empty(t('Установка делается вручную: «Поделиться» → «На экран Домой».'));
}

export const profile = {

    title: 'Профиль',
    nav: 'profile',

    async render() {
        const rest = config.get('restSeconds');
        const mode = config.mode();

        const counts = await dbService.stats();
        const imported = await dbService.getSetting('v1ImportSummary');
        const хранилище = await storageGuard.state();
        const выгружено = Number(config.get('lastBackupAt') || 0);

        // Состояние входа известно только после подъёма SDK, но поднимать
        // его ради тех, кто облаком не пользуется, незачем: раздел и без
        // него честно покажет «вход не выполнен». А кто пользуется, того
        // экран не ждёт: подъём идёт в фоне (Р-255)
        проверитьВход();

        return ui.html`
            ${ui.raw(ui.title(t('Профиль')))}

            <!--
                Справка стоит первой и выделена цветом, хотя нажимают её
                реже всего остального в профиле.

                Ищут её именно здесь и именно тогда, когда не нашли ничего
                другого: раздел настроек — последнее место, куда заглядывает
                тот, кому непонятно. Бледной строкой среди настроек она
                читалась как ещё один переключатель, мимо которого скользит
                взгляд, — а тому, кто открыл приложение впервые, это самая
                нужная кнопка на экране.
            -->
            <button class="btn btn-accent" data-action="nav" data-screen="guide">
                ${t('Как пользоваться приложением')}
            </button>

            <!--
                Всё, что настраивают редко, — за одной кнопкой (§30.1).
                Программа, ограничения, тренер, часы и знакомство лежали здесь
                пятью строками и топили то, чем пользуются: язык, отдых, звук,
                справочник. Тот, кто ведёт журнал и не хочет ни планов, ни
                тренера, теперь просто не заходит на тот экран.
            -->
            <button class="btn btn-ghost" data-action="nav" data-screen="program">
                ${t('Программа и тренер')}
            </button>

            <!--
                Выбор языка появляется, только когда перевод полон (§53).
                Наполовину переведённый экран читается не как «часть ещё не
                готова», а как сломанный: половина слов чужая, половина
                своя, и непонятно, чему верить.
            -->
            ${i18n.ready ? ui.html`
            <div class="card">
                <div class="card-title">${t('Язык')}</div>

                <div class="field">
                    <!--
                        Своё окно выбора, а не системный список.

                        Родной <select> открывает список средствами телефона:
                        он выглядит чужим, живёт по своим правилам и на
                        Android рисуется поверх приложения белым по светлому.
                        Окно выбора в приложении одно и то же везде — тем же
                        оно должно быть и здесь.
                    -->
                    <button class="btn btn-ghost" data-action="lang-pick">
                        ${i18n.LANGS.find((l) => l.value === i18n.setting)?.label || t('Язык')}
                    </button>
                    <!--
                        «Как в телефоне» стоит первым и выбрано по умолчанию:
                        приложение, отданное за пределы русскоязычных стран,
                        должно оказываться английским само. Объяснять, где
                        переключатель, пришлось бы на языке, которого человек
                        и не знает.
                    -->
                    <div class="hint">
                        ${t('Язык интерфейса. Названия упражнений и заметки остаются такими, какими записаны.')}
                    </div>
                </div>
            </div>
            ` : ''}

            <div class="card">
                <div class="card-title">${t('Тренировка')}</div>

                <div class="field">
                    <label for="set-mode">${t('Порядок упражнений')}</label>
                    <select id="set-mode" data-change="setting" data-key="mode">
                        ${MODES.map((m) => ui.html`
                            <option value="${m.value}" ${ui.raw(mode === m.value ? 'selected' : '')}>${t(m.label)}</option>
                        `)}
                    </select>
                    <div class="hint">${t(MODES.find((m) => m.value === mode)?.hint || '')}</div>
                </div>

                ${ui.raw(toggle('keepAwake', t('Не гасить экран'), t('Во время тренировки')))}

                <!--
                    Выключателя нет, когда решает не он.

                    Развёрнутое окно приложению даёт система при установке, и
                    на месте это не переключить. Оставленный здесь выключатель
                    щёлкал бы, ничего не меняя, — а выключатель, который лжёт,
                    хуже отсутствующего.
                -->
                ${fullscreen.supported && !fullscreen.byManifest && !fullscreen.inWindow ? ui.raw(toggle(
                    'fullscreen',
                    t('Полноэкранный режим'),
                    t('Скрывает системные панели всё время работы')
                )) : ''}

                <!--
                    Состояние и кнопка вместо одного лишь выключателя.

                    Полный экран включается не когда его попросили, а когда
                    браузер разрешит: он требует касания, а установленному
                    приложению может отказать вовсе. Со стороны это выглядит
                    как «выключатель не работает», и без строки состояния
                    отличить «браузер отказал» от «настройка выключена»
                    нельзя — ни владельцу, ни мне по его рассказу.
                -->
                <div class="info-row">
                    <span>${t('Сейчас')}</span>
                    <strong>${fullscreen.byManifest ? t('во весь экран с запуска')
                        : fullscreen.inWindow ? t('в окне приложения')
                        : !fullscreen.supported ? t('браузер не умеет')
                        : fullscreen.active ? t('включён') : t('выключен')}</strong>
                </div>

                ${fullscreen.lastError && !fullscreen.byManifest ? ui.html`
                    <div class="info-row"><span>${t('Отказ браузера')}</span><strong>${fullscreen.lastError}</strong></div>
                ` : ''}

                ${!fullscreen.byManifest && !fullscreen.inWindow && fullscreen.supported && !fullscreen.active ? ui.html`
                    <button class="btn btn-ghost btn-sm" data-action="fs-now">${t('Включить сейчас')}</button>
                ` : ''}

                <!--
                    Выход отдельной кнопкой, а не только выключателем выше.

                    Пока режим включён, любое касание возвращает его — иначе
                    он слетал бы от каждого системного окна. Значит, выйти
                    «на время» нельзя в принципе, и кнопка честно выключает
                    настройку. Без неё выход выглядел как «поищи, каким
                    переключателем это отменяется».
                -->
                ${!fullscreen.byManifest && fullscreen.active ? ui.html`
                    <button class="btn btn-ghost btn-sm" data-action="fs-off">${t('Выйти сейчас')}</button>
                    <p class="hint">${t('Выход выключает и саму настройку: пока она включена, режим возвращается от первого же касания.')}</p>
                ` : ''}

                <!--
                    Установленному приложению режим отображения достался в
                    момент установки, и поменять его на месте нечем: это
                    решение системы, а не страницы. Сказать об этом надо
                    прямо — иначе выключатель выше выглядит сломанным.
                -->
                ${!fullscreen.byManifest && !fullscreen.inWindow && install.installed ? ui.html`
                    <p class="hint">
                        ${t('Приложение установлено в оконном режиме — системная полоса снизу остаётся. Чтобы она пропала совсем, удалите значок с домашнего экрана и добавьте заново: во весь экран приложение разворачивается при установке.')}
                    </p>
                ` : ''}
            </div>

            <div class="card">
                <div class="card-title">${t('Отдых и сигналы')}</div>

                ${ui.raw(toggle('restEnabled', t('Таймер отдыха'), t('Запускается после записи подхода')))}

                <!--
                    Время стоит в строке с подписью и открывает ввод нажатием.

                    Ползунком удобно подбирать на глаз, числом — задать то,
                    что уже знаешь; нужно и то и другое (Р-2). Но поле,
                    стоявшее рядом постоянно, спорило с ползунком за
                    внимание и показывало одно и то же значение дважды: в
                    секундах и минутами. Теперь на виду одни минуты — их и
                    читают, — а секунды спрашиваются, только когда их
                    собрались менять.
                -->
                <div class="field">
                    <label class="rest-set">
                        <span>${t('Длительность отдыха')}</span>
                        <button class="rest-exact" data-action="rest-exact"
                                id="rest-value">${format.seconds(rest)}</button>
                    </label>

                    <!--
                        Подпись и произносимое значение — у самого ползунка
                        (Р-147).

                        Надпись «Длительность отдыха» стоит рядом, но внутри
                        label у неё кнопка точного значения, и ярлык
                        достаётся кнопке: ползунок читалка объявляла как
                        безымянный и произносила «девяносто» — число секунд,
                        которого на экране нет, там стоит «1:30».
                    -->
                    <input type="range" id="set-rest"
                           aria-label="${t('Длительность отдыха')}"
                           aria-valuetext="${format.seconds(rest)}"
                           min="${String(Math.min(SLIDER_MIN, rest))}" max="${String(restCeiling(rest))}" step="15"
                           value="${rest}" data-change="setting" data-key="restSeconds">
                </div>

                ${ui.raw(toggle('restSound', t('Звук по окончании'), t('Он же управляет сигналами интервальной программы')))}
                <!--
                    Вибрация показывается только там, где она бывает: в
                    Safari на iPhone navigator.vibrate не поддерживается
                    вовсе, и выключатель там обещал бы несуществующее (§16)
                -->
                ${appleMobile() ? '' : ui.raw(toggle('restVibration', t('Вибрация'),
                    t('По окончании отдыха, а также коротким откликом на записанный подход, утверждённый план и завершённую тренировку')))}

                <!--
                    Выключатель показывается только там, где есть чем
                    говорить: обещать голос браузеру без синтеза значит
                    предложить настройку, которая ничего не делает.
                -->
                ${voice.available ? ui.raw(toggle(
                    'voiceNames',
                    t('Проговаривать упражнения'),
                    t('В интервальной программе — название следующего вслух')
                )) : ''}
            </div>

            <div class="card">
                <div class="card-title">${t('Данные')}</div>

                <div class="info-row"><span>${t('Упражнений')}</span><strong>${counts.exercises}${counts.archived ? ` (${t('{сколько} в архиве', { сколько: counts.archived })})` : ''}</strong></div>
                <div class="info-row"><span>${t('Тренировок')}</span><strong>${counts.workouts}</strong></div>
                <div class="info-row"><span>${t('Подходов')}</span><strong>${counts.sets}</strong></div>
                <div class="info-row"><span>${t('Шаблонов')}</span><strong>${counts.templates}</strong></div>
                ${imported ? ui.html`
                    <div class="info-row">
                        <span>${t('Перенесено из версии 1')}</span>
                        <strong>${t('{т} трен. / {п} подх.', { т: imported.workouts, п: imported.sets })}</strong>
                    </div>
                ` : ''}

                ${хранилище.supported ? ui.html`
                    <div class="info-row">
                        <span>${t('Хранилище браузера')}</span>
                        <strong>${хранилище.persisted ? t('закреплено') : t('не закреплено')}</strong>
                    </div>
                ` : ''}
                ${хранилище.supported && !хранилище.persisted ? ui.html`
                    <p class="hint">${t('Браузер вправе стереть данные при нехватке места. Закрепление просит его этого не делать; копия в файл защищает в любом случае.')}</p>
                    <button class="btn btn-ghost" data-action="storage-persist">${t('Закрепить')}</button>
                ` : ''}

                <button class="btn btn-ghost" data-action="nav" data-screen="exercises">
                    ${t('Справочник упражнений')}
                </button>
            </div>


            <div class="card">
                <div class="card-title">${t('Синхронизация')}</div>
                ${syncBlock()}
            </div>

            <div class="card">
                <div class="card-title">${t('Резервная копия')}</div>
                <p class="hint">
                    ${t('Файл на диске не зависит от облака и учётной записи — это копия, которая целиком в ваших руках.')}
                </p>
                <div class="info-row">
                    <span>${t('Последняя выгрузка')}</span>
                    <strong>${выгружено ? dates.formatDateTime(выгружено) : t('ещё не было')}</strong>
                </div>
                <button class="btn btn-ghost" data-action="backup-save">${t('Выгрузить в файл')}</button>
                <button class="btn btn-ghost" data-action="backup-load">${t('Загрузить из файла')}</button>
                <input type="file" id="backup-file" accept="application/json,.json" hidden>
            </div>

            <div class="card">
                <div class="card-title">${t('Установка')}</div>
                ${ui.raw(installBlock())}
            </div>

            <div class="card">
                <div class="card-title">${t('О приложении')}</div>
                <div class="info-row"><span>${t('Версия')}</span><strong>${VERSION}</strong></div>
                <div class="info-row"><span>${t('Хранилище')}</span><strong>IndexedDB + localStorage</strong></div>
                <button class="btn btn-ghost" data-action="nav" data-screen="survey">
                    ${t('Оставить отзыв')}
                </button>
                <!--
                    Строка появляется, только когда есть что показать.
                    «Ошибок: 0» — это не сведения, а лишний повод забеспокоиться.
                -->
                ${journal.count ? ui.html`
                    <div class="info-row">
                        <span>${t('Записано ошибок')}</span><strong>${String(journal.count)}</strong>
                    </div>
                    <button class="btn btn-ghost" data-action="errors">${t('Журнал ошибок')}</button>
                ` : ''}

                <button class="btn btn-ghost" data-action="check-update">${t('Проверить обновление')}</button>
                <button class="btn btn-danger" data-action="reset-settings">${t('Сбросить настройки')}</button>
            </div>
        `;
    }
};

// ================== ДЕЙСТВИЯ ==================

actions.onChange('setting', (el) => {
    const key = el.dataset.key;
    const value = el.type === 'checkbox'
        ? el.checked
        : el.type === 'range' || el.type === 'number'
            ? Number(el.value)
            : el.value;

    config.set(key, value);

    // Ползунок отдыха подписан значением и продублирован полем — обновляем
    // на месте, перерисовывать весь экран ради одной цифры незачем
    if (key === 'restSeconds') showRest(value);

    // Полный экран применяется сразу: иначе проверить, помогло ли, можно
    // только начав тренировку, а нажатие на переключатель — как раз то
    // действие пользователя, без которого браузер в полный экран не пустит
    if (key === 'fullscreen') {
        if (value) fullscreen.enter();
        else fullscreen.exit();
    }
});

// ================== СИНХРОНИЗАЦИЯ ==================

actions.on('sync-in', async () => {
    /*
     * Окно ожидания открывается до обращения (§30.2, Р-202).
     *
     * Разрешение на всплывающее окно Google браузер даёт только нажатию, и
     * открыть своё окно надо до `signIn`, синхронно: между ними не должно
     * быть ни одного `await`, иначе жест потеряется и вход не откроется.
     */
    dialog.waiting({ title: t('Вход через Google'), text: t('Открывается окно входа…') });

    try {
        const user = await auth.signIn();

        if (!user) {
            dialog.close();
            return app.render();
        }

        /*
         * Другая учётная запись — другое облако (ДАН-06, Р-256).
         *
         * Локальная история уедет туда целиком, а то, что лежит в облаке этой
         * записи, смешается с локальной базой. Если это не то, что человек
         * хотел (вошёл не под своей записью), узнать об этом надо до обмена.
         */
        if (sync.accountChanged(user.uid)) {
            dialog.close();

            const ok = await dialog.confirm({
                title: t('Другая учётная запись'),
                text: t('Раньше обмен шёл под другой записью. Локальные данные объединятся с облаком этой: вся история уедет туда, а то, что там уже лежит, придёт сюда.'),
                confirmText: t('Объединить')
            });

            if (!ok) {
                await auth.signOut();
                return app.render();
            }

            dialog.waiting({ title: t('Вход через Google'), text: t('Первый обмен: выкладываю то, что уже записано.') });
        }

        // Признак «облако включено» — по нему приложение решает поднимать
        // SDK при следующих запусках и синхронизировать без напоминаний
        config.set('syncEnabled', true);

        dialog.say(t('Первый обмен: выкладываю то, что уже записано.'));
        await sync.run({ silent: true });

        dialog.close();
    } catch (e) {
        dialog.close();
        await dialog.alert({ title: t('Не удалось войти'), text: осечкаОбмена(e.message) });
    }

    app.render();
});

actions.on('sync-now', async () => {
    /*
     * Ход обмена — окном, как у весов и часов (§30.2, Р-202).
     *
     * Строка внутри карточки стояла хотя бы рядом с кнопкой, и потому этот
     * случай был мягче прочих. Но правило теперь одно на всё приложение, а
     * обмен — самое долгое из того, что приложение делает по нажатию: он
     * проходит по всем таблицам и упирается в чужую сеть.
     *
     * Шаги приходят в ту же строку окна: «выкладываю подходы», «принимаю
     * чужое» — каждый отвечает на вопрос «работает ли вообще».
     */
    dialog.waiting({ title: t('Обмен с облаком'), text: t('Начинаю.') });

    const off = sync.onStatus((s) => dialog.say(s.message));
    const result = await sync.run();
    off();

    dialog.close();

    if (result.error) {
        await dialog.alert({ title: t('Обмен не прошёл'), text: осечкаОбмена(result.error) });
    }

    app.render();
});

actions.on('sync-full', async () => {
    const ok = await dialog.confirm({
        title: t('Обменяться заново?'),
        text: t('Приложение пройдёт по всей истории, а не по изменениям. Данные не потеряются — просто дольше и дороже по операциям.'),
        confirmText: t('Обменяться')
    });

    if (!ok) return;

    /*
     * Полный обмен идёт по всей истории и потому дольше обычного — окно тут
     * нужнее всего (Р-202).
     */
    dialog.waiting({ title: t('Полный обмен'), text: t('Прохожу по всей истории. Это дольше обычного обмена.') });

    const off = sync.onStatus((s) => dialog.say(s.message));

    sync.reset();
    const result = await sync.run();
    off();

    dialog.close();

    if (result.error) {
        await dialog.alert({ title: t('Обмен не прошёл'), text: осечкаОбмена(result.error) });
    }

    app.render();
});

actions.on('sync-out', async () => {
    const ok = await dialog.confirm({
        title: t('Выйти из учётной записи?'),
        text: t('Локальные данные останутся на месте — отключится только обмен с облаком.'),
        confirmText: t('Выйти')
    });

    if (!ok) return;

    await auth.signOut();
    config.set('syncEnabled', false);

    // Вышел сам — это не поломка, напоминать о ней незачем (ДАН-08, Р-256)
    sync.clearProblem();

    app.render();
});

// ================== ХРАНИЛИЩЕ (ДАН-07, Р-256) ==================

actions.on('storage-persist', async () => {
    const состояние = await storageGuard.ask();

    // Браузер вправе отказать, и тогда человеку надо сказать, что делать
    // дальше, а не оставить его с кнопкой, которая ничего не меняет
    if (!состояние.persisted) {
        await dialog.alert({
            title: t('Браузер не закрепил хранилище'),
            text: t('Обычно он соглашается для установленного приложения и для тех, кем пользуются часто. Копия в файл защищает в любом случае.')
        });
    }

    app.render();
});

// ================== РЕЗЕРВНАЯ КОПИЯ ==================

actions.on('backup-save', async () => {
    try {
        const payload = await backup.download();

        await dialog.alert({
            title: t('Копия выгружена'),
            text: t('{файл} — тренировки, упражнения, шаблоны и вес тела.', { файл: backup.fileName(payload.exportedAt) })
        });
    } catch (e) {
        await dialog.alert({ title: t('Не удалось выгрузить'), text: осечкаОбмена(e.message) });
    }
});

actions.on('backup-load', () => document.getElementById('backup-file')?.click());

document.addEventListener('change', async (e) => {
    if (e.target.id !== 'backup-file') return;

    const file = e.target.files?.[0];
    e.target.value = '';           // тот же файл можно выбрать повторно
    if (!file) return;

    let payload;

    try {
        payload = backup.parse(await file.text());
    } catch (error) {
        return dialog.alert({ title: t('Файл не подходит'), text: error.message });
    }

    // Выгрузка версии 1 всегда добавляется к текущим данным: заменять ими
    // всё бессмысленно, там нет ни шаблонов, ни веса тела
    if (payload.kind === 'v1') {
        const ok = await dialog.confirm({
            title: t('Загрузить историю прошлой версии?'),
            text: t('В файле — {состав}. Уже загруженные тренировки повторно не добавятся.', { состав: backup.describe(payload) }),
            confirmText: t('Загрузить')
        });

        if (!ok) return;

        try {
            const result = await backup.restoreV1(payload.v1);

            await dialog.alert({
                title: t('Готово'),
                text: [
                    t('Добавлено тренировок: {сколько}.', { сколько: result.workouts }),
                    result.skipped ? t('Уже были: {сколько}.', { сколько: result.skipped }) : '',
                    result.unreadable ? t('Не разобрано: {сколько}.', { сколько: result.unreadable }) : ''
                ].filter(Boolean).join(' ')
            });
        } catch (error) {
            await dialog.alert({ title: t('Не удалось загрузить'), text: осечкаОбмена(error.message) });
        }

        return app.render();
    }

    const mode = await dialog.choose({
        title: t('Как загрузить?'),
        text: t('В файле — {состав}.', { состав: backup.describe(payload) }),
        options: [
            { value: 'merge', label: t('Объединить'), hint: t('Побеждает более свежая запись') },
            { value: 'replace', label: t('Заменить всё'), hint: t('Текущие данные будут стёрты'), danger: true }
        ]
    });

    if (!mode) return;

    if (mode === 'replace') {
        const ok = await dialog.confirm({
            title: t('Стереть текущие данные?'),
            text: [
                t('Вся история в этом браузере будет заменена содержимым файла.'),
                t('Вернуть стёртое будет нечем: сначала выгрузите текущую копию.')
            ].join(' '),
            confirmText: t('Заменить'),
            danger: true
        });

        if (!ok) return;
    }

    try {
        const result = await backup.restore(payload, { mode });

        await dialog.alert({
            title: t('Готово'),
            text: [
                t('Данные загружены.'),
                result.skipped ? t('Не принято повреждённых записей: {сколько}.', { сколько: result.skipped }) : '',
                result.cleaned ? t('Отброшено полей с чужой разметкой: {сколько}.', { сколько: result.cleaned }) : ''
            ].filter(Boolean).join(' ')
        });

        // Отметки обмена сброшены загрузкой (ДАН-05): пусть сверка с облаком
        // начнётся сейчас, а не когда-нибудь. Без входа ничего не произойдёт
        sync.now();
    } catch (error) {
        // Запись одной транзакцией: что бы ни случилось, база осталась как была
        await dialog.alert({
            title: t('Не удалось загрузить'),
            text: [error.message, t('Данные в этом браузере остались как были.')].filter(Boolean).join(' ')
        });
    }

    app.render();
});

/**
 * Проверка обновления вручную (§42).
 *
 * Установленное приложение страницу не перезагружает и потому само сверяет
 * версию только при возвращении к нему. Кнопка нужна для случая, когда
 * обновление ждут прямо сейчас и хотят знать наверняка.
 */
/**
 * Включить полный экран прямо сейчас.
 *
 * Нажатие — бесспорное действие пользователя, а значит и самый честный
 * способ узнать, отказывает ли браузер вообще. Если отказал, показываем
 * его собственные слова: «не работает» без причины чинить нельзя.
 */
/**
 * Смена языка (§53).
 *
 * Перерисовкой всего экрана, а не одной подписи: язык меняет всё сразу —
 * меню, заголовки, разделитель дробной части, названия месяцев.
 */
actions.on('lang-pick', async () => {
    const chosen = await dialog.choose({
        title: t('Язык'),
        options: i18n.LANGS.map((l) => ({
            value: l.value,

            /*
             * Название языка — на нём самом, и без перевода.
             *
             * Тот, кто ищет свой язык, ищет знакомое слово: «Deutsch», а не
             * «немецкий». Исключение — «как в телефоне»: это не язык, а
             * правило, и его надо понимать на том языке, который сейчас
             * перед глазами.
             */
            label: l.value === 'auto' ? t(l.label) : l.label,
            hint: l.value === i18n.setting ? t('выбран сейчас') : null
        }))
    });

    if (!chosen) return;

    i18n.set(chosen);
    app.render();
});

actions.on('fs-now', async () => {
    if (!config.get('fullscreen')) config.set('fullscreen', true);

    const ok = await fullscreen.enter();

    if (!ok) {
        await dialog.alert({
            title: t('Браузер отказал'),
            text: `${fullscreen.lastError || t('Причина неизвестна.')}\n\n${t('Полноэкранный режим есть не везде: в установленном приложении его может запрещать система, а на iPhone его нет вовсе.')}`
        });
    }

    app.render();
});

/**
 * Отдых, заданный числом.
 *
 * Спрашивается в секундах, а показывается минутами: вводить «480» быстрее,
 * чем «08:00», а читать наоборот. Границы стоят в самом поле и повторены
 * пояснением: браузер молча обрежет вписанное сверх допустимого, и без
 * подписи это выглядит как «оно меня не слушает».
 */
actions.on('rest-exact', async () => {
    const values = await dialog.form({
        title: t('Длительность отдыха'),
        text: t('От {мин} до {макс} секунд.', { мин: restTimer.SHORTEST, макс: restTimer.LONGEST }),
        fields: [{
            name: 'rest',
            label: t('Секунд'),
            type: 'number',
            value: config.get('restSeconds')
        }]
    });

    if (!values) return;

    const seconds = restTimer.clamp(values.rest);

    // Пустое поле и мусор оставляют то, что было: молча поставить ноль
    // значит выключить отдых, о чём никто не просил
    if (seconds === null) return;

    config.set('restSeconds', seconds);
    app.render();
});

/**
 * Журнал ошибок (§54).
 *
 * Список показывается целиком до всякой отправки: собирать о человеке молча
 * то, чего он не видел, нельзя. Вынести его можно тремя путями, и все три — его
 * отдельное решение (Р-274):
 *
 * - **Скопировать** — работает везде и ведёт к тому, кто чинит: журнал вставляют в
 *   разговор с ботом или в письмо. Первым стоит потому, что это единственный путь,
 *   по которому ответ доходит до человека, а не ложится в ящик;
 * - **Поделиться** — то же одним касанием, если браузер умеет (на телефоне);
 * - **Отправить разработчику** — в ящик без обратной стороны (как анкета, §52). Его
 *   читает только владелец проекта, на отдельной странице с входом, поэтому это путь
 *   для тех, у кого другого нет.
 */
actions.on('errors', async () => {
    const записи = journal.list();

    if (записи.length === 0) {
        return dialog.alert({ title: t('Журнал ошибок'), text: t('Ошибок не записано.') });
    }

    const текст = записи.slice(-10).reverse().map((запись) => [
        `${dates.formatDate(запись.at)} ${dates.formatTime(запись.at)}`,
        запись.where ? ` · ${t(запись.where)}` : '',
        запись.repeats > 1 ? ` · ${t('повторов: {n}', { n: запись.repeats })}` : '',
        `\n${запись.message}`
    ].join('')).join('\n\n');

    const варианты = [
        { value: 'copy', label: t('Скопировать'), hint: t('Вставить в разговор с ботом или в письмо; сведения об устройстве уже внутри') }
    ];

    // Кнопка, которая не сработает, хуже, чем её отсутствие
    if (typeof navigator.share === 'function') {
        варианты.push({ value: 'share', label: t('Поделиться'), hint: t('Выбрать, куда отправить: например, в Телеграм') });
    }

    варианты.push(
        { value: 'send', label: t('Отправить разработчику'), hint: t('Уйдёт в ящик разработчика вместе со сведениями об устройстве; читает его только владелец') },
        { value: 'clear', label: t('Очистить журнал') }
    );

    const выбор = await dialog.choose({ title: t('Журнал ошибок'), text: текст, options: варианты });

    if (выбор === 'clear') {
        journal.clear();
        return app.render();
    }

    if (выбор === 'copy') return скопироватьЖурнал(await журналСоСведениями(текст));
    if (выбор === 'share') return поделитьсяЖурналом(await журналСоСведениями(текст));
    if (выбор !== 'send') return;

    try {
        await feedback.send({
            // Строка, а не число: правила ящика пускают только строку, и с числом отправка
            // кончалась «нет прав» (Р-274)
            at: new Date().toISOString(),
            answers: { [t('Журнал ошибок')]: текст },
            about: await feedback.about()
        });

        await dialog.alert({ title: t('Отправлено'), text: t('Спасибо — так ошибку видно целиком.') });
    } catch (e) {
        await dialog.alert({
            title: t('Не удалось отправить'),
            text: `${e.message}\n\n${t('Выберите «Скопировать» и пришлите журнал сами.')}`
        });
    }
});

/** Журнал, как его видел человек, и над ним то, что приложение знает об устройстве. */
async function журналСоСведениями(текст) {
    const сведения = Object.entries(await feedback.about()).map(([ключ, значение]) => `${ключ}: ${значение}`);

    return `${сведения.join('\n')}\n\n${текст}`;
}

async function скопироватьЖурнал(текст) {
    try {
        await navigator.clipboard.writeText(текст);
        await dialog.alert({ title: t('Скопировано'), text: t('Текст в буфере обмена — вставьте его в переписку.') });
    } catch (e) {
        console.warn('[Журнал] Буфер обмена недоступен:', e);

        // Сказать «не вышло» и не показать текст — оставить человека ни с чем
        await dialog.alert({
            title: t('Не вышло скопировать'),
            text: `${t('Браузер не дал доступ к буферу. Выделите текст ниже и скопируйте его сами.')}\n\n${текст}`
        });
    }
}

async function поделитьсяЖурналом(текст) {
    try {
        await navigator.share({ title: t('Журнал ошибок'), text: текст });
    } catch (e) {
        // Закрытое окно «поделиться» — выбор человека, а не сбой
        if (e?.name === 'AbortError') return;

        console.warn('[Журнал] Поделиться не вышло:', e);
        await скопироватьЖурнал(текст);
    }
}

actions.on('fs-off', async () => {
    config.set('fullscreen', false);
    await fullscreen.exit();

    app.render();
});

actions.on('check-update', async () => {
    if (!updater.available) {
        return dialog.alert({
            title: t('Проверить нечем'),
            text: t('Приложение открыто без сервис-воркера. Обновление придёт при обычной перезагрузке страницы.')
        });
    }

    const found = await updater.check({ force: true });

    // Версия, скачанная раньше и отложенная («Позже»), полосу уже не покажет:
    // событие о ней прошло. Показывается здесь, по просьбе человека
    if (found && updater.waiting) app.showUpdateBanner();

    // Новая версия сама не ставится: она скачивается и ждёт кнопки (Р-238)
    await dialog.alert(found
        ? { title: t('Найдена новая версия'), text: t('Когда она скачается, вверху появится полоса «Обновить». Нажмите её в удобный момент: страница перезагрузится.') }
        : { title: t('Установлена последняя версия'), text: t('Версия {номер}.', { номер: VERSION }) });
});

actions.on('reset-settings', async () => {
    const ok = await dialog.confirm({
        title: t('Сбросить настройки?'),
        text: t('История тренировок останется на месте — сбросятся только настройки приложения.'),
        confirmText: t('Сбросить'),
        danger: true
    });

    if (!ok) return;

    config.reset();
    app.render();
});
