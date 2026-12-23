<script setup lang="ts">
/* 状态偏离：昨晚的身体信号离你的平时有多远。
 * 首页只在偏离时出现，标了「生病中」或已经回过话就不再占位置；身体页（`always`）一直在。 */
import { computed, onActivated, ref, watch } from 'vue';
import DeviationNights from './DeviationNights.vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useDayJournal } from '../../composables/useDayJournal';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { answer as leaveWith } from '../../composables/useAnswers';
import { backend, isDesktop } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import type { DeviationStatus, DeviationVerdict } from '../../types/dailyLog';

const props = defineProps<{ always?: boolean }>();
const t = useDailyText();
const status = ref<DeviationStatus | null>(null);
/** 身体页上这次刚回的话：按钮旁边留一句「记下了」。 */
const answered = ref(false);
/** 概览上那张卡中间画的两周：偏得最明显的那一项。 */
const nights = ref<{ date: string; value: number }[]>([]);
const load = async () => {
  if (!isDesktop()) return;
  try { status.value = await backend.deviationStatus(); } catch { status.value = null; }
  const lead = signals.value[0];
  if (props.always || !lead || !shown.value) return;
  // 画不出来就只剩数字，不影响回话。
  try { nights.value = (await backend.getMetricSeries([lead.metric], 14))[0]?.points ?? []; } catch { nights.value = []; }
};
onActivated(() => { answered.value = false; void load(); });
useRevisionReload(load);
watch(useDayJournal().revision, load);

const notable = computed(() => status.value?.level === 'watch' || status.value?.level === 'marked');
const shown = computed(() => Boolean(status.value) && (props.always || (notable.value && !status.value!.quiet && !status.value!.feedback)));
const title = computed(() => ({ learning: t.value.devLearning, usual: t.value.devUsual, watch: t.value.devWatch, marked: t.value.devMarked }[status.value!.level]));
const UNIT: Record<string, string> = { sleep_rhr: ' bpm', sleep_hrv: ' ms' };
const reading = (metric: string, value: number) => `${formatNumber(value, { maximumFractionDigits: metric === 'respiratory_rate' ? 1 : 0 })}${UNIT[metric] ?? ''}`;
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
  <section v-if="shown && status" :class="['deviation tone-card', status.level, { brief: !always }]" aria-labelledby="deviation-title">
    <header><h2 id="deviation-title">{{ title }}</h2><small v-if="status.level === 'learning'">{{ t.devLearningHint(status.baseline_nights, status.needed_nights) }}</small></header>
    <ul v-if="signals.length">
      <li v-for="signal in signals" :key="signal.metric" :class="{ off: signal.off }">
        <span>{{ t.devSignals[signal.metric] }}</span>
        <strong>{{ reading(signal.metric, signal.value) }}</strong>
        <small>{{ t.devUsualValue(reading(signal.metric, signal.usual)) }}<template v-if="signal.two_nights"> · {{ t.devTwoNights }}</template></small>
      </li>
    </ul>
    <DeviationNights v-if="!always && nights.length > 3" :nights="nights" :usual="signals[0]!.usual" :label="t.devSignals[signals[0]!.metric]" />
    <p v-if="reasons" class="reasons">{{ t.devMaybe(reasons) }}</p>
    <footer v-if="notable">
      <button type="button" :class="['pill-button', { quiet: status.feedback !== 'unwell' }]" :aria-pressed="status.feedback === 'unwell'" @click="answer('unwell')">{{ t.devUnwell }}</button>
      <button type="button" :class="['pill-button', { quiet: status.feedback !== 'fine' }]" :aria-pressed="status.feedback === 'fine'" @click="answer('fine')">{{ t.devFine }}</button>
      <span v-if="answered && status.feedback" role="status">{{ t.devThanks }}</span>
      <span v-else-if="always && status.false_alarms_this_month > 1">{{ t.devFalseAlarms(status.false_alarms_this_month) }}</span>
    </footer>
    <small v-if="always" class="fine-print">{{ t.devNotMedical }}</small>
  </section>
</template>

<style scoped>
.deviation { --tone: var(--sleep-rem); display: grid; align-content: start; gap: 12px; padding: 16px 18px; }
.deviation.watch, .deviation.marked { --tone: var(--warning); }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 14px; }
h2 { margin: 0; color: var(--ink); font-size: var(--fs-lg); font-weight: 700; }
small { color: var(--muted); font-size: var(--fs-xs); }
ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(138px, 1fr)); gap: 10px 16px; margin: 0; padding: 0; list-style: none; }
li { display: grid; gap: 1px; align-content: start; min-width: 0; }
li span { color: var(--muted); font-size: var(--fs-sm); }
li strong { color: var(--ink); font-size: 28px; line-height: 1.2; font-weight: 700; font-variant-numeric: tabular-nums; }
li.off strong { color: var(--warning); }
p { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
footer .quiet { background: color-mix(in srgb, var(--ink) 9%, transparent); }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; color: var(--muted); font-size: var(--fs-sm); }
/* 概览上：左边是哪一项、多少，右边是这两周每一晚；底下一行是可能的原因和两枚回话。 */
.brief { grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; align-items: center; gap: 10px 28px; }
.brief > header, .brief > .reasons, .brief > footer { grid-column: 1 / -1; }
.brief > ul { grid-template-columns: auto; }
.brief:not(:has(.nights)) > ul { grid-column: 1 / -1; }
.brief li strong { font-size: 36px; }
.brief > .nights { align-self: stretch; height: auto; min-height: 84px; }
.brief > footer { justify-content: flex-end; }
@container (min-width: 560px) {
  .brief > .reasons { grid-column: 1; grid-row: 3; }
  .brief > .reasons + footer { grid-column: 2; }
}
@container (max-width: 420px) { .brief { grid-template-columns: minmax(0, 1fr); } .brief > .nights { height: 72px; min-height: 0; } }
</style>
