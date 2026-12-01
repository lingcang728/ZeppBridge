//! 力量进步的分析出口：口径全在 [`crate::strength_progress`]，这里只按动作 / 肌群挑出来，
//! 再给每项指标写上来源、单位、时间窗和覆盖。

use super::*;
use crate::strength_progress::{
    ExerciseProgress, ExerciseSession, StrengthCoverage, StrengthWeek, Window,
};

/// 默认看多少天。
pub const DEFAULT_DAYS: u32 = 84;
/// 一次默认给几个动作、最多几个。
pub const DEFAULT_EXERCISES: usize = 8;
pub const MAX_EXERCISES: usize = 50;

#[derive(Debug, Clone, Default)]
pub struct StrengthQuery {
    /// Zepp 的原始动作编号；已经归并掉的编号也认。
    pub action_code: Option<i32>,
    pub muscle_group: Option<String>,
    /// 到今天为止的多少天；0 当默认。
    pub days: u32,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StrengthReport {
    pub window: FactWindow,
    pub metrics: Vec<MetricFacts>,
    pub one_rep_max_formula: &'static str,
    pub one_rep_max_max_reps: i32,
    /// 整个时间窗的（不受动作 / 肌群筛选影响）。
    pub coverage: StrengthCoverage,
    pub total_exercises: usize,
    pub truncated: bool,
    /// 练得最多的排前面。
    pub exercises: Vec<ExerciseProgress>,
    pub weeks: Vec<StrengthWeek>,
}

impl Database {
    pub fn strength_report(
        &self,
        query: &StrengthQuery,
        today: NaiveDate,
    ) -> Result<StrengthReport> {
        let days = match query.days {
            0 => DEFAULT_DAYS,
            days => days.min(MAX_DAYS),
        };
        let progress = self.strength_progress_in(Window::last(Some(days), today))?;
        let wanted = |exercise: &ExerciseProgress| {
            query
                .action_code
                .is_none_or(|code| exercise.source_codes.contains(&code))
                && query.muscle_group.as_ref().is_none_or(|group| {
                    exercise.muscle_group.as_ref() == Some(group)
                        || exercise.secondary_muscle_groups.contains(group)
                })
        };
        let mut exercises: Vec<_> = progress.exercises.into_iter().filter(wanted).collect();
        let total_exercises = exercises.len();
        let limit = query
            .limit
            .unwrap_or(DEFAULT_EXERCISES)
            .clamp(1, MAX_EXERCISES);
        exercises.truncate(limit);
        let mut weeks = progress.weeks;
        if let Some(group) = &query.muscle_group {
            for week in &mut weeks {
                week.muscles.retain(|muscle| muscle.muscle_group == *group);
            }
        }
        let window = FactWindow {
            start_date: progress.start_date,
            end_date: Some(progress.end_date),
        };
        let metrics = strength_facts(&window, &progress.coverage, &exercises, &weeks);
        Ok(StrengthReport {
            window,
            metrics,
            one_rep_max_formula: progress.one_rep_max_formula,
            one_rep_max_max_reps: progress.one_rep_max_max_reps,
            coverage: progress.coverage,
            total_exercises,
            truncated: total_exercises > exercises.len(),
            exercises,
            weeks,
        })
    }
}

fn strength_facts(
    window: &FactWindow,
    coverage: &StrengthCoverage,
    exercises: &[ExerciseProgress],
    weeks: &[StrengthWeek],
) -> Vec<MetricFacts> {
    let mut channels = BTreeMap::new();
    for (provider, sessions) in &coverage.providers {
        *channels.entry(channel(provider)).or_default() += *sessions;
    }
    let sessions: Vec<&ExerciseSession> = exercises.iter().flat_map(|e| &e.sessions).collect();
    let per_session = |has: fn(&ExerciseSession) -> bool| FactCoverage {
        have: sessions.iter().filter(|session| has(session)).count() as i64,
        total: sessions.len() as i64,
        unit: "exercise_sessions",
    };
    let sets: i64 = sessions.iter().map(|session| session.sets).sum();
    let without_weight: i64 = sessions.iter().map(|s| s.sets_without_weight).sum();
    let weighted = FactCoverage {
        have: sets - without_weight,
        total: sets,
        unit: "sets",
    };
    let with_sets = FactCoverage {
        have: coverage.sessions_with_sets,
        total: coverage.sessions,
        unit: "sessions",
    };
    let load = FactCoverage {
        have: weeks.iter().map(|week| week.training_load_sessions).sum(),
        total: coverage.sessions,
        unit: "sessions",
    };
    const SETS: &str = "workout_strength_sets";
    [
        (
            "strength_top_weight",
            "kg",
            SETS,
            per_session(|s| s.top_weight_kg.is_some()),
        ),
        ("strength_set_volume", "kg", SETS, weighted),
        ("strength_volume", "kg", SETS, weighted),
        (
            "strength_one_rep_max",
            "kg",
            SETS,
            per_session(|s| s.estimated_one_rep_max_kg.is_some()),
        ),
        ("strength_reps", "reps", SETS, with_sets),
        ("strength_muscle_sets", "sets", SETS, with_sets),
        ("training_load", "load", "workouts", load),
    ]
    .into_iter()
    .map(|(metric, unit, table, coverage)| MetricFacts {
        metric,
        unit,
        // 渠道按场次数：一场里的每一组都来自同一个渠道。
        source: FactSource {
            table,
            channels: channels.clone(),
        },
        window: window.clone(),
        coverage,
    })
    .collect()
}
