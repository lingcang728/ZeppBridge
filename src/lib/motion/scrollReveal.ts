/**
 * 滚动冒出（`v-reveal`）：页面在顶部时，首屏以下的块先藏着；滚到它，它才带着渐隐、Q 弹地从下方冒出来。
 *
 * - 挂载那一刻已经在视口里的块不管——它们照旧走卡片入场（material.css 的 card-enter）。
 * - 视口外的块挂上 `.reveal-pending`（透明、下沉，关掉自己的 card-enter），交给一个共用的 IntersectionObserver；
 *   进视口时按排冒出：同一排从左到右错开，排与排再错开一点。
 * - 每块只放一次，放完就不再观察。缓存页（KeepAlive）回到场上不会重新挂载，所以来回切页、来回滑都不重放。
 * - 卡 ↔ 页形变里的卡拷贝不挂；减少动效时不藏、不放，块原样就在。
 *
 * 只动 opacity / translate / scale（rise.ts），不碰布局，滚动时主线程只多一次相交计算。
 */
import type { Directive } from 'vue';
import { lessMotion } from './lessMotion';
import { riseIn, rowsOf } from './rise';
import { SPRINGS } from './cards/spring';

const PENDING = 'reveal-pending';
/** 同一排里相邻两块错开多少毫秒；下一排再晚多少。 */
const COLUMN_STAGGER = 55;
const ROW_STAGGER = 70;

let observer: IntersectionObserver | null = null;
let observedRoot: Element | null = null;
const queued = new Set<HTMLElement>();
let flushing = false;

const scroller = (): HTMLElement | null => document.getElementById('main-content');

const reveal = (els: HTMLElement[]) => {
  const rows = rowsOf(els);
  rows.forEach((row, r) => {
    row.forEach((el) => el.classList.remove(PENDING));
    riseIn(row, { spring: SPRINGS.bouncy, distance: '28px', scale: 0.98, stagger: COLUMN_STAGGER, delay: r * ROW_STAGGER, fade: 420 });
  });
};

const ensureObserver = (root: HTMLElement): IntersectionObserver => {
  if (observer && observedRoot === root) return observer;
  observer?.disconnect();
  observedRoot = root;
  observer = new IntersectionObserver((entries) => {
    const hits: HTMLElement[] = [];
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target as HTMLElement;
      observer?.unobserve(el);
      if (el.classList.contains(PENDING)) hits.push(el);
    }
    if (hits.length) reveal(hits);
    // 视口底边往上收一点：块露出一小截才开始冒，不是贴着底边一闪。
  }, { root, rootMargin: '0px 0px -6% 0px', threshold: 0 });
  return observer;
};

/** 同一轮挂载的块攒到微任务里一起量、一起挂类：先读完全部位置再写，不来回逼出布局。都在首帧画出来之前完成。 */
const flush = () => {
  flushing = false;
  const root = scroller();
  const items = [...queued].filter((el) => el.isConnected);
  queued.clear();
  if (!root || !items.length) return;
  const fold = root.getBoundingClientRect().bottom;
  const below = items.filter((el) => {
    const rect = el.getBoundingClientRect();
    // 量不到（还没进文档流、被藏着）的不管。
    return rect.height > 0 && rect.top > fold - 4;
  });
  if (!below.length) return;
  const io = ensureObserver(root);
  for (const el of below) {
    el.classList.add(PENDING);
    io.observe(el);
  }
};

export const vReveal: Directive<HTMLElement> = {
  mounted(el) {
    if (lessMotion() || el.closest('.window-replica')) return;
    queued.add(el);
    if (!flushing) {
      flushing = true;
      queueMicrotask(flush);
    }
  },
  beforeUnmount(el) {
    queued.delete(el);
    observer?.unobserve(el);
    el.classList.remove(PENDING);
  },
};
