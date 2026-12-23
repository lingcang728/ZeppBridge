<script setup lang="ts">
/**
 * 一叠卡：最上面一张完整显示，后面的只露出底边。左右拖、触控板横滑、点露出来的底边、点下面的名字或圆点都能换；
 * 换下去的那张往旁边滑开，再回到最底下。
 *
 * 所有卡摆在同一格里，高度取最高的一张，换卡时下面的内容不动。插槽里什么都没画出来的（这会儿不需要问的卡）
 * 不算在这一叠里；只剩一张时就是一张普通的卡，没有名字也没有圆点。
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import { lessMotion } from '../../lib/motion/lessMotion';
import { defineMessages, useMessages } from '../../i18n';

const props = defineProps<{ items: readonly { key: string; label?: string }[]; label: string; /** 先摆在最上面的那张；变了就换过去。 */ first?: string }>();
const messages = defineMessages(
  { at: (index: number, total: number) => `第 ${index} 张，共 ${total} 张` },
  { at: (index: number, total: number) => `Card ${index} of ${total}` },
  { at: (index: number, total: number) => `Tarjeta ${index} de ${total}` },
  'components/overview/CardStack',
);
const t = useMessages(messages);

const LEAVE_MS = 240;
const layers = new Map<string, HTMLElement>();
const setLayer = (key: string, el: unknown) => { if (el instanceof HTMLElement) layers.set(key, el); else layers.delete(key); };
const present = ref<string[]>(props.items.map((item) => item.key));
const wanted = ref(props.first ?? props.items[0]?.key ?? '');
const front = computed(() => (present.value.includes(wanted.value) ? wanted.value : present.value[0] ?? ''));
const depth = (key: string) => {
  const count = present.value.length;
  return (present.value.indexOf(key) - present.value.indexOf(front.value) + count) % count;
};
const named = computed(() => present.value.length > 1 && props.items.every((item) => item.label));
const tabs = computed(() => props.items.filter((item) => present.value.includes(item.key)).map((item) => ({ value: item.key, label: item.label! })));

/* 哪几张真的画出了东西：卡自己决定要不要出现，这里只看它那一层里有没有元素。 */
let seen: MutationObserver | null = null;
const measure = () => { present.value = props.items.map((item) => item.key).filter((key) => layers.get(key)?.firstElementChild); };
onMounted(() => {
  measure();
  seen = new MutationObserver(measure);
  for (const el of layers.values()) seen.observe(el, { childList: true });
});

/* ---------- 换一张 ---------- */
const leaving = reactive(new Map<string, number>());
const returning = reactive(new Set<string>());
const timers = new Set<number>();
const later = (run: () => void, ms: number) => { const timer = window.setTimeout(() => { timers.delete(timer); run(); }, ms); timers.add(timer); };
const show = (key: string, direction = -1) => {
  const old = front.value;
  if (key === old || !present.value.includes(key)) return;
  wanted.value = key;
  leaving.delete(key);
  returning.delete(key);
  if (lessMotion()) return;
  leaving.set(old, direction);
  later(() => {
    if (!leaving.delete(old)) return;
    returning.add(old);
    later(() => returning.delete(old), LEAVE_MS);
  }, LEAVE_MS);
};
const step = (by: 1 | -1) => {
  const count = present.value.length;
  if (count > 1) show(present.value[(present.value.indexOf(front.value) + by + count) % count]!, -by);
};
watch(() => props.first, (key) => { if (key) show(key); });

/* ---------- 拖和横滑 ---------- */
const START = 8;
const TURN = 56;
const held = ref(0);
let from: { x: number; y: number; id: number } | null = null;
let dragging = false;
let dragged = false;
const down = (event: PointerEvent) => {
  dragged = false;
  if (event.button || present.value.length < 2 || (event.target as Element).closest('button, input, textarea, select, [role="slider"], .segment-track')) return;
  from = { x: event.clientX, y: event.clientY, id: event.pointerId };
};
const move = (event: PointerEvent) => {
  if (!from || event.pointerId !== from.id) return;
  const dx = event.clientX - from.x;
  if (!dragging) {
    if (Math.abs(dx) < START || Math.abs(dx) < Math.abs(event.clientY - from.y)) return;
    dragging = dragged = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }
  held.value = dx;
};
const up = () => {
  const dx = held.value;
  from = null;
  if (!dragging) return;
  dragging = false;
  held.value = 0;
  if (Math.abs(dx) > TURN) step(dx < 0 ? 1 : -1);
};
/** 拖完松手会补一次点击，卡是链接，不能就这么点进去。 */
const swallow = (event: MouseEvent) => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } };
let slid = 0;
let slideRest = 0;
const wheel = (event: WheelEvent) => {
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || present.value.length < 2) return;
  event.preventDefault();
  window.clearTimeout(slideRest);
  slideRest = window.setTimeout(() => { slid = 0; }, 160);
  if (Number.isNaN(slid)) return;
  slid += event.deltaX;
  if (Math.abs(slid) > 60) { step(slid > 0 ? 1 : -1); slid = Number.NaN; }
};
const pose = (key: string) => {
  const at = depth(key);
  return { '--depth': Math.min(at, 3), '--side': leaving.get(key) ?? 0, '--held': at === 0 ? `${held.value}px` : '0px', zIndex: leaving.has(key) ? 20 : 10 - at };
};
onBeforeUnmount(() => { seen?.disconnect(); window.clearTimeout(slideRest); for (const timer of timers) window.clearTimeout(timer); });
</script>

<template>
  <div v-show="present.length" class="card-stack" role="group" :aria-label="label">
    <SegmentTrack v-if="named" class="stack-names" :items="tabs" :model-value="front" :aria-label="label" compact no-wrap @update:model-value="show($event)" />
    <div :class="['stack-pile', { 'is-held': held }]" :style="{ '--under': Math.min(2, present.length - 1) }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @click.capture="swallow" @dragstart.prevent @wheel="wheel">
      <div v-for="item in items" :key="item.key" :ref="(el) => setLayer(item.key, el)" :class="['stack-layer', { 'is-leaving': leaving.has(item.key), 'is-returning': returning.has(item.key) }]" :style="pose(item.key)"
        :inert="item.key !== front || undefined" :data-stacked="item.key === front ? undefined : ''"><slot :name="item.key" /></div>
      <button v-if="present.length > 1" type="button" class="stack-edge" tabindex="-1" aria-hidden="true" @click="step(1)" />
    </div>
    <div v-if="present.length > 1 && !named" class="stack-dots">
      <button v-for="(key, index) in present" :key="key" type="button" :class="{ on: key === front }" :aria-label="t.at(index + 1, present.length)" :aria-current="key === front || undefined" @click="show(key)"><i /></button>
    </div>
  </div>
</template>

<style scoped>
.card-stack { display: grid; gap: 10px; min-width: 0; }
.stack-names { justify-self: start; max-width: 100%; }
.stack-pile { --peek: 9px; position: relative; display: grid; min-width: 0; padding-bottom: calc(var(--under) * var(--peek)); touch-action: pan-y; }
.stack-layer { display: grid; grid-area: 1 / 1; min-width: 0; container-type: inline-size; transform: translate(var(--held), calc(var(--depth) * var(--peek))) scale(calc(1 - var(--depth) * .032)); transform-origin: 50% 100%; opacity: 1;
  transition: transform 460ms var(--ease-out), opacity 240ms var(--ease-leave); }
.stack-layer[style*='--depth: 3'] { opacity: 0; }
.is-held .stack-layer:not([data-stacked]) { transition: none; }
.stack-layer.is-leaving { transform: translateX(calc(var(--side) * 26%)); opacity: 0; transition-duration: 240ms; }
.stack-layer.is-returning { transition: opacity 240ms var(--ease-leave); }
/* 一叠里的卡都是实底：后面那张的字不能从前面透出来。 */
.stack-layer > :deep(*) { min-width: 0; background-color: var(--mat-card-solid); }
.stack-pile .stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox)) { border-radius: var(--radius-lg); padding: 16px 18px; background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox, .deviation)) { align-content: space-between; }
.stack-edge { position: absolute; right: 24px; bottom: 0; left: 24px; height: calc(var(--under) * var(--peek)); padding: 0; border: 0; background: none; cursor: pointer; z-index: 15; }
.stack-dots { display: flex; justify-content: center; gap: 2px; }
.stack-dots button { display: grid; place-items: center; width: 24px; height: 20px; padding: 0; border: 0; background: none; cursor: pointer; }
.stack-dots i { width: 7px; height: 7px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 24%, transparent); transition: background var(--dur-base) ease; }
.stack-dots .on i { background: var(--accent); }
.stack-dots button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 8px; }
@media (prefers-reduced-motion: reduce) { .stack-layer { transition: none; } }
</style>
