<script setup lang="ts">
/**
 * 本地周报：最近 7 天对比你自己此前 28 天。
 *
 * 全部在本机确定性计算，不调用 AI。每条结论都带样本数、来源和置信度，
 * 不足就说不足。**只和你自己的历史比**——项目没有人群基准数据，也不打算有；
 * 这里不做诊断、治疗或风险预测。
 */
import { RouterLink } from 'vue-router';
import { computed, onMounted } from 'vue';
import { useFirstLoad } from '../composables/useFirstLoad';
import SkeletonBlock from './SkeletonBlock.vue';
import { useWeeklyReport } from '../composables/useWeeklyReport';
import { useTrainingPlan } from '../composables/useTrainingPlan';
import { useRevisionReload } from '../composables/useRevisionReload';
import { today as currentToday } from '../lib/currentDay';
import { dayKey } from '../lib/aiTask/bridgeScale';
import { upcomingDays, type UpcomingDay } from '../lib/trainingPlan/upcoming';
import { displayDateTimeFormatter, parseDisplayDate } from '../lib/dateTime';
import { usePlanText } from './plan/usePlanText';
import PlanEasySwap from './plan/PlanEasySwap.vue';

import type { InsightFact } from '../types';
import { useWeeklyFactText } from './weeklyFactText';
import { changeArrow, reportTone as tone } from '../lib/changeTone';
import { metricColor } from '../lib/metricTone';
import { shortDate } from '../lib/metricSeries';

const { t, reasonText, metricLabel, formatNumber, formatValue } = useWeeklyFactText();

/* 每一格都能点进对应的详情页：有悬停反馈的东西就该能点进去。有对应趋势卡的带上 ?focus=，
   点进去直接停在那张卡上并圈一下（lib/motion/focusTarget.ts）——和置顶指标同一套。
   概览顶上原来还有一份「这一周」摘要，和这张周报上下重叠，现在只留这一张。 */
const DETAIL_ROUTE: Record<string, string> = {
  'weekly.resting_hr': '/heart?focus=resting_hr',
  'weekly.hrv': '/body?focus=hrv',
  'weekly.stress': '/body?focus=stress',
  'weekly.sleep_duration': '/sleep',
  'weekly.sleep_start_regularity': '/sleep',
  'weekly.workout_count': '/workouts',
  'weekly.training_load': '/training?focus=training_load',
};
/** 没登记的事实按类型落到睡眠或运动列表。 */
const detailRoute = (factId: string): string => DETAIL_ROUTE[factId] ?? (factId.includes('sleep') ? '/sleep' : '/workouts');

/* 本地周报的共享数据（useWeeklyReport）：同步落地后自己重读。 */
const { report, loading, error } = useWeeklyReport(() => t.value.loadFailed);
const initialLoading = useFirstLoad(loading);

/**
 * 只显示这一周真的有数的指标。
 *
 * 早先没有数据的项也会占一格，写上「未提供」。判断本来就在本机做完了，
 * 把结论摆出来就行——一整排「未提供」既不能让人多知道什么，又把有数的那
 * 几项挤到了后面。能比较的排前面，只有现状的排后面。
 */
const facts = computed(() => (report.value?.facts ?? [])
  .filter((fact) => fact.value !== null)
  .sort((a, b) => Number(Boolean(b.comparison)) - Number(Boolean(a.comparison))));

/**
 * 「本周 vs 你自己此前 28 天」画成两条并排的条。
 *
 * 一串「48 bpm −2.9%」要在脑子里换算才知道是变好还是变差；两条并排的条一眼
 * 就能看出谁长谁短、差多少。画的就是事实里已有的那两个数（本周值和基线值），
 * 没有插值，也没有编造逐日曲线——周报本来就只有这两个数。
 *
 * 只有拿得到比较的指标才画。证据不足的指标保持纯文字：与其画一根没有对照的
 * 孤条让人误以为「有对比」，不如老实说这周还比不了。
 */
const BAR_MIN_PERCENT = 6;

const chartFor = (fact: InsightFact) => {
  if (!fact.comparison || fact.value === null) return null;
  const recent = Math.abs(fact.value);
  const baseline = Math.abs(fact.comparison.baseline_value);
  const peak = Math.max(recent, baseline);
  if (!Number.isFinite(peak) || peak <= 0) return null;
  const scale = (value: number) => Math.max(BAR_MIN_PERCENT, Math.round((value / peak) * 100));
  return {
    recentPercent: scale(recent),
    baselinePercent: scale(baseline),
    baselineText: formatNumber(fact, fact.comparison.baseline_value),
  };
};

/* 「接下来」那三天：只认账本上发到手表的计划（state.sent），草稿不算——没发出去
   的排课出现在概览上，会让人以为已经排好了。三天里一条训练都没有时整行不画：
   分不清「排了休息」和「根本没排」，卡片就是原样。 */
const plan = useTrainingPlan();
const planText = usePlanText();
onMounted(() => { void plan.load(); });
useRevisionReload(() => { void plan.load(); });
const nextDays = computed(() => upcomingDays(plan.state.value?.sent ?? [], dayKey(currentToday())));

const weekdayOf = (date: string) => displayDateTimeFormatter({ weekday: 'short' }).format(parseDisplayDate(date));
const dayText = (day: UpcomingDay) => {
  if (day.rest) return planText.t.value.rest;
  return day.minutes === null ? day.name : `${day.name} ${day.minutes}′`;
};
const dayAria = (day: UpcomingDay) => {
  if (day.rest) return `${weekdayOf(day.date)} · ${planText.t.value.rest}`;
  const body = day.minutes === null ? day.name : `${day.name} · ${planText.minutes(day.minutes)}`;
  return `${weekdayOf(day.date)} · ${body}`;
};
</script>

<template>
  <section class="weekly-card" aria-labelledby="weekly-title">
    <header>
      <h2 id="weekly-title">{{ t.title }}</h2>
      <span v-if="report" class="weekly-window">
        {{ t.window(shortDate(report.recent_start), shortDate(report.recent_end), shortDate(report.baseline_start), shortDate(report.baseline_end)) }}
      </span>
    </header>

    <!-- 「静息心率 −3.4% 是绿的、压力 +1.6% 是红的」这件事必须解释一句：
         数字的正负是事实，好坏是按指标含义判断的，两者不是一回事。 -->
    <p v-if="report && facts.length" class="weekly-legend">
      <span><i class="legend-dot good"></i>{{ t.legendGood }}</span>
      <span><i class="legend-dot bad"></i>{{ t.legendBad }}</span>
      <span>{{ t.legendNeutral }}</span>
    </p>
    <SkeletonBlock v-if="initialLoading" height="120px" />
    <p v-else-if="error" class="weekly-error" role="alert">{{ error }}</p>
    <p v-else-if="!report" class="weekly-note">{{ t.desktopOnly }}</p>

    <p v-else-if="!facts.length" class="weekly-note">{{ t.nothingComparable }}</p>

    <template v-else>
      <!-- 一行一项：左边是哪一项，右边本周的数、此前 28 天的数和变化。 -->
      <div class="weekly-rows">
        <RouterLink v-for="fact in facts" :key="fact.fact_id" class="weekly-item" data-morph-card :to="detailRoute(fact.fact_id)">
          <span class="weekly-label"><i :style="{ background: metricColor(fact.metric) }" aria-hidden="true" />{{ metricLabel(fact.fact_id, fact.metric) }}</span>
          <span class="weekly-values"><strong>{{ formatValue(fact) }}</strong><small v-if="chartFor(fact)">{{ t.barBaseline }} {{ chartFor(fact)!.baselineText }}</small></span>
          <span v-if="chartFor(fact)" :class="['weekly-delta', tone(fact)]">
            <template v-if="tone(fact) === 'up' || tone(fact) === 'down'">{{ changeArrow(fact) }}&nbsp;</template>{{ fact.comparison!.delta_percent > 0 ? '+' : '' }}{{ fact.comparison!.delta_percent }}%
          </span>
          <span v-else class="weekly-delta muted">{{ reasonText(fact) }}</span>
        </RouterLink>
      </div>
    </template>

    <!-- 早上恢复差、今天又排了间歇：一键换成轻松的（改成草稿，到周视图长按发出）。 -->
    <PlanEasySwap go-to-plan />

    <!-- 接下来：账本上发到手表的计划里，明天起三天各是什么；一条都没有时整行不画。 -->
    <footer v-if="nextDays" class="upcoming">
      <span class="upcoming-label">{{ t.nextUp }}</span>
      <div class="upcoming-days">
        <RouterLink
          v-for="day in nextDays"
          :key="day.date"
          :to="`/ai/plan/${day.date}`"
          data-morph-card
          :class="['upcoming-day', { rest: day.rest, interval: !day.rest && day.interval }]"
          :aria-label="dayAria(day)"
        >
          <small class="upcoming-weekday">{{ weekdayOf(day.date) }}</small>
          <i class="upcoming-shape" aria-hidden="true"></i>
          <span class="upcoming-text">{{ dayText(day) }}</span>
        </RouterLink>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.weekly-card {
  display: grid;
  gap: 12px;
  padding: 18px 20px 20px;
  border-radius: var(--radius-lg);
  background: var(--mat-card);
  box-shadow: var(--mat-rim), var(--mat-shadow);
}
.weekly-card header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
.weekly-card h2 { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 600; }
.weekly-window { color: var(--muted); font-size: var(--fs-xs); }
.weekly-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0; color: var(--muted); font-size: var(--fs-xs); }
.weekly-legend span { display: inline-flex; align-items: center; gap: 5px; }

/* 好/坏不能只靠绿/红：红绿色觉障碍下这两个状态完全一样。
   统一加一个前置符号，颜色只作为强化。 */
.legend-dot {
  display: grid;
  place-items: center;
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  border-radius: 3px;
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.legend-dot.good { background: var(--accent); }
.legend-dot.good::before { content: '✓'; }
.legend-dot.bad { background: var(--danger); }
.legend-dot.bad::before { content: '!'; }

.weekly-rows { display: grid; margin: 0 -10px; }
.weekly-item { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto 84px; align-items: center; gap: 4px 14px; min-height: 54px; padding: 7px 10px; border-radius: 12px; color: inherit; text-decoration: none; }
.weekly-item + .weekly-item::before { content: ''; position: absolute; top: 0; right: 10px; left: 10px; height: 1px; background: var(--mat-line); }
.weekly-item:hover { background: color-mix(in srgb, var(--ink) 4%, transparent); }
.weekly-item:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.weekly-label { display: flex; align-items: center; gap: 9px; min-width: 0; color: var(--ink); font-size: var(--fs-sm); overflow-wrap: anywhere; }
.weekly-label i { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.weekly-values { display: grid; justify-items: end; gap: 1px; font-variant-numeric: tabular-nums; text-align: right; }
.weekly-values strong { color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
.weekly-values small { color: var(--subtle); font-size: var(--fs-2xs); }
.weekly-delta { justify-self: end; padding: 1px 9px; border-radius: 999px; font-size: var(--fs-xs); line-height: 1.5; }
.weekly-delta.good { background: color-mix(in srgb, var(--accent) 14%, transparent); }
.weekly-delta.bad { background: color-mix(in srgb, var(--danger) 14%, transparent); }
.weekly-delta.muted { padding: 0; background: none; }
.weekly-delta.good { color: var(--accent); }
.weekly-delta.good::before { content: '✓\a0'; font-weight: 700; }
.weekly-delta.bad { color: var(--danger); }
.weekly-delta.bad::before { content: '!\a0'; font-weight: 700; }
.weekly-delta.up { background: color-mix(in srgb, var(--accent) 10%, transparent); color: color-mix(in srgb, var(--accent) 80%, var(--ink)); font-weight: 600; }
.weekly-delta.down { background: color-mix(in srgb, var(--danger) 10%, transparent); color: color-mix(in srgb, var(--danger) 80%, var(--ink)); font-weight: 600; }
.weekly-delta.flat, .weekly-delta.muted { color: var(--muted); }

.weekly-note { margin: 0; color: var(--subtle); font-size: var(--fs-xs); line-height: 1.6; }
.weekly-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }

/* 「接下来」：细线隔开的一行，三个可点的日子。形状是训练类别色：实心圆＝有氧 /
   轻松，三角＝间歇，空圈＝休息（和交给 AI 那张计划牌同一套读法）。 */
.upcoming { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding-top: 12px; border-top: 1px solid var(--mat-line); }
.upcoming-label { color: var(--subtle); font-size: var(--fs-xs); }
.upcoming-days { display: flex; flex-wrap: wrap; gap: 6px 18px; }
.upcoming-day { display: inline-flex; min-width: 0; align-items: center; gap: 6px; color: var(--muted); font-size: var(--fs-xs); text-decoration: none; transition: color var(--dur-fast) ease; }
.upcoming-day:hover { color: var(--ink); }
.upcoming-day:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.upcoming-weekday { color: var(--subtle); }
.upcoming-text { overflow: hidden; min-width: 0; text-overflow: ellipsis; white-space: nowrap; }
.upcoming-shape { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--training); }
.upcoming-day.interval .upcoming-shape {
  width: 0; height: 0; border-radius: 0; background: none;
  border-left: 5px solid transparent; border-right: 5px solid transparent; border-bottom: 9px solid var(--training);
}
.upcoming-day.rest .upcoming-shape { background: none; box-shadow: inset 0 0 0 1.5px var(--line-strong); }
</style>
