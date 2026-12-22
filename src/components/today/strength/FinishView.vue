<script setup lang="ts">
/* 结束：核对开始时间和时长。那天已有手表或导入的力量训练时，一点就用它的时间，两边并成一次。 */
import { computed, ref } from 'vue';
import Icon from '../../Icon.vue';
import TimeRow from '../../TimeRow.vue';
import WheelColumn from '../../WheelColumn.vue';
import { dayKey } from '../../../lib/aiTask/bridgeScale';
import { formatNumber, formatTime } from '../../../lib/format';
import { toBodyMass, bodyMassUnitLabel } from '../../../lib/units';
import { guessMinutes, minuteSteps, sameSession, volumeKg } from '../../../lib/strength/logDraft';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ busy: boolean; error: string }>();
const emit = defineEmits<{ save: [span: { start: string; end: string }]; cancel: [] }>();
const { t } = useExerciseText();
const { day, draft, totalSets, today } = useStrengthDraft();

const pad = (value: number) => String(value).padStart(2, '0');
const clock = (at: Date) => `${pad(at.getHours())}:${pad(at.getMinutes())}`;
const MINUTE = 60_000;
/** 没被别的手工录入占着的那几条。 */
const watches = computed(() => today.value.workouts.filter((one) => one.log_id === null || one.log_id === draft.value.logId));

const initial = (): { start: string; minutes: number } => {
  const one = draft.value;
  const between = (from: string, to: string | number) => Math.max(1, Math.round((new Date(to).getTime() - Date.parse(from)) / MINUTE));
  if (one.startTime && one.endTime) return { start: clock(new Date(one.startTime)), minutes: between(one.startTime, one.endTime) };
  const guess = guessMinutes(totalSets.value);
  const elapsed = one.startedAt ? between(one.startedAt, Date.now()) : 0;
  // 真是边练边记的：每组至少过去了四十秒。坐下来补记的没有这么久，按组数估。
  if (one.startedAt && elapsed * 60 >= totalSets.value * 40 && elapsed <= 360) return { start: clock(new Date(one.startedAt)), minutes: elapsed };
  const match = watches.value.length === 1 ? watches.value[0]! : null;
  if (match) return { start: clock(new Date(match.start_time)), minutes: between(match.start_time, match.end_time) };
  // 那天忘了收尾、隔天才来存：开始时间还在，只有时长要估。
  if (one.startedAt && day.value !== dayKey()) return { start: clock(new Date(one.startedAt)), minutes: guess };
  if (one.startedAt) {
    const midnight = new Date(`${day.value}T00:00:00`).getTime();
    const from = Math.max(midnight, Date.now() - guess * MINUTE);
    return { start: clock(new Date(from)), minutes: between(new Date(from).toISOString(), Date.now()) };
  }
  return { start: '18:00', minutes: guess };
};
const first = initial();
const start = ref(first.start);
const minutes = ref(first.minutes);
/** 点了某条记录就用它的准确起止（带秒）；之后再拨滚轮就不算了。 */
const exact = ref<{ id: string; start: string; end: string } | null>(null);

const span = computed(() => {
  if (exact.value) return { start: Date.parse(exact.value.start), end: Date.parse(exact.value.end) };
  const from = new Date(`${day.value}T${start.value}:00`).getTime();
  return { start: from, end: from + minutes.value * MINUTE };
});
const merging = computed(() => watches.value.find((one) => sameSession(span.value, { start: Date.parse(one.start_time), end: Date.parse(one.end_time) })) ?? null);
const copy = (one: (typeof watches.value)[number]) => {
  start.value = clock(new Date(one.start_time));
  minutes.value = Math.max(1, Math.round((Date.parse(one.end_time) - Date.parse(one.start_time)) / MINUTE));
  exact.value = { id: one.workout_id, start: one.start_time, end: one.end_time };
};
const setStart = (value: string) => { exact.value = null; start.value = value; };
const setMinutes = (value: number) => { exact.value = null; minutes.value = value; };
const lengths = computed(() => minuteSteps(minutes.value).map((value) => ({ value, label: formatNumber(value) })));
const volume = computed(() => { const kg = volumeKg(draft.value.exercises); return kg === null ? null : `${formatNumber(Math.round(toBodyMass(kg)))} ${bodyMassUnitLabel()}`; });
const save = () => { if (!props.busy) emit('save', { start: new Date(span.value.start).toISOString(), end: new Date(span.value.end).toISOString() }); };
</script>

<template>
  <section class="finish-view" :aria-label="t.when">
    <h3>{{ t.when }}</h3>
    <div v-if="watches.length" class="watches" role="group" :aria-label="t.sameAs">
      <button v-for="one in watches" :key="one.workout_id" type="button" :class="['watch-pick', { on: merging?.workout_id === one.workout_id }]" :aria-pressed="merging?.workout_id === one.workout_id" @click="copy(one)">
        <Icon :name="one.source ? 'download' : 'watch'" :size="24" /><span><b>{{ formatTime(one.start_time) }}–{{ formatTime(one.end_time) }}</b><small>{{ one.source ? t.imported : t.watch }}</small></span>
        <Icon v-if="merging?.workout_id === one.workout_id" class="tick" name="check" :size="16" />
      </button>
    </div>
    <div class="times">
      <TimeRow :model-value="start" :label="t.start" @update:model-value="setStart" />
      <div class="length"><span>{{ t.minutes }}</span><WheelColumn :items="lengths" :model-value="minutes" :label="t.minutes" @update:model-value="setMinutes" /></div>
    </div>
    <p class="until" aria-live="polite">{{ merging ? t.willMerge : t.until(formatTime(new Date(span.end).toISOString())) }}</p>
    <dl class="totals">
      <div><dt>{{ t.exercises(draft.exercises.filter((one) => one.sets.length).length) }}</dt><dd>{{ t.sets(totalSets) }}</dd></div>
      <div v-if="volume"><dt>{{ t.volume }}</dt><dd>{{ volume }}</dd></div>
    </dl>
    <p v-if="error" class="trouble" role="alert">{{ error }}</p>
    <footer>
      <button type="button" class="button button-secondary" :disabled="busy" @click="emit('cancel')">{{ t.back }}</button>
      <button type="button" class="button button-primary" :disabled="busy" @click="save">{{ draft.logId === null ? t.saveLog : t.saveChanges }}</button>
    </footer>
  </section>
</template>

<style scoped>
.finish-view { display: grid; align-content: start; gap: 14px; min-width: 0; }
h3 { margin: 0; font-size: var(--fs-md); font-weight: 600; }
.watches { display: grid; gap: 6px; }
.watch-pick { display: flex; align-items: center; gap: 12px; min-height: 54px; padding: 8px 14px; border: 0; border-radius: var(--radius-sm); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; }
.watch-pick:hover { background: var(--mat-raised-hover); }
.watch-pick.on { box-shadow: 0 0 0 2px var(--accent); }
.watch-pick:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.watch-pick span { display: grid; flex: 1; }
.watch-pick b { font-weight: 600; font-variant-numeric: tabular-nums; }
.watch-pick small { color: var(--muted); font-size: var(--fs-xs); }
.tick { color: var(--accent); }
.times { display: grid; gap: 4px; padding: 6px 16px 12px; border-radius: var(--radius-md); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); }
.length { display: grid; grid-template-columns: minmax(0, 1fr) minmax(96px, 150px); align-items: center; gap: 12px; font-size: var(--fs-sm); }
.length > :last-child { border-radius: 20px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.until { margin: 0; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.totals { display: flex; flex-wrap: wrap; gap: 10px 32px; margin: 0; }
.totals dt { color: var(--muted); font-size: var(--fs-xs); }
.totals dd { margin: 2px 0 0; font-size: var(--fs-lg); font-weight: 600; font-variant-numeric: tabular-nums; }
.trouble { margin: 0; color: var(--warning); font-size: var(--fs-sm); }
footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
</style>
