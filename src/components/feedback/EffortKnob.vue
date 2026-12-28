<script setup lang="ts">
/**
 * 练完有多累：一只金属旋钮，左边轻、右边狠。抓着转，外圈的刻度跟着从绿亮到红；松手停在最近的一档。
 * 点一下外圈或旋钮上的某个方向，就转到那里。没选时底下写两头是什么，转起来换成这一档的名字。方向键也能改。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { createSpring } from '../../lib/motion/spring';

const props = defineProps<{
  /** 第几档（0 起）；没选是 null。 */
  modelValue: number | null;
  names: readonly string[];
  label: string;
  tones: readonly (readonly [number, number, number])[];
}>();
const emit = defineEmits<{ 'update:modelValue': [number] }>();

/** 刻度从左下（−135°）到右下（+135°）。 */
const SWEEP = 270;
const TICKS = 41;
const last = computed(() => props.names.length - 1);
const held = ref(false);
const near = ref(0);
const at = computed(() => (held.value || props.modelValue !== null ? near.value : null));
const mix = (place: number) => {
  const spot = place * (props.tones.length - 1), i = Math.min(props.tones.length - 2, Math.floor(spot));
  return `rgb(${props.tones[i]!.map((v, k) => Math.round(v + (props.tones[i + 1]![k]! - v) * (spot - i))).join(' ')})`;
};
const ticks = computed(() => Array.from({ length: TICKS }, (_, i) => ({ turn: -SWEEP / 2 + (i * SWEEP) / (TICKS - 1), color: mix(i / (TICKS - 1)), long: i % 10 === 0 })));

const dial = ref<HTMLElement | null>(null);
const mark = ref<HTMLElement | null>(null);
const ring = ref<SVGGElement | null>(null);
const pose = (deg: number) => {
  near.value = Math.min(last.value, Math.max(0, Math.round((deg / SWEEP) * last.value)));
  if (mark.value) mark.value.style.transform = `rotate(${(deg - SWEEP / 2).toFixed(2)}deg)`;
  const lit = at.value === null ? -1 : (deg / SWEEP) * (TICKS - 1) + 0.1;
  ring.value?.querySelectorAll('line').forEach((line, i) => line.classList.toggle('on', i <= lit));
};
const degOf = (value: number | null) => (value === null ? 0 : (value / last.value) * SWEEP);
const spin = createSpring(degOf(props.modelValue), pose, 170, 21);

const choose = (value: number) => { emit('update:modelValue', value); spin.feel(170, 21); spin.go(degOf(value)); };
watch(() => props.modelValue, (value) => { if (!held.value) spin.go(degOf(value)); });
watch(at, () => pose(spin.x));

/** 指针相对旋钮中心的方向：正上方 0°，顺时针为正，−180…180。 */
const aim = (event: PointerEvent) => {
  const box = dial.value!.getBoundingClientRect();
  return (Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180) / Math.PI;
};
const clamp = (deg: number) => Math.min(SWEEP, Math.max(0, deg));
let pointer: number | null = null;
let before = 0;
let turned = 0;
let from = { x: 0, y: 0 };
let moved = false;
const down = (event: PointerEvent) => {
  // 卡叠自己也接拖动：在这里按下就只归它。
  event.stopPropagation();
  if (event.button !== 0) return;
  pointer = event.pointerId;
  dial.value!.setPointerCapture(event.pointerId);
  before = aim(event);
  from = { x: event.clientX, y: event.clientY };
  turned = spin.x;
  moved = false;
};
const move = (event: PointerEvent) => {
  if (event.pointerId !== pointer) return;
  if (!moved && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 4) return;
  if (!moved) { moved = true; held.value = true; spin.feel(900, 58); }
  const now = aim(event);
  let step = now - before;
  step -= Math.round(step / 360) * 360;
  before = now;
  turned = clamp(turned + step);
  spin.go(turned);
};
const up = (event: PointerEvent) => {
  if (event.pointerId !== pointer) return;
  pointer = null;
  held.value = false;
  if (event.type !== 'pointerup') spin.go(degOf(props.modelValue));
  else choose(Math.round(((moved ? turned : clamp(aim(event) + SWEEP / 2)) / SWEEP) * last.value));
};
const key = (event: KeyboardEvent) => {
  const now = props.modelValue ?? Math.floor(last.value / 2);
  const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last.value, Enter: now, ' ': now }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  choose(Math.min(last.value, Math.max(0, to)));
};

onMounted(() => pose(spin.x));
onActivated(() => { spin.set(degOf(props.modelValue)); });
onDeactivated(() => spin.stop());
onBeforeUnmount(() => spin.stop());
</script>

<template>
  <div :class="['effort', { picked: at !== null, held }]" :style="{ '--c': mix(near / last) }">
    <div ref="dial" class="dial" role="slider" tabindex="0" :aria-label="label" aria-valuemin="1" :aria-valuemax="names.length"
      :aria-valuenow="at === null ? undefined : at + 1" :aria-valuetext="at === null ? '—' : names[at]"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key">
      <svg viewBox="-86 -86 172 172" aria-hidden="true"><g ref="ring"><line v-for="(tick, i) in ticks" :key="i" y1="-83" :y2="tick.long ? -73 : -76" :transform="`rotate(${tick.turn})`" :style="{ '--t': tick.color }" /></g></svg>
      <span class="face" aria-hidden="true"><i ref="mark" /></span>
    </div>
    <p class="says" aria-hidden="true">
      <span class="ends"><small>{{ names[0] }}</small><small>{{ names[last] }}</small></span>
      <b v-for="(name, index) in names" :key="index" :class="{ on: at === index }">{{ name }}</b>
    </p>
  </div>
</template>

<style scoped>
.effort { position: relative; display: grid; justify-items: center; width: 176px; padding: 7px 10px 6px; border-radius: 20px; background: color-mix(in srgb, var(--ink) 4.5%, transparent); }
.dial { position: relative; width: 118px; height: 118px; border-radius: 50%; outline: none; cursor: grab; touch-action: none; user-select: none; }
.held .dial { cursor: grabbing; }
svg { position: absolute; inset: 0; width: 100%; height: 100%; }
line { stroke: color-mix(in srgb, var(--ink) 17%, transparent); stroke-width: 2.8px; stroke-linecap: round; transition: stroke 140ms ease; }
line.on { stroke: var(--t); }
/* 拉丝金属面：深浅色都是同一只旋钮，只换投影。 */
.face { position: absolute; inset: 19px; border-radius: 50%;
  background: conic-gradient(#e4e6e8, #a9adb2 12%, #f6f7f8 25%, #abafb4 37%, #dfe1e3 50%, #a6aaaf 62%, #f6f7f8 75%, #abafb4 88%, #e4e6e8);
  box-shadow: 0 12px 18px -9px rgb(0 0 0 / .5), 0 2px 4px rgb(0 0 0 / .16), inset 0 0 0 4px rgb(255 255 255 / .55), inset 0 0 0 5px rgb(0 0 0 / .08); }
.dial:focus-visible .face { outline: 2px solid var(--focus); outline-offset: 3px; }
.face i { position: absolute; inset: 0; }
.face i::before { content: ""; position: absolute; top: 9px; left: 50%; width: 6px; height: 17px; margin-left: -3px; border-radius: 3px; background: #83888e; transition: background 200ms ease; }
.picked .face i::before { background: #e8632b; }
/* 两头的名字和这一档的名字叠在同一格里，换谁都不改高度。 */
.says { display: grid; width: 100%; margin: -10px 0 0; }
.says > * { grid-area: 1 / 1; align-self: end; transition: opacity 180ms ease; }
.ends { display: flex; justify-content: space-between; gap: 12px; color: var(--muted); font-size: var(--fs-xs); font-weight: 600; line-height: 1.5; }
.ends small { font: inherit; }
/* 日语两头各五个字，刚好差一点放不下：中间少留点空，不把最后一个字甩到下一行。 */
.ends:lang(ja) { gap: 2px; }
.ends small:last-child { text-align: end; }
.picked .ends { opacity: 0; }
.says b { justify-self: center; color: color-mix(in srgb, var(--c) 58%, var(--ink)); font-size: var(--fs-lg); font-weight: 700; line-height: 1.3; opacity: 0; white-space: nowrap; }
.says b.on { opacity: 1; }
@media (prefers-reduced-motion: reduce) { line, .face i::before, .says > * { transition: none; } }
</style>
