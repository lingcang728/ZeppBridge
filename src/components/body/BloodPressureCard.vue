<script setup lang="ts">
/**
 * 血压：高压、低压和测量时的脉搏原来各占一张卡，可它们是同一次测出来的。并成一张：大数字写「111 / 74」，
 * 一天一根从低压到高压的胶囊，三项各自的说明「?」跟在下面各自的平均后面。
 */
import { computed } from 'vue';
import MetricTrendCard from '../MetricTrendCard.vue';
import MetricInfoButton from '../MetricInfoButton.vue';
import BaselineTag from '../ask/BaselineTag.vue';
import { formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { MetricSeries } from '../../types';
import { useMessages } from '../../i18n';
import { bodyStatusMessages } from '../../views/BodyStatus.i18n';

const props = defineProps<{ systolic: MetricSeries; diastolic: MetricSeries; pulse: MetricSeries | null }>();
const t = useMessages(bodyStatusMessages);
const write = (value: number | null | undefined) => (typeof value === 'number' ? formatNumber(Math.round(value)) : '—');
/** 三个读数取同一天的：低压、脉搏不拿别的日子的来凑。 */
const latest = computed(() => {
  const day = props.systolic.latest;
  const on = (series: MetricSeries | null) => series?.points.find((point) => point.date === day?.date)?.value;
  return { high: day?.value, low: on(props.diastolic), pulse: on(props.pulse) };
});
const parts = computed(() => [
  { series: props.systolic, label: t.value.systolicShort, about: t.value.systolicLabel, unit: 'mmHg' },
  { series: props.diastolic, label: t.value.diastolicShort, about: t.value.diastolicLabel, unit: 'mmHg' },
  ...(props.pulse ? [{ series: props.pulse, label: t.value.pulseShort, about: t.value.bloodPressurePulseLabel, unit: 'bpm' }] : []),
]);
</script>

<template>
  <MetricTrendCard
    :label="t.bloodPressureLabel"
    :series="systolic"
    :low="diastolic"
    :color="metricColor('blood_pressure_systolic')"
    unit="mmHg"
    calendar-axis
    quiet-epochs
    focus-keys="blood_pressure_diastolic blood_pressure_pulse"
  >
    <template #latest>
      <strong>{{ write(latest.high) }}<i>/</i>{{ write(latest.low) }}</strong><small>mmHg</small>
      <small v-if="latest.pulse !== undefined" class="pulse">{{ t.pulseShort }} {{ write(latest.pulse) }}</small>
    </template>
    <template #meta>
      <BaselineTag v-for="part in parts" :key="part.series.metric" :metric="part.series.metric" :label="part.label" :format="write" :unit="part.unit" />
    </template>
    <template #stats>
      <dl class="bp-stats">
        <div v-for="part in parts" :key="part.series.metric">
          <dt>{{ part.label }}<MetricInfoButton :metric="part.series.metric" :label="part.about" /></dt>
          <dd><small>{{ t.statAverage }}</small>{{ write(part.series.average) }}</dd>
        </div>
      </dl>
    </template>
  </MetricTrendCard>
</template>

<style scoped>
strong i { margin: 0 .16em; color: var(--subtle); font-style: normal; font-weight: 400; }
.pulse { margin-left: 4px; font-variant-numeric: tabular-nums; }
.bp-stats { display: flex; flex-wrap: wrap; gap: 2px 20px; align-self: start; margin: 0; padding-top: var(--space-2); border-top: 1px solid var(--line); }
.bp-stats > div { display: flex; align-items: center; gap: 4px; }
.bp-stats dt { display: flex; align-items: center; gap: 2px; color: var(--subtle); font-size: var(--fs-xs); white-space: nowrap; }
.bp-stats dt :deep(.metric-info) { width: 24px; height: 24px; }
.bp-stats dt :deep(.metric-info:not(:hover, .open, [aria-expanded='true'])) { background: none; box-shadow: none; }
.bp-stats dd { margin: 0; color: var(--ink); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; white-space: nowrap; }
.bp-stats dd small { margin-right: 4px; color: var(--subtle); font-size: var(--fs-2xs); }
</style>
