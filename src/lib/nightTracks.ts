/**
 * 夜间舞台（睡眠详情）的几条轨：逐点读数 → 画得出来的折线，和「这一刻是多少」。
 *
 * 一夜四条线两千来个点，屏上只有几百个像素：按时间平均分格，一格取平均（读数抖得厉害，取平均才看得出走势）。
 * 隔得太久的两个点之间不连线：那段没测到，直线会让人以为测到了。
 */
import type { NightTrack } from '../types';

export interface TrackShape {
  /** 折线（viewBox 0 0 1000 100，y 向下）。 */
  line: string;
  /** 折线下面的淡色面。 */
  area: string;
  min: number;
  max: number;
  average: number;
  /** 画在图上的格子：时刻（毫秒）、值、y（0–100）。 */
  cells: Array<{ at: number; value: number; y: number }>;
}

/** 图的左右各分这么多格。 */
export const TRACK_CELLS = 180;
/** 上下各留一点：线贴着边会被裁掉半个线宽。 */
const PAD = 8;
/** 相邻两点隔得比这一夜的常见间隔大这么多倍、又超过 BREAK_FLOOR_MS，就断开。 */
const BREAK_TIMES = 4;
const BREAK_FLOOR_MS = 15 * 60_000;

/** 值域太窄（一夜血氧只在 97–98 之间）时撑到这么宽，免得一两个单位的抖动画成大起大落。 */
const MIN_SPREAD: Record<string, number> = { heart_rate: 12, hrv_rmssd: 16, hrv: 16, spo2: 4, respiratory_rate: 4 };

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const round = (value: number) => Math.round(value * 10) / 10;

export const shapeTrack = (track: NightTrack, from: number, span: number, cells = TRACK_CELLS): TrackShape | null => {
  if (!(span > 0)) return null;
  const inside = track.points.filter(([at, value]) => Number.isFinite(value) && at >= from && at <= from + span);
  if (inside.length < 2) return null;
  const buckets = new Map<number, { at: number; sum: number; count: number }>();
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const [at, value] of inside) {
    const index = Math.min(cells - 1, Math.floor(((at - from) / span) * cells));
    const cell = buckets.get(index) ?? { at: 0, sum: 0, count: 0 };
    cell.at += at; cell.sum += value; cell.count += 1;
    buckets.set(index, cell);
    min = Math.min(min, value); max = Math.max(max, value); sum += value;
  }
  const drawn = [...buckets.entries()].sort((a, b) => a[0] - b[0])
    .map(([, cell]) => ({ at: cell.at / cell.count, value: cell.sum / cell.count }));
  if (drawn.length < 2) return null;

  const values = drawn.map((cell) => cell.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spread = Math.max(high - low, MIN_SPREAD[track.metric] ?? 1);
  const base = (low + high) / 2 - spread / 2;
  const points = drawn.map((cell) => ({ ...cell, y: round(100 - PAD - ((cell.value - base) / spread) * (100 - PAD * 2)) }));

  const gaps = points.slice(1).map((point, index) => point.at - points[index].at);
  const limit = Math.max(BREAK_FLOOR_MS, median(gaps) * BREAK_TIMES);
  const runs: Array<typeof points> = [[points[0]]];
  points.slice(1).forEach((point, index) => {
    if (gaps[index] > limit) runs.push([point]);
    else runs[runs.length - 1].push(point);
  });
  const x = (at: number) => round(((at - from) / span) * 1000);
  // 断开后孤零零的一个点画成一小截，不然看不见。
  const stroke = (run: typeof points) => (run.length > 1
    ? `M${run.map((point) => `${x(point.at)} ${point.y}`).join('L')}`
    : `M${round(x(run[0].at) - 2)} ${run[0].y}h4`);
  return {
    line: runs.map(stroke).join(''),
    area: runs.filter((run) => run.length > 1)
      .map((run) => `${stroke(run)}L${x(run[run.length - 1].at)} 100L${x(run[0].at)} 100Z`).join(''),
    min, max, average: sum / inside.length, cells: points,
  };
};

/** 这一刻读数：离它最近的那一格；隔得比 `reach` 还远就是没测到（`null`）。 */
export const cellAt = (shape: TrackShape, at: number, reach = BREAK_FLOOR_MS): TrackShape['cells'][number] | null => {
  const { cells } = shape;
  let lo = 0;
  let hi = cells.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cells[mid].at < at) lo = mid + 1;
    else hi = mid;
  }
  const before = cells[lo - 1];
  const after = cells[lo];
  const nearest = before && at - before.at <= after.at - at ? before : after;
  return Math.abs(nearest.at - at) <= reach ? nearest : null;
};
