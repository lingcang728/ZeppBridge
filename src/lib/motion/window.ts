/**
 * 卡片 ↔ 整页的「窗口」形变的几何（2026-10-03 起和设置卡叠同一种做法，见 composables/usePageMorph.ts）：
 *
 * - **从哪里来回哪里去**：窗口从那张卡的矩形长出来，收回时落回同一张卡的矩形，宽高比一路从卡变成页。
 * - **轻微的抛物线**：竖直方向先走、水平方向稍晚（关键帧中点竖直走了六成多、水平刚过一半），
 *   窗口的中心走的是一段弧，而不是直线平移。曲线先快后慢、没有回弹（ColorOS 17 录屏逐帧看过）。
 * - **窗口里是真的新页**，1:1 不缩放：页面的左上角跟着窗口从卡的左上角滑到原位，页头天然落在卡所在处，
 *   像设置大卡的卡头；卡的拷贝叠在上面跟着走、淡掉（lib/motion/replica.ts）。垫底和拷贝都是页面的子元素，
 *   一道裁切动画管三样（pageBackdrop）。
 *
 * **clip-path 的圆角在一段动画里必须是同一个值**（2026-10-01 在 Chrome / WebView2 154 上实测）：
 * inset() 的四边怎么变、关键帧有几个都能交给合成器，但只要 round 的半径在关键帧之间变了，整段动画就退回
 * 主线程——新页挂载占着主线程时窗口就停在原地、等主线程空了再一下跳过去。所以整段只用卡那一端的圆角；
 * 整页那一端（圆角 0）把裁切矩形往外多放一个圆角半径，圆弧落到板外面，四个角自然就方了，不用改半径。
 *
 * 逐帧改的只有 transform / clip-path（定圆角）/ opacity，见记忆「动效只动合成属性」。
 */

export interface WindowRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const r2 = (value: number) => Number(value.toFixed(2));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** `rect` 在 `frame` 上的 inset 裁切（纯函数，方便测）。`bleed`：矩形比板大时允许负的 inset（往板外伸）。 */
export function windowInset(rect: WindowRect, frame: WindowRect, radius: number, bleed = false): string {
  const clamp = (value: number) => (bleed ? value : Math.max(0, value));
  const top = clamp(rect.top - frame.top);
  const left = clamp(rect.left - frame.left);
  const right = clamp(frame.left + frame.width - (rect.left + rect.width));
  const bottom = clamp(frame.top + frame.height - (rect.top + rect.height));
  return `inset(${r2(top)}px ${r2(right)}px ${r2(bottom)}px ${r2(left)}px round ${r2(radius)}px)`;
}

/**
 * 整段形变用的那一个圆角：卡那一端的圆角（另一端是整页、圆角 0 时）；两端都是卡（设置的小卡 ↔ 大卡）时
 * 取小的那一端——形变落在小卡上时要严丝合缝地接上真卡，大卡那一端有交叉淡入盖着。纯函数，方便测。
 */
export function steadyRadius(from: WindowRect, fromRadius: number, to: WindowRect, toRadius: number): number {
  if (fromRadius <= 0) return Math.max(0, toRadius);
  if (toRadius <= 0) return fromRadius;
  return from.width * from.height <= to.width * to.height ? fromRadius : toRadius;
}

/** 带着裁切动画的元素此刻在屏幕上看得见的那个框（clip-path 的 inset 从它的布局框里扣掉）。 */
export function visibleWindow(el: HTMLElement): WindowRect {
  const box = el.getBoundingClientRect();
  const clip = getComputedStyle(el).clipPath.match(/^inset\((.*?) round/);
  const edges = clip?.[1].split(/\s+/).map(Number.parseFloat);
  if (!edges?.length || edges.some(value => !Number.isFinite(value))) return box;
  const top = edges[0], right = edges[1] ?? top, bottom = edges[2] ?? top, left = edges[3] ?? right;
  return { left: box.left + left, top: box.top + top, width: box.width - left - right, height: box.height - top - bottom };
}

/**
 * 来处有一截滚到了顶栏底下：只从露在顶栏下面的那截长出来、收回去（2026-11-13 用户录屏：履历页点开「最长连续」，
 * 弹窗第一帧整张卡画在顶栏「概览」胶囊上面）。整张都在顶栏底下时，从顶栏下沿一条 minH 高的边长出来。纯函数，方便测。
 */
export function belowLine(rect: WindowRect, line: number, minH = 24): WindowRect {
  if (rect.top >= line) return rect;
  const bottom = Math.max(rect.top + rect.height, line + minH);
  return { left: rect.left, top: line, width: rect.width, height: bottom - line };
}

/** 圆角为 0 的那一端：矩形往外多放一个圆角半径，圆弧落到板外，四个角就是方的。 */
export function bleedRect(rect: WindowRect, radius: number): WindowRect {
  return { left: rect.left - radius, top: rect.top - radius, width: rect.width + radius * 2, height: rect.height + radius * 2 };
}

/** 弧线的中点：竖直方向走得快一些（t 是中点处的整体进度）。纯函数，方便测。 */
export function arcMidpoint(from: WindowRect, to: WindowRect, t = 0.5, lead = 0.14): WindowRect {
  const tv = Math.min(1, t + lead);
  return {
    left: lerp(from.left, to.left, t),
    width: lerp(from.width, to.width, t),
    top: lerp(from.top, to.top, tv),
    height: lerp(from.height, to.height, tv),
  };
}

/** 形变的关键帧位置（缓动后的进度）：0.9 那一帧窗口已经长到九成多，之后才把圆弧推出板外。 */
export const WINDOW_OFFSETS = [0, 0.5, 0.9, 1] as const;

/** 那张卡的拷贝（带着祖先、身后的底和此刻的样子，和真卡一个像素都不差）：见 lib/motion/replica.ts。 */
export { cardReplica } from './replica';

/** 窗口形变的一个时刻：屏幕上看得见的矩形，以及页面（或卡拷贝）左上角此刻在屏幕上的位置。 */
export interface WindowPose {
  rect: WindowRect;
  anchor: { x: number; y: number };
}

/** WINDOW_OFFSETS 各关键帧上，水平 / 竖直方向各走了多少（竖直先走：弧线）。和 windowRects 一一对应。 */
const PROGRESS: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.5, 0.64], [0.94, 0.96], [1, 1]];

/**
 * 窗口在 WINDOW_OFFSETS 各关键帧上的矩形和锚点（纯函数，方便测）。矩形和锚点按同一组进度插值：
 * 页面、垫在它下面的底板、叠在上面的卡拷贝都用这一组，三层逐帧严丝合缝。
 */
export function windowPoses(from: WindowPose, to: WindowPose): WindowPose[] {
  return PROGRESS.map(([px, py]) => ({
    rect: {
      left: lerp(from.rect.left, to.rect.left, px),
      width: lerp(from.rect.width, to.rect.width, px),
      top: lerp(from.rect.top, to.rect.top, py),
      height: lerp(from.rect.height, to.rect.height, py),
    },
    anchor: { x: lerp(from.anchor.x, to.anchor.x, px), y: lerp(from.anchor.y, to.anchor.y, py) },
  }));
}

/**
 * 卡 ↔ 页的窗口：中间几帧比卡扁的，先从两边收到卡的宽高比（纯函数，方便测）。不收的话卡拷贝放得进窗口、两侧却空出两条，
 * 看着是卡外面又套了一个框。比卡高的不动：压扁成一条会太突然，拷贝钉在窗口顶上就好。两端原样。
 */
export function cardPoses(from: WindowPose, to: WindowPose, card: { width: number; height: number } | null): WindowPose[] {
  const poses = windowPoses(from, to);
  if (!card || card.height < 1) return poses;
  return poses.map((pose, index) => {
    if (index === 0 || index === poses.length - 1) return pose;
    const width = Math.min(pose.rect.width, (pose.rect.height * card.width) / card.height);
    return { ...pose, rect: { ...pose.rect, left: pose.rect.left + (pose.rect.width - width) / 2, width } };
  });
}

/** 窗口里的一层（页面内容、卡拷贝）某一刻相对页面左上角的位移和缩放。 */
export interface Placement { x: number; y: number; k: number }

/**
 * 容器形变里页面内容的位置（纯函数，方便测）：整页铺满时的那一屏（`full`）整个缩进窗口——左上角钉在窗口左上角、
 * 宽度等于窗口宽，左右两边一路都完整。缩放绕 `full` 的左上角（页面坐标，contentPin），位移补上窗口左上角的偏差，
 * 所以画面只看窗口的矩形，和页面自己此刻挪到哪无关：开到一半掉头、收到一半又点开都接得上。
 */
export const contentPin = (full: WindowPose) => ({ x: full.rect.left - full.anchor.x, y: full.rect.top - full.anchor.y });
export function contentPlacement(pose: WindowPose, full: WindowPose): Placement {
  const pin = contentPin(full);
  return {
    x: pose.rect.left - pose.anchor.x - pin.x,
    y: pose.rect.top - pose.anchor.y - pin.y,
    k: pose.rect.width / Math.max(1, full.rect.width),
  };
}

/**
 * 卡拷贝的位置（纯函数，方便测）：整张卡始终放得进窗口——缩放取宽、高两边里小的那个，窗口比卡扁时左右居中。
 * 只按宽缩放的话，窗口途中比卡扁，卡的下半截（圆环的下半圈）被裁掉，落地才露全。
 * `scale` 为 false（来处是一枚小按钮）保持原尺寸，钉在窗口左上角。
 */
export function replicaPlacement(pose: WindowPose, card: { width: number; height: number }, scale = true): Placement {
  const k = scale ? Math.min(pose.rect.width / Math.max(1, card.width), pose.rect.height / Math.max(1, card.height)) : 1;
  return {
    x: pose.rect.left - pose.anchor.x + (scale ? (pose.rect.width - card.width * k) / 2 : 0),
    y: pose.rect.top - pose.anchor.y,
    k,
  };
}

/**
 * 垫在形变中页面底下的底：页面本身是透明的，没有它，窗口里会透出正在退后的来处页。
 *
 * 它是**页面自己的子元素**（层次 -1），和页面内容、卡拷贝吃同一道 clip-path 动画。以前底板是另一块 fixed 的板、
 * 自己做一条一样的裁切动画：那条动画上不了合成器（2026-10-03 无头 Chrome 逐帧：页面已经滑出去一大截，
 * 板还停在卡上），新页挂载一占主线程它就停住——改前录屏里「一下变成整屏黑板」也是它。
 *
 * 范围是页面的盒子并上整个可视区（四边各多放一个圆角半径）：形变途中窗口始终落在它里面。
 * 底色分两层（2026-10-28：以前只有 --canvas，比卡深一截，卡拷贝淡完、内容还没来的那一段在深色主题下就是一块黑板）：
 * - 下层是卡的实色（--mat-card-solid）：窗口还小的时候它就是那张卡在长大；
 * - 上层（第一个子元素，pageFlight 的 plate 动画只动它的透明度）是 --canvas 加环境光，跟着窗口长成整页慢慢盖上来。
 *   环境光 --ambient 按 `glow`（应用骨架，即 .app-body::before 那一块）的大小和位置摆——光晕是按盒子大小算的，
 *   摆错了落地那一帧颜色会跳。
 */
export function pageBackdrop(page: HTMLElement, box: WindowRect, view: WindowRect, glow: WindowRect, radius: number): HTMLElement {
  const bleed = bleedRect(view, radius);
  const left = Math.min(0, bleed.left - box.left);
  const top = Math.min(0, bleed.top - box.top);
  const right = Math.max(box.width, bleed.left + bleed.width - box.left);
  const bottom = Math.max(box.height, bleed.top + bleed.height - box.top);
  const backdrop = document.createElement('div');
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.dataset.morphLayer = '';
  Object.assign(backdrop.style, {
    position: 'absolute',
    left: `${r2(left)}px`,
    top: `${r2(top)}px`,
    width: `${r2(right - left)}px`,
    height: `${r2(bottom - top)}px`,
    zIndex: '-1',
    pointerEvents: 'none',
    background: 'var(--mat-card-solid)',
  });
  const canvas = document.createElement('div');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', overflow: 'hidden', background: 'var(--canvas)' });
  const ambient = document.createElement('div');
  Object.assign(ambient.style, {
    position: 'absolute',
    left: `${r2(glow.left - box.left - left)}px`,
    top: `${r2(glow.top - box.top - top)}px`,
    width: `${r2(glow.width)}px`,
    height: `${r2(glow.height)}px`,
    background: 'var(--ambient)',
  });
  canvas.appendChild(ambient);
  backdrop.appendChild(canvas);
  page.appendChild(backdrop);
  return backdrop;
}
