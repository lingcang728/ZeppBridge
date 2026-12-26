<script setup lang="ts">
/**
 * 心情：按住脸往右拖，表情、颜色、名字跟着手一路变，松手吸到最近一档才算选上。
 * 全站问「感觉怎么样」的地方都是它：今天的心情、醒来的感觉。
 *
 * 手上的反馈：脸往前倾、眼睛看着去的方向，每过一档颠一下，经过的地方跟着染上此刻的颜色（只有一个颜色，不铺五色）；
 * 松手落定时按心情各有一个小动作（很好蹦两下、一般晃一晃、很差缩一下），从脸后面荡开一圈同色的环。
 * 给了默认插槽（旁边要放备注框）时，平时只露一张脸，轨道拖起来才从脸后面伸出去，选完收回。
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, useSlots, watch } from 'vue';
import Icon from '../Icon.vue';
import MoodFace from './MoodFace.vue';
import { moodTone } from './journalCodes';
import { useSleepJournalText } from './sleepJournal.i18n';
import { lessMotion } from '../../lib/motion/lessMotion';
import { createSpring } from '../../lib/motion/spring';
import { paced } from '../../lib/motion/timing';

const props = withDefaults(defineProps<{
  /** 第几档（0 起）；没选是 null。 */
  modelValue: number | null;
  names: readonly string[];
  label: string;
  size: number;
  compact?: boolean;
  disabled?: boolean;
  /** 选过还能不能清掉。 */
  clearable?: boolean;
}>(), { compact: false, disabled: false, clearable: true });
const emit = defineEmits<{ 'update:modelValue': [number | null] }>();
const t = useSleepJournalText();
const slots = useSlots();
const tucked = computed(() => Boolean(slots.default));

const last = computed(() => props.names.length - 1);
const lane = ref<HTMLElement | null>(null);
const face = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const wash = ref<HTMLElement | null>(null);
/** 脸此刻在第几档（小数）；眼睛往哪边看（-1 – 1）。 */
const level = ref(props.modelValue ?? last.value / 2);
const look = ref(0);
const held = ref(false);
const open = ref(false);
const picked = computed(() => held.value || props.modelValue !== null);
const near = computed(() => Math.min(last.value, Math.max(0, Math.round(level.value))));
const color = computed(() => `rgb(${moodTone(level.value).join(' ')})`);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** 挨着的几档可以是同一个名字，过档时不重复滚一遍。 */
const says = computed(() => props.names.reduce<{ name: string; from: number; to: number }[]>((list, name, index) => {
  const held = list[list.length - 1];
  if (held?.name === name) held.to = index; else list.push({ name, from: index, to: index });
  return list;
}, []));

/* ---------- 位置 ---------- */
const room = ref(0);
/** 名字和颜色此刻跟着位置走；收回那段路上只挪位置，表情不变。 */
let live = !tucked.value;
let landing = false;
const placeOf = (picked: number | null) => (picked === null ? 0 : (picked / last.value) * room.value);
/** 松手后落到那一档 / 收回左边：收回更松一点。 */
const SETTLE = [190, 21] as const;
const RETURN = [150, 21] as const;
const hop = createSpring(0, () => pose(), 430, 17);
const slide = createSpring(0, (x, v) => {
  if (live && picked.value && room.value) {
    const before = near.value;
    level.value = clamp((x / room.value) * last.value, 0, last.value);
    if (held.value && near.value !== before) hop.go(0, -230);
  }
  look.value = Math.abs(v) < 4 ? 0 : clamp(v / 420, -1, 1);
  pose();
  if (landing && Math.abs(slide.to - x) < 3) { landing = false; react(); }
}, SETTLE[0], SETTLE[1]);
function pose() {
  if (!face.value || !body.value || !wash.value) return;
  const { x, v } = slide;
  const speed = Math.min(0.13, Math.abs(v) / 7000);
  face.value.style.transform = `translateX(${x.toFixed(2)}px)`;
  body.value.style.transform = `translateY(${hop.x.toFixed(2)}px) rotate(${clamp(v / 64, -17, 17).toFixed(2)}deg) scale(${(1 + speed).toFixed(3)}, ${(1 - speed * 0.7).toFixed(3)})`;
  wash.value.style.clipPath = `inset(0 calc(100% - ${(x + props.size).toFixed(1)}px) 0 0 round ${props.size / 2}px)`;
}

/* ---------- 落定时的小动作 ---------- */
const GESTURES: Keyframe[][] = [
  [{ translate: '0' }, { translate: '-4px 2px' }, { translate: '4px 3px' }, { translate: '-3px 3px' }, { translate: '2px 2px' }, { translate: '0' }],
  [{ translate: '0', rotate: '0deg' }, { translate: '0 4px', rotate: '-9deg' }, { translate: '0 4px', rotate: '-9deg' }, { translate: '0', rotate: '0deg' }],
  [{ rotate: '0deg' }, { rotate: '-11deg' }, { rotate: '9deg' }, { rotate: '-4deg' }, { rotate: '0deg' }],
  [{ translate: '0', scale: '1 1' }, { translate: '0', scale: '1.08 .92' }, { translate: '0 -10px', scale: '.97 1.04' }, { translate: '0', scale: '1.04 .96' }, { translate: '0', scale: '1 1' }],
  [{ translate: '0', scale: '1 1' }, { translate: '0', scale: '1.12 .88' }, { translate: '0 -17px', scale: '.95 1.07' }, { translate: '0', scale: '1.09 .91' }, { translate: '0 -8px', scale: '.98 1.03' }, { translate: '0', scale: '1 1' }],
];
const react = () => {
  if (lessMotion() || !body.value || !face.value) return;
  const mood = Math.round((near.value / last.value) * 4);
  body.value.animate(GESTURES[mood]!, { duration: paced([420, 760, 620, 480, 700][mood]!), easing: 'ease-in-out' });
  const spark = (css: string, frames: Keyframe[], ms: number, delay = 0) => {
    const el = document.createElement('span');
    el.style.cssText = `position:absolute;left:50%;top:50%;border-radius:50%;pointer-events:none;${css}`;
    face.value!.prepend(el);
    const drop = () => el.remove();
    el.animate(frames, { duration: paced(ms), delay, easing: 'cubic-bezier(.16, .7, .3, 1)', fill: 'both' }).finished.then(drop, drop);
  };
  const { size } = props;
  spark(`width:${size}px;height:${size}px;margin:${-size / 2}px;box-shadow:inset 0 0 0 2.5px ${color.value}`, [{ scale: '.8', opacity: 0.85 }, { scale: '1.75', opacity: 0 }], 620);
  const count = [0, 0, 0, 6, 10][mood]!;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + 0.4;
    const reach = size * (0.78 + (i % 3) * 0.16);
    const dot = size * (0.07 + (i % 2) * 0.04);
    const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach * 0.8];
    spark(`width:${dot}px;height:${dot}px;margin:${-dot / 2}px;background:${color.value}`,
      [{ transform: 'translate(0, 0) scale(.4)', opacity: 1 }, { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: 0.6 }, { transform: `translate(${x * 1.12}px, ${y * 1.12 + 6}px) scale(.2)`, opacity: 0 }], 760, 70);
  }
};

/* ---------- 展开和收回 ---------- */
let idle = 0;
const tuck = () => {
  window.clearTimeout(idle);
  if (!tucked.value || !open.value) return;
  live = false;
  open.value = false;
  slide.feel(...RETURN);
  slide.go(0);
};
const stretch = () => { window.clearTimeout(idle); open.value = true; };
const away = (event: PointerEvent) => { if (open.value && !(event.target as Node | null)?.parentElement?.closest('.mood-slider')) tuck(); };
const choose = (value: number) => {
  live = true;
  slide.feel(...SETTLE);
  landing = true;
  if (value !== props.modelValue) emit('update:modelValue', value);
  slide.go(placeOf(value));
  if (tucked.value) { window.clearTimeout(idle); idle = window.setTimeout(tuck, paced(1100)); }
};
const clear = () => { emit('update:modelValue', null); if (tucked.value) tuck(); };
watch(() => props.modelValue, (value) => {
  if (held.value || landing) return;
  if (tucked.value) { if (!open.value) level.value = value ?? last.value / 2; return; }
  slide.feel(...SETTLE);
  if (value === null) level.value = last.value / 2;
  slide.go(placeOf(value));
});

/* ---------- 手 ---------- */
let gesture: { id: number; x: number; moved: boolean; onFace: boolean } | null = null;
const follow = (event: PointerEvent) => {
  const box = lane.value!.getBoundingClientRect();
  live = true;
  held.value = true;
  slide.feel(760, 50);
  // 界面整体缩放时，屏幕上的一像素不等于布局里的一像素。
  slide.go(clamp((event.clientX - box.left) * (lane.value!.offsetWidth / box.width) - props.size / 2, 0, room.value));
};
const down = (event: PointerEvent) => {
  // 卡叠、列表行自己也接拖动：在这里按下就只归它。
  event.stopPropagation();
  if (event.button !== 0 || props.disabled) return;
  const onFace = Boolean(face.value?.contains(event.target as Node));
  if (tucked.value && !open.value && !onFace) return;
  gesture = { id: event.pointerId, x: event.clientX, moved: !onFace, onFace };
  lane.value!.setPointerCapture(event.pointerId);
  window.clearTimeout(idle);
  if (!onFace) follow(event);
};
const move = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (!gesture.moved) {
    if (Math.abs(event.clientX - gesture.x) < 5) return;
    gesture.moved = true;
    if (tucked.value) stretch();
  }
  follow(event);
};
const up = (event: PointerEvent) => {
  const done = gesture;
  if (!done || done.id !== event.pointerId) return;
  gesture = null;
  const was = held.value;
  held.value = false;
  if (done.moved && was && event.type === 'pointerup') { choose(clamp(Math.round((slide.to / Math.max(1, room.value)) * last.value), 0, last.value)); return; }
  if (was) { slide.feel(...SETTLE); slide.go(tucked.value && !open.value ? 0 : placeOf(props.modelValue)); return; }
  // 点一下脸：收着的展开给人看有哪几档，开着的收回。
  if (!tucked.value) { react(); return; }
  if (open.value) { tuck(); return; }
  stretch();
  live = false;
  slide.feel(...SETTLE);
  slide.go(placeOf(props.modelValue));
  idle = window.setTimeout(tuck, 5000);
};
const key = (event: KeyboardEvent) => {
  if (props.disabled) return;
  if (props.clearable && (event.key === 'Delete' || event.key === 'Backspace')) { event.preventDefault(); clear(); return; }
  const from = props.modelValue ?? Math.round(last.value / 2);
  const to = { ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1, Home: 0, End: last.value, Enter: from, ' ': from }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  if (tucked.value) stretch();
  choose(clamp(to, 0, last.value));
};

const measure = () => {
  const width = Math.max(0, (lane.value?.clientWidth ?? 0) - props.size);
  if (width === room.value) return;
  room.value = width;
  if (!held.value) slide.set(tucked.value && !open.value ? 0 : placeOf(props.modelValue));
};
let sized: ResizeObserver | null = null;
onMounted(() => { measure(); pose(); sized = new ResizeObserver(measure); sized.observe(lane.value!); document.addEventListener('pointerdown', away, true); });
onActivated(measure);
onDeactivated(() => { tuck(); slide.stop(); hop.stop(); });
onBeforeUnmount(() => { window.clearTimeout(idle); slide.stop(); hop.stop(); sized?.disconnect(); document.removeEventListener('pointerdown', away, true); });
</script>

<template>
  <div :class="['mood-slider', { compact, picked, tucked, open, disabled, held }]" :style="{ '--mood': color, '--s': `${size}px` }">
    <div ref="lane" class="lane" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
      <div class="rail" aria-hidden="true">
        <span ref="wash" class="wash" />
        <u v-for="index in names.length" :key="index" :class="{ lit: picked && level > index - 1.35 }" :style="{ left: `calc(var(--s) / 2 + (100% - var(--s)) * ${(index - 1) / last})` }" />
      </div>
      <div ref="face" class="face" role="slider" :tabindex="disabled ? -1 : 0" :aria-label="label" :aria-disabled="disabled || undefined" aria-valuemin="1" :aria-valuemax="names.length"
        :aria-valuenow="near + 1" :aria-valuetext="modelValue === null && !held ? '—' : names[near]" @keydown="key">
        <span ref="body" class="body"><MoodFace :level="level" :look="look" :size="size" /></span>
      </div>
    </div>
    <p class="says" aria-hidden="true">
      <!-- 五个名字叠在同一格里：谁露出来都不改宽度，旁边的轨道不会跟着挪。 -->
      <b v-for="word in says" :key="word.from" :class="{ on: picked && near >= word.from && near <= word.to, past: near > word.to }">{{ word.name }}</b>
      <i v-if="!compact" :class="{ on: !picked }">{{ names[0] }} – {{ names[last] }}</i>
    </p>
    <button v-if="clearable" type="button" class="clear" :disabled="disabled || modelValue === null || (tucked && !open)" :aria-label="t.clearMood" :title="t.clearMood" @click="clear"><Icon name="x" :size="14" /></button>
    <div v-if="tucked" class="rest" :inert="open || undefined"><slot /></div>
  </div>
</template>

<style scoped>
.mood-slider { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; min-width: 0; }
.lane { position: relative; flex: 1 1 220px; min-width: 0; height: var(--s); touch-action: pan-y; user-select: none; }
.rail { position: absolute; inset: 0; border-radius: calc(var(--s) / 2); background: color-mix(in srgb, var(--ink) 7%, transparent); cursor: pointer; }
.wash { position: absolute; inset: 0; background: var(--mood); opacity: 0; transition: opacity 320ms ease; }
.picked .wash { opacity: .3; }
.held .wash { opacity: .42; }
u { position: absolute; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; background: var(--ink); opacity: .22; transition: opacity 260ms ease, scale 420ms cubic-bezier(.3, 1.8, .5, 1), background 260ms ease; }
u.lit { background: #fff; opacity: .75; scale: 1.25; }
.face { position: absolute; top: 0; left: 0; width: var(--s); height: var(--s); border-radius: 50%; outline: none; cursor: grab; touch-action: none; will-change: transform; }
.face:active { cursor: grabbing; }
.face::before { position: absolute; inset: 8% 4% -10%; border-radius: 50%; background: var(--mood); opacity: 0; filter: blur(9px); transition: opacity 320ms ease; content: ''; }
.picked .face::before { opacity: .2; }
.held .face::before { opacity: .4; }
.body { position: relative; display: block; transform-origin: 50% 78%; }
.body :deep(.mood-face) { transition: filter 260ms ease, opacity 260ms ease, scale 320ms var(--ease-out); }
.mood-slider:not(.picked) .body :deep(.mood-face) { filter: grayscale(1); opacity: .72; }
.face:hover .body :deep(.mood-face) { scale: 1.05; }
.held .face .body :deep(.mood-face) { scale: 1.12; }
.face:focus-visible { box-shadow: 0 0 0 2px var(--mat-card-solid), 0 0 0 4px var(--focus); }
.disabled .rail, .disabled .face { cursor: default; }

.says { display: grid; flex: none; align-items: center; justify-items: start; max-width: 100%; margin: 0; }
.says > * { grid-area: 1 / 1; min-width: 0; font-style: normal; line-height: 1.25; opacity: 0; transform: translateY(9px); transition: opacity 120ms ease, transform 320ms var(--ease-out); }
.says .past { transform: translateY(-9px); }
.says .on { opacity: 1; transform: none; transition: opacity 200ms ease 70ms, transform 320ms var(--ease-out); }
b { color: color-mix(in srgb, var(--mood) 58%, var(--ink)); font-size: 23px; font-weight: 700; }
i { color: var(--subtle); font-size: var(--fs-md); }
.compact b { font-size: var(--fs-md); }
.clear { display: grid; width: 30px; height: 30px; flex: none; margin-left: -8px; place-items: center; border: 0; border-radius: 50%; background: none; color: var(--subtle); cursor: pointer; transition: opacity 200ms ease, background var(--dur-fast) ease; }
.clear:hover { background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); }
.clear:disabled { opacity: 0; pointer-events: none; }
.clear:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.compact { flex-wrap: nowrap; }
.compact .lane { flex: 1 1 150px; }

/* 旁边有备注框：轨道平时缩在脸后面，拖起来伸出去，备注让开；选完原路收回。 */
.tucked { flex-wrap: nowrap; }
.tucked .lane { z-index: 1; }
.tucked .rail { clip-path: inset(0 calc(100% - var(--s)) 0 0 round calc(var(--s) / 2)); opacity: 0; pointer-events: none; transition: clip-path 600ms cubic-bezier(.3, .9, .25, 1), opacity 200ms ease 340ms; }
.tucked.open .rail { clip-path: inset(0 0 0 0 round calc(var(--s) / 2)); opacity: 1; pointer-events: auto; transition: clip-path 600ms cubic-bezier(.3, .9, .25, 1), opacity 120ms ease; }
.tucked:not(.open) .says { opacity: 0; }
.tucked .says { transition: opacity 220ms ease; }
.rest { position: absolute; inset: 0 0 0 calc(var(--s) + 12px); display: grid; align-items: center; transition: opacity 280ms ease 160ms, transform 560ms cubic-bezier(.3, .9, .25, 1); }
.tucked.open .rest { opacity: 0; transform: translateX(56px); pointer-events: none; transition: opacity 160ms ease, transform 560ms cubic-bezier(.3, .9, .25, 1); }
.tucked:not(.open) .lane { pointer-events: none; }
.tucked:not(.open) .face { pointer-events: auto; }

@media (max-width: 620px) {
  .mood-slider:not(.compact):not(.tucked) .lane { flex-basis: 100%; }
  .tucked b { font-size: var(--fs-md); }
}
@media (prefers-reduced-motion: reduce) { .wash, u, .face::before, .body :deep(.mood-face), .says > *, .clear, .rest, .tucked .rail, .tucked.open .rail, .tucked.open .rest { transition: none; } }
</style>
