import { describe, expect, it } from 'vitest';
import { busiestWindow } from '../view';
import { longestStreak } from '../trait';
import { recapSeason, recapYear } from '../season';
import { LAND_COLUMNS, LAND_ROWS, landDots } from '../landDots';

const hours = (counts: Record<number, number>) => Array.from({ length: 24 }, (_, hour) => counts[hour] ?? 0);

describe('年度回顾', () => {
  it('次数太少不下结论，跨午夜的两小时也算', () => {
    expect(busiestWindow(hours({ 5: 9 }))).toBeNull();
    expect(busiestWindow(hours({ 5: 6, 6: 2, 18: 2 }))).toEqual({ from: 5, to: 7, share: 0.8, part: 'dawn' });
    expect(busiestWindow(hours({ 23: 6, 0: 6, 12: 3 }))).toMatchObject({ from: 23, to: 1, part: 'midnight' });
  });

  it('连续天数跨月不断，跨夏令时也不断', () => {
    expect(longestStreak([])).toBe(0);
    expect(longestStreak(['2026-03-28', '2026-03-29', '2026-03-30', '2026-04-02'])).toBe(3);
    expect(longestStreak(['2026-01-31', '2026-02-01'])).toBe(2);
  });

  it('12 月 15 日到 1 月底邀请看刚过去的这一年', () => {
    expect([recapSeason('2026-12-14'), recapSeason('2026-12-15'), recapSeason('2027-01-31'), recapSeason('2027-02-01')]).toEqual([false, true, true, false]);
    expect([recapYear('2026-12-14'), recapYear('2026-12-15'), recapYear('2027-01-31')]).toEqual([2025, 2026, 2026]);
  });

  it('点阵地图的格子都在图里', () => {
    const dots = landDots();
    expect(dots.length).toBeGreaterThan(1000);
    expect(dots.every(([x, y]) => x >= 0 && x < LAND_COLUMNS && y >= 0 && y < LAND_ROWS)).toBe(true);
  });
});
