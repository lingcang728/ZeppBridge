<script setup lang="ts">
/* 第二步，记这一组：重量、次数两列滚轮，一颗大按钮记下来。记过的组排在下面，点一枚就能改或删。 */
import { computed, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import WheelColumn from '../../WheelColumn.vue';
import { formatNumber } from '../../../lib/format';
import { isWeightless, nextSet, repSteps, secondSteps, weightSteps, type DraftExercise, type DraftSet } from '../../../lib/strength/logDraft';
import ArmedDelete from './ArmedDelete.vue';
import ExerciseGlyph from './ExerciseGlyph.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ item: DraftExercise }>();
const { t, nameOf, setText } = useExerciseText();
const { keep, removeExercise } = useStrengthDraft();

/** 滚轮上「不带重量」那一格。 */
const FREE = -1;
const wheel = ref<DraftSet>(nextSet(props.item));
/** 正在改第几组；null 是记新的一组。 */
const editing = ref<number | null>(null);
const stop = () => { editing.value = null; wheel.value = nextSet(props.item); };
// 撤销会把整份草稿换成上一张，这里拿到的就是新的一份。
watch(() => props.item, stop);

const name = computed(() => nameOf(props.item.exercise));
const heading = computed(() => {
  const at = (editing.value ?? props.item.sets.length) + 1;
  return editing.value === null && props.item.planned && at <= props.item.plan.length ? t.value.setNoOf(at, props.item.plan.length) : t.value.setNo(at);
});
const label = (value: number) => ({ value, label: formatNumber(value, { maximumFractionDigits: 2 }) });
const weights = computed(() => [{ value: FREE, label: isWeightless(props.item.exercise) && props.item.exercise.equipment !== 'band' ? t.value.bodyweight : t.value.noWeight },
  ...weightSteps(props.item.unit, wheel.value.weight).map(label)]);
const timed = computed(() => wheel.value.seconds !== null);
const amounts = computed(() => (timed.value ? secondSteps(wheel.value.seconds) : repSteps(wheel.value.reps)).map(label));
const setWeight = (value: number) => { wheel.value = { ...wheel.value, weight: value === FREE ? null : value }; };
const setAmount = (value: number) => { wheel.value = timed.value ? { ...wheel.value, seconds: value } : { ...wheel.value, reps: value }; };
const swapAmount = () => { wheel.value = timed.value ? { ...wheel.value, seconds: null, reps: 10 } : { ...wheel.value, seconds: 45, reps: 0 }; };

/** 上次做到这一组时是多少。 */
const last = computed(() => { const { plan, planned, sets } = props.item; const set = planned ? undefined : plan[Math.min(editing.value ?? sets.length, plan.length - 1)]; return set ? setText(set, props.item.unit, props.item.exercise) : ''; });

const pick = (index: number) => {
  if (editing.value === index) { stop(); return; }
  editing.value = index;
  wheel.value = { ...props.item.sets[index]! };
};
const done = () => {
  keep();
  props.item.sets.splice(editing.value ?? props.item.sets.length, 1, { ...wheel.value });
  stop();
};
const drop = () => { if (editing.value === null) return; keep(); props.item.sets.splice(editing.value, 1); stop(); };
</script>

<template>
  <section class="set-card" :aria-label="name">
    <header>
      <ExerciseGlyph :exercise="item.exercise" :name="name" :size="64" />
      <div><h3>{{ name }}</h3><p v-if="last">{{ t.lastTime }} {{ last }}</p></div>
      <ArmedDelete :label="t.remove" :name="name" :title="t.removeExercise" @confirm="removeExercise(item)" />
    </header>
    <div class="now">
      <strong aria-live="polite">{{ heading }}</strong>
      <button type="button" class="pill-button quiet" @click="swapAmount">{{ timed ? t.byReps : t.byTime }}</button>
    </div>
    <div class="wheels">
      <div><span>{{ t.weight }} {{ item.unit }}</span>
        <WheelColumn :items="weights" :model-value="wheel.weight ?? FREE" :label="`${t.weight} ${item.unit}`" @update:model-value="setWeight" /></div>
      <div><span>{{ timed ? t.seconds : t.reps }}</span>
        <WheelColumn :key="timed ? 'time' : 'reps'" :items="amounts" :model-value="wheel.seconds ?? wheel.reps" :label="timed ? t.seconds : t.reps" @update:model-value="setAmount" /></div>
    </div>
    <div class="act">
      <Transition name="drop"><button v-if="editing !== null" type="button" class="button secondary" @click="drop">{{ t.removeSet }}</button></Transition>
      <button type="button" class="button primary" @click="done">{{ editing === null ? t.done : t.saveSet }}</button>
    </div>
    <TransitionGroup tag="ol" name="set" class="sets">
      <li v-for="(set, index) in item.sets" :key="index">
        <button type="button" :class="{ on: editing === index }" :aria-pressed="editing === index" @click="pick(index)">
          <Icon name="check" :size="14" />{{ setText(set, item.unit, item.exercise) }}
        </button>
      </li>
    </TransitionGroup>
  </section>
</template>

<style scoped>
.set-card { display: grid; align-content: start; gap: 14px; min-width: 0; }
header { display: flex; align-items: center; gap: 14px; min-width: 0; }
header > div { flex: 1; min-width: 0; }
h3 { margin: 0; font-size: var(--fs-lg); font-weight: 700; overflow-wrap: anywhere; }
header p { margin: 2px 0 0; color: var(--muted); font-size: var(--fs-sm); font-variant-numeric: tabular-nums; }
.now { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 40px; }
.now strong { font-size: 28px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.wheels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding: 14px 14px 6px; border-radius: 24px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.wheels > div { display: grid; gap: 2px; min-width: 0; color: var(--muted); font-size: var(--fs-sm); text-align: center; }
.act { position: relative; display: flex; gap: 10px; }
.act .button { min-height: 54px; border-radius: 27px; font-size: var(--fs-md); }
.act .primary { flex: 1; }
.act .secondary { flex: none; color: var(--danger); }
.sets { position: relative; display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.sets button { display: inline-flex; align-items: center; gap: 7px; min-height: 38px; padding: 0 14px; border: 0; border-radius: 19px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--ink);
  font: 700 var(--fs-sm) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: background var(--dur-base) ease; }
.sets svg { color: var(--accent); }
.sets button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.sets .on { background: color-mix(in srgb, var(--ink) 16%, transparent); }
.sets button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.set-enter-active { transition: opacity 240ms ease, transform 420ms var(--ease-out); }
.set-leave-active { position: absolute; transition: opacity 180ms ease; }
.set-move { transition: transform 320ms var(--ease-out); }
.set-enter-from { opacity: 0; transform: translateY(-26px) scale(.9); }
.set-leave-to { opacity: 0; }
.drop-enter-active { transition: opacity 220ms ease, transform 320ms var(--ease-out); }
.drop-leave-active { position: absolute; transition: opacity 120ms ease; }
.drop-enter-from { opacity: 0; transform: translateX(-14px); }
.drop-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .set-enter-active, .set-leave-active, .set-move, .drop-enter-active, .drop-leave-active { transition: none; } }
</style>
