/**
 * Сведения об окне и системе для разбора полос Android (Р-239).
 *
 * Цвет нижней системной панели и сама возможность оставить сверху строку
 * состояния зависят от версии Android, версии Chrome и режима окна, а страница
 * ни одной из этих цифр не показывает. Гадать по рассказу значило бы чинить
 * вслепую: в разборах разработчиков те же настройки манифеста дают тёмную панель
 * на одних версиях, чёрную на других и светлую на третьих.
 *
 * Поэтому приложение умеет сказать о себе то, что видит само, одним окном: по
 * нему видно, во весь ли экран оно открыто, где кончается окно и начинается
 * система, какая тема у системы и какие версии стоят.
 *
 * Ничего не отправляется: сведения остаются на экране.
 */

const РЕЖИМЫ = ['fullscreen', 'standalone', 'minimal-ui', 'browser'];

/** Версия Chrome из строки браузера: запасной путь, когда подробных данных нет. */
function изСтроки(nav) {
    return /Chrome\/([\d.]+)/.exec(nav?.userAgent || '')?.[1] || '';
}

/** Отступы под системные полосы в точках: страница сама узнаёт их только так. */
function отступы(doc) {
    const зонд = doc.createElement('div');
    зонд.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;'
        + 'padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
    doc.body.appendChild(зонд);
    const стиль = doc.defaultView.getComputedStyle(зонд);
    const итог = {
        сверху: Math.round(parseFloat(стиль.paddingTop) || 0),
        снизу: Math.round(parseFloat(стиль.paddingBottom) || 0)
    };
    зонд.remove();
    return итог;
}

/**
 * Что приложение знает о своём окне.
 *
 * Принимает окно, а не берёт глобальное: так проверке можно подсунуть
 * любое, не имея телефона.
 */
export async function screenInfo(win = window) {
    const nav = win.navigator;
    const doc = win.document;

    let подробно = {};
    try {
        подробно = (await nav.userAgentData?.getHighEntropyValues?.(
            ['platformVersion', 'model', 'fullVersionList']
        )) || {};
    } catch {
        подробно = {};
    }

    const хром = подробно.fullVersionList?.find((b) => /^(Google Chrome|Chromium)$/.test(b.brand))?.version
        || изСтроки(nav);

    const режим = РЕЖИМЫ.find((m) => win.matchMedia(`(display-mode: ${m})`).matches) || '';
    const { сверху, снизу } = отступы(doc);
    const vv = win.visualViewport;

    return {
        система: nav.userAgentData?.platform || '',
        версияСистемы: подробно.platformVersion || '',
        модель: подробно.model || '',
        браузер: хром,
        режим,
        тёмная: win.matchMedia('(prefers-color-scheme: dark)').matches,
        окно: [win.innerWidth, win.innerHeight],
        видимое: vv ? [Math.round(vv.width), Math.round(vv.height)] : null,
        экран: [win.screen.width, win.screen.height],
        масштаб: win.devicePixelRatio || 1,
        отступСверху: сверху,
        отступСнизу: снизу,
        // Сколько экрана не занято окном: у окна без полос — ноль, у обычного
        // это высота строки состояния и нижней панели вместе
        занятоСистемой: Math.max(0, win.screen.height - win.innerHeight)
    };
}

/*
 * Журнал перемен окна: что менялось и когда (Р-240).
 *
 * Прыжок экрана при разблокировке по рассказу не воспроизвести: он случается
 * на телефоне, в момент, когда системные полосы то прячутся, то появляются, а
 * верхний отступ под вырез перестраивается вслед. Чтобы не гадать, окно само
 * записывает несколько последних перемен — размер и верхний отступ при каждом
 * изменении размера и при каждой смене видимости, — и в момент прыжка видно,
 * что именно переключилось.
 */
const ПАМЯТЬ = 10;
const ПАУЗА = 120;
const журнал = [];
let следит = null;

function отметить(win, событие, последние) {
    const сейчас = Date.now();

    // Один изменившийся размер приходит серией событий: запись нужна одна
    if (последние[событие] && сейчас - последние[событие] < ПАУЗА) return;
    последние[событие] = сейчас;

    const vv = win.visualViewport;
    const вставка = Number.parseInt(
        win.document.documentElement?.style?.getPropertyValue('--keyboard-inset') || '0', 10
    ) || 0;

    журнал.push({
        at: сейчас,
        событие,
        окно: [win.innerWidth, win.innerHeight],
        // Расхождение окна и видимой области — главный подозреваемый в прыжке меню
        видимая: vv && typeof vv.height === 'number' ? Math.round(vv.height) : null,
        вставка,
        сверху: отступы(win.document).сверху
    });
    if (журнал.length > ПАМЯТЬ) журнал.shift();
}

/**
 * Начать запись. Вызывается один раз при запуске; вторая попытка ничего не
 * делает. Возвращает функцию, которая запись останавливает и стирает.
 */
export function watchWindow(win = window) {
    if (следит) return следит;

    const doc = win.document;
    const последние = {};
    const слушатели = [
        [win, 'resize', () => отметить(win, 'resize', последние)],
        [win, 'pageshow', () => отметить(win, 'pageshow', последние)],
        [win.visualViewport, 'resize', () => отметить(win, 'viewport', последние)],
        [doc, 'visibilitychange', () => отметить(win, doc.visibilityState, последние)]
    ];

    for (const [цель, имя, обработчик] of слушатели) цель?.addEventListener(имя, обработчик);
    отметить(win, 'start', последние);

    следит = () => {
        for (const [цель, имя, обработчик] of слушатели) цель?.removeEventListener(имя, обработчик);
        журнал.length = 0;
        следит = null;
    };
    return следит;
}

/** Последние перемены окна, старые первыми. */
export function windowLog() {
    return журнал.map((запись) => ({ ...запись, окно: [...запись.окно] }));
}

/** Цвет первого шага пробы: ничем в приложении не используется, на снимке не спутать. */
const ЦВЕТ_ПРОБЫ = '#e00000';

/** Цвет второго шага: чёрная панель, чтобы увидеть, как на неё ляжет системная черта. */
const ЦВЕТ_ПАНЕЛИ = '#000000';

/**
 * Проба «чья полоска снизу», два шага по семь секунд (Р-241).
 *
 * Снизу в установленном окне остаётся тонкая светлая черта на стыке приложения
 * и системной панели. Рисует её страница или система, снаружи не сказать, а от
 * ответа зависит, чинится ли она вообще: свою черту можно закрасить, чужую нет.
 *
 * Шаг первый: приложение закрашивает всё, до чего может дотянуться, — фон
 * страницы, каркас и цвет темы. Что на снимке осталось светлым, принадлежит не
 * странице. Шаг второй: страница снова обычная, но цвет темы чёрный — по
 * догадке владельца, цвет черты зависит от цвета панели, и на чёрной она
 * может исчезнуть. Цвет темы меняется на лету, без переустановки значка.
 *
 * Возвращает всё, как было, даже если ожидание прервали.
 */
export async function paintProbe({ ms = 7000, win = window } = {}) {
    const doc = win.document;
    const root = doc.documentElement;
    const shell = doc.querySelector('.shell');
    const meta = doc.querySelector('meta[name="theme-color"]');
    const пауза = () => new Promise((r) => setTimeout(r, ms));

    const было = {
        root: root.style.background,
        body: doc.body.style.background,
        shell: shell ? shell.style.visibility : '',
        meta: meta ? meta.getAttribute('content') : null
    };

    const вернутьСтраницу = () => {
        root.style.background = было.root;
        doc.body.style.background = было.body;
        if (shell) shell.style.visibility = было.shell;
    };

    root.style.background = ЦВЕТ_ПРОБЫ;
    doc.body.style.background = ЦВЕТ_ПРОБЫ;
    if (shell) shell.style.visibility = 'hidden';
    if (meta) meta.setAttribute('content', ЦВЕТ_ПРОБЫ);

    try {
        await пауза();

        вернутьСтраницу();
        if (meta) meta.setAttribute('content', ЦВЕТ_ПАНЕЛИ);

        await пауза();
    } finally {
        вернутьСтраницу();
        if (meta && было.meta !== null) meta.setAttribute('content', было.meta);
    }
}
