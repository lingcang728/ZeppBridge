//! 力量进步给出去的样子：界面、MCP、CLI 读的是同一份。重量一律千克。

use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthProgress {
    /// 空 = 从有记录的第一天起。
    pub start_date: Option<String>,
    pub end_date: String,
    pub one_rep_max_formula: &'static str,
    pub one_rep_max_max_reps: i32,
    pub coverage: StrengthCoverage,
    /// 练得最多的排前面。
    pub exercises: Vec<ExerciseProgress>,
    /// 旧 → 新，首尾两场之间的周都在（没练的周是空的）。
    pub weeks: Vec<StrengthWeek>,
}

/// 这段时间里数据全不全。
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthCoverage {
    pub sessions: i64,
    pub sessions_with_sets: i64,
    /// 没有逐组记录的那几场：曲线、纪录、肌群都没算它们。新 → 旧。
    pub missing: Vec<MissingSession>,
    pub sets: i64,
    /// 没录重量的组：只算组数，不进容量。
    pub sets_without_weight: i64,
    /// 没选动作的组：不属于任何动作。
    pub sets_without_action: i64,
    /// 认不出肌群的组：不进每周的肌群。
    pub sets_without_muscle: i64,
    pub first_date: Option<String>,
    pub last_date: Option<String>,
    /// 各来源几场（`legacy` / `official` / …）。
    pub providers: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingSession {
    pub workout_id: String,
    pub date: String,
    /// 云端汇总给的总组数。
    pub total_sets: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseProgress {
    pub action_code: i32,
    /// 并到一起的各个 Zepp 原始动作编号（含自己）。
    pub source_codes: Vec<i32>,
    pub exercise_key: Option<String>,
    pub exercise_name: Option<String>,
    pub alias: Option<String>,
    pub muscle_group: Option<String>,
    pub secondary_muscle_groups: Vec<String>,
    pub muscle_corrected: bool,
    pub self_weight: bool,
    /// 这个动作最近一次录重量用的单位；从没录过重量是空。
    pub weight_unit: Option<String>,
    /// 时间窗里的每一场，旧 → 新。
    pub sessions: Vec<ExerciseSession>,
    /// 时间窗里出现在最多场次中的几个重量（千克），多 → 少。
    pub common_weights_kg: Vec<f64>,
    /// 截至时间窗结束的全部历史里的纪录。
    pub records: ExerciseRecords,
}

/// 一场里的一个动作。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseSession {
    pub workout_id: String,
    pub date: String,
    pub sets: i64,
    pub reps: i64,
    /// 最高重量，和那个重量下最多做了几次。
    pub top_weight_kg: Option<f64>,
    pub top_weight_reps: Option<i32>,
    /// 最大的单组容量。
    pub best_set_volume_kg: Option<f64>,
    /// 这一场这个动作的总容量；一组重量都没录就是空。
    pub volume_kg: Option<f64>,
    /// 没录重量的组数。大于 0 时容量只是录了重量那几组的。
    pub sets_without_weight: i64,
    pub estimated_one_rep_max_kg: Option<f64>,
    /// 单组最多次数（不管重量）。
    pub max_reps: i32,
    /// 每个重量下单组最多做了几次，重 → 轻。
    pub reps_at: Vec<RepsAt>,
    /// 这一场刷新了哪些纪录（和它之前的全部历史比；第一场不算）。
    pub new_records: Vec<RecordKind>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepsAt {
    pub weight_kg: f64,
    pub reps: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordKind {
    MaxWeight,
    SetVolume,
    SessionVolume,
    OneRepMax,
    RepsAtWeight,
    MaxReps,
}

/// 一项纪录：值、是哪一场、那一组是怎么做的。并列时算最早做到的那一场。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthRecord {
    pub value: f64,
    pub workout_id: String,
    pub date: String,
    pub weight_kg: Option<f64>,
    pub reps: Option<i32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseRecords {
    /// 单次最高重量（kg）。
    pub max_weight: Option<StrengthRecord>,
    /// 最大单组容量（kg）。
    pub best_set_volume: Option<StrengthRecord>,
    /// 单场这个动作的最大总容量（kg）。
    pub best_session_volume: Option<StrengthRecord>,
    /// 估算 1RM（kg）；自重动作、次数超过 [`super::ONE_REP_MAX_REPS`] 的组不估。
    pub best_one_rep_max: Option<StrengthRecord>,
    /// 单组最多次数：只在从没录过重量的动作上给（录过重量的看每个重量下的次数）。
    pub max_reps: Option<StrengthRecord>,
    /// 每个重量下的最多次数，重 → 轻。
    pub reps_at_weight: Vec<StrengthRecord>,
}

/// 一周（周一起）。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthWeek {
    pub week_start: String,
    pub week_end: String,
    /// 时间窗只盖住了这一周的一部分（开头那周，或还没过完的这周）。
    pub partial: bool,
    pub sessions: i64,
    /// 其中没有逐组记录的几场：下面的组数和容量不含它们。
    pub sessions_without_sets: i64,
    pub muscles: Vec<MuscleWeek>,
    /// 生理负荷：这一周力量训练的手表训练负荷之和，和它来自几场。一场都没有就是空。
    pub training_load: Option<f64>,
    pub training_load_sessions: i64,
}

/// 一周里的一个肌群。组数和容量只算它当主练的组；当辅助的另计，只用来展示参与度。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MuscleWeek {
    pub muscle_group: String,
    pub sets: i64,
    pub volume_kg: Option<f64>,
    pub sets_without_weight: i64,
    pub secondary_sets: i64,
}
