<script setup lang="ts">
/* 一张逐点折线图（心率 / 配速 / 海拔 / 步频）。台前调度（2026-11-13）起一图一卡，可以单独上舞台、并排、收进侧栏。
   图的配置在 lib/workoutCharts.ts，统计在 useWorkoutPresentation。
   心率 / 配速卡支持原地切换「对照」模式：按共同里程直接叠加另一条跑步的虚线参考曲线。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DesignIconName } from '../DesignIcon.vue';
import GlyphTile from '../GlyphTile.vue';
import Icon from '../Icon.vue';
import GlassPopover from '../GlassPopover.vue';
import ElevationFacts from './ElevationFacts.vue';
import ShareBar, { type ShareSegment } from './ShareBar.vue';
import WorkoutIntervalsStrip from './WorkoutIntervalsStrip.vue';
import type { SlopeShare } from '../../lib/elevationProfile';
import type { ChartStat } from '../../composables/useWorkoutPresentation';
import type { OverlayPeer } from '../../composables/useWorkoutOverlay';
import type { GlyphTone } from '../../lib/glyphs';
import type { RhythmModel, WorkoutAskSignal } from '../../lib/workoutSignals';
import { CHART_THEME, VChart } from '../../lib/echartsSetup';
import { lessMotion } from '../../lib/motion/lessMotion';
import { CHART_TYPE, chartTier, fitTicks, withDetail, withFontSize, type ChartDetail, type ChartTier, type lineOption } from '../../lib/workoutCharts';
import { axisFixed, fixedAxis, isFixedAxisKey, toggleAxisFixed } from '../../lib/chartAxisMode';
import { workoutAskPresets } from '../../lib/metricAsk';
import { formatDistance } from '../../lib/format';
import { intlLocale, useMessages } from '../../i18n';
import { useAskText } from '../ask/ask.i18n';
import { useCompareText } from './compare.i18n';
import { useLaunchAsk } from '../../composables/useLaunchAsk';
import { axisPointerTime, setRouteCursor } from '../../composables/useRouteCursor';
import { setHoverFocusSpan, workoutFocusSpan, type WorkoutFocusSpan } from '../../composables/useWorkoutFocusSpan';
import { workoutDetailMessages } from '../../views/WorkoutDetail.i18n';

const props = defineProps<{
  card: {
    key: string; title: string; unit: string; option: NonNullable<ReturnType<typeof lineOption>>; detail?: ChartDetail;
    stats: ChartStat[] | null; icon: DesignIconName; tone: GlyphTone;
    /** 海拔卡：坡度分布（大档画在图下）。 */
    slope?: SlopeShare | null;
    /** 心率卡：各区间时长（大档带图例，中小档是一条细条）。 */
    zoneShare?: ShareSegment[] | null;
    /** 本场各分段的时间窗（滑过任意一张图时自动同步点亮对应分段选区）。 */
    focusSpans?: WorkoutFocusSpan[];
  };
  /** 全跑步自适应分段节奏条（间歇 / 计圈 / 1 公里），嵌在心率图下方并与全页图表联动。 */
  rhythm?: RhythmModel | null;
  driftTip?: string | null;
  /** 检测到漂移 / 步频锁 / 间歇掉速时，在心率卡顶栏给出醒目红色感叹号警醒并一键引导问 AI。 */
  signal?: WorkoutAskSignal | null;
  workoutId?: string;
  /** 原位叠图对照：激活时心率 / 配速图切到共同里程双曲线。 */
  overlayOption?: Record<string, unknown> | null;
  comparePeers?: OverlayPeer[];
  activeCompareId?: string | null;
}>();
const emit = defineEmits<{ selectCompare: [workoutId: string | null] }>();

const t = useMessages(workoutDetailMessages);
const askText = useAskText();
const ct = useCompareText();
const { launchAsk } = useLaunchAsk();
const root = ref<HTMLElement | null>(null);
const tier = ref<ChartTier>('sm');
/** 图本身的高（刻度疏密跟着它走，lib/workoutCharts.fitTicks）。 */
const plotH = ref(0);

const cmpOpen = ref(false);
const cmpBtn = ref<HTMLElement | null>(null);
const cmpPop = ref<InstanceType<typeof GlassPopover> | null>(null);
const canCompareHere = computed(() =>
  ['heart', 'pace', 'altitude', 'cadence'].includes(props.card.key) && (props.comparePeers?.length ?? 0) > 0);
const shortDate = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(iso));
const activePeer = computed(() => props.comparePeers?.find((p) => p.workoutId === props.activeCompareId) ?? null);
const cmpLabel = computed(() => (activePeer.value ? ct.value.overlayActive(shortDate(activePeer.value.startTime)) : ct.value.overlayToggle));
const choosePeer = async (id: string | null) => {
  await cmpPop.value?.close();
  emit('selectCompare', id);
};

const signalAlert = computed(() => {
  const s = props.signal;
  if (!s) return null;
  if (s.kind === 'drift') {
    return {
      presetKey: 'workoutDrift' as const,
      badge: askText.value.signalDriftBadge(s.pct.toFixed(1), s.onsetKm),
      prompt: askText.value.workoutDrift(s.pct.toFixed(1), s.onsetKm),
    };
  }
  if (s.kind === 'cadenceLock') {
    return {
      presetKey: 'workoutCadenceLock' as const,
      badge: askText.value.signalCadenceBadge,
      prompt: askText.value.workoutCadenceLock(s.startKm, s.endKm),
    };
  }
  return {
    presetKey: 'workoutIntervalFade' as const,
    badge: askText.value.signalFadeBadge(s.slowdownPct.toFixed(1)),
    prompt: askText.value.workoutIntervalFade(s.slowdownPct.toFixed(1)),
  };
});

const askAboutSignal = (event: MouseEvent) => {
  const alert = signalAlert.value;
  if (!alert || !props.workoutId) return;
  const preset = workoutAskPresets(alert.presetKey)[0]!;
  void launchAsk({
    preset,
    prompt: alert.prompt,
    workoutId: props.workoutId,
    sourceEl: (event.currentTarget as HTMLElement | null) ?? root.value,
    anySize: true,
  });
};
/** 能固定纵轴的图（心率、步频）：固定时几次运动的图能直接比高低。 */
const axisKey = computed(() => (isFixedAxisKey(props.card.key) ? props.card.key : null));
const axisPinned = computed(() => axisKey.value !== null && axisFixed(axisKey.value));
const toggleAxis = () => { if (axisKey.value) toggleAxisFixed(axisKey.value); };
const based = computed(() => {
  const { option: base } = props.card;
  if (!axisKey.value || !axisPinned.value) return base;
  return { ...base, yAxis: { ...base.yAxis, ...fixedAxis(axisKey.value, base.series[0].data.map((point) => point[1])) } };
});
const option = computed(() => {
  const detailed = props.card.detail ? withDetail(based.value, tier.value, props.card.detail) : based.value;
  const sized = withFontSize(detailed, tier.value);
  return plotH.value ? fitTicks(sized, plotH.value - 40) : sized;
});
const isOverlay = computed(() => Boolean(props.overlayOption));
/** 指着某一段（节奏条、分段表、图上的某一刻）时在每张图上点亮它：画在悬停层里，不重画图。 */
const focusBands = computed(() => {
  const span = workoutFocusSpan.value;
  if (!span || isOverlay.value) return [];
  return [
    { from: span.start, to: span.end, color: 'color-mix(in srgb, var(--pace) 15%, transparent)' },
    ...(span.secondary ? [{ from: span.secondary.start, to: span.secondary.end, color: 'color-mix(in srgb, var(--ink) 8%, transparent)' }] : []),
  ];
});
const activeOption = computed(() => (props.overlayOption ?? option.value));
const activeGroup = computed(() => (isOverlay.value ? 'workout-compare' : 'workout-series'));
const chartKey = computed(() => `${CHART_THEME.value}:${isOverlay.value ? 'cmp' : 'base'}`);
watch(isOverlay, () => {
  if (lessMotion()) return;
  void nextTick(() => {
    const el = root.value?.querySelector<HTMLElement>('.series-chart');
    el?.animate?.([{ opacity: 0.15 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
  });
});

const showSlope = computed(() => tier.value === 'lg' && !!props.card.slope && !isOverlay.value);
const showZones = computed(() => !!props.card.zoneShare?.length && !isOverlay.value);
/** 数字长（配速 5'30"、四位数海拔）时降一档字号，免得一排挤不下被截。 */
const longStats = computed(() => (props.card.stats ?? []).some((stat) => stat.value.length > 5));
/** 这一档的字号（lib/workoutCharts.ts 的 CHART_TYPE，图里的字也从那里取）。 */
const typeVars = computed(() => {
  const type = CHART_TYPE[tier.value];
  return { '--chart-num': `${longStats.value ? type.numLong : type.num}px`, '--chart-label': `${type.label}px`, '--share-label': `${type.label}px`, '--share-value': `${type.label + 1.5}px` };
});

let observer: ResizeObserver | null = null;
let rafId = 0;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    const { width, height } = entry.contentRect;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      const next = chartTier(width, height);
      if (next !== tier.value) tier.value = next;
      const el = root.value?.querySelector<HTMLElement>('.series-chart');
      const h = el ? Math.round(el.clientHeight / 20) * 20 : 0;
      if (h && h !== plotH.value) plotH.value = h;
    });
  });
  if (root.value) observer.observe(root.value);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(rafId);
  observer?.disconnect();
  setRouteCursor(null);
});

const onAxisPointer = (event: object) => {
  if (isOverlay.value) return;
  const time = axisPointerTime(event as Parameters<typeof axisPointerTime>[0]);
  setRouteCursor(time);
  if (time === null) {
    setHoverFocusSpan(null);
    return;
  }
  const hit = props.card.focusSpans?.find((span) => time >= span.start && time <= span.end) ?? null;
  setHoverFocusSpan(hit);
};
</script>

<template>
  <section ref="root" :class="['surface-card', 'chart-card', `tone-${card.tone}`, `tier-${tier}`, { 'has-tail': Boolean((!isOverlay && rhythm?.items?.length) || showZones || $slots.default) }]" :style="typeVars" :aria-label="card.title">
    <div class="chart-head">
      <GlyphTile :name="card.icon" :tone="card.tone" :size="34" />
      <p class="card-title">{{ card.title }} <em>{{ card.unit }}</em></p>
      <div class="head-tools" @pointerdown.stop>
        <button
          v-if="canCompareHere"
          ref="cmpBtn"
          type="button"
          :class="['cmp-switch', { active: !!activeCompareId }]"
          aria-haspopup="dialog"
          :aria-expanded="cmpOpen"
          @click="cmpOpen = true"
        >
          <span>{{ cmpLabel }}</span>
          <Icon name="chevron-down" :size="12" class="cmp-caret" />
        </button>
        <GlassPopover
          v-if="cmpOpen && canCompareHere"
          ref="cmpPop"
          :anchor="cmpBtn"
          :labelledby="`cmp-pop-${card.key}`"
          :width="320"
          @close="cmpOpen = false"
        >
          <h2 :id="`cmp-pop-${card.key}`" class="cmp-pop-title" data-pop-item>{{ ct.overlayPopTitle }}</h2>
          <p class="cmp-pop-hint" data-pop-item>{{ ct.overlayPopHint }}</p>
          <div class="cmp-pop-list" data-pop-item>
            <button
              v-for="peer in comparePeers"
              :key="peer.workoutId"
              type="button"
              :class="['cmp-pop-item', { active: activeCompareId === peer.workoutId }]"
              @click="choosePeer(peer.workoutId)"
            >
              <span class="cmp-date">{{ shortDate(peer.startTime) }}</span>
              <span class="cmp-name">{{ peer.title }}</span>
              <span class="cmp-meta">
                <template v-if="peer.distanceM">{{ formatDistance(peer.distanceM) }}</template>
                <template v-if="peer.avgHr"> · {{ peer.avgHr }} bpm</template>
              </span>
            </button>
          </div>
          <button v-if="activeCompareId" type="button" class="cmp-pop-clear" data-pop-item @click="choosePeer(null)">
            {{ ct.overlayExit }}
          </button>
        </GlassPopover>
        <button v-if="axisKey && !isOverlay" type="button" class="axis-switch" :aria-pressed="axisPinned" :title="axisPinned ? t.axisFixed : t.axisFit" :aria-label="t.axisFixed" @click="toggleAxis"><Icon name="lock" :size="14" /></button>
      </div>
      <button
        v-if="signalAlert && workoutId && !isOverlay"
        type="button"
        class="signal-alert"
        :title="signalAlert.prompt"
        @pointerdown.stop
        @click="askAboutSignal"
      >
        <span class="signal-bang" aria-hidden="true">!</span>
        <span class="signal-text">{{ signalAlert.badge }}</span>
        <span class="signal-cta"><Icon name="spark" :size="12" />{{ askText.signalAskAction }}</span>
      </button>
    </div>
    <dl v-if="card.stats" :class="['chart-stats', { long: longStats }]" :style="{ '--stat-count': card.stats.length }">
      <div v-for="stat in card.stats" :key="stat.label"><dt>{{ stat.label }}</dt><dd>{{ stat.value }}</dd></div>
    </dl>
    <VChart class="series-chart" :key="chartKey" :theme="CHART_THEME" :group="activeGroup" :option="activeOption" :focus-bands="focusBands" autoresize role="img" :aria-label="t.chartAria(card.title)" @update-axis-pointer="onAxisPointer" />
    <WorkoutIntervalsStrip v-if="!isOverlay && rhythm?.items?.length" class="chart-extra" :rhythm="rhythm" :drift-tip="driftTip" />
    <ElevationFacts v-if="showSlope" class="chart-extra" :slope="card.slope ?? null" :facts="false" />
    <ShareBar v-if="showZones" :class="['chart-extra', { thin: tier === 'sm' }]" :title="t.chartZoneShare" :segments="card.zoneShare!" :compact="tier === 'sm'" />
    <div v-if="$slots.default" class="chart-tail"><slot :compact="tier === 'sm'" /></div>
  </section>
</template>

<style scoped>
.chart-card {
  --chart-tone: var(--accent);
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 13px 15px 11px;
  border-radius: var(--radius-lg);
  container-type: inline-size;
}
.chart-card::before { position: absolute; inset: 0 18px auto; height: 2px; content: ''; border-radius: 0 0 2px 2px; background: linear-gradient(90deg, var(--chart-tone), transparent); }
.chart-card.tone-heart { --chart-tone: var(--heart); }
.chart-card.tone-pace { --chart-tone: var(--pace); }
.chart-card.tone-altitude { --chart-tone: var(--altitude); }
.chart-card.tone-activity { --chart-tone: var(--activity); }
.chart-head {
  display: grid;
  flex: none;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 7px 9px;
  min-width: 0;
}
.card-title { min-width: 0; margin: 0; overflow: hidden; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.head-tools {
  grid-column: 4;
  grid-row: 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
}
.cmp-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-radius: 999px;
  background: var(--mat-inset);
  box-shadow: var(--mat-inset-shadow);
  color: var(--muted);
  font: inherit;
  font-size: var(--fs-2xs);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}
.cmp-switch:hover { background: color-mix(in srgb, var(--ink) 8%, var(--mat-inset)); color: var(--ink); }
.cmp-switch.active {
  background: color-mix(in srgb, var(--pace) 18%, var(--mat-inset));
  color: var(--pace);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pace) 38%, transparent);
}
.cmp-switch:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.cmp-caret { opacity: 0.75; transition: transform 150ms ease; }
.cmp-switch[aria-expanded='true'] .cmp-caret { transform: rotate(180deg); }

.cmp-pop-title { margin: 2px 0 2px; color: var(--ink); font-size: var(--fs-sm); font-weight: 700; }
.cmp-pop-hint { margin: 0 0 8px; color: var(--muted); font-size: var(--fs-xs); line-height: 1.5; }
.cmp-pop-list { display: grid; gap: 3px; }
.cmp-pop-item {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-xs);
  text-align: left;
  cursor: pointer;
}
.cmp-pop-item:hover { background: color-mix(in srgb, var(--ink) 7%, transparent); }
.cmp-pop-item.active { background: color-mix(in srgb, var(--pace) 15%, transparent); color: var(--pace); }
.cmp-date { color: var(--subtle); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cmp-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmp-meta { color: var(--subtle); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cmp-pop-clear {
  margin-top: 6px;
  padding: 7px 10px;
  border: 0;
  border-top: 1px solid var(--mat-line);
  border-radius: 0 0 8px 8px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  text-align: center;
  cursor: pointer;
}
.cmp-pop-clear:hover { color: var(--ink); }

.signal-alert {
  grid-column: 3;
  grid-row: 1;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  min-width: 0;
  min-height: 26px;
  padding: 2px 9px 2px 5px;
  border: 1px solid color-mix(in srgb, var(--heart) 38%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--heart) 11%, var(--mat-inset));
  color: var(--ink);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 150ms ease, border-color 150ms ease;
}
.signal-alert:hover {
  border-color: color-mix(in srgb, var(--heart) 62%, transparent);
  background: color-mix(in srgb, var(--heart) 18%, var(--mat-inset));
}
.signal-alert:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.signal-bang {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: var(--heart);
  color: #fff;
  font-family: var(--font-num);
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
.signal-text { min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.signal-cta {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  padding-left: 7px;
  border-left: 1px solid color-mix(in srgb, var(--heart) 26%, transparent);
  color: var(--heart);
  font-weight: 650;
  white-space: nowrap;
}
@container (max-width: 680px) {
  .chart-head { grid-template-columns: auto minmax(0, 1fr) auto; }
  .head-tools { grid-column: 3; grid-row: 1; }
  .signal-alert { grid-column: 1 / -1; grid-row: 2; justify-self: start; }
}
.axis-switch { display: grid; flex: none; place-items: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--subtle); cursor: pointer; }
.axis-switch:hover { background: var(--glass-press); color: var(--ink); }
.axis-switch[aria-pressed='true'] { background: color-mix(in srgb, var(--chart-tone) 16%, transparent); color: var(--chart-tone); }
.axis-switch:focus-visible { outline: 2px solid var(--focus); }
.card-title em { color: var(--subtle); font-size: var(--fs-sm); font-style: normal; font-weight: 400; }
.chart-stats {
  display: grid;
  flex: none;
  grid-template-columns: repeat(var(--stat-count), minmax(0, 1fr));
  margin: 8px 0 4px;
  font-variant-numeric: tabular-nums;
}
.chart-stats div { display: flex; flex-direction: column-reverse; gap: 2px; min-width: 0; padding: 1px 12px; }
.chart-stats div:first-child { padding-left: 2px; }
.chart-stats div + div { border-left: 1px solid var(--mat-line); }
.chart-stats dt { overflow: hidden; color: var(--subtle); font-size: var(--chart-label, var(--fs-2xs)); text-overflow: ellipsis; white-space: nowrap; }
.chart-stats dd { margin: 0; color: var(--ink); font-family: var(--font-num); font-size: var(--chart-num, var(--fs-3xl)); font-weight: 600; line-height: 1.2; white-space: nowrap; }
@container (max-width: 440px) {
  .chart-stats { grid-template-columns: repeat(min(var(--stat-count), 3), minmax(0, 1fr)); row-gap: 8px; }
  .chart-stats dd { font-size: min(var(--chart-num, var(--fs-xl)), var(--fs-xl)); }
  .chart-stats div:nth-child(3n + 1) { padding-left: 2px; border-left: 0; }
}
@container (max-width: 300px) {
  .chart-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .chart-stats div:nth-child(3n + 1) { padding-left: 12px; border-left: 1px solid var(--mat-line); }
  .chart-stats div:nth-child(2n + 1) { padding-left: 2px; border-left: 0; }
}
.chart-extra { flex: none; margin: 6px 2px 2px; }
.chart-extra.thin { margin: 4px 2px 0; }
.chart-tail { flex: none; margin: 8px 2px 0; padding-top: 8px; border-top: 1px solid var(--mat-line); }
.chart-tail:empty { display: none; }
.series-chart { flex: 1 0 auto; width: 100%; height: max(116px, calc(clamp(160px, 32cqw, 290px) + var(--fill-extra, 0px))); }
.chart-card.has-tail .series-chart { height: max(112px, calc(clamp(118px, 19cqw, 185px) + var(--fill-extra, 0px))); }
</style>
