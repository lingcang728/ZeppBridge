<script setup lang="ts">
/**
 * 每小时步数。后端以旧通道的逐分钟记录为主（按小时加总，和当天总步数对得上），官方授权的
 * 按小时汇总只补旧通道没有的日子。跟着页面顶上的 7 天 / 1 个月 / 6 个月走：
 *
 *   - 一段日子是一座山（7 天时一天一座，一个月一周一座，再长一个月一座）：最近的在最前面，越早越远；
 *     点右边的日期，绿色就一层层走到那座山。山高就是步数，画法见 lib/stepRidges.ts；
 *   - 最高的三个山头写着步数，指针指到哪个小时就只写那一小时的；左上角的合计不跟着指针变。
 *   - 夜里几乎不走的那几个小时不画（hourWindow），不留一大片空白；合计照样算全天。
 *
 * 官方只回「有步数的小时」：没回的小时按没有记录处理，不写 0（规则见 lib/hourlySteps.ts）。
 * 山等页面展开完了再长出来。
 * 一次取最长那档（6 个月），换范围只在本地重排，不再每切一次查一次库。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { isDesktop } from '../../lib/bridge';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { formatNumber } from '../../lib/format';
import { averageRow, hourRows, hourWindow, rangeBounds, type HourRow, type HourSpan } from '../../lib/hourlySteps';
import { SERIES_FETCH_DAYS } from '../../lib/metricSeries';
import { afterMotion } from '../../lib/motion/budget';
import { pageQuery } from '../../lib/pageQueries';
import { cached, peek } from '../../lib/readCache';
import type { HourlySteps } from '../../types';
import { useMessages } from '../../i18n';
import RollingNumber from '../RollingNumber.vue';
import StepRidges from '../charts/StepRidges.vue';
import { hourlyStepsMessages as messages } from './HourlyStepsCard.i18n';

const props = defineProps<{ days: number }>();

const t = useMessages(messages);

const rows = ref<HourlySteps[]>([]);
const failed = ref(false);
const loaded = ref(false);
/** 点中的那一段（按它的首日认）；null = 最近有记录的那一段。 */
const picked = ref<string | null>(null);

const queryFor = () => pageQuery.hourlySteps(Math.max(SERIES_FETCH_DAYS, props.days));
const preloaded = isDesktop() ? peek(queryFor()) : null;
if (preloaded) {
  rows.value = preloaded.value;
  loaded.value = true;
}

const bounds = computed(() => rangeBounds(props.days));
/* 行数始终在个位数：7 天一天一行，一个月一周一行，再长一个月一行。 */
const span = computed<HourSpan>(() => (props.days <= 14 ? 'day' : props.days <= 62 ? 'week' : 'month'));

let seq = 0;
const load = async () => {
  if (!isDesktop()) return;
  const mine = ++seq;
  try {
    const next = await cached(queryFor());
    if (mine !== seq) return;
    rows.value = next;
    failed.value = false;
  } catch {
    if (mine !== seq) return;
    // 已经画着的热力图保留；只有本来就没有数据时才换成「读不出来」。
    failed.value = rows.value.length === 0;
  } finally {
    if (mine === seq) loaded.value = true;
  }
};
onMounted(() => {
  if (preloaded) afterMotion(() => { void load(); });
  else void load();
});
watch(() => props.days, () => { picked.value = null; hovered.value = null; });
useRevisionReload(() => { void load(); });

const heat = computed(() => hourRows(rows.value, bounds.value.start, bounds.value.end, span.value));
const layer = computed(() => { const at = heat.value.findIndex((row) => row.start === picked.value && row.covered); return Math.max(0, at >= 0 ? at : heat.value.findIndex((row) => row.covered)); });
const shown = computed<HourRow | undefined>(() => heat.value[layer.value]);
/** 一座山是单独一天：写的是那天的实数；否则是日均。 */
const shownIsDay = computed(() => span.value === 'day');

const total = computed(() => (shown.value?.cells ?? []).reduce<number>((sum, cell) => sum + (cell ?? 0), 0));
/** 画哪几个小时：平时那一段按读到的全部日子算，换范围、点某一行都不变，山不会横着跳。 */
const hours = computed(() => hourWindow(averageRow(rows.value, rangeBounds(SERIES_FETCH_DAYS).start, bounds.value.end).cells, heat.value));
const ridges = computed(() => heat.value.map((row) => ({ key: row.start, cells: hours.value.map((hour) => row.cells[hour] ?? null) })));

const dayFormat = computed(() => displayDateTimeFormatter({ month: 'numeric', day: 'numeric' }));
const weekdayFormat = computed(() => displayDateTimeFormatter({ weekday: 'short' }));
const monthFormat = computed(() => displayDateTimeFormatter({ month: 'short' }));
const rowLabel = (row: HourRow) => {
  const start = parseDisplayDate(row.start);
  if (span.value === 'day') return weekdayFormat.value.format(start);
  if (span.value === 'month') return monthFormat.value.format(start);
  return `${dayFormat.value.format(start)} – ${dayFormat.value.format(parseDisplayDate(row.end))}`;
};
const shownNote = computed(() => {
  const row = shown.value;
  if (!row) return '';
  return shownIsDay.value ? t.value.dayNote(rowLabel(row)) : t.value.weekNote(rowLabel(row), row.covered);
});
const format = (value: number) => formatNumber(Math.round(value));
const barText = (hour: number) => {
  const steps = shown.value?.cells[hour] ?? null;
  if (steps === null) return t.value.noRecord(hour);
  return shownIsDay.value ? t.value.barTitle(hour, format(steps)) : t.value.averageBarTitle(hour, format(steps));
};

/** 指针指着第几个小时（画出来的那几个里数）。 */
const hovered = ref<number | null>(null);
const pick = (row: HourRow) => { if (row.covered) picked.value = row.start; };
</script>

<template>
  <section class="hourly-card" :aria-label="t.title">
    <header>
      <strong>{{ t.title }}</strong>
      <p v-if="shown" class="hourly-total" :title="shownNote"><small>{{ shownIsDay ? rowLabel(shown) : t.dailyAverage }}</small><RollingNumber :value="format(total)" /><small>{{ t.stepsUnit }}</small></p>
    </header>
    <p v-if="failed" class="hourly-empty" role="alert">{{ t.failed }}</p>
    <p v-else-if="loaded && !rows.length" class="hourly-empty">{{ t.empty }}</p>
    <div v-else-if="rows.length" class="hourly-body">
      <div class="hourly-chart">
        <StepRidges v-model:hovered="hovered" class="hourly-ridges" :ridges="ridges" :layer="layer">
          <small v-for="(hour, index) in hours" :key="hour" :class="['tick', { on: hovered === index }]" aria-hidden="true"><template v-if="hour % 3 === 0">{{ hour }}</template></small>
        </StepRidges>
        <ul class="sr-only"><li v-for="hour in hours" :key="hour">{{ barText(hour) }}</li></ul>
      </div>
      <div class="hourly-spans" role="group" :aria-label="t.heatAria" :style="{ '--count': heat.length, '--at': layer }">
        <i aria-hidden="true" />
        <button v-for="row in heat" :key="row.start" type="button" :disabled="!row.covered" :aria-pressed="row === shown" :aria-label="row.covered ? t.pickRow(rowLabel(row)) : t.noRow(rowLabel(row))" @click="pick(row)">{{ rowLabel(row) }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hourly-card { position: relative; display: grid; gap: 14px; padding: 16px 16px 14px 20px; border-radius: var(--radius-lg); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; min-height: 32px; }
header strong { font-size: var(--fs-md); }
.hourly-total { display: flex; align-items: baseline; gap: 6px; margin: 0; color: var(--ink); font-family: var(--font-num); font-size: 26px; font-weight: 700; line-height: 1; }
.hourly-total small { color: var(--muted); font: 500 var(--fs-sm) var(--font-sans); }
.hourly-empty { margin: 0; padding: 22px 0; color: var(--muted); font-size: var(--fs-xs); text-align: center; }

.hourly-body { display: grid; grid-template-columns: minmax(0, 1fr) max-content; gap: 12px 20px; }
.hourly-chart { position: relative; min-width: 0; }
.hourly-ridges { height: 283px; }
.tick { display: grid; place-items: center; height: 28px; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; line-height: 1; transition: color .2s ease; }
.tick.on { color: var(--ink); }

.hourly-spans { position: relative; display: grid; grid-template-rows: repeat(var(--count), minmax(0, 1fr)); height: 254px; }
.hourly-spans i { position: absolute; inset: 0 0 auto; height: calc(100% / var(--count)); border-radius: 14px; background: color-mix(in srgb, var(--ink) 8%, transparent); transform: translateY(calc(var(--at) * 100%)); transition: transform .5s cubic-bezier(.25, .9, .3, 1); }
.hourly-spans button { position: relative; min-width: 92px; padding: 0 18px; border: 0; border-radius: 14px; background: none; color: var(--subtle); font: 500 var(--fs-xs) var(--font-sans); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; transition: color .25s ease; }
.hourly-spans button:is(:hover, [aria-pressed='true']):not(:disabled) { color: var(--ink); }
.hourly-spans button:disabled { cursor: default; opacity: .45; }
.hourly-spans button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
@media (max-width: 760px) {
  .hourly-body { grid-template-columns: minmax(0, 1fr); }
  .hourly-spans { display: flex; flex-wrap: wrap; height: auto; }
  .hourly-spans i { display: none; }
  .hourly-spans button { min-width: 0; min-height: 34px; padding: 0 12px; }
  .hourly-spans button[aria-pressed='true'] { background: color-mix(in srgb, var(--ink) 8%, transparent); }
}
@media (prefers-reduced-motion: reduce) { .hourly-spans i { transition: none; } }
</style>
