import { nextTick, ref, type Ref } from 'vue';
import { lessMotion } from '../lib/motion/lessMotion';
import { TAB_FADE } from '../lib/motion/tabFade';

/** 换一晚时跟着变的几块；卡片外壳和标题留着不动。 */
const LAYERS = '.page-heading p, .hero-row, .stage-actions, .stage-card > :not(.stage-head)';

interface NightSwap {
  page: Ref<HTMLElement | null>;
  current: () => string;
  /** 读好那一晚要用的全部数据，返回「换上去」的动作。 */
  load: (id: string) => Promise<() => Promise<unknown>>;
}

/**
 * 睡眠详情里从「近 7 天」点另一晚：选中的底色先滑过去，旧内容淡完、新内容再淡入，点的那一行留在指针下面
 * （上面几块高矮变了就补滚动）。放到一半又点别的，从此刻的透明度接着走。
 */
export function useNightSwap({ page, current, load }: NightSwap) {
  /** 点了还没换上去的那一晚：列表先按它标选中。 */
  const picked = ref<string | null>(null);
  const running = new WeakMap<Element, Animation>();
  let seq = 0;

  const fade = (el: Element, to: 0 | 1, from = Number(getComputedStyle(el).opacity)) => {
    const { duration, easing } = to ? { duration: TAB_FADE.in, easing: 'ease-out' } : { duration: TAB_FADE.out, easing: 'ease-in' };
    const next = el.animate([{ opacity: from }, { opacity: to }], { duration, easing, fill: to ? 'none' : 'forwards' });
    running.get(el)?.cancel();
    running.set(el, next);
    return next.finished.catch(() => undefined);
  };
  const layers = () => [...(page.value?.querySelectorAll(LAYERS) ?? [])];
  const rowTop = () => page.value?.querySelector('.nights')?.getBoundingClientRect().top ?? null;

  const swapTo = async (id: string) => {
    if (id === (picked.value ?? current())) return;
    const mine = ++seq;
    picked.value = id;
    const apply = await load(id);
    if (mine !== seq || !page.value) return;
    const quiet = lessMotion();
    if (!quiet) await Promise.all(layers().map((el) => fade(el, 0)));
    if (mine !== seq || !page.value) return;
    const scroller = document.getElementById('main-content');
    const before = rowTop();
    if (id !== current()) await apply();
    await nextTick();
    if (mine !== seq) return;
    picked.value = null;
    const after = rowTop();
    if (scroller && before !== null && after !== null && Math.abs(after - before) >= 1) scroller.scrollTop += after - before;
    if (!quiet) layers().forEach((el) => void fade(el, 1, running.has(el) ? undefined : 0));
  };
  return { picked, swapTo };
}
