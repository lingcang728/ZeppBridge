import { cardFrame } from '../deck/morph';
import { HOLD_RATE, NEARLY_HIDDEN } from './flight';
import { exemptFromSettle } from './interrupt';
import { BACK_EASE, paced } from './timing';
import { settleCssAnimations } from './settle';
import { reducedMotion } from './cards/spring';
import {
  cardPoses, contentPin, contentPlacement, pageBackdrop, replicaPlacement, visibleWindow, WINDOW_OFFSETS, type Placement, type WindowPose, type WindowRect,
} from './window';

/**
 * 卡 ↔ 页形变里「动页面」的那一段（composables/usePageMorph.ts 管什么时候动、动完怎么交接，这里管怎么动）。
 */
type Rect = WindowRect;

const r1 = (value: number) => Number(value.toFixed(1));
const r4 = (value: number) => Number(value.toFixed(4));

const rectOf = (el: Element): Rect => {
  const box = el.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
};

/**
 * 卡 ↔ 页的分段淡入淡出和背后的模糊：
 * 打开：窗口刚开始长（OPEN_AT）卡拷贝就和页面内容交接（一段很短的交叉，前七成拷贝退、后七成内容进，
 * 中间任何一帧都至少有一样看得见）——内容在起飞前已经画好，窗口长大的一路上里面都是真页面。
 * 收回：页面内容留着跟窗口一起缩，板快缩到卡那么大（HANDOFF_BACK）时才交给卡拷贝，落地那一帧就是真卡。
 * 底板从卡色过渡到页面底色（plateIn / plateOut，见 window.ts 的 pageBackdrop）。
 * 被打断时从此刻的透明度接着走（`from`），不先跳回起点。
 */
/*
 * 2026-11-12 第二轮（用户录屏：「每次都会重绘，动画也很快，闪来闪去的不够优雅」）：
 * - 时长 480 → 540（×PACE）。曲线换成**缓起**的：旧曲线（OPEN_EASE）一上来就是全速，头 150ms 走掉一半；新页第一次上屏那一两帧
 *   只要慢一点，放出来的第一帧窗口已经长到三四成——看上去就是「啪」一下一块大板。缓起以后头 60ms 只走 5%，
 *   起步那几帧掉了也看不出跳，后半程照旧长长地减速落定、不回弹。
 * - 交接提前（OPEN_AT）：页面内容在起飞前就画好了（composables/pageMorph/expand.ts 先停在起点等第一帧），
 *   窗口刚开始长就换手，长到四成时窗口里已经是整页的内容（连图表）。以前等到 28% 才开始换，那时窗口已经长了六成，
 *   卡拷贝缩在左上角、其余是一块空板，接着内容蹦出来、图表落地后又蹦一次。
 */
/* 2026-11-12 第四轮（用户：「可以把动画速度放慢一点，但务必连贯」）：540 → 600（×PACE），曲线回到第二轮那条缓起的。
   OPEN_EASE 头 100ms 就走掉四成，录屏里运动详情展开实际是 60 帧，但每帧跨得太大，看上去像二十帧。 */
export const PAGE_WINDOW_MS = paced(680);
export const PAGE_WINDOW_EASE = 'cubic-bezier(.3, .1, .15, 1)';
/**
 * 交接：两层上下叠着，**只有上面那层在淡**，下面那层在它盖住的时候就已经是实的——任何一帧窗口里都有内容，不会露出一块空板。
 * 上面那层是「卡拷贝 + 垫在它底下的卡色实底」，一起淡，很短（一百毫秒上下），两份字同时看得见的时间短到看不出重影。
 * 卡 → 页：从这个进度开始淡掉、占这么长（线性时间）。
 */
const OPEN_AT = 0.05;
const OPEN_SPAN = 0.15;
/*
 * 页 → 卡（2026-11-12 第三轮，用户 4K 录屏：「收回到最后一刻会像截图一样定格卡一下，再变回原样」）：
 * 以前收回和展开用同一条前冲的曲线（OPEN_EASE 在线性 0.5 已走完 89%），后四成时间窗口几乎不动，
 * 换手（0.64–0.78）就落在这段「停住」里——画面上是：缩到卡上、定住、内容一下换成卡、模糊最后一帧才撤。
 * 现在收回单独一条不那么前冲的曲线（PAGE_BACK_EASE），并且落地是**一段淡入淡出**而不是一帧交接：
 * 1. 窗口还在明显地缩时页面内容和卡拷贝换手（MORPH_HANDOVER）；
 * 2. 0.58–0.80 来处页上那张真卡在窗口底下亮起来（窗口始终包着它，看不见），背后的模糊同时散完；
 * 3. 0.80–1.00 整个窗口（此刻就是卡拷贝，和真卡逐像素一样）淡掉，露出底下早已亮好的真卡。
 * 任何一帧画面上都是「窗口 ∪ 真卡」，两者重合的部分是同一张卡，所以既没有定格、也没有最后一帧的跳。
 */
export const PAGE_BACK_EASE = BACK_EASE;
/*
 * 2026-11-12 第四轮（用户 4K 录屏：「最后总会闪一下……能否让它随着收回的过程，逐步完整形变成最终的首页卡片」）：
 * 第三轮的换手是「页面内容先淡没、卡拷贝再淡出来」——两样排版完全不同，中间有一段两边都淡着，录屏里就是
 * 亮 → 暗 → 换成卡 → 亮，像闪了一下。现在收回是**容器形变**：页面内容和卡拷贝都跟着窗口一起缩放
 * （宽度始终等于窗口宽，左上角钉在窗口左上角），两层几何上对得齐，拷贝从一开始就叠在内容上面慢慢变实——
 * 画面上是整页缩成卡、内容逐渐变成卡上的内容，没有哪一帧是两边都淡着的。缩放只动 transform，走合成器。
 * 时长也放慢一点（用户：「可以把动画速度放慢一点」）。
 */
export const PAGE_BACK_MS = PAGE_WINDOW_MS;
/*
 * 2026-11-13（用户 4K 录屏：睡眠卡「收回去最后一刻像闪烁或重影一样闪一下」）：慢放条带里 0.80–1.00 那段窗口一边淡、
 * 一边还在按曲线往卡上落，拷贝和底下的真卡错开两三个像素、拷贝也还没回到 1:1——「70 分」「今天」和折线都是双影。
 * 现在形状（裁切、位移、容器缩放）在线性 PAGE_LAND_AT 就落定（曲线照样一路减速到零，只是放在这段时间里），
 * 剩下的是停留段：先真卡在窗口底下亮好（窗口和它严丝合缝地盖着），再整个窗口淡掉。先后交替，不同时半透明。
 */
export const PAGE_LAND_AT = 0.8;
const BACK_AT = 0.4;
const BACK_SPAN = 0.22;
/** 真卡在窗口底下亮起来的那一段，和窗口整个淡掉的那一段（线性时间）：都在形状落定以后。 */
const CARD_IN_AT = PAGE_LAND_AT;
const CARD_IN_END = PAGE_LAND_AT + (1 - PAGE_LAND_AT) / 2;
const WINDOW_OUT_AT = CARD_IN_END;
/** 收回里跟着形状走的换手：形状只占前 PAGE_LAND_AT 的时间，按它换算（数是按整段时间调的）。 */
const onShape = (offset: number) => offset * PAGE_LAND_AT;
const keep = (from: number, at: number, to: number, end: number): Keyframe[] => [
  { opacity: from }, { opacity: from, offset: at }, { opacity: to, offset: Math.min(1, end) }, { opacity: to },
];
/** 卡上的字先淡掉，垫在底下的卡色实底晚一点再化开：一起淡的话，半透明的那几帧里旧卡的字和新页的字叠成两份。 */
export const replicaOut = (from = 1): Keyframe[] => keep(from, OPEN_AT * 0.4, 0, OPEN_AT + 0.06);
export const fillOut = (from = 1): Keyframe[] => keep(from, OPEN_AT + 0.03, 0, OPEN_AT + OPEN_SPAN + 0.02);
/** 自带底色的卡（ownTone）：卡上的字先淡掉、底色再化开。一起淡的话，页面的标题会从半透明的底色里透出来，和卡上的字叠成两份。 */
export const tonedReplicaOut = (from = 1): Keyframe[] => keep(from, 0.02, 0, 0.12);
export const tonedFillOut = (from = 1): Keyframe[] => keep(from, 0.1, 0, 0.26);
/** 页面内容在拷贝开始淡以前就亮好（它被拷贝底下的实底盖着，看不见）。 */
export const contentIn = (from = 0): Keyframe[] => keep(Math.max(NEARLY_HIDDEN, from), 0, 1, OPEN_AT);
/*
 * 收回的换手（形状进度）：页面内容一路跟着窗口缩，窗口小到和卡差不多了，卡拷贝连同它的实底才盖上来，盖实了页面内容再撤。
 * 换得早（窗口还占大半屏）时，扁卡的拷贝只占窗口顶上一条，下面是一大块空板；先淡掉内容再亮拷贝，中间整块都是空的。
 */
export interface HandOver { content: readonly [number, number]; fill: readonly [number, number]; replica: readonly [number, number] }
const handOver = (at: number, end: number): HandOver => {
  // 卡底和卡上的字一起盖上来，页面内容在底下一直是实的：先盖底、再出字的话，中间有几帧是一块没有字的深色板，
  // 每次返回都像闪了一下。换手很短，两份字同时看得见的时间不到一百毫秒。
  return { fill: [onShape(at), onShape(end)], replica: [onShape(at), onShape(end)], content: [onShape(end), onShape(end + 0.04)] };
};
export const MORPH_HANDOVER: HandOver = handOver(0.34, 0.5);
/** 两头画着同一样东西（focus）：等大的那个缩到小的身上再换，不在半路上消失、又从另一处冒出来。 */
export const FOCUS_HANDOVER: HandOver = handOver(0.5, 0.68);
/** 小来处（一枚按钮）：拷贝不缩放，窗口缩到它跟前才换手。 */
export const SMALL_HANDOVER: HandOver = handOver(0.6, 0.76);
export const contentLeave = (hand: HandOver, from = 1): Keyframe[] => keep(from, hand.content[0], 0, hand.content[1]);
export const fillArrive = (hand: HandOver, from = 0): Keyframe[] => keep(Math.max(NEARLY_HIDDEN, from), hand.fill[0], 1, hand.fill[1]);
export const replicaArrive = (hand: HandOver, from = 0): Keyframe[] => keep(Math.max(NEARLY_HIDDEN, from), hand.replica[0], 1, hand.replica[1]);
/** 开到一半就返回、窗口里两样都还淡着：卡拷贝立刻亮回来，窗口里一直是那张卡，不留一段空板。 */
export const replicaBack = (from = 0): Keyframe[] => [{ opacity: from }, { opacity: 1, offset: 0.25 }, { opacity: 1 }];
/** 底板上层（页面底色）：开的时候跟着窗口长成整页盖上来，收的时候在换手结束前平滑退成卡色。 */
export const plateIn = (from = 0): Keyframe[] => [{ opacity: Math.max(NEARLY_HIDDEN, from) }, { opacity: Math.max(NEARLY_HIDDEN, from), offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 1 }];
export const plateOut = (from = 1): Keyframe[] => [{ opacity: from }, { opacity: from, offset: 0.2 }, { opacity: NEARLY_HIDDEN, offset: BACK_AT + BACK_SPAN }, { opacity: NEARLY_HIDDEN }];
/** 收回的最后一段：整个窗口淡掉（真卡已经在它底下亮好了）。 */
/* 一开始留一点透（看不出来）：窗口铺满时完全不透明的话，合成器认为底下的来处页看不见、不画它，
   窗口一开始缩才整页补画，正好卡在半路上（从设置回到滚到底的概览，一帧 350ms）。 */
const SEE_THROUGH = 0.999;
export const windowOut = (from = 1): Keyframe[] => keep(Math.min(SEE_THROUGH, from), WINDOW_OUT_AT, 0, 1);
/** 掉头重新展开：窗口从此刻的透明度很快亮回来。 */
export const windowBack = (from = 1): Keyframe[] => [{ opacity: Math.max(NEARLY_HIDDEN, from) }, { opacity: 1, offset: 0.2 }, { opacity: 1 }];
/** 来处页上的那张真卡：收回时在窗口底下提前亮起来（窗口完全包着它，亮的过程看不见）。 */
export const cardIn = (): Keyframe[] => keep(0, CARD_IN_AT, 1, CARD_IN_END);
/** 背后的模糊：开的时候跟着窗口慢慢糊上（前七成）；收的时候和真卡亮起来同一刻散完——窗口淡掉时露出来的是清楚的卡。 */
export const veilIn = (from = 0, duration = PAGE_WINDOW_MS): { frames: Keyframe[]; options: KeyframeAnimationOptions } => ({
  frames: [{ opacity: Math.max(NEARLY_HIDDEN, from) }, { opacity: 1 }],
  options: { duration: duration * 0.7, easing: 'ease-out', fill: 'both' },
});
export const veilOut = (from = 1, duration = PAGE_WINDOW_MS): { frames: Keyframe[]; options: KeyframeAnimationOptions } => ({
  frames: [{ opacity: from }, { opacity: from * 0.85, offset: 0.3 }, { opacity: 0, offset: CARD_IN_END }, { opacity: 0 }],
  options: { duration, easing: 'linear', fill: 'both' },
});

/**
 * 蒙在来处页上的那层暗色（样式见 shell.css 的 .page-veil，和弹窗遮罩同一个暗度，不做背景模糊）：只动这一层的透明度。
 * 它是来处页自己的子元素（层次最高）：页面是 KeepAlive 缓存的，挂在它身上就跟着它进出文档；要是挂到页面外面，
 * 层次会压到正在长的窗口上面。来处页临时 isolation: isolate，页面里 z-index 高的块（吸顶的条）不会穿出来。
 */
export const pageVeil = (under: HTMLElement, viewport: Rect): HTMLElement => {
  const veil = document.createElement('div');
  veil.className = 'page-veil';
  veil.setAttribute('aria-hidden', 'true');
  veil.dataset.morphLayer = '';
  if (getComputedStyle(under).position === 'static') under.style.position = 'relative';
  under.style.isolation = 'isolate';
  under.appendChild(veil);
  const box = under.getBoundingClientRect();
  Object.assign(veil.style, {
    left: `${r1(viewport.left - box.left - under.clientLeft)}px`,
    top: `${r1(viewport.top - box.top - under.clientTop)}px`,
    width: `${r1(viewport.width)}px`,
    height: `${r1(viewport.height)}px`,
  });
  // .page 横向是 overflow-x: clip。窗口比页面的最大宽度还宽时，页面两侧留白里的那截暗层会被裁掉，
  // 收回时左右各露出一条没蒙上的竖边。暗层在场时放开横向裁切，撤层时还原。
  // （overflow-clip-margin 只在两个方向都是 clip 时才生效，用不上。）
  if (box.left > viewport.left || box.right < viewport.left + viewport.width) under.style.overflowX = 'visible';
  return veil;
};
/** 撤掉暗层，来处页的临时样式还原。 */
export const removeVeil = (under: HTMLElement | null, veil: HTMLElement | null) => {
  veil?.getAnimations().forEach((animation) => animation.cancel());
  veil?.remove();
  if (!under) return;
  under.style.isolation = '';
  under.style.position = '';
  under.style.overflowX = '';
};

const opacityOf = (el: Element | null | undefined) => (el ? Number.parseFloat(getComputedStyle(el).opacity) : Number.NaN);

/** 页面的「卡头」（页头）和其余部分。没有页头的页（运动详情）拿第一块当卡头，免得中间有一段什么都没有。 */
export const partsOf = (page: HTMLElement) => {
  const children = [...page.children]
    .filter((child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute('data-morph-layer'));
  const head = children.find((child) => child.matches('.page-header-wrap, .page-header, .page-heading')) ?? children[0] ?? null;
  return { head, body: children.filter((child) => child !== head) };
};

/**
 * 起飞前把两页里正在放的 CSS 过渡直接放完（2026-11-12 第四轮）：形变一开始动着的页就不接指针（shell.css 的
 * html[data-motion]），刚才悬停着的那一行 / 那张卡随即放一段「退回」的底色、位移过渡——这一小段每帧都要重画，
 * 而页面一重画就得整页重新分层（4K 下每帧 14–18ms），收回从头到尾掉到三四十帧。getAnimations 顺带把样式刷新到此刻，
 * 指针换了以后才开始的那段也拿得到。
 */
export const settleTransitions = (...roots: Array<Element | null | undefined>) => {
  const transitions = roots.flatMap((root) =>
    root?.isConnected ? root.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition) : [],
  );
  for (const transition of transitions) transition.finish();
};

/** 卡在原位藏着（窗口就是从它长出来、落回它身上的）：用一段不参与快进的动画盖住，行内样式不动。 */
export const hide = (el: HTMLElement) =>
  exemptFromSettle(el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' }));

/** 一段窗口形变此刻的样子：被下一次切页打断时，接手的那一段从这里接着走。 */
export interface FlightSnapshot {
  /** 屏幕上看得见的那个框（裁切以后）。 */
  window: Rect;
  /** 页面左上角此刻在屏幕上的位置。 */
  anchor: { x: number; y: number };
  /** 页面内容（以页头为准）、卡拷贝、底板上层此刻的透明度。 */
  content: number;
  replica: number;
  /** 拷贝底下那层卡色的垫层。 */
  fill: number;
  plate: number;
  /** 整个窗口（页面元素自己）此刻的透明度：收回最后一段在淡掉。 */
  page: number;
}

export interface Flight {
  main: Animation;
  anims: Animation[];
  snapshot: () => FlightSnapshot;
  /** 此刻画面上的框和锚点，按形变开始时的版面算（页面随后被 Vue 挪了位置也不受影响）：掉头接力用。 */
  pose: () => WindowPose;
  /** 整组掉头（合成器上原路往回走，不等主线程）。 */
  turn: () => void;
  /**
   * 停在起点等画面跟上，返回起飞的函数（只管用一次）。停着不是 pause：整组照样在放，只是慢到看不出来（HOLD_RATE）。
   * 停住的动画不让元素单独分层，起飞那一刻各块才拆成新图层、整页重新光栅，之前等的都白等，身体页一帧卡 200ms。
   * 慢放着等，图层、缩放倍数、窗口里看得到的范围都和起飞后一样，画好的接着用。
   */
  hold: () => () => void;
  /** 终点换成另一个位置（收回时真卡晚一点才找到）：时间轴不变。 */
  retarget: (to: WindowPose) => void;
  /** 页面往下多滚了 `dy`（起飞前重新对准要定位的那张卡）：终点和垫底跟着页面挪，时间轴不变。 */
  scrolled: (dy: number) => void;
  /** 撤掉全部动画、垫底和卡拷贝，页面回到它自己的样子。 */
  dispose: () => void;
}

/** 垫在页面底下的底（lib/motion/window.ts 的 pageBackdrop）：可视区、应用骨架都按此刻量。 */
export const backdropFor = (page: HTMLElement, viewport: Rect, host: HTMLElement, radius: number) =>
  pageBackdrop(page, rectOf(page), viewport, rectOf(host), radius);

/**
 * 一段窗口形变：**只有页面这一个元素在动**（translate + 定圆角的 clip-path，lib/motion/window.ts 的 windowPoses），
 * 垫底和卡拷贝都是它的子元素，吃同一道裁切——一道合成器动画，三样东西逐帧严丝合缝。卡拷贝放在页面左上角，
 * 页面的左上角正是锚点（打开时从卡的左上角出发、收回时落到卡的左上角），所以拷贝自然跟着走。
 * 页头、其余部分和拷贝的透明度按线性时间轴分段走。
 */
/**
 * focus 那块内容的关键帧：和窗口同一组进度。卡拷贝跟着窗口缩放（容器形变），所以每一帧追的是**拷贝里**那个小年轮此刻的位置、
 * 大小，按「走了几成」从自己原来的样子过渡过去：起点是自己，终点正好叠在拷贝上，途中不会一边一个。
 */
const focusFramesFor = (
  o: { from: WindowPose; to: WindowPose; focus?: { el: Element; to: Rect }; replica: { rect: Rect } | null; scaleReplica?: boolean },
  start: Rect,
  current: () => WindowPose,
) => {
  if (!o.focus) return null;
  const a = rectOf(o.focus.el);
  if (a.width < 1 || a.height < 1) return null;
  // 卡上那一个相对卡框（= 拷贝左上角）的中心和宽：终点换了（卡被往下推）跟着卡一起挪。
  const card = o.replica?.rect ?? o.to.rect;
  const rel = { x: o.focus.to.left + o.focus.to.width / 2 - card.left, y: o.focus.to.top + o.focus.to.height / 2 - card.top, w: o.focus.to.width };
  const scales = Boolean(o.replica) && o.scaleReplica !== false;
  const ca = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  return () => {
    const poses = cardPoses(o.from, current(), scales ? card : null);
    const w0 = poses[0].rect.width, w1 = poses[poses.length - 1].rect.width;
    return poses.map((pose, index) => {
      const f = Math.abs(w1 - w0) > 0.5 ? (pose.rect.width - w0) / (w1 - w0) : index / Math.max(1, poses.length - 1);
      const place = replicaPlacement(pose, card, scales);
      const k = place.k;
      // 前段就贴上去（ease-out）：线性地追，半路两个年轮还各在一边。
      const g = 1 - (1 - f) ** 3;
      // 拷贝此刻的左上角 = 页面左上角（锚点）+ 它在页面里的位置；里面那个小年轮跟着 k 缩放。
      const goal = { x: pose.anchor.x + place.x + rel.x * k, y: pose.anchor.y + place.y + rel.y * k };
      const dx = pose.anchor.x - start.left, dy = pose.anchor.y - start.top;
      const tx = (goal.x - ca.x) * g - dx;
      const ty = (goal.y - ca.y) * g - dy;
      const s = Math.exp(Math.log(Math.max(0.01, (rel.w * k) / a.width)) * g);
      return { transform: `translate(${r1(tx)}px, ${r1(ty)}px) scale(${r4(s)})`, offset: WINDOW_OFFSETS[index] };
    });
  };
};

export { HOLD_RATE };
/** 拷贝底下的垫层最实也留一点透：完全不透明的话，合成器认为它盖住的页面内容看不见，等的时候就不画。 */
const FILL_MAX = 0.999;

export const fly = (o: {
  page: HTMLElement;
  backdrop: HTMLElement;
  radius: number;
  from: WindowPose;
  to: WindowPose;
  duration: number;
  easing: string;
  replica: { el: HTMLElement; rect: Rect } | null;
  /** 和页头一起早一点出来 / 晚一点走的那一块（定位的那张卡所在的块；滚下去时看得见的那几块）。 */
  early?: (part: HTMLElement) => boolean;
  replicaFade: Keyframe[];
  /** 那张卡自己的底色（ownTone）：垫层用它；不给就是普通卡片的底。 */
  tone?: string | null;
  /** 拷贝底下那层卡色的垫层；不给就和拷贝同进同出。 */
  fillFade?: Keyframe[];
  head: Keyframe[];
  body: Keyframe[];
  /** 底板上层（页面底色）的透明度。 */
  plate: Keyframe[];
  /** 整个窗口（页面元素自己）的透明度：收回最后一段淡掉，掉头时亮回来。不给就一直是 1。 */
  fade?: Keyframe[];
  /** 整页铺满时的样子（可视区 + 页面左上角）：容器形变里页面内容按它缩进窗口，开和收同一份，半路掉头接得上。 */
  full: WindowPose;
  /** 容器形变时拷贝也跟着缩放（卡片类来处）。小来处给 false：拷贝保持原尺寸，钉在落点上。 */
  scaleReplica?: boolean;
  /** 形状在这个线性进度上落定，之后停住（WAAPI 的 endDelay）：收回落地前先对齐，再交接（PAGE_LAND_AT）。 */
  landAt?: number;
  /**
   * 页面和卡上画着同一样东西（年轮页的大木头 ↔ 卡上的小年轮，都标了 data-morph-focus）：含它的那块内容不按窗口宽缩放，
   * 而是让它从自己的位置、大小一路缩到卡上那一个的位置、大小，内容淡掉时正好叠在拷贝里的那一个上。
   * 2026-11-13 用户：年轮页一路返回时年轮会跳一下——按窗口宽缩放，大木头落在卡的正中、卡上的小年轮在左边，交叉淡化时一个跳到另一个。
   * `to` 是卡上那一个此刻的框（屏幕坐标）；终点换了（retarget）跟着卡一起挪。
   */
  focus?: { el: Element; to: Rect };
  /**
   * 展开时内容各块除了淡入，再依次从下方浮上来一点：和淡入同时开始、按块错开，和窗口同一条曲线、同一刻停下。
   * 以前用弹簧、错开得也更久：窗口到位以后各块还在冲过头往回落，看着是「打开，再跳一下」。收回、掉头时不给。
   */
  rise?: boolean;
  /** 打开（卡 → 页）：窗口不按卡的宽高比收窄，拷贝铺满窗口的宽。 */
  opening?: boolean;
}): Flight => {
  const { page } = o;
  const start = rectOf(page);
  let box: Rect = { left: start.left, top: start.top, width: page.offsetWidth, height: page.offsetHeight };
  let to = o.to;
  const land = Math.min(1, Math.max(0.5, o.landAt ?? 1));
  const timing: KeyframeAnimationOptions = { duration: o.duration * land, endDelay: o.duration * (1 - land), easing: o.easing, fill: 'both' };
  const linear: KeyframeAnimationOptions = { duration: o.duration, easing: 'linear', fill: 'both' };
  let holding = false;
  /** 起飞前后新建的动画都过这一道：正停着等的话跟着慢放。 */
  const pace = (animation: Animation) => { if (holding) animation.playbackRate = HOLD_RATE; };
  const shape = o.replica && o.scaleReplica !== false && !o.opening ? o.replica.rect : null;
  const poses = () => cardPoses(o.from, to, shape);
  const frames = () => poses().map((pose, index) => ({ ...cardFrame(pose, box, o.radius), offset: WINDOW_OFFSETS[index] }));
  // 页面平时横向是 clip 的（.page 的 overflow-x），年度回顾四边都是：垫底要伸出页面、铺满可视区，形变期间放开（外面有 clip-path 裁着）。
  // 只放开横向的话，比可视区矮的页底下会露出一条来处页。
  const overflow = page.style.overflow;
  page.style.overflow = 'visible';
  const { head, body } = partsOf(page);
  // 打断由 usePageMorph 自己接手（从此刻掉头接着走），全局的 settleMotion 不能把它快进成一下跳。
  const anims: Animation[] = [];
  const track = (animation: Animation) => { anims.push(exemptFromSettle(animation)); return animation; };
  const layers: HTMLElement[] = [];
  let fillEl: HTMLElement | null = null;
  const main = track(page.animate(frames(), timing));
  if (o.fade) track(page.animate(o.fade, linear));
  if (o.replica) {
    const { el } = o.replica;
    el.dataset.morphLayer = '';
    Object.assign(el.style, { left: '0px', top: '0px', zIndex: '50', transformOrigin: '0 0' });
    // 拷贝底下垫一层卡的实色：窗口和卡比例不同时拷贝旁边空出来的地方不露页面内容；收回时它先盖住内容、拷贝再在它上面亮起来。
    const fill = document.createElement('div');
    fillEl = fill;
    fill.dataset.morphLayer = '';
    fill.setAttribute('aria-hidden', 'true');
    const { left, top, width, height } = o.backdrop.style;
    Object.assign(fill.style, { position: 'absolute', left, top, width, height, zIndex: '49', pointerEvents: 'none', background: o.tone ?? 'var(--mat-card-solid)' });
    page.append(fill, el);
    layers.push(fill, el);
    track(fill.animate((o.fillFade ?? o.replicaFade).map((frame) => ({ ...frame, opacity: Math.min(FILL_MAX, Number(frame.opacity ?? 1)) })), linear));
    // 拷贝里的 CSS 入场动画（描线、淡入）别从头再放（settle.ts）。
    settleCssAnimations(el);
    track(el.animate(o.replicaFade, linear));
  }
  const plate = o.backdrop.firstElementChild;
  if (plate instanceof HTMLElement) track(plate.animate(o.plate, linear));
  if (head) track(head.animate(o.head, linear));
  const parts = new Map<HTMLElement, Animation>();
  const leavingParts = new WeakSet<HTMLElement>();
  /* 内容各块的上浮：从淡入开始的那一刻起，按块错开（最多错开到第 6 块，后面的和第 6 块一起）。
     晚到的块（骨架换成内容）从此刻接着浮。只动独立的 translate，不碰形变用的 transform。 */
  const riseAt = o.duration * OPEN_AT;
  const rises: Animation[] = [];
  let risen = 0;
  const risePart = (part: HTMLElement) => {
    if (!o.rise || o.early?.(part) || reducedMotion()) return;
    const now = Number(main.currentTime ?? 0);
    const delay = Math.max(0, riseAt - now) + Math.min(risen, 5) * 25;
    const duration = Math.max(1, o.duration - now - delay);
    const { easing } = o;
    risen += 1;
    const rising = part.animate([{ translate: '0 28px' }, { translate: '0 0' }], { duration, easing, delay, fill: 'backwards' });
    rises.push(rising);
    pace(rising);
  };
  const fadePart = (part: HTMLElement) => {
    const animation = track(part.animate(o.early?.(part) ? o.head : o.body, linear));
    animation.currentTime = main.currentTime;
    if (main.playState === 'paused') animation.pause();
    pace(animation);
    parts.set(part, animation);
    risePart(part);
  };
  for (const part of body) fadePart(part);

  /*
   * 容器形变：每块内容绕整页那一屏的左上角（页面坐标）缩放，拷贝绕自己的左上角缩放；关键帧和窗口同一组进度、同一条曲线，
   * 逐帧对得上。终点换了（retarget）、版面变了（骨架换成内容）就跟着重算。
   * 变换原点写在行内样式上、不写进关键帧：关键帧里只要有一个合成器不认的属性（transform-origin），整段就退回主线程逐帧算。
   */
  const scaled: Array<{ animation: Animation; frames: () => Keyframe[]; place?: () => void }> = [];
  const origins = new Map<HTMLElement, string>();
  const originOf = (part: HTMLElement, x: number, y: number) => {
    if (!origins.has(part)) origins.set(part, part.style.transformOrigin);
    part.style.transformOrigin = `${r1(x)}px ${r1(y)}px`;
  };
  const placed = (of: (pose: WindowPose) => Placement) => () =>
    poses().map((pose, index) => {
      const { x, y, k } = of(pose);
      return { transform: `translate(${r1(x)}px, ${r1(y)}px) scale(${r4(k)})`, offset: WINDOW_OFFSETS[index] };
    });
  let full = o.full;
  let pin = contentPin(full);
  const focusFrames = focusFramesFor(o, start, () => to);
  const scalePart = (part: HTMLElement) => {
    const own = part.getBoundingClientRect();
    if (focusFrames && part.contains(o.focus!.el)) {
      const a = rectOf(o.focus!.el);
      originOf(part, a.left + a.width / 2 - own.left, a.top + a.height / 2 - own.top);
      scaled.push({ animation: track(part.animate(focusFrames(), timing)), frames: focusFrames });
      return;
    }
    // 在页面里的排版位置：此刻量一次，之后版面变了按 offset 的差挪。
    const host = page.getBoundingClientRect();
    const at = { x: own.left - host.left, y: own.top - host.top };
    const was = { x: part.offsetLeft, y: part.offsetTop };
    const place = () => originOf(part, pin.x - at.x - (part.offsetLeft - was.x), pin.y - at.y - (part.offsetTop - was.y));
    place();
    const of = placed((pose) => contentPlacement(pose, full));
    const animation = track(part.animate(of(), timing));
    animation.currentTime = main.currentTime;
    if (main.playState === 'paused') animation.pause();
    pace(animation);
    scaled.push({ animation, frames: of, place });
  };
  for (const part of [head, ...body]) if (part) scalePart(part);
  if (o.replica) {
    const { el, rect } = o.replica;
    const of = placed((pose) => replicaPlacement(pose, rect, o.scaleReplica !== false, o.opening));
    scaled.push({ animation: track(el.animate(of(), timing)), frames: of });
  }

  // 新页的内容晚一点长高（数据回来、骨架换成内容）：裁切的底边是相对页面算的，跟着换，时间轴不变。
  const resized = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
      if (disposed || main.playState === 'finished') return;
      box = { ...box, width: page.offsetWidth, height: page.offsetHeight };
      (main.effect as KeyframeEffect | null)?.setKeyframes(frames());
      for (const { place } of scaled) place?.();
    })
    : null;
  resized?.observe(page);
  // 骨架在形变途中换成了内容：新出来的块接着按同一段淡入走，不是一下全亮；正在离场的骨架
  // （shell.css 的 skeleton-out）从此刻的透明度淡掉——这里的淡入盖着它自己那条 CSS 淡出。
  const added = typeof MutationObserver === 'function'
    ? new MutationObserver((records) => {
      if (disposed || main.playState === 'finished') return;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || node === head || parts.has(node) || node.hasAttribute('data-morph-layer')) continue;
          scalePart(node);
          fadePart(node);
        }
      }
      for (const [part, animation] of parts) {
        if (leavingParts.has(part) || !/-leave-active(\s|$)/.test(part.className)) continue;
        leavingParts.add(part);
        const now = Number.parseFloat(getComputedStyle(part).opacity) || 0;
        animation.cancel();
        track(part.animate([{ opacity: now }, { opacity: 0 }], { duration: 320, easing: 'ease', fill: 'forwards' }));
      }
    })
    : null;
  added?.observe(page, { childList: true });

  const rebuild = () => {
    (main.effect as KeyframeEffect | null)?.setKeyframes(frames());
    for (const { animation, frames: of } of scaled) (animation.effect as KeyframeEffect | null)?.setKeyframes(of());
  };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    resized?.disconnect();
    added?.disconnect();
    for (const animation of anims) animation.cancel();
    o.backdrop.remove();
    for (const layer of layers) layer.remove();
    for (const [part, origin] of origins) part.style.transformOrigin = origin;
    page.style.overflow = overflow;
  };
  return {
    main,
    anims,
    hold: () => {
      holding = true;
      for (const animation of [...anims, ...rises]) pace(animation);
      return () => {
        if (!holding) return;
        holding = false;
        for (const animation of [...anims, ...rises]) animation.playbackRate = 1;
      };
    },
    snapshot: () => {
      const box = page.getBoundingClientRect();
      const content = opacityOf(head);
      const replica = opacityOf(o.replica?.el);
      const fill = opacityOf(fillEl);
      const plateNow = opacityOf(plate);
      const pageNow = opacityOf(page);
      return {
        window: visibleWindow(page),
        anchor: { x: box.left, y: box.top },
        content: Number.isFinite(content) ? content : 1,
        replica: Number.isFinite(replica) ? replica : 0,
        fill: Number.isFinite(fill) ? fill : 0,
        plate: Number.isFinite(plateNow) ? plateNow : 1,
        page: Number.isFinite(pageNow) ? pageNow : 1,
      };
    },
    pose: () => {
      const style = getComputedStyle(page);
      const matrix = style.transform && style.transform !== 'none' ? new DOMMatrixReadOnly(style.transform) : null;
      const anchor = { x: box.left + (matrix?.e ?? 0), y: box.top + (matrix?.f ?? 0) };
      const clip = style.clipPath.match(/^inset\((.*?)(?: round|\))/);
      const edges = clip?.[1].trim().split(/\s+/).map(Number.parseFloat) ?? [];
      const [top = 0, right = top, bottom = top, left = right] = edges.every(Number.isFinite) ? edges : [];
      return {
        anchor,
        rect: { left: anchor.x + left, top: anchor.y + top, width: Math.max(1, box.width - left - right), height: Math.max(1, box.height - top - bottom) },
      };
    },
    turn: () => {
      for (const animation of anims) {
        const rate = -(animation.playbackRate || 1);
        if (typeof animation.updatePlaybackRate === 'function') animation.updatePlaybackRate(rate);
        else animation.playbackRate = rate;
      }
    },
    retarget: (next) => {
      to = next;
      rebuild();
    },
    scrolled: (dy) => {
      const up = (pose: WindowPose): WindowPose => ({ ...pose, anchor: { ...pose.anchor, y: pose.anchor.y - dy } });
      box = { ...box, top: box.top - dy };
      to = up(to);
      full = up(full);
      pin = contentPin(full);
      for (const el of [o.backdrop, fillEl]) if (el) el.style.top = `${(Number.parseFloat(el.style.top) || 0) + dy}px`;
      for (const { place } of scaled) place?.();
      rebuild();
    },
    dispose,
  };
};
