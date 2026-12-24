<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CHART_THEME, VChart, chartPalette } from '../lib/echartsSetup';
import Icon from '../components/Icon.vue';
import GlassPopover from '../components/GlassPopover.vue';
import MetricInfoButton from '../components/MetricInfoButton.vue';
import SectionGroup from '../components/SectionGroup.vue';
import StageRing from '../components/album/StageRing.vue';
import StageBar from '../components/StageBar.vue';
import NightTracks from '../components/NightTracks.vue';
import SkeletonBlock from '../components/SkeletonBlock.vue';
import { sleepStageLabel, sleepStageLabels } from '../lib/sleepStages';
import { useMessages } from '../i18n';

const t = useMessages(messages);
import EmptyState from '../components/EmptyState.vue';
import TonightNeed from '../components/sleep/TonightNeed.vue';
import AskAiButton from '../components/ask/AskAiButton.vue';
import { dayKey } from '../lib/aiTask/bridgeScale';
import PickDaysButton from '../components/cards/PickDaysButton.vue';
import DurationText from '../components/DurationText.vue';
import NightJournalPanel from '../components/sleepJournal/NightJournalPanel.vue';
import { localDay } from '../lib/album/album';
import { useSyncController } from '../composables/useSyncController';
import { useLoadingAfterMotion } from '../composables/useFirstLoad';
import { useDevices } from '../composables/useDevices';
import { dataProviderLabel, dataScopeLabel } from '../lib/labels';
import { isTauri, toUserMessage } from '../composables/useTauriApi';
import { formatDate, formatDateTime, formatDuration, formatTimeWithPeriod, isFiniteNumber } from '../lib/format';
import { minutesToHours } from '../lib/missingValues';
import { backend } from '../lib/bridge';
import { groupNaps } from '../lib/sleepNaps';
import SleepVersionsDialog from '../components/sleep/SleepVersionsDialog.vue';
import { sleepVersionsMessages } from '../components/sleep/sleepVersions.i18n';
import { useSleepVersions } from '../composables/useSleepVersions';
import { hiddenNapsMessages } from '../components/sleep/hiddenNaps.i18n';
import { useHiddenNaps } from '../composables/useHiddenNaps';
import { shapeTrack } from '../lib/nightTracks';
import { analyzeNocturnalHrNadir } from '../lib/sleepSignals';
import { useLaunchAsk } from '../composables/useLaunchAsk';
import { useSleepSignalsText } from '../components/sleep/sleepSignals.i18n';
import type { DeviceProfile, NightTrack, SleepSession, SleepStageSlice } from '../types';
import { sleepDetailMessages as messages } from './SleepDetail.i18n';
import { holdInPlace } from '../lib/motion/holdInPlace';
import { pageQuery, sleepPageQueries } from '../lib/pageQueries';
import { cached, peekAll } from '../lib/readCache';
import { afterMotion } from '../lib/motion/budget';
import { useRecordZoomOut } from '../composables/useRecordFocus';
import { DEVELOP_DELAY_MS, DEVELOP_GUARD_MS, markDeveloped, shouldDevelop, type InkPhase } from '../lib/motion/develop';
import { deviceNameText, undeterminedDevice } from '../lib/deviceName';

const route = useRoute();
defineOptions({ name: 'SleepDetail' });
const st = useSleepSignalsText();
const { launchAsk } = useLaunchAsk();
const { appStatus, dataRevision } = useSyncController();
const { maskIdentifier } = useDevices();
const session = ref<SleepSession | null>(null);
/* 问 AI 的窗口以这一晚醒来那天为终点（交给 AI 的睡眠也按醒来日归属）。 */
const night = computed(() => (session.value ? { date: dayKey(new Date(session.value.end_time)) } : null));
const weekSessions = ref<SleepSession[]>([]);
/* 同一天的小睡阶段片（只有官方授权给；2026-11 T-Rex 3 用户想看午睡的分段）。 */
const napSlices = ref<SleepStageSlice[]>([]);
/* 这一夜的逐点读数：接在分期图下面、共用一根时间轴；画不出来的（一夜只有一两个点）不占一行。 */
const nightTracks = shallowRef<NightTrack[]>([]);
const shownTracks = computed(() => {
  const s = session.value;
  if (!s) return [];
  const from = new Date(s.start_time).getTime();
  const span = new Date(s.end_time).getTime() - from;
  return nightTracks.value.filter((track) => shapeTrack(track, from, span) !== null);
});
const hrNadir = computed(() => {
  const s = session.value;
  if (!s || !shownTracks.value.length) return null;
  const from = new Date(s.start_time).getTime();
  const to = new Date(s.end_time).getTime();
  return analyzeNocturnalHrNadir(shownTracks.value, from, to);
});
const hrNadirMarker = computed(() => {
  const nadir = hrNadir.value;
  if (!nadir) return null;
  const time = formatTimeWithPeriod(nadir.nadirMs);
  return {
    atMs: nadir.nadirMs,
    pct: Math.round(nadir.progressPct * 1000) / 10,
    label: st.value.nadirTrackTag(time, nadir.nadirBpm),
    late: nadir.late,
  };
});
const nadirAlert = computed(() => {
  const nadir = hrNadir.value;
  if (!nadir?.late) return null;
  const time = formatTimeWithPeriod(nadir.nadirMs);
  const pct = Math.round(nadir.progressPct * 100);
  return {
    pill: st.value.nadirLatePill(time),
    what: st.value.nadirPopWhat(time, nadir.nadirBpm, nadir.earlyAvgBpm),
    why: st.value.nadirPopWhy,
    prompt: st.value.nadirAskPrompt(time, pct, nadir.nadirBpm, nadir.earlyAvgBpm),
  };
});
const nadirOpen = ref(false);
const nadirBtn = ref<HTMLElement | null>(null);
const nadirPop = ref<InstanceType<typeof GlassPopover> | null>(null);
const openNadirPop = () => {
  nadirOpen.value = true;
  void import('./AiComposer.vue').catch(() => undefined);
};
const askNadir = async () => {
  if (!nadirAlert.value || !night.value) return;
  const cardEl = nadirBtn.value?.closest<HTMLElement>('.stage-card') ?? null;
  void nadirPop.value?.close();
  await launchAsk({
    preset: {
      key: 'sleepLateNadir',
      categories: ['sleep', 'recovery', 'resting_hr', 'workout'],
      days: 7,
      daysBy: { sleep: 4, workout: 3, recovery: 7, resting_hr: 7 },
      detail: 'detailed',
    },
    prompt: nadirAlert.value.prompt,
    nightDate: night.value.date,
    sourceEl: cardEl,
  });
};
const naps = computed(() => groupNaps(napSlices.value).map((nap) => ({
  ...nap,
  stages: (['deep', 'light', 'rem', 'awake'] as const).map((tone) => ({ label: sleepStageLabel(tone), minutes: nap.minutes[tone], tone })),
})));
const device = ref<DeviceProfile>({});
const loading = ref(true);
const error = ref<string | null>(null);
const sleepId = computed(() => String(route.params.sleepId || ''));
/* 误判的睡眠或小睡：整条记录不限时长均可隐藏（回列表，在「已隐藏」里放回）；一段一段的小睡隐藏后留在这一页。 */
const h = useMessages(hiddenNapsMessages);
const router = useRouter();
const hiddenNaps = reactive(useHiddenNaps());
const hiddenHere = computed(() => hiddenNaps.items.filter((item) => item.sleepId === sleepId.value && item.napStart));
const canHide = computed(() => isTauri() && !!session.value);
const isShortSleep = computed(() => !!session.value && session.value.duration_minutes <= 240);
/** 正在离开：这一条已经不在了，不再重读成「没找到」。 */
let leaving = false;
const hideRecord = async () => {
  leaving = true;
  if (await hiddenNaps.set(sleepId.value, null, true)) void router.replace('/sleep');
  else leaving = false;
};
/* 云端把这一晚改掉之前的记录：有才出按钮，换完可能换了编号，跟过去。 */
const v = useMessages(sleepVersionsMessages);
const versions = reactive(useSleepVersions(sleepId, (next) => router.replace(`/sleep/${encodeURIComponent(next)}`)));
const versionsOpen = ref(false);
const versionsButton = ref<HTMLElement | null>(null);
const chooseVersion = async (id: number) => { if (await versions.choose(id)) versionsOpen.value = false; };
/* 列表缩放的第四档：Ctrl + 滚轮往外退回睡眠列表的日档、停在这一晚上（lib/album/recordZoom.ts）。 */
useRecordZoomOut({ kind: 'sleep', listName: 'SleepList', listPath: '/sleep', id: () => sleepId.value, day: () => (session.value ? localDay(session.value.start_time) : null) });
// 从概览的睡眠卡点进来之前，这一条多半已经预先读好了（lib/pageQueries.ts）：第一帧就是它，不放「加载中」。
const preloaded = isTauri() && sleepId.value ? peekAll(sleepPageQueries(sleepId.value)) : null;
if (preloaded) {
  session.value = preloaded[0];
  weekSessions.value = preloaded[1];
  nightTracks.value = preloaded[2];
  loading.value = false;
}
// 页面上看到的「加载中」：数据到了也等卡 ↔ 页的形变放完再换成内容（composables/useFirstLoad.ts）。
const shownLoading = useLoadingAfterMotion(loading);

const stages = computed(() => session.value ? [
  { label: sleepStageLabel('deep'), minutes: session.value.deep_minutes, tone: 'deep' as const },
  { label: sleepStageLabel('light'), minutes: session.value.light_minutes, tone: 'light' as const },
  { label: sleepStageLabel('rem'), minutes: session.value.rem_minutes, tone: 'rem' as const },
  { label: sleepStageLabel('awake'), minutes: session.value.awake_minutes, tone: 'awake' as const },
] : []);

const ringStages = computed(() => (session.value
  ? { deep: session.value.deep_minutes, light: session.value.light_minutes, rem: session.value.rem_minutes, awake: session.value.awake_minutes }
  : null));
const hasStages = computed(() => stages.value.some((stage) => isFiniteNumber(stage.minutes) && stage.minutes > 0));

const score = computed(() => {
  const value = session.value?.score;
  return isFiniteNumber(value) ? value : null;
});

/* 评分旁边的两行：近 7 晚（不含这一晚）的平均评分和这一晚差多少，夜里醒来几次。没有的那行不出。 */
const heroFacts = computed(() => {
  const facts: { key: string; label: string; value: string; delta?: { text: string; good: boolean } | null }[] = [];
  const others = weekSessions.value
    .filter((s) => s.sleep_id !== sleepId.value && isFiniteNumber(s.score) && s.score > 0)
    .map((s) => s.score as number);
  if (others.length) {
    const avg = Math.round(others.reduce((sum, v) => sum + v, 0) / others.length);
    const diff = score.value === null ? 0 : Math.round(score.value - avg);
    facts.push({ key: 'week', label: t.value.weekAvg, value: String(avg), delta: diff ? { text: `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`, good: diff > 0 } : null });
  }
  const wakes = session.value?.wake_count;
  if (isFiniteNumber(wakes) && wakes >= 0) facts.push({ key: 'wake', label: t.value.wokeUp, value: t.value.wakeTimes(Math.round(wakes)) });
  return facts;
});

/* 时长卡中间：几点睡着、几点醒，和这一晚的睡前日志（只有主睡眠记，和睡眠列表同一条线：至少 3 小时）。 */
const heroNight = computed(() => {
  const s = session.value;
  if (!s) return null;
  const asleep = formatTimeWithPeriod(s.start_time);
  const awake = formatTimeWithPeriod(s.end_time);
  const inBed = Math.max(0, Math.round((new Date(s.end_time).getTime() - new Date(s.start_time).getTime()) / 60000));
  return {
    date: localDay(s.end_time), asleep, awake, spanLabel: t.value.heroMeta(asleep, awake, formatDuration(inBed)),
    label: `${formatDate(s.start_time, 'auto')} · ${formatDuration(s.duration_minutes)}`, journal: (s.duration_minutes ?? 0) >= 180,
  };
});

const syncTimeLabel = computed(() => {
  if (session.value?.synced_at) return formatDateTime(session.value.synced_at, t.value.syncTimeMissing);
  if (appStatus.value?.last_cloud_sync_at) {
    return t.value.lastCloudSync(formatDateTime(appStatus.value.last_cloud_sync_at, t.value.syncTimeMissing));
  }
  return t.value.syncTimeMissing;
});

const timezoneLabel = computed(() => device.value.timezone || t.value.notProvided);
const deviceIdentifier = computed(() => maskIdentifier(device.value.device_id || session.value?.device_id));

// 周睡眠堆叠柱状图
const weeklyChartOption = computed(() => {
  if (!weekSessions.value.length) return null;
  const sorted = [...weekSessions.value].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
  
  const dates = sorted.map((s) => formatDate(s.start_time));

  const deepData = sorted.map((s) => minutesToHours(s.deep_minutes));
  const lightData = sorted.map((s) => minutesToHours(s.light_minutes));
  const remData = sorted.map((s) => minutesToHours(s.rem_minutes));
  const awakeData = sorted.map((s) => minutesToHours(s.awake_minutes));

  // 标出当前日高亮
  const currentIndex = sorted.findIndex((s) => s.sleep_id === sleepId.value);
  const palette = chartPalette.value;

  return {
    animation: false,
    grid: { left: 34, right: 12, top: 46, bottom: 24, containLabel: false },
    legend: {
      data: sleepStageLabels(),
      top: 0,
      right: 0,
      textStyle: { color: palette.axis, fontSize: 14.5 },
      itemWidth: 8,
      itemHeight: 8,
      icon: 'circle',
    },
    tooltip: {
      trigger: 'axis', triggerOn: 'mousemove|click', showDelay: 0, hideDelay: 0, transitionDuration: 0,
      // 不画指示框：以前这里是一个灰色的阴影框，把整根柱子框起来，看着多余。
      // 悬停的那一天由 tooltip 说明，柱子本身不动。
      axisPointer: { type: 'none' },
      backgroundColor: palette.tooltipBg,
      borderColor: palette.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: palette.tooltipText, fontSize: 15.5 },
      formatter: (params: Array<{ seriesName: string; value: number | null; name: string }>) => {
        if (!params || !params.length) return '';
        const name = params[0].name;
        const total = params.reduce((sum, p) => sum + (isFiniteNumber(p.value) ? p.value : 0), 0);
        let text = t.value.tooltipTotal(name, total.toFixed(1));
        params.forEach((p) => {
          text += isFiniteNumber(p.value)
            ? t.value.tooltipRow(p.seriesName, p.value)
            : t.value.tooltipRowMissing(p.seriesName);
        });
        return text;
      },
    },
    xAxis: {
      type: 'category',
      data: dates,
      axisLine: { lineStyle: { color: palette.gridSoft } },
      axisTick: { show: false },
      axisLabel: {
        color: (_val: string, index: number) => index === currentIndex ? palette.accent : palette.axis,
        fontSize: 14.5,
        fontWeight: (_val: string, index: number) => index === currentIndex ? 'bold' : 'normal',
      },
    },
    yAxis: {
      type: 'value',
      name: t.value.hoursAxis,
      nameTextStyle: { color: palette.axis, fontSize: 14.5, align: 'right' },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: palette.axis, fontSize: 14.5 },
      splitLine: { show: true, lineStyle: { color: palette.gridSoft, type: 'dashed' } },
    },
    series: [
      {
        name: sleepStageLabel('deep'),
        type: 'bar',
        stack: 'sleep',
        data: deepData,
        itemStyle: { color: chartPalette.value.series.sleep.deep },
        barWidth: 22,
      },
      {
        name: sleepStageLabel('light'),
        type: 'bar',
        stack: 'sleep',
        data: lightData,
        itemStyle: { color: chartPalette.value.series.sleep.light },
      },
      {
        name: sleepStageLabel('rem'),
        type: 'bar',
        stack: 'sleep',
        data: remData,
        itemStyle: { color: chartPalette.value.series.sleep.rem },
      },
      {
        name: sleepStageLabel('awake'),
        type: 'bar',
        stack: 'sleep',
        data: awakeData,
        itemStyle: {
          color: chartPalette.value.series.sleep.awake,
          borderRadius: [4, 4, 0, 0],
        },
      },
    ],
  };
});

let detailSeq = 0;

const loadDetail = async () => {
  if (leaving) return;
  const seq = ++detailSeq;
  // 已经是这一条（预先读好的、或者只是数据版本变了重读）：内容留着，读完原地换，不退回「加载中」。
  if (session.value?.sleep_id !== sleepId.value) loading.value = true;
  error.value = null;
  if (!isTauri()) {
    loading.value = false;
    return;
  }
  try {
    const [detailQuery, recentQuery, tracksQuery] = sleepPageQueries(sleepId.value);
    const [detail, recent, napStages, tracks] = await Promise.all([
      cached(detailQuery),
      cached(recentQuery).catch(() => []),
      backend.getSleepNapStages(sleepId.value).catch(() => []),
      cached(tracksQuery).catch(() => []),
    ]);
    if (seq !== detailSeq) return;
    const profile = detail
      ? await cached(pageQuery.deviceProfile(detail.device_id, detail.source_scope))
        .catch(undeterminedDevice)
      : {};
    if (seq !== detailSeq) return;
    session.value = detail;
    weekSessions.value = recent;
    napSlices.value = napStages;
    nightTracks.value = tracks;
    device.value = profile;
  } catch (cause) {
    if (seq !== detailSeq) return;
    error.value = toUserMessage(cause, t.value.loadFailed);
  } finally {
    if (seq === detailSeq) loading.value = false;
  }
};

// 第一帧用的是先前读好的数据：重读等形变放完再做，晚到的结果不在形变途中改页面（lib/motion/budget.ts）。
onMounted(() => { if (preloaded) afterMotion(() => { void loadDetail(); }); else void loadDetail(); });
watch([dataRevision, sleepId], () => void loadDetail());

/* 一夜显影（lib/motion/develop.ts）：首屏的得分圆环和分期条从第一帧起形状完整、墨色偏淡，形变落定后一起变成实色
   （分期条从左往右、圆环从 12 点顺时针，同一时长同一曲线）。每条记录一次运行只显影一次；同一页换了记录不再显影。 */
const ink = ref<InkPhase>(shouldDevelop(`sleep:${sleepId.value}`) ? 'latent' : 'solid');
let inkTimers: number[] = [];
const solidNow = () => { inkTimers.forEach(clearTimeout); inkTimers = []; ink.value = 'solid'; };
watch(() => !shownLoading.value && !!session.value, (ready) => {
  if (!ready || ink.value !== 'latent') return;
  markDeveloped(`sleep:${sleepId.value}`);
  inkTimers.push(window.setTimeout(() => { if (ink.value === 'latent') solidNow(); }, DEVELOP_GUARD_MS));
  afterMotion(() => {
    if (ink.value !== 'latent') return;
    inkTimers.push(window.setTimeout(() => { if (ink.value === 'latent') ink.value = 'develop'; }, DEVELOP_DELAY_MS));
  });
}, { immediate: true, flush: 'post' });
watch(sleepId, () => { if (ink.value !== 'solid') solidNow(); });
onBeforeUnmount(() => inkTimers.forEach(clearTimeout));

/* 官方授权那一份（sleep_id 以 official: 开头）标成官方授权，不再笼统写「Zepp 云端」。 */
const providerLabel = computed(() => (session.value?.sleep_id.startsWith('official:') ? t.value.providerOfficial : dataProviderLabel()));
const deviceLabel = computed(() => deviceNameText(device.value));
const metaSummary = computed(() => [providerLabel.value, deviceLabel.value].filter(Boolean).join(' · '));
</script>

<template>
  <section class="page sleep-page" aria-labelledby="sleep-detail-title">
    <header class="page-heading">
      <div>
        <h1 id="sleep-detail-title">{{ t.title }}</h1>
        <p v-if="session">{{ formatDate(session.start_time, 'long') }}</p>
      </div>
      <!-- 睡眠也能单独问 AI、挑几晚交给 AI（10-07 用户反馈：点进来没有入口）。 -->
      <span class="heading-actions">
        <button v-if="session && versions.items.length" ref="versionsButton" class="pill-button quiet" type="button" @click="versionsOpen = true">{{ versions.items.some((item) => item.latest) ? v.forward : v.back }}</button>
        <button v-if="canHide" class="pill-button quiet" type="button" :title="h.hideHint" :disabled="hiddenNaps.busy" @click="hideRecord">{{ isShortSleep ? h.hide : h.hideSleep }}</button>
        <PickDaysButton category="sleep" :label="t.askLabel" tint="var(--sleep)" :format="(minutes: number) => formatDuration(minutes)" />
        <AskAiButton metric="sleep_score" :night="night" :label="t.askLabel" card=".sleep-hero" />
      </span>
    </header>

    <SleepVersionsDialog v-if="versionsOpen && session && versions.items.length" :session="session" :items="versions.items" :busy="versions.busy" :error="versions.error" :origin="versionsButton" @close="versionsOpen = false" @choose="chooseVersion" />
    <p v-if="hiddenNaps.error" class="hide-error" role="alert">{{ hiddenNaps.error }}</p>
    <Transition name="skeleton-out" @before-leave="holdInPlace">
      <div v-if="shownLoading" class="detail-loading" role="status" :aria-label="t.loadingDetail"><SkeletonBlock height="132px" /><SkeletonBlock height="420px" /></div>
    </Transition>
    <template v-if="!shownLoading">
    <EmptyState v-if="error" tone="error" :title="t.loadFailedTitle" :message="error">
      <button class="button button-secondary" type="button" @click="loadDetail">{{ t.retry }}</button>
    </EmptyState>
    <EmptyState v-else-if="!session" :title="t.notFoundTitle" :message="t.notFoundMessage" />

    <template v-else>
      <!-- 这一晚 | 睡前日志 | 今晚需睡：三张并排，没有的那张不出、剩下的补满。 -->
      <div class="hero-row">
        <article class="sleep-hero" :aria-label="t.heroAria">
          <!-- 整圈按四个分期的占比分色（和月、年档的环同一种画法），圈中是评分。 -->
          <div class="hero-score">
            <StageRing v-if="score !== null || hasStages" class="hero-ring" :stages="ringStages" :value="score" :stroke="4" :ink="ink" :label="t.scoreKicker" />
            <strong v-else class="score-empty">—</strong>
            <p class="kicker">{{ t.scoreKicker }}<MetricInfoButton metric="sleep_score" :label="t.scoreKicker" /></p>
          </div>
          <div class="hero-duration">
            <p class="kicker">{{ t.durationKicker }}<MetricInfoButton metric="sleep_duration" :label="t.durationKicker" /></p>
            <p class="value"><DurationText :minutes="session.duration_minutes" :empty="t.notProvided" /></p>
          </div>
          <!-- 分期明细就在下面「睡眠阶段」卡里，这里不再列一遍：换成这一晚和近几晚比、夜里醒了几次。 -->
          <dl v-if="heroFacts.length" class="hero-facts">
            <div v-for="fact in heroFacts" :key="fact.key">
              <dt>{{ fact.label }}</dt>
              <dd>{{ fact.value }}<span v-if="fact.delta" :class="['hero-delta', fact.delta.good ? 'good' : 'bad']">{{ fact.delta.text }}</span></dd>
            </div>
          </dl>
          <p v-if="heroNight" class="hero-span" role="img" :aria-label="heroNight.spanLabel">
            <span><Icon name="moon" :size="16" /><b>{{ heroNight.asleep }}</b></span>
            <i aria-hidden="true" />
            <span><b>{{ heroNight.awake }}</b><Icon name="sun" :size="16" /></span>
          </p>
        </article>
        <NightJournalPanel v-if="heroNight?.journal" class="hero-side" :date="heroNight.date" :label="heroNight.label" />
        <TonightNeed v-if="heroNight?.date === dayKey()" class="hero-side" />
      </div>

      <!-- 睡眠阶段 -->
      <section class="surface-card stage-card" :aria-label="t.stagesAria">
        <div class="stage-head">
          <h2>{{ t.stagesTitle }}<MetricInfoButton metric="sleep_stages" :label="t.stagesTitle" /></h2>
          <div class="stage-actions">
            <button
              v-if="nadirAlert"
              ref="nadirBtn"
              type="button"
              class="nadir-alert"
              aria-haspopup="dialog"
              :aria-expanded="nadirOpen"
              @click="openNadirPop"
            >
              <span class="nadir-alert-bang" aria-hidden="true">!</span>
              <span class="nadir-alert-text">{{ nadirAlert.pill }}</span>
              <Icon name="chevron-down" :size="13" class="nadir-alert-caret" />
            </button>
            <GlassPopover
              v-if="nadirOpen && nadirAlert"
              ref="nadirPop"
              :anchor="nadirBtn"
              labelledby="sleep-nadir-pop-title"
              :width="380"
              @close="nadirOpen = false"
            >
              <h2 id="sleep-nadir-pop-title" class="nadir-pop-title" data-pop-item>
                <span class="nadir-pop-mark" aria-hidden="true"><Icon name="heart" :size="15" /></span>{{ st.nadirPopTitle }}
              </h2>
              <section class="nadir-pop-section" data-pop-item>
                <h3>{{ st.nadirPopWhatHead }}</h3>
                <p>{{ nadirAlert.what }}</p>
              </section>
              <section class="nadir-pop-section" data-pop-item>
                <h3>{{ st.nadirPopWhyHead }}</h3>
                <p>{{ nadirAlert.why }}</p>
              </section>
              <button type="button" class="nadir-pop-ask" data-pop-item @click="askNadir">
                <Icon name="spark" :size="15" />
                <span>{{ st.nadirAskCta }}</span>
                <Icon name="arrow-right" :size="15" />
              </button>
            </GlassPopover>
            <p>{{ formatTimeWithPeriod(session.start_time) }} – {{ formatTimeWithPeriod(session.end_time) }}</p>
          </div>
        </div>
        <StageBar
          :stages="stages"
          :slices="session.stages"
          :range-start="session.start_time"
          :range-end="session.end_time"
          :tracked="shownTracks.length > 0"
          :ink="ink"
        >
          <template #tracks="{ point, pin, leave, ...axis }">
            <NightTracks v-bind="axis" :tracks="shownTracks" :hr-nadir="hrNadirMarker" :ink="ink" @point="point" @pin="pin" @leave="leave" />
          </template>
        </StageBar>
      </section>

      <!-- 小睡：一段一条阶段条，没有就整张卡不出现。 -->
      <section v-if="naps.length || hiddenHere.length" class="surface-card stage-card" :aria-label="t.napsTitle">
        <div v-for="nap in naps" :key="nap.start" class="nap-block">
          <div class="stage-head">
            <h2>{{ t.napsTitle }}</h2>
            <div class="stage-actions">
              <p>{{ formatTimeWithPeriod(nap.start) }} – {{ formatTimeWithPeriod(nap.end) }} · {{ t.napAsleep(formatDuration(nap.asleepMinutes)) }}</p>
              <button class="pill-button quiet" type="button" :title="h.hideHint" :disabled="hiddenNaps.busy" @click="hiddenNaps.set(sleepId, nap.start, true)">{{ h.hide }}</button>
            </div>
          </div>
          <StageBar :stages="nap.stages" :slices="nap.slices" :range-start="nap.start" :range-end="nap.end" />
        </div>
        <div v-for="item in hiddenHere" :key="item.napStart ?? ''" class="nap-hidden">
          <span>{{ h.hidden }}</span>
          <span class="nap-hidden-time">{{ formatTimeWithPeriod(item.startTime) }} – {{ formatTimeWithPeriod(item.endTime) }}</span>
          <button class="pill-button quiet" type="button" :disabled="hiddenNaps.busy" @click="hiddenNaps.set(item.sleepId, item.napStart, false)">{{ h.restore }}</button>
        </div>
      </section>

      <!-- 近 7 天结构摊开；来源与设备偏技术，默认收起。 -->
          <section v-if="weeklyChartOption" class="surface-card chart-card" :aria-label="t.weeklyAria">
            <div class="stage-head">
              <h2>{{ t.weeklyTitle }}<MetricInfoButton metric="sleep_weekly" :label="t.weeklyTitle" /></h2>
              <p>{{ t.weeklySub }}</p>
            </div>
            <VChart class="weekly-sleep-chart" :key="CHART_THEME" :theme="CHART_THEME" :option="weeklyChartOption" autoresize role="img" :aria-label="t.weeklyChartAria" />
          </section>
        <SectionGroup :title="t.metaAria" :summary="metaSummary" art="state-watch" collapsible>
          <section class="meta-grid" :aria-label="t.metaAria">
            <article class="surface-card meta-card">
              <p class="meta-title"><Icon name="cloud" :size="15" />{{ t.sourceTitle }}</p>
              <dl>
                <div>
                  <dt>{{ t.sourceProvider }}</dt>
                  <dd>{{ providerLabel }}</dd>
                </div>
                <div>
                  <dt>{{ t.sourceScope }}</dt>
                  <dd>{{ dataScopeLabel(session.source_scope) }}</dd>
                </div>
                <div>
                  <dt>{{ t.syncedAt }}</dt>
                  <dd>{{ syncTimeLabel }}</dd>
                </div>
                <div>
                  <dt>{{ t.timezone }}</dt>
                  <dd>{{ timezoneLabel }}</dd>
                </div>
              </dl>
            </article>
            <article class="surface-card meta-card">
              <p class="meta-title"><Icon name="watch" :size="15" />{{ t.deviceTitle }}</p>
              <dl>
                <div>
                  <dt>{{ t.deviceName }}</dt>
                  <dd>{{ deviceLabel || t.notProvided }}</dd>
                </div>
                <div>
                  <dt>{{ t.deviceFirmware }}</dt>
                  <dd>{{ device.firmware || t.notProvided }}</dd>
                </div>
                <div>
                  <dt>{{ t.deviceId }}</dt>
                  <dd>{{ deviceIdentifier }}</dd>
                </div>
              </dl>
            </article>
          </section>
          <p class="note">{{ t.footnote }}</p>
        </SectionGroup>
    </template>
    </template>
  </section>
</template>

<style scoped src="./SleepDetail.css"></style>
