import { holdMotion, stageMotion, whenSlotsDrained } from '../../lib/motion/budget';
import { findFocusTarget, focusScrollDelta, revealFocusLater } from '../../lib/motion/focusTarget';
import { hurryAnimation, onMotionEscape } from '../../lib/motion/interrupt';
import {
  backdropFor, contentIn, fillOut, fly, hide, PAGE_WINDOW_EASE, PAGE_WINDOW_MS, pageVeil, plateIn, replicaOut, settleTransitions, tonedFillOut, tonedReplicaOut, veilIn, windowBack,
} from '../../lib/motion/pageFlight';
import { whenFramesSteady } from '../../lib/motion/steady';
import { bleedRect, ownTone } from '../../lib/motion/window';
import { bigEnough, main, noop, rectOf, type Origin, type Rect } from './links';
import type { MorphCtx } from './context';
import type { Live } from './types';

/** 形变途中有人想滚：剩下的部分在这么长里放完，落地后再把攒下的滚动补上（lib/motion/scrollGuard.ts）。 */
export const HURRY_MS = 180;
/** 图表按帧依次挂上的最长等待窗口：期间推迟数据重读（stageMotion），挂完重新锁住后半程重活。
    挂完就走，只有图多的页才等得久。260 毫秒时心率页五张图只挂得上四张，最后一张落地以后才跳出来。 */
const CHARTS_DRAIN_MS = 300;
/** 图表挂完以后再等帧节奏恢复：至少看这么久（没有图表的页也要等到 GPU 开始画），最多等这么久。 */
const PAINT_MIN_MS = 80;
const PAINT_WAIT_MS = 200;
/** 半途折返时的最短时长，避免刚收拢一两帧立刻重开变成硬跳。 */
const MIN_REVERSE_MS = 180;

/** 新页从卡里长出来：页面自己从卡的矩形裁到整个可视区；来处页同时慢慢蒙上模糊。窗口长满那一刻来处页离场，
    形变的痕迹全部撤掉——页面此刻就是它的静止样子。 */
export const startExpand = (ctx: MorphCtx, el: HTMLElement, done: () => void, origin: Origin, viewport: Rect, host: HTMLElement, focus: string | null) => {
  const leaving = ctx.state.expandLeaving;
  ctx.state.expandLeaving = null;
  // 卡片入场动画不放：页面的出现就是这段形变（内容在后半程淡入）。
  el.classList.add('page-revisit');
  // 收到一半又点开同一页：从停住的那个框接着长，不从卡上重来。
  const previous = ctx.ledger.adopt([el, leaving?.el ?? null]);
  const reversing = previous && previous.kind === 'collapse' && previous.path === ctx.state.expandPath ? previous : null;
  // 被丢下的旧详情页（同一页的另一个实例）：新页接着它停住的样子长，它这一帧就收场。
  if (reversing && reversing.page !== el && !reversing.claimed.has(reversing.page)) {
    reversing.claimed.add(reversing.page);
    ctx.ledger.disposePage(reversing);
    reversing.pageDone();
  }
  // 要定位到某张卡（置顶指标 → 训练负荷那张趋势卡）：先把页面滚到它（来处页挪回同样的距离，原地不动），
  // 窗口里从一开始就是滚到那里的那一屏。
  const scroller = main();
  const target = focus ? findFocusTarget(el, focus) : null;
  const aim = (to: HTMLElement | null): number => {
    if (!to || !scroller) return 0;
    const before = scroller.scrollTop;
    scroller.scrollTop = before + focusScrollDelta(to, scroller, el);
    const moved = scroller.scrollTop - before;
    if (leaving && moved) leaving.el.style.top = `${(Number.parseFloat(leaving.el.style.top) || 0) + moved}px`;
    return moved;
  };
  aim(target);
  const box = rectOf(el);
  const focusPart = target ? [...el.children].find((child) => child.contains(target)) : undefined;
  const start = reversing?.snap.window ?? origin.rect;
  const duration = reversing ? Math.max(MIN_REVERSE_MS, reversing.elapsed) : PAGE_WINDOW_MS;
  const full = { rect: bleedRect(viewport, origin.radius), anchor: { x: box.left, y: box.top } };
  const tone = ownTone(origin.card);
  const flight = fly({
    page: el,
    backdrop: backdropFor(el, viewport, host, origin.radius),
    radius: origin.radius,
    from: { rect: start, anchor: { x: start.left, y: start.top } },
    to: full,
    full,
    duration,
    easing: PAGE_WINDOW_EASE,
    replica: origin.replica,
    scaleReplica: bigEnough(origin.card),
    tone,
    replicaFade: (tone ? tonedReplicaOut : replicaOut)(reversing ? reversing.snap.replica : 1),
    fillFade: (tone ? tonedFillOut : fillOut)(reversing ? reversing.snap.fill : 1),
    head: contentIn(reversing ? reversing.snap.content : 0),
    body: contentIn(reversing ? reversing.snap.content : 0),
    plate: plateIn(reversing ? reversing.snap.plate : 0),
    // 收到最后一段（窗口在淡掉）又点开：窗口从此刻的透明度亮回来。
    fade: reversing && reversing.snap.page < 1 ? windowBack(reversing.snap.page) : undefined,
    early: focusPart ? (part) => part === focusPart : undefined,
    // 从卡里长出来：内容各块依次浮上来（掉头接着长时不再浮一遍）。
    rise: !reversing,
    opening: true,
  });
  const veil = leaving ? pageVeil(leaving.el, viewport) : null;
  settleTransitions(el, leaving?.el);
  const veilFrom = veilIn(previous ? previous.veilNow : 0, duration);
  const veilAnim = veil ? veil.animate(veilFrom.frames, veilFrom.options) : null;
  // 页面外面的来源（底栏里的就绪度胶囊）浮在形变上面，窗口从它底下长出来：它不用藏，藏了只会空一下（10-07 录屏）。
  const hidden = origin.card.isConnected && main()?.contains(origin.card) ? hide(origin.card) : null;
  let release: () => void = noop;
  const job: Live = {
    kind: 'expand', page: el, path: ctx.state.expandPath, under: leaving?.el ?? null, flight, veil, veilAnim, hidden,
    release: () => release(), pageDone: done, underDone: leaving?.done ?? noop, stop: noop, hurry: noop,
    landed: false, pageGone: false, underGone: false,
  };
  ctx.state.live = job;
  ctx.ledger.dropIfDone();
  const all = () => [...flight.anims, ...(veilAnim ? [veilAnim] : [])];
  // 窗口先停在卡上（画面上就是那张卡，背后的暗层照常变暗），短暂放开 motionBusy 让首屏图表一帧一张挂上，
  // 整页也在卡拷贝后面先画好（flight.hold）；挂完、帧节奏恢复了再起飞。stageMotion 拦住后台数据重读。
  // 点下去就飞时，每次启动后第一次打开某页，GPU 还在编译绘制管线、光栅化新页，窗口已经按时间走掉一大截：
  // 心率、身体页一帧跳过近四成。
  const staged = stageMotion();
  ctx.ledger.takeHold()();
  let drained = false;
  const lockAfterDrain = () => {
    if (drained) return;
    drained = true;
    if (ctx.state.live === job && !job.landed) {
      release = holdMotion();
    }
    staged();
  };
  const drain = whenSlotsDrained(CHARTS_DRAIN_MS).then(lockAfterDrain);
  // 掉头接着长（reversing）不等：窗口本来就在半路上，停一下反而是顿。
  if (!reversing) {
    const takeOff = flight.hold();
    // 打断时账本会先调一次 go 再掉头或停住（ledger.ts 的 freeze），所以这里不看 live。
    job.go = () => {
      job.go = undefined;
      // 图表挂完、数据回来以后页面才有它真正的高度：起飞前再对准一次。以前这一下留到落地以后才滚，
      // 看着是「先展开、再往下跳一下」。
      if (focus) {
        const moved = aim(findFocusTarget(el, focus));
        if (moved) flight.scrolled(moved);
      }
      takeOff();
    };
    void drain.then(() => whenFramesSteady(PAINT_WAIT_MS, 2, PAINT_MIN_MS)).then(() => { if (ctx.state.live === job) job.go?.(); });
  }
  job.hurry = () => {
    if (ctx.state.live !== job || job.landed) return;
    lockAfterDrain();
    job.go?.();
    for (const animation of all()) hurryAnimation(animation, HURRY_MS);
  };
  // 放到一半按 Esc：不进去了——路由退回来处，收回从此刻的样子接着缩（decide 把这一段停住交给收回）。
  const forgetEscape = onMotionEscape(() => {
    if (ctx.state.live !== job || job.landed) return false;
    ctx.back();
    return true;
  });
  job.stop = forgetEscape;
  const finish = () => {
    if (ctx.state.live !== job || job.landed) return;
    job.landed = true;
    ctx.state.live = null;
    forgetEscape();
    // 窗口长满：来处页先离场（KeepAlive 收进缓存），再撤掉形变——这一帧页面就是它的静止样子。
    ctx.ledger.disposeUnder(job);
    job.underDone();
    job.pageDone();
    ctx.ledger.disposePage(job);
    release();
    ctx.ledger.sweepSoon();
    ctx.ledger.unlockScroll(true);
    // 定位的那张卡：等页面排版落定再平滑滚过去，再圈一下（形变开始前那次滚动常常滚不够）。
    if (focus) revealFocusLater(el, focus);
  };
  flight.main.finished.then(finish, noop);
};
