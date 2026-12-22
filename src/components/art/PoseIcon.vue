<script setup lang="ts">
/* 力量动作剪影：单色，跟着文字颜色走。路径表约 100 KB，按需加载，别从首屏引用。 */
import { POSE_PATHS, type PoseId } from '../../lib/strength/poses';

defineOptions({ name: 'PoseIcon' });
withDefaults(defineProps<{
  pose: PoseId;
  size?: number;
  /** 上斜 / 下斜的动作把整张剪影转过一个角度（度，正值顺时针）。 */
  tilt?: number;
}>(), { size: 40, tilt: 0 });
</script>

<template>
  <svg class="pose-icon" viewBox="0 0 512 512" :width="size" :height="size" fill="currentColor" fill-rule="evenodd" aria-hidden="true">
    <path :d="POSE_PATHS[pose]" :transform="tilt ? `rotate(${tilt} 256 300)` : undefined" />
  </svg>
</template>

<style scoped>
.pose-icon { display: block; flex: none; overflow: visible; }
</style>
