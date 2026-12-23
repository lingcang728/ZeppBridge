<script setup lang="ts">
/**
 * 「训练形状」：一条横贯的分段胶囊，宽＝时长，颜色＝累的程度（四档，越暖越累）。
 *
 * 同一组训练用同一把时间尺（`scaleSeconds` 对应满宽）和同一个心率坐标，长短和深浅可以上下比。
 * 没有心率目标、或按距离写的步骤画浅一点：它们的累度或宽度只是示意。
 */
import { computed } from 'vue';
import type { WorkoutProfile } from '../../lib/trainingPlan/profile';
import { effortTier, stripSegments, type HrDomain } from '../../lib/trainingPlan/summary';

const props = defineProps<{ profile: WorkoutProfile; scaleSeconds: number; domain: HrDomain | null }>();

const parts = computed(() => stripSegments(props.profile.segments).map((segment) => ({
  seconds: segment.seconds,
  tier: effortTier(segment, props.domain),
  soft: segment.low === null || segment.approx,
})));
/** 段数多时间隔收一点；再短的训练也留得下每一段，不裁掉尾巴。 */
const gap = computed(() => (parts.value.length > 7 ? 2 : 3));
const minWidth = computed(() => `min(100%, ${parts.value.length * (gap.value + 2)}px)`);
const width = computed(() => `${Math.min(100, (props.profile.seconds / Math.max(props.scaleSeconds, props.profile.seconds, 1)) * 100)}%`);
</script>

<template>
  <span class="shape" aria-hidden="true">
    <span class="track" :style="{ width, minWidth, gap: `${gap}px` }">
      <i v-for="(part, index) in parts" :key="index" :class="{ soft: part.soft }"
        :style="{ flexGrow: part.seconds, background: `var(--effort-${part.tier})` }"></i>
    </span>
  </span>
</template>

<style scoped>
.shape { display: block; width: 100%; }
.track { display: flex; height: 8px; overflow: hidden; }
i { flex: 1 1 0; min-width: 2px; border-radius: 4px; }
i.soft { opacity: .6; }
</style>
