import { backend, isDesktop } from './bridge';
import { rangeBounds } from './hourlySteps';
import { SERIES_FETCH_DAYS } from './metricSeries';
import { cached, DEVICE_READ_PREFIXES, peek, type Query } from './readCache';
import { useTrendRange } from '../composables/useTrendRange';
import { deviceImageFor } from './deviceImages';
import { METRICS as BODY_METRICS } from '../views/body/bodyCards';
import type {
  BodyAgeOverview, DailyHeartRateExtreme, DataHealth, DeviceProfile, HeartRateZoneOptions, HeartRatePoint, HourlySteps, MetricSeries, NightTrack, Page, SleepSession, StrengthOverview, StressPoint, TrainingBalancePoint, Workout,
  WorkoutSeries,
} from '../types';

/**
 * 各详情页首屏要读的东西，写在一处：页面自己读的时候用这里的查询，预加载（lib/motion/prefetch.ts）
 * 也用这里的——键一样，预先读好的结果页面挂载时就能直接拿到（lib/readCache.ts）。
 *
 * 这个模块不进首屏：prefetch.ts 第一次用到时才动态 import（它带着身体页的指标清单）。
 */
export const HEART_TREND_METRICS = ['resting_hr', 'hrv', 'hrv_rmssd'] as const;
/** 心率详情顶部曲线最长可切到 7 天（168 小时），首屏一次读好后本地切换 24h / 48h / 7d。 */
export const HEART_SERIES_MAX_HOURS = 168;
export const TRAINING_METRICS = [
  'vo2max', 'training_load', 'lactate_threshold_hr', 'lactate_threshold_pace', 'pai_total',
  // 7 日负荷的个人目标区间：只用来给负荷归档，不单独画卡。
  'training_load_optimal_min', 'training_load_optimal_max', 'training_load_overreaching',
] as const;
export const ACTIVITY_METRICS = ['steps', 'distance', 'active_calories', 'active_minutes'] as const;
/** 训练负荷平衡至少看一个月：28 天窗口要先有这么长的跑道才算得出比值。 */
export const TRAINING_BALANCE_DAYS = Math.max(28, SERIES_FETCH_DAYS);

/** 图片先解码好：挂上去的第一帧就画得出来，不会空一两帧再闪出来。解不出来也不拦着（DeviceVisual 自己会藏起坏图）。 */
const decodeImage = async (src: string): Promise<void> => {
  if (!src || typeof Image === 'undefined') return;
  const image = new Image();
  image.src = src;
  await image.decode().catch(() => undefined);
};

/* 查询依赖的同步流（readCache 的 deps）。只给只读这几条流写的表的查询：睡眠段只由 sleep 流写
   （旧通道和官方同名），运动和它的采样 / 轨迹只由 workouts、workout_detail 写。心率、日指标之类
   wellness 也会写，别给 deps。 */
const SLEEP_STREAMS = ['sleep'] as const;
const WORKOUT_STREAMS = ['workouts', 'workout_detail'] as const;

export const pageQuery = {
  metricSeries: (metrics: readonly string[], days = SERIES_FETCH_DAYS): Query<MetricSeries[]> => ({
    key: `metric_series:${days}:${metrics.join(',')}`,
    fetch: () => backend.getMetricSeries([...metrics], days),
  }),
  heartRateSeries: (hours: number): Query<HeartRatePoint[]> => ({
    key: `heart_rate_series:${hours}`,
    fetch: () => backend.getHeartRateSeries(hours),
  }),
  dailyHeartRateExtremes: (days: number): Query<DailyHeartRateExtreme[]> => ({
    key: `daily_hr_extremes:${days}`,
    fetch: () => backend.getDailyHeartRateExtremes(days),
  }),
  stressSeries: (hours: number): Query<StressPoint[]> => ({
    key: `stress_series:${hours}`,
    fetch: () => backend.getStressSeries(hours),
  }),
  trainingBalance: (days: number): Query<TrainingBalancePoint[]> => ({
    key: `training_balance:${days}`,
    fetch: () => backend.getTrainingBalance(days),
  }),
  /* 力量进步：`days` 为 0 = 全部历史。改了动作名 / 归并后用 forgetReads 作废。 */
  strengthOverview: (days: number): Query<StrengthOverview> => ({
    key: `strength_overview:${days}`,
    fetch: () => backend.strengthOverview(days || null),
    deps: WORKOUT_STREAMS,
  }),
  /* 身体年龄：六项、设置和血检。改了设置或血检后用 forgetReads('body_age') 作废。 */
  bodyAge: (): Query<BodyAgeOverview> => ({ key: 'body_age', fetch: () => backend.bodyAgeOverview() }),
  sleepDetail: (sleepId: string): Query<SleepSession | null> => ({
    key: `sleep_detail:${sleepId}`,
    fetch: () => backend.getSleepDetail(sleepId),
    deps: SLEEP_STREAMS,
  }),
  // 心率、血氧这些别的流也写：不给 deps。
  nightTracks: (sleepId: string): Query<NightTrack[]> => ({
    key: `night_tracks:${sleepId}`,
    fetch: () => backend.getNightTracks(sleepId),
  }),
  recentSleep: (limit: number): Query<SleepSession[]> => ({
    key: `recent_sleep:${limit}`,
    fetch: () => backend.getRecentSleep(limit),
    deps: SLEEP_STREAMS,
  }),
  recentWorkouts: (limit: number): Query<Workout[]> => ({
    key: `recent_workouts:${limit}`,
    fetch: () => backend.getRecentWorkouts(limit),
    deps: WORKOUT_STREAMS,
  }),
  workoutDetail: (workoutId: string): Query<Workout | null> => ({
    key: `workout_detail:${workoutId}`,
    fetch: () => backend.getWorkoutDetail(workoutId),
    deps: WORKOUT_STREAMS,
  }),
  /* 设备档案连同表的图片一起备好（图片解码完才算读好）。按设备共享：同一块表的几十条运动只读一次、
     图片只解一次（性能审计 02）。指认型号后由 useDevices 用 forgetReads 作废。 */
  deviceProfile: (deviceId?: string, sourceScope?: string): Query<DeviceProfile> => ({
    key: `${DEVICE_READ_PREFIXES[0]}${sourceScope ?? ''}:${deviceId ?? ''}`,
    fetch: async () => {
      const profile: DeviceProfile = await backend.getDeviceProfile({ deviceId, sourceScope });
      await decodeImage(deviceImageFor(profile.kind, profile.image_key));
      return profile;
    },
  }),
  /* 运动详情左上角那块表。以前它不在预加载里，第一帧没有表，形变放完才冒出来、把标题往右一挤
     （点进「健走」「户外骑行」都这样）。 */
  workoutDevice: (workoutId: string): Query<DeviceProfile> => ({
    key: `${DEVICE_READ_PREFIXES[1]}${workoutId}`,
    fetch: async () => {
      const detail = await cached(pageQuery.workoutDetail(workoutId));
      if (!detail) return {};
      return cached(pageQuery.deviceProfile(detail.device_id, detail.source_scope)).catch(() => ({}));
    },
  }),
  workoutSeries: (workoutId: string): Query<WorkoutSeries> => ({
    key: `workout_series:${workoutId}`,
    fetch: () => backend.getWorkoutSeries(workoutId),
    deps: WORKOUT_STREAMS,
  }),
  sleepPage: (limit: number): Query<Page<SleepSession>> => ({
    key: `sleep_page:${limit}:0`,
    fetch: () => backend.getSleepPage(limit, 0),
    deps: SLEEP_STREAMS,
  }),
  workoutPage: (limit: number): Query<Page<Workout>> => ({
    key: `workout_page:${limit}:0`,
    fetch: () => backend.getWorkoutPage(limit, 0),
    deps: WORKOUT_STREAMS,
  }),
  heartRateZones: (days: number): Query<HeartRateZoneOptions> => ({
    key: `heart_rate_zones:${days}`,
    fetch: () => backend.getHeartRateZones(days),
  }),
  dataHealth: (windowDays: number): Query<DataHealth> => ({
    key: `data_health:${windowDays}`,
    fetch: () => backend.getDataHealth(windowDays),
  }),
  hourlySteps: (days = SERIES_FETCH_DAYS): Query<HourlySteps[]> => {
    const whole = rangeBounds(days);
    return {
      key: `hourly_steps:${whole.start}:${whole.end}`,
      fetch: () => backend.getHourlySteps(whole.start, whole.end),
    };
  },
};

/** 每个详情页首屏的那一组（顺序和页面里 Promise.allSettled 的顺序一致）。 */
export const heartPageQueries = () => [
  pageQuery.heartRateSeries(HEART_SERIES_MAX_HOURS),
  pageQuery.metricSeries(HEART_TREND_METRICS),
  pageQuery.dailyHeartRateExtremes(SERIES_FETCH_DAYS),
] as const;
export const bodyPageQueries = () => [pageQuery.metricSeries(BODY_METRICS), pageQuery.stressSeries(24)] as const;
export const trainingPageQueries = () => [
  pageQuery.metricSeries(TRAINING_METRICS),
  pageQuery.trainingBalance(TRAINING_BALANCE_DAYS),
] as const;
/** 训练页底部的心率区间卡（components/HeartRateZonePicker.vue）：至少看一个月，跟着全局的趋势范围。 */
export const heartRateZonesQuery = (rangeDays: number = useTrendRange().value) => pageQuery.heartRateZones(Math.max(30, rangeDays));
export const activityPageQueries = () => [
  pageQuery.metricSeries(ACTIVITY_METRICS),
  pageQuery.hourlySteps(SERIES_FETCH_DAYS),
] as const;
export const sleepPageQueries = (sleepId: string) => [pageQuery.sleepDetail(sleepId), pageQuery.recentSleep(7), pageQuery.nightTracks(sleepId)] as const;
export const workoutPageQueries = (workoutId: string) => [
  pageQuery.workoutDetail(workoutId),
  pageQuery.workoutSeries(workoutId),
  pageQuery.workoutDevice(workoutId),
] as const;
/** 睡眠 / 运动列表一页的条数（composables/usePagedRecords.ts 的默认值）。 */
export const LIST_PAGE_SIZE = 200;
/** 数据健康检查默认看最近 90 天。 */
export const HEALTH_CHECK_DAYS = 90;
export const healthCheckQueries = () => [pageQuery.dataHealth(HEALTH_CHECK_DAYS)] as const;

const ROUTES: Array<[RegExp, (match: RegExpMatchArray) => readonly Query<unknown>[]]> = [
  [/^\/heart\/?$/, heartPageQueries],
  [/^\/body\/?$/, bodyPageQueries],
  [/^\/training\/?$/, () => [...trainingPageQueries(), heartRateZonesQuery()]],
  [/^\/activity\/?$/, activityPageQueries],
  [/^\/sleep\/([^/?#]+)$/, (match) => sleepPageQueries(decodeURIComponent(match[1]))],
  [/^\/workouts\/([^/?#]+)$/, (match) => workoutPageQueries(decodeURIComponent(match[1]))],
  [/^\/sleep\/?$/, () => [pageQuery.sleepPage(LIST_PAGE_SIZE)]],
  [/^\/workouts\/?$/, () => [pageQuery.workoutPage(LIST_PAGE_SIZE)]],
  [/^\/health-check\/?$/, healthCheckQueries],
  [/^\/body-age\/?$/, () => [pageQuery.bodyAge()]],
];

/** 按路径找出那一页首屏的查询（没有登记的页返回空）。 */
export const queriesFor = (path: string): readonly Query<unknown>[] => {
  const clean = path.split(/[?#]/)[0];
  for (const [pattern, build] of ROUTES) {
    const match = clean.match(pattern);
    if (match) return build(match);
  }
  return [];
};

/**
 * 把那一页首屏的数据先读好。`waitMs` > 0 时最多等这么久（切页前用：读好了新页第一帧就是真内容，
 * 读不完也不让人干等，页面自己的骨架接着）。
 */
export const preloadRoute = (path: string, waitMs = 0): Promise<void> => {
  if (!isDesktop()) return Promise.resolve();
  const queries = queriesFor(path);
  if (!queries.length) return Promise.resolve();
  // 切页前：已经有能画第一帧的（哪怕是同步前读的旧结果）就不等、也不在这一刻重读——重读的结果要是
  // 正好在形变途中回来，解析一大段数据会把主线程占住（掉帧）。页面放完形变会自己重读、原地换上。
  if (waitMs > 0 && queries.every((query) => peek(query))) return Promise.resolve();
  const all = Promise.allSettled(queries.map((query) => cached(query))).then(() => undefined);
  if (waitMs <= 0) return all;
  return Promise.race([all, new Promise<void>((resolve) => { setTimeout(resolve, waitMs); })]);
};
