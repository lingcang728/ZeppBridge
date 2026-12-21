import { describe, expect, it } from 'vitest';
import { buildDistanceOverlay, buildOverlayChartOption, canCompareWorkouts } from '../workoutCompare';
import { chartPalettes } from '../echartsTheme';
import type { Workout, WorkoutSeries } from '../../types';

const makeWorkout = (id: string, distM: number, sec: number, hr: number, type = 'running', tempC?: number): Workout => ({
  workout_id: id,
  workout_type: type,
  normalized_type: type,
  type_source: 'numeric_mapped',
  effective_type: type,
  start_time: '2026-12-20T07:00:00+08:00',
  end_time: new Date(Date.parse('2026-12-20T07:00:00+08:00') + sec * 1000).toISOString(),
  distance_meters: distM,
  moving_seconds: sec,
  avg_hr: hr,
  gps_available: true,
  sample_count: 60,
  source_scope: 'device',
  ...(tempC != null ? { cloud_summary: { weather: { temperature_c: tempC, humidity_pct: 55 } } } : {}),
});

const makeSeries = (w: Workout, hrAt: (progress: number) => number, speedMps: number): WorkoutSeries => {
  const start = Date.parse(w.start_time);
  const count = 81;
  const stepMs = ((w.moving_seconds ?? 3000) * 1000) / (count - 1);
  return {
    workout_id: w.workout_id,
    samples: Array.from({ length: count }, (_, i) => {
      const progress = i / (count - 1);
      return {
        timestamp: new Date(start + i * stepMs).toISOString(),
        heart_rate: Math.round(hrAt(progress)),
        speed: speedMps,
        pace: (1000 / speedMps) / 60,
        altitude_m: Math.round(40 + Math.sin(progress * Math.PI) * 25),
        cadence: Math.round(170 + progress * 6),
      };
    }),
    route: [],
    pauses: [],
    splits: [],
    laps: [],
    summary: {},
    climbs: null,
  };
};

describe('workoutCompare', () => {
  it('allows comparing two distance workouts in the same sport family only', () => {
    const runA = makeWorkout('a', 10000, 3300, 146);
    const runB = makeWorkout('b', 12000, 4200, 152);
    const ride = makeWorkout('c', 25000, 3600, 132, 'outdoor_cycling');
    const yoga = makeWorkout('d', 0, 2400, 95, 'yoga');

    expect(canCompareWorkouts(runA, runB)).toBe(true);
    expect(canCompareWorkouts(runA, runA)).toBe(false);
    expect(canCompareWorkouts(runA, ride)).toBe(false);
    expect(canCompareWorkouts(runA, yoga)).toBe(false);
  });

  it('aligns HR, pace, elapsed delta, and computes deterministic efficiency verdict', () => {
    const runA = makeWorkout('a', 10000, 3200, 145, 'running', 12); // faster: 5:20/km
    const runB = makeWorkout('b', 12000, 4200, 154, 'running', 18); // slower: 5:50/km
    const seriesA = makeSeries(runA, (p) => 141 + p * 8, 10000 / 3200);
    const seriesB = makeSeries(runB, (p) => 150 + p * 8, 12000 / 4200);

    const overlay = buildDistanceOverlay(runA, seriesA, runB, seriesB, 50);
    expect(overlay.sharedMeters).toBe(10000);
    expect(overlay.distancesM).toHaveLength(50);
    expect(overlay.hrA[25]).toBeLessThan(overlay.hrB[25]!);
    expect(overlay.paceSecA[25]).toBeLessThan(overlay.paceSecB[25]!);
    expect(overlay.deltaSec[49]).toBeLessThan(-200);
    expect(overlay.summaryA.ef!).toBeGreaterThan(overlay.summaryB.ef!);
    expect(overlay.diff.verdict).toBe('moreEfficient');
    expect(overlay.diff.tempDeltaC).toBe(-6);
    expect(overlay.diff.sharedHrDeltaBpm!).toBeLessThanOrEqual(-8);
  });

  it('identifies the km span where heart rate diverged most', () => {
    const runA = makeWorkout('a', 6000, 2100, 145);
    const runB = makeWorkout('b', 6000, 2100, 149);
    // Identical first 3 km, then A stays steady while B drifts +12 bpm in km 4-6
    const seriesA = makeSeries(runA, () => 144, 6000 / 2100);
    const seriesB = makeSeries(runB, (p) => (p >= 0.5 ? 156 : 144), 6000 / 2100);

    const overlay = buildDistanceOverlay(runA, seriesA, runB, seriesB, 60);
    expect(overlay.diff.biggestDivergence).not.toBeNull();
    expect(overlay.diff.biggestDivergence!.startKm).toBeGreaterThanOrEqual(4);
    expect(overlay.diff.biggestDivergence!.endKm).toBe(6);
    expect(overlay.diff.biggestDivergence!.hrDeltaBpm).toBeLessThanOrEqual(-10);
  });

  it('overlays altitude and cadence curves alongside HR and pace', () => {
    const runA = makeWorkout('a', 6000, 2100, 145);
    const runB = makeWorkout('b', 6000, 2200, 150);
    const seriesA = makeSeries(runA, () => 145, 6000 / 2100);
    const seriesB = makeSeries(runB, () => 150, 6000 / 2200);
    const overlay = buildDistanceOverlay(runA, seriesA, runB, seriesB, 40);

    expect(overlay.altitudeA.some((v) => v != null)).toBe(true);
    expect(overlay.cadenceA.some((v) => v != null)).toBe(true);
    for (const kind of ['hr', 'pace', 'altitude', 'cadence'] as const) {
      const opt = buildOverlayChartOption({
        kind,
        overlay,
        palette: chartPalettes.dark,
        dateA: '12/21',
        dateB: '12/20',
        distUnitShort: 'km',
        formatDistAxis: (m) => (m / 1000).toFixed(1),
        convertPace: (s) => s,
        formatPace: (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`,
        paceUnit: '/km',
        deltaAhead: (s) => `快 ${s}`,
        deltaBehind: (s) => `慢 ${s}`,
      });
      expect(opt?.series).toHaveLength(2);
    }
  });
});
