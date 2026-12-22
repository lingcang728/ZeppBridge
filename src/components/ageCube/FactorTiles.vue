<script setup lang="ts">
/* 六面各一格：岁数、要不要紧一眼看得到；点哪格，说明卡就换成哪一面，魔方也转过去。 */
import { computed } from 'vue';
import type { AgeFactor, BodyAgeReport } from '../../types/bodyAge';
import FactorIcon from './FactorIcon.vue';
import { FACTORS, faceVars } from './cubeColors';
import { signedYears } from './ageNumbers';
import { useAgeCubeText } from './ageCube.i18n';

const props = defineProps<{ report: BodyAgeReport; years: Map<AgeFactor, number>; selected: AgeFactor; /** 动画放到哪一面。 */ lit: AgeFactor | null }>();
const emit = defineEmits<{ pick: [factor: AgeFactor] }>();
const t = useAgeCubeText();
const tiles = computed(() => FACTORS.map((factor) => {
  const status = props.report.factors.find((one) => one.factor === factor)?.status ?? 'no_data';
  const years = props.years.get(factor);
  return { factor, value: years === undefined ? t.value.statusShort[status] : t.value.years(signedYears(years)), counted: years !== undefined };
}));
</script>

<template>
  <div class="factor-tiles" :style="faceVars(report)">
    <button
      v-for="tile in tiles" :key="tile.factor" type="button" :aria-pressed="selected === tile.factor"
      :class="['surface-card', 'tile', { 'is-picked': selected === tile.factor, 'is-lit': lit === tile.factor }]" :style="{ '--c': `var(--face-${tile.factor})` }"
      @click="emit('pick', tile.factor)"
    >
      <span class="block"><FactorIcon :factor="tile.factor" :size="18" /></span>
      <span class="name">{{ t.factors[tile.factor] }}</span>
      <strong :class="['tabular-nums', { 'is-none': !tile.counted }]">{{ tile.value }}</strong>
    </button>
  </div>
</template>

<style scoped>
.factor-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); }
@media (max-width: 560px) { .factor-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.tile { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px 10px; padding: 14px 16px; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
/* 选中和点亮都是一层淡进来的颜色，不改尺寸。 */
.tile::before { content: ''; position: absolute; inset: 0; border-radius: inherit; background: color-mix(in srgb, var(--c) 20%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 70%, transparent); opacity: 0; transition: opacity 260ms var(--ease-leave); pointer-events: none; }
.tile:hover::before { opacity: .4; }
.tile.is-picked::before, .tile.is-lit::before { opacity: 1; }
.tile:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.block { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: var(--c); color: white; }
.name { min-width: 0; color: var(--muted); font-size: var(--fs-sm); line-height: 1.25; hyphens: auto; overflow-wrap: anywhere; }
strong { grid-column: 1 / -1; font-size: var(--fs-2xl); font-weight: 700; line-height: 1.2; }
strong.is-none { color: var(--subtle); font-size: var(--fs-md); font-weight: 400; line-height: 1.5; }
</style>
