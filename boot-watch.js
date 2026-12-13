/*
 * Сторож запуска (§54, Р-95) и защита от чужой рамки (БЕЗ-03, Р-259).
 *
 * Обычный скрипт, а не модуль, и стоит он до модуля: если модуль не
 * загрузился или упал на первой строке, этот всё равно выполнится. Иначе
 * человек видит «Загрузка…» вечно, а мы не узнаём ничего — «не открывается
 * в браузере» это всё, что доходит до разработчика.
 *
 * Ничего не чинит: показывает, что случилось, и чем показать это тому, кто
 * сможет починить. Текст двуязычный — переводчик живёт в модулях, а их-то и
 * нет. Поэтому файл лежит в корне, а не в js/: проверка перевода читает
 * только js/, и русское здесь намеренное.
 *
 * Раньше жил в index.html строкой. Политика безопасности страницы (CSP) не
 * пускает встроенные скрипты, и этот пришлось вынести в файл.
 */
(function () {
    /*
     * Чужая рамка (БЕЗ-03). Страницу нельзя вставить в окно другого сайта:
     * поверх неё рисуют невидимую кнопку, и человек нажимает не то, что видит.
     * Заголовок frame-ancestors из meta невозможен, поэтому — проверкой.
     *
     * Свой источник рамке не помеха: к верхнему окну можно обратиться. Чужой
     * не даёт, и обращение бросает ошибку, — по ней и узнаём.
     */
    try {
        if (window.top !== window.self) void window.top.location.href;
    } catch (e) {
        document.documentElement.hidden = true;

        try { window.top.location = window.location.href; } catch (e2) { /* не даёт — остаётся скрытым */ }
        return;
    }

    var беда = null;

    window.addEventListener('error', function (e) {
        беда = беда || (e.message + (e.filename ? ' — ' + e.filename + ':' + e.lineno : ''));
    }, true);

    window.addEventListener('unhandledrejection', function (e) {
        беда = беда || ('' + ((e.reason && e.reason.message) || e.reason));
    });

    setTimeout(function () {
        var место = document.querySelector('#screen .loading');
        if (!место) return;

        место.className = 'boot-failed';
        место.textContent = '';

        var строка = function (текст, тихо) {
            var p = document.createElement('p');
            p.textContent = текст;
            if (тихо) p.className = 'boot-quiet';
            место.appendChild(p);
        };

        строка('Приложение не запустилось. Попробуйте обновить страницу.');
        строка('The app did not start. Try reloading the page.', true);

        if (беда) строка(беда, true);
        строка(navigator.userAgent, true);
    }, 8000);
})();
