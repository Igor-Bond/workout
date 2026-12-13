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
