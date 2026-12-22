<script setup lang="ts">
/* 选动作：搜名字、按左边点的部位筛；没有的自己起名新建。 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import FoldTransition from '../../FoldTransition.vue';
import { customExercise, MUSCLE_GROUPS, trains } from '../../../lib/strength/logDraft';
import type { StrengthExercise } from '../../../types/strengthLog';
import ExerciseRow from './ExerciseRow.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ muscle: string | null }>();
const emit = defineEmits<{ pick: [exercise: StrengthExercise] }>();
const { t, nameOf, muscleOf, chinese } = useExerciseText();
const { picker, pickerError, loadPicker } = useStrengthDraft();

const PAGE = 40;
const query = ref('');
const shown = ref(PAGE);
const asking = ref(false);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
watch([query, () => props.muscle], () => { shown.value = PAGE; asking.value = false; if (list.value) list.value.scrollTop = 0; });
onMounted(() => { void nextTick(() => input.value?.focus({ preventScroll: true })); });

const squash = (text: string) => text.toLocaleLowerCase().replace(/[\s\-–—_()（）]/g, '');
/** 能选的动作和它在界面上的名字；同名的只留排在前面的那个。最近做过的排最前。 */
const named = computed(() => {
  const seen = new Set<string>();
  const recent = (picker.value?.recent ?? []).map((one) => one.exercise);
  return [...recent, ...(picker.value?.exercises ?? [])].flatMap((exercise) => {
    if (exercise.chinese_only && !chinese.value) return [];
    const name = nameOf(exercise);
    const key = squash(name);
    if (!key || name.startsWith('#') || seen.has(key)) return [];
    seen.add(key);
    return [{ exercise, name, key }];
  });
});
const found = computed(() => {
  const wanted = squash(query.value);
  const hits = named.value.filter(({ exercise, key }) => (!props.muscle || trains(exercise, props.muscle)) && (!wanted || key.includes(wanted)));
  const rank = (one: (typeof hits)[number]) => (props.muscle && trains(one.exercise, props.muscle) === 'secondary' ? 2 : 0) + (wanted && !one.key.startsWith(wanted) ? 1 : 0);
  return hits.map((one, at) => ({ one, at, rank: rank(one) })).sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ one }) => one);
});
const fresh = computed(() => {
  const name = query.value.trim();
  return name && !named.value.some((one) => one.key === squash(name)) ? name.slice(0, 60) : '';
});
const create = (muscle: string | null) => { if (muscle) emit('pick', customExercise(fresh.value, muscle)); else asking.value = !asking.value; };
const tagOf = (exercise: StrengthExercise) => (exercise.equipment ? t.value.equipment[exercise.equipment] : '');
</script>

<template>
  <section class="exercise-picker" :aria-label="t.add">
    <label class="find"><Icon name="search" :size="16" />
      <input ref="input" v-model="query" type="search" autocomplete="off" :placeholder="t.search" :aria-label="t.search" /></label>
    <p v-if="pickerError" class="trouble" role="alert">{{ t.loadFailed }}<button type="button" class="pill-button quiet" @click="loadPicker">{{ t.retry }}</button></p>
    <div ref="list" class="found">
      <ExerciseRow v-for="{ exercise, name } in found.slice(0, shown)" :key="`${exercise.action_code}:${name}`" :exercise="exercise" :name="name" :detail="muscle ? undefined : muscleOf(exercise.muscle_group)" @press="emit('pick', exercise)">
        <span v-if="tagOf(exercise)">{{ tagOf(exercise) }}</span><Icon class="add" name="plus" :size="18" />
      </ExerciseRow>
      <button v-if="found.length > shown" type="button" class="pill-button quiet more" @click="shown += PAGE">{{ t.showMore }}</button>
      <p v-if="picker && !found.length" class="none">{{ t.noMatch }}</p>
      <template v-if="fresh">
        <button type="button" class="pill-button create" :aria-expanded="muscle ? undefined : asking" @click="create(muscle)"><Icon name="plus" :size="14" /><span>{{ t.create(fresh) }}</span></button>
        <FoldTransition>
          <div v-if="asking && !muscle" class="ask" role="group" :aria-label="t.whichMuscle">
            <span>{{ t.whichMuscle }}</span>
            <button v-for="group in MUSCLE_GROUPS" :key="group" type="button" class="pill-button" @click="create(group)">{{ muscleOf(group) }}</button>
          </div>
        </FoldTransition>
      </template>
    </div>
  </section>
</template>

<style scoped>
.exercise-picker { display: grid; grid-template-rows: auto auto minmax(0, 1fr); gap: 10px; min-width: 0; min-height: 0; }
.find { display: flex; align-items: center; gap: 10px; padding: 0 14px; border-radius: 14px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); color: var(--subtle); }
.find:focus-within { box-shadow: var(--cap-track-shadow), 0 0 0 2px var(--focus); }
.find input { flex: 1; min-width: 0; min-height: 42px; border: 0; background: none; color: var(--ink); font: inherit; font-size: var(--fs-sm); outline: none; }
.found { display: grid; align-content: start; gap: 6px; min-height: 0; margin: -3px; padding: 3px; overflow-y: auto; overscroll-behavior: contain; }
.more, .create { justify-self: center; }
.create { max-width: 100%; min-height: 38px; white-space: normal; }
.create span { min-width: 0; overflow-wrap: anywhere; }
.none { margin: 12px 0; color: var(--subtle); font-size: var(--fs-sm); text-align: center; }
.trouble { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--warning); font-size: var(--fs-sm); }
.ask { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; padding: 4px 0 8px; }
.ask > span { flex: 1 0 100%; color: var(--muted); font-size: var(--fs-xs); text-align: center; }
</style>
