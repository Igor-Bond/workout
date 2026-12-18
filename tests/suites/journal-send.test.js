/**
 * Журнал ошибок: как его вынести из приложения (§54 ТЗ, Р-274).
 *
 * Отправка «разработчику» писала в ящик поле `at` числом, а правила Firestore пускают
 * в него только строку: любая отправка журнала кончалась «нет прав», и до сих пор
 * этого никто не заметил, потому что у отправки не было ни одной проверки. Заодно
 * выяснилось, что ящик читает только владелец проекта через отдельную страницу, и
 * живой путь «приложение → человек, который чинит» у журнала был один — пересказать
 * словами. Здесь проверяется то, что можно сделать с журналом, не выходя из окна.
 */

import { describe, it, equal, assert } from '../runner.js';
import { journal } from '../../js/core/journal.js';
import { dialog } from '../../js/core/dialog.js';
import { feedback } from '../../js/services/feedback.js';
import { VERSION } from '../../js/version.js';
import '../../js/modules/profile.js';
import { press, seed, дождаться } from '../helpers/dom.js';
import { inLang, TARGETS } from '../helpers/lang.js';

/** Подмена свойства navigator на время одной проверки. */
async function сПодменой(имя, значение, дело) {
    Object.defineProperty(navigator, имя, { value: значение, configurable: true });

    try {
        return await дело();
    } finally {
        delete navigator[имя];
    }
}

/**
 * Прогнать окно журнала: что в нём предложено и что стало после выбора.
 * Возвращает то, что видел человек, и то, что ему сказали в ответ.
 */
async function окно(выбрать, { вход = () => {} } = {}) {
    const было = { choose: dialog.choose, alert: dialog.alert };
    const увидел = { варианты: [], текст: '', окна: [] };

    dialog.choose = async ({ text, options }) => {
        увидел.текст = text;
        увидел.варианты = options;

        return typeof выбрать === 'function' ? выбрать(options) : выбрать;
    };

    dialog.alert = async (параметры) => {
        увидел.окна.push(параметры);
    };

    try {
        await вход();
        await press('errors');
    } finally {
        dialog.choose = было.choose;
        dialog.alert = было.alert;
    }

    return увидел;
}

async function сЖурналом(дело) {
    await seed();
    journal.clear();
    journal.add(new Error('Не удалось собрать колонку'), 'Колонка');
    journal.add(new Error('Второй сбой для порядка'), '');

    try {
        return await дело();
    } finally {
        journal.clear();
    }
}

describe('Журнал ошибок: отправка в ящик', () => {

    it('в ящик уходит ровно то, что пускают правила: at — короткая строка, три поля', async () => {
        await сЖурналом(async () => {
            const было = feedback.send;
            let ушло = null;

            feedback.send = async (запись) => { ушло = запись; return 'тест'; };

            try {
                await окно('send');
            } finally {
                feedback.send = было;
            }

            assert(ушло, 'отправка не вызвана');
            equal(Object.keys(ушло).sort(), ['about', 'answers', 'at']);
            equal(typeof ушло.at, 'string', 'правило: request.resource.data.at is string — число отвергается');
            assert(ушло.at.length < 40, `at длиннее сорока знаков: ${ушло.at}`);
            assert(Object.keys(ушло.answers).length <= 40 && Object.keys(ушло.about).length <= 20, 'вне предела правил');
            assert(Object.values(ушло.answers).join('').includes('Не удалось собрать колонку'), 'журнал ушёл пустым');
        });
    });

    it('не вышло отправить — сказано, что делать дальше, а не только «нет прав»', async () => {
        await сЖурналом(async () => {
            const было = feedback.send;
            feedback.send = async () => { throw new Error('Missing or insufficient permissions.'); };

            let увидел;

            try {
                увидел = await окно('send');
            } finally {
                feedback.send = было;
            }

            const ответ = увидел.окна.at(-1);

            assert(ответ.text.includes('Missing or insufficient permissions.'), 'причина потеряна');
            assert(ответ.text.includes('Скопировать'), `нет дороги дальше: ${ответ.text}`);
        });
    });
});

describe('Журнал ошибок: скопировать и поделиться', () => {

    it('предложено скопировать, отправить и очистить, и скопировать стоит первым', async () => {
        await сЖурналом(async () => {
            const увидел = await окно('');

            equal(увидел.варианты.map((о) => о.value).filter((v) => v !== 'share'), ['copy', 'send', 'clear']);
        });
    });

    it('скопированное — то, что человек видел в окне, плюс сведения об устройстве', async () => {
        await сЖурналом(async () => {
            let скопировано = '';

            const увидел = await сПодменой('clipboard', { writeText: async (т) => { скопировано = т; } }, () => окно('copy'));

            assert(скопировано.includes(увидел.текст), 'в буфер ушло не то, что было в окне');
            assert(скопировано.includes('Версия приложения') && скопировано.includes(VERSION), `нет сведений об устройстве: ${скопировано.slice(0, 200)}`);
            assert(скопировано.includes('Второй сбой для порядка'), 'нет самой ошибки');
            equal(увидел.окна.at(-1).title, 'Скопировано');
        });
    });

    it('буфер не даётся — текст показан в окне целиком, чтобы скопировать рукой', async () => {
        await сЖурналом(async () => {
            const увидел = await сПодменой('clipboard', { writeText: async () => { throw new Error('нет доступа'); } }, () => окно('copy'));
            const ответ = увидел.окна.at(-1);

            equal(ответ.title, 'Не вышло скопировать');
            assert(ответ.text.includes('Второй сбой для порядка'), `сказать «не вышло» и не показать текст — оставить человека ни с чем: ${ответ.text}`);
        });
    });

    it('«поделиться» есть только там, где браузер это умеет', async () => {
        await сЖурналом(async () => {
            const без = await сПодменой('share', undefined, () => окно(''));
            const с = await сПодменой('share', async () => {}, () => окно(''));

            assert(!без.варианты.some((о) => о.value === 'share'), 'кнопка, которая не сработает');
            assert(с.варианты.some((о) => о.value === 'share'), 'умеет — а не предложено');
        });
    });

    it('поделиться отдаёт тот же текст со сведениями об устройстве', async () => {
        await сЖурналом(async () => {
            let отдано = null;

            await сПодменой('share', async (данные) => { отдано = данные; }, () => окно('share'));

            assert(отдано, 'навигатор не вызван');
            assert(отдано.text.includes('Второй сбой для порядка') && отдано.text.includes('Версия приложения'), отдано.text.slice(0, 200));
        });
    });

    it('человек закрыл окно «поделиться» — это не ошибка, и жаловаться не на что', async () => {
        await сЖурналом(async () => {
            const отмена = Object.assign(new Error('Share canceled'), { name: 'AbortError' });

            const увидел = await сПодменой('share', async () => { throw отмена; }, () => окно('share'));

            equal(увидел.окна.length, 0, `после отмены показано окно: ${JSON.stringify(увидел.окна)}`);
        });
    });

    it('поделиться не вышло — запасной путь: скопировать', async () => {
        await сЖурналом(async () => {
            let скопировано = '';

            await сПодменой('clipboard', { writeText: async (т) => { скопировано = т; } }, () =>
                сПодменой('share', async () => { throw new Error('нет приложения'); }, () => окно('share')));

            assert(скопировано.includes('Второй сбой для порядка'), 'ни поделиться, ни скопировать');
        });
    });

    it('очистить журнал очищает', async () => {
        await сЖурналом(async () => {
            await окно('clear');

            equal(journal.count, 0);
        });
    });

    it('закрыл окно, ничего не выбрав — журнал на месте', async () => {
        await сЖурналом(async () => {
            await окно('');

            equal(journal.count, 2);
        });
    });
});

describe('Журнал ошибок: окно целиком на экране', () => {

    /**
     * Окно, как его рисует приложение, но в раме телефона с настоящими стилями.
     *
     * У страницы проверок стилей нет вовсе, поэтому окно открывается настоящее, а его
     * разметка переносится в раму — так проверка не расходится с кодом окна.
     */
    async function вРаме(разметка, высота = 760) {
        const css = await (await fetch(new URL('../css/style.css', location.href).href, { cache: 'no-store' })).text();
        const рама = document.createElement('iframe');

        рама.width = '375';
        рама.height = String(высота);
        рама.style.cssText = 'position:fixed;left:-9999px;top:0;border:0;';
        рама.srcdoc = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><style>${css}</style></head><body>${разметка}</body></html>`;

        await new Promise((resolve) => {
            рама.addEventListener('load', resolve, { once: true });
            document.body.appendChild(рама);
        });

        return рама;
    }

    it('длинный журнал не уводит «скопировать» и «отправить» под список: он прокручивается сам', async () => {
        await seed();
        journal.clear();

        // Десять разных ошибок: окно выше любого экрана, и варианты оказывались под списком
        for (let i = 0; i < 10; i++) {
            journal.add(new Error(`Сбой номер ${i}: ${'очень длинное описание причины '.repeat(5)}`), 'Колонка');
        }

        const кнопка = document.createElement('button');
        кнопка.dataset.action = 'errors';
        document.body.appendChild(кнопка);

        let разметка = '';

        try {
            кнопка.click();
            await дождаться(() => document.querySelector('.dialog-backdrop .dialog-option'));

            разметка = document.querySelector('.dialog-backdrop').outerHTML;
        } finally {
            document.querySelector('.dialog-backdrop [data-value=""]')?.click();
            await new Promise((r) => setTimeout(r, 30));
            кнопка.remove();
            journal.clear();
        }

        const рама = await вРаме(разметка);

        try {
            const док = рама.contentWindow.document;
            const низ = док.querySelector('.dialog').getBoundingClientRect().bottom;
            const нижний = (селектор) => док.querySelector(селектор)?.getBoundingClientRect().bottom ?? Infinity;
            const текст = док.querySelector('.dialog-text');

            assert(текст.scrollHeight > текст.clientHeight, 'список ошибок влез целиком, и проверка ничего не проверяет');
            assert(док.defaultView.getComputedStyle(текст).whiteSpace === 'pre-line',
                'переводы строк не сохраняются: записи журнала слипаются в один абзац');
            assert(нижний('.dialog-option:last-child') <= низ + 1,
                `последний вариант под списком, за краем окна: ${нижний('.dialog-option:last-child')} > ${низ}`);
            assert(нижний('.dialog-actions') <= низ + 1, 'кнопка «Отмена» за краем окна');
        } finally {
            рама.remove();
        }
    });
});

describe('Журнал ошибок: языки', () => {

    for (const lang of TARGETS) {
        it(`на языке ${lang} предложения окна переведены`, async () => {
            await сЖурналом(async () => {
                const увидел = await inLang(lang, () => сПодменой('share', async () => {}, () => окно('')));
                const слова = увидел.варианты.flatMap((о) => [о.label, о.hint || '']);

                equal(слова.filter((с) => /[А-Яа-яЁё]/.test(с)), [], 'не переведено');
                equal(увидел.варианты.length, 4, 'вариантов должно быть четыре');
            });
        });

        it(`на языке ${lang} ответы на «скопировать» переведены`, async () => {
            await сЖурналом(async () => {
                const увидел = await inLang(lang, () => сПодменой('clipboard', { writeText: async () => { throw new Error('x'); } }, () => окно('copy')));
                const ответ = увидел.окна.at(-1);
                const кириллица = (ответ.title + ' ' + ответ.text.split('\n')[0]).match(/[А-Яа-яЁё]+/g) || [];

                equal(кириллица, [], 'шапка ответа не переведена');
            });
        });
    }
});
