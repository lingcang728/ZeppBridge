<script setup lang="ts">
/**
 * 大数字旁边的一枚小标：比你平时高多少（↑ 6）或低多少（↓ 3），规则同 BaselineTag；和平时一样就什么都不写。
 * 你的常态范围和完整的话在悬停提示和读屏里。
 * 常态怎么算：有满一年的历史时
 * 用全部历史（最多十年）中间八成——「你的常态」不该被一个季节带偏；不满一年才退回近 90 天。
 * 范围只来自本机的历史，数据不够（少于 14 天）什么都不画，不拿人群常模顶上。
 */
import { computed } from 'vue';
import { useMetricBaselines } from '../../composables/useMetricBaselines';
import { useAskText } from './ask.i18n';

const props = defineProps<{
  metric: string | null | undefined;
  format: (value: number) => string;
  /** 写出范围（二级页：状态词已经由大数字旁的标记说了）。 */
  rangeOnly?: boolean;
}>();
const a = useAskText();
const { baselineOf } = useMetricBaselines();
const baseline = computed(() => baselineOf(props.metric));
const span = (low: number, high: number) => {
  const a = props.format(low);
  const b = props.format(high);
  return a === b ? a : `${a}–${b}`;
};
const recentRange = computed(() => {
  const b = baseline.value;
  return b && b.usual_low != null && b.usual_high != null ? span(b.usual_low, b.usual_high) : null;
});
const range = computed(() => {
  const long = baseline.value?.long_term;
  return long ? span(long.low, long.high) : recentRange.value;
});
const change = computed(() => {
  const b = baseline.value;
  if (b?.message_code !== 'ui.metric_baseline.above' && b?.message_code !== 'ui.metric_baseline.below') return null;
  return { up: b.message_code === 'ui.metric_baseline.above', text: props.format(Math.abs(b.delta)) };
});
const word = computed(() => {
  const b = baseline.value;
  if (!b) return '';
  // 单位已经跟在大数字后面，这里不再重复（磁贴窄，带单位会被截断）。
  const delta = props.format(Math.abs(b.delta));
  if (b.message_code === 'ui.metric_baseline.above') return a.value.above(delta);
  if (b.message_code === 'ui.metric_baseline.below') return a.value.below(delta);
  return a.value.usualWord;
});
const hint = computed(() => {
  const long = baseline.value?.long_term;
  if (long && range.value) return a.value.longTermHint(range.value, long.since.slice(0, 4), long.days, recentRange.value ?? '');
  return range.value ? a.value.usualHint(range.value, baseline.value?.usual_days ?? 90) : '';
});
</script>

<template>
  <span v-if="range && rangeOnly" class="usual-range" :title="hint">{{ a.usualRange(range) }}</span>
  <span v-else-if="range && change" class="usual-change" role="img" :title="hint" :aria-label="`${word} · ${a.usualRange(range)}`">{{ change.up ? '↑' : '↓' }} {{ change.text }}</span>
</template>

<style scoped>
.usual-range { color: var(--subtle); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.usual-change { align-self: center; flex: none; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--tone, var(--accent)) 15%, transparent); color: var(--ink); font-size: var(--fs-sm); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.5; white-space: nowrap; }
</style>
