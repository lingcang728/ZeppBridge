/**
 * 弹窗里换面板、面板自己变高：玻璃从旧的样子平滑走到新的样子。
 *
 * 换面板只有一段动作：旧内容拍一份照留在原处，底下先把新面板挂好、排稳（画面上还是旧面板，看不出在等），
 * 然后玻璃直接走到新框，旧照同时淡掉、新内容淡进来。中间没有空玻璃，也没有「先收一下再展开」。
 * 新内容从头到尾按最终位置排好、不缩放，长出旧框的部分跟着玻璃的边一起露出来（裁切框和玻璃同一段）。
 * 中途反悔（Esc / 又点了别处）：此刻的画面就是下一段的旧照，从此刻的框接着走。
 *
 * 面板里点出一块、列表多一行：内容一帧里变高，玻璃从旧框走过去，内容从旧位置平移过来。
 * 自己带高度动画的小块（FoldTransition）每帧都在变，玻璃直接跟着走，不再叠一层动画。
 */
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { exemptFromSettle } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { OPEN_EASE, paced } from '../../lib/motion/timing';
import { copyLive } from '../../lib/motion/replica';

const MOVE_MS = paced(380);
/** 旧照淡掉、新内容淡进来：都落在玻璃刚开始走的那一段，前后挨着，不长时间叠影。 */
const OUT_MS = paced(110);
const IN_MS = paced(200);
const IN_DELAY = paced(50);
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
  let reveal: Animation | null = null;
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
  /** 旧面板此刻的样子：盖在新面板上面，等新面板排稳了再淡掉。`box` 是它在屏幕上的位置。 */
  let ghost: { el: HTMLElement; box: Box } | null = null;
  const dropGhost = () => { ghost?.el.remove(); ghost = null; };
  /** 旧照钉在屏幕上原来的地方：面板换了大小、挪了位置，它不跟着走。 */
  const pinGhost = () => {
    const host = panel();
    if (!host || !ghost) return;
    const now = boxOf(host);
    ghost.el.style.left = `${ghost.box.left - now.left - host.clientLeft}px`;
    ghost.el.style.top = `${ghost.box.top - now.top - host.clientTop}px`;
  };
  const photograph = (host: HTMLElement, el: HTMLElement, box: Box) => {
    const layer = document.createElement('div');
    layer.className = 'window-replica';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { position: 'absolute', zIndex: '4', width: `${box.width}px`, height: `${box.height}px`, overflow: 'clip', borderRadius: 'inherit', pointerEvents: 'none' });
    const place = (node: HTMLElement, at: Box, opacity: number) => {
      Object.assign(node.style, { position: 'absolute', margin: '0', left: `${at.left - box.left}px`, top: `${at.top - box.top}px`, width: `${at.width}px`, height: `${at.height}px`, opacity: String(opacity) });
      layer.append(node);
    };
    // 上一张还没淡完就又换：它此刻的样子也留在这一张里。
    const before = ghost;
    if (before) {
      const at = boxOf(before.el), opacity = Number(getComputedStyle(before.el).opacity);
      for (const animation of before.el.getAnimations()) animation.cancel();
      place(before.el, at, opacity);
    }
    const copy = el.cloneNode(true) as HTMLElement;
    copyLive(el, copy);
    place(copy, boxOf(el), Number(getComputedStyle(el).opacity));
    ghost = { el: layer, box };
    host.append(layer);
    pinGhost();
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

  /** 裁切框和玻璃同一段：新内容只从玻璃里露出来。 */
  const revealWithin = (from: Box) => {
    const scroller = stage.value?.closest<HTMLElement>('.dialog-scroll');
    if (!scroller) return;
    reveal?.cancel();
    const box = boxOf(scroller);
    const start = `inset(${[from.top - box.top, box.left + box.width - from.left - from.width, box.top + box.height - from.top - from.height, from.left - box.left]
      .map((side) => `${Math.max(0, side).toFixed(1)}px`).join(' ')} round 26px)`;
    reveal = exemptFromSettle(scroller.animate(
      [{ clipPath: start }, { clipPath: 'inset(0px 0px 0px 0px round 26px)' }],
      { duration: MOVE_MS, easing: OPEN_EASE },
    ));
  };

  /** 换面板。`change` 真正换掉内容；返回这一次有没有走完（中途被下一次顶掉就是 false）。 */
  const swap = async (change: () => unknown): Promise<boolean> => {
    const mine = ++run;
    pinned = null;
    const host = panel();
    const el = stage.value;
    if (lessMotion() || !glass() || !host || !el) { await change(); await nextTick(); return true; }
    moving.value = true;
    const from = boxOf(glass()!);
    photograph(host, el, from);
    contentMove?.cancel();
    el.style.opacity = '0';
    await change();
    await nextTick();
    if (mine !== run) return false;
    pinned = from;
    moveGlass(from, true);
    pinGhost();
    const scroller = el.closest<HTMLElement>('.dialog-scroll');
    if (scroller) scroller.scrollTop = 0;
    await settled(mine);
    if (mine !== run) return false;
    pinned = null;
    pinGhost();
    const glide = moveGlass(from);
    revealWithin(from);
    const leaving = ghost;
    if (leaving) {
      void exemptFromSettle(leaving.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' }))
        .finished.then(() => { if (ghost === leaving) dropGhost(); }, () => undefined);
    }
    el.style.opacity = '';
    contentMove = exemptFromSettle(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN_MS, delay: IN_DELAY, easing: 'ease-out', fill: 'backwards' }));
    await Promise.all([glide?.finished, contentMove.finished].map((done) => done?.catch(() => undefined)));
    if (mine !== run) return false;
    moving.value = false;
    resting = boxOf(host);
    return true;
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
    if (pinned) { moveGlass(pinned, true); pinGhost(); return; }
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

  return { moving, swap };
};
