<script setup lang="ts">
/**
 * 概览「身体年龄」卡上的小老虎机：和那一页的大机器同一台，只是静止的一张图（SVG，卡片形变时可以放心拷贝）。
 * 右边写「岁 · 实际 35 岁」。还没拉过的第一份结果停在「?」，进去拉；数字出不来时停在「–」，字换成一句该做什么。
 */
import { computed } from 'vue';
import type { BodyAgeReport } from '../../types/bodyAge';
import { FACTORS, faceVars, MACHINE } from './factorColors';
import { plainYears, shownYears, wholeAge } from './ageNumbers';
import { resultState } from './played';
import { reelDigits } from './reel';
import { useBodyAgeText } from './bodyAge.i18n';

const props = withDefaults(defineProps<{ report: BodyAgeReport | null; size?: number }>(), { size: 148 });
const t = useBodyAgeText();
const ready = computed(() => props.report?.status === 'ready');
const hidden = computed(() => ready.value && resultState(props.report!) === 'first');
const digits = computed(() => (!ready.value ? ['–', '–'] : hidden.value ? ['?', '?'] : reelDigits(wholeAge(props.report!.estimatedAge!)).map(String)));
const width = computed(() => 92 / digits.value.length);
const total = computed(() => Math.round([...shownYears(props.report).values()].reduce((sum, one) => sum + one, 0) * 10) / 10);
const verdict = computed(() => (total.value < 0 ? t.value.younger(plainYears(total.value)) : total.value > 0 ? t.value.older(plainYears(total.value)) : t.value.same));
const counted = (factor: string) => ready.value && !hidden.value && props.report!.factors.find((one) => one.factor === factor)?.status === 'counted';
</script>

<template>
  <div class="mini-slot" :style="{ ...MACHINE, ...faceVars(report) }">
    <svg :width="size" :height="size" viewBox="0 0 148 148" aria-hidden="true" focusable="false">
      <rect class="metal" x="126" y="34" width="5" height="50" rx="2.5" /><rect class="metal" x="118" y="76" width="17" height="17" rx="6" /><circle class="ball" cx="128.500" cy="32" r="10" /><circle class="shine" cx="125.500" cy="28.500" r="3" />
      <path class="low" d="M42 22a20 15 0 0 1 40 0v8H42Z" /><rect class="low" x="16" y="18" width="92" height="30" rx="11" />
      <circle v-for="(factor, index) in FACTORS" :key="factor" :cx="26.500 + index * 14.200" cy="30" r="5.200" :fill="counted(factor) ? `var(--face-${factor})` : 'var(--well)'" />
      <rect class="body" x="4" y="42" width="116" height="88" rx="15" /><rect class="top" x="14" y="43" width="96" height="2" rx="1" />
      <rect class="low" x="0" y="126" width="124" height="12" rx="5" />
      <rect class="trim" x="10" y="54" width="104" height="66" rx="11" /><rect class="well" x="13" y="57" width="98" height="60" rx="9" />
      <g v-for="(digit, index) in digits" :key="index">
        <rect class="drum" :x="16 + index * (width + 0.500)" y="60" :width="width - 1.500" height="54" rx="6" />
        <text :x="16 + index * (width + 0.500) + (width - 1.500) / 2" y="88" dominant-baseline="central">{{ digit }}</text>
      </g>
      <path class="ball" d="M13 82l6 5-6 5ZM111 82l-6 5 6 5Z" />
    </svg>
    <div class="words">
      <template v-if="ready && !hidden">
        <p class="say">{{ verdict }}</p>
        <p class="actual">{{ t.actualAge(wholeAge(report!.actualAge!)) }}</p>
      </template>
      <p v-else-if="report" class="say">{{ hidden ? t.pullFirst : t.miniStatus[report.status as 'needs_profile'] }}</p>
    </div>
  </div>
</template>

<style scoped>
.mini-slot { display: flex; align-items: center; gap: 20px; min-width: 0; }
svg { flex: none; }
.metal { fill: var(--metal-low); }
.ball { fill: var(--ball); }
.shine { fill: white; opacity: .7; }
.body { fill: var(--body); }
.low { fill: var(--body-low); }
.top { fill: var(--body-top); }
.trim { fill: var(--trim); }
.well { fill: var(--well); }
.drum { fill: var(--drum); }
text { fill: var(--drum-ink); font: 800 42px var(--font-sans); font-variant-numeric: tabular-nums; text-anchor: middle; }
.words { min-width: 0; }
p { margin: 0; }
.say { color: var(--ink); font-size: var(--fs-lg); font-weight: 600; line-height: 1.4; text-wrap: balance; overflow-wrap: anywhere; }
.actual { margin-top: 6px; color: var(--muted); font-size: var(--fs-sm); }
</style>
