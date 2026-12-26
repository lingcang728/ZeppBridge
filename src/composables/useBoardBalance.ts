/**
 * 概览两列逐行对齐：两边标了同一个 `data-row` 的卡，下沿尽量落在同一条线上。
 *
 * 刚进页面、数据陆续到的时候量：从上往下一行行比，矮的那边把差额摊给这几行里还能长的卡（标了 `data-elastic`，
 * 样式里用 `--grow` 垫高）。每张最多垫 MAX_GROW，补不满就留到下一行，不撑出空洞。某一行只有一边有内容
 * 就跳过它，接着比下一行。
 * 用户开始操作以后就不再跟——展开、收起一张卡时另一列不该跟着变形。从别的页回来也不重新量：卡的高矮和离开时一样，
 * 只有窗口宽度或界面语言在外面换过才重来（不然一回来，几张卡就在眼前一下变高、一下变矮）。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue';

const MAX_GROW = 240;
/** 数据到齐、卡的高矮这么久没再变，就算排好了；最多等 LONGEST_MS，读得再慢也先给看。 */
const QUIET_MS = 120;
const LONGEST_MS = 1200;
/** 卡的下沿。一叠卡只算到卡身，底下那根滑条不算：和它对齐的那张卡看到的是卡身的边。 */
const endOf = (card: HTMLElement) => {
  const foot = card.querySelector<HTMLElement>(':scope > .stack-rail');
  if (!foot) return card.offsetTop + card.offsetHeight;
  const { marginTop, marginBottom } = getComputedStyle(foot);
  return card.offsetTop + card.offsetHeight - foot.offsetHeight - Number.parseFloat(marginTop) - Number.parseFloat(marginBottom);
};

export const useBoardBalance = (board: Ref<HTMLElement | null>, columns: readonly Ref<HTMLElement | null>[], ready: Ref<boolean>) => {
  /** 第一次排好了没有：没排好之前先不亮出来，不让人看着几张卡挤来挤去。 */
  const settled = ref(false);
  let quiet = 0;
  const reveal = () => { window.clearTimeout(quiet); settled.value = true; };
  const waitQuiet = () => { if (settled.value) return; window.clearTimeout(quiet); if (ready.value) quiet = window.setTimeout(reveal, QUIET_MS); };
  watch(ready, waitQuiet, { flush: 'post' });
  let longest = 0;
  let live = true;
  let width = 0;
  let words = '';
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
        const ends = here.map((side) => Math.max(...side.map(({ card }) => endOf(card))));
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
    // 切到别的页时首页被摘下来，宽度读到 0：那不是窗口变了，记下来的话一回来就会把每张卡重新量、重新垫一遍。
    if (!next) return;
    if (!live && next === width) return;
    width = next;
    measure();
    waitQuiet();
  };
  const settle = () => { live = false; };
  const start = () => { live = true; words = document.documentElement.lang; measure(); };
  const back = () => { if (words !== document.documentElement.lang || (board.value?.offsetWidth ?? 0) !== width) start(); };

  onMounted(() => {
    observer = new ResizeObserver(onResize);
    for (const column of columns) if (column.value) observer.observe(column.value);
    for (const type of ['pointerdown', 'keydown', 'click'] as const) board.value?.addEventListener(type, settle, true);
    start();
    longest = window.setTimeout(reveal, LONGEST_MS);
    waitQuiet();
  });
  onActivated(back);
  onDeactivated(settle);
  onBeforeUnmount(() => { observer?.disconnect(); window.clearTimeout(longest); window.clearTimeout(quiet); });

  /** 换了次序：重新对一遍。 */
  return { rebalance: start, settled };
};
