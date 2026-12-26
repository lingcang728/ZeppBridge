/* 运动详情折线图的纵轴：贴合数据（默认）或固定范围。固定时不同几次运动的图能直接比高低；
   数据超出固定范围就按整格放宽，不截掉。按图种记在本机。 */
import { ref } from 'vue';
import type { AxisRange } from './chartAxis';

export type FixedAxisKey = 'heart' | 'cadence';
const RANGES: Record<FixedAxisKey, AxisRange> = {
  heart: { min: 40, max: 200, interval: 40 },
  cadence: { min: 0, max: 240, interval: 60 },
};
export const isFixedAxisKey = (key: string): key is FixedAxisKey => key in RANGES;

const STORE = 'zeppbridge-chart-axis:v1';
const read = (): FixedAxisKey[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(saved) ? saved.filter((key): key is FixedAxisKey => typeof key === 'string' && isFixedAxisKey(key)) : [];
  } catch { return []; }
};
const fixed = ref<FixedAxisKey[]>(read());

export const axisFixed = (key: string): boolean => fixed.value.some((item) => item === key);
export const setAxisFixed = (key: FixedAxisKey, on: boolean): void => {
  if (axisFixed(key) === on) return;
  fixed.value = on ? [...fixed.value, key] : fixed.value.filter((item) => item !== key);
  try { localStorage.setItem(STORE, JSON.stringify(fixed.value)); } catch { /* 存不了就只管这一次 */ }
};

export const fixedAxis = (key: FixedAxisKey, values: readonly number[]): AxisRange => {
  const { min, max, interval } = RANGES[key];
  let low = min;
  let high = max;
  for (const value of values) {
    if (value < low) low = Math.floor(value / interval) * interval;
    if (value > high) high = Math.ceil(value / interval) * interval;
  }
  return { min: low, max: high, interval };
};
