import { describe, expect, it } from 'vitest';
import {
  extractPlanTarget,
  matchPlanExecutions,
  summarizePlanExecution,
} from '../planReconcile';
import type { Workout } from '../../types';
import type { PlanWorkout } from '../../types/trainingPlan';

const makePlan = (date: string, name: string, low: number, high: number, seconds = 2400): PlanWorkout => ({
  date,
  sport: 'running',
  variant: 'outdoor',
  name,
  steps: [
    { type: 'step', intensity: 'warmup', length: { type: 'time', seconds: 300 }, target: { type: 'heart_rate', low: 105, high: 122 } },
    { type: 'step', intensity: 'active', length: { type: 'time', seconds }, target: { type: 'heart_rate', low, high } },
    { type: 'step', intensity: 'cooldown', length: { type: 'time', seconds: 300 }, target: { type: 'heart_rate', low: 100, high: 118 } },
  ],
});

const makeRun = (id: string, date: string, avgHr: number, movingSeconds = 3000): Workout => ({
  workout_id: id,
  workout_type: 'running',
  normalized_type: 'running',
  type_source: 'numeric_mapped',
  effective_type: 'running',
  start_time: `${date}T07:30:00+08:00`,
  end_time: `${date}T08:20:00+08:00`,
  distance_meters: 8000,
  moving_seconds: movingSeconds,
  avg_hr: avgHr,
  gps_available: true,
  sample_count: 150,
  source_scope: 'device',
});

describe('planReconcile', () => {
  it('extracts main active HR target ignoring warmup and cooldown', () => {
    const target = extractPlanTarget(makePlan('2026-12-15', 'Easy run', 130, 145, 2400));
    expect(target.hrLow).toBe(130);
    expect(target.hrHigh).toBe(145);
    expect(target.plannedSeconds).toBe(3000);
    expect(target.intent).toBe('easy');
  });

  it('reconciles on-target, easy grey-zone overshoot, and missed sessions', () => {
    const plans = [
      makePlan('2026-12-15', 'Easy 1', 128, 138, 2400),
      makePlan('2026-12-17', 'Tempo', 150, 162, 1800),
      makePlan('2026-12-19', 'Easy 2', 130, 145, 2400),
    ];
    const actuals = [
      makeRun('w1', '2026-12-15', 147, 3000), // +9 bpm over easy ceiling -> greyZone
      makeRun('w2', '2026-12-17', 156, 2400), // right inside 150-162 -> on_target
    ];

    const rows = matchPlanExecutions(plans, actuals, '2026-12-21');
    expect(rows[0]!.status).toBe('too_hard');
    expect(rows[0]!.greyZone).toBe(true);
    expect(rows[0]!.hrDeltaBpm).toBe(9);
    expect(rows[1]!.status).toBe('on_target');
    expect(rows[2]!.status).toBe('missed');

    const summary = summarizePlanExecution(rows);
    expect(summary.total).toBe(3);
    expect(summary.completed).toBe(2);
    expect(summary.missed).toBe(1);
    expect(summary.greyZoneCount).toBe(1);
    expect(summary.avgOverBpm).toBe(9);
  });

  it('pairs two sessions on one day by length, not by plan order', () => {
    const plans = [makePlan('2026-12-15', 'Short', 130, 145, 1200), makePlan('2026-12-15', 'Long', 130, 145, 4800)];
    const both = matchPlanExecutions(plans, [makeRun('long', '2026-12-15', 140, 5400), makeRun('short', '2026-12-15', 140, 1800)], '2026-12-21');
    expect(both.map((row) => row.actual?.workout_id)).toEqual(['short', 'long']);
    const one = matchPlanExecutions(plans, [makeRun('long', '2026-12-15', 140, 5400)], '2026-12-21');
    expect(one.map((row) => row.actual?.workout_id ?? null)).toEqual([null, 'long']);
  });
});
