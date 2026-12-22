<script setup lang="ts">
/* 点阵世界地图：灰点是陆地，亮点是有运动起点的粗格（约 3° 一格，看不出具体位置）。 */
import { computed } from 'vue';
import { LAND_COLUMNS, LAND_FIRST_ROW, LAND_ROWS, landDots } from '../../lib/recap/landDots';
import type { RecapCell } from '../../types/recap';

const props = defineProps<{ cells: RecapCell[] }>();
/* 一条路径画完一千多个点：每个点单独一个元素，翻牌时要多排一千多次版。 */
const land = landDots().map(([x, y]) => `M${x + 0.5} ${y + 0.5}h.01`).join('');
const spots = computed(() => props.cells.map((cell) => ({
  key: `${cell.column}-${cell.row}`, x: cell.column + 0.5, y: cell.row - LAND_FIRST_ROW + 0.5, r: Math.min(2.4, 1 + Math.log10(cell.count + 1) * 0.7),
})));
</script>

<template>
  <svg class="recap-map" :viewBox="`0 0 ${LAND_COLUMNS} ${LAND_ROWS}`" aria-hidden="true">
    <path :d="land" class="land" />
    <g v-for="spot in spots" :key="spot.key">
      <circle :cx="spot.x" :cy="spot.y" :r="spot.r * 2" class="halo" />
      <circle :cx="spot.x" :cy="spot.y" :r="spot.r" class="spot" />
    </g>
  </svg>
</template>

<style scoped>
.recap-map { display: block; width: 100%; height: auto; }
.land { fill: none; stroke: currentColor; stroke-width: .62; stroke-linecap: round; opacity: .32; }
.spot { fill: var(--card-accent); }
.halo { fill: var(--card-accent); opacity: .28; }
</style>
