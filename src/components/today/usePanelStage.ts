/**
 * 弹窗里换面板、面板自己变高：玻璃从旧的样子平滑走到新的样子。
 *
 * 从首页点一张卡进去：先把新面板挂好、排稳（画面上还是首页，看不出在等），然后那张卡自己长成整块面板；
 * 返回时面板缩回那张卡。动的只有窗口和它的实底：字从不跟着跑，旧的先在原地淡掉，新的紧接着
 * 在自己的位置上淡进来：前后只差一点点，窗口走到一半时里面就有东西，不会露出一整块空板。玻璃同时走到新框。
 * 中途反悔（Esc / 点了返回）：从此刻的窗口、此刻的浓淡原路折回去。
 * 找不到来处那张卡（从别的入口直接换面板）：旧照淡掉、新内容淡进来。
 *
 * 面板里点出一块、列表多一行：内容一帧里变高，玻璃从旧框走过去，内容从旧位置平移过来。
 * 自己带高度动画的小块（FoldTransition）每帧都在变，玻璃直接跟着走，不再叠一层动画。
 */
import { nextTick, onBeforeUnmount, ref, watch, type InjectionKey, type Ref } from 'vue';
import { exemptFromSettle } from '../../lib/motion/interrupt';
import { lessMotion } from '../../lib/motion/lessMotion';
import { OPEN_EASE, paced } from '../../lib/motion/timing';
import { quietGlass } from '../../lib/motion/quietGlass';
import { cardReplica, copyLive } from '../../lib/motion/replica';

const MOVE_MS = paced(400);
/** 旧照淡掉、新内容淡进来：都落在玻璃刚开始走的那一段，前后挨着，不长时间叠影。 */
const OUT_MS = paced(110);
const IN_MS = paced(200);
const IN_DELAY = paced(50);
/** 两次变高隔得比这还近：是一段正在放的高度动画，跟着走就行。 */
const CONTINUOUS_MS = 60;
/** 实底留一点透（看不出来）：完全不透明的话，合成器当它底下全被挡住、不画，窗口的圆角外面就露出一小块黑。 */
const SEE_THROUGH = 0.999;
/** 新面板的数据没到齐时最多等这么久再动，免得走到一半又变高。 */
const SETTLE_MS = 180;

interface Box { left: number; top: number; width: number; height: number }
const boxOf = (el: Element): Box => { const { left, top, width, height } = el.getBoundingClientRect(); return { left, top, width, height }; };
/** 面板自己的圆角。窗口的圆角整段一个值，裁切才留在合成线程上：进去用面板的，回来用落点那张卡的。 */
const PANEL_ROUND = 26;
const roundOf = (el: HTMLElement | null) => {
  const round = el ? getComputedStyle(el).borderTopLeftRadius : '';
  return Math.min(Number.parseFloat(round) * (round.endsWith('%') ? el!.offsetHeight / 100 : 1), (el?.offsetHeight ?? 0) / 2) || PANEL_ROUND;
};
/** `outer` 里只露出 `inner` 那一块。 */
const insetOf = (outer: Box, inner: Box, round = PANEL_ROUND) => `inset(${[inner.top - outer.top, outer.left + outer.width - inner.left - inner.width, outer.top + outer.height - inner.top - inner.height, inner.left - outer.left]
  .map((side) => `${side.toFixed(1)}px`).join(' ')} round ${round}px)`;
/** 一块正裁着的东西此刻露出来的框。 */
const shownOf = (el: Element): Box => {
  const box = boxOf(el);
  const sides = getComputedStyle(el).clipPath.match(/^inset\(([^)]*?)(?: round [^)]*)?\)$/)?.[1]?.split(' ').map((side) => Number.parseFloat(side));
  if (!sides?.length || sides.some((side) => !Number.isFinite(side))) return box;
  const [top, right = top, bottom = top, left = right] = sides as [number, number?, number?, number?];
  return { left: box.left + left!, top: box.top + top, width: box.width - left! - right!, height: box.height - top - bottom! };
};
const union = (a: Box, b: Box): Box => {
  const left = Math.min(a.left, b.left), top = Math.min(a.top, b.top);
  return { left, top, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.top + a.height, b.top + b.height) - top };
};
const inkOf = (el: Element) => Number(getComputedStyle(el).opacity);
/** 从首页的哪张卡进去 / 回到哪张卡。 */
export interface PanelRoute { panel: string; into: boolean; spot: () => HTMLElement | null }
/** 面板里自己换一屏（记一餐的照片、手动、细改）也走同一段：从点的那块长出来，回去缩回它。 */
export const PANEL_SWAP: InjectionKey<(change: () => unknown, route?: PanelRoute) => Promise<boolean>> = Symbol('panel-swap');

const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });

export const usePanelStage = (stage: Ref<HTMLElement | null>) => {
  /** 正在换面板。 */
  const moving = ref(false);
  let run = 0;
  let glassMove: Animation | null = null;
  let contentMove: Animation | null = null;
  let reveal: Animation | null = null;
  let resting: Box | null = null;
  /** 玻璃正按在这个框上，等新面板排稳。 */
  let pinned: Box | null = null;
  let lastResize = 0;
  let observer: ResizeObserver | null = null;
  /** 弹窗自己还在飞的时候量到的是半路的框：飞完了再记一次。 */
  const landed = new MutationObserver(() => { const host = panel(); if (host && !flying()) resting = boxOf(host); });

  const panel = () => stage.value?.closest<HTMLElement>('.dialog-panel') ?? null;
  const glass = () => panel()?.querySelector<HTMLElement>(':scope > .dialog-glass') ?? null;
  const flying = () => panel()?.classList.contains('is-flying') ?? false;

  /** 玻璃从 `from` 走到面板此刻的框。 */
  const moveGlass = (from: Box, hold = false) => {
    const host = panel();
    const el = glass();
    if (!host || !el) return null;
    const to = boxOf(host);
    quietGlass(MOVE_MS);
    glassMove?.cancel();
    // 只缩放和平移：改宽高的话每帧都要重排整块面板的图层。
    const start = { transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` };
    const animation = exemptFromSettle(el.animate(
      hold ? [start, start] : [start, { transformOrigin: '0 0', transform: 'none' }],
      { duration: hold ? 10_000 : MOVE_MS, easing: OPEN_EASE },
    ));
    glassMove = animation;
    void animation.finished.then(() => { if (glassMove === animation) glassMove = null; }, () => undefined);
    return animation;
  };
  /** 旧面板此刻的样子：盖在新面板上面，等新面板排稳了再淡掉。`box` 是它在屏幕上的位置。 */
  let ghost: { el: HTMLElement; box: Box } | null = null;
  const dropGhost = () => { ghost?.el.remove(); ghost = null; };
  /** 上一段还没放完就又换：它的旧照和窗口停在此刻，陪着等到新面板排稳。 */
  let relics: { el: HTMLElement; box: Box }[] = [];
  const dropRelics = () => { for (const each of relics) each.el.remove(); relics = []; };
  const keepAsRelic = (el: HTMLElement) => {
    for (const animation of el.getAnimations({ subtree: true })) animation.pause();
    relics.push({ el, box: boxOf(el) });
  };
  /** 旧照钉在屏幕上原来的地方：面板换了大小、挪了位置，它不跟着走。 */
  const pinGhost = () => {
    const host = panel();
    if (!host) return;
    const now = boxOf(host);
    for (const each of ghost ? [ghost, ...relics] : relics) {
      each.el.style.left = `${each.box.left - now.left - host.clientLeft}px`;
      each.el.style.top = `${each.box.top - now.top - host.clientTop}px`;
    }
  };
  const photograph = (host: HTMLElement, el: HTMLElement, box: Box, below = false) => {
    const layer = document.createElement('div');
    layer.className = 'window-replica';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { position: 'absolute', zIndex: below ? '0' : '4', width: `${box.width}px`, height: `${box.height}px`, overflow: 'clip', borderRadius: 'inherit', pointerEvents: 'none' });
    const at = boxOf(el);
    const copy = el.cloneNode(true) as HTMLElement;
    copyLive(el, copy);
    Object.assign(copy.style, { position: 'absolute', margin: '0', left: `${at.left - box.left}px`, top: `${at.top - box.top}px`, width: `${at.width}px`, height: `${at.height}px`, opacity: getComputedStyle(el).opacity });
    layer.append(copy);
    ghost = { el: layer, box };
    host.insertBefore(layer, relics[0]?.el ?? null);
    pinGhost();
    return ghost;
  };
  /** 新面板的高度连着两帧不变（数据都到了）才动。 */
  const settled = async (mine: number) => {
    const until = performance.now() + SETTLE_MS;
    let last = -1;
    let same = 0;
    while (mine === run && performance.now() < until && same < 2) {
      await frame();
      const height = stage.value?.offsetHeight ?? 0;
      same = height === last ? same + 1 : 0;
      last = height;
    }
  };

  /** 裁切框和玻璃同一段：新内容只从玻璃里露出来。 */
  const revealWithin = (from: Box) => {
    const scroller = stage.value?.closest<HTMLElement>('.dialog-scroll');
    if (!scroller) return;
    reveal?.cancel();
    const box = boxOf(scroller);
    const start = `inset(${[from.top - box.top, box.left + box.width - from.left - from.width, box.top + box.height - from.top - from.height, from.left - box.left]
      .map((side) => `${Math.max(0, side).toFixed(1)}px`).join(' ')} round 26px)`;
    reveal = exemptFromSettle(scroller.animate(
      [{ clipPath: start }, { clipPath: 'inset(0px 0px 0px 0px round 26px)' }],
      { duration: MOVE_MS, easing: OPEN_EASE },
    ));
  };

  /** 长出来 / 缩回去的那扇窗口：实底、那张卡的样子，返回时还有面板的旧照。盖住新旧两个框，靠裁切露出中间一块。 */
  interface Flight { route: PanelRoute; layer: HTMLElement; plate: HTMLElement; copy: HTMLElement | null }
  let flight: Flight | null = null;
  let moves: Animation[] = [];
  const play = (el: Element, frames: Keyframe[], easing = 'linear') => {
    const animation = exemptFromSettle(el.animate(frames, { duration: MOVE_MS, easing, fill: 'both' }));
    moves.push(animation);
    return animation;
  };
  /** `keep`：画面留给下一段接着用，只撤掉加在真内容上的动画。 */
  const clearFlight = (keep = false) => {
    for (const each of moves) if (!keep || !relics.some(({ el }) => el.contains((each.effect as KeyframeEffect).target))) each.cancel();
    moves = [];
    if (!keep) flight?.layer.remove();
    flight = null;
    panel()?.classList.remove('is-swapping');
  };
  const pinTo = (node: HTMLElement, at: Box, origin: Box) => Object.assign(node.style, { position: 'absolute', margin: '0', left: `${at.left - origin.left}px`, top: `${at.top - origin.top}px`, width: `${at.width}px`, height: `${at.height}px` });
  /** 半路掉头时从哪里接着走：窗口此刻的框，三层此刻的浓淡。 */
  interface Now { window: Box; ink: number; plate: number; home: number }
  const nowOf = (el: HTMLElement): Now | null => {
    if (!flight) return null;
    const { copy, plate, layer } = flight;
    return { window: shownOf(layer), ink: inkOf(copy ?? el), plate: inkOf(plate) * inkOf(layer), home: copy ? inkOf(el) : ghost ? inkOf(ghost.el) : 1 };
  };

  /** 换面板。`change` 真正换掉内容；返回这一次有没有走完（中途被下一次顶掉就是 false）。 */
  const swap = async (change: () => unknown, route?: PanelRoute): Promise<boolean> => {
    const mine = ++run;
    pinned = null;
    const host = panel();
    const el = stage.value;
    if (lessMotion() || !glass() || !host || !el) { await change(); await nextTick(); return true; }
    moving.value = true;
    const from = boxOf(glass()!);
    // 掉头：同一张卡刚出去又回来，从此刻接着走；换了别的卡就当作重新开始。
    const turning = route && flight?.route.panel === route.panel && flight.route.into !== route.into ? nowOf(el) : null;
    const leaving = route?.into ? route.spot() : null;
    const door = leaving ? { box: boxOf(leaving), el: cardReplica(leaving, el).el } : null;
    if (ghost) keepAsRelic(ghost.el);
    if (flight) keepAsRelic(flight.layer);
    ghost = null;
    const shot = photograph(host, el, from, Boolean(route?.into));
    // 进去的半路折返：面板的旧照只露出窗口此刻那一块。
    if (turning && !route!.into) shot.el.style.clipPath = insetOf(from, turning.window);
    contentMove?.cancel();
    reveal?.cancel();
    clearFlight(true);
    host.classList.add('is-swapping');
    el.style.opacity = '0';
    await change();
    await nextTick();
    if (mine !== run) return false;
    pinned = from;
    moveGlass(from, true);
    pinGhost();
    const scroller = el.closest<HTMLElement>('.dialog-scroll');
    if (scroller) scroller.scrollTop = 0;
    await settled(mine);
    if (mine !== run) return false;
    pinned = null;
    pinGhost();
    const to = boxOf(host);
    const landing = route && !route.into ? route.spot() : null;
    const card = door ?? (landing ? { box: boxOf(landing), el: cardReplica(landing, el).el } : null);
    const glide = moveGlass(from);
    el.style.opacity = '';
    if (turning) dropRelics();
    else for (const { el: relic } of relics) void relic.animate([{ opacity: inkOf(relic) }, { opacity: 0 }], { duration: OUT_MS, fill: 'forwards' }).finished.then(() => relic.remove(), () => undefined);
    relics = [];
    if (route && card && scroller) {
      const old = shot.el;
      const picture = old.firstElementChild as HTMLElement;
      picture.style.opacity = '1';
      old.style.clipPath = '';
      const room = union(union(from, to), card.box);
      const layer = document.createElement('div');
      layer.className = 'window-replica';
      layer.inert = true;
      layer.setAttribute('aria-hidden', 'true');
      Object.assign(layer.style, { pointerEvents: 'none', zIndex: route.into ? '0' : '4' });
      pinTo(layer, room, { ...to, left: to.left + host.clientLeft, top: to.top + host.clientTop });
      const plate = document.createElement('div');
      Object.assign(plate.style, { position: 'absolute', inset: '0', background: 'var(--mat-raised), var(--mat-card-solid)' });
      layer.append(plate);
      pinTo(card.el, card.box, room);
      const start = turning?.window ?? (route.into ? card.box : from);
      const end = route.into ? to : card.box;
      if (route.into) {
        layer.append(card.el);
        host.append(layer);
        flight = { route, layer, plate, copy: null };
        const seen = turning?.ink ?? 0;
        // 来处自己没有底（「看关联」那颗按钮）：实底浮现出来，不是一下子冒出一块。
        play(card.el, [{ opacity: 1 - seen }, { opacity: 0, offset: 0.16 }, { opacity: 0 }]);
        play(plate, [{ opacity: turning?.plate ?? 0 }, { opacity: SEE_THROUGH, offset: 0.1 }, { opacity: SEE_THROUGH, offset: 0.74 }, { opacity: 0 }]);
        play(old, [{ opacity: turning?.home ?? 1 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }]);
        play(el, [{ opacity: seen }, { opacity: seen, offset: 0.12 }, { opacity: 1, offset: 0.42 }, { opacity: 1 }]);
        const box = boxOf(scroller);
        play(scroller, [{ clipPath: insetOf(box, start) }, { clipPath: insetOf(box, end) }], OPEN_EASE);
      } else {
        pinTo(picture, boxOf(picture), room);
        layer.append(picture, card.el);
        dropGhost();
        host.append(layer);
        flight = { route, layer, plate, copy: picture };
        const seen = turning?.ink ?? 1;
        play(plate, [{ opacity: turning?.plate ?? 0 }, { opacity: SEE_THROUGH, offset: 0.1 }, { opacity: SEE_THROUGH }]);
        play(picture, [{ opacity: seen }, { opacity: seen, offset: 0.14 }, { opacity: 0, offset: 0.4 }, { opacity: 0 }]);
        play(card.el, [{ opacity: 0 }, { opacity: 0, offset: 0.34 }, { opacity: 1, offset: 0.58 }, { opacity: 1 }]);
        play(el, [{ opacity: turning?.home ?? 0 }, { opacity: turning?.home ?? 0, offset: 0.14 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }]);
        // 窗口落定后整层淡掉，底下就是真的那张卡，字的位置一样，只是底慢慢让开。
        play(layer, [{ opacity: 1 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }]);
        const box = boxOf(scroller);
        play(scroller, [{ clipPath: insetOf(box, from) }, { clipPath: insetOf(box, to) }], OPEN_EASE);
      }
      const round = route.into ? PANEL_ROUND : roundOf(landing);
      play(layer, [{ clipPath: insetOf(room, start, round) }, { clipPath: insetOf(room, end, round) }], OPEN_EASE);
      await Promise.all([glide, ...moves].map((move) => move?.finished.catch(() => undefined)));
      if (mine !== run) return false;
      dropGhost();
      clearFlight();
    } else {
      revealWithin(from);
      void exemptFromSettle(shot.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' }))
        .finished.then(() => { if (ghost === shot) dropGhost(); }, () => undefined);
      contentMove = exemptFromSettle(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: IN_MS, delay: IN_DELAY, easing: 'ease-out', fill: 'backwards' }));
      await Promise.all([glide?.finished, contentMove.finished].map((done) => done?.catch(() => undefined)));
      if (mine !== run) return false;
      host.classList.remove('is-swapping');
    }
    moving.value = false;
    resting = boxOf(host);
    return true;
  };

  const onResize = () => {
    const host = panel();
    if (!host) return;
    const now = boxOf(host);
    const before = resting;
    const at = performance.now();
    const continuous = at - lastResize < CONTINUOUS_MS;
    lastResize = at;
    resting = now;
    if (!before || flying() || lessMotion()) return;
    // 新面板的数据陆续到：玻璃仍按在旧框上，不跟着面板挪。
    if (pinned) { moveGlass(pinned, true); pinGhost(); return; }
    if (continuous && !moving.value) { glassMove?.cancel(); glassMove = null; return; }
    if (Math.abs(before.height - now.height) < 2) return;
    // 窗口大小变了，不是内容变了。
    if (before.width !== now.width) return;
    // 玻璃还在路上：它的框是相对面板的，面板刚挪了位置，先换算回它原来在屏幕上的地方。
    const shift = before.top - now.top;
    const here = glassMove ? boxOf(glass()!) : null;
    moveGlass(here ? { ...here, top: here.top + shift, left: here.left + before.left - now.left } : before);
    if (Math.abs(shift) > 1) stage.value?.animate([{ translate: `0 ${shift}px` }, { translate: '0 0' }], { duration: MOVE_MS, easing: OPEN_EASE });
  };
  watch(stage, (el) => {
    observer?.disconnect();
    if (!el) return;
    observer = new ResizeObserver(onResize);
    observer.observe(el);
    const host = panel();
    landed.disconnect();
    if (host) landed.observe(host, { attributes: true, attributeFilter: ['class'] });
  }, { flush: 'post', immediate: true });
  onBeforeUnmount(() => { run += 1; observer?.disconnect(); landed.disconnect(); clearFlight(); dropRelics(); });

  return { moving, swap };
};
