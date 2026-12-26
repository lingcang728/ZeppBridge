<script setup lang="ts">
/* 日期滚轮的一列（年 / 月 / 日），iOS 那种竖着转的鼓：选中项停在正中的玻璃带里，上下
 * 的项沿圆柱转走、变小、变淡。
 *
 * 手势：鼠标滚轮——慢拨一格走一项，快拨逐级加速（lib/wheel/momentum.ts）；按住上下拖，
 * 松手按甩动速度继续滑一段再吸附；↑/↓ 一项、PageUp/PageDown 五项。
 * 位置是连续的浮点下标，所有项的形变都由它算。
 *
 * 值在**定下目标的那一刻**提交（松手、按键、拨滚轮），不等停稳：以前停稳才提交，值要在
 * 停手后 300–500ms 才变——转动中关对话框就丢了这次选择，快速选完立刻点保存存的是上一个值。
 * 转动中外部改了值（日期选择器按月末 / 上下限钳位）就改道去那里，不再用旧目标覆盖回去。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createGlide } from '../lib/wheel/glide';
import { newWheelAccel, wheelSteps } from '../lib/wheel/momentum';
import { useGlassLens } from '../composables/useGlassLens';
import { lessMotion } from '../lib/motion/lessMotion';

const props = withDefaults(defineProps<{
  items: { value: number; label: string }[];
  modelValue: number;
  label: string;
  /** 露几行（奇数），正中一行是选中项。 */
  rows?: 3 | 5;
}>(), { rows: 5 });
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

/** 每一行的高度（px）。 */
const ROW = 34;

const root = ref<HTMLElement | null>(null);
/* 折射（lib/glassLens.ts）：玻璃带上面再盖一块同样大小的玻璃，滚动时从带子上下沿经过的数字被弯折，
   带子正中原样清楚。只在转动时浮起来。 */
const refractEl = ref<HTMLElement | null>(null);
const refract = useGlassLens(refractEl, 'thumb');
const indexOf = (value: number) => Math.max(0, props.items.findIndex((item) => item.value === value));
const pos = ref(indexOf(props.modelValue));
const moving = ref(false);
const last = () => props.items.length - 1;
const clamp = (value: number) => Math.min(last(), Math.max(0, value));

const commit = (index: number) => {
  const item = props.items[Math.round(clamp(index))];
  if (item && item.value !== props.modelValue) emit('update:modelValue', item.value);
};
const glide = createGlide({
  read: () => pos.value, write: (value) => { pos.value = value; }, last, settle: commit,
  moving: (is) => { moving.value = is; }, reduced: () => lessMotion(),
});

/* —— 滚轮 —— */
const accel = newWheelAccel();
const onWheel = (event: WheelEvent) => {
  event.preventDefault();
  const steps = wheelSteps(accel, event.deltaY || event.deltaX, event.deltaMode, event.timeStamp);
  if (steps) glide.to(glide.target + steps);
};

/* —— 拖动 —— */
let gesture: { id: number; y: number; start: number; moved: boolean; caught: boolean } | null = null;
const onDown = (event: PointerEvent) => {
  if (event.button !== 0 || !root.value) return;
  const caught = glide.running;
  glide.grab();
  gesture = { id: event.pointerId, y: event.clientY, start: pos.value, moved: false, caught };
  root.value.setPointerCapture(event.pointerId);
};
const onMove = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  if (!g.moved) {
    if (Math.abs(event.clientY - g.y) < 4) return;
    // 从过了门槛的这一点算起，数字不会先跳 4px。
    g.moved = true;
    g.y = event.clientY;
    moving.value = true;
  }
  const raw = g.start - (event.clientY - g.y) / ROW;
  // 拖过两端时只走三分之一，像橡皮筋。
  glide.drag(raw < 0 ? raw / 3 : raw > last() ? last() + (raw - last()) / 3 : raw, event.timeStamp);
};
const onUp = (event: PointerEvent) => {
  const g = gesture;
  if (!g || g.id !== event.pointerId) return;
  gesture = null;
  if (root.value?.hasPointerCapture(event.pointerId)) root.value.releasePointerCapture(event.pointerId);
  // pointercancel（Alt+Tab 丢了捕获、系统手势抢走）不是点击：它的坐标不可信，回到最近的一项。
  if (event.type !== 'pointerup') { glide.to(pos.value); return; }
  if (g.moved) { glide.release(event.timeStamp); return; }
  // 转着的时候按一下是叫停，停在手下这一项；停着时点上下的项才是转过去。
  if (g.caught) { glide.to(pos.value); return; }
  const rect = root.value!.getBoundingClientRect();
  glide.to(pos.value + Math.round((event.clientY - (rect.top + rect.height / 2)) / ROW));
};

const onKey = (event: KeyboardEvent) => {
  const step = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[event.key];
  if (step !== undefined) { event.preventDefault(); glide.to(glide.target + step); }
  else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); glide.to(event.key === 'Home' ? 0 : last()); }
};

watch(() => props.modelValue, (value) => {
  if (gesture) return;
  const index = indexOf(value);
  if (index !== glide.target) glide.to(index);
});
// 项数变了（换月份后日子变少）：目标和位置都钳回范围内，不让弹簧停在一个不存在的空槽上。
watch(() => props.items.length, () => {
  if (glide.target > last()) glide.to(last());
  if (pos.value > last()) pos.value = last();
});

onMounted(() => root.value?.addEventListener('wheel', onWheel, { passive: false }));
onBeforeUnmount(() => {
  // 拖到一半关掉：按此刻停在正中的那一项提交。
  if (gesture?.moved) commit(pos.value);
  glide.stop();
  root.value?.removeEventListener('wheel', onWheel);
});

const RADIUS = ROW * 2.3;
const itemStyle = (index: number) => {
  const d = index - pos.value;
  if (Math.abs(d) > props.rows / 2 + 1) return { visibility: 'hidden' as const };
  const rad = Math.max(-1.4, Math.min(1.4, (d * ROW) / RADIUS));
  return {
    transform: `translateY(${(RADIUS * Math.sin(rad)).toFixed(2)}px) rotateX(${(-rad * 180 / Math.PI).toFixed(2)}deg)`,
    opacity: Math.max(0, 1 - Math.abs(d) * 0.3).toFixed(3),
  };
};
/* 只挂看得见的几行：每一行都是单独的合成层，年份一百行全挂着，弹窗第一次打开要多等一两百毫秒。 */
const first = computed(() => Math.max(0, Math.round(pos.value) - 4));
const shown = computed(() => props.items.slice(first.value, Math.round(pos.value) + 5).map((item, index) => ({ item, index: first.value + index })));
const active = computed(() => Math.round(clamp(pos.value)));
const current = computed(() => props.items[indexOf(props.modelValue)]);
</script>

<template>
  <div
    ref="root"
    :class="['wheel-col', { moving, 'has-lens': refract.active.value }]"
    :style="{ height: `${ROW * rows}px` }"
    role="spinbutton"
    tabindex="0"
    :aria-label="label"
    :aria-valuenow="modelValue"
    :aria-valuetext="current?.label"
    @pointerenter="refract.prime()"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @keydown="onKey"
  >
    <span class="band" aria-hidden="true" :style="{ height: `${ROW}px` }" />
    <div class="drum" aria-hidden="true">
      <span v-for="{ item, index } in shown" :key="item.value" :class="['cell', { on: index === active }]" :style="itemStyle(index)">{{ item.label }}</span>
    </div>
    <template v-if="refract.active.value">
      <span ref="refractEl" class="band-refract" aria-hidden="true" :style="[{ height: `${ROW}px` }, refract.style()]" />
      <span class="band-refract band-refract-rim" aria-hidden="true" :style="{ height: `${ROW}px` }" />
    </template>
  </div>
</template>

<style scoped>
.wheel-col {
  position: relative;
  min-width: 0;
  overflow: hidden;
  border-radius: 18px;
  outline: none;
  cursor: ns-resize;
  touch-action: none;
  user-select: none;
}
/* 键盘焦点：玻璃带亮一点，不画描边（不要绿圈，2026-10-01）。 */
.wheel-col:focus-visible .band { filter: brightness(1.18); }
/* 正中的玻璃带：选中项停在它里面。 */
.band {
  position: absolute;
  top: 50%;
  right: 4px;
  left: 4px;
  translate: 0 -50%;
  border-radius: 999px;
  background: var(--cap-thumb);
  box-shadow: var(--cap-thumb-rim);
}
/* 透镜（lib/glassLens.ts）和玻璃边：只在转动时浮现；停着时是玻璃带自己（底色 + 自己的边），
   和胶囊选择器停着时的平胶囊一样（第五版，2026-10-01：停着时那圈斜对角高光描边「像个餐盒」）。 */
.band-refract {
  position: absolute;
  top: 50%;
  right: 4px;
  left: 4px;
  translate: 0 -50%;
  border-radius: 999px;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 160ms ease, visibility 0s 160ms;
}
.band-refract-rim { box-shadow: var(--lens-glass-rim); }
.has-lens .band { transition: opacity 200ms ease; }
.has-lens.moving .band { opacity: 0; transition: opacity 90ms ease; }
.band-refract-rim::before {
  content: '';
  position: absolute;
  inset: 0;
  padding: 1.2px;
  border-radius: inherit;
  background: var(--lens-glass-specular);
  -webkit-mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
}
/* 停着时整个不画：透明的折射层照样每帧重算背后，弹窗飞行时会掉帧。 */
.moving .band-refract { opacity: 1; visibility: visible; transition: opacity 160ms ease; }
.drum {
  position: absolute;
  inset: 0;
  perspective: 360px;
  -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 30%, #000 70%, transparent 100%);
  mask-image: linear-gradient(180deg, transparent 0, #000 30%, #000 70%, transparent 100%);
}
.cell {
  position: absolute;
  top: 50%;
  right: 0;
  left: 0;
  margin-top: -17px;
  height: 34px;
  line-height: 34px;
  color: var(--muted);
  font-size: var(--fs-md);
  font-variant-numeric: tabular-nums;
  text-align: center;
  white-space: nowrap;
  backface-visibility: hidden;
  transition: color var(--dur-fast) ease;
}
.moving .cell { will-change: transform, opacity; }
.cell.on { color: var(--cap-ink); font-weight: 650; }
</style>
