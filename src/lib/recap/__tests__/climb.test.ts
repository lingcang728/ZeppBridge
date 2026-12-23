import { describe, expect, it } from 'vitest';
import { climbed, PEAKS, planClimb, summitTimes } from '../climb';

describe('全年爬升', () => {
  it('翻过了哪几座、下一座是哪座；正好等高也算翻过', () => {
    const keys = (meters: number) => { const { done, next } = climbed(meters); return [done.map((peak) => peak.key).join(' '), next?.key ?? null]; };
    expect([keys(1532), keys(1533), keys(4180), keys(8849)]).toEqual([['', 'tai'], ['tai', 'fuji'], ['tai fuji', 'blanc'], ['tai fuji blanc everest', null]]);
  });

  it('亮线一格挨一格，旗都插在山顶，没登顶的不画到顶', () => {
    for (const rows of [14, 22, 34]) for (const meters of [1533, 1600, 2500, 3775, 3776, 4180, 4805, 4806, 7000, 8848, 8849, 30_000]) {
      const { path, flags, rise } = planClimb(meters, rows);
      const { done, next } = climbed(meters);
      path.slice(1).forEach(([x, y], index) => { const [px, py] = path[index]!; expect(x - px + Math.abs(y - py)).toBe(1); });
      expect(flags.map((index) => path[index]![1])).toEqual(done.map(rise));
      expect(flags.every((index, at) => at === 0 || index > flags[at - 1]!)).toBe(true);
      const last = path[path.length - 1]!;
      if (next) expect(last[1]).toBeLessThan(rise(next));
      else expect(last[1]).toBe(rise(PEAKS[PEAKS.length - 1]!));
      expect(summitTimes(meters).every((time) => time > 0 && time <= 1)).toBe(true);
    }
  });
});
