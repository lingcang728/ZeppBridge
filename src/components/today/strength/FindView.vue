<script setup lang="ts">
/* 第一步，找动作：左边点身体、右边搜或挑。没在找的时候，当天已记录的和模板排在最上面；没有的动作自己起名新建。 */
import { computed, ref, watch } from 'vue';
import FinderList, { type FinderSection } from '../../FinderList.vue';
import FoldTransition from '../../FoldTransition.vue';
import Icon from '../../Icon.vue';
import { tauriApi, toUserMessage } from '../../../composables/useTauriApi';
import { formatTime } from '../../../lib/format';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { customExercise, exerciseFromSet, exercisesFromRows, MUSCLE_GROUPS, planFromRows, sameExercise, setCount, targetSets, trains, type DraftExercise } from '../../../lib/strength/logDraft';
import type { StrengthExercise, StrengthLog, StrengthTemplate } from '../../../types/strengthLog';
import ArmedDelete from './ArmedDelete.vue';
import ExerciseGlyph from './ExerciseGlyph.vue';
import MuscleFigure from './MuscleFigure.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

/** `adding`：已经在练了，只是再加一个动作，不必再看记录和模板。 */
const props = defineProps<{ adding: boolean; savedId: number | null; resume: DraftExercise | null }>();
const emit = defineEmits<{ pick: [exercise: StrengthExercise]; changed: []; resume: [] }>();
const { t, nameOf, muscleOf, setText, chinese } = useExerciseText();
const { picker, pickerError, loadPicker, today, templates, loadDay, loadTemplates, useTemplate: applyTemplate, editLog } = useStrengthDraft();

const query = ref('');
const muscle = ref<string | null>(null);
const asking = ref(false);
const squash = (text: string) => text.toLocaleLowerCase().replace(/[\s\-–—_()（）]/g, '');

interface Option { value: string; exercise: StrengthExercise; name: string; key: string; tail: string }
const optionsOf = (list: ReadonlyArray<{ exercise: StrengthExercise; tail?: string }>): Option[] => {
  const seen = new Set<string>();
  return list.flatMap(({ exercise, tail }) => {
    if (exercise.chinese_only && !chinese.value) return [];
    const name = nameOf(exercise);
    const key = squash(name);
    // 同名的只留排在前面的那个。
    if (!key || name.startsWith('#') || seen.has(key)) return [];
    seen.add(key);
    return [{ value: `${exercise.action_code}:${key}`, exercise, name, key, tail: tail ?? (exercise.equipment ? t.value.equipment[exercise.equipment] : muscleOf(exercise.muscle_group)) }];
  });
};
const recent = computed(() => optionsOf((picker.value?.recent ?? []).map(({ exercise, sets }) => {
  const unit = sets[sets.length - 1]?.weight_unit === 'lb' ? 'lb' as const : 'kg' as const;
  const last = planFromRows(sets, exercise, unit).pop();
  return { exercise, tail: last && setText(last, unit, exercise) };
})));
const all = computed(() => optionsOf([...(picker.value?.recent ?? []), ...(picker.value?.exercises ?? []).map((exercise) => ({ exercise }))].map(({ exercise }) => ({ exercise }))));
const fits = (option: Option) => !muscle.value || trains(option.exercise, muscle.value);
const sections = computed<FinderSection<Option>[]>(() => {
  const wanted = squash(query.value);
  const rank = (option: Option) => (muscle.value && trains(option.exercise, muscle.value) === 'secondary' ? 2 : 0) + (wanted && !option.key.startsWith(wanted) ? 1 : 0);
  const sort = (list: Option[]) => list.map((option, at) => ({ option, at, rank: rank(option) })).sort((a, b) => a.rank - b.rank || a.at - b.at).map(({ option }) => option);
  if (wanted) return [{ key: 'all', title: '', options: sort(all.value.filter((option) => fits(option) && option.key.includes(wanted))) }];
  const latest = recent.value.filter(fits).slice(0, 5);
  const shown = new Set(latest.map((option) => option.key));
  return [
    ...(latest.length ? [{ key: 'recent', title: t.value.recent, options: latest }] : []),
    { key: 'all', title: muscle.value ? muscleOf(muscle.value) : t.value.everything, options: sort(all.value.filter((option) => fits(option) && !shown.has(option.key))) },
  ];
});
/* 换部位时列表淡一下再落定；打字搜的时候不动，免得一个字闪一次。 */
const root = ref<HTMLElement | null>(null);
watch(muscle, () => {
  asking.value = false;
  if (!lessMotion()) root.value?.querySelector('.finder-list')?.animate([{ opacity: 0.2, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
});

const fresh = computed(() => {
  const name = query.value.trim();
  return name && !all.value.some((one) => one.key === squash(name)) ? name.slice(0, 60) : '';
});
const create = (group: string | null) => { if (group) emit('pick', customExercise(fresh.value, group)); else asking.value = !asking.value; };

const busy = ref(false);
const error = ref('');
const run = async (work: () => Promise<unknown>, after: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await work(); await after(); } catch (cause) { error.value = toUserMessage(cause, t.value.failed); } finally { busy.value = false; }
};
const removeLog = (log: StrengthLog) => run(() => tauriApi.strengthLogDelete(log.id), async () => { await loadDay(); emit('changed'); });
const removeTemplate = (template: StrengthTemplate) => run(() => tauriApi.strengthTemplateDelete(template.id), loadTemplates);

const home = computed(() => !props.adding && !query.value.trim() && !muscle.value);
let throwaway = 0;
const logs = computed(() => today.value.logs.map((log) => {
  const exercises = exercisesFromRows(log.sets, picker.value?.exercises ?? [], () => throwaway++);
  const merged = log.merged ? today.value.workouts.find((one) => one.workout_id === log.workout_id) : undefined;
  return {
    log, time: `${formatTime(log.start_time)}–${formatTime(log.end_time)}`, exercises: exercises.map((one) => one.exercise),
    detail: [t.value.sets(setCount(exercises)), log.merged ? (merged?.source ? t.value.onImport : t.value.onWatch) : ''].filter(Boolean).join(' · '),
  };
}));
const plans = computed(() => templates.value.map((template) => ({
  template,
  exercises: template.exercises.flatMap(({ sets }) => (sets[0] ? [picker.value?.exercises.find((one) => sameExercise(one, sets[0]!)) ?? exerciseFromSet(sets[0])] : [])),
})));
</script>

<template>
  <div ref="root" class="find-view">
    <MuscleFigure v-model="muscle" class="body" />
    <FinderList v-model:query="query" class="list" :sections="sections" :placeholder="t.search" :label="t.add" :empty="picker ? t.noMatch : ''" @choose="emit('pick', $event.exercise)">
      <template #filter>
        <div class="groups" role="group" :aria-label="t.area">
          <button v-for="group in MUSCLE_GROUPS" :key="group" type="button" :class="{ on: muscle === group }" :aria-pressed="muscle === group"
            @click="muscle = muscle === group ? null : group">{{ muscleOf(group) }}</button>
        </div>
        <p v-if="pickerError || error" class="trouble" role="alert">{{ error || t.loadFailed }}<button v-if="pickerError" type="button" class="pill-button quiet" @click="loadPicker">{{ t.retry }}</button></p>
      </template>
      <template v-if="resume && !query.trim() && !muscle" #head>
        <div class="entry" data-door="resume"><button type="button" @click="emit('resume')">
          <b>{{ t.resume }} {{ nameOf(resume.exercise) }}</b><small>{{ t.setsOf(resume.sets.length, Math.max(resume.sets.length, targetSets(resume))) }}</small>
          <span class="strip"><ExerciseGlyph :exercise="resume.exercise" :name="nameOf(resume.exercise)" :size="30" /></span>
        </button></div>
      </template>
      <template v-else-if="home" #head>
        <template v-if="logs.length">
          <p class="title">{{ t.logged }}</p>
          <div v-for="{ log, time, detail, exercises } in logs" :key="log.id" :class="['entry', { fresh: log.id === savedId }]">
            <button type="button" :aria-label="`${t.edit} ${time}`" @click="editLog(log)">
              <b>{{ time }}</b><small>{{ detail }}</small>
              <span class="strip"><ExerciseGlyph v-for="(exercise, i) in exercises.slice(0, 5)" :key="i" :exercise="exercise" :name="nameOf(exercise)" :size="30" /></span>
            </button>
            <ArmedDelete :label="t.remove" :name="time" :disabled="busy" @confirm="removeLog(log)" />
          </div>
        </template>
        <template v-if="plans.length">
          <p class="title">{{ t.templates }}</p>
          <div v-for="{ template, exercises } in plans" :key="template.id" class="entry">
            <button type="button" @click="applyTemplate(template)">
              <b>{{ template.name }}</b><small>{{ t.exercises(exercises.length) }}</small>
              <span class="strip"><ExerciseGlyph v-for="(exercise, i) in exercises.slice(0, 5)" :key="i" :exercise="exercise" :name="nameOf(exercise)" :size="30" /></span>
            </button>
            <ArmedDelete :label="t.remove" :name="template.name" :disabled="busy" @confirm="removeTemplate(template)" />
          </div>
        </template>
      </template>
      <template #option="{ option }">
        <ExerciseGlyph :exercise="option.exercise" :name="option.name" />
        <span class="name">{{ option.name }}</span>
        <small>{{ option.tail }}</small>
      </template>
      <template #foot>
        <div v-if="fresh" class="new">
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
  </div>
</template>

<style scoped>
.find-view { display: grid; grid-template-columns: minmax(0, 10fr) minmax(0, 13fr); grid-template-rows: minmax(0, 1fr); gap: 26px; height: 100%; min-height: 0; }
/* 列表一直铺到弹窗的下沿（弹窗四周有 20px 的边），最底下一截淡掉：看得出下面还有，不会像被切了一刀。 */
.list { grid-template-rows: auto auto minmax(0, 1fr); min-height: 0; margin-bottom: -20px; }
.list :deep(.finder-list) { height: auto; min-height: 0; padding-bottom: 34px; mask-image: linear-gradient(#000 calc(100% - 30px), transparent calc(100% - 4px)); }
.list :deep(.finder-option) { min-height: 52px; border-radius: 16px; }
.groups { display: none; flex-wrap: wrap; gap: 6px; }
.groups button { min-height: 34px; padding: 0 14px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 5%, transparent); color: var(--muted); font: 700 var(--fs-xs) var(--font-sans); cursor: pointer; transition: background var(--dur-fast) ease, color var(--dur-fast) ease; }
.groups .on { background: color-mix(in srgb, var(--ink) 15%, transparent); color: var(--ink); }
.groups button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.title { margin: 8px 0 2px; padding: 0 10px; color: var(--subtle); font-size: var(--fs-xs); font-weight: 700; }
.entry { display: flex; align-items: center; gap: 4px; min-width: 0; margin-bottom: 4px; padding-inline-end: 8px; border-radius: 18px; background: color-mix(in srgb, var(--ink) 5%, transparent); transition: background var(--dur-fast) ease; }
.entry:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); }
.entry > button:first-child { display: grid; grid-template-columns: minmax(0, 1fr) auto; flex: 1; align-items: center; gap: 1px 10px; min-width: 0; min-height: 60px; padding: 9px 4px 9px 14px; border: 0; border-radius: inherit; background: none; color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; }
.entry > button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.entry b { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.entry small { grid-column: 1; }
.strip { display: flex; grid-row: 1 / span 2; grid-column: 2; gap: 4px; }
.entry.fresh { animation: entry-land 1.8s ease-out; }
@keyframes entry-land { 0%, 40% { background: color-mix(in srgb, var(--accent) 30%, transparent); } }
.name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
small { flex: none; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.new { display: grid; justify-items: center; gap: 6px; padding: 8px 0; }
.new .pill-button { max-width: 100%; min-height: 36px; white-space: normal; }
.ask { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.ask > span { flex: 1 0 100%; color: var(--muted); font-size: var(--fs-xs); text-align: center; }
.trouble { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--warning); font-size: var(--fs-sm); }
@media (max-width: 760px) {
  .find-view { grid-template-columns: minmax(0, 1fr); }
  .body { display: none; }
  .groups { display: flex; }
  .strip :deep(.glyph:nth-child(n + 4)) { display: none; }
}
@media (prefers-reduced-motion: reduce) { .entry.fresh { animation: none; } }
</style>
