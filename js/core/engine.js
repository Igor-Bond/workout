/**
 * Движок тренировки (§4, §11, §13, §14, §19 ТЗ).
 *
 * Здесь нет ни базы, ни разметки — только вычисления над двумя величинами:
 * планом (что собирались делать) и журналом подходов (что сделали). Из этого
 * разделения следует всё остальное: свободный порядок, прогресс, подсказка
 * следующего шага и итоги.
 *
 * Отсутствие зависимостей не ради красоты: движок — то место, где ошибка
 * стоит дороже всего, и его надо гонять тестами на выдуманных данных.
 */

/** Состояние упражнения в текущей тренировке. */
export const STATE = {
    PENDING: 'pending',   // ни одного подхода
    ACTIVE:  'active',    // начато, но план не выполнен
    DONE:    'done',      // подходов не меньше запланированного
    SKIPPED: 'skipped',   // помечено пропущенным
    EXTRA:   'extra'      // добавлено по ходу, плана не было
};

export const engine = {

    STATE,

    /** Подходы одного упражнения в порядке фактического выполнения. */
    setsOf(sets, exerciseId) {
        return sets
            .filter((s) => s.exerciseId === exerciseId)
            .sort((a, b) => a.order - b.order);
    },

    /**
     * Состав тренировки — какие упражнения в плане, без чисел и без порядка (Р-219).
     *
     * Ключом: «Бицепс + Пресс» в понедельник и «Бицепс + Пресс» в среду — один
     * и тот же день, как бы ни менялись подходы. Так приложение узнаёт день
     * плана, не зная ни плана, ни дня недели: тренировка начата из карточки,
     * из шаблона или руками — состав у неё один.
     */
    composition(plan = []) {
        return [...new Set((plan || []).map((p) => p?.exerciseId).filter(Boolean))].sort().join('|');
    },

    /**
     * Последняя завершённая тренировка с тем же составом (Р-219).
     *
     * «Прошлый раз» привязан к дню, а не к упражнению вообще: понедельничные
     * отжимания и субботние — разные работы, и сравнивать надо с тем же днём.
     * Фон (зарядка, §29.1) сравнивается с фоном, а рабочая — с рабочей: одно и то же
     * упражнение стоит и в утренней зарядке, и в дневной тренировке, состав у них
     * может совпасть, а работы это разные. Незавершённая и удалённая — не в счёт.
     */
    sameDay(workout, workouts = [], { background = () => false, shape = false } = {}) {
        return engine.sameDays(workout, workouts, { background, shape })[0] || null;
    },

    /**
     * Вид дня — как он записан в плане, без чисел (Р-275).
     *
     * Круговой день пишется с паузой в строке («Сгибание … (пауза 1 мин) +
     * Пресс …, пауза 10 мин»), день по очереди — без пауз в строках, с одной
     * паузой дня. Тяжёлый и лёгкий понедельник бывают из одних и тех же
     * упражнений, и отличает их только это: состав у них один (Р-219).
     *
     * Числа и слово «по одному» сюда не входят намеренно. Числа: поправить
     * десять минут на восемь не значит завести другой день. Слово: с него
     * день начинается, а сделанное в прошлый раз его перебивает (Р-221), и
     * для этого прошлый раз должен быть тем же днём, а не днём без слова.
     */
    shape(workout) {
        return (workout?.plan || []).some((p) => Number(p?.restSeconds) > 0) ? 'rows' : 'plain';
    },

    /**
     * Все завершённые тренировки с тем же составом, свежие первыми (Р-223).
     *
     * Нужны все, а не одна: тяжёлый и лёгкий дни бывают из одних упражнений, и
     * последняя с этим составом — соседний день другой схемы. Последнюю той же
     * схемы ищут среди этого списка.
     */
    sameDays(workout, workouts = [], { background = () => false, shape = false } = {}) {
        const состав = engine.composition(workout?.plan);
        if (!состав) return [];

        const фон = !!background(workout);
        const вид = shape ? engine.shape(workout) : null;

        return [...workouts]
            .filter((w) => w && w.id !== workout.id && w.status === 'done' && !w.deletedAt
                && !!background(w) === фон && engine.composition(w.plan) === состав
                && (!shape || engine.shape(w) === вид))
            .sort((a, b) => b.startedAt - a.startedAt);
    },

    /**
     * Каким порядком шла тренировка — по самим подходам (Р-219).
     *
     * 'linear' — упражнения закрывались одно за другим, 'circuit' — чередовались
     * по кругу. Выводится из записанного, а не хранится: порядок, которым человек
     * вёл тренировку, и есть ответ, какой ему удобнее, — и запоминать его
     * отдельно значило бы завести ещё одну настройку, которую никто не трогает.
     *
     * Круг узнаётся по возвратам: упражнение, которое оставили и к которому
     * вернулись. Без возвратов переходов ровно на один меньше, чем упражнений.
     *
     * null, когда выводить не из чего: упражнение одно, либо у какого-то из них
     * один подход — по такому ряду круг от «по одному» не отличить.
     */
    sequenceOf(sets = []) {
        const ряд = sets
            .filter((s) => s && !s.deletedAt)
            .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.performedAt || 0) - (b.performedAt || 0));

        const ids = [...new Set(ряд.map((s) => s.exerciseId))];

        if (ids.length < 2) return null;
        if (ids.some((id) => ряд.filter((s) => s.exerciseId === id).length < 2)) return null;

        const переходов = ряд.filter((s, i) => i > 0 && s.exerciseId !== ряд[i - 1].exerciseId).length;

        return переходов > ids.length - 1 ? 'circuit' : 'linear';
    },

    /**
     * Прогресс по каждому упражнению: «Бицепс 2/3».
     *
     * В список попадают и упражнения, которых в плане не было: §14 разрешает
     * добавить упражнение посреди тренировки, и оно обязано быть видно.
     */
    progress(plan = [], sets = []) {
        const done = new Map();
        for (const set of sets) {
            done.set(set.exerciseId, (done.get(set.exerciseId) || 0) + 1);
        }

        const rows = plan.map((item) => {
            const count = done.get(item.exerciseId) || 0;

            return {
                exerciseId: item.exerciseId,
                planned: item.plannedSets,
                done: count,
                targetReps: item.targetReps ?? null,
                weight: item.weight || 0,
                state: item.skipped ? STATE.SKIPPED
                    : count === 0 ? STATE.PENDING
                    : count < item.plannedSets ? STATE.ACTIVE
                    : STATE.DONE
            };
        });

        const planned = new Set(plan.map((p) => p.exerciseId));

        for (const [exerciseId, count] of done) {
            if (planned.has(exerciseId)) continue;

            rows.push({
                exerciseId,
                planned: 0,
                done: count,
                targetReps: null,
                weight: 0,
                state: STATE.EXTRA
            });
        }

        return rows;
    },

    /**
     * Прогресс всей тренировки в подходах.
     *
     * Знаменатель — не сумма плана, а сумма того, что ещё имеет смысл
     * сделать. Три случая, где простая сумма врёт:
     *
     *   - упражнение пропущено: оставшиеся подходы делать уже не будут, но
     *     сделанные до пропуска — были, и они в числителе;
     *   - упражнение добавлено по ходу: плана у него нет, а подходы есть;
     *   - подходов сделали больше плановых.
     *
     * Во всех трёх числитель без поправки обгонял бы знаменатель, и на экране
     * появлялось бы «10 из 9».
     */
    totals(plan = [], sets = []) {
        const rows = engine.progress(plan, sets);

        return {
            done: sets.length,
            planned: rows.reduce((sum, r) => sum + (
                r.state === STATE.SKIPPED ? r.done : Math.max(r.planned, r.done)
            ), 0)
        };
    },

    /**
     * Что делать дальше в режиме «по плану» (§11.1).
     *
     * Первое незавершённое и непропущенное упражнение по порядку плана.
     * null означает, что план выполнен и тренировку можно завершать.
     */
    nextStep(plan = [], sets = []) {
        const rows = engine.progress(plan, sets);

        for (let i = 0; i < plan.length; i++) {
            const row = rows[i];
            if (row.state === STATE.SKIPPED || row.state === STATE.DONE) continue;

            return {
                exerciseId: row.exerciseId,
                setNumber: row.done + 1,
                planIndex: i
            };
        }

        return null;
    },

    /**
     * Следующее упражнение по кругу (§11).
     *
     * Отличие от nextStep в одном: круг уходит с текущего упражнения, даже
     * если его план ещё не закрыт. Так и тренируются на самом деле — пока
     * отдыхает грудь, работает спина, — и отдых между подходами одного
     * упражнения набегает сам собой.
     *
     * Возвращается к текущему, когда открытых больше нет: круг из одного
     * упражнения — это оно само, а не пустота.
     */
    nextCircuit(plan = [], sets = [], currentId = null) {
        if (plan.length === 0) return null;

        const rows = engine.progress(plan, sets);
        const from = plan.findIndex((p) => p.exerciseId === currentId);

        // Упражнения может не быть в плане — его добавили по ходу. Тогда
        // круг начинается с начала плана
        for (let step = 1; step <= plan.length; step++) {
            const row = rows[(from + step + plan.length) % plan.length];
            if (row.state === STATE.SKIPPED || row.state === STATE.DONE) continue;

            return {
                exerciseId: row.exerciseId,
                setNumber: row.done + 1,
                planIndex: plan.findIndex((p) => p.exerciseId === row.exerciseId)
            };
        }

        return null;
    },

    /**
     * Закрылся ли круг этим подходом (§16.1, Р-170).
     *
     * Круг в обычной тренировке — это проход по всем упражнениям плана, и
     * кончается он там, где выбор возвращается назад по списку. По этому
     * возврату его и видно: следующим идёт упражнение, стоящее в плане выше
     * нынешнего, — значит список кончился и начался сначала.
     *
     * Строго выше, а не «не ниже». Когда незакрытым осталось одно
     * упражнение, выбор возвращается к нему же — и каждый подход считался бы
     * концом круга, хотя кругов там больше нет.
     *
     * Ничего не осталось — круга тоже нет: тренировка кончилась, и пауза
     * после неё никому не нужна.
     */
    closesRound(plan = [], sets = [], currentId = null) {
        const from = plan.findIndex((p) => p.exerciseId === currentId);
        if (from < 0) return false;

        const next = engine.nextCircuit(plan, sets, currentId);

        return !!next && next.planIndex < from;
    },

    /** Выполнен ли план целиком. */
    isComplete(plan = [], sets = []) {
        return engine.nextStep(plan, sets) === null;
    },

    /**
     * Сквозной номер следующего подхода. Именно он задаёт фактический
     * порядок выполнения, на котором держатся итоги и история (§4).
     */
    nextOrder(sets = []) {
        return sets.reduce((max, s) => Math.max(max, s.order || 0), 0) + 1;
    },

    /** Номер подхода внутри своего упражнения. */
    nextSetNumber(sets = [], exerciseId) {
        return engine.setsOf(sets, exerciseId).length + 1;
    },

    /**
     * Значения, которыми предзаполняются поля следующего подхода (§12).
     *
     * Берутся из последнего подхода этого упражнения в текущей тренировке,
     * а если его ещё не было — из плана. Повторять ввод одного и того же
     * веса на каждом подходе никто не должен.
     *
     * своё — то, что известно об упражнении помимо плана: постоянный довес
     * резинки (Р-86). Приносится готовым, потому что справочника движок не
     * знает. Первым подходом он и подставляется, дальше ведёт запись.
     */
    prefill(plan = [], sets = [], exerciseId, своё = {}) {
        const own = engine.setsOf(sets, exerciseId);
        const last = own[own.length - 1];

        if (last) {
            return {
                reps: last.reps ?? null,
                weight: last.weight ?? null,
                duration: last.duration ?? null,
                distance: last.distance ?? null
            };
        }

        const item = plan.find((p) => p.exerciseId === exerciseId);

        /*
         * Прошлый раз поднимает число, но не опускает (Р-220).
         *
         * Человек сделал в субботу больше плана — двадцать приседаний вместо
         * пятнадцати, планку дольше, — а в следующий раз поле снова просило
         * пятнадцать, и добавлять приходилось руками. Поэтому, если первый
         * подход той же тренировки прошлый раз оказался выше цели, в поле
         * встаёт он.
         *
         * Вниз не идём: меньше плана — это решение, а не память, и принимается
         * оно кнопкой «поправить план» (§63, Р-216). Молчаливо опускать число
         * значило бы уступать каждой усталой неделе. И вес не подставляется:
         * он ходит за самочувствием, а не по кругу (§10.2).
         *
         * И молчит, когда план с прошлого раза опустили (Р-224). Этап «прогрессия
         * сопротивлением» снижает повторения нарочно: резинка жёстче, а числа
         * вниз на пятую часть. Прошлые пятьдесят тогда выше нового плана в
         * тридцать пять, и память ставила в поле пятьдесят: число плана молча
         * проигрывало каждый раз, и этап не начинался. Память помнит
         * «сделал больше, чем просил план тогда», а не «было больше, чем
         * просит план сейчас»: сравнивать надо с тем, что план просил в
         * прошлый раз. Не знаем, что он просил, — не гадаем, решает план.
         *
         * И молчит, когда план с прошлого раза изменился в любую сторону
         * (Р-229). Сначала молчала только про «опустили», а поднятое число
         * перебивалось памятью: в плане новая ступень резинки и «Сгибание 6 × 40»
         * против прежних 28, а в прошлый раз по лёгкой резинке сделано пятьдесят —
         * пятьдесят и вставало в поле, хотя на новой резинке столько не сделать.
         * Число, которое автор плана сменил, он выбирал под новую нагрузку;
         * прошлые повторения сделаны под старую и о новой ничего не говорят.
         * Память остаётся там, где план стоит на месте: «просили пятнадцать,
         * сделал двадцать» — это про этого человека, а не про смену ступени.
         */
        const выше = (цель, было, цельТогда) => {
            const есть = Number.isFinite(было) && было > 0;

            if (!есть) return цель ?? null;

            // Цели нет совсем — ориентир сам прошлый раз
            if (цель === null || цель === undefined) return было;

            // План сменили в любую сторону (или прошлую цель не знаем) — число плана, а не память
            if (!(цельТогда > 0) || цельТогда !== цель) return цель;

            return было > цель ? было : цель;
        };

        return {
            reps: выше(item?.targetReps, своё?.прошлый?.reps, своё?.прошлаяЦель?.reps),
            weight: item?.weight || своё?.weight || null,

            // Цель по времени такая же часть задания, как повторения: план
            // говорит «Планка 2 × 45», и сорок пять секунд обязаны стоять в
            // поле, а не вспоминаться (§56)
            duration: выше(item?.targetDuration, своё?.прошлый?.duration, своё?.прошлаяЦель?.duration),
            distance: null
        };
    },

    /**
     * Итоги тренировки (§19).
     *
     * exercises — справочник вида { id: { name, kind } }: движок не ходит в
     * базу, названия ему приносят.
     */
    summarize({ plan = [], sets = [], exercises = {}, durationMs = 0 }) {
        const rows = engine.progress(plan, sets);

        const blocks = rows
            .map((row) => {
                const own = engine.setsOf(sets, row.exerciseId);
                if (own.length === 0) return null;

                const info = exercises[row.exerciseId] || {};

                const reps = own.reduce((sum, s) => sum + (s.reps || 0), 0);
                const volume = own.reduce(
                    (sum, s) => sum + (s.weight ? (s.reps || 0) * s.weight : 0), 0
                );
                const duration = own.reduce((sum, s) => sum + (s.duration || 0), 0);
                const distance = own.reduce((sum, s) => sum + (s.distance || 0), 0);

                return {
                    exerciseId: row.exerciseId,
                    name: info.name || 'Упражнение',
                    kind: info.kind || 'weight',
                    planned: row.planned,
                    sets: own,
                    reps, volume, duration, distance
                };
            })
            .filter(Boolean);

        const setsCount = sets.length;
        const reps = blocks.reduce((sum, b) => sum + b.reps, 0);
        const volume = blocks.reduce((sum, b) => sum + b.volume, 0);

        return {
            blocks,
            totals: {
                exercises: blocks.length,
                sets: setsCount,
                reps,
                volume,
                hasWeight: volume > 0,
                avgReps: setsCount > 0 ? reps / setsCount : 0,
                durationMs
            }
        };
    }
};
