/** 小格子里的名字：有一个词比格子还宽时，字号一点点收到放得下，不在词中间断开；收到底还放不下才断。
 *  用法：`v-fit-words`，元素自己要有确定的最大宽度。 */
import type { Directive } from 'vue';

const SMALLEST = 10.5;
const watching = new WeakMap<HTMLElement, ResizeObserver>();

const fit = (el: HTMLElement) => {
  Object.assign(el.style, { fontSize: '', overflowWrap: 'normal', hyphens: 'manual' });
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (el.scrollWidth > el.clientWidth && size > SMALLEST) {
    size = Math.max(SMALLEST, size - 0.5);
    el.style.fontSize = `${size}px`;
  }
  if (el.scrollWidth > el.clientWidth) Object.assign(el.style, { overflowWrap: 'anywhere', hyphens: 'auto' });
};

export const vFitWords: Directive<HTMLElement> = {
  mounted: (el) => {
    let width = 0;
    const observer = new ResizeObserver(([entry]) => {
      const now = Math.round(entry!.contentRect.width);
      if (now !== width) { width = now; fit(el); }
    });
    observer.observe(el.parentElement!);
    watching.set(el, observer);
  },
  beforeUpdate: (el) => { el.dataset.words = el.textContent ?? ''; },
  updated: (el) => { if (el.dataset.words !== el.textContent) fit(el); },
  unmounted: (el) => watching.get(el)?.disconnect(),
};
