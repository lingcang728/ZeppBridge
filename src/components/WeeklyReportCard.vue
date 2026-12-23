<script setup lang="ts">
/**
 * 「这一周」：一个大数字、七根柱子、底下一行换指标。
 *
 * 大数字和「比平时」来自本地周报（最近 7 天对比你自己此前 28 天，本机算、不调用 AI、不和人群比）；
 * 七根柱子是逐天的读数，指着或拖到哪天，大数字就滚到那天。一上来先摆这一周变化最显眼的那一项。
 * 「问 AI」把这七天的运动、睡眠和恢复连同问题写进交给 AI 的任务。
 */
import { computed, onMounted, ref, shallowRef } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import GlassPopover from './GlassPopover.vue';
import GlyphTile from './GlyphTile.vue';
import Icon from './Icon.vue';
import PushSwap from './PushSwap.vue';
import RollingNumber from './RollingNumber.vue';
import SegmentTrack from './SegmentTrack.vue';
import SkeletonBlock from './SkeletonBlock.vue';
import WeekBars from './WeekBars.vue';
import PlanEasySwap from './plan/PlanEasySwap.vue';
import { usePlanText } from './plan/usePlanText';
import { useWeeklyFactText } from './weeklyFactText';
import { useHandsText } from './cards/hands.i18n';
import { handQuestion, useHandDeal } from '../composables/useHandDeal';
import { armPageMorph } from '../composables/usePageMorph';
import { useFirstLoad } from '../composables/useFirstLoad';
import { useRevisionReload } from '../composables/useRevisionReload';
import { useSuggestCards } from '../composables/useSuggestCards';
import { useTrainingPlan } from '../composables/useTrainingPlan';
import { useWeeklyReport } from '../composables/useWeeklyReport';
import { addDays, dayKey } from '../lib/aiTask/bridgeScale';
import { backend, isDesktop } from '../lib/bridge';
import { weekReview } from '../lib/cards/hands';
import { today as currentToday } from '../lib/currentDay';
import { displayDateTimeFormatter, parseDisplayDate } from '../lib/dateTime';
import { formatDuration } from '../lib/format';
import { indexSeries, shortDate } from '../lib/metricSeries';
import { metricColor } from '../lib/metricTone';
import { afterMotion } from '../lib/motion/budget';
import { upcomingDays, type UpcomingDay } from '../lib/trainingPlan/upcoming';
import type { MetricSeries } from '../types';

const { t, formatNumber, formatValue } = useWeeklyFactText();
const { report, loading, error } = useWeeklyReport(() => t.value.loadFailed);
const initialLoading = useFirstLoad(loading);
const planText = usePlanText();

/* ---------- 看哪一项 ---------- */
/** `step` 是这一项变了百分之几才算显眼（和后端每周那一件事同一组数）：各项自己的波动差很多，不能直接比百分比。 */
const VIEWS = {
  workout_count: { to: '/workouts', step: 35, color: metricColor('training_load') },
  sleep_duration: { to: '/sleep', step: 7, color: metricColor('sleep_duration') },
  resting_hr: { to: '/heart?focus=resting_hr', step: 4, color: metricColor('resting_hr') },
  hrv: { to: '/body?focus=hrv', step: 10, color: metricColor('hrv') },
  stress: { to: '/body?focus=stress', step: 10, color: metricColor('stress') },
} as const;
type View = keyof typeof VIEWS;
const facts = computed(() => (Object.keys(VIEWS) as View[]).flatMap((view) => {
  const fact = report.value?.facts.find((one) => one.fact_id === `weekly.${view}` && one.value !== null);
  return fact ? [{ view, fact }] : [];
}));
const loudest = computed(() => [...facts.value].sort((a, b) => Math.abs(b.fact.comparison?.delta_percent ?? 0) / VIEWS[b.view].step - Math.abs(a.fact.comparison?.delta_percent ?? 0) / VIEWS[a.view].step)[0]?.view);
const chosen = ref<View | null>(null);
const shown = computed(() => facts.value.find((one) => one.view === (chosen.value ?? loudest.value)) ?? facts.value[0] ?? null);
const tabs = computed(() => facts.value.map(({ view }) => ({ value: view, label: t.value.tab[view] })));
const pickView = (view: View) => { day.value = null; chosen.value = view; };

/* ---------- 逐天 ---------- */
const deal = useHandDeal();
const series = shallowRef<Record<string, MetricSeries>>({});
const loadSeries = async () => {
  if (!isDesktop()) return;
  try { series.value = indexSeries(await backend.getMetricSeries(['resting_hr', 'hrv', 'stress'], 7)); } catch { /* 逐天读不到：大数字照样在，柱子空着。 */ }
};
const loadDays = (fresh = false) => { void loadSeries(); void deal.loadFacts(fresh); };
onMounted(() => afterMotion(() => loadDays()));
useRevisionReload(() => loadDays(true));
const dates = computed(() => { const last = report.value?.recent_end ?? dayKey(currentToday()); return Array.from({ length: 7 }, (_, i) => addDays(last, i - 6)); });
const daily = computed<(number | null)[]>(() => {
  const view = shown.value?.view, from = deal.facts.value;
  return dates.value.map((date) => {
    if (view === 'workout_count') return from ? from.workouts.filter((one) => one.date === date).reduce((sum, one) => sum + one.duration_s / 60, 0) : null;
    if (view === 'sleep_duration') return from?.nights.find((one) => one.date === date)?.duration_min ?? null;
    return view ? series.value[view]?.points.find((point) => point.date === date)?.value ?? null : null;
  });
});
const day = ref<number | null>(null);
const weekday = (date: string, style: 'short' | 'long') => displayDateTimeFormatter({ weekday: style }).format(parseDisplayDate(date));
const dayNames = computed(() => dates.value.map((date, index) => (index === 6 ? t.value.today : weekday(date, 'short'))));
const dayValue = (index: number): string => {
  const now = shown.value, value = daily.value[index];
  if (!now || value == null) return '—';
  if (now.view !== 'workout_count') return formatNumber(now.fact, value);
  return value ? formatDuration(value) : planText.t.value.rest;
};
const spoken = computed(() => dates.value.map((date, index) => `${weekday(date, 'long')} ${dayValue(index)}`));

/* ---------- 大数字和它下面那句 ---------- */
/** 数字大、单位小：把排好的字按数字拆开。没有数字的（休息、—）整个当大字。 */
const figure = computed(() => {
  const text = day.value === null ? (shown.value ? formatValue(shown.value.fact) : '—') : dayValue(day.value);
  const parts = text.match(/\d[\d.,]*|[^\d]+/g) ?? [text];
  return parts.map((part) => ({ text: part.trim(), big: /\d/.test(part) || parts.length === 1 })).filter((part) => part.text);
});
const line = computed(() => {
  const now = shown.value;
  if (!now) return '';
  if (day.value !== null) return `${weekday(dates.value[day.value]!, 'long')} ${shortDate(dates.value[day.value]!)}`;
  const change = now.fact.comparison;
  if (!change || change.delta_percent == null) return t.value.scope[now.view];
  const percent = `${Math.round(Math.abs(change.delta_percent))}%`;
  const counted = now.view === 'workout_count' || now.view === 'sleep_duration';
  const versus = percent === '0%' ? t.value.versus.same : change.direction === 'higher' ? (counted ? t.value.versus.more(percent) : t.value.versus.higher(percent)) : counted ? t.value.versus.fewer(percent) : t.value.versus.lower(percent);
  return `${t.value.scope[now.view]} · ${versus}`;
});

/* ---------- 问 AI、「?」 ---------- */
const router = useRouter();
const handsText = useHandsText();
const suggest = useSuggestCards();
const root = ref<HTMLElement | null>(null);
const hand = computed(() => {
  if (!deal.facts.value || !report.value || !suggest.enabled()) return null;
  const dealt = weekReview(deal.facts.value, report.value.recent_start);
  return dealt.ok ? dealt.hand : null;
});
const askAi = () => {
  if (!hand.value) return;
  deal.startTask(hand.value, handQuestion(hand.value, handsText.value));
  if (root.value) armPageMorph(root.value, '/ai');
  void router.push('/ai');
};
const about = ref(false);
const aboutButton = ref<HTMLElement | null>(null);

/* 「接下来」那三天：只认账本上发到手表的计划（state.sent），草稿不算——没发出去
   的排课出现在概览上，会让人以为已经排好了。三天里一条训练都没有时整行不画：
   分不清「排了休息」和「根本没排」，卡片就是原样。 */
const plan = useTrainingPlan();
onMounted(() => { void plan.load(); });
useRevisionReload(() => { void plan.load(); });
const nextDays = computed(() => upcomingDays(plan.state.value?.sent ?? [], dayKey(currentToday())));
const dayAria = (next: UpcomingDay) => [weekday(next.date, 'long'), next.rest ? planText.t.value.rest : next.name, next.rest || next.minutes === null ? '' : planText.minutes(next.minutes)].filter(Boolean).join(' · ');
</script>

<template>
  <section ref="root" class="weekly-card tone-card" data-morph-card aria-labelledby="weekly-title" :style="{ '--week-tone': shown ? VIEWS[shown.view].color : 'transparent' }">
    <header>
      <h2 id="weekly-title">{{ t.title }}</h2>
      <button v-if="report" ref="aboutButton" type="button" class="weekly-about" :aria-label="t.aboutLabel" :title="t.aboutLabel" aria-haspopup="dialog" :aria-expanded="about" @click="about = true"><Icon name="help" :size="15" /></button>
      <button v-if="hand" type="button" class="pill-button quiet weekly-ask" @click="askAi"><Icon name="spark" :size="14" />{{ t.askAi }}</button>
      <RouterLink v-if="shown" class="panel-go" :to="VIEWS[shown.view].to" :aria-label="t.tab[shown.view]"><GlyphTile name="chevron-right" :size="16" /></RouterLink>
    </header>
    <GlassPopover v-if="about && report" :anchor="aboutButton" labelledby="weekly-title" :width="320" @close="about = false">
      <p v-for="text in [t.compared, t.window(shortDate(report.recent_start), shortDate(report.recent_end), shortDate(report.baseline_start), shortDate(report.baseline_end))]" :key="text" class="weekly-explain" data-pop-item>{{ text }}</p>
    </GlassPopover>

    <SkeletonBlock v-if="initialLoading" height="240px" />
    <p v-else-if="error" class="weekly-note error" role="alert">{{ error }}</p>
    <p v-else-if="!shown" class="weekly-note">{{ report ? t.nothingComparable : t.desktopOnly }}</p>
    <template v-else>
      <PushSwap :k="shown.view" :at="tabs.findIndex((tab) => tab.value === shown?.view)"><div class="weekly-figure">
        <strong><template v-for="(part, index) in figure" :key="index"><RollingNumber v-if="part.big" :value="part.text" /><small v-else>{{ part.text }}</small></template></strong>
        <span>{{ line }}</span>
      </div></PushSwap>
      <WeekBars v-model="day" class="weekly-bars" :values="daily" :days="dayNames" :spoken="spoken" :usual="shown.view === 'workout_count' ? null : shown.fact.comparison?.baseline_value ?? null"
        :from-zero="shown.view === 'workout_count' || shown.view === 'sleep_duration'" :color="VIEWS[shown.view].color" :label="t.tab[shown.view]" />
      <SegmentTrack v-if="tabs.length > 1" class="weekly-tabs" :items="tabs" :model-value="shown.view" :aria-label="t.title" compact fill @update:model-value="pickView" />
    </template>

    <!-- 早上恢复差、今天又排了间歇：一键换成轻松的（改成草稿，到周视图长按发出）。 -->
    <PlanEasySwap go-to-plan />

    <footer v-if="nextDays" class="upcoming" :aria-label="t.nextUp">
      <RouterLink v-for="next in nextDays" :key="next.date" :to="`/ai/plan/${next.date}`" data-morph-card :class="['upcoming-day', { rest: next.rest, interval: !next.rest && next.interval }]" :aria-label="dayAria(next)">
        <small>{{ weekday(next.date, 'short') }}</small>
        <span><i aria-hidden="true" />{{ next.rest ? planText.t.value.rest : next.name }}</span>
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
/* 换一项时卡的颜色一路变过去，不跳。 */
@property --week-tone { syntax: '<color>'; inherits: true; initial-value: transparent; }
.weekly-card { --tone: var(--week-tone); transition: --week-tone 420ms ease; display: flex; flex-direction: column; gap: 16px; min-width: 0; padding: 18px; }
header { display: flex; align-items: center; gap: 8px; min-width: 0; }
h2 { margin: 0; color: var(--ink); font-size: var(--fs-md); font-weight: 600; }
.weekly-about { display: grid; place-items: center; width: 26px; height: 26px; margin-right: auto; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; }
.weekly-about:hover { color: var(--ink); }
.weekly-about:focus-visible, .panel-go:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.weekly-ask { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px; font-size: var(--fs-sm); }
.panel-go:hover { background: color-mix(in srgb, var(--ink) 12%, transparent); color: var(--ink); }
.weekly-explain { margin: 0 0 8px; font-size: var(--fs-sm); line-height: 1.6; }
.weekly-figure { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; min-width: 0; }
.weekly-figure strong { display: inline-flex; align-items: baseline; gap: 5px; color: var(--ink); font-family: var(--font-num); font-size: 38px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.weekly-figure small { color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-md); font-weight: 400; }
.weekly-figure > span { color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.weekly-bars { --plot: calc(124px + var(--grow, 0px)); }
.weekly-note { margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.weekly-note.error { color: var(--danger); }
/* 接下来三天：和日历一样并排三格，点进那一天。圆点是有氧，三角是间歇，空圈是休息。 */
.upcoming { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.upcoming-day { display: grid; gap: 3px; min-width: 0; padding: 10px 12px; border-radius: 14px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink); text-decoration: none; transition: background var(--dur-fast) ease; }
.upcoming-day:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.upcoming-day:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.upcoming-day small { color: var(--subtle); font-size: var(--fs-xs); }
.upcoming-day span { display: flex; align-items: baseline; gap: 7px; min-width: 0; font-size: var(--fs-sm); font-weight: 600; overflow-wrap: anywhere; }
.upcoming-day i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--training); }
.upcoming-day.interval i { width: 0; height: 0; border-radius: 0; background: none; border-right: 5px solid transparent; border-bottom: 8px solid var(--training); border-left: 5px solid transparent; }
.upcoming-day.rest { color: var(--muted); }
.upcoming-day.rest i { background: none; box-shadow: inset 0 0 0 1.5px var(--line-strong); }
</style>
