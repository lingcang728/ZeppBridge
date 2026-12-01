<script setup lang="ts">
/**
 * 第一封来信拆开后的那几页：这台电脑上有多少天的数据、记录了多少次运动、平均睡多久、近 28 天和更早的对照、最近一次运动，
 * 末尾是能接着问 AI 的几问；只连官方授权的，说清哪些要等高级数据；本机不满一年的附一行补拉。
 * 只有数和事实，缺的那句不写。每一行都压在信纸的横线上（行高都是 --paper-line）；一页放不下由 PagedLeaf 翻页。
 */
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import BackfillOffer from '../BackfillOffer.vue';
import { useWeeklyFactText } from '../weeklyFactText';
import { useFirstLetterText } from './firstLetter.i18n';
import { useHandsText } from '../cards/hands.i18n';
import { handQuestion, useHandDeal } from '../../composables/useHandDeal';
import { addDays } from '../../lib/aiTask/bridgeScale';
import { CONNECT_ROUTE } from '../../lib/advancedOnly';
import { formatDistance, formatDuration } from '../../lib/format';
import { displayDateTimeFormatter, parseDisplayDate } from '../../lib/dateTime';
import { workoutLabel } from '../../lib/labels';
import { firstLetterAsks, shortOfAYear, sportTotals, type FirstAsk } from '../../lib/letters/firstLetter';
import { metricColor } from '../../lib/metricTone';
import type { InsightFact } from '../../types';
import type { FirstLetter } from '../../types/letters';

const props = defineProps<{ letter: FirstLetter; close: () => Promise<void> }>();
const t = useFirstLetterText();
const ht = useHandsText();
const facts = useWeeklyFactText();
const longDate = (value: string) => displayDateTimeFormatter({ year: 'numeric', month: 'short', day: 'numeric' }).format(parseDisplayDate(value.slice(0, 10)));
const router = useRouter();
const deal = useHandDeal();
onMounted(() => { void deal.loadFacts(); });

/* 有的语言日期、单位自带句点（2025 г.、39 Min.），落在句末会变成两个。 */
const tidy = (text: string) => text.replace(/\.\.(?=\s|$)/g, '.');
const amountOf = (meters: number | null, seconds: number) =>
  [meters ? formatDistance(meters) : '', seconds > 0 ? formatDuration(seconds / 60) : ''].filter(Boolean).join(t.value.and);
const totals = computed(() => sportTotals(props.letter));
const topName = computed(() => {
  const top = totals.value?.top;
  if (!top) return '';
  // 这一类里只练一种、或者归不进大类：写它自己的名字。
  return top.single || top.sport === 'other' ? workoutLabel(top.type) : t.value.group[top.sport];
});
const sportLines = computed(() => {
  const all = totals.value;
  if (!all) return '';
  const total = tidy(t.value.sports(all.count, amountOf(all.distanceM, all.durationS)));
  return all.count === 1 ? total : `${total}${t.value.gap}${t.value.topSport(topName.value, all.top.count)}`;
});
const number = (metric: string, unit: string, value: number) => facts.formatNumber({ metric, unit } as InsightFact, value);
const changes = computed(() => props.letter.changes.map((row) => ({
  metric: row.metric,
  label: facts.metricLabel(`weekly.${row.metric}`, row.metric),
  recent: number(row.metric, row.unit, row.recent),
  earlier: t.value.earlier(number(row.metric, row.unit, row.earlier)),
  color: metricColor(row.metric),
})));
const last = computed(() => {
  const w = props.letter.last_workout;
  return w ? tidy(t.value.last(longDate(w.date), workoutLabel(w.workout_type), amountOf(w.distance_m, w.duration_s))) : '';
});

/* 信末能接着问的几问：发不出牌的不出。点了先把信收好，再带着这一手牌去交给 AI 页。 */
const asks = computed(() => (deal.facts.value ? firstLetterAsks(deal.facts.value) : []));
const askLabel = (ask: FirstAsk) => (ask.kind === 'sleep' ? t.value.askSleep
  : ask.kind === 'plan' ? t.value.askPlan : t.value.askWorkout(workoutLabel(ask.workout!.workout_type)));
const askQuestion = (ask: FirstAsk) => (ask.kind === 'sleep' ? t.value.askSleepQuestion
  : ask.kind === 'workout' ? t.value.askWorkoutQuestion(longDate(ask.workout!.date), workoutLabel(ask.workout!.workout_type))
    : handQuestion(ask.hand, ht.value));
let leaving = false;
const leaveFor = async (to: string) => {
  if (leaving) return;
  leaving = true;
  await props.close();
  await router.push(to);
};
const ask = (item: FirstAsk) => {
  deal.startTask(item.hand, askQuestion(item));
  void leaveFor('/ai');
};
/* 补拉那一行里去设置的链接：也先把信收好再走。 */
const offerLink = (event: MouseEvent) => {
  const href = (event.target as HTMLElement).closest('a')?.getAttribute('href');
  if (!href) return;
  event.preventDefault();
  event.stopPropagation();
  void leaveFor(href);
};
const span = computed(() => tidy(t.value.span(props.letter.covered_days, longDate(props.letter.earliest_day))));
const yearAgo = computed(() => addDays(props.letter.today, -364));
</script>

<template>
  <div class="first-sheet">
    <p class="sheet-head no-indent">{{ longDate(letter.today) }}</p>
    <p>{{ t.opening }}{{ t.gap }}{{ span }}</p>
    <p v-if="sportLines">{{ sportLines }}</p>
    <p v-if="letter.sleep">{{ tidy(t.sleep(formatDuration(letter.sleep.average_min), letter.sleep.nights)) }}</p>
    <p v-if="last">{{ last }}</p>
    <div v-if="changes.length" class="changes">
      <p class="sub-head no-indent">{{ t.changesHead }}</p>
      <p v-for="row in changes" :key="row.metric" class="change no-indent">
        <span class="change-label"><i :style="{ background: row.color }" aria-hidden="true"></i>{{ row.label }}</span>
        <strong>{{ row.recent }}</strong>
        <em>{{ row.earlier }}</em>
      </p>
    </div>
    <template v-if="letter.official_only">
      <p class="block-top">{{ t.officialOnly }}</p>
      <p class="no-indent"><button type="button" class="ink-link" @click="leaveFor(`${CONNECT_ROUTE}?why=1`)">{{ t.compare }}<span aria-hidden="true"> →</span></button></p>
    </template>
    <div v-if="asks.length" class="asks">
      <p class="sub-head no-indent">{{ t.askHead }}</p>
      <p v-for="item in asks" :key="item.kind" class="no-indent">
        <button type="button" class="ink-link" @click="ask(item)">{{ askLabel(item) }}<span aria-hidden="true"> →</span></button>
      </p>
    </div>
    <div v-if="shortOfAYear(letter)" class="offer" @click.capture="offerLink"><BackfillOffer :start="yearAgo" place="first-letter" /></div>
  </div>
</template>

<style scoped>
/* 每一段都占整行，字压在线上。 */
.first-sheet p { margin: 0; }
.first-sheet:not(:lang(zh)) > p:not(.no-indent) { margin-bottom: var(--paper-line); }
.sheet-head { margin-bottom: var(--paper-line) !important; color: var(--paper-muted); font-family: var(--font-sans); font-size: var(--fs-xs); letter-spacing: .06em; }
.sub-head { color: var(--paper-muted); font: 400 var(--fs-xs) / var(--paper-line) var(--font-sans); letter-spacing: .04em; }
.changes, .asks, .offer { break-inside: avoid; }
.changes, .asks, .first-sheet:lang(zh) .block-top { margin-top: var(--paper-line); }
.first-sheet:not(:lang(zh)) .changes { margin-top: 0; }
.change { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; }
.change-label { display: inline-flex; align-items: baseline; gap: 8px; }
.change-label i { width: 8px; height: 8px; border-radius: 50%; }
.change strong { font-weight: 700; font-variant-numeric: tabular-nums; }
.change em { margin-left: auto; color: var(--paper-muted); font: 400 var(--fs-xs) / var(--paper-line) var(--font-sans); font-style: normal; font-variant-numeric: tabular-nums; }
/* 写在纸上的链接：蓝墨水（和回信同一支笔），一行一条。 */
.ink-link { min-height: 0; padding: 0; border: 0; background: none; color: #24467e; font: inherit; text-align: start; cursor: pointer; text-decoration: underline; text-decoration-color: rgb(36 70 126 / .35); text-underline-offset: 5px; }
.ink-link:hover { text-decoration-color: currentColor; }
.ink-link:focus-visible { outline: 2px solid #24467e; outline-offset: 2px; border-radius: 2px; }
/* 补拉那一行：纸不跟主题变，这一块的颜色换成墨色。 */
.offer { margin-top: var(--paper-line); --muted: var(--paper-muted); --ink: var(--paper-ink); --mat-line: rgb(120 95 60 / .4); --mat-inset: rgb(120 95 60 / .07); --mat-inset-shadow: none; }
.offer :deep(.backfill-offer) { font-family: var(--font-sans); }
.offer :deep(.pill-button:not(.quiet)) { background: #fffdf6; color: var(--paper-ink); box-shadow: 0 1px 3px rgb(80 60 30 / .22); }
.offer :deep(.pill-button.quiet:hover) { background: rgb(120 95 60 / .12); color: var(--paper-ink); }
</style>
