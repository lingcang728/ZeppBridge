/**
 * 演示数据集：同一位虚构用户一整年的睡眠、运动、身体指标和心率。
 *
 * 全部合成：种子固定，日期由「今天」往回推，所以任何时候打开都像刚同步过一样新，
 * 也绝不会用到任何真人的健康数据。刻意留了几处缺口——有几晚没戴表、一个下午没测到心率——
 * 因为 ZeppBridge 的特点之一就是「没测到就是没测到」，演示里也要看得见。
 */
import { at, clamp, dayKey, iso, makeRng, round, type Rng } from './rng';
import { buildStrengthWorkouts } from './strength';
import { buildSportWorkouts, DEMO_ZEPP_SOURCE } from './sports';
import { metricExtrema } from '../lib/metricSeries';
import type { MetricSeries, MetricSeriesPoint, NightTrack, SleepSession, SleepStageSlice, Workout } from '../types';

export const DEMO_DEVICE_ID = 'DEMO0000BAND01';
/** 换表之前戴的那一块：最早四个月的运动和睡眠是它记的。 */
export const DEMO_OLD_DEVICE_ID = 'DEMO0000GTR301';
export const OLD_DEVICE_UNTIL = 240;
export const DAYS = 365;
export const DEMO_SEED = 20261002;

export interface HeartPoint { timestamp: string; value: number }

export interface DemoData {
  now: Date;
  sleeps: SleepSession[];
  workouts: Workout[];
  metrics: Record<string, MetricSeriesPoint[]>;
  heart: HeartPoint[];
  stress: HeartPoint[];
  /** 有睡眠记录的那一天（醒来的日期）。 */
  sleepDays: Set<string>;
  workoutDays: Set<string>;
}

/** 最近两晚的静息心率比平时高这么多：演示里要有一件「和平时不一样」的事。日指标、整晚曲线、24 小时心率和偏离提醒都从这里来。 */
const RHR_LIFT = 6;
const LIFTED_NIGHTS = 2;
/** 这一刻所在的那一晚（按醒来那天算）抬高多少。 */
const nightLift = (now: Date, wake: Date): number => {
  const day = dayKey(wake);
  return Array.from({ length: LIFTED_NIGHTS }, (_, back) => dayKey(at(now, -back))).includes(day) ? RHR_LIFT : 0;
};

/** 这几晚没戴表：下标 0 是昨晚。 */
const MISSED_NIGHTS = new Set([3, 9, 31, 47, 62, 80]);

const METRIC_UNITS: Record<string, string> = {
  blood_pressure_systolic: 'mmHg', blood_pressure_diastolic: 'mmHg', blood_pressure_pulse: 'bpm',
  readiness: 'score', stress: 'score', spo2: '%', vo2max: 'ml/kg/min', training_load: 'load', resting_hr: 'bpm',
  hrv: 'ms', hrv_rmssd: 'ms', steps: '步', distance: '米', sleep_score: 'score', respiratory_rate: '次/分',
  weight: 'kg', bmi: 'kg/m²', body_fat_rate: '%', body_water_rate: '%', muscle_mass: 'kg',
  bone_mass: 'kg', visceral_fat: 'level', bmr: 'kcal', height: 'cm', protein_rate: '%',
  active_calories: 'kcal', active_minutes: 'min', pai_daily: 'score', pai_total: 'score',
  lactate_threshold_hr: 'bpm', lactate_threshold_pace: '秒/公里', sleep_hrv: 'ms',
  spo2_odi: 'events/h', skin_temp_deviation: '°C', intake_calories: 'kcal', intake_protein_g: 'g', intake_fat_g: 'g', intake_carbs_g: 'g',
};

/* —— 睡眠 —— */
const buildSleeps = (now: Date, rng: Rng): SleepSession[] => {
  const sleeps: SleepSession[] = [];
  for (let night = 0; night < DAYS; night += 1) {
    if (MISSED_NIGHTS.has(night)) continue;
    const wake = at(now, -night, 6, 0);
    wake.setMinutes(30 + rng.int(-28, 38));
    const weekend = [0, 6].includes(wake.getDay());
    const duration = Math.round(clamp(rng.between(6.6, 7.9) * 60 + (weekend ? 24 : 0), 365, 540));
    const start = new Date(wake.getTime() - duration * 60_000);
    const deep = Math.round(duration * rng.between(0.16, 0.22));
    const rem = Math.round(duration * rng.between(0.19, 0.25));
    const awake = rng.int(3, 20);
    const light = duration - deep - rem - awake;
    const score = Math.round(clamp(60 + (duration - 360) / 6 + (deep / duration - 0.17) * 140 + rng.between(-4, 4), 61, 94));
    const startSec = Math.floor(start.getTime() / 1000);
    const endSec = Math.floor(wake.getTime() / 1000);
    sleeps.push({
      sleep_id: `band:${DEMO_DEVICE_ID}:${startSec}:${endSec}`,
      start_time: iso(start),
      end_time: iso(wake),
      score,
      duration_minutes: duration,
      deep_minutes: deep,
      light_minutes: light,
      rem_minutes: rem,
      awake_minutes: awake,
      wake_count: rng.int(0, 4),
      source_scope: 'device',
      device_id: DEMO_DEVICE_ID,
      synced_at: iso(night === 0 ? new Date(now.getTime() - 8 * 60_000) : new Date(wake.getTime() + 25 * 60_000)),
      time_in_bed_minutes: null,
      stages: [],
    });
  }
  return sleeps;
};

/** 一晚的分期序列：浅睡 → 深睡 → 浅睡 → REM 的循环，总长正好等于这一晚的各期之和。 */
export const sleepStageSlices = (session: SleepSession): SleepStageSlice[] => {
  const rng = makeRng(Number(session.sleep_id.split(':')[2]) % 100_000);
  let remaining = {
    deep: session.deep_minutes ?? 0,
    rem: session.rem_minutes ?? 0,
    light: session.light_minutes ?? 0,
    awake: session.awake_minutes ?? 0,
  };
  const order = ['light', 'deep', 'light', 'rem', 'light', 'awake'] as const;
  const slices: SleepStageSlice[] = [];
  let cursor = new Date(session.start_time).getTime();
  const end = new Date(session.end_time).getTime();
  for (let index = 0; cursor < end - 30_000 && Object.values(remaining).some(value => value > 0); index += 1) {
    const stage = order[index % order.length];
    const left = remaining[stage];
    const share = stage === 'awake' ? 1 : (index < 12 ? 0.34 : 1) * rng.between(0.8, 1.1);
    if (left <= 0) continue;
    const minutes = Math.min(left, Math.max(stage === 'awake' ? 1 : 4, Math.round(left * share * 0.5)));
    const length = Math.min(minutes * 60_000, end - cursor);
    slices.push({ stage, start_time: new Date(cursor).toISOString(), end_time: new Date(cursor + length).toISOString() });
    remaining = { ...remaining, [stage]: Math.max(0, left - Math.round(length / 60_000)) };
    cursor += length;
  }
  return slices;
};

/** 一晚的逐点读数：深睡时心率压低、HRV 抬高，后半夜慢慢回升。心率最多断一段（手腕松了），看得到缺口怎么画。 */
export const nightTracks = (session: SleepSession, now?: Date): NightTrack[] => {
  const raised = now ? nightLift(now, new Date(session.end_time)) : 0;
  const slices = sleepStageSlices(session);
  const from = new Date(session.start_time).getTime();
  const span = new Date(session.end_time).getTime() - from;
  const rng = makeRng((Number(session.sleep_id.split(':')[2]) % 100_000) + 7);
  const stageAt = (at: number) => slices.find((slice) => at < new Date(slice.end_time).getTime())?.stage ?? 'light';
  const lift: Record<string, number> = { deep: -5, light: 0, rem: 5, awake: 13 };
  const line = (metric: string, unit: string, step: number, value: (at: number, part: number) => number): NightTrack => {
    const points: Array<[number, number]> = [];
    for (let at = from; at <= from + span; at += step * 60_000) points.push([at, round(value(at, (at - from) / span), 0)]);
    return { metric, unit, points };
  };
  let drift = 0;
  const wander = (size: number) => (drift = clamp(drift * 0.9 + rng.between(-size, size), -size * 4, size * 4));
  // 周三晚间间歇后（周四晨醒）和周日长距离后（周一晨醒）模拟偏晚触底的「滑梯形」夜间心率（约 78% 处触底），
  // 其余夜晚为前半夜正常回落的「吊床形」。
  const wakeDay = new Date(session.end_time).getDay();
  const lateDrop = wakeDay === 1 || wakeDay === 4;
  const heart = line('heart_rate', 'bpm', 1, (at, part) => {
    const curve = lateDrop
      ? (part < 0.78 ? 64 - (part / 0.78) * 14 : 50 + ((part - 0.78) / 0.22) * 7)
      : 57 - 6 * Math.sin(part * Math.PI);
    return raised + curve + lift[stageAt(at)] * (lateDrop ? 0.25 : 1) + wander(0.9);
  });
  heart.points = heart.points.filter(([at]) => at < from + span * 0.56 || at > from + span * 0.62);
  return [
    heart,
    line('hrv_rmssd', 'ms', 2, (at) => 46 - lift[stageAt(at)] * 1.5 + wander(2.4)),
    line('spo2', '%', 5, (_, part) => clamp(96.6 + Math.sin(part * 9) * 0.8 + rng.between(-0.8, 0.8), 92, 100)),
    line('respiratory_rate', 'brpm', 1, (at) => 14 + lift[stageAt(at)] * 0.16 + rng.between(-0.9, 0.9)),
  ];
};

/* —— 运动 —— */
interface Plan { kind: 'running' | 'cycling' | 'walking'; km: [number, number]; pace: [number, number]; hr: [number, number]; load: number; zepp: number }
const WEEK: Record<number, Plan | null> = {
  0: { kind: 'running', km: [10, 14], pace: [345, 375], hr: [143, 152], load: 12, zepp: 1 },
  1: { kind: 'running', km: [5, 7], pace: [350, 380], hr: [136, 146], load: 8, zepp: 1 },
  2: null,
  3: { kind: 'running', km: [6, 8], pace: [300, 325], hr: [152, 162], load: 14, zepp: 1 },
  4: { kind: 'running', km: [5, 6], pace: [355, 385], hr: [134, 144], load: 7, zepp: 1 },
  5: { kind: 'cycling', km: [22, 34], pace: [125, 150], hr: [128, 140], load: 6, zepp: 6 },
  6: { kind: 'walking', km: [3, 5], pace: [650, 720], hr: [96, 108], load: 2, zepp: 52 },
};

/** 演示运动的心率区间时长：按平均心率摊到 Z0–Z5（不用随机数，别的演示序列不变）。上界是演示用的固定值。 */
const DEMO_ZONE_UPPER = [114, 133, 152, 171, 190, 220];
const demoHrZones = (avg: number, seconds: number) => {
  const centre = DEMO_ZONE_UPPER.findIndex((upper) => avg < upper);
  const weights = DEMO_ZONE_UPPER.map((_, i) => Math.max(0, 1 - Math.abs(i - centre - 0.3) * 0.55));
  const sum = weights.reduce((a, b) => a + b, 0);
  return DEMO_ZONE_UPPER.map((upper, index) => ({ index, upper_bound_bpm: upper, seconds: Math.round(seconds * weights[index] / sum) }));
};

const buildWorkouts = (now: Date, rng: Rng): Workout[] => {
  const workouts: Workout[] = [];
  for (let back = 0; back < DAYS; back += 1) {
    const day = at(now, -back);
    const plan = WEEK[day.getDay()];
    if (!plan || rng.chance(0.13)) continue;
    const evening = plan.kind === 'running' && day.getDay() === 3;
    const start = at(now, -back, evening ? 18 : 7, 0);
    start.setMinutes(evening ? 20 + rng.int(-15, 25) : 5 + rng.int(-5, 40));
    const km = round(rng.between(plan.km[0], plan.km[1]), 2);
    const seconds = Math.round(km * rng.between(plan.pace[0], plan.pace[1]));
    const end = new Date(start.getTime() + seconds * 1000);
    if (end > now) continue;
    const avg = Math.round(rng.between(plan.hr[0], plan.hr[1]));
    const running = plan.kind === 'running';
    const cadence = running ? Math.round(rng.between(168, 177)) : null;
    const steps = cadence ? Math.round(seconds * cadence / 60) : null;
    workouts.push({
      workout_id: String(Math.floor(start.getTime() / 1000)),
      workout_type: plan.kind,
      normalized_type: plan.kind,
      type_source: 'numeric_mapped',
      user_override: null,
      effective_type: plan.kind,
      custom_label: null,
      zepp_type: plan.zepp,
      zepp_source: DEMO_ZEPP_SOURCE,
      start_time: iso(start),
      end_time: iso(end),
      distance_meters: Math.round(km * 1000),
      moving_seconds: seconds,
      calories: Math.round(km * (running ? 64 : plan.kind === 'cycling' ? 26 : 48)),
      avg_hr: avg,
      max_hr: avg + Math.round(rng.between(18, 30)),
      min_hr: avg - 28,
      elevation_gain_m: Math.round(km * 6),
      elevation_loss_m: Math.round(km * 6),
      max_altitude_m: 52,
      min_altitude_m: 24,
      training_load: Math.round(km * plan.load * rng.between(0.9, 1.1)),
      training_effect: running ? round(rng.between(2.4, 4.1), 1) : null,
      anaerobic_training_effect: running ? round(rng.between(0.2, 1.6), 1) : null,
      rpe: running ? 6 : 3,
      avg_cadence_spm: cadence,
      max_cadence_spm: running ? Math.round(rng.between(182, 192)) : null,
      avg_stride_cm: steps ? round(km * 100000 / steps, 2) : null,
      // 骑行踏频（转/分）：由心率推出来，不多消耗随机数，其余演示数据不变。
      avg_cadence_rpm: plan.kind === 'cycling' ? 60 + Math.round(avg / 5) : null,
      max_cadence_rpm: plan.kind === 'cycling' ? 74 + Math.round(avg / 5) : null,
      total_steps: steps,
      gps_available: back % 17 !== 3,
      sample_count: Math.floor(seconds / 10) + 1,
      source_scope: 'device',
      device_id: DEMO_DEVICE_ID,
      synced_at: iso(new Date(end.getTime() + 15 * 60_000)),
      hr_zones: demoHrZones(avg, seconds),
    });
  }
  return workouts.sort((a, b) => b.start_time.localeCompare(a.start_time));
};

/* —— 日指标 —— */
/** `extraWorkouts` 只计入训练负荷：不改「这天跑没跑」，也就不改步数等随机序列。 */
const buildMetrics = (now: Date, rng: Rng, sleeps: SleepSession[], workouts: Workout[], extraWorkouts: Workout[] = []): Record<string, MetricSeriesPoint[]> => {
  const sleepScore = new Map(sleeps.map((s) => [dayKey(new Date(s.end_time)), s.score ?? 0]));
  const ranDays = new Set(workouts.map((w) => dayKey(new Date(w.start_time))));
  const loadByDay = new Map<string, number>();
  for (const w of [...workouts, ...extraWorkouts]) loadByDay.set(dayKey(new Date(w.start_time)), (loadByDay.get(dayKey(new Date(w.start_time))) ?? 0) + (w.training_load ?? 0));
  const out: Record<string, MetricSeriesPoint[]> = Object.fromEntries(Object.keys(METRIC_UNITS).map((name) => [name, []]));
  for (let back = DAYS - 1; back >= 0; back -= 1) {
    const date = dayKey(at(now, -back));
    const week = Math.sin((back / 7) * Math.PI * 2);
    const ran = ranDays.has(date);
    const push = (name: string, point: Omit<MetricSeriesPoint, 'date'>) => out[name].push({ date, ...point });
    // Sparse mock readings for the experimental BP cards, deliberately with
    // missing days. These are synthetic and never enter a user's database.
    // Half a year of them, drifting down over the months, so every range looks different.
    if (back % 3 === 0 && back % 27 < 21) {
      const drift = Math.round(back / 18), sway = (back * 5) % 9;
      const high = 111 + drift + (back ? sway - 3 : 0), low = 74 + Math.round(drift / 2) + (back ? sway % 5 - 2 : 0);
      push('blood_pressure_systolic', { value: high, min: high - 5, max: high + 6 });
      push('blood_pressure_diastolic', { value: low, min: low - 3, max: low + 4 });
      if (back % 2 === 0) push('blood_pressure_pulse', { value: 53 + (back % 4) });
    }
    if (!rng.chance(0.04)) push('readiness', { value: Math.round(clamp(76 + 8 * week + rng.between(-6, 6), 54, 95)) });
    push('stress', { value: Math.round(rng.between(29, 46)), min: rng.int(3, 14), max: rng.int(62, 84) });
    if (!rng.chance(0.08)) {
      const value = Math.round(rng.between(95, 98));
      push('spo2', { value, min: value - 1 - (back % 3), max: Math.min(100, value + 1 + (back % 2)) });
    }
    push('vo2max', { value: round(46.2 + (DAYS - back) * 0.009 + rng.between(-0.2, 0.2), 1) });
    // 日指标是过去七日滚动负荷；没有运动的完整日期才是 0，绝不随机补负荷。
    push('training_load', { value: Array.from({ length: 7 }, (_, i) => loadByDay.get(dayKey(at(now, -back - i))) ?? 0).reduce((a, b) => a + b, 0) });
    if (!rng.chance(0.05)) {
      const hrv = Math.round(clamp(60 - 8 * week + rng.between(-6, 6), 42, 78));
      push('hrv', { value: hrv });
      push('hrv_rmssd', { value: hrv });
      if (sleepScore.has(date)) push('sleep_hrv', { value: hrv });
    }
    push('resting_hr', { value: Math.round(clamp(55 + 1.6 * week + rng.between(-1.6, 1.6), 51, 60)) + (back < LIFTED_NIGHTS ? RHR_LIFT : 0) });
    const steps = Math.round((ran ? rng.between(10500, 15200) : rng.between(4200, 9300)) * (back === 0 ? Math.min(1, now.getHours() / 20) : 1));
    push('steps', { value: steps });
    push('distance', { value: Math.round(steps * 0.74) });
    push('active_calories', { value: Math.round(steps * 0.038) });
    push('active_minutes', { value: Math.round(steps / 150) });
    push('pai_daily', { value: ran ? rng.int(12, 28) : rng.int(2, 6) });
    push('pai_total', { value: rng.int(92, 132) });
    if (back % 14 === 0) {
      push('lactate_threshold_hr', { value: 168 });
      push('lactate_threshold_pace', { value: 298 });
    }
    if (back % 3 === 0 || back < 3) {
      const weight = round(69.8 - (DAYS - back) * 0.003 + rng.between(-.5, .5), 1);
      push('weight', { value: weight }); push('bmi', { value: round(weight / 1.74 ** 2, 1) });
      push('body_fat_rate', { value: round(rng.between(17.5, 19.4), 1) });
      push('body_water_rate', { value: round(rng.between(55.8, 57.3), 1) });
      push('muscle_mass', { value: round(weight * .77, 1) }); push('bone_mass', { value: 2.9 });
      push('visceral_fat', { value: 7 }); push('bmr', { value: Math.round(weight * 23.6) });
      push('height', { value: 174 }); push('protein_rate', { value: 18.4 });
    }
    const slept = sleepScore.get(date);
    if (slept) push('sleep_score', { value: slept });
    push('respiratory_rate', { value: round(rng.between(14.1, 15.7), 1) });
  }
  buildExtraMetrics(now, sleepScore, out);
  return out;
};

/** 饮食（最近 4 个月、每周漏记一两天）与夜间缺氧指数（有睡眠才有）：用独立种子，不碰主随机序列。 */
const buildExtraMetrics = (now: Date, sleepScore: Map<string, number>, out: Record<string, MetricSeriesPoint[]>) => {
  const rng = makeRng(DEMO_SEED + 340);
  for (let back = DAYS - 1; back >= 0; back -= 1) {
    const date = dayKey(at(now, -back));
    const odiRoll = round(rng.between(0.5, 3.8), 1);
    const skipFood = rng.chance(0.22);
    const kcal = Math.round(rng.between(1840, 2560));
    const protein = Math.round(rng.between(98, 152));
    const fat = Math.round(rng.between(54, 82));
    if (sleepScore.has(date)) out.spo2_odi.push({ date, value: odiRoll });
    if (back < 120 && !skipFood) {
      const carbs = Math.max(140, Math.round((kcal - protein * 4 - fat * 9) / 4));
      out.intake_calories.push({ date, value: protein * 4 + fat * 9 + carbs * 4 });
      out.intake_protein_g.push({ date, value: protein });
      out.intake_fat_g.push({ date, value: fat });
      out.intake_carbs_g.push({ date, value: carbs });
    }
  }
  // 皮温变化：相对基线的偏移，多数夜里在 ±0.15 °C 内，偶尔一晚偏高（像是要感冒）。独立种子，不碰上面的序列。
  const skin = makeRng(DEMO_SEED + 341);
  for (let back = DAYS - 1; back >= 0; back -= 1) {
    const date = dayKey(at(now, -back));
    if (!sleepScore.has(date)) continue;
    const spike = back % 23 === 5 ? 0.35 : 0;
    out.skin_temp_deviation.push({ date, value: round(skin.between(-0.15, 0.15) + spike, 2) });
  }
};

/* —— 心率：最近 24 小时每分钟一点，夜里低、白天缓缓起伏、运动那段抬高，昨天下午有一段没戴表 —— */
/** 每个心率点落在哪个本地日：十万多个点，建数据时顺手记下，命令里不再一个个重新解析时间。 */
const heartDates = new WeakMap<HeartPoint[], string[]>();
export const heartDays = (points: HeartPoint[]): string[] => {
  const known = heartDates.get(points);
  if (known?.length === points.length) return known;
  const dates = points.map((point) => dayKey(new Date(point.timestamp)));
  heartDates.set(points, dates);
  return dates;
};

const buildHeart = (now: Date, rng: Rng, workouts: Workout[]): HeartPoint[] => {
  const points: HeartPoint[] = [];
  const dates: string[] = [];
  heartDates.set(points, dates);
  const gapStart = at(now, -1, 14, 10).getTime();
  const gapEnd = at(now, -1, 16, 25).getTime();
  const byDay = new Map<string, Workout[]>();
  for (const w of workouts) { const key = dayKey(new Date(w.start_time)); byDay.set(key, [...(byDay.get(key) ?? []), w]); }
  let drift = 0;
  const first = at(now, -(DAYS - 1)).getTime();
  const raisedFrom = at(now, -LIFTED_NIGHTS).getTime();
  for (let t = first; t <= now.getTime(); t += t < now.getTime() - 24 * 3_600_000 ? 300_000 : 60_000) {
    if (t >= gapStart && t <= gapEnd) continue;
    const date = new Date(t);
    const hour = date.getHours() + date.getMinutes() / 60;
    const night = hour >= 23 || hour < 6.6;
    drift = clamp(drift * 0.96 + rng.between(-2.2, 2.2), -9, 11);
    let value = night ? 54 + 2.5 * Math.sin(t / 2_400_000) + drift * 0.25 : 67 + 4 * Math.sin(t / 5_400_000) + drift;
    if (night && t >= raisedFrom) value += nightLift(now, new Date(t + 3_600_000));
    const today = dayKey(date);
    for (const w of byDay.get(today) ?? []) {
      const s = new Date(w.start_time).getTime();
      const e = new Date(w.end_time).getTime();
      const avg = w.avg_hr ?? 140;
      if (t >= s && t <= e) {
        // 前三分钟爬升，之后围着平均心率上下起伏。
        const ramp = clamp((t - s) / 180_000, 0, 1);
        value += (avg + 7 * Math.sin((t - s) / 120_000) + rng.between(-4, 4) - value) * ramp;
      } else if (t > e) {
        // 停下以后按指数回落，约九分钟掉一大半。
        value = Math.max(value, value + (avg - 6 - value) * Math.exp(-(t - e) / (9 * 60_000)));
      }
    }
    points.push({ timestamp: iso(date), value: Math.round(clamp(value, 44, 188)) });
    dates.push(today);
  }
  return points;
};

const buildStress = (now: Date, rng: Rng): HeartPoint[] => {
  const points: HeartPoint[] = [];
  for (let t = Math.floor((now.getTime() - 20 * 3_600_000) / 300_000) * 300_000; t <= now.getTime(); t += 300_000) {
    const hour = new Date(t).getHours();
    if (hour < 7 || hour >= 23) continue;
    points.push({ timestamp: iso(new Date(t)), value: Math.round(clamp(38 + 16 * Math.sin(t / 3_000_000) + rng.between(-12, 12), 8, 88)) });
  }
  return points;
};

export const buildDemoData = (now: Date = new Date()): DemoData => {
  const rng = makeRng(DEMO_SEED);
  const sleeps = buildSleeps(now, rng);
  const workouts = buildWorkouts(now, rng);
  // 力量训练与其余运动不吃主随机序列：跑步、睡眠、步数、心率等既有演示数据逐字不变，只多进训练负荷。
  const strength = buildStrengthWorkouts(now, DAYS, DEMO_DEVICE_ID);
  const sports = buildSportWorkouts(now, DAYS, DEMO_DEVICE_ID);
  const extraWorkouts = [...strength, ...sports];
  const allWorkouts = [...workouts, ...extraWorkouts].sort((a, b) => b.start_time.localeCompare(a.start_time));
  const switched = iso(at(now, -OLD_DEVICE_UNTIL));
  for (const one of [...sleeps, ...allWorkouts]) if (one.end_time < switched) one.device_id = DEMO_OLD_DEVICE_ID;
  return {
    now,
    sleeps,
    workouts: allWorkouts,
    metrics: buildMetrics(now, rng, sleeps, workouts, extraWorkouts),
    heart: buildHeart(now, rng, workouts),
    stress: buildStress(now, rng),
    sleepDays: new Set(sleeps.map((s) => dayKey(new Date(s.end_time)))),
    workoutDays: new Set(allWorkouts.map((w) => dayKey(new Date(w.start_time)))),
  };
};

/** 取最近 `days` 天的某些指标，附上平均 / 最低 / 最高 / 最新，缺的天如实少一个点。 */
export const metricSeries = (data: DemoData, days: number, names?: string[] | null): MetricSeries[] => {
  const from = dayKey(at(data.now, -(days - 1)));
  return Object.keys(METRIC_UNITS)
    .filter((name) => !names?.length || names.includes(name))
    .map((name) => {
      const points = data.metrics[name].filter((point) => point.date >= from);
      const values = points.map((point) => point.value);
      return {
        metric: name,
        unit: METRIC_UNITS[name],
        source: name.startsWith('blood_pressure_') ? 'metric_samples' : 'daily_metrics',
        points,
        latest: points.length ? points[points.length - 1] : null,
        average: values.length ? round(values.reduce((sum, v) => sum + v, 0) / values.length, 1) : null,
        ...metricExtrema(name, points),
        days_with_data: points.length,
        window_days: days,
      };
    });
};
