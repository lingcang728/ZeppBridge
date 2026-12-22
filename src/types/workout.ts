import type { SourceScope } from './status';

/* 运动记录、逐点序列、圈与分段、心率区间。从 types/index.ts 按领域拆出，形状不变。 */

/**
 * 一段心率区间在本次运动里待了多久。
 *
 * 边界来自用户在手表上的设定（云端的 `heart_range`），**不是**我们自己切的。
 * 训练状态页那套自选区间模型（最大心率 / 储备心率 / 阈值）是另一回事，两者
 * 的数字对不上是正常的。
 */
export interface HeartRateZoneBucket {
  /** 0 起的区间序号。 */
  index: number;
  /** 这一段的心率上限。 */
  upper_bound_bpm: number;
  seconds: number;
}

export interface Workout {
  workout_id: string;
  /** Backwards-compatible normalized type. */
  workout_type: string;
  normalized_type: string;
  type_source: 'numeric_mapped' | 'unknown_code' | 'string_field' | 'missing' | string;
  user_override?: string | null;
  effective_type: string;
  /** 用户给这个 Zepp 编号起的名字；目录已经认识的编号永远为空。 */
  custom_label?: string | null;
  zepp_type?: number | null;
  zepp_source?: string | null;
  start_time: string;
  end_time: string;
  distance_meters?: number;
  /** Cloud run_time in seconds; excludes pauses. */
  moving_seconds?: number | null;
  calories?: number;
  avg_hr?: number;
  max_hr?: number;
  min_hr?: number | null;
  elevation_gain_m?: number | null;
  elevation_loss_m?: number | null;
  max_altitude_m?: number | null;
  min_altitude_m?: number | null;
  training_load?: number;
  vo2max?: number;
  /** 有氧训练效果 0.0-5.0。后端一直在返回，只是这里从来没声明过。 */
  training_effect?: number | null;
  /** 无氧训练效果 0.0-5.0。 */
  anaerobic_training_effect?: number | null;
  /** 主观疲劳度，用户在表上自己选的。 */
  rpe?: number | null;
  avg_cadence_spm?: number | null;
  max_cadence_spm?: number | null;
  avg_stride_cm?: number | null;
  /** 骑行踏频，转/分；云端汇总的 avg_cadence / max_cadence。 */
  avg_cadence_rpm?: number | null;
  max_cadence_rpm?: number | null;
  /** Zepp 里给这次运动选的跑鞋编号；Zepp 不给名称（#143）。 */
  gear_id?: string | null;
  total_steps?: number | null;
  gps_available?: boolean;
  sample_count?: number;
  source_scope: SourceScope;
  device_id?: string;
  synced_at?: string | null;
  /** 手表自己设定的心率区间分布。空数组表示这次没有心率数据。 */
  hr_zones?: HeartRateZoneBucket[];
  /** 用户裁掉了头尾：上面的起止、距离、心率等已是裁剪后的值。 */
  local_trim?: WorkoutTrim;
  /** 这次运动在 Zepp App 里的标题（用户能改）。 */
  sport_title?: string;
  /** 用户在 Zepp App 里写的备注。只在详情里有。 */
  memo?: string;
  /** 泳池游泳的整场汇总。只在详情里有。 */
  swim?: SwimSummary;
  /** 历史摘要里的功率、上下坡、训练课程、个人纪录、外接设备。只在详情里有。 */
  cloud_summary?: WorkoutCloudSummary;
  /** 运动结束后的心率回落：结束时的运动心率对上之后几分钟的全天心率。只在详情里有。 */
  heart_rate_recovery?: HeartRateRecovery;
}

export interface HeartRateRecovery {
  end_bpm: number;
  after: { minutes: number; bpm: number; drop_bpm: number }[];
  /** 数据从哪来：`all_day_heart_rate`。 */
  source: string;
}

/** 泳池游泳整场汇总；云端没给的项不出现。配速是秒每 100 米。 */
/** 运动历史摘要里的几样（core::decoder::workout_cloud_summary）。云端没给的项不出现。 */
export interface WorkoutCloudSummary {
  avg_power_w?: number;
  max_power_w?: number;
  /** 米 */
  uphill_distance_m?: number;
  uphill_seconds?: number;
  /** 米 */
  downhill_distance_m?: number;
  downhill_seconds?: number;
  course_title?: string;
  /** 键原样来自云端，单位在键名里（见 lib/personalRecords）。 */
  personal_records?: Record<string, number>;
  external_sensors?: string[];
  /** 运动时的天气（Zepp 首屏地图下方那一行）。 */
  weather?: WorkoutWeather;
}

/** 运动时的天气；云端没给的项不出现。风向是风吹来的方向，罗盘缩写。 */
export interface WorkoutWeather {
  temperature_c?: number;
  humidity_pct?: number;
  wind_speed_kmh?: number;
  wind_level?: number;
  wind_direction?: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
  /** Zepp 天气图标编号，原样。 */
  condition_code?: number;
}

export interface SwimSummary {
  pool_length_m?: number;
  main_stroke?: 'freestyle' | 'breaststroke' | 'medley' | string;
  lengths?: number;
  strokes?: number;
  swolf?: number;
  stroke_rate_spm?: number;
  distance_per_stroke_m?: number;
  avg_pace_s_per_100m?: number;
  best_pace_s_per_100m?: number;
  distance_by_stroke_m?: Record<string, number>;
}

/** 写回 Zepp 之后从云端重取回来的结果。 */
export interface WorkoutWriteBack {
  refetch: 'updated' | 'kept';
  rpe: number | null;
  memo: string | null;
  rpe_confirmed: boolean;
  memo_confirmed: boolean;
}

/** 随包运动目录里的一个可选项，纠正下拉框用它渲染。 */
export interface SportOption {
  key: string;
  label: string;
}

/** 一个还没有名字的 Zepp 运动编号，以及它影响到的记录数。 */
export interface WorkoutCodeLabel {
  zeppType: number;
  label: string;
  records: number;
  updatedAt: string;
}

export interface WorkoutRoutePoint {
  segment_start?: boolean;
  timestamp: string;
  latitude: number;
  longitude: number;
  altitude_m?: number | null;
}

export interface WorkoutSeriesSample {
  timestamp: string;
  heart_rate?: number | null;
  speed?: number | null;
  pace?: number | null;
  cadence?: number | null;
  stride_cm?: number | null;
  altitude_m?: number | null;
  /** Running power in watts, verified against the summary's average/max. */
  power_watts?: number | null;
  /** Ground contact time in milliseconds. */
  ground_contact_ms?: number | null;
  /** Vertical oscillation in millimetres. */
  vertical_oscillation_mm?: number | null;
  /** Vertical stride ratio in percent. */
  vertical_ratio_pct?: number | null;
  /** Grade-adjusted equivalent pace in seconds per kilometre. */
  equivalent_pace_s_per_km?: number | null;
}

export interface WorkoutPause {
  start_time: string;
  end_time: string;
  kind: string;
}

export type StrengthWeightUnit = 'kg' | 'lb';

export interface StrengthSetRow {
  set_index: number;
  action_code: number;
  exercise_key?: string | null;
  muscle_group?: string | null;
  reps: number;
  weight_value?: number | null;
  weight_unit: StrengthWeightUnit;
  weight_kg?: number | null;
  duration_ms?: number | null;
  avg_hr?: number | null;
  calories_kcal?: number | null;
  /** Zepp 动作目录的英文名（后端有英文目录缓存时才有）；界面优先用自己语言的目录。 */
  exercise_name?: string | null;
  /** 辅助肌群（九大肌群键，已去掉主肌群）。 */
  secondary_muscle_groups?: string[];
  /** 这一组明确记成了自重（训记）。Zepp 的组没有这个标记，按动作目录判断。 */
  bodyweight?: boolean | null;
}

export interface StrengthExerciseGroup {
  action_code: number;
  exercise_key?: string | null;
  muscle_group?: string | null;
  sets: number;
  total_reps: number;
  exercise_name?: string | null;
  secondary_muscle_groups?: string[];
}

/** Zepp 力量动作目录（`/sport/config/muscle`）里的一项，名字按请求语言。 */
export interface StrengthCatalogAction {
  action_code: number;
  name: string;
  primary_groups: string[];
  secondary_groups: string[];
  main_positions: number[];
  sub_positions: number[];
  self_weight?: boolean | null;
}

export interface StrengthCatalogResult {
  lang: string;
  fetched_at: string | null;
  /** fresh | stale（拉不到、用旧缓存）| unavailable（没有任何目录） */
  status: 'fresh' | 'stale' | 'unavailable';
  actions: StrengthCatalogAction[];
}

export interface StrengthWorkoutDetail {
  /** 总组数，以逐组列表为准。 */
  total_sets: number;
  /** Zepp 云端汇总自带的总组数，原样保留以便对照（App 里删改过组后可能和 total_sets 不同）；没给时为空。 */
  zepp_total_sets?: number | null;
  total_reps: number;
  total_volume_kg?: number | null;
  rest_seconds?: number | null;
  sets: StrengthSetRow[];
  exercise_groups: StrengthExerciseGroup[];
}

export interface WorkoutSeries {
  workout_id: string;
  samples: WorkoutSeriesSample[];
  route: WorkoutRoutePoint[];
  pauses: WorkoutPause[];
  splits: WorkoutSplitRow[];
  laps: WorkoutLapRow[];
  summary: WorkoutSeriesSummary;
  /** null / 缺省 = 没有海拔采样或距离不可信，不出爬升卡；segments 为空 = 没有明显爬升。 */
  climbs?: WorkoutClimbs | null;
  /** 力量训练（type=52）的逐组与容量明细；非力量训练或无分组记录时为 null / 缺省。 */
  strength?: StrengthWorkoutDetail | null;
  /** 间歇课的快段与恢复（core::workout_intervals）；不是间歇课就缺省。 */
  intervals?: IntervalSummary | null;
  /** 云端明细取到哪一步（core::storage::detail_queue）；导入的运动没有云端明细，缺省。 */
  detail_status?: 'persisted' | 'empty_from_cloud' | 'pending' | 'request_failed' | 'parse_failed' | 'unavailable' | null;
}

/** 间歇课的快段与恢复。快段 = 比整场平均配速快、至少 30 秒的「训练」段；恢复 = 紧跟在后面的那一段。 */
export interface IntervalSummary {
  reps: IntervalRep[];
  fast_pace_s_per_km: number;
  fast_hr_bpm?: number;
  /** 各段恢复里心率从段内峰值到段末回落的平均（次/分）。 */
  recovery_drop_bpm?: number;
}

export interface IntervalRep {
  /** 对应 `laps[].index`。 */
  lap_index: number;
  distance_m: number;
  moving_ms: number;
  pace_s_per_km: number;
  avg_hr?: number;
  recovery?: IntervalRecovery;
}

export interface IntervalRecovery {
  lap_index: number;
  moving_ms: number;
  peak_hr: number;
  end_hr: number;
  drop_bpm: number;
}

/** 同一课程的一次（按课程名认，空白不计）。 */
export interface CourseSession {
  workout_id: string;
  start_time: string;
  fast_reps: number;
  fast_pace_s_per_km: number;
  fast_hr_bpm?: number;
  recovery_drop_bpm?: number;
}

/** 识别爬升段用的参数，「怎么算的」只读这里。 */
export interface ClimbMethod {
  smoothing_window_s: number;
  reversal_m: number;
  min_change_m: number;
  min_grade_pct: number;
  moving_speed_m_s: number;
}

export interface ClimbSegment {
  kind: 'climb' | 'descent';
  start_time: string;
  end_time: string;
  start_distance_m: number;
  end_distance_m: number;
  /** 上坡为正、下坡为负。 */
  elevation_change_m: number;
  average_grade_pct: number;
  moving_seconds: number;
  vertical_speed_m_per_h: number | null;
  average_hr: number | null;
  average_pace_min_per_km: number | null;
}

export interface WorkoutClimbs {
  method: ClimbMethod;
  segments: ClimbSegment[];
}

/** Laps recorded by the watch, separate from computed kilometre splits. */
export interface WorkoutLapRow {
  index: number;
  start_time: string;
  end_time: string;
  distance_m: number;
  duration_seconds: number;
  avg_hr: number | null;
  max_hr: number | null;
  /** Mean of per-point cadence inside the lap (steps/min); null without samples. */
  avg_cadence_spm?: number | null;
  /** Pool swimming only: stroke, stroke count, SWOLF and the rest at the wall after this length. */
  pool?: WorkoutPoolLength | null;
  /** What the watch computed for this lap, plus the segment type of an interval session. */
  stats?: WorkoutLapStats | null;
}

/** Interval segment type (Zepp: 热身 / 训练 / 休息 / 放松 / 恢复). */
export type WorkoutLapKind = 'warmup' | 'work' | 'rest' | 'cooldown' | 'recovery';

/** Per-lap numbers the watch computed; a field is absent when the watch did not record it. */
export interface WorkoutLapStats {
  /** Present only on interval-session segments; manual and auto laps have none. */
  kind?: WorkoutLapKind;
  moving_ms?: number;
  pace_s_per_km?: number;
  cadence_spm?: number;
  stride_cm?: number;
  calories_kcal?: number;
}

/** One pool length; a field is absent when the watch did not record it. */
export interface WorkoutPoolLength {
  stroke?: 'breaststroke' | 'freestyle';
  /** Zepp's raw stroke code; codes not yet matched to a stroke have no `stroke`. */
  stroke_code?: number;
  stroke_count?: number;
  stroke_rate_spm?: number;
  distance_per_stroke_m?: number;
  swolf?: number;
  pace_s_per_100m?: number;
  swim_ms?: number;
  rest_after_seconds?: number;
}

/** One kilometre of a workout, cut from the server's cumulative distance. */
export interface WorkoutSplitRow {
  index: number;
  start_time: string;
  end_time: string;
  distance_m: number;
  duration_seconds: number;
  pace_min_per_km?: number | null;
  avg_hr?: number | null;
  max_hr?: number | null;
  elevation_gain_m?: number | null;
  elevation_loss_m?: number | null;
  /** A trailing partial kilometre, never to be read as a slow full one. */
  partial: boolean;
  /** Mean of per-point cadence inside the split (steps/min); null without samples. */
  avg_cadence_spm?: number | null;
  /** Wall-clock duration minus pauses inside the split; `pace_min_per_km` uses it. */
  moving_seconds?: number;
  /** distance ÷ (moving time × cadence), the same formula as Zepp's per-km stride. */
  avg_stride_cm?: number;
}

export interface WorkoutSeriesSummary {
  average_pace?: number | null;
  average_cadence?: number | null;
  max_cadence?: number | null;
  average_stride_cm?: number | null;
  elevation_gain_m?: number | null;
  elevation_loss_m?: number | null;
  average_power_watts?: number | null;
  max_power_watts?: number | null;
  average_ground_contact_ms?: number | null;
  average_vertical_oscillation_mm?: number | null;
  average_vertical_ratio_pct?: number | null;
  /** The fastest equivalent pace in the series, in seconds per kilometre. */
  best_equivalent_pace_s_per_km?: number | null;
}

/**
 * One measured number a zone model can stand on.
 *
 * Every entry names where it came from and when it was measured. There is
 * deliberately no 220−age estimate: this list is measurements only.
 */
export interface HeartRateBasis {
  id: string;
  kind: 'max_hr' | 'resting_hr' | 'threshold_hr' | string;
  label: string;
  value: number;
  unit: string;
  source: string;
  measuredAt?: string | null;
  /** 中文说明。界面按 `id` 自己出文案，这一份是兜底。 */
  note?: string | null;
  /** 说明里带的那个数字（本地统计静息心率用了多少天）。 */
  noteCount?: number | null;
}

export interface HeartRateZoneBand {
  zone: number;
  label: string;
  lowPercent: number;
  highPercent: number;
}

export interface HeartRateZoneModel {
  id: 'max_hr' | 'hr_reserve' | 'lactate_threshold' | string;
  label: string;
  formula: string;
  requires: string[];
  bands: HeartRateZoneBand[];
  /** False when the library holds no basis of a required kind. */
  available: boolean;
}

export interface HeartRateZoneRow {
  zone: number;
  label: string;
  minBpm: number;
  maxBpm: number;
  seconds: number;
}

/** Every field starts empty: no model is chosen on the user's behalf. */
export interface HeartRateZonePreference {
  model?: string | null;
  maxBasis?: string | null;
  restingBasis?: string | null;
  thresholdBasis?: string | null;
}

export interface HeartRateZoneReport {
  model: string;
  modelLabel: string;
  formula: string;
  bases: HeartRateBasis[];
  zones: HeartRateZoneRow[];
  belowZone1Seconds: number;
  aboveZone5Seconds: number;
  totalSeconds: number;
  windowDays: number;
  source: string;
  /** 每个本地周（周一起）的五个区间秒数，旧的在前；窗口里一个样本都没有的周不给。 */
  weeks?: HeartRateZoneWeek[];
}

export interface HeartRateZoneWeek {
  /** 那一周的周一，YYYY-MM-DD。 */
  weekStart: string;
  /** `seconds[i]` 是 Z(i+1) 的秒数。 */
  seconds: number[];
}

export interface HeartRateZoneOptions {
  bases: HeartRateBasis[];
  models: HeartRateZoneModel[];
  preference: HeartRateZonePreference;
  /** Present only once the preference names a model and its bases. */
  report?: HeartRateZoneReport | null;
  windowDays: number;
}

/** 用户拿修正过的 .fit 顶替了这条运动（#140）。只在本机生效，撤销后回到云端原值。 */
export interface WorkoutFitOverride {
  workoutId: string;
  fileName: string | null;
  sha256: string;
  byteLen: number;
  importedAt: string;
  distanceM: number | null;
  movingSeconds: number | null;
  /** 云端给的距离，撤销后回到这个值。 */
  originalDistanceM: number | null;
  originalMovingSeconds: number | null;
}

/** 修正文件和云端各有几组力量训练，现在显示的是哪一份。 */
export interface WorkoutFitSets {
  fileSets: number;
  cloudSets: number;
  fromFile: boolean;
}

/** 用户裁掉了头尾：读到的起止、距离、心率等都是裁剪后的值，`keptFields` 沿用整场记录。 */
export interface WorkoutTrim {
  workoutId: string;
  startTime: string;
  endTime: string;
  trimmedAt: string;
  originalStartTime: string;
  originalEndTime: string;
  originalDistanceM: number | null;
  distanceM: number | null;
  keptFields: string[];
}

/** 用户隐藏的误判小睡。 */
export interface HiddenSleep {
  sleepId: string;
  /** 当晚名下的某一段小睡；整条记录时是 null。 */
  napStart: string | null;
  startTime: string;
  endTime: string;
  hiddenAt: string;
}

/** 同一晚的另一个版本：云端改掉之前的，或者换回旧版之后云端的最新版。 */
export interface SleepVersion {
  id: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  score: number | null;
  fetchedAt: string;
  latest: boolean;
}
