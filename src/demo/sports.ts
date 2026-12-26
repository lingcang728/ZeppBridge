/**
 * 演示里跑步、骑行、步行、力量之外的运动：周四晚上的泳池游泳、每月一次徒步、隔周的瑜伽和板式网球、
 * 偶尔一次自由训练，以及少量室内/冬季运动（室内骑行、跑步机、椭圆机、跳绳）。
 * 再加上详情里才有的东西：泳池整场汇总与逐趟明细、结束后心率回落、在 Zepp App 里起的标题和备注。
 *
 * 用自己的随机种子（不碰 dataset.ts 那一串）：跑步、睡眠、步数、心率等既有演示数据逐字不变，
 * 只多进训练负荷。缺口照样留着：有的运动结束后没有全天心率点，就没有心率回落。
 */
import { at, clamp, iso, makeRng, round, type Rng } from './rng';
import { demoText } from './texts';
import { demoCourseTitle, demoWeather, isDemoIntervalRun } from './intervals';
import type { HeartRateRecovery, HeartRateZoneBucket, SwimSummary, Workout, WorkoutCloudSummary, WorkoutLapRow, WorkoutSeries } from '../types';

const SEED = 20261207;
const INDOOR_SEED = 20261219;
const POOL_M = 25;
export const DEMO_ZEPP_SOURCE = 'run.66.huami.com';

interface Pick {
  kind: string;
  zepp: number;
  hour: number;
  minute: number;
  minutes: [number, number];
  hr: [number, number];
  km?: [number, number];
  pace?: [number, number];
}

/** 哪天练什么：`back` 是往前数的天数，按星期几和周序挑，不靠随机，访客每次看到的排法一样。 */
const pickFor = (day: Date, back: number): Pick | null => {
  const week = Math.floor(back / 7);
  switch (day.getDay()) {
    case 4: return { kind: 'pool_swimming', zepp: 14, hour: 19, minute: 30, minutes: [38, 52], hr: [124, 138] };
    case 1: return week % 2 === 0 ? { kind: 'yoga', zepp: 60, hour: 20, minute: 30, minutes: [40, 55], hr: [88, 102] } : null;
    case 5: return week % 2 === 1 ? { kind: 'padel', zepp: 216, hour: 19, minute: 40, minutes: [60, 85], hr: [126, 142] } : null;
    case 6: return week % 4 === 2 ? { kind: 'hiking', zepp: 13, hour: 8, minute: 40, minutes: [0, 0], hr: [112, 126], km: [9, 13.5], pace: [880, 1060] } : null;
    case 0: return week % 3 === 1 ? { kind: 'free_training', zepp: 222, hour: 16, minute: 30, minutes: [32, 48], hr: [116, 132] } : null;
    default: return null;
  }
};

const LOAD_PER_MIN: Record<string, number> = {
  pool_swimming: 1.1, yoga: 0.35, padel: 1.2, hiking: 0.9, free_training: 1.0,
  indoor_cycling: 1.15, treadmill: 1.25, elliptical: 0.95, jump_rope: 1.3,
  badminton: 1.1, table_tennis: 0.8, boxing: 1.4, ice_skating: 0.9, bowling: 0.4,
};
const KCAL_PER_MIN: Record<string, number> = {
  pool_swimming: 9.2, yoga: 3.4, padel: 8.6, hiking: 6.8, free_training: 7.4,
  indoor_cycling: 8.8, treadmill: 10.2, elliptical: 8.2, jump_rope: 11.4,
  badminton: 8.1, table_tennis: 5.9, boxing: 11.2, ice_skating: 7.6, bowling: 4.1,
};

const DEMO_ZONE_UPPER = [114, 133, 152, 171, 190, 220];
const zonesFor = (avg: number, seconds: number): HeartRateZoneBucket[] => {
  const centre = DEMO_ZONE_UPPER.findIndex((upper) => avg < upper);
  const pos = centre < 0 ? DEMO_ZONE_UPPER.length - 1 : centre;
  const weights = DEMO_ZONE_UPPER.map((_, i) => Math.max(0, 1 - Math.abs(i - pos - 0.3) * 0.55));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return DEMO_ZONE_UPPER.map((upper, index) => ({
    index, upper_bound_bpm: upper, seconds: Math.round(seconds * weights[index] / sum),
  }));
};

/** 泳池一场：长度取 50 米的整数倍，用时按每趟 30–36 秒加池边休息。 */
const poolPlan = (rng: Rng) => {
  const lengths = 2 * rng.int(20, 32);
  const swim = Array.from({ length: lengths }, () => round(rng.between(29.5, 36.5), 1));
  const rests = swim.map((_, i) => (i % 8 === 7 ? rng.int(15, 40) : 0));
  return { lengths, swim, rests };
};

/** 同一场泳池运动每次重算都一样：随机数从这场的编号起种子，总距离与逐趟合计严格一致。 */
const poolOfId = (workoutId: string) => poolPlan(makeRng(Number(workoutId) % 1_000_003));
const poolOf = (workout: Workout) => poolOfId(workout.workout_id);
const strokeAt = (index: number) => (index % 8 >= 6 ? 'breaststroke' as const : 'freestyle' as const);

const INDOOR_SLOTS: ReadonlyArray<{ back: number; kind: string; zepp: number; hour: number; minute: number; km?: [number, number]; pace?: [number, number]; minutes?: [number, number]; hr: [number, number] }> = [
  { back: 15, kind: 'jump_rope', zepp: 21, hour: 12, minute: 20, minutes: [18, 25], hr: [138, 152] },
  { back: 18, kind: 'indoor_cycling', zepp: 10, hour: 12, minute: 15, km: [15, 22], pace: [120, 145], hr: [130, 144] },
  { back: 25, kind: 'treadmill', zepp: 2, hour: 12, minute: 10, km: [5.5, 7.5], pace: [340, 370], hr: [140, 150] },
  { back: 36, kind: 'elliptical', zepp: 12, hour: 12, minute: 25, minutes: [32, 42], hr: [126, 138] },
  { back: 53, kind: 'jump_rope', zepp: 21, hour: 12, minute: 20, minutes: [20, 26], hr: [140, 154] },
  { back: 68, kind: 'treadmill', zepp: 2, hour: 12, minute: 10, km: [6, 8], pace: [335, 365], hr: [142, 152] },
  { back: 88, kind: 'elliptical', zepp: 12, hour: 12, minute: 25, minutes: [34, 44], hr: [124, 136] },
  { back: 104, kind: 'indoor_cycling', zepp: 10, hour: 12, minute: 15, km: [16, 24], pace: [120, 142], hr: [132, 145] },
  { back: 126, kind: 'treadmill', zepp: 2, hour: 12, minute: 10, km: [5, 7], pace: [345, 375], hr: [138, 148] },
  { back: 148, kind: 'jump_rope', zepp: 21, hour: 12, minute: 20, minutes: [18, 24], hr: [136, 150] },
  { back: 174, kind: 'indoor_cycling', zepp: 10, hour: 12, minute: 15, km: [14, 21], pace: [124, 148], hr: [128, 142] },
  { back: 196, kind: 'elliptical', zepp: 12, hour: 12, minute: 25, minutes: [30, 40], hr: [122, 136] },
  { back: 222, kind: 'treadmill', zepp: 2, hour: 12, minute: 10, km: [6, 8.5], pace: [338, 368], hr: [140, 151] },
  { back: 248, kind: 'indoor_cycling', zepp: 10, hour: 12, minute: 15, km: [17, 23], pace: [118, 140], hr: [132, 146] },
  { back: 278, kind: 'jump_rope', zepp: 21, hour: 12, minute: 20, minutes: [18, 25], hr: [139, 152] },
  { back: 312, kind: 'elliptical', zepp: 12, hour: 12, minute: 25, minutes: [32, 42], hr: [125, 137] },
  { back: 3, kind: 'badminton', zepp: 92, hour: 15, minute: 10, minutes: [45, 60], hr: [128, 142] },
  { back: 10, kind: 'table_tennis', zepp: 89, hour: 15, minute: 10, minutes: [35, 50], hr: [112, 126] },
  { back: 17, kind: 'boxing', zepp: 97, hour: 15, minute: 10, minutes: [30, 40], hr: [142, 156] },
  { back: 24, kind: 'ice_skating', zepp: 44, hour: 15, minute: 10, minutes: [50, 70], hr: [116, 130] },
  { back: 31, kind: 'bowling', zepp: 80, hour: 15, minute: 10, minutes: [55, 80], hr: [92, 104] },
];

const buildIndoorWorkouts = (now: Date, days: number, deviceId: string): Workout[] => {
  const rng = makeRng(INDOOR_SEED);
  const out: Workout[] = [];
  for (const slot of INDOOR_SLOTS) {
    if (slot.back >= days) continue;
    const avg = Math.round(rng.between(slot.hr[0], slot.hr[1]));
    const km = slot.km ? round(rng.between(slot.km[0], slot.km[1]), 2) : null;
    const pace = slot.pace ? rng.between(slot.pace[0], slot.pace[1]) : 0;
    const mins = slot.minutes ? Math.round(rng.between(slot.minutes[0], slot.minutes[1])) : 0;
    const start = at(now, -slot.back, slot.hour, slot.minute + rng.int(-5, 8));
    const distance = km ? Math.round(km * 1000) : undefined;
    const seconds = km ? Math.round(km * pace) : mins * 60;
    const end = new Date(start.getTime() + seconds * 1000);
    if (end > now) continue;
    const treadmill = slot.kind === 'treadmill';
    const cycling = slot.kind === 'indoor_cycling';
    const cadence = treadmill ? Math.round(rng.between(170, 178)) : null;
    const steps = cadence ? Math.round(seconds * cadence / 60) : null;
    out.push({
      workout_id: String(Math.floor(start.getTime() / 1000)),
      workout_type: slot.kind, normalized_type: slot.kind, type_source: 'numeric_mapped', user_override: null,
      effective_type: slot.kind, custom_label: null, zepp_type: slot.zepp, zepp_source: DEMO_ZEPP_SOURCE,
      start_time: iso(start), end_time: iso(end),
      distance_meters: distance, moving_seconds: seconds,
      calories: Math.round(seconds / 60 * KCAL_PER_MIN[slot.kind]),
      avg_hr: avg, max_hr: avg + 22 + (slot.back % 7), min_hr: avg - 26,
      elevation_gain_m: null, elevation_loss_m: null,
      training_load: Math.round(seconds / 60 * LOAD_PER_MIN[slot.kind]),
      training_effect: round(clamp(2.0 + (avg - 115) / 22, 1.4, 3.8), 1),
      anaerobic_training_effect: slot.kind === 'jump_rope' ? 1.6 : 0.5,
      rpe: slot.kind === 'jump_rope' ? 6 : 5,
      avg_cadence_spm: cadence, max_cadence_spm: cadence ? cadence + 10 : null,
      avg_stride_cm: steps && distance ? round(distance * 100 / steps, 2) : null,
      avg_cadence_rpm: cycling ? 68 + Math.round((avg - 120) / 3) : null,
      max_cadence_rpm: cycling ? 84 + Math.round((avg - 120) / 3) : null,
      total_steps: steps,
      gps_available: false, sample_count: Math.floor(seconds / 10) + 1,
      source_scope: 'device', device_id: deviceId, synced_at: iso(new Date(end.getTime() + 14 * 60_000)),
      hr_zones: zonesFor(avg, seconds),
    });
  }
  return out;
};

export const buildSportWorkouts = (now: Date, days: number, deviceId: string): Workout[] => {
  const rng = makeRng(SEED);
  const out: Workout[] = [];
  for (let back = 0; back < days; back += 1) {
    const day = at(now, -back);
    const pick = pickFor(day, back);
    // 先把这一天的随机数都取出来，跳不跳都一样多，后面的日子不受影响。
    const skip = rng.chance(0.15);
    const minuteJitter = rng.int(-8, 14);
    const avg = Math.round(rng.between(...(pick?.hr ?? [0, 0])));
    const minutes = Math.round(rng.between(...(pick?.minutes ?? [0, 0])));
    const km = pick?.km ? round(rng.between(pick.km[0], pick.km[1]), 2) : null;
    const pace = pick?.pace ? rng.between(pick.pace[0], pick.pace[1]) : 0;
    if (!pick || skip) continue;
    const start = at(now, -back, pick.hour, pick.minute + minuteJitter);
    const workoutId = String(Math.floor(start.getTime() / 1000));
    let seconds = minutes * 60;
    let distance: number | undefined;
    if (pick.kind === 'pool_swimming') {
      const pool = poolOfId(workoutId);
      distance = pool.lengths * POOL_M;
      seconds = Math.round(pool.swim.reduce((a, b) => a + b, 0) + pool.rests.reduce((a, b) => a + b, 0));
    } else if (km) {
      distance = Math.round(km * 1000);
      seconds = Math.round(km * pace);
    }
    const end = new Date(start.getTime() + seconds * 1000);
    if (end > now) continue;
    const hiking = pick.kind === 'hiking';
    out.push({
      workout_id: workoutId,
      workout_type: pick.kind, normalized_type: pick.kind, type_source: 'numeric_mapped', user_override: null,
      effective_type: pick.kind, custom_label: null, zepp_type: pick.zepp, zepp_source: DEMO_ZEPP_SOURCE,
      start_time: iso(start), end_time: iso(end),
      distance_meters: distance, moving_seconds: seconds,
      calories: Math.round(seconds / 60 * KCAL_PER_MIN[pick.kind]),
      avg_hr: avg, max_hr: avg + 24 + (back % 9), min_hr: avg - 30,
      elevation_gain_m: hiking && km ? Math.round(km * 52) : null,
      elevation_loss_m: hiking && km ? Math.round(km * 50) : null,
      max_altitude_m: hiking && km ? Math.round(180 + km * 52) : undefined,
      min_altitude_m: hiking ? 176 : undefined,
      training_load: Math.round(seconds / 60 * LOAD_PER_MIN[pick.kind]),
      training_effect: pick.kind === 'yoga' ? 0.8 : round(clamp(1.8 + (avg - 110) / 22, 1, 4.2), 1),
      anaerobic_training_effect: pick.kind === 'padel' ? 1.9 : 0.4,
      rpe: pick.kind === 'yoga' ? 2 : pick.kind === 'padel' ? 6 : 5,
      avg_cadence_spm: null, max_cadence_spm: null, avg_stride_cm: null,
      total_steps: hiking && km ? Math.round(km * 1450) : null,
      gps_available: hiking, sample_count: Math.floor(seconds / 10) + 1,
      source_scope: 'device', device_id: deviceId, synced_at: iso(new Date(end.getTime() + 15 * 60_000)),
      hr_zones: zonesFor(avg, seconds),
    });
  }
  return [...out, ...buildIndoorWorkouts(now, days, deviceId)];
};

export const demoSwimSummary = (workout: Workout): SwimSummary | undefined => {
  if (workout.effective_type !== 'pool_swimming') return undefined;
  const { lengths, swim } = poolOf(workout);
  const strokes = swim.map((s, i) => Math.round(s * (strokeAt(i) === 'freestyle' ? 0.62 : 0.5)));
  const total = strokes.reduce((a, b) => a + b, 0);
  const swimTime = swim.reduce((a, b) => a + b, 0);
  const breast = swim.filter((_, i) => strokeAt(i) === 'breaststroke').length;
  return {
    pool_length_m: POOL_M, main_stroke: 'freestyle', lengths, strokes: total,
    swolf: Math.round((swimTime + total) / lengths),
    stroke_rate_spm: Math.round(total / (swimTime / 60)),
    distance_per_stroke_m: round(lengths * POOL_M / total, 2),
    avg_pace_s_per_100m: Math.round(swimTime / lengths * 4),
    best_pace_s_per_100m: Math.round(Math.min(...swim) * 4),
    distance_by_stroke_m: { freestyle: (lengths - breast) * POOL_M, breaststroke: breast * POOL_M },
  };
};

/** 泳池的逐趟明细，挂在 laps 上（和后端一样：一趟一行，带泳姿、划水、SWOLF、池边休息）。 */
export const demoPoolLaps = (workout: Workout): WorkoutLapRow[] => {
  const { swim, rests } = poolOf(workout);
  let cursor = Date.parse(workout.start_time);
  return swim.map((seconds, i) => {
    const stroke = strokeAt(i);
    const count = Math.round(seconds * (stroke === 'freestyle' ? 0.62 : 0.5));
    const begin = cursor;
    cursor += (seconds + rests[i]) * 1000;
    return {
      index: i + 1,
      start_time: new Date(begin).toISOString(),
      end_time: new Date(begin + seconds * 1000).toISOString(),
      distance_m: POOL_M,
      duration_seconds: seconds,
      avg_hr: (workout.avg_hr ?? 130) + ((i * 7) % 9) - 4,
      max_hr: (workout.avg_hr ?? 130) + 8,
      pool: {
        stroke,
        stroke_code: stroke === 'breaststroke' ? 1 : 2,
        stroke_count: count,
        stroke_rate_spm: Math.round(count / (seconds / 60)),
        distance_per_stroke_m: round(POOL_M / count, 2),
        swolf: Math.round(seconds + count),
        pace_s_per_100m: Math.round(seconds * 4),
        swim_ms: Math.round(seconds * 1000),
        rest_after_seconds: rests[i] || undefined,
      },
    };
  });
};

/** 没有距离的运动（瑜伽、板式网球、自由训练、椭圆机、跳绳、未知编号）：只有心率，没有配速、分段和轨迹。 */
export const demoHeartOnlySeries = (workout: Workout): WorkoutSeries => {
  const start = Date.parse(workout.start_time);
  const seconds = workout.moving_seconds ?? 1;
  const avg = workout.avg_hr ?? 110;
  const swing = workout.effective_type === 'padel' || workout.effective_type === 'jump_rope' ? 14 : 6;
  const samples = Array.from({ length: Math.floor(seconds / 10) + 1 }, (_, i) => ({
    timestamp: new Date(start + i * 10_000).toISOString(),
    heart_rate: Math.round(avg + Math.sin(i / 7) * swing - Math.max(0, 10 - i)),
  }));
  return { workout_id: workout.workout_id, samples, route: [], pauses: [], splits: [], laps: [], summary: {}, climbs: null };
};

/**
 * 结束后心率回落：结束时的运动心率，对上之后第 1、2、3 分钟的全天心率。
 * 每六场里有一场结束后手表没测到全天心率，就不给（和后端一样，不编）。
 */
export const demoHeartRateRecovery = (workout: Workout): HeartRateRecovery | undefined => {
  const idMin = Math.floor(Number(workout.workout_id) / 60);
  if (!workout.avg_hr || workout.workout_type.startsWith('unknown:') || idMin % 6 === 0) return undefined;
  const end = Math.round(workout.avg_hr + 9 + (idMin % 5));
  const fit = workout.effective_type === 'yoga' ? 0.4 : 1;
  const drops = [21, 34, 42].map((d, i) => Math.round(d * fit + ((idMin >> i) % 4)));
  return { end_bpm: end, after: drops.map((drop, i) => ({ minutes: i + 1, bpm: end - drop, drop_bpm: drop })), source: 'all_day_heart_rate' };
};

/**
 * 跑步 / 骑行 / 徒步的历史摘要：上下坡路段、功率、心率带；每隔几场破一次纪录（按这一场自己的配速算，对得上）。
 */
export const demoCloudSummary = (workout: Workout): WorkoutCloudSummary | undefined => {
  const kind = workout.effective_type;
  const meters = workout.distance_meters ?? 0;
  if (!['running', 'trail_running', 'outdoor_cycling', 'hiking'].includes(kind) || meters < 1000) return undefined;
  const seconds = (new Date(workout.end_time).getTime() - new Date(workout.start_time).getTime()) / 1000;
  const idMin = Math.floor(Number(workout.workout_id) / 60);
  const up = Math.round(meters * (0.18 + (idMin % 7) / 100));
  const down = Math.round(meters * (0.16 + (idMin % 5) / 100));
  const summary: WorkoutCloudSummary = {
    uphill_distance_m: up,
    uphill_seconds: Math.round((seconds * up) / meters * 1.15),
    downhill_distance_m: down,
    downhill_seconds: Math.round((seconds * down) / meters * 0.9),
  };
  summary.weather = demoWeather(workout);
  if (isDemoIntervalRun(workout)) summary.course_title = demoCourseTitle();
  if (kind === 'running' || kind === 'trail_running') {
    summary.avg_power_w = 228 + (idMin % 31);
    summary.max_power_w = 340 + (idMin % 57);
    summary.external_sensors = ['Helio Strap'];
    if (idMin % 4 === 1) {
      const pace = seconds / meters;
      const pb: Record<string, number> = { run_1_km: Math.round(pace * 1000 * 0.94) };
      if (meters >= 5000) pb.run_5_km = Math.round(pace * 5000 * 0.97);
      if (meters >= 10000) pb.run_10_km = Math.round(pace * 10000);
      pb.run_furthest_km = Math.round(meters / 10) / 100;
      summary.personal_records = pb;
    }
  }
  return summary;
};

/**
 * 在 Zepp App 里起过标题、写过备注的几场：最近一次周日长距离、最近一次徒步、最近一次板式网球、最近一次游泳。
 * 文案在被问到的那一刻按界面语言取。
 */
export const demoZeppNotes = (workouts: Workout[]) => {
  const latest = (pred: (w: Workout) => boolean) => workouts.find(pred)?.workout_id;
  const longRun = latest((w) => w.effective_type === 'running' && new Date(w.start_time).getDay() === 0);
  const hike = latest((w) => w.effective_type === 'hiking');
  const padel = latest((w) => w.effective_type === 'padel');
  const swim = latest((w) => w.effective_type === 'pool_swimming');
  return (workoutId: string): { sport_title?: string; memo?: string } => {
    const t = demoText();
    if (workoutId === longRun) return { sport_title: t.titleLongRun, memo: t.memoLongRun };
    if (workoutId === hike) return { sport_title: t.titleHike, memo: t.memoHike };
    if (workoutId === padel) return { sport_title: t.titlePadel };
    if (workoutId === swim) return { memo: t.memoSwim };
    return {};
  };
};
