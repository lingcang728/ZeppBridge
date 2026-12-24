import { describe, expect, it } from 'vitest';
import {
  analyzeSteadyDrift,
  buildFocusTimeSpans,
  buildRhythmModel,
  detectCadenceLock,
  dewPointC,
  summarizeWorkoutSignal,
} from '../workoutSignals';
import type { WorkoutSeriesSample, WorkoutSplitRow } from '../../types';
import { buildDemoData } from '../../demo/dataset';
import { demoWorkoutSeries } from '../../demo/details';

const makeSteadyRun = (kmCount: number, driftFromKm: number | null) => {
  const start = Date.parse('2026-12-16T07:00:00Z');
  const secPerKm = 340; // 5:40/km
  const splits: WorkoutSplitRow[] = [];
  const samples: WorkoutSeriesSample[] = [];
  for (let km = 1; km <= kmCount; km += 1) {
    const kmStart = start + (km - 1) * secPerKm * 1000;
    const kmEnd = start + km * secPerKm * 1000;
    const driftBump = driftFromKm != null && km >= driftFromKm ? 12 + (km - driftFromKm) * 2.5 : 0;
    const hr = Math.round(142 + driftBump);
    splits.push({
      index: km,
      start_time: new Date(kmStart).toISOString(),
      end_time: new Date(kmEnd).toISOString(),
      distance_m: 1000,
      duration_seconds: secPerKm,
      moving_seconds: secPerKm,
      pace_min_per_km: secPerKm / 60,
      avg_hr: hr,
      max_hr: hr + 4,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
      partial: false,
      avg_cadence_spm: 172,
    });
    for (let s = 0; s < secPerKm; s += 10) {
      samples.push({
        timestamp: new Date(kmStart + s * 1000).toISOString(),
        heart_rate: hr,
        speed: 1000 / secPerKm,
        cadence: 172,
      });
    }
  }
  return { splits, samples };
};

describe('workoutSignals', () => {
  it('computes Magnus dew point from temperature and humidity', () => {
    expect(dewPointC(26, 75)).toBeCloseTo(21.2, 0);
    expect(dewPointC(19, 53)).toBeCloseTo(9.2, 0);
    expect(dewPointC(null, 50)).toBeNull();
  });

  it('detects steady heart-rate drift and pinpoints onset kilometer', () => {
    const { splits, samples } = makeSteadyRun(12, 8);
    const drift = analyzeSteadyDrift(splits, samples, [], [], false);
    expect(drift).not.toBeNull();
    expect(drift!.decouplingPct).toBeGreaterThan(6);
    expect(drift!.onsetKm).toBe(8);
    expect(drift!.onsetTimeMs).toBe(Date.parse(splits[7]!.start_time));
  });

  it('returns null onset on a rock-steady run without drift', () => {
    const { splits, samples } = makeSteadyRun(12, null);
    const drift = analyzeSteadyDrift(splits, samples, [], [], false);
    expect(drift).not.toBeNull();
    expect(Math.abs(drift!.decouplingPct)).toBeLessThan(1);
    expect(drift!.onsetKm).toBeNull();
  });

  it('flags sustained optical cadence lock after a sudden HR jump', () => {
    const start = Date.parse('2026-12-16T07:00:00Z');
    const samples: WorkoutSeriesSample[] = Array.from({ length: 40 }, (_, i) => ({
      timestamp: new Date(start + i * 10_000).toISOString(),
      // 前 120 秒正常 142 bpm，随后突跳锁死在步频 174 持续 120 秒
      heart_rate: i >= 12 && i <= 24 ? 174 : 142,
      cadence: 174,
      speed: 2.9,
    }));
    const locks = detectCadenceLock(samples, []);
    expect(locks).toHaveLength(1);
    expect(locks[0]!.avgHr).toBe(174);
    expect(locks[0]!.end - locks[0]!.start).toBeGreaterThanOrEqual(60_000);
  });

  it('omits bottom strip on steady runs while providing 1-km focus spans matching Splits card', () => {
    const { splits } = makeSteadyRun(12, 8);
    expect(buildRhythmModel(splits, [], null, 8)).toBeNull();
    const spans = buildFocusTimeSpans(splits, [], null);
    expect(spans.map((x) => x.key)).toEqual(['km-1', 'km-2', 'km-3', 'km-4', 'km-5', 'km-6', 'km-7', 'km-8', 'km-9', 'km-10', 'km-11', 'km-12']);
  });

  it('summarizes highest-priority Ask AI signal only when real anomalies occur', () => {
    const { splits, samples } = makeSteadyRun(12, 8);
    const drift = analyzeSteadyDrift(splits, samples, [], [], false);
    const signal = summarizeWorkoutSignal(splits, null, drift, [], { temperature_c: 26, humidity_pct: 75 });
    expect(signal?.kind).toBe('drift');
    if (signal?.kind === 'drift') {
      expect(signal.onsetKm).toBe(8);
      expect(signal.dewPointC).toBeCloseTo(21.2, 0);
    }
  });

  it('produces real steady drift, onset km, 1-km focus spans, and Ask AI signal on the demo long run', () => {
    // 演示数据按当前时刻生成，挑中的长距离跑会随日期和钟点变：钉住时间，结果才稳定。
    const data = buildDemoData(new Date(2026, 11, 21, 12));
    const longRun = data.workouts.find((w) => w.effective_type === 'running' && (w.distance_meters ?? 0) >= 10_000);
    expect(longRun).toBeDefined();
    const series = demoWorkoutSeries(longRun!);
    const locks = detectCadenceLock(series.samples, series.pauses);
    const drift = analyzeSteadyDrift(series.splits, series.samples, series.pauses, locks, false);
    const rhythm = buildRhythmModel(series.splits, series.laps, series.intervals, drift?.onsetKm ?? null);
    const spans = buildFocusTimeSpans(series.splits, series.laps, series.intervals);
    const signal = summarizeWorkoutSignal(series.splits, series.intervals, drift, locks, longRun!.cloud_summary?.weather);
    expect(drift).not.toBeNull();
    expect(drift!.decouplingPct).toBeGreaterThanOrEqual(5);
    expect(drift!.onsetKm).not.toBeNull();
    expect(rhythm).toBeNull();
    expect(spans.length).toBeGreaterThanOrEqual(10);
    expect(signal?.kind).toBe('drift');
  });
});
