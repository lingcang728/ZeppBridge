import { describe, expect, it } from 'vitest';
import {
  buildAerobicEfficiency,
  classifyThermalComfort,
  detectAcwrRisk,
  injurySpansInRange,
} from '../trainingSignals';
import type { MetricSeries, TrainingBalancePoint, Workout } from '../../types';
import type { Injury } from '../../types/logbook';

const makeRun = (
  id: string,
  date: string,
  distanceM: number,
  movingS: number,
  avgHr: number,
  tempC?: number,
  humidityPct?: number,
): Workout => ({
  workout_id: id,
  workout_type: 'running',
  normalized_type: 'running',
  type_source: 'numeric_mapped',
  effective_type: 'running',
  start_time: `${date}T07:30:00+08:00`,
  end_time: `${date}T08:15:00+08:00`,
  distance_meters: distanceM,
  moving_seconds: movingS,
  avg_hr: avgHr,
  gps_available: true,
  sample_count: 200,
  source_scope: 'device',
  ...(tempC != null ? { cloud_summary: { weather: { temperature_c: tempC, humidity_pct: humidityPct } } } : {}),
});

describe('trainingSignals', () => {
  it('classifies thermal comfort using temperature and dew point', () => {
    expect(classifyThermalComfort(11, 55)).toBe('cool');
    expect(classifyThermalComfort(20, 50)).toBe('mild');
    expect(classifyThermalComfort(24, 85)).toBe('humidHot'); // dew point ~21°C
    expect(classifyThermalComfort(29, 40)).toBe('humidHot');
    expect(classifyThermalComfort(null, null)).toBe('unknown');
  });

  it('builds raw measured aerobic efficiency (m/beat) and 28-day median trend', () => {
    const runs = [
      makeRun('1', '2026-08-01', 10000, 3600, 150, 29, 78), // EF = 1.111, humidHot
      makeRun('2', '2026-08-15', 10000, 3540, 148, 28, 76), // EF = 1.145
      makeRun('3', '2026-08-25', 10000, 3500, 146, 22, 58), // EF = 1.174, mild
      makeRun('4', '2026-09-10', 10000, 3420, 144, 18, 52), // EF = 1.218
      makeRun('5', '2026-09-20', 10000, 3360, 142, 13, 50), // EF = 1.258, cool
      makeRun('6', '2026-09-28', 10000, 3320, 141, 12, 48), // EF = 1.282, cool
      // Short jog should be filtered out
      makeRun('short', '2026-09-29', 1500, 600, 130, 14, 50),
    ];
    const result = buildAerobicEfficiency(runs, 90, '2026-09-30');
    expect(result.points).toHaveLength(6);
    expect(result.points[0]!.comfort).toBe('humidHot');
    expect(result.points[5]!.comfort).toBe('cool');
    expect(result.latest?.ef).toBeCloseTo(1.282, 3);
    expect(result.delta30d).toBeGreaterThan(0.08);
  });

  it('detects ACWR high spike or combined ACWR + HRV/RHR strain', () => {
    const balance: TrainingBalancePoint[] = [
      { date: '2026-09-29', acute_7d: 520, chronic_28d: 390, acute_days_with_data: 7, chronic_days_with_data: 28, acute_chronic_ratio: 1.38 },
    ];
    const hrv: MetricSeries = {
      metric: 'hrv_rmssd',
      unit: 'ms',
      source: 'metric_samples',
      window_days: 30,
      points: [
        ...Array.from({ length: 14 }, (_, i) => ({ date: `2026-09-${String(i + 10).padStart(2, '0')}`, value: 55 })),
        { date: '2026-09-27', value: 48 },
        { date: '2026-09-28', value: 46 },
        { date: '2026-09-29', value: 47 },
      ],
      days_with_data: 17,
    };
    const signal = detectAcwrRisk(balance, hrv, null);
    expect(signal?.level).toBe('warn');
    expect(signal?.acwr).toBe(1.38);
    expect(signal?.hrvDeltaPct).toBeLessThanOrEqual(-10);

    // High ACWR >= 1.50 triggers even without HRV series
    const high = detectAcwrRisk(
      [{ ...balance[0]!, acute_chronic_ratio: 1.56 }],
      null,
      null,
    );
    expect(high?.level).toBe('high');
  });

  it('projects injuries onto the ACWR date axis and ignores out-of-range records', () => {
    const dates = ['2026-09-01', '2026-09-05', '2026-09-10', '2026-09-15', '2026-09-20'];
    const injuries: Injury[] = [
      { id: 1, title: 'IT band', body_part: 'it_band_r', severity: 2, start_date: '2026-09-04', end_date: '2026-09-12', notes: '', created_at: '', updated_at: '' },
      { id: 2, title: 'Old ankle', body_part: 'ankle_l', severity: 1, start_date: '2026-06-01', end_date: '2026-06-15', notes: '', created_at: '', updated_at: '' },
    ];
    const spans = injurySpansInRange(injuries, dates);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.axisStart).toBe('2026-09-05');
    expect(spans[0]!.axisEnd).toBe('2026-09-15');
  });
});
