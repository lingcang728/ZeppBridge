<script setup lang="ts">
/* 六项各自的图标，条形图、说明卡和重算窗口用同一份。 */
import Icon, { type IconName } from '../Icon.vue';
import type { AgeFactor } from '../../types/bodyAge';

withDefaults(defineProps<{ factor: AgeFactor; size?: number }>(), { size: 20 });
const NAMES: Record<AgeFactor, IconName> = { sleep: 'moon', steps: 'steps', aerobic: 'run', strength: 'dumbbell', vo2max: 'vo2', resting_hr: 'heart-rest' };
</script>

<template><Icon :name="NAMES[factor]" :size="size" /></template>
