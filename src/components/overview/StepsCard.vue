<script setup lang="ts">
/* 概览的「今日步数」卡：上面今天走了多少、离小旗还有多远，下面一天一座峰，走到目标的那天山头有雪，
   后面灰色的是再往前七天。 */
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import Icon from '../Icon.vue';
import RollingNumber from '../RollingNumber.vue';
import StepRidges from '../charts/StepRidges.vue';
import { metricColor } from '../../lib/metricTone';
import { formatMetric, formatWhen, isFiniteNumber, localDateString } from '../../lib/format';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { distanceUnitLabel, toBigDistance } from '../../lib/units';
import type { MetricSeriesPoint } from '../../types';
import { defineMessages, useMessages } from '../../i18n';

defineOptions({ name: 'OverviewStepsCard' });

const messages = defineMessages(
  {
    stepsPanelAria: '打开日常活动详情',
    stepsTitle: '今日步数',
    stepsGoalReference: '参考目标',
    stepsGoalLine: (goal: string, percent: number) => `目标 ${goal} · ${percent}%`,
    seeMore: '看更多',
    stepsNotYet: '今天的步数还没到云端',
    stepsLatest: (when: string) => `云端最新数据停在${when}`,
    weekAria: '近 7 天每天的步数',
  },
  {
    stepsPanelAria: 'Open daily activity detail',
    stepsTitle: "Today's steps",
    stepsGoalReference: 'Reference goal',
    stepsGoalLine: (goal: string, percent: number) => `Goal ${goal} · ${percent}%`,
    seeMore: 'See more',
    stepsNotYet: "Today's steps haven't reached the cloud yet",
    stepsLatest: (when: string) => `Newest cloud data is from ${when}`,
    weekAria: 'Steps on each of the last 7 days',
  },
  {
    stepsPanelAria: 'Abrir el detalle de actividad diaria',
    stepsTitle: 'Pasos de hoy',
    stepsGoalReference: 'Meta de referencia',
    stepsGoalLine: (goal: string, percent: number) => `Meta ${goal} · ${percent}%`,
    seeMore: 'Ver más',
    stepsNotYet: 'Los pasos de hoy aún no han llegado a la nube',
    stepsLatest: (when: string) => `Los datos más recientes en la nube son de ${when}`,
    weekAria: 'Pasos de cada uno de los últimos 7 días',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/overview/StepsCard',
);
const t = useMessages(messages);

const props = defineProps<{
  steps: number | null;
  distanceMeters?: number | null;
  goal: number | null;
  /** 库里最新一条样本（任何一种）的时间：今天还没有步数时，告诉用户云端的数据停在哪儿。
      有步数时不拿它当「更新于」——它其实是心率样本的时间，步数没有自己的时刻。 */
  latestAt?: string | null;
  /** 近几周每天的步数（只含有记录的日子）：用最近两个七天。 */
  week?: MetricSeriesPoint[];
}>();
const latestWhen = computed(() => formatWhen(props.latestAt));
const distanceText = computed(() => {
  if (!isFiniteNumber(props.distanceMeters)) return null;
  return `${formatMetric(toBigDistance(props.distanceMeters), 2)} ${distanceUnitLabel()}`;
});

/** 从最新那天往回数两个七天，按日历对齐；没记录的那天是平地。 */
const weeks = computed(() => {
  const points = (props.week ?? []).filter((point) => isFiniteNumber(point.value));
  if (points.length < 2) return [];
  const byDate = new Map(points.map((point) => [point.date, point.value]));
  const newest = parseDisplayDate(`${points[points.length - 1]!.date}T12:00:00`);
  const week = (ago: number) => Array.from({ length: 7 }, (_, index) => {
    const day = new Date(newest);
    day.setDate(day.getDate() - ago * 7 - (6 - index));
    return { day, steps: byDate.get(localDateString(day)) ?? null };
  });
  return [week(0), week(1)].filter((days) => days.some((item) => item.steps !== null));
});
const ridges = computed(() => weeks.value.map((days) => ({ key: localDateString(days[0]!.day), cells: days.map((item) => item.steps) })));
const weekdays = computed(() => {
  const format = displayDateTimeFormatter({ weekday: 'narrow' });
  return (weeks.value[0] ?? []).map((item) => format.format(item.day));
});
const hovered = ref<number | null>(null);

const DEFAULT_STEP_GOAL = 10000;
const stepGoal = computed(() =>
  isFiniteNumber(props.goal) && (props.goal ?? 0) > 0 ? props.goal ?? 0 : DEFAULT_STEP_GOAL);
const stepGoalIsReference = computed(() =>
  !(isFiniteNumber(props.goal) && (props.goal ?? 0) > 0));
const stepsPercent = computed(() =>
  props.steps === null ? 0 : Math.min(100, Math.round((props.steps / stepGoal.value) * 100)));

const num = (value: unknown) => isFiniteNumber(value) ? formatMetric(value) : '—';

/* 步数在哪儿都是同一个颜色（lib/metricTone.ts）：圆环、针脚、日常活动页那条线。
   以前圆环拿的是准备度的颜色，磁贴和详情页又是另一个，三处三个色。 */
const ringColor = computed(() => metricColor('steps'));
</script>

<template>
  <!-- 今天还没有步数（包括第一次同步之前）时不提任何目标：「参考目标 10,000」会让人以为已经有数据了。 -->
  <RouterLink class="metric-panel steps-panel" data-morph-card to="/activity" :aria-label="t.stepsPanelAria">
    <div class="panel-head">
      <span class="panel-title"><strong>{{ t.stepsTitle }}</strong></span>
      <span class="panel-go" :title="t.seeMore" aria-hidden="true"><Icon name="chevron-right" :size="16" /></span>
    </div>
    <template v-if="steps !== null">
      <div class="steps-body">
        <div class="steps-now">
          <p class="steps-count"><RollingNumber :value="num(steps)" arrive /></p>
          <div class="steps-way">
          <span class="steps-road" role="img" :aria-label="t.stepsGoalLine(formatMetric(stepGoal), stepsPercent)"><i :style="{ transform: `translateX(${Math.max(6, stepsPercent) - 100}%)` }"></i></span>
          <p class="steps-ends">
            <span v-if="distanceText"><Icon name="pin" :size="16" />{{ distanceText }}</span>
            <span :class="['steps-flag', { reached: steps >= stepGoal }]" :title="stepGoalIsReference ? t.stepsGoalReference : undefined"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M5 22V3" /><path class="cloth" d="M5 4h14l-3.6 4.5L19 13H5Z" /></svg>{{ formatMetric(stepGoal) }}</span>
          </p>
          </div>
        </div>
        <StepRidges v-if="ridges.length" v-model:hovered="hovered" class="steps-week" :ridges="ridges" :target="stepGoal" :lift="8" role="img" :aria-label="t.weekAria">
          <small v-for="(day, index) in weekdays" :key="index" :class="{ last: hovered === null ? index === weekdays.length - 1 : index === hovered }">{{ day }}</small>
        </StepRidges>
      </div>
    </template>
    <p v-else class="steps-goal steps-missing">{{ t.stepsNotYet }}<small v-if="latestWhen">{{ t.stepsLatest(latestWhen) }}</small></p>
  </RouterLink>
</template>

<style scoped>
.steps-panel.metric-panel { --tone: v-bind(ringColor); display: flex; flex-direction: column; height: 100%; min-height: 252px; padding: 18px; }
.steps-goal { margin: 12px 0 0; color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.steps-body { display: grid; flex: 1; grid-template-rows: auto minmax(0, 1fr); gap: 14px; padding-top: 14px; }
.steps-now { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: center; gap: 32px; min-width: 0; }
.steps-way { display: grid; gap: 14px; min-width: 0; }
.steps-count { margin: 0; color: var(--ink); font-family: var(--font-num); font-size: 76px; font-weight: 700; letter-spacing: -.035em; line-height: .9; }
/* 走到底就是小旗。 */
.steps-road { position: relative; display: block; height: 12px; overflow: hidden; border-radius: 999px; background: color-mix(in srgb, var(--tone) 11%, transparent); }
.steps-road i { position: absolute; inset: 0; border-radius: inherit; background: var(--tone); transition: transform 900ms cubic-bezier(.25, .7, .2, 1); }
.steps-ends { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 14px; margin: -6px 0 0; color: var(--muted); font-size: var(--fs-md); font-weight: 600; font-variant-numeric: tabular-nums; }
.steps-ends span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.steps-flag { margin-left: auto; }
.steps-flag svg { fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.steps-flag .cloth { fill: currentColor; }
.steps-flag.reached { color: var(--tone); }
.steps-week { min-height: 150px; }
.steps-week small { padding-top: 7px; text-align: center; color: var(--subtle); font-size: var(--fs-xs); }
.steps-week small.last { color: var(--ink); font-weight: 700; }
@container (max-width: 460px) { .steps-now { gap: 20px; } .steps-count { font-size: 56px; } .steps-week { min-height: 130px; } }
.steps-missing { display: grid; gap: 3px; margin-top: 18px; }
.steps-missing small { color: var(--subtle); font-size: var(--fs-xs); }
@media (prefers-reduced-motion: reduce) { .steps-road i { transition: none; } }
</style>
