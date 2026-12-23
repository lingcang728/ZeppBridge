<script setup lang="ts">
import LifeEventShortcut from '../components/LifeEventShortcut.vue';
import { useFirstLoad } from '../composables/useFirstLoad';
defineOptions({ name: 'TrainingStatus' });
import { computed, onMounted, ref } from 'vue';
import { createLoadSeq } from '../lib/loadSeq';
import HeartRateZonePicker from '../components/HeartRateZonePicker.vue';
import StrengthProgressCard from '../components/strength/StrengthProgressCard.vue';
import AerobicEfficiencyCard from '../components/training/AerobicEfficiencyCard.vue';
import AskAiButton from '../components/ask/AskAiButton.vue';
import MetricTrendCard from '../components/MetricTrendCard.vue';
import MetricInfoButton from '../components/MetricInfoButton.vue';
import SwapChart from '../components/SwapChart.vue';
import { trendGridStyle } from '../lib/trendGrid';
import { useQueuedOption } from '../composables/useQueuedOption';
import { useLaunchAsk } from '../composables/useLaunchAsk';
import EffortCard from '../components/training/EffortCard.vue';
import PageHeader from '../components/PageHeader.vue';
import CoverageNotice from '../components/CoverageNotice.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import Icon from '../components/Icon.vue';
import TrendRangeBar from '../components/TrendRangeBar.vue';
import MissingMetricsRow from '../components/MissingMetricsRow.vue';
import { useTrendRange } from '../composables/useTrendRange';
import { useSyncController } from '../composables/useSyncController';
import { useRevisionReload } from '../composables/useRevisionReload';
import { backend, isDesktop, toUserMessage } from '../lib/bridge';
import { trainingPageQueries } from '../lib/pageQueries';
import { cached, peekAll } from '../lib/readCache';
import { afterMotion } from '../lib/motion/budget';
import { chartPalette } from '../lib/echartsSetup';
import { metricColor } from '../lib/metricTone';
import {
  formatPaceSeconds,
  indexSeries,
  sliceByDate,
  sliceIndexed,
  shortDate,
} from '../lib/metricSeries';
import { trackRangeSwap } from '../lib/chartSwap';
import { buildAerobicEfficiency, detectAcwrRisk, injurySpansInRange } from '../lib/trainingSignals';
import type { MetricSeries, TrainingBalancePoint, Workout } from '../types';
import type { Injury } from '../types/logbook';
import { useMessages } from '../i18n';
import { paceUnitLabel } from '../lib/units';
import { metricInfo } from '../lib/metricInfo';
import { trainingLoadTierText } from '../lib/trainingLoadTier';
import { holdInPlace } from '../lib/motion/holdInPlace';
import { trainingStatusMessages as messages } from './TrainingStatus.i18n';
import { useTrainingSignalsText } from '../components/training/trainingSignals.i18n';

const t = useMessages(messages);
const st = useTrainingSignalsText();
const { launchAsk } = useLaunchAsk();

const { dataRevision } = useSyncController();

const rangeDays = useTrendRange();
/* 一次取最长那档，切范围只在本地切（见 lib/metricSeries.ts 的 sliceSeries）。 */
const fullSeries = ref<Record<string, MetricSeries>>({});
const fullBalance = ref<TrainingBalancePoint[]>([]);
const recentWorkouts = ref<Workout[]>([]);
const injuries = ref<Injury[]>([]);
const recoverySeries = ref<Record<string, MetricSeries>>({});
const series = computed(() => sliceIndexed(fullSeries.value, rangeDays.value));
// 负荷平衡至少看一个月：28 天窗口要先有这么长的跑道才算得出比值。
const balance = computed(() => sliceByDate(fullBalance.value, Math.max(28, rangeDays.value)));
const aerobicEfficiency = computed(() => buildAerobicEfficiency(recentWorkouts.value, Math.max(30, rangeDays.value)));
const acwrSignal = computed(() => detectAcwrRisk(
  fullBalance.value,
  recoverySeries.value.hrv_rmssd ?? recoverySeries.value.hrv ?? null,
  recoverySeries.value.resting_hr ?? null,
));
const acwrAlertCopy = computed(() => {
  const sig = acwrSignal.value;
  if (!sig) return null;
  const ratio = sig.acwr.toFixed(2);
  const parts: string[] = [];
  if (sig.hrvDeltaPct != null) parts.push(st.value.acwrHrvDrop(sig.hrvDeltaPct));
  if (sig.rhrDeltaBpm != null) parts.push(st.value.acwrRhrRise(sig.rhrDeltaBpm));
  const extra = parts.join(' · ');
  return {
    title: sig.level === 'high' && !extra ? st.value.acwrHighTitle(ratio) : st.value.acwrWarnTitle(ratio, extra || st.value.acwrHighLine),
    prompt: st.value.acwrAskPrompt(ratio, extra),
    date: sig.date,
  };
});
const askAcwrRisk = (event: MouseEvent) => {
  const copy = acwrAlertCopy.value;
  if (!copy) return;
  void launchAsk({
    preset: {
      key: 'trainingAcwrRisk',
      categories: ['training', 'workout', 'recovery', 'sleep', 'resting_hr'],
      days: 28,
      daysBy: { sleep: 14, recovery: 14, resting_hr: 14, workout: 14 },
    },
    prompt: copy.prompt,
    nightDate: copy.date,
    sourceEl: (event.currentTarget as HTMLElement | null) ?? null,
    anySize: true,
  });
};
trackRangeSwap(rangeDays);
const loading = ref(true);
// 从概览点进来之前，这一页要的数据多半已经预先读好了（lib/pageQueries.ts）：第一帧就用它，不放骨架。
const preloaded = isDesktop() ? peekAll(trainingPageQueries()) : null;
if (preloaded) {
  fullSeries.value = indexSeries(preloaded[0]);
  fullBalance.value = preloaded[1];
  loading.value = false;
}
const initialLoading = useFirstLoad(loading);
const loadSeq = createLoadSeq();
const error = ref<string | null>(null);

const vo2max = computed(() => series.value.vo2max ?? null);
const trainingLoad = computed(() => series.value.training_load ?? null);
/* 训练负荷档位（D6）：和概览入口卡同一份逻辑（lib/trainingLoadTier.ts）。有手表给的个人目标区间
   就按它归档；没有才用参考刻度 600，档位自带「（参考）」标记——不标会让人以为分级是手表给的。 */
const loadTarget = computed(() => {
  /* 只认和最新负荷同一天的区间：区间跟着体能变，拿别的日子的区间给今天归档会说错。 */
  const day = trainingLoad.value?.latest?.date;
  const at = (metric: string) => fullSeries.value[metric]?.points.find((point) => point.date === day)?.value ?? null;
  const low = at('training_load_optimal_min');
  const high = at('training_load_optimal_max');
  return day && low != null && high != null ? { optimal_min: low, optimal_max: high, overreaching: at('training_load_overreaching') } : null;
});
const loadBand = computed(() => trainingLoadTierText(trainingLoad.value?.latest?.value, null, loadTarget.value));
/* PAI 是滚动 7 天的总值（pai_total）：卡片说明一直这么写，概览磁贴也是它。以前这里画的是当天新挣的
   pai_daily（1 左右），和概览的 12 对不上，用户不知道信哪个（2026-10-04）。 */
const pai = computed(() => series.value.pai_total ?? null);
const thresholdHr = computed(() => series.value.lactate_threshold_hr ?? null);
const thresholdPace = computed(() => series.value.lactate_threshold_pace ?? null);

/**
 * Lactate threshold is measured a handful of times a year, so its two series
 * share one chart: separate cards would mostly show two nearly empty axes.
 */
const thresholdDates = computed(() => {
  const dates = new Set<string>();
  for (const point of thresholdHr.value?.points ?? []) dates.add(point.date);
  for (const point of thresholdPace.value?.points ?? []) dates.add(point.date);
  return [...dates].sort();
});
const hasThreshold = computed(() => thresholdDates.value.length > 0);

/* 近 6 个月一条读数都没有的卡收成一行（U09），把有数据的图（尤其心率区间）让进首屏。
   按整段定而不是按当前范围：切范围时卡片不增减。 */
const everMeasured = (...metrics: string[]) => metrics.some((metric) => (fullSeries.value[metric]?.points.length ?? 0) > 0);
const show = computed(() => ({
  vo2: everMeasured('vo2max'),
  load: everMeasured('training_load'),
  pai: everMeasured('pai_total'),
  threshold: everMeasured('lactate_threshold_hr', 'lactate_threshold_pace'),
  balance: fullBalance.value.some((point) => point.acute_days_with_data > 0),
}));
const shownCardCount = computed(() => [show.value.vo2, show.value.load, show.value.pai, show.value.threshold].filter(Boolean).length);
const missing = computed(() => [
  // key 是指标名：从概览点进来定位到这一项（lib/motion/focusTarget.ts）。
  !show.value.vo2 && { key: 'vo2max', label: 'VO₂max', detail: metricInfo('vo2max')?.what ?? '' },
  !show.value.load && { key: 'training_load', label: t.value.loadLabel, detail: metricInfo('training_load')?.what ?? '' },
  !show.value.pai && { key: 'pai_total', label: t.value.paiLabel, detail: metricInfo('pai_total')?.what ?? '' },
  !show.value.threshold && { key: 'lactate_threshold_hr', label: t.value.thresholdLabel, detail: metricInfo('lactate_threshold')?.what ?? '' },
  !show.value.balance && { key: 'training_balance', label: t.value.balanceLabel, detail: t.value.balanceEmpty },
].filter((item): item is { key: string; label: string; detail: string } => Boolean(item)));

const thresholdOption = computed(() => {
  const dates = thresholdDates.value;
  if (dates.length < 2) return null;
  const pick = (source: MetricSeries | null, date: string) =>
    source?.points.find((point) => point.date === date)?.value ?? null;
  return {
    // 左右两根轴各占自己一列（containLabel），字号收小、轴上不再写 bpm（图例和悬停里有），曲线不被两边的字挤窄（第三轮 B7）。
    grid: { left: 4, right: 4, top: 30, bottom: 6, containLabel: true },
    legend: {
      data: [t.value.thresholdHr, t.value.thresholdPace],
      top: 0,
      itemWidth: 14,
      itemHeight: 8,
      textStyle: { fontSize: 13 },
    },
    tooltip: {
      trigger: 'axis',
      // 用 seriesIndex 而不是 seriesName 判断是哪条线：名字要跟着界面语言
      // 变，拿它当标识符的话一切到英文，两条线就都会走 else 分支。
      formatter: (params: Array<{ axisValue: string; seriesIndex: number; value: number | null }>) => {
        if (!Array.isArray(params) || !params.length) return '';
        const lines = params
          .filter((item) => typeof item.value === 'number')
          .map((item) => (item.seriesIndex === 1
            ? t.value.thresholdPaceTooltip(formatPaceSeconds(item.value), paceUnitLabel())
            : t.value.thresholdHrTooltip(Math.round(item.value as number))));
        return [shortDate(params[0].axisValue), ...lines].join('<br>');
      },
    },
    xAxis: { type: 'category', data: dates, boundaryGap: false, axisLabel: { formatter: shortDate, fontSize: 13, hideOverlap: true } },
    yAxis: [
      // 两根轴刻度对齐（alignTicks）：左右两列数字落在同一条网格线上，不再一边 5 格一边 4 格。
      // 两头各留一点余量：阈值几个月不变时，自动刻度会给出 50–300 这种没有意义的范围。
      { type: 'value', min: (e: { min: number }) => Math.floor((e.min - 8) / 5) * 5, max: (e: { max: number }) => Math.ceil((e.max + 8) / 5) * 5, splitNumber: 3, alignTicks: true, axisLabel: { fontSize: 13, formatter: (value: number) => String(Math.round(value)), color: chartPalette.value.series.heart } },
      {
        type: 'value',
        min: (e: { min: number }) => Math.floor((e.min - 20) / 30) * 30,
        max: (e: { max: number }) => Math.ceil((e.max + 20) / 30) * 30,
        splitNumber: 3,
        alignTicks: true,
        // Faster is a smaller number of seconds, so the axis is inverted to
        // keep "better" pointing up like every other chart here.
        inverse: true,
        splitLine: { show: false },
        axisLabel: { fontSize: 13, color: chartPalette.value.series.pace, formatter: (value: number) => formatPaceSeconds(value) },
      },
    ],
    series: [
      {
        name: t.value.thresholdHr,
        type: 'line',
        data: dates.map((date) => pick(thresholdHr.value, date)),
        connectNulls: true,
        showSymbol: true,
        symbolSize: 6,
        itemStyle: { color: chartPalette.value.series.heart },
        lineStyle: { width: 2, color: chartPalette.value.series.heart },
      },
      {
        name: t.value.thresholdPace,
        type: 'line',
        yAxisIndex: 1,
        data: dates.map((date) => pick(thresholdPace.value, date)),
        connectNulls: true,
        showSymbol: true,
        symbolSize: 6,
        itemStyle: { color: chartPalette.value.series.pace },
        lineStyle: { width: 2, color: chartPalette.value.series.pace },
      },
    ],
  };
});

/** 28 天周均；窗口不完整时后端给 null，这里照旧留空。 */
const chronicWeeklyOf = (point: TrainingBalancePoint): number | null =>
  point.chronic_28d === null ? null : Math.round((point.chronic_28d / 4) * 10) / 10;

const balanceOption = computed(() => {
  if (balance.value.length < 2) return null;
  const dates = balance.value.map((point) => point.date);
  const palette = chartPalette.value;
  const injuryMarkers = injurySpansInRange(injuries.value, dates);
  return {
    grid: { left: 8, right: 12, top: 38, bottom: 8, containLabel: true },
    legend: {
      data: [t.value.acute7d, t.value.chronicWeekly, t.value.acuteChronic],
      top: 0,
      itemWidth: 14,
      itemHeight: 8,
      textStyle: { fontSize: 13.5 },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (params: Array<{ axisValue: string; dataIndex: number }>) => {
        const index = Array.isArray(params) ? params[0]?.dataIndex : undefined;
        const point = typeof index === 'number' ? balance.value[index] : undefined;
        if (!point) return '';
        const ratio = typeof point.acute_chronic_ratio === 'number'
          ? `${point.acute_chronic_ratio.toFixed(2)}`
          : point.chronic_days_with_data < 28
            ? t.value.ratioMissing(point.chronic_days_with_data)
            : t.value.notProvided;
        const acute = point.acute_7d;
        const chronic = chronicWeeklyOf(point);
        const activeInjury = injuryMarkers.find((item) => point.date >= item.startDate && point.date <= item.endDate);
        const rows = [
          shortDate(point.date),
          t.value.acuteTooltip(
            acute === null ? t.value.notProvided : String(Math.round(acute)),
            point.acute_days_with_data,
          ),
          t.value.chronicTooltip(chronic === null ? t.value.notProvided : String(Math.round(chronic))),
          t.value.ratioTooltip(ratio),
        ];
        if (activeInjury) rows.push(st.value.acwrInjuryMark(activeInjury.title));
        return rows.join('<br>');
      },
    },
    xAxis: { type: 'category', data: dates, boundaryGap: false, axisLabel: { formatter: shortDate, fontSize: 13, hideOverlap: true } },
    yAxis: [
      { type: 'value', scale: true, splitNumber: 3, axisLabel: { fontSize: 13 } },
      {
        type: 'value',
        min: (extent: { min: number }) => Math.min(0.4, Math.floor((extent.min - 0.1) * 5) / 5),
        max: (extent: { max: number }) => Math.max(1.6, Math.ceil((extent.max + 0.1) * 5) / 5),
        splitNumber: 3,
        splitLine: { show: false },
        axisLabel: { fontSize: 13 },
      },
    ],
    series: [
      {
        name: t.value.acute7d,
        type: 'line',
        data: balance.value.map((point) => point.acute_7d),
        connectNulls: false,
        showSymbol: false,
        smooth: 0.2,
        itemStyle: { color: palette.series.training },
        lineStyle: { width: 2, color: palette.series.training },
        ...(injuryMarkers.length ? {
          markArea: {
            silent: true,
            data: injuryMarkers.map((item) => [
              {
                xAxis: item.axisStart,
                itemStyle: { color: `${palette.series.heart}14` },
                label: {
                  show: true,
                  position: 'insideTop',
                  distance: 4,
                  formatter: st.value.acwrInjuryMark(item.title),
                  color: palette.series.heart,
                  fontSize: 11,
                  fontWeight: 600,
                },
              },
              { xAxis: item.axisEnd },
            ]),
          },
        } : {}),
      },
      {
        name: t.value.chronicWeekly,
        type: 'line',
        data: balance.value.map(chronicWeeklyOf),
        connectNulls: false,
        showSymbol: false,
        smooth: 0.2,
        itemStyle: { color: palette.series.cadence },
        lineStyle: { width: 2, type: 'dashed', color: palette.series.cadence },
      },
      {
        name: t.value.acuteChronic,
        type: 'line',
        yAxisIndex: 1,
        // A day whose chronic window is not covered carries no ratio, and the
        // line breaks there rather than pretending one was computed.
        data: balance.value.map((point) => point.acute_chronic_ratio ?? null),
        connectNulls: false,
        showSymbol: false,
        smooth: 0.2,
        itemStyle: { color: palette.series.altitude },
        lineStyle: { width: 1.8, color: palette.series.altitude },
        markArea: {
          silent: true,
          data: [[
            {
              yAxis: 0.8,
              itemStyle: { color: `${palette.series.training}22` },
              label: {
                show: true,
                position: 'insideTopRight',
                distance: 6,
                formatter: st.value.acwrSweetZone,
                color: palette.series.training,
                fontSize: 11,
                fontWeight: 600,
              },
            },
            { yAxis: 1.3 },
          ]],
        },
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: palette.series.heart, type: 'dashed', width: 1.2, opacity: 0.78 },
          label: {
            show: true,
            position: 'insideEndTop',
            formatter: st.value.acwrHighLine,
            color: palette.series.heart,
            fontSize: 11,
            fontWeight: 600,
          },
          data: [{ yAxis: 1.5 }],
        },
      },
    ],
  };
});

const latestBalance = computed(() => {
  for (let index = balance.value.length - 1; index >= 0; index -= 1) {
    if (typeof balance.value[index].acute_chronic_ratio === 'number') return balance.value[index];
  }
  return balance.value[balance.value.length - 1] ?? null;
});
const acwrTier = computed(() => {
  const ratio = latestBalance.value?.acute_chronic_ratio;
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return null;
  if (ratio >= 1.5) return { label: st.value.acwrTierHigh, tone: 'high' };
  if (ratio > 1.3) return { label: st.value.acwrTierElevated, tone: 'elevated' };
  if (ratio >= 0.8) return { label: st.value.acwrTierSteady, tone: 'steady' };
  return { label: st.value.acwrTierLow, tone: 'low' };
});

const load = async () => {
  const seq = loadSeq.next();
  loading.value = true;
  error.value = null;
  if (!isDesktop()) {
    if (!loadSeq.isCurrent(seq)) return;
    fullSeries.value = {};
    fullBalance.value = [];
    loading.value = false;
    error.value = t.value.desktopOnly;
    return;
  }
  const [metricsQuery, balanceQuery] = trainingPageQueries();
  const [metrics, trend, workoutPage, injuryList, recovery] = await Promise.allSettled([
    cached(metricsQuery),
    cached(balanceQuery),
    backend.getWorkoutPage(180, 0),
    backend.injuriesList(),
    backend.getMetricSeries(['hrv_rmssd', 'hrv', 'resting_hr'], 45),
  ]);
  if (!loadSeq.isCurrent(seq)) return;
  // 失败的那一样保留上一次的结果：真数据不能因为一次库忙被显示成「没有记录」。
  if (metrics.status === 'fulfilled') fullSeries.value = indexSeries(metrics.value);
  if (trend.status === 'fulfilled') fullBalance.value = trend.value;
  if (workoutPage.status === 'fulfilled') recentWorkouts.value = workoutPage.value.items;
  if (injuryList.status === 'fulfilled') injuries.value = injuryList.value;
  if (recovery.status === 'fulfilled') recoverySeries.value = indexSeries(recovery.value);
  const rejected = [metrics, trend].find((result) => result.status === 'rejected');
  if (rejected && rejected.status === 'rejected') {
    error.value = toUserMessage(rejected.reason, t.value.loadFailed);
  }
  loading.value = false;
};

/* 和趋势卡同一条队：切范围时一帧只换一张图（见 useQueuedOption）。 */
const shownThreshold = useQueuedOption(thresholdOption);
const shownBalance = useQueuedOption(balanceOption);

// 第一帧用的是先前读好的数据：重读等形变放完再做，晚到的结果不在形变途中改页面（lib/motion/budget.ts）。
onMounted(() => { if (preloaded) afterMotion(() => { void load(); }); else void load(); });
useRevisionReload(() => { void load(); });

</script>

<template>
  <section class="page training-page" aria-labelledby="training-title">
    <PageHeader
      title-id="training-title"
      :title="t.title"
    >
      <AskAiButton v-if="isDesktop()" metric="training_load" :label="t.title" />
    </PageHeader>

    <LifeEventShortcut :days="rangeDays" />
    <CoverageNotice :requested-days="rangeDays" />

    <p v-if="error" class="inline-alert" role="alert">
      <Icon name="warning" :size="14" />{{ error }}
      <button v-if="isDesktop()" class="button button-secondary retry" type="button" @click="load">{{ t.retry }}</button>
    </p>

    <!-- 骨架换成内容时交叉淡化：骨架原地钉住淡掉，内容同时在底下出现（从卡展开进来时不等数据）。 -->
    <Transition name="skeleton-out" @before-leave="holdInPlace">
      <div v-if="initialLoading" class="trend-grid" aria-live="polite" :aria-label="t.loadingAria">
        <SkeletonBlock v-for="index in 4" :key="index" height="268px" />
      </div>
    </Transition>

    <template v-if="!initialLoading">
      <TrendRangeBar />
      <div v-if="shownCardCount" class="trend-grid" :style="trendGridStyle(shownCardCount)">
        <MetricTrendCard
          v-if="show.vo2"
          label="VO₂max"
          info="vo2max"
          :series="vo2max"
          :color="metricColor('vo2max')"
          unit="ml/kg/min"
          :decimals="1"
          :empty-text="t.vo2Empty"
        />
        <MetricTrendCard
          v-if="show.load"
          :label="t.loadLabel"
          info="training_load"
          :series="trainingLoad"
          :color="metricColor('training_load')"
          :unit="t.loadUnit"
          :empty-text="t.loadEmpty"
          :band="loadBand"
        />
        <MetricTrendCard
          v-if="show.pai"
          :label="t.paiLabel"
          info="pai_total"
          :series="pai"
          :color="metricColor('pai_total')"
          unit="PAI"
          :empty-text="t.paiEmpty"
        />

        <!-- 乳酸阈有心率和配速两条线：和另外三张同一种卡（同样的卡头、同样对齐），
             只是最新读数和曲线换成自己的，平均/最低/最高那一行不给（两条线各一套会挤）。 -->
        <MetricTrendCard
          v-if="show.threshold"
          :label="t.thresholdLabel"
          info="lactate_threshold"
          :series="thresholdHr"
          :color="chartPalette.series.heart"
          :empty-text="t.thresholdEmpty"
          hide-stats
        >
          <template #latest>
            <strong class="hr">{{ thresholdHr?.latest ? Math.round(thresholdHr.latest.value) : '—' }}</strong><small>bpm</small>
            <strong class="pace">{{ formatPaceSeconds(thresholdPace?.latest?.value) }}</strong><small>{{ paceUnitLabel() }}</small>
          </template>
          <template v-if="shownThreshold || hasThreshold" #chart>
            <SwapChart
              v-if="shownThreshold"
              :option="shownThreshold"
              :aria-label="t.thresholdChartAria"
            />
            <p v-else class="chart-empty">{{ t.thresholdOnce(thresholdDates[0]) }}</p>
          </template>
        </MetricTrendCard>
      </div>

      <MissingMetricsRow :items="missing" />

      <EffortCard />

      <AerobicEfficiencyCard v-if="aerobicEfficiency.points.length >= 3" :efficiency="aerobicEfficiency" />

      <!-- 负荷平衡与心率区间直接摊开。 -->
          <section v-if="show.balance" class="chart-card wide" :aria-label="t.balanceLabel">
            <header class="chart-head">
              <span class="chart-title">
                <strong>{{ t.balanceLabel }}<MetricInfoButton metric="training_balance" :label="t.balanceLabel" /></strong>
              </span>
              <div class="balance-right">
                <button
                  v-if="acwrAlertCopy"
                  type="button"
                  class="acwr-alert"
                  @click="askAcwrRisk"
                >
                  <span class="acwr-alert-bang" aria-hidden="true">!</span>
                  <span class="acwr-alert-text">{{ acwrAlertCopy.title }}</span>
                  <span class="acwr-alert-cta"><Icon name="spark" :size="12" />{{ st.acwrAskCta }}</span>
                </button>
                <span v-if="latestBalance" class="chart-latest">
                  <b>{{ latestBalance.acute_chronic_ratio?.toFixed(2) ?? '—' }}</b>
                  <i>{{ t.acuteChronic }}</i>
                  <span v-if="acwrTier" :class="['acwr-tier', `is-${acwrTier.tone}`]">{{ acwrTier.label }}</span>
                </span>
              </div>
            </header>
            <SwapChart
              v-if="shownBalance"
              class="chart-body tall"
              :option="shownBalance"
              :aria-label="t.balanceChartAria"
            />
            <p v-else class="chart-empty">{{ t.balanceEmpty }}</p>
          </section>
          <StrengthProgressCard />
          <HeartRateZonePicker :days="Math.max(30, rangeDays)" :revision="dataRevision" />
    </template>
  </section>
</template>

<style scoped src="./TrainingStatus.css"></style>
