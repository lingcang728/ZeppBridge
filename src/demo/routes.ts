/**
 * 演示用的合成路线：没有一条是谁真的走过的。按运动挑走法——绕街区、河边折返、公园绕圈、
 * 山路和公路大圈——有直路、有拐角、有重叠的来回，和真实 GPS 的样子一致。
 */
import type { Workout } from '../types';
import { makeRng, type Rng } from './rng';

type Point = [number, number];

const walkTo = (points: Point[], step: number): Point[] => {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < parts; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
  }
  out.push(points[points.length - 1]!);
  return out;
};

/** 街道：竖路、横路间距不等，整张网略斜。每一列取一段相连的街区，沿外沿走一圈。 */
const blocks = (rng: Rng): Point[] => {
  const cols = rng.int(3, 5);
  const xs = [0], ys = [0];
  for (let i = 0; i < cols; i += 1) xs.push(xs[i]! + rng.between(0.7, 1.7));
  for (let i = 0; i < 6; i += 1) ys.push(ys[i]! + rng.between(0.6, 1.4));
  let lo = rng.int(1, 3), hi = lo + rng.int(0, 2);
  const spans: Point[] = [];
  for (let i = 0; i < cols; i += 1) {
    spans.push([lo, hi]);
    const nextLo = Math.max(0, Math.min(hi, lo + rng.int(-1, 1)));
    hi = Math.min(5, Math.max(lo, nextLo, hi + rng.int(-1, 1)));
    lo = nextLo;
  }
  const top = spans.flatMap(([, h], i): Point[] => [[xs[i]!, ys[h + 1]!], [xs[i + 1]!, ys[h + 1]!]]);
  const bottom = spans.flatMap(([l], i): Point[] => [[xs[i]!, ys[l]!], [xs[i + 1]!, ys[l]!]]).reverse();
  const skew = rng.between(-0.22, 0.22);
  return [...top, ...bottom, top[0]!].map(([x, y]) => [x + y * skew, y]);
};

/** 河边：方向慢慢拐，走到头原路折返，回程靠另一侧。 */
const river = (rng: Rng): Point[] => {
  let heading = 0, turn = 0, x = 0, y = 0;
  const out: Point[] = [[0, 0]];
  for (let i = 0; i < 70; i += 1) {
    turn = turn * 0.8 + rng.between(-0.13, 0.13);
    heading = heading * 0.97 + turn;
    x += Math.cos(heading) * 0.1;
    y += Math.sin(heading) * 0.1;
    out.push([x, y]);
  }
  const side = rng.between(0.07, 0.11);
  const back = out.map((p, i): Point => {
    const q = out[Math.min(out.length - 1, i + 1)]!, r = out[Math.max(0, i - 1)]!;
    const length = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1;
    return [p[0] - ((q[1] - r[1]) / length) * side, p[1] + ((q[0] - r[0]) / length) * side];
  }).reverse();
  return [...out, ...back];
};

/** 公园：从家走两条街过去，绕几圈，再走回来。 */
const park = (rng: Rng): Point[] => {
  const w = rng.between(1.1, 1.7), h = rng.between(0.7, 1.1), cut = rng.between(0.18, 0.3);
  const ring: Point[] = [[0, cut], [cut, 0], [w * 0.6, -0.06], [w - cut, 0.04], [w, cut * 1.3], [w - 0.07, h - cut], [w - cut * 1.2, h], [w * 0.4, h + 0.08], [cut, h - 0.05], [0.05, h - cut], [0, cut]];
  const leg: Point[] = [[-rng.between(0.7, 1.2), -rng.between(0.3, 0.8)], [-0.25, -0.35], [0, cut]];
  leg.splice(1, 0, [leg[0]![0], -0.35]);
  const laps = Array.from({ length: rng.int(2, 3) }, () => { const shift = rng.between(-0.025, 0.025); return ring.map(([x, y]): Point => [x + shift, y - shift]); }).flat();
  return [...leg, ...laps, ...[...leg].reverse()];
};

/** 山路 / 公路：几个路口连成一圈，中间一段段折。 */
const loop = (rng: Rng, rough: number): Point[] => {
  const count = rng.int(5, 7);
  let ring: Point[] = Array.from({ length: count }, (_, i): Point => {
    const angle = ((i + rng.between(-0.3, 0.3)) / count) * Math.PI * 2, r = rng.between(0.45, 1.15);
    return [Math.cos(angle) * r * 1.25, Math.sin(angle) * r];
  });
  ring.push(ring[0]!);
  for (let round = 0; round < 4; round += 1) {
    ring = ring.flatMap((a, i): Point[] => {
      const b = ring[i + 1];
      if (!b) return [a];
      const push = rng.between(-rough, rough);
      return [a, [(a[0] + b[0]) / 2 - (b[1] - a[1]) * push, (a[1] + b[1]) / 2 + (b[0] - a[0]) * push]];
    });
  }
  return ring;
};

/** 进度（0–1）→ 经纬度。整条路线的长度等于这次运动的距离，匀速走完。 */
export const demoRoute = (workout: Workout) => {
  const seed = [...workout.workout_id].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
  const rng = makeRng(seed);
  const type = workout.effective_type ?? workout.workout_type;
  const raw = type === 'hiking' ? loop(rng, 0.3)
    : /cycl/.test(type) ? loop(rng, 0.17)
      : (workout.distance_meters ?? 0) >= 10_000 || rng.chance(0.22) ? river(rng)
        : rng.chance(0.3) ? park(rng) : blocks(rng);
  const angle = rng.between(-0.6, 0.6), cosA = Math.cos(angle), sinA = Math.sin(angle);
  const reach = Math.max(...raw.map((p) => Math.abs(p[0]))) || 1;
  // 定位的轻微漂移：慢慢偏过去再偏回来，不是逐点乱跳。
  let dx = 0, dy = 0;
  const path = walkTo(raw, reach / 40).map(([x, y]): Point => {
    dx = dx * 0.8 + rng.between(-1, 1) * reach * 0.0025;
    dy = dy * 0.8 + rng.between(-1, 1) * reach * 0.0025;
    return [x * cosA - y * sinA + dx, x * sinA + y * cosA + dy];
  });
  const at = [0];
  for (let i = 1; i < path.length; i += 1) at.push(at[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  const total = at[at.length - 1] || 1;
  const degrees = (workout.distance_meters ?? 0) / total / 111_320;
  const cos = Math.cos((25.035 * Math.PI) / 180);
  let k = 0;
  return (progress: number) => {
    const want = Math.max(0, Math.min(1, progress)) * total;
    if (at[k]! > want) k = 0;
    while (k < path.length - 2 && at[k + 1]! < want) k += 1;
    const [a, b] = [path[k]!, path[k + 1]!];
    const t = (want - at[k]!) / (at[k + 1]! - at[k]! || 1);
    return { latitude: 25.035 + (a[1] + (b[1] - a[1]) * t) * degrees, longitude: 121.535 + ((a[0] + (b[0] - a[0]) * t) * degrees) / cos };
  };
};
