import { followersOf } from './reflow';
import { lessMotion } from './lessMotion';
import { paced } from './timing';

/**
 * 列表里的一块在原地展开 / 收起，排版只算一次：下面的行和卡只平移，这一块和外框用裁切跟着露出来。
 * 逐帧改高度的话（foldBox.ts），长列表每一帧都要把后面整页重排一遍。
 * 半路反过来点：从此刻露出来的那么多接着走。
 */
const EASE = 'cubic-bezier(.32, .72, .24, 1)';
const running = new WeakMap<HTMLElement, { height: number; runs: Animation[] }>();

/** 此刻露出来几成。 */
const openness = (node: HTMLElement, height: number, fallback: number) => {
  if (!running.has(node)) return fallback;
  const cut = /inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(node).clipPath);
  return cut ? 1 - Number(cut[1]) / height : fallback;
};

const play = (el: Element, open: boolean, done: () => void, frame?: string) => {
  const node = el as HTMLElement;
  if (lessMotion()) { done(); return; }
  const height = node.offsetHeight;
  const from = openness(node, height, open ? 0 : 1), to = open ? 1 : 0;
  running.get(node)?.runs.forEach((run) => run.cancel());
  const hidden = (at: number) => (1 - at) * height;
  const timing = { duration: paced(open ? 420 : 340), easing: EASE, fill: 'both' as const };
  const limit = window.innerHeight + height + 200;
  const card = frame ? node.closest<HTMLElement>(frame) : null;
  const round = card ? getComputedStyle(card).borderRadius : '0px';
  const next = followersOf(node).filter((each) => each.getBoundingClientRect().top < limit && getComputedStyle(each).position !== 'sticky');
  const runs = [
    node.animate([{ clipPath: `inset(0px 0px ${hidden(from)}px)`, opacity: from }, { clipPath: `inset(0px 0px ${hidden(to)}px)`, opacity: to }], timing),
    ...(card ? [card.animate([{ clipPath: `inset(0px 0px ${hidden(from)}px round ${round})` }, { clipPath: `inset(0px 0px ${hidden(to)}px round ${round})` }], timing)] : []),
    ...next.map((each) => each.animate([{ transform: `translateY(${-hidden(from)}px)` }, { transform: `translateY(${-hidden(to)}px)` }], { ...timing, composite: 'add' })),
  ];
  const mine = { height, runs };
  running.set(node, mine);
  runs[0]!.finished.then(() => {
    if (running.get(node) !== mine) return;
    running.delete(node);
    // 先换排版（收起时这一块在这里拿掉），同一刻撤掉动画，画面不变。
    done();
    runs.forEach((run) => run.cancel());
  }, () => undefined);
};

/** `frame`：装着它的那张卡（选择器），下沿跟着走。 */
export const flowIn = (el: Element, done: () => void, frame?: string): void => play(el, true, done, frame);
export const flowOut = (el: Element, done: () => void, frame?: string): void => play(el, false, done, frame);
