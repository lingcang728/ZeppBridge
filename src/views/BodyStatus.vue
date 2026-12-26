<script setup lang="ts">
import LifeEventShortcut from '../components/LifeEventShortcut.vue';
import { useFirstLoad } from '../composables/useFirstLoad';

defineOptions({ name: 'BodyStatus' });
import { computed, onMounted, ref, shallowRef } from 'vue';
import { createLoadSeq } from '../lib/loadSeq';
import MetricTrendCard from '../components/MetricTrendCard.vue';
import { trendGridStyle } from '../lib/trendGrid';
import SectionGroup from '../components/SectionGroup.vue';
import PageHeader from '../components/PageHeader.vue';
import DeviationCard from '../components/overview/DeviationCard.vue';
import CoverageNotice from '../components/CoverageNotice.vue';
import OfficialOnlyNote from '../components/OfficialOnlyNote.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import Icon from '../components/Icon.vue';
import TrendRangeBar from '../components/TrendRangeBar.vue';
import MissingMetricsRow from '../components/MissingMetricsRow.vue';
import BloodPressureCard from '../components/body/BloodPressureCard.vue';
import WeighInPanel from '../components/body/WeighInPanel.vue';
import MacroCard from '../components/body/MacroCard.vue';
import InfoNote from '../components/InfoNote.vue';
import ChartHold from '../components/ChartHold.vue';
import SwapChart from '../components/SwapChart.vue';
import { useTrendRange } from '../composables/useTrendRange';
import { useRevisionReload } from '../composables/useRevisionReload';
import { isDesktop, toUserMessage } from '../lib/bridge';
import { indexSeries, sliceIndexed } from '../lib/metricSeries';
import { bodyPageQueries } from '../lib/pageQueries';
import { cached, peekAll } from '../lib/readCache';
import { afterMotion } from '../lib/motion/budget';
import { trackRangeSwap } from '../lib/chartSwap';
import { distanceUnit } from '../lib/units';
import { metricInfo } from '../lib/metricInfo';
import { holdInPlace } from '../lib/motion/holdInPlace';
import type { MetricSeries } from '../types';
import { useMessages } from '../i18n';
import { useSyncController } from '../composables/useSyncController';
import { bodyStatusMessages as messages } from './BodyStatus.i18n';
import { buildBodyCards, convertSeries, groupOf, METRICS, type CardGroup } from './body/bodyCards';
import { useStressCurve } from '../composables/useBodyCharts';

const t = useMessages(messages);
/* 只连官方授权时没有饮食数据：空的饮食组要说清楚是缺连接，不是没记过。 */
const { appStatus } = useSyncController();
const officialOnly = computed(() => appStatus.value?.data_source === 'official');


const rangeDays = useTrendRange();
/** 一次取最长那档（6 个月），切范围只在本地从尾部切（sliceIndexed）——不再每切一次查一次库。 */
const fullSeries = shallowRef<Record<string, MetricSeries>>({});
const series = computed(() => sliceIndexed(fullSeries.value, rangeDays.value));
trackRangeSwap(rangeDays);
const loading = ref(true);
// 从概览点进来之前，这一页要的数据多半已经预先读好了（lib/pageQueries.ts）：第一帧就用它，不放骨架。
const preloaded = isDesktop() ? peekAll(bodyPageQueries()) : null;
if (preloaded) {
  fullSeries.value = indexSeries(preloaded[0]);
  loading.value = false;
}
const initialLoading = useFirstLoad(loading);
const loadSeq = createLoadSeq();
const error = ref<string | null>(null);

const CARDS = computed(() => buildBodyCards(t.value));
const cards = computed(() => {
  // 单位制切换要让卡片重算：`toBodyMass` 读的是模块级的状态，Vue 看不见
  // 它变了，所以在这里显式依赖一次。
  void distanceUnit.value;
  return CARDS.value.map((card) => ({
    ...card,
    series: convertSeries(series.value[card.metric] ?? null, card.convert),
  }));
});
const anyData = computed(() => cards.value.some((card) => (card.series?.points.length ?? 0) > 0));

/**
 * 只留这段范围里真的有读数的卡片。
 *
 * 没有体脂秤的账号以前会看到九张「近 180 天无记录」，没记过饮食的账号会再看到
 * 四张——十三张说着同一句话的卡片。缺失仍然是缺失，只是不再逐张复述：整组都
 * 空时下面用一句话说明为什么，而不是把它伪装成有内容。
 */
const withData = (group: CardGroup) => cards.value
  // 按整段（6 个月）有没有读数来定，而不是按当前范围：否则切到 7 天时有的卡消失、网格列数
  // 一变，剩下的卡整排瞬移。这段范围里没有读数的卡留着，自己说「近 7 天无记录」。
  .filter((card) => groupOf(card.metric) === group && (fullSeries.value[card.metric]?.points.length ?? 0) > 0);

/* 高压、低压是同一次测出来的一对：两样都有就并成一张「血压」，脉搏跟在它里面；只有一样时照旧各画各的。 */
const vitalsWithData = computed(() => withData('vitals'));
const bloodPressure = computed(() => {
  const of = (part: string) => vitalsWithData.value.find((card) => card.metric === `blood_pressure_${part}`)?.series ?? null;
  const [systolic, diastolic] = [of('systolic'), of('diastolic')];
  return systolic && diastolic ? { systolic, diastolic, pulse: of('pulse') } : null;
});
const vitalsCards = computed(() => vitalsWithData.value.filter((card) => !bloodPressure.value || !card.metric.startsWith('blood_pressure_')));
const vitalsCount = computed(() => vitalsCards.value.length + (bloodPressure.value ? 1 : 0));
/* 血压占两格；还差一格才凑满四列时，压力（带当天区间，宽一点更好读）也占两格，最后一行不空。 */
const stressWide = computed(() => Boolean(bloodPressure.value) && vitalsCount.value % 4 === 2);
const vitalsStyle = computed(() => trendGridStyle(vitalsCount.value + (bloodPressure.value ? 1 : 0) + (stressWide.value ? 1 : 0)));
/* 整组里有的有数、有的没有：没有的收成一行列出来（U09），不再悄悄消失，也不再占一整张空卡。
   整组都空时仍由组里那一句说明为什么。 */
const missingIn = (group: CardGroup, shown: number) => (shown === 0 && group !== 'vitals' ? [] : cards.value
  .filter((card) => groupOf(card.metric) === group && (fullSeries.value[card.metric]?.points.length ?? 0) === 0)
  .map((card) => ({ key: card.metric, label: card.label, detail: card.emptyText ?? metricInfo(card.metric)?.what })));
const missingVitals = computed(() => missingIn('vitals', vitalsCount.value));
const missingBody = computed(() => missingIn('body', bodyCards.value.length));
const missingIntake = computed(() => missingIn('intake', intakeCards.value.length));
const bodyCards = computed(() => withData('body'));
/* 整组都空时只剩一句说明：从概览点「体重」进来，就定位到这句话（lib/motion/focusTarget.ts）。 */
const groupKeys = { body: METRICS.filter((metric) => groupOf(metric) === 'body').join(' '),
  intake: METRICS.filter((metric) => groupOf(metric) === 'intake').join(' ') };
const intakeCards = computed(() => withData('intake'));

const {
  stressPoints, curve, curveLatest, curveLowest, curveHighest, curveAverage, curveChartOption,
} = useStressCurve();
if (preloaded) stressPoints.value = preloaded[1];


const load = async () => {
  const seq = loadSeq.next();
  loading.value = true;
  error.value = null;
  if (!isDesktop()) {
    if (!loadSeq.isCurrent(seq)) return;
    fullSeries.value = {};
    stressPoints.value = [];
    loading.value = false;
    error.value = t.value.desktopOnly;
    return;
  }
  // 一次拉两样：按天的趋势，和最近 24 小时的压力曲线。曲线的时间窗
  // 固定 24 小时，不跟着上面的范围切换器走——「最近一天」和「最近半年
  // 的趋势」问的不是同一个问题。
  // 两样互不依赖：24 小时压力取失败不能连带清掉半年趋势；失败的那一样保留
  // 上一次的结果，只在页头说一句。
  const [dailyQuery, stressQuery] = bodyPageQueries();
  const [daily, stress] = await Promise.allSettled([cached(dailyQuery), cached(stressQuery)]);
  if (!loadSeq.isCurrent(seq)) return;
  if (daily.status === 'fulfilled') fullSeries.value = indexSeries(daily.value);
  if (stress.status === 'fulfilled') stressPoints.value = stress.value;
  const rejected = [daily, stress].find((result) => result.status === 'rejected');
  if (rejected && rejected.status === 'rejected') error.value = toUserMessage(rejected.reason, t.value.loadFailed);
  loading.value = false;
};

// 第一帧用的是先前读好的数据：重读等形变放完再做，晚到的结果不在形变途中改页面（lib/motion/budget.ts）。
onMounted(() => { if (preloaded) afterMotion(() => { void load(); }); else void load(); });
useRevisionReload(() => { void load(); });

/* 首屏之外的图表第一帧只留同样大小的位置，形变落定后一帧一张地画（lib/motion/chartHold.ts）。 */
const belowCharts = ref(!preloaded);
if (preloaded) afterMotion(() => { belowCharts.value = true; });
</script>

<template>
  <section class="page body-page" aria-labelledby="body-title">
    <PageHeader
      title-id="body-title"
      :title="t.title"
    />

    <OfficialOnlyNote />
    <LifeEventShortcut :days="rangeDays" />

    <div v-if="error" class="inline-alert" role="alert">
      <Icon name="warning" :size="14" />{{ error }}
      <button v-if="isDesktop()" class="button button-secondary retry" type="button" @click="() => load()">{{ t.retry }}</button>
    </div>

    <!-- 骨架换成内容时交叉淡化：骨架原地钉住淡掉，内容同时在底下出现（从卡展开进来时不等数据）。 -->
    <Transition name="skeleton-out" @before-leave="holdInPlace">
      <div v-if="initialLoading" class="body-skeleton" aria-live="polite" :aria-label="t.loadingAria">
        <SkeletonBlock height="345px" /><SkeletonBlock height="230px" />
        <div class="trend-grid" :style="trendGridStyle(8)"><SkeletonBlock v-for="index in 8" :key="index" height="331px" /></div>
      </div>
    </Transition>
    <template v-if="!initialLoading">
      <section class="surface-card day-card" :aria-label="t.curveCardAria">
        <header class="day-head">
          <div>
            <h2>{{ t.curveTitle }}<InfoNote :label="t.curveTitle" :what="t.curveWhat" :how="t.curveFrom" trust="inferred" /></h2>
          </div>
          <dl class="day-stats">
            <div><dt>{{ t.statLatest }}</dt><dd>{{ curveLatest === null ? '—' : Math.round(curveLatest) }}</dd></div>
            <div><dt>{{ t.statAverage }}</dt><dd>{{ curveAverage === null ? '—' : curveAverage }}</dd></div>
            <div><dt>{{ t.statLowest }}</dt><dd>{{ curveLowest === null ? '—' : Math.round(curveLowest) }}</dd></div>
            <div><dt>{{ t.statHighest }}</dt><dd>{{ curveHighest === null ? '—' : Math.round(curveHighest) }}</dd></div>
          </dl>
        </header>
        <SwapChart
          v-if="curve.length"
          class="day-chart"
          :option="curveChartOption"
          :aria-label="t.curveChartAria"
        />
        <p v-else class="inline-alert" role="status">
          <Icon name="info" :size="14" />{{ t.curveNoSamples }}
        </p>
      </section>

      <!-- 它自己另取一次数、晚一拍才有；放在曲线下面，出来时首屏的大图不跟着跳。 -->
      <DeviationCard always />

      <ChartHold :ready="belowCharts">
      <!-- 24 小时压力曲线不跟这个开关走。放在曲线下面，才不会让人以为
           切 7 天 / 1 个月会改那张大图。 -->
      <TrendRangeBar />
      <CoverageNotice :requested-days="rangeDays" />
      <p v-if="!anyData && !error && appStatus?.coverage?.covered_days !== 0" class="inline-alert" role="status">
        <Icon name="info" :size="14" />
        {{ t.noneInRange }}
      </p>

      <!-- 生命体征、体重体成分、饮食摄入三组直接摊开：点进这一页就是来看它们的。 -->
      <SectionGroup :title="t.vitalsGroupTitle">
          <div v-if="vitalsCount" class="trend-grid" :style="vitalsStyle">
            <BloodPressureCard v-if="bloodPressure" class="trend-wide" v-bind="bloodPressure" />
            <MetricTrendCard
              v-for="card in vitalsCards"
              :key="card.metric"
              :class="{ 'trend-wide': stressWide && card.metric === 'stress' }"
              quiet-epochs
              :label="card.label"
              :info="card.metric"
              :series="card.series"
              :color="card.color"
              :unit="card.unit"
              :decimals="card.decimals ?? 0"
              :convert="card.convert"
              :show-spread="card.showSpread ?? false"
              :chart="card.chart ?? 'line'"
              :calendar-axis="card.calendarAxis ?? false"
              :empty-text="card.emptyText"
            />
          </div>
          <MissingMetricsRow :items="missingVitals" />
      </SectionGroup>
      <SectionGroup :title="t.bodyGroupTitle" art="body-scale">
          <p v-if="!bodyCards.length" class="inline-alert" role="status" :data-focus-keys="groupKeys.body">
            <Icon name="info" :size="14" />{{ t.bodyGroupEmpty }}
          </p>
          <div v-else class="trend-grid" :style="trendGridStyle(bodyCards.length)">
            <MetricTrendCard
              v-for="card in bodyCards"
              :key="card.metric"
              :label="card.label"
              :info="card.metric"
              :series="card.series"
              :color="card.color"
              :unit="card.unit"
              :decimals="card.decimals ?? 0"
              :convert="card.convert"
              :show-spread="card.showSpread ?? false"
              :empty-text="card.emptyText"
            />
          </div>
          <MissingMetricsRow :items="missingBody" />
          <!-- 没有 Zepp 体重秤也能自己记；录错的、同步来的错误称重在这里删（只改本机）。 -->
          <WeighInPanel />
      </SectionGroup>
      <SectionGroup :title="t.intakeGroupTitle" art="food-salad">
          <p v-if="!intakeCards.length" class="inline-alert" role="status" :data-focus-keys="groupKeys.intake">
            <Icon name="info" :size="14" />{{ officialOnly ? t.intakeNeedsAdvanced : t.intakeGroupEmpty }}
          </p>
          <template v-else>
            <MacroCard :series="series" />
            <div class="trend-grid" :style="trendGridStyle(intakeCards.length)">
              <MetricTrendCard
                v-for="card in intakeCards"
                :key="card.metric"
                :label="card.label"
                :info="card.metric"
                :series="card.series"
                :color="card.color"
                :unit="card.unit"
                :decimals="card.decimals ?? 0"
                :convert="card.convert"
                :chart="card.chart"
                :calendar-axis="card.calendarAxis ?? false"
                :empty-text="card.emptyText"
              />
            </div>
          </template>
          <MissingMetricsRow :items="missingIntake" />
      </SectionGroup>
      </ChartHold>
    </template>
  </section>
</template>

<style scoped src="./dayPanel.css"></style>
<style scoped src="./BodyStatus.css"></style>
