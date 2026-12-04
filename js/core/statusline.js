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
 * Поэтому строка своя и только когда системной нет. Выглядит как системная:
 * часы слева, справа сеть и батарея с числом внутри. Значков уведомлений,
 * будильника и Bluetooth в ней не будет — странице они недоступны.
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

const ICONS = {
    wifi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.5 1.2 7.3C4.2 4.9 7.9 3.5 12 3.5s7.8 1.4 10.8 3.8L12 20.5z"/></svg>',
    cell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 21 21 3v18H3z"/></svg>',
    off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-opacity=".35" d="M3 21 21 3v18H3z"/><path stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="m4 5 16 16"/></svg>'
};

/** Разметка строки: часы, сеть, батарея. */
export function lineHtml(date, power, net) {
    let right = net && ICONS[net] ? `<span class="sl-net">${ICONS[net]}</span>` : '';

    if (power && typeof power.level === 'number') {
        const percent = Math.round(power.level * 100);
        const cls = `sl-bat${power.charging ? ' is-charging' : percent <= 15 ? ' is-low' : ''}`;

        right += `<span class="${cls}"><i style="width:${percent}%"></i><b>${power.charging ? '⚡' : ''}${percent}</b></span>`;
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
