<script setup lang="ts">
/**
 * 「同一课程」卡：同课程名历次训练的快段均速与恢复心率回落。
 * 改用全站统一的 ECharts（VChart + chartPalette），宽屏双列并排，悬停展示毛玻璃读数，
 * 点击任意历史数据点直接跳转到对应训练详情。
 */
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import GlyphTile from '../GlyphTile.vue';
import type { CourseSession } from '../../types';
import { CHART_THEME, VChart, chartPalette } from '../../lib/echartsSetup';
import { paceSecondsPerBigUnit, paceUnitLabel } from '../../lib/units';
import { intlLocale } from '../../i18n';
import { useSegmentsText } from './segments.i18n';
import { useCompareText } from './compare.i18n';

const props = defineProps<{ sessions: CourseSession[]; workoutId: string }>();
const emit = defineEmits<{ compare: [workoutId: string, origin?: HTMLElement | null] }>();
const router = useRouter();
const t = useSegmentsText();
const ct = useCompareText();

const dayShort = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));
const dayFull = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso));
const formatAxisPace = (secondsPerBigUnit: number) => {
  const total = Math.round(secondsPerBigUnit);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

interface CourseChart {
  key: string;
  title: string;
  currentText: string;
  tone: string;
  ids: string[];
  option: Record<string, unknown>;
}

const buildChart = (
  key: string,
  title: string,
  tone: string,
  extract: (session: CourseSession) => number | undefined,
  formatValue: (value: number) => string,
  unit: string,
  inverse: boolean,
): CourseChart | null => {
  const rows = props.sessions
    .map((session) => ({ session, raw: extract(session) }))
    .filter((row): row is { session: CourseSession; raw: number } => row.raw != null && Number.isFinite(row.raw));
  if (rows.length < 2) return null;

  const palette = chartPalette.value;
  const current = rows.find((row) => row.session.workout_id === props.workoutId);
  const currentText = current ? formatValue(current.raw) : formatValue(rows[rows.length - 1]!.raw);
  const labels = rows.map((row) => (row.session.workout_id === props.workoutId ? t.value.courseThis : dayShort(row.session.start_time)));

  const data = rows.map((row) => {
    const isCurrent = row.session.workout_id === props.workoutId;
    return {
      value: row.raw,
      workoutId: row.session.workout_id,
      dateText: isCurrent ? `${t.value.courseThis} · ${dayFull(row.session.start_time)}` : dayFull(row.session.start_time),
      symbol: 'circle',
      symbolSize: isCurrent ? 9 : rows.length > 14 ? 4 : 5,
      itemStyle: {
        color: isCurrent ? palette.tooltipText : tone,
        borderColor: isCurrent ? tone : palette.surface,
        borderWidth: isCurrent ? 2.5 : 1.5,
      },
    };
  });

  const option = {
    animation: false,
    grid: { left: 6, right: 12, top: 14, bottom: 4, containLabel: true },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 11.5,
        interval: Math.max(0, Math.ceil(rows.length / 4) - 1),
        showMinLabel: true,
        showMaxLabel: true,
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      inverse,
      splitNumber: 3,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: palette.axis,
        fontSize: 11.5,
        formatter: (value: number) => formatValue(value),
      },
      splitLine: { show: true, lineStyle: { color: palette.gridSoft, type: 'dashed' } },
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      padding: [7, 11],
      textStyle: { color: palette.tooltipText, fontSize: 13 },
      extraCssText: 'border-radius:12px;box-shadow:0 10px 28px rgb(var(--drop) / calc(.18 * var(--drop-k)));-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4);',
      axisPointer: { type: 'line', lineStyle: { color: palette.axis, width: 1, opacity: 0.45 } },
      formatter: (params: Array<{ data?: { value: number; dateText: string } }>) => {
        const point = Array.isArray(params) ? params[0] : params;
        const item = point?.data;
        if (!item) return '';
        return `<div style="display:grid;gap:2px;white-space:nowrap">`
          + `<span style="opacity:.65;font-size:11.5px">${item.dateText}</span>`
          + `<div style="display:flex;align-items:baseline;gap:6px">`
          + `<span style="width:7px;height:7px;border-radius:50%;background:${tone}"></span>`
          + `<b style="font-size:15px;font-weight:650;font-variant-numeric:tabular-nums">${formatValue(item.value)}</b>`
          + (unit ? `<span style="opacity:.65;font-size:12px">${unit}</span>` : '')
          + `</div></div>`;
      },
    },
    series: [{
      type: 'line',
      data,
      smooth: false,
      showSymbol: true,
      lineStyle: { width: 2, color: tone, join: 'round', cap: 'round' },
      areaStyle: {
        origin: inverse ? 'end' : 'start',
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: `${tone}30` },
            { offset: 1, color: `${tone}00` },
          ],
        },
      },
      emphasis: { scale: 1.35 },
    }],
  };

  return { key, title, currentText, tone, ids: rows.map((row) => row.session.workout_id), option };
};

const charts = computed(() => {
  const s = chartPalette.value.series;
  return [
    buildChart(
      'pace',
      t.value.courseFast,
      s.pace,
      (session) => paceSecondsPerBigUnit(session.fast_pace_s_per_km),
      formatAxisPace,
      paceUnitLabel(),
      true,
    ),
    buildChart(
      'drop',
      t.value.courseDrop,
      s.training,
      (session) => session.recovery_drop_bpm,
      (value) => `↓${Math.round(value)}`,
      'bpm',
      false,
    ),
  ].filter((item): item is CourseChart => item != null);
});

const onPointClick = (params: { data?: unknown }) => {
  const data = params?.data;
  const target = data && typeof data === 'object' && 'workoutId' in data && typeof data.workoutId === 'string'
    ? data.workoutId
    : null;
  if (target && target !== props.workoutId) {
    emit('compare', target, null);
  }
};
const latestPeerId = computed(() => {
  for (let i = props.sessions.length - 1; i >= 0; i -= 1) {
    if (props.sessions[i]!.workout_id !== props.workoutId) return props.sessions[i]!.workout_id;
  }
  return null;
});
const openLatestCompare = (event: MouseEvent) => {
  if (latestPeerId.value) emit('compare', latestPeerId.value, event.currentTarget as HTMLElement | null);
};
void router;
</script>

<template>
  <section class="surface-card course-card" :aria-label="t.courseTitle(sessions.length)">
    <div class="section-head">
      <GlyphTile name="training-load" tone="accent" :size="38" />
      <h2>{{ t.courseTitle(sessions.length) }}</h2>
      <button v-if="latestPeerId" type="button" class="pill-button quiet compare-hint" @click="openLatestCompare">
        {{ ct.courseCompareHint }}
      </button>
    </div>
    <div :class="['charts', { single: charts.length === 1 }]">
      <div v-for="chart in charts" :key="chart.key" class="chart-pane">
        <div class="pane-head">
          <span class="pane-title">{{ chart.title }}</span>
          <strong class="pane-value" :style="{ color: chart.tone }">{{ chart.currentText }}</strong>
        </div>
        <VChart
          class="course-chart"
          :key="CHART_THEME"
          :theme="CHART_THEME"
          :option="chart.option"
          autoresize
          role="img"
          :aria-label="chart.title"
          @click="onPointClick"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.course-card { container-type: inline-size; padding: 16px 18px; }
.section-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 10px; }
.section-head h2 { margin: 0; font-size: var(--fs-xl); letter-spacing: -.02em; }
.compare-hint { margin-left: auto; font-size: var(--fs-xs); }

.charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.charts.single { grid-template-columns: minmax(0, 1fr); }
.chart-pane {
  display: grid;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px 8px;
  border-radius: 12px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
}
.pane-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.pane-title { color: var(--muted); font-size: var(--fs-xs); font-weight: 600; }
.pane-value { font-family: var(--font-num); font-size: var(--fs-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
.course-chart { width: 100%; height: 136px; cursor: pointer; }

@container (max-width: 600px) {
  .charts { grid-template-columns: minmax(0, 1fr); }
}
</style>
