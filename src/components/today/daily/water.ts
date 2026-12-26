/**
 * 瓶子里的水：一排水柱，左右拉扯着起伏。倒进来的水砸在哪根上，波就从哪儿往两边走、碰到瓶壁弹回来；
 * 瓶子歪了，水面朝着真正的水平去，冲过头再荡回来。坐标是瓶子自己的（宽 128、高 220），水面高度往下为正。
 */
export const WIDTH = 128;
const COLUMNS = 33;
const STEP = WIDTH / (COLUMNS - 1);
/** 每一小步 1/120 秒：掉帧时多走几步，波不会炸开。 */
const TICK = 1 / 120;

interface Bubble { x: number; y: number; r: number; speed: number; sway: number }
/** 砸起来的水花。 */
interface Drop { x: number; y: number; vx: number; vy: number; r: number }
const DROP_PULL = 1500;

export const createWater = () => {
  const height = new Float32Array(COLUMNS);
  const speed = new Float32Array(COLUMNS);
  const bubbles: Bubble[] = [];
  const drops: Drop[] = [];
  let spare = 0;
  let clock = 0;

  /** 水面在 `x` 这里被往下按一下，两边跟着鼓起来。 */
  const poke = (x: number, force: number) => {
    const at = Math.min(COLUMNS - 6, Math.max(5, Math.round(x / STEP)));
    speed[at]! += force;
    speed[at - 1]! += force * 0.5;
    speed[at + 1]! += force * 0.5;
    speed[at - 4]! -= force * 0.45;
    speed[at + 4]! -= force * 0.45;
  };

  /** 往前走 `dt` 秒。`lean`：瓶子歪了多少（弧度）；`hit`：水正砸在哪、有多猛（没在倒就没有）；`surface` 是水面高度。 */
  const step = (dt: number, lean: number, hit: { x: number; force: number } | null, surface: number, floor: number) => {
    clock += dt;
    spare = Math.min(spare + dt, 0.05);
    const slope = Math.tan(Math.max(-0.7, Math.min(0.7, lean)));
    while (spare >= TICK) {
      spare -= TICK;
      const middle = (COLUMNS - 1) / 2;
      if (hit) poke(hit.x, (110 + Math.random() * 90) * hit.force * TICK * 9);
      for (let i = 0; i < COLUMNS; i += 1) {
        const left = height[Math.max(0, i - 1)]!, right = height[Math.min(COLUMNS - 1, i + 1)]!;
        const rest = -(i - middle) * STEP * slope;
        speed[i]! += ((left + right - 2 * height[i]!) * 2600 + (rest - height[i]!) * 46) * TICK;
        speed[i]! *= 0.984;
      }
      let sum = 0;
      for (let i = 0; i < COLUMNS; i += 1) { height[i]! += speed[i]! * TICK; sum += height[i]!; }
      // 水不会多也不会少。
      for (let i = 0; i < COLUMNS; i += 1) height[i]! -= sum / COLUMNS;
    }
    if (hit && Math.random() < dt * 34) {
      bubbles.push({ x: hit.x + (Math.random() - 0.5) * 26, y: Math.min(floor - 8, surface + 26 + Math.random() * 44), r: 1.2 + Math.random() * 2.4, speed: 34 + Math.random() * 30, sway: Math.random() * 7 });
    }
    for (let i = bubbles.length - 1; i >= 0; i -= 1) {
      const bubble = bubbles[i]!;
      bubble.y -= bubble.speed * dt;
      if (bubble.y < surface + 2) bubbles.splice(i, 1);
    }
    if (hit && Math.random() < dt * 46) {
      const side = Math.random() < 0.5 ? -1 : 1;
      drops.push({ x: hit.x + side * 4, y: surface - 2, vx: side * (18 + Math.random() * 62), vy: -(80 + Math.random() * 150) * hit.force, r: 0.8 + Math.random() * 1.5 });
    }
    for (let i = drops.length - 1; i >= 0; i -= 1) {
      const drop = drops[i]!;
      drop.vy += DROP_PULL * dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      if (drop.vy > 0 && drop.y > surface) { poke(drop.x, 14 * drop.r); drops.splice(i, 1); }
    }
  };

  /** 水面还在动没有（不算那点一直有的微波）。 */
  const calm = () => !bubbles.length && !drops.length && speed.every((value) => Math.abs(value) < 0.6) && height.every((value) => Math.abs(value) < 0.15);

  /** 把水面描成一条顺滑的线；`lag`：里层那道水慢半拍、浅一点。 */
  const trace = (path: Path2D, surface: number, lag: number, ripple: number) => {
    const at = (i: number) => surface + height[i]! * (lag ? 0.72 : 1) + ripple * Math.sin(clock * (lag ? 1.5 : 2.1) + i * (lag ? 0.42 : 0.3) + lag);
    path.moveTo(-4, at(0));
    for (let i = 0; i < COLUMNS - 1; i += 1) path.quadraticCurveTo(i * STEP, at(i), (i + 0.5) * STEP, (at(i) + at(i + 1)) / 2);
    path.lineTo(WIDTH + 4, at(COLUMNS - 1));
  };
  return { step, poke, calm, trace, bubbles, drops, sway: (bubble: Bubble) => bubble.x + Math.sin(clock * 6 + bubble.sway) * 1.6, clock: () => clock };
};
