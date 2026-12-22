import { describe, expect, it } from 'vitest';
import { recapTrait } from '../trait';
import type { YearRecap } from '../../../types/recap';

/** 从 2026-01-05（周一）起第 n 天。 */
const day = (n: number) => new Date(Date.UTC(2026, 0, 5 + n)).toISOString().slice(0, 10);
const recap = (over: { days?: number[]; kinds?: Record<string, number>; km?: number; ascent?: number; longest?: number } = {}): YearRecap => {
  // 默认：周一、周三、周六轮着来，三类运动，哪条都不过线。
  const days = over.days ?? Array.from({ length: 30 }, (_, i) => Math.floor(i / 3) * 7 + [0, 2, 5][i % 3]!);
  const kinds = over.kinds ?? { running: 12, cycling: 10, strength: 8 };
  return {
    workouts: Object.values(kinds).reduce((a, b) => a + b, 0),
    days: days.map((n) => ({ date: day(n), kind: 'running', count: 1, seconds: 1800 })),
    kinds: Object.entries(kinds).map(([kind, count]) => ({ kind, count, seconds: 0, distance_m: 0, longest: null })),
    distance_m: (over.km ?? 300) * 1000, ascent_m: over.ascent ?? 0,
    longest_time: { seconds: over.longest ?? 3600 },
  } as unknown as YearRecap;
};
const run = (length: number) => Array.from({ length }, (_, i) => i);
/** 十个周末日，再加上几个工作日。 */
const weekends = (weekdays: number) => [...Array.from({ length: 11 }, (_, i) => Math.floor(i / 2) * 7 + 5 + (i % 2)), ...Array.from({ length: weekdays }, (_, i) => i * 7 + 1)].sort((a, b) => a - b);

describe('年度回顾的特点', () => {
  it('哪条都不过线就没有', () => expect(recapTrait(recap())).toBeNull());
  it('不足 10 次不下结论', () => {
    expect(recapTrait(recap({ kinds: { running: 9 } }))).toBeNull();
    expect(recapTrait(recap({ kinds: { running: 10 } }))).toMatchObject({ key: 'focus', value: 1, sport: 'run' });
  });
  it('连续：20 天不算，21 天算', () => {
    expect(recapTrait(recap({ days: run(20) }))).toBeNull();
    expect(recapTrait(recap({ days: run(21) }))).toMatchObject({ key: 'streak', value: 21 });
  });
  it('周末：55% 起', () => {
    expect(recapTrait(recap({ days: weekends(9) }))).toMatchObject({ key: 'weekend', value: 0.55 });
    expect(recapTrait(recap({ days: weekends(10) }))).toBeNull();
  });
  it('爬升：够多也要够陡', () => {
    expect(recapTrait(recap({ ascent: 5000, km: 500 }))).toMatchObject({ key: 'climb', value: 5000 });
    expect(recapTrait(recap({ ascent: 4999, km: 100 }))).toBeNull();
    expect(recapTrait(recap({ ascent: 9000, km: 1000 }))).toBeNull();
  });
  it('长时：3 小时起', () => {
    expect(recapTrait(recap({ longest: 3 * 3600 }))).toMatchObject({ key: 'long' });
    expect(recapTrait(recap({ longest: 3 * 3600 - 1 }))).toBeNull();
  });
  it('全能：五类，每类都要占 5%，认不出的运动不凑数', () => {
    const four = { running: 30, cycling: 30, strength: 20, pool_swimming: 15 };
    expect(recapTrait(recap({ kinds: { ...four, hiking: 5 } }))).toMatchObject({ key: 'allround', value: 5 });
    expect(recapTrait(recap({ kinds: { ...four, hiking: 4 } }))).toBeNull();
    expect(recapTrait(recap({ kinds: { ...four, unknown: 10 } }))).toBeNull();
  });
  it('专一：一类占 80%，认不出的运动不算', () => {
    expect(recapTrait(recap({ kinds: { running: 80, cycling: 20 } }))).toMatchObject({ key: 'focus', value: 0.8 });
    expect(recapTrait(recap({ kinds: { running: 79, cycling: 21 } }))).toBeNull();
    expect(recapTrait(recap({ kinds: { unknown: 90, cycling: 10 } }))).toBeNull();
  });
  it('几条都过线取最突出的', () => {
    expect(recapTrait(recap({ days: run(24), longest: 9 * 3600 }))).toMatchObject({ key: 'long' });
    expect(recapTrait(recap({ days: run(55), longest: 4 * 3600 }))).toMatchObject({ key: 'streak' });
  });
});
