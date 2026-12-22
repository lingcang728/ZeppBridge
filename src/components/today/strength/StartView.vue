<script setup lang="ts">
/* 还没开始记：当天已记录的（改、删）、模板、最近做过的动作。 */
import { computed, ref } from 'vue';
import Icon from '../../Icon.vue';
import { tauriApi, toUserMessage } from '../../../composables/useTauriApi';
import { formatTime } from '../../../lib/format';
import { exercisesFromRows, planFromRows, setCount } from '../../../lib/strength/logDraft';
import type { StrengthExercise, StrengthLog, StrengthTemplate } from '../../../types/strengthLog';
import ArmedDelete from './ArmedDelete.vue';
import ExerciseRow from './ExerciseRow.vue';
import { useExerciseText } from './useExerciseText';
import { useStrengthDraft } from './useStrengthDraft';

defineProps<{ savedId: number | null }>();
const emit = defineEmits<{ pick: [exercise: StrengthExercise]; add: []; changed: [] }>();
const { t, nameOf, setText } = useExerciseText();
const { today, templates, picker, loadDay, loadTemplates, useTemplate: applyTemplate, editLog } = useStrengthDraft();

const busy = ref(false);
const error = ref('');
const run = async (work: () => Promise<unknown>, after: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await work(); await after(); } catch (cause) { error.value = toUserMessage(cause, t.value.failed); } finally { busy.value = false; }
};
const removeLog = (log: StrengthLog) => run(() => tauriApi.strengthLogDelete(log.id), async () => { await loadDay(); emit('changed'); });
const removeTemplate = (template: StrengthTemplate) => run(() => tauriApi.strengthTemplateDelete(template.id), loadTemplates);

let throwaway = 0;
const logs = computed(() => today.value.logs.map((log) => {
  const exercises = exercisesFromRows(log.sets, picker.value?.exercises ?? [], () => throwaway++);
  const merged = log.merged ? today.value.workouts.find((one) => one.workout_id === log.workout_id) : undefined;
  return {
    log, time: `${formatTime(log.start_time)}–${formatTime(log.end_time)}`,
    detail: `${t.value.exercises(exercises.length)} · ${t.value.sets(setCount(exercises))}`,
    merged: log.merged ? (merged?.source ? t.value.onImport : t.value.onWatch) : '',
  };
}));
const templateDetail = (template: StrengthTemplate) => template.exercises.map((one) => {
  const first = one.sets[0]!;
  const known = picker.value?.exercises.find((exercise) => exercise.action_code === first.action_code && first.action_code >= 0);
  return known ? nameOf(known) : first.exercise_name ?? '';
}).filter(Boolean).join(' · ');
const recent = computed(() => (picker.value?.recent ?? []).slice(0, 6).map(({ exercise, sets }) => {
  const unit = sets[sets.length - 1]?.weight_unit === 'lb' ? 'lb' as const : 'kg' as const;
  const plan = planFromRows(sets, exercise, unit);
  return { exercise, name: nameOf(exercise), detail: plan.length ? setText(plan[plan.length - 1]!, unit, exercise) : '' };
}));
</script>

<template>
  <div class="start-view">
    <p v-if="error" class="trouble" role="alert">{{ error }}</p>
    <section v-if="logs.length">
      <h3>{{ t.logged }}</h3>
      <div v-for="{ log, time, detail, merged } in logs" :key="log.id" :class="['entry', { fresh: log.id === savedId }]">
        <button type="button" class="entry-main" :aria-label="`${t.edit} ${time}`" @click="editLog(log)">
          <b>{{ time }}</b><span>{{ detail }}</span><small v-if="merged">{{ merged }}</small>
        </button>
        <Icon class="hint" name="edit" :size="15" /><ArmedDelete :label="t.remove" :name="time" :disabled="busy" @confirm="removeLog(log)" />
      </div>
    </section>
    <section v-if="templates.length">
      <h3>{{ t.templates }}</h3>
      <div v-for="template in templates" :key="template.id" class="entry">
        <button type="button" class="entry-main" @click="applyTemplate(template)"><b>{{ template.name }}</b><span class="list">{{ templateDetail(template) }}</span></button>
        <ArmedDelete :label="t.remove" :name="template.name" :disabled="busy" @confirm="removeTemplate(template)" />
      </div>
    </section>
    <section v-if="recent.length">
      <h3>{{ t.recent }}</h3>
      <ExerciseRow v-for="{ exercise, name, detail } in recent" :key="`${exercise.action_code}:${name}`" :exercise="exercise" :name="name" @press="emit('pick', exercise)">
        <span>{{ detail }}</span><Icon class="add" name="plus" :size="18" />
      </ExerciseRow>
    </section>
    <button v-if="!recent.length && !templates.length" type="button" class="button button-primary first" @click="emit('add')"><Icon name="plus" :size="16" />{{ t.fromEmpty }}</button>
  </div>
</template>

<style scoped>
.start-view { display: grid; align-content: start; gap: 18px; min-width: 0; }
section { display: grid; gap: 6px; min-width: 0; }
h3 { margin: 0 0 2px; font-size: var(--fs-md); font-weight: 600; }
.entry { display: flex; align-items: center; gap: 4px; min-width: 0; padding-inline-end: 8px; border-radius: var(--radius-sm); background: var(--mat-raised); box-shadow: var(--mat-raised-rim); transition: background 160ms ease; }
.entry:hover { background: var(--mat-raised-hover); }
.entry-main { display: grid; grid-template-columns: minmax(0, 1fr) auto; flex: 1; align-items: center; gap: 2px 10px; min-width: 0; min-height: 56px; padding: 9px 6px 9px 14px; border: 0; border-radius: inherit; background: none; color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; }
.entry-main:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.entry-main b { font-weight: 600; font-variant-numeric: tabular-nums; }
.entry-main span { grid-column: 1; color: var(--muted); font-size: var(--fs-xs); }
.entry-main small { grid-row: 1 / span 2; grid-column: 2; max-width: 150px; padding: 3px 10px; border-radius: 12px; background: color-mix(in srgb, var(--accent) 16%, transparent); font-size: var(--fs-xs); }
.list { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hint { color: var(--subtle); }
.entry.fresh { animation: entry-flash 1.8s ease-out; }
@keyframes entry-flash { 0%, 30% { box-shadow: 0 0 0 2px var(--accent); } 100% { box-shadow: var(--mat-raised-rim); } }
.first { justify-self: center; gap: 8px; margin-top: 60px; border-radius: 999px; }
.trouble { margin: 0; color: var(--warning); font-size: var(--fs-sm); }
@media (prefers-reduced-motion: reduce) { .entry { transition: none; } .entry.fresh { animation: none; box-shadow: 0 0 0 2px var(--accent); } }
</style>
