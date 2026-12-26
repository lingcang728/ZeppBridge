<script setup lang="ts">
/**
 * 长期有氧效率（米/每拍）：只画原始实测值，不用黑盒公式改写曲线；
 * 散点按实测温湿体感着色（凉爽 / 适中 / 湿热）；指针吸到最近的一次，点一下打开那次运动。
 */
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import SwapChart from '../SwapChart.vue';
import MetricInfoButton from '../MetricInfoButton.vue';
import { chartPalette } from '../../lib/echartsSetup';
import { armPageMorph } from '../../composables/usePageMorph';
import { useQueuedOption } from '../../composables/useQueuedOption';
import { formatDistance } from '../../lib/format';
import { formatPaceSeconds } from '../../lib/metricSeries';
import { paceUnitLabel, temperatureUnitLabel, toTemperature } from '../../lib/units';
import { intlLocale } from '../../i18n';
import type { AerobicEfficiencyPoint, AerobicEfficiencySeries, ThermalComfort } from '../../lib/trainingSignals';
import { useTrainingSignalsText } from './trainingSignals.i18n';

const props = defineProps<{
  efficiency: AerobicEfficiencySeries;
}>();

const router = useRouter();
const t = useTrainingSignalsText();
const cardEl = ref<HTMLElement | null>(null);

const comfortColor = (comfort: ThermalComfort): string => {
  const s = chartPalette.value.series;
  if (comfort === 'cool') return s.pace;
  if (comfort === 'mild') return s.training;
  if (comfort === 'humidHot') return s.heart;
  return chartPalette.value.axis;
};

const noon = (date: string) => new Date(`${date}T12:00:00`).getTime();
const shortDay = (at: number) =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(at);
const fullDay = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(noon(date));

const fmtTemp = (c: number) => `${Math.round(toTemperature(c) ?? c)}${temperatureUnitLabel()}`;

const deltaText = computed(() => {
  const d = props.efficiency.delta30d;
  if (d == null || Math.abs(d) < 0.005) return null;
  const sign = d > 0 ? '+' : '−';
  return {
    text: `${sign}${Math.abs(d).toFixed(2)}`,
    positive: d > 0,
  };
});

const hasWeather = computed(() => props.efficiency.points.some((p) => p.comfort !== 'unknown'));

const legendItems = computed(() => {
  const present = new Set(props.efficiency.points.map((p) => p.comfort));
  const items: Array<{ key: ThermalComfort; label: string; color: string }> = [
    { key: 'cool', label: t.value.comfortCool, color: comfortColor('cool') },
    { key: 'mild', label: t.value.comfortMild, color: comfortColor('mild') },
    { key: 'humidHot', label: t.value.comfortHumidHot, color: comfortColor('humidHot') },
  ];
  return items.filter((item) => present.has(item.key));
});

const chartOption = computed(() => {
  const pts = props.efficiency.points;
  if (pts.length < 3) return null;
  const palette = chartPalette.value;
  // 一天跑了几次只取最后一次的趋势值，线不在同一天上下折。
  const trendData = [...new Map(pts.map((p) => [noon(p.date), p.trend]))];
  // 两端各让出一点，头尾两次不压在纵轴的刻度字上。
  const pad = (noon(pts[pts.length - 1].date) - noon(pts[0].date)) * 0.015;
  const scatterData = pts.map((p) => ({
    value: [noon(p.date), p.ef],
    point: p,
    itemStyle: {
      color: comfortColor(p.comfort),
      borderColor: palette.surface,
      borderWidth: 1.5,
      opacity: 0.55,
    },
  }));

  return {
    animation: false,
    grid: { left: 8, right: 14, top: 18, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'item',
      formatter: (params: { data?: { point?: AerobicEfficiencyPoint } }) => {
        const p = params?.data?.point;
        if (!p) return '';
        const dot = comfortColor(p.comfort);
        const weather = p.tempC != null ? ` · ${fmtTemp(p.tempC)}` : '';
        return `<div style="display:grid;gap:2px;white-space:nowrap">`
          + `<span><b style="color:${dot}">${p.ef.toFixed(2)}</b> ${t.value.efUnit}</span>`
          + `<span style="opacity:.72">${fullDay(p.date)}${weather}</span>`
          + `<span style="opacity:.72">${formatDistance(p.distanceM)} · ${formatPaceSeconds(p.paceSecPerKm)} ${paceUnitLabel()} · ${p.avgHr} bpm</span>`
          + `</div>`;
      },
    },
    xAxis: {
      type: 'time',
      min: noon(pts[0].date) - pad,
      max: noon(pts[pts.length - 1].date) + pad,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 12,
        hideOverlap: true,
        formatter: (value: number) => shortDay(value),
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      splitNumber: 3,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 12,
        formatter: (value: number) => value.toFixed(2),
      },
      splitLine: { show: true, lineStyle: { color: palette.gridSoft, type: 'dashed' } },
    },
    series: [
      {
        name: t.value.efTrend,
        type: 'line',
        data: trendData,
        smooth: 0.35,
        showSymbol: false,
        lineStyle: {
          width: 3,
          color: palette.series.stride,
          cap: 'round',
        },
        itemStyle: { color: palette.series.stride },
        // 和别的趋势图一样，线下一层往下淡掉的光。
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${palette.series.stride}38` }, { offset: 1, color: `${palette.series.stride}00` }] } },
        z: 5,
      },
      {
        name: t.value.efTitle,
        type: 'scatter',
        data: scatterData,
        symbolSize: pts.length > 50 ? 8 : 10,
        z: 4,
      },
    ],
  };
});

const shownOption = useQueuedOption(chartOption);

const onChartClick = (params: { data?: unknown }) => {
  const data = params?.data;
  const point = data && typeof data === 'object' && 'point' in data ? (data as { point?: AerobicEfficiencyPoint }).point : null;
  if (point?.workoutId) {
    const path = `/workouts/${point.workoutId}`;
    armPageMorph(cardEl.value, path);
    void router.push(path);
  }
};
</script>

<template>
  <section ref="cardEl" class="chart-card wide ef-card" :aria-label="t.efTitle">
    <header class="ef-head">
      <div class="ef-title-group">
        <strong class="ef-title">{{ t.efTitle }}<MetricInfoButton metric="aerobic_efficiency" :label="t.efTitle" /></strong>
        <div v-if="hasWeather && legendItems.length" class="ef-legend">
          <span v-for="item in legendItems" :key="item.key" class="ef-chip">
            <i :style="{ background: item.color }" aria-hidden="true" />{{ item.label }}
          </span>
        </div>
      </div>
      <div v-if="efficiency.latest" class="ef-latest">
        <b>{{ efficiency.latest.ef.toFixed(2) }}</b>
        <small>{{ t.efUnit }}</small>
        <span v-if="deltaText" :class="['ef-delta', deltaText.positive ? 'is-up' : 'is-down']">
          {{ t.efDelta30d(deltaText.text) }}
        </span>
      </div>
    </header>
    <SwapChart
      v-if="shownOption"
      class="ef-chart"
      :option="shownOption"
      :aria-label="t.efChartAria"
      @click="onChartClick"
    />
    <p v-else class="ef-empty">{{ t.efEmpty }}</p>
  </section>
</template>

<style scoped>
.ef-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 20px 24px 18px;
  border-radius: var(--radius-lg);
  background: var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
}
.ef-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 4px;
}
.ef-title-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  min-width: 0;
}
.ef-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
  font-size: var(--fs-md);
  font-weight: 700;
}
.ef-legend { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.ef-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: var(--fs-xs);
  white-space: nowrap;
}
.ef-chip i { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.ef-latest {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
}
.ef-latest b {
  color: var(--ink);
  font-family: var(--font-num);
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}
.ef-latest small { color: var(--subtle); font-size: var(--fs-xs); }
.ef-delta {
  margin-left: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: var(--fs-2xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.ef-delta.is-up {
  background: color-mix(in srgb, var(--training) 14%, transparent);
  color: var(--training);
}
.ef-delta.is-down {
  background: color-mix(in srgb, var(--warning) 14%, transparent);
  color: var(--warning);
}
.ef-chart { width: 100%; height: 220px; margin-top: 4px; }
.ef-empty {
  display: flex;
  align-items: center;
  min-height: 140px;
  margin: 0;
  color: var(--subtle);
  font-size: var(--fs-sm);
}
@media (max-width: 720px) {
  .ef-card { padding: var(--space-4); }
}
</style>
