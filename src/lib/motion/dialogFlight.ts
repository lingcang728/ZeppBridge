/**
 * 弹窗从哪里来回哪里去：从点开它的那个按钮里长出来，关的时候原路缩回那个按钮。
 *
 * 换到可折返飞行（lib/motion/flight.ts）。
 * - **点下去就动**：不再先等帧稳（以前遮罩先糊 0.3 秒、面板干等），第一帧面板就在按钮那里。
 * - **开到一半关 = 掉头**：同一组动画翻方向，走了多久就花多久回去；关的时候已经开好了，就把「开」那一段
 *   原样摆到终点再倒着放——回程的路线、曲线、遮罩和来路是同一条，面板落回按钮和背景变清楚是同一刻。
 * - **收到一半又点开**（新弹窗、同一个来处）：从旧的那段此刻的进度接着长，遮罩不叠两层。
 *
 * 两种面板：
 * - **信封这类无底板的物件**（`is-bare`）：整块面板从按钮的位置、按钮的大小长大飞到中间，第一帧就看得见，
 *   不再套「内容藏到 35%」（以前那条是给普通弹窗的正文用的，信封整个在 .dialog-scroll 里，飞行那段全被藏掉了）。
 *   缩放按面板里标了 `data-flight-subject` 的那样东西算（信封本身），没有就按面板。
 * - **普通弹窗**（有玻璃底）：窗口形变（lib/motion/window.ts）：内容 1:1 不缩放，裁切框从来处那张卡的矩形长成面板；
 *   窗口里先是那张卡的拷贝（替身），内容画好了才和替身交叉换手（规则 3）。
 *
 * 只动 transform / clip-path（定圆角）/ opacity。淡入淡出只动毛玻璃层自己（遮罩的 ::before），不动它们的祖先：
 * 祖先 opacity < 1 会变成背景滤镜的取样边界，模糊要到淡完才「啪」地出现（2026-10-06）。
 *
 * 关的时候面板已经被 Vue 卸载了：ModalDialog 把摘下来的节点交过来，这里挂回 body、放完再移除——
 * 节点还是原来那个（输入框里的字不会在收起的一瞬间变空），开的那组动画也还在，可以直接掉头。
 */
import { createFlight, handoffFrames, NEARLY_HIDDEN, whileShown, type Flight } from './flight';
import { onMotionEscape } from './interrupt';
import { easeAt, HANDOFF_SPAN, OPEN_EASE as WINDOW_EASE, OPEN_MS, timeAt, turnedEase } from './timing';
import { lessMotion } from './lessMotion';
import { settleCssAnimations } from './settle';
import { whenFramesSteady } from './steady';
import { belowLine, bleedRect, cardReplica, visibleWindow, windowInset, windowPoses, WINDOW_OFFSETS, type WindowPose, type WindowRect } from './window';

export { visibleWindow };

export interface FlightOrigin {
  /** 点开它的元素；关的时候它还在就重新量一次（页面可能滚过）。 */
  el: HTMLElement | null;
  rect: DOMRect | null;
}

/** 物件飞行与窗口形变统一对齐页面过场时长（OPEN_MS = paced(500)）。 */
const OBJECT_MS = OPEN_MS;
const WINDOW_MS = OPEN_MS;
/*
 * 关（2026-11-12 第三轮，用户 4K 录屏：「记一件事 / 记一个伤病……最后一刻依旧像截图定格一样」）：
 * 以前关 = 开的那组动画原样倒放。开的曲线前冲，倒过来就是**慢起、最后一下猛冲进按钮**；内容在半路就淡没了，
 * 后面是一块空的灰板飞回去，落地那一帧真按钮才冒出来。现在关的这组用「掉了头的曲线」（turnedEase）倒着放——
 * 画面上就是一条减速落定的回程；落地也改成淡入淡出：
 *   换手（内容 → 那张卡的拷贝）在窗口还在明显缩小时做完，真按钮在窗口底下提前亮好，最后整块面板淡掉。
 * 下面这些进度都是「开」那条时间轴上的（关是倒着放，所以数越小越靠近落地）。
 */
/*
 * 关回去时内容和替身换手（以前「添加事件」一直留到窗口缩成按钮那么大，最后两帧才换成「记一件事」，
 * 像是硬跳）：换手挪到窗口还明显比按钮大的时候，拉长——内容淡到一半替身就接着亮，中间不留一块空板；
 * 后半程窗口里就是那颗按钮的拷贝跟着缩回去。区间是「开」那条时间轴上的（关是倒着放：数越大越早）。
 */
const CLOSE_CONTENT_OUT: readonly [number, number] = [0.54, 0.8];
const CLOSE_REPLICA_IN: readonly [number, number] = [0.46, 0.7];
/**
 * 来处是一颗小胶囊（血检的日期、「记一次」）：换手跟着窗口的大小走，不跟时间走。窗口缩到快和胶囊一样大了，内容才淡掉、
 * 胶囊的字才亮；换得早的话窗口还有胶囊好几倍大，中间是一块空板、左上角孤零零一行字。
 * `shape` 是窗口从胶囊长到面板走了几成。
 */
const chipSpan = (from: number, to: number): readonly [number, number] => [timeAt(CLOSE_EASE, from), timeAt(CLOSE_EASE, to)];
const isChip = (from: WindowRect, target: WindowRect) => from.height < 60 && from.width < target.width * 0.6 && target.height > from.height * 5;
/** 来处是一小块带底色的方块（「今天」下面咖啡、饮水那几块）：和小胶囊一样等窗口缩小了再换。换早了，方块的底色铺满还很大的窗口，半路闪出一整块蓝色 / 黄色。 */
const isTile = (from: WindowRect, target: WindowRect) => from.height >= 60 && from.height < 130 && from.width < target.width * 0.35 && target.height > from.height * 3;
/** 标题正好落在按钮那几个字上的弹窗（里面标 data-words-apart）：内容淡完了按钮的字才亮，两份字不同时看得见。 */
const APART_CONTENT_OUT: readonly [number, number] = [0.6, 0.82];
const APART_REPLICA_IN: readonly [number, number] = [0.36, 0.6];
/*
 * 落地（2026-11-13 用户 4K 录屏：伤病、年轮小结、信匣收回最后一刻「闪一下 / 重影」；慢放条带里是面板还在往按钮上落，
 * 底下的真按钮已经亮了、面板也在淡——两份错开几个像素叠着，信件钮上的小红点成了两颗）：
 * 关的时候形状**先落定**，再交接：开那条时间轴的前 LAND_HOLD 是停留段（形状动画的 delay，倒着放就是落地以后那一段）。
 *
 * 2026-11-17（用户 4K 录屏「黑块持续一段时间再消失」，履历页年轮小结）：形状用的是前冲曲线，关到 45% 的时间就已经走完九成，
 * 可背后的暗色和模糊要到一半时间才开始散、真卡要到 80% 才亮——落定的面板在一整片暗底上干挂了约 300ms，像一块黑块。
 * 现在三件事跟着形状走：
 * - 暗色和模糊（CLOSE_VEIL）一关就开始散，形状走完九成七时散完；
 * - 真卡在面板底下（面板这时离落点只剩几像素、整块盖着它）跟着淡回，形状落定前就亮好；
 * - 停留段缩到 LAND_HOLD，面板最后一小段淡掉。先后交替、不同时半透明。
 * 下面这些进度都是「开」那条时间轴上的（关是倒着放，所以数越小越靠近落地）。
 */
const LAND_HOLD = 0.14;
/** 关的最后这一段整块面板淡掉（此刻面板已经停在按钮上，真按钮在它底下已经亮好）。 */
const CLOSE_FADE = 0.12;
/** 真按钮在面板底下亮起来的那一段：遮罩散完（形状走完九成七）以后、面板淡掉以前。 */
export const SOURCE_IN: readonly [number, number] = [CLOSE_FADE + 0.06, 0.42];
/** 来处不在面板盖着的范围里（顶栏那枚信件圆钮）：窗口落定以前来处露在外面，提前亮就是圆钮边上多一道弧。等落定再亮。 */
const SOURCE_IN_OUTSIDE: readonly [number, number] = [CLOSE_FADE, LAND_HOLD];
/** 没有底板的纸（信纸）飞回来时只剩那枚按钮的半透明拷贝，底下没有实底盖着：真按钮在拷贝淡掉的同一段里接上，不叠成两枚。 */
const SOURCE_IN_BARE: readonly [number, number] = [0.01, CLOSE_FADE];
/** 面板打开时的框把来处整个盖住：形变途中窗口才一直包着来处。 */
export const coversRect = (panel: WindowRect, source: WindowRect, slack = 1): boolean =>
  source.left >= panel.left - slack && source.top >= panel.top - slack
  && source.left + source.width <= panel.left + panel.width + slack && source.top + source.height <= panel.top + panel.height + slack;
/** 关的时候真按钮亮起来的那一段（「开」的时间轴上）。`bare`：没有底板、来处又是半透明的顶栏圆钮。 */
export const sourceInFor = (bare: boolean, covered: boolean): readonly [number, number] =>
  bare ? SOURCE_IN_BARE : covered ? SOURCE_IN : SOURCE_IN_OUTSIDE;
/*
 * 没有底板的纸的换手：按钮的拷贝先盖上来，纸再从它底下淡掉。普通弹窗是内容先淡、拷贝后亮，中间有面板的实底接着；
 * 纸自己就是底，先淡掉中间就空了。
 * 跟着窗口的大小走，不跟时间走：纸缩到只比来处大三成（来处本身就大的，形状剩 7%）就开始换，缩到位以前换完。早了，拷贝只占左上角一小块，
 * 看着是纸上贴了一枚按钮；等落定再换，形状后半程几乎不动，按钮上先干挂一块空白的纸约 0.2 秒，像卡住了一下。
 */
const bareSwap = (from: WindowRect, target: WindowRect): { replica: readonly [number, number]; paper: readonly [number, number] } => {
  const near = Math.min(0.07, (0.3 * from.width) / Math.max(1, target.width - from.width));
  const [done, start] = chipSpan(near * 0.3, near);
  const middle = onShape((done + start) / 2);
  return { replica: [onShape(done), onShape(start)], paper: [Math.max(CLOSE_FADE, middle - 0.12), middle] };
};
/** 关这一组里跟着形状走的那几段（换手）：形状只占停留段以后的时间，按它的进度换算。 */
const onShape = (offset: number) => LAND_HOLD + (1 - LAND_HOLD) * offset;
/** 背后的暗色和模糊：关一开始就散，形状走完九成七（倒着放到 0.42）时散完——不再等面板落定以后才散。 */
export const CLOSE_VEIL: Keyframe[] = [{ opacity: NEARLY_HIDDEN }, { opacity: NEARLY_HIDDEN, offset: 0.42 }, { opacity: 1, offset: 0.97 }, { opacity: 1 }];
/** 关这一组的形状曲线：倒着放时画面上是 WINDOW_EASE 那样减速落定。 */
const CLOSE_EASE = turnedEase(WINDOW_EASE);
/** 开到一半被关 / 关到一半又开：两组曲线不一样，按「窗口此刻在哪」换算成另一组的时间进度，不跳。 */
export const closeTimeFor = (openProgress: number) => 1 - timeAt(WINDOW_EASE, 1 - easeAt(WINDOW_EASE, openProgress));
export const openTimeFor = (closeBuildProgress: number) => timeAt(WINDOW_EASE, easeAt(CLOSE_EASE, closeBuildProgress));
/** 带停留段的关那一组：整组时间进度 ↔ 形状自己的进度（停留段里形状停在按钮上）。 */
const shapeOfClose = (progress: number) => Math.max(0, (progress - LAND_HOLD) / (1 - LAND_HOLD));
/** 异源快速切换时，旧弹窗独立收拢的轻快时长。 */
const RELAY_CLOSE_MS = 260;

const reducedMotion = () => lessMotion();

/** 最近一次按下的位置：键盘打开、或者打开它的按钮已经没了时，退而从这里长出来。 */
let lastPress: { x: number; y: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (event) => { lastPress = { x: event.clientX, y: event.clientY }; }, true);
}

const usable = (el: HTMLElement | null): el is HTMLElement =>
  !!el && el.isConnected && el !== document.body && el.getClientRects().length > 0;

export const originOf = (el: HTMLElement | null): FlightOrigin => {
  if (usable(el)) return { el, rect: el.getBoundingClientRect() };
  if (lastPress) return { el: null, rect: new DOMRect(lastPress.x - 20, lastPress.y - 20, 40, 40) };
  return { el: null, rect: null };
};

/** 页面里的来处从顶栏下面滚过：顶栏下沿（来处本身在顶栏里、或不在滚动区里时不算）。 */
const barLine = (el: HTMLElement | null | undefined): number => {
  if (!el || el.closest('.shell-head') || !el.closest('#main-content')) return -Infinity;
  return document.querySelector('.shell-head')?.getBoundingClientRect().bottom ?? -Infinity;
};
const currentRect = (origin: FlightOrigin | null): WindowRect | null => {
  const el = origin?.el ?? null;
  const rect = usable(el) ? whileShown(el, () => el.getBoundingClientRect()) : origin?.rect ?? null;
  if (!rect) return null;
  const line = barLine(el);
  return Number.isFinite(line) ? belowLine(rect, line) : rect;
};

type Box = { left: number; top: number; width: number; height: number };

/**
 * 物件（信封）从按钮里长出来的起点：面板绕自己的中心缩放，让面板里的那样东西（`subject`）的中心落在按钮中心、
 * 宽度等于按钮宽度（纯函数，方便测）。按钮比物件还宽时不放大（上限 1）。
 * 来处自己斜着摆（信匣里的信封各歪一点，`angle` 度）：物件也转同样的角度，宽度按摆正后的宽算（包围盒被转大了一圈），
 * 落地时和来处严丝合缝，淡掉那几帧不出现两只错开的信封。
 */
export const objectTransform = (from: Box, panel: Box, subject: Box = panel, angle = 0): string => {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.abs(Math.sin(rad));
  const upright = angle && cos * cos - sin * sin > 0.5 ? (from.width * cos - from.height * sin) / (cos * cos - sin * sin) : from.width;
  const scale = Math.min(1, Math.max(0.04, upright / Math.max(1, subject.width)));
  const c = { x: panel.left + panel.width / 2, y: panel.top + panel.height / 2 };
  const q = { x: subject.left + subject.width / 2, y: subject.top + subject.height / 2 };
  const o = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
  // 绕面板中心：先缩放再转，物件中心落到 c + R·s·(q − c)，差的那一截由平移补上。
  const ux = scale * (q.x - c.x), uy = scale * (q.y - c.y);
  const rx = ux * Math.cos(rad) - uy * Math.sin(rad), ry = ux * Math.sin(rad) + uy * Math.cos(rad);
  const dx = o.x - c.x - rx;
  const dy = o.y - c.y - ry;
  const turn = angle ? ` rotate(${Number(angle.toFixed(2))}deg)` : '';
  return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)${turn} scale(${scale.toFixed(3)})`;
};

/** 元素自己转了多少度（transform 和 rotate 两处都算；拿不到就当 0）。 */
const tiltOf = (el: HTMLElement | null | undefined): number => {
  if (!el) return 0;
  const style = getComputedStyle(el);
  let deg = 0;
  if (style.transform && style.transform !== 'none') {
    const m = new DOMMatrixReadOnly(style.transform);
    deg += (Math.atan2(m.b, m.a) * 180) / Math.PI;
  }
  const rotate = /^(-?[\d.]+)deg$/.exec(style.rotate);
  if (rotate) deg += Number(rotate[1]);
  return Math.abs(deg) < 0.05 || Math.abs(deg) > 30 ? 0 : deg;
};

/** 来处比面板宽 / 高时，飞行期间面板的底（.dialog-glass、::after）在哪个方向上撑大了（见 build 里的 --flight-w / --flight-h）。 */
export interface FlightGrow { width: boolean; height: boolean }

const mixPose = (a: WindowPose, b: WindowPose, t: number): WindowPose => {
  const at = (x: number, y: number) => x + (y - x) * t;
  return {
    rect: { left: at(a.rect.left, b.rect.left), top: at(a.rect.top, b.rect.top), width: at(a.rect.width, b.rect.width), height: at(a.rect.height, b.rect.height) },
    anchor: { x: at(a.anchor.x, b.anchor.x), y: at(a.anchor.y, b.anchor.y) },
  };
};

const posesOf = (from: WindowRect, to: WindowRect) =>
  windowPoses({ rect: from, anchor: { x: from.left, y: from.top } }, { rect: to, anchor: { x: to.left, y: to.top } });

/** 某一帧面板里真正画着东西的宽 / 高（面板坐标，从窗口左上角起）：面板自己的盒子；底撑大的方向上是窗口和面板里大的那个。 */
const paintedSize = (rect: WindowRect, panel: WindowRect, grow?: FlightGrow) => ({
  width: grow?.width ? Math.max(rect.width, panel.width) : panel.width,
  height: grow?.height ? Math.max(rect.height, panel.height) : panel.height,
});

/**
 * 最后一帧右 / 下边往外多放多少（纯函数，方便测）。看得见的那条边 = min(裁切的边, 画着东西的边)，两条在最后一段里
 * 都是直线走（同一条曲线），所以只要按「那条边是从里往外落、还是从外往里落」挑放多少，最后一段就单调、落地不跳：
 * - 从里往外落（看得见的边还没到终点）：画着的东西不越过终点才放满；画着的东西已经越过终点（窗口还窄、面板盒子靠左上角挂着
 *   伸到了终点外面）就不放——放了，看得见的边先跟着裁切往外冲、再随盒子缩回终点（2026-11-14 伤病：右边伸出 6px 又缩回）。
 * - 从外往里落：裁切不能比上一帧更往外（最多放到上一帧的位置），否则同样先伸再缩。
 * `c0` 上一帧裁切的边，`b0` 上一帧画着东西的边，`end` 终点，`full` 想放的量。
 */
export function edgeBleed(c0: number, b0: number, end: number, full: number): number {
  const seen = Math.min(c0, b0);
  if (seen <= end + 0.01) return b0 <= end + 0.01 ? full : 0;
  return c0 <= b0 ? Math.min(full, Math.max(0, c0 - end)) : full;
}

/**
 * 没有底板的纸（信纸）：裁切的四条边一路贴着窗口，走到这一步才往外放（露出投影）。
 * 从 0.9 就开始放的话，左、上两边先放到纸外面，右边还没追上纸的右缘——右边那两个角既没有裁切的圆弧、也还没轮到纸自己的圆角，
 * 快落定时成了两个直角。到这一步窗口和纸的四边已经重合，四个角一起放开，从头到尾都是纸的那个圆角。
 */
const PAPER_OPEN_AT = 0.995;

/** Shared by dialogs and the stage-local star card. Content stays at 1:1 throughout. */
export function dialogWindowFrames(from: WindowRect, to: WindowRect, panel: WindowRect, radius: number, bleedEnd = false, grow?: FlightGrow, paper = false): Keyframe[] {
  const poses = posesOf(from, to);
  const last = poses.length - 1;
  const offsets: number[] = [...WINDOW_OFFSETS];
  if (paper) {
    const part = (PAPER_OPEN_AT - offsets[last - 1]!) / (1 - offsets[last - 1]!);
    poses.splice(last, 0, mixPose(poses[last - 1]!, poses[last]!, part));
    offsets.splice(last, 0, PAPER_OPEN_AT);
  }
  return poses.map((pose, i) => {
    const dx = pose.anchor.x - panel.left, dy = pose.anchor.y - panel.top;
    if (paper && i === last + 1) {
      const frame = { left: panel.left + dx, top: panel.top + dy, width: panel.width, height: panel.height };
      return { offset: 1, transform: `translate(${dx}px, ${dy}px)`, clipPath: windowInset(bleedRect(pose.rect, Math.max(radius, 36)), frame, radius, true) };
    }
    let clipRect: WindowRect = pose.rect;
    if (bleedEnd && !paper && i === last) {
      // 左 / 上：面板跟着窗口左上角走，画着的东西的左 / 上边就是窗口的左 / 上边，往外放只露出投影，怎么放都不跳。
      // 右 / 下：见 edgeBleed（画着的东西包括撑大了的底，所以来处比面板宽的跑鞋不会在落地前露出那截宽底）。
      const full = Math.max(radius, 36);
      const prev = poses[last - 1]!;
      const paint = paintedSize(prev.rect, panel, grow);
      const right = edgeBleed(prev.rect.left + prev.rect.width, prev.anchor.x + paint.width, pose.rect.left + pose.rect.width, full);
      const bottom = edgeBleed(prev.rect.top + prev.rect.height, prev.anchor.y + paint.height, pose.rect.top + pose.rect.height, full);
      clipRect = { left: pose.rect.left - full, top: pose.rect.top - full, width: pose.rect.width + full + right, height: pose.rect.height + full + bottom };
    }
    return { offset: offsets[i], transform: `translate(${dx}px, ${dy}px)`,
      // DOMRect dimensions are prototype getters, so spreading the object loses them.
      clipPath: windowInset(clipRect, { left: panel.left + dx, top: panel.top + dy, width: panel.width, height: panel.height }, radius, true) };
  });
}

/**
 * 撑大了的底（.dialog-glass、面板的 ::after，盒子是 `fill` 那么大、从面板左上角起）自己的裁切（纯函数，方便测）：
 * 撑大的方向上每一帧只露到 max(窗口, 面板)，最后一帧正好收回面板的盒子——落地时变量撤掉、底回到面板大小，同一个形状，不跳。
 * 以前底一直按来处的宽度画，最后一帧裁切往外放的那一圈把宽出来的那截露了出来：右边先伸、落地再缩回（2026-11-14 跑鞋）。
 * 圆角用面板自己的圆角（底本来就是这个圆角），没撑大的方向放开，不挡投影。和 dialogWindowFrames 同一组关键帧、同一条曲线。
 */
export function dialogFillFrames(from: WindowRect, to: WindowRect, panel: WindowRect, fill: { width: number; height: number }, radius: number): Keyframe[] {
  const open = -64;
  return posesOf(from, to).map((pose, i) => {
    const size = paintedSize(pose.rect, panel, { width: true, height: true });
    const right = fill.width > panel.width + 0.5 ? fill.width - size.width : open;
    const bottom = fill.height > panel.height + 0.5 ? fill.height - size.height : open;
    return { offset: WINDOW_OFFSETS[i], clipPath: `inset(${open}px ${Number(right.toFixed(2))}px ${Number(bottom.toFixed(2))}px ${open}px round ${radius}px)` };
  });
}

/* ---------------------------------------------------------------- 来处藏着 */

/* 弹窗开着、收回还没落地时，来处（被点的那一行、那张卡）藏起来（否则点开后后面的字会消失，点回去时
   字会先于动画出现）。来处的替身就是窗口里那份拷贝，和藏起来是同一帧（规则 4）。
   用属性不用行内样式 / 类名：来处多半有 Vue 绑着的 class，补丁时会被冲掉（样式见 ModalDialog.vue 的全局一条）。 */
const sources = new WeakMap<HTMLElement, HTMLElement>();
function hideSource(backdrop: HTMLElement, el: HTMLElement | null | undefined) {
  if (!el?.isConnected) return;
  el.setAttribute('data-dialog-source', '');
  sources.set(backdrop, el);
}
function showSource(backdrop: HTMLElement) {
  const el = sources.get(backdrop);
  sources.delete(backdrop);
  el?.removeAttribute('data-dialog-source');
}

/* ---------------------------------------------------------------- 一段飞行 */

interface Live {
  flight: Flight;
  backdrop: HTMLElement;
  panel: HTMLElement;
  origin: FlightOrigin | null;
  /** 关着（已经从 Vue 那里摘下来、挂回 body 当一段画面）。 */
  closing: boolean;
  /** 裁切的圆角（一整段飞行里是同一个值）。 */
  radius?: number;
}

const lives = new WeakMap<HTMLElement, Live>();
/** 正在收起的画面集合（同一个来处收到一半重开就原地接手；不同来处快速连点则让旧面板独立收完、新面板同步飞出）。 */
const ghosts = new Set<Live>();
/** 正在打开的那几个弹窗各自的 Esc 登记，开完或关掉时注销。 */
const escapes = new WeakMap<HTMLElement, () => void>();
const forgetEscape = (backdrop: HTMLElement) => { escapes.get(backdrop)?.(); escapes.delete(backdrop); };
/** 弹窗入场动画落定信号：供内部二级动画（如写信信封自动拆封抽纸）等待面板到位后再量几何。 */
const landings = new WeakMap<HTMLElement, { promise: Promise<void>; resolve: () => void }>();
export const whenDialogLanded = (panel: HTMLElement | null | undefined): Promise<void> =>
  (panel ? landings.get(panel)?.promise : undefined) ?? Promise.resolve();

const removeGhost = (live: Live) => {
  showSource(live.backdrop);
  live.backdrop.remove();
  ghosts.delete(live);
};

/** 挂回去的只是一段收起的画面：不再是对话框，不能被聚焦、点中，也不能被别的逻辑当成「还有弹窗开着」。 */
const detachAsPicture = (backdrop: HTMLElement, panel: HTMLElement) => {
  panel.removeAttribute('data-modal-dialog');
  panel.removeAttribute('role');
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.inert = true;
  backdrop.style.pointerEvents = 'none';
  document.body.appendChild(backdrop);
};

/**
 * 物件（信封）在面板里的那一块：缩放按它算。量的是它排版上的位置（不算它自己和祖先身上的动画）：
 * 读着信关掉时信封正沿拆信那一段倒着退回原位，这一刻量包围盒会量到半路的样子，飞回去落点就偏大、偏左上，
 * 和按钮上那只信封叠成两只。按排版位置算，信封退回原位的那一刻正好落在按钮上。
 */
const subjectOf = (panel: HTMLElement): Box => {
  const own = panel.getBoundingClientRect();
  const el = panel.querySelector<HTMLElement>('[data-flight-subject]');
  if (!el || !panel.offsetWidth) return own;
  const ratio = own.width / panel.offsetWidth;
  let left = 0, top = 0;
  let node: HTMLElement | null = el;
  while (node && node !== panel) {
    left += node.offsetLeft;
    top += node.offsetTop;
    const parent = node.offsetParent as HTMLElement | null;
    if (parent && parent !== panel) { left += parent.clientLeft; top += parent.clientTop; }
    node = parent;
  }
  if (node !== panel || !el.offsetWidth || !el.offsetHeight) {
    const box = el.getBoundingClientRect();
    return box.width && box.height ? box : own;
  }
  return { left: own.left + (panel.clientLeft + left) * ratio, top: own.top + (panel.clientTop + top) * ratio, width: el.offsetWidth * ratio, height: el.offsetHeight * ratio };
};

/**
 * 来处自己没底色（列表里的一行，比如履历页的一双跑鞋）时，替身铺上它所在那张卡的底：
 * 面板比那一行窄时，收回落地那几帧窗口的形状 = 面板的白底 ∪ 替身；替身透明就露出底下（真行藏着），
 * 看起来右下角被切掉一块（2026-11-13 用户录屏）。替身有了底，整块来处都是实的。
 */
/*
 * 底按层往外叠，直到一层实色：来处自己只带一层淡淡的底色（信纸上「已附 1 份结构样本」那枚标签，6% 的墨水色）时，
 * 以前把它当成「有底」、替身就不铺了——标签几乎是透明的，飞行时露出面板的深色实底，开头和落地都是一块深色药丸压在信纸上，
 * 而不是标签本身。现在：来处自己的半透明底色在最上，往外每层的半透明底色、铺满自己盒子的底图依次垫在下面，
 * 碰到第一层实色为止（信纸是一层渐变图，不透明）。按格子重复的底图（信纸横线）不跟着搬：换到替身的盒子上会错位。
 */
/** 计算后的颜色的透明度：rgba(r, g, b, a)，或 color-mix() 算出来的 color(srgb r g b / a) 这类带斜杠的写法。 */
const alphaOf = (color: string): number => {
  if (!color || color === 'transparent') return 0;
  const match = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(color) ?? /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (!match) return 1;
  return Number.parseFloat(match[1]!) * (match[2] ? 0.01 : 1);
};
const fillBehind = (source: HTMLElement): string | null => {
  const own = getComputedStyle(source);
  if (own.backgroundImage !== 'none') return null;
  // 来处自己是一块不透明的底（运动详情里那段 Zepp 备注，浅色下是一块浅灰）：整个飞行窗口铺它的底色。
  // 不铺的话收回时内容淡掉后露的是面板自己的白底，白板一路缩到备注上，最后一下才换成灰色（2026-12-07 录屏）。
  if (alphaOf(own.backgroundColor) >= 0.98) return own.backgroundColor;
  const layers: string[] = [];
  const tint = (color: string) => `linear-gradient(${color}, ${color})`;
  if (alphaOf(own.backgroundColor) > 0) layers.push(tint(own.backgroundColor));
  for (let el = source.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    const covers = /^(auto|auto auto|100% 100%|cover)$/.test(style.backgroundSize.trim());
    if (style.backgroundImage !== 'none' && covers) layers.push(style.backgroundImage);
    const alpha = alphaOf(style.backgroundColor);
    if (alpha >= 0.98) return [...layers, style.backgroundColor].join(', ');
    if (alpha > 0) layers.push(tint(style.backgroundColor));
  }
  return layers.length ? layers.join(', ') : null;
};

const radiusFor = (origin: FlightOrigin | null, panel: HTMLElement) => {
  const from = currentRect(origin);
  return Math.min(parseFloat(getComputedStyle(origin?.el ?? panel).borderRadius) || 16, (from?.height ?? 32) / 2, (from?.width ?? 32) / 2, 24);
};

/** 信匣里那只信封四角的一点点圆。 */
const ENVELOPE_CORNER = 4;

/**
 * 这段飞行的裁切圆角。没有底板的纸打开时用纸自己的圆角：第一帧窗口里只有来处的拷贝（它自己带圆角），纸从露面到落定是同一个角。
 * 收回时用来处的圆角，落在那颗圆钮上严丝合缝；开到一半掉头接着用这段开的圆角（`corner`），不在半路换一个。
 *
 * 每一段都用落点的圆角：打开用面板自己的（用来处的话，飞完四个角才从直变圆），收回用来处那张卡的
 *（用面板的话，落到卡上才从圆变直）；面板自己的盒子也跟着换（build 里）。半径整段不变（变了 clip-path 动画就退回主线程），
 * 窗口还小的时候浏览器把半径压到边长的一半：从一颗胶囊按钮飞出来时圆角跟着窗口长大，落回去还是胶囊。
 */
const cornerFor = (origin: FlightOrigin | null, windowEl: HTMLElement | null, panel: HTMLElement, closing: boolean, corner?: number) => {
  if (corner !== undefined) return corner;
  if (windowEl && !closing) return parseFloat(getComputedStyle(windowEl).borderTopLeftRadius) || 0;
  if (!windowEl && !panel.classList.contains('is-bare') && !(closing && usable(origin?.el ?? null))) return parseFloat(getComputedStyle(panel).borderTopLeftRadius) || radiusFor(origin, panel);
  // 纸落回一只直角的信封：圆角用信封那点小圆角，不退回默认的 16。
  if (windowEl && origin?.el && usable(origin.el) && parseFloat(getComputedStyle(origin.el).borderRadius) === 0) return ENVELOPE_CORNER;
  return radiusFor(origin, windowEl ?? panel);
};

/**
 * 建「开」的那一段（往终点放的方向）。`closing` 时建好以后摆到终点、倒着放——关就是开的原路倒回。
 * 返回飞行；落地时：往终点落 = 开好了，往起点落 = 收回去了（撤掉这段画面）。
 */
function build(backdrop: HTMLElement, panel: HTMLElement, origin: FlightOrigin | null, closing: boolean, veilFrom = NEARLY_HIDDEN, corner?: number): Live | null {
  const bare = panel.classList.contains('is-bare');
  const windowEl = panel.querySelector<HTMLElement>('[data-dialog-window]');
  const objectMode = bare && !windowEl;
  const final = panel.getBoundingClientRect();
  const target = windowEl ? windowEl.getBoundingClientRect() : final;
  const from = currentRect(origin);
  const live: Live = { flight: null as unknown as Flight, backdrop, panel, origin, closing };
  const flight = createFlight({
    duration: objectMode ? OBJECT_MS : WINDOW_MS,
    onLand: (direction) => {
      forgetEscape(backdrop);
      if (lives.get(backdrop) === live) lives.delete(backdrop);
      if (direction > 0 && !live.closing) {
        landings.get(panel)?.resolve();
        return;
      }
      // 落回起点：这段画面收回去了（关）。开到一半被关、又掉头回来开好的，上面那一支已经处理。
      landings.get(panel)?.resolve();
      removeGhost(live);
    },
  });
  live.flight = flight;
  const shapeEase = closing ? CLOSE_EASE : WINDOW_EASE;
  // 背后的暗色和模糊：和面板同长、同一刻起止（信封落回按钮那一刻背景正好变清楚）。
  if (closing) flight.add(backdrop, CLOSE_VEIL, { pseudoElement: '::before' });
  else flight.add(backdrop, [{ opacity: Math.max(NEARLY_HIDDEN, veilFrom) }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], { easing: 'ease-out', pseudoElement: '::before' });
  // 关：落地前整块面板淡掉，不在按钮上停一下再一帧消失。
  if (closing && from) flight.add(panel, [{ opacity: NEARLY_HIDDEN }, { opacity: 1, offset: CLOSE_FADE }, { opacity: 1 }]);
  if (objectMode) {
    const start = from ? objectTransform(from, final, subjectOf(panel), tiltOf(origin?.el)) : 'scale(.96)';
    flight.add(panel, [{ transform: start }, { transform: 'none' }], { easing: shapeEase, hold: closing ? LAND_HOLD : 0 });
    // 没有来处（键盘打开、来处没了）：原地浮现。有来处时第一帧就看得见（在按钮那里）。
    if (!from) flight.add(panel, [{ opacity: NEARLY_HIDDEN }, { opacity: 1, offset: 0.4 }, { opacity: 1 }]);
    // 来处（信匣里那只信封）在物件飞着、开着的时候藏起来：飞出去的就是它，不在原处再留一只，飞回来时也不叠成两只。
    // 关：面板落到按钮上停住的那一刻它在底下亮起来（面板还不透明、整个盖着它），面板再淡掉——先后交替，不同时半透明。
    const source = from && origin?.el?.isConnected ? origin.el : null;
    hideSource(backdrop, source);
    if (closing && source) {
      source.setAttribute('data-dialog-source', 'fading');
      flight.add(source, [{ opacity: 1 }, { opacity: 1, offset: CLOSE_FADE }, { opacity: 0, offset: LAND_HOLD }, { opacity: 0 }]);
    }
  } else {
    const start = from ?? { left: target.left + target.width / 2 - 20, top: target.top + target.height / 2 - 20, width: 40, height: 40 };
    if (!bare) {
      panel.classList.add('is-flying');
      flight.own(() => panel.classList.remove('is-flying'));
    }
    const source = origin?.el?.isConnected ? origin.el : null;
    // 来处比面板宽 / 高（跑鞋那一行）：飞行期间底要撑到两者的并集（下面 --flight-w / --flight-h 的说明）。
    const grow: FlightGrow | undefined = source && from && (from.width > final.width + 0.5 || from.height > final.height + 0.5)
      ? { width: from.width > final.width + 0.5, height: from.height > final.height + 0.5 } : undefined;
    const shape = { easing: shapeEase, hold: closing ? LAND_HOLD : 0 };
    live.radius = cornerFor(origin, windowEl, panel, closing, corner);
    // 收回时这块面板已经是一段画面了，不用还原。
    if (closing) (windowEl ?? panel).style.borderRadius = `${live.radius}px`;
    flight.add(panel, dialogWindowFrames(start, target, final, live.radius, true, grow, !!windowEl), shape);
    const content = windowEl
      ? (windowEl.querySelector<HTMLElement>('[data-dialog-content]') ?? windowEl)
      : panel.querySelector<HTMLElement>(':scope > .dialog-scroll');
    // 替身（那张卡的拷贝）先从被藏着的状态里拷出来，再藏真卡：同一帧，规则 4。
    const replica = source ? whileShown(source, () => cardReplica(source).el) : null;
    /** 替身和垫在它底下的那层底：一起淡入淡出。 */
    const replicaLayers: HTMLElement[] = [];
    /*
     * 替身、垫底、正文的透明度每个元素只挂一条动画：要换时间表（换手、关的淡入淡出）就改这条的关键帧，不再叠第二条。
     * 同一个元素上两条透明度动画，Chromium 两条都不上合成器（追踪里 compositeFailed = 64，目标上有不兼容的动画），
     * 整段飞行每一帧回主线程重算样式、重画，连着开关几次就排成一串长任务——「点多了会卡」（2026-12-07 录屏）。
     */
    const fades = new Map<Element, Animation>();
    const fade = (el: Element, frames: Keyframe[]) => {
      const held = fades.get(el);
      if (held?.effect instanceof KeyframeEffect) held.effect.setKeyframes(frames);
      else fades.set(el, flight.add(el, frames));
    };
    if (replica) {
      replica.querySelectorAll('[data-dialog-source]').forEach((node) => node.removeAttribute('data-dialog-source'));
      replica.dataset.dialogReplica = '';
      // 来处顶上那截在顶栏底下、窗口从顶栏下沿长出来（belowLine）：拷贝往上挪同样多，字留在原处，被窗口裁掉的是顶栏底下那截。
      const cut = from ? Math.max(0, from.top - source!.getBoundingClientRect().top) : 0;
      Object.assign(replica.style, { position: 'absolute', left: '0', top: `${-Math.round(cut * 10) / 10}px`, zIndex: '4', pointerEvents: 'none' });
      // 来处自己歪着摆（信匣里的信封）：拷贝也歪同样多、对准中心，落地和真的那只严丝合缝。
      const tilt = bare ? tiltOf(source) : 0;
      if (tilt && source && from) {
        Object.assign(replica.style, { left: `${(from.width - source.offsetWidth) / 2}px`, top: `${(from.height - source.offsetHeight) / 2}px`, rotate: `${tilt}deg` });
      }
      // 来处的底铺满整个飞行窗口（替身底下一层，和替身同进同出）：窗口比来处大的那几帧露出的也是来处所在的那块底（信纸），
      // 不是面板自己的实底——来处是信纸上一枚小标签时，以前飞着的是一块深色（浅色下是白色）的方块，落地前在标签上压成一颗深色药丸。
      // 替身自己的样式（类名带的淡底色、圆角）不动，画在这层上面。
      // 没有底板的纸不铺：纸自己就是底。顶栏里的按钮也不铺：它身后没有卡，找到的是页面的深色画布，铺上去就是一块没边的黑板。
      const fill = source && !bare && !source.closest('.shell-head') ? fillBehind(source) : null;
      if (fill) {
        const backing = document.createElement('div');
        Object.assign(backing.style, { position: 'absolute', left: '0', top: '0', width: 'var(--flight-w, 100%)', height: 'var(--flight-h, 100%)', zIndex: '3', borderRadius: 'inherit', background: fill, pointerEvents: 'none' });
        panel.appendChild(backing);
        flight.own(() => backing.remove());
        fade(backing, [{ opacity: 1 }, { opacity: 1 }]);
        replicaLayers.push(backing);
      }
      panel.appendChild(replica);
      replicaLayers.push(replica);
      // 拷贝里的 CSS 入场动画（描线、条形长出来）别从头再放（settle.ts）。
      settleCssAnimations(replica);
      flight.own(() => replica.remove());
      fade(replica, [{ opacity: 1 }, { opacity: 1 }]);
      // 来处比面板宽 / 高：窗口裁切会伸出面板的盒子，伸出去那块没有底（白底只画在面板自己的盒子里），
      // 收回途中窗口右下角缺一块。垫一层和面板同色的底，盖满两者的并集。
      // 面板跟着窗口左上角平移（dialogWindowFrames），窗口在面板自己的坐标里总从 (0,0) 起，所以底也从 (0,0) 铺。
      // 底画在 .dialog-glass 和 ::after 上（面板本身透明），飞行期间经 --flight-w / --flight-h 撑到两者的并集（ModalDialog.vue）。
      // 撑大的那截跟着窗口一起收：底自己带一道裁切，最后一帧正好是面板的盒子（dialogFillFrames）。
      if (grow && from) {
        const fill = { width: Math.max(final.width, from.width), height: Math.max(final.height, from.height) };
        panel.style.setProperty('--flight-w', `${fill.width}px`);
        panel.style.setProperty('--flight-h', `${fill.height}px`);
        flight.own(() => { panel.style.removeProperty('--flight-w'); panel.style.removeProperty('--flight-h'); });
        const frames = dialogFillFrames(start, target, final, fill, parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0);
        const glass = panel.querySelector<HTMLElement>(':scope > .dialog-glass');
        if (glass) flight.add(glass, frames, shape);
        flight.add(panel, frames, { ...shape, pseudoElement: '::after' });
      }
    }
    if (content) fade(content, [{ opacity: NEARLY_HIDDEN }, { opacity: NEARLY_HIDDEN }]);
    hideSource(backdrop, source);
    if (closing && source) {
      // 真按钮在面板底下提前亮起来（[data-dialog-source="fading"] 不再被样式表压成透明，透明度交给这一段）。
      source.setAttribute('data-dialog-source', 'fading');
      // 信匣里那只信封是实的：落定时先在底下亮好、拷贝再淡掉，两份都半透明的话会暗一下。
      const [at, until] = bare && !source.closest('.shell-head') ? SOURCE_IN_OUTSIDE : sourceInFor(bare, coversRect(target, from ?? start));
      flight.add(source, [{ opacity: 1 }, { opacity: 1, offset: at }, { opacity: 0, offset: until }, { opacity: 0 }]);
    }
    // 开：窗口一开始长就换手（正文画好了就接，最早 4%）。
    // 以前只有小来处（一颗按钮，「动笔写信」的绿色块一直跟着走）这样，卡片这类大来处要等到
    // HANDOFF_EARLIEST（28%）——那是卡 → 整页用的门槛（窗口太小时满屏字挤在小框里），弹窗正文 1:1 贴在面板左上角，
    // 没有这个问题。等到 28% 时前冲曲线已经把窗口撑开了七成：亮着的页面上一整块空的深色面板、原卡的拷贝缩在左上角，
    // 约 200ms 后正文才淡进来（2026-11-15 用户 4K 录屏「黑块持续一段时间再消失_打开」，履历页年轮小结）。
    const earliest = 0.04;
    if (closing) {
      // 关：倒着放。内容在回程前段淡掉，替身接着亮起来（CLOSE_CONTENT_OUT / CLOSE_REPLICA_IN 上面的说明）。
      const landed = (span: readonly [number, number]): readonly [number, number] => [onShape(span[0]), onShape(span[1])];
      const apart = panel.querySelector('[data-words-apart]') !== null;
      const chip = from !== null && (isTile(from, target) || (!apart && isChip(from, target)));
      const leaving = chip ? chipSpan(0.1, 0.26) : apart ? APART_CONTENT_OUT : CLOSE_CONTENT_OUT;
      const swap = bare ? bareSwap(start, target) : null;
      const contentOut = swap ? swap.paper : landed(leaving);
      const replicaIn = swap ? swap.replica : landed(chip ? chipSpan(0.03, 0.12) : apart ? APART_REPLICA_IN : CLOSE_REPLICA_IN);
      if (content) fade(content, [{ opacity: NEARLY_HIDDEN }, { opacity: NEARLY_HIDDEN, offset: contentOut[0] }, { opacity: 1, offset: contentOut[1] }, { opacity: 1 }]);
      // 底层比替身早亮：内容一开始淡就铺上来源那块底（盖在淡掉的内容上），不留面板自己的深色实底在中间露一下。
      for (const layer of replicaLayers) {
        const [at, until] = layer === replica ? replicaIn : landed([chip ? leaving[0] : CLOSE_CONTENT_OUT[0] + 0.06, chip ? leaving[1] : CLOSE_CONTENT_OUT[1]]);
        fade(layer, [{ opacity: 1 }, { opacity: 1, offset: at }, { opacity: 0, offset: until }, { opacity: 0 }]);
      }
    } else {
      // 开：内容画好了（下一帧以后）才和替身换手，最早在 earliest。
      // 换得快、前后咬住一小截：替身退到一半内容就开始接。完全错开的话中间有一段空板，窗口又正长得最快，看着是先弹出一块空面板；
      // 从头到尾同时交叉又会把两份字叠在一起。
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!flight.running()) return;
        const step = HANDOFF_SPAN * 0.55;
        const at = Math.max(earliest, flight.progress());
        if (at + step * 2 >= 1) {
          flight.handoff({ show: content ? [content] : [], hide: replicaLayers }, earliest);
          return;
        }
        const below = replicaLayers.filter((layer) => layer !== replica);
        if (replica) fade(replica, handoffFrames(1, 0, at, step));
        const next = replica ? at + step * 0.4 : at;
        for (const layer of below) fade(layer, handoffFrames(1, 0, next, step));
        if (content) fade(content, handoffFrames(NEARLY_HIDDEN, 1, next, step));
      }));
    }
  }
  if (closing) flight.startFromEnd();
  lives.set(backdrop, live);
  return live;
}

const quickOpen = (backdrop: HTMLElement, panel: HTMLElement) => {
  for (const old of [...ghosts]) { old.flight.dispose(); removeGhost(old); }
  backdrop.animate([{ opacity: NEARLY_HIDDEN }, { opacity: 1 }], { duration: 180, easing: 'ease-out', fill: 'backwards', pseudoElement: '::before' });
  const quick = panel.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out', fill: 'backwards' });
  const done = () => landings.get(panel)?.resolve();
  quick.finished.then(done, done);
};

const quickClose = (backdrop: HTMLElement, panel: HTMLElement) => {
  detachAsPicture(backdrop, panel);
  for (const animation of backdrop.getAnimations({ subtree: true })) animation.cancel();
  const timing = { duration: 180, easing: 'ease-in', fill: 'forwards' as const };
  panel.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.95)' }], timing);
  const fade = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, pseudoElement: '::before' });
  const cleanup = () => { showSource(backdrop); backdrop.remove(); };
  fade.finished.then(cleanup, cleanup);
};

/** 第一次开的弹窗：至少看这么久（要过几帧才轮到 GPU 去画），最多等这么久。 */
const FIRST_LOOK_MS = 90;
const FIRST_WAIT_MS = 420;
/** 开过的弹窗，按里面装的是什么认。 */
const opened = new Set<string>();
const kindOf = (panel: HTMLElement): string =>
  panel.querySelector('.dialog-scroll')?.firstElementChild?.className ?? panel.firstElementChild?.className ?? panel.className;

/** `onEscape`：开到一半按 Esc 时调用（弹窗据此关掉自己，关的动画从此刻原路收回）。 */
const open = (backdrop: HTMLElement, panel: HTMLElement, origin: FlightOrigin | null, onEscape?: () => void) => {
  let resolve: () => void = () => undefined;
  landings.set(panel, { promise: new Promise<void>((r) => { resolve = r; }), resolve: () => resolve() });
  if (reducedMotion()) { quickOpen(backdrop, panel); return; }
  // 收到一半又开：同一个来处就从它此刻的进度接着长；别的来处让旧面板卸掉遮罩继续收拢回原处，新弹窗同步飞出（不瞬灭）。
  let resumeAt: number | null = null;
  let veilFrom = NEARLY_HIDDEN;
  for (const previous of [...ghosts]) {
    if (!previous.flight.running()) {
      previous.flight.dispose();
      removeGhost(previous);
      continue;
    }
    const same = previous.origin?.el && previous.origin.el === origin?.el
      && previous.panel.classList.contains('is-bare') === panel.classList.contains('is-bare');
    if (same && resumeAt === null) {
      resumeAt = shapeOfClose(previous.flight.progress());
      previous.flight.dispose();
      removeGhost(previous);
    } else {
      const seenVeil = Number(getComputedStyle(previous.backdrop, '::before').opacity) || NEARLY_HIDDEN;
      veilFrom = Math.max(veilFrom, seenVeil);
      previous.backdrop.classList.add('is-ghost-panel-only');
      previous.flight.hurry(RELAY_CLOSE_MS);
    }
  }
  const live = build(backdrop, panel, origin, false, veilFrom);
  if (!live) return;
  if (resumeAt !== null) {
    const at = openTimeFor(resumeAt);
    for (const animation of live.flight.anims) animation.currentTime = at * live.flight.duration;
  }
  // 这种弹窗第一次开：GPU 要现编译绘制管线、画里面的信封和邮票，占一两百毫秒。动画已经在放的话，这一段就被整个吞掉，
  // 画面从一个小方块一下跳到撑满。先停在按钮上（看着就是那颗按钮），等画好了再长；以后再开画好的都在，点下去就动。
  else if (!opened.has(kindOf(panel))) {
    const go = live.flight.hold();
    void whenFramesSteady(FIRST_WAIT_MS, 2, FIRST_LOOK_MS).then(go);
  }
  opened.add(kindOf(panel));
  if (onEscape) escapes.set(backdrop, onMotionEscape(() => { if (!live.flight.running()) return false; forgetEscape(backdrop); onEscape(); return true; }));
};

const close = (backdrop: HTMLElement, panel: HTMLElement, origin: FlightOrigin | null) => {
  forgetEscape(backdrop);
  // 已经化成灰飞走了（ashDissolve.ts）：不再挂回去缩一遍。
  if (backdrop.isConnected || backdrop.dataset.dissolved !== undefined) { showSource(backdrop); landings.get(panel)?.resolve(); return; }
  if (reducedMotion()) { quickClose(backdrop, panel); return; }
  detachAsPicture(backdrop, panel);
  // 面板刚挂回 body：里面的 CSS 入场动画（年轮小结的 bar-grow 之类）会从头再放一遍，直接放完（settle.ts）。
  settleCssAnimations(backdrop);
  for (const old of [...ghosts]) {
    if (old !== lives.get(backdrop) && !old.flight.running()) {
      old.flight.dispose();
      removeGhost(old);
    }
  }
  const current = lives.get(backdrop);
  const interruptedAt = current && current.flight.running() ? current.flight.progress() : null;
  current?.flight.dispose();
  const corner = interruptedAt !== null && interruptedAt < 1 ? current?.radius : undefined;
  const live = build(backdrop, panel, origin, true, NEARLY_HIDDEN, corner);
  if (live) {
    if (interruptedAt !== null && interruptedAt < 1) {
      const pos = Math.max(16, onShape(closeTimeFor(interruptedAt)) * live.flight.duration);
      const rate = pos < 150 ? -(pos / 150) : -1;
      for (const animation of live.flight.anims) {
        animation.currentTime = pos;
        animation.playbackRate = rate;
      }
    }
    ghosts.add(live);
  } else {
    removeGhost({ backdrop, panel, origin, closing: true, flight: null as unknown as Flight });
  }
};

export const dialogFlight = { open, close };
