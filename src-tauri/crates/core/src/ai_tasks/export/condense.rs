//! 交给 AI 的长范围：远的日子按周 / 月汇总，近的日子保留逐条。
//!
//! 只看窗口有多长，不看数据有多少：同一个范围每次给出的粒度一样。窗口超过
//! [`AI_TASK_WEEKLY_OVER_DAYS`] 天按周、超过 [`AI_TASK_MONTHLY_OVER_DAYS`] 天按月；每个窗口的
//! 最后 [`AI_TASK_DETAIL_DAYS`] 天照旧逐条。用户一天天挑出来的日子不汇总。
//!
//! 文档里写一节 `aggregation`（粒度、原因、逐条从哪天起），读的人知道哪些是汇总值。

use super::*;
use crate::contract::{AI_TASK_DETAIL_DAYS, AI_TASK_MONTHLY_OVER_DAYS, AI_TASK_WEEKLY_OVER_DAYS};
use chrono::{Datelike, Duration};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Granularity {
    Week,
    Month,
}

impl Granularity {
    fn label(self) -> &'static str {
        match self {
            Self::Week => "week",
            Self::Month => "month",
        }
    }

    /// 这一天所在的那一段：`(名字, 第一天, 最后一天)`。周从周一起，名字用 ISO 周。
    fn period(self, date: NaiveDate) -> (String, NaiveDate, NaiveDate) {
        match self {
            Self::Week => {
                let start = date - Duration::days(i64::from(date.weekday().num_days_from_monday()));
                let week = date.iso_week();
                (
                    format!("{}-W{:02}", week.year(), week.week()),
                    start,
                    start + Duration::days(6),
                )
            }
            Self::Month => {
                let start = date.with_day(1).unwrap_or(date);
                let next = if start.month() == 12 {
                    NaiveDate::from_ymd_opt(start.year() + 1, 1, 1)
                } else {
                    NaiveDate::from_ymd_opt(start.year(), start.month() + 1, 1)
                };
                let end = next.map_or(start, |next| next - Duration::days(1));
                (format!("{}-{:02}", start.year(), start.month()), start, end)
            }
        }
    }
}

pub(super) struct CondensePlan {
    granularity: Granularity,
    window_days: i64,
    /// 每个窗口保留逐条的那一截。
    detailed: Vec<(NaiveDate, NaiveDate)>,
}

impl CondensePlan {
    /// 一个类别的窗口都不长、或是一天天挑的日子：返回 `None`，照旧逐条。
    pub(super) fn of(gathers: &[WindowGather]) -> Option<Self> {
        if gathers.iter().any(|gather| gather.picked.is_some()) {
            return None;
        }
        let window_days = gathers
            .iter()
            .map(|gather| (gather.end - gather.start).num_days() + 1)
            .max()?;
        let granularity = if window_days > AI_TASK_MONTHLY_OVER_DAYS {
            Granularity::Month
        } else if window_days > AI_TASK_WEEKLY_OVER_DAYS {
            Granularity::Week
        } else {
            return None;
        };
        let mut detailed: Vec<(NaiveDate, NaiveDate)> = gathers
            .iter()
            .map(|gather| {
                let from = gather.end - Duration::days(AI_TASK_DETAIL_DAYS - 1);
                (from, gather.end)
            })
            .collect();
        detailed.sort();
        detailed.dedup();
        Some(Self {
            granularity,
            window_days,
            detailed,
        })
    }

    pub(super) fn keeps(&self, date: &str) -> bool {
        // 读不懂的日期不敢往哪一段里归，原样留着。
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_or(true, |date| {
            self.detailed
                .iter()
                .any(|(start, end)| (*start..=*end).contains(&date))
        })
    }

    /// 文档里的一行：这个类别按什么粒度、为什么、哪几段还是逐条。
    pub(super) fn describe(&self, category: AiTaskCategory) -> Value {
        let ranges: Vec<Value> = self
            .detailed
            .iter()
            .map(|(start, end)| json!({ "start_date": start.to_string(), "end_date": end.to_string() }))
            .collect();
        json!({
            "category": category,
            "granularity": self.granularity.label(),
            "window_days": self.window_days,
            "detailed_ranges": ranges,
            "reason": format!(
                "The selected range is {} days long. To keep this package readable, days outside the detailed ranges are summarised per {}; \
                 the last {AI_TASK_DETAIL_DAYS} days of each range stay day by day. Periods are computed from the daily records: \
                 days without data are left out, not counted as zero.",
                self.window_days,
                self.granularity.label(),
            ),
        })
    }

    pub(super) fn periods(&self) -> Periods {
        Periods {
            granularity: self.granularity,
            periods: BTreeMap::new(),
        }
    }

    /// 饮食逐条 → 近的留着，远的按段汇总（每个有记录的日子先合计，再取各天的平均）。
    pub(super) fn food(&self, entries: Vec<crate::models::FoodEntry>) -> (Vec<Value>, Vec<Value>) {
        let mut kept = Vec::new();
        let mut older: BTreeMap<NaiveDate, (String, NaiveDate, FoodAcc)> = BTreeMap::new();
        for entry in entries {
            match NaiveDate::parse_from_str(&entry.date, "%Y-%m-%d") {
                Ok(date) if !self.keeps(&entry.date) => {
                    let (label, start, end) = self.granularity.period(date);
                    let acc = &mut older
                        .entry(start)
                        .or_insert_with(|| (label, end, FoodAcc::default()))
                        .2;
                    acc.entries += 1;
                    let day = acc.days.entry(entry.date).or_default();
                    for (nutrient, value) in entry.nutrients {
                        *day.entry(nutrient).or_default() += value;
                    }
                }
                _ => kept.push(serde_json::to_value(entry).unwrap_or(Value::Null)),
            }
        }
        let periods = older
            .into_iter()
            .map(|(start, (label, end, acc))| {
                let mut nutrients: BTreeMap<String, Numbers> = BTreeMap::new();
                for day in acc.days.values() {
                    for (name, value) in day {
                        nutrients.entry(name.clone()).or_default().push(*value);
                    }
                }
                let nutrients: Vec<Value> = nutrients
                    .into_iter()
                    .map(|(name, numbers)| numbers.describe(json!({ "nutrient": name })))
                    .collect();
                json!({
                    "period": label,
                    "start_date": start.to_string(),
                    "end_date": end.to_string(),
                    "days_with_data": acc.days.len(),
                    "entries": acc.entries,
                    "daily_nutrients": nutrients,
                })
            })
            .collect();
        (kept, periods)
    }

    /// 计划对照：近的留逐天，远的按段数各种结论。
    pub(super) fn adherence(&self, rows: Vec<(String, String, Value)>) -> (Vec<Value>, Vec<Value>) {
        let mut kept = Vec::new();
        let mut older: BTreeMap<NaiveDate, (String, NaiveDate, BTreeMap<String, usize>)> =
            BTreeMap::new();
        for (date, verdict, row) in rows {
            match NaiveDate::parse_from_str(&date, "%Y-%m-%d") {
                Ok(day) if !self.keeps(&date) => {
                    let (label, start, end) = self.granularity.period(day);
                    let counts = &mut older
                        .entry(start)
                        .or_insert_with(|| (label, end, BTreeMap::new()))
                        .2;
                    *counts.entry(verdict).or_default() += 1;
                }
                _ => kept.push(row),
            }
        }
        let periods = older
            .into_iter()
            .map(|(start, (label, end, counts))| {
                json!({
                    "period": label,
                    "start_date": start.to_string(),
                    "end_date": end.to_string(),
                    "verdicts": counts,
                })
            })
            .collect();
        (kept, periods)
    }
}

#[derive(Default)]
struct FoodAcc {
    entries: usize,
    days: BTreeMap<String, BTreeMap<String, f64>>,
}

/// 一列数的平均 / 最低 / 最高 / 个数 / 合计。
#[derive(Default, Clone)]
struct Numbers {
    sum: f64,
    min: Option<f64>,
    max: Option<f64>,
    count: usize,
}

impl Numbers {
    fn push(&mut self, value: f64) {
        self.sum += value;
        self.count += 1;
        self.low(value);
        self.high(value);
    }

    fn low(&mut self, value: f64) {
        self.min = Some(self.min.map_or(value, |now| now.min(value)));
    }

    fn high(&mut self, value: f64) {
        self.max = Some(self.max.map_or(value, |now| now.max(value)));
    }

    fn mean(&self) -> f64 {
        round2(self.sum / self.count.max(1) as f64)
    }

    fn describe(&self, mut base: Value) -> Value {
        base["mean"] = json!(self.mean());
        base["min"] = json!(self.min.map(round2));
        base["max"] = json!(self.max.map(round2));
        base["days"] = json!(self.count);
        base
    }
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// 一个类别里被汇总的那些天，按段攒。
pub(super) struct Periods {
    granularity: Granularity,
    periods: BTreeMap<NaiveDate, (String, NaiveDate, PeriodAcc)>,
}

#[derive(Default)]
struct PeriodAcc {
    days: BTreeSet<String>,
    /// 指标名 → (单位, 数)。
    metrics: BTreeMap<String, (String, Numbers)>,
    sleeps: usize,
    sleep_fields: BTreeMap<&'static str, Numbers>,
    /// 运动类型 → 汇总。
    workouts: BTreeMap<String, WorkoutAcc>,
}

#[derive(Default)]
struct WorkoutAcc {
    count: usize,
    totals: BTreeMap<&'static str, Numbers>,
    heart: Numbers,
}

const SLEEP_FIELDS: [&str; 9] = [
    "score",
    "duration_minutes",
    "deep_minutes",
    "light_minutes",
    "rem_minutes",
    "awake_minutes",
    "wake_count",
    "sleep_avg_hr",
    "sleep_hr_minutes",
];
const WORKOUT_TOTALS: [&str; 4] = [
    "distance_meters",
    "moving_seconds",
    "calories",
    "training_load",
];

impl Periods {
    /// 收下一天。日期读不懂时返回 `false`（调用方照旧放逐条）。
    pub(super) fn add(
        &mut self,
        date: &str,
        metrics: &[Value],
        sleeps: &[Value],
        workouts: &[Value],
    ) -> bool {
        let Ok(day) = NaiveDate::parse_from_str(date, "%Y-%m-%d") else {
            return false;
        };
        let (label, start, end) = self.granularity.period(day);
        let acc = &mut self
            .periods
            .entry(start)
            .or_insert_with(|| (label, end, PeriodAcc::default()))
            .2;
        acc.days.insert(date.to_owned());
        for metric in metrics {
            let (Some(name), Some(value)) = (metric["metric"].as_str(), metric["value"].as_f64())
            else {
                continue;
            };
            let unit = metric["unit"].as_str().unwrap_or_default().to_owned();
            let numbers = &mut acc
                .metrics
                .entry(name.to_owned())
                .or_insert_with(|| (unit, Numbers::default()))
                .1;
            numbers.push(value);
            // 逐条里带了当天的最低 / 最高：段的极值取它们，不取日均值的极值。
            if let Some(min) = metric["min"].as_f64() {
                numbers.low(min);
            }
            if let Some(max) = metric["max"].as_f64() {
                numbers.high(max);
            }
        }
        for sleep in sleeps {
            acc.sleeps += 1;
            for field in SLEEP_FIELDS {
                if let Some(value) = sleep[field].as_f64() {
                    acc.sleep_fields.entry(field).or_default().push(value);
                }
            }
        }
        for workout in workouts {
            let kind = workout["workout_type"].as_str().unwrap_or("unknown");
            let acc = acc.workouts.entry(kind.to_owned()).or_default();
            acc.count += 1;
            for field in WORKOUT_TOTALS {
                if let Some(value) = workout[field].as_f64() {
                    acc.totals.entry(field).or_default().push(value);
                }
            }
            if let Some(value) = workout["avg_hr"].as_f64() {
                acc.heart.push(value);
            }
            if let Some(value) = workout["max_hr"].as_f64() {
                acc.heart.high(value);
            }
        }
        true
    }

    pub(super) fn into_json(self) -> Vec<Value> {
        self.periods
            .into_iter()
            .map(|(start, (label, end, acc))| {
                let mut period = Map::new();
                period.insert("period".into(), json!(label));
                period.insert("start_date".into(), json!(start.to_string()));
                period.insert("end_date".into(), json!(end.to_string()));
                period.insert("days_with_data".into(), json!(acc.days.len()));
                if !acc.metrics.is_empty() {
                    let metrics: Vec<Value> = acc
                        .metrics
                        .into_iter()
                        .map(|(name, (unit, numbers))| {
                            numbers.describe(json!({ "metric": name, "unit": unit }))
                        })
                        .collect();
                    period.insert("metrics".into(), Value::Array(metrics));
                }
                if acc.sleeps > 0 {
                    let mut sleep = Map::new();
                    sleep.insert("sessions".into(), json!(acc.sleeps));
                    for (field, numbers) in acc.sleep_fields {
                        sleep.insert(format!("{field}_mean"), json!(numbers.mean()));
                    }
                    period.insert("sleep".into(), Value::Object(sleep));
                }
                if !acc.workouts.is_empty() {
                    let workouts: Vec<Value> = acc
                        .workouts
                        .into_iter()
                        .map(|(kind, acc)| {
                            let mut row = Map::new();
                            row.insert("workout_type".into(), json!(kind));
                            row.insert("count".into(), json!(acc.count));
                            for (field, numbers) in acc.totals {
                                row.insert(format!("{field}_total"), json!(round2(numbers.sum)));
                            }
                            if acc.heart.count > 0 {
                                row.insert("avg_hr_mean".into(), json!(acc.heart.mean()));
                            }
                            if let Some(max) = acc.heart.max {
                                row.insert("max_hr_max".into(), json!(max));
                            }
                            Value::Object(row)
                        })
                        .collect();
                    period.insert("workouts".into(), Value::Array(workouts));
                }
                Value::Object(period)
            })
            .collect()
    }
}

#[cfg(test)]
#[path = "condense_tests.rs"]
mod tests;
