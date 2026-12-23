/**
 * 概览两列逐行对齐：两边标了同一个 `data-row` 的卡，下沿尽量落在同一条线上。
 *
 * 刚进页面、数据陆续到的时候量：从上往下一行行比，矮的那边把差额摊给这几行里还能长的卡（标了 `data-elastic`，
 * 样式里用 `--grow` 垫高）。每张最多垫 MAX_GROW，补不满就留到下一行，不撑出空洞。某一行只有一边有内容
 * （左边没有要回应的卡）就跳过它，接着比下一行。
 * 用户开始操作以后就不再跟——展开、收起一张卡时另一列不该跟着变形。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, type Ref } from 'vue';

const MAX_GROW = 104;

export const useBoardBalance = (board: Ref<HTMLElement | null>, columns: readonly Ref<HTMLElement | null>[]) => {
  let live = true;
  let width = 0;
  let observer: ResizeObserver | null = null;

  const measure = () => {
    const both = columns.map((column) => column.value);
    if (both.some((el) => !el)) return;
    const cards = both.map((el) => [...el!.querySelectorAll<HTMLElement>(':scope > [data-row]')].map((card) => ({ card, row: Number(card.dataset.row), grow: 0 })));
    for (const { card } of cards.flat()) card.style.removeProperty('--grow');
    // 窄窗口只显示一列，没有谁和谁对齐。
    if (both.some((el) => !el!.offsetHeight)) return;
    const last = Math.max(0, ...cards.flat().map(({ row }) => row));
    for (let row = 1, from = 1; row <= last; row += 1) {
      const here = cards.map((side) => side.filter((one) => one.row === row && one.card.offsetHeight));
      if (here.some((side) => !side.length)) continue;
      // 有的卡本来就比自己的底线高，垫的头几像素不起作用，所以补几轮。
      for (let round = 0; round < 3; round += 1) {
        const ends = here.map((side) => Math.max(...side.map(({ card }) => card.offsetTop + card.offsetHeight)));
        const gap = Math.abs(ends[0]! - ends[1]!);
        const room = cards[ends[0]! < ends[1]! ? 0 : 1]!.filter((one) => one.row >= from && one.row <= row && one.card.dataset.elastic !== undefined && one.grow < MAX_GROW);
        if (gap < 2 || !room.length) break;
        for (const one of room) {
          one.grow = Math.min(MAX_GROW, one.grow + gap / room.length);
          one.card.style.setProperty('--grow', `${one.grow.toFixed(1)}px`);
        }
      }
      from = row + 1;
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

  /** 换了次序：重新对一遍。 */
  return { rebalance: start };
};
