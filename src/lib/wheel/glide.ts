/**
 * 一格一格停的滑动：日期滚轮（WheelColumn）和经期的日子尺（today/CyclePanel）共用一套手感。
 *
 * 松手时的速度原样带进后面这段滑行，不从零重新起步——以前松手那一刻先顿一下再滑。
 * 终点按速度估出来、落在整格上；滑行是一条不回弹的弹簧，快慢跟着「还有多远、现在多快」走：
 * 甩得远就慢慢减速，挪一格就利落停下。
 */
export interface GlideOptions {
  read: () => number;
  write: (position: number) => void;
  /** 最后一格的下标。 */
  last: () => number;
  /** 终点定下来的那一刻（不等停稳）和真正停稳时各叫一次。 */
  settle: (index: number) => void;
  moving?: (is: boolean) => void;
  reduced: () => boolean;
}

/** 松手后按这个速度再滑多久（秒）：估终点用。 */
const COAST = 0.32;
const STIFF = 18;
const SOFT = 2 / COAST;
/** 速度取松手前这一小段的平均，单个事件的抖动不算数。 */
const WINDOW_MS = 90;

export const createGlide = (options: GlideOptions) => {
  let target = options.read();
  let velocity = 0;
  let omega = STIFF;
  let raf = 0;
  let before = 0;
  let trail: { at: number; time: number }[] = [];
  const clamp = (value: number) => Math.min(options.last(), Math.max(0, value));

  const halt = () => { cancelAnimationFrame(raf); raf = 0; before = 0; };
  const tick = (now: number) => {
    const dt = Math.min(34, before ? now - before : 16.7) / 1000;
    before = now;
    const gap = options.read() - target;
    // 临界阻尼的解析解：帧率高低走的是同一条线。
    const pull = velocity + omega * gap;
    const decay = Math.exp(-omega * dt);
    const next = target + (gap + pull * dt) * decay;
    velocity = (velocity - omega * pull * dt) * decay;
    if (Math.abs(next - target) < 0.004 && Math.abs(velocity) < 0.05) {
      velocity = 0;
      halt();
      options.write(target);
      options.moving?.(false);
      options.settle(target);
      return;
    }
    options.write(next);
    raf = requestAnimationFrame(tick);
  };
  const run = () => {
    options.settle(target);
    if (options.reduced()) { halt(); velocity = 0; options.write(target); options.moving?.(false); return; }
    if (!raf) { options.moving?.(true); raf = requestAnimationFrame(tick); }
  };

  return {
    get target() { return target; },
    get running() { return raf !== 0; },
    /** 转到某一格；连着拨时一路追着新的终点走。 */
    to: (index: number) => { target = clamp(Math.round(index)); omega = STIFF; run(); },
    /** 手按上来：就地停住。 */
    grab: () => { halt(); velocity = 0; trail = []; },
    /** 手拖着走：记下位置，好在松手时算速度。 */
    drag: (position: number, time: number) => {
      trail.push({ at: position, time });
      while (trail.length > 2 && time - trail[0]!.time > WINDOW_MS) trail.shift();
      options.write(position);
    },
    release: (time: number) => {
      const first = trail[0];
      const end = trail[trail.length - 1];
      const fresh = first && end && time - end.time < WINDOW_MS && end.time > first.time;
      velocity = fresh ? ((end.at - first.at) / (end.time - first.time)) * 1000 : 0;
      const at = options.read();
      target = clamp(Math.round(at + velocity * COAST));
      const gap = target - at;
      // 往回收（拖过了头、或取整到了身后那格）时速度方向不对，交给弹簧自己拉回来。
      if (gap * velocity <= 0) velocity = 0;
      omega = gap && velocity ? Math.min(STIFF, Math.max(SOFT, (2 * velocity) / gap)) : STIFF;
      trail = [];
      run();
    },
    stop: halt,
  };
};
