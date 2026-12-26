/**
 * 台前调度的窗口飞行（2026-11-13）：每张卡只动它自己这一个元素（FLIP，见记忆 page-morph-one-element）。
 *
 * 位置由 Vue 写在行内 transform 上（layout.ts 的 transformOf）。换位置时：
 *   1. 改之前拍一张快照（snapshotOf）：此刻画出来的样子——计算样式的 transform（飞到一半就是半路的值）、
 *      拖动时临时加的 translate / scale 属性、排版尺寸、透明度，以及（卡是平的时候）此刻露出来的矩形；
 *   2. Vue 写上新位置后从快照飞到新位置（flyFrom）。
 *
 * 外框（材质、内描边）画在窗口的 ::before 上，投影在 ::after 上，内容在 .window-body 里（StageWindow.css）。两种飞法：
 * - 外框飞行（起点终点都是平的：舞台内换位 / 换大小、平铺 ↔ 舞台）：窗口直接排到新位置，外框临时撑到途经范围的
 *   外接矩形，可见部分用 clip-path inset 从旧矩形插到新矩形（圆角恒定，不缩放）；投影层非等比缩放跟着走（软阴影看不出）；
 *   内容层只等比缩放（旧宽 / 新宽 → 1），底部裁到和外框一样高。2026-11-13 用户：小↔大卡切换变形、盖住别的卡——
 *   曾把整扇窗按宽等比缩放回旧盒子再底部裁切，途中卡比两个槽都高，压到第三张卡。
 *   WAAPI 里几层只能各自插值，曲线由逐帧采样的关键帧带（线性时间、按缓动取值），每一帧几层严丝合缝。
 * - 只动一层（侧栏 ↔ 舞台下面那片）：两头排版的宽高一样，只有整扇窗的 transform 和它自己的 clip-path 在动，
 *   全在合成器上，十张卡一起飞主线程也没有活。
 * - 整窗飞行（其余有一头是斜着的缩略卡、画中画）：整扇窗等比缩放（缩略卡本来就是真卡缩小），高度差交给内容层和外框的
 *   底部裁切，新盒子比旧的矮就先用 --fly-h 临时撑高，落地再撤。宽高比差得再多也不非等比（曾把字和图拉扁到 1.7 倍）。
 * 飞到一半又换：快照读的是半路的值，从那儿接着飞，不跳回起点（记忆 motion-preferences：打断就原路折返）。
 * 只动 transform / opacity / clip-path（记忆 animation-compositor-only）。少动效：直接到位。
 *
 * 一批卡一起飞时（换排法、换档）别读一张写一张（2026-11-14 实测：「全部卡片」⇄ 舞台一次 85 ms 长任务，
 * 十张卡每张都逼浏览器把整块画布重算一遍样式和排版）：调用方先给所有卡拍快照、再一起 stopFlight，
 * 飞的时候把排版尺寸和圆角传进来（FlySize），flyFrom 就不再读 DOM。
 */
import { lessMotion } from './lessMotion';
import { quietGlass } from './quietGlass';
import { OPEN_EASE, paced } from './timing';
import { easeOf, lerpBox, sameBox, unionBox, type Box } from '../stage/flightRect';

export const STAGE_MS = paced(400);
/** 拖动松手落位：带一点过冲，回收的动作看得出来（2026-11-13 用户：松开后的回收动作不明显）。 */
export const SETTLE_EASE = 'cubic-bezier(.3, 1.22, .4, 1)';

/** h 是此刻露出来的高（排版高减去底部裁切）；rect = 卡是平的时候此刻露出来的矩形（画布坐标）。 */
export interface Snapshot {
  /** 窗口的排版高、此刻底下裁掉多少（侧栏里只露上半截的缩略卡）。 */
  full: number; cut: number;
  matrix: string; tx: number; ty: number; k: number; w: number; h: number; opacity: number; rect: Box | null;
  /** 没在飞、没被拖时，Vue 写在行内的那串 transform（layout.ts 的 transformOf 拼的）：此刻画出来的就是它。 */
  inline: string | null;
  /** 正沿着侧栏那条空道升降：侧栏里的那串 transform，和此刻离它多远（已经落到下面那片就是 null）。 */
  rail?: { strip: string; dy: number | null };
}

interface FrameFlight { a: Box; b: Box; start: number; duration: number; ease: (t: number) => number }
/** 落点的排版尺寸和窗口圆角（调用方已知：layout 的 Placement、同一个 token）；不给就读 DOM。 */
export interface FlySize { w: number; h: number; radius: number }
/** 只动一层的那种飞行：起止两串 transform、起止裁切，半路掉头时从这里算此刻的样子。 */
interface PlainFlight { a: string; b: string; cutA: number; cutB: number; start: number; duration: number; ease: (t: number) => number }
interface Flight { animations: Animation[]; frame?: FrameFlight; plain?: PlainFlight; rail?: string }
const running = new WeakMap<HTMLElement, Flight>();
const FRAME_VARS = ['--fly-h', '--fl-t', '--fl-r', '--fl-b', '--fl-l', '--fl-ab'];

const bodyOf = (el: HTMLElement) => el.querySelector<HTMLElement>(':scope > .window-body');
const numbers = (text: string) => text.trim().split(/\s+/).map((v) => parseFloat(v) || 0);
const px = (n: number) => `${Math.round(n * 10) / 10}px`;
/** 底下裁掉 `cut`，其余三边放开，投影照样露出来。 */
export const cutFrame = (cut: number) => `inset(-80px -80px ${px(cut || -80)} -80px)`;
const cutOf = (el: HTMLElement) => Math.max(0, parseFloat(el.style.getPropertyValue('--cut')) || 0);
const radiusOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;

/** 内容层此刻的底部裁切（飞到一半时是动画里的值）。 */
const clipBottom = (el: HTMLElement): number => {
  const body = bodyOf(el);
  const m = body ? getComputedStyle(body).clipPath.match(/^inset\(([^)]*?)(?: round|\))/) : null;
  if (!m) return 0;
  const edges = numbers(m[1]);
  return edges[2] ?? edges[0] ?? 0;
};

/** transform 把 (x, y) 投到哪（带透视除法）。 */
const project = (m: DOMMatrix, x: number, y: number) => {
  const p = m.transformPoint(new DOMPoint(x, y, 0, 1));
  return { x: p.x / (p.w || 1), y: p.y / (p.w || 1) };
};
/** 这个 transform 下 w × h 的盒子是不是平的（没斜、没缩放）：是就给出它的左上角。 */
const flatOrigin = (transform: string, w: number, h: number, allowScale = false): { x: number; y: number; k: number } | null => {
  let m: DOMMatrix;
  try { m = transform && transform !== 'none' ? new DOMMatrix(transform) : new DOMMatrix(); } catch { return null; }
  const o = project(m, 0, 0);
  const r = project(m, w, 0);
  const d = project(m, 0, h);
  const k = (r.x - o.x) / Math.max(1, w);
  const flat = Math.abs(r.y - o.y) < 0.5 && Math.abs(d.x - o.x) < 0.5 && Math.abs((d.y - o.y) - k * h) < 0.5 * Math.max(1, k);
  if (!flat || (!allowScale && Math.abs(k - 1) > 0.002)) return null;
  return { ...o, k };
};

const frameRectNow = (f: FrameFlight): Box => lerpBox(f.a, f.b, f.ease(Math.min(1, Math.max(0, (performance.now() - f.start) / f.duration))));

export const snapshotOf = (el: HTMLElement): Snapshot => {
  const style = getComputedStyle(el);
  // 读计算值：拖动时临时加的位移缩放、飞到一半的 transform 都在里面。
  const [tx = 0, ty = 0] = style.translate && style.translate !== 'none' ? numbers(style.translate) : [];
  const k = style.scale && style.scale !== 'none' ? parseFloat(style.scale) || 1 : 1;
  const flight = running.get(el);
  const plain = flight?.plain;
  const p = plain ? plain.ease(Math.min(1, Math.max(0, (performance.now() - plain.start) / plain.duration))) : 0;
  const full = el.offsetHeight;
  const cut = plain ? plain.cutA + (plain.cutB - plain.cutA) * p : flight ? 0 : cutOf(el);
  const h = Math.max(1, full - clipBottom(el) - cut);
  let rect: Box | null = null;
  if (flight?.frame) rect = frameRectNow(flight.frame);
  else {
    const o = flatOrigin(style.transform, el.offsetWidth, h, true);
    if (o) rect = { x: tx + k * o.x, y: ty + k * o.y, w: k * o.k * el.offsetWidth, h: k * o.k * h };
  }
  const still = !flight && tx === 0 && ty === 0 && k === 1;
  const inline = still ? el.style.transform : plain ? between(plain.a, plain.b, p) : flight ? null : withDrag(el.style.transform, tx, ty, k);
  let rail: Snapshot['rail'];
  if (flight?.rail) {
    const at = style.transform === 'none' || flatOrigin(style.transform, el.offsetWidth, h) ? null : project(new DOMMatrix(style.transform), 0, 0).y - project(new DOMMatrix(flight.rail), 0, 0).y;
    rail = { strip: flight.rail, dy: at };
  }
  return { rail, full, cut, matrix: style.transform === 'none' ? '' : style.transform, tx, ty, k, w: el.offsetWidth, h, opacity: Number(style.opacity), rect, inline };
};

/** transformOf 拼出来的那种：translate · perspective · rotateY · translate · scale。 */
const STRUCTURED = /^translate\(([-\d.]+)px, ([-\d.]+)px\) perspective\(([\d.]+)px\) rotateY\(([-\d.]+)deg\) translate\(0px, ([-\d.]+)px\) scale\(([\d.e-]+)\)$/;
/**
 * 拖着的卡（拖动时加的 translate / scale 独立属性，窗口 transform-origin 是 0 0）折回同一串函数。
 * 只对不斜的卡（rotateY(0)，舞台上的卡）成立：平面上 perspective 和 rotateY(0) 不起作用，
 * translate(tx, ty) scale(k) translate(X, Y) … translate(0, h) scale(s) = translate(tx + kX, ty + kY) … translate(0, kh) scale(ks)。
 * 2026-11-17（用户录屏「卡片从舞台飞出变成正常卡片的时候依旧会卡顿」）：以前拖着松手时起点拼不成这串，
 * 退回矩阵分解插值——飞回侧栏途中透视被放大，卡忽大忽斜，看起来是一顿。
 */
/** 两串同样的函数中间 `p` 处的样子：和浏览器逐个函数插值一致。 */
const between = (a: string, b: string, p: number): string | null => {
  const from = a.match(STRUCTURED), to = b.match(STRUCTURED);
  if (!from || !to) return null;
  const n = (i: number, digits = 100) => Math.round((parseFloat(from[i]) + (parseFloat(to[i]) - parseFloat(from[i])) * p) * digits) / digits;
  const deep = 1 / (1 / parseFloat(from[3]) + (1 / parseFloat(to[3]) - 1 / parseFloat(from[3])) * p);
  return `translate(${n(1)}px, ${n(2)}px) perspective(${Math.round(deep * 100) / 100}px) rotateY(${n(4)}deg) translate(0px, ${n(5)}px) scale(${n(6, 10000)})`;
};
const withDrag = (inline: string, tx: number, ty: number, k: number): string | null => {
  const a = inline.match(STRUCTURED);
  if (!a || parseFloat(a[4]) !== 0) return null;
  const r = (n: number) => Math.round(n * 100) / 100;
  return `translate(${r(tx + k * parseFloat(a[1]))}px, ${r(ty + k * parseFloat(a[2]))}px) perspective(${a[3]}px) rotateY(0deg) translate(0px, ${r(k * parseFloat(a[5]))}px) scale(${Math.round(k * parseFloat(a[6]) * 10000) / 10000})`;
};
/**
 * 起点也拼成和终点同一串函数（缩放乘上旧宽 / 新宽），浏览器就逐个函数插值：卡一边缩小一边斜过去。
 * 函数串不同时浏览器退回矩阵分解插值，半路透视被放大——2026-11-13 慢放里卡飞回侧栏途中字比原来大一倍、斜得夸张。
 */
const structuredStart = (inline: string | null, end: string, sx: number): string | null => {
  const a = inline?.match(STRUCTURED);
  if (!a || !STRUCTURED.test(end)) return null;
  const s = Math.round(parseFloat(a[6]) * sx * 10000) / 10000;
  return `translate(${a[1]}px, ${a[2]}px) perspective(${a[3]}px) rotateY(${a[4]}deg) translate(0px, ${a[5]}px) scale(${s})`;
};

/** 快照里这张卡此刻的上边和高（斜着的卡没有 rect，从那串 transform 里取）。 */
export const shotSpan = (shot: Snapshot): { y: number; h: number } | null => {
  if (shot.rect) return shot.rect;
  const m = shot.inline?.match(STRUCTURED);
  return m ? { y: parseFloat(m[2]) + parseFloat(m[5]), h: shot.h * parseFloat(m[6]) } : null;
};

/** 起点往上 / 往下挪 `dy`：远在屏幕外的卡从屏幕边上起飞，不从整页之外飞过来。 */
export const shiftSnapshot = (shot: Snapshot, dy: number): Snapshot => ({
  ...shot,
  ty: shot.ty + dy,
  rect: shot.rect && { ...shot.rect, y: shot.rect.y + dy },
  inline: shot.inline?.replace(/^translate\(([-\d.]+)px, ([-\d.]+)px\)/, (_, x: string, y: string) => `translate(${x}px, ${Math.round((parseFloat(y) + dy) * 100) / 100}px)`) ?? null,
});

/** 停掉正在飞的那一段（先拍快照再停，快照里是半路的值），撤掉临时撑高和外框的临时范围。 */
export const stopFlight = (el: HTMLElement): void => {
  for (const animation of running.get(el)?.animations ?? []) animation.cancel();
  running.delete(el);
  for (const name of FRAME_VARS) el.style.removeProperty(name);
  el.classList.remove('is-flying', 'is-gliding');
};
export const isFlying = (el: HTMLElement): boolean => running.has(el);

/** 拖动时临时的位移 / 缩放（不经过 Vue，松手前一直是它们在动）。 */
export const dragTo = (el: HTMLElement, tx: number, ty: number, k = 1): void => {
  el.style.translate = `${Math.round(tx * 10) / 10}px ${Math.round(ty * 10) / 10}px`;
  el.style.scale = k === 1 ? '' : String(Math.round(k * 10000) / 10000);
};
/** 撤掉拖动时临时加的位移缩放（不飞，直接回到 transform 写的位置）。 */
export const clearDrag = (el: HTMLElement): void => {
  el.style.translate = '';
  el.style.scale = '';
};

const finishWith = (el: HTMLElement, flight: Flight, last: Animation) => {
  running.set(el, flight);
  const done = () => {
    if (running.get(el) !== flight) return;
    running.delete(el);
    for (const name of FRAME_VARS) el.style.removeProperty(name);
    el.classList.remove('is-flying', 'is-gliding');
  };
  // finish 事件和 finished promise 都接：途中改了播放速率（DevTools 慢放、CDP）时 promise 会被换掉、旧的永不兑现，
  // 外框就卡在撑大的范围上（整块空白板）。
  last.addEventListener('finish', done, { once: true });
  last.finished.then(done, () => {});
};

/** 写完样式、待起飞：调用它才建动画（建动画要读样式，先把一批卡的写全做完再一起读）。 */
type Launch = () => void;

/** 外框飞行：窗口已经排在 B，外框 / 投影 / 内容各自从 A 插到 B。 */
const frameFlight = (el: HTMLElement, a: Box, b: Box, easing: string, fromOpacity: number, size: FlySize): Launch => {
  const body = bodyOf(el);
  const W = Math.max(1, size.w);
  const H = Math.max(1, size.h);
  const settle = easing !== OPEN_EASE;
  const duration = settle ? Math.round(STAGE_MS * 1.15) : STAGE_MS;
  const ease = easeOf(easing);
  const STEPS = 16;
  const boxes = Array.from({ length: STEPS + 1 }, (_, i) => {
    const r = lerpBox(a, b, ease(i / STEPS));
    return { x: r.x - b.x, y: r.y - b.y, w: r.w, h: r.h };
  });
  // 内容层等比缩放 s = w / W，要露出 h 就得有 h / s 那么高：不够就临时撑高窗口。
  const flyH = Math.max(H, ...boxes.map((r) => r.h / (r.w / W)));
  if (flyH > H + 0.5) el.style.setProperty('--fly-h', px(flyH));
  const hull = unionBox([...boxes, { x: 0, y: 0, w: W, h: H }]);
  el.style.setProperty('--fl-t', px(hull.y));
  el.style.setProperty('--fl-l', px(hull.x));
  el.style.setProperty('--fl-r', px(W - (hull.x + hull.w)));
  el.style.setProperty('--fl-b', px(flyH - (hull.y + hull.h)));
  el.style.setProperty('--fl-ab', px(flyH - H));
  el.classList.add('is-flying');
  return () => {
    const R = size.radius;
    const timing: KeyframeAnimationOptions = { duration, easing: 'linear' };
    const animations: Animation[] = [];
    const offset = (i: number) => i / STEPS;
    animations.push(el.animate(boxes.map((r, i) => ({
      offset: offset(i),
      clipPath: `inset(${px(r.y - hull.y)} ${px(hull.x + hull.w - (r.x + r.w))} ${px(hull.y + hull.h - (r.y + r.h))} ${px(r.x - hull.x)} round ${px(R)})`,
    })), { ...timing, pseudoElement: '::before' }));
    animations.push(el.animate(boxes.map((r, i) => ({
      offset: offset(i),
      transform: `translate(${px(r.x)}, ${px(r.y)}) scale(${(r.w / W).toFixed(4)}, ${(r.h / H).toFixed(4)})`,
    })), { ...timing, pseudoElement: '::after' }));
    if (body) {
      animations.push(body.animate(boxes.map((r, i) => {
        const s = r.w / W;
        return {
          offset: offset(i),
          transform: `translate(${px(r.x)}, ${px(r.y)}) scale(${s.toFixed(4)})`,
          clipPath: `inset(0px 0px ${px(Math.max(0, flyH - r.h / s))} 0px round ${px(R)})`,
        };
      }), timing));
    }
    const opacity = Number(el.style.opacity || 1);
    if (Math.abs(fromOpacity - opacity) > 0.001) animations.push(el.animate([{ opacity: fromOpacity }, { opacity }], { duration, easing: OPEN_EASE }));
    const flight: Flight = { animations, frame: { a, b, start: performance.now(), duration, ease } };
    finishWith(el, flight, animations[0]);
  };
};

/** 一张卡起飞前的全部写操作；返回建动画的那一步（不用飞时返回 null）。 */
const prepare = (el: HTMLElement, from: Snapshot, easing: string, known?: FlySize): Launch | null => {
  stopFlight(el);
  clearDrag(el);
  if (lessMotion()) return null;
  const cut = cutOf(el);
  const size = known ?? { w: el.offsetWidth, h: el.offsetHeight - cut, radius: radiusOf(el) };
  const W = Math.max(1, size.w);
  const H = Math.max(1, size.h);
  const target = flatOrigin(el.style.transform, W, H);
  if (from.rect && target) {
    const b = { x: target.x, y: target.y, w: W, h: H };
    if (sameBox(from.rect, b) && Math.abs(from.opacity - Number(el.style.opacity || 1)) < 0.001) return null;
    return frameFlight(el, from.rect, b, easing, from.opacity, size);
  }
  const settle = easing !== OPEN_EASE;
  const end = el.style.transform || 'none';
  // 两头排版的宽高一样：只动整扇窗这一层。
  if (Math.abs(from.w - W) < 1 && Math.abs(from.full - H - cut) < 1.5 && from.inline && STRUCTURED.test(from.inline) && STRUCTURED.test(end)) {
    const a = from.inline;
    const timing: KeyframeAnimationOptions = { duration: settle ? Math.round(STAGE_MS * 1.15) : STAGE_MS, easing };
    const soft: KeyframeAnimationOptions = { ...timing, easing: OPEN_EASE };
    el.classList.add('is-flying', 'is-gliding');
    return () => {
      const main = el.animate([{ transform: a }, { transform: end }], timing);
      const animations = [main];
      if (Math.abs(from.cut - cut) > 0.5) animations.push(el.animate([{ clipPath: cutFrame(from.cut) }, { clipPath: cutFrame(cut) }], soft));
      const opacity = Number(el.style.opacity || 1);
      if (Math.abs(from.opacity - opacity) > 0.001) animations.push(el.animate([{ opacity: from.opacity }, { opacity }], soft));
      finishWith(el, { animations, plain: { a, b: end, cutA: from.cut, cutB: cut, start: performance.now(), duration: Number(timing.duration), ease: easeOf(easing) } }, main);
    };
  }
  // 整窗飞行：等比缩放，高度差交给内容层和外框的底部裁切。
  const sx = from.w / W;
  const body = bodyOf(el);
  const animations: Animation[] = [];
  const timing: KeyframeAnimationOptions = { duration: settle ? Math.round(STAGE_MS * 1.15) : STAGE_MS, easing };
  // 裁切和透明度不跟过冲走（过冲会让裁切短暂变负、透明度超出 0–1）。
  const plain: KeyframeAnimationOptions = { ...timing, easing: OPEN_EASE };
  const startH = from.h / sx;
  const tall = Math.max(H + cut, startH);
  if (tall > H + cut + 0.5) el.style.setProperty('--fly-h', px(tall));
  el.classList.add('is-flying');
  return () => {
    if (tall - Math.min(startH, H) > 0.5) {
      const R = size.radius;
      const inset = (bottom: number) => `inset(0px 0px ${px(Math.max(0, bottom))} 0px round ${px(R)})`;
      const clip = [{ clipPath: inset(tall - startH) }, { clipPath: inset(tall - H) }];
      if (body) animations.push(body.animate(clip, plain));
      animations.push(el.animate(clip, { ...plain, pseudoElement: '::before' }));
      animations.push(el.animate([{ transform: `scale(1, ${(startH / tall).toFixed(4)})` }, { transform: `scale(1, ${(H / tall).toFixed(4)})` }], { ...plain, pseudoElement: '::after' }));
    }
    const start = structuredStart(from.inline, end, sx) ?? `translate(${from.tx}px, ${from.ty}px) scale(${from.k}) ${from.matrix} scale(${sx})`;
    const opacity = Number(el.style.opacity || 1);
    const animation = el.animate([{ transform: start }, { transform: end }], timing);
    animations.push(animation);
    if (Math.abs(from.opacity - opacity) > 0.001) animations.push(el.animate([{ opacity: from.opacity }, { opacity }], plain));
    finishWith(el, { animations }, animation);
  };
};

/** 侧栏那串 transform 往下挪 `dy`。 */
const lowered = (strip: string, dy: number) => strip.replace(/^translate\(([-\d.]+)px, ([-\d.]+)px\)/, (_, x: string, y: string) => `translate(${x}px, ${Math.round((parseFloat(y) + dy) * 100) / 100}px)`);
export interface RailTrip {
  el: HTMLElement; from: Snapshot;
  /** 往下铺，还是收回侧栏。 */
  down: boolean;
  /** 沿空道走多远才出屏幕底边；第几张走。 */
  reach: number; delay: number;
}
/**
 * 侧栏 ↔ 舞台下面那片（2026-12-25 重做）：以前每张卡直飞目的地，右栏的几张得从舞台底下钻过去，只在边上露一条，
 * 看着像卡住了。现在都走侧栏那条空道：铺开时斜着往下掉出屏幕，到了下面再轻轻落进自己的位置；收回时先在下面淡掉，
 * 再从屏幕底边沿空道升回原位。一张跟着一张。半路掉头从此刻的高度接着走。
 */
export const railTrips = (items: readonly RailTrip[]): void => {
  const launches = items.map(({ el, from, down, reach, delay }): Launch | null => {
    stopFlight(el);
    clearDrag(el);
    if (lessMotion()) return null;
    const end = el.style.transform;
    const strip = down ? from.rail?.strip ?? from.inline : end;
    if (!strip || !STRUCTURED.test(strip)) return null;
    const cut = down ? from.cut : cutOf(el);
    const onRail = from.rail ? from.rail.dy : down ? 0 : null;
    const turned = Boolean(from.rail);
    el.classList.add('is-flying', 'is-gliding');
    return () => {
      const rail = { clipPath: cutFrame(cut) }, flat = { clipPath: cutFrame(0) };
      const flatPose = down ? end : from.inline && STRUCTURED.test(from.inline) ? from.inline : from.matrix || 'none';
      let frames: Keyframe[];
      let duration: number;
      if (down) {
        duration = paced(620);
        frames = [
          ...(onRail === null ? [{ transform: flatPose, opacity: from.opacity, ...flat, offset: 0 }] : [
            { transform: lowered(strip, onRail), opacity: from.opacity, ...rail, offset: 0, easing: 'cubic-bezier(.5, .05, .85, .55)' },
            { transform: lowered(strip, reach), opacity: 1, ...rail, offset: .56 },
            { transform: lowered(strip, reach), opacity: 0, ...rail, offset: .56 },
            { transform: `translateY(26px) ${end}`, opacity: 0, ...flat, offset: .56, easing: 'cubic-bezier(.2, .8, .3, 1)' },
          ]),
          { transform: end, opacity: 1, ...flat, offset: 1 },
        ];
      } else {
        duration = paced(640);
        const start = onRail ?? reach;
        frames = [
          ...(onRail === null ? [
            { transform: flatPose, opacity: from.opacity, ...flat, offset: 0 },
            { transform: flatPose, opacity: 0, ...flat, offset: .16 },
            { transform: lowered(strip, start), opacity: 0, ...rail, offset: .16 },
          ] : []),
          { transform: lowered(strip, start), opacity: 1, ...rail, offset: onRail === null ? .16 : 0, easing: 'cubic-bezier(.16, .9, .28, 1)' },
          { transform: strip, opacity: 1, ...rail, offset: 1 },
        ];
      }
      const main = el.animate(frames, { duration, delay: turned ? 0 : delay, fill: 'backwards', easing: 'linear' });
      finishWith(el, { animations: [main], rail: strip }, main);
    };
  });
  if (launches.some(Boolean)) quietGlass(STAGE_MS * 2);
  for (const launch of launches) launch?.();
};

export const flyFrom = (el: HTMLElement, from: Snapshot, easing = OPEN_EASE, known?: FlySize): void => {
  prepare(el, from, easing, known)?.();
};

/**
 * 一批卡一起飞：先把每张卡的写（停旧飞行、外框范围变量、is-flying）全做完，再一起建动画。
 * 逐张 flyFrom 时每张卡「写 → 建动画（读样式）」，十张卡就逼浏览器重算十遍整块画布的样式（2026-11-14 trace：约 30 次）。
 */
export const flyAll = (items: ReadonlyArray<{ el: HTMLElement; from: Snapshot; easing?: string; size?: FlySize }>): void => {
  const launches = items.map((item) => prepare(item.el, item.from, item.easing ?? OPEN_EASE, item.size));
  if (launches.some(Boolean)) quietGlass(STAGE_MS * 1.15);
  for (const launch of launches) launch?.();
};
