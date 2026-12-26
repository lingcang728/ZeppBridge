<script setup lang="ts">
/* 长在小数点上的拉杆：小数点就是它的转轴，绿球往下拉、松手，数字滚一遍。拉得越远滚得越快；没拉过一小截就自己回去，不算数。
   点一下、按 Enter 或空格等于拉到底。球在半程离人最近，所以稍大一点。 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { paced } from '../../lib/motion/timing';
import { tween } from '../../composables/useTween';

defineProps<{ label: string; disabled?: boolean; /** 有些语言的小数点是逗号，转轴下面带一撇。 */ comma?: boolean }>();
const emit = defineEmits<{ pull: [power: number] }>();
/** 画布高 156，和数字那一格一样高；转轴的高度就是小数点的高度。 */
const HIGH = 156, HUB = 107, TOP = 16, TRAVEL = 124, ENOUGH = 0.3;
const k = ref(0);
const held = ref(false);
const ball = computed(() => ({ y: TOP + TRAVEL * k.value, r: 12 + 3 * Math.sin(Math.PI * k.value) }));

let stop = () => {};
let grip: { id: number; y: number; from: number; travel: number; moved: boolean } | null = null;
const go = (to: number, ms: number) => { stop(); stop = tween([k.value], [to], ms, ([value]) => { k.value = value!; }); };
const release = () => {
  const power = k.value;
  if (power > ENOUGH) emit('pull', (power - ENOUGH) / (1 - ENOUGH));
  go(0, paced(420 + 380 * power));
};
let timer = 0;
const pullDown = () => {
  window.clearTimeout(timer);
  go(1, paced(300));
  timer = window.setTimeout(release, paced(260));
};
const down = (event: PointerEvent) => {
  if (event.button !== 0) return;
  stop();
  window.clearTimeout(timer);
  const button = event.currentTarget as HTMLElement;
  button.setPointerCapture(event.pointerId);
  grip = { id: event.pointerId, y: event.clientY, from: k.value, travel: TRAVEL * button.offsetHeight / HIGH, moved: false };
  held.value = true;
};
const move = (event: PointerEvent) => {
  if (grip?.id !== event.pointerId) return;
  const dy = event.clientY - grip.y;
  if (Math.abs(dy) > 4) grip.moved = true;
  if (grip.moved) k.value = Math.min(1, Math.max(0, grip.from + dy / grip.travel));
};
const up = (event: PointerEvent) => {
  if (grip?.id !== event.pointerId) return;
  const { moved } = grip;
  grip = null;
  held.value = false;
  if (moved) release(); else pullDown();
};
const cancel = () => { if (grip) { grip = null; held.value = false; go(0, paced(420)); } };
/** 指针那一路在 pointerup 里走完了，这里只接键盘和读屏。 */
const click = (event: MouseEvent) => { if (event.detail === 0) pullDown(); };
onBeforeUnmount(() => { stop(); window.clearTimeout(timer); });
</script>

<template>
  <button type="button" :class="['age-lever', { held }]" :disabled="disabled" :aria-label="label" :title="label" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @click.stop="click">
    <svg viewBox="0 0 42 156" aria-hidden="true">
      <defs>
        <linearGradient id="lever-rod"><stop offset="0" stop-color="#868b92" /><stop offset=".42" stop-color="#f3f5f6" /><stop offset="1" stop-color="#7c8188" /></linearGradient>
        <radialGradient id="lever-ball" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".72" /><stop offset=".34" stop-color="#fff" stop-opacity=".1" /><stop offset="1" stop-color="#000" stop-opacity=".34" /></radialGradient>
      </defs>
      <rect class="slot" x="18" y="12" width="6" height="132" rx="3" />
      <line class="rod" x1="21" :y1="HUB" x2="21.01" :y2="ball.y" />
      <path v-if="comma" class="hub" :d="`M21 ${HUB}h8.4q0 11-9.4 17l-3-3.4q5-3.6 5-7.6Z`" />
      <circle class="hub" cx="21" :cy="HUB" r="8.4" />
      <circle class="ball" cx="21" :cy="ball.y" :r="ball.r" /><circle cx="21" :cy="ball.y" :r="ball.r" fill="url(#lever-ball)" />
    </svg>
  </button>
</template>

<style scoped>
.age-lever { position: absolute; inset: 0; padding: 0; border: 0; border-radius: .16em; font-size: inherit; background: none; cursor: grab; touch-action: none; user-select: none; transition: opacity 200ms ease; }
.age-lever.held { cursor: grabbing; }
.age-lever:disabled { opacity: .45; cursor: default; }
.age-lever:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
svg { display: block; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.slot { fill: color-mix(in srgb, #000 34%, var(--mat-card-solid)); }
.rod { stroke: url(#lever-rod); stroke-width: 4.4; stroke-linecap: round; }
.hub { fill: var(--ink); }
.ball { fill: var(--accent); }
</style>
