/**
 * 列表三档缩放的动效（DOM 一侧）：捏合 / 托盘换档时，旧的先让开，新的再出来。
 * 旧排版冻成幽灵板，字先淡完，新排版的字才出现，两份字不同时看得见；中间不空，是因为两头都有的那枚标记
 * （睡眠的分期环和醒来的脸、运动的轨迹或实物图，`data-album-mark`）一路看得见，从旧位置飞到新位置。
 * 两头长得不一样的（月档的分期环 ↔ 年档的一格）走同一条路，路上旧的淡成新的。
 * 视口正中那一条记录前后都钉在同一高度（滚动跟着补）；整块只绕中线轻轻缩一点，不冲出卡片。
 * 逐帧只动 transform / opacity。
 */
import type { WindowRect } from '../motion/window';
import { OPEN_EASE, paced } from '../motion/timing';
import { lessMotion } from '../motion/lessMotion';

export const scroller = (): HTMLElement | null => document.getElementById('main-content');

/** 顶栏下沿（内容滚到这条线以上就被顶栏盖住了）。 */
export const headLine = (): number => {
  const main = scroller();
  if (!main) return 0;
  const head = main.querySelector<HTMLElement>(':scope > .shell-head');
  return head ? head.getBoundingClientRect().bottom : main.getBoundingClientRect().top;
};

/** 主滚动区里看得见的那一块（顶栏以下）。 */
export const viewportBox = (): WindowRect => {
  const main = scroller();
  const box = main?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight, bottom: window.innerHeight };
  const top = Math.max(box.top, headLine());
  return { left: box.left, top, width: box.width, height: Math.max(0, box.top + box.height - top) };
};

/* ---------- 幽灵板 ---------- */

export interface Ghost {
  el: HTMLElement;
  /** 内容滚了 `delta`（新 scrollTop − 旧 scrollTop）：板往下挪同样多，屏幕上不动。 */
  follow(delta: number): void;
  remove(): void;
}

/**
 * 把 `body` 此刻的样子冻成一张板，绝对定位在它原来的位置（同一个父元素里：祖先选择器、继承都还在）。
 * 只拷屏幕上（上下各多留一截）的那几条：屏幕外的条目和整块不在屏幕上的月份根本不拷，再按第一条留下的条目对齐。
 * 一千多条的列表拷整份，排版和样式重算要好几秒（降速 4× 实测）；先整份深拷再删屏外的，光克隆本身就是大头。
 * 所以边走边拷：含有单元的容器只做浅拷、逐个孩子往下走；单元在屏外就整棵跳过（连 rect 都不量它的子孙，
 * 免得逼着 content-visibility 跳过的月份排版）；不含单元的子树（卡头、图标）才整棵深拷。
 */
const FREEZE_UNITS = '[data-album-item], .album-card, .tile-month, .heat-year, .period-group';
export const freeze = (body: HTMLElement): Ghost => {
  const view = viewportBox();
  let keep: { original: HTMLElement; copy: HTMLElement } | null = null;
  const onScreen = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.bottom > view.top - 240 && r.top < view.top + view.height + 240;
  };
  const cloneVisible = (el: Element): Element | null => {
    const unit = el.matches(FREEZE_UNITS);
    if (unit && !onScreen(el)) return null;
    if (!el.querySelector(FREEZE_UNITS)) {
      const whole = el.cloneNode(true) as Element;
      if (!keep && unit && el.matches('[data-album-item]') && el instanceof HTMLElement) keep = { original: el, copy: whole as HTMLElement };
      return whole;
    }
    const shell = el.cloneNode(false) as Element;
    if (!keep && unit && el.matches('[data-album-item]') && el instanceof HTMLElement) keep = { original: el, copy: shell as HTMLElement };
    for (const child of el.childNodes) {
      if (child instanceof Element) {
        const next = cloneVisible(child);
        if (next) shell.appendChild(next);
      } else {
        shell.appendChild(child.cloneNode(false));
      }
    }
    return shell;
  };
  const copy = (cloneVisible(body) ?? body.cloneNode(false)) as HTMLElement;
  // 板上的拷贝不能再被当成真的：锚点、滚动目标、年份滚动条都靠这些属性找元素。
  const MARKS = ['data-album-body', 'data-album-item', 'data-album-id', 'data-album-day', 'data-album-month', 'data-timeline', 'data-period', 'data-period-group', 'data-index'];
  [copy, ...copy.querySelectorAll<HTMLElement>(MARKS.map((m) => `[${m}]`).join(','))].forEach((el) => MARKS.forEach((m) => el.removeAttribute(m)));
  copy.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  copy.dataset.albumGhost = '';
  let top = body.offsetTop;
  Object.assign(copy.style, {
    position: 'absolute', left: `${body.offsetLeft}px`, top: `${top}px`, width: `${body.offsetWidth}px`, margin: '0',
    pointerEvents: 'none', zIndex: '0', transform: body.style.transform, transformOrigin: body.style.transformOrigin,
  } satisfies Partial<CSSStyleDeclaration>);
  body.parentElement?.appendChild(copy);
  // 前面那些条目去掉以后，留下的第一条往上挪了：整块板往下补回去，屏幕上每一条都还在原处。
  const kept = keep as { original: HTMLElement; copy: HTMLElement } | null;
  if (kept) {
    top += kept.original.getBoundingClientRect().top - kept.copy.getBoundingClientRect().top;
    copy.style.top = `${top}px`;
  }
  return {
    el: copy,
    follow(delta) { top += delta; copy.style.top = `${top}px`; },
    remove() { copy.getAnimations().forEach((a) => a.cancel()); copy.remove(); },
  };
};

/** 元素在滚动区内容里的版面高度（offsetTop 一路加上去，不含 transform）。 */
const layoutTop = (el: HTMLElement, root: HTMLElement): number => {
  let y = 0;
  for (let node: HTMLElement | null = el; node && node !== root && root.contains(node); node = node.offsetParent as HTMLElement | null) y += node.offsetTop;
  return y;
};

export const ZOOM_MS = paced(420);

/** 旧字让完、新字开始出来的那一刻，和新字全亮的那一刻（线性时间）。 */
const SWAP_AT = 0.36;
const SWAP_END = 0.78;
/** 换档时整块缩放多少：往粗旧的缩一点、新的从大一点落定，往细反过来。 */
const DRIFT = 0.05;

/** 跟着换档一起进出、但不在列表里的块（睡眠日档上面那条睡前因素）。 */
const extrasOf = (body: HTMLElement) => [...(body.parentElement?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-album-extra'));

const onView = (r: DOMRect, view: WindowRect) => r.width > 0 && r.bottom > view.top && r.top < view.top + view.height;

/** 屏幕上看得见的标记：记录 id → 元素。 */
const marksIn = (body: HTMLElement) => {
  const view = viewportBox();
  const out = new Map<string, { el: HTMLElement | SVGElement; rect: DOMRect }>();
  // 不在屏幕上的月份、年份、行不往里量：它们本来不排版（content-visibility），量一枚就逼着排一次，
  // 几百晚的列表来回排几百次，换档那一下就停住两秒。
  const blocks = new Map<Element, boolean>();
  const blockOn = (block: Element) => { let on = blocks.get(block); if (on === undefined) { on = onView(block.getBoundingClientRect(), view); blocks.set(block, on); } return on; };
  body.querySelectorAll<HTMLElement | SVGElement>('[data-album-mark]').forEach((el) => {
    const id = el.dataset.albumMark;
    const block = el.closest('.tile-month, .heat-year');
    if (!id || (block && !blockOn(block))) return;
    const row = el.closest('[data-album-item]');
    if (row && row !== el && !blockOn(row)) return;
    const rect = el.getBoundingClientRect();
    if (onView(rect, view)) out.set(id, { el, rect });
  });
  return out;
};

/** 把一枚标记拷到飞行层：离开原来的父级，靠继承来的颜色和大小要写死在自己身上。 */
const markCopy = (el: HTMLElement | SVGElement, rect: DOMRect, origin: DOMRect) => {
  const copy = el.cloneNode(true) as HTMLElement | SVGElement;
  copy.removeAttribute('data-album-mark');
  if (el instanceof HTMLElement) copy.style.background = getComputedStyle(el).background;
  Object.assign(copy.style, { position: 'absolute', margin: '0', left: `${rect.left - origin.left}px`, top: `${rect.top - origin.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  return copy;
};

/**
 * 换一档密度：`swap` 换排版（Vue 渲染完再返回），`find` 在新排版里找回指针下那一条。
 */
export interface ZoomSwapOptions {
  /** 往粗（日 → 月 → 年）是 1，往细是 -1：锚点两头对不上时（运动的月 ↔ 年履历）按方向给一个默认的缩放比，照样就地变密 / 变疏。 */
  dir?: 1 | -1;
  /** 新排版里锚点那一条要落到的屏幕高度（它的上沿）。不给就钉在原来的高度（中线对中线）。 */
  pinTop?: (target: HTMLElement) => number;
}

export async function zoomSwap(body: HTMLElement, anchor: HTMLElement | null, swap: () => Promise<void>, find: () => HTMLElement | null, body2: () => HTMLElement | null, options: ZoomSwapOptions = {}): Promise<void> {
  if (lessMotion()) { await swap(); return; }
  const main = scroller();
  const before = main?.scrollTop ?? 0;
  const old = anchor?.getBoundingClientRect() ?? null;
  const oldMarks = marksIn(body);
  const ghost = freeze(body);
  const stage = body.parentElement;
  const leaving = extrasOf(body).map((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('data-album-extra');
    copy.setAttribute('aria-hidden', 'true');
    copy.inert = true;
    Object.assign(copy.style, { position: 'absolute', left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, margin: '0', pointerEvents: 'none' });
    stage?.appendChild(copy);
    return { copy, top: el.offsetTop };
  });
  /** 标记飞行层：和幽灵板一样跟着滚动补位，屏幕上不动。 */
  const sky = document.createElement('div');
  sky.setAttribute('aria-hidden', 'true');
  sky.inert = true;
  Object.assign(sky.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0', pointerEvents: 'none', zIndex: '2' });
  let skyTop = 0;
  body.style.removeProperty('transform');
  body.style.removeProperty('transform-origin');
  await swap();
  const next = body2();
  const target = find();
  if (!next) { ghost.remove(); leaving.forEach(({ copy }) => copy.remove()); return; }
  let followed = before;
  const keepGhost = () => {
    const top = main?.scrollTop ?? 0;
    const delta = top - followed;
    if (!delta) return;
    ghost.follow(delta);
    skyTop += delta;
    sky.style.top = `${skyTop}px`;
    leaving.forEach((item) => { item.top += delta; item.copy.style.top = `${item.top}px`; });
    followed = top;
  };
  // 没给落点的（月 ↔ 年）钉在原来的高度：中线对中线。
  const middle = old ? (el: HTMLElement) => old.top + old.height / 2 - el.getBoundingClientRect().height / 2 : null;
  const pinTop = options.pinTop ?? middle;
  if (target && main && pinTop) {
    // 新排版里没画过的行按 content-visibility 的估计高度占位，滚过去以后它们才按真高度排开，那一条又被往下推一截。
    // 新画面先藏着（动画本来就从透明起），等一两帧排稳了再钉一次，钉准了才起飞；幽灵板一直跟着滚动留在原处。
    next.style.opacity = '0';
    for (let round = 0; round < 4; round += 1) {
      const delta = target.getBoundingClientRect().top - pinTop(target);
      if (round > 0 && Math.abs(delta) < 1) break;
      main.scrollTop += delta;
      keepGhost();
      await new Promise((resolve) => { requestAnimationFrame(resolve); });
    }
    next.style.removeProperty('opacity');
  }
  keepGhost();
  const timing = { duration: ZOOM_MS, easing: OPEN_EASE };
  const anims: Animation[] = [];

  // 两头都看得见的标记：新的那枚拷一份，从旧位置飞到新位置；真的那枚先藏着，落地再亮。
  const landing: (HTMLElement | SVGElement)[] = [];
  if (stage && oldMarks.size) {
    const origin = stage.getBoundingClientRect();
    // 拷贝和飞行先攒着，量完再一起插进去，不一边量一边改版面。
    const flights: { copy: HTMLElement | SVGElement; frames: Keyframe[] }[] = [];
    marksIn(next).forEach(({ el, rect }, id) => {
      const from = oldMarks.get(id)?.rect;
      if (!from) return;
      const left = ghost.el.querySelector<HTMLElement | SVGElement>(`[data-album-mark="${CSS.escape(id)}"]`);
      const scale = Math.min(from.width / rect.width, from.height / rect.height);
      const dx = from.left + from.width / 2 - (rect.left + rect.width / 2);
      const dy = from.top + from.height / 2 - (rect.top + rect.height / 2);
      const start = `translate(${dx}px, ${dy}px)`;
      const turns = Boolean(left && left.tagName !== el.tagName);
      if (left && turns) {
        flights.push({ copy: markCopy(left, from, origin), frames: [
          { transform: 'translate(0px, 0px) scale(1)', opacity: 1 }, { opacity: 1, offset: 0.2 }, { opacity: 0, offset: 0.75 },
          { transform: `translate(${-dx}px, ${-dy}px) scale(${1 / scale})`, opacity: 0 }] });
      }
      flights.push({ copy: markCopy(el, rect, origin), frames: turns
        ? [{ transform: `${start} scale(${scale})`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'translate(0px, 0px) scale(1)', opacity: 1 }]
        : [{ transform: `${start} scale(${scale})` }, { transform: 'translate(0px, 0px) scale(1)' }] });
      landing.push(el);
      left?.style.setProperty('visibility', 'hidden');
    });
    landing.forEach((el) => el.style.setProperty('visibility', 'hidden'));
    skyTop = 0;
    sky.style.top = '0px';
    sky.append(...flights.map((f) => f.copy));
    stage.appendChild(sky);
    flights.forEach((f) => anims.push(f.copy.animate(f.frames, { ...timing, fill: 'both' })));
  }

  const view = viewportBox();
  const center = view.top + view.height / 2;
  const dir = options.dir ?? 1;
  const pivot = (el: HTMLElement) => { const box = el.getBoundingClientRect(); el.style.transformOrigin = `${el.offsetWidth / 2}px ${center - box.top}px`; };
  const s0 = Number(ghost.el.style.transform.match(/scale\(([\d.]+)\)/)?.[1] ?? 1);
  if (s0 === 1) pivot(ghost.el);
  pivot(next);
  anims.push(
    ghost.el.animate([{ transform: `scale(${s0})` }, { transform: `scale(${s0 * (1 - dir * DRIFT)})` }], { ...timing, fill: 'forwards' }),
    next.animate([{ transform: `scale(${1 + dir * DRIFT})` }, { transform: 'scale(1)' }], timing),
  );
  // 旧字先淡完，卡底留着；新的一层连字带底接上来，旧卡底同时退掉。
  const linear = { duration: ZOOM_MS, easing: 'linear', fill: 'both' as const };
  const leave: Keyframe[] = [{ opacity: 1 }, { opacity: 0, offset: SWAP_AT }, { opacity: 0 }];
  const enter: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: SWAP_AT }, { opacity: 1, offset: SWAP_END }, { opacity: 1 }];
  [...ghost.el.children, ...leaving.map((item) => item.copy)].forEach((el) => anims.push(el.animate(leave, linear)));
  anims.push(ghost.el.animate([{ opacity: 1 }, { opacity: 1, offset: SWAP_AT }, { opacity: 0, offset: SWAP_END }, { opacity: 0 }], linear));
  const entering = [next, ...extrasOf(next)].map((el) => el.animate(enter, { ...linear, fill: 'backwards' }));
  anims.push(...entering);
  // 新画面一开始是缩小的，原先屏幕外、没画过的行 / 月份这时进了视口，按真高度排开（content-visibility 的估计高度不准），
  // 锚点那一条在版面里被往下推。每帧按它的版面位置（不含变换）补滚动，它就一直停在要落的地方，落地不再差一截。
  let tracking = Boolean(target && main);
  let laid = target && main ? layoutTop(target, main) : 0;
  const track = () => {
    if (!tracking || !target || !main) return;
    const now = layoutTop(target, main);
    if (Math.abs(now - laid) >= 0.5) { main.scrollTop += now - laid; keepGhost(); laid = now; }
    requestAnimationFrame(track);
  };
  requestAnimationFrame(track);
  await Promise.allSettled(anims.map((a) => a.finished));
  tracking = false;
  track();
  landing.forEach((el) => el.style.removeProperty('visibility'));
  sky.remove();
  leaving.forEach(({ copy }) => copy.remove());
  ghost.remove();
  next.style.removeProperty('transform-origin');
}
