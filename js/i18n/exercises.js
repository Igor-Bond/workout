/**
 * Базовый справочник на других языках (§5, §53).
 *
 * Названия упражнений — данные, а не интерфейс: на них ссылается история, их
 * правит и придумывает человек. Поэтому они не переводятся на лету, а
 * ставятся один раз, при первом запуске, на языке этого запуска. Тот, кто
 * завёл «Bench press», так его и видит; переименовать его задним числом
 * из-за смены языка приложение не вправе.
 *
 * Ключ здесь — русское название из базового списка. Оно же остаётся
 * каноническим именем упражнения внутри кода; наружу выходит перевод.
 *
 * Описания техники (§5.2) лежат рядом с названиями, а не отдельным файлом:
 * это свойство того же упражнения, и разъехавшись по файлам, они разъедутся
 * и по составу — одно добавят, другое забудут.
 */

import { migrations } from '../services/migrations.js';

const EN = {
    groups: {
        'Грудь': 'Chest',
        'Спина': 'Back',
        'Ноги': 'Legs',
        'Плечи': 'Shoulders',
        'Руки': 'Arms',
        'Пресс': 'Abs',
        'Кардио': 'Cardio',
        'Всё тело': 'Full body'
    },

    names: {
        'Жим лёжа': 'Bench press',
        'Жим гантелей лёжа': 'Dumbbell bench press',
        'Разведение гантелей': 'Dumbbell fly',
        'Отжимания': 'Push-ups',
        'Брусья': 'Dips',
        'Подтягивания': 'Pull-ups',
        'Тяга верхнего блока': 'Lat pulldown',
        'Тяга штанги в наклоне': 'Bent-over row',
        'Тяга горизонтального блока': 'Seated cable row',
        'Становая тяга': 'Deadlift',
        'Приседания со штангой': 'Barbell squat',
        'Приседания': 'Squats',
        'Жим ногами': 'Leg press',
        'Выпады': 'Lunges',
        'Разгибание ног': 'Leg extension',
        'Сгибание ног': 'Leg curl',
        'Подъём на носки': 'Calf raise',
        'Жим стоя': 'Overhead press',
        'Махи гантелями в стороны': 'Lateral raise',
        'Подъём штанги на бицепс': 'Barbell curl',
        'Подъём гантелей на бицепс': 'Dumbbell curl',
        'Французский жим': 'Skull crusher',
        'Пресс': 'Sit-ups',
        'Скручивания': 'Crunches',
        'Подъём ног в висе': 'Hanging leg raise',
        'Планка': 'Plank',
        'Бег': 'Running',
        'Ходьба': 'Walking',
        'Велотренажёр': 'Stationary bike',
        'Скакалка': 'Jump rope',
        'Берпи': 'Burpees',
        'Прыжки «звёздочка»': 'Jumping jacks',
        'Альпинист': 'Mountain climbers',
        'Бег на месте': 'Running in place',
        'Высокое поднимание колен': 'High knees',
        'Выпрыгивания из приседа': 'Squat jumps',
        'Прыжки в выпадах': 'Jumping lunges',
        'Ягодичный мостик': 'Glute bridge',
        'Планка с касанием плеч': 'Plank shoulder taps',
        'Боковая планка': 'Side plank',
        'Русский твист': 'Russian twist',
        'Велосипед': 'Bicycle crunches',
        'Складка': 'V-ups',
        'Медвежья походка': 'Bear crawl',
        'Приседания «сумо»': 'Sumo squats',

        // Домашний набор: резинка, турник, брусья
        'Тяга резинки к поясу': 'Band row',
        'Тяга резинки сверху': 'Band lat pulldown',
        'Разведение резинки': 'Band pull-apart',
        'Жим резинки от груди': 'Band chest press',
        'Сведение рук с резинкой': 'Band chest fly',
        'Жим резинки вверх': 'Band overhead press',
        'Махи с резинкой в стороны': 'Band lateral raise',
        'Подъём резинки перед собой': 'Band front raise',
        'Сгибание рук с резинкой': 'Band biceps curl',
        'Разгибание рук с резинкой': 'Band triceps extension',
        'Приседания с резинкой': 'Band squats',
        'Отведение ноги с резинкой': 'Band leg abduction',
        'Австралийские подтягивания': 'Inverted rows',
        'Подтягивания обратным хватом': 'Chin-ups',
        'Отжимания узким хватом': 'Diamond push-ups',
        'Обратные отжимания': 'Bench dips',
        'Отжимания в наклоне': 'Pike push-ups',
        'Вис на турнике': 'Dead hang',

        'Махи гирей': 'Kettlebell swing',
        'Гоблет-приседания': 'Goblet squat',
        'Становая тяга с гирей': 'Kettlebell deadlift',
        'Тяга гири в наклоне': 'Kettlebell bent-over row',
        'Жим гири стоя': 'Kettlebell overhead press',
        'Турецкий подъём': 'Turkish get-up',
        'Отжимания Тайсона': 'Tyson push-ups',
        'Баскетбол': 'Basketball',
        'Сгибание рук с гирей': 'Kettlebell curl',
        'Французский жим с гирей': 'Kettlebell overhead triceps extension',
        'Жим гири лёжа': 'Kettlebell floor press',
        'Румынская тяга с гирей': 'Kettlebell Romanian deadlift',
        'Ягодичный мостик с гирей': 'Kettlebell glute bridge',
        'Русский твист с гирей': 'Kettlebell Russian twist',
        'Пуловер с гирей стоя': 'Standing kettlebell pullover',
        'Орбита с гирей': 'Kettlebell orbit',
        'Гало с гирей': 'Kettlebell halo',
        'Восьмёрка с гирей': 'Kettlebell figure eight',
        'Выпады вперёд с гирей': 'Kettlebell forward lunge',
        'Обратные выпады с гирей': 'Kettlebell reverse lunge',
        'Приседания «сумо» с гирей': 'Kettlebell sumo squat',
        'Подъём коленей с гирей': 'Kettlebell knee raise',
        'Чемодан с гирей': 'Suitcase hold with a kettlebell',
        'Прогулка фермера с гирей': 'Kettlebell farmer carry',
        'Подъём на носки с гирей': 'Kettlebell calf raise',
        'Приседания с гирей к стулу': 'Kettlebell box squat'
    },

    howTo: {
        'Жим лёжа': 'Shoulder blades pulled together, feet flat on the floor. Lower the bar to the base of the chest, elbows angled to the body rather than flared out.',
        'Жим гантелей лёжа': 'Lower the dumbbells to chest level without clashing them at the top. Keep a slight bend in the elbows at the top.',
        'Разведение гантелей': 'Elbows slightly bent and holding that angle. Only the shoulder joint works, so the weight stays light.',
        'Отжимания': 'Body straight from heels to head, elbows close to the body. Chest almost touches the floor, hips do not sag.',
        'Брусья': 'Lower until the elbow is about 90°. Leaning forward works the chest, staying upright works the triceps.',
        'Подтягивания': 'Grip slightly wider than the shoulders, pull until the chin clears the bar. No swinging, and lower under control.',
        'Тяга верхнего блока': 'Pull to the upper chest, elbows down. Torso nearly vertical — no need to lean back.',
        'Тяга штанги в наклоне': 'Back straight, torso at about 45°. Pull to the stomach with the elbows along the body.',
        'Тяга горизонтального блока': 'Back straight, pull to the stomach. Squeeze the shoulder blades at the end, do not help with the torso.',
        'Становая тяга': 'Back straight, the bar travels right against the legs. The lift comes from pushing with the legs, not from yanking with the back.',
        'Приседания со штангой': 'Feet shoulder-width, knees tracking the toes. Go down to thighs parallel with the floor, back straight.',
        'Приседания': 'Feet shoulder-width, weight on the heels, knees do not cave in. Go down to thighs parallel with the floor.',
        'Жим ногами': 'Feet shoulder-width. Do not lock the knees out and do not let the hips leave the backrest.',
        'Выпады': 'Step forward, both knees at right angles. The front knee stays behind the toes.',
        'Разгибание ног': 'Extend smoothly and hold at the top. Do not drop the weight back.',
        'Сгибание ног': 'Hips pressed down, movement only at the knee. Lower under control.',
        'Подъём на носки': 'Full range: stretch at the bottom, all the way up at the top. No bouncing.',
        'Жим стоя': 'Press overhead without leaning back. The core is tight, the ribs stay down.',
        'Махи гантелями в стороны': 'Raise to shoulder height, elbows slightly bent. Light weight — swinging turns it into something else.',
        'Подъём штанги на бицепс': 'Elbows stay at the body and do not travel forward. Lower slowly rather than dropping.',
        'Подъём гантелей на бицепс': 'Elbows at the body, turn the palm up at the top. Lower under control.',
        'Французский жим': 'Only the forearm moves; the elbows stay in place and point up. Lower to the forehead, not to the nose.',
        'Пресс': 'Lower back stays on the floor, hands do not pull the head. Lift with the abs, not with the neck.',
        'Скручивания': 'Lift the shoulder blades off the floor, the lower back stays down. Short range, no jerking.',
        'Подъём ног в висе': 'Raise the legs without swinging. Even to a right angle is enough if the body stays still.',
        'Планка': 'A straight line from heels to head. Hips neither sag nor stick up, the abs are tight.',
        'Бег': 'Land under the body, not out in front. Cadence matters more than stride length.',
        'Ходьба': 'A brisk pace you can hold. Posture upright, arms working freely.',
        'Велотренажёр': 'The knee stays slightly bent at the bottom. Set the saddle so the hips do not rock.',
        'Скакалка': 'Small jumps on the balls of the feet, the rope is turned by the wrists. Elbows stay at the body.',
        'Берпи': 'Squat, plank, push-up, jump. Under fatigue watch the back in the plank — that is where it sags.',
        'Прыжки «звёздочка»': 'Jump the legs apart with the arms overhead, then back. Land softly on bent knees.',
        'Альпинист': 'Plank position, knees driving to the chest in turn. The hips stay level and do not bounce up.',
        'Бег на месте': 'Knees to hip height, land on the balls of the feet. Body upright.',
        'Высокое поднимание колен': 'Knees above the hips, arms working. The pace is high, the body does not lean back.',
        'Выпрыгивания из приседа': 'Squat down, jump up, land back into the squat. Land softly, absorbing with the legs.',
        'Прыжки в выпадах': 'From a lunge jump up and swap legs in the air. The front knee stays behind the toes.',
        'Ягодичный мостик': 'Push the hips up until the body is a straight line from knees to shoulders. Squeeze the glutes at the top.',
        'Планка с касанием плеч': 'From a plank touch the opposite shoulder in turn. Hips do not rotate — that is the whole point.',
        'Боковая планка': 'Body in one line, hips lifted. Elbow under the shoulder, hips do not drop.',
        'Русский твист': 'Sit leaning back, rotate the torso side to side. Turn from the ribs, not from the arms.',
        'Велосипед': 'Elbow to the opposite knee, the other leg extended. Slowly — speed here replaces the abs with momentum.',
        'Складка': 'Lift the arms and legs at the same time, meeting above the stomach. Lower without touching the floor.',
        'Медвежья походка': 'On hands and toes, knees just off the floor. Move opposite hand and foot together.',
        'Приседания «сумо»': 'Feet wider than the shoulders, toes turned out. Knees track the toes, back straight.',

        'Тяга резинки к поясу': 'Band anchored in front at waist height. Pull with the elbows back, squeeze the shoulder blades, keep the torso still.',
        'Тяга резинки сверху': 'Band anchored overhead. Pull down to the hips with straight arms, shoulder blades going down and in.',
        'Разведение резинки': 'Band held in front on straight arms. Open the arms out to shoulder line, squeezing the shoulder blades.',
        'Жим резинки от груди': 'Band behind the back, hands at the chest. Press forward to straight arms, keep the elbows in.',
        'Сведение рук с резинкой': 'Band behind the back, arms out to the sides. Bring straight arms together in front of the chest without shrugging.',
        'Жим резинки вверх': 'Stand on the band, hands at the shoulders. Press overhead to straight arms without arching the lower back.',
        'Махи с резинкой в стороны': 'Stand on the band, arms by the sides. Raise the arms to shoulder line without shrugging. Bending the elbows shortens the lever and buys more reps.',
        'Подъём резинки перед собой': 'Stand on the band, arms in front of the hips. Raise straight arms to shoulder line, torso still.',
        'Сгибание рук с резинкой': 'Stand on the band, elbows pinned to the sides. Curl up to the shoulders without letting the elbows drift forward.',
        'Разгибание рук с резинкой': 'Band anchored overhead, elbows pinned to the sides. Extend all the way down, upper arm stays put.',
        'Приседания с резинкой': 'Band above the knees or under the feet. Drive the knees out, never letting them collapse inward.',
        'Отведение ноги с резинкой': 'Band around the ankles. Take a straight leg out to the side or back without leaning the torso.',
        'Австралийские подтягивания': 'Body straight, heels on the floor, bar at waist height. Pull the chest to the bar, squeezing the shoulder blades.',
        'Подтягивания обратным хватом': 'Palms facing you, grip narrower than the shoulders. Chin above the bar, lower under control.',
        'Отжимания узким хватом': 'Hands under the chest, thumbs and index fingers forming a triangle. Elbows stay close to the body.',
        'Обратные отжимания': 'Hands on a bench behind you, feet in front. Lower to a right angle at the elbow, keep the shoulders down.',
        'Отжимания в наклоне': 'Hips high, body in an inverted V. Lower the crown of the head between the hands, elbows along the body.',
        'Вис на турнике': 'Grip at shoulder width, body relaxed. Do not let the shoulders sag — keep the blades slightly drawn together.',

        'Махи гирей': 'The hips do the work, not the arms: hips back, then snap forward. The bell floats up on its own, back stays flat, no higher than the chest.',
        'Гоблет-приседания': 'Bell at the chest, elbows in. Sink between the knees, back straight, heels down.',
        'Становая тяга с гирей': 'Bell between the feet, hips back, back flat. Drive with the legs, the bell travels close to the body.',
        'Тяга гири в наклоне': 'Torso hinged forward, back flat, free hand supported. Pull with the elbow back and squeeze the shoulder blade.',
        'Жим гири стоя': 'Bell racked at the shoulder, elbow tucked. Press to a straight arm without arching the lower back.',
        'Отжимания Тайсона': 'From a pike position dive forward and down, chest almost brushing the floor, then push up into an arch on straight arms. Come back the same way, no jerking; do not let the lower back sag.',
        'Баскетбол': 'A game, not a set: it is logged as time on court. A warm-up and ankle mobility before playing cost less than the week off that follows skipping them.',
        'Турецкий подъём': 'Slow and step by step: roll to the elbow, to the hand, bridge, sweep the knee under, stand. Eyes on the bell the whole time.',
        'Сгибание рук с гирей': 'Hold the bell by the horns with both hands, elbows pinned to the sides. Curl to the chest and lower slowly, no swinging with the torso.',
        'Французский жим с гирей': 'Hold the bell by the horns with both hands behind the head, elbows pointing up and not flaring. Extend overhead and lower under control, ribs down.',
        'Жим гири лёжа': 'Lie on the floor, knees bent. Bell at the shoulder, elbow angled to the body. Press to a straight arm and lower until the elbow touches the floor.',
        'Румынская тяга с гирей': 'Knees slightly bent and staying put, hips drive back, back flat. The bell slides along the legs to mid-shin; stand up by driving the hips forward, not by pulling with the back.',
        'Ягодичный мостик с гирей': 'On your back, feet near the hips, bell resting on the hips and held with both hands. Lift to a straight line from shoulders to knees, squeeze the glutes at the top, keep the lower back from arching.',
        'Русский твист с гирей': 'Seated, torso leaned back, spine long, feet on the floor, which is kinder to the knees and lower back. Carry the bell from side to side by rotating the torso, not just the arms.',
        'Пуловер с гирей стоя': 'Caution: elbow and lower back. Stand with feet shoulder-width apart, the bell held by the handle in both hands at the chest, elbows forward and close together. Slowly, without a jerk or a throw, take the bell behind the head to ear level and bring it back; 6–8 reps, leave at least 3 in reserve. Ribs down, do not arch the lower back, keep the neck neutral. If the bell drifts sideways or touches your head, or the pain inside the elbow rises above 2, end the set.',
        'Орбита с гирей': 'Stand with feet slightly wider than the shoulders, knees soft, abs braced. Pass the bell by the handle around the waist from hand to hand, close to the body, without swaying the torso. If it slips, let go and step back. Half the set in one direction, half in the other.',
        'Гало с гирей': 'Caution: elbow. Hold the bell upside down (the ball above the hands), the handle in the palms at the chest. Slowly circle it around the head without touching it; elbows close, ribs down, torso still. Start with 3–5 circles in each direction; pain in the elbow or shoulder — stop.',
        'Восьмёрка с гирей': 'Caution: lower back. Feet wider than the shoulders, knees soft, hinge from the hips, back straight, eyes ahead. Pass the bell in a figure eight between the legs and around each leg, switching hands; if the back rounds or the grip weakens, stand up and stop. Start with 3–4 passes.',
        'Выпады вперёд с гирей': 'Caution: knee. Hold the bell at the chest with both hands. Step forward and lower until both knees are at right angles; the front knee tracks over the toes and does not cave in, torso upright, push up from the heel. Pain in the knee — stop; after recent pain start with reverse lunges.',
        'Обратные выпады с гирей': 'Caution: knee. Hold the bell at the chest with both hands. Step back so that the shin of the front leg is almost vertical; both knees to right angles, weight on the front heel, torso upright. Gentler on the knee than forward lunges, but pain is a reason to stop.',
        'Приседания «сумо» с гирей': 'Caution: knee. Feet wider than the shoulders, toes turned out, the bell held by the handle in both hands between the legs. Lower down, knees track over the toes, back straight, bell close to the body.',
        'Подъём коленей с гирей': 'Kettlebell in both hands at the chest. Raise the knee slowly on the exhale, hold 1 second at the top, ribs down, do not lean back. The reps count for each leg, legs in turn.',
        'Чемодан с гирей': 'Caution: elbow. Bell in one hand at your side, shoulders level, do not lean toward the bell, ribs down. One set is one arm; pain or a pull at the elbow — put the bell down.',
        'Прогулка фермера с гирей': 'Caution: elbow. Bell in one hand at your side, walk with short even steps in a clear space, shoulders level, torso upright, eyes ahead. The set is logged as time; switch hands every other set.',
        'Подъём на носки с гирей': 'Bell in one hand at your side, the other hand holding a support. Slowly rise onto the toes, pause for a second, lower smoothly; do not let the knees cave in, do not arch the lower back.',
        'Приседания с гирей к стулу': 'Bell at the chest, a chair behind you. Sit back and down until you lightly touch the seat, do not drop onto it; stand up without swinging, knees over the toes.'
    }
};

const DE = {
    groups: {
        'Грудь': 'Brust',
        'Спина': 'Rücken',
        'Ноги': 'Beine',
        'Плечи': 'Schultern',
        'Руки': 'Arme',
        'Пресс': 'Bauch',
        'Кардио': 'Cardio',
        'Всё тело': 'Ganzkörper'
    },

    names: {
        'Жим лёжа': 'Bankdrücken',
        'Жим гантелей лёжа': 'Kurzhantel-Bankdrücken',
        'Разведение гантелей': 'Fliegende',
        'Отжимания': 'Liegestütze',
        'Брусья': 'Dips',
        'Подтягивания': 'Klimmzüge',
        'Тяга верхнего блока': 'Latzug',
        'Тяга штанги в наклоне': 'Vorgebeugtes Rudern',
        'Тяга горизонтального блока': 'Rudern am Kabelzug',
        'Становая тяга': 'Kreuzheben',
        'Приседания со штангой': 'Kniebeugen mit Langhantel',
        'Приседания': 'Kniebeugen',
        'Жим ногами': 'Beinpresse',
        'Выпады': 'Ausfallschritte',
        'Разгибание ног': 'Beinstrecker',
        'Сгибание ног': 'Beinbeuger',
        'Подъём на носки': 'Wadenheben',
        'Жим стоя': 'Schulterdrücken',
        'Махи гантелями в стороны': 'Seitheben',
        'Подъём штанги на бицепс': 'Langhantel-Curls',
        'Подъём гантелей на бицепс': 'Kurzhantel-Curls',
        'Французский жим': 'Stirndrücken',
        'Пресс': 'Sit-ups',
        'Скручивания': 'Crunches',
        'Подъём ног в висе': 'Hängendes Beinheben',
        'Планка': 'Planke',
        'Бег': 'Laufen',
        'Ходьба': 'Gehen',
        'Велотренажёр': 'Heimtrainer',
        'Скакалка': 'Seilspringen',
        'Берпи': 'Burpees',
        'Прыжки «звёздочка»': 'Hampelmänner',
        'Альпинист': 'Bergsteiger',
        'Бег на месте': 'Laufen auf der Stelle',
        'Высокое поднимание колен': 'Kniehebelauf',
        'Выпрыгивания из приседа': 'Strecksprünge',
        'Прыжки в выпадах': 'Sprung-Ausfallschritte',
        'Ягодичный мостик': 'Beckenheben',
        'Планка с касанием плеч': 'Planke mit Schultertippen',
        'Боковая планка': 'Seitliche Planke',
        'Русский твист': 'Russian Twist',
        'Велосипед': 'Fahrrad-Crunches',
        'Складка': 'Klappmesser',
        'Медвежья походка': 'Bärengang',
        'Приседания «сумо»': 'Sumo-Kniebeugen',

        // Heimtraining: Band, Klimmzugstange, Barren
        'Тяга резинки к поясу': 'Rudern mit Band',
        'Тяга резинки сверху': 'Latzug mit Band',
        'Разведение резинки': 'Band auseinanderziehen',
        'Жим резинки от груди': 'Brustdrücken mit Band',
        'Сведение рук с резинкой': 'Butterfly mit Band',
        'Жим резинки вверх': 'Schulterdrücken mit Band',
        'Махи с резинкой в стороны': 'Seitheben mit Band',
        'Подъём резинки перед собой': 'Frontheben mit Band',
        'Сгибание рук с резинкой': 'Bizepscurls mit Band',
        'Разгибание рук с резинкой': 'Trizepsdrücken mit Band',
        'Приседания с резинкой': 'Kniebeugen mit Band',
        'Отведение ноги с резинкой': 'Beinabduktion mit Band',
        'Австралийские подтягивания': 'Australische Klimmzüge',
        'Подтягивания обратным хватом': 'Klimmzüge im Untergriff',
        'Отжимания узким хватом': 'Diamant-Liegestütze',
        'Обратные отжимания': 'Trizepsdips an der Bank',
        'Отжимания в наклоне': 'Pike-Liegestütze',
        'Вис на турнике': 'Hängen an der Stange',

        'Махи гирей': 'Kettlebell-Swing',
        'Гоблет-приседания': 'Goblet-Squat',
        'Становая тяга с гирей': 'Kreuzheben mit Kettlebell',
        'Тяга гири в наклоне': 'Rudern mit Kettlebell',
        'Жим гири стоя': 'Schulterdrücken mit Kettlebell',
        'Турецкий подъём': 'Türkisch Aufstehen',
        'Отжимания Тайсона': 'Tyson-Liegestütze',
        'Баскетбол': 'Basketball',
        'Сгибание рук с гирей': 'Kettlebell-Curl',
        'Французский жим с гирей': 'Trizepsdrücken über Kopf mit Kettlebell',
        'Жим гири лёжа': 'Bodenpressen mit Kettlebell',
        'Румынская тяга с гирей': 'Rumänisches Kreuzheben mit Kettlebell',
        'Ягодичный мостик с гирей': 'Hüftheben mit Kettlebell',
        'Русский твист с гирей': 'Russian Twist mit Kettlebell',
        'Пуловер с гирей стоя': 'Pullover mit Kettlebell im Stand',
        'Орбита с гирей': 'Kettlebell-Orbit',
        'Гало с гирей': 'Kettlebell-Halo',
        'Восьмёрка с гирей': 'Kettlebell-Achter',
        'Выпады вперёд с гирей': 'Ausfallschritte vorwärts mit Kettlebell',
        'Обратные выпады с гирей': 'Rückwärts-Ausfallschritte mit Kettlebell',
        'Приседания «сумо» с гирей': 'Sumo-Kniebeugen mit Kettlebell',
        'Подъём коленей с гирей': 'Knieheben mit Kettlebell',
        'Чемодан с гирей': 'Koffertragen mit Kettlebell',
        'Прогулка фермера с гирей': 'Farmerwalk mit Kettlebell',
        'Подъём на носки с гирей': 'Wadenheben mit Kettlebell',
        'Приседания с гирей к стулу': 'Kniebeugen mit Kettlebell zum Stuhl'
    },

    howTo: {
        'Жим лёжа': 'Schulterblätter zusammen, Füße fest am Boden. Die Stange zum unteren Brustbereich senken, Ellbogen schräg am Körper statt weit abgespreizt.',
        'Жим гантелей лёжа': 'Die Hanteln bis auf Brusthöhe senken, oben nicht zusammenschlagen. Ellbogen oben leicht gebeugt lassen.',
        'Разведение гантелей': 'Ellbogen leicht gebeugt und im gleichen Winkel halten. Nur das Schultergelenk arbeitet, das Gewicht bleibt klein.',
        'Отжимания': 'Körper gerade von den Fersen bis zum Kopf, Ellbogen am Körper. Brust fast bis zum Boden, das Becken hängt nicht durch.',
        'Брусья': 'Bis etwa 90° im Ellbogen absenken. Vorlehnen belastet die Brust, aufrecht bleiben den Trizeps.',
        'Подтягивания': 'Griff etwas breiter als die Schultern, hoch bis das Kinn über der Stange ist. Nicht schwingen und kontrolliert ablassen.',
        'Тяга верхнего блока': 'Zur oberen Brust ziehen, Ellbogen nach unten. Oberkörper fast senkrecht — Zurücklehnen ist nicht nötig.',
        'Тяга штанги в наклоне': 'Rücken gerade, Oberkörper etwa 45°. Zum Bauch ziehen, Ellbogen am Körper entlang.',
        'Тяга горизонтального блока': 'Rücken gerade, zum Bauch ziehen. Am Ende die Schulterblätter zusammenziehen, nicht mit dem Oberkörper nachhelfen.',
        'Становая тяга': 'Rücken gerade, die Stange läuft dicht an den Beinen. Der Zug kommt aus den Beinen, nicht aus einem Ruck im Rücken.',
        'Приседания со штангой': 'Füße schulterbreit, Knie in Richtung der Zehen. Bis die Oberschenkel parallel zum Boden sind, Rücken gerade.',
        'Приседания': 'Füße schulterbreit, Gewicht auf den Fersen, Knie fallen nicht nach innen. Bis die Oberschenkel parallel sind.',
        'Жим ногами': 'Füße schulterbreit. Knie nicht durchstrecken und das Becken nicht von der Lehne lösen.',
        'Выпады': 'Schritt nach vorn, beide Knie im rechten Winkel. Das vordere Knie bleibt hinter den Zehen.',
        'Разгибание ног': 'Gleichmäßig strecken, oben kurz halten. Das Gewicht nicht zurückfallen lassen.',
        'Сгибание ног': 'Becken bleibt aufgelegt, Bewegung nur im Knie. Kontrolliert ablassen.',
        'Подъём на носки': 'Volle Bewegung: unten dehnen, oben ganz durchdrücken. Ohne Schwung.',
        'Жим стоя': 'Über den Kopf drücken, ohne sich zurückzulehnen. Rumpf fest, Rippen bleiben unten.',
        'Махи гантелями в стороны': 'Bis auf Schulterhöhe heben, Ellbogen leicht gebeugt. Leichtes Gewicht — mit Schwung wird es eine andere Übung.',
        'Подъём штанги на бицепс': 'Ellbogen bleiben am Körper und wandern nicht nach vorn. Langsam ablassen statt fallen lassen.',
        'Подъём гантелей на бицепс': 'Ellbogen am Körper, oben die Handfläche nach oben drehen. Kontrolliert ablassen.',
        'Французский жим': 'Nur der Unterarm bewegt sich, die Ellbogen bleiben an ihrem Platz und zeigen nach oben. Zur Stirn senken, nicht zur Nase.',
        'Пресс': 'Der untere Rücken bleibt am Boden, die Hände ziehen nicht am Kopf. Aus dem Bauch heben, nicht aus dem Nacken.',
        'Скручивания': 'Schulterblätter vom Boden lösen, der untere Rücken bleibt liegen. Kurze Bewegung, kein Reißen.',
        'Подъём ног в висе': 'Die Beine ohne Schwung heben. Auch bis zum rechten Winkel reicht, solange der Körper ruhig bleibt.',
        'Планка': 'Eine gerade Linie von den Fersen bis zum Kopf. Das Becken hängt weder durch noch steht es hoch, der Bauch ist fest.',
        'Бег': 'Unter dem Körper aufsetzen, nicht davor. Die Schrittfrequenz zählt mehr als die Schrittlänge.',
        'Ходьба': 'Ein zügiges Tempo, das du halten kannst. Aufrechte Haltung, die Arme schwingen frei.',
        'Велотренажёр': 'Das Knie bleibt unten leicht gebeugt. Den Sattel so einstellen, dass das Becken nicht wackelt.',
        'Скакалка': 'Kleine Sprünge auf den Fußballen, das Seil kommt aus den Handgelenken. Ellbogen bleiben am Körper.',
        'Берпи': 'Hocke, Planke, Liegestütz, Sprung. Bei Ermüdung auf den Rücken in der Planke achten — dort hängt er durch.',
        'Прыжки «звёздочка»': 'Die Beine auseinanderspringen, die Arme über den Kopf, und zurück. Weich auf gebeugten Knien landen.',
        'Альпинист': 'Position der Planke, die Knie abwechselnd zur Brust ziehen. Das Becken bleibt ruhig und federt nicht hoch.',
        'Бег на месте': 'Knie auf Hüfthöhe, auf den Fußballen landen. Der Körper bleibt aufrecht.',
        'Высокое поднимание колен': 'Knie über die Hüfte, die Arme arbeiten mit. Hohes Tempo, der Körper lehnt sich nicht zurück.',
        'Выпрыгивания из приседа': 'In die Hocke, hochspringen, zurück in die Hocke landen. Weich landen und mit den Beinen abfedern.',
        'Прыжки в выпадах': 'Aus dem Ausfallschritt hochspringen und in der Luft die Beine wechseln. Das vordere Knie bleibt hinter den Zehen.',
        'Ягодичный мостик': 'Das Becken hochdrücken, bis der Körper von den Knien bis zu den Schultern eine Linie bildet. Oben das Gesäß anspannen.',
        'Планка с касанием плеч': 'Aus der Planke abwechselnd die gegenüberliegende Schulter antippen. Das Becken dreht sich nicht — genau darum geht es.',
        'Боковая планка': 'Körper in einer Linie, Becken angehoben. Ellbogen unter der Schulter, das Becken sinkt nicht ab.',
        'Русский твист': 'Sitzend zurücklehnen und den Oberkörper hin und her drehen. Aus den Rippen drehen, nicht aus den Armen.',
        'Велосипед': 'Ellbogen zum gegenüberliegenden Knie, das andere Bein gestreckt. Langsam — Tempo ersetzt hier den Bauch durch Schwung.',
        'Складка': 'Arme und Beine gleichzeitig heben und über dem Bauch treffen lassen. Ablassen, ohne den Boden zu berühren.',
        'Медвежья походка': 'Auf Händen und Zehen, die Knie knapp über dem Boden. Gegenüberliegende Hand und Fuß bewegen sich zusammen.',
        'Приседания «сумо»': 'Füße breiter als die Schultern, Zehen nach außen. Die Knie folgen den Zehen, der Rücken bleibt gerade.',

        'Тяга резинки к поясу': 'Band vor dir auf Hüfthöhe befestigt. Mit den Ellbogen nach hinten ziehen, Schulterblätter zusammen, Oberkörper ruhig.',
        'Тяга резинки сверху': 'Band über dem Kopf befestigt. Mit gestreckten Armen zu den Hüften ziehen, Schulterblätter nach unten und innen.',
        'Разведение резинки': 'Band vor dir auf gestreckten Armen. Die Arme bis auf Schulterhöhe öffnen, Schulterblätter zusammenziehen.',
        'Жим резинки от груди': 'Band hinter dem Rücken, Hände an der Brust. Nach vorn bis zu gestreckten Armen drücken, Ellbogen nicht abspreizen.',
        'Сведение рук с резинкой': 'Band hinter dem Rücken, Arme zur Seite. Gestreckte Arme vor der Brust zusammenführen, Schultern unten lassen.',
        'Жим резинки вверх': 'Auf das Band stellen, Hände an den Schultern. Nach oben bis zu gestreckten Armen drücken, kein Hohlkreuz.',
        'Махи с резинкой в стороны': 'Auf das Band stellen, Arme seitlich am Körper. Die Arme bis auf Schulterhöhe heben, Schultern nicht hochziehen. Gebeugte Ellbogen verkürzen den Hebel — so gelingen mehr Wiederholungen.',
        'Подъём резинки перед собой': 'Auf das Band stellen, Arme vor den Hüften. Gestreckte Arme bis auf Schulterhöhe heben, Oberkörper ruhig.',
        'Сгибание рук с резинкой': 'Auf das Band stellen, Ellbogen am Körper. Bis zu den Schultern beugen, die Ellbogen wandern nicht nach vorn.',
        'Разгибание рук с резинкой': 'Band oben befestigt, Ellbogen am Körper. Ganz nach unten strecken, der Oberarm bleibt still.',
        'Приседания с резинкой': 'Band über den Knien oder unter den Füßen. Die Knie nach außen drücken, sie dürfen nicht nach innen fallen.',
        'Отведение ноги с резинкой': 'Band um die Fesseln. Das gestreckte Bein zur Seite oder nach hinten führen, ohne den Oberkörper zu kippen.',
        'Австралийские подтягивания': 'Körper gerade, Fersen am Boden, Stange auf Hüfthöhe. Die Brust zur Stange ziehen, Schulterblätter zusammen.',
        'Подтягивания обратным хватом': 'Handflächen zu dir, Griff enger als die Schultern. Kinn über die Stange, kontrolliert ablassen.',
        'Отжимания узким хватом': 'Hände unter der Brust, Daumen und Zeigefinger bilden ein Dreieck. Die Ellbogen bleiben am Körper.',
        'Обратные отжимания': 'Hände hinter dir auf der Bank, Beine vorn. Bis zum rechten Winkel im Ellbogen absenken, Schultern unten lassen.',
        'Отжимания в наклоне': 'Hüfte hoch, Körper im umgekehrten V. Den Scheitel zwischen den Händen absenken, Ellbogen am Körper.',
        'Вис на турнике': 'Griff schulterbreit, Körper locker. Die Schultern nicht durchhängen lassen — Schulterblätter leicht zusammen.',

        'Махи гирей': 'Die Hüfte arbeitet, nicht die Arme: Becken zurück, dann kräftig nach vorn. Die Kugel fliegt von selbst, Rücken gerade, nicht höher als die Brust.',
        'Гоблет-приседания': 'Kugel vor der Brust, Ellbogen innen. Zwischen die Knie absinken, Rücken gerade, Fersen am Boden.',
        'Становая тяга с гирей': 'Kugel zwischen den Füßen, Becken zurück, Rücken gerade. Aus den Beinen heben, die Kugel bleibt nah am Körper.',
        'Тяга гири в наклоне': 'Oberkörper vorgebeugt, Rücken gerade, freie Hand abgestützt. Mit dem Ellbogen nach hinten ziehen, Schulterblatt zusammenführen.',
        'Жим гири стоя': 'Kugel in der Rack-Position an der Schulter, Ellbogen angelegt. Bis zum gestreckten Arm drücken, Lendenwirbelsäule nicht überstrecken.',
        'Отжимания Тайсона': 'Aus der Hundestellung nach vorn und unten tauchen, die Brust fast am Boden, dann in die Streckung auf gestreckte Arme hochdrücken. Zurück denselben Weg, ohne Schwung; den unteren Rücken nicht durchhängen lassen.',
        'Баскетбол': 'Ein Spiel, kein Satz: erfasst wird die Zeit auf dem Platz. Aufwärmen und Sprunggelenke mobilisieren kosten weniger als die Woche Pause danach.',
        'Турецкий подъём': 'Langsam und Schritt für Schritt: auf den Ellbogen, auf die Hand, Brücke, Knie durchziehen, aufstehen. Der Blick bleibt an der Kugel.',
        'Сгибание рук с гирей': 'Die Kugel an den Griffseiten mit beiden Händen halten, Ellbogen am Körper. Zur Brust beugen und langsam absenken, den Oberkörper nicht mitschwingen.',
        'Французский жим с гирей': 'Die Kugel an den Griffseiten mit beiden Händen hinter dem Kopf halten, Ellbogen zeigen nach oben und weichen nicht aus. Über Kopf strecken und kontrolliert absenken, Rippen unten.',
        'Жим гири лёжа': 'Auf dem Boden liegen, Knie angewinkelt. Kugel an der Schulter, Ellbogen schräg zum Körper. Bis zum gestreckten Arm drücken und absenken, bis der Ellbogen den Boden berührt.',
        'Румынская тяга с гирей': 'Knie leicht gebeugt und fixiert, Becken nach hinten, Rücken gerade. Die Kugel gleitet an den Beinen bis zur Mitte des Schienbeins; aufstehen mit der Hüfte, nicht mit dem Rücken.',
        'Ягодичный мостик с гирей': 'Auf dem Rücken, Füße nahe am Becken, die Kugel liegt auf der Hüfte und wird mit beiden Händen gehalten. Bis zur Linie Schultern–Knie anheben, oben die Gesäßmuskeln anspannen, die Lendenwirbelsäule nicht überstrecken.',
        'Русский твист с гирей': 'Sitzend, Oberkörper zurückgelehnt, Rücken lang, Füße am Boden, das schont Knie und unteren Rücken. Die Kugel durch Drehen des Oberkörpers von Seite zu Seite führen, nicht nur mit den Armen.',
        'Пуловер с гирей стоя': 'Vorsicht: Ellbogen und unterer Rücken. Schulterbreit stehen, die Kugel am Griff mit beiden Händen vor der Brust, Ellbogen nach vorn und eng. Langsam, ohne Ruck und ohne Schwung die Kugel hinter den Kopf bis auf Ohrhöhe führen und zurückbringen; 6–8 Wiederholungen, mindestens 3 in Reserve. Rippen nach unten, Lendenwirbelsäule nicht überstrecken, Hals neutral. Weicht die Kugel zur Seite aus oder berührt den Kopf oder steigt der Schmerz innen am Ellbogen über 2, ist der Satz zu Ende.',
        'Орбита с гирей': 'Etwas breiter als schulterbreit stehen, Knie weich, Bauch angespannt. Die Kugel am Griff in Hüfthöhe von Hand zu Hand um den Körper führen, nah am Körper, den Oberkörper nicht mitschwingen lassen. Rutscht sie weg, loslassen und zurücktreten. Die Hälfte des Satzes in die eine Richtung, die Hälfte in die andere.',
        'Гало с гирей': 'Vorsicht: Ellbogen. Die Kugel auf den Kopf gestellt halten (die Kugel über den Händen), den Griff in den Handflächen vor der Brust. Langsam um den Kopf führen, ohne ihn zu berühren; Ellbogen nah, Rippen nach unten, Oberkörper ruhig. Mit 3–5 Kreisen in jede Richtung beginnen; Schmerz in Ellbogen oder Schulter — Stopp.',
        'Восьмёрка с гирей': 'Vorsicht: unterer Rücken. Breiter als schulterbreit stehen, Knie weich, aus der Hüfte nach vorn beugen, Rücken gerade, Blick nach vorn. Die Kugel als Achter zwischen den Beinen und um jedes Bein führen und dabei die Hand wechseln; rundet sich der Rücken oder lässt der Griff nach, aufrichten und aufhören. Mit 3–4 Durchgängen beginnen.',
        'Выпады вперёд с гирей': 'Vorsicht: Knie. Die Kugel mit beiden Händen vor der Brust halten. Schritt nach vorn und absenken, bis beide Knie im rechten Winkel sind; das vordere Knie folgt den Zehen und kippt nicht nach innen, Oberkörper aufrecht, aus der Ferse hochdrücken. Schmerz im Knie — aufhören; nach einem kürzlichen Schmerz mit Rückwärts-Ausfallschritten beginnen.',
        'Обратные выпады с гирей': 'Vorsicht: Knie. Die Kugel mit beiden Händen vor der Brust halten. Schritt zurück, sodass der Unterschenkel des vorderen Beins fast senkrecht steht; beide Knie bis zum rechten Winkel, Gewicht auf der vorderen Ferse, Oberkörper aufrecht. Schonender fürs Knie als Ausfallschritte nach vorn, aber Schmerz ist ein Grund aufzuhören.',
        'Приседания «сумо» с гирей': 'Vorsicht: Knie. Breiter als schulterbreit stehen, Zehen nach außen, die Kugel am Griff mit beiden Händen zwischen den Beinen. Nach unten gehen, die Knie folgen den Zehen, Rücken gerade, Kugel nah am Körper.',
        'Подъём коленей с гирей': 'Kettlebell mit beiden Händen vor der Brust. Das Knie langsam beim Ausatmen heben, oben 1 Sekunde halten, Rippen nach unten, nicht zurücklehnen. Die Wiederholungen zählen pro Bein, die Beine nacheinander.',
        'Чемодан с гирей': 'Vorsicht: Ellbogen. Die Kugel in einer Hand am Körper, Schultern auf einer Höhe, nicht zur Kugel hin lehnen, Rippen nach unten. Ein Satz ist ein Arm; Schmerz oder Ziehen am Ellbogen — die Kugel abstellen.',
        'Прогулка фермера с гирей': 'Vorsicht: Ellbogen. Die Kugel in einer Hand am Körper halten, mit kurzen gleichmäßigen Schritten auf freier Fläche gehen, Schultern auf einer Höhe, Oberkörper aufrecht, Blick nach vorn. Der Satz wird als Zeit erfasst; die Hand alle zwei Sätze wechseln.',
        'Подъём на носки с гирей': 'Die Kugel in einer Hand am Körper, mit der anderen Hand an einer Stütze festhalten. Langsam auf die Zehenspitzen steigen, eine Sekunde halten, gleichmäßig absenken; die Knie nicht nach innen kippen lassen, den unteren Rücken nicht überstrecken.',
        'Приседания с гирей к стулу': 'Die Kugel vor der Brust, hinter dir ein Stuhl. Nach hinten und unten setzen, bis du den Sitz leicht berührst, nicht fallen lassen; ohne Schwung aufstehen, Knie über den Zehen.'
    }
};

const ALL = { en: EN, de: DE };

/**
 * Название, группа и описание базового упражнения на нужном языке.
 *
 * Русский возвращается как есть: он и есть исходник, словаря ему не надо.
 * Отсутствующий перевод тоже отдаёт русское — лучше чужое слово в
 * справочнике, чем пустая строка вместо названия.
 */
/**
 * Русское имя базового упражнения по названию на любом языке.
 *
 * Нужно, чтобы узнать своё же упражнение, поставленное на другом языке.
 * Возвращает null, если названия нет ни в одном словаре, — а значит, его
 * придумал или поправил человек, и трогать его нельзя.
 */
export function canonicalName(name) {
    if (!name) return null;
    if (EN.names[name] !== undefined) return name;

    for (const dict of Object.values(ALL)) {
        for (const [ru, translated] of Object.entries(dict.names)) {
            if (translated === name) return ru;
        }
    }

    return null;
}

/**
 * Названия групп, какие приложение ставит при первом запуске на этом языке.
 *
 * Наружу — ради проверки (Р-147): те же названия переводятся ещё раз, уже
 * словарём интерфейса, когда группа приходит с чужого запуска. Двум спискам
 * разъезжаться нельзя, а разъехались они сразу: «Пресс» встал как «Abs» в
 * поставке и как «Core» в словаре.
 */
export function deliveredGroups(lang) {
    return ALL[lang]?.groups || {};
}

/** То же для группы мышц. */
export function canonicalGroup(group) {
    if (!group) return '';
    if (EN.groups[group] !== undefined) return group;

    for (const dict of Object.values(ALL)) {
        for (const [ru, translated] of Object.entries(dict.groups)) {
            if (translated === group) return ru;
        }
    }

    return group;
}

/**
 * Все описания техники, которые приложение когда-либо ставило этому
 * упражнению. По ним отличается наш текст от написанного человеком.
 */
export function deliveredHowTo(canonical) {
    return Object.values(ALL)
        .map((dict) => dict.howTo[canonical])
        .filter(Boolean);
}

export function localizeExercise(item, lang, howToRu = '') {
    const dict = ALL[lang];

    if (!dict) return { name: item.name, group: item.group || '', howTo: howToRu };

    return {
        name: dict.names[item.name] || item.name,
        group: item.group ? (dict.groups[item.group] || item.group) : '',
        howTo: dict.howTo[item.name] || howToRu
    };
}

/**
 * Русский ключ базового упражнения по нормализованному названию.
 *
 * Нужен таблицам, которые ищут упражнение по имени: прикидка стартового
 * веса и доля собственного веса. Ключи там русские, а в базе, поставленной
 * на другом языке, названия чужие — и подтягивания переставали считаться
 * подтягиваниями. Считалось при этом не «ничего», а среднее по виду: доля
 * собственного веса падала с единицы до двух третей, и тоннаж выходил
 * заниженным молча.
 */
let keys = null;

export function canonicalKey(nameKey) {
    if (!nameKey) return '';

    if (!keys) {
        keys = new Map();

        for (const dict of Object.values(ALL)) {
            for (const [ru, translated] of Object.entries(dict.names)) {
                keys.set(migrations.normalizeName(translated), migrations.normalizeName(ru));
            }
        }
    }

    return keys.get(nameKey) || nameKey;
}
