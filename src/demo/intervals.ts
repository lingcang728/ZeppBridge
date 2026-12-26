/**
 * 演示里的间歇课和天气：每周三傍晚那次跑步当成同一份课表的间歇课（热身、5 × 快 / 慢、放松），
 * 好让「分段」卡的间歇页、「快段与恢复」卡和「同一课程」卡在演示里也有东西看。数字全是合成的。
 *
 * 快段与恢复在桌面版由 core::workout_intervals 算；这里照同一个规则简化着算一遍（演示数据没有零碎小段）。
 */
import type { CourseSession, IntervalSummary, Workout, WorkoutLapKind, WorkoutLapRow, WorkoutSeriesSample, WorkoutWeather } from '../types';
import { demoText } from './texts';

const REPS = 5;
/** 各段占整场时长的份数和相对整场的配速：快段快 12%，恢复慢 30%。 */
const PLAN: { kind: WorkoutLapKind; share: number; pace: number }[] = [
  { kind: 'warmup', share: 18, pace: 1.12 },
  ...Array.from({ length: REPS }, (_, i) => [
    { kind: 'work' as const, share: 8 + (i === 2 ? 2 : 0), pace: 0.86 - (i % 2) * 0.02 },
    { kind: 'recovery' as const, share: 6, pace: 1.3 },
  ]).flat(),
  { kind: 'cooldown', share: 12, pace: 1.15 },
];

export const isDemoIntervalRun = (workout: Workout) => {
  if (workout.effective_type !== 'running' || !workout.distance_meters) return false;
  const start = new Date(workout.start_time);
  return start.getDay() === 3 && start.getHours() >= 17;
};

/** 课表里各段的起止秒和距离；距离按配速摊，合起来等于整场距离。 */
const segments = (workout: Workout) => {
  const seconds = workout.moving_seconds ?? 1;
  const total = PLAN.reduce((sum, seg) => sum + seg.share, 0);
  const lengths = PLAN.map((seg) => Math.round((seg.share / total) * seconds));
  const weights = PLAN.map((seg, i) => lengths[i]! / seg.pace);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  let at = 0;
  return PLAN.map((seg, i) => {
    const from = at;
    at += lengths[i]!;
    return { ...seg, from, to: at, meters: ((workout.distance_meters ?? 0) * weights[i]!) / weightSum };
  });
};

/** 间歇课的心率：快段里往上爬、恢复里往下掉，热身和放松平缓。 */
export const demoIntervalHeartRate = (workout: Workout): ((second: number) => number) => {
  const avg = workout.avg_hr ?? 155;
  const plan = segments(workout);
  return (second) => {
    const seg = plan.find((item) => second >= item.from && second < item.to) ?? plan[plan.length - 1]!;
    const progress = (second - seg.from) / Math.max(1, seg.to - seg.from);
    switch (seg.kind) {
      case 'warmup': return Math.round(avg - 30 + progress * 22);
      case 'work': return Math.round(avg + 4 + progress * 18);
      case 'recovery': return Math.round(avg + 20 - progress * 36);
      default: return Math.round(avg - 4 - progress * 22);
    }
  };
};

export const demoIntervalLaps = (workout: Workout, samples: WorkoutSeriesSample[]): WorkoutLapRow[] => {
  const start = Date.parse(workout.start_time);
  const cadence = workout.avg_cadence_spm ?? 172;
  const at = samples.map((sample) => (Date.parse(sample.timestamp) - start) / 1000);
  return segments(workout).map((seg, index) => {
    const inside = samples.filter((sample, i) => at[i]! >= seg.from && at[i]! < seg.to && sample.heart_rate != null);
    const hr = inside.length ? Math.round(inside.reduce((sum, sample) => sum + sample.heart_rate!, 0) / inside.length) : null;
    const seconds = seg.to - seg.from;
    const lapCadence = Math.round(cadence * (seg.kind === 'work' ? 1.05 : seg.kind === 'recovery' ? 0.94 : 0.98));
    return {
      index,
      start_time: new Date(start + seg.from * 1000).toISOString(),
      end_time: new Date(start + seg.to * 1000).toISOString(),
      distance_m: Math.round(seg.meters),
      duration_seconds: seconds,
      avg_hr: hr,
      max_hr: inside.length ? Math.max(...inside.map((sample) => sample.heart_rate!)) : null,
      avg_cadence_spm: lapCadence,
      stats: {
        kind: seg.kind,
        moving_ms: seconds * 1000,
        pace_s_per_km: Math.round((seconds * 1000 * 10) / seg.meters) / 10,
        cadence_spm: lapCadence,
        stride_cm: Math.round((seg.meters * 100) / ((seconds / 60) * lapCadence)),
        calories_kcal: Math.round((seg.meters / 1000) * 64),
      },
    };
  });
};

export const demoIntervalSummary = (laps: WorkoutLapRow[], samples: WorkoutSeriesSample[]): IntervalSummary => {
  const hrBetween = (lap: WorkoutLapRow) => samples
    .filter((sample) => sample.timestamp >= lap.start_time && sample.timestamp < lap.end_time && sample.heart_rate != null)
    .map((sample) => sample.heart_rate!);
  const reps = laps.flatMap((lap, i) => {
    if (lap.stats?.kind !== 'work') return [];
    const next = laps[i + 1];
    const hr = next?.stats?.kind === 'recovery' ? hrBetween(next) : [];
    return [{
      lap_index: lap.index,
      distance_m: lap.distance_m,
      moving_ms: lap.stats.moving_ms ?? lap.duration_seconds * 1000,
      pace_s_per_km: lap.stats.pace_s_per_km ?? 0,
      ...(lap.avg_hr != null ? { avg_hr: lap.avg_hr } : {}),
      ...(next && hr.length ? {
        recovery: {
          lap_index: next.index,
          moving_ms: next.duration_seconds * 1000,
          peak_hr: Math.max(...hr),
          end_hr: hr[hr.length - 1]!,
          drop_bpm: Math.max(...hr) - hr[hr.length - 1]!,
        },
      } : {}),
    }];
  });
  const meters = reps.reduce((sum, rep) => sum + rep.distance_m, 0);
  const ms = reps.reduce((sum, rep) => sum + rep.moving_ms, 0);
  const drops = reps.flatMap((rep) => (rep.recovery ? [rep.recovery.drop_bpm] : []));
  const hrs = reps.flatMap((rep) => (rep.avg_hr != null ? [rep.avg_hr] : []));
  return {
    reps,
    fast_pace_s_per_km: Math.round((ms / meters) * 10) / 10,
    ...(hrs.length ? { fast_hr_bpm: Math.round((hrs.reduce((a, b) => a + b, 0) / hrs.length) * 10) / 10 } : {}),
    ...(drops.length ? { recovery_drop_bpm: Math.round((drops.reduce((a, b) => a + b, 0) / drops.length) * 10) / 10 } : {}),
  };
};

export const demoCourseTitle = () => demoText().intervals;

/** 同一课程的历次：演示里所有周三间歇课，按时间先后。 */
export const demoCourseHistory = (workouts: Workout[], seriesOf: (workout: Workout) => { intervals?: IntervalSummary | null }): CourseSession[] =>
  workouts
    .filter(isDemoIntervalRun)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .slice(-20)
    .flatMap((workout) => {
      const summary = seriesOf(workout).intervals;
      return summary ? [{
        workout_id: workout.workout_id,
        start_time: workout.start_time,
        fast_reps: summary.reps.length,
        fast_pace_s_per_km: summary.fast_pace_s_per_km,
        ...(summary.fast_hr_bpm != null ? { fast_hr_bpm: summary.fast_hr_bpm } : {}),
        ...(summary.recovery_drop_bpm != null ? { recovery_drop_bpm: summary.recovery_drop_bpm } : {}),
      }] : [];
    });

/** 户外运动的天气：按季节与开始时间定一个，夏热冬凉、晚上给夜间的图标。 */
const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export const demoWeather = (workout: Workout): WorkoutWeather => {
  const start = new Date(workout.start_time);
  const seed = Math.floor(start.getTime() / 60000);
  const night = start.getHours() >= 18 || start.getHours() < 6;
  const clear = seed % 3 !== 0;
  // 按北半球月度正弦给出真实季节温湿：冬季 7–14°C、春秋季 16–22°C、夏季 26–32°C 且湿度偏高。
  const dayOfYear = (start.getMonth() * 30 + start.getDate()) % 365;
  const season = Math.sin(((dayOfYear - 105) / 365) * Math.PI * 2); // -1 (Jan) .. +1 (Jul)
  const temp = Math.round(19 + season * 10 + ((seed % 7) - 3) * 1.1 - (night ? 2 : 0));
  const humidity = Math.round(58 + season * 18 + ((seed % 11) - 5) * 2.2);
  return {
    temperature_c: Math.max(4, Math.min(35, temp)),
    humidity_pct: Math.max(35, Math.min(88, humidity)),
    wind_speed_kmh: 3 + (seed % 13),
    wind_level: 1 + (seed % 3),
    wind_direction: DIRECTIONS[seed % 8],
    condition_code: night ? (clear ? 28 : 26) : clear ? 3 : seed % 2 ? 0 : 4,
  };
};
