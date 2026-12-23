<script setup lang="ts">
/* 「多一点、少一点会怎样」：横着是这一项的读数，越往上越年轻，虚线是同龄人的水平。实心点是你，空心点是同龄人。
   画法和首页指标卡的曲线一样；`detailed` 多出刻度和两个点上的字。 */
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import type { AgeFactorReport } from '../../types/bodyAge';
import { formatNumber } from '../../lib/format';
import { partValue } from './partValue';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: AgeFactorReport; detailed?: boolean }>();
const t = useBodyAgeText();
const fillId = `age-curve-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
const host = ref<HTMLElement | null>(null);
const size = ref({ width: 320, height: 72 });
const pad = computed(() => (props.detailed ? { top: 26, right: 14, bottom: 26, left: 52 } : { top: 8, right: 7, bottom: 6, left: 7 }));

const plot = computed(() => {
  const { curve, parts } = props.report;
  const main = parts[0];
  if (curve.length < 2 || !main) return null;
  const { width, height } = size.value;
  const { top, right, bottom, left } = pad.value;
  const [low, high] = [curve[0]![0], curve[curve.length - 1]![0]];
  const years = curve.map((point) => point[1]);
  const [best, worst] = [Math.min(0, ...years), Math.max(0, ...years)];
  const x = (value: number) => left + (Math.min(high, Math.max(low, value)) - low) / (high - low) * (width - left - right);
  const y = (value: number) => top + (value - best) / Math.max(0.01, worst - best) * (height - top - bottom);
  const yearsAt = (value: number) => {
    if (value >= high) return curve[curve.length - 1]![1];
    const next = Math.max(1, curve.findIndex((point) => point[0] >= value));
    const [a, b] = [curve[next - 1]!, curve[next]!];
    return a[1] + (b[1] - a[1]) * Math.max(0, value - a[0]) / (b[0] - a[0]);
  };
  const dot = (value: number) => ({ x: x(value), y: y(yearsAt(value)), label: partValue(main.part, value) });
  const line = curve.map(([value, one], index) => `${index ? 'L' : 'M'}${x(value).toFixed(1)} ${y(one).toFixed(1)}`).join(' ');
  const step = [0.5, 1, 2, 5, 10].find((one) => (worst - best) / one <= 4) ?? 20;
  const first = Math.ceil(best / step);
  return {
    line, area: `${line} L${x(high)} ${height - bottom} L${x(low)} ${height - bottom} Z`, level: y(0), left, right: width - right,
    you: dot(main.value), peers: main.typical === null ? null : dot(main.typical),
    ticks: Array.from({ length: Math.floor(worst / step) - first + 1 }, (_, index) => { const value = (first + index) * step; return { value, y: y(value), text: value ? `${value > 0 ? '+' : '−'}${formatNumber(Math.abs(value), { maximumFractionDigits: 1 })}` : '0' }; }),
    low: partValue(main.part, low), high: partValue(main.part, high),
  };
});
/** 点上的字靠近两头时往里收。 */
const lean = (x: number) => (x > size.value.width - 90 ? 'is-end' : x < pad.value.left + 60 ? 'is-start' : '');

let observer: ResizeObserver | null = null;
onMounted(() => {
  const measure = () => { const el = host.value; if (el?.clientWidth && el.clientHeight) size.value = { width: el.clientWidth, height: el.clientHeight }; };
  measure();
  observer = new ResizeObserver(measure);
  if (host.value) observer.observe(host.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div ref="host" :class="['factor-curve', { 'is-detailed': detailed }]" aria-hidden="true">
    <template v-if="plot">
      <svg :viewBox="`0 0 ${size.width} ${size.height}`">
        <defs><linearGradient :id="fillId" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--tone)" stop-opacity=".34" /><stop offset="100%" stop-color="var(--tone)" stop-opacity="0" /></linearGradient></defs>
        <template v-if="detailed"><line v-for="tick in plot.ticks" :key="tick.value" class="grid" :x1="plot.left" :x2="plot.right" :y1="tick.y" :y2="tick.y" /></template>
        <path :d="plot.area" :fill="`url(#${fillId})`" />
        <line class="level" :x1="plot.left" :x2="plot.right" :y1="plot.level" :y2="plot.level" />
        <path class="line" :d="plot.line" />
        <circle v-if="plot.peers" class="peers" :cx="plot.peers.x" :cy="plot.peers.y" :r="detailed ? 5.5 : 4" />
        <circle class="halo" :cx="plot.you.x" :cy="plot.you.y" :r="detailed ? 11 : 8" />
        <circle class="you" :cx="plot.you.x" :cy="plot.you.y" :r="detailed ? 6 : 4.5" />
      </svg>
      <template v-if="detailed">
        <span class="axis" :style="{ left: `${plot.left}px`, top: 0 }">↑ {{ t.axisYounger }}</span>
        <span v-for="tick in plot.ticks" :key="tick.value" class="tick tabular-nums" :style="{ top: `${tick.y}px`, width: `${plot.left - 10}px` }">{{ tick.text }}</span>
        <span class="end tabular-nums" :style="{ left: `${plot.left}px` }">{{ plot.low }}</span><span class="end tabular-nums is-right" :style="{ right: `${size.width - plot.right}px` }">{{ plot.high }}</span>
        <b :class="['mark', lean(plot.you.x)]" :style="{ left: `${plot.you.x}px`, top: `${plot.you.y - 15}px` }">{{ t.you }}</b>
        <span v-if="plot.peers && Math.abs(plot.peers.x - plot.you.x) > 8" :class="['mark', 'is-under', lean(plot.peers.x)]" :style="{ left: `${plot.peers.x}px`, top: `${plot.peers.y + 12}px` }">{{ t.peers }}</span>
      </template>
    </template>
  </div>
</template>

<style scoped>
.factor-curve { position: relative; min-width: 0; min-height: 64px; }
.factor-curve.is-detailed { height: 236px; }
svg { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: visible; }
.line { fill: none; stroke: var(--tone); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.grid { stroke: color-mix(in srgb, var(--ink) 8%, transparent); }
.level { stroke: color-mix(in srgb, var(--ink) 30%, transparent); stroke-dasharray: 3 4; }
.peers { fill: var(--mat-card-solid); stroke: var(--muted); stroke-width: 2; }
.halo { fill: var(--tone); opacity: .24; }
.you { fill: var(--tone); }
span, b { position: absolute; color: var(--muted); font-size: var(--fs-2xs); line-height: 1.3; white-space: nowrap; }
.tick { left: 0; text-align: right; transform: translateY(-50%); }
.end { bottom: 0; }
.mark { font-size: var(--fs-xs); transform: translate(-50%, -100%); }
.mark.is-under { transform: translate(-50%, 0); }
.mark.is-end { transform: translate(-85%, -100%); }
.mark.is-start { transform: translate(-15%, -100%); }
.mark.is-under.is-end { transform: translate(-85%, 0); }
.mark.is-under.is-start { transform: translate(-15%, 0); }
b { color: var(--ink); font-weight: 700; }
</style>
