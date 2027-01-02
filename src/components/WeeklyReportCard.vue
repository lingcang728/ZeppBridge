<script setup lang="ts">
/**
 * 「这一周」：一个大数字、七天的图、底下一行换指标，最后是接下来三天的计划。
 *
 * 大数字和「比平时」来自本地周报（最近 7 天对比你自己此前 28 天，本机算、不调用 AI、不和人群比）；
 * 图是逐天的：训练是柱子顶着那天练的东西，睡眠是从睡着悬到醒来，静息心率和 HRV 是曲线（WeekBars.vue）。
 * 指着或拖到哪天，大数字就滚到那天。一上来先摆这一周变化最显眼的那一项。
 * 「问 AI」把这七天的运动、睡眠和恢复连同问题写进交给 AI 的任务。
 */
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import InfoNote from './InfoNote.vue';
import GlyphTile from './GlyphTile.vue';
import PushSwap from './PushSwap.vue';
import RollingNumber from './RollingNumber.vue';
import SegmentTrack from './SegmentTrack.vue';
import SkeletonBlock from './SkeletonBlock.vue';
import WeekBars, { type WeekShape } from './WeekBars.vue';
import ObjectArt from './art/ObjectArt.vue';
import RestFigure from './plan/RestFigure.vue';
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
import { isWebMode } from '../lib/webMode';
import { weekReview } from '../lib/cards/hands';
import { today as currentToday } from '../lib/currentDay';
import { displayDateTimeFormatter, parseDisplayDate } from '../lib/dateTime';
import { formatDuration } from '../lib/format';
import { indexSeries, shortDate } from '../lib/metricSeries';
import { metricColor } from '../lib/metricTone';
import { sportArt } from '../lib/sportArt';
import { afterMotion } from '../lib/motion/budget';
import { upcomingDays, type UpcomingDay } from '../lib/trainingPlan/upcoming';
import type { PlanSport, PlanVariant } from '../types/trainingPlan';
import type { MetricSeries, SleepSession } from '../types';

const { t, formatNumber, formatValue } = useWeeklyFactText();
const { report, loading, error } = useWeeklyReport(() => t.value.loadFailed);
const initialLoading = useFirstLoad(loading);
const planText = usePlanText();

/* ---------- 看哪一项 ---------- */
/** `step` 是这一项变了百分之几才算显眼（和后端每周那一件事同一组数）：各项自己的波动差很多，不能直接比百分比。 */
const VIEWS = {
  workout_count: { to: '/workouts', shape: 'bar', step: 35, color: metricColor('training_load') },
  sleep_duration: { to: '/sleep', shape: 'span', step: 7, color: metricColor('sleep_duration') },
  resting_hr: { to: '/heart?focus=resting_hr', shape: 'curve', step: 4, color: metricColor('resting_hr') },
  hrv: { to: '/body?focus=hrv', shape: 'curve', step: 10, color: metricColor('hrv') },
  stress: { to: '/body?focus=stress', shape: 'bar', step: 10, color: metricColor('stress') },
} as const satisfies Record<string, { to: string; shape: WeekShape; step: number; color: string }>;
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
const sleeps = shallowRef<SleepSession[]>([]);
const loadSleeps = async () => {
  if (!isDesktop()) return;
  // 一天可能有好几段（小睡），多取一些；读不到就没有悬着的柱子，大数字照样在。
  try { sleeps.value = await backend.getRecentSleep(20); } catch { /* 同上。 */ }
};
const loadDays = (fresh = false) => { void loadSeries(); void loadSleeps(); void deal.loadFacts(fresh); };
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
/** 每晚从几点睡到几点：以醒来那天的零点为 0，前一晚是负的。一天有几段时取最长的那段。 */
const spans = computed(() => dates.value.map((date): readonly [number, number] | null => {
  const longest = sleeps.value.filter((one) => dayKey(new Date(one.end_time)) === date)
    .reduce<SleepSession | null>((best, one) => (!best || one.duration_minutes > best.duration_minutes ? one : best), null);
  if (!longest) return null;
  const from = parseDisplayDate(date);
  const midnight = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const hours = (time: string) => (new Date(time).getTime() - midnight) / 3_600_000;
  return [hours(longest.start_time), hours(longest.end_time)];
}));
/** 那天练得最久的一次用什么图：和「最近记录」同一套。 */
const arts = computed(() => dates.value.map((date) => {
  const longest = deal.facts.value?.workouts.filter((one) => one.date === date).sort((a, b) => b.duration_s - a.duration_s)[0];
  return longest ? sportArt(longest.workout_type) : null;
}));
/** 训练看的是练了多久：这七天一共多少分钟，和此前 28 天平均每周比。 */
const trained = computed(() => {
  const from = deal.facts.value;
  if (!from) return null;
  const start = dates.value[0]!, end = dates.value[6]!, before = addDays(start, -28);
  const minutes = (test: (date: string) => boolean) => from.workouts.reduce((sum, one) => (test(one.date) ? sum + one.duration_s / 60 : sum), 0);
  const total = minutes((date) => date >= start && date <= end), usual = minutes((date) => date >= before && date < start) / 4;
  return { total, delta: usual > 0 ? ((total - usual) / usual) * 100 : null };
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
const weekValue = computed(() => {
  const now = shown.value;
  if (!now) return '—';
  return now.view === 'workout_count' && trained.value ? formatDuration(trained.value.total) : formatValue(now.fact);
});
/** 数字大、单位小：把排好的字按数字拆开。没有数字的（休息、—）整个当大字。 */
const figure = computed(() => {
  const text = day.value === null ? weekValue.value : dayValue(day.value);
  const parts = text.match(/\d[\d.,]*|[^\d]+/g) ?? [text];
  return parts.map((part) => ({ text: part.trim(), big: /\d/.test(part) || parts.length === 1 })).filter((part) => part.text);
});
/** 指着哪天，右边的星期和日期就滚到哪天；松开了停在原处淡掉，不先跳回第一天。 */
const reel = ref(6);
watch(day, (now) => { if (now !== null) reel.value = now; }, { flush: 'sync' });
const dayLines = computed(() => dates.value.map((date) => `${weekday(date, 'long')} ${shortDate(date)}`));
/** 比平时多还是少：写成箭头加数字，那句完整的话留给读屏和悬停。 */
const change = computed(() => {
  const now = shown.value;
  const delta = now?.view === 'workout_count' && trained.value ? trained.value.delta : now?.fact.comparison?.delta_percent;
  return delta == null || Math.round(Math.abs(delta)) === 0 ? null : `${delta > 0 ? '↑' : '↓'} ${Math.round(Math.abs(delta))}%`;
});
const line = computed(() => {
  const now = shown.value;
  if (!now) return '';
  const delta = now.view === 'workout_count' && trained.value ? trained.value.delta : now.fact.comparison?.delta_percent;
  if (delta == null) return t.value.scope[now.view];
  const percent = `${Math.round(Math.abs(delta))}%`;
  const counted = now.view === 'workout_count' || now.view === 'sleep_duration';
  return percent === '0%' ? t.value.versus.same : delta > 0 ? (counted ? t.value.versus.more(percent) : t.value.versus.higher(percent)) : counted ? t.value.versus.fewer(percent) : t.value.versus.lower(percent);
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

/* 「接下来」那三天：只认账本上发到手表的计划（state.sent），草稿不算——没发出去
   的排课出现在概览上，会让人以为已经排好了。三天里一条训练都没有时整行不画：
   分不清「排了休息」和「根本没排」，卡片就是原样。 */
const plan = useTrainingPlan();
onMounted(() => { void plan.load(); });
useRevisionReload(() => { void plan.load(); });
const nextDays = computed(() => upcomingDays(plan.state.value?.sent ?? [], dayKey(currentToday())));
const PLAN_ART: Record<PlanSport, string> = { running: 'sport-run-figure', cycling: 'sport-ride', pool_swim: 'sport-swim', open_water_swim: 'sport-swim' };
const VARIANT_ART: Partial<Record<PlanVariant, string>> = { treadmill: 'sport-treadmill', trail: 'sport-trail', indoor: 'sport-indoor-ride' };
const planArt = (next: UpcomingDay) => (next.variant && (next.sport !== 'running' || next.variant !== 'indoor') && VARIANT_ART[next.variant]) || PLAN_ART[next.sport ?? 'running'];
const dayAria = (next: UpcomingDay) => [weekday(next.date, 'long'), next.rest ? planText.t.value.rest : next.name, next.rest || next.minutes === null ? '' : planText.minutes(next.minutes)].filter(Boolean).join(' · ');
</script>

<template>
  <section ref="root" class="weekly-card tone-card" data-morph-card aria-labelledby="weekly-title" :style="{ '--week-tone': shown ? VIEWS[shown.view].color : 'transparent' }">
    <header>
      <h2 id="weekly-title">{{ t.title }}<InfoNote v-if="report" :label="t.title" :what="t.what" :how="t.window(shortDate(report.recent_start), shortDate(report.recent_end), shortDate(report.baseline_start), shortDate(report.baseline_end))" trust="computed" /></h2>
      <button v-if="hand && !isWebMode()" type="button" class="pill-button weekly-ask" @click="askAi">{{ t.askAi }}</button>
      <RouterLink v-if="shown" class="panel-go" :to="VIEWS[shown.view].to" :aria-label="t.tab[shown.view]"><GlyphTile name="chevron-right" :size="16" /></RouterLink>
    </header>

    <SkeletonBlock v-if="initialLoading" height="240px" />
    <p v-else-if="error" class="weekly-note error" role="alert">{{ error }}</p>
    <p v-else-if="!shown" class="weekly-note">{{ report ? t.nothingComparable : t.desktopOnly }}</p>
    <template v-else>
      <PushSwap :k="shown.view" :at="tabs.findIndex((tab) => tab.value === shown?.view)"><div class="weekly-figure">
        <strong><template v-for="(part, index) in figure" :key="figure.length - index"><RollingNumber v-if="part.big" :value="part.text" /><small v-else>{{ part.text }}</small></template></strong>
        <span :class="['weekly-line', { picking: day !== null }]">
          <span v-if="change" class="change" role="img" :aria-label="line" :title="line">{{ change }}</span>
          <span v-else>{{ line }}</span>
          <span class="reel" aria-hidden="true"><span :style="{ transform: `translateY(${(-reel * 100) / 7}%)` }"><i v-for="text in dayLines" :key="text">{{ text }}</i></span></span>
        </span>
      </div></PushSwap>
      <WeekBars v-model="day" class="weekly-bars" :shape="VIEWS[shown.view].shape" :values="daily" :spans="spans" :arts="arts" :show-arts="shown.view === 'workout_count'" :days="dayNames" :spoken="spoken" :label="t.tab[shown.view]" />
      <SegmentTrack v-if="tabs.length > 1" class="weekly-tabs" :items="tabs" :model-value="shown.view" :aria-label="t.title" compact fill @update:model-value="pickView" />
    </template>

    <!-- 早上恢复差、今天又排了间歇：一键换成轻松的（改成草稿，到周视图长按发出）。 -->
    <PlanEasySwap go-to-plan />

    <footer v-if="nextDays" class="upcoming" :aria-label="t.nextUp">
      <RouterLink v-for="next in nextDays" :key="next.date" :to="`/ai/plan/${next.date}`" data-morph-card :class="['upcoming-day', { rest: next.rest }]" :aria-label="dayAria(next)">
        <RestFigure v-if="next.rest" :size="46" /><ObjectArt v-else :name="planArt(next)" :size="40" flat />
        <span><small>{{ weekday(next.date, 'short') }}</small><b>{{ next.rest ? planText.t.value.rest : next.name }}</b></span>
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
.panel-go:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.weekly-ask { display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px; font-size: var(--fs-sm); }
.panel-go:hover { background: color-mix(in srgb, var(--ink) 12%, transparent); color: var(--ink); }
.weekly-figure { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; min-width: 0; }
.weekly-figure strong { display: inline-flex; align-items: baseline; gap: 5px; color: var(--ink); font-family: var(--font-num); font-size: 38px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
.weekly-figure small { color: var(--muted); font-family: var(--font-sans); font-size: var(--fs-md); font-weight: 400; }
.weekly-figure > span { color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
/* 两层叠在一处：平常是这一周的一句话，指着某天时换成一卷七天。 */
.weekly-line { display: grid; justify-items: end; line-height: 1.5; }
.weekly-line > span { grid-area: 1 / 1; transition: opacity 200ms ease; }
.change { padding: 1px 10px; border-radius: 999px; background: color-mix(in srgb, var(--week-tone) 16%, transparent); color: var(--ink); font-weight: 700; white-space: nowrap; }
.reel { height: 1.5em; overflow: hidden; opacity: 0; }
.reel > span { display: block; transition: transform 460ms cubic-bezier(.2, .7, .2, 1); }
.reel i { display: block; height: 1.5em; font-style: normal; text-align: end; white-space: nowrap; }
.weekly-line.picking > span { opacity: 0; }
.weekly-line.picking > .reel { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .reel > span { transition: none; } }
.weekly-bars { --plot: calc(150px + var(--grow, 0px)); }
.weekly-note { margin: 0; color: var(--subtle); font-size: var(--fs-sm); }
.weekly-note.error { color: var(--danger); }
/* 接下来三天：并排一行，前面是练的东西，点进那一天。 */
.upcoming { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.upcoming-day { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 56px; padding: 6px 2px; border-radius: 14px; color: var(--ink); text-decoration: none; transition: background var(--dur-fast) ease; }
.upcoming-day:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
.upcoming-day:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.upcoming-day > * { flex: none; }
.upcoming-day > span { display: flex; flex: 1 1 0; flex-wrap: wrap; align-items: baseline; gap: 0 8px; min-width: 0; }
.upcoming-day small { color: var(--subtle); font-size: var(--fs-xs); }
.upcoming-day b { min-width: 0; font-size: var(--fs-sm); font-weight: 600; line-height: 1.3; hyphens: auto; overflow-wrap: anywhere; }
.upcoming-day.rest { color: var(--muted); }
</style>
