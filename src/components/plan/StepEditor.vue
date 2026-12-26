<script setup lang="ts">
/**
 * 一步的精调（单天页里点开某一步）：左边是时长或距离，右边是目标。选项是能拖的胶囊，数值用滚轮拨。
 * 换一种算法时滚轮跟着换（SwapBox）。每拨一下就交出新值，画面由上层立刻跟上，写回草稿另外攒着做。
 */
import { computed, reactive, watch } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import SwapBox from '../SwapBox.vue';
import WheelColumn from '../WheelColumn.vue';
import type { PlanStepLength, PlanTarget } from '../../types/trainingPlan';
import { paceText } from './usePlanText';
import { useEditorText } from './editor.i18n';

const props = defineProps<{ length: PlanStepLength; target: PlanTarget }>();
const emit = defineEmits<{ length: [PlanStepLength]; target: [PlanTarget] }>();
const e = useEditorText();

const lengthItems = computed(() => [{ value: 'time', label: e.value.byTime }, { value: 'distance', label: e.value.byDistance }]);
const targetItems = computed(() => [
  { value: 'heart_rate', label: e.value.targetHr }, { value: 'pace', label: e.value.targetPace },
  { value: 'power', label: e.value.targetPower }, { value: 'open', label: e.value.targetOpen },
]);

/* 滚轮上的格子；AI 写的数不在格子上时（配速 5:03）把它自己也加进去，不然滚轮会停到别的数上。 */
const extra = reactive({ seconds: new Set<number>(), pace: new Set<number>(), power: new Set<number>() });
const range = (from: number, to: number, step: number, more?: Set<number>, label: (n: number) => string = String) => {
  const list = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  return [...new Set([...list, ...(more ?? [])])].sort((a, b) => a - b).map((value) => ({ value, label: label(value) }));
};
watch(() => [props.length, props.target] as const, ([length, target]) => {
  if (length.type === 'time' && length.seconds % 30) extra.seconds.add(length.seconds % 60);
  if (target.type === 'pace') for (const n of [target.fast, target.slow]) if (n % 5) extra.pace.add(n);
  if (target.type === 'power') for (const n of [target.low, target.high]) if (n % 5) extra.power.add(n);
}, { immediate: true });
const MINUTES = range(0, 240, 1);
const SECONDS = computed(() => range(0, 30, 30, extra.seconds));
const KM = range(0, 60, 1);
const HUNDREDS = range(0, 9, 1);
const BPM = range(40, 220, 1);
const PACE = computed(() => range(150, 900, 5, extra.pace, paceText));
const WATTS = computed(() => range(50, 800, 5, extra.power));

const time = computed(() => (props.length.type === 'time' ? props.length.seconds : 0));
const meters = computed(() => (props.length.type === 'distance' ? Math.round(props.length.meters / 100) * 100 : 0));
const setTime = (minutes: number, seconds: number) => emit('length', { type: 'time', seconds: Math.max(30, minutes * 60 + seconds) });
const setDistance = (km: number, hundreds: number) => emit('length', { type: 'distance', meters: Math.max(100, km * 1000 + hundreds * 100) });
const setMode = (mode: string) => {
  if (mode !== props.length.type) emit('length', mode === 'time' ? { type: 'time', seconds: 600 } : { type: 'distance', meters: 1000 });
};

const START: Record<string, PlanTarget> = {
  heart_rate: { type: 'heart_rate', low: 120, high: 140 },
  pace: { type: 'pace', fast: 300, slow: 330 },
  power: { type: 'power', low: 150, high: 180 },
  open: { type: 'open' },
};
const setKind = (kind: string) => { if (kind !== props.target.type) emit('target', { ...START[kind]! }); };
const span = computed(() => {
  const t = props.target;
  if (t.type === 'heart_rate') return { items: BPM, low: t.low, high: t.high, names: [e.value.low, e.value.high], unit: 'bpm' };
  if (t.type === 'power') return { items: WATTS.value, low: t.low, high: t.high, names: [e.value.low, e.value.high], unit: 'W' };
  if (t.type === 'pace') return { items: PACE.value, low: t.fast, high: t.slow, names: [e.value.fast, e.value.slow], unit: '/km' };
  return null;
});
/** 两端分开拨：越过另一端就推着它一起走。 */
const setEnd = (end: 'low' | 'high', value: number) => {
  const now = span.value;
  if (!now) return;
  const low = end === 'low' ? value : Math.min(now.low, value - 5);
  const high = end === 'high' ? value : Math.max(now.high, value + 5);
  if (props.target.type === 'pace') emit('target', { type: 'pace', fast: low, slow: high });
  else if (props.target.type !== 'open') emit('target', { type: props.target.type, low, high } as PlanTarget);
};
</script>

<template>
  <div class="step-editor">
    <section>
      <SegmentTrack compact :items="lengthItems" :model-value="length.type" :aria-label="`${e.byTime} / ${e.byDistance}`" @update:model-value="setMode" />
      <SwapBox :swap="length.type">
        <div v-if="length.type === 'time'" class="wheels">
          <WheelColumn :rows="3" :items="MINUTES" :model-value="Math.floor(time / 60)" :label="e.minutes" @update:model-value="setTime($event, time % 60)" /><span>{{ e.minutes }}</span>
          <WheelColumn :rows="3" :items="SECONDS" :model-value="time % 60" :label="e.seconds" @update:model-value="setTime(Math.floor(time / 60), $event)" /><span>{{ e.seconds }}</span>
        </div>
        <div v-else class="wheels">
          <WheelColumn :rows="3" :items="KM" :model-value="Math.floor(meters / 1000)" :label="e.km" @update:model-value="setDistance($event, (meters % 1000) / 100)" /><b>.</b>
          <WheelColumn :rows="3" :items="HUNDREDS" :model-value="(meters % 1000) / 100" :label="e.hundredMeters" @update:model-value="setDistance(Math.floor(meters / 1000), $event)" /><span>{{ e.km }}</span>
        </div>
      </SwapBox>
    </section>
    <section>
      <SegmentTrack compact :items="targetItems" :model-value="target.type" :aria-label="e.targetLabel" @update:model-value="setKind" />
      <SwapBox :swap="target.type">
        <div v-if="span" class="wheels">
          <WheelColumn :rows="3" :items="span.items" :model-value="span.low" :label="span.names[0]!" @update:model-value="setEnd('low', $event)" /><b>–</b>
          <WheelColumn :rows="3" :items="span.items" :model-value="span.high" :label="span.names[1]!" @update:model-value="setEnd('high', $event)" /><span>{{ span.unit }}</span>
        </div>
      </SwapBox>
    </section>
    <slot />
  </div>
</template>

<style scoped>
.step-editor { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto; align-items: start; gap: 10px 28px; width: 100%; }
section { display: grid; align-content: start; justify-items: start; gap: 8px; min-width: 0; }
.wheels { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: var(--fs-sm); font-weight: 600; }
.wheels span, .wheels b { flex: none; white-space: nowrap; }
.wheels b { color: var(--subtle); font-size: var(--fs-lg); font-weight: 600; }
.wheels :deep(.wheel-col) { width: 76px; }
.wheels :deep(.cell) { font-size: var(--fs-lg); }
@container step (max-width: 760px) { .step-editor { grid-template-columns: minmax(0, 1fr); } }
</style>
