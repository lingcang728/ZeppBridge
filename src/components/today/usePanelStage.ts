/**
 * 弹窗里换面板、面板自己变高：玻璃从旧的样子平滑走到新的样子。
 *
 * 换面板分三段，先后交替不叠影：旧内容淡掉 → 布局一次换到新面板，玻璃从旧框走到新框 → 新内容淡进来。
 * 内容从头到尾按最终位置排好、不缩放；动的只有垫底那层空玻璃（绝对定位、里面没有东西，改它的框不会让别处重排）。
 * 中途反悔（Esc / 又点了别处）从此刻的画面接着走：旧内容还没淡完就原样淡回来，已经换过去了就从此刻的框走回去。
 *
 * 面板里点出一块、列表多一行：内容一帧里变高，玻璃从旧框走过去，内容从旧位置平移过来。
 * 自己带高度动画的小块（FoldTransition）每帧都在变，玻璃直接跟着走，不再叠一层动画。
 */
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { exemptFromSettle } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { OPEN_EASE, paced } from '../../lib/motion/timing';

const OUT_MS = paced(110);
const MOVE_MS = paced(340);
const IN_MS = paced(200);
/** 两次变高隔得比这还近：是一段正在放的高度动画，跟着走就行。 */
const CONTINUOUS_MS = 60;
/** 新面板的数据没到齐时最多等这么久再动，免得走到一半又变高。 */
const SETTLE_MS = 180;

interface Box { left: number; top: number; width: number; height: number }
const boxOf = (el: Element): Box => { const { left, top, width, height } = el.getBoundingClientRect(); return { left, top, width, height }; };
const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });

export const usePanelStage = (stage: Ref<HTMLElement | null>) => {
  /** 正在换面板。 */
  const moving = ref(false);
  let run = 0;
  let glassMove: Animation | null = null;
  let contentMove: Animation | null = null;
  let resting: Box | null = null;
  /** 玻璃正按在这个框上，等新面板排稳。 */
  let pinned: Box | null = null;
  let lastResize = 0;
  let observer: ResizeObserver | null = null;

  const panel = () => stage.value?.closest<HTMLElement>('.dialog-panel') ?? null;
  const glass = () => panel()?.querySelector<HTMLElement>(':scope > .dialog-glass') ?? null;
  const flying = () => panel()?.classList.contains('is-flying') ?? false;

  /** 玻璃从 `from` 走到面板此刻的框。 */
  const moveGlass = (from: Box, hold = false) => {
    const host = panel();
    const el = glass();
    if (!host || !el) return null;
    const to = boxOf(host);
    glassMove?.cancel();
    const start = {
      left: `${from.left - to.left}px`, top: `${from.top - to.top}px`, right: 'auto', bottom: 'auto', width: `${from.width}px`, height: `${from.height}px`,
    };
    const animation = exemptFromSettle(el.animate(
      hold ? [start, start] : [start, { left: '0px', top: '0px', right: 'auto', bottom: 'auto', width: `${to.width}px`, height: `${to.height}px` }],
      { duration: hold ? 10_000 : MOVE_MS, easing: OPEN_EASE },
    ));
    glassMove = animation;
    void animation.finished.then(() => { if (glassMove === animation) glassMove = null; }, () => undefined);
    return animation;
  };
  const fade = (to: 0 | 1, duration: number, delay = 0) => {
    const el = stage.value;
    if (!el) return Promise.resolve();
    const from = Number(getComputedStyle(el).opacity);
    contentMove?.cancel();
    el.style.opacity = String(to);
    if (Math.abs(from - to) < 0.02) return Promise.resolve();
    contentMove = exemptFromSettle(el.animate([{ opacity: from }, { opacity: to }], { duration, delay, easing: 'ease', fill: 'backwards' }));
    return contentMove.finished.then(() => undefined, () => undefined);
  };
  /** 新面板的高度连着两帧不变（数据都到了）才动。 */
  const settled = async (mine: number) => {
    const until = performance.now() + SETTLE_MS;
    let last = -1;
    let same = 0;
    while (mine === run && performance.now() < until && same < 2) {
      await frame();
      const height = stage.value?.offsetHeight ?? 0;
      same = height === last ? same + 1 : 0;
      last = height;
    }
  };

  /** 换面板。`change` 真正换掉内容；返回这一次有没有走完（中途被下一次顶掉就是 false）。 */
  const swap = async (change: () => unknown): Promise<boolean> => {
    const mine = ++run;
    pinned = null;
    if (lessMotion() || !glass()) { await change(); await nextTick(); return true; }
    moving.value = true;
    await fade(0, OUT_MS);
    if (mine !== run) return false;
    const from = boxOf(glass()!);
    glassMove?.cancel();
    await change();
    await nextTick();
    if (mine !== run) return false;
    pinned = from;
    moveGlass(from, true);
    const scroller = stage.value?.closest<HTMLElement>('.dialog-scroll');
    if (scroller) scroller.scrollTop = 0;
    await settled(mine);
    if (mine !== run) return false;
    pinned = null;
    moveGlass(from);
    await fade(1, IN_MS, MOVE_MS * 0.42);
    if (mine !== run) return false;
    moving.value = false;
    const host = panel();
    resting = host ? boxOf(host) : null;
    return true;
  };
  /** 旧内容还没淡完就反悔：原样淡回来。 */
  const stay = async () => {
    const mine = ++run;
    await fade(1, OUT_MS);
    if (mine === run) moving.value = false;
  };

  const onResize = () => {
    const host = panel();
    if (!host) return;
    const now = boxOf(host);
    const before = resting;
    const at = performance.now();
    const continuous = at - lastResize < CONTINUOUS_MS;
    lastResize = at;
    resting = now;
    if (!before || flying() || lessMotion()) return;
    // 新面板的数据陆续到：玻璃仍按在旧框上，不跟着面板挪。
    if (pinned) { moveGlass(pinned, true); return; }
    if (continuous && !moving.value) { glassMove?.cancel(); glassMove = null; return; }
    if (Math.abs(before.height - now.height) < 2) return;
    // 窗口大小变了，不是内容变了。
    if (before.width !== now.width) return;
    // 玻璃还在路上：它的框是相对面板的，面板刚挪了位置，先换算回它原来在屏幕上的地方。
    const shift = before.top - now.top;
    const here = glassMove ? boxOf(glass()!) : null;
    moveGlass(here ? { ...here, top: here.top + shift, left: here.left + before.left - now.left } : before);
    if (Math.abs(shift) > 1) stage.value?.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], { duration: MOVE_MS, easing: OPEN_EASE });
  };
  watch(stage, (el) => {
    observer?.disconnect();
    if (!el) return;
    observer = new ResizeObserver(onResize);
    observer.observe(el);
  }, { flush: 'post', immediate: true });
  onBeforeUnmount(() => { run += 1; observer?.disconnect(); });

  return { moving, swap, stay };
};
