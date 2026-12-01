import { describe, expect, it } from 'vitest';
import { firstLetterAsks, shortOfAYear, sportTotals } from '../firstLetter';
import type { HandFacts, HandNight, HandWorkout } from '../../cards/hands';

const row = (workout_type: string, count: number, distance_m: number | null = null, last_start = '2026-11-01T07:00:00Z') =>
  ({ workout_type, count, distance_m, duration_s: count * 1800, last_start });

const workout = (id: string, workout_type: string, date: string, duration_s = 1800): HandWorkout => ({
  workout_id: id, workout_type, start_time: `${date}T07:00:00Z`, date, distance_m: null, duration_s,
  avg_hr: null, training_load: null, race: false, start: null, end: null,
});
const night = (date: string, duration_min: number | null = 420): HandNight => ({ date, duration_min, deep_min: null, hrv: null, resting_hr: null });
const facts = (workouts: HandWorkout[], nights: HandNight[] = []): HandFacts => ({ today: '2026-11-20', workouts, nights });

describe('第一封来信：运动归拢', () => {
  it('没有运动就没有这一句', () => {
    expect(sportTotals({ sports: [] })).toBeNull();
  });

  it('练最多的按大类算，不默认是跑步；没有距离记录就不写公里数', () => {
    const totals = sportTotals({ sports: [row('running', 4, 20_000), row('outdoor_cycling', 3, 60_000), row('indoor_cycling', 2)] })!;
    expect(totals).toMatchObject({ count: 9, distanceM: 80_000, top: { sport: 'ride', count: 5, type: 'outdoor_cycling', single: false } });
    expect(sportTotals({ sports: [row('yoga', 2)] })).toMatchObject({ distanceM: null, top: { sport: 'mobility', single: true } });
  });

  it('次数一样，最近练过的那一类在前', () => {
    const totals = sportTotals({ sports: [row('running', 2, null, '2026-10-01T07:00:00Z'), row('pool_swimming', 2, null, '2026-11-01T07:00:00Z')] })!;
    expect(totals.top.sport).toBe('swim');
  });
});

describe('第一封来信：信末能接着问的几问', () => {
  it('没有数据就一问都不出', () => {
    expect(firstLetterAsks(facts([]))).toEqual([]);
  });

  it('只有睡眠：问睡眠和明天，不问运动', () => {
    expect(firstLetterAsks(facts([], [night('2026-11-19'), night('2026-11-20')])).map((ask) => ask.kind)).toEqual(['sleep', 'plan']);
  });

  it('复盘的是常练大类里最近的一次', () => {
    const asks = firstLetterAsks(facts([
      workout('r1', 'outdoor_cycling', '2026-11-10'), workout('r2', 'outdoor_cycling', '2026-11-14'), workout('r3', 'outdoor_cycling', '2026-11-16'),
      workout('y1', 'yoga', '2026-11-18'),
    ]));
    const review = asks.find((ask) => ask.kind === 'workout')!;
    expect(review.workout?.workout_id).toBe('r3');
    expect(review.hand.cards.length).toBeGreaterThan(1);
  });

  it('没有常练的：最近一次够长的；太短的不算', () => {
    const asks = firstLetterAsks(facts([workout('s1', 'strength', '2026-11-17'), workout('x', 'running', '2026-11-19', 120)]));
    expect(asks.find((ask) => ask.kind === 'workout')?.workout?.workout_id).toBe('s1');
  });
});

describe('第一封来信：补拉', () => {
  it('本机不满一年才附', () => {
    expect(shortOfAYear({ covered_days: 30 })).toBe(true);
    expect(shortOfAYear({ covered_days: 365 })).toBe(false);
  });
});
