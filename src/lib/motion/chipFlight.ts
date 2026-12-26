/**
 * 一张卡 ↔ 一枚胶囊（或一条窄条）的窗口形变：今日一问按 × 在原处收成一条，点它再长回来。
 *
 * 路径和卡 ↔ 页同一条（lib/motion/window.ts）：一个 fixed 的框沿弧线从起点矩形走到终点矩形，
 * 圆角整段是同一个值（卡的圆角；胶囊那一端浏览器自动夹成半圆），不拉伸任何东西。
 * 动的是框自己的 left / top / width / height，不是 clip-path：裁切在合成器上比里面的 transform 慢两三帧，
 * 走得快时框和字能错开几十像素，胶囊的字被切掉一截。框只有一张卡大、和页面互不影响排版，每帧重排它很便宜。
 * 板底铺卡的实色；卡自带底色（年度回顾的米色横条）时再铺一层那个颜色，在两份拷贝交接时淡掉。
 * 卡和胶囊各拷一份（lib/motion/replica.ts），钉在框的左上角、1:1 不缩放：起点那份先淡掉，终点那份再淡入。
 */
import { quietGlass } from './quietGlass';
import { cardReplica, ownTone, windowPoses, WINDOW_OFFSETS, type WindowRect } from './window';

const r2 = (value: number) => Number(value.toFixed(2));
const rectOf = (el: Element): WindowRect => {
  const box = el.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
};
const frameOf = (rect: WindowRect) => ({ left: `${r2(rect.left)}px`, top: `${r2(rect.top)}px`, width: `${r2(rect.width)}px`, height: `${r2(rect.height)}px` });

export interface CardChipFlight {
  /** 放完（或被取消）。 */
  finished: Promise<void>;
  /** 撤掉整块板（真元素接上之后调）。 */
  remove: () => void;
}

/**
 * 起点、终点各给一个元素（拷贝在调用这一刻按它们的样子拍下）；`fromRect` / `toRect` 覆盖量到的框
 * （长回来时卡还没长开，终点给它长开后的框）。
 */
export function flyCardChip(options: {
  from: HTMLElement;
  to: HTMLElement;
  fromRect?: WindowRect;
  toRect?: WindowRect;
  /** 数字，或四个角各写一个（两头四个角一样才不会在落定时变一下）。 */
  radius: number | string;
  duration: number;
  easing: string;
}): CardChipFlight {
  const from = options.fromRect ?? rectOf(options.from);
  const to = options.toRect ?? rectOf(options.to);
  const fromCopy = cardReplica(options.from).el;
  const toCopy = cardReplica(options.to).el;
  // 拷贝按元素此刻的框拍；给了覆盖框时按覆盖框的大小摆（长回来那一端：卡此刻还是 0 高）。
  for (const [copy, rect] of [[fromCopy, from], [toCopy, to]] as const) {
    Object.assign(copy.style, frameOf({ left: 0, top: 0, width: rect.width, height: rect.height }));
  }

  const plate = document.createElement('div');
  plate.setAttribute('aria-hidden', 'true');
  plate.dataset.morphLayer = '';
  Object.assign(plate.style, {
    position: 'fixed', ...frameOf(from), borderRadius: typeof options.radius === 'number' ? `${options.radius}px` : options.radius,
    zIndex: '20', pointerEvents: 'none', overflow: 'hidden', contain: 'strict', background: 'var(--mat-card-solid)',
  });
  const cardIsFrom = from.width * from.height >= to.width * to.height;
  // 传进来的可能是只管占位的外层，底色画在它里面那张卡上。
  const card = cardIsFrom ? options.from : options.to;
  const tone = ownTone(card) ?? ownTone(card.firstElementChild);
  const fill = tone ? document.createElement('div') : null;
  if (fill) {
    Object.assign(fill.style, { position: 'absolute', inset: '0', background: tone });
    plate.append(fill);
  }
  plate.append(fromCopy, toCopy);
  document.body.appendChild(plate);
  // 底色交给铺满的那一层画：卡的拷贝再带一份，两层半透明叠着的地方就比旁边深一块，边上看得出一条缝。
  if (tone) {
    const copy = cardIsFrom ? fromCopy : toCopy;
    for (const el of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
      if (getComputedStyle(el).backgroundColor === tone) Object.assign(el.style, { background: 'none', boxShadow: 'none' });
    }
  }

  quietGlass(options.duration);
  const poses = windowPoses({ rect: from, anchor: { x: from.left, y: from.top } }, { rect: to, anchor: { x: to.left, y: to.top } });
  // 同一处收矮、长高：不走弧线。弧线的竖直方向先到位，底下跟着挪的几块是匀着走的，中间会露出一道宽缝。
  const inPlace = Math.abs(from.left - to.left) < 1 && Math.abs(from.width - to.width) < 1;
  const timing = { duration: options.duration, easing: options.easing, fill: 'forwards' as const };
  // 透明度按时间线性走，先后交接：两份的字不在同一处，一起半透明就成了叠影。
  const fromFade: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.06 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }];
  const toFade: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: 0.26 }, { opacity: 1, offset: 0.55 }, { opacity: 1 }];
  const fillFade: Keyframe[] = [{ opacity: 1 }, { opacity: 1, offset: 0.1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }];
  const animations = [
    plate.animate(inPlace ? [frameOf(from), frameOf(to)] : poses.map((pose, i) => ({ offset: WINDOW_OFFSETS[i], ...frameOf(pose.rect) })), timing),
    fromCopy.animate(fromFade, { duration: options.duration, fill: 'forwards' }),
    toCopy.animate(toFade, { duration: options.duration, fill: 'forwards' }),
    ...(fill ? [fill.animate(cardIsFrom ? fillFade : fillFade.map((f) => ({ ...f, opacity: 1 - Number(f.opacity) })), { duration: options.duration, fill: 'both' })] : []),
  ];
  const finished = Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(() => undefined);
  return { finished, remove: () => plate.remove() };
}
