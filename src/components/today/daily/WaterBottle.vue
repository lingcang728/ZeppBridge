<script setup lang="ts">
/**
 * 水瓶：喝到目标正好到虚线，再喝往瓶颈里漫。水面一直轻轻地晃，加一杯晃得大些；按住瓶子左右拖，水跟着倒来倒去。
 *
 * 水是一块比瓶子宽的板，按瓶子的轮廓裁：升降、倾斜、起浪都只动 transform。浪是一条往左走不完的波形，走满一个波长接回开头。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ObjectArt from '../../art/ObjectArt.vue';
import { useTween } from '../../../composables/useTween';
import { lessMotion } from '../../../lib/motion/lessMotion';
import { paced } from '../../../lib/motion/timing';

/** `share`：喝到目标的几成，可以超过 1。`pour`：每加一杯加一，掉一滴水进去。 */
const props = defineProps<{ share: number; goal: string; pour: number; label: string }>();

const BODY = 'M40 13V52C40 68 4 71 4 104V191Q4 220 33 220H95Q124 220 124 191V104C124 71 88 68 88 52V13Z';
const BOTTOM = 220;
const GOAL = 92;
const TOP = 46;
const level = useTween(() => [props.share], paced(760));
const surface = computed(() => Math.max(TOP, BOTTOM + 14 - level.value[0]! * (BOTTOM + 14 - GOAL)));

/* 一个波长 120，画四个：瓶子歪到头时两边也还有水。 */
const wave = (height: number) => `M0 ${height}${Array.from({ length: 4 }, () => `q30 ${-2 * height} 60 0t60 0`).join('')}V260H0Z`;
const still = ref(true);
onMounted(() => { still.value = lessMotion(); });

/* 瓶子跟着手歪，水面慢半拍找平：两条弹簧，停稳就不再跑。 */
const tilt = ref(0);
const slosh = ref(0);
let tiltSpeed = 0;
let sloshSpeed = 0;
let hand = 0;
let raf = 0;
let before = 0;
const tick = (now: number) => {
  const dt = Math.min(2, before ? (now - before) / 16 : 1);
  before = now;
  const was = tilt.value;
  tiltSpeed = (tiltSpeed + (hand - tilt.value) * 0.06 * dt) * 0.76 ** dt;
  tilt.value += tiltSpeed * dt;
  sloshSpeed = (sloshSpeed - slosh.value * 0.02 * dt) * 0.955 ** dt;
  slosh.value = Math.min(24, Math.max(-24, slosh.value + sloshSpeed * dt - (tilt.value - was) * 0.7));
  const moving = Math.abs(hand - tilt.value) + Math.abs(slosh.value) + Math.abs(tiltSpeed) + Math.abs(sloshSpeed) * 4;
  if (moving > 0.08) { raf = requestAnimationFrame(tick); return; }
  tilt.value = hand; slosh.value = 0; raf = 0; before = 0;
};
const wake = () => { if (!raf && !still.value) raf = requestAnimationFrame(tick); };
onBeforeUnmount(() => cancelAnimationFrame(raf));

let grabbed: number | null = null;
const onDown = (event: PointerEvent) => { if (event.button !== 0) return; grabbed = event.clientX; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); };
const onMove = (event: PointerEvent) => { if (grabbed === null) return; hand = Math.min(20, Math.max(-20, (event.clientX - grabbed) / 5)); wake(); };
const onUp = () => { grabbed = null; hand = 0; wake(); };

const drop = ref<HTMLElement | null>(null);
watch(() => props.pour, () => {
  if (still.value) return;
  drop.value?.animate([
    { opacity: 0, transform: 'translateY(-34px)' }, { opacity: 1, offset: 0.25 },
    { opacity: 1, offset: 0.8 }, { opacity: 0, transform: `translateY(${surface.value - 30}px)` },
  ], { duration: 460, easing: 'cubic-bezier(.5, 0, .9, .6)' });
  window.setTimeout(() => { sloshSpeed += 1.5; wake(); }, 380);
});
</script>

<template>
  <div class="bottle" :class="{ still }" role="img" :aria-label="label" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <div class="tilt" :style="{ transform: `rotate(${tilt.toFixed(2)}deg)` }">
      <svg viewBox="0 0 128 226" aria-hidden="true"><path :d="BODY" class="back" /></svg>
      <div class="inside" :style="{ clipPath: `path('${BODY}')` }">
        <div class="water" :style="{ transform: `translateY(${surface.toFixed(2)}px) rotate(${(slosh - tilt * 0.3).toFixed(2)}deg)` }">
          <svg class="far" viewBox="0 0 480 260" aria-hidden="true"><path :d="wave(4)" /></svg>
          <svg class="near" viewBox="0 0 480 260" aria-hidden="true"><path :d="wave(3)" /></svg>
        </div>
      </div>
      <svg viewBox="0 0 128 226" aria-hidden="true">
        <path d="M4 92H124" class="goal" />
        <path d="M14 112Q15 92 30 80M14 126V178" class="shine" />
        <path :d="BODY" class="edge" />
        <rect x="34" y="5" width="60" height="11" rx="5.5" class="cap" />
      </svg>
    </div>
    <span class="mark" aria-hidden="true">{{ goal }}</span>
    <span ref="drop" class="drop"><ObjectArt name="water-drop" :size="34" flat /></span>
  </div>
</template>

<style scoped>
.bottle { position: relative; width: 128px; height: 226px; cursor: grab; touch-action: pan-y; user-select: none; }
.bottle:active { cursor: grabbing; }
.tilt { position: absolute; inset: 0; transform-origin: 50% 100%; }
.tilt > * { position: absolute; inset: 0; width: 128px; height: 226px; overflow: visible; }
.tilt > .inside { overflow: hidden; }
.back { fill: color-mix(in srgb, var(--tone) 9%, var(--mat-card-solid)); }
.edge, .cap { fill: none; stroke: color-mix(in srgb, var(--ink) 20%, var(--mat-card-solid)); stroke-width: 3; }
.cap { fill: var(--mat-card-solid); }
.goal { fill: none; stroke: var(--ink); stroke-width: 1.6; stroke-dasharray: 1 6; stroke-linecap: round; opacity: .55; }
.shine { fill: none; stroke: #fff; stroke-width: 5; stroke-linecap: round; opacity: .4; }
.water { position: absolute; top: 0; left: -56px; width: 240px; height: 260px; transform-origin: 50% 0; }
.water svg { position: absolute; top: -6px; left: 0; width: 480px; height: 260px; }
.far { fill: color-mix(in srgb, var(--tone) 42%, var(--mat-card-solid)); animation: drift 5.2s linear infinite reverse; }
.near { fill: color-mix(in srgb, var(--tone) 74%, var(--mat-card-solid)); animation: drift 3.6s linear infinite; }
.still .water svg { animation: none; }
@keyframes drift { to { transform: translateX(-120px); } }
.mark { position: absolute; top: 81px; left: calc(100% + 8px); color: var(--muted); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; line-height: 22px; white-space: nowrap; }
.drop { position: absolute; top: 0; left: 50%; margin-left: -17px; opacity: 0; pointer-events: none; }
</style>
