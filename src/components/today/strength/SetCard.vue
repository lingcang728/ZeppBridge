<script setup lang="ts">
/* 第二步，记这一组。杠铃动作往杠上挂片，别的动作拨重量、次数两列滚轮；一颗大按钮记下来。
 * 记过的组排在下面，点一枚就能改或删；还没做的留着空格。做满打算的组数，大按钮换成去下一个动作。 */
import { computed, nextTick, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import NumberDial from '../../NumberDial.vue';
import WheelColumn from '../../WheelColumn.vue';
import { formatNumber } from '../../../lib/format';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { paced } from '../../../lib/motion/timing';
import { isWeightless, nextSet, repSteps, secondSteps, targetSets, weightSteps, type DraftExercise, type DraftSet } from '../../../lib/strength/logDraft';
import ArmedDelete from './ArmedDelete.vue';
import BarStage from './BarStage.vue';
import ExerciseGlyph from './ExerciseGlyph.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

/** `onward`：这个动作做满以后大按钮写什么（下一个动作，或者结束）。 */
const props = defineProps<{ item: DraftExercise; onward: string }>();
const emit = defineEmits<{ onward: []; full: [value: boolean] }>();
const { t, nameOf, setText } = useExerciseText();
const { keep, removeExercise } = useStrengthDraft();

/** 滚轮上「不带重量」那一格。 */
const FREE = -1;
const wheel = ref<DraftSet>(nextSet(props.item));
/** 正在改第几组；null 是记新的一组。 */
const editing = ref<number | null>(null);
const stop = () => { editing.value = null; wheel.value = nextSet(props.item); };
/** 做满了还想再来一组。 */
const more = ref(false);
const target = computed(() => targetSets(props.item));
const full = computed(() => editing.value === null && !more.value && props.item.sets.length >= target.value);
watch(full, (now) => emit('full', now), { immediate: true });
const slots = computed(() => Math.max(0, target.value - props.item.sets.length));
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
/** 真的是往杠上挂片的动作。 */
const onBar = computed(() => !timed.value && (props.item.exercise.equipment === 'barbell' || props.item.exercise.equipment === 'smith'));
const amounts = computed(() => (timed.value ? secondSteps(wheel.value.seconds) : repSteps(wheel.value.reps)).map(label));
const setWeight = (value: number) => { wheel.value = { ...wheel.value, weight: value === FREE ? null : value }; };
const setAmount = (value: number) => { wheel.value = timed.value ? { ...wheel.value, seconds: value } : { ...wheel.value, reps: value }; };
const swapAmount = () => { wheel.value = timed.value ? { ...wheel.value, seconds: null, reps: 10 } : { ...wheel.value, seconds: 45, reps: 0 }; };

/** 上次做到这一组时是多少。 */
const last = computed(() => { const { plan, planned, sets } = props.item; const set = planned ? undefined : plan[Math.min(editing.value ?? sets.length, plan.length - 1)]; return set ? setText(set, props.item.unit, props.item.exercise) : ''; });

const pick = (index: number) => {
  if (editing.value === index) { stop(); return; }
  more.value = false;
  editing.value = index;
  wheel.value = { ...props.item.sets[index]! };
};
const root = ref<HTMLElement | null>(null);
const read = ref<HTMLElement | null>(null);
const stage = ref<InstanceType<typeof BarStage> | null>(null);
const done = async () => {
  if (full.value) { emit('onward'); return; }
  const fresh = editing.value === null;
  const from = read.value?.getBoundingClientRect();
  keep();
  props.item.sets.splice(editing.value ?? props.item.sets.length, 1, { ...wheel.value });
  more.value = false;
  stop();
  if (!fresh || !from || lessMotion()) return;
  stage.value?.press();
  // 刚做的这组从上面的读数落进它的格子。
  await nextTick();
  const chip = root.value?.querySelector<HTMLElement>(`[data-set="${props.item.sets.length - 1}"]`);
  if (!chip) return;
  const to = chip.getBoundingClientRect();
  const k = to.width / chip.offsetWidth || 1;
  const [dx, dy] = [(from.left + Math.min(from.width, 220) / 2 - to.left - to.width / 2) / k, (from.top + from.height / 2 - to.top - to.height / 2) / k];
  chip.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(1.7)`, opacity: 0 },
    { transform: `translate(${dx * 0.86}px, ${dy * 0.86}px) scale(1.6)`, opacity: 1, offset: 0.2, easing: 'cubic-bezier(.45, .05, .25, 1)' },
    { transform: 'none', opacity: 1 },
  ], { duration: paced(640) });
  chip.querySelector('svg')?.animate([{ scale: 0 }, { scale: 0, offset: 0.7 }, { scale: 1.35, offset: 0.88 }, { scale: 1 }], { duration: paced(820) });
};
const act = computed(() => (editing.value !== null ? t.value.saveSet : full.value ? props.onward : t.value.doneNo(props.item.sets.length + 1)));
const drop = () => { if (editing.value === null) return; keep(); props.item.sets.splice(editing.value, 1); stop(); };
</script>

<template>
  <section ref="root" class="set-card" :aria-label="name">
    <header>
      <ExerciseGlyph :exercise="item.exercise" :name="name" :size="56" />
      <div><h3>{{ name }}</h3><p v-if="last">{{ t.lastTime }} {{ last }}</p></div>
      <ArmedDelete :label="t.remove" :name="name" :title="t.removeExercise" @confirm="removeExercise(item)" />
    </header>
    <template v-if="onBar">
      <div ref="read" class="read">
        <p><NumberDial :model-value="wheel.weight ?? 0" :min="0.5" :max="600" :step="item.unit === 'lb' ? 5 : 2.5" :digits="2" :label="`${t.weight} ${item.unit}`" :text="wheel.weight === null ? '—' : formatNumber(wheel.weight, { maximumFractionDigits: 2 })" @update:model-value="setWeight" /><small>{{ item.unit }}</small></p>
        <p><small>×</small><NumberDial :model-value="wheel.reps" :min="1" :max="200" :step="1" :label="t.reps" :text="formatNumber(wheel.reps)" @update:model-value="setAmount" /></p>
        <button type="button" class="pill-button quiet" @click="swapAmount">{{ t.byTime }}</button>
      </div>
      <BarStage ref="stage" :weight="wheel.weight" :unit="item.unit" @update:weight="setWeight" />
    </template>
    <div v-if="!onBar" class="now">
      <strong aria-live="polite">{{ heading }}</strong>
      <button type="button" class="pill-button quiet" @click="swapAmount">{{ timed ? t.byReps : t.byTime }}</button>
    </div>
    <div v-if="!onBar" ref="read" class="wheels">
      <div><span>{{ t.weight }} {{ item.unit }}</span>
        <WheelColumn :items="weights" :model-value="wheel.weight ?? FREE" :label="`${t.weight} ${item.unit}`" @update:model-value="setWeight" /></div>
      <div><span>{{ timed ? t.seconds : t.reps }}</span>
        <WheelColumn :key="timed ? 'time' : 'reps'" :items="amounts" :model-value="wheel.seconds ?? wheel.reps" :label="timed ? t.seconds : t.reps" @update:model-value="setAmount" /></div>
    </div>
    <div class="act">
      <Transition name="drop"><button v-if="editing !== null" type="button" class="button secondary" @click="drop">{{ t.removeSet }}</button><button v-else-if="full" type="button" class="button secondary more" @click="more = true">{{ t.oneMore }}</button></Transition>
      <button type="button" class="button primary" @click="done"><Transition name="say" mode="out-in"><span :key="act">{{ act }}</span></Transition></button>
    </div>
    <TransitionGroup tag="ol" name="set" class="sets">
      <li v-for="(set, index) in item.sets" :key="index">
        <button type="button" :data-set="index" :class="{ on: editing === index }" :aria-pressed="editing === index" @click="pick(index)">
          <Icon name="check" :size="14" />{{ setText(set, item.unit, item.exercise) }}
        </button>
      </li>
      <li v-for="n in slots" :key="`slot-${item.sets.length + n}`" class="slot" aria-hidden="true"><span>{{ item.sets.length + n }}</span></li>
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
.act .more { color: var(--ink); }
.act .primary span { display: block; }
.read { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 26px; min-height: 52px; }
.read p { display: flex; align-items: baseline; gap: 10px; margin: 0; font-size: 42px; font-weight: 700; line-height: 1.2; }
.read small { color: var(--muted); font-size: 20px; font-weight: 600; }
.read .pill-button { align-self: center; margin-left: auto; }
.sets { position: relative; display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sets button { display: inline-flex; align-items: center; gap: 5px; min-height: 38px; padding: 0 11px 0 9px; border: 0; border-radius: 19px; background: color-mix(in srgb, var(--ink) 6%, var(--mat-card-solid)); color: var(--ink);
  font: 700 var(--fs-xs) var(--font-sans); font-variant-numeric: tabular-nums; cursor: pointer; transition: background var(--dur-base) ease; }
.sets svg { color: var(--accent); }
.sets button:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.sets .on { background: color-mix(in srgb, var(--ink) 16%, transparent); }
.sets button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.slot span { display: grid; min-width: 62px; height: 38px; place-items: center; border-radius: 19px; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 13%, transparent); color: var(--subtle); font: 600 var(--fs-xs) var(--font-sans); font-variant-numeric: tabular-nums; }
.set-enter-active { transition: opacity 240ms ease; }
.set-leave-active { position: absolute; transition: opacity 180ms ease; }
.set-move { transition: transform 320ms var(--ease-out); }
.set-enter-from { opacity: 0; }
.say-enter-active { transition: opacity 200ms ease, transform 320ms var(--ease-out); }
.say-leave-active { transition: opacity 110ms ease, transform 110ms ease-in; }
.say-enter-from { opacity: 0; transform: translateY(10px); }
.say-leave-to { opacity: 0; transform: translateY(-8px); }
.set-leave-to { opacity: 0; }
.drop-enter-active { transition: opacity 220ms ease, transform 320ms var(--ease-out); }
.drop-leave-active { position: absolute; transition: opacity 120ms ease; }
.drop-enter-from { opacity: 0; transform: translateX(-14px); }
.drop-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) { .set-enter-active, .set-leave-active, .set-move, .drop-enter-active, .drop-leave-active, .say-enter-active, .say-leave-active { transition: none; } }
</style>
