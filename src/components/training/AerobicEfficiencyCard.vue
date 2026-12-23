<script setup lang="ts">
/**
 * 长期有氧效率（米/每拍）：只画原始实测值，不用黑盒公式改写曲线；
 * 散点按实测温湿体感着色（凉爽 / 适中 / 湿热），悬停列出温度与露点，点击散点跳到该次运动详情。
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

const shortDay = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(`${date}T12:00:00`));
const fullDay = (date: string) =>
  new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00`));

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
  const trendData = pts.map((p) => [p.date, p.trend]);
  const scatterData = pts.map((p) => ({
    value: [p.date, p.ef],
    point: p,
    itemStyle: {
      color: comfortColor(p.comfort),
      borderColor: palette.surface,
      borderWidth: 1.5,
      opacity: 0.92,
    },
  }));

  return {
    animation: false,
    grid: { left: 8, right: 14, top: 18, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'item',
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: palette.tooltipText, fontSize: 13 },
      extraCssText: 'border-radius:12px;box-shadow:0 10px 28px rgb(var(--drop) / calc(.18 * var(--drop-k)));-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);',
      formatter: (params: { data?: { point?: AerobicEfficiencyPoint } }) => {
        const p = params?.data?.point;
        if (!p) return '';
        const dot = comfortColor(p.comfort);
        const weatherRow = p.tempC != null
          ? `<div style="opacity:.78;font-size:12px">${t.value.tipWeather} ${fmtTemp(p.tempC)}${p.dewPointC != null ? ` · ${t.value.tipDew(fmtTemp(p.dewPointC))}` : ''}</div>`
          : '';
        return `<div style="display:grid;gap:3px;white-space:nowrap">`
          + `<span style="opacity:.65;font-size:11.5px">${fullDay(p.date)}${p.title ? ` · ${p.title}` : ''}</span>`
          + `<div style="display:flex;align-items:baseline;gap:6px">`
          + `<span style="width:7px;height:7px;border-radius:50%;background:${dot}"></span>`
          + `<b style="font-size:15px;font-weight:650;font-variant-numeric:tabular-nums">${p.ef.toFixed(2)}</b>`
          + `<span style="opacity:.65;font-size:12px">${t.value.efUnit}</span>`
          + `</div>`
          + `<div style="opacity:.78;font-size:12px;font-variant-numeric:tabular-nums">${formatDistance(p.distanceM)} · ${formatPaceSeconds(p.paceSecPerKm)} ${paceUnitLabel()} · ${p.avgHr} bpm</div>`
          + weatherRow
          + `</div>`;
      },
    },
    xAxis: {
      type: 'time',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 12,
        hideOverlap: true,
        formatter: (value: number) => shortDay(new Date(value).toISOString().slice(0, 10)),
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
        silent: true,
        lineStyle: {
          width: 2,
          color: palette.axis,
          opacity: 0.65,
        },
        z: 2,
      },
      {
        name: t.value.efTitle,
        type: 'scatter',
        data: scatterData,
        symbolSize: pts.length > 50 ? 8 : 10,
        emphasis: { scale: 1.4 },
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
