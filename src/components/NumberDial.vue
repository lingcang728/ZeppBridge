<script setup lang="ts">
/* 一个能改的数：按住上下拖、滚轮、方向键都能拨，点一下直接打字。看上去就是一个数字，手一放上去才显出底。
 * 拨的时候一路发 `update:modelValue`；停手（松手、打完字、按完键）再发一次 `commit`，要写库的听这个。 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import RollDigits from './RollDigits.vue';
import { imeBusy } from '../lib/ime';

const props = withDefaults(defineProps<{
  modelValue: number;
  min: number;
  max: number;
  step: number;
  label: string;
  /** 排好版的样子；`modelValue` 是打字时填的数。 */
  text: string;
  /** 打字时允许几位小数。 */
  digits?: number;
}>(), { digits: 0 });
const emit = defineEmits<{ 'update:modelValue': [number]; commit: [number] }>();

const PER_STEP = 9;
const root = ref<HTMLElement | null>(null);
const field = ref<HTMLInputElement | null>(null);
const typing = ref(false);
let value = props.modelValue;
const put = (next: number, snap = true) => {
  const at = snap ? Math.round(next / props.step) * props.step : next;
  value = Math.min(props.max, Math.max(props.min, Number(at.toFixed(Math.max(2, props.digits)))));
  if (value !== props.modelValue) emit('update:modelValue', value);
};
const edit = async () => {
  typing.value = true;
  await nextTick();
  if (field.value) { field.value.value = String(props.modelValue); field.value.focus(); field.value.select(); }
};
const finish = (keep: boolean) => {
  if (!typing.value) return;
  typing.value = false;
  const typed = Number.parseFloat((field.value?.value ?? '').replace(/[,\uFF0C]/, '.'));
  if (keep && Number.isFinite(typed)) { put(Number(typed.toFixed(props.digits)), false); emit('commit', value); }
};

let gesture: { id: number; y: number; from: number; moved: boolean } | null = null;
const down = (event: PointerEvent) => {
  event.stopPropagation();
  if (event.button !== 0 || typing.value) return;
  gesture = { id: event.pointerId, y: event.clientY, from: props.modelValue, moved: false };
  root.value!.setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  const by = gesture.y - event.clientY;
  if (Math.abs(by) > 4) gesture.moved = true;
  if (gesture.moved) put(gesture.from + Math.round(by / PER_STEP) * props.step);
};
const up = (event: PointerEvent) => {
  const done = gesture;
  if (!done || done.id !== event.pointerId) return;
  gesture = null;
  if (done.moved) emit('commit', value);
  else if (event.type === 'pointerup') void edit();
};
let quiet = 0;
/* 拨着拨着这个数自己可能会挪走（饮水目标贴着瓶子，瓶子跟着变大）：鼠标没动，滚轮就一直算它的。 */
let spot: { x: number; y: number } | null = null;
const letGo = () => {
  spot = null;
  window.removeEventListener('wheel', onWheel, true);
  window.removeEventListener('pointermove', strayed, true);
};
const strayed = (event: PointerEvent) => { if (spot && Math.hypot(event.clientX - spot.x, event.clientY - spot.y) > 6) letGo(); };
const onWheel = (event: WheelEvent) => {
  if (typing.value || !event.deltaY) return;
  event.preventDefault();
  event.stopPropagation();
  if (!spot) {
    spot = { x: event.clientX, y: event.clientY };
    window.addEventListener('wheel', onWheel, { passive: false, capture: true });
    window.addEventListener('pointermove', strayed, true);
  }
  put(props.modelValue - Math.sign(event.deltaY) * props.step);
  window.clearTimeout(quiet);
  quiet = window.setTimeout(() => emit('commit', value), 400);
};
const key = (event: KeyboardEvent) => {
  if (typing.value) return;
  const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[event.key];
  if (by) { event.preventDefault(); put(props.modelValue + by * props.step); emit('commit', value); }
  else if (event.key === 'Enter' || /^\d$/.test(event.key)) { event.preventDefault(); void edit().then(() => { if (event.key !== 'Enter' && field.value) field.value.value = event.key; }); }
};
const typed = (event: KeyboardEvent) => {
  event.stopPropagation();
  if (imeBusy(event)) return;
  if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); finish(event.key === 'Enter'); root.value?.focus(); }
};
onMounted(() => root.value?.addEventListener('wheel', onWheel, { passive: false }));
onBeforeUnmount(() => { letGo(); window.clearTimeout(quiet); root.value?.removeEventListener('wheel', onWheel); });
</script>

<template>
  <span ref="root" :class="['number-dial', { typing }]" role="spinbutton" tabindex="0" :aria-label="label" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="modelValue" :aria-valuetext="text"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key">
    <RollDigits :value="text" aria-hidden="true" />
    <input v-if="typing" ref="field" type="text" inputmode="decimal" autocomplete="off" :aria-label="label" @keydown="typed" @blur="finish(true)">
  </span>
</template>

<style scoped>
.number-dial { position: relative; display: inline-block; margin: 0 -8px; padding: 0 8px; border-radius: 12px; outline: none; cursor: ns-resize; touch-action: none; user-select: none; transition: background 200ms ease; }
.number-dial:hover, .number-dial:active { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.number-dial:focus-visible { box-shadow: 0 0 0 2px var(--focus); }
.typing :deep(.roll-digits) { opacity: 0; }
input { position: absolute; inset: 0; width: 100%; height: 100%; min-width: 3ch; padding: 0 8px; border: 0; border-radius: inherit; outline: none; background: color-mix(in srgb, var(--ink) 10%, transparent); color: inherit; font: inherit; font-variant-numeric: tabular-nums; user-select: text; }
</style>
