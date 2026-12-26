<script setup lang="ts">
/* 概览的「最近心率」卡：只画最近几个小时，完整的 24 小时留给心率二级页。 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { resolvedTheme } from '../../composables/useTheme';
import { chartPalettes } from '../../lib/echartsTheme';
import { HR_GAP_BREAK_MS } from '../../lib/chartGaps';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { formatMetric, formatWhen, isFiniteNumber } from '../../lib/format';
import type { HeartRatePoint } from '../../types';
import ObjectArt from '../art/ObjectArt.vue';
import Icon from '../Icon.vue';
import RollingNumber from '../RollingNumber.vue';
import HrMiniChart from './HrMiniChart.vue';
import { defineMessages, useMessages } from '../../i18n';

defineOptions({ name: 'OverviewHeartRateCard' });

const messages = defineMessages(
  {
    hrPanelAria: '打开心率详情，查看完整 24 小时',
    hrTitle: '最近心率',
    hrWindow: (hours: number) => `最近 ${hours} 小时`,
    latest: '最新',
    bpm: '次/分',
    hrChartAria: '24 小时心率曲线',
    hrEmpty: '同步后展示真实的心率波动。',
    hrStale: (hours: number, when: string) => `最近 ${hours} 小时云端还没有心率，最新一条在${when}。`,
    cloudLag: '手表的数据要先经 Zepp App 传到云端，ZeppBridge 才拉得到。',
    latestAt: (when: string) => `最新一条 · ${when}`,
    windowRange: (min: number, max: number) => `范围 ${min}–${max}`,
    hrMore: '完整 24 小时',
  },
  {
    hrPanelAria: 'Open heart rate detail for the full 24 hours',
    hrTitle: 'Recent heart rate',
    hrWindow: (hours: number) => `Last ${hours} hours`,
    latest: 'Latest',
    bpm: 'bpm',
    hrChartAria: '24-hour heart rate curve',
    hrEmpty: 'Real heart rate movement shows up here after a sync.',
    hrStale: (hours: number, when: string) => `No heart rate in the cloud for the last ${hours} hours; latest reading is from ${when}.`,
    cloudLag: 'Watch data reaches the cloud via the Zepp app before ZeppBridge can fetch it.',
    latestAt: (when: string) => `Newest reading · ${when}`,
    windowRange: (min: number, max: number) => `Range ${min}–${max}`,
    hrMore: 'Full 24 hours',
  },
  {
    hrPanelAria: 'Abrir el detalle de frecuencia cardíaca de las 24 horas',
    hrTitle: 'Frecuencia cardíaca reciente',
    hrWindow: (hours: number) => `Últimas ${hours} horas`,
    latest: 'Última',
    bpm: 'lpm',
    hrChartAria: 'Curva de frecuencia cardíaca de 24 horas',
    hrEmpty: 'Tu frecuencia cardíaca real aparece aquí después de sincronizar.',
    hrStale: (hours: number, when: string) => `Aún no hay frecuencia cardíaca en la nube de las últimas ${hours} horas; la lectura más reciente es de ${when}.`,
    cloudLag: 'Los datos del reloj tienen que llegar a la nube a través de la app Zepp antes de que ZeppBridge pueda descargarlos.',
    latestAt: (when: string) => `Lectura más reciente · ${when}`,
    windowRange: (min: number, max: number) => `Rango ${min}–${max}`,
    hrMore: '24 horas completas',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/overview/HeartRateCard',
);
const t = useMessages(messages);

/* 曲线由 HrMiniChart 用 SVG 画，不经过 ECharts：首页因此不用加载图表引擎。
   色值仍取自 echartsTheme，和二级页的图表同一套。 */
const chartPalette = computed(() => chartPalettes[resolvedTheme.value]);

const props = defineProps<{
  /** `getHeartRateSeries(6)` 的原始点；卡片自己截取窗口和算均值。 */
  points: HeartRatePoint[];
  /** `overview.current_hr`，没有就从序列末尾取。 */
  currentHr?: number | null;
  /** `overview.latest_heart_rate_at`：库里最新一条心率样本的时间（不是云端拉取时间）。 */
  latestAt?: string | null;
}>();

/* 窗口里一个点都没有、但库里有更早的心率：说清楚数据停在哪一刻，而不是一句
   「同步后展示」——用户刚同步过，看到这句只会以为同步坏了。 */
const latestWhen = computed(() => formatWhen(props.latestAt));

/**
 * 首页这张卡只画**最近几个小时**。
 *
 * 把整整 24 小时压进一张小卡，几百个点挤在两百来像素里，看到的是一团锯齿，
 * 既看不出「刚才怎么样」，也看不出趋势。完整的 24 小时留给心率二级页，那里
 * 有足够的宽度。
 */
const OVERVIEW_HR_WINDOW_HOURS = 5;

const allPoints = computed(() => props.points
  .map((point) => ({ ts: new Date(point.timestamp).getTime(), value: point.value }))
  .filter((point) => Number.isFinite(point.ts) && isFiniteNumber(point.value)));

const hrPoints = computed(() => {
  const points = allPoints.value;
  const newest = points[points.length - 1]?.ts;
  if (!newest) return points;
  const cutoff = newest - OVERVIEW_HR_WINDOW_HOURS * 3_600_000;
  return points.filter((point) => point.ts >= cutoff);
});
const hrLatest = computed(() => {
  if (isFiniteNumber(props.currentHr)) return props.currentHr;
  return hrPoints.value[hrPoints.value.length - 1]?.value ?? null;
});
const hrAverage = computed(() => {
  if (!hrPoints.value.length) return null;
  const sum = hrPoints.value.reduce((total, point) => total + point.value, 0);
  return Math.round(sum / hrPoints.value.length);
});
const hrSpread = computed(() => {
  if (hrPoints.value.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const point of hrPoints.value) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
  }
  return { min: Math.round(min), max: Math.round(max) };
});

/** 现在这个数落在最低和最高之间的哪里。 */
const hrAt = computed(() => {
  const spread = hrSpread.value, now = hrLatest.value;
  if (!spread || now === null || spread.max <= spread.min) return null;
  return Math.max(0, Math.min(100, ((now - spread.min) / (spread.max - spread.min)) * 100));
});

const num = (value: unknown) => isFiniteNumber(value) ? formatMetric(value) : '—';

const clock = (value: number) =>
  displayDateTimeFormatter({ hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
</script>

<template>
  <RouterLink class="metric-panel hr-panel" data-morph-card to="/heart" :aria-label="t.hrPanelAria">
    <div class="panel-head">
      <span class="panel-title"><strong :title="t.hrWindow(OVERVIEW_HR_WINDOW_HOURS)">{{ t.hrTitle }}</strong></span>
      <span class="panel-go" :title="t.hrMore" aria-hidden="true"><Icon name="chevron-right" :size="16" /></span>
    </div>
    <p class="panel-figure">
      <span class="figure-value"><RollingNumber :value="num(hrLatest)" arrive /><i>{{ t.bpm }}</i></span>
      <span v-if="hrSpread" class="spread" role="img" :aria-label="t.windowRange(hrSpread.min, hrSpread.max)" :title="latestWhen ? t.latestAt(latestWhen) : undefined">{{ hrSpread.min }}<span class="spread-track"><i v-if="hrAt !== null" :style="{ left: `${hrAt}%` }" /></span>{{ hrSpread.max }}</span>
    </p>
    <HrMiniChart v-if="hrPoints.length > 1" :points="hrPoints" :color="chartPalette.series.heart" :chrome="chartPalette"
      :gap-ms="HR_GAP_BREAK_MS" :average="hrAverage" :clock="clock" :unit="t.bpm" :label="t.hrChartAria" />
    <div v-else class="panel-empty">
      <ObjectArt name="body-heart" :size="84" flat />
      <span v-if="latestWhen" class="empty-copy"><span>{{ t.hrStale(OVERVIEW_HR_WINDOW_HOURS, latestWhen) }}</span><small>{{ t.cloudLag }}</small></span>
      <span v-else>{{ t.hrEmpty }}</span>
    </div>
  </RouterLink>
</template>

<style scoped>
/* 网格位置由父级的 .hr-card-slot 持有：本卡是异步 chunk，
   外壳要在它到达之前先占住同一个格子。 */
.hr-panel { --tone: var(--heart); display: flex; flex-direction: column; height: 100%; min-height: 252px; padding: 18px 18px 14px; }
.hr-panel .panel-figure { margin: 8px 0 4px; }
/* 最低到最高是一根细条，圆点是现在。 */
.spread { display: inline-flex; align-items: center; gap: 9px; margin-inline-start: auto; color: var(--muted); font-family: var(--font-num); font-size: var(--fs-md); font-weight: 600; font-variant-numeric: tabular-nums; }
.spread-track { position: relative; width: 84px; height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--tone) 24%, transparent); }
.spread-track i { position: absolute; top: 50%; width: 12px; height: 12px; margin: -6px 0 0 -6px; border: 2px solid var(--mat-card-solid); border-radius: 50%; background: var(--tone); }
.hr-panel :deep(.hr-mini) { flex: 1 0 198px; }
.empty-copy { display: grid; gap: 6px; max-width: 380px; }
.empty-copy small { color: var(--subtle); font-size: var(--fs-xs); line-height: 1.5; }
</style>
