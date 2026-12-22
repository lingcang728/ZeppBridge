/** 魔方用到的几何：四元数、像素数字、把方块分给数字格。全是纯函数。 */
import type { AgeFactor } from '../../types/bodyAge';

export type Vec = readonly [number, number, number];
/** [w, x, y, z] */
export type Quat = readonly [number, number, number, number];

export const ID: Quat = [1, 0, 0, 0];
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;

export const mix = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Vec): Vec => scale(a, 1 / (Math.hypot(...a) || 1));

export const qMul = (a: Quat, b: Quat): Quat => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
export const qConj = (q: Quat): Quat => [q[0], -q[1], -q[2], -q[3]];
export const qNorm = (q: Quat): Quat => {
  const n = Math.hypot(...q) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};
export const qAxis = (axis: Vec, angle: number): Quat => {
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
};
export const qRot = (q: Quat, v: Vec): Vec => {
  const r = qMul(qMul(q, [0, ...v]), qConj(q));
  return [r[1], r[2], r[3]];
};
export const qDot = (a: Quat, b: Quat) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const qSlerp = (a: Quat, to: Quat, t: number): Quat => {
  const flip = qDot(a, to) < 0 ? -1 : 1;
  const b: Quat = [to[0] * flip, to[1] * flip, to[2] * flip, to[3] * flip];
  const d = Math.min(1, qDot(a, b));
  const at = (u: number, v: number): Quat => [a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v];
  if (d > 0.9995) return qNorm(at(1 - t, t));
  const angle = Math.acos(d);
  const s = Math.sin(angle);
  return at(Math.sin((1 - t) * angle) / s, Math.sin(t * angle) / s);
};
/** 把方向 a 转到方向 b 的最短旋转。 */
export const qFromTo = (from: Vec, to: Vec): Quat => {
  const [a, b] = [norm(from), norm(to)];
  const d = dot(a, b);
  if (d < -0.9999) return qAxis(norm(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI);
  return qNorm([1 + d, ...cross(a, b)]);
};
/** 按行排的 3×3。 */
export const qMat = ([w, x, y, z]: Quat): readonly number[] => [
  1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
  2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
  2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
];
export const euler = (rx: number, ry: number): Quat => qMul(qAxis([1, 0, 0], rx * Math.PI / 180), qAxis([0, 1, 0], ry * Math.PI / 180));

/** 立方体的 24 种正着摆的姿势。 */
export const POSES: readonly Quat[] = (() => {
  const turns = [qAxis([1, 0, 0], Math.PI / 2), qAxis([0, 1, 0], Math.PI / 2), qAxis([0, 0, 1], Math.PI / 2)];
  const key = (q: Quat) => qMat(q).map((v) => Math.round(v) || 0).join(',');
  const list: Quat[] = [ID];
  const seen = new Set([key(ID)]);
  for (let i = 0; i < list.length; i += 1) {
    for (const turn of turns) {
      const next = qNorm(qMul(turn, list[i]!));
      if (!seen.has(key(next))) { seen.add(key(next)); list.push(next); }
    }
  }
  return list;
})();

/** 让法线 n 那一面朝前、方块摆正：24 种里离现在的姿态最近的一种。 */
export const facingFront = (q: Quat, n: Vec): Quat => {
  let best = ID;
  let close = -1;
  for (const pose of POSES) {
    if (qRot(pose, n)[2] < 0.99) continue;
    const near = Math.abs(qDot(pose, q));
    if (near > close) { close = near; best = pose; }
  }
  return best;
};

/* 屏幕坐标：x 向右、y 向下、z 朝人。六面怎么摆：默认斜视角看得到静息心率、步数和睡眠。 */
export const FACES: ReadonlyArray<{ normal: Vec; css: string; factor: AgeFactor }> = [
  { normal: [0, 0, 1], css: '', factor: 'resting_hr' },
  { normal: [0, 0, -1], css: 'rotateY(180deg)', factor: 'vo2max' },
  { normal: [1, 0, 0], css: 'rotateY(90deg)', factor: 'steps' },
  { normal: [-1, 0, 0], css: 'rotateY(-90deg)', factor: 'aerobic' },
  { normal: [0, 1, 0], css: 'rotateX(-90deg)', factor: 'strength' },
  { normal: [0, -1, 0], css: 'rotateX(90deg)', factor: 'sleep' },
];
/** 一开场的斜视角，小魔方也用它。 */
export const CUBE_VIEW = euler(-26, -38);
export const normalOf = (factor: AgeFactor): Vec => FACES.find((face) => face.factor === factor)!.normal;

/** 27 个方块在魔方里的格子。 */
export const HOMES: readonly Vec[] = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Vec => [x, y, z])));
/** 这一格朝外的那几面（角 3、棱 2、面心 1、正中 0）。 */
export const stickersOf = (home: Vec) => FACES.filter(({ normal }) => dot(home, normal) === 1);

const FONT: readonly string[] = [
  '111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
  '111100111001111', '111100111101111', '111001001010010', '111101111101111', '111101111001111',
];
/** 数字之间空一格半。 */
const DIGIT_GAP = 1.5;
/** 3×5 像素数字占的格子（单位：格，原点在整个数的中心）。 */
export const digitCells = (value: number): Vec[] => {
  const digits = [...String(value)].map(Number);
  const width = digits.length * 3 + (digits.length - 1) * DIGIT_GAP;
  return digits.flatMap((digit, index) => [...FONT[digit]!].flatMap((pixel, at): Vec[] => (
    pixel === '1' ? [[index * (3 + DIGIT_GAP) + (at % 3) - (width - 1) / 2, Math.floor(at / 3) - 2, 0]] : []
  )));
};

export interface DigitSeat { cubie: number; cell: Vec; factor: AgeFactor; normal: Vec }

/**
 * 每个数字格分一个方块：从左到右、就近挑，朝前的那一面尽量让六种颜色一样多，没计入的（灰面）最后才用。
 * `spots` 是方块们炸开之后大概在哪儿（单位：格）。
 */
export const seatDigits = (value: number, spots: readonly Vec[], counted: (factor: AgeFactor) => boolean): DigitSeat[] => {
  const used = new Map<AgeFactor, number>();
  const cells = digitCells(value).sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const free = new Set(HOMES.keys());
  for (const index of [...free]) if (!stickersOf(HOMES[index]!).length) free.delete(index);
  const colored = [...free].filter((index) => stickersOf(HOMES[index]!).some(({ factor }) => counted(factor)));
  const pool = new Set(colored.length >= cells.length ? colored : free);
  const seats = cells.map((cell) => {
    let cubie = -1;
    let near = Infinity;
    for (const index of pool) {
      const spot = spots[index]!;
      const distance = Math.hypot(spot[0] - cell[0], spot[1] - cell[1]);
      if (distance < near) { near = distance; cubie = index; }
    }
    pool.delete(cubie);
    return { cubie, cell, choices: stickersOf(HOMES[cubie]!) };
  });
  // 能选的面越少越先定：面心只有一种颜色，角块再去补少的那几种。
  const cost = (factor: AgeFactor) => (used.get(factor) ?? 0) + (counted(factor) ? 0 : 100);
  const chosen = new Map([...seats].sort((a, b) => a.choices.length - b.choices.length).map(({ cubie, choices }) => {
    const face = [...choices].sort((a, b) => cost(a.factor) - cost(b.factor))[0]!;
    used.set(face.factor, (used.get(face.factor) ?? 0) + 1);
    return [cubie, face] as const;
  }));
  return seats.map(({ cubie, cell }) => ({ cubie, cell, factor: chosen.get(cubie)!.factor, normal: chosen.get(cubie)!.normal }));
};
