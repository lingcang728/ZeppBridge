<script setup lang="ts">
/**
 * 多一点、少一点会怎样：按住曲线上的白点左右拖，上面两个大数跟着变——这一项是多少、因此差几岁。松手回到你现在的位置。
 *
 * 白点往下、往左各引一条虚线到两条轴上，读数和岁数各落在哪一格看得见。横轴是这一项的读数，竖轴写的是差几岁，
 * 0 那条横线就是同龄人。方向键也能走。
 */
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import type { AgeFactorReport } from '../../types/bodyAge';
import { tween } from '../../composables/useTween';
import { paced } from '../../lib/motion/timing';
import { signedYears, splitUnit } from './ageNumbers';
import { partValue } from './partValue';
import { useBodyAgeText } from './bodyAge.i18n';

const props = defineProps<{ report: AgeFactorReport; /** 页面上写的那个岁数：停在原位时和它一致。 */ years: number | null }>();
const t = useBodyAgeText();
const fillId = `age-try-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
const unit = computed(() => splitUnit(t.value.years));
const host = ref<HTMLElement | null>(null);
const size = ref({ width: 560, height: 250 });
const PAD = { top: 16, right: 22, bottom: 34, left: 52 };
const main = computed(() => props.report.parts[0]!);
/** 曲线只管第一样读数；一项由两样加起来的，别的那样按现在的算进去，这样停在原位时和卡上的岁数是同一个数。 */
const curve = computed(() => {
  const { parts, coverage } = props.report, rest = parts.slice(1).reduce((sum, part) => sum + (part.years ?? 0), 0);
  return props.report.curve.map(([value, one]) => [value, (main.value.years === null ? one : one * coverage) + rest] as const);
});
const ends = computed(() => ({ low: curve.value[0]![0], high: curve.value[curve.value.length - 1]![0] }));
const clamp = (value: number) => Math.min(ends.value.high, Math.max(ends.value.low, value));
const yearsAt = (value: number) => {
  const all = curve.value;
  if (value >= ends.value.high) return all[all.length - 1]![1];
  const next = Math.max(1, all.findIndex((point) => point[0] >= value));
  const [a, b] = [all[next - 1]!, all[next]!];
  return a[1] + (b[1] - a[1]) * Math.max(0, value - a[0]) / (b[0] - a[0]);
};
/** 白点此刻停在哪个读数。 */
const at = ref(clamp(main.value.value));
const home = computed(() => clamp(main.value.value));
const held = ref(false);
const away = computed(() => Math.abs(at.value - home.value) > (ends.value.high - ends.value.low) * 0.004);

const plot = computed(() => {
  const { width, height } = size.value, all = curve.value.map((point) => point[1]);
  const [best, worst] = [Math.min(0, ...all), Math.max(0, ...all)], { low, high } = ends.value;
  const x = (value: number) => PAD.left + (value - low) / (high - low) * (width - PAD.left - PAD.right);
  const y = (years: number) => PAD.top + (years - best) / Math.max(0.01, worst - best) * (height - PAD.top - PAD.bottom);
  const line = curve.value.map(([value, one], index) => `${index ? 'L' : 'M'}${x(value).toFixed(1)} ${y(one).toFixed(1)}`).join('');
  const step = [0.5, 1, 2, 5, 10].find((one) => (worst - best) / one <= 4) ?? 20, first = Math.ceil(best / step - 1e-6);
  const typical = main.value.typical;
  return {
    x, y, line, area: `${line}L${x(high)} ${height - PAD.bottom}L${x(low)} ${height - PAD.bottom}Z`, right: width - PAD.right, floor: height - PAD.bottom,
    ticks: Array.from({ length: Math.floor(worst / step + 1e-6) - first + 1 }, (_, index) => { const value = (first + index) * step; return { value, y: y(value), text: value ? signedYears(value) : '0' }; }),
    marks: [0, 0.5, 1].map((share) => { const value = low + (high - low) * share; return { x: x(value), text: partValue(main.value.part, value), side: share === 0 ? 'start' : share === 1 ? 'end' : 'middle' }; }),
    peer: typical === null ? null : { x: x(clamp(typical)), y: y(yearsAt(clamp(typical))) },
  };
});
const spot = computed(() => { const years = yearsAt(at.value); return { x: plot.value.x(at.value), y: plot.value.y(years), text: partValue(main.value.part, at.value), years: away.value || props.years === null ? years : props.years }; });

let stop = () => {};
const go = (to: number, ms = paced(420)) => { stop(); stop = tween([at.value], [to], ms, ([value]) => { at.value = value!; }); };
const read = (event: PointerEvent) => {
  const box = host.value!.getBoundingClientRect();
  return clamp(ends.value.low + (event.clientX - box.left - PAD.left) / (box.width - PAD.left - PAD.right) * (ends.value.high - ends.value.low));
};
const down = (event: PointerEvent) => {
  if (event.button !== 0) return;
  held.value = true;
  host.value!.setPointerCapture(event.pointerId);
  go(read(event), 180);
};
const move = (event: PointerEvent) => { if (held.value) { stop(); at.value = read(event); } };
const up = () => { if (held.value) { held.value = false; go(home.value, paced(560)); } };
const key = (event: KeyboardEvent) => {
  const step = (ends.value.high - ends.value.low) / 24;
  const to = { ArrowLeft: at.value - step, ArrowDown: at.value - step, ArrowRight: at.value + step, ArrowUp: at.value + step, Home: ends.value.low, End: ends.value.high }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  go(clamp(to), 160);
};
let watcher: ResizeObserver | null = null;
onMounted(() => {
  const measure = () => { const el = host.value; if (el?.clientWidth) size.value = { width: el.clientWidth, height: el.clientHeight }; };
  measure();
  watcher = new ResizeObserver(measure);
  watcher.observe(host.value!);
});
onBeforeUnmount(() => { stop(); watcher?.disconnect(); });
</script>

<template>
  <div class="factor-try">
    <p class="now" aria-hidden="true">
      <span><small>{{ t.parts[main.part] }}</small><b class="tabular-nums">{{ spot.text }}</b></span>
      <span class="gap"><small>{{ t.title }}</small><b class="tabular-nums"><i v-if="unit[0]">{{ unit[0] }}</i>{{ signedYears(spot.years) }}<i v-if="unit[1]">{{ unit[1] }}</i></b></span>
    </p>
    <div ref="host" :class="['chart', { held }]" tabindex="0" role="slider" :aria-label="t.explore(t.factors[report.factor])" :aria-valuemin="ends.low" :aria-valuemax="ends.high" :aria-valuenow="at" :aria-valuetext="`${spot.text} · ${t.years(signedYears(spot.years))}`"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key" @blur="go(home)">
      <svg :viewBox="`0 0 ${size.width} ${size.height}`" aria-hidden="true">
        <defs><linearGradient :id="fillId" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--tone)" stop-opacity=".3" /><stop offset="1" stop-color="var(--tone)" stop-opacity="0" /></linearGradient></defs>
        <g v-for="tick in plot.ticks" :key="tick.value"><line :class="['grid', { zero: !tick.value }]" :x1="PAD.left" :x2="plot.right" :y1="tick.y" :y2="tick.y" /><text :x="PAD.left - 12" :y="tick.y + 4" text-anchor="end">{{ tick.text }}</text></g>
        <text v-for="mark in plot.marks" :key="mark.side" :x="mark.x" :y="size.height - 8" :text-anchor="mark.side">{{ mark.text }}</text>
        <path :d="plot.area" :fill="`url(#${fillId})`" /><path class="line" :d="plot.line" />
        <path class="guide" :d="`M${PAD.left} ${spot.y}H${spot.x}V${plot.floor}`" />
        <g v-if="plot.peer"><circle class="peer" :cx="plot.peer.x" :cy="plot.peer.y" r="6" /><text class="who" :x="plot.peer.x" :y="plot.peer.y + 24" text-anchor="middle">{{ t.peers }}</text></g>
        <circle v-if="away" class="home" :cx="plot.x(home)" :cy="plot.y(yearsAt(home))" r="6" />
      </svg>
      <span class="knob" :style="{ transform: `translate(${spot.x}px, ${spot.y}px)` }"><i /></span>
    </div>
  </div>
</template>

<style scoped>
.factor-try { display: grid; gap: 14px; }
.now { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 28px; margin: 0; }
.now span { display: grid; gap: 1px; }
.now small { color: var(--muted); font-size: var(--fs-sm); }
.now b { font-family: var(--font-num); font-size: 34px; font-weight: 650; line-height: 1.2; letter-spacing: -.01em; }
.now i { margin: 0 3px; color: var(--muted); font-size: var(--fs-md); font-style: normal; font-weight: 500; letter-spacing: 0; }
.gap { text-align: end; }
.gap b { color: color-mix(in srgb, var(--tone) 78%, var(--ink)); }
.chart { position: relative; height: 250px; border-radius: 18px; background: var(--mat-inset); cursor: grab; touch-action: pan-y; user-select: none; }
.chart.held { cursor: grabbing; }
.chart:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; }
text { fill: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
.who { fill: var(--ink); font-weight: 600; }
.grid { stroke: color-mix(in srgb, var(--ink) 8%, transparent); }
.grid.zero { stroke: color-mix(in srgb, var(--ink) 34%, transparent); }
.line { fill: none; stroke: var(--tone); stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
.guide { fill: none; stroke: var(--ink); stroke-width: 1.5; stroke-dasharray: 2 5; stroke-linecap: round; opacity: .5; }
.peer { fill: var(--mat-card-solid); stroke: var(--ink); stroke-width: 2.5; }
.home { fill: var(--tone); }
.knob { position: absolute; top: 0; left: 0; width: 0; height: 0; pointer-events: none; }
.knob i { position: absolute; width: 28px; height: 28px; margin: -14px; border: 5px solid var(--tone); border-radius: 50%; background: #fff; box-shadow: 0 3px 10px rgb(0 0 0 / .3); transition: scale var(--dur-base) var(--ease-out); }
.held .knob i { scale: 1.14; }
@media (prefers-reduced-motion: reduce) { .knob i { transition: none; } }
</style>
