<script setup lang="ts">
/* 状态偏离：昨晚的身体信号离你的平时有多远。
 * 首页只在偏离时出现，标了「生病中」或已经回过话就不再占位置；身体页（`always`）一直在。 */
import { computed, onActivated, ref, watch } from 'vue';
import InfoNote from '../InfoNote.vue';
import Sparkline from '../Sparkline.vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useDayJournal } from '../../composables/useDayJournal';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { answer as leaveWith } from '../../composables/useAnswers';
import { backend, isDesktop } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import { metricColor } from '../../lib/metricTone';
import type { DeviationStatus, DeviationVerdict } from '../../types/dailyLog';

const props = defineProps<{ always?: boolean }>();
const t = useDailyText();
const status = ref<DeviationStatus | null>(null);
/** 身体页上这次刚回的话：按钮旁边留一句「记下了」。 */
const answered = ref(false);
/** 每一项最近两周每晚的读数；概览上只画偏得最明显的那一项。 */
const nights = ref<Partial<Record<string, number[]>>>({});
const load = async () => {
  if (!isDesktop()) return;
  try { status.value = await backend.deviationStatus(); } catch { status.value = null; }
  const drawn = signals.value.slice(0, props.always ? undefined : 1).map((signal) => signal.metric);
  if (!drawn.length || !shown.value) return;
  // 画不出来就只剩数字，不影响回话。
  try { nights.value = Object.fromEntries((await backend.getMetricSeries(drawn, 14)).map((series) => [series.metric, series.points.map((point) => point.value)])); } catch { nights.value = {}; }
};
onActivated(() => { answered.value = false; void load(); });
useRevisionReload(load);
watch(useDayJournal().revision, load);

const notable = computed(() => status.value?.level === 'watch' || status.value?.level === 'marked');
const shown = computed(() => Boolean(status.value) && (props.always || (notable.value && !status.value!.quiet && !status.value!.feedback)));
const title = computed(() => ({ learning: t.value.devLearning, usual: t.value.devUsual, watch: t.value.devWatch, marked: t.value.devMarked }[status.value!.level]));
const UNIT: Record<string, string> = { sleep_rhr: 'bpm', sleep_hrv: 'ms' };
const amount = (metric: string, value: number) => formatNumber(value, { maximumFractionDigits: metric === 'respiratory_rate' ? 1 : 0 });
const reading = (metric: string, value: number) => `${amount(metric, value)}${UNIT[metric] ? ` ${UNIT[metric]}` : ''}`;
/** 夜间的静息心率、HRV 和「我的指标」里那两块同色。 */
const toneOf = (metric: string) => metricColor({ sleep_rhr: 'resting_hr', sleep_hrv: 'hrv_rmssd' }[metric] ?? metric);
const gap = (signal: { metric: string; value: number; usual: number }) => formatNumber(Math.abs(signal.value - signal.usual), { maximumFractionDigits: signal.metric === 'respiratory_rate' ? 1 : 0 });
/* 首页只摆偏了的；身体页全摆。连着两晚各高一点点也算留意，那时没有哪项「偏了」，摆出夜间静息心率。 */
const signals = computed(() => {
  const all = status.value?.signals ?? [];
  if (props.always) return all;
  const off = all.filter((signal) => signal.off);
  return off.length ? off : all.filter((signal) => signal.metric === 'sleep_rhr');
});
void load();
const reasons = computed(() => (status.value?.reasons ?? []).map((reason) => t.value.devReasons[reason]).join(t.value.listJoin));
const answer = async (verdict: DeviationVerdict) => {
  if (!status.value) return;
  const next = status.value.feedback === verdict ? null : verdict;
  try { await backend.deviationFeedback(next); } catch { return; /* 没存上：按钮保持原样，可以再点。 */ }
  if (props.always) { answered.value = true; await load(); return; }
  // 概览上回完话就从那一叠里拿走；撤销把写进去的那句清掉。
  await leaveWith({ card: 'deviation', hide: () => { status.value = { ...status.value!, feedback: verdict }; }, restore: load, revert: () => backend.deviationFeedback(null) });
};
</script>

<template>
  <section v-if="shown && status" :class="['deviation tone-card', status.level, { brief: !always }]" :style="signals[0] && notable ? { '--tone': toneOf(signals[0].metric) } : undefined" aria-labelledby="deviation-title">
    <header><h2 id="deviation-title">{{ title }}<InfoNote :label="title" :what="t.devWhat" :how="t.devFrom" trust="measured" /></h2><small v-if="status.level === 'learning'">{{ t.devLearningHint(status.baseline_nights, status.needed_nights) }}</small></header>
    <ul v-if="signals.length">
      <li v-for="signal in signals" :key="signal.metric" :class="{ off: signal.off }" :style="{ '--tone': toneOf(signal.metric) }">
        <span>{{ t.devSignals[signal.metric] }}</span>
        <strong>{{ amount(signal.metric, signal.value) }}<small v-if="UNIT[signal.metric]">{{ UNIT[signal.metric] }}</small><em v-if="signal.off" :title="t.devUsualValue(reading(signal.metric, signal.usual))">{{ signal.value > signal.usual ? '↑' : '↓' }} {{ gap(signal) }}</em></strong>
        <!-- 不写字：箭头是比平时高 / 低多少，这两周怎么走看右边那条线；读屏照样念全。 -->
        <small class="sr-only">{{ t.devUsualValue(reading(signal.metric, signal.usual)) }}<template v-if="signal.two_nights"> · {{ t.devTwoNights }}</template></small>
        <Sparkline v-if="always && (nights[signal.metric]?.length ?? 0) > 3" class="fortnight" fill :values="nights[signal.metric]!" :color="toneOf(signal.metric)" :label="t.devSignals[signal.metric]" />
      </li>
    </ul>
    <Sparkline v-if="!always && (nights[signals[0]?.metric ?? '']?.length ?? 0) > 3" class="nights" fill :values="nights[signals[0]!.metric]!" :color="toneOf(signals[0]!.metric)" :label="t.devSignals[signals[0]!.metric]" />
    <p v-if="reasons" class="reasons">{{ t.devMaybe(reasons) }}</p>
    <footer v-if="notable">
      <button type="button" :class="['pill-button', { quiet: status.feedback !== 'unwell' }]" :aria-pressed="status.feedback === 'unwell'" @click="answer('unwell')">{{ t.devUnwell }}</button>
      <button type="button" :class="['pill-button', { quiet: status.feedback !== 'fine' }]" :aria-pressed="status.feedback === 'fine'" @click="answer('fine')">{{ t.devFine }}</button>
      <span v-if="answered && status.feedback" role="status">{{ t.devThanks }}</span>
      <span v-else-if="always && status.false_alarms_this_month > 1">{{ t.devFalseAlarms(status.false_alarms_this_month) }}</span>
    </footer>
  </section>
</template>

<style scoped>
.deviation { --tone: var(--sleep-rem); display: grid; align-content: start; gap: 12px; padding: 16px 18px; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 14px; }
h2 { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
small { color: var(--muted); font-size: var(--fs-xs); }
ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px 32px; margin: 0; padding: 0; list-style: none; }
li { display: grid; gap: 1px; align-content: start; min-width: 0; }
li span { color: var(--muted); font-size: var(--fs-sm); }
li strong { color: var(--ink); font-size: 28px; line-height: 1.2; font-weight: 700; font-variant-numeric: tabular-nums; }
li strong small { margin-left: 5px; color: var(--muted); font-size: var(--fs-sm); font-weight: 400; }
li strong:has(em) { display: flex; align-items: baseline; white-space: nowrap; }
li em { align-self: center; margin-left: 10px; padding: 2px 9px; border-radius: 999px; background: color-mix(in srgb, var(--tone) 16%, transparent); color: var(--ink); font-size: var(--fs-md); font-style: normal; line-height: 1.4; }
/* 没偏的那几项退后一点，一眼先看到偏了的。 */
.fortnight { height: 76px; margin-top: 8px; }
.watch li:not(.off) .fortnight, .marked li:not(.off) .fortnight { opacity: .5; }
p { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
footer .quiet { background: color-mix(in srgb, var(--ink) 9%, transparent); }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; color: var(--muted); font-size: var(--fs-sm); }
/* 概览上：左边是哪一项、多少，右边是这两周的走势；底下一行是可能的原因和两枚回话。 */
.brief { grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; align-items: center; gap: 10px 28px; }
.brief > header, .brief > .reasons, .brief > footer { grid-column: 1 / -1; }
.brief > ul { grid-template-columns: auto; }
/* 数字加小标一行放不下时把这一栏撑宽，不压到右边那条线上。 */
.brief li { min-width: auto; }
.brief:not(:has(.nights)) > ul { grid-column: 1 / -1; }
.brief li strong { display: flex; align-items: baseline; font-size: 36px; white-space: nowrap; }
.brief > .nights { contain: size; height: 100%; min-height: 74px; }
.brief > footer { justify-content: flex-end; }
/* 好几项一起偏：横着排开，走势在下面。竖着摞会比这一叠里别的卡高出一截，换卡时下面跟着跳。 */
.brief:has(li:nth-child(2)) > ul { grid-column: 1 / -1; grid-template-columns: repeat(auto-fit, minmax(0, max-content)); grid-auto-flow: column; justify-content: space-between; gap: 6px 18px; }
.brief:has(li:nth-child(2)) li strong { font-size: 28px; }
.brief:has(li:nth-child(2)) > .nights { grid-column: 1 / -1; min-height: 56px; }
/* 放得下时回话跟在标题后面，走势占满下面。 */
@container (min-width: 520px) {
  .brief { grid-template-columns: auto minmax(0, 1fr) fit-content(56%); }
  .brief > header { grid-column: 1 / 3; }
  .brief > footer { grid-column: 3; grid-row: 1; }
  .brief:not(:has(li:nth-child(2))) > .nights { grid-column: 2 / 4; }
}
@container (max-width: 420px) { .brief { grid-template-columns: minmax(0, 1fr); } .brief > .nights { height: 72px; min-height: 0; } }
</style>
