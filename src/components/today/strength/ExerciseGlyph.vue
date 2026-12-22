<script setup lang="ts">
/* 动作前面那枚图：有合适剪影就画剪影；没有的（自己起名的）写名字头一个字、底色是它练的肌群，不拿别的动作顶替。 */
import { computed } from 'vue';
import PoseIcon from '../../art/PoseIcon.vue';
import { POSE_PATHS, type PoseId } from '../../../lib/strength/poses';
import { muscleColor } from '../../../lib/metricTone';
import type { StrengthExercise } from '../../../types/strengthLog';

const props = withDefaults(defineProps<{ exercise: StrengthExercise; name: string; size?: number }>(), { size: 38 });
const pose = computed(() => (props.exercise.pose && props.exercise.pose in POSE_PATHS ? props.exercise.pose as PoseId : null));
/* 剪影都站在画布底线上；趴着、躺着的动作只占下半截，放进一行里会沉下去，抬到正中（占画布高的比例）。 */
const LIFT: Partial<Record<PoseId, number>> = {
  'push-up': 0.36, plank: 0.33, crunch: 0.23, 'hip-thrust': 0.19, 'chest-fly': 0.19, 'russian-twist': 0.18, 'leg-press': 0.15,
};
const lift = computed(() => (pose.value && LIFT[pose.value] ? { transform: `translateY(${-100 * LIFT[pose.value]!}%)` } : undefined));
const initial = computed(() => [...props.name.trim()][0]?.toLocaleUpperCase() ?? '');
</script>

<template>
  <span class="glyph" aria-hidden="true" :style="{ width: `${size}px`, height: `${size}px`, '--tone': muscleColor(exercise.muscle_group ?? '') }">
    <PoseIcon v-if="pose" :pose="pose" :size="size" :tilt="exercise.tilt" :style="lift" />
    <span v-else class="initial">{{ initial }}</span>
  </span>
</template>

<style scoped>
.glyph { display: grid; flex: none; place-items: center; }
.initial { display: grid; place-items: center; width: 84%; height: 84%; border-radius: 50%; background: color-mix(in srgb, var(--tone) 24%, transparent); color: var(--ink); font-size: var(--fs-sm); font-weight: 600; }
</style>
