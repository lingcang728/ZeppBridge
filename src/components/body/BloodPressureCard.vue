<script setup lang="ts">
/**
 * 血压：高压、低压和测量时的脉搏原来各占一张卡，可它们是同一次测出来的。并成一张：大数字写「111 / 74」，
 * 一天一根从低压到高压的淡色圆条，两头各一个点（和血氧同一种画法），两个点的颜色和读数下面的图例一致。
 */
import { computed } from 'vue';
import MetricTrendCard from '../MetricTrendCard.vue';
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
  { series: props.systolic, label: t.value.systolicShort, unit: 'mmHg' },
  { series: props.diastolic, label: t.value.diastolicShort, unit: 'mmHg' },
  ...(props.pulse ? [{ series: props.pulse, label: t.value.pulseShort, unit: 'bpm' }] : []),
]);
</script>

<template>
  <MetricTrendCard
    :label="t.bloodPressureLabel"
    info="blood_pressure"
    :info-members="parts.map((part) => part.series.metric)"
    :series="systolic"
    :low="diastolic"
    :color="metricColor('blood_pressure_systolic')"
    :low-color="metricColor('blood_pressure_diastolic')"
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
      <span class="end"><i :style="{ background: metricColor('blood_pressure_systolic') }" />{{ t.systolicShort }}</span><span class="end"><i :style="{ background: metricColor('blood_pressure_diastolic') }" />{{ t.diastolicShort }}</span>
      <BaselineTag v-for="part in parts" :key="part.series.metric" :metric="part.series.metric" :label="part.label" :format="write" :unit="part.unit" />
    </template>
  </MetricTrendCard>
</template>

<style scoped>
strong i { margin: 0 .16em; color: var(--subtle); font-style: normal; font-weight: 400; }
.pulse { margin-left: 4px; font-variant-numeric: tabular-nums; }
.end { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-sm); }
.end i { width: 9px; height: 9px; border-radius: 50%; }
</style>
