//! 运动记录与逐点序列（从 models/types.rs 按领域拆出，形状不变）。

use super::*;

/// 测试专用的 `Default`。
///
/// `Workout` 现在有二十多个字段，其中十几个是「云端给了就有、没给就是 None」
/// 的可选汇总项。测试里只关心其中一两个，却要把每一个都写出来——加一个字段就
/// 得改十几处测试，而那些改动没有任何断言价值。
///
/// 只在测试里存在：生产代码构造 `Workout` 必须逐字段写清楚，一个默认到 UNIX
/// 纪元的时间戳不该有机会溜进真实数据。
#[cfg(test)]
impl Default for Workout {
    fn default() -> Self {
        Self {
            workout_id: String::new(),
            workout_type: String::new(),
            normalized_type: String::new(),
            type_source: "missing".to_string(),
            user_override: None,
            effective_type: String::new(),
            custom_label: None,
            start_time: DateTime::<Utc>::from_timestamp(0, 0).expect("纪元时间有效"),
            end_time: DateTime::<Utc>::from_timestamp(0, 0).expect("纪元时间有效"),
            distance_meters: None,
            calories: None,
            avg_hr: None,
            max_hr: None,
            training_load: None,
            vo2max: None,
            min_hr: None,
            total_steps: None,
            moving_seconds: None,
            elevation_gain_m: None,
            elevation_loss_m: None,
            max_altitude_m: None,
            min_altitude_m: None,
            training_effect: None,
            anaerobic_training_effect: None,
            rpe: None,
            avg_cadence_spm: None,
            max_cadence_spm: None,
            avg_stride_cm: None,
            avg_cadence_rpm: None,
            max_cadence_rpm: None,
            gear_id: None,
            hr_zones: Vec::new(),
            source_scope: SourceScope::Unknown,
            device_id: None,
            synced_at: None,
            gps_available: false,
            sample_count: 0,
            zepp_source: None,
            zepp_type: None,
            local_trim: None,
            sport_title: None,
            memo: None,
            swim: None,
            cloud_summary: None,
            heart_rate_recovery: None,
        }
    }
}

/// 运动记录
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workout {
    pub workout_id: String,
    /// Backwards-compatible alias for `normalized_type`. Request-path names
    /// are never allowed to populate this field.
    pub workout_type: String,
    /// ZeppBridge's interpretation of the record's own type evidence.
    pub normalized_type: String,
    /// `numeric_mapped`, `unknown_code`, `string_field`, or `missing`.
    pub type_source: String,
    /// Optional local correction. This never overwrites Zepp's raw type or the
    /// normalizer result and therefore survives a raw-record replay.
    #[serde(default)]
    pub user_override: Option<String>,
    /// The type consumers should display: override first, otherwise normalized.
    pub effective_type: String,
    /// The name the user gave this Zepp type code, when the bundled catalog
    /// cannot resolve it. Zepp's custom training templates arrive as numbers
    /// with no name attached, and guessing what code 226 means would be
    /// inventing data — so the user names it once and every record with that
    /// code uses it. Never set for codes the catalog already knows.
    #[serde(default)]
    pub custom_label: Option<String>,
    pub start_time: DateTime<Utc>,
    pub end_time: DateTime<Utc>,
    pub distance_meters: Option<f64>,
    pub calories: Option<i32>,
    pub avg_hr: Option<i32>,
    pub max_hr: Option<i32>,
    pub training_load: Option<f64>,
    pub vo2max: Option<f64>,
    /// 这次运动的最低心率。云端一直在给，只是以前没取。
    #[serde(default)]
    pub min_hr: Option<i32>,
    /// 步数。骑行这类不产生步数的运动是 `None`，不是 0——「没有步数」和
    /// 「走了 0 步」是两回事。
    #[serde(default)]
    pub total_steps: Option<i32>,
    /// 运动时长（秒），来自云端的 `run_time`。它和 `end_time - start_time`
    /// 不是一回事：后者含暂停。
    #[serde(default)]
    pub moving_seconds: Option<i64>,
    /// 累计爬升 / 下降（米）。
    ///
    /// 优先取云端自己的值，因为那是用户在 Zepp App 里看到的数字；云端没给时
    /// 才回退到解析器从海拔序列按 1 米噪声底切出来的那个。两者会有出入
    /// （实测一次健走：云端 59 m，我们算 37 m），而「和 App 对不上」会被当成
    /// bug 报上来。
    #[serde(default)]
    pub elevation_gain_m: Option<f64>,
    #[serde(default)]
    pub elevation_loss_m: Option<f64>,
    /// 最高 / 最低海拔（米）。
    #[serde(default)]
    pub max_altitude_m: Option<f64>,
    #[serde(default)]
    pub min_altitude_m: Option<f64>,
    /// 训练效果，有氧与无氧。云端存的是十倍整数（22 表示 2.2）。
    #[serde(default)]
    pub training_effect: Option<f64>,
    #[serde(default)]
    pub anaerobic_training_effect: Option<f64>,
    /// 主观疲劳度（RPE），用户在表上自己选的。
    #[serde(default)]
    pub rpe: Option<i32>,
    /// 平均 / 最高步频，单位是步每分钟。
    ///
    /// 单位是和云端汇总对过账的，见 `export_fit::steps_per_minute_to_fit_cadence`
    /// 上面那张表。
    #[serde(default)]
    pub avg_cadence_spm: Option<f64>,
    #[serde(default)]
    pub max_cadence_spm: Option<f64>,
    /// 平均步幅（厘米）。
    #[serde(default)]
    pub avg_stride_cm: Option<f64>,
    /// 平均 / 最高踏频，单位是转每分钟（骑行）。云端汇总的 `avg_cadence` / `max_cadence`，
    /// 没测到时云端写 -1，这里为空。和步频是两个量，不混进 `avg_cadence_spm`。
    #[serde(default)]
    pub avg_cadence_rpm: Option<f64>,
    #[serde(default)]
    pub max_cadence_rpm: Option<f64>,
    /// 这次运动用的装备（鞋）在 Zepp 里的编号，摘要的 `gearId`（#143）。
    /// 只有编号：云端不给鞋名，界面和导出都不编一个名字出来。
    #[serde(default)]
    pub gear_id: Option<String>,
    /// 云端算好的心率区间分布。
    ///
    /// Zepp 的 `heart_range` 就是这个，格式是 `秒数,区间上限` 的六段。以前整条
    /// 丢掉了，于是「这次运动在各心率区间待了多久」这件事明明有现成答案，界面
    /// 上却什么都没有。
    #[serde(default)]
    pub hr_zones: Vec<HeartRateZoneBucket>,
    pub source_scope: SourceScope,
    pub device_id: Option<String>,
    #[serde(default)]
    pub synced_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub gps_available: bool,
    #[serde(default)]
    pub sample_count: i64,
    /// History `source` query value required by `/v1/sport/run/detail.json`.
    #[serde(default)]
    pub zepp_source: Option<String>,
    /// Zepp history `type` integer. Running is `1`.
    #[serde(default)]
    pub zepp_type: Option<i32>,
    /// 用户裁掉了头尾：起止、距离、心率等已是裁剪后的值。没裁剪就没有这个字段。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_trim: Option<crate::storage::WorkoutTrim>,
    /// 这次运动在 Zepp App 列表里的标题（用户能改，比如「下肢力量训练」）。云端没给是空。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sport_title: Option<String>,
    /// 用户在 Zepp App 里给这次运动写的备注（明细 `memo` 的 `summary`）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub memo: Option<String>,
    /// 泳池游泳的整场汇总。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swim: Option<crate::decoder::swim_summary::SwimSummary>,
    /// 历史摘要里的功率、上下坡、训练课程、个人纪录、外接设备（见 `decoder::workout_cloud_summary`）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloud_summary: Option<crate::decoder::workout_cloud_summary::WorkoutCloudSummary>,
    /// 运动结束后的心率回落。云端的运动记录没有这一项，是拿结束时的运动心率和
    /// 之后几分钟的全天心率（每分钟一个点）算的，只在运动详情里给。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heart_rate_recovery: Option<HeartRateRecovery>,
}

/// 运动结束后的心率回落（见 [`Workout::heart_rate_recovery`]）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HeartRateRecovery {
    /// 结束那一刻的运动心率（运动逐点数据的最后一个心率）。
    pub end_bpm: i32,
    /// 结束后第 1、2、3 分钟附近的全天心率点；哪一分钟没有点就没有那一行。
    pub after: Vec<HeartRateRecoveryPoint>,
    /// 数据从哪来：`all_day_heart_rate`。
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HeartRateRecoveryPoint {
    pub minutes: i32,
    pub bpm: i32,
    /// `end_bpm - bpm`，回落了多少；心率反而升高时是负数。
    pub drop_bpm: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WorkoutRoutePoint {
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub segment_start: bool,
    pub timestamp: String,
    pub latitude: f64,
    pub longitude: f64,
    pub altitude_m: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct WorkoutSeriesSample {
    pub timestamp: String,
    pub heart_rate: Option<i32>,
    pub speed: Option<f64>,
    pub pace: Option<f64>,
    pub cadence: Option<f64>,
    pub stride_cm: Option<f64>,
    pub altitude_m: Option<f64>,
    /// Running power in watts (`power_meter`), verified against the workout
    /// summary's `average_power` / `max_power`.
    pub power_watts: Option<f64>,
    /// Ground contact time in milliseconds (`runPosture` field 1), verified
    /// against `averageGct` / `minGct`.
    pub ground_contact_ms: Option<f64>,
    /// Vertical oscillation in millimetres (`runPosture` field 2), verified
    /// against `averageVo` / `maxVo`.
    pub vertical_oscillation_mm: Option<f64>,
    /// Vertical stride ratio in percent (`runPosture` field 3), verified
    /// against `avgVertStrideRatio`.
    pub vertical_ratio_pct: Option<f64>,
    /// Grade-adjusted equivalent pace in seconds per kilometre (`equivPace`),
    /// verified against `bestEquivPace` and `avgEquivPace`.
    pub equivalent_pace_s_per_km: Option<f64>,
    /// The watch's own cumulative distance in metres (`currentDistance`), only
    /// on seconds that carried a reading. FIT `record.distance` (#139).
    #[serde(default)]
    pub distance_m: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WorkoutPause {
    pub start_time: String,
    pub end_time: String,
    pub kind: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct WorkoutSeriesSummary {
    pub average_pace: Option<f64>,
    pub average_cadence: Option<f64>,
    pub max_cadence: Option<f64>,
    pub average_stride_cm: Option<f64>,
    pub elevation_gain_m: Option<f64>,
    pub elevation_loss_m: Option<f64>,
    pub average_power_watts: Option<f64>,
    pub max_power_watts: Option<f64>,
    pub average_ground_contact_ms: Option<f64>,
    pub average_vertical_oscillation_mm: Option<f64>,
    pub average_vertical_ratio_pct: Option<f64>,
    /// The fastest equivalent pace in the series, in seconds per kilometre.
    pub best_equivalent_pace_s_per_km: Option<f64>,
}

/// One kilometre of a workout, as stored.
///
/// Times are RFC3339 strings to match the rest of the series shapes crossing
/// the IPC boundary.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WorkoutSplitRow {
    pub index: i32,
    pub start_time: String,
    pub end_time: String,
    pub distance_m: f64,
    pub duration_seconds: i64,
    pub pace_min_per_km: Option<f64>,
    pub avg_hr: Option<i32>,
    pub max_hr: Option<i32>,
    pub elevation_gain_m: Option<f64>,
    pub elevation_loss_m: Option<f64>,
    pub partial: bool,
    /// 这一段里逐点步频（步/分）的平均，只算大于 0 的读数，暂停期间的不算。
    /// 没有逐点步频就是 `None`——不拿整次运动的平均顶替，也不写 0。
    #[serde(default)]
    pub avg_cadence_spm: Option<f64>,
    /// 本段运动用时：`duration_seconds`（墙钟）减去落在这一段里的暂停。Zepp「公里详情」的
    /// 「本段用时」就是它；`pace_min_per_km` 也按它算。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moving_seconds: Option<i64>,
    /// 本段步幅（厘米）= 距离 ÷（运动用时 × 平均步频），和 Zepp「公里详情」的步幅同一个算法。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_stride_cm: Option<f64>,
}

/// 手表自己记的一圈，从库里读出来的形状。
///
/// 和 [`WorkoutSplitRow`] 并列而不是取代它：split 是我们按每公里切的，
/// lap 是手表在运动当时记的（圈键、按距离自动分段、间歇课的每一段）。
/// 一次跑步可以同时有两者，含义不同。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WorkoutLapRow {
    pub index: i32,
    pub start_time: String,
    pub end_time: String,
    pub distance_m: f64,
    pub duration_seconds: i64,
    pub avg_hr: Option<i32>,
    pub max_hr: Option<i32>,
    /// 同 [`WorkoutSplitRow::avg_cadence_spm`]。间歇课每一段的步频靠它。
    #[serde(default)]
    pub avg_cadence_spm: Option<f64>,
    /// 泳池里的一趟才有：泳姿、划水次数、SWOLF、每划距离、这一趟之后的池边休息。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pool: Option<crate::decoder::PoolLength>,
    /// 手表给这一圈算好的运动用时、配速、步频、步幅、消耗，以及间歇课的段落类型。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stats: Option<crate::decoder::LapStats>,
}

/// 力量训练的一组明细（来自云端 detail `lap` 62 列）。
///
/// 只带稳定的英文码与数值，不拼任何自然语言名称（遵守界面语言契约）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StrengthSetRow {
    /// 1 起的组号。
    pub set_index: i32,
    /// Zepp 原始 `actionType` 编号（0 = 未选动作；1..=130 标准库；>130 表外固件编号）。
    pub action_code: i32,
    /// 标准库命中的动作键（如 `"biceps_curl"`）；表外编号为 `None`，绝不猜名。
    pub exercise_key: Option<String>,
    /// 标准库命中的主肌群键（如 `"biceps"`）；未选动作或表外编号为 `None`。
    pub muscle_group: Option<String>,
    pub reps: i32,
    /// 表上录入的原始正数重量；自重动作或未录重量为 `None`。
    pub weight_value: Option<f64>,
    /// `"kg"` 或 `"lb"`（由每组自己的 `col[23]` 决定，不是整场运动统一）。
    pub weight_unit: String,
    /// 换算成千克的重量（`lb * 0.45359237`），供总容量汇总用。
    pub weight_kg: Option<f64>,
    /// 单组用时（毫秒）：优先 `col[43]`，缺失回退 `col[1] * 1000`。
    pub duration_ms: Option<i64>,
    /// 组内平均心率（bpm，`> 0` 才有值）。
    pub avg_hr: Option<i32>,
    /// 组内消耗千卡（`>= 0` 才有值）。
    pub calories_kcal: Option<f64>,
    /// Zepp 动作目录给的英文动作名（目录缓存在时读出，不落库）；界面按自己的语言另取。
    #[serde(default)]
    pub exercise_name: Option<String>,
    /// Zepp 目录里这个动作的辅助肌群（九大肌群键，已去掉主肌群）。
    #[serde(default)]
    pub secondary_muscle_groups: Vec<String>,
    /// 这一组明确记成了自重（训记的 `selfWeight`）。Zepp 的组不带这个标记，是不是自重动作按动作目录判断。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bodyweight: Option<bool>,
}

/// 按动作聚合的组数与总次数（有逐组明细时由明细聚合，未拉到明细时由汇总流兜底）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StrengthExerciseGroup {
    pub action_code: i32,
    pub exercise_key: Option<String>,
    pub muscle_group: Option<String>,
    pub sets: i32,
    pub total_reps: i32,
    #[serde(default)]
    pub exercise_name: Option<String>,
    #[serde(default)]
    pub secondary_muscle_groups: Vec<String>,
}

/// 一场力量训练的汇总与逐组明细。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StrengthWorkoutDetail {
    /// 总组数，以逐组列表为准（和 `sets` / `exercise_groups` 对得上）。
    pub total_sets: i32,
    /// Zepp 云端汇总自带的总组数（`total_group`），原样保留以便对照；云端没给时为 `None`。
    /// 可能和 `total_sets` 不同：在 Zepp App 里删改过组之后它不一定跟着变，Zepp App
    /// 运动页顶上显示的就是这个数。
    #[serde(default)]
    pub zepp_total_sets: Option<i32>,
    pub total_reps: i32,
    /// 总容量（`Σ reps * weight_kg`）；全自重或尚未拿到逐组重量时为 `None`。
    pub total_volume_kg: Option<f64>,
    /// 组间总休息时长（秒，来自汇总流 `restTimeBetweenGroupsWithMillis / 1000` 或 `rope_skipping_rest_time`）。
    pub rest_seconds: Option<i64>,
    /// 逐组明细；尚未抓到 detail 时为空数组，前端退化显示 `exercise_groups`。
    pub sets: Vec<StrengthSetRow>,
    /// 按动作聚合的组数与总次数。
    pub exercise_groups: Vec<StrengthExerciseGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WorkoutSeries {
    pub workout_id: String,
    pub samples: Vec<WorkoutSeriesSample>,
    pub route: Vec<WorkoutRoutePoint>,
    pub pauses: Vec<WorkoutPause>,
    pub splits: Vec<WorkoutSplitRow>,
    /// 手表记的圈。空数组表示这次运动没有记圈——绝大多数运动如此。
    #[serde(default)]
    pub laps: Vec<WorkoutLapRow>,
    pub summary: WorkoutSeriesSummary,
    /// 主要爬升 / 下降段。`None` = 没有海拔采样或距离不可信（不出卡）；
    /// 空段列表 = 有海拔但没有明显爬升。
    #[serde(default)]
    pub climbs: Option<crate::workout_climbs::WorkoutClimbs>,
    /// 力量训练的汇总与逐组明细；非力量运动或无任何力量字段时为 `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strength: Option<StrengthWorkoutDetail>,
    /// 间歇课的快段与恢复（见 [`crate::workout_intervals`]）；不是间歇课就是 `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intervals: Option<crate::workout_intervals::IntervalSummary>,
    /// 云端明细取到哪一步：`persisted` / `empty_from_cloud` / `pending` / `request_failed` /
    /// `parse_failed` / `unavailable`（没有来源，没法取）。没有轨迹和曲线时靠它分清是云端
    /// 没有，还是明细还没取到。导入的运动没有云端明细，是 `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail_status: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PendingWorkoutDetail {
    pub workout_id: String,
    pub source: String,
}
