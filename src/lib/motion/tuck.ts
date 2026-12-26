/**
 * 一张牌抽出去、不停地绕回来塞到整叠底下（反过来：从底下抽出来盖到最上面）。首页的卡叠和 PB 墙共用。
 *
 * 路是一整圈（时间曲线同信纸翻页，lib/letters/turn.ts）：抽出去时略微抬起、变大一点，完全让开整叠的那一刻换层次，
 * 回来时略小一点、从底下进去——谁在上谁在下一眼看得出来。只动 transform。
 */
import { progress, TURN_AT, type Pose } from '../letters/turn';

/** `k` 是大小。 */
export interface CardPose extends Pose { k: number }

const SAMPLES = 28;
const LIFT = 0.035;

const css = ({ x, y, r, k }: CardPose) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg) scale(${k.toFixed(4)})`;

/** 画面上此刻的样子：半路接着走、接着拖时从这里起。 */
export const poseNow = (el: HTMLElement): CardPose => {
  const at = getComputedStyle(el).transform;
  if (at === 'none') return { x: 0, y: 0, r: 0, k: 1 };
  const m = new DOMMatrixReadOnly(at);
  return { x: m.m41, y: m.m42, r: Math.atan2(m.m12, m.m11) * 180 / Math.PI, k: Math.hypot(m.m11, m.m12) };
};

export function tuckKeyframes({ from, to, out, sway, tilt, zFrom, zTo }: {
  from: CardPose; to: CardPose;
  /** 最远处：要离开整叠。 */
  out: { x: number; y: number };
  /** 出去时往这边偏、回来时偏到另一边，掉头的那一刻牌仍在动。 */
  sway: { x: number; y: number };
  tilt: number; zFrom: number; zTo: number;
}): Keyframe[] {
  const over = zFrom > zTo ? 1 : -1;
  const at = (s: number): CardPose => {
    const wave = Math.sin(Math.PI * s), loop = Math.sin(2 * Math.PI * s);
    const go = (a: number, b: number, far: number) => a + (b - a) * s + (far - (a + b) / 2) * wave;
    return {
      x: go(from.x, to.x, out.x) + sway.x * loop,
      y: go(from.y, to.y, out.y) + sway.y * loop,
      r: go(from.r, to.r, tilt),
      k: (from.k + (to.k - from.k) * s) * (1 + over * LIFT * loop),
    };
  };
  const frames: Keyframe[] = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    return { offset: t, transform: css(at(progress(t))), zIndex: String(t < TURN_AT ? zFrom : zTo) };
  });
  const turn = css(at(0.5));
  frames.splice(frames.findIndex((frame) => (frame.offset as number) >= TURN_AT), 0,
    { offset: TURN_AT, transform: turn, zIndex: String(zFrom) }, { offset: TURN_AT + 1e-4, transform: turn, zIndex: String(zTo) });
  return frames;
}
