<script setup lang="ts">
/* 运动负荷：最近两周每天练了多重，和自己近 90 天比（100% 是你近来最重的那几天）。算法在后端 insight/effort.rs。 */
import { computed, ref } from 'vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { dayKey } from '../../lib/aiTask/bridgeScale';
import { backend, isDesktop } from '../../lib/bridge';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatDate, formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { EffortReport } from '../../types/dailyLog';

const t = useDailyText();
const report = ref<EffortReport | null>(null);
const load = async () => {
  if (!isDesktop()) return;
  try { report.value = await backend.effortReport(); } catch { report.value = null; }
};
void load();
useRevisionReload(load);

const ready = computed(() => Boolean(report.value?.days.some((day) => day.percent !== null)));
/* 没练过、也没有心率可算的人不占位置；练过但天数不够的说还差几天。 */
const shown = computed(() => Boolean(report.value && !report.value.no_heart_rate_basis && report.value.training_days));
const last = computed(() => report.value?.days[report.value.days.length - 1]);
const weekday = computed(() => displayDateTimeFormatter({ weekday: 'narrow' }));
</script>

<template>
  <section v-if="shown && report" class="effort chart-card wide" :style="{ '--tone': metricColor('training_load') }" aria-labelledby="effort-title">
    <header>
      <div><strong id="effort-title">{{ t.effort }}</strong><small>{{ ready ? t.effortScale : t.effortNeed(report.training_days, report.needed_days) }}</small></div>
      <p v-if="ready && last"><b>{{ formatNumber(last.percent ?? 0) }}<i>%</i></b><small>{{ t.today }}</small></p>
    </header>
    <ol v-if="ready">
      <li v-for="day in report.days" :key="day.date" :class="{ now: day.date === dayKey() }" :title="`${formatDate(day.date, 'auto')} · ${formatNumber(day.percent ?? 0)}%`">
        <span aria-hidden="true"><i :style="{ height: `${day.percent}%` }" /></span>
        <small aria-hidden="true">{{ weekday.format(parseDisplayDate(day.date)) }}</small>
        <span class="sr-only">{{ formatDate(day.date, 'auto') }} {{ formatNumber(day.percent ?? 0) }}%</span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.effort { display: grid; gap: 14px; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
header > div { display: grid; gap: 3px; min-width: 0; }
header strong { color: var(--ink); font-size: var(--fs-md); }
small { color: var(--muted); font-size: var(--fs-xs); }
header p { display: flex; align-items: baseline; gap: 8px; margin: 0; white-space: nowrap; }
header b { color: var(--tone); font-size: 30px; font-weight: 750; font-variant-numeric: tabular-nums; line-height: 1; }
header b i { font-size: .55em; font-style: normal; }
ol { display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
li { position: relative; display: grid; justify-items: center; gap: 6px; min-width: 0; }
li > span:first-child { display: flex; align-items: end; width: 100%; max-width: 34px; height: 96px; overflow: hidden; border-radius: 9px; background: color-mix(in srgb, var(--tone) 11%, transparent); }
li i { width: 100%; border-radius: 9px; background: color-mix(in srgb, var(--tone) 62%, transparent); }
li.now i { background: var(--tone); }
li.now small { color: var(--ink); font-weight: 700; }
</style>
