import { nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, type Ref } from 'vue';
import { stretchAtEdge, wheelFactor, zoomIndex, zoomStep, ZOOMS_OF, type AlbumKind, type AlbumZoom } from '../lib/album/album';
import { flySwap } from '../lib/album/albumFly';
import { headLine, scroller, zoomSwap } from '../lib/album/albumMotion';
import { isMac } from '../lib/platformKeys';
import { holdZoomGesture, zoomGestureHeld } from '../lib/album/recordZoom';

/** 换档以后要停在哪儿。 */
export interface AlbumAnchor { id?: string; day?: string; month?: string }

/**
 * 列表缩放（运动四档、睡眠三档）。入口走同一个 `go()`：
 *
 * - **Ctrl + 滚轮 / 触控板捏合**（Chromium 里捏合就是带 ctrlKey 的 wheel）：页面本身一律不缩放（passive: false + preventDefault）；
 *   跟手把列表放大缩小一点，累计够一档就换（lib/album/albumMotion.ts 的 zoomSwap），手停下来还没够一档就弹回原样。
 *   放大 = 往细（年 → 月 → 日），缩小 = 往粗。
 * - **档位按钮**：运动在标题右边（components/workout/WorkoutListBar.vue）；睡眠是左下托盘（components/album/AlbumTray.vue），把手上下拖吸附到某一档，面板里点某一档。
 * - **一次手势只走一档**：换过一档以后，要等手停一下（滚轮 / 捏合停 180ms）才接着认，不会一下子从日冲到年。
 * - **不朝指针漂**：缩放的原点和钉住的那一条都取视口正中，不取指针（指针在边上时整块往那边飘，用户看着像在滑走）。
 */
export function useAlbumNav(options: {
  kind: AlbumKind;
  stage: Ref<HTMLElement | null>;
  zoom: Ref<AlbumZoom>;
  /** 此刻能不能换档（选择中、看已隐藏时不能）。 */
  zoomable: () => boolean;
  /** 换到 `next` 之前要读好的东西（按月汇总、热图要的更多记录）。 */
  prepare: (next: AlbumZoom) => Promise<void>;
  /** 日列表里把这一天所在的月读进来并画出来（分页列表要先往下读到那个月）。 */
  ensureDay?: (day: string) => Promise<void>;
  /** 档位刚换、还没画：长列表只先挂一屏，要停下来的那一条得在里面。 */
  cover?: (anchor: AlbumAnchor) => void;
}) {
  const { stage, zoom, kind } = options;
  const zooms = ZOOMS_OF[kind];
  const last = zooms.length - 1;
  const body = () => stage.value?.querySelector<HTMLElement>(':scope > [data-album-body]') ?? null;
  const main = () => scroller();

  /* ---------- 锚点：换档前后钉在同一高度的那一条 ---------- */

  let anchorKey: AlbumAnchor = {};
  /** 视口正中（顶栏以下那一块的中线）。 */
  const viewCenter = () => {
    const box = main()?.getBoundingClientRect();
    const top = headLine();
    const bottom = box ? box.bottom : window.innerHeight;
    return { x: box ? box.left + box.width / 2 : window.innerWidth / 2, y: (top + bottom) / 2 };
  };
  const pick = (x: number, y: number): HTMLElement | null => {
    // 取离 (x, y) 最近的那一条（竖直方向为主）；没有条目（运动的年档是整页履历）就取最近的月份标记。
    let best: HTMLElement | null = null;
    let distance = Infinity;
    const head = headLine();
    // 不在屏幕上的月份本来不排版，量里面的格子会逼着它们一个个排出来：先看月份在不在。
    const blocks = new Map<Element, boolean>();
    const blockOn = (block: Element) => {
      let on = blocks.get(block);
      if (on === undefined) { const box = block.getBoundingClientRect(); on = box.bottom >= head && box.top <= window.innerHeight; blocks.set(block, on); }
      return on;
    };
    const scan = (selector: string) => stage.value?.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const block = el.closest('.tile-month, .heat-year');
      if (block && block !== el && !blockOn(block)) return;
      const box = el.getBoundingClientRect();
      if (box.bottom < head || box.top > window.innerHeight) return;
      const d = Math.abs(box.top + box.height / 2 - y) + Math.abs(box.left + box.width / 2 - x) * 0.2;
      if (d < distance) { distance = d; best = el; }
    });
    scan('[data-album-item]');
    if (!best) scan('[data-timeline]');
    return best;
  };
  const keyOf = (el: HTMLElement | null) => ({
    id: el?.dataset.albumId,
    day: el?.dataset.albumDay,
    month: el?.dataset.albumMonth ?? el?.dataset.albumDay?.slice(0, 7) ?? el?.closest<HTMLElement>('[data-timeline]')?.dataset.timeline ?? el?.dataset.timeline,
  });
  const find = (): HTMLElement | null => {
    const root = stage.value;
    if (!root) return null;
    const q = (selector: string) => root.querySelector<HTMLElement>(selector);
    return (anchorKey.id && q(`[data-album-id="${CSS.escape(anchorKey.id)}"]`))
      || (anchorKey.day && (q(`[data-album-item][data-album-day="${anchorKey.day}"]`) || q(`[data-album-day="${anchorKey.day}"]`)))
      || (anchorKey.month && (q(`[data-album-month="${anchorKey.month}"]`) || q(`[data-timeline="${anchorKey.month}"]`) || q(`[data-timeline^="${anchorKey.month.slice(0, 4)}"]`)))
      || null;
  };

  /* ---------- 换档 ---------- */

  let busy = false;
  /** 日 ↔ 月换完以后，那个月顶上离顶栏下沿留多少。 */
  const PIN_GAP = 16;
  /**
   * 换到 `next`。`day`：落到日档的这一天（年档热图 / 履历日历上点了某天）——锚点就是那一天，换完滚到它。
   * `pick`：点了周 / 月里的某一次运动，换完停在它那一行。
   * 返回是否真的换了。
   */
  const go = async (next: AlbumZoom, target?: { day?: string; anchor?: HTMLElement | null; pick?: string }): Promise<boolean> => {
    if (busy || next === zoom.value || !options.zoomable()) return false;
    const el = body();
    busy = true;
    try {
      await options.prepare(next);
      if (target?.day && next === 'day') await options.ensureDay?.(target.day);
      // 运动的日 ↔ 周 ↔ 月：小图从旧位置飞到新位置（albumFly.ts），起飞就放手，半路可以再换。
      if (kind === 'workouts' && el && !target?.day && next !== 'year' && zoom.value !== 'year') {
        await flySwap({ body: el, swap: async (pin) => { zoom.value = next; options.cover?.({ id: pin }); await nextTick(); }, next: body, pick: target?.pick });
        return true;
      }
      let anchor = target?.anchor ?? null;
      if (!anchor) { const center = viewCenter(); anchor = pick(center.x, center.y); }
      anchorKey = target?.day ? { day: target.day, month: target.day.slice(0, 7) } : keyOf(anchor);
      // 日 ↔ 月：落点固定——视口正中那个月的第一条（最新的一条）落到顶栏下面，月档连同这个月的组头一起露出来。
      // 以前钉的是正中那一条的高度，那一条在新排版里离月头多远就差多远，每次换完停的地方都不一样，常常要往上翻一大段。
      const between = !target?.day && (next === 'day' || zoom.value === 'day') && next !== 'year' && zoom.value !== 'year';
      // 从热图上点某一天：起飞前就把那一天放到落点，不等动画放完再滚过去。
      let pinTop: ((landed: HTMLElement) => number) | undefined = target?.day && next === 'day'
        ? () => headLine() + Math.max(24, (main()?.clientHeight ?? 0) / 4)
        : undefined;
      const month = anchorKey.month;
      if (between && month) {
        const items = [...(stage.value?.querySelectorAll<HTMLElement>(`[data-album-item][data-album-day^="${month}"]`) ?? [])];
        // 翻到月中间再换到日：落在屏幕上看得见的第一晚，分期环和脸才有得接。
        const first = (next === 'day' ? items.find((item) => item.getBoundingClientRect().top >= headLine()) : undefined) ?? items[0] ?? null;
        if (first?.dataset.albumId) { anchor = first; anchorKey = { id: first.dataset.albumId, day: first.dataset.albumDay, month }; }
        pinTop = (landed) => {
          // 最新的那个月：整页回到顶上（页头、睡前因素都在），不为了贴顶把它们滚走。
          if (stage.value?.querySelector('[data-album-item]') === landed) return landed.getBoundingClientRect().top + (main()?.scrollTop ?? 0);
          const head = landed.closest<HTMLElement>('.tile-month');
          // 月档：组头（月度分析）露在顶栏下面；日档：这一行上面留一点空。
          return headLine() + (head ? PIN_GAP + landed.getBoundingClientRect().top - head.getBoundingClientRect().top : PIN_GAP);
        };
      }
      const dir = zoomIndex(kind, next) > zoomIndex(kind, zoom.value) ? 1 : -1;
      const swap = async () => { zoom.value = next; options.cover?.(anchorKey); await nextTick(); };
      if (el) await zoomSwap(el, anchor, swap, find, body, { dir, pinTop });
      else await swap();
      if (target?.day) {
        const landed = find();
        const box = main();
        if (landed && box) box.scrollTop += landed.getBoundingClientRect().top - (headLine() + Math.max(24, box.clientHeight / 4));
      }
      return true;
    } finally {
      busy = false;
      scale = 1;
      holdUntilIdle();
    }
  };

  /* ---------- 捏合 ---------- */

  let scale = 1;
  /** 换过一档以后锁住，等手停下来才放开（一次手势只走一档）。
      手停没停看滚轮事件自己的时间：换档那一下界面忙，用定时器会先到点放开，后面排着的滚轮又把它推一档。 */
  let locked = false;
  let lastWheel = -Infinity;
  let swappedAt = -Infinity;
  const holdUntilIdle = () => { locked = true; swappedAt = performance.now(); };
  let gesture = false;
  let idle = 0;

  const live = (value: number) => {
    const el = body();
    if (el) el.style.transform = value === 1 ? '' : `scale(${value.toFixed(4)})`;
  };
  const settle = () => {
    idle = 0;
    gesture = false;
    const el = body();
    const from = stretchAtEdge(scale, zoomIndex(kind, zoom.value), last);
    scale = 1;
    if (!el || from === 1) { live(1); return; }
    el.style.transform = '';
    el.animate([{ transform: `scale(${from})` }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.32,.72,.24,1)' })
      .finished.then(() => el.style.removeProperty('transform-origin'), () => undefined);
  };
  const onWheel = (event: WheelEvent) => {
    // Mac 上托盘提示写的是 ⌘ + 滚轮（触控板捏合仍是带 ctrlKey 的 wheel）。
    if (!event.ctrlKey && !(event.metaKey && isMac())) return;
    // 页面本身不缩放：列表页上 Ctrl + 滚轮 / 捏合只给列表用。
    event.preventDefault();
    // 详情页刚往外退回来（第四档 → 日档）：这串手势剩下的事件不再往外缩。
    if (zoomGestureHeld(event.timeStamp)) { holdZoomGesture(event.timeStamp); return; }
    const paused = event.timeStamp - lastWheel > 180;
    lastWheel = event.timeStamp;
    // 运动的换档起飞就放手（不等动画放完），所以再等它走完大半。
    if (locked && !(paused && performance.now() - swappedAt > 450)) return;
    locked = false;
    if (busy || !options.zoomable() || !stage.value) return;
    const el = body();
    if (!el) return;
    const index = zoomIndex(kind, zoom.value);
    if (!gesture) {
      gesture = true;
      const center = viewCenter();
      const box = el.getBoundingClientRect();
      el.style.transformOrigin = `${box.width / 2}px ${center.y - box.top}px`;
    }
    scale *= wheelFactor(event.deltaY, event.deltaMode);
    window.clearTimeout(idle);
    const step = zoomStep(scale, index, last);
    if (step) {
      idle = 0;
      gesture = false;
      void go(zooms[index + step]!);
      return;
    }
    // 到头了（最细还在放大 / 最粗还在缩小）只给一点橡皮筋，累计也别越攒越多。
    if (index === 0 && scale > 1.6) scale = 1.6;
    if (index === last && scale < 0.6) scale = 0.6;
    live(stretchAtEdge(scale, index, last));
    idle = window.setTimeout(settle, 160);
  };

  let bound = false;
  const bind = () => { if (!bound) { window.addEventListener('wheel', onWheel, { passive: false }); bound = true; } };
  const unbind = () => { if (bound) { window.removeEventListener('wheel', onWheel); bound = false; } window.clearTimeout(idle); locked = false; gesture = false; };
  onMounted(bind);
  onActivated(bind);
  onDeactivated(unbind);
  onBeforeUnmount(unbind);

  return { go, busy: () => busy };
}
