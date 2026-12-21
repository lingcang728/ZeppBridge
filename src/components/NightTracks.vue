<script setup lang="ts">
/* 夜间舞台的几条轨（睡眠详情）：心率、HRV、血氧、呼吸率，有哪条画哪条，接在分期图下面、共用同一根时间轴
   （StageBar 的 tracks 插槽，直接是它那张网格的行，左列写名字、右列画线）。
   指针在分期图或任何一条轨上，所有轨一起亮出那一刻：一根细线、一个点、左边换成那一刻的读数，那一块分期的
   底色从上到下铺开。只动 transform / opacity。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { metricLabel, unitLabel } from '../lib/aiTask/metrics';
import { syncStreamLabel } from '../lib/syncStreams';
import { metricColor } from '../lib/metricTone';
import { cellAt, shapeTrack } from '../lib/nightTracks';
import type { NightTrack } from '../types';
import type { InkPhase } from '../lib/motion/develop';

const props = defineProps<{
  tracks: NightTrack[];
  from: number;
  span: number;
  /** 指着的时刻（毫秒）。 */
  cursor: number | null;
  /** 那一刻所在的分期块。 */
  slice: { tone: string; start?: number; end?: number } | null;
  /** 中间刻度的位置（百分比），和分期图的竖虚线同一组。 */
  ticks: number[];
  /** 单晚心率平滑最低点标记（仅在偏晚回落时贴在曲线最低点上标出圆点与时刻）。 */
  hrNadir?: { atMs: number; pct: number; label: string; late: boolean } | null;
  ink?: InkPhase;
}>();
const emit = defineEmits<{ point: [event: PointerEvent]; pin: [event: PointerEvent]; leave: [] }>();

const nameOf = (metric: string) => (metric === 'heart_rate' ? syncStreamLabel('heart_rate') : metricLabel(metric));
const rows = computed(() => props.tracks.flatMap((track) => {
  const shape = shapeTrack(track, props.from, props.span);
  if (!shape) return [];
  const unit = unitLabel(track.unit);
  const low = Math.round(shape.min);
  const high = Math.round(shape.max);
  return [{ metric: track.metric, name: nameOf(track.metric), unit, shape, color: metricColor(track.metric), range: low === high ? `${low}` : `${low}–${high}` }];
}));
const readings = computed(() => rows.value.map((row) => (props.cursor === null ? null : cellAt(row.shape, props.cursor))));
const nadirDotY = computed(() => {
  if (!props.hrNadir?.late) return null;
  const hrRow = rows.value.find((row) => row.metric === 'heart_rate');
  if (!hrRow) return null;
  const hit = cellAt(hrRow.shape, props.hrNadir.atMs);
  return hit ? hit.y : null;
});
/* 左边那一刻的读数不硬换：从上一个数滚到新的数（160ms，先快后慢）。刚出现时直接是那个数，不从 0 滚上来。 */
const shown = ref<(number | null)[]>([]);
let frame = 0;
watch(() => readings.value.map((cell) => (cell ? cell.value : null)), (target) => {
  cancelAnimationFrame(frame);
  const from = shown.value;
  const begin = performance.now();
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const step = (now: number) => {
    const k = reduce ? 1 : Math.min(1, (now - begin) / 160);
    const ease = 1 - (1 - k) ** 3;
    shown.value = target.map((to, i) => (to === null || from[i] == null ? to : from[i]! + (to - from[i]!) * ease));
    if (k < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}, { immediate: true });
onBeforeUnmount(() => cancelAnimationFrame(frame));
const left = computed(() => (props.cursor === null ? 0 : ((props.cursor - props.from) / props.span) * 100));
/* 分期块的底色：换块时从上一块滑过去；指针离开时只淡出、留在原处（不然下次进来会从整条宽缩过去）。 */
let lastBand: { tone: string; transform: string } | null = null;
const band = computed(() => {
  const { slice, span, from } = props;
  if (slice?.start === undefined || slice.end === undefined) return lastBand && { ...lastBand, hidden: true };
  lastBand = { tone: slice.tone, transform: `translateX(${((slice.start - from) / span) * 100}%) scaleX(${(slice.end - slice.start) / span})` };
  return { ...lastBand, hidden: false };
});
</script>

<template>
  <template v-for="(row, index) in rows" :key="row.metric">
    <div class="track-label" :class="{ reading: cursor !== null }">
      <span class="track-name"><i :style="{ background: row.color }" aria-hidden="true" />{{ row.name }}</span>
      <span class="track-value">
        <span class="track-range">{{ row.range }}<small>{{ row.unit }}</small></span>
        <span class="track-now" aria-hidden="true">{{ shown[index] != null ? Math.round(shown[index]!) : '—' }}<small v-if="readings[index]">{{ row.unit }}</small></span>
      </span>
    </div>
    <div
      class="track-plot"
      :class="[ink, { reading: cursor !== null }]"
      role="img"
      :aria-label="`${row.name} ${row.range} ${row.unit}`"
      @pointermove="emit('point', $event)"
      @pointerdown.prevent="emit('pin', $event)"
      @pointerleave="emit('leave')"
    >
      <span v-for="tick in ticks" :key="tick" class="track-grid" :style="{ left: `${tick}%` }" aria-hidden="true" />
      <span class="track-band" :class="band?.tone" :style="{ transform: band?.transform, opacity: band && !band.hidden ? 1 : 0 }" aria-hidden="true" />
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="track-area" :d="row.shape.area" :fill="row.color" />
        <path class="track-line" :d="row.shape.line" :stroke="row.color" />
      </svg>
      <span
        v-if="row.metric === 'heart_rate' && hrNadir?.late"
        :class="['track-nadir', 'is-late', { 'is-right': hrNadir.pct > 70, 'is-left': hrNadir.pct < 20 }]"
        :style="{ left: `${hrNadir.pct}%` }"
        aria-hidden="true"
      >
        <span v-if="nadirDotY != null" class="nadir-dot" :style="{ top: `${nadirDotY}%` }" />
        <span class="nadir-tag">{{ hrNadir.label }}</span>
      </span>
      <span class="track-cursor" :style="{ transform: `translateX(${left}%)` }" aria-hidden="true">
        <span v-if="readings[index]" class="track-dot" :style="{ transform: `translateY(${readings[index]!.y}%)`, '--tone': row.color }" />
      </span>
    </div>
  </template>
</template>

<style scoped>
.track-label { display: flex; max-width: 9em; flex-direction: column; align-items: flex-end; justify-content: center; justify-self: end; gap: 3px; min-width: 0; text-align: end; }
.track-name { color: var(--ink); font-size: var(--fs-sm); font-weight: 600; line-height: 1.15; overflow-wrap: anywhere; }
.track-name i { display: inline-block; width: 8px; height: 8px; margin-inline-end: 6px; border-radius: 50%; }
.track-value { display: grid; justify-items: end; color: var(--muted); font-family: 'Inter', var(--font-sans); font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.15; white-space: nowrap; }
.track-value > * { grid-area: 1 / 1; transition: opacity .18s ease; }
.track-value small { margin-inline-start: 3px; color: var(--subtle); font-size: var(--fs-2xs); font-weight: 500; }
.track-now, .reading .track-range { opacity: 0; }
.reading .track-now { opacity: 1; }

.track-plot { position: relative; height: 68px; min-width: 0; overflow: clip; border-radius: 8px; background: color-mix(in srgb, var(--ink) 3%, transparent); cursor: pointer; touch-action: pan-y; }
.track-plot > * { pointer-events: none; }
.track-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; }
/* 一夜显影：先淡着，跟着上面的分期条一起变实。 */
.track-plot.latent svg { opacity: .38; }
.track-plot.develop svg { transition: opacity .52s ease-out; }
.track-line { fill: none; stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.track-area { opacity: .14; }
.track-grid { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px dashed color-mix(in srgb, var(--ink) 12%, transparent); }
.track-band { position: absolute; inset: 0; transform-origin: 0 0; transition: opacity .2s ease, transform .22s cubic-bezier(.2, .8, .2, 1); }
.track-band.deep { background: color-mix(in srgb, var(--sleep-deep) 22%, transparent); }
.track-band.light { background: color-mix(in srgb, var(--sleep-light) 18%, transparent); }
.track-band.rem { background: color-mix(in srgb, var(--sleep-rem) 18%, transparent); }
.track-band.awake { background: color-mix(in srgb, var(--sleep-awake) 20%, transparent); }
.track-cursor { position: absolute; inset: 0; opacity: 0; transition: opacity .18s ease; }
.track-cursor::before { position: absolute; top: 0; bottom: 0; left: 0; width: 1px; background: color-mix(in srgb, var(--ink) 42%, transparent); content: ''; }
.reading .track-cursor { opacity: 1; }
.track-dot { position: absolute; inset: 0; transition: transform .12s ease-out; }
.track-dot::before { position: absolute; top: -4px; left: -4px; width: 9px; height: 9px; border-radius: 50%; background: var(--tone); box-shadow: 0 0 0 2px var(--surface); content: ''; }
.track-nadir {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px dashed color-mix(in srgb, var(--heart) 52%, transparent);
  pointer-events: none;
}
.nadir-dot {
  position: absolute;
  left: -4.5px;
  width: 8px;
  height: 8px;
  margin-top: -4px;
  border-radius: 50%;
  background: var(--heart);
  box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px color-mix(in srgb, var(--heart) 26%, transparent);
}
.nadir-tag {
  position: absolute;
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  padding: 1px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  color: color-mix(in srgb, var(--heart) 88%, var(--ink));
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
  white-space: nowrap;
  pointer-events: none;
}
.track-nadir.is-right .nadir-tag { left: auto; right: 6px; transform: none; }
.track-nadir.is-left .nadir-tag { left: 6px; transform: none; }
@media (max-width: 760px) {
  .track-label { grid-column: 1 / -1; max-width: none; flex-direction: row; align-items: baseline; justify-content: space-between; justify-self: stretch; text-align: start; }
  /* 名字独占一行，线留在分期图那一列，时间轴才对得上。 */
  .track-plot { grid-column: 2; }
}
@media (prefers-reduced-motion: reduce) {
  .track-value > *, .track-band, .track-cursor, .track-dot, .track-plot.develop svg { transition: none; }
}
</style>
