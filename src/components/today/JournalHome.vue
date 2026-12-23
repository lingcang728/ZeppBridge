<script setup lang="ts">
/* 日记首页：挑一天，看这天记了什么、再记一样。每张卡是一类：记过写数，没记是一个加号。
 * 日期下面的彩点就是那天记过的类别，颜色和卡上的小点一致。最后一格是经期；没开就放「看关联」。 */
import { computed, ref, shallowRef, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import FoldTransition from '../FoldTransition.vue';
import Icon from '../Icon.vue';
import SegmentTrack from '../SegmentTrack.vue';
import DayMood from './daily/DayMood.vue';
import { useDailyText } from './daily/daily.i18n';
import { PANEL_TITLE_ID } from './panelTitle';
import { DAY_CATEGORIES, useDayCategories, type DayCategory } from '../../composables/useDayCategories';
import { useDailyLog } from '../../composables/useDailyLog';
import { useDayJournal, type RecordPanel } from '../../composables/useDayJournal';
import { useSleepJournal } from '../../composables/useSleepJournal';
import { addDays, dayKey } from '../../lib/aiTask/bridgeScale';
import { backend } from '../../lib/bridge';
import { parseDisplayDate, displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDuration, formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { CycleLog, StateModeKind } from '../../types/dailyLog';

const props = defineProps<{ date: string }>();
const emit = defineEmits<{ open: [RecordPanel]; 'update:date': [string]; back: []; saved: [] }>();
const t = useDailyText();
const journal = useDayJournal();
const { log, error, load, write } = useDailyLog();
const { days, load: loadDays } = useDayCategories();
const bedtime = useSleepJournal();

/** 一行七天、每行的最后一天都是今天的星期几：四周就是在这七天上面再展开三行，同一列同一个星期。 */
const span = ref<'7' | '28'>('7');
const today = dayKey();
const DAYS = 28;
const dates = Array.from({ length: DAYS }, (_, i) => addDays(today, i + 1 - DAYS));
const lastWeek = dates.slice(-7);
const reload = () => {
  const from = dates[0]!;
  void load(from, today);
  void loadDays(from, today);
  void bedtime.loadRange(from, today);
};
watch(journal.revision, reload, { immediate: true });

const TONES: Record<DayCategory, string> = {
  caffeine: metricColor('intake_fat_g'), food: metricColor('intake_calories'), strength: metricColor('hrv_rmssd'),
  water: metricColor('spo2'), bedtime: metricColor('sleep_score'), mood: metricColor('readiness'),
};
const weekday = computed(() => displayDateTimeFormatter({ weekday: 'short' }));
const chosen = computed(() => (props.date === today ? t.value.today : displayDateTimeFormatter({ month: 'short', day: 'numeric', weekday: 'short' }).format(parseDisplayDate(props.date))));

const valueOn = (list: { date: string; value: number }[] | undefined) => list?.find((each) => each.date === props.date)?.value;
const cards = computed(() => {
  const drinks = (log.value?.drinks ?? []).filter((drink) => drink.date === props.date);
  const caffeine = drinks.reduce((sum, drink) => sum + drink.caffeine_mg, 0);
  const water = drinks.reduce((sum, drink) => sum + (drink.volume_ml ?? 0), 0);
  const kcal = valueOn(log.value?.intake_kcal);
  const lifted = valueOn(log.value?.strength_minutes);
  const tags = bedtime.entry(props.date)?.behaviors.length ?? 0;
  return [
    { key: 'caffeine', name: t.value.caffeine, art: 'drink-latte', value: caffeine ? formatNumber(Math.round(caffeine)) : '', unit: 'mg' },
    { key: 'food', name: t.value.food, art: 'food-salad', value: kcal ? formatNumber(Math.round(kcal)) : '', unit: 'kcal' },
    { key: 'strength', name: t.value.strength, art: 'gear-dumbbell', value: lifted ? formatDuration(lifted) : '', unit: '' },
    { key: 'water', name: t.value.water, art: 'water-drop', value: water ? formatNumber(water / 1000, { maximumFractionDigits: 2 }) : '', unit: 'L' },
    { key: 'bedtime', name: t.value.bedtime, art: 'night-moon', value: tags ? t.value.tagCount(tags) : '', unit: '' },
  ] as const;
});

/* 经期那一格：今天是第几天。只在开着时读。 */
const cycle = shallowRef<CycleLog | null>(null);
watch([() => log.value?.show_cycle, journal.revision], ([shown]) => {
  if (shown) backend.cycleLog().then((next) => { cycle.value = next; }, () => undefined);
}, { immediate: true });

const mood = ref<number | null>(null);
const note = ref('');
const saved = computed(() => log.value?.notes.find((each) => each.date === props.date));
/* 换一天就换成那天的；同一天里重读不盖掉正在写的那句。 */
watch([() => props.date, log], ([date], [before, previous]) => {
  if (date === before && previous) return;
  mood.value = saved.value?.mood ?? null;
  note.value = saved.value?.note ?? '';
}, { immediate: true });
/* 心情松手就存，带着库里那句话；正在写的那句等它自己的「保存」。 */
const saveMood = async (next: number | null) => {
  mood.value = next;
  if (await write(() => backend.dayNoteSave(props.date, next, saved.value?.note ?? null))) emit('saved');
};
const dirty = computed(() => note.value.trim() !== (saved.value?.note ?? ''));
const saveNote = async () => {
  if (await write(() => backend.dayNoteSave(props.date, mood.value, note.value.trim() || null))) emit('saved');
};

const state = computed(() => log.value?.state?.mode ?? 'usual');
const states = computed(() => (['usual', 'sick', 'rest'] as const).map((value) => ({ value, label: t.value[value] })));
const setState = async (value: 'usual' | StateModeKind) => {
  if (await write(() => backend.stateModeSet(value === 'usual' ? null : value))) emit('saved');
};
</script>

<template>
  <div class="journal-home">
    <header>
      <h2 :id="PANEL_TITLE_ID">{{ t.home }}</h2>
      <span class="chosen">{{ chosen }}</span>
      <SegmentTrack v-model="span" :items="[{ value: '7', label: t.week }, { value: '28', label: t.month }]" :aria-label="t.span" compact no-wrap />
    </header>

    <div class="dates">
      <div class="week" aria-hidden="true"><span v-for="day in lastWeek" :key="day">{{ weekday.format(parseDisplayDate(day)) }}</span></div>
      <FoldTransition v-for="rows in [[dates.slice(0, -7), span === '28'], [lastWeek, true]] as const" :key="rows[0].length" :duration="420">
        <div v-if="rows[1]" class="week">
          <button v-for="day in rows[0]" :key="day" type="button" :class="{ on: day === date, now: day === today }" :aria-pressed="day === date"
            :aria-label="displayDateTimeFormatter({ month: 'long', day: 'numeric', weekday: 'long' }).format(parseDisplayDate(day))" @click="emit('update:date', day)">
            <strong>{{ Number(day.slice(8)) }}</strong>
            <i><b v-for="category in DAY_CATEGORIES.filter((each) => days?.get(day)?.has(each))" :key="category" :style="{ background: TONES[category] }" /></i>
          </button>
        </div>
      </FoldTransition>
    </div>

    <div class="cards">
      <button v-for="card in cards" :key="card.key" type="button" :class="['kind', { done: card.value }]" :style="{ '--tone': TONES[card.key] }"
        :aria-label="t.cardAria(card.name, card.value ? `${card.value} ${card.unit}`.trim() : '')" @click="emit('open', card.key)">
        <strong><i v-if="card.value" />{{ card.name }}</strong>
        <span v-if="card.value" class="value">{{ card.value }}<small v-if="card.unit">{{ card.unit }}</small></span>
        <span v-else class="add"><Icon name="plus" :size="18" /></span>
        <ObjectArt :name="card.art" :size="92" flat />
      </button>
      <button v-if="log?.show_cycle" type="button" :class="['kind', { done: cycle?.cycle_day }]" style="--tone: #e8647c" :aria-label="t.cycle" @click="emit('open', 'cycle')">
        <strong><i v-if="cycle?.cycle_day" />{{ t.cycle }}</strong>
        <span v-if="cycle?.cycle_day" class="value">{{ t.cycleDayNo(cycle.cycle_day) }}</span>
        <span v-else class="add"><Icon name="plus" :size="18" /></span>
        <ObjectArt name="log-cycle" :size="92" flat />
      </button>
      <button v-else type="button" class="kind" :aria-label="t.links" @click="emit('open', 'links')">
        <strong>{{ t.links }}</strong>
        <span class="add"><Icon name="chevron-right" :size="18" /></span>
        <ObjectArt name="log-links" :size="92" flat />
      </button>
    </div>

    <div class="feel">
      <DayMood :model-value="mood" :names="t.moods" :label="t.howWasIt" @update:model-value="saveMood" />
      <form :class="{ dirty }" @submit.prevent="saveNote">
        <input v-model="note" type="text" maxlength="300" :placeholder="t.notePlaceholder" :aria-label="t.notePlaceholder">
        <button type="submit" class="button primary" :disabled="!dirty">{{ t.save }}</button>
      </form>
      <p v-if="error" class="bad" role="alert">{{ error }}</p>
    </div>

    <footer>
      <span class="state"><span>{{ t.state }}</span><SegmentTrack :model-value="state" :items="states" :aria-label="t.state" compact @update:model-value="setState" /></span>
      <button v-if="log?.show_cycle" type="button" class="pill-button quiet" @click="emit('open', 'links')">{{ t.links }}<Icon name="chevron-right" :size="14" /></button>
    </footer>
  </div>
</template>

<style scoped>
.journal-home { display: grid; gap: 20px; min-width: 0; }
header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 12px; color: var(--ink); }
header :deep(.segment-track) { align-self: center; }
h2 { margin: 0; font-size: 25px; font-weight: 700; line-height: 1.25; }
.chosen { flex: 1; color: var(--muted); font-size: var(--fs-md); }

.dates { display: grid; min-width: 0; margin: -2px; padding: 2px; }
.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 0 4px; }
.week > span { padding-bottom: 4px; overflow: hidden; color: var(--muted); font-size: var(--fs-xs); text-align: center; text-overflow: ellipsis; white-space: nowrap; }
.week button { display: grid; justify-items: center; gap: 3px; min-width: 0; margin-bottom: 4px; padding: 6px 2px 7px; border: 0; border-radius: 16px; background: none; color: var(--ink); font: inherit; cursor: pointer; transition: background var(--dur-base) ease; }
.week strong { font-size: var(--fs-xl); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.25; }
.week .now strong { color: var(--accent); }
.week i { display: flex; justify-content: center; gap: 3px; height: 6px; }
.week b { width: 6px; height: 6px; border-radius: 50%; }
.week button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.week .on, .week .on:hover { background: color-mix(in srgb, var(--ink) 12%, transparent); }
.week button:focus-visible, .kind:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

/* 三列两行：左边字、右边东西。记没记过看有没有数，底色都一样。 */
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.kind { position: relative; display: grid; grid-template-rows: auto 1fr; align-items: end; justify-items: start; min-width: 0; min-height: 116px; padding: 14px 104px 14px 16px; border: 0; border-radius: 20px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; text-align: start; cursor: pointer; transition: background var(--dur-base) ease; }
.kind:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.kind strong { font-size: var(--fs-md); font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
.kind strong i { display: inline-block; width: 8px; height: 8px; margin-inline-end: 7px; border-radius: 50%; background: var(--tone); vertical-align: .08em; }
.kind :deep(.object-art) { position: absolute; top: 50%; right: 10px; width: 92px; height: 92px; margin-top: -46px; transition: scale var(--dur-base) var(--ease-out), opacity var(--dur-base) ease; }
.kind:not(.done) :deep(.object-art) { opacity: .55; }
.kind:hover :deep(.object-art) { opacity: 1; scale: 1.05; }
.add { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 50%; background: color-mix(in srgb, var(--ink) 8%, transparent); }
.value { max-width: 100%; font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 32px; white-space: nowrap; }
.value small { margin-left: 4px; font-size: .56em; font-weight: 600; }

.feel { display: grid; gap: 14px; }
form { position: relative; }
input { width: 100%; min-height: 46px; padding: 0 16px; border: 0; border-radius: 23px; outline: none; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; transition: background var(--dur-fast) ease; }
input:focus { background: color-mix(in srgb, var(--ink) 9%, transparent); }
input::placeholder { color: var(--subtle); }
.dirty input { padding-inline-end: 108px; }
form .button { position: absolute; top: 5px; right: 5px; min-width: 76px; min-height: 36px; border-radius: 18px; opacity: 0; transition: opacity 200ms ease; pointer-events: none; }
.dirty .button { opacity: 1; pointer-events: auto; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.state { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; color: var(--muted); font-size: var(--fs-sm); }
@media (max-width: 720px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* 一格只有一百多像素宽：东西缩小待在右上角，下面一整行留给数。 */
  .kind { min-height: 112px; padding: 14px; }
  .kind :deep(.object-art) { top: 8px; right: 8px; width: 56px; height: 56px; margin: 0; }
  .kind strong { padding-inline-end: 50px; hyphens: auto; }
  .value { font-size: 23px; }
}
@media (prefers-reduced-motion: reduce) { .kind, .kind :deep(.object-art), .week button { transition: none; } }
</style>
