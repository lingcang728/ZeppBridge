/**
 * 概览两栏对齐高低：刚进页面、数据陆续到的时候量一次左栏自然高度，左栏比右栏矮就把差额摊给左边几张卡，
 * 右栏再撑到和左栏一样高。左边实在太少、垫满还差一大截时，两栏改成上下，右边三张横着排（`.slim`）。
 * 用户开始操作左栏以后就不再跟——展开、收起一张卡时右边的卡不该跟着变形。
 */
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, type Ref } from 'vue';

/** 左边一张卡最多替它垫多高。 */
const MAX_LIFT = 72;
/** 垫满以后还差这么多就改成上下排。 */
const MAX_GAP = 90;

export const useBoardBalance = (left: Ref<HTMLElement | null>, right: Ref<HTMLElement | null>) => {
  let live = true;
  let width = 0;
  let observer: ResizeObserver | null = null;

  const measure = () => {
    const a = left.value;
    const b = right.value;
    const board = a?.parentElement;
    if (!a || !b || !board || !a.offsetWidth) return;
    board.classList.remove('slim');
    a.style.setProperty('--lift', '0px');
    b.style.minHeight = '0px';
    const gap = Math.max(0, b.offsetHeight - a.offsetHeight);
    const elastic = a.querySelectorAll('.today-journal, .ask').length;
    if (!elastic || gap - elastic * MAX_LIFT > MAX_GAP) {
      if (gap > MAX_GAP) board.classList.add('slim');
    } else {
      a.style.setProperty('--lift', `${Math.round(Math.min(MAX_LIFT, gap / elastic))}px`);
    }
    b.style.minHeight = board.classList.contains('slim') ? '' : `${a.offsetHeight}px`;
  };
  const onResize = () => {
    const next = left.value?.parentElement?.offsetWidth ?? 0;
    if (!live && next === width) return;
    width = next;
    measure();
  };
  const settle = () => { live = false; };
  const start = () => { live = true; measure(); };

  onMounted(() => {
    observer = new ResizeObserver(onResize);
    if (left.value) observer.observe(left.value);
    if (left.value?.parentElement) observer.observe(left.value.parentElement);
    for (const type of ['pointerdown', 'keydown', 'click'] as const) left.value?.addEventListener(type, settle, true);
    start();
  });
  onActivated(start);
  onDeactivated(settle);
  onBeforeUnmount(() => observer?.disconnect());
};
