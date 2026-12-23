import type { DemoData } from './dataset';
import { at, dayKey, round } from './rng';
import type { MetricBaseline } from '../lib/bridge/types';
import type { ClimbSegment, DailyHeartRateExtreme, HeartRateDrift, HeartRateZoneOptions, HeartRateZonePreference, HourlySteps, TrainingBalancePoint, Workout, WorkoutInsight, WorkoutSeries } from '../types';
import { demoStrengthDetail } from './strength';
import { demoHeartOnlySeries, demoPoolLaps } from './sports';
import { demoIntervalHeartRate, demoIntervalLaps, demoIntervalSummary, isDemoIntervalRun } from './intervals';

/** 力量训练：只有心率曲线（组间回落）和逐组明细，没有配速、分段和轨迹。 */
const strengthSeries = (workout: Workout): WorkoutSeries => {
  const start = Date.parse(workout.start_time), seconds = workout.moving_seconds ?? 1;
  const samples = Array.from({ length: Math.floor(seconds / 10) + 1 }, (_, i) => ({
    timestamp: new Date(start + i * 10_000).toISOString(),
    heart_rate: Math.round((workout.avg_hr ?? 115) + Math.sin(i / 6) * 14 - Math.max(0, 15 - i)),
  }));
  return { workout_id: workout.workout_id, samples, route: [], pauses: [], splits: [], laps: [],
    summary: {}, climbs: null, strength: demoStrengthDetail(workout) };
};

/** 泳池游泳：只有心率和逐趟明细（laps[].pool），没有配速、海拔、公里分段和轨迹。 */
const poolSwimSeries = (workout: Workout): WorkoutSeries => ({
  ...demoHeartOnlySeries(workout),
  laps: demoPoolLaps(workout),
});

/** 徒步的合成爬坡/下坡段，和海拔曲线的最高点、起终点对得上。 */
const hikingClimbs = (workout: Workout, start: number, seconds: number, distance: number, gain: number): ClimbSegment[] => {
  const loss = workout.elevation_loss_m ?? gain;
  const upStart = 0.08, upEnd = 0.52, downStart = 0.58, downEnd = 0.94;
  const upDist = (upEnd - upStart) * distance, upSec = Math.round((upEnd - upStart) * seconds);
  const downDist = (downEnd - downStart) * distance, downSec = Math.round((downEnd - downStart) * seconds);
  const avgHr = workout.avg_hr ?? 120;
  return [
    {
      kind: 'climb',
      start_time: new Date(start + Math.round(upStart * seconds) * 1000).toISOString(),
      end_time: new Date(start + Math.round(upEnd * seconds) * 1000).toISOString(),
      start_distance_m: Math.round(upStart * distance),
      end_distance_m: Math.round(upEnd * distance),
      elevation_change_m: gain,
      average_grade_pct: round((gain / Math.max(1, upDist)) * 100, 1),
      moving_seconds: upSec,
      vertical_speed_m_per_h: Math.round(gain / (upSec / 3600)),
      average_hr: avgHr + 9,
      average_pace_min_per_km: round((upSec / 60) / (upDist / 1000), 2),
    },
    {
      kind: 'descent',
      start_time: new Date(start + Math.round(downStart * seconds) * 1000).toISOString(),
      end_time: new Date(start + Math.round(downEnd * seconds) * 1000).toISOString(),
      start_distance_m: Math.round(downStart * distance),
      end_distance_m: Math.round(downEnd * distance),
      elevation_change_m: -loss,
      average_grade_pct: -round((loss / Math.max(1, downDist)) * 100, 1),
      moving_seconds: downSec,
      vertical_speed_m_per_h: null,
      average_hr: avgHr - 7,
      average_pace_min_per_km: round((downSec / 60) / (downDist / 1000), 2),
    },
  ];
};

/** All detail views derive from the same sample records, never an unrelated set of totals. */
export const demoWorkoutSeries = (workout: Workout): WorkoutSeries => {
  if (workout.effective_type === 'strength') return strengthSeries(workout);
  if (workout.effective_type === 'pool_swimming') return poolSwimSeries(workout);
  if (!workout.distance_meters) return demoHeartOnlySeries(workout);
  const start = Date.parse(workout.start_time), seconds = workout.moving_seconds ?? 1;
  const distance = workout.distance_meters, pace = seconds / distance * 1000;
  const running = workout.effective_type === 'running' || workout.effective_type === 'treadmill';
  const indoor = workout.effective_type === 'treadmill' || workout.effective_type === 'indoor_cycling';
  const hiking = workout.effective_type === 'hiking';
  const totalSamples = Math.floor(seconds / 10) + 1;
  const gain = workout.elevation_gain_m ?? 0;
  const intervalRun = isDemoIntervalRun(workout);
  const longRun = running && !intervalRun && distance >= 10_000;
  const pauseSeconds = longRun ? 52 : 0;
  const pauseAtProgress = longRun ? 3000 / distance : -1;
  const pauseSpanProgress = longRun ? pauseSeconds / Math.max(1, seconds) : 0;
  const samples = Array.from({ length: totalSamples }, (_, i) => {
    const progress = totalSamples > 1 ? i / (totalSamples - 1) : 0;
    const altitude = indoor ? null : hiking
      ? round(180 + Math.sin(progress * Math.PI) * gain + Math.sin(i / 22) * 12, 1)
      : round(38 + Math.sin(i / 38) * 14, 1);
    const baseHr = workout.avg_hr ?? 140;
    let hr: number;
    if (intervalRun) {
      hr = demoIntervalHeartRate(workout, i * 10);
    } else if (longRun) {
      // 真实长距离心率曲线：前 10% 热身爬升 → 中段稳态 Z2 → 第 4 km 红绿灯短暂停回落 → 第 8 km 起后程心率漂移进 Z3。
      const warmup = progress < 0.08 ? -16 * (1 - progress / 0.08) : 0;
      const drift = progress > 0.58 ? ((progress - 0.58) / 0.42) * 22 : (progress - 0.08) * 4;
      const inPause = progress >= pauseAtProgress && progress <= pauseAtProgress + pauseSpanProgress * 1.4;
      const pauseDip = inPause ? -11 : 0;
      hr = Math.round(baseHr - 3 + warmup + drift + pauseDip + Math.sin(i / 19) * 2.2);
    } else {
      hr = Math.round(baseHr + Math.sin(i / 13) * 5 - Math.max(0, 12 - i) + progress * 6);
    }
    return {
      timestamp: new Date(start + i * 10_000).toISOString(),
      heart_rate: hr,
      speed: distance / seconds * (1 + Math.sin(i / 15) * .035),
      pace: pace / 60 * (1 - Math.sin(i / 15) * .035),
      cadence: running ? Math.round((workout.avg_cadence_spm ?? 172) + Math.sin(i / 8) * 3) : null,
      stride_cm: running ? round(workout.avg_stride_cm ?? 98, 1) : null,
      altitude_m: altitude,
      power_watts: running ? Math.round(234 + Math.sin(i / 12) * 16) : null,
      ground_contact_ms: running ? Math.round(241 + Math.sin(i / 8) * 8) : null,
      vertical_oscillation_mm: running ? round(79 + Math.sin(i / 15) * 4, 1) : null,
      vertical_ratio_pct: running ? 8.1 : null,
      equivalent_pace_s_per_km: pace,
    };
  });
  /* 每公里配速围着整场平均上下摆一点；长距离跑在第 4 公里停过一次（红绿灯），那一公里的用时只算运动中。 */
  const count = Math.ceil(distance / 1000);
  /* 摆动按距离加权后归一：各公里运动中用时加起来仍是整场运动时长。 */
  const paceWobble = (i: number) => (running ? 1 + Math.sin(i * 1.3 + 0.5) * 0.03 : 1);
  const wobbleMean = Array.from({ length: count }, (_, i) => paceWobble(i) * Math.min(1000, distance - i * 1000)).reduce((a, b) => a + b, 0) / distance;
  const splits = Array.from({ length: count }, (_, i) => {
    const meters = Math.min(1000, distance - i * 1000);
    const from = round(seconds * i * 1000 / distance, 1), to = round(seconds * Math.min(distance, (i + 1) * 1000) / distance, 1);
    const moving = round((to - from) * paceWobble(i) / wobbleMean, 1);
    const splitCadence = running ? Math.round((workout.avg_cadence_spm ?? 172) + Math.sin(i * 1.7) * 3) : null;
    const paused = longRun && i === 3 ? pauseSeconds : 0;
    const splitStartMs = start + seconds * i * 1000 / distance * 1000;
    const splitEndMs = start + seconds * Math.min(distance, (i + 1) * 1000) / distance * 1000;
    const inSplit = samples.filter((s) => {
      const ms = Date.parse(s.timestamp);
      return ms >= splitStartMs && ms <= splitEndMs && s.heart_rate != null;
    });
    const splitHr = inSplit.length
      ? Math.round(inSplit.reduce((sum, s) => sum + (s.heart_rate ?? 0), 0) / inSplit.length)
      : (workout.avg_hr == null ? null : Math.round(workout.avg_hr - 6 + Math.min(i, 8) * 1.2));
    return { index: i + 1, start_time: new Date(splitStartMs).toISOString(),
      end_time: new Date(splitEndMs).toISOString(),
      distance_m: meters, duration_seconds: round(moving + paused, 1), moving_seconds: moving,
      pace_min_per_km: (moving / meters * 1000) / 60,
      avg_hr: splitHr, max_hr: workout.max_hr,
      avg_cadence_spm: splitCadence,
      ...(splitCadence ? { avg_stride_cm: Math.round(meters * 100 / (moving / 60 * splitCadence)) } : {}),
      partial: meters < 1000 };
  });
  const pauses = longRun ? [{ start_time: splits[3]!.start_time, end_time: new Date(Date.parse(splits[3]!.start_time) + pauseSeconds * 1000).toISOString(), kind: 'manual' }] : [];
  const laps = intervalRun ? demoIntervalLaps(workout, samples) : [];
  // A clearly synthetic loop, never a person's location history. Each record gets its own
  // wobble and stretch (seeded by its id) so list thumbnails are not a wall of identical circles.
  const radius = distance / (2 * Math.PI * 111320);
  const seed = [...workout.workout_id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const lobes = 2 + (seed % 3), wobble = 0.16 + ((seed >>> 3) % 5) * 0.05, phase = ((seed >>> 6) % 628) / 100, stretch = 0.65 + ((seed >>> 9) % 8) * 0.1;
  const route = workout.gps_available ? samples.map((sample, i) => {
    const angle = i / Math.max(1, samples.length - 1) * Math.PI * 2;
    const r = radius * (1 + wobble * Math.sin(lobes * angle + phase));
    return { timestamp: sample.timestamp, latitude: 25.035 + r * Math.sin(angle), longitude: 121.535 + r * stretch * Math.cos(angle) / Math.cos(25.035 * Math.PI / 180), altitude_m: sample.altitude_m };
  }) : [];
  return { workout_id: workout.workout_id, samples, route, pauses, splits, laps,
    ...(intervalRun ? { intervals: demoIntervalSummary(laps, samples) } : {}),
    summary: { average_pace: pace / 60, average_cadence: workout.avg_cadence_spm, max_cadence: workout.max_cadence_spm,
      average_stride_cm: workout.avg_stride_cm, elevation_gain_m: workout.elevation_gain_m, elevation_loss_m: workout.elevation_loss_m,
      average_power_watts: running ? 234 : null, max_power_watts: running ? 250 : null,
      average_ground_contact_ms: running ? 241 : null, average_vertical_oscillation_mm: running ? 79 : null,
      average_vertical_ratio_pct: running ? 8.1 : null, best_equivalent_pace_s_per_km: pace },
    climbs: indoor ? null : { method: { smoothing_window_s: 30, reversal_m: 8, min_change_m: 10, min_grade_pct: 1, moving_speed_m_s: 1 }, segments: hiking && gain > 0 ? hikingClimbs(workout, start, seconds, distance, gain) : [] } };
};

export const demoBaselines = (data: DemoData, names: string[]): MetricBaseline[] => names.flatMap(metric => {
  const points = data.metrics[metric]?.slice(-29) ?? [], latest = points[points.length - 1];
  if (!latest || points.length < 15) return [];
  const values = points.slice(0, -1).map(p => p.value).sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)], spread = Math.max(.1, values[values.length - 1] - values[0]);
  const delta = round(latest.value - median, 2), direction = delta > spread * .3 ? 'above' : delta < -spread * .3 ? 'below' : 'usual';
  // 常态带（3.1）：之前 90 天第 10 / 第 90 百分位，和 core insight::anomaly 同一个规则。
  const usual = (data.metrics[metric] ?? []).slice(-91, -1).map(p => p.value).sort((a, b) => a - b);
  const q = (f: number) => usual[Math.round(f * (usual.length - 1))];
  return [{ metric, latest_date: latest.date, latest: latest.value, median, spread, days: values.length, delta, direction, message_code: `ui.metric_baseline.${direction}`,
    usual_low: usual.length >= 14 ? q(.1) : null, usual_high: usual.length >= 14 ? q(.9) : null, usual_days: usual.length }];
});

export const demoHourlySteps = (data: DemoData, start: string, end: string): HourlySteps[] => data.metrics.steps
  .filter(p => p.date >= start && p.date <= end).flatMap(p => {
    const hours = p.date === dayKey(data.now) ? data.now.getHours() + 1 : 24;
    const weights = Array.from({ length: hours }, (_, h) => h < 6 ? 0 : h === 7 || h === 18 ? 5 : 1);
    const sum = weights.reduce<number>((a, b) => a + b, 0) || 1;
    let cumulative = 0;
    return weights.map((weight, hour) => {
      const before = Math.round(cumulative / sum * p.value); cumulative += weight;
      return { date: p.date, hour, steps: Math.round(cumulative / sum * p.value) - before };
    });
  });

export const demoHeartExtremes = (data: DemoData, days: number): DailyHeartRateExtreme[] => {
  const from = dayKey(at(data.now, 1 - days)), buckets = new Map<string, number[]>();
  for (const p of data.heart) { const date = dayKey(new Date(p.timestamp)); if (date >= from) { const values = buckets.get(date) ?? []; values.push(p.value); buckets.set(date, values); } }
  return [...buckets].map(([date, v]) => ({ date, min: Math.min(...v), max: Math.max(...v), average: round(v.reduce((a, b) => a + b, 0) / v.length, 1), samples: v.length }));
};

export const demoTrainingBalance = (data: DemoData, days: number): TrainingBalancePoint[] => {
  const loads = new Map<string, number>();
  for (const w of data.workouts) { const date = dayKey(new Date(w.start_time)); loads.set(date, (loads.get(date) ?? 0) + (w.training_load ?? 0)); }
  return Array.from({ length: Math.min(days, 337) }, (_, i, ) => {
    const end = at(data.now, i - Math.min(days, 337) + 1);
    const sum = (n: number) => Array.from({ length: n }, (_, j) => loads.get(dayKey(at(end, -j))) ?? 0).reduce((a, b) => a + b, 0);
    const acute = sum(7), chronic = sum(28);
    return { date: dayKey(end), acute_7d: acute, chronic_28d: chronic, acute_days_with_data: 7, chronic_days_with_data: 28, acute_chronic_ratio: chronic ? round(acute / (chronic / 4), 2) : null };
  });
};

export const demoZones = (data: DemoData, preference: HeartRateZonePreference, days: number): HeartRateZoneOptions => {
  const maximum = Math.max(...data.workouts.map(w => w.max_hr ?? 0));
  const resting = Math.round(data.metrics.resting_hr.slice(-28).reduce((s, p) => s + p.value, 0) / 28);
  const bases = [
    { id: 'observed_max', kind: 'max_hr', label: 'Workout maximum', value: maximum, unit: 'bpm', source: 'workouts', measuredAt: data.now.toISOString() },
    { id: 'computed_resting', kind: 'resting_hr', label: 'Resting HR', value: resting, unit: 'bpm', source: 'daily_metrics', noteCount: 28 },
    { id: 'lactate_threshold', kind: 'threshold_hr', label: 'Lactate threshold', value: 168, unit: 'bpm', source: 'daily_metrics' },
  ];
  const bands = Array.from({ length: 5 }, (_, i) => ({ zone: i + 1, label: `Z${i + 1}`, lowPercent: 50 + i * 10, highPercent: 60 + i * 10 }));
  const models = ['max_hr', 'hr_reserve', 'lactate_threshold'].map(id => ({ id, label: id, formula: id, requires: id === 'hr_reserve' ? ['max_hr', 'resting_hr'] : [id === 'max_hr' ? 'max_hr' : 'threshold_hr'], bands, available: true }));
  const zones = bands.map(b => ({ zone: b.zone, label: b.label,
    minBpm: Math.round((preference.model === 'hr_reserve' ? resting : 0) + (preference.model === 'hr_reserve' ? maximum - resting : preference.model === 'lactate_threshold' ? 168 : maximum) * b.lowPercent / 100),
    maxBpm: Math.round((preference.model === 'hr_reserve' ? resting : 0) + (preference.model === 'hr_reserve' ? maximum - resting : preference.model === 'lactate_threshold' ? 168 : maximum) * b.highPercent / 100), seconds: 0 }));
  const from = Date.parse(at(data.now, -days).toISOString()); let below = 0, above = 0;
  // 每周堆叠柱：按周一开始的本地周累计（和后端 hr_zones.rs 的 zone_weeks 一样，没落进区间的周也列出来）。
  const weekOf = (iso: string) => { const d = new Date(iso); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const weekly = new Map<string, number[]>();
  for (const w of data.workouts.filter(w => Date.parse(w.start_time) >= from)) {
    const week = weekly.get(weekOf(w.start_time)) ?? zones.map(() => 0);
    weekly.set(weekOf(w.start_time), week);
    for (const s of demoWorkoutSeries(w).samples) {
      const index = zones.findIndex(z => s.heart_rate! >= z.minBpm && s.heart_rate! < z.maxBpm);
      if (index >= 0) { zones[index].seconds += 10; week[index] += 10; } else if (s.heart_rate! < zones[0].minBpm) below += 10; else above += 10;
    }
  }
  const weeks = [...weekly.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([weekStart, seconds]) => ({ weekStart, seconds }));
  return { bases, models, preference, windowDays: days, report: preference.model ? { model: preference.model, modelLabel: preference.model, formula: preference.model, bases, zones, belowZone1Seconds: below, aboveZone5Seconds: above, totalSeconds: zones.reduce((s, z) => s + z.seconds, below + above), windowDays: days, source: 'workouts', weeks } : null };
};

const demoHeartRateDrift = (workout: Workout): HeartRateDrift | null => {
  const seconds = workout.moving_seconds ?? 0, distance = workout.distance_meters ?? 0, avgHr = workout.avg_hr ?? 0;
  if (workout.effective_type !== 'running' || seconds < 1800 || distance < 5000 || avgHr < 90) return null;
  const seed = Math.floor(Number(workout.workout_id) / 60) % 100;
  const rise = 4.2 + (seed % 5) * 0.9;
  const firstHr = round(avgHr - rise / 2, 1), secondHr = round(avgHr + rise / 2, 1);
  const speed = distance / seconds;
  const firstSpeed = round(speed * 1.008, 3), secondSpeed = round(speed * 0.992, 3);
  const firstMpb = round((firstSpeed * 60) / firstHr, 3), secondMpb = round((secondSpeed * 60) / secondHr, 3);
  const halfSamples = Math.max(10, Math.floor((workout.sample_count ?? Math.floor(seconds / 10)) / 2));
  return {
    first_half_metres_per_beat: firstMpb,
    second_half_metres_per_beat: secondMpb,
    drift_percent: round(((secondMpb - firstMpb) / firstMpb) * 100, 1),
    first_half_avg_hr: firstHr,
    second_half_avg_hr: secondHr,
    first_half_avg_speed_mps: firstSpeed,
    second_half_avg_speed_mps: secondSpeed,
    first_half_samples: halfSamples,
    second_half_samples: halfSamples,
    speed_cv: round(0.032 + (seed % 4) * 0.005, 3),
  };
};

export const demoInsight = (data: DemoData, workout: Workout): WorkoutInsight => {
  if (workout.effective_type !== 'running') return { workout_id: workout.workout_id, workout_type: workout.effective_type, supported: false, unsupported_reason: null, unsupported_code: 'unsupported_workout_type', facts: [], baseline_included: [], baseline_excluded: [] };
  // 「距离相近」：和真应用一样只拿距离差 20% 以内的往次比（insight::baseline::DISTANCE_TOLERANCE）（以前不筛，12 公里长距离拿去和 6 公里比）。
  const near = (w: Workout) => Math.abs((w.distance_meters ?? 0) - (workout.distance_meters ?? 0)) <= (workout.distance_meters ?? 0) * 0.2;
  const peers = data.workouts.filter(w => w.workout_id !== workout.workout_id && w.effective_type === workout.effective_type && w.start_time < workout.start_time && near(w)).slice(0, 8);
  const drift = demoHeartRateDrift(workout);
  return { workout_id: workout.workout_id, workout_type: workout.effective_type, supported: true, unsupported_reason: null,
    baseline_included: peers.map(w => ({ workout_id: w.workout_id, start_time: w.start_time, distance_meters: w.distance_meters ?? 0 })), baseline_excluded: [],
    heart_rate_drift: drift, heart_rate_drift_unavailable: drift ? null : 'too_short',
    facts: ['avg_hr', 'distance', 'duration'].map(metric => {
      const key = metric === 'distance' ? 'distance_meters' : metric === 'duration' ? 'moving_seconds' : metric;
      const read = (w: Workout) => Number(w[key as keyof Workout]);
      const value = read(workout), baseline = peers.length ? peers.reduce((sum, w) => sum + read(w), 0) / peers.length : null;
      return { fact_id: `run.${metric}`, metric, value, unit: metric === 'avg_hr' ? 'bpm' : metric === 'distance' ? 'm' : 's',
        comparison: baseline ? { baseline_value: baseline, delta: value - baseline, delta_percent: (value - baseline) / baseline * 100, direction: value > baseline ? 'higher' : 'lower' } : null,
        baseline_window: { kind: 'comparable_runs', days: 90, min_samples: 3, max_samples: 8 }, baseline_count: peers.length,
        evidence_count: peers.length, source: 'device', confidence: 'high', reason: null, evidence_refs: peers.map(w => w.workout_id) };
    }) };
};
