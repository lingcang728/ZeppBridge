<script setup lang="ts">
/* 经期：上面一把可以左右拖的日子尺，拖到哪天就说那是周期的第几天；下面的月历点一下记上 / 取消。
 * 记够三次以后给出下一次大概在哪段日子。只存本机，不进给 AI 的内容。 */
import { computed, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import CycleRuler, { type RulerDay } from './daily/CycleRuler.vue';
import PanelHead from './daily/PanelHead.vue';
import { useDailyText } from './daily/daily.i18n';
import { intlLocale } from '../../i18n';
import { addDays, dayKey } from '../../lib/aiTask/bridgeScale';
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

const SAME_PERIOD_GAP = 3;
const LONGEST_CYCLE = 60;
const today = dayKey();
/** 正看着的那天：尺子正中、月历上圈出来的那天。 */
const looking = ref(today);
const month = ref(today.slice(0, 7));
watch(looking, (date) => { month.value = date.slice(0, 7); });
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
/** 每一次从哪天开始：中间断一两天仍算同一次（和后端 insight/cycle.rs 同一条规则）。 */
const starts = computed(() => (log.value?.days ?? []).filter((date, index, all) => {
  const before = all[index - 1];
  return !before || (Date.parse(date) - Date.parse(before)) / 86_400_000 > SAME_PERIOD_GAP;
}));
const cycleDayOf = (date: string) => {
  const start = starts.value.filter((each) => each <= date).pop();
  const day = start ? Math.round((Date.parse(date) - Date.parse(start)) / 86_400_000) + 1 : null;
  return day !== null && day <= LONGEST_CYCLE ? day : null;
};
const ruler = computed<RulerDay[]>(() => {
  const first = [starts.value[0] ?? today, addDays(today, -41)].sort()[0]!;
  const end = [log.value?.next?.to ?? today, addDays(today, 7)].sort().pop()!;
  const from = first < addDays(today, -200) ? addDays(today, -200) : first;
  const next = log.value?.next;
  const out: RulerDay[] = [];
  for (let date = from; date <= end; date = addDays(date, 1)) {
    out.push({ date, on: marked.value.has(date), likely: Boolean(next && date >= next.from && date <= next.to), label: starts.value.includes(date) || date === next?.from ? short(date) : '' });
  }
  return out;
});
const lookingDay = computed(() => cycleDayOf(looking.value));
const lookingDate = computed(() => displayDateTimeFormatter({ month: 'short', day: 'numeric', weekday: 'short' }).format(parseDisplayDate(looking.value)));
const press = (date: string) => { looking.value = date; void toggle(date); };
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
    <template v-if="log">
      <div class="now-row">
        <p><strong>{{ lookingDay ? t.cycleDayNo(lookingDay) : lookingDate }}</strong><span v-if="lookingDay">{{ lookingDate }}</span></p>
        <button type="button" :class="['button', marked.has(looking) ? 'button-secondary' : 'button-primary']" :disabled="looking > today" @click="toggle(looking)">{{ marked.has(looking) ? t.cycleUnlog : t.cycleLog }}</button>
      </div>
      <CycleRuler v-model="looking" :days="ruler" :today="today" :label="t.cycleRuler" :value-text="lookingDay ? `${lookingDate} ${t.cycleDayNo(lookingDay)}` : lookingDate" />
      <p class="next">{{ headline }}<template v-if="log.usual_cycle_days"><i />{{ t.cycleLength }} {{ t.days(log.usual_cycle_days) }}</template><template v-if="log.usual_period_days"><i />{{ t.cyclePeriod }} {{ t.days(log.usual_period_days) }}</template></p>
    </template>
    <div class="month">
      <header>
        <button type="button" :aria-label="t.prevMonth" :title="t.prevMonth" @click="move(-1)"><Icon name="arrow-left" :size="18" /></button>
        <strong aria-live="polite">{{ title }}</strong>
        <button type="button" :aria-label="t.nextMonth" :title="t.nextMonth" @click="move(1)"><Icon name="arrow-right" :size="18" /></button>
      </header>
      <div class="grid">
        <span v-for="(name, i) in names" :key="i" aria-hidden="true">{{ name }}</span>
        <button v-for="day in days" :key="day.date" type="button" :class="{ on: day.on, likely: day.likely && !day.on, now: day.date === today, look: day.date === looking, 'from-left': day.on && marked.has(addDays(day.date, -1)), 'to-right': day.on && marked.has(addDays(day.date, 1)) }" :style="{ gridColumnStart: day.column }"
          :aria-pressed="day.on" :aria-label="`${formatDate(day.date, 'auto')}${day.likely ? `，${t.cycleLikely}` : ''}`" :disabled="day.date > today" @click="press(day.date)"><span>{{ day.day }}</span></button>
      </div>
    </div>
    <p v-if="error" class="bad" role="alert">{{ error }}</p>
    <small>{{ t.cycleNote }}</small>
  </div>
</template>

<style scoped>
.cycle-panel { --tone: #e8647c; display: grid; gap: 16px; }
.now-row { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 10px 16px; }
.now-row p { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin: 0; }
.now-row strong { color: var(--ink); font-size: 40px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.1; }
.now-row span { color: var(--muted); font-size: var(--fs-md); }
.now-row .button { min-height: 40px; padding-inline: 20px; border-radius: 999px; }
.next { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 10px; margin: 0; color: var(--ink); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; text-align: center; }
.next i { width: 4px; height: 4px; border-radius: 50%; background: var(--subtle); }
.month { display: grid; gap: 10px; }
.month header { display: flex; align-items: center; justify-content: space-between; color: var(--ink); }
.month header button { display: grid; width: 38px; height: 38px; place-items: center; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
.month header button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px 0; }
.grid > span { padding-bottom: 2px; color: var(--subtle); font-size: var(--fs-xs); text-align: center; }
/* 连着的几天连成一条，不是一颗颗圆点。 */
.grid button { position: relative; display: grid; height: 38px; padding: 0; place-items: center; border: 0; background: none; color: var(--ink); font: 600 var(--fs-md) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; }
.grid button::before { content: ''; position: absolute; inset: 0 max(0px, calc(50% - 19px)); border-radius: 19px; }
.grid button span { position: relative; }
.grid button:hover:not(:disabled)::before { background: color-mix(in srgb, var(--tone) 20%, transparent); }
.grid .on::before, .grid .on:hover:not(:disabled)::before { background: var(--tone); }
.grid .on { color: #fff; }
.grid .from-left::before { left: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; }
.grid .to-right::before { right: 0; border-top-right-radius: 0; border-bottom-right-radius: 0; }
.grid .likely::before { background: color-mix(in srgb, var(--tone) 26%, transparent); }
.grid .now span::after { content: ''; position: absolute; bottom: -5px; left: 50%; width: 5px; height: 5px; margin-left: -2.5px; border-radius: 50%; background: currentColor; }
.grid .look span::before { content: ''; position: absolute; inset: 50% auto auto 50%; width: 32px; height: 32px; margin: -16px; border: 2px solid currentColor; border-radius: 50%; }
.grid button:disabled { color: var(--subtle); cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
small { color: var(--muted); font-size: var(--fs-xs); line-height: 1.6; white-space: pre-line; }
.bad { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
</style>
