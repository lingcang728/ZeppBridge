import { describe, expect, it } from 'vitest';
import { monotonePath } from '../monotonePath';

describe('monotonePath', () => {
  it('曲线的控制点不会冲出相邻两点的高低，图上没有数据里没有的峰和谷', () => {
    const points = [10, 40, 38, 5, 5, 60].map((y, i) => ({ x: i * 20, y }));
    const segments = monotonePath(points).split(' C').slice(1);
    expect(segments).toHaveLength(points.length - 1);
    segments.forEach((segment, i) => {
      const [, c1, , c2] = segment.split(' ').map(Number) as number[];
      const low = Math.min(points[i]!.y, points[i + 1]!.y);
      const high = Math.max(points[i]!.y, points[i + 1]!.y);
      for (const y of [c1!, c2!]) { expect(y).toBeGreaterThanOrEqual(low - 0.1); expect(y).toBeLessThanOrEqual(high + 0.1); }
    });
  });
});
