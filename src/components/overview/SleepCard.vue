<script setup lang="ts">
/* 概览的睡眠卡：最近一觉的总时长，下面是这一夜的起伏（清醒在上、深睡在下），每一层右边写着这个分期一共多久。
   没有逐段记录的那些晚上，中间退回一条阶段比例条。
   只有这一觉是今天早上醒来的才叫「昨晚」；两天没同步时写那一觉醒来的日期，不冒充昨晚。 */
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ObjectArt from '../art/ObjectArt.vue';
import Icon from '../Icon.vue';
import RollingNumber from '../RollingNumber.vue';
import { formatClockFace, isFiniteNumber } from '../../lib/format';
import { cached } from '../../lib/readCache';
import { displayDateTimeFormatter } from '../../lib/dateTime';
import { sleepStageLabel } from '../../lib/sleepStages';
import { stageMinutesForBar } from '../../lib/missingValues';
import type { SleepSession, SleepStageSlice } from '../../types';
import { defineMessages, useMessages } from '../../i18n';
import { vEdgeSafe } from '../../lib/edgeSafe';

defineOptions({ name: 'OverviewSleepCard' });

const messages = defineMessages(
  {
    sleepPanelAria: '打开睡眠详情',
    sleepTitle: '昨晚睡眠',
    sleepTitleOn: (day: string) => `${day}的睡眠`,
    sleepBarAria: '睡眠阶段比例',
    sleepEmpty: '同步后展示昨晚睡眠。',
    seeMore: '看更多',
    durationHours: (hours: number, minutes: number) => `${hours} 小时 ${minutes} 分`,
    durationMinutes: (minutes: number) => `${minutes} 分`,
    windowAsleep: '入睡',
    windowWoke: '醒来',
  },
  {
    sleepPanelAria: 'Open sleep detail',
    sleepTitle: 'Last night',
    sleepTitleOn: (day: string) => `Sleep · ${day}`,
    sleepBarAria: 'Sleep stage share',
    sleepEmpty: "Last night's sleep shows up here after a sync.",
    seeMore: 'See more',
    durationHours: (hours: number, minutes: number) => `${hours} hr ${minutes} min`,
    durationMinutes: (minutes: number) => `${minutes} min`,
    windowAsleep: 'Fell asleep',
    windowWoke: 'Woke',
  },
  {
    sleepPanelAria: 'Abrir el detalle de sueño',
    sleepTitle: 'Anoche',
    sleepTitleOn: (day: string) => `Sueño · ${day}`,
    sleepBarAria: 'Proporción de fases del sueño',
    sleepEmpty: 'El sueño de anoche aparece aquí después de sincronizar.',
    seeMore: 'Ver más',
    durationHours: (hours: number, minutes: number) => `${hours} h ${minutes} min`,
    durationMinutes: (minutes: number) => `${minutes} min`,
    windowAsleep: 'Te dormiste',
    windowWoke: 'Despertaste',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/overview/SleepCard',
);
const t = useMessages(messages);

const props = defineProps<{
  sleep: SleepSession | null;
}>();

/** 按醒来那天判断：今天醒来的才是「昨晚」。 */
const title = computed(() => {
  const sleep = props.sleep;
  if (!sleep) return t.value.sleepTitle;
  const woke = new Date(sleep.end_time || sleep.start_time);
  if (Number.isNaN(woke.getTime())) return t.value.sleepTitle;
  const now = new Date();
  if (woke.getFullYear() === now.getFullYear() && woke.getMonth() === now.getMonth() && woke.getDate() === now.getDate()) {
    return t.value.sleepTitle;
  }
  return t.value.sleepTitleOn(displayDateTimeFormatter({ month: 'short', day: 'numeric' }).format(woke));
});

const hm = (minutes?: number | null) => {
  if (!isFiniteNumber(minutes) || minutes < 0) return '—';
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  return hours > 0 ? t.value.durationHours(hours, remainder) : t.value.durationMinutes(remainder);
};

/** 「8 小时 10 分」拆成数字和单位两种片段：数字用大号，单位小一号（任何语言的写法都适用）。 */
const figureParts = (text: string) => text.split(/(\d+)/).map((part) => part.trim()).filter(Boolean)
  .map((part) => ({ text: part, unit: !/^\d+$/.test(part) }));

const sleepStages = computed(() => {
  const sleep = props.sleep;
  if (!sleep) return [];
  // 阶段色走 token（内联 style 里的 var() 会随 data-theme 换）。
  return [
    { key: 'deep', label: sleepStageLabel('deep'), minutes: sleep.deep_minutes, color: 'var(--sleep-deep)' },
    { key: 'light', label: sleepStageLabel('light'), minutes: sleep.light_minutes, color: 'var(--sleep-light)' },
    { key: 'rem', label: sleepStageLabel('rem'), minutes: sleep.rem_minutes, color: 'var(--sleep-rem)' },
    { key: 'awake', label: sleepStageLabel('awake'), minutes: sleep.awake_minutes, color: 'var(--sleep-awake)' },
  ];
});
const sleepBarStages = computed(() =>
  sleepStages.value.flatMap((stage) => {
    const minutes = stageMinutesForBar(stage.minutes);
    return minutes === null ? [] : [{ ...stage, minutes }];
  }),
);
/** 入睡 / 醒来的时刻：排在卡片下沿，和旁边那张卡的底边齐平。拿不到时间就不写这一行。 */
const sleepWindow = computed(() => {
  const sleep = props.sleep;
  if (!sleep) return null;
  const start = new Date(sleep.start_time);
  const end = new Date(sleep.end_time);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start: formatClockFace(sleep.start_time), end: formatClockFace(sleep.end_time), from: start.getTime(), span: end.getTime() - start.getTime() };
});
/** 逐段记录：概览的列表里不带，和详情页读同一份（点进去时已经在手上）。 */
const slices = ref<SleepStageSlice[]>([]);
watch(() => props.sleep, async (sleep, before) => {
  if (sleep?.sleep_id !== before?.sleep_id) slices.value = [];
  if (!sleep) return;
  try {
    const { pageQuery } = await import('../../lib/pageQueries');
    const detail = await cached(pageQuery.sleepDetail(sleep.sleep_id));
    if (props.sleep?.sleep_id === sleep.sleep_id) slices.value = detail?.stages ?? [];
  } catch { /* 读不到就用比例条。 */ }
}, { immediate: true });
const LANE: Record<string, number> = { awake: 0, rem: 1, light: 2, deep: 3 };
/** 一夜的起伏：每一段落在自己那一层，左右按时刻摆。 */
const night = computed(() => {
  const range = sleepWindow.value;
  if (!range || range.span <= 0) return [];
  return slices.value.flatMap((slice) => {
    const lane = LANE[slice.stage];
    const from = Math.max(0, (new Date(slice.start_time).getTime() - range.from) / range.span);
    const to = Math.min(1, (new Date(slice.end_time).getTime() - range.from) / range.span);
    if (lane === undefined || !(to > from)) return [];
    const stage = sleepStages.value.find((one) => one.key === slice.stage)!;
    return [{ lane, from, to, color: stage.color, label: stage.label, minutes: (to - from) * range.span / 60_000 }];
  });
});
/** 从上到下和图上的四层一一对应。 */
const lanes = computed(() => [...sleepStages.value].sort((a, b) => LANE[a.key]! - LANE[b.key]!));
const activeStage = ref<{ label: string; minutes: number } | null>(null);
const hoverLeft = ref(50);
const hoverStage = (event: PointerEvent) => {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  hoverLeft.value = Math.max(14, Math.min(86, fraction * 100));
  if (night.value.length) { activeStage.value = night.value.find((slice) => fraction >= slice.from && fraction <= slice.to) ?? null; return; }
  const total = sleepBarStages.value.reduce((sum, stage) => sum + stage.minutes, 0);
  let end = 0;
  activeStage.value = sleepBarStages.value.find(stage => { end += stage.minutes / (total || 1); return fraction <= end; }) ?? null;
};
</script>

<template>
  <RouterLink class="metric-panel sleep-panel" data-morph-card :to="sleep ? `/sleep/${sleep.sleep_id}` : '/sleep'" :aria-label="t.sleepPanelAria">
    <div class="panel-head">
      <span class="panel-title"><strong>{{ title }}</strong></span>
      <span class="panel-head-end">
        <span v-if="sleep && isFiniteNumber(sleep.score)" class="sleep-score">{{ sleep.score }}</span>
        <span class="panel-go" :title="t.seeMore" aria-hidden="true"><Icon name="chevron-right" :size="16" /></span>
      </span>
    </div>
    <template v-if="sleep">
      <p class="panel-figure"><span class="figure-value"><template v-for="(part, index) in figureParts(hm(sleep.duration_minutes))" :key="index"><i v-if="part.unit">{{ part.text }}</i><RollingNumber v-else :value="part.text" arrive /></template></span></p>
      <!-- 图上只接悬停，不拦点击：点哪里都进详情。 -->
      <div :class="['sleep-night', { flat: !night.length }]">
        <div class="night-plot" @pointermove="hoverStage" @pointerleave="activeStage = null">
          <div v-if="night.length" class="night-lanes" role="img" :aria-label="t.sleepBarAria">
            <i v-for="(slice, index) in night" :key="index" :style="{ left: `${slice.from * 100}%`, width: `${(slice.to - slice.from) * 100}%`, top: `${slice.lane * 25 + 3.5}%`, background: slice.color }" />
          </div>
          <div v-else class="sleep-bar" role="img" :aria-label="t.sleepBarAria"><span v-for="stage in sleepBarStages" :key="stage.key" :style="{ flex: Math.max(1, stage.minutes), background: stage.color }"></span></div>
          <span v-if="activeStage" v-edge-safe class="sleep-tooltip" role="tooltip" :style="{ left: `${hoverLeft}%` }">{{ activeStage.label }} · {{ hm(activeStage.minutes) }}</span>
        </div>
        <ul class="sleep-stages"><li v-for="stage in lanes" :key="stage.key"><span><i :style="{ background: stage.color }"></i>{{ stage.label }}</span><strong>{{ hm(stage.minutes) }}</strong></li></ul>
        <p v-if="sleepWindow" class="sleep-window"><span :title="t.windowAsleep">{{ sleepWindow.start }}</span><span :title="t.windowWoke">{{ sleepWindow.end }}</span></p>
      </div>
    </template>
    <div v-else class="panel-empty compact"><ObjectArt name="night-moon" :size="84" flat /><span>{{ t.sleepEmpty }}</span></div>
  </RouterLink>
</template>

<style scoped>
.sleep-panel.metric-panel {
  --tone: var(--sleep);
  display: flex; flex-direction: column;
  height: 100%;
  min-height: calc(252px + var(--grow, 0px));
  padding: 18px;
}
.sleep-score {
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--sleep-wash);
  color: var(--sleep-rem);
  font-size: var(--fs-sm);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.sleep-bar { display: flex; gap: 3px; height: 7px; overflow: hidden; border-radius: 999px; }
.sleep-bar span { min-width: 3px; border-radius: 999px; }
.sleep-panel .panel-figure { margin: 8px 0 12px; }
/* 一夜的起伏：四层，每一层右边就是这个分期的名字和时长；图吃掉卡片剩下的高度。 */
.sleep-night { display: grid; flex: 1; grid-template: minmax(108px, 1fr) auto / minmax(0, 1fr) max-content; gap: 10px 18px; }
.night-plot { position: relative; min-width: 0; }
.night-lanes { position: absolute; inset: 0; animation: night-show 420ms ease backwards; }
.night-lanes i { position: absolute; height: 18%; min-width: 4px; border-radius: 6px; }
@keyframes night-show { from { opacity: 0; } }
.sleep-stages { display: grid; grid-template-rows: repeat(4, minmax(0, 1fr)); grid-template-columns: max-content max-content; gap: 0 10px; margin: 0; padding: 0; list-style: none; }
.sleep-stages li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; min-width: 0; }
.sleep-stages span { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: var(--fs-xs); }
.sleep-stages i { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.sleep-stages strong { color: var(--ink); font-size: var(--fs-sm); font-weight: 650; font-variant-numeric: tabular-nums; text-align: end; }
.sleep-window { display: flex; justify-content: space-between; gap: 12px; margin: 0; color: var(--ink); font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; }
.sleep-window span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.sleep-window :deep(svg) { color: var(--sleep); }
/* 没有逐段记录的那些晚上：一条比例条，分期排在下面。 */
.sleep-night.flat { grid-template: auto auto auto / minmax(0, 1fr); align-content: center; }
.flat .sleep-stages { grid-row: 3; grid-template: none / repeat(auto-fit, minmax(max(96px, 21%), 1fr)); gap: 12px 14px; }
.flat .sleep-stages li { display: grid; grid-column: auto; grid-template-columns: none; justify-items: start; gap: 3px; }
/* 窄卡：名字收起，颜色点对着图上同色的那一层。 */
@container (max-width: 400px) { .sleep-night:not(.flat) .sleep-stages span { font-size: 0; gap: 0; } .sleep-night { column-gap: 12px; } }
@media (prefers-reduced-motion: reduce) { .night-lanes { animation: none; } }
.sleep-tooltip { position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%); z-index: 2; white-space: nowrap; padding: 7px 10px; border: 1px solid var(--line-control); border-radius: 9px; background: var(--mat-glass-strong); color: var(--ink); font-size: var(--fs-sm); pointer-events: none; box-shadow: var(--mat-glass-shadow); }
</style>
