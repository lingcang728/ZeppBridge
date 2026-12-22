<script setup lang="ts">
/* 点了左边一块肌肉：这次哪些动作练到它，再给两个没做过的。 */
import { computed } from 'vue';
import Icon from '../../Icon.vue';
import { trains, type DraftExercise } from '../../../lib/strength/logDraft';
import type { StrengthExercise } from '../../../types/strengthLog';
import ExerciseRow from './ExerciseRow.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ muscle: string }>();
const emit = defineEmits<{ pick: [exercise: StrengthExercise]; open: [item: DraftExercise]; all: []; clear: [] }>();
const { t, nameOf, muscleOf, setText } = useExerciseText();
const { draft, picker } = useStrengthDraft();

const doing = computed(() => draft.value.exercises.filter((item) => trains(item.exercise, props.muscle)));
/** 先给最近做过的，再给有剪影的常见动作；一样的姿势只给一个。 */
const ideas = computed(() => {
  const limit = doing.value.length ? 2 : 5;
  const used = new Set(draft.value.exercises.map((item) => nameOf(item.exercise)));
  const poses = new Set<string | null>(draft.value.exercises.map((item) => item.exercise.pose));
  const out: Array<{ exercise: StrengthExercise; name: string }> = [];
  for (const exercise of [...(picker.value?.recent ?? []).map((one) => one.exercise), ...(picker.value?.exercises ?? [])]) {
    const name = nameOf(exercise);
    if (trains(exercise, props.muscle) !== 'primary' || !exercise.pose || !exercise.exercise_key || used.has(name) || poses.has(exercise.pose)) continue;
    used.add(name); poses.add(exercise.pose);
    out.push({ exercise, name });
    if (out.length >= limit) break;
  }
  return out;
});
const sets = (item: DraftExercise) => item.sets.map((set) => setText(set, item.unit, item.exercise)).join(' · ');
</script>

<template>
  <div class="muscle-view">
    <section v-if="doing.length">
      <header><h3>{{ t.trained(muscleOf(muscle)) }}</h3><button type="button" class="pill-button quiet" @click="emit('clear')">{{ t.clear }}</button></header>
      <ExerciseRow v-for="item in doing" :key="item.uid" :exercise="item.exercise" :name="nameOf(item.exercise)" :detail="sets(item)" marked @press="emit('open', item)">
        <span>{{ t.sets(item.sets.length) }}</span><Icon name="chevron-right" :size="16" />
      </ExerciseRow>
    </section>
    <section>
      <header><h3>{{ (doing.length ? t.more : t.choose)(muscleOf(muscle)) }}</h3><button v-if="!doing.length" type="button" class="pill-button quiet" @click="emit('clear')">{{ t.clear }}</button></header>
      <ExerciseRow v-for="{ exercise, name } in ideas" :key="exercise.action_code" :exercise="exercise" :name="name" @press="emit('pick', exercise)">
        <span v-if="exercise.equipment">{{ t.equipment[exercise.equipment] }}</span><Icon class="add" name="plus" :size="18" />
      </ExerciseRow>
    </section>
    <button type="button" class="pill-button all" @click="emit('all')">{{ t.all(muscleOf(muscle)) }}<Icon name="chevron-right" :size="15" /></button>
  </div>
</template>

<style scoped>
.muscle-view { display: grid; align-content: start; gap: 18px; min-width: 0; }
section { display: grid; gap: 6px; min-width: 0; }
header { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 34px; }
h3 { min-width: 0; margin: 0; font-size: var(--fs-md); font-weight: 600; overflow-wrap: anywhere; }
.all { justify-self: start; max-width: 100%; white-space: normal; }
</style>
