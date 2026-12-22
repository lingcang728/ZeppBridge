<script setup lang="ts">
/* 六项各自的图标：机器上的六盏灯、六个格子、说明卡用同一份。力量没有现成的线条图标，这里画一枚哑铃。 */
import Icon, { type IconName } from '../Icon.vue';
import type { AgeFactor } from '../../types/bodyAge';

defineProps<{ factor: AgeFactor; size?: number }>();
const NAMES: Partial<Record<AgeFactor, IconName>> = { sleep: 'moon', steps: 'steps', aerobic: 'run', vo2max: 'vo2', resting_hr: 'heart-rest' };
</script>

<template>
  <Icon v-if="NAMES[factor]" :name="NAMES[factor]!" :size="size ?? 18" />
  <svg v-else :width="size ?? 18" :height="size ?? 18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
    <rect x="2" y="9.4" width="2.4" height="5.2" rx="1.1" /><rect x="5.2" y="6.6" width="3.2" height="10.8" rx="1.3" />
    <rect x="8" y="10.9" width="8" height="2.2" /><rect x="15.6" y="6.6" width="3.2" height="10.8" rx="1.3" /><rect x="19.6" y="9.4" width="2.4" height="5.2" rx="1.1" />
  </svg>
</template>
