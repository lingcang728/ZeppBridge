import { describe, expect, it } from 'vitest';
import { activeSpan, busiestWindow } from '../view';
import { longestStreak } from '../trait';
import { recapSeason, recapYear } from '../season';
import { cellCentre, coarseLand, litCells } from '../landDots';
import { planTour } from '../mapCamera';

const hours = (counts: Record<number, number>) => Array.from({ length: 24 }, (_, hour) => counts[hour] ?? 0);

describe('年度回顾', () => {
  it('次数太少不下结论，跨午夜的两小时也算', () => {
    expect(busiestWindow(hours({ 5: 9 }))).toBeNull();
    expect(busiestWindow(hours({ 5: 6, 6: 2, 18: 2 }))).toEqual({ from: 5, to: 7, share: 0.8, part: 'dawn' });
    expect(busiestWindow(hours({ 23: 6, 0: 6, 12: 3 }))).toMatchObject({ from: 23, to: 1, part: 'midnight' });
  });

  it('时段图只画有运动的那一段：至少 8 小时，半夜运动的才跨午夜画，偶尔一次不算', () => {
    expect(activeSpan(hours({ 7: 60, 20: 39, 3: 1 }))).toEqual({ from: 7, length: 14 });
    expect(activeSpan(hours({ 23: 5, 0: 5 }))).toEqual({ from: 20, length: 8 });
    expect(activeSpan(Array(24).fill(1))).toEqual({ from: 0, length: 23 });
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

  it('陆地点阵和后端的粗格对得上', () => {
    const at = (lon: number, lat: number) => coarseLand(Math.floor((lon + 180) / 1.5), Math.floor((81 - lat) / 1.5));
    expect([at(104, 30), at(-100, 40), at(25, 0), at(135, -25)]).toEqual([true, true, true, true]);
    expect([at(-30, 30), at(-140, 0), at(80, -30)]).toEqual([false, false, false]);
    // 后端的格子：经度 (lon + 180) / 3、纬度 (90 - lat) / 3。
    expect(litCells([{ column: 94, row: 20, count: 3 }]).every(({ column, row }) => coarseLand(column, row))).toBe(true);
  });

  it('镜头从整个世界开始，停在去得最多的那一格；跨过 180° 也不绕远', () => {
    const near = [{ column: 100, row: 19, count: 9 }, { column: 94, row: 20, count: 4 }];
    const far = [...near, { column: 35, row: 16, count: 2 }];
    const dateline = [{ column: 118, row: 42, count: 5 }, { column: 1, row: 36, count: 2 }];
    for (const cells of [near, far, dateline]) {
      const tour = planTour(cells, 1.42);
      const home = cellCentre(cells[0]!);
      expect(tour.camera(0)).toMatchObject({ x: 120, span: 240 });
      expect(tour.camera(1)).toMatchObject(home);
      expect([tour.lit(0), tour.lit(1), tour.settled(1)]).toEqual([0, 1, 1]);
    }
    expect(planTour([], 1.42).camera(1).span).toBe(240);
    expect(planTour(dateline, 1.42).ms).toBeGreaterThan(planTour(far, 1.42).ms);
  });
});
