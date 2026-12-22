<script setup lang="ts">
/* 从第一杯到后半夜，身体里还剩多少咖啡因。虚线是入睡时刻；左右拖那颗圆点，看任意时刻还剩多少。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from '../../Icon.vue';
import { caffeineLeft, type Dose } from '../../../lib/caffeine';
import { formatTime } from '../../../lib/format';

/** `at`：正看着的时刻；null 就停在入睡那一刻。 */
const props = defineProps<{ doses: Dose[]; from: number; bedtime: number; halfLife: number; at: number | null; label: string; valueText: string }>();
const emit = defineEmits<{ 'update:at': [number | null] }>();
const W = 520;
const H = 120;
const STEPS = 120;
const HOUR = 3_600_000;
/** 入睡以后再画几小时：想看半夜还剩多少。 */
const AFTER = 5 * HOUR;

const to = computed(() => props.bedtime + AFTER);
const span = computed(() => Math.max(1, to.value - props.from));
const share = (time: number) => (time - props.from) / span.value;
const now = computed(() => Math.min(to.value, Math.max(props.from, props.at ?? props.bedtime)));

const curve = computed(() => {
  /* 每一杯喝下那一刻也取一个点，不然拐角会被采样削平。 */
  const times = [...new Set([
    ...Array.from({ length: STEPS + 1 }, (_, i) => props.from + (span.value * i) / STEPS),
    ...props.doses.map((dose) => dose.at).filter((at) => at > props.from && at < to.value),
  ])].sort((a, b) => a - b);
  const points = times.map((at) => ({ x: share(at) * W, mg: caffeineLeft(props.doses, at, props.halfLife) }));
  const top = Math.max(40, ...points.map((p) => p.mg)) * 1.08;
  const y = (mg: number) => H - (mg / top) * H;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${y(p.mg).toFixed(1)}`).join('');
  return { line, area: `${line}L${W} ${H}L0 ${H}Z`, dot: ((y(caffeineLeft(props.doses, now.value, props.halfLife)) + 8) / (H + 8)) * 118 };
});

/* 时间轴落在整点上，每 4 小时一格。入睡那个时间一定写；别的写不写看字有没有地方——按排出来的真实宽度让开。 */
const ticks = computed(() => {
  const at = new Date(props.from);
  at.setHours(Math.ceil((at.getHours() + at.getMinutes() / 60) / 4) * 4, 0, 0, 0);
  const list: { time: number; text: string; bed: boolean }[] = [{ time: props.bedtime, text: formatTime(new Date(props.bedtime).toISOString()), bed: true }];
  for (let time = at.getTime(); time < to.value; time += 4 * HOUR) list.push({ time, text: formatTime(new Date(time).toISOString()), bed: false });
  return list;
});
const axis = ref<HTMLElement | null>(null);
const places = ref<(number | null)[]>([]);
const GAP = 10;
const place = () => {
  const el = axis.value;
  if (!el) return;
  const room = el.clientWidth;
  const taken: [number, number][] = [];
  places.value = ticks.value.map((tick, i) => {
    const width = (el.children[i] as HTMLElement | undefined)?.offsetWidth ?? 0;
    const left = Math.min(room - width, Math.max(0, share(tick.time) * room - width / 2));
    if (taken.some(([a, b]) => left < b + GAP && left + width > a - GAP)) return null;
    taken.push([left, left + width]);
    return left;
  });
};
watch(ticks, () => nextTick(place));
let observer: ResizeObserver | null = null;
onMounted(() => { place(); observer = new ResizeObserver(place); if (axis.value) observer.observe(axis.value); });
onBeforeUnmount(() => observer?.disconnect());

const plot = ref<HTMLElement | null>(null);
const dragging = ref(false);
const seek = (clientX: number) => {
  const box = plot.value!.getBoundingClientRect();
  const time = props.from + Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span.value;
  // 拖回入睡那条线附近就吸住。
  emit('update:at', Math.abs(share(time) - share(props.bedtime)) * box.width < 7 ? null : Math.round(time / 300_000) * 300_000);
};
const onDown = (event: PointerEvent) => {
  if (event.button !== 0) return;
  dragging.value = true;
  plot.value?.setPointerCapture(event.pointerId);
  seek(event.clientX);
};
const onMove = (event: PointerEvent) => { if (dragging.value) seek(event.clientX); };
const onUp = () => { dragging.value = false; };
const onKey = (event: KeyboardEvent) => {
  const step = { ArrowLeft: -0.25, ArrowRight: 0.25, PageUp: -2, PageDown: 2 }[event.key];
  if (event.key === 'Home') { event.preventDefault(); emit('update:at', null); }
  if (step === undefined) return;
  event.preventDefault();
  emit('update:at', Math.min(to.value, Math.max(props.from, now.value + step * HOUR)));
};
</script>

<template>
  <div class="curve">
    <div ref="plot" :class="['plot', { dragging }]" role="slider" tabindex="0" :aria-label="label" :aria-valuemin="0" :aria-valuemax="100" :aria-valuenow="Math.round(share(now) * 100)" :aria-valuetext="valueText"
      @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @keydown="onKey">
      <svg :viewBox="`0 -8 ${W} ${H + 8}`" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="caffeine-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".5" /><stop offset="1" stop-color="currentColor" stop-opacity=".1" /></linearGradient></defs>
        <path :d="curve.area" fill="url(#caffeine-fill)" />
        <path :d="curve.line" class="line" />
      </svg>
      <i class="bed" :style="{ left: `${share(bedtime) * 100}%` }" />
      <i class="cursor" :style="{ left: `${share(now) * 100}%` }"><b :style="{ top: `${curve.dot}px` }" /></i>
    </div>
    <ol ref="axis" aria-hidden="true">
      <li v-for="(tick, i) in ticks" :key="tick.time" :class="{ asleep: tick.bed }" :style="places[i] == null ? { visibility: 'hidden' } : { transform: `translateX(${places[i]}px)` }"><Icon v-if="tick.bed" name="moon" :size="13" />{{ tick.text }}</li>
    </ol>
  </div>
</template>

<style scoped>
.curve { display: grid; gap: 6px; color: var(--tone); }
.plot { position: relative; outline: none; cursor: ew-resize; touch-action: pan-y; user-select: none; }
svg { display: block; width: 100%; height: 118px; border-bottom: 1px solid color-mix(in srgb, var(--ink) 22%, transparent); }
.line { fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.bed { position: absolute; top: 0; height: 118px; border-left: 1.5px dashed color-mix(in srgb, var(--ink) 45%, transparent); translate: -50% 0; }
.cursor { position: absolute; top: 0; width: 2px; height: 118px; margin-left: -1px; border-radius: 1px; }
.dragging .cursor, .plot:focus-visible .cursor { background: color-mix(in srgb, var(--ink) 55%, transparent); }
.cursor b { position: absolute; left: -8px; width: 18px; height: 18px; margin-top: -9px; border: 4px solid var(--tone); border-radius: 50%; background: #fff; transition: scale 200ms cubic-bezier(.3, 1.5, .5, 1); }
.plot:hover .cursor b, .plot:focus-visible .cursor b { scale: 1.12; }
.dragging .cursor b { scale: 1.3 !important; }
ol { position: relative; height: 20px; margin: 0; padding: 0; color: var(--subtle); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; list-style: none; }
li { position: absolute; left: 0; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
li svg { width: auto; height: auto; border: 0; }
li.asleep { color: var(--ink); font-weight: 650; }
@media (prefers-reduced-motion: reduce) { .cursor b { transition: none; } }
</style>
