<script setup lang="ts">
/* 添加动作：和运动页改类型同一个查找窗——搜索、最近做过、全部，再加一排部位筛选；没有的自己起名新建。 */
import { computed, ref } from 'vue';
import FinderList, { type FinderSection } from '../../FinderList.vue';
import FoldTransition from '../../FoldTransition.vue';
import Icon from '../../Icon.vue';
import ModalDialog from '../../ModalDialog.vue';
import { muscleColor } from '../../../lib/metricTone';
import { customExercise, MUSCLE_GROUPS, trains } from '../../../lib/strength/logDraft';
import type { StrengthExercise } from '../../../types/strengthLog';
import ExerciseGlyph from './ExerciseGlyph.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

const props = defineProps<{ muscle: string | null }>();
const emit = defineEmits<{ pick: [exercise: StrengthExercise]; close: [] }>();
const { t, nameOf, muscleOf, chinese } = useExerciseText();
const { picker, pickerError, loadPicker } = useStrengthDraft();

const query = ref('');
const muscle = ref(props.muscle);
const asking = ref(false);
const squash = (text: string) => text.toLocaleLowerCase().replace(/[\s\-–—_()（）]/g, '');

interface Option { value: string; exercise: StrengthExercise; name: string; key: string }
const optionsOf = (list: readonly StrengthExercise[]): Option[] => {
  const seen = new Set<string>();
  return list.flatMap((exercise) => {
    if (exercise.chinese_only && !chinese.value) return [];
    const name = nameOf(exercise);
    const key = squash(name);
    // 同名的只留排在前面的那个。
    if (!key || name.startsWith('#') || seen.has(key)) return [];
    seen.add(key);
    return [{ value: `${exercise.action_code}:${key}`, exercise, name, key }];
  });
};
const recent = computed(() => optionsOf((picker.value?.recent ?? []).map((one) => one.exercise)));
const all = computed(() => optionsOf([...(picker.value?.recent ?? []).map((one) => one.exercise), ...(picker.value?.exercises ?? [])]));
const fits = (option: Option) => !muscle.value || trains(option.exercise, muscle.value);
const sections = computed<FinderSection<Option>[]>(() => {
  const wanted = squash(query.value);
  const rank = (option: Option) => (muscle.value && trains(option.exercise, muscle.value) === 'secondary' ? 2 : 0) + (wanted && !option.key.startsWith(wanted) ? 1 : 0);
  const sort = (list: Option[]) => list.map((option, at) => ({ option, at, rank: rank(option) })).sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ option }) => option);
  if (wanted) return [{ key: 'all', title: '', options: sort(all.value.filter((option) => fits(option) && option.key.includes(wanted))) }];
  const latest = recent.value.filter(fits).slice(0, 5);
  return [
    ...(latest.length ? [{ key: 'recent', title: t.value.recent, options: latest }] : []),
    { key: 'all', title: latest.length ? t.value.everything : '', options: sort(all.value.filter(fits)) },
  ];
});

const fresh = computed(() => {
  const name = query.value.trim();
  return name && !all.value.some((one) => one.key === squash(name)) ? name.slice(0, 60) : '';
});
const choose = (exercise: StrengthExercise) => { emit('pick', exercise); };
const create = (group: string | null) => { if (group) choose(customExercise(fresh.value, group)); else asking.value = !asking.value; };
</script>

<template>
  <ModalDialog labelledby="exercise-finder-title" :max-width="680" @close="emit('close')">
    <div class="ef-head">
      <h2 id="exercise-finder-title">{{ t.add }}</h2>
      <button type="button" class="ef-close" :aria-label="t.cancel" @click="emit('close')"><Icon name="x" :size="16" /></button>
    </div>
    <p v-if="pickerError" class="trouble" role="alert">{{ t.loadFailed }}<button type="button" class="pill-button quiet" @click="loadPicker">{{ t.retry }}</button></p>
    <FinderList v-model:query="query" :sections="sections" :placeholder="t.search" :label="t.add" :empty="picker ? t.noMatch : ''" @choose="choose($event.exercise)">
      <template #filter>
        <div class="groups" role="group" :aria-label="t.area">
          <button v-for="group in MUSCLE_GROUPS" :key="group" type="button" :class="{ on: muscle === group }" :aria-pressed="muscle === group" :style="{ '--tone': muscleColor(group) }"
            @click="muscle = muscle === group ? null : group">{{ muscleOf(group) }}</button>
        </div>
      </template>
      <template #option="{ option }">
        <span class="pose" :style="{ '--tone': muscleColor(option.exercise.muscle_group ?? '') }"><ExerciseGlyph :exercise="option.exercise" :name="option.name" /></span>
        <span class="name">{{ option.name }}</span>
        <small>{{ muscle && option.exercise.equipment ? t.equipment[option.exercise.equipment] : muscleOf(option.exercise.muscle_group) }}</small>
      </template>
      <template #foot>
        <div v-if="fresh" class="fresh">
          <button type="button" class="pill-button" :aria-expanded="muscle ? undefined : asking" @click="create(muscle)"><Icon name="plus" :size="14" /><span>{{ t.create(fresh) }}</span></button>
          <FoldTransition>
            <div v-if="asking && !muscle" class="ask" role="group" :aria-label="t.whichMuscle">
              <span>{{ t.whichMuscle }}</span>
              <button v-for="group in MUSCLE_GROUPS" :key="group" type="button" class="pill-button" @click="create(group)">{{ muscleOf(group) }}</button>
            </div>
          </FoldTransition>
        </div>
      </template>
    </FinderList>
  </ModalDialog>
</template>

<style scoped>
.ef-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.ef-head h2 { margin: 0; font-size: var(--fs-lg); }
.ef-close { display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; }
.ef-close:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); }
.groups { display: flex; flex-wrap: wrap; gap: 6px; }
.groups button { min-height: 30px; padding: 0 12px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); font: 600 var(--fs-xs) var(--font-sans); cursor: pointer; transition: background var(--dur-fast) ease; }
.groups button:hover { background: color-mix(in srgb, var(--ink) 11%, transparent); }
.groups button.on { background: color-mix(in srgb, var(--tone) 46%, var(--mat-card-solid)); }
.groups button:focus-visible, .ef-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.pose { display: grid; flex: none; }
.name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
small { flex: none; color: var(--muted); font-size: var(--fs-xs); }
.fresh { display: grid; justify-items: center; gap: 6px; padding: 8px 0; }
.fresh .pill-button { max-width: 100%; min-height: 36px; white-space: normal; }
.ask { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.ask > span { flex: 1 0 100%; color: var(--muted); font-size: var(--fs-xs); text-align: center; }
.trouble { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; color: var(--warning); font-size: var(--fs-sm); }
</style>
