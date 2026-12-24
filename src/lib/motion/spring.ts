/**
 * 一根弹簧：位置追着目标走，半路改目标、改软硬都接着此刻的位置和速度，不会断一下。
 * 用在手拖着的东西上（心情的脸、杯子、杠铃片、经期的带子）。减少动态效果时直接到位。
 */
import { lessMotion } from './lessMotion';

export interface Spring {
  readonly x: number;
  readonly v: number;
  readonly to: number;
  readonly running: boolean;
  /** 刚度和阻尼：按在手里时紧，松手后软。 */
  feel: (stiffness: number, damping: number) => void;
  go: (to: number, velocity?: number) => void;
  set: (x: number) => void;
  stop: () => void;
}

/** 积分步长（秒）：帧率掉下来时也走同一条线。 */
const STEP = 0.004;

export const createSpring = (start: number, write: (x: number, v: number) => void, stiffness = 210, damping = 24, settled?: () => void): Spring => {
  let x = start;
  let v = 0;
  let to = start;
  let k = stiffness;
  let c = damping;
  let raf = 0;
  let before = 0;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const land = () => { stop(); x = to; v = 0; write(x, v); settled?.(); };
  const tick = (now: number) => {
    const dt = Math.min(0.04, Math.max(0.001, (now - before) / 1000));
    before = now;
    const steps = Math.ceil(dt / STEP);
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) { v += ((to - x) * k - v * c) * h; x += v * h; }
    if (Math.abs(to - x) < 0.002 && Math.abs(v) < 0.02) { land(); return; }
    raf = requestAnimationFrame(tick);
    write(x, v);
  };
  return {
    get x() { return x; },
    get v() { return v; },
    get to() { return to; },
    get running() { return raf !== 0; },
    feel: (nextK, nextC) => { k = nextK; c = nextC; },
    go: (next, velocity) => {
      to = next;
      if (velocity !== undefined) v = velocity;
      if (lessMotion() || document.hidden) { land(); return; }
      if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); }
    },
    set: (next) => { stop(); x = to = next; v = 0; write(x, v); },
    stop,
  };
};
