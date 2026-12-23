<script setup lang="ts">
/**
 * 一叠卡：最上面一张完整显示，后面的只露出底边。按住顶上的短横条或卡的空白处往哪个方向都能拖：前面那张跟着手走，
 * 出了这一栏的边就淡进去，不被一刀切断；后面那张按拖开的距离一点点升上来，松手按速度决定甩走还是弹回。触控板横滑、点露出来的底边、点名字或圆点、
 * 在短横条上按左右方向键也能换。
 *
 * 高度跟着最上面那张走，平时几张一样高（有个最低高度），换卡时下面的内容不动；换到更高或更矮的一张，下面的跟着滑过去。
 * 压在后面的按最上面那张的高度裁齐，不会把它撑高。插槽里什么都没画出来的（这会儿不需要问的卡）
 * 不算在这一叠里；只剩一张时就是一张普通的卡，没有短横条、名字和圆点。
 * 位置直接写在每一层自己的样式上：写成可继承的变量，拖动的每一帧都要把卡里整棵子树的样式重算一遍。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import SegmentTrack from '../SegmentTrack.vue';
import { tween } from '../../composables/useTween';
import { growInPlace } from '../../lib/motion/reflow';
import { lessMotion } from '../../lib/motion/lessMotion';
import { BACK_EASE, OPEN_EASE, paced } from '../../lib/motion/timing';
import { defineMessages, useMessages } from '../../i18n';

const props = defineProps<{ items: readonly { key: string; label?: string }[]; label: string; /** 先摆在最上面的那张；变了就换过去。 */ first?: string }>();
const messages = defineMessages(
  { at: (index: number, total: number) => `第 ${index} 张，共 ${total} 张` },
  { at: (index: number, total: number) => `Card ${index} of ${total}` },
  { at: (index: number, total: number) => `Tarjeta ${index} de ${total}` },
  'components/overview/CardStack',
);
const t = useMessages(messages);

const root = ref<HTMLElement | null>(null);
const pile = ref<HTMLElement | null>(null);
const layers = new Map<string, HTMLElement>();
const setLayer = (key: string, el: unknown) => { if (el instanceof HTMLElement) layers.set(key, el); else layers.delete(key); };

/* ---------- 哪几张在、谁在上面 ---------- */
const filled = ref<string[]>(props.items.map((item) => item.key));
/** 正在退场的那张：还画着，但已经不算在这一叠里。 */
const exiting = ref<string | null>(null);
const present = computed(() => filled.value.filter((key) => key !== exiting.value));
const wanted = ref(props.first ?? props.items[0]?.key ?? '');
const front = computed(() => (present.value.includes(wanted.value) ? wanted.value : present.value[0] ?? ''));
/** 从前往后的次序。往右甩露出来的是上一张，点名字跳过去时露出来的是那一张。 */
const heading = ref<{ side: 1 | -1; under?: string }>({ side: 1 });
const order = computed(() => {
  const all = present.value, at = all.indexOf(front.value), { side, under } = heading.value;
  const list = all.map((_, i) => all[(at + side * i + all.length) % all.length]!);
  return under && under !== list[0] && list.includes(under) ? [list[0]!, under, ...list.slice(1).filter((key) => key !== under)] : list;
});
const named = computed(() => present.value.length > 1 && props.items.every((item) => item.label));
const tabs = computed(() => props.items.filter((item) => present.value.includes(item.key)).map((item) => ({ value: item.key, label: item.label! })));

/* 卡自己决定要不要出现，这里只看它那一层里有没有元素。 */
let seen: MutationObserver | null = null;
const measure = () => { filled.value = props.items.map((item) => item.key).filter((key) => layers.get(key)?.firstElementChild); };
onMounted(() => {
  measure();
  seen = new MutationObserver(measure);
  for (const el of layers.values()) seen.observe(el, { childList: true });
});

/* ---------- 摆位 ---------- */
const PEEK = 9;
type Vec = { x: number; y: number };
const NONE: Vec = { x: 0, y: 0 };
let held: Vec = NONE;
let stop = () => {};
const box = () => ({ w: pile.value?.offsetWidth ?? 600, h: pile.value?.offsetHeight ?? 240 });
/** 沿着拖的方向，一段横的和一段竖的按比例合成一段。 */
const along = ({ x, y }: Vec, wide: number, tall: number) => { const size = Math.hypot(x, y) || 1; return Math.abs(x) / size * wide + Math.abs(y) / size * tall; };
/** 拖开这么远，后面那张就完全升上来了。 */
const reach = (to: Vec) => { const { w, h } = box(); return along(to, Math.min(360, w * 0.6), Math.min(220, h * 0.8)); };
/** 甩出去要走多远：整张卡让开，最后四成路上淡掉（淡得早了，两张卡的字会叠在一起）。 */
const far = (to: Vec) => { const { w, h } = box(); return along(to, w, h + 30); };
/** 往左、往上是下一张，往右、往下是上一张。 */
const sideOf = ({ x, y }: Vec): 1 | -1 => ((Math.abs(x) >= Math.abs(y) ? x : y) < 0 ? 1 : -1);
const pose = () => {
  const pulled = Math.hypot(held.x, held.y), lift = pulled ? Math.min(1, pulled / reach(held)) : 0;
  const tilt = Math.max(-5, Math.min(5, held.x * 0.014));
  for (const [key, el] of layers) {
    if (key === exiting.value) { el.style.zIndex = '30'; continue; }
    const at = order.value.indexOf(key);
    const depth = Math.max(0, at - (at > 0 ? lift : 0));
    el.style.zIndex = String(20 - at);
    el.style.transform = at <= 0 ? `translate(${held.x}px, ${held.y}px) rotate(${tilt}deg)` : `translateY(${depth * PEEK}px) scale(${1 - depth * 0.032})`;
    el.style.opacity = String(at < 0 ? 0 : at === 0 ? (pulled ? Math.min(1, Math.max(0, (1 - pulled / far(held)) / 0.4)) : 1) : Math.min(1, Math.max(0, 3 - depth)));
  }
};
onMounted(pose);
watch([order, exiting], pose, { flush: 'post' });

/* ---------- 换一张 ---------- */
const moving = ref(false);
let landing: string | null = null;
/** 甩走的那张落到最底下，后面那张接班。画面上两张此刻就在这个位置，不会跳。 */
const land = () => {
  stop();
  moving.value = false;
  const next = landing;
  if (!next) return;
  landing = null;
  const old = layers.get(front.value);
  held = NONE;
  void growInPlace(root.value, async () => { wanted.value = next; heading.value = { side: 1 }; await nextTick(); });
  if (!lessMotion()) old?.animate([{ opacity: 0 }, {}], { duration: 240, easing: 'ease' });
};
const glide = (to: Vec, ms: number, done: () => void) => {
  stop();
  moving.value = true;
  let over = false;
  stop = tween([held.x, held.y], [to.x, to.y], ms, ([x, y]) => {
    held = { x: x!, y: y! };
    pose();
    if (x === to.x && y === to.y && !over) { over = true; done(); }
  });
};
const throwOff = (next: string, toward: Vec, speed = 0) => {
  heading.value = { side: sideOf(toward), under: next };
  landing = next;
  const size = Math.hypot(toward.x, toward.y) || 1, way = far(toward), to = { x: toward.x / size * way, y: toward.y / size * way };
  // 起步的速度接上手指松开时的速度（tween 的起步速度是 4 × 路程 ÷ 时长）。
  void nextTick(() => glide(to, Math.min(paced(420), Math.max(260, speed ? 4 * Math.hypot(to.x - held.x, to.y - held.y) / speed : paced(420))), land));
};
const show = (key: string) => {
  land();
  if (key === front.value || !present.value.includes(key)) return;
  const all = present.value;
  throwOff(key, { x: all.indexOf(key) > all.indexOf(front.value) ? -1 : 1, y: 0 });
};
const neighbour = (by: 1 | -1) => { const all = present.value; return all[(all.indexOf(front.value) + by + all.length) % all.length]!; };
const step = (by: 1 | -1) => {
  land();
  if (present.value.length > 1) throwOff(neighbour(by), { x: -by, y: 0 });
};
watch(() => props.first, (key) => { if (key) show(key); });

/* ---------- 拖和横滑 ---------- */
const START = 6;
let from: { x: number; y: number; id: number } | null = null;
let dragging = false;
let dragged = false;
let trail: { x: number; y: number; t: number }[] = [];
const pull = (to: Vec) => {
  const side = sideOf(to);
  if ((to.x || to.y) && heading.value.side !== side) heading.value = { side };
  held = to;
  pose();
};
/** 松手：按「再滑一小段会停在哪」决定甩走还是弹回；往回甩的不算。 */
const release = (speed: Vec) => {
  const aim = { x: held.x + speed.x * 160, y: held.y + speed.y * 160 };
  if (Math.hypot(aim.x, aim.y) > reach(aim) * 0.42 && aim.x * held.x + aim.y * held.y > 0) throwOff(neighbour(sideOf(aim)), aim, Math.hypot(speed.x, speed.y));
  else glide(NONE, paced(320), () => { moving.value = false; });
};
const down = (event: PointerEvent) => {
  dragged = false;
  const target = event.target as Element;
  if (event.button || present.value.length < 2 || (!target.closest('.stack-grip') && target.closest('button, input, textarea, select, [role="slider"], .segment-track, .mood-slider, .bedtime-tray'))) return;
  from = { x: event.clientX, y: event.clientY, id: event.pointerId };
};
const move = (event: PointerEvent) => {
  if (!from || event.pointerId !== from.id) return;
  if (!dragging) {
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < START) return;
    land();
    dragging = dragged = moving.value = true;
    // 从越过门槛的这一刻起跟手，卡不会先跳出 6 像素。
    from.x = event.clientX - held.x;
    from.y = event.clientY - held.y;
    trail = [];
    pile.value?.setPointerCapture(event.pointerId);
  }
  trail = [...trail.filter((point) => event.timeStamp - point.t < 90), { x: event.clientX, y: event.clientY, t: event.timeStamp }];
  pull({ x: event.clientX - from.x, y: event.clientY - from.y });
};
const up = (event: PointerEvent) => {
  from = null;
  if (!dragging) return;
  dragging = false;
  const first = trail[0], still = !first || event.timeStamp - trail[trail.length - 1]!.t > 70;
  const ms = first ? Math.max(1, event.timeStamp - first.t) : 1;
  release(still ? NONE : { x: (event.clientX - first.x) / ms, y: (event.clientY - first.y) / ms });
};
/** 拖完松手会补一次点击，卡是链接，不能就这么点进去。 */
const swallow = (event: MouseEvent) => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } };
/* 触控板横滑：同一套跟手，停下来再决定。甩走以后剩下的惯性不再接着换。 */
let slideRest = 0;
let spent = false;
const wheel = (event: WheelEvent) => {
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || present.value.length < 2) return;
  event.preventDefault();
  window.clearTimeout(slideRest);
  slideRest = window.setTimeout(() => { if (!spent) release(NONE); spent = false; }, 120);
  if (spent) return;
  if (!moving.value || landing) land();
  stop();
  moving.value = true;
  pull({ x: held.x - event.deltaX, y: 0 });
  if (Math.abs(held.x) > reach(held) * 0.5) { spent = true; release(NONE); }
};

/* ---------- 回应完就走、撤销了再飞回来 ---------- */
const AWAY = [{ transform: 'none', opacity: 1, offset: 0 }, { transform: 'translateX(-60%)', opacity: 1, offset: 0.4 }, { transform: 'translateX(-100%)', opacity: 0, offset: 1 }];
const RETURN = [...AWAY].reverse().map((frame) => ({ ...frame, offset: 1 - frame.offset }));
const away = async (key: string, hide: () => unknown) => {
  land();
  const el = layers.get(key);
  let gone: Animation | undefined;
  if (el && !lessMotion()) {
    exiting.value = key;
    // 退场的同时后面那张就在升上来。
    gone = el.animate(AWAY, { duration: paced(320), easing: OPEN_EASE, fill: 'forwards' });
    await gone.finished.catch(() => undefined);
  }
  await growInPlace(root.value, async () => { await hide(); await nextTick(); measure(); exiting.value = null; });
  gone?.cancel();
  // 这张卡后面还有下一件事要问：换好内容再淡进来。
  if (gone && el?.firstElementChild) el.animate([{ opacity: 0 }, {}], { duration: 260, easing: 'ease' });
};
const back = async (key: string, restore: () => unknown) => {
  land();
  await growInPlace(root.value, async () => { await restore(); await nextTick(); measure(); wanted.value = key; });
  if (!lessMotion()) layers.get(key)?.animate(RETURN, { duration: paced(380), easing: BACK_EASE });
};
defineExpose({ root, away, back });
onBeforeUnmount(() => { stop(); seen?.disconnect(); window.clearTimeout(slideRest); });
</script>

<template>
  <div v-show="filled.length || $slots.foot" ref="root" class="card-stack" role="group" :aria-label="label">
    <SegmentTrack v-if="named" class="stack-names" :items="tabs" :model-value="front" :aria-label="label" compact no-wrap @update:model-value="show($event)" />
    <div v-show="filled.length" ref="pile" :class="['stack-pile', { 'is-held': moving }]" :style="{ paddingBottom: `${Math.max(0, Math.min(2, present.length - 1)) * PEEK}px` }"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @click.capture="swallow" @dragstart.prevent @wheel="wheel">
      <div class="stack-view">
        <div v-for="item in items" :key="item.key" :ref="(el) => setLayer(item.key, el)" class="stack-layer" :class="{ under: item.key !== front && item.key !== exiting }" :inert="item.key !== front || undefined" :data-stacked="item.key === front ? undefined : ''"><slot :name="item.key" /></div>
      </div>
      <button v-if="present.length > 1" type="button" class="stack-grip" :aria-label="`${label} · ${t.at(present.indexOf(front) + 1, present.length)}`" @click="step(1)" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)"><i /></button>
      <button v-if="present.length > 1" type="button" class="stack-edge" :style="{ height: `${Math.min(2, present.length - 1) * PEEK}px` }" tabindex="-1" aria-hidden="true" @click="step(1)" />
    </div>
    <div v-if="$slots.foot || (present.length > 1 && !named)" class="stack-foot">
      <slot name="foot">
        <button v-for="(key, index) in present" :key="key" type="button" class="stack-dot" :class="{ on: key === front }" :aria-label="t.at(index + 1, present.length)" :aria-current="key === front || undefined" @click="show(key)"><i /></button>
      </slot>
    </div>
  </div>
</template>

<style scoped>
.card-stack { display: grid; gap: 10px; min-width: 0; }
.stack-names { justify-self: start; max-width: 100%; }
.stack-pile { position: relative; display: grid; min-width: 0; touch-action: pan-y; user-select: none; }
/* 拖着走的时候，出了这一栏的边就淡进去：四周各留一圈，圈里从实到无。平时不套，卡的影子照常露着。 */
.stack-view { --feather: 26px; display: grid; min-width: 0; margin: calc(var(--feather) * -1); padding: var(--feather); pointer-events: none; }
.is-held .stack-view { mask-image: linear-gradient(90deg, transparent, #000 var(--feather), #000 calc(100% - var(--feather)), transparent), linear-gradient(transparent, #000 var(--feather), #000 calc(100% - var(--feather)), transparent); mask-composite: intersect; }
.stack-layer { display: grid; grid-area: 1 / 1; pointer-events: auto; min-width: 0; container-type: inline-size; transform-origin: 50% 100%; transition: transform 420ms var(--ease-out), opacity 240ms ease; }
.is-held .stack-layer { transition: none; will-change: transform; }
/* 压在后面的不参与定高：和最上面那张一样高，多出来的裁掉。 */
.stack-pile { --card-min: 0px; }
.stack-layer > :deep(*) { min-height: var(--card-min); }
.stack-view { position: relative; }
.stack-layer.under { position: absolute; inset: var(--feather); }
.stack-layer.under > :deep(*) { height: 100%; min-height: 0; overflow: hidden; }
/* 露出来的那道底边只露卡身，不露里面的字。 */
.stack-layer.under::after { position: absolute; z-index: 9; right: 1px; bottom: 1px; left: 1px; height: 17px; border-radius: 0 0 var(--radius-lg) var(--radius-lg); background: var(--mat-card-solid); content: ''; pointer-events: none; }
/* 一叠里的卡都是实底：后面那张的字不能从前面透出来。 */
.stack-layer > :deep(*) { min-width: 0; background-color: var(--mat-card-solid); }
.stack-pile .stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox)) { border-radius: var(--radius-lg); padding: 18px; background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox, .deviation)) { align-content: space-between; }
/* 顶上的短横条：看得见的只有一小条，按得到的一整块。 */
.stack-grip { position: absolute; top: 0; left: 50%; z-index: 25; display: grid; place-items: start center; width: 96px; height: 20px; margin-left: -48px; padding: 7px 0 0; border: 0; background: none; cursor: grab; touch-action: none; }
.stack-grip i { width: 34px; height: 4px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 20%, transparent); transition: background var(--dur-fast) ease, scale var(--dur-base) var(--ease-out); }
.stack-grip:hover i, .is-held .stack-grip i { background: color-mix(in srgb, var(--ink) 42%, transparent); scale: 1.2 1; }
.is-held, .is-held .stack-grip { cursor: grabbing; }
.stack-grip:focus-visible { outline: none; }
.stack-grip:focus-visible i { outline: 2px solid var(--focus); outline-offset: 3px; }
.stack-edge { position: absolute; right: 24px; bottom: 0; left: 24px; padding: 0; border: 0; background: none; cursor: pointer; z-index: 22; }
.stack-foot { display: flex; align-items: center; justify-content: center; gap: 2px; min-height: 34px; }
.stack-dot { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; background: none; cursor: pointer; }
.stack-dot i { width: 7px; height: 7px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 24%, transparent); transition: background var(--dur-base) ease; }
.stack-dot.on i { background: var(--accent); }
.stack-dot:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 8px; }
@media (prefers-reduced-motion: reduce) { .stack-layer { transition: none; } }
</style>
