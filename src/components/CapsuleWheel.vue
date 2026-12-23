<script setup lang="ts" generic="T extends string | number">
/* 胶囊传送带（Apple 相机模式滚轮的网页版），给长列表用：语言、日期格式、AI 服务商。
 * 两到五项的用 SegmentTrack——同一套凹槽和凸起胶囊，只是不转。
 *
 * 选项排在一条看不见的圆柱面上：选中的那一项永远停在胶囊正中，两边的选项
 * 像传送带转过扶梯拐角一样侧转、缩小、变淡，到胶囊边缘被渐隐吃掉——没有硬边。
 * `loop` 时首尾相接：停在第一项，左边露出的是最后几项，不会空出半截胶囊。
 *
 * 手势：按住左右拖（竖向时上下拖），松手按速度吸附到最近一项；滚轮一格一项
 * （`tapToScroll` 时要先点过或拖过，不然滚页面时指针路过就把它转了）；
 * 点两侧的选项直接转过去；←/→（↑/↓）、Home/End 同样可用。
 *
 * 位置是一个连续的浮点下标 `pos`，所有项的形变都由它算出来，拖动和吸附动画
 * 只改这一个数；选中值在动画停稳以后才提交——切语言会重绘整页，放在动画
 * 中途提交会让滚轮卡一下。
 *
 * 根上带 data-ash-skip：换语言的「化灰」按文字的外接框把字平着画出来，而这里的字是沿圆柱侧转的，
 * 平着画出来的灰和蒙在新字上的那层糊底都和真字错开一截——设置页语言轮换语言时的「残影」。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { fontsReady } from '../lib/fontsReady';
import Icon, { type IconName } from './Icon.vue';
import { useGlassLens } from '../composables/useGlassLens';
import { lensSpan, RESTING } from '../lib/glassGroup';
import { useGlassMember } from '../composables/useGlassGroup';
import { lessMotion } from '../lib/motion/lessMotion';

export type WheelItem<T extends string | number> = { value: T; label: string; icon?: IconName; image?: string };

const props = withDefaults(defineProps<{
  items: WheelItem<T>[];
  modelValue: T;
  ariaLabel?: string;
  orientation?: 'horizontal' | 'vertical';
  /** 胶囊可视宽度（横向）或高度（竖向），px。 */
  span?: number;
  /** 只显示图标，标签进 aria。 */
  iconOnly?: boolean;
  disabled?: boolean;
  /** 首尾相接。 */
  loop?: boolean;
  /** 胶囊宽度跟着选中项走：镜片 + 两侧各露出这么多像素的邻项。给了它 `span` 只作初值。
   *  顶栏语言用它：「中文」一枚小胶囊，「Português (Portugal)」就撑宽，不再挤在一起。 */
  fitPeek?: number;
  /** `inset` 表单里的凹槽底；`bare` 放进已经是玻璃的按钮组里（没有自己的底）。 */
  variant?: 'inset' | 'bare';
  /** 镜片里那一项本身是个按钮（「交给 ChatGPT」）：单击它、或按 Enter / 空格，发出 `activate`。 */
  activatable?: boolean;
  /** 不挂折射透镜：放在毛玻璃底栏里的滚轮（祖先有背景滤镜时透镜只取样得到一块暗色，悬停 / 转动时整块发黑）。 */
  plain?: boolean;
  /** 点过、拖过或聚焦以后滚轮才转它，指针离开就收回；没点过时滚轮照常滚页面。语言轮用它。 */
  tapToScroll?: boolean;
}>(), {
  tapToScroll: false,
  plain: false,
  orientation: 'horizontal',
  span: 148,
  iconOnly: false,
  disabled: false,
  loop: false,
  fitPeek: undefined,
  variant: 'inset',
  activatable: false,
});

const emit = defineEmits<{ 'update:modelValue': [value: T]; activate: [] }>();

const root = ref<HTMLElement | null>(null);
/* 玻璃（lib/glassLens.ts）：镜片是同一块玻璃——停着时是底色 + 一圈玻璃边，转动时底色化开、里面换成
   会放大边缘的透镜（经过镜片边的字被拉开、微微糊、泛一点乳白），停稳后原样回来。转动时只有透镜的那圈边，
   镜片自己的边隐去，不会「两层透镜」叠在一起（2026-10-01 反馈）；停着时只有镜片自己的边，没有斜对角高光。 */
const refractEl = ref<HTMLElement | null>(null);
const refract = useGlassLens(refractEl, 'thumb', !props.plain);
const itemEls = ref<HTMLElement[]>([]);
const sizes = ref<number[]>([]);
const vertical = computed(() => props.orientation === 'vertical');
const count = () => props.items.length;
const looping = () => props.loop && count() > 2;
const mod = (value: number, n: number) => ((value % n) + n) % n;

const indexOf = (value: T) => Math.max(0, props.items.findIndex((item) => item.value === value));
const pos = ref(indexOf(props.modelValue));
let target = pos.value;
let velocity = 0;
let raf = 0;
let lastTs = 0;
const dragging = ref(false);
/** 吸附动画进行中：只有动着的时候才给每一项单独开合成层。 */
const animating = ref(false);

/** 相邻两项之间的空隙（沿圆柱表面量），px。 */
const GAP = 12;
const reducedMotion = () => lessMotion();

const measure = () => {
  // 藏着的时候（display: none）每一项都量成 0：留着上次的宽度，不然再出现时先窄成一小条，顶栏会误判成放得下。
  if (sizes.value.length === itemEls.value.length && !root.value?.offsetParent && !root.value?.offsetWidth) return;
  sizes.value = itemEls.value.map((el) => (vertical.value ? el.offsetHeight : el.offsetWidth));
};
/* 选项沿圆柱表面按各自的宽度排开（弧长布局）：长标签不会把短标签挤出视野。
   centers[i] 是第 i 项中心在「展开的圆柱面」上的位置；pos 是浮点下标，
   在相邻两项的中心之间线性插值成一个弧长位置。 */
const centers = computed(() => {
  const out: number[] = [];
  let cursor = 0;
  sizes.value.forEach((size, index) => {
    const half = size / 2;
    cursor += index === 0 ? half : (sizes.value[index - 1]! / 2) + GAP + half;
    out.push(cursor);
  });
  return out;
});
/** 首尾相接时一整圈的弧长。 */
const circumference = computed(() => sizes.value.reduce((sum, size) => sum + size + GAP, 0));

const arcAt = (p: number): number => {
  const list = centers.value;
  if (!list.length) return 0;
  const last = list.length - 1;
  if (looping()) {
    const n = list.length;
    const turns = Math.floor(p / n);
    const r = p - turns * n;
    const lo = Math.floor(r);
    const next = lo + 1 < n ? list[lo + 1]! : list[0]! + circumference.value;
    return turns * circumference.value + list[lo]! + (r - lo) * (next - list[lo]!);
  }
  if (p <= 0) return list[0]! + p * ((list[1] ?? list[0]! + 60) - list[0]!);
  if (p >= last) return list[last]! + (p - last) * (list[last]! - (list[last - 1] ?? list[last]! - 60));
  const lo = Math.floor(p);
  return list[lo]! + (p - lo) * (list[lo + 1]! - list[lo]!);
};
/** arcAt 的反函数：拖动时手指走过的弧长换回浮点下标。 */
const posAt = (arc: number): number => {
  const list = centers.value;
  if (list.length < 2) return 0;
  const last = list.length - 1;
  if (looping()) {
    const n = list.length;
    const c = circumference.value;
    const turns = Math.floor((arc - list[0]!) / c);
    const a = arc - turns * c;
    let lo = 0;
    while (lo < last && list[lo + 1]! <= a) lo += 1;
    const next = lo + 1 < n ? list[lo + 1]! : list[0]! + c;
    return turns * n + lo + (a - list[lo]!) / (next - list[lo]!);
  }
  if (arc <= list[0]!) return (arc - list[0]!) / (list[1]! - list[0]!);
  if (arc >= list[last]!) return last + (arc - list[last]!) / (list[last]! - list[last - 1]!);
  let lo = 0;
  while (lo < last - 1 && list[lo + 1]! < arc) lo += 1;
  return lo + (arc - list[lo]!) / (list[lo + 1]! - list[lo]!);
};
/** 胶囊实际的可视宽度：固定 span，或（fitPeek）跟着镜片伸缩。 */
const liveSpan = computed(() => {
  if (props.fitPeek === undefined || vertical.value || !sizes.value.length) return props.span;
  return Math.round(lensSize.value + 22 + props.fitPeek * 2);
});
/** 圆柱半径：比胶囊可视宽度的一半略大，边缘那一项转过拐角但仍认得出来。 */
const radius = computed(() => liveSpan.value * 0.62);

const clampPos = (value: number) => (looping() ? value : Math.min(count() - 1, Math.max(0, value)));
/** 拖过两端时的橡皮筋：越界部分只走三分之一。首尾相接时没有两端。 */
const rubber = (value: number) => {
  if (looping()) return value;
  const last = count() - 1;
  if (value < 0) return value / 3;
  if (value > last) return last + (value - last) / 3;
  return value;
};

const itemStyle = (index: number) => {
  let offset = (centers.value[index] ?? 0) - arcAt(pos.value);
  if (looping() && circumference.value > 0) offset -= circumference.value * Math.round(offset / circumference.value);
  const rad = Math.max(-1.75, Math.min(1.75, offset / radius.value));
  const angle = rad * 180 / Math.PI;
  const shift = radius.value * Math.sin(rad);
  const depth = radius.value * (Math.cos(rad) - 1);
  const far = Math.min(1, Math.abs(rad) / 1.5);
  // 不加模糊：每一项每帧换一个 blur 半径就得重新栅格化，拖动时一闪一闪的。远近只靠透明度。
  const move = vertical.value
    ? `translate3d(-50%, calc(-50% + ${shift}px), ${depth}px) rotateX(${-angle}deg)`
    : `translate3d(calc(-50% + ${shift}px), -50%, ${depth}px) rotateY(${angle}deg)`;
  // 「选中」的程度随离正中的距离连续变化：拖过一项时字色和粗细是渐变过去的，
  // 不再在跨过中线那一帧从常规体跳成粗体（那一下就是「字闪一下」）。
  const width = sizes.value[index] || 40;
  const on = Math.max(0, 1 - Math.abs(offset) / (width * 0.8));
  return {
    transform: move,
    opacity: Math.abs(rad) >= 1.6 ? 0 : 1 - far * 0.75,
    zIndex: 100 - Math.round(Math.abs(rad) * 20),
    '--on': on.toFixed(3),
  };
};

/** 中间那块镜片的尺寸在相邻两项之间插值，拖动时跟着内容伸缩。 */
const lensSize = computed(() => lensSpan(sizes.value, looping() ? pos.value : clampPos(pos.value), looping()));
/** 外层有玻璃组时报上去：转动 / 吸附中算浮起（lib/glassGroup.ts）。 */
useGlassMember('wheel', () => refractEl.value, () => ({ ...RESTING, active: dragging.value || animating.value }));
const lensStyle = computed(() => {
  if (vertical.value) return { height: `${lensSize.value + 14}px` };
  return { width: `${lensSize.value + (props.iconOnly ? 14 : 22)}px` };
});

const settleIndex = () => (looping() ? mod(Math.round(target), count()) : Math.round(clampPos(target)));
const settle = () => {
  const item = props.items[settleIndex()];
  if (item && item.value !== props.modelValue) emit('update:modelValue', item.value);
};

/* 临界阻尼弹簧：没有过冲，也没有「慢慢蹭到位」的尾巴。 */
const tick = (ts: number) => {
  const dt = Math.min(34, lastTs ? ts - lastTs : 16.7) / 1000;
  lastTs = ts;
  const omega = 22;
  const x = pos.value - target;
  const accel = -omega * omega * x - 2 * omega * velocity;
  velocity += accel * dt;
  pos.value += velocity * dt;
  // 看上去已经停住就交值（离目标不到 0.01 格、几乎不动）：不再等最后那段肉眼看不出的 0.002 格尾巴。
  // 10-12 下午试过 0.1 格就交，滚轮还在转换语言已经开始，用户说节奏太急；换场也会把还在转的滚轮冻在快照里。
  if (!committed && Math.abs(pos.value - target) < 0.01 && Math.abs(velocity) < 0.3) {
    committed = true;
    settle();
  }
  if (Math.abs(pos.value - target) < 0.002 && Math.abs(velocity) < 0.01) {
    pos.value = target;
    velocity = 0;
    raf = 0;
    lastTs = 0;
    animating.value = false;
    settle();
    return;
  }
  raf = requestAnimationFrame(tick);
};
let committed = false;
const animateTo = (index: number) => {
  target = clampPos(Math.round(index));
  committed = false;
  if (reducedMotion()) {
    pos.value = target;
    settle();
    return;
  }
  if (!raf) {
    animating.value = true;
    raf = requestAnimationFrame(tick);
  }
};
/** 转到第 index 项；首尾相接时走最近的那条路。 */
const turnTo = (index: number) => {
  if (!looping()) { animateTo(index); return; }
  const n = count();
  animateTo(index + n * Math.round((pos.value - index) / n));
};

/* —— 拖动 —— */
let gesture: { id: number; hit: number; start: number; startArc: number; last: number; time: number; v: number; moved: boolean } | null = null;
const coord = (event: PointerEvent) => (vertical.value ? event.clientY : event.clientX);
/** 当前位置附近一格有多宽（弧长），甩动速度换算成格数时用。 */
const pxPerItem = () => {
  const n = count();
  const p = looping() ? mod(Math.round(pos.value), n) : Math.round(Math.min(n - 1, Math.max(0, pos.value)));
  const list = centers.value;
  const next = list[p + 1] ?? list[p - 1];
  return next === undefined || list[p] === undefined ? 60 : Math.abs(next - list[p]!);
};
const layoutScale = () => {
  const el = root.value;
  if (!el || !el.offsetWidth) return 1;
  return el.getBoundingClientRect().width / el.offsetWidth || 1;
};

const onDown = (event: PointerEvent) => {
  if (props.disabled || event.button !== 0 || !event.isPrimary || !root.value) return;
  arm();
  cancelAnimationFrame(raf);
  raf = 0;
  animating.value = false;
  lastTs = 0;
  velocity = 0;
  // 按下时就记住点的是哪一项：抓住指针以后，pointerup 的 target 会变成整个胶囊。
  const hit = (event.target as Element).closest<HTMLElement>('[data-wheel-index]');
  gesture = { id: event.pointerId, hit: hit ? Number(hit.dataset.wheelIndex) : -1, start: coord(event), startArc: arcAt(pos.value), last: coord(event), time: event.timeStamp, v: 0, moved: false };
  root.value.setPointerCapture(event.pointerId);
};
const onMove = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  const delta = (coord(event) - g.start) / layoutScale();
  if (!g.moved && Math.abs(delta) < 4) return;
  g.moved = true;
  dragging.value = true;
  const dt = Math.max(1, event.timeStamp - g.time);
  g.v = ((coord(event) - g.last) / layoutScale()) / dt;
  g.last = coord(event);
  g.time = event.timeStamp;
  pos.value = rubber(posAt(g.startArc - delta));
  event.preventDefault();
};
const onUp = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  dragging.value = false;
  if (root.value?.hasPointerCapture(event.pointerId)) root.value.releasePointerCapture(event.pointerId);
  // pointercancel（Alt+Tab 丢了捕获）不是点击：以前按住语言再切走，语言就被换了。回到最近的一项。
  if (event.type !== 'pointerup') {
    animateTo(pos.value);
    return;
  }
  if (!g.moved) {
    // 点击：点到哪一项就转到哪一项；两项时点哪儿都是换到另一项。
    const current = looping() ? mod(Math.round(pos.value), count()) : Math.round(pos.value);
    if (g.hit >= 0 && g.hit !== current) turnTo(g.hit);
    else if (props.activatable && (g.hit === current || g.hit < 0)) { animateTo(pos.value); emit('activate'); }
    else if (count() === 2) turnTo(1 - current);
    else animateTo(pos.value);
    return;
  }
  const flick = event.timeStamp - g.time < 90 ? g.v : 0;
  // 甩一下相当于再往前走 ~140ms 的距离。
  const projected = pos.value - (flick * 140) / pxPerItem();
  velocity = -(flick * 1000) / pxPerItem() * 0.4;
  animateTo(projected);
};

/* —— 滚轮：攒够一格走一项 —— */
let wheelAcc = 0;
let armed = false;
const arm = () => { armed = true; };
const disarm = () => { armed = false; wheelAcc = 0; };
const onWheel = (event: WheelEvent) => {
  if (props.disabled || (props.tapToScroll && !armed)) return;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (!delta) return;
  event.preventDefault();
  wheelAcc += delta;
  if (Math.abs(wheelAcc) < 40) return;
  const steps = Math.sign(wheelAcc);
  wheelAcc = 0;
  animateTo(Math.round(target) + steps);
};

const onKeydown = (event: KeyboardEvent) => {
  if (props.disabled) return;
  const current = Math.round(target);
  if (props.activatable && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    emit('activate');
    return;
  }
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (step !== undefined) {
    event.preventDefault();
    animateTo(current + step);
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    turnTo(event.key === 'Home' ? 0 : count() - 1);
  }
};

watch(() => props.modelValue, (value) => {
  if (gesture) return;
  const index = indexOf(value);
  const current = looping() ? mod(Math.round(target), count()) : Math.round(target);
  if (index !== current || Math.abs(pos.value - target) > 0.001) turnTo(index);
});
// 项数变少：目标钳回范围内，弹簧不会停在不存在的空槽上。
watch(() => props.items.length, () => {
  if (!looping() && target > count() - 1) animateTo(count() - 1);
});
watch(() => props.items.map((item) => item.label).join('\u0000'), async () => {
  await nextTick();
  measure();
});

let observer: ResizeObserver | null = null;
onMounted(() => {
  measure();
  void fontsReady().then(measure);
  observer = new ResizeObserver(measure);
  for (const el of itemEls.value) observer.observe(el);
  root.value?.addEventListener('wheel', onWheel, { passive: false });
});
onBeforeUnmount(() => {
  // 转到一半被卸掉（对话框关了、页面切走）：目标已经定了，照样提交，不丢这次选择。
  if (raf) settle();
  cancelAnimationFrame(raf);
  observer?.disconnect();
  root.value?.removeEventListener('wheel', onWheel);
});

/** 转到最宽那一项时胶囊有多宽：顶栏按它留位置，拖动途中胶囊撑宽也不会压到别的控件。 */
const widestSpan = () => {
  if (props.fitPeek === undefined || vertical.value || !sizes.value.length) return props.span;
  return Math.round(Math.max(...sizes.value) + 22 + props.fitPeek * 2);
};
/* 顶栏量排版时要同步拿到新宽度：标签换成短码以后，不能等 ResizeObserver 下一帧才量。 */
defineExpose({ measure, widestSpan });

const current = computed(() => props.items[indexOf(props.modelValue)]);
</script>

<template>
  <div
    ref="root"
    :class="['capsule-wheel', `is-${orientation}`, `is-${variant}`, {
      'is-dragging': dragging, 'is-animating': animating, 'is-fit': fitPeek !== undefined, 'is-icon-only': iconOnly, 'is-disabled': disabled,
      'has-lens': refract.active.value,
    }]"
    :style="vertical ? { height: `${span}px` } : { width: `${liveSpan}px` }"
    role="slider"
    tabindex="0"
    data-ash-skip
    :aria-label="ariaLabel"
    :aria-valuemin="0"
    :aria-valuemax="items.length - 1"
    :aria-valuenow="indexOf(modelValue)"
    :aria-valuetext="current?.label"
    :aria-disabled="disabled || undefined"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @lostpointercapture="onUp"
    @pointerleave="disarm"
    @focus="arm"
    @blur="disarm"
    @keydown="onKeydown"
  >
    <span class="wheel-lens" aria-hidden="true" :style="lensStyle"></span>
    <div class="wheel-drum" aria-hidden="true">
      <span
        v-for="(item, index) in items"
        :key="String(item.value)"
        ref="itemEls"
        :data-wheel-index="index"
        class="wheel-item"
        :style="itemStyle(index)"
        :title="iconOnly ? item.label : undefined"
      >
        <img v-if="item.image" :src="item.image" alt="" class="wheel-image" draggable="false" />
        <Icon v-else-if="item.icon" :name="item.icon" :size="iconOnly ? 16 : 14" />
        <span v-if="!iconOnly" class="wheel-label">{{ item.label }}</span>
      </span>
    </div>
    <template v-if="refract.active.value">
      <span ref="refractEl" class="wheel-refract" aria-hidden="true" :style="[lensStyle, refract.style()]"></span>
      <span class="wheel-refract wheel-refract-rim" aria-hidden="true" :style="lensStyle"></span>
    </template>
  </div>
</template>

<style scoped>
.capsule-wheel {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  height: 36px;
  overflow: hidden;
  border-radius: 999px;
  outline: none;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
/* 凹槽底和 SegmentTrack 同一套：底画在自己身上，两端渐隐画在转动的那一层上——
   渐隐若落在整个控件上，底和镜片的两端也会一起被吃掉。 */
.capsule-wheel.is-inset { background: var(--cap-track); box-shadow: var(--cap-track-shadow); }
.wheel-drum {
  position: absolute;
  inset: 0;
  /* 透视放在转动层自己身上：它带着 mask，本身会被压平，透视得从这一层给到每一项。 */
  perspective: 420px;
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 18%, #000 82%, transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 18%, #000 82%, transparent 100%);
}
.capsule-wheel.is-vertical { width: auto; min-width: 120px; }
.capsule-wheel.is-vertical .wheel-drum {
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 25%, #000 75%, transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0, #000 25%, #000 75%, transparent 100%);
}
.capsule-wheel.is-fit { transition: width var(--dur-base) var(--ease-out); }
.capsule-wheel.is-fit.is-dragging, .capsule-wheel.is-fit.is-animating { transition: none; }
.capsule-wheel.is-dragging { cursor: grabbing; }
.capsule-wheel.is-disabled { opacity: .5; cursor: not-allowed; }
/* 键盘焦点：镜片亮一点，不画描边（不要绿圈，2026-10-01）。 */
.capsule-wheel:focus-visible .wheel-lens { filter: brightness(1.18); }

/* 正中的镜片：选中项永远在它上面。宽度随拖动在两项之间插值。 */
.wheel-lens {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 50%;
  display: flex;
  align-items: center;
  min-width: 30px;
  border-radius: 999px;
  background: var(--cap-thumb);
  box-shadow: var(--cap-thumb-rim);
  translate: -50% 0;
  transition: scale var(--dur-base) var(--ease-spring);
}
.capsule-wheel.is-bare .wheel-lens { background: var(--cap-glass-thumb); box-shadow: var(--cap-glass-thumb-rim); }
.is-vertical .wheel-lens { top: 50%; bottom: auto; left: 3px; right: 3px; translate: 0 -50%; min-width: 0; }
.capsule-wheel.is-dragging .wheel-lens { scale: 1.06 1.1; }
/* 透镜和玻璃边：和镜片同位置、同大小，盖在转动的字上面。玻璃本身不缩放（缩放会把透过它的字重采样得发糊），
   所以开着折射时镜片拖动也不放大。 */
.wheel-refract {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 50%;
  min-width: 30px;
  border-radius: 999px;
  translate: -50% 0;
  pointer-events: none;
  opacity: 0;
  /* 停着时不可见（不只是透明）：透明的透镜照样要算位移滤镜，换主题时拖慢整页重画。淡出放完再藏。 */
  visibility: hidden;
  transition: opacity 160ms ease, visibility 0s linear 160ms;
}
/* 玻璃边：只在转动时浮现；停着时是镜片自己（底色 + 自己的边），和胶囊选择器停着时的平胶囊一样
   （第五版，2026-10-01：停着时那圈斜对角高光描边「像个餐盒」）。 */
.wheel-refract-rim { box-shadow: var(--lens-glass-rim); }
.wheel-refract-rim::before {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.2px;
  border-radius: inherit;
  background: var(--lens-glass-specular);
  -webkit-mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
.is-vertical .wheel-refract { top: 50%; bottom: auto; left: 3px; right: 3px; translate: 0 -50%; min-width: 0; }
.capsule-wheel.is-dragging .wheel-refract, .capsule-wheel.is-animating .wheel-refract { opacity: 1; visibility: visible; transition-delay: 0s; }
.capsule-wheel.has-lens .wheel-lens { transition: scale var(--dur-base) var(--ease-spring), opacity 200ms ease; }
.capsule-wheel.has-lens:is(.is-dragging, .is-animating) .wheel-lens { scale: none; opacity: 0; transition: opacity 90ms ease; }

.wheel-item {
  position: absolute;
  top: 50%;
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 11px;
  --on: 0;
  color: color-mix(in srgb, var(--cap-ink) calc(var(--on) * 100%), var(--muted));
  font-size: var(--fs-sm);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  backface-visibility: hidden;
}
/* 不在拖动开始 / 结束时切 will-change：切一次整层文字重新栅格化（灰阶 ↔ 子像素抗锯齿），
   看上去就是「一按下字就闪一下」。项本身是 3D 变换，一直在合成层上。 */
.is-icon-only .wheel-item { padding: 0 7px; }
/* 选中只靠颜色，不换粗细（和 iOS 的滚轮一样）：以前常规体和粗体两份叠在一格里按 --on 交叉淡入淡出，
   转到一半两份各半透明、粗体又更宽，词尾就分成两份——「Englissh」「Espaañol」（2026-10-01 反馈）。 */
.wheel-label { display: inline-block; font-weight: 600; }
.wheel-image { width: 18px; height: 18px; flex: 0 0 18px; border-radius: 5px; pointer-events: none; }

</style>
