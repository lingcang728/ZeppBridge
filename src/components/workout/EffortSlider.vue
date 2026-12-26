<script setup lang="ts">
/**
 * 用力程度 1–10：一条带刻度的凹槽，圆钮整个待在槽里，所有动静都不出槽。
 * 指针放上去不动；按下圆钮滑过去，拖着时每过一档数字换一个，松手吸到最近一档才算打了分。
 * 词（轻松 / 吃力 / 极限）固定在标题行右边，只淡入淡出。
 * 打过分以后：点「手表记的 N」回到手表那一档；没有手表分时再点一下圆钮清掉（键盘是 Delete）。
 */
import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useFeelText } from './feel.i18n';
import { resolvedTheme } from '../../composables/useTheme';
import { hrZoneColor } from '../../lib/metricTone';
import { createSpring } from '../../lib/motion/spring';

const props = defineProps<{ modelValue: number | null; watchValue: number | null }>();
const emit = defineEmits<{ 'update:modelValue': [number | null] }>();
const t = useFeelText();

const LAST = 9;
const THUMB = 32;
const PAD = 4;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const track = ref<HTMLElement | null>(null);
const room = ref(0);
const held = ref(false);
const resting = () => props.modelValue ?? (props.watchValue === null ? null : clamp(Math.round(props.watchValue), 1, 10));
/** 圆钮此刻在第几档（小数，0 起）。 */
const level = ref((resting() ?? 1) - 1);
const spring = createSpring((resting() ?? 1) - 1, (x) => { level.value = x; }, 260, 32);
const near = computed(() => clamp(Math.round(level.value), 0, LAST));
const picked = computed(() => held.value || props.modelValue !== null);
const left = computed(() => (clamp(level.value, 0, LAST) / LAST) * room.value);

/* 颜色就用心率区间那五档，和同一页的「各区间时长」一套。 */
const zones = computed(() => [1, 2, 3, 4, 5].map((zone) => hrZoneColor(zone, resolvedTheme.value)));
const ramp = computed(() => `linear-gradient(90deg, ${zones.value.join(', ')})`);
const tone = computed(() => {
  const at = Math.min(3.999, (clamp(level.value, 0, LAST) / LAST) * 4);
  return `color-mix(in srgb, ${zones.value[Math.floor(at) + 1]} ${((at % 1) * 100).toFixed(1)}%, ${zones.value[Math.floor(at)]})`;
});
const words = computed(() => [
  { text: t.value.rpeEasy, on: near.value < 3 }, { text: t.value.rpeHard, on: near.value >= 3 && near.value < 7 }, { text: t.value.rpeMax, on: near.value >= 7 },
]);

const choose = (index: number) => {
  spring.feel(260, 32);
  spring.go(index);
  if (index + 1 !== props.modelValue) emit('update:modelValue', index + 1);
};
const clear = () => emit('update:modelValue', null);
watch(() => [props.modelValue, props.watchValue], () => {
  if (held.value) return;
  spring.feel(260, 32);
  spring.go((resting() ?? 1) - 1);
});

let grip: { id: number; x: number; moved: boolean; onThumb: boolean } | null = null;
const follow = (event: PointerEvent) => {
  const box = track.value!.getBoundingClientRect();
  // 界面整体缩放时，屏幕上的一像素不等于布局里的一像素。
  const x = (event.clientX - box.left) * (track.value!.offsetWidth / box.width) - PAD - THUMB / 2;
  held.value = true;
  spring.feel(900, 60);
  spring.go(clamp(x / Math.max(1, room.value), 0, 1) * LAST);
};
const down = (event: PointerEvent) => {
  if (event.button !== 0) return;
  const onThumb = Boolean((event.target as Element).closest('.thumb'));
  grip = { id: event.pointerId, x: event.clientX, moved: !onThumb, onThumb };
  track.value!.setPointerCapture(event.pointerId);
  if (!onThumb) follow(event);
};
const move = (event: PointerEvent) => {
  if (!grip || grip.id !== event.pointerId) return;
  if (!grip.moved && Math.abs(event.clientX - grip.x) < 5) return;
  grip.moved = true;
  follow(event);
};
const up = (event: PointerEvent) => {
  const done = grip;
  if (!done || done.id !== event.pointerId) return;
  grip = null;
  held.value = false;
  if (event.type !== 'pointerup') { spring.go((resting() ?? 1) - 1); return; }
  if (done.moved) choose(clamp(Math.round(spring.to), 0, LAST));
  else if (props.modelValue === null) choose(near.value);
  else if (props.watchValue === null) clear();
};
const key = (event: KeyboardEvent) => {
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); clear(); return; }
  const from = (resting() ?? 5) - 1;
  const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: LAST, Enter: from, ' ': from }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  choose(clamp(to, 0, LAST));
};

const measure = () => { room.value = Math.max(0, (track.value?.clientWidth ?? 0) - THUMB - PAD * 2); };
let sized: ResizeObserver | null = null;
onMounted(() => { measure(); sized = new ResizeObserver(measure); sized.observe(track.value!); });
onActivated(measure);
onBeforeUnmount(() => { spring.stop(); sized?.disconnect(); });
</script>

<template>
  <div :class="['effort', { picked, held }]" :style="{ '--tone': tone }">
    <div class="head">
      <span>{{ t.rpe }}</span>
      <button v-if="watchValue !== null" type="button" class="watch-tag" :disabled="modelValue === null" @click="clear">{{ t.watchRpe(watchValue) }}</button>
      <!-- 三个词叠在同一格里：换哪个都不改宽度。 -->
      <p class="word" aria-hidden="true"><b v-for="word in words" :key="word.text" :class="{ on: picked && word.on }">{{ word.text }}</b></p>
    </div>
    <div ref="track" class="track" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
      <span class="fill" aria-hidden="true" :style="{ background: ramp, clipPath: `inset(0 ${(room - left).toFixed(1)}px 0 0 round 999px)` }" />
      <s v-for="index in 10" :key="index" aria-hidden="true" :class="{ passed: picked && index - 1 < level }" :style="{ left: `${PAD + THUMB / 2 + ((index - 1) / LAST) * room}px`, opacity: Math.min(1, Math.max(0, Math.abs(level - index + 1) * 2.4 - 1)) }">{{ index }}</s>
      <span class="thumb" role="slider" tabindex="0" :aria-label="t.rpe" aria-valuemin="1" aria-valuemax="10" :aria-valuenow="near + 1" :aria-valuetext="picked ? `${near + 1} ${words.find((word) => word.on)?.text}` : '—'"
        :style="{ transform: `translateX(${left.toFixed(1)}px)` }" @keydown="key">{{ near + 1 }}</span>
    </div>
  </div>
</template>

<style scoped>
.effort { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; max-width: 720px; }
.head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 28px; color: var(--ink); font-size: var(--fs-sm); font-weight: 650; }
.watch-tag { min-height: 24px; padding: 0 9px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--muted); font: inherit; font-size: var(--fs-2xs); font-weight: 600; white-space: nowrap; cursor: pointer; transition: background .16s ease, color .16s ease; }
.watch-tag:disabled { background: color-mix(in srgb, var(--brand) 14%, transparent); color: var(--brand); cursor: default; }
.watch-tag:hover:not(:disabled) { background: color-mix(in srgb, var(--ink) 14%, transparent); color: var(--ink); }
.watch-tag:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.word { display: grid; justify-items: end; margin: 0 0 0 auto; }
.word b { grid-area: 1 / 1; color: color-mix(in srgb, var(--tone) 62%, var(--ink)); font-size: var(--fs-md); font-weight: 700; opacity: 0; transition: opacity 180ms ease; }
.word b.on { opacity: 1; }
.track { position: relative; height: 40px; border-radius: 999px; background: var(--cap-track); box-shadow: var(--cap-track-shadow); cursor: pointer; touch-action: pan-y; user-select: none; }
.fill { position: absolute; inset: 0; border-radius: inherit; opacity: 0; transition: opacity 260ms ease; }
.picked .fill { opacity: .55; }
s { position: absolute; top: 50%; translate: -50% -50%; color: var(--subtle); font-family: var(--font-num); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; font-weight: 600; text-decoration: none; pointer-events: none; transition: color 200ms ease; }
s.passed { color: var(--ink); }
.thumb { position: absolute; top: 4px; left: 4px; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 22%, var(--mat-card-solid)); box-shadow: inset 0 1px 0 rgb(255 255 255 / .3), 0 1px 4px rgb(0 0 0 / .3);
  color: var(--ink); font-family: var(--font-num); font-size: var(--fs-md); font-variant-numeric: tabular-nums; font-weight: 750; outline: none; cursor: grab; touch-action: none; transition: background-color 220ms ease, color 220ms ease; }
.picked .thumb { background: var(--tone); color: #15181d; }
.held .thumb { cursor: grabbing; transition: none; }
.thumb:focus-visible { box-shadow: 0 0 0 2px var(--focus); }
@media (prefers-reduced-motion: reduce) { .word b, .fill, s, .thumb { transition: none; } }
</style>
