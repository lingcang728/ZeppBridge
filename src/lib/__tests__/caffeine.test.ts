import { describe, expect, it } from 'vitest';
import { bedtimeOf, caffeineLeft, drinkCaffeine } from '../caffeine';

const HOUR = 3_600_000;

describe('咖啡因', () => {
  it('按毫升折成毫克', () => {
    expect(drinkCaffeine('americano', 250)).toBe(111);
    expect(drinkCaffeine('energy', 250)).toBe(80);
    expect(drinkCaffeine('water', 500)).toBe(0);
  });

  it('没喝之前是 0，45 分钟左右最高，再过一个半衰期减半', () => {
    const doses = [{ at: 0, mg: 100 }];
    expect(caffeineLeft(doses, -HOUR, 5)).toBe(0);
    const at = (hours: number) => caffeineLeft(doses, hours * HOUR, 5);
    expect(at(0.75)).toBeGreaterThan(at(0.4));
    expect(at(0.75)).toBeGreaterThan(at(1.5));
    expect(at(9) / at(4)).toBeCloseTo(0.5, 3);
  });

  it('两杯相加，半衰期越长剩得越多', () => {
    const one = caffeineLeft([{ at: 0, mg: 100 }], 10 * HOUR, 5);
    const two = caffeineLeft([{ at: 5 * HOUR, mg: 100 }], 10 * HOUR, 5);
    const both = [{ at: 0, mg: 100 }, { at: 5 * HOUR, mg: 100 }];
    expect(caffeineLeft(both, 10 * HOUR, 5)).toBeCloseTo(one + two, 8);
    expect(caffeineLeft(both, 10 * HOUR, 8)).toBeGreaterThan(one + two);
  });

  it('午夜以后入睡算到第二天', () => {
    expect(new Date(bedtimeOf('2026-01-31', 30)).getDate()).toBe(1);
    expect(new Date(bedtimeOf('2026-01-31', null)).getHours()).toBe(23);
  });
});
