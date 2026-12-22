//! 年龄魔方的分析出口：六面、缺什么、每项读数的来源和覆盖，血检年龄单独一项。算法在 [`crate::insight::body_age`]。

use super::*;
use crate::insight::body_age::{BodyAgeReport, Factor};
use crate::storage::body_age::BloodTest;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyAgeAnswer {
    #[serde(flatten)]
    pub report: BodyAgeReport,
    pub metrics: Vec<MetricFacts>,
    /// 最近一次血检。和上面的估算是两种方法，不要相加、也不要取平均。
    pub blood_test: Option<BloodTest>,
}

impl Database {
    pub fn body_age_answer(&self, today: NaiveDate) -> Result<BodyAgeAnswer> {
        let mut report = self.body_age_report(today)?;
        // 出生年月只用来算年龄，算完就不必再交出去；曲线是画图用的。
        report.settings.birth_month = None;
        for factor in &mut report.factors {
            factor.curve.clear();
        }
        let window = DayRange {
            start: report.window_start,
            end: report.window_end,
        };
        let mut metrics = Vec::new();
        for factor in &report.factors {
            let (metric, unit, table, source) = match factor.factor {
                Factor::Sleep => (
                    "sleep_duration",
                    "h",
                    "sleep_sessions",
                    "SELECT provider, COUNT(*) FROM sleep_sessions_shown
                      WHERE date(end_time, 'localtime') BETWEEN ?1 AND ?2 GROUP BY 1",
                ),
                Factor::Steps => ("steps", "steps", "daily_metrics", DAILY_CHANNELS),
                Factor::Aerobic => (
                    "pai_medium_zone_minutes",
                    "min",
                    "daily_metrics",
                    DAILY_CHANNELS,
                ),
                Factor::Strength => (
                    "strength_minutes",
                    "min",
                    "workouts",
                    "SELECT provider, COUNT(*) FROM workouts_visible
                      WHERE (COALESCE(workout_type_override, workout_type) = 'strength'
                             OR zepp_type = 52)
                        AND date(start_time, 'localtime') BETWEEN ?1 AND ?2 GROUP BY 1",
                ),
                Factor::Vo2max => ("vo2max", "ml/kg/min", "daily_metrics", DAILY_CHANNELS),
                Factor::RestingHr => ("resting_hr", "bpm", "daily_metrics", DAILY_CHANNELS),
            };
            let [start, end] = window.texts();
            let mut statement = self.conn.prepare(source)?;
            let count = |row: &rusqlite::Row| {
                Ok((
                    row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                    row.get::<_, i64>(1)?,
                ))
            };
            let rows = if source == DAILY_CHANNELS {
                statement.query_map([&start, &end, metric], count)?
            } else {
                statement.query_map([&start, &end], count)?
            };
            let mut channels = BTreeMap::new();
            for row in rows {
                let (provider, days) = row?;
                *channels.entry(channel(&provider)).or_default() += days;
            }
            metrics.push(MetricFacts {
                metric,
                unit,
                source: FactSource { table, channels },
                window: window.into(),
                coverage: FactCoverage {
                    have: i64::from(factor.days_used),
                    total: window.days(),
                    unit: "days",
                },
            });
        }
        Ok(BodyAgeAnswer {
            report,
            metrics,
            blood_test: self.blood_tests()?.into_iter().next(),
        })
    }
}

const DAILY_CHANNELS: &str = "SELECT provider, COUNT(DISTINCT date) FROM daily_metrics
  WHERE date BETWEEN ?1 AND ?2 AND metric = ?3 GROUP BY 1";
