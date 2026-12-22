<script setup lang="ts">
/**
 * 小魔方：给概览「长期」那张卡用。静止的斜视角魔方（SVG，不是 3D 图层，卡片形变时可以放心拷贝），
 * 右边写「32 岁 · 实际 35 岁」。它只画内容，卡片底、点击和形变由外面包：
 *
 *   <RouterLink class="surface-card" to="/age-cube" data-morph-card>
 *     <MiniAgeCube :report="overview?.report ?? null" />
 *   </RouterLink>
 *
 * props
 *   report  后端 `body_age_overview` 的 `report`（`cached(pageQuery.bodyAge())` 读）。还没读到传 null：画灰魔方、数字是「—」。
 *   size    魔方的边长（px），默认 96。
 *   bare    只要魔方，不要右边的字。默认 false。
 *
 * 看得见的三面和大魔方一开场的一样：上面睡眠，左前静息心率，右前步数。亮的让你年轻，暗的让你变老，灰的没有计入。
 * 数字还出不来时（没填年月、数据不够），字换成一句该做什么。
 */
import { computed } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import { faceVars } from './cubeColors';
import { wholeAge } from './ageNumbers';
import { add, CUBE_VIEW, cross, FACES, qRot, scale, type Vec } from './cubeMath';
import { useAgeCubeText } from './ageCube.i18n';

const props = withDefaults(defineProps<{ report: BodyAgeReport | null; size?: number; bare?: boolean }>(), { size: 96, bare: false });
const t = useAgeCubeText();

/* 按大魔方的斜视角把看得见的三面投到平面上（正交，不带透视）。 */
const RADIUS = 28.5;
const INSET = 0.36;
const tiles = FACES.filter(({ normal }) => qRot(CUBE_VIEW, normal)[2] > 0).flatMap(({ factor, normal }) => {
  const u: Vec = normal[0] ? [0, 0, 1] : [1, 0, 0];
  const v = cross(normal, u);
  return [-1, 0, 1].flatMap((row) => [-1, 0, 1].map((column) => {
    const corner = (a: number, b: number) => {
      const p = qRot(CUBE_VIEW, add(normal, add(scale(u, (column + a) * 2 / 3), scale(v, (row + b) * 2 / 3))));
      return `${(52 + p[0] * RADIUS).toFixed(2)} ${(52 + p[1] * RADIUS).toFixed(2)}`;
    };
    const k = 0.5 - INSET / 3;
    return { key: `${factor}${row}${column}`, factor, d: `M${corner(-k, -k)}L${corner(k, -k)}L${corner(k, k)}L${corner(-k, k)}Z` };
  }));
});
const ready = computed(() => props.report?.status === 'ready');
</script>

<template>
  <div :class="['mini-age-cube', { 'is-bare': bare }]" :style="faceVars(report)">
    <svg :width="size" :height="size" viewBox="0 0 104 104" aria-hidden="true" focusable="false">
      <path v-for="tile in tiles" :key="tile.key" :class="`face-${tile.factor}`" :d="tile.d" :style="{ '--c': `var(--face-${tile.factor})` }" />
    </svg>
    <div v-if="!bare" class="words">
      <template v-if="ready">
        <p class="age"><strong class="tabular-nums">{{ wholeAge(report!.estimatedAge!) }}</strong><span>{{ t.yearsOld }}</span></p>
        <p class="actual">{{ t.actualAge(wholeAge(report!.actualAge!)) }}</p>
      </template>
      <template v-else>
        <p class="age"><strong>—</strong></p>
        <p v-if="report" class="actual">{{ t.miniStatus[report.status as 'needs_profile'] }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.mini-age-cube { display: flex; align-items: center; gap: var(--space-4); min-width: 0; }
.mini-age-cube.is-bare { display: inline-flex; }
svg { flex: none; }
path { fill: var(--c); stroke: var(--c); stroke-width: 1.8; stroke-linejoin: round; }
/* 和大魔方同一个打光：上面最亮，右边背光。 */
.face-resting_hr { fill: color-mix(in srgb, var(--c) 90%, black); stroke: color-mix(in srgb, var(--c) 90%, black); }
.face-steps { fill: color-mix(in srgb, var(--c) 76%, black); stroke: color-mix(in srgb, var(--c) 76%, black); }
.words { min-width: 0; }
p { margin: 0; }
.age { display: flex; align-items: baseline; gap: 6px; font-size: var(--fs-md); }
.age strong { font: 700 40px/1 var(--font-mono); letter-spacing: -.02em; }
.actual { margin-top: 6px; color: var(--muted); font-size: var(--fs-sm); overflow-wrap: anywhere; }
</style>
