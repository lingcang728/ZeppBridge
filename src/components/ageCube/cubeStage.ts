/**
 * 年龄魔方的动画：拧（约 1.5 秒）→ 炸开、绕成一圈 → 从左到右落成像素数字。前后约 3.2 秒，一条时间线走到底，
 * 中间没有停顿；点一下或按 Esc 直接落到结果。只改 transform 和 opacity，不用画布、不用粒子。
 *
 * 节点由 CubeStage.vue 画好交进来，这里只管每一帧摆在哪儿。停下来之后没有任何循环在跑。
 */
import {
  add, clamp01, cross, CUBE_VIEW, dot, easeInOut, easeOut, euler, FACES, facingFront, HOMES, ID, lerp, mix, norm, normalOf, qAxis, qConj, qFromTo, qMat, qMul,
  qNorm, qRot, qSlerp, scale, seatDigits, smooth, type Quat, type Vec,
} from './cubeMath';
import type { AgeFactor } from '../../types/bodyAge';

export interface CubieNodes { el: HTMLElement; /** 和 FACES 同序。 */ shades: HTMLElement[] }
export interface StageNodes { world: HTMLElement; shadow: HTMLElement; glow: HTMLElement; cubies: CubieNodes[] }
export interface StageOptions {
  counted: (factor: AgeFactor) => boolean;
  /** 背光的那一面压多暗（跟主题走）。 */
  shade: () => number;
  /** 六面依次亮一下：亮哪一面，结束是 null。 */
  onFactor?: (factor: AgeFactor | null) => void;
}
export type StagePose = 'cube' | 'number' | 'moving';

const PITCH = 62;
const PIXEL = 54;
const DIGIT_SCALE = 0.87;
const NUMBER_VIEW = euler(-6, 10);
const LIGHT = norm([-0.35, -0.55, 0.85]);
/** 点某一面时，那一面朝向哪儿：略偏一点，看得出是立体的。 */
const LOOK: Vec = norm([-0.3, 0.32, 1]);

const TWISTS: ReadonlyArray<readonly [axis: 0 | 1 | 2, layer: number, dir: number]> = [[1, -1, 1], [0, 1, -1], [2, 1, 1], [1, 1, -1], [0, -1, 1]];
const TWIST_MS = 300;
const TWISTING = TWISTS.length * TWIST_MS;
const BURST_AT = TWISTING + 120;
/** 炸开多久以后开始往数字上落，第一列和最后一列差多久，每块落多久。 */
const GATHER_AFTER = 560;
const GATHER_SPREAD = 380;
const GATHER_MS = 640;
export const PLAY_MS = BURST_AT + GATHER_AFTER + GATHER_SPREAD + GATHER_MS;
const FACTOR_ORDER: readonly AgeFactor[] = ['resting_hr', 'steps', 'sleep', 'aerobic', 'vo2max', 'strength'];

interface Cubie { home: Vec; grid: Vec; q: Quat; p: Vec; s: number; o: number; shown: number; shades: number[] }

/** 每块自己的一点参差：固定的序列，同一个数每次炸得一样。 */
const jitter = (index: number, salt: number) => {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class CubeStage {
  private cubies: Cubie[] = HOMES.map((home) => ({ home, grid: home, q: ID, p: scale(home, PITCH), s: 1, o: 1, shown: 1, shades: [] }));
  private view: Quat = CUBE_VIEW;
  private run = 0;
  private hurry = false;
  private spinning = false;
  pose: StagePose = 'cube';

  constructor(private readonly nodes: StageNodes, private readonly options: StageOptions) { this.paint(); }

  /* ---------- 画 ---------- */
  private paint() {
    const m = qMat(this.view);
    this.nodes.world.style.transform = `matrix3d(${m[0]},${m[3]},${m[6]},0,${m[1]},${m[4]},${m[7]},0,${m[2]},${m[5]},${m[8]},0,0,0,0,1)`;
    const depth = this.options.shade();
    this.cubies.forEach((cubie, index) => {
      const node = this.nodes.cubies[index]!;
      const r = qMat(cubie.q).map((v) => v * Math.max(cubie.s, 0.001));
      node.el.style.transform = `matrix3d(${r[0]},${r[3]},${r[6]},0,${r[1]},${r[4]},${r[7]},0,${r[2]},${r[5]},${r[8]},0,${cubie.p[0]},${cubie.p[1]},${cubie.p[2]},1)`;
      if (cubie.shown !== cubie.o) {
        cubie.shown = cubie.o;
        // preserve-3d 的元素自己不能半透明（会被压平），所以落在它的六面上。
        node.el.style.setProperty('--fade', cubie.o.toFixed(3));
        node.el.style.visibility = cubie.o <= 0 ? 'hidden' : '';
      }
      const turn = qMul(this.view, cubie.q);
      FACES.forEach((face, at) => {
        const n = qRot(turn, face.normal);
        if (n[2] < -0.05) return;
        const shade = Math.round(depth * (1 - Math.max(0, dot(n, LIGHT))) * 100) / 100;
        if (cubie.shades[at] !== shade) { cubie.shades[at] = shade; node.shades[at]!.style.opacity = String(shade); }
      });
    });
  }
  /** 换了主题：明暗重算一遍。 */
  repaint() { this.cubies.forEach((cubie) => { cubie.shades = []; }); this.paint(); }
  private light(glow: number, size: number, shadow: number) {
    this.nodes.glow.style.opacity = glow.toFixed(3);
    this.nodes.glow.style.transform = `scale(${size.toFixed(3)})`;
    this.nodes.shadow.style.opacity = shadow.toFixed(3);
  }

  /* ---------- 时间 ---------- */
  /** 从 `from` 毫秒走到 `ms`；被下一个动作打断时返回 false。 */
  private tween(ms: number, frame: (elapsed: number) => void, from = 0): Promise<boolean> {
    this.run += 1;
    const run = this.run;
    this.hurry = false;
    return new Promise((resolve) => {
      let start: number | null = null;
      const step = (now: number) => {
        if (run !== this.run) { resolve(false); return; }
        start ??= now - from;
        const elapsed = this.hurry ? ms : Math.min(ms, now - start);
        frame(elapsed);
        this.paint();
        if (elapsed >= ms) resolve(true); else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  /** 直接落到这一段的结果。 */
  skip() { this.hurry = true; }
  dispose() { this.run += 1; this.spinning = false; }

  /* ---------- 直接摆好（少动效、平时打开） ---------- */
  showCube() {
    this.dispose();
    this.cubies.forEach((cubie) => { cubie.grid = cubie.home; cubie.q = ID; cubie.p = scale(cubie.home, PITCH); cubie.s = 1; cubie.o = 1; });
    this.view = CUBE_VIEW;
    this.pose = 'cube';
    this.light(0, 1, 1);
    this.paint();
  }
  showNumber(value: number) {
    this.showCube();
    this.settle(this.targets(value, this.cubies.map((cubie) => cubie.home)));
  }
  private targets(value: number, spots: readonly Vec[]) {
    const seats = seatDigits(value, spots, this.options.counted);
    const [left, right] = [seats[0]!.cell[0], seats[seats.length - 1]!.cell[0]];
    return this.cubies.map((_, index) => {
      const seat = seats.find((one) => one.cubie === index);
      return seat ? { p: scale(seat.cell, PIXEL), normal: seat.normal, order: right > left ? (seat.cell[0] - left) / (right - left) : 0 } : null;
    });
  }
  private settle(targets: ReturnType<CubeStage['targets']>) {
    this.cubies.forEach((cubie, index) => {
      const target = targets[index];
      cubie.s = target ? DIGIT_SCALE : 0;
      cubie.o = target ? 1 : 0;
      if (target) { cubie.p = target.p; cubie.q = facingFront(cubie.q, target.normal); }
    });
    this.view = NUMBER_VIEW;
    this.pose = 'number';
    this.light(0, 1, 0);
    this.paint();
  }

  /* ---------- 拧 ---------- */
  private twist(count: number) {
    let done = 0;
    let held: { cubie: Cubie; q: Quat; p: Vec }[] | null = null;
    const turn = (index: number, t: number) => {
      const [axis, layer, dir] = TWISTS[index % TWISTS.length]!;
      held ??= this.cubies.filter((cubie) => cubie.grid[axis] === layer).map((cubie) => ({ cubie, q: cubie.q, p: cubie.p }));
      const r = qAxis([axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0], dir * Math.PI / 2 * smooth(t));
      for (const one of held) { one.cubie.q = qMul(r, one.q); one.cubie.p = qRot(r, one.p); }
    };
    return (moves: number) => {
      while (done < Math.min(count, Math.floor(moves))) {
        turn(done, 1);
        for (const { cubie } of held!) {
          const at = scale(cubie.p, 1 / PITCH);
          cubie.grid = [Math.round(at[0]) || 0, Math.round(at[1]) || 0, Math.round(at[2]) || 0];
          cubie.p = scale(cubie.grid, PITCH);
        }
        held = null;
        done += 1;
      }
      if (done < count && moves > done) turn(done, moves - done);
    };
  }
  /** 一直拧，直到 `stop` 或下一个动作（同步数据的时候）。 */
  async spin() {
    if (this.pose !== 'cube') return;
    this.pose = 'moving';
    this.spinning = true;
    let on = true;
    while (on && this.spinning) {
      const twist = this.twist(TWISTS.length);
      const from = this.view;
      on = await this.tween(TWISTS.length * 420, (ms) => {
        twist(ms / 420);
        this.view = qMul(qAxis(norm([0.2, 1, 0.1]), Math.PI * 2 * ms / (TWISTS.length * 420)), from);
      });
    }
    if (on) this.pose = 'cube';
  }
  stopSpin() { this.spinning = false; }

  /* ---------- 拧 → 炸开 → 数字 ---------- */
  /** `quick`：不拧，直接炸开（从魔方切回数字）。返回 false = 被别的动作接手了。 */
  async play(value: number, quick = false): Promise<boolean> {
    if (this.pose === 'number') this.showCube();
    this.pose = 'moving';
    const twist = this.twist(TWISTS.length);
    const from = this.view;
    const begin = quick ? TWISTING : 0;
    let burst: ReturnType<CubeStage['burst']> | null = null;
    let lit: AgeFactor | null = null;
    const finished = await this.tween(PLAY_MS, (ms) => {
      if (!quick) twist(ms / TWIST_MS);
      const next = ms < TWISTING ? FACTOR_ORDER[Math.floor(ms / TWISTING * FACTOR_ORDER.length)]! : null;
      if (next !== lit) { lit = next; this.options.onFactor?.(next); }
      if (!burst) {
        // 越转越快，转着就收紧、炸开，中间不停。跨过炸开那一刻的那一帧也先走到头，起点才不随帧率变。
        const t = clamp01((ms - begin) / (BURST_AT - begin));
        this.view = quick ? from : qMul(qAxis(norm([0.3, 1, 0.15]), Math.PI * 1.5 * t * t), from);
        const pinch = smooth(clamp01((ms - TWISTING) / (BURST_AT - TWISTING)));
        if (ms >= TWISTING) this.cubies.forEach((cubie) => { cubie.p = scale(cubie.grid, PITCH * (1 - 0.12 * pinch)); });
        this.light(0.5 * smooth(clamp01((ms - TWISTING + 260) / 380)), 0.7 + 0.2 * pinch, 1);
        if (ms < BURST_AT) return;
        burst = this.burst(value);
      }
      burst(ms - BURST_AT);
    }, begin);
    if (!finished) { if (lit) this.options.onFactor?.(null); return false; }
    this.pose = 'number';
    return true;
  }
  private burst(value: number) {
    // 换成数字的视角来算，画面上不变：方块的位置和姿态一起转过去。
    const shift = qMul(qConj(NUMBER_VIEW), this.view);
    this.view = NUMBER_VIEW;
    const parts = this.cubies.map((cubie, index) => {
      const p = qRot(shift, cubie.p);
      const flat = Math.hypot(p[0], p[1]);
      return {
        p,
        q: qMul(shift, cubie.q),
        angle: flat > 8 ? Math.atan2(p[1], p[0]) : jitter(index, 1) * Math.PI * 2,
        radius: 0.8 + 0.4 * jitter(index, 2),
        depth: (jitter(index, 3) - 0.5) * 150 + p[2] * 0.4,
        axis: norm([jitter(index, 4) - 0.5, jitter(index, 5) - 0.5, jitter(index, 6) - 0.5]),
        turns: 2.2 + 2.4 * jitter(index, 7),
        landing: null as Quat | null,
      };
    });
    /** 炸开以后绕着空的中心流动的那一圈。 */
    const ring = (part: (typeof parts)[number], ms: number): Vec => {
      const angle = part.angle + 1.9 * (1 - Math.exp(-ms / 900));
      return [Math.cos(angle) * 225 * part.radius, Math.sin(angle) * 150 * part.radius, part.depth];
    };
    const targets = this.targets(value, parts.map((part) => scale(ring(part, GATHER_AFTER), 1 / PIXEL)));
    return (ms: number) => {
      const out = easeOut(clamp01(ms / 620));
      this.cubies.forEach((cubie, index) => {
        const part = parts[index]!;
        const target = targets[index];
        const orbit = mix(part.p, ring(part, ms), out);
        const tumble = qMul(qAxis(part.axis, part.turns * (1 - Math.exp(-ms / 650))), part.q);
        if (!target) {
          const gone = smooth(clamp01((ms - 180) / 620));
          cubie.p = orbit; cubie.q = tumble; cubie.s = 1 - gone; cubie.o = 1 - gone;
          return;
        }
        const t = clamp01((ms - GATHER_AFTER - GATHER_SPREAD * target.order) / GATHER_MS);
        if (t > 0) part.landing ??= facingFront(tumble, target.normal);
        const land = easeInOut(t);
        cubie.p = mix(orbit, target.p, land);
        cubie.q = part.landing ? qSlerp(tumble, part.landing, smooth(clamp01(t * 1.15))) : tumble;
        cubie.s = lerp(lerp(1, 0.8, out), DIGIT_SCALE, land);
        cubie.o = 1;
      });
      const fade = 1 - smooth(clamp01(ms / 480));
      this.light(0.5 * fade, 0.9 + 0.9 * out, fade * fade);
    };
  }

  /** 数字的方块绕半圈飞回去，重新拼成魔方。 */
  async toCube(): Promise<boolean> {
    if (this.pose !== 'number') return this.pose === 'cube';
    this.pose = 'moving';
    const view = this.view;
    const starts = this.cubies.map((cubie) => ({ p: cubie.o ? cubie.p : [0, 0, 0] as Vec, q: cubie.q, s: cubie.s, o: cubie.o }));
    const finished = await this.tween(1000, (ms) => {
      this.view = qSlerp(view, CUBE_VIEW, easeInOut(ms / 1000));
      this.cubies.forEach((cubie, index) => {
        const start = starts[index]!;
        const late = 0.16 * jitter(index, 8);
        const t = clamp01((ms / 1000 - late) / (1 - 0.16));
        const e = easeInOut(t);
        const home = scale(cubie.home, PITCH);
        const swing = scale(cross([0, 0.35, 1], start.p), 0.55 * Math.sin(Math.PI * e));
        cubie.p = add(mix(start.p, home, e), swing);
        cubie.q = qSlerp(start.q, ID, smooth(t));
        cubie.s = lerp(start.s, 1, start.o ? e : smooth(t));
        cubie.o = start.o ? 1 : smooth(clamp01(t * 1.6));
      });
      this.light(0, 1, smooth(clamp01((ms - 500) / 500)));
    });
    if (finished) this.showCube();
    return finished;
  }

  /* ---------- 手 ---------- */
  drag(dx: number, dy: number) {
    if (this.pose === 'moving') return;
    this.run += 1;
    this.view = qNorm(qMul(qMul(qAxis([0, 1, 0], dx * 0.009), qAxis([1, 0, 0], -dy * 0.009)), this.view));
    this.paint();
  }
  /** 松手：魔方顺着惯性再滑一点；数字转回正面。 */
  release(vx: number, vy: number) {
    if (this.pose === 'moving') return;
    const from = this.view;
    if (this.pose === 'number') {
      void this.tween(620, (ms) => { this.view = qSlerp(from, NUMBER_VIEW, easeOut(ms / 620)); });
      return;
    }
    if (Math.hypot(vx, vy) < 0.05) return;
    void this.tween(720, (ms) => {
      const slide = 190 * easeOut(ms / 720);
      this.view = qNorm(qMul(qMul(qAxis([0, 1, 0], vx * slide * 0.009), qAxis([1, 0, 0], -vy * slide * 0.009)), from));
    });
  }
  /** 把这一面转到眼前。 */
  look(factor: AgeFactor, instant = false) {
    if (this.pose !== 'cube') return;
    const from = this.view;
    const to = qNorm(qMul(qFromTo(qRot(from, normalOf(factor)), LOOK), from));
    // 转完把歪掉的那一点扶正：直接从正视角推出来的那个姿态最近。
    const upright = this.upright(factor, to);
    if (instant) { this.run += 1; this.view = upright; this.paint(); return; }
    void this.tween(620, (ms) => { this.view = qSlerp(from, upright, easeInOut(ms / 620)); });
  }
  private upright(factor: AgeFactor, near: Quat): Quat {
    const pose = facingFront(near, normalOf(factor));
    return qNorm(qMul(qFromTo([0, 0, 1], LOOK), pose));
  }
}
