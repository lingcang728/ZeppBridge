<script setup lang="ts">
/* 经期：在日历上点哪几天，记够三次以后给出下一次大概在哪段日子。只存本机，不进给 AI 的内容。 */
import { computed, ref } from 'vue';
import Icon from '../Icon.vue';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { intlLocale } from '../../i18n';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend, toUserMessage } from '../../lib/bridge';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatDate } from '../../lib/format';
import type { CycleLog } from '../../types/dailyLog';

defineProps<{ date: string }>();
const emit = defineEmits<{ back: []; saved: [] }>();
const t = useDailyText();
const log = ref<CycleLog | null>(null);
const error = ref('');
const load = async () => {
  try { log.value = await backend.cycleLog(); error.value = ''; } catch (cause) { error.value = toUserMessage(cause, ''); }
};
void load();

const today = dayKey();
const month = ref(today.slice(0, 7));
const move = (step: number) => {
  const [year, index] = month.value.split('-').map(Number);
  month.value = dayKey(new Date(year, index - 1 + step, 1)).slice(0, 7);
};
/** 一周从哪天开始跟着地区走；取不到就从周一开始。 */
const firstWeekday = computed(() => {
  const locale = new Intl.Locale(intlLocale()) as Intl.Locale & { weekInfo?: { firstDay: number }; getWeekInfo?: () => { firstDay: number } };
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
});
const marked = computed(() => new Set(log.value?.days));
const days = computed(() => {
  const [year, index] = month.value.split('-').map(Number);
  const lead = (new Date(year, index - 1, 1).getDay() - (firstWeekday.value % 7) + 7) % 7;
  const count = new Date(year, index, 0).getDate();
  const next = log.value?.next;
  return Array.from({ length: count }, (_, i) => {
    const date = `${month.value}-${String(i + 1).padStart(2, '0')}`;
    return { date, day: i + 1, column: i ? undefined : lead + 1, on: marked.value.has(date), likely: Boolean(next && date >= next.from && date <= next.to) };
  });
});
const names = computed(() => {
  const format = displayDateTimeFormatter({ weekday: 'narrow' });
  /* 2024-01-01 是周一。 */
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, firstWeekday.value + i)));
});
const title = computed(() => displayDateTimeFormatter({ year: 'numeric', month: 'long' }).format(parseDisplayDate(`${month.value}-01`)));
const toggle = async (date: string) => {
  try {
    await backend.cycleDaySet(date, !marked.value.has(date));
    emit('saved');
    await load();
  } catch (cause) { error.value = toUserMessage(cause, ''); }
};
const short = (date: string) => displayDateTimeFormatter({ month: 'short', day: 'numeric' }).format(parseDisplayDate(date));
const headline = computed(() => {
  const value = log.value;
  if (!value) return '';
  if (value.next) return t.value.cycleNext(short(value.next.from), short(value.next.to));
  return value.periods < value.needed_periods ? t.value.cycleNeed(value.periods, value.needed_periods) : t.value.cycleUnsure;
});
</script>

<template>
  <div class="cycle-panel">
    <PanelHead :title="t.cycle" :back="t.back" @back="emit('back')" />
    <div v-if="log" class="summary">
      <strong>{{ headline }}</strong>
      <dl v-if="log.cycle_day || log.usual_cycle_days">
        <div v-if="log.cycle_day"><dt>{{ t.cycleNow }}</dt><dd>{{ t.cycleDayNo(log.cycle_day) }}</dd></div>
        <div v-if="log.usual_cycle_days"><dt>{{ t.cycleLength }}</dt><dd>{{ t.days(log.usual_cycle_days) }}</dd></div>
        <div v-if="log.usual_period_days"><dt>{{ t.cyclePeriod }}</dt><dd>{{ t.days(log.usual_period_days) }}</dd></div>
      </dl>
    </div>
    <div class="month">
      <header>
        <button type="button" :aria-label="t.prevMonth" :title="t.prevMonth" @click="move(-1)"><Icon name="arrow-left" :size="18" /></button>
        <strong aria-live="polite">{{ title }}</strong>
        <button type="button" :aria-label="t.nextMonth" :title="t.nextMonth" @click="move(1)"><Icon name="arrow-right" :size="18" /></button>
      </header>
      <div class="grid">
        <span v-for="(name, i) in names" :key="i" aria-hidden="true">{{ name }}</span>
        <button v-for="day in days" :key="day.date" type="button" :class="{ on: day.on, likely: day.likely && !day.on, now: day.date === today }" :style="{ gridColumnStart: day.column }"
          :aria-pressed="day.on" :aria-label="`${formatDate(day.date, 'auto')}${day.likely ? `，${t.cycleLikely}` : ''}`" :disabled="day.date > today" @click="toggle(day.date)">{{ day.day }}</button>
      </div>
    </div>
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <small>{{ t.cycleNote }}</small>
  </div>
</template>

<style scoped>
.cycle-panel { --tone: #e8647c; display: grid; gap: 16px; }
.summary { display: grid; gap: 12px; padding: 16px 18px; border-radius: 22px; background: color-mix(in srgb, var(--tone) 16%, transparent); }
.summary strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
dl { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 0; }
dt { color: var(--muted); font-size: var(--fs-xs); }
dd { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
.month { display: grid; gap: 10px; }
.month header { display: flex; align-items: center; justify-content: space-between; color: var(--ink); }
.month header button { display: grid; width: 38px; height: 38px; place-items: center; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
.month header button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; justify-items: center; }
.grid span { color: var(--subtle); font-size: var(--fs-xs); }
.grid button { width: 42px; height: 42px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); font: 600 var(--fs-md) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; }
.grid button:hover:not(:disabled) { background: color-mix(in srgb, var(--tone) 18%, transparent); }
.grid .now { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 40%, transparent); }
.grid .on, .grid .on:hover { background: var(--tone); color: #fff; }
.grid .likely { outline: 2px dashed color-mix(in srgb, var(--tone) 70%, transparent); outline-offset: -3px; }
.grid button:disabled { color: var(--subtle); cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
small { color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; white-space: pre-line; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
</style>
