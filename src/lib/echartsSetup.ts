/**
 * ECharts 的唯一入口。
 *
 * 以前注册写在 `main.ts` 里，于是 ECharts 落进了首屏 bundle——包括浏览器里
 * 只会看到落地页的访客，他们下载了 560 kB 一次也用不上的图表引擎。
 *
 * 现在只有真正画图的组件 import 这个模块，`use()` 与 `registerTheme()` 作为
 * 模块副作用在第一次 import 时执行。图表引擎因此只跟着图表页的 chunk 走。
 *
 * 画图的组件请一律从这里拿 `VChart`，不要直接 `import VChart from 'vue-echarts'`：
 * 那样会绕开注册，拿到一个没有 series 类型也没有主题的空图。
 */
import { registerTheme, throttle, use, type EChartsType } from 'echarts/core';
// 加新图形时**必须**同时加进下面的 `use()`。漏了不会报错、不会警告，只会
// 得到一张空画布——膳食平衡那个环就是这么空了一版：百分比算对了、卡片和
// 说明都在，中间什么都没有。
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapPiecewiseComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import VChartBase from 'vue-echarts';
import { computed, defineComponent, h, onBeforeUnmount, ref, shallowRef, type Component, type VNode } from 'vue';
import { resolvedTheme } from '../composables/useTheme';
import { chartPalettes, zeppThemeDark, zeppThemeLight } from './echartsTheme';
import { ChartHover, withoutHover, type FocusBand, type HoverParam, type HoverPick } from './chartHover';
import { deferResize, motionBusy, nextSlot, whenMotionIdle } from './motion/budget';

use([
  LineChart,
  BarChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkLineComponent,
  MarkAreaComponent,
  MarkPointComponent,
  // 心率图按区间给折线分段着色（workoutCharts.withDetail）。
  VisualMapPiecewiseComponent,
  CanvasRenderer,
]);
registerTheme('zeppbridge-dark', zeppThemeDark);
registerTheme('zeppbridge-light', zeppThemeLight);

/* 卡 ↔ 页形变放着的时候不挂图表（lib/motion/budget.ts）：vue-echarts 挂载时同步建画布、算布局、画第一帧，
   十几张图压在形变的第一帧上，窗口就要等它们做完才动——录屏里「一下变黑」的那一截。形变期间先放一个同样
   类名（同样高度）的空壳，让路结束以后一帧挂一张（lib/motion/budget.ts 的 nextSlot）、轻轻淡入，主线程每帧都还有空。
   展开时这段「让路」只到新页上屏为止：图表在窗口起飞前就挂完了，淡入发生在卡拷贝后面，看不见。
   不在形变里挂载的图照旧直接画。 */

/* `autoresize` 由这里接管，不交给 vue-echarts（性能审计 03）。
   vue-echarts 的 autoresize 在图刚建好的下一拍还要读一次容器尺寸、再无条件 resize() 一次——resize 会把画布
   根节点 display:none 再改回来，布局又脏了。一页十几张图挨个这么做，每张都逼浏览器整页重排两三遍
   （身体页首次进入一百多次强制布局）。刚建好的图尺寸本来就对，那一下是白做的。
   这里做它原本的事：观察容器，尺寸真的变了才 resize()，同样 100 ms 节流；ResizeObserver 第一次回调
   也在首帧绘制之前，建图时尺寸还不是最终值的情况照样会被纠正。 */
const RESIZE_THROTTLE_MS = 100;
const NO_MARKS: string[] = [];
type ChartHandle = { chart?: EChartsType; root?: HTMLElement };

const followSize = (handle: () => ChartHandle | null): (() => void) => {
  const host = handle()?.root?.firstElementChild ?? handle()?.root;
  if (!host || typeof ResizeObserver === 'undefined') return () => undefined;
  /* 落地补做时按此刻的尺寸比（不用观察到的旧值）：飞行途中记下的那次可能早就不是最终尺寸。 */
  const apply = () => {
    const chart = handle()?.chart;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!chart || !width || !height || (width === chart.getWidth() && height === chart.getHeight())) return;
    chart.resize();
  };
  // 舞台窗口成批飞行时先不重画，落地后补一次（lib/motion/budget.ts 的 holdResizes）。
  const resize = throttle(() => {
    if (!deferResize(apply)) apply();
  }, RESIZE_THROTTLE_MS);
  const observer = new ResizeObserver(() => resize());
  observer.observe(host);
  return () => {
    observer.disconnect();
    resize.clear();
  };
};

const DeferredChart = defineComponent({
  name: 'DeferredChart',
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    const ready = ref(!motionBusy.value);
    const born = performance.now();
    let alive = true;
    let late = false;
    if (!ready.value) {
      void whenMotionIdle().then(() => nextSlot(() => {
        if (!alive) return;
        late = performance.now() - born > 160;
        ready.value = true;
      }));
    }
    const chart = shallowRef<ChartHandle | null>(null);
    let stopFollowing = () => {};

    /* 悬停层（lib/chartHover.ts）：指示线、点和读数框归它，ECharts 只画数据。
       对外还是原来的事件：`@update-axis-pointer`（移出时 axesInfo 是空的）和 `@click`。 */
    let hover: ChartHover | null = null;
    let hoverChart: EChartsType | null = null;
    let hoverOption: unknown = null;
    let hoverMarks: string[] = NO_MARKS;
    const option = () => attrs.option as Record<string, unknown>;
    const syncHover = () => {
      const instance = chart.value?.chart ?? null;
      const root = chart.value?.root;
      const fresh = instance !== hoverChart;
      if (fresh) {
        hover?.dispose();
        hover = null;
        hoverChart = instance;
        if (instance && root) {
          hover = new ChartHover(root, instance, option, () => ({
            axis: (value) => (attrs.onUpdateAxisPointer as ((event: unknown) => void) | undefined)?.({ axesInfo: value === null ? [] : [{ axisDim: 'x', value }] }),
            pick: (attrs.onPick as ((pick: HoverPick) => void) | undefined) ?? null,
            click: (attrs.onClick as ((param: HoverParam) => void) | undefined) ?? null,
          }), String(attrs['aria-label'] ?? attrs.ariaLabel ?? ''));
        }
      } else if (attrs.option !== hoverOption) hover?.refresh();
      hoverOption = attrs.option;
      hover?.join(String(attrs.group ?? ''));
      hover?.setFocus((attrs['focus-bands'] as FocusBand[] | undefined) ?? []);
      const marks = (attrs.marks as string[] | undefined) ?? NO_MARKS;
      if (marks !== hoverMarks || fresh) hover?.setMarks(marks);
      hoverMarks = marks;
    };
    const dropHover = () => {
      hover?.dispose();
      hover = null;
      hoverChart = null;
    };

    onBeforeUnmount(() => {
      alive = false;
      stopFollowing();
      dropHover();
    });
    const fadeIn = (vnode: VNode) => {
      const el = vnode.el as HTMLElement | null;
      el?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
    };
    const onMounted = (vnode: VNode) => {
      if (late) fadeIn(vnode);
      stopFollowing();
      if (autoresize()) stopFollowing = followSize(() => chart.value);
      syncHover();
    };
    const onUnmounted = () => {
      dropHover();
      stopFollowing();
      stopFollowing = () => {};
    };
    const autoresize = () => 'autoresize' in attrs && attrs.autoresize !== false;
    return () => {
      if (!ready.value) return h('div', { class: attrs.class, style: attrs.style, 'aria-hidden': 'true' });
      const { autoresize: _autoresize, group: _group, 'focus-bands': _focus, marks: _marks, onPick: _pick, onClick: _click, onUpdateAxisPointer: _axis, ...rest } = attrs;
      return h(
        VChartBase as Component,
        { ...rest, option: withoutHover(option()), ref: chart, onVnodeMounted: onMounted, onVnodeUpdated: syncHover, onVnodeUnmounted: onUnmounted },
        slots,
      );
    };
  },
});

/** 画图的组件一律用这个（类型和 vue-echarts 的一样）。 */
export const VChart = DeferredChart as unknown as typeof VChartBase;

/* 图表主题跟着界面主题走：`<VChart :theme="CHART_THEME" :key="CHART_THEME">`
   主题一变 key 也变，vue-echarts 整个重建，不会出现半新半旧的画布。
   option 里需要 chrome 色（轴文字、tooltip、网格线）时用 `chartPalette`，
   option 必须是 computed 才会在换主题时重算。 */
export const CHART_THEME = computed(() =>
  resolvedTheme.value === 'light' ? 'zeppbridge-light' : 'zeppbridge-dark');

export const chartPalette = computed(() => chartPalettes[resolvedTheme.value]);
