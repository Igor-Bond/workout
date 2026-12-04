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
 * Поэтому строка своя: часы и заряд, и только когда системной нет. Значков
 * уведомлений и сети в ней не будет — странице они недоступны.
 *
 * Стоит справа: вырез камеры у телефонов бывает по центру или слева, и
 * только правый край свободен почти у всех.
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

/** Нужна ли строка: только когда системную спрятал полный экран. */
const needed = () => fullscreen.active || fullscreen.byManifest;

function paint() {
    if (!node) return;

    const on = needed();
    document.documentElement.classList.toggle('fs-line', on);
    node.hidden = !on;

    if (on) node.textContent = lineText(new Date(), battery);
}

export const statusline = {

    init() {
        if (node || typeof document === 'undefined') return;

        node = document.createElement('div');
        node.className = 'statusline';
        node.setAttribute('aria-hidden', 'true');
        node.hidden = true;
        document.body.append(node);

        // Заряд умеет не каждый браузер: без него остаются одни часы
        navigator.getBattery?.().then((b) => {
            battery = b;
            b.addEventListener('levelchange', paint);
            b.addEventListener('chargingchange', paint);
            paint();
        }).catch(() => { /* нет доступа к заряду — не беда */ });

        document.addEventListener('fullscreenchange', paint);
        document.addEventListener('visibilitychange', paint);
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
        document.documentElement.classList.remove('fs-line');
    }
};
