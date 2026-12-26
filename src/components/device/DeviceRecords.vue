<script setup lang="ts">
/* 设备页右边那张「用它记下的」：四个总数、按周或按月的柱子（运动 / 睡眠可拖着切）、练得最多的几项。 */
import { computed, ref } from 'vue';
import ObjectArt from '../art/ObjectArt.vue';
import SegmentTrack from '../SegmentTrack.vue';
import type { DeviceRecords, RecordBucket } from '../../lib/deviceRecords';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatNumber } from '../../lib/format';
import { workoutLabel } from '../../lib/labels';
import { metricColor } from '../../lib/metricTone';
import { sportArt } from '../../lib/sportArt';
import { useMessages } from '../../i18n';
import { deviceRecordsMessages } from './deviceRecords.i18n';

defineOptions({ name: 'DeviceRecords' });
const props = defineProps<{ records: DeviceRecords }>();
const t = useMessages(deviceRecordsMessages);

const totals = computed(() => [
  { label: t.value.workouts, value: props.records.workouts },
  { label: t.value.hours, value: Math.round(props.records.minutes / 60) },
  { label: t.value.nights, value: props.records.nights },
  { label: t.value.days, value: props.records.days },
].filter((one) => one.value > 0));

type Kind = 'workouts' | 'nights';
const picked = ref<Kind | null>(null);
const both = computed(() => props.records.workouts > 0 && props.records.nights > 0);
const kind = computed<Kind>(() => (both.value && picked.value) || (props.records.workouts ? 'workouts' : 'nights'));
const kinds = computed(() => [{ value: 'workouts' as const, label: t.value.byWorkout }, { value: 'nights' as const, label: t.value.bySleep }]);
const tone = computed(() => metricColor(kind.value === 'workouts' ? 'workout_count' : 'sleep_duration'));

const top = computed(() => Math.max(1, ...props.records.buckets.map((one) => one[kind.value])));
const format = computed(() => displayDateTimeFormatter(props.records.unit === 'month' ? { year: 'numeric', month: 'short' } : { month: 'short', day: 'numeric' }));
const span = (one: RecordBucket) => (props.records.unit === 'month' ? format.value.format(one.start) : `${format.value.format(one.start)} – ${format.value.format(one.end)}`);
const ends = computed(() => {
  const full = displayDateTimeFormatter({ year: 'numeric', month: 'short' });
  const list = props.records.buckets;
  return [full.format(list[0].start), full.format(new Date(props.records.last ?? list[list.length - 1].start))];
});
const hover = ref<number | null>(null);
const said = computed(() => {
  const one = hover.value === null ? null : props.records.buckets[hover.value];
  return one ? `${span(one)} · ${formatNumber(one[kind.value])}` : '';
});
</script>

<template>
  <section class="surface-card records" aria-labelledby="device-records-title">
    <h2 id="device-records-title">{{ t.title }}</h2>
    <dl class="totals">
      <div v-for="one in totals" :key="one.label"><dd>{{ formatNumber(one.value) }}</dd><dt>{{ one.label }}</dt></div>
    </dl>
    <div :class="['detail', { single: !records.sports.length }]">
      <div class="chart">
        <div class="chart-head">
          <h3>{{ records.unit === 'month' ? t.perMonth : t.perWeek }}</h3>
          <span class="said">{{ said }}</span>
          <SegmentTrack v-if="both" compact no-wrap :items="kinds" :model-value="kind" :aria-label="t.title" @update:model-value="picked = $event" />
        </div>
        <div class="bars" role="list" :style="{ '--tone': tone }" @pointerleave="hover = null">
          <span v-for="(one, index) in records.buckets" :key="one.start.getTime()" :class="['bar', { lit: hover === index }]" role="listitem"
            :aria-label="`${span(one)} · ${formatNumber(one[kind])}`" @pointerenter="hover = index">
            <i :style="{ transform: `translateY(${(1 - one[kind] / top) * 100}%)` }"></i>
          </span>
        </div>
        <div class="ends"><span>{{ ends[0] }}</span><span v-if="ends[1] !== ends[0]">{{ ends[1] }}</span></div>
      </div>
      <div v-if="records.sports.length" class="sports">
        <h3>{{ t.sports }}</h3>
        <ul>
          <li v-for="one in records.sports.slice(0, 6)" :key="one.type">
            <ObjectArt :name="sportArt(one.type)" :size="56" flat />
            <b>{{ formatNumber(one.count) }}</b>
            <span>{{ workoutLabel(one.type) }}</span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.records { display: flex; min-width: 0; flex-direction: column; gap: 18px; padding: 20px 24px 22px; border: 1px solid var(--mat-line); border-radius: var(--radius-lg); background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
h2, h3, dl, dd, ul { margin: 0; }
h2 { color: var(--ink); font-size: var(--fs-lg); font-weight: 600; }
h3 { color: var(--ink); font-size: var(--fs-md); font-weight: 600; }
.totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 12px 20px; }
.totals dd { color: var(--ink); font-size: 34px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.15; }
.totals dt { color: var(--muted); font-size: var(--fs-sm); }
.detail { display: grid; flex: 1; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 20px 32px; }
.detail.single { grid-template-columns: minmax(0, 1fr); }
.chart { display: flex; min-width: 0; flex-direction: column; gap: 10px; }
.chart-head { display: flex; flex-wrap: wrap; min-height: 36px; align-items: center; gap: 4px 12px; }
.said { flex: 1; min-width: 0; color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.bars { display: flex; flex: 1; min-height: 150px; justify-content: space-between; gap: clamp(2px, .5vw, 7px); }
/* 柱子整根往下藏、由外框裁掉：只动 transform，圆头不会被压扁。 */
.bar { flex: 1 1 0; min-width: 2px; max-width: 30px; overflow: hidden; border-radius: 4px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.bar i { display: block; height: 100%; border-radius: 4px; background: var(--tone); transition: transform 520ms cubic-bezier(.3, .7, .2, 1), background-color 300ms ease; }
.bar.lit { background: color-mix(in srgb, var(--ink) 12%, transparent); }
.ends { display: flex; justify-content: space-between; color: var(--muted); font-size: var(--fs-xs); }
.sports { min-width: 0; }
.sports h3 { display: flex; min-height: 36px; align-items: center; }
.sports ul { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px 4px; padding: 8px 0 0; list-style: none; }
.sports li { display: grid; min-width: 0; align-content: start; justify-items: center; text-align: center; }
.sports b { margin-top: 6px; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
.sports span { max-width: 100%; color: var(--muted); font-size: var(--fs-xs); hyphens: auto; overflow-wrap: break-word; }
/* 右边不够宽：练得最多的移到柱子下面，一行排完，长单词不被拆开。 */
@container device-side (max-width: 940px) {
  .detail { grid-template-columns: minmax(0, 1fr); }
  .sports ul { grid-template-columns: repeat(6, auto); padding-top: 0; }
}
@container device-side (max-width: 640px) { .sports ul { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
