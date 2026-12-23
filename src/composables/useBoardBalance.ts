/**
 * 概览两列对齐高低：刚进页面、数据陆续到的时候量一次两列的自然高度，把差额摊给矮的那一列里几张有余地的卡
 * （标了 `data-elastic` 的，样式里用 `--grow` 垫高）。每张最多垫 MAX_GROW，再多就让它短着，不撑出空洞。
 * 用户开始操作以后就不再跟——展开、收起一张卡时另一列不该跟着变形。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, type Ref } from 'vue';

const MAX_GROW = 84;

export const useBoardBalance = (board: Ref<HTMLElement | null>, columns: readonly Ref<HTMLElement | null>[]) => {
  let live = true;
  let width = 0;
  let observer: ResizeObserver | null = null;

  const measure = () => {
    const both = columns.map((column) => column.value);
    if (both.some((el) => !el)) return;
    const grow = both.map(() => 0);
    for (const el of both) el!.style.setProperty('--grow', '0px');
    // 窄窗口只显示一列，没有谁和谁对齐。
    if (both.some((el) => !el!.offsetHeight)) return;
    // 有的卡本来就比自己的底线高，垫的头几像素不起作用，所以补两轮。
    for (let round = 0; round < 3; round += 1) {
      const heights = both.map((el) => el!.offsetHeight);
      const short = heights[0]! < heights[1]! ? 0 : 1;
      const gap = Math.abs(heights[0]! - heights[1]!);
      const elastic = both[short]!.querySelectorAll('[data-elastic]').length;
      if (gap < 3 || !elastic) return;
      grow[short] = Math.min(MAX_GROW, grow[short]! + gap / elastic);
      both[short]!.style.setProperty('--grow', `${Math.floor(grow[short]!)}px`);
    }
  };
  const onResize = () => {
    const next = board.value?.offsetWidth ?? 0;
    if (!live && next === width) return;
    width = next;
    measure();
  };
  const settle = () => { live = false; };
  const start = () => { live = true; measure(); };

  onMounted(() => {
    observer = new ResizeObserver(onResize);
    for (const column of columns) if (column.value) observer.observe(column.value);
    for (const type of ['pointerdown', 'keydown', 'click'] as const) board.value?.addEventListener(type, settle, true);
    start();
  });
  onActivated(start);
  onDeactivated(settle);
  onBeforeUnmount(() => observer?.disconnect());
};
