<script setup lang="ts">
/* 一条运动轨迹的轮廓（只有形状，lib 里没有坐标）：月档小格和日档行上的缩略图都用它。
   不垫网格底板、不加框：一笔细线直接画在卡上，拐角照实画，起点一个小实心点。线色跟着 currentColor（列表页按运动类型给）。
   描边和起点的像素大小不随缩放变（vector-effect）。只是图，读屏跳过。 */
import { computed } from 'vue';
import type { RouteShape } from '../../types/album';

const props = defineProps<{ shape: RouteShape; stroke?: number }>();
const PAD = 0.08;
const box = computed(() => {
  const w = Math.max(props.shape.width, 0.05);
  const h = Math.max(props.shape.height, 0.05);
  return `${-PAD} ${-PAD} ${w + PAD * 2} ${h + PAD * 2}`;
});
const f = (value: number) => value.toFixed(4);
/** 抽样点直接连成折线：街角是直的就画直的，不揉圆。 */
const path = computed(() => (props.shape.points.length < 2 ? '' : `M${props.shape.points.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}`));
const start = computed(() => props.shape.points[0] ?? [0, 0]);
</script>

<template>
  <span class="route-glyph" aria-hidden="true">
    <svg :viewBox="box" preserveAspectRatio="xMidYMid meet" focusable="false">
      <path :d="path" fill="none" stroke="currentColor" :stroke-width="stroke ?? 1.7" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
      <path class="start" :d="`M${f(start[0])} ${f(start[1])}h0`" stroke="currentColor" :stroke-width="(stroke ?? 1.7) + 3" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    </svg>
  </span>
</template>

<style scoped>
.route-glyph { display: block; min-width: 0; min-height: 0; }
svg { display: block; width: 100%; height: 100%; overflow: visible; }
</style>
