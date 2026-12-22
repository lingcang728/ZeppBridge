<script setup lang="ts">
/* 经期的日子尺：一天一根，经期那几天高、下一次大概的那几天是浅的。左右拖，正中那根就是看着的那天。
 * 尺子在动，正中的指针不动；松手带着惯性滑一段，停在整天上。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createGlide } from '../../../lib/wheel/glide';
import { newWheelAccel, wheelSteps } from '../../../lib/wheel/momentum';
import { lessMotion } from '../../../lib/motion/lessMotion';

export interface RulerDay { date: string; on: boolean; likely: boolean; label: string }
const props = defineProps<{ days: readonly RulerDay[]; modelValue: string; today: string; label: string; valueText: string }>();
const emit = defineEmits<{ 'update:modelValue': [date: string] }>();

const STEP = 18;
const root = ref<HTMLElement | null>(null);
const indexOf = (date: string) => { const at = props.days.findIndex((day) => day.date === date); return at < 0 ? props.days.length - 1 : at; };
const pos = ref(indexOf(props.modelValue));
const last = () => props.days.length - 1;
const say = (index: number) => { const day = props.days[Math.min(last(), Math.max(0, Math.round(index)))]; if (day && day.date !== props.modelValue) emit('update:modelValue', day.date); };
const glide = createGlide({ read: () => pos.value, write: (value) => { pos.value = value; if (gesture || glide.running) say(value); }, last, settle: () => undefined, reduced: lessMotion });

let gesture: { id: number; x: number; start: number; moved: boolean; caught: boolean } | null = null;
const onDown = (event: PointerEvent) => {
  if (event.button !== 0) return;
  gesture = { id: event.pointerId, x: event.clientX, start: pos.value, moved: false, caught: glide.running };
  glide.grab();
  root.value?.setPointerCapture(event.pointerId);
};
const onMove = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (!gesture.moved) { if (Math.abs(event.clientX - gesture.x) < 4) return; gesture.moved = true; gesture.x = event.clientX; }
  const raw = gesture.start - (event.clientX - gesture.x) / STEP;
  glide.drag(raw < 0 ? raw / 3 : raw > last() ? last() + (raw - last()) / 3 : raw, event.timeStamp);
};
const onUp = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  if (event.type !== 'pointerup' || (!g.moved && g.caught)) { glide.to(pos.value); return; }
  if (g.moved) { glide.release(event.timeStamp); return; }
  const box = root.value!.getBoundingClientRect();
  glide.to(pos.value + Math.round((event.clientX - box.left - box.width / 2) / STEP));
};
const onKey = (event: KeyboardEvent) => {
  const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -7, PageDown: 7 }[event.key];
  if (step === undefined) return;
  event.preventDefault();
  glide.to(glide.target + step);
};
const accel = newWheelAccel();
const onWheel = (event: WheelEvent) => {
  event.preventDefault();
  const steps = wheelSteps(accel, event.deltaX || event.deltaY, event.deltaMode, event.timeStamp);
  if (steps) glide.to(glide.target + steps);
};
onMounted(() => root.value?.addEventListener('wheel', onWheel, { passive: false }));
onBeforeUnmount(() => { glide.stop(); root.value?.removeEventListener('wheel', onWheel); });
watch(() => props.modelValue, (date) => { if (!gesture && !glide.running && indexOf(date) !== Math.round(pos.value)) glide.to(indexOf(date)); });

const near = computed(() => Math.round(pos.value));
</script>

<template>
  <div ref="root" class="ruler" role="slider" tabindex="0" :aria-label="label" :aria-valuemin="0" :aria-valuemax="days.length - 1" :aria-valuenow="near" :aria-valuetext="valueText"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp" @keydown="onKey">
    <div class="band" aria-hidden="true" :style="{ transform: `translateX(${(-(pos + .5) * STEP).toFixed(2)}px)` }">
      <span v-for="(day, index) in days" :key="day.date" :class="{ on: day.on, likely: day.likely && !day.on, now: day.date === today, near: index === near, late: day.date > today }">
        <i /><em v-if="day.label">{{ day.label }}</em>
      </span>
    </div>
    <b class="needle" aria-hidden="true" />
  </div>
</template>

<style scoped>
.ruler { position: relative; height: 124px; overflow: hidden; border-radius: 22px; outline: none; cursor: grab; touch-action: pan-y; user-select: none;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent); mask-image: linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent); }
.ruler:active { cursor: grabbing; }
.ruler:focus-visible .needle { outline: 2px solid var(--focus); outline-offset: 3px; }
.band { position: absolute; top: 0; bottom: 0; left: 50%; display: flex; will-change: transform; }
.band span { position: relative; flex: none; width: 18px; }
.band i { position: absolute; bottom: 30px; left: 4px; width: 10px; height: 26px; border-radius: 5px; background: color-mix(in srgb, var(--ink) 20%, transparent); transform-origin: 50% 100%; transition: scale 180ms ease; }
.band .late i { background: color-mix(in srgb, var(--ink) 10%, transparent); }
.band .on i { height: 74px; background: var(--tone); }
.band .likely i { height: 52px; background: color-mix(in srgb, var(--tone) 42%, transparent); }
.band .near i { scale: 1.35 1.12; }
.band .now::after { content: ''; position: absolute; bottom: 19px; left: 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--ink); }
.band em { position: absolute; bottom: 0; left: 4px; color: var(--muted); font-size: var(--fs-xs); font-style: normal; font-variant-numeric: tabular-nums; white-space: nowrap; }
.needle { position: absolute; top: 0; left: 50%; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: var(--ink); }
@media (prefers-reduced-motion: reduce) { .band i { transition: none; } }
</style>
