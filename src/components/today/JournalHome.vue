<script setup lang="ts">
/* 日记首页：挑一天，看这天记了什么、再记一样。每张卡是一类：记过写数，没记是一个加号。
 * 日期下面的彩点就是那天记过的类别，颜色和卡一致。 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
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
import type { StateModeKind } from '../../types/dailyLog';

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

    <div ref="strip" :class="['dates', { long: span === '30' }]">
      <button v-for="day in dates" :key="day" type="button" :class="{ on: day === date }" :aria-pressed="day === date" @click="emit('update:date', day)">
        <strong>{{ Number(day.slice(8)) }}</strong>
        <span>{{ day === today ? t.today : weekday.format(parseDisplayDate(day)) }}</span>
        <i><b v-for="category in DAY_CATEGORIES.filter((each) => days?.get(day)?.has(each))" :key="category" :style="{ background: TONES[category] }" /></i>
      </button>
    </div>

    <div class="cards">
      <button v-for="card in cards" :key="card.key" type="button" :class="['kind', { done: card.value }]" :style="{ '--tone': TONES[card.key] }"
        :aria-label="t.cardAria(card.name, card.value ? `${card.value} ${card.unit}`.trim() : '')" @click="emit('open', card.key)">
        <strong>{{ card.name }}</strong>
        <ObjectArt :name="card.art" :size="96" />
        <span v-if="card.value" class="value">{{ card.value }}<small v-if="card.unit">{{ card.unit }}</small></span>
        <Icon v-else name="plus" :size="22" />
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
        <button v-if="log?.show_cycle" type="button" class="pill-button quiet" @click="emit('open', 'cycle')">{{ t.cycle }}<Icon name="chevron-right" :size="14" /></button>
        <button type="button" class="pill-button quiet" @click="emit('open', 'links')">{{ t.links }}<Icon name="chevron-right" :size="14" /></button>
      </span>
    </footer>
  </div>
</template>

<style scoped>
.journal-home { display: grid; gap: 20px; min-width: 0; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; color: var(--ink); }
h2 { flex: 1; margin: 0; font-size: var(--fs-xl); font-weight: 750; }

.dates { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px; margin: -3px; padding: 3px; }
.dates.long { grid-auto-columns: 74px; grid-auto-flow: column; grid-template-columns: none; overflow-x: auto; scrollbar-width: thin; }
.dates button { display: grid; justify-items: center; gap: 1px; min-width: 0; padding: 9px 2px 8px; border: 0; border-radius: 16px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); font: inherit; cursor: pointer; }
.dates strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
.dates span { max-width: 100%; overflow: hidden; font-size: var(--fs-xs); text-overflow: ellipsis; white-space: nowrap; }
.dates i { display: flex; justify-content: center; gap: 4px; height: 8px; margin-top: 5px; }
.dates b { width: 7px; height: 7px; border-radius: 50%; }
.dates button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.dates .on { background: color-mix(in srgb, var(--accent) 24%, transparent); box-shadow: inset 0 0 0 1.5px var(--accent); }
.dates button:focus-visible, .kind:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.kind { display: grid; grid-template-rows: auto 1fr auto; justify-items: center; gap: 8px; min-width: 0; min-height: 196px; padding: 14px 10px 13px; border: 0; border-radius: 22px; color: var(--ink); font: inherit; cursor: pointer;
  background: linear-gradient(165deg, color-mix(in srgb, var(--tone) 24%, transparent), color-mix(in srgb, var(--tone) 9%, transparent)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 24%, transparent); transition: translate var(--dur-base) var(--ease-out); }
.kind.done { background: linear-gradient(165deg, color-mix(in srgb, var(--tone) 58%, transparent), color-mix(in srgb, var(--tone) 24%, transparent)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 55%, transparent); }
.kind:hover { translate: 0 -3px; }
.kind strong { font-size: var(--fs-md); font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
.kind :deep(.object-art) { align-self: center; rotate: -7deg; transition: rotate var(--dur-base) var(--ease-out), scale var(--dur-base) var(--ease-out); }
.kind:not(.done) :deep(.object-art) { opacity: .72; }
.kind:hover :deep(.object-art) { rotate: -11deg; scale: 1.05; }
.kind > svg { min-height: 26px; opacity: .8; }
.value { min-height: 26px; font-size: 20px; font-weight: 750; font-variant-numeric: tabular-nums; line-height: 26px; }
.value small { margin-left: 4px; font-size: .66em; font-weight: 600; }

.feel { display: grid; gap: 14px; padding: 16px 18px; border-radius: 22px; background: color-mix(in srgb, var(--ink) 4%, transparent); }
.feel-ask { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; }
.feel-ask strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
form { display: flex; gap: 10px; }
input { flex: 1; min-width: 0; min-height: 44px; padding: 0 16px; border: 1px solid var(--mat-line); border-radius: 14px; background: color-mix(in srgb, var(--ink) 4%, transparent); color: var(--ink); font: inherit; }
input::placeholder { color: var(--subtle); }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.state { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; color: var(--muted); font-size: var(--fs-sm); }
@media (max-width: 720px) {
  .cards { grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); }
  .kind { min-height: 160px; }
  .dates { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) { .kind, .kind :deep(.object-art) { transition: none; } }
</style>
