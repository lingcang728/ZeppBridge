import { ref } from 'vue';
import { onMotionSkip } from '../lib/motion/interrupt';
import { lessMotion } from '../lib/motion/lessMotion';
import { whenFramesSteady } from '../lib/motion/steady';
import { quietGlass } from '../lib/motion/quietGlass';
import { fadeLayers, TAB_FADE, type FadeRect } from '../lib/motion/tabFade';

/**
 * 换入口淡入淡出的 Vue 过渡钩子（取层在 lib/motion/tabFade.ts，那里写了涟漪为什么推倒）。
 * AppShell 的切页 <Transition> 在换入口（概览 / 交给 AI / 设置，或从二级页直接点顶栏）时挂上它。
 *
 * 一次切页：点下去旧页当场开始淡出（arm，导航刚开始、新页还没挂），淡完、新页也画好了，新页淡入。页面一概不位移、不缩放。
 * 旧页不等新页：新页挂载要占住主线程几百毫秒，等它好了再一起放，点下去就是大半秒没反应。淡出是合成器上的
 * opacity 动画，主线程忙着也照样走。
 *
 * 仍然保留的两处（涟漪那版修过的「卡一下」）：
 * - 离场页什么时候撤，等它自己的动画真放完再交给 Vue（done），不用 Vue 的墙钟；
 * - 滚下去以后切页，滚动区一归零顶栏下沿的模糊就要退，而旧页还垫在原来的滚动位置上：等旧页淡完再按新页的位置退。
 *
 * 动画都是 fill: both，放完一律 cancel：概览这些页在 KeepAlive 里缓存着，留下的「透明」下次回来还压着整页
 * （涟漪那版回到概览整屏空就是它）。
 */
interface Side {
  el: HTMLElement; enter: boolean; animations: Animation[]; layers: Set<Element>; clock: Animation;
  /** Vue 接手以后才有：交了它，离场页才从文档里撤走。 */
  done?: () => void;
  observer?: MutationObserver; over?: boolean;
}

/** 新页画好最多等这么久：第一次上屏要整屏光栅化，帧没稳就淡入会被吞掉前半截。 */
const READY_MS = 140;

/** 每一页身上还挂着的切页动画：同一页刚进场、半路又离场时，先从它此刻的样子接着淡，再撤掉旧的。 */
const onPage = new WeakMap<Element, Side>();

export function useTabFade(o: { viewport: () => HTMLElement | null }) {
  /** 顶栏下沿的模糊先别动（AppShell 的滚动监听看它）。 */
  const holdEdge = ref(false);
  /** 正在淡出的旧页；新页等它淡完。 */
  let leaving: Side | null = null;
  let frame = 0;

  const viewRect = (): FadeRect => {
    const box = o.viewport()?.getBoundingClientRect();
    return box ? { left: box.left, top: box.top, width: box.width, height: box.height } : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  };

  /** 一层的淡入 / 淡出。都跟着这一侧的时钟走（晚挂上来的层也对得上同一时刻）。 */
  const fadeLayer = (side: Side, layer: HTMLElement, from?: number) => {
    side.layers.add(layer);
    const opacity = Number(getComputedStyle(layer).opacity);
    const animation = side.enter
      ? layer.animate([{ opacity: 0 }, { opacity }], { duration: TAB_FADE.in, easing: 'ease-out', fill: 'both' })
      : layer.animate([{ opacity: from ?? opacity }, { opacity: 0 }], { duration: TAB_FADE.out, easing: 'ease-in', fill: 'both' });
    if (side.clock.playState !== 'running') animation.pause();
    animation.currentTime = side.clock.currentTime;
    side.animations.push(animation);
  };

  /** 这一页的几层挂上动画：离场当场就放，进场先停在第一帧。 */
  const begin = (el: HTMLElement, enter: boolean): Side => {
    const view = viewRect();
    // 同一页刚进场、半路又被换走：从它此刻的透明度接着淡出，再撤掉进场那一份。
    const before = onPage.get(el);
    const now = before ? new Map(fadeLayers(el, view).map((layer) => [layer, Number(getComputedStyle(layer).opacity)])) : null;
    if (before) drop(before);
    // 计时用的空动画：空关键帧不碰样式（页面根上哪怕是 1→1 的透明度动画也会让页里的毛玻璃失去取样）。
    quietGlass(enter ? TAB_FADE.in : TAB_FADE.out);
    const side: Side = { el, enter, animations: [], layers: new Set(), clock: el.animate([], { duration: enter ? TAB_FADE.in : TAB_FADE.out }) };
    if (enter) side.clock.pause();
    onPage.set(el, side);
    for (const layer of fadeLayers(el, view)) fadeLayer(side, layer, now?.get(layer));
    return side;
  };

  /* 新页第一次进来时，有的层是数据到了才挂上去的——比开跑那一帧晚。晚到的直属层照样按同一个时钟淡入，
     不会一下子整块冒出来。 */
  const watchLate = (side: Side) => {
    const view = viewRect();
    side.observer = new MutationObserver(() => {
      if (side.over) return;
      for (const layer of fadeLayers(side.el, view)) if (!side.layers.has(layer)) fadeLayer(side, layer);
    });
    side.observer.observe(side.el, { childList: true });
  };

  /** 撤掉这一侧的动画，页面回到本来的样子。 */
  const drop = (side: Side) => {
    side.over = true;
    side.observer?.disconnect();
    if (onPage.get(side.el) === side) onPage.delete(side.el);
    if (leaving === side) leaving = null;
    for (const animation of side.animations) animation.cancel();
    side.clock.cancel();
  };
  const finish = (side: Side) => {
    // 离场页淡完了 Vue 还没接手（新页还在挂）：透明着等 onLeave 来。
    if (side.over || !side.done) return;
    // 先交给 Vue（离场页这一步就从文档里撤走 / 收进 KeepAlive），再撤动画：撤掉以后页面回到本来的样子，
    // 进场页本来就是淡完的样子，离场页已经不在屏上，都不会闪。
    side.done();
    drop(side);
  };
  const settled = async (side: Side) => {
    for (let seen = -1; seen !== side.animations.length;) {
      seen = side.animations.length;
      await Promise.all([side.clock, ...side.animations].map((animation) => animation.finished.catch(() => undefined)));
    }
  };

  /** 导航开始时（router.beforeEach）：旧页当场开始淡出，顶栏的模糊先按住。 */
  const arm = () => {
    if (lessMotion()) { holdEdge.value = false; return; }
    holdEdge.value = true;
    const page = o.viewport()?.querySelector<HTMLElement>('.page-host > :not([class*="-leave"])');
    if (page && leaving?.el !== page) leaving = begin(page, false);
  };
  /** 这次导航没去成（被拦下、出错）：旧页留着，淡掉的那点亮回来。 */
  const disarm = () => {
    if (!leaving || leaving.done) return;
    drop(leaving);
    holdEdge.value = false;
  };

  const onLeave = (el: Element, done: () => void) => {
    if (!(el instanceof HTMLElement) || lessMotion()) { done(); return; }
    const side = leaving?.el === el ? leaving : begin(el, false);
    leaving = side;
    side.done = done;
    void settled(side).then(() => finish(side));
  };

  const onEnter = (el: Element, done: () => void) => {
    if (!(el instanceof HTMLElement) || lessMotion()) { holdEdge.value = false; done(); return; }
    // 取层要等下一帧（滚动区那一帧才归零）：这一帧先整页藏住，不让新页原样闪一下。整页透明时什么都看不见，
    // 毛玻璃取不取样无所谓；下一帧换成逐层淡入就撤掉。
    el.style.opacity = '0';
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const side = begin(el, true);
      side.done = done;
      el.style.opacity = '';
      if (!el.isConnected) { finish(side); return; }
      watchLate(side);
      let skip: () => void = () => {};
      const skipped = new Promise<void>((resolve) => { skip = resolve; });
      const forget = onMotionSkip(() => skip());
      const old = leaving;
      void Promise.race([Promise.all([whenFramesSteady(READY_MS), old ? settled(old) : undefined]), skipped]).then(() => {
        forget();
        holdEdge.value = false;
        if (side.over) return;
        for (const animation of [side.clock, ...side.animations]) if (animation.playState === 'paused') animation.play();
        void settled(side).then(() => finish(side));
      });
    });
  };

  const dispose = () => cancelAnimationFrame(frame);

  return { holdEdge, arm, disarm, onEnter, onLeave, dispose };
}
