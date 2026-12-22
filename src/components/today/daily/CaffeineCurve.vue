<script setup lang="ts">
/* 从第一杯到入睡，身体里还剩多少咖啡因。虚线是入睡时刻。 */
import { computed } from 'vue';
import { caffeineLeft, type Dose } from '../../../lib/caffeine';
import { formatTime } from '../../../lib/format';

const props = defineProps<{ doses: Dose[]; from: number; to: number; halfLife: number }>();
const W = 520;
const H = 120;
const STEPS = 104;

const curve = computed(() => {
  const span = Math.max(1, props.to - props.from);
  /* 每一杯喝下那一刻也取一个点，不然拐角会被采样削平。 */
  const times = [...new Set([
    ...Array.from({ length: STEPS + 1 }, (_, i) => props.from + (span * i) / STEPS),
    ...props.doses.map((dose) => dose.at).filter((at) => at > props.from && at < props.to),
  ])].sort((a, b) => a - b);
  const points = times.map((at) => ({ x: ((at - props.from) / span) * W, mg: caffeineLeft(props.doses, at, props.halfLife) }));
  const top = Math.max(40, ...points.map((p) => p.mg)) * 1.08;
  const y = (mg: number) => H - (mg / top) * H;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${y(p.mg).toFixed(1)}`).join('');
  return { line, area: `${line}L${W} ${H}L0 ${H}Z`, end: ((y(points[points.length - 1].mg) + 8) / (H + 8)) * 118 };
});
/* 时间轴落在整点上，每 4 小时一格；离入睡那一刻太近的不写，免得两个时间叠在一起。 */
const ticks = computed(() => {
  const at = new Date(props.from);
  at.setHours(Math.ceil((at.getHours() + at.getMinutes() / 60) / 4) * 4, 0, 0, 0);
  const list: { left: number; text: string }[] = [];
  for (let time = at.getTime(); time < props.to; time += 4 * 3_600_000) {
    const left = ((time - props.from) / (props.to - props.from)) * 100;
    if (left > 4 && left < 84) list.push({ left, text: formatTime(new Date(time).toISOString()) });
  }
  return list;
});
</script>

<template>
  <div class="curve" aria-hidden="true">
    <svg :viewBox="`0 -8 ${W} ${H + 8}`" preserveAspectRatio="none">
      <defs><linearGradient id="caffeine-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".55" /><stop offset="1" stop-color="currentColor" stop-opacity=".12" /></linearGradient></defs>
      <path :d="curve.area" fill="url(#caffeine-fill)" />
      <path :d="curve.line" class="line" />
    </svg>
    <i class="bed" /><b class="dot" :style="{ top: `${curve.end}px` }" />
    <ol><li v-for="tick in ticks" :key="tick.text" :style="{ left: `${tick.left}%` }">{{ tick.text }}</li><li class="last">{{ formatTime(new Date(to).toISOString()) }}</li></ol>
  </div>
</template>

<style scoped>
.curve { position: relative; margin-right: 7px; padding-bottom: 26px; color: var(--tone); }
svg { display: block; width: 100%; height: 118px; border-bottom: 1px solid color-mix(in srgb, var(--ink) 22%, transparent); }
.line { fill: none; stroke: currentColor; stroke-width: 2; vector-effect: non-scaling-stroke; }
.bed { position: absolute; top: 0; right: 0; height: 118px; border-left: 1.5px dashed color-mix(in srgb, var(--ink) 45%, transparent); }
.dot { position: absolute; right: -6px; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; background: var(--ink); }
ol { position: absolute; right: 0; bottom: 0; left: 0; height: 20px; margin: 0; padding: 0; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; list-style: none; }
li { position: absolute; translate: -50% 0; white-space: nowrap; }
li.last { right: 0; translate: none; color: var(--ink); }
</style>
