//! 心率区间周分布：每周在用户自己选的那套区间里各待了多久。
//!
//! 区间模型和基准只用用户在应用里选好的那一套；没选就不替用户挑，只报有哪些可选。
//! 秒数按逐点心率的个数数（一个点一秒），和训练页那张图同一个口径。

use super::*;
use crate::models::{HeartRateBasis, HeartRateZoneRow};
use chrono::Datelike;

pub const DEFAULT_DAYS: u32 = 84;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneWeeksReport {
    pub window: FactWindow,
    pub metrics: Vec<MetricFacts>,
    /// 给不出分布的原因；给得出就是空。
    pub reason: Option<&'static str>,
    pub model: Option<String>,
    pub formula: Option<String>,
    pub bases: Vec<HeartRateBasis>,
    /// 五个区，`seconds` 是整个时间窗的合计。
    pub zones: Vec<HeartRateZoneRow>,
    /// 这个库的实测基准撑得起哪几种模型。
    pub available_models: Vec<String>,
    /// 旧 → 新，只有练过的周。
    pub weeks: Vec<ZoneWeek>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneWeek {
    pub week_start: String,
    pub week_end: String,
    /// 时间窗只盖住了这一周的一部分。
    pub partial: bool,
    pub workouts: i64,
    /// 其中有逐点心率的；没有的那几次不在下面的秒数里。
    pub workouts_with_heart_rate: i64,
    /// 一到五区各多少秒；这一周一个心率点都没有就是空。
    pub zone_seconds: Option<Vec<i64>>,
    pub below_zone1_seconds: Option<i64>,
    pub above_zone5_seconds: Option<i64>,
}

struct WeekWorkout {
    week: NaiveDate,
    provider: String,
    has_heart_rate: bool,
}

fn monday(day: NaiveDate) -> NaiveDate {
    saturating_days_before(day, i64::from(day.weekday().num_days_from_monday()))
}

impl Database {
    pub fn heart_rate_zone_week_report(&self, range: DayRange) -> Result<ZoneWeeksReport> {
        // 模型、基准、区间边界从选择器那一份拿；那里的秒数按它自己的窗口算，这里不用。
        let options = self.heart_rate_zone_options(1)?;
        let chosen = options.report;
        let workouts = self.zone_workouts(range)?;
        let mut zones = chosen.as_ref().map(|r| r.zones.clone()).unwrap_or_default();
        let mut weeks: BTreeMap<NaiveDate, ZoneWeek> = BTreeMap::new();
        for workout in &workouts {
            let end = workout.week + Duration::days(6);
            let week = weeks.entry(workout.week).or_insert_with(|| ZoneWeek {
                week_start: workout.week.to_string(),
                week_end: end.to_string(),
                partial: workout.week < range.start || end > range.end,
                workouts: 0,
                workouts_with_heart_rate: 0,
                zone_seconds: None,
                below_zone1_seconds: None,
                above_zone5_seconds: None,
            });
            week.workouts += 1;
            week.workouts_with_heart_rate += i64::from(workout.has_heart_rate);
        }
        if let (Some(first), Some(last)) = (zones.first(), zones.last()) {
            let [start, end] = range.texts();
            for (day, bpm, seconds) in self.workout_heart_rate_by_day(&start, &end)? {
                let Some(week) = weeks.get_mut(&monday(day)) else {
                    continue;
                };
                let slots = week
                    .zone_seconds
                    .get_or_insert_with(|| vec![0; zones.len()]);
                let below = week.below_zone1_seconds.get_or_insert(0);
                let above = week.above_zone5_seconds.get_or_insert(0);
                if bpm < first.min_bpm {
                    *below += seconds;
                } else if bpm > last.max_bpm {
                    *above += seconds;
                } else if let Some(at) = zones
                    .iter()
                    .position(|zone| (zone.min_bpm..=zone.max_bpm).contains(&bpm))
                {
                    slots[at] += seconds;
                }
            }
        }
        for (at, zone) in zones.iter_mut().enumerate() {
            zone.seconds = weeks
                .values()
                .filter_map(|week| week.zone_seconds.as_ref())
                .map(|seconds| seconds[at])
                .sum();
        }
        let with_hr: Vec<&WeekWorkout> = workouts.iter().filter(|w| w.has_heart_rate).collect();
        let window = FactWindow::from(range);
        let metrics = vec![MetricFacts {
            metric: "heart_rate_zone_seconds",
            unit: "s",
            source: FactSource {
                table: "workout_samples",
                channels: count_channels(with_hr.iter().map(|w| w.provider.as_str())),
            },
            window: window.clone(),
            coverage: FactCoverage {
                have: with_hr.len() as i64,
                total: workouts.len() as i64,
                unit: "workouts",
            },
        }];
        let available_models: Vec<String> = options
            .models
            .into_iter()
            .filter(|model| model.available)
            .map(|model| model.id)
            .collect();
        let reason = if chosen.is_none() {
            Some(if available_models.is_empty() {
                "no_measured_basis"
            } else {
                "zone_model_not_chosen"
            })
        } else {
            with_hr.is_empty().then_some("no_heart_rate_samples")
        };
        let (model, formula, bases) = match chosen {
            Some(report) => (Some(report.model), Some(report.formula), report.bases),
            None => (None, None, Vec::new()),
        };
        Ok(ZoneWeeksReport {
            window,
            metrics,
            reason,
            model,
            formula,
            bases,
            zones,
            available_models,
            weeks: weeks.into_values().collect(),
        })
    }

    fn zone_workouts(&self, range: DayRange) -> Result<Vec<WeekWorkout>> {
        let mut statement = self.conn.prepare(
            "SELECT date(w.start_time, 'localtime') AS day, w.provider,
                    EXISTS (SELECT 1 FROM workout_samples_shown s
                             WHERE s.workout_id = w.workout_id AND s.heart_rate > 0)
               FROM workouts_visible w
              WHERE date(w.start_time, 'localtime') BETWEEN ?1 AND ?2
              ORDER BY day",
        )?;
        let rows = statement.query_map(range.texts(), |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, bool>(2)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (day, provider, has_heart_rate) = row?;
            if let Ok(day) = NaiveDate::parse_from_str(&day, "%Y-%m-%d") {
                out.push(WeekWorkout {
                    week: monday(day),
                    provider,
                    has_heart_rate,
                });
            }
        }
        Ok(out)
    }
}
