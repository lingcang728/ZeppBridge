<script setup lang="ts">
/* 大数字旁边的拉杆：往下拉、松手，数字滚一遍。拉得越远滚得越快；没拉过一小截就自己回去，不算数。
   点一下、按 Enter 或空格等于拉到底。球在半程离人最近，所以稍大一点。 */
import { computed, onBeforeUnmount, ref } from 'vue';
import { paced } from '../../lib/motion/timing';
import { tween } from '../../composables/useTween';

defineProps<{ label: string; disabled?: boolean }>();
const emit = defineEmits<{ pull: [power: number] }>();
const TOP = 19, TRAVEL = 96, ENOUGH = 0.3;
const k = ref(0);
const held = ref(false);
const ball = computed(() => ({ y: TOP + TRAVEL * k.value, r: 12 + 3 * Math.sin(Math.PI * k.value) }));

let stop = () => {};
let grip: { id: number; y: number; from: number; moved: boolean } | null = null;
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
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  grip = { id: event.pointerId, y: event.clientY, from: k.value, moved: false };
  held.value = true;
};
const move = (event: PointerEvent) => {
  if (grip?.id !== event.pointerId) return;
  const dy = event.clientY - grip.y;
  if (Math.abs(dy) > 4) grip.moved = true;
  if (grip.moved) k.value = Math.min(1, Math.max(0, grip.from + dy / TRAVEL));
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
  <button type="button" :class="['age-lever', { held }]" :disabled="disabled" :aria-label="label" :title="label" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @click="click">
    <svg viewBox="0 0 52 134" aria-hidden="true">
      <defs>
        <linearGradient id="lever-rod"><stop offset="0" stop-color="#868b92" /><stop offset=".42" stop-color="#f3f5f6" /><stop offset="1" stop-color="#7c8188" /></linearGradient>
        <radialGradient id="lever-ball" cx=".36" cy=".3" r=".78"><stop offset="0" stop-color="#fff" stop-opacity=".72" /><stop offset=".34" stop-color="#fff" stop-opacity=".1" /><stop offset="1" stop-color="#000" stop-opacity=".34" /></radialGradient>
      </defs>
      <rect class="plate" x="13" y="26" width="26" height="82" rx="13" />
      <rect class="slot" x="22" y="35" width="8" height="64" rx="4" />
      <line class="rod" x1="26" y1="67" x2="26.01" :y2="ball.y" />
      <circle class="hub" cx="26" cy="67" r="6.5" />
      <circle class="ball" cx="26" :cy="ball.y" :r="ball.r" /><circle cx="26" :cy="ball.y" :r="ball.r" fill="url(#lever-ball)" />
    </svg>
  </button>
</template>

<style scoped>
.age-lever { width: 52px; height: 134px; flex: none; padding: 0; border: 0; border-radius: 26px; background: none; cursor: grab; touch-action: none; user-select: none; transition: opacity 200ms ease; }
.age-lever.held { cursor: grabbing; }
.age-lever:disabled { opacity: .45; cursor: default; }
.age-lever:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
svg { display: block; overflow: visible; pointer-events: none; }
.plate { fill: color-mix(in srgb, var(--ink) 7%, var(--mat-card-solid)); stroke: color-mix(in srgb, var(--ink) 12%, transparent); }
.slot { fill: color-mix(in srgb, #000 34%, var(--mat-card-solid)); }
.rod { stroke: url(#lever-rod); stroke-width: 6; stroke-linecap: round; }
.hub { fill: url(#lever-rod); stroke: rgb(0 0 0 / .22); }
.ball { fill: var(--accent); }
</style>
