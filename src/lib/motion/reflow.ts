/**
 * 布局只变一次，动画只走合成层（growInPlace）。
 *
 * 以前卡片长高 / 变矮是逐帧过渡 height 或 grid-template-rows：每一帧下面整页都要重新排版，
 * 概览这种长页面上就是「点一下卡一下」。现在：
 *   1. 先记下这张卡、以及排在它后面（同一页里）的各块此刻在哪；
 *   2. 执行 change()，等 Vue 把 DOM 换好，布局一次到位；
 *   3. 后面的块从旧位置平移回来（只动 translate），卡自己用固定圆角的 clip-path 从旧高度展开到新高度。
 * 变矮时卡已经是新样子，只让后面的块从原处滑上来。
 *
 * 位移走不回弹的弹簧（settle）：这是「让位」，不是「出现」。减少动效时 change() 照做、不放动画。
 */
import { nextTick } from 'vue';
import { quietGlass } from './quietGlass';
import { reducedMotion, SPRINGS, springCurve } from './cards/spring';

export interface GrowResult {
  /** 卡的高度变化（新 - 旧）。 */
  delta: number;
  /** 放出去的全部动画（卡的裁切 + 后面各块的位移）。 */
  animations: Animation[];
  /** 全部放完。 */
  finished: Promise<void>;
}

/** 卡后面、同一页里的各块：从卡往上一层层找后面的兄弟，直到滚动区。只要视口里看得见（或刚好在下沿下面一点）的。 */
export const followersOf = (card: HTMLElement, stopAt: Element | null = document.getElementById('main-content')): HTMLElement[] => {
  const out: HTMLElement[] = [];
  let node: HTMLElement | null = card;
  while (node && node !== stopAt && node.parentElement && node.parentElement !== stopAt) {
    let next = node.nextElementSibling;
    while (next) {
      if (next instanceof HTMLElement) out.push(next);
      next = next.nextElementSibling;
    }
    node = node.parentElement;
  }
  return out;
};

const FAR = 160;

export interface GrowOptions {
  /** 用哪一块做裁切（默认就是变高的那块）：卡里的一小块变高时，裁的是整张卡的外框。 */
  clip?: HTMLElement | null;
  /** 布局换好、动画还没起之前调一次：要量「最终位置」的在这里量（之后量到的会带着平移动画的偏移）。 */
  afterLayout?: () => void;
}

export const growInPlace = async (card: HTMLElement | null, change: () => unknown, options: GrowOptions = {}): Promise<GrowResult> => {
  if (!card || !card.isConnected || reducedMotion()) {
    await change();
    await nextTick();
    options.afterLayout?.();
    return { delta: 0, animations: [], finished: Promise.resolve() };
  }
  const viewBottom = window.innerHeight + FAR;
  const before = card.getBoundingClientRect();
  const followers = followersOf(card)
    .map((el) => ({ el, top: el.getBoundingClientRect().top }))
    .filter((item) => item.top < viewBottom);
  await change();
  await nextTick();
  options.afterLayout?.();
  const animations: Animation[] = [];
  const done = (): GrowResult => ({ delta, animations, finished: Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(() => undefined) });
  let delta = 0;
  if (!card.isConnected) {
    // 卡整个拿掉了：只让后面的块滑上来。
    delta = -before.height;
  } else {
    const after = card.getBoundingClientRect();
    delta = after.height - before.height;
  }
  const { easing, duration } = springCurve(SPRINGS.settle);
  if (Math.abs(delta) >= 1) quietGlass(duration);
  for (const item of followers) {
    if (!item.el.isConnected) continue;
    const shift = item.top - item.el.getBoundingClientRect().top;
    if (Math.abs(shift) < 1) continue;
    animations.push(item.el.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], { duration, easing }));
  }
  const clip = options.clip ?? card;
  if (clip.isConnected && card.isConnected && delta > 1) {
    const radius = getComputedStyle(clip).borderRadius || '0px';
    animations.push(clip.animate(
      [{ clipPath: `inset(0 0 ${delta}px 0 round ${radius})` }, { clipPath: `inset(0 0 0 0 round ${radius})` }],
      { duration, easing },
    ));
  }
  return done();
};
