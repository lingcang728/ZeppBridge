<script setup lang="ts">
/* 正在做的动作：做完的组、重量和次数两列滚轮、「完成这组」。点一组做完的可以改或删。 */
import { computed, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import WheelColumn from '../../WheelColumn.vue';
import { formatNumber } from '../../../lib/format';
import { muscleColor } from '../../../lib/metricTone';
import { isWeightless, nextSet, repSteps, secondSteps, weightSteps, type DraftExercise, type DraftSet } from '../../../lib/strength/logDraft';
import ArmedDelete from './ArmedDelete.vue';
import ExerciseGlyph from './ExerciseGlyph.vue';
import { useExerciseText } from './useExerciseText';

const props = defineProps<{ item: DraftExercise }>();
const emit = defineEmits<{ remove: [] }>();
const { t, nameOf, setText } = useExerciseText();

/** 滚轮上「不带重量」那一格。 */
const FREE = -1;
const wheel = ref<DraftSet>(nextSet(props.item));
/** 正在改第几组；null 是记新的一组。 */
const editing = ref<number | null>(null);
const load = () => { wheel.value = nextSet(props.item); };
watch(() => props.item.uid, () => { editing.value = null; load(); });

const name = computed(() => nameOf(props.item.exercise));
const heading = computed(() => {
  if (editing.value !== null) return t.value.setNo(editing.value + 1);
  const at = props.item.sets.length + 1;
  return props.item.planned && at <= props.item.plan.length ? t.value.setNoOf(at, props.item.plan.length) : t.value.setNo(at);
});
const label = (value: number) => ({ value, label: formatNumber(value, { maximumFractionDigits: 2 }) });
const weights = computed(() => [{ value: FREE, label: isWeightless(props.item.exercise) && props.item.exercise.equipment !== 'band' ? t.value.bodyweight : t.value.noWeight },
  ...weightSteps(props.item.unit, wheel.value.weight).map(label)]);
const timed = computed(() => wheel.value.seconds !== null);
const amounts = computed(() => (timed.value ? secondSteps(wheel.value.seconds) : repSteps(wheel.value.reps)).map(label));
const setWeight = (value: number) => { wheel.value = { ...wheel.value, weight: value === FREE ? null : value }; };
const setAmount = (value: number) => { wheel.value = timed.value ? { ...wheel.value, seconds: value } : { ...wheel.value, reps: value }; };
const swapAmount = () => { wheel.value = timed.value ? { ...wheel.value, seconds: null, reps: 10 } : { ...wheel.value, seconds: 45, reps: 0 }; };

const last = computed(() => (!props.item.sets.length && !props.item.planned ? props.item.plan.map((set) => setText(set, props.item.unit, props.item.exercise)).join(' · ') : ''));

const pick = (index: number) => {
  if (editing.value === index) { stop(); return; }
  editing.value = index;
  wheel.value = { ...props.item.sets[index]! };
};
const stop = () => { editing.value = null; load(); };
const done = () => {
  if (editing.value !== null) { props.item.sets.splice(editing.value, 1, { ...wheel.value }); stop(); return; }
  props.item.sets.push({ ...wheel.value });
  load();
};
const drop = () => { if (editing.value !== null) { props.item.sets.splice(editing.value, 1); stop(); } };
</script>

<template>
  <section class="set-card" :style="{ '--tone': muscleColor(item.exercise.muscle_group ?? '') }" :aria-label="name">
    <header>
      <ExerciseGlyph :exercise="item.exercise" :name="name" :size="44" />
      <h3>{{ name }}</h3>
      <span class="count" aria-live="polite">{{ heading }}</span>
      <ArmedDelete :label="t.remove" :name="name" :title="t.removeExercise" @confirm="emit('remove')" />
    </header>
    <TransitionGroup v-if="item.sets.length" tag="ol" name="set-chip" class="sets">
      <li v-for="(set, index) in item.sets" :key="index">
        <button type="button" :class="['set-chip', { on: editing === index }]" :aria-pressed="editing === index" @click="pick(index)">
          <Icon name="check" :size="14" /><b>{{ index + 1 }}</b><span>{{ setText(set, item.unit, item.exercise) }}</span>
        </button>
      </li>
    </TransitionGroup>
    <p v-else-if="last" class="last"><b>{{ t.lastTime }}</b>{{ last }}</p>
    <div class="wheels">
      <div class="wheel"><span class="wheel-name">{{ t.weight }}<small>{{ item.unit }}</small></span>
        <WheelColumn :items="weights" :model-value="wheel.weight ?? FREE" :label="`${t.weight} ${item.unit}`" @update:model-value="setWeight" /></div>
      <div class="wheel"><span class="wheel-name">{{ timed ? t.seconds : t.reps }}</span>
        <WheelColumn :key="timed ? 'time' : 'reps'" :items="amounts" :model-value="wheel.seconds ?? wheel.reps" :label="timed ? t.seconds : t.reps" @update:model-value="setAmount" /></div>
    </div>
    <footer>
      <button v-if="editing === null" type="button" class="pill-button quiet" @click="swapAmount"><Icon name="clock" :size="14" />{{ timed ? t.byReps : t.byTime }}</button>
      <span class="spacer" />
      <template v-if="editing !== null">
        <button type="button" class="pill-button quiet danger" @click="drop">{{ t.removeSet }}</button>
        <button type="button" class="pill-button quiet" @click="stop">{{ t.cancel }}</button>
      </template>
      <button type="button" class="button button-primary finish-set" @click="done">{{ editing === null ? t.done : t.saveSet }}</button>
    </footer>
  </section>
</template>

<style scoped>
.set-card { position: relative; display: grid; gap: 12px; min-width: 0; padding: 14px 16px 14px 20px; overflow: hidden; border-radius: var(--radius-md); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); }
.set-card::before { content: ''; position: absolute; inset-block: 0; inset-inline-start: 0; width: 5px; background: var(--tone); }
header { display: flex; align-items: center; gap: 12px; min-width: 0; }
h3 { flex: 1 1 auto; min-width: 0; margin: 0; font-size: var(--fs-lg); font-weight: 600; overflow-wrap: anywhere; }
.count { flex: none; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.sets { position: relative; display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.set-chip { display: inline-flex; align-items: center; gap: 7px; min-height: 32px; padding: 0 12px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink);
  font: inherit; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color 160ms ease; }
.set-chip > svg { color: var(--accent); }
.set-chip b { color: var(--muted); font-weight: 600; }
.set-chip:hover { background: color-mix(in srgb, var(--ink) 11%, transparent); }
.set-chip.on { background: color-mix(in srgb, var(--accent) 24%, transparent); }
.set-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.last { display: flex; gap: 8px; margin: 0; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.last b { flex: none; color: var(--subtle); font-weight: 400; }
.wheels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 10px 6px 4px; border-radius: 20px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.wheel { display: grid; gap: 2px; min-width: 0; }
.wheel-name { color: var(--muted); font-size: var(--fs-xs); text-align: center; }
.wheel-name small { margin-inline-start: 5px; color: var(--subtle); font-size: inherit; }
footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.spacer { flex: 1; }
.danger { color: var(--danger); }
.finish-set { margin-inline-start: auto; min-height: 38px; padding-inline: 20px; border-radius: 999px; }
.set-chip-enter-active { transition: opacity 240ms ease, transform 320ms cubic-bezier(.2, .9, .25, 1); }
.set-chip-leave-active { position: absolute; transition: opacity 140ms ease; }
.set-chip-move { transition: transform 280ms cubic-bezier(.2, .9, .25, 1); }
.set-chip-enter-from { opacity: 0; transform: translateY(10px) scale(.94); }
.set-chip-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .set-chip, .set-chip-enter-active, .set-chip-leave-active, .set-chip-move { transition: none; } }
</style>
