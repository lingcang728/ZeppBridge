<script setup lang="ts">
/* 日记首页：挑一天，看这天记了什么、再记一样。每张卡是一类：记过写数，没记是一个加号。
 * 日期下面的彩点就是那天记过的类别，颜色和卡一致。最后一格是经期；没开就放「看关联」。 */
import { computed, nextTick, onActivated, onMounted, ref, shallowRef, watch } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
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

const span = ref<'7' | '30'>('7');
const today = dayKey();
const dates = computed(() => Array.from({ length: Number(span.value) }, (_, i) => addDays(today, i + 1 - Number(span.value))));
const reload = () => {
  const from = addDays(today, -29);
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
const strip = ref<HTMLElement | null>(null);
const showToday = async () => { await nextTick(); if (strip.value) strip.value.scrollLeft = strip.value.scrollWidth; };
onMounted(showToday);
/* 去别的面板时这一页留着（写了一半的那句话也在），回来时日期条滚回原处。 */
const stripAt = ref(0);
onActivated(() => { if (strip.value && stripAt.value) strip.value.scrollLeft = stripAt.value; });
watch(span, showToday);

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
const dirty = computed(() => mood.value !== (saved.value?.mood ?? null) || note.value.trim() !== (saved.value?.note ?? ''));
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
      <Icon name="book" :size="24" />
      <h2 :id="PANEL_TITLE_ID">{{ t.home }}</h2>
      <SegmentTrack v-model="span" :items="[{ value: '7', label: t.week }, { value: '30', label: t.month }]" :aria-label="t.span" compact no-wrap />
    </header>

    <div ref="strip" :class="['dates', { long: span === '30' }]" @scrollend="stripAt = strip?.scrollLeft ?? 0">
      <button v-for="day in dates" :key="day" type="button" :class="{ on: day === date }" :aria-pressed="day === date" @click="emit('update:date', day)">
        <span v-if="day === today" class="today">{{ t.today }}</span>
        <span :class="{ 'today-short': day === today }">{{ weekday.format(parseDisplayDate(day)) }}</span>
        <strong>{{ Number(day.slice(8)) }}</strong>
        <i><b v-for="category in DAY_CATEGORIES.filter((each) => days?.get(day)?.has(each))" :key="category" :style="{ background: TONES[category] }" /></i>
      </button>
    </div>

    <div class="cards">
      <button v-for="card in cards" :key="card.key" type="button" :class="['kind', { done: card.value }]" :style="{ '--tone': TONES[card.key] }"
        :aria-label="t.cardAria(card.name, card.value ? `${card.value} ${card.unit}`.trim() : '')" @click="emit('open', card.key)">
        <strong>{{ card.name }}</strong>
        <span v-if="card.value" class="value">{{ card.value }}<small v-if="card.unit">{{ card.unit }}</small></span>
        <span v-else class="add"><Icon name="plus" :size="20" /></span>
        <ObjectArt :name="card.art" :size="104" />
      </button>
      <button v-if="log?.show_cycle" type="button" :class="['kind', { done: cycle?.cycle_day }]" style="--tone: #e8647c" :aria-label="t.cycle" @click="emit('open', 'cycle')">
        <strong>{{ t.cycle }}</strong>
        <span v-if="cycle?.cycle_day" class="value">{{ t.cycleDayNo(cycle.cycle_day) }}</span>
        <span v-else class="add"><Icon name="plus" :size="20" /></span>
        <ObjectArt name="log-cycle" :size="104" />
      </button>
      <button v-else type="button" class="kind" :aria-label="t.links" @click="emit('open', 'links')">
        <strong>{{ t.links }}</strong>
        <span class="add"><Icon name="chevron-right" :size="20" /></span>
        <ObjectArt name="log-links" :size="104" />
      </button>
    </div>

    <div class="feel">
      <div class="feel-ask"><strong>{{ t.howWasIt }}</strong><DayMood v-model="mood" :names="t.moods" :label="t.howWasIt" /></div>
      <form @submit.prevent="saveNote">
        <input v-model="note" type="text" maxlength="300" :placeholder="t.notePlaceholder" :aria-label="t.notePlaceholder">
        <button type="submit" class="button primary" :disabled="!dirty">{{ t.save }}</button>
      </form>
      <p v-if="error" class="bad" role="alert">{{ error }}</p>
    </div>

    <footer>
      <span class="state"><span>{{ t.state }}</span><SegmentTrack :model-value="state" :items="states" :aria-label="t.state" compact @update:model-value="setState" /></span>
      <span class="more">
        <button v-if="log?.show_cycle" type="button" class="pill-button quiet" @click="emit('open', 'links')">{{ t.links }}<Icon name="chevron-right" :size="14" /></button>
      </span>
    </footer>
  </div>
</template>

<style scoped>
.journal-home { display: grid; gap: 20px; min-width: 0; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; color: var(--ink); }
h2 { flex: 1; margin: 0; font-size: var(--fs-xl); font-weight: 750; }

.dates { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; margin: -3px; padding: 3px; }
.dates.long { grid-auto-columns: 66px; grid-auto-flow: column; grid-template-columns: none; overflow-x: auto; scrollbar-width: thin; }
.dates button { display: grid; justify-items: center; gap: 2px; min-width: 0; padding: 8px 2px; border: 0; border-radius: 18px; background: none; color: var(--muted); font: inherit; cursor: pointer; transition: background var(--dur-fast) ease; }
.dates strong { color: var(--ink); font-size: var(--fs-xl); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.dates span { max-width: 100%; overflow: hidden; font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.dates .today-short { display: none; }
.dates i { display: flex; justify-content: center; gap: 3px; height: 6px; margin-top: 3px; }
.dates b { width: 6px; height: 6px; border-radius: 50%; }
.dates button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.dates .on, .dates .on:hover { background: color-mix(in srgb, var(--ink) 15%, transparent); color: var(--ink); }
.dates button:focus-visible, .kind:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

/* 三列两行：左边字、右边东西，东西探出一点下沿。记过的铺满这一类的颜色，没记的只是一块素底。 */
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.kind { position: relative; display: grid; grid-template-rows: auto 1fr; align-items: end; justify-items: start; min-width: 0; min-height: 124px; padding: 14px 96px 13px 17px; overflow: hidden; border: 0; border-radius: 24px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); font: inherit; text-align: start; cursor: pointer; transition: background var(--dur-base) ease; }
.kind.done { background: color-mix(in srgb, var(--tone) 34%, var(--mat-card-solid)); }
.kind:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.kind.done:hover { background: color-mix(in srgb, var(--tone) 42%, var(--mat-card-solid)); }
.kind strong { font-size: var(--fs-md); font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
.kind :deep(.object-art) { position: absolute; right: -8px; bottom: -12px; width: 104px; height: 104px; rotate: -7deg; transition: rotate var(--dur-base) var(--ease-out), scale var(--dur-base) var(--ease-out); }
.kind:not(.done) :deep(.object-art) { opacity: .8; }
.kind:hover :deep(.object-art) { rotate: -11deg; scale: 1.05; }
.add { display: grid; min-height: 30px; place-items: center; color: var(--muted); }
.value { max-width: 100%; font-size: 25px; font-weight: 780; font-variant-numeric: tabular-nums; line-height: 30px; white-space: nowrap; }
.value small { margin-left: 4px; font-size: .56em; font-weight: 600; }

.feel { display: grid; gap: 12px; }
.feel-ask { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; }
.feel-ask strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
form { display: flex; gap: 10px; }
input { flex: 1; min-width: 0; min-height: 44px; padding: 0 16px; border: 1px solid var(--mat-line); border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--ink); font: inherit; }
input::placeholder { color: var(--subtle); }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.state { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; color: var(--muted); font-size: var(--fs-sm); }
@media (max-width: 720px) {
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* 一格只有一百多像素宽：名字横着铺满，东西缩小待在右下角，不去挤名字。 */
  .kind { min-height: 128px; padding: 14px 14px 13px 16px; }
  .kind :deep(.object-art) { right: -8px; bottom: -8px; width: 68px; height: 68px; }
  .kind strong { overflow-wrap: break-word; hyphens: auto; }
  .kind strong, .value, .add { position: relative; z-index: 1; }
  .value { font-size: 19px; }
  .value small { margin-left: 3px; }
  /* 一天只有四十像素宽，「今天」在多数语言里放不下：写星期几，今天靠那块底色认。 */
  .dates .today { display: none; }
  .dates .today-short { display: block; }
  .dates { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) { .kind, .kind :deep(.object-art) { transition: none; } }
</style>
