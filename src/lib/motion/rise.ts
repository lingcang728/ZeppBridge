/**
 * 「出现」的内容从下方浮上来：位移走弹簧（略冲过头再回来），透明度单独一条不回弹的曲线。
 *
 * 只动独立的 `translate` / `scale` 和 `opacity`，不占 `transform`——卡片悬停抬起（v-tilt）、牌的旋转照旧。
 * 延迟期间停在起点（fill: backwards），放完不留痕迹，元素回到样式表的样子。
 * 减少动效 / 低特效时只淡入，不位移。
 */
import { reducedMotion, SPRINGS, springCurve, type Spring } from './cards/spring';

export interface RiseOptions {
  /** 相邻两个之间错开多少毫秒。 */
  stagger?: number;
  /** 第一个开始前等多久。 */
  delay?: number;
  /** 位移用哪根弹簧，默认 `bouncy`。 */
  spring?: Spring;
  /** 起点在下方多远（CSS 长度，可以是百分比——相对元素自身高度）。 */
  distance?: string;
  /** 起点缩放（1 = 不缩放）。 */
  scale?: number;
  /** 透明度走多久；默认是弹簧时长的一半。 */
  fade?: number;
}

const FADE_EASE = 'cubic-bezier(.2, .8, .2, 1)';

/** 一组元素依次浮上来，返回放出去的全部动画（位移 + 透明度）。 */
export const riseIn = (els: Iterable<Element>, options: RiseOptions = {}): Animation[] => {
  const list = [...els].filter((el) => el.isConnected);
  if (!list.length) return [];
  const stagger = options.stagger ?? 40;
  const delay = options.delay ?? 0;
  if (reducedMotion()) {
    return list.map((el, i) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: delay + i * Math.min(stagger, 20), easing: 'ease', fill: 'backwards' }));
  }
  const { easing, duration } = springCurve(options.spring ?? SPRINGS.bouncy);
  const fade = options.fade ?? Math.round(duration * 0.5);
  const scale = options.scale ?? 1;
  const out: Animation[] = [];
  list.forEach((el, i) => {
    const at = delay + i * stagger;
    const from: Keyframe = { translate: `0 ${options.distance ?? '18px'}` };
    const to: Keyframe = { translate: '0 0' };
    if (scale !== 1) { from.scale = String(scale); to.scale = '1'; }
    out.push(el.animate([from, to], { duration, easing, delay: at, fill: 'backwards' }));
    out.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fade, easing: FADE_EASE, delay: at, fill: 'backwards' }));
  });
  return out;
};

/** 按排分组：顶边相差不到 `tolerance` 像素的算同一排，排内按左边排序。用来让同一排的卡从左到右依次冒出。 */
export const rowsOf = <T extends Element>(els: T[], tolerance = 6): T[][] => {
  const measured = els.map((el) => ({ el, rect: el.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
  const rows: Array<Array<{ el: T; rect: DOMRect }>> = [];
  for (const item of measured) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0]!.rect.top - item.rect.top) <= tolerance) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => row.sort((a, b) => a.rect.left - b.rect.left).map((item) => item.el));
};
