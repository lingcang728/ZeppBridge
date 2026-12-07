/* 裁掉运动头尾的弹窗：底下那条缩略曲线和两个把手的取值。纯函数。 */
import type { WorkoutSeriesSample } from '../types';
import { isFiniteNumber } from './format';

/** 至少留下这么久（毫秒），和后端的下限一致。 */
export const TRIM_MIN_MS = 60_000;

export interface TrimRange { start: number; end: number }

/** 把手拖到 `value`：夹在整场之内、两个把手之间至少隔 TRIM_MIN_MS，并落在整秒上。 */
export const moveHandle = (range: TrimRange, whole: TrimRange, handle: 'start' | 'end', value: number): TrimRange => {
  const snapped = Math.round(value / 1000) * 1000;
  return handle === 'start'
    ? { start: Math.max(whole.start, Math.min(snapped, range.end - TRIM_MIN_MS)), end: range.end }
    : { start: range.start, end: Math.min(whole.end, Math.max(snapped, range.start + TRIM_MIN_MS)) };
};

export const isTrimmed = (range: TrimRange, whole: TrimRange): boolean => range.end - range.start <= whole.end - whole.start - 1000;

/** 画哪一列：速度最能看出「开车混进来了」，没有就心率、海拔。 */
export const trimColumn = (samples: readonly WorkoutSeriesSample[]): 'speed' | 'heart_rate' | 'altitude_m' | null => {
  for (const key of ['speed', 'heart_rate', 'altitude_m'] as const) {
    if (samples.filter((sample) => isFiniteNumber(sample[key])).length >= 2) return key;
  }
  return null;
};

/** 缩略曲线的折线点（宽 1000、高 100 的坐标系），按桶取平均，缺数据的桶断开成另一段。 */
export const trimCurve = (samples: readonly WorkoutSeriesSample[], whole: TrimRange, buckets = 240): string[] => {
  const key = trimColumn(samples);
  const span = whole.end - whole.start;
  if (!key || span <= 0) return [];
  const sum = new Array<number>(buckets).fill(0);
  const count = new Array<number>(buckets).fill(0);
  for (const sample of samples) {
    const value = sample[key];
    const at = Date.parse(sample.timestamp);
    if (!isFiniteNumber(value) || !(at >= whole.start && at <= whole.end)) continue;
    const bucket = Math.min(buckets - 1, Math.floor((at - whole.start) / span * buckets));
    sum[bucket] += value;
    count[bucket] += 1;
  }
  const values = sum.map((total, i) => (count[i] ? total / count[i] : null));
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2) return [];
  const low = Math.min(...known);
  const high = Math.max(...known);
  const lines: string[] = [];
  let points: string[] = [];
  const flush = () => { if (points.length > 1) lines.push(points.join(' ')); points = []; };
  // 采样稀的运动一个桶里可能没有点：隔几个空桶还连着，隔久了（暂停、断数据）才断开。
  const bridge = Math.max(2, Math.ceil(buckets / known.length) * 2);
  let gap = 0;
  values.forEach((value, i) => {
    if (value === null) { gap += 1; if (gap > bridge) flush(); return; }
    gap = 0;
    const y = high > low ? 92 - (value - low) / (high - low) * 84 : 50;
    points.push(`${((i + 0.5) / buckets * 1000).toFixed(1)},${y.toFixed(1)}`);
  });
  flush();
  return lines;
};
