<script setup lang="ts">
/* 状态偏离：昨晚的身体信号离你的平时有多远。
 * 首页只在偏离时出现，标了「生病中」或已经回过话就不再占位置；身体页（`always`）一直在。 */
import { computed, onActivated, ref, watch } from 'vue';
import { useDailyText } from '../today/daily/daily.i18n';
import { useDayJournal } from '../../composables/useDayJournal';
import { useRevisionReload } from '../../composables/useRevisionReload';
import { backend, isDesktop } from '../../lib/bridge';
import { formatNumber } from '../../lib/format';
import type { DeviationStatus, DeviationVerdict } from '../../types/dailyLog';

const props = defineProps<{ always?: boolean }>();
const t = useDailyText();
const status = ref<DeviationStatus | null>(null);
/** 这次刚回的话：先留着那句「记下了」，不立刻消失。 */
const answered = ref(false);
const load = async () => {
  if (!isDesktop()) return;
  try { status.value = await backend.deviationStatus(); } catch { status.value = null; }
};
void load();
onActivated(() => { answered.value = false; void load(); });
useRevisionReload(load);
watch(useDayJournal().revision, load);

const notable = computed(() => status.value?.level === 'watch' || status.value?.level === 'marked');
const shown = computed(() => Boolean(status.value) && (props.always || (notable.value && !status.value!.quiet && (!status.value!.feedback || answered.value))));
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
const reasons = computed(() => (status.value?.reasons ?? []).map((reason) => t.value.devReasons[reason]).join(t.value.listJoin));
const answer = async (verdict: DeviationVerdict) => {
  if (!status.value) return;
  const next = status.value.feedback === verdict ? null : verdict;
  try { await backend.deviationFeedback(next); answered.value = true; await load(); } catch { /* 没存上：按钮保持原样，可以再点。 */ }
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
li strong { color: var(--ink); font-size: 22px; font-weight: 750; font-variant-numeric: tabular-nums; }
li.off strong { color: var(--warning); }
p { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
footer .quiet { background: color-mix(in srgb, var(--ink) 9%, transparent); }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; color: var(--muted); font-size: var(--fs-sm); }
/* 概览上：左边是哪一项、多少，右边是可能的原因和两枚回话，两列上下对齐。 */
@container (min-width: 600px) {
  .brief { grid-template-columns: minmax(0, 1fr) auto; align-items: end; column-gap: 28px; }
  .brief > ul { grid-row: 2 / span 2; }
  .brief > header { grid-column: 1 / -1; }
  .brief > .reasons, .brief > footer { justify-self: end; max-width: 380px; text-align: right; }
  .brief > footer { justify-content: flex-end; }
}
</style>
