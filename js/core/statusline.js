/**
 * Своя строка состояния в полноэкранном режиме (§31 ТЗ).
 *
 * Полный экран прячет системную строку целиком — вместе с часами и зарядом,
 * а они во время тренировки нужны: сколько осталось до конца перерыва на
 * работе и доживёт ли телефон до последнего подхода. Вернуть системную
 * строку, оставив скрытой нижнюю панель, нельзя: система прячет их вместе.
 * Обычное окно строку возвращает, но поднимает меню над полосой жестов и
 * рисует под ним светлую черту — на тёмном экране она заметна.
 *
 * Поэтому строка своя и только когда системной нет: часы слева, заряд
 * справа. Системную она не изображает — оформлена как часть приложения.
 */

import { fullscreen } from './fullscreen.js';

let node = null;
let battery = null;
let timer = null;

const two = (n) => String(n).padStart(2, '0');

/** Текст строки. Отдельно от разметки — чтобы проверять без экрана. */
export function lineText(date, power) {
    const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
    if (!power || typeof power.level !== 'number') return clock;

    const percent = Math.round(power.level * 100);
    return `${clock}  ·  ${power.charging ? '⚡ ' : ''}${percent} %`;
}

/**
 * Чем телефон подключён: 'wifi', 'cell', 'off' или '' — когда браузер не
 * говорит. Значок сети без сведений о сети был бы выдумкой.
 */
export function netKind(online, type) {
    if (online === false) return 'off';
    if (type === 'wifi' || type === 'ethernet') return 'wifi';
    if (type === 'cellular') return 'cell';
    return '';
}

/** Нет связи — единственное, что стоит сказать о сети: пока она есть, значок был бы шумом. */
const OFFLINE = '<svg class="sl-off" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M4 9.5a12 12 0 0 1 16 0M7.5 13a7 7 0 0 1 9 0M4 4l16 16"/><circle cx="12" cy="17" r="1.3" fill="currentColor"/></svg>';

/** Контур батареи с заливкой по уровню: тонкая линия, тем же цветом, что текст. */
function batteryIcon(level) {
    const width = Math.max(1.5, 17.6 * Math.min(1, Math.max(0, level)));

    return '<svg class="sl-bat-i" viewBox="0 0 26 12" aria-hidden="true">'
        + '<rect x=".7" y=".7" width="21.6" height="10.6" rx="3.2" fill="none" stroke="currentColor" stroke-width="1.1"/>'
        + `<rect x="2.7" y="2.7" width="${width.toFixed(1)}" height="6.6" rx="1.6" fill="currentColor"/>`
        + '<rect x="23.6" y="3.8" width="1.7" height="4.4" rx=".85" fill="currentColor"/></svg>';
}

/**
 * Разметка строки: часы слева, заряд справа.
 *
 * Системную строку она не изображает: чужие значки на экране приложения
 * выглядят подделкой. Это строка самого приложения — тем же приглушённым
 * цветом и шрифтом, что подписи разделов, — и цвет в ней появляется только
 * по делу: заряд на исходе или телефон на зарядке.
 */
export function lineHtml(date, power, net) {
    let right = net === 'off' ? OFFLINE : '';

    if (power && typeof power.level === 'number') {
        const percent = Math.round(power.level * 100);
        const cls = `sl-bat${power.charging ? ' is-charging' : percent <= 15 ? ' is-low' : ''}`;

        // Числа рядом нет: уровень виден по заливке, а точный процент в строке был лишним шумом
        right += `<span class="${cls}">${batteryIcon(power.level)}</span>`;
    }

    return `<span class="sl-time">${two(date.getHours())}:${two(date.getMinutes())}</span><span class="sl-right">${right}</span>`;
}

/** Нужна ли строка: только когда системную спрятал полный экран. */
const needed = () => fullscreen.active || fullscreen.byManifest;

let shown = '';

function paint() {
    if (!node) return;

    const on = needed();
    document.documentElement.classList.toggle('fs-line', on);
    node.hidden = !on;
    if (!on) return;

    const html = lineHtml(new Date(), battery, netKind(navigator.onLine, navigator.connection?.type));

    // Перерисовка раз в десять секунд, а меняется строка раз в минуту:
    // трогать разметку без нужды незачем
    if (html !== shown) { node.innerHTML = html; shown = html; }
}

export const statusline = {

    init() {
        if (node || typeof document === 'undefined') return;

        node = document.createElement('div');
        node.className = 'statusline';
        node.setAttribute('aria-hidden', 'true');
        node.hidden = true;
        document.body.append(node);
        shown = '';

        // Заряд умеет не каждый браузер: без него остаются часы и сеть
        navigator.getBattery?.().then((b) => {
            battery = b;
            b.addEventListener('levelchange', paint);
            b.addEventListener('chargingchange', paint);
            paint();
        }).catch(() => { /* нет доступа к заряду — не беда */ });

        document.addEventListener('fullscreenchange', paint);
        document.addEventListener('visibilitychange', paint);
        window.addEventListener('online', paint);
        window.addEventListener('offline', paint);
        navigator.connection?.addEventListener?.('change', paint);
        matchMedia('(display-mode: fullscreen)').addEventListener?.('change', paint);

        // Минута сменяется не по нашему расписанию: опрос раз в десять
        // секунд даёт отставание, которого на глаз не видно
        timer = setInterval(paint, 10000);
        paint();
    },

    /** Для проверок: снять всё, что init поставил. */
    destroy() {
        clearInterval(timer);
        node?.remove();
        node = null;
        shown = '';
        document.documentElement.classList.remove('fs-line');
    }
};
