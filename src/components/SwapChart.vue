<script setup lang="ts">
/* 换数据时会过渡的图表（切 7 天 / 1 个月 / 6 个月）。
 *
 * 前两版都不对：
 *   - 合并更新、靠 ECharts 补间：7 天和 30 天的点数不一样，ECharts 按下标对点，线在半路
 *     乱折、两端各缺一截；
 *   - 旧图先淡到 0、再让新图从左往右画：中间整块空一拍，十来张图各自整张逐帧重画
 *     560ms，高分屏上又卡又费电。
 *
 * 切范围时两张图有一段是同一段日子：同一条线左右挤过去（lib/motion/rangeSqueeze.ts），看得见的每一帧都是那条线。
 *
 * 接不起来的（换了指标、换了一天、两条纵轴）才交叉溶解：换数据那一刻把画布上的旧图拷一份（一次 drawImage，GPU 上拷贝），
 * 盖在原处；新图不带任何动画一次画好，从下面淡上来，旧图的拷贝同时淡掉、朝时间轴的
 * 方向轻轻缩放一下（范围变长往右收、变短往外放），像同一条线换了个远近。全程画面上
 * 始终有线，只动两块画布的 opacity / transform，都在合成器上。
 *
 * 只有切范围才溶解（lib/chartSwap.ts）：换主题、换语言、同步来了新数据都是原地换掉。
 * 图表自己永远不播 ECharts 的入场 / 更新动画（animation: false）——所以缓存页回场、
 * 换主题重建画布时，也不会再「重画一遍」。 */
import { getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { CHART_THEME, VChart } from '../lib/echartsSetup';
import type { FocusBand, HoverParam, HoverPick } from '../lib/chartHover';
import { SMOOTH_CHART_UPDATE } from '../lib/metricSeries';
import { chartSwapIntent } from '../lib/chartSwap';
import { whenChartsReady } from '../composables/useQueuedOption';
import { currentSweep, sweepDelay, type AshSweep } from '../lib/motion/ashReveal';
import { paced } from '../lib/motion/timing';
import { lessMotion } from '../lib/motion/lessMotion';
import { useChartHold } from '../lib/motion/chartHold';
import { nextSlot } from '../lib/motion/budget';
import { getInstanceByDom } from 'echarts/core';
import { restOf, sceneOf, squeeze, type Squeeze } from '../lib/motion/rangeSqueeze';

defineOptions({ inheritAttrs: false });

const props = defineProps<{ option: Record<string, unknown>; ariaLabel?: string; focusBands?: FocusBand[]; marks?: string[] }>();
const emit = defineEmits<{
  /** 点了指针吸住的那个读数。 */
  click: [param: HoverParam];
  /** 挑日子：点中的一天，或横着拖过的一段。 */
  pick: [pick: HoverPick];
  /** 指针吸到横轴的哪儿（类目轴给下标，时间轴给时刻）；移出时是 null。 */
  axis: [value: number | null];
}>();
const onAxisPointer = (event: unknown) => {
  const value = (event as { axesInfo: { value?: number }[] }).axesInfo[0]?.value;
  emit('axis', value ?? null);
};
/** 没人听点击的图不接 `@click`：悬停层据此决定给不给手型。 */
const instance = getCurrentInstance();
const onClick = instance?.vnode.props?.onClick ? (param: unknown) => emit('click', param as HoverParam) : undefined;
const onPick = instance?.vnode.props?.onPick ? (pick: HoverPick) => emit('pick', pick) : undefined;

const FADE_MS = paced(400);
const SLIDE_MS = paced(560);
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
/** 缩放的幅度：只是个方向感，大了坐标轴上的字会被明显拉宽。 */
const SQUASH = 0.04;

const still = (option: Record<string, unknown>) => ({ ...option, animation: false });

const host = ref<HTMLElement | null>(null);
const canvasHost = ref<HTMLElement | null>(null);
const shown = shallowRef<Record<string, unknown>>(still(props.option));
let incoming: Animation | null = null;
const ghosts = new Set<HTMLCanvasElement>();

const reduced = () => lessMotion();

/* 包在 ChartHold 里、还没放行（卡 → 页形变还在飞）：只放同样大小的空壳。放行以后一帧一张地建图（nextSlot），
   画布淡入——几张图同一帧建会凑成一个几百毫秒的长任务（4× 降速实测 480–600ms）。 */
const hold = useChartHold();
const drawn = ref(!hold || hold.value);
const HOLD_FADE_MS = paced(240);
/* 落地后在首屏里看得见的那几张不押（2026-11-17 用户录屏「心率页打开后顿一下下面的其他选项才出来」：ChartHold 包的是
   模板里写死的「首屏以外」那一段，可 4K 屏上「每日心率范围」就在首屏，整段形变它都是空壳、落地后还空约 260ms）。
   挂上时量一下它离页面顶多远：小于滚动区的高就是首屏，和首屏那张 24 小时图一样在形变途中一帧一张地建（窗口在合成器上飞，
   建图不卡窗口）。展开形变只平移不缩放，页面和它同一道平移，相减就是排版上的距离。 */
const onFirstScreen = (el: HTMLElement): boolean => {
  const page = el.closest<HTMLElement>('.page-host > *');
  const scroller = document.getElementById('main-content');
  if (!page || !scroller) return false;
  return el.getBoundingClientRect().top - page.getBoundingClientRect().top < scroller.clientHeight;
};
const draw = (fade: boolean) => {
  if (drawn.value || !host.value) return;
  drawn.value = true;
  if (!fade) return;
  void nextTick(() => {
    if (!reduced()) canvasHost.value?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: HOLD_FADE_MS, easing: 'ease-out' });
  });
};
if (!drawn.value) {
  const stop = watch(() => hold?.value, (ready) => {
    if (!ready) return;
    stop();
    nextSlot(() => draw(true));
  });
  onMounted(() => {
    // Read geometry after the surrounding page has mounted, before any chart writes its layout.
    requestAnimationFrame(() => {
      if (!drawn.value && host.value && onFirstScreen(host.value)) nextSlot(() => draw(false));
    });
  });
}

/** 把画布上此刻的样子拷一份，铺在同一个位置。 */
const snapshot = (el: HTMLElement): HTMLCanvasElement | null => {
  const source = canvasHost.value?.querySelector('canvas');
  if (!source || !source.width || !source.height) return null;
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  const context = copy.getContext('2d');
  if (!context) return null;
  context.drawImage(source, 0, 0);
  copy.className = 'swap-chart-ghost';
  copy.setAttribute('aria-hidden', 'true');
  el.appendChild(copy);
  ghosts.add(copy);
  return copy;
};

const dropGhost = (ghost: HTMLCanvasElement) => {
  ghosts.delete(ghost);
  ghost.remove();
};

/** 换语言：旧图（旧语言的坐标字）先盖着，涟漪扫到这张图时交叉溶解成新图。 */
const LOCALE_FADE_MS = 460;
/** 这一圈涟漪里已经盖好旧图了：同一圈里又来新数据（排队更新）只换底下的新图，不再拷一份（那时画布上已是新图）。 */
let pendingSweep: AshSweep | null = null;
const localeCrossfade = (active: AshSweep, el: HTMLElement, chart: HTMLElement, next: Record<string, unknown>) => {
  if (pendingSweep === active) { shown.value = still(next); return; }
  const ghost = snapshot(el);
  shown.value = still(next);
  if (!ghost) return;
  pendingSweep = active;
  incoming?.cancel();
  const hold = chart.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 60_000, fill: 'forwards' });
  void active.started.then((t0) => {
    const delay = Math.max(0, t0 + sweepDelay(active, el.getBoundingClientRect()) - performance.now());
    hold.cancel();
    if (pendingSweep === active) pendingSweep = null;
    incoming = chart.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LOCALE_FADE_MS, delay, easing: EASE, fill: 'backwards' });
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LOCALE_FADE_MS, delay, easing: EASE, fill: 'both' })
      .finished.then(() => dropGhost(ghost), () => dropGhost(ghost));
  });
};

/** 此刻正挤着的那一段；`turn` 认得出是不是又换了一次。 */
let sliding: Squeeze | null = null;
let turn = 0;
const chartOf = () => { const el = canvasHost.value?.querySelector<HTMLElement>('[_echarts_instance_]'); return el ? getInstanceByDom(el) ?? null : null; };
const visible = (el: HTMLElement) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight; };
/** 同一条线挤过去。返回 false = 接不起来，走下面的溶解。 */
const slide = async (el: HTMLElement, layer: HTMLElement, next: Record<string, unknown>): Promise<boolean> => {
  const mine = ++turn, chart = chartOf(), scene = chart ? sceneOf(chart) : null;
  const before = sliding ? sliding.now() : scene ? restOf(scene) : null;
  if (!before) return false;
  sliding?.stop();
  sliding = null;
  for (const old of [...ghosts]) dropGhost(old);
  incoming?.cancel();
  const ghost = snapshot(el);
  shown.value = still(next);
  await nextTick();
  const after = chart && !chart.isDisposed() ? sceneOf(chart) : null;
  if (mine !== turn) return true;
  const run = ghost && after && squeeze(el, layer, ghost, before, after, SLIDE_MS, whenChartsReady(), () => { sliding = null; dropGhost(ghost); });
  if (run) { sliding = run; return true; }
  if (ghost) dissolve(layer, ghost, 1, 0);
  return true;
};
const dissolve = (chart: HTMLElement, ghost: HTMLCanvasElement | null, from: number, direction: number) => {
  const grow = 1 + direction * SQUASH, shrink = 1 - direction * SQUASH;
  ghost?.animate([{ opacity: from, transform: 'none' }, { opacity: 0, transform: `scaleX(${shrink})` }], { duration: FADE_MS, easing: EASE, fill: 'forwards' })
    .finished.then(() => dropGhost(ghost), () => dropGhost(ghost));
  incoming?.cancel();
  incoming = chart.animate([{ opacity: 0, transform: `scaleX(${grow})` }, { opacity: 1, transform: 'none' }], { duration: FADE_MS, easing: EASE });
};

watch(() => props.option, async (next) => {
  const el = host.value;
  const sweeping = currentSweep();
  if (sweeping && el && canvasHost.value && !reduced()) {
    localeCrossfade(sweeping, el, canvasHost.value, next);
    return;
  }
  const intent = chartSwapIntent();
  const chart = canvasHost.value;
  if (!el || !chart || !intent || reduced()) {
    shown.value = still(next);
    return;
  }
  if (!visible(el)) { shown.value = still(next); return; }
  if (await slide(el, chart, next)) return;
  // 上一段溶解还没放完：新图此刻是半透明的，拷贝要从同样的透明度开始淡。
  const from = Number.parseFloat(getComputedStyle(chart).opacity);
  const ghost = snapshot(el);
  shown.value = still(next);
  dissolve(chart, ghost, Number.isFinite(from) ? from : 1, intent.direction);
});

onBeforeUnmount(() => {
  turn += 1;
  sliding?.stop();
  incoming?.cancel();
  for (const ghost of [...ghosts]) dropGhost(ghost);
});
</script>

<template>
  <div ref="host" v-bind="$attrs" class="swap-chart">
    <div ref="canvasHost" class="swap-chart-layer">
      <VChart
        v-if="drawn"
        class="swap-chart-canvas"
        :theme="CHART_THEME"
        :option="shown"
        :update-options="SMOOTH_CHART_UPDATE"
        autoresize
        role="img"
        :aria-label="ariaLabel"
        :focus-bands="focusBands"
        :marks="marks"
        @click="onClick"
        @pick="onPick"
        @update-axis-pointer="onAxisPointer"
      />
    </div>
  </div>
</template>

<style scoped>
.swap-chart { position: relative; }
/* 缩放以右边（最近一天）为原点：三档范围都以今天结尾，线的右端在远近变化里不动。 */
.swap-chart-layer { width: 100%; height: 100%; transform-origin: right center; }
.swap-chart-canvas { width: 100%; height: 100%; }
.swap-chart :deep(:is(.swap-chart-ghost, .swap-chart-squeeze)) {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  pointer-events: none;
  transform-origin: right center;
}
</style>
