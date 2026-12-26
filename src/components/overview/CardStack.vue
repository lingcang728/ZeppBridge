<script setup lang="ts">
/**
 * 一叠卡：最上面一张完整显示，后面的只露出底边。按住顶上的短横条或卡的空白处往哪个方向都能拖：前面那张跟着手走；
 * 后面那张按拖开的距离一点点升到正位，松手按速度决定甩走还是弹回。触控板横滑、点露出来的底边、拖或点下面那根滑条、
 * 在短横条上按左右方向键也能换。
 *
 * 一松手就算换好了：下面那张当场接班，小图、高度和它一起走；甩走的那张自己接着飞出去，整张让开以后压到最底下，
 * 抽出去和塞回来是不停的一圈，和 PB 墙的牌同一种走法（lib/motion/tuck.ts）。卡从头到尾是实的，两张的字不会叠在一起。
 * 跟手时逐帧写位置，松手以后全在合成器上放。
 *
 * 高度跟着最上面那张走，平时几张一样高（有个最低高度），换卡时下面的内容不动；换到更高或更矮的一张，下面的跟着滑过去。
 * `even`：几张都参与定高，按最高的那张对齐，换卡时下面一点都不动。
 * `level`：整叠没展开时的高度，露出来的底边和小图都算在里面，所以回应掉几张、剩一张时下面的内容不动；
 * 几张卡里最高的那张超出了，就都跟它一样高；展开着的卡（自己带 `data-expanded`）不算。
 * 压在后面的都是没展开时那么高，贴着这一叠的下沿；最上面那张展开着时，它们不跟着变高。插槽里什么都没画出来的（这会儿不需要问的卡）
 * 不算在这一叠里；只剩一张时就是一张普通的卡，没有短横条和小图。
 * 位置直接写在每一层自己的样式上：写成可继承的变量，拖动的每一帧都要把卡里整棵子树的样式重算一遍。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { growInPlace } from '../../lib/motion/reflow';
import { quietGlass } from '../../lib/motion/quietGlass';
import { lessMotion } from '../../lib/motion/lessMotion';
import { BACK_EASE, OPEN_EASE, paced } from '../../lib/motion/timing';
import { poseNow, tuckKeyframes } from '../../lib/motion/tuck';
import { defineMessages, useMessages } from '../../i18n';

const props = defineProps<{ items: readonly { key: string; label?: string }[]; label: string; /** 先摆在最上面的那张；变了就换过去。 */ first?: string; even?: boolean; level?: number }>();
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
/** 甩出去、还在飞的那几张：已经换下来了，绕一圈回到底下。 */
const thrown = ref<string[]>([]);
/** 从前往后的次序。往右甩露出来的是上一张，点名字跳过去时露出来的是那一张。 */
const heading = ref<{ side: 1 | -1; under?: string }>({ side: 1 });
const order = computed(() => {
  const all = present.value, at = all.indexOf(front.value), { side, under } = heading.value;
  const list = all.map((_, i) => all[(at + side * i + all.length) % all.length]!);
  return under && under !== list[0] && list.includes(under) ? [list[0]!, under, ...list.slice(1).filter((key) => key !== under)] : list;
});
const nameOf = (key: string, index: number) => props.items.find((item) => item.key === key)?.label ?? t.value.at(index + 1, present.value.length);

/* 卡自己决定要不要出现，这里只看它那一层里有没有元素。 */
let seen: MutationObserver | null = null;
let sized: ResizeObserver | null = null;
let wide = 0;
const PEEK = 9;
/** 露在下面的最多两道底边，再往后的都藏在最后那道后面。 */
const DEEPEST = 2;
/** 露在下面的那几道底边一共多高。 */
const peek = computed(() => Math.max(0, Math.min(DEEPEST, present.value.length - 1)) * PEEK);
/** 定了整叠高度时，滑条占的地方。 */
const DOTS = 24;
let whole = 0;
const levelOut = () => {
  if (!props.level || !pile.value) return;
  // 压在后面的卡平时被裁成和前面一样高，量的时候先放开，读完同一刻就收回，不会画出来。
  pile.value.classList.add('sizing');
  const tall = [...layers.values()].map((el) => el.firstElementChild as HTMLElement | null).filter((card) => card && !card.hasAttribute('data-expanded')).map((card) => card!.offsetHeight);
  pile.value.classList.remove('sizing');
  const under = peek.value + (present.value.length > 1 ? DOTS : 0);
  // 高的那张走了整叠也不缩：这个宽度下出现过多高就一直多高。
  whole = Math.max(whole, props.level, ...tall.map((height) => height + under));
  pile.value.style.setProperty('--level', `${whole - under}px`);
  root.value?.parentElement?.style.setProperty('--lead', `${whole}px`);
};
const measure = () => { filled.value = props.items.map((item) => item.key).filter((key) => layers.get(key)?.querySelector(':scope > :not(.stack-bar)')); levelOut(); };
watch(t, () => { whole = 0; void nextTick(levelOut); });
watch(() => present.value.length, levelOut, { flush: 'post' });
onMounted(() => {
  measure();
  seen = new MutationObserver(measure);
  for (const el of layers.values()) seen.observe(el, { childList: true });
  sized = new ResizeObserver(([entry]) => { const now = Math.round(entry!.contentRect.width); if (now !== wide) { wide = now; whole = 0; levelOut(); } });
  sized.observe(pile.value!);
});

/* ---------- 摆位 ---------- */
type Vec = { x: number; y: number };
const NONE: Vec = { x: 0, y: 0 };
let held: Vec = NONE;
/** 拖之前量一次：拖着的每一帧都量会逼出一次排版。 */
let room = { w: 600, h: 240 };
const size = () => { if (pile.value) room = { w: pile.value.offsetWidth, h: pile.value.offsetHeight }; };
/** 沿着拖的方向，一段横的和一段竖的按比例合成一段。 */
const along = ({ x, y }: Vec, wide: number, tall: number) => { const size = Math.hypot(x, y) || 1; return Math.abs(x) / size * wide + Math.abs(y) / size * tall; };
/** 拖开这么远，后面那张就完全升上来了。 */
const reach = (to: Vec) => { const { w, h } = room; return along(to, Math.min(360, w * 0.6), Math.min(220, h * 0.8)); };
/** 甩出去要走多远：整张让开，这时候换到最底下看不出来。 */
const far = (to: Vec) => { const { w, h } = room; return Math.min((w + 30) / Math.max(0.001, Math.abs(to.x) / (Math.hypot(to.x, to.y) || 1)), (h + 30) / Math.max(0.001, Math.abs(to.y) / (Math.hypot(to.x, to.y) || 1))); };
const placed = ({ x, y }: Vec) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.max(-3, Math.min(3, x * 0.008)).toFixed(2)}deg)`;
/** 往左、往上是下一张，往右、往下是上一张。 */
const sideOf = ({ x, y }: Vec): 1 | -1 => ((Math.abs(x) >= Math.abs(y) ? x : y) < 0 ? 1 : -1);
/** 滑条：滑块在第几张。捏着滑块时跟着手，其余时候跟着最上面那张卡，卡拖开多少它就走多少。 */
const rail = ref<HTMLElement | null>(null);
const knob = ref<HTMLElement | null>(null);
let railAt: number | null = null;
const poseKnob = (lift = 0) => {
  const last = present.value.length - 1, at = railAt ?? present.value.indexOf(front.value) + lift * heading.value.side;
  if (knob.value) knob.value.style.transform = `translateX(${(Math.max(0, Math.min(last, at)) * 100).toFixed(1)}%)`;
};
const pose = () => {
  const pulled = Math.hypot(held.x, held.y), lift = pulled ? Math.min(1, pulled / reach(held)) : 0;
  poseKnob(lift);
  for (const [key, el] of layers) {
    if (key === exiting.value) { el.style.zIndex = '30'; el.style.transform = 'none'; el.style.opacity = '1'; continue; }
    const at = order.value.indexOf(key);
    // 第四、第五张和第三张停在同一处，正好被它挡住：甩走的飞回来也落在这里，不用再挪一下。
    const depth = Math.min(DEEPEST, Math.max(0, at - (at > 0 ? lift : 0)));
    el.style.zIndex = String(20 - at);
    el.style.transform = at <= 0 ? placed(held) : `translateY(${(depth * PEEK).toFixed(2)}px) scale(${(1 - depth * 0.032).toFixed(4)})`;
    el.style.opacity = at < 0 ? '0' : '1';
  }
};
onMounted(pose);
watch([order, exiting, thrown], pose, { flush: 'post' });

/* ---------- 换一张 ---------- */
/** 正按着拖、或触控板正在横滑：这时位置逐帧写，不走过渡。 */
const moving = ref(false);
const flights = new Map<string, Animation[]>();
/**
 * 换一次版面（谁在最上面、谁退场）：下面的内容和这一叠里位置变了的卡，都从此刻的地方滑到新的地方。
 * 展开着的高卡让位时，接班的那张从下沿升到正位，不会一下跳上去，也不会被拉成高卡那么高。
 */
const relayout = async (change: () => unknown, next?: string, arriving?: string) => {
  const was = new Map([...layers].map(([key, el]) => [key, el.offsetTop]));
  const card = next ? layers.get(next)?.firstElementChild : null;
  await growInPlace(pile.value, async () => { await change(); await nextTick(); }, { clip: card instanceof HTMLElement ? card : null });
  if (lessMotion()) return;
  for (const [key, el] of layers) {
    const by = key === exiting.value || thrown.value.includes(key) || key === arriving ? 0 : (was.get(key) ?? el.offsetTop) - el.offsetTop;
    if (Math.abs(by) > 1) el.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: paced(420), easing: OPEN_EASE });
  }
};
/** 飞着的收尾：动画的最后一帧就是它在底下的样子，撤掉动画画面不变。不说是哪张就全部归位。 */
const land = (key?: string) => {
  for (const one of key ? [key] : [...flights.keys()]) {
    flights.get(one)?.forEach((run) => run.cancel());
    flights.delete(one);
    thrown.value = thrown.value.filter((other) => other !== one);
  }
  pose();
};
const throwOff = (next: string, toward: Vec, speed = 0) => {
  if (!moving.value) size();
  const old = front.value, el = layers.get(old), up = layers.get(next);
  // 接班的那张自己还在路上（两张来回快甩）：从此刻的样子滑到正位，不闪过去。
  if (up && flights.has(next)) {
    const at = getComputedStyle(up).transform;
    land(next);
    up.animate([{ transform: at }, {}], { duration: paced(420), easing: OPEN_EASE });
  }
  // 前一张还没回来：催一下，同一时刻外面只看得见一张在飞。
  for (const runs of flights.values()) for (const run of runs) run.updatePlaybackRate(1.8);
  let ms = paced(680);
  if (el && !lessMotion()) {
    land(old);
    const reached = Math.hypot(toward.x, toward.y) || 1, way = far(toward), u = { x: toward.x / reached, y: toward.y / reached };
    const all = present.value, at = (all.indexOf(old) - all.indexOf(next) + all.length) % all.length, depth = Math.min(DEEPEST, at), small = depth * 0.032;
    // 展开着的高卡回到底下时收成和大家一样高：多出来的那截一路裁掉。
    const body = el.firstElementChild as HTMLElement, extra = props.even ? 0 : Math.max(0, body.offsetHeight - ((up?.firstElementChild as HTMLElement | null)?.offsetHeight ?? Infinity));
    // 起步的速度接上手指松开时的速度。
    const gone = held.x * u.x + held.y * u.y;
    if (speed) ms = Math.min(paced(740), Math.max(paced(560), 1.2 * (Math.PI * (way - gone / 2) - gone) / speed));
    const sway = room.h * 0.045;
    const runs = [el.animate(tuckKeyframes({
      from: { ...held, r: Math.max(-3, Math.min(3, held.x * 0.008)), k: 1 }, to: { x: 0, y: depth * PEEK - extra * small, r: 0, k: 1 - small },
      out: { x: u.x * way, y: u.y * way }, sway: { x: Math.abs(u.y) * sway, y: Math.abs(u.x) * -sway }, tilt: u.x * 4, zFrom: 30, zTo: 20 - at,
    }), { duration: ms })];
    if (extra > 1) {
      const round = getComputedStyle(body).borderRadius;
      runs.push(body.animate([{ clipPath: `inset(0 0 0 round ${round})` }, { clipPath: `inset(0 0 ${extra}px round ${round})` }], { duration: ms, easing: 'ease-in-out' }));
    }
    flights.set(old, runs);
    thrown.value = [...thrown.value, old];
    runs[0]!.finished.then(() => { if (flights.get(old) === runs) land(old); }, () => undefined);
  }
  held = NONE;
  moving.value = false;
  quietGlass(ms + 120);
  void relayout(() => { wanted.value = next; heading.value = { side: 1 }; }, next);
};
/** 弹回原位：撤掉跟手，剩下的交给样式过渡。 */
const settle = () => { held = NONE; moving.value = false; pose(); };
/** 从此刻画面上的位置接着拖：正弹回的卡被重新按住也不跳。 */
const grab = () => {
  size();
  const el = layers.get(front.value);
  if (el) { const { x, y } = poseNow(el); held = { x, y }; el.getAnimations().forEach((run) => run.cancel()); }
  moving.value = true;
};
const show = (key: string) => {
  if (key === front.value || !present.value.includes(key)) return;
  const all = present.value;
  throwOff(key, { x: all.indexOf(key) > all.indexOf(front.value) ? -1 : 1, y: 0 });
};
const neighbour = (by: 1 | -1) => { const all = present.value; return all[(all.indexOf(front.value) + by + all.length) % all.length]!; };
const step = (by: 1 | -1) => {
  if (present.value.length > 1) throwOff(neighbour(by), { x: -by, y: 0 });
};
watch(() => props.first, (key) => { if (key) show(key); });

/* ---------- 滑条 ---------- */
const railing = ref(false);
const slide = (event: PointerEvent) => {
  const box = rail.value!.getBoundingClientRect(), last = present.value.length - 1;
  railAt = Math.max(0, Math.min(last, (event.clientX - box.left) / box.width * (last + 1) - 0.5));
  poseKnob();
  const key = present.value[Math.round(railAt)];
  if (key) show(key);
};
const railDown = (event: PointerEvent) => { if (event.button) return; railing.value = true; rail.value?.setPointerCapture(event.pointerId); slide(event); };
const railMove = (event: PointerEvent) => { if (railing.value) slide(event); };
const railUp = () => { railing.value = false; railAt = null; void nextTick(() => poseKnob()); };

/* ---------- 拖和横滑 ---------- */
/** 点一下时手会抖几像素：不到这么远都算点，不当成拖。 */
const START = 10;
let from: { x: number; y: number; id: number } | null = null;
let dragging = false;
let dragged = false;
let trail: { x: number; y: number; t: number }[] = [];
const pull = (to: Vec) => {
  const side = sideOf(to);
  if ((to.x || to.y) && heading.value.side !== side) heading.value = { side };
  held = to;
  quietGlass(200);
  pose();
};
/** 松手：按「再滑一小段会停在哪」决定甩走还是弹回；往回甩的不算。 */
const release = (speed: Vec) => {
  const aim = { x: held.x + speed.x * 160, y: held.y + speed.y * 160 };
  if (Math.hypot(aim.x, aim.y) > reach(aim) * 0.42 && aim.x * held.x + aim.y * held.y > 0) throwOff(neighbour(sideOf(aim)), aim, Math.hypot(speed.x, speed.y));
  else settle();
};
const down = (event: PointerEvent) => {
  dragged = false;
  const target = event.target as Element;
  if (event.button || present.value.length < 2 || (!target.closest('.stack-grip, [data-drag]') && target.closest('button, input, textarea, select, [role="slider"], .segment-track, .mood-slider'))) return;
  from = { x: event.clientX, y: event.clientY, id: event.pointerId };
};
const move = (event: PointerEvent) => {
  if (!from || event.pointerId !== from.id) return;
  if (!dragging) {
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) < START) return;
    grab();
    dragging = dragged = true;
    // 从越过门槛的这一刻起跟手，卡不会先跳出这一截。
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
  if (!moving.value) grab();
  pull({ x: held.x - event.deltaX, y: 0 });
  if (Math.abs(held.x) > reach(held) * 0.5) { spent = true; release(NONE); }
};

/* ---------- 回应完就走、撤销了再飞回来 ---------- */
const AWAY = [{ transform: 'none', offset: 0 }, { transform: 'translateX(calc(-100% - 34px)) rotate(-2.5deg)', offset: 1 }];
const RETURN = [...AWAY].reverse().map((frame) => ({ ...frame, offset: 1 - frame.offset }));
let leaving: Promise<unknown> = Promise.resolve();
/** 回应完的那张往左滑走；同一刻后面那张升上来接班（`then` 指定哪一张）、下面的内容让到位。滑完才真的拿掉。 */
const away = (key: string, hide: () => unknown, then?: string) => leaving = (async () => {
  land();
  const rest = order.value.filter((one) => one !== key);
  const el = layers.get(key), next = then && rest.includes(then) ? then : rest[0];
  let gone: Animation | undefined;
  if (el && !lessMotion() && present.value.includes(key)) {
    gone = el.animate(AWAY, { duration: paced(400), easing: OPEN_EASE, fill: 'forwards' });
    await relayout(() => { exiting.value = key; if (next) wanted.value = next; }, next);
    await gone.finished.catch(() => undefined);
  }
  // 这张卡后面还有下一件事要问：它排到最后面，不顶掉刚升上来的那张。
  await relayout(async () => { await hide(); await nextTick(); measure(); exiting.value = null; });
  gone?.cancel();
})();
const back = async (key: string, restore: () => unknown) => {
  await leaving;
  land();
  const el = layers.get(key);
  await relayout(async () => { await restore(); await nextTick(); measure(); wanted.value = key; }, key, key);
  if (el && !lessMotion()) el.animate(RETURN, { duration: paced(400), easing: BACK_EASE });
};
defineExpose({ root, present, front, show, away, back });
onBeforeUnmount(() => { flights.forEach((runs) => runs.forEach((run) => run.cancel())); seen?.disconnect(); sized?.disconnect(); window.clearTimeout(slideRest); });
</script>

<template>
  <div ref="root" :class="['card-stack', { even, leveled: level, 'is-lifted': moving || thrown.length || exiting }]" role="group" :aria-label="label">
    <div ref="pile" :class="['stack-pile', { 'is-held': moving }]" :style="{ '--peek': `${peek}px` }"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @click.capture="swallow" @dragstart.prevent @wheel="wheel">
      <div v-for="item in items" :key="item.key" :ref="(el) => setLayer(item.key, el)" class="stack-layer" :class="{ under: item.key !== front && item.key !== exiting && !thrown.includes(item.key), next: item.key === order[1], thrown: thrown.includes(item.key) || item.key === exiting }" :inert="item.key !== front || undefined" :data-stacked="item.key === front ? undefined : ''"><slot :name="item.key" /><i v-if="present.length > 1" class="stack-bar" aria-hidden="true" /></div>
      <button v-if="present.length > 1" type="button" class="stack-grip" :aria-label="`${label} · ${t.at(present.indexOf(front) + 1, present.length)}`" @click="step(1)" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)" />
      <button v-if="present.length > 1" type="button" class="stack-edge" :style="{ height: `${Math.min(2, present.length - 1) * PEEK}px` }" tabindex="-1" aria-hidden="true" @click="step(1)" />
    </div>
    <div v-if="present.length > 1" ref="rail" :class="['stack-rail', { held: railing || moving }]" role="slider" tabindex="0" :aria-label="label" aria-valuemin="1" :aria-valuemax="present.length" :aria-valuenow="present.indexOf(front) + 1" :aria-valuetext="nameOf(front, present.indexOf(front))"
      :style="{ '--count': present.length }" @pointerdown="railDown" @pointermove="railMove" @pointerup="railUp" @pointercancel="railUp" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)"><span><i ref="knob" /></span></div>
  </div>
</template>

<style scoped>
.card-stack { display: grid; min-width: 0; }
/* 一张都不出现时整叠不占地方：看的是层里有没有东西，卡一挂上就在，不用等下一拍。 */
.card-stack:not(:has(> .stack-pile > .stack-layer > :not(.stack-bar))) { display: none; }
.stack-pile { position: relative; display: grid; padding-bottom: var(--peek); min-width: 0; touch-action: pan-y; user-select: none; }
/* 拖出这一栏时盖在旁边那栏上面，不被切断。 */
.card-stack.is-lifted { position: relative; z-index: 6; }
.stack-layer { position: relative; display: grid; grid-area: 1 / 1; min-width: 0; container-type: inline-size; transform-origin: 50% 100%; transition: transform 420ms var(--ease-out); }
.is-held .stack-layer { transition: none; will-change: transform; }
/* 飞着的那张不参与定高；底下的样式已经是「在最底下」，飞完直接接上。 */
.stack-layer.thrown { position: absolute; inset: 0 0 auto; grid-area: auto; transition: none; pointer-events: none; }
/* 压在后面的不参与定高：和最上面那张一样高，多出来的裁掉。
   grid-area 要放开：绝对定位的格子以网格线为准，留着会整张偏出去。 */
.stack-pile { --card-min: calc(var(--level, 0px) + var(--grow, 0px)); }
:where(.card-stack:not(.even)) .stack-layer > :deep(:not(.stack-bar)) { min-height: var(--card-min); }
.stack-layer.under { position: absolute; inset: auto 0 var(--peek); grid-area: auto; }
.stack-layer.under > :deep(:not(.stack-bar)) { overflow: hidden; }
:where(.card-stack:not(.even)) .stack-layer.under > :deep(:not(.stack-bar)) { height: var(--card-min); min-height: 0; }
.sizing { --card-min: 0px !important; }
.sizing .stack-layer { align-items: start; }
.sizing .stack-layer.under > :deep(:not(.stack-bar)) { height: auto; }
.even .stack-layer:is(.under, .thrown) { position: relative; inset: auto; grid-area: 1 / 1; }
/* 一样高的一叠：压在后面的和甩出去的也撑满整格，这一叠永远是最高那张的高度，换到哪张都不变。 */
.even .stack-layer.under > :deep(:not(.stack-bar)) { height: auto; }
/* 露出来的那道底边只露卡身，不露里面的字；下一张升上来时撤掉。甩走的那张在外面绕的时候就盖好，落回去那一刻没有变化。 */
.stack-layer::after { position: absolute; z-index: 9; right: 0; bottom: 0; left: 0; height: 72px; border-radius: 0 0 var(--radius-lg) var(--radius-lg); background: var(--mat-card-solid); box-shadow: inset 0 -1px 0 var(--mat-line); opacity: 0; content: ''; pointer-events: none; transition: opacity 160ms ease; }
.stack-layer.under::after { opacity: 1; }
.stack-layer.thrown::after { opacity: 1; transition: opacity 180ms ease 260ms; }
.is-held .stack-layer.next::after { opacity: 0; }
/* 一叠里的卡都是实底：后面那张的字不能从前面透出来。 */
.stack-layer > :deep(:not(.stack-bar)) { min-width: 0; background-color: var(--mat-card-solid); }
.stack-pile .stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox)) { border-radius: var(--radius-lg); padding: 18px; background: var(--mat-card); box-shadow: var(--mat-rim), var(--mat-shadow); }
.stack-layer > :deep(:is(.feedback-card, .journal-card, .coach-inbox, .deviation)) { align-content: space-between; }
/* 几张卡的标题行一样高，换卡时标题不上下跳。 */
.stack-layer > :deep(.deviation) { padding: 18px; }
.stack-pile .stack-layer > :deep(.feedback-card) { padding-block: 12px; }
.stack-layer :deep(:is(.fb-head, .jc-head, .ci-head)), .stack-layer :deep(.deviation > header) { min-height: 36px; align-items: center; }
/* 顶上的短横条：每张卡自己带一条，跟着卡走。按得到的是上面单独的一整块，不动。 */
.stack-bar { position: absolute; z-index: 10; top: 7px; left: 50%; width: 34px; height: 4px; margin-left: -17px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 20%, transparent); pointer-events: none; transition: background var(--dur-fast) ease, scale var(--dur-base) var(--ease-out); }
.stack-pile:has(.stack-grip:hover) .stack-bar, .is-held .stack-bar { background: color-mix(in srgb, var(--ink) 42%, transparent); scale: 1.2 1; }
.stack-grip { position: absolute; top: 0; left: 50%; z-index: 35; width: 96px; height: 20px; margin-left: -48px; padding: 0; border: 0; background: none; cursor: grab; touch-action: none; }
.is-held, .is-held .stack-grip { cursor: grabbing; }
.stack-grip:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 10px; }
.stack-edge { position: absolute; right: 24px; bottom: 0; left: 24px; padding: 0; border: 0; background: none; cursor: pointer; z-index: 22; }
/* 滑条：一共几张、现在是第几张。按住左右拖，经过哪张就换到哪张。 */
.stack-rail { justify-self: center; display: grid; align-items: center; width: calc(var(--count) * 34px); max-width: 80%; height: 24px; margin-top: 8px; border-radius: 12px; cursor: grab; touch-action: none; }
.leveled > .stack-rail { margin-bottom: -8px; }
.stack-rail.held { cursor: grabbing; }
.stack-rail span { display: block; height: 6px; border-radius: 3px; background: color-mix(in srgb, var(--ink) 12%, transparent); transition: scale var(--dur-base) var(--ease-out); }
.stack-rail i { display: block; width: calc(100% / var(--count)); height: 100%; border-radius: inherit; background: color-mix(in srgb, var(--ink) 62%, transparent); transition: transform 420ms var(--ease-out), background var(--dur-base) ease; }
.stack-rail:is(:hover, .held) span { scale: 1 1.5; }
.stack-rail:is(:hover, .held) i { background: var(--ink); }
.stack-rail.held i { transition: background var(--dur-base) ease; }
.stack-rail:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .stack-layer, .stack-rail span, .stack-rail i { transition: none; } }
</style>
