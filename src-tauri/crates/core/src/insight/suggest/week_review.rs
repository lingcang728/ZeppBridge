//! 首页每周卡：刚过完的那一周（周一到周日）里，和本人此前 28 天相比变化最大的一件事。
//!
//! 和本地周报同一套取样与基线。只给事实码和数值，句子由界面按语言写；那一周一天数据都没有就不出，
//! 没有够用的基线时只报现状（`baseline` 为空），不编变化。用户排除的指标不参与。

use super::*;
use chrono::Datelike;

/// 参与比较的指标，以及「变了多少（百分比）才算这项指标的一步」。
///
/// 各项自己的波动差很多：静息心率变 4% 已经少见，入睡时间的离散程度变 30% 很平常。
/// 直接比百分比，规律性和次数永远排第一；先除以各自的一步再比。
const STEPS: [(&str, &str, f64); 7] = [
    ("resting_hr", "bpm", 4.0),
    ("hrv", "ms", 10.0),
    ("stress", "score", 10.0),
    ("sleep_duration", "min", 7.0),
    ("sleep_start_regularity", "min", 40.0),
    ("workout_count", "次", 35.0),
    ("training_load", "load", 25.0),
];

/// 标题说的那一件事。`baseline` 和 `delta_percent` 一起有、一起没有。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeekHeadline {
    pub metric: String,
    pub unit: String,
    pub value: f64,
    pub baseline: Option<f64>,
    pub delta_percent: Option<f64>,
    /// `higher` / `lower` / `same`；没有基线就没有。
    pub direction: Option<String>,
    /// 那一周有几天有这项数据。
    pub days: i64,
}

/// 最近一个已经过完的周的最后一天（周日）。今天是周日时那周还没完，取上周日。
pub fn last_completed_week_end(today: NaiveDate) -> NaiveDate {
    let back = match today.weekday().num_days_from_sunday() {
        0 => 7,
        n => n,
    };
    saturating_days_before(today, i64::from(back))
}

impl Database {
    pub(super) fn suggest_week_review(&self, today: NaiveDate) -> Result<Option<Suggestion>> {
        let end = last_completed_week_end(today);
        let start = saturating_days_before(end, weekly::RECENT_DAYS - 1);
        let baseline_end = saturating_days_before(start, 1);
        let baseline_start = saturating_days_before(baseline_end, weekly::BASELINE_DAYS - 1);
        let excluded = self.excluded_metrics()?;

        let mut best: Option<(f64, WeekHeadline)> = None;
        let mut plain: Option<WeekHeadline> = None;
        for (metric, unit, step) in STEPS {
            if excluded.iter().any(|item| item == metric) {
                continue;
            }
            let fact = self.weekly_fact(
                metric,
                metric,
                unit,
                start,
                end,
                baseline_start,
                baseline_end,
            )?;
            let Some(value) = fact.value else { continue };
            let headline = WeekHeadline {
                metric: metric.into(),
                unit: unit.into(),
                value,
                baseline: fact.comparison.as_ref().map(|c| c.baseline_value),
                delta_percent: fact.comparison.as_ref().map(|c| c.delta_percent),
                direction: fact.comparison.as_ref().map(|c| c.direction.clone()),
                days: fact.evidence_count,
            };
            match headline.delta_percent {
                Some(percent) => {
                    let score = percent.abs() / step;
                    if best.as_ref().is_none_or(|(top, _)| score > *top) {
                        best = Some((score, headline));
                    }
                }
                // 比不了的里面说有数的天数最多的那一项。
                None if plain.as_ref().is_none_or(|top| headline.days > top.days) => {
                    plain = Some(headline);
                }
                None => {}
            }
        }
        let Some(headline) = best.map(|(_, headline)| headline).or(plain) else {
            return Ok(None);
        };
        Ok(Some(Suggestion::WeekReview {
            key: format!("week_review:{end}"),
            week_start: start.to_string(),
            week_end: end.to_string(),
            headline,
        }))
    }
}
