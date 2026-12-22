<script setup lang="ts">
/* 一行动作：图、名字、右边一点说明，整行是一个按钮。 */
import { muscleColor } from '../../../lib/metricTone';
import type { StrengthExercise } from '../../../types/strengthLog';
import ExerciseGlyph from './ExerciseGlyph.vue';

defineProps<{ exercise: StrengthExercise; name: string; detail?: string; marked?: boolean }>();
defineEmits<{ press: [] }>();
</script>

<template>
  <button type="button" :class="['exercise-row', { marked }]" :style="{ '--tone': muscleColor(exercise.muscle_group ?? '') }" @click="$emit('press')">
    <ExerciseGlyph :exercise="exercise" :name="name" />
    <span class="words"><span class="name">{{ name }}</span><small v-if="detail">{{ detail }}</small></span>
    <span class="tail"><slot /></span>
  </button>
</template>

<style scoped>
.exercise-row { position: relative; display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; min-height: 58px; padding: 8px 14px; overflow: hidden; border: 0; border-radius: var(--radius-sm);
  background: var(--mat-raised); box-shadow: var(--mat-raised-rim); color: var(--ink); font: inherit; font-size: var(--fs-sm); text-align: start; cursor: pointer; transition: background 160ms ease; }
.exercise-row:hover { background: var(--mat-raised-hover); }
.exercise-row:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.exercise-row.marked { padding-inline-start: 18px; }
.exercise-row.marked::before { content: ''; position: absolute; inset-block: 0; inset-inline-start: 0; width: 4px; background: var(--tone); }
.words { display: grid; flex: 1 1 auto; gap: 2px; min-width: 0; }
.name { overflow-wrap: anywhere; }
.words small { color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.tail { display: inline-flex; flex: none; align-items: center; gap: 10px; max-width: 45%; color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; text-align: end; }
.tail :deep(.add) { color: var(--accent); }
@media (prefers-reduced-motion: reduce) { .exercise-row { transition: none; } }
</style>
