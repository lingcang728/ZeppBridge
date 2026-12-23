<script setup lang="ts">
/**
 * 会流动的滑杆：左边一段颜色跟着圆钮走，里面有细小的光点往前漂；拖得越快光点越快，停下来慢慢静住。
 *
 * 圆钮不是死跟着指针：它追着指针走，追近一档时被轻轻拽住、离开时又放开，所以一路有快有慢；松手吸到最近一档。
 * 颜色由外面给：`tone(位置)` 返回那一处的 [r, g, b]。整条轨道画在一张画布上，拖动时页面不重排。
 * 减弱动态效果时没有光点和追赶，圆钮直接到位。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import { lessMotion } from '../lib/motion/lessMotion';

const props = withDefaults(defineProps<{
  /** 停在哪一档（0 起）；没选是 null，圆钮在正中、轨道不上色。 */
  modelValue: number | null;
  /** 一共几档。 */
  steps: number;
  tone: (at: number) => readonly [number, number, number];
  label: string;
  valueText: string;
  height?: number;
  disabled?: boolean;
}>(), { height: 44, disabled: false });
const emit = defineEmits<{
  'update:modelValue': [number];
  /** 圆钮此刻在哪（小数），以及是不是正按着。 */
  slide: [at: number, held: boolean];
  clear: [];
}>();

const last = computed(() => props.steps - 1);
const rest = computed(() => props.modelValue ?? last.value / 2);
const track = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const knob = ref<HTMLElement | null>(null);
const near = ref(Math.round(rest.value));

/* ---------- 运动 ---------- */
let at = rest.value;
let goal = rest.value;
let speed = 0;
/** 上了多少颜色（0–1）和光点有多活跃（0–1）。 */
let fill = props.modelValue === null ? 0 : 1;
let energy = 0;
let held = false;
let raf = 0;
let before = 0;
let width = 0;
const sparks = Array.from({ length: 34 }, (_, i) => ({ x: (i * 0.618) % 1, y: 0.16 + ((i * 0.381) % 1) * 0.68, r: 0.5 + ((i * 7) % 5) * 0.22, v: 0.5 + ((i * 3) % 7) / 7, p: i * 1.7 }));

const inset = computed(() => props.height / 2);
const xOf = (value: number) => inset.value + (value / last.value) * Math.max(0, width - inset.value * 2);

const paint = (now: number) => {
  const el = canvas.value, box = knob.value;
  if (!el || !box || !width) return;
  const x = xOf(at), h = props.height, ratio = Math.min(2, window.devicePixelRatio || 1);
  box.style.transform = `translateX(${x - h / 2}px) scaleX(${1 + Math.min(0.16, Math.abs(speed) * 0.012)})`;
  const pen = el.getContext('2d');
  if (!pen) return;
  if (el.width !== Math.round(width * ratio)) { el.width = Math.round(width * ratio); el.height = Math.round(h * ratio); }
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, width, h);
  if (fill <= 0.01) return;
  const end = x + h / 2;
  const [r, g, b] = props.tone(at);
  pen.save();
  pen.globalAlpha = fill;
  pen.beginPath();
  pen.roundRect(0, 0, end, h, h / 2);
  pen.clip();
  const wash = pen.createLinearGradient(0, 0, end, 0);
  wash.addColorStop(0, `rgb(${r * 0.66} ${g * 0.66} ${b * 0.7})`);
  wash.addColorStop(1, `rgb(${r} ${g} ${b})`);
  pen.fillStyle = wash;
  pen.fillRect(0, 0, end, h);
  // 圆钮后面一团亮光，动得越快拖得越长。
  const reach = h * (1.2 + energy * 1.6);
  const glow = pen.createRadialGradient(x, h / 2, 0, x, h / 2, reach);
  glow.addColorStop(0, `rgb(255 255 255 / ${0.2 + energy * 0.26})`);
  glow.addColorStop(1, 'rgb(255 255 255 / 0)');
  pen.fillStyle = glow;
  pen.fillRect(x - reach, 0, reach + h, h);
  pen.fillStyle = '#fff';
  for (const spark of sparks) {
    const sx = spark.x * end, twinkle = 0.55 + 0.45 * Math.sin(now / 420 + spark.p);
    pen.globalAlpha = fill * (0.28 + energy * 0.5) * twinkle * Math.min(1, sx / 14);
    pen.beginPath();
    pen.arc(sx, spark.y * h, spark.r * (1 + energy * 0.5), 0, 7);
    pen.fill();
  }
  pen.restore();
};

const report = () => { near.value = Math.round(at); emit('slide', at, held); };
const tick = (now: number) => {
  const dt = Math.min(0.034, (now - before) / 1000 || 0.016);
  before = now;
  // 弹簧追指针：按着时紧一点，松手后落定的那段软一点，略微冲过头再回来。
  const [stiff, damp] = held ? [420, 34] : [190, 21];
  speed += ((goal - at) * stiff - speed * damp) * dt;
  at += speed * dt;
  const live = Math.min(1, Math.abs(speed) / 6);
  energy = Math.max(live, energy - dt * (held ? 0.35 : 0.55));
  const colored = held || props.modelValue !== null ? 1 : 0;
  fill += (colored - fill) * Math.min(1, dt * 11);
  for (const spark of sparks) spark.x = (spark.x + dt * spark.v * (0.02 + energy * 0.3)) % 1;
  const settled = !held && Math.abs(goal - at) < 0.002 && Math.abs(speed) < 0.02;
  if (settled) { at = goal; speed = 0; }
  paint(now);
  report();
  raf = held || !settled || energy > 0.01 || Math.abs(colored - fill) > 0.01 ? requestAnimationFrame(tick) : 0;
};
const run = () => {
  if (lessMotion() || document.hidden) {
    at = goal; speed = 0; energy = 0; fill = held || props.modelValue !== null ? 1 : 0;
    paint(0); report();
    return;
  }
  if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); }
};
const halt = () => { cancelAnimationFrame(raf); raf = 0; };
watch([rest, () => props.modelValue], () => { if (!held) { goal = rest.value; run(); } });

let sized: ResizeObserver | null = null;
const measure = () => { width = track.value?.clientWidth ?? 0; paint(performance.now()); };
onMounted(() => { measure(); sized = new ResizeObserver(measure); sized.observe(track.value!); });
onActivated(measure);
onDeactivated(halt);
onBeforeUnmount(() => { halt(); sized?.disconnect(); });

/* ---------- 手 ---------- */
/** 离哪一档近就往哪一档靠：档上慢、档间快。 */
const pull = (raw: number) => raw - Math.sin(raw * Math.PI * 2) / (Math.PI * 2) * 0.72;
const raw = (event: PointerEvent) => {
  const box = track.value!.getBoundingClientRect();
  return Math.min(1, Math.max(0, (event.clientX - box.left - inset.value) / (box.width - inset.value * 2))) * last.value;
};
const choose = (value: number) => { goal = value; run(); if (value !== props.modelValue) emit('update:modelValue', value); };
const down = (event: PointerEvent) => {
  // 卡叠、列表行自己也接拖动：在滑杆上按下就只归滑杆。
  event.stopPropagation();
  if (event.button !== 0 || props.disabled) return;
  held = true;
  track.value!.setPointerCapture(event.pointerId);
  goal = pull(raw(event));
  run();
};
const move = (event: PointerEvent) => { if (held) { goal = pull(raw(event)); run(); } };
const up = (event: PointerEvent) => {
  if (!held) return;
  held = false;
  if (event.type === 'pointerup') choose(Math.round(raw(event)));
  else { goal = rest.value; run(); }
};
const key = (event: KeyboardEvent) => {
  if (props.disabled) return;
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); emit('clear'); return; }
  const from = Math.round(rest.value);
  const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: last.value, Enter: from, ' ': from }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  choose(Math.min(last.value, Math.max(0, to)));
};
const dot = (index: number) => `calc(${inset.value}px + (100% - ${inset.value * 2}px) * ${(index / last.value).toFixed(4)})`;
</script>

<template>
  <div ref="track" class="flow-slider" :class="{ disabled }" role="slider" :tabindex="disabled ? -1 : 0" :style="{ '--h': `${height}px` }"
    :aria-label="label" :aria-disabled="disabled || undefined" aria-valuemin="1" :aria-valuemax="steps" :aria-valuenow="near + 1" :aria-valuetext="valueText"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @keydown="key">
    <u v-for="index in steps" :key="index" :style="{ left: dot(index - 1) }" />
    <canvas ref="canvas" aria-hidden="true" />
    <span ref="knob" class="knob"><slot /></span>
  </div>
</template>

<style scoped>
.flow-slider { position: relative; min-width: 0; height: var(--h); border-radius: calc(var(--h) / 2); background: color-mix(in srgb, var(--ink) 8%, transparent); cursor: grab; touch-action: pan-y; user-select: none; }
.flow-slider:active { cursor: grabbing; }
.flow-slider.disabled { cursor: default; }
.flow-slider:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: inherit; pointer-events: none; }
u { position: absolute; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; background: var(--ink); opacity: .24; }
/* 圆钮比轨道高出一圈，像浮在上面。 */
.knob { position: absolute; top: 0; left: 0; display: grid; place-items: center; width: var(--h); height: var(--h); will-change: transform; }
.knob::before { position: absolute; inset: -3px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / .18), 0 4px 12px rgb(0 0 0 / .22); content: ''; transition: scale var(--dur-base) var(--ease-out); }
.flow-slider:active .knob::before { scale: 1.06; }
.knob > :deep(*) { position: relative; }
@media (prefers-reduced-motion: reduce) { .knob::before { transition: none; } }
</style>
