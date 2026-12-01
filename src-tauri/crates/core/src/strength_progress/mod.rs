//! 力量进步：单动作曲线、个人纪录、每周各肌群的组数与容量。
//!
//! 全部是确定性算法，输入是逐组记录（重量 × 次数），不调用模型、不联网。三样东西分开算、不混成一个分：
//!
//! - **组数**：练了几组；
//! - **容量**：`Σ 次数 × 重量`，只算次数和重量都有的组；
//! - **生理负荷**：手表给的训练负荷，只在每周那一行里单独列出，不参与前两样。
//!
//! 缺数据就说缺：没有逐组记录的那几场列在 `coverage.missing`，没录重量的组只算组数、不进容量，
//! 一律不补零。动作的本地名、归并和肌群修正只改「怎么看」，Zepp 的原始动作编号留在 `source_codes`。

mod exercise;
pub mod view;
mod week;

pub use exercise::{estimate_one_rep_max, weight_key};
pub use view::*;

use chrono::{Days, NaiveDate};
use std::collections::BTreeMap;

/// 估算 1RM 的公式（Epley）。只在 1–[`ONE_REP_MAX_REPS`] 次时算；1 次就是实际举起的重量。
pub const ONE_REP_MAX_FORMULA: &str = "Epley: 1RM = weight × (1 + reps / 30)";
/// 超过这么多次就不估：次数越多，估算离实际越远。
pub const ONE_REP_MAX_REPS: i32 = 10;
/// Zepp 的「未选动作」。它不是一个动作，只算进组数，不画曲线、不进纪录。
pub const UNASSIGNED_ACTION: i32 = 0;
/// 一个动作最多列几个「常用重量」（给「同重量下的次数」选）。
pub const COMMON_WEIGHTS: usize = 4;

/// 标准动作里的自重动作。目录给了 `selfWeightType` 以目录为准，这里是目录没拉到时用的。
const SELF_WEIGHT_CODES: [i32; 15] = [1, 2, 7, 8, 11, 15, 62, 64, 69, 71, 75, 79, 83, 97, 108];

pub fn is_self_weight(code: i32, catalog: Option<bool>) -> bool {
    catalog.unwrap_or_else(|| SELF_WEIGHT_CODES.contains(&code))
}

/// 一组。重量、次数没记就是空 / 0，不猜。
#[derive(Debug, Clone, PartialEq)]
pub struct SetFact {
    pub action_code: i32,
    pub reps: i32,
    pub weight_kg: Option<f64>,
    /// 表上录入用的单位（`kg` / `lb`），只影响怎么显示。
    pub weight_unit: String,
}

impl SetFact {
    fn weight(&self) -> Option<f64> {
        self.weight_kg.filter(|kg| kg.is_finite() && *kg > 0.0)
    }

    /// 这一组的容量：次数和重量都有才有。
    fn volume(&self) -> Option<f64> {
        self.weight()
            .filter(|_| self.reps > 0)
            .map(|kg| kg * f64::from(self.reps))
    }
}

/// 一场力量训练。`sets` 为空 = 还没有逐组记录。
#[derive(Debug, Clone, PartialEq)]
pub struct SessionFact {
    pub workout_id: String,
    /// 本地日。
    pub date: NaiveDate,
    /// 这条运动从哪条路来（`legacy` / `official` / …）。
    pub provider: String,
    pub training_load: Option<f64>,
    /// 云端汇总给的总组数；没有逐组记录时界面只能说到这里。
    pub total_sets: Option<i32>,
    pub sets: Vec<SetFact>,
}

/// 一个动作编号是什么。本地修正已经套上。
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ActionInfo {
    pub exercise_key: Option<String>,
    pub exercise_name: Option<String>,
    pub muscle_group: Option<String>,
    pub secondary_muscle_groups: Vec<String>,
    pub self_weight: bool,
    pub alias: Option<String>,
    /// 算进步时并到哪个动作编号。
    pub merge_into: Option<i32>,
    /// 肌群是用户改过的。
    pub muscle_corrected: bool,
}

/// 查的时间窗。`start` 为空 = 全部历史。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Window {
    pub start: Option<NaiveDate>,
    pub end: NaiveDate,
}

impl Window {
    /// 含今天在内的最近 `days` 天；不给就是全部历史。
    pub fn last(days: Option<u32>, today: NaiveDate) -> Self {
        Window {
            start: days.map(|days| {
                today
                    .checked_sub_days(Days::new(u64::from(days.max(1) - 1)))
                    .unwrap_or(NaiveDate::MIN)
            }),
            end: today,
        }
    }

    pub(crate) fn contains(&self, date: NaiveDate) -> bool {
        self.start.is_none_or(|start| date >= start) && date <= self.end
    }
}

pub(crate) fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// 一个动作编号归到哪个动作（套上本地归并；归并只走一层，写入时保证不成链）。
fn canonical(code: i32, actions: &BTreeMap<i32, ActionInfo>) -> i32 {
    actions
        .get(&code)
        .and_then(|info| info.merge_into)
        .unwrap_or(code)
}

/// 一组练的主、辅肌群：归并了的看归并到的那个动作，那边认不出肌群才看它自己。
fn muscles_of(code: i32, actions: &BTreeMap<i32, ActionInfo>) -> (Option<&str>, &[String]) {
    let target = actions
        .get(&canonical(code, actions))
        .filter(|info| info.muscle_group.is_some());
    match target.or_else(|| actions.get(&code)) {
        Some(info) => (
            info.muscle_group.as_deref(),
            info.secondary_muscle_groups.as_slice(),
        ),
        None => (None, &[]),
    }
}

/// 算一份力量进步。`sessions` 按时间旧 → 新，要给全部历史：纪录要和时间窗之前的比。
pub fn build(
    sessions: &[SessionFact],
    actions: &BTreeMap<i32, ActionInfo>,
    window: Window,
) -> StrengthProgress {
    StrengthProgress {
        start_date: window.start.map(|date| date.to_string()),
        end_date: window.end.to_string(),
        one_rep_max_formula: ONE_REP_MAX_FORMULA,
        one_rep_max_max_reps: ONE_REP_MAX_REPS,
        coverage: coverage(sessions, actions, window),
        exercises: exercise::exercises(sessions, actions, window),
        weeks: week::weeks(sessions, actions, window),
    }
}

fn coverage(
    sessions: &[SessionFact],
    actions: &BTreeMap<i32, ActionInfo>,
    window: Window,
) -> StrengthCoverage {
    let mut out = StrengthCoverage::default();
    for session in sessions.iter().filter(|s| window.contains(s.date)) {
        out.sessions += 1;
        *out.providers.entry(session.provider.clone()).or_default() += 1;
        out.first_date.get_or_insert(session.date.to_string());
        out.last_date = Some(session.date.to_string());
        if session.sets.is_empty() {
            out.missing.push(MissingSession {
                workout_id: session.workout_id.clone(),
                date: session.date.to_string(),
                total_sets: session.total_sets,
            });
            continue;
        }
        out.sessions_with_sets += 1;
        for set in &session.sets {
            out.sets += 1;
            out.sets_without_weight += i64::from(set.weight().is_none());
            out.sets_without_action += i64::from(set.action_code == UNASSIGNED_ACTION);
            out.sets_without_muscle += i64::from(muscles_of(set.action_code, actions).0.is_none());
        }
    }
    out.missing.reverse();
    out
}

#[cfg(test)]
mod tests;
