import { describe, expect, it } from 'vitest';
import type { PlanIntensity, PlanStep, PlanWorkout } from '../../../types/trainingPlan';
import { workoutProfile } from '../profile';
import { effortTier, sharedHrDomain, stripSegments } from '../summary';

const step = (intensity: PlanIntensity, seconds: number, low: number, high: number): PlanStep & { type: 'step' } => (
  { type: 'step', intensity, length: { type: 'time', seconds }, target: { type: 'heart_rate', low, high } }
);
const workout = (steps: PlanWorkout['steps']): PlanWorkout => ({ date: '2026-12-23', sport: 'running', name: 'x', steps });

const easy = workoutProfile(workout([step('active', 2700, 117, 129)]));
const intervals = workoutProfile(workout([
  step('warmup', 600, 110, 125),
  { type: 'repeat', times: 10, steps: [step('interval', 60, 165, 175), step('recovery', 60, 110, 125)] },
  step('cooldown', 600, 110, 125),
]));

describe('计划胶囊', () => {
  it('只有一步的训练就是一段', () => {
    expect(stripSegments(easy.segments)).toHaveLength(1);
  });
  it('22 段的间歇并成放得下的段数：总时长和各档时长不变，仍是快慢交替', () => {
    expect(intervals.segments).toHaveLength(22);
    const domain = sharedHrDomain([easy, intervals]);
    const parts = stripSegments(intervals.segments);
    expect(parts.length).toBeLessThanOrEqual(13);
    const byTier = (list: typeof parts) => list.reduce<Record<number, number>>((sum, part) => {
      const tier = effortTier(part, domain);
      return { ...sum, [tier]: (sum[tier] ?? 0) + part.seconds };
    }, {});
    expect(byTier(parts)).toEqual(byTier(intervals.segments));
    const middle = parts.slice(1, -1).map((part) => part.intensity);
    middle.forEach((intensity, i) => expect(intensity).toBe(i % 2 ? 'recovery' : 'interval'));
  });
});
