<script setup lang="ts">
/* 裁图：拖四个角或整块，方向键也能挪。裁掉的部分压暗，确认以后才压缩、才离开这一步。 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { CropBox } from '../../../lib/food/photo';
import { useMealText } from './meal.i18n';

const props = defineProps<{ image: ImageBitmap }>();
const box = defineModel<CropBox>({ required: true });
const t = useMealText();
const canvas = ref<HTMLCanvasElement | null>(null);
const frame = ref<HTMLElement | null>(null);
const MIN = 0.08;
type Grip = 'move' | 'nw' | 'ne' | 'sw' | 'se';
const GRIPS = ['nw', 'ne', 'sw', 'se'] as const;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const moved = (from: CropBox, grip: Grip, dx: number, dy: number): CropBox => {
  if (grip === 'move') return { ...from, x: clamp(from.x + dx, 0, 1 - from.w), y: clamp(from.y + dy, 0, 1 - from.h) };
  const right = from.x + from.w, bottom = from.y + from.h;
  const x = grip.endsWith('w') ? clamp(from.x + dx, 0, right - MIN) : from.x;
  const y = grip.startsWith('n') ? clamp(from.y + dy, 0, bottom - MIN) : from.y;
  return {
    x, y,
    w: (grip.endsWith('e') ? clamp(right + dx, x + MIN, 1) : right) - x,
    h: (grip.startsWith('s') ? clamp(bottom + dy, y + MIN, 1) : bottom) - y,
  };
};
let drag: { grip: Grip; x: number; y: number; from: CropBox } | null = null;
const down = (event: PointerEvent, grip: Grip) => {
  if (event.button !== 0) return;
  event.stopPropagation();
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  drag = { grip, x: event.clientX, y: event.clientY, from: { ...box.value } };
};
const move = (event: PointerEvent) => {
  const area = frame.value?.getBoundingClientRect();
  if (!drag || !area) return;
  box.value = moved(drag.from, drag.grip, (event.clientX - drag.x) / area.width, (event.clientY - drag.y) / area.height);
};
const up = () => { drag = null; };
const STEP: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] };
const key = (event: KeyboardEvent, grip: Grip) => {
  const step = STEP[event.key];
  if (!step) return;
  event.preventDefault();
  event.stopPropagation();
  box.value = moved(box.value, grip, ...step);
};
const style = computed(() => ({ left: `${box.value.x * 100}%`, top: `${box.value.y * 100}%`, width: `${box.value.w * 100}%`, height: `${box.value.h * 100}%` }));

onMounted(() => {
  const target = canvas.value;
  if (!target) return;
  const scale = Math.min(1, 1200 / Math.max(props.image.width, props.image.height));
  target.width = Math.max(1, Math.round(props.image.width * scale));
  target.height = Math.max(1, Math.round(props.image.height * scale));
  target.getContext('2d')?.drawImage(props.image, 0, 0, target.width, target.height);
});
onBeforeUnmount(up);
</script>

<template>
  <div ref="frame" class="frame" :style="{ aspectRatio: `${image.width} / ${image.height}` }">
    <canvas ref="canvas"></canvas>
    <div class="shade" aria-hidden="true"><i :style="style"></i></div>
    <div class="box" role="group" tabindex="0" :aria-label="t.cropArea" :style="style" @pointerdown="down($event, 'move')" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key($event, 'move')">
      <span v-for="grip in GRIPS" :key="grip" :class="['grip', grip]" role="button" tabindex="0" :aria-label="t.cropArea" @pointerdown="down($event, grip)" @pointermove.stop="move" @pointerup.stop="up" @pointercancel.stop="up" @keydown="key($event, grip)"></span>
    </div>
  </div>
</template>

<style scoped>
.frame { position: relative; max-width: 100%; max-height: 300px; margin: auto; overflow: hidden; border-radius: var(--radius-sm); touch-action: none; user-select: none; }
canvas { display: block; width: 100%; height: 100%; }
.shade { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.shade i { position: absolute; box-shadow: 0 0 0 2000px rgba(0, 0, 0, .58); }
.box { position: absolute; cursor: move; outline: 1.5px solid #fff; outline-offset: -1.5px; box-shadow: inset 0 0 0 2.5px rgba(0, 0, 0, .35); }
.box:focus-visible { outline: 3px solid var(--focus); }
.grip { position: absolute; width: 32px; height: 32px; filter: drop-shadow(0 0 1.5px rgba(0, 0, 0, .75)); }
.grip::after { content: ''; position: absolute; width: 20px; height: 20px; border: 0 solid #fff; }
.nw { top: 0; left: 0; cursor: nwse-resize; } .nw::after { top: 0; left: 0; border-width: 4px 0 0 4px; }
.ne { top: 0; right: 0; cursor: nesw-resize; } .ne::after { top: 0; right: 0; border-width: 4px 4px 0 0; }
.sw { bottom: 0; left: 0; cursor: nesw-resize; } .sw::after { bottom: 0; left: 0; border-width: 0 0 4px 4px; }
.se { bottom: 0; right: 0; cursor: nwse-resize; } .se::after { bottom: 0; right: 0; border-width: 0 4px 4px 0; }
</style>
