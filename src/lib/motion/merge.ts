/**
 * 「并进去」：把一张卡里的几样东西（心情脸、勾上的标签）拷成浮在最上层的替身，沿一道弧线飞进另一张卡的某个位置，
 * 边飞边缩小、到了淡掉——那张卡此刻已经换好了接住它们的样子。
 *
 * 替身连同父元素的类名、作用域属性一起拷（父元素只拷外壳），样式和原处一样；原处随后由调用方收起。
 * 只动 translate / scale / opacity。减少动效时不飞。
 */
import { reducedMotion } from './cards/spring';

export interface Ghost {
  el: HTMLElement;
  rect: DOMRect;
}

/** 在原处拷一份替身（固定定位、不接指针），先不动。量和拷在同一帧里做完。 */
export const liftGhosts = (sources: Array<Element | null | undefined>): Ghost[] => {
  if (reducedMotion()) return [];
  const live = sources.filter((el): el is HTMLElement => el instanceof HTMLElement && el.isConnected);
  const rects = live.map((el) => el.getBoundingClientRect());
  return live.map((el, i) => {
    const rect = rects[i]!;
    // 父元素的外壳：带着它的类名和作用域属性，`.parent .child` 这种样式照样命中。
    const holder = (el.parentElement?.cloneNode(false) as HTMLElement | undefined) ?? document.createElement('div');
    holder.removeAttribute('id');
    holder.setAttribute('aria-hidden', 'true');
    Object.assign(holder.style, {
      position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      margin: '0', padding: '0', display: 'grid', gridTemplateColumns: '1fr', gap: '0', zIndex: '60', pointerEvents: 'none',
      contain: 'layout paint', overflow: 'visible', background: 'transparent', boxShadow: 'none', border: '0',
    });
    const copy = el.cloneNode(true) as HTMLElement;
    copy.style.margin = '0';
    copy.style.animation = 'none';
    holder.appendChild(copy);
    document.body.appendChild(holder);
    return { el: holder, rect };
  });
};

/** 替身依次飞向 `target` 的中心（弧线往上拱一点），到了淡掉并撤走。 */
export const flyGhosts = (ghosts: Ghost[], target: DOMRect, options: { duration?: number; stagger?: number; arc?: number } = {}): Promise<void> => {
  if (!ghosts.length) return Promise.resolve();
  const duration = options.duration ?? 640;
  const stagger = options.stagger ?? 45;
  const arc = options.arc ?? 46;
  const tx = target.left + target.width / 2;
  const ty = target.top + target.height / 2;
  const flights = ghosts.map((ghost, i) => {
    const dx = tx - (ghost.rect.left + ghost.rect.width / 2);
    const dy = ty - (ghost.rect.top + ghost.rect.height / 2);
    const animation = ghost.el.animate([
      { translate: '0 0', scale: '1', opacity: 1 },
      { translate: `${(dx * 0.45).toFixed(1)}px ${(dy * 0.45 - arc).toFixed(1)}px`, scale: '0.82', opacity: 1, offset: 0.45 },
      { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, scale: '0.3', opacity: 0 },
    ], { duration, delay: i * stagger, easing: 'cubic-bezier(.35, .1, .25, 1)', fill: 'both' });
    return animation.finished.catch(() => undefined).then(() => ghost.el.remove());
  });
  return Promise.all(flights).then(() => undefined);
};

/** 不飞了（被打断 / 失败）：替身全撤掉。 */
export const dropGhosts = (ghosts: Ghost[]): void => {
  for (const ghost of ghosts) ghost.el.remove();
};
