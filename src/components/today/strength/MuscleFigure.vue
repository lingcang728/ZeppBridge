<script setup lang="ts">
/* 左边的人体图：这次练到的肌群（主练实心、辅助斜线），点一块就按它找动作，再点一下取消。 */
import { computed } from 'vue';
import AnatomyFigure from '../../anatomy/AnatomyFigure.vue';
import { useAnatomyText } from '../../anatomy/anatomy.i18n';
import { groupShapeKeys } from '../../../lib/anatomy/zeppMuscles';
import type { AnatomyRegion, AnatomyRegionState, AnatomySide, AnatomySlug, AnatomyView } from '../../../lib/anatomy/types';
import { MUSCLE_GROUPS, muscleRoles, type DraftExercise } from '../../../lib/strength/logDraft';
import { useExerciseText } from './useExerciseText';

const props = defineProps<{ exercises: DraftExercise[]; modelValue: string | null }>();
const emit = defineEmits<{ 'update:modelValue': [muscle: string | null] }>();
const { t, muscleOf } = useExerciseText();
const sides = useAnatomyText();
const views: AnatomyView[] = ['front', 'back'];

const shapesOf = (group: string): AnatomyRegion['shapes'] => [...new Set(groupShapeKeys(group).map((key) => key.split(':').slice(1).join(':')))]
  .map((key) => { const [slug, side] = key.split(':'); return { slug: slug as AnatomySlug, side: side as AnatomySide }; });
const regions = computed<AnatomyRegion[]>(() => MUSCLE_GROUPS.map((group) => ({ key: group, label: muscleOf(group), shapes: shapesOf(group) })));
const roles = computed(() => muscleRoles(props.exercises));
const states = computed(() => {
  const out: Record<string, AnatomyRegionState> = {};
  for (const [group, role] of roles.value) out[group] = { level: 3, hatched: role === 'secondary' };
  if (props.modelValue) out[props.modelValue] = { ...out[props.modelValue], selected: true, hot: true };
  return out;
});
const listed = (role: 'primary' | 'secondary') => MUSCLE_GROUPS.filter((group) => roles.value.get(group) === role).map(muscleOf).join(' · ');
const pick = (group: string) => emit('update:modelValue', props.modelValue === group ? null : group);
</script>

<template>
  <section class="muscle-figure" :aria-label="t.area">
    <h3>{{ t.area }}<template v-if="modelValue"><span class="slash" aria-hidden="true">/</span>{{ muscleOf(modelValue) }}</template></h3>
    <div class="figures">
      <AnatomyFigure v-for="view in views" :key="view" :view="view" :regions="regions" :states="states" mode="toggle" float-label
        :aria-label="`${t.area} · ${view === 'front' ? sides.front : sides.back}`" @activate="pick" />
    </div>
    <ul v-if="roles.size" class="legend">
      <li v-if="listed('primary')"><i class="solid" aria-hidden="true" /><b>{{ t.primary }}</b><span>{{ listed('primary') }}</span></li>
      <li v-if="listed('secondary')"><i class="hatched" aria-hidden="true" /><b>{{ t.secondary }}</b><span>{{ listed('secondary') }}</span></li>
    </ul>
    <p v-else class="hint">{{ t.pickMuscle }}</p>
  </section>
</template>

<style scoped>
.muscle-figure { --anatomy-load: var(--training); --anatomy-pick: var(--training); display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; }
h3 { margin: 0; font-size: var(--fs-md); font-weight: 600; }
.slash { margin-inline: 8px; color: var(--subtle); font-weight: 400; }
/* 人形占满标题和图例之间的高度，矮窗口里跟着变小。 */
.figures { display: grid; flex: 0 1 430px; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 12px; min-height: 0; }
.figures :deep(svg) { width: 100%; height: 100%; min-height: 0; }
.legend { display: grid; gap: 6px; justify-content: center; margin: 0; padding: 0; list-style: none; font-size: var(--fs-xs); }
.legend li { display: flex; align-items: baseline; gap: 8px; }
.legend b { flex: none; color: var(--muted); font-weight: 400; }
.legend i { flex: none; width: 12px; height: 12px; border-radius: 50%; align-self: center; }
.solid { background: var(--training); }
.hatched { background: repeating-linear-gradient(-45deg, var(--training) 0 2px, transparent 2px 4.5px); }
.hint { margin: 0; color: var(--subtle); font-size: var(--fs-xs); text-align: center; }
@media (max-width: 760px) { .figures { flex-basis: auto; } .figures :deep(svg) { height: 300px; } }
</style>
