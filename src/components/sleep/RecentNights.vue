<script setup lang="ts">
/* 最近几晚：一晚一条，都摆在同一把钟点尺上，几点睡、几点醒、中间怎么过的一眼对齐；颜色就是上面分期图的颜色。
   点哪一条就看哪一晚（换的过程在 composables/useNightSwap.ts）。列表里的记录不带分期片，逐晚另读。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DurationText from '../DurationText.vue';
import { localDay } from '../../lib/album/album';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatDate, formatDuration, formatTimeWithPeriod } from '../../lib/format';
import { afterMotion } from '../../lib/motion/budget';
import { pageQuery } from '../../lib/pageQueries';
import { cached } from '../../lib/readCache';
import type { SleepSession, SleepStageSlice } from '../../types';

const props = defineProps<{ nights: SleepSession[]; current: string }>();
const emit = defineEmits<{ pick: [id: string] }>();
const HOUR = 3_600_000;

/** 同一天醒来有几段时只取最长的那段，小睡不占一条；最近的在最上面。 */
const shown = computed(() => {
  const byDay = new Map<string, SleepSession>();
  for (const night of props.nights) {
    const day = localDay(night.end_time);
    const had = byDay.get(day);
    if ((night.duration_minutes ?? 0) >= 180 && (!had || had.duration_minutes < night.duration_minutes)) byDay.set(day, night);
  }
  const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  // 只到最近七天：缺了几晚也不往前补，免得同一个星期几出现两次。
  if (!days.length) return [];
  const oldest = new Date(`${days[0]![0]}T12:00:00`);
  oldest.setDate(oldest.getDate() - 6);
  return days.filter(([day]) => day >= localDay(oldest.toISOString())).map(([, night]) => night);
});
const slices = ref<Record<string, SleepStageSlice[]>>({});
let gone = false;
const read = async () => {
  const found = await Promise.all(shown.value.map(async (night) => [night.sleep_id, (await cached(pageQuery.sleepDetail(night.sleep_id)).catch(() => null))?.stages ?? []] as const));
  if (!gone) slices.value = Object.fromEntries(found);
};
onMounted(() => watch(shown, () => afterMotion(() => { if (!gone) void read(); }), { immediate: true }));
onBeforeUnmount(() => { gone = true; });

/** 从醒来那天的零点数起，几点睡、几点醒；头天晚上是负数。 */
const midnight = (night: SleepSession) => { const day = new Date(night.end_time); day.setHours(0, 0, 0, 0); return day.getTime(); };
const ruler = computed(() => {
  const from = Math.floor(Math.min(...shown.value.map((night) => (new Date(night.start_time).getTime() - midnight(night)) / HOUR)));
  const to = Math.ceil(Math.max(...shown.value.map((night) => (new Date(night.end_time).getTime() - midnight(night)) / HOUR)));
  return { from, span: Math.max(1, to - from) };
});
const place = (from: number, to: number) => ({ left: `${(((from - ruler.value.from) / ruler.value.span) * 100).toFixed(3)}%`, width: `${(((to - from) / ruler.value.span) * 100).toFixed(3)}%` });
const ticks = computed(() => {
  const { from, span } = ruler.value;
  const base = new Date(2026, 0, 5).getTime();
  return Array.from({ length: span + 1 }, (_, index) => from + index)
    .filter((hour) => hour % 2 === 0 && hour > from && hour < from + span)
    .map((hour) => ({ hour, left: `${(((hour - from) / span) * 100).toFixed(3)}%`, text: formatTimeWithPeriod(base + hour * HOUR) }));
});
const rows = computed(() => {
  const weekday = displayDateTimeFormatter({ weekday: 'short' });
  return shown.value.map((night) => {
    const zero = midnight(night), start = new Date(night.start_time).getTime(), end = new Date(night.end_time).getTime();
    const pieces = (slices.value[night.sleep_id] ?? []).flatMap((slice) => {
      const from = Math.max(start, new Date(slice.start_time).getTime()), to = Math.min(end, new Date(slice.end_time).getTime());
      return to > from ? [{ key: from, stage: slice.stage, left: `${(((from - start) / (end - start)) * 100).toFixed(3)}%`, width: `${(((to - from) / (end - start)) * 100).toFixed(3)}%` }] : [];
    });
    return {
      id: night.sleep_id, minutes: night.duration_minutes, day: weekday.format(new Date(night.start_time)), pieces,
      box: place((start - zero) / HOUR, (end - zero) / HOUR),
      label: `${formatDate(night.start_time)} · ${formatTimeWithPeriod(night.start_time)} – ${formatTimeWithPeriod(night.end_time)} · ${formatDuration(night.duration_minutes)}`,
    };
  });
});

/** 选中的底色是一整块，换一晚时滑过去；这一晚不在列表里（小睡）就不画。 */
const at = computed(() => rows.value.findIndex((row) => row.id === props.current));
</script>

<template>
  <div class="nights">
    <span v-if="at >= 0" class="glow" :style="{ translate: `0 ${at * 100}%` }" aria-hidden="true" />
    <button v-for="row in rows" :key="row.id" type="button" :class="['night', { on: row.id === current }]" :aria-label="row.label" :aria-current="row.id === current || undefined" @click="emit('pick', row.id)">
      <b>{{ row.day }}</b>
      <span class="track">
        <span class="ribbon" :style="row.box"><i v-for="piece in row.pieces" :key="piece.key" :class="piece.stage" :style="{ left: piece.left, width: `calc(${piece.width} + .6px)` }" /></span>
      </span>
      <DurationText class="long" :minutes="row.minutes" />
    </button>
    <div class="ruler" aria-hidden="true"><span><small v-for="tick in ticks" :key="tick.hour" :style="{ left: tick.left }">{{ tick.text }}</small></span></div>
  </div>
</template>

<style scoped>
.nights { position: relative; display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; margin: 8px -10px 0; }
.night, .ruler { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; column-gap: 18px; align-items: center; }
.glow { position: absolute; inset: 0; grid-area: 1 / 1 / 2 / -1; border-radius: 12px; background: var(--mat-inset); pointer-events: none; transition: translate 320ms var(--ease-out); }
.night { position: relative; min-height: 40px; padding: 0 10px; border: 0; border-radius: 12px; background: none; color: var(--subtle); font: inherit; cursor: pointer; transition: color .2s ease; }
.night b { font-size: var(--fs-sm); font-weight: 600; text-align: start; white-space: nowrap; }
.track { position: relative; height: 16px; }
.ribbon { position: absolute; top: 0; bottom: 0; overflow: hidden; border-radius: 5px; background: color-mix(in srgb, var(--sleep-light) 40%, transparent); opacity: .42; transition: opacity .2s ease; }
.ribbon i { position: absolute; top: 0; bottom: 0; }
.deep { background: var(--sleep-deep); }
.light { background: var(--sleep-light); }
.rem { background: var(--sleep-rem); }
.awake { background: var(--sleep-awake); }
.long { font-size: var(--fs-md); font-weight: 650; font-variant-numeric: tabular-nums; text-align: end; white-space: nowrap; }
/* 单位跟着放大些，不然十来个像素读不清。 */
.long :deep(small) { font-size: .74em; }
.night:hover { color: var(--ink); }
.night:hover .ribbon { opacity: .8; }
.night.on { color: var(--ink); cursor: default; }
.night.on .ribbon { opacity: 1; }
.night:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.ruler { padding: 0 10px; }
.ruler span { position: relative; grid-column: 2; height: 24px; }
.ruler small { position: absolute; top: 6px; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; line-height: 1.2; white-space: nowrap; transform: translateX(-50%); }
@media (max-width: 760px) { .night, .ruler { column-gap: 10px; } .ruler small:nth-child(even) { display: none; } }
@media (prefers-reduced-motion: reduce) { .night, .ribbon, .glow { transition: none; } }
</style>
