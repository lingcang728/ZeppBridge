import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue';
import { lessMotion } from '../lib/motion/lessMotion';

/**
 * 图表换数据时排队：一帧只让一张图 setOption。
 *
 * 切 7 天 / 1 个月 / 6 个月时，身体状态页十来张趋势图的 option 同时变，vue-echarts
 * 在同一个任务里挨个 setOption——在高分屏的 WebView 里这一下能卡 100–200ms，范围胶囊的
 * 滑块也跟着停住，看起来就是「切一下顿一下」。排队以后每帧只处理一张：主线程每帧都有
 * 空隙画滑块。
 *
 * 屏幕里看得见的先换，都换好了再一起动（`whenChartsReady`，lib/motion/rangeSqueeze.ts 停在头一帧等它）：以前换好一张就动一张，
 * 后面几张建图（一张 10–30 ms）正好打断前面几张的动画。看不见的等动完再换。
 *
 * 第一次挂载不排队（直接用当前 option），只有之后的变化才排。
 */
interface Job { work: () => void; onScreen: () => boolean }
const jobs = new Map<object, Job>();
let frame = 0;
let timer = 0;
let waiting: (() => void)[] = [];
/** 排得再长也不让已经换好的几张干等。 */
const WAIT_MAX_MS = 400;

const release = () => { const ready = waiting; waiting = []; for (const go of ready) go(); };
const nextVisible = () => [...jobs].find(([, job]) => job.onScreen());
const run = () => {
  frame = 0;
  const seen = nextVisible();
  if (!seen) {
    // 看得见的都换好了，而且各自的头一帧已经摆好（换图在上一帧）：一起放。
    const moving = waiting.length > 0 || document.documentElement.hasAttribute('data-gliding');
    release();
    if (!jobs.size) return;
    if (moving) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (!frame && jobs.size) frame = requestAnimationFrame(run); }, 120);
      return;
    }
  }
  const [owner, job] = seen ?? [...jobs][0]!;
  jobs.delete(owner);
  job.work();
  if (jobs.size || seen) frame = requestAnimationFrame(run);
};

const enqueue = (owner: object, work: () => void, onScreen: () => boolean) => {
  // 同一张图又变了：换成最新的那份，位置不变（Map 保留首次插入的顺序）。
  jobs.set(owner, { work, onScreen });
  if (!frame) frame = requestAnimationFrame(run);
};

/** 屏幕里排着队的图都换好了；没有在排的，当场就好。 */
export const whenChartsReady = (): Promise<void> => new Promise((resolve) => {
  if (!frame) { resolve(); return; }
  waiting.push(resolve);
  window.setTimeout(resolve, WAIT_MAX_MS);
});

/** `host`：这张图在哪（用来认它此刻在不在屏幕里）；不给就当看得见。 */
export const useQueuedOption = <T>(source: Ref<T>, host?: Ref<HTMLElement | null>): Ref<T> => {
  const owner = {};
  const shown = shallowRef(source.value) as Ref<T>;
  const reduced = () => lessMotion();
  const onScreen = () => {
    const box = host?.value?.getBoundingClientRect();
    return !box || (box.bottom > 0 && box.top < window.innerHeight);
  };
  watch(source, (value) => {
    // 从「没图」变成「有图」（或反过来）是换组件，不是换数据：直接给，别让卡片空着等。
    if (value === null || shown.value === null || reduced()) {
      jobs.delete(owner);
      shown.value = value;
      return;
    }
    enqueue(owner, () => { shown.value = value; }, onScreen);
  });
  onBeforeUnmount(() => { jobs.delete(owner); });
  return shown;
};
