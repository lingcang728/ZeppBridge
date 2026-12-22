/**
 * 一张卡长开 / 收矮 / 拿掉 / 放回：版面只换一次，看得见的移动全在合成层。
 *
 * 版面始终停在「大」的那一头（长开着、卡还在）；画面由进度 p 决定：1 = 大，0 = 小。
 *   - 后面的各块平移 -(1 - p) × 它在两种版面里的位置差；
 *   - 卡自己（`clip`）从下沿裁掉 (1 - p) × 高度差。
 * 收到 0 以后由调用方真正换成小的版面，同一帧里 `cancel()`，画面不动。
 * 放到一半再调 `to` 就从此刻的画面掉头，不会先跳到头。
 */
import { main as mainScroller } from '../../composables/pageMorph/links';
import { followersOf } from './reflow';

export interface Fold {
  /** 从此刻的画面走到 p。放完返回 true，中途被接管或撤掉返回 false。 */
  to: (p: 0 | 1, timing: { duration: number; easing: string }) => Promise<boolean>;
  /** 撤掉全部动画（版面已经和画面一致时调）。 */
  cancel: () => void;
}

export interface FoldOptions {
  /** 起点：1 = 此刻看着是大的，0 = 此刻看着是小的。 */
  from: 0 | 1;
  /** 卡自己要不要从下沿裁（整张飞走的不用裁）。 */
  clip?: boolean;
  /** 收矮时页面会不会比滚动位置还短：默认跟着平滑滚回去。 */
  scroll?: boolean;
}

/** 页面平滑滚动 `delta`，和形变同一时长一起走完。 */
export const glideScroll = (delta: number, duration: number) => {
  const box = mainScroller();
  if (!box || Math.abs(delta) < 1) return;
  const start = box.scrollTop;
  const t0 = performance.now();
  const step = (now: number) => {
    const x = Math.min(1, Math.max(0, (now - t0) / duration));
    box.scrollTop = start + delta * (1 - (1 - x) ** 3);
    if (x < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};

/** `shrink` 把版面临时换成小的那一头，返回怎么换回来；只在量位置的那一下用，不会画出来。 */
export const createFold = (card: HTMLElement, shrink: () => () => void, options: FoldOptions): Fold => {
  let animations: Animation[] = [];
  let start = options.from as number;
  let goal = options.from as number;
  let run = 0;

  const now = () => {
    const progress = animations[0]?.effect?.getComputedTiming().progress;
    return typeof progress === 'number' ? start + (goal - start) * progress : goal;
  };
  const drop = () => { for (const animation of animations) animation.cancel(); animations = []; };

  const measure = () => {
    const box = mainScroller();
    const scroll = box?.scrollTop ?? 0;
    const height = card.offsetHeight;
    const items = followersOf(card).map((el) => ({ el, big: el.getBoundingClientRect().top, small: 0 }));
    const restore = shrink();
    const smallHeight = card.offsetHeight;
    // 版面变短时浏览器会把滚动位置夹回来：量到的位置先加回去。
    const pulled = scroll - (box?.scrollTop ?? 0);
    for (const item of items) item.small = item.el.getBoundingClientRect().top - pulled;
    restore();
    if (box && pulled) box.scrollTop = scroll;
    return {
      delta: height - smallHeight,
      pulled,
      moving: items.map(({ el, big, small }) => ({ el, big, small, shift: big - small }))
        .filter((item) => Math.abs(item.shift) >= 1 && Math.min(item.big, item.small) < window.innerHeight + 160),
    };
  };

  return {
    to: async (p, { duration, easing }) => {
      const mine = ++run;
      const at = now();
      drop();
      const { delta, moving, pulled } = measure();
      start = at;
      goal = p;
      const timing: KeyframeAnimationOptions = { duration, easing, fill: 'both' };
      if (options.clip !== false && delta > 0) {
        const radius = getComputedStyle(card).borderRadius || '0px';
        const cut = (q: number) => ({ clipPath: `inset(0 0 ${((1 - q) * delta).toFixed(2)}px 0 round ${radius})` });
        animations.push(card.animate([cut(at), cut(p)], timing));
      }
      for (const { el, shift } of moving) {
        const move = (q: number) => ({ translate: `0 ${(-(1 - q) * shift).toFixed(2)}px` });
        animations.push(el.animate([move(at), move(p)], timing));
      }
      if (p === 0 && pulled > 0 && options.scroll !== false) glideScroll(-pulled, duration);
      await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
      return mine === run;
    },
    cancel: () => { run += 1; drop(); },
  };
};
