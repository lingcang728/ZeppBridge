<script setup lang="ts">
/* 人体图，两种用法：给了 `exercises` 是看这次练到哪（深色主要练、浅色顺带练）；没给就是拿来点，点一块按它找动作。 */
import { computed } from 'vue';
import AnatomyFigure from '../../anatomy/AnatomyFigure.vue';
import { useAnatomyText } from '../../anatomy/anatomy.i18n';
import { groupShapeKeys } from '../../../lib/anatomy/zeppMuscles';
import type { AnatomyRegion, AnatomyRegionState, AnatomySide, AnatomySlug, AnatomyView } from '../../../lib/anatomy/types';
import { MUSCLE_GROUPS, muscleRoles, type DraftExercise } from '../../../lib/strength/logDraft';
import { useExerciseText } from './useExerciseText';

const props = defineProps<{ exercises?: DraftExercise[] }>();
const picked = defineModel<string | null>({ default: null });
const { t, muscleOf } = useExerciseText();
const sides = useAnatomyText();
const views: AnatomyView[] = ['front', 'back'];

const shapesOf = (group: string): AnatomyRegion['shapes'] => [...new Set(groupShapeKeys(group).map((key) => key.split(':').slice(1).join(':')))]
  .map((key) => { const [slug, side] = key.split(':'); return { slug: slug as AnatomySlug, side: side as AnatomySide }; });
const regions = computed<AnatomyRegion[]>(() => MUSCLE_GROUPS.map((group) => ({ key: group, label: muscleOf(group), shapes: shapesOf(group) })));
const roles = computed(() => muscleRoles(props.exercises ?? []));
const states = computed(() => {
  const out: Record<string, AnatomyRegionState> = {};
  for (const [group, role] of roles.value) out[group] = { level: role === 'primary' ? 3 : 1 };
  if (picked.value) out[picked.value] = { level: 3 };
  return out;
});
const listed = (role: 'primary' | 'secondary') => MUSCLE_GROUPS.filter((group) => roles.value.get(group) === role).map(muscleOf).join(' · ');
</script>

<template>
  <section class="muscle-figure" :aria-label="t.area">
    <div class="figures">
      <AnatomyFigure v-for="view in views" :key="view" :view="view" :regions="regions" :states="states" :mode="exercises ? 'none' : 'toggle'" float-label
        :aria-label="`${t.area} · ${view === 'front' ? sides.front : sides.back}`" @activate="picked = picked === $event ? null : $event" />
    </div>
    <p v-if="!exercises" class="hint"><button v-if="picked" type="button" class="pill-button" :aria-label="`${t.clear} ${muscleOf(picked)}`" @click="picked = null">{{ muscleOf(picked) }} ×</button><template v-else>{{ t.pickMuscle }}</template></p>
    <ul v-else class="legend">
      <li v-if="listed('primary')"><i aria-hidden="true" /><b>{{ t.primary }}</b><span>{{ listed('primary') }}</span></li>
      <li v-if="listed('secondary')"><i class="light" aria-hidden="true" /><b>{{ t.secondary }}</b><span>{{ listed('secondary') }}</span></li>
    </ul>
  </section>
</template>

<style scoped>
.muscle-figure { --anatomy-load: var(--training); --anatomy-pick: var(--training); display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: 12px; min-width: 0; min-height: 0; padding: 20px 14px 14px; border-radius: 24px; background: color-mix(in srgb, var(--ink) 5%, transparent); }
.figures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: minmax(0, 1fr); gap: 12px; min-height: 0; }
.figures :deep(svg) { width: 100%; height: 100%; min-height: 0; }
.legend { display: grid; gap: 6px; justify-content: center; margin: 0; padding: 0; list-style: none; font-size: var(--fs-sm); }
.legend li { display: flex; align-items: baseline; gap: 8px; }
.legend b { flex: none; color: var(--muted); font-weight: 400; }
.legend i { flex: none; width: 12px; height: 12px; border-radius: 50%; align-self: center; background: var(--training); }
.legend .light { opacity: .4; }
.hint { display: grid; min-height: 34px; margin: 0; place-items: center; color: var(--muted); font-size: var(--fs-sm); }
@media (max-width: 760px) { .figures :deep(svg) { height: 240px; } }
</style>
