<script setup lang="ts">
/* 「多一点、少一点会怎样」：横轴是这一项的读数，越往下越年轻；实心点是你，空心点是同龄人的典型值。 */
import { computed } from 'vue';
import type { AgeFactorReport } from '../../types/bodyAge';
import { ageFaceColor } from '../../lib/metricTone';
import { partValue } from './partValue';
import { useAgeCubeText } from './ageCube.i18n';

const props = defineProps<{ report: AgeFactorReport }>();
const t = useAgeCubeText();
const W = 320;
const H = 92;
const PAD = 12;

const plot = computed(() => {
  const { curve, parts } = props.report;
  const main = parts[0];
  if (curve.length < 2 || !main) return null;
  const [low, high] = [curve[0]![0], curve[curve.length - 1]![0]];
  const years = curve.map((point) => point[1]);
  const [top, bottom] = [Math.max(...years), Math.min(...years)];
  const x = (value: number) => PAD + (Math.min(high, Math.max(low, value)) - low) / (high - low) * (W - PAD * 2);
  const y = (value: number) => PAD + (top - value) / Math.max(0.01, top - bottom) * (H - PAD * 2);
  const at = (value: number) => {
    const next = Math.max(1, curve.findIndex((point) => point[0] >= value));
    const [a, b] = [curve[next - 1]!, curve[next]!];
    return value >= high ? b[1] : a[1] + (b[1] - a[1]) * Math.max(0, value - a[0]) / (b[0] - a[0]);
  };
  const point = (value: number) => ({ left: `${x(value) / W * 100}%`, top: `${y(at(value)) / H * 100}%` });
  return {
    line: curve.map((one, index) => `${index ? 'L' : 'M'}${x(one[0]).toFixed(1)} ${y(one[1]).toFixed(1)}`).join(''),
    you: point(main.value),
    peers: main.typical === null ? null : point(main.typical),
    low: partValue(main.part, low), high: partValue(main.part, high),
  };
});
</script>

<template>
  <div v-if="plot" class="factor-curve" :style="{ '--tone': ageFaceColor(report.factor) }" aria-hidden="true">
    <div class="plot">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none"><path :d="plot.line" vector-effect="non-scaling-stroke" /></svg>
      <i v-if="plot.peers" class="dot is-peers" :style="plot.peers" /><i class="dot is-you" :style="plot.you" />
    </div>
    <p class="tabular-nums"><span>{{ plot.low }}</span><span class="key"><i class="dot is-you" />{{ t.you }}<i class="dot is-peers" />{{ t.peers }}</span><span>{{ plot.high }}</span></p>
  </div>
</template>

<style scoped>
.plot { position: relative; height: 92px; }
svg { width: 100%; height: 100%; }
path { fill: none; stroke: color-mix(in srgb, var(--tone) 70%, transparent); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.dot { width: 13px; height: 13px; border-radius: 50%; box-sizing: border-box; }
.plot .dot { position: absolute; margin: -6.5px 0 0 -6.5px; }
.dot.is-you { background: var(--ink); box-shadow: 0 0 0 3px var(--surface); }
.dot.is-peers { border: 2.5px solid var(--muted); background: var(--surface); }
p { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 12px; margin: 4px 0 0; color: var(--subtle); font-size: var(--fs-2xs); }
.key { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); }
.key .dot { width: 9px; height: 9px; box-shadow: none; }
.key .is-peers { margin-left: 8px; border-width: 2px; }
</style>
