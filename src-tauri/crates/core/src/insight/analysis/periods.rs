//! 两段时间对比：`a` 是要看的那段，`b` 是拿来比的那段。
//!
//! - 运动的次数、时长、距离、训练负荷是一段里的合计，两段长短不同就按每周比；
//! - 睡眠、恢复、活动是「有数据的那几天」的平均，缺的天不当 0；
//! - 两边都有足够的数据才给变化，不够就写明为什么。

use super::*;
use crate::insight::suggest::{DURATION_S, EFFECTIVE_TYPE};
use std::collections::BTreeSet;

/// 默认各比多少天。
pub const DEFAULT_DAYS: u32 = 28;
/// 有值的天数（或次数）不到这个比例，不给变化。
pub const MIN_COVERAGE: f64 = 0.5;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodReport {
    pub a: Period,
    pub b: Period,
    /// 本机库里有数据的第一天和最后一天。
    pub library: FactWindow,
    pub min_coverage: f64,
    pub metrics: Vec<PeriodMetric>,
    /// 按运动类型拆开的合计。
    pub sports: Vec<SportPeriods>,
    /// 两段都没有数据的指标。
    pub no_data: Vec<&'static str>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Period {
    pub start_date: String,
    pub end_date: String,
    pub days: i64,
}

impl From<DayRange> for Period {
    fn from(range: DayRange) -> Self {
        Period {
            start_date: range.start.to_string(),
            end_date: range.end.to_string(),
            days: range.days(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Aggregation {
    /// 合计；比的是每周多少。
    Sum,
    /// 有数据的那几天的平均。
    MeanOfDaysWithData,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodMetric {
    pub metric: &'static str,
    pub unit: &'static str,
    pub aggregation: Aggregation,
    pub a: PeriodValue,
    pub b: PeriodValue,
    /// a − b（合计类是每周的差）。
    pub change: Option<f64>,
    pub change_percent: Option<f64>,
    /// 没给变化的原因：`no_data` / `low_coverage` / `outside_library`。
    pub reason: Option<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodValue {
    pub value: Option<f64>,
    /// 只有合计类有。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub per_week: Option<f64>,
    pub source: FactSource,
    pub window: FactWindow,
    pub coverage: FactCoverage,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SportPeriods {
    pub workout_type: String,
    pub a: SportTotals,
    pub b: SportTotals,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SportTotals {
    pub sessions: i64,
    pub duration_s: Option<i64>,
    pub distance_m: Option<f64>,
}

/// 按天的指标从哪儿取。
#[derive(Clone, Copy)]
enum DaySource {
    Daily,
    Samples,
    SleepScore,
    SleepMinutes,
    DeepMinutes,
}

impl DaySource {
    fn table(self) -> &'static str {
        match self {
            DaySource::Daily => "daily_metrics",
            DaySource::Samples => "metric_samples",
            DaySource::SleepScore | DaySource::SleepMinutes | DaySource::DeepMinutes => {
                "sleep_sessions"
            }
        }
    }
}

const DAY_METRICS: [(&str, &str, DaySource); 13] = [
    ("sleep_duration", "min", DaySource::SleepMinutes),
    ("deep_sleep", "min", DaySource::DeepMinutes),
    ("sleep_score", "score", DaySource::SleepScore),
    ("resting_hr", "bpm", DaySource::Daily),
    ("sleep_hrv", "ms", DaySource::Daily),
    ("hrv", "ms", DaySource::Samples),
    ("hrv_rmssd", "ms", DaySource::Samples),
    ("readiness", "score", DaySource::Daily),
    ("stress", "score", DaySource::Daily),
    ("steps", "steps", DaySource::Daily),
    ("active_minutes", "min", DaySource::Daily),
    ("active_calories", "kcal", DaySource::Daily),
    ("vo2max", "ml/kg/min", DaySource::Daily),
];

/// 两段日期哪里不对。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeProblem {
    /// 开始晚于结束，或者还没到。
    Invalid,
    /// 长过 [`MAX_DAYS`]。
    TooLong,
    /// 两段重叠。
    Overlap,
}

/// 定下两段：`a` 不给就是到昨天为止的 `days` 天（今天还没过完），`b` 不给就是紧挨在 `a` 前面的同样长的一段。
pub fn resolve_ranges(
    a: Option<DayRange>,
    b: Option<DayRange>,
    days: u32,
    today: NaiveDate,
) -> std::result::Result<(DayRange, DayRange), RangeProblem> {
    let a = a.unwrap_or_else(|| DayRange::ending(saturating_days_before(today, 1), days));
    let b = b.unwrap_or_else(|| {
        let end = saturating_days_before(a.start, 1);
        DayRange {
            start: saturating_days_before(end, (a.end - a.start).num_days()),
            end,
        }
    });
    for range in [a, b] {
        if range.start > range.end || range.end > today {
            return Err(RangeProblem::Invalid);
        }
        if range.days() > i64::from(MAX_DAYS) {
            return Err(RangeProblem::TooLong);
        }
    }
    if a.start <= b.end && b.start <= a.end {
        return Err(RangeProblem::Overlap);
    }
    Ok((a, b))
}

struct PeriodWorkout {
    workout_type: String,
    provider: String,
    duration_s: Option<i64>,
    distance_m: Option<f64>,
    training_load: Option<f64>,
}

impl Database {
    pub fn compare_periods(&self, a: DayRange, b: DayRange) -> Result<PeriodReport> {
        let (earliest, latest) = self.coverage_day_bounds()?;
        let inside = |range: DayRange| {
            let [start, end] = range.texts();
            earliest.as_ref().is_some_and(|day| *day <= start)
                && latest.as_ref().is_some_and(|day| *day >= end)
        };
        let covered = inside(a) && inside(b);
        let (runs_a, runs_b) = (self.period_workouts(a)?, self.period_workouts(b)?);
        let mut metrics = workout_metrics((a, &runs_a), (b, &runs_b), covered);
        for (metric, unit, source) in DAY_METRICS {
            let sides = (
                self.day_value(metric, source, a)?,
                self.day_value(metric, source, b)?,
            );
            metrics.push(day_metric(metric, unit, sides.0, sides.1));
        }
        let no_data: Vec<&'static str> = metrics
            .iter()
            .filter(|m| m.a.value.is_none() && m.b.value.is_none())
            .map(|m| m.metric)
            .collect();
        metrics.retain(|m| !no_data.contains(&m.metric));
        Ok(PeriodReport {
            a: a.into(),
            b: b.into(),
            library: FactWindow {
                start_date: earliest,
                end_date: latest,
            },
            min_coverage: MIN_COVERAGE,
            metrics,
            sports: sports(&runs_a, &runs_b),
            no_data,
        })
    }

    fn period_workouts(&self, range: DayRange) -> Result<Vec<PeriodWorkout>> {
        let mut statement = self.conn.prepare(&format!(
            "SELECT {EFFECTIVE_TYPE}, provider, {DURATION_S}, distance_meters, training_load
               FROM workouts_visible
              WHERE date(start_time, 'localtime') BETWEEN ?1 AND ?2"
        ))?;
        let rows = statement.query_map(range.texts(), |row| {
            Ok(PeriodWorkout {
                workout_type: row.get(0)?,
                provider: row.get(1)?,
                duration_s: row.get::<_, Option<i64>>(2)?.filter(|s| *s > 0),
                distance_m: row.get::<_, Option<f64>>(3)?.filter(|m| *m > 0.0),
                training_load: row.get::<_, Option<f64>>(4)?.filter(|load| *load > 0.0),
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    fn day_value(&self, metric: &str, source: DaySource, range: DayRange) -> Result<PeriodValue> {
        let [start, end] = range.texts();
        let nights = || self.main_nights(range.start, range.end);
        let points = match source {
            DaySource::Daily => self.daily_metric_points(metric, None, &start, &end)?,
            DaySource::Samples => self.sample_metric_points(metric, &start, &end)?,
            DaySource::SleepScore => self.sleep_score_points(&start, &end)?,
            DaySource::SleepMinutes | DaySource::DeepMinutes => Vec::new(),
        };
        let values: Vec<f64> = match source {
            DaySource::SleepMinutes => nights()?.into_iter().map(|night| night.1).collect(),
            DaySource::DeepMinutes => nights()?.into_iter().filter_map(|night| night.2).collect(),
            _ => points.into_iter().map(|point| point.value).collect(),
        };
        Ok(PeriodValue {
            value: mean(&values).map(round1),
            per_week: None,
            source: FactSource {
                table: source.table(),
                channels: self.day_channels(metric, source, range)?,
            },
            window: range.into(),
            coverage: FactCoverage {
                have: values.len() as i64,
                total: range.days(),
                unit: "days",
            },
        })
    }

    /// 各渠道各有几天。
    fn day_channels(
        &self,
        metric: &str,
        source: DaySource,
        range: DayRange,
    ) -> Result<BTreeMap<&'static str, i64>> {
        let sleep = |has: &str| {
            format!(
                "SELECT DISTINCT provider, date(end_time, 'localtime') FROM sleep_sessions_shown
                  WHERE ?1 <> '' AND {has}
                    AND date(end_time, 'localtime') BETWEEN ?2 AND ?3"
            )
        };
        let sql = match source {
            DaySource::Daily => "SELECT DISTINCT provider, date FROM daily_metrics
                  WHERE metric = ?1 AND date BETWEEN ?2 AND ?3"
                .to_string(),
            DaySource::Samples => {
                "SELECT DISTINCT provider, date(timestamp, 'localtime') FROM metric_samples
                  WHERE metric = ?1 AND date(timestamp, 'localtime') BETWEEN ?2 AND ?3"
                    .to_string()
            }
            DaySource::SleepScore => sleep("score IS NOT NULL"),
            DaySource::SleepMinutes => sleep("duration_minutes > 0"),
            DaySource::DeepMinutes => sleep("deep_minutes IS NOT NULL"),
        };
        let [start, end] = range.texts();
        let mut statement = self.conn.prepare(&sql)?;
        let rows = statement.query_map([metric, start.as_str(), end.as_str()], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        // 高级数据不止一个 provider 名：同一天只算一次。
        let mut days: BTreeSet<(&'static str, String)> = BTreeSet::new();
        for row in rows {
            let (provider, day) = row?;
            days.insert((channel(&provider), day));
        }
        let mut out = BTreeMap::new();
        for (channel, _) in days {
            *out.entry(channel).or_default() += 1;
        }
        Ok(out)
    }
}

type Read = fn(&PeriodWorkout) -> Option<f64>;

/// 一段里某一项的合计。「练了 0 次」是事实；没有一次带距离，距离就是没有，不是 0。
fn sum_value(range: DayRange, runs: &[PeriodWorkout], metric: &str, read: Read) -> PeriodValue {
    let have: Vec<&PeriodWorkout> = runs.iter().filter(|w| read(w).is_some()).collect();
    let sum: f64 = have.iter().filter_map(|w| read(w)).sum();
    let value = (metric == "workouts" || !have.is_empty()).then_some(sum);
    PeriodValue {
        value: value.map(round1),
        per_week: value.map(|v| round1(v * 7.0 / range.days() as f64)),
        source: FactSource {
            table: "workouts",
            channels: count_channels(have.iter().map(|w| w.provider.as_str())),
        },
        window: range.into(),
        coverage: FactCoverage {
            have: have.len() as i64,
            total: runs.len() as i64,
            unit: "workouts",
        },
    }
}

fn workout_metrics(
    a: (DayRange, &[PeriodWorkout]),
    b: (DayRange, &[PeriodWorkout]),
    covered: bool,
) -> Vec<PeriodMetric> {
    let reads: [(&'static str, &'static str, Read); 4] = [
        ("workouts", "count", |_| Some(1.0)),
        ("workout_duration", "s", |w| w.duration_s.map(|s| s as f64)),
        ("workout_distance", "m", |w| w.distance_m),
        ("training_load", "load", |w| w.training_load),
    ];
    reads
        .into_iter()
        .map(|(metric, unit, read)| {
            let (a, b) = (
                sum_value(a.0, a.1, metric, read),
                sum_value(b.0, b.1, metric, read),
            );
            // 距离只看带距离的那几次：一半是力量训练，不等于距离缺了一半。
            let ample = metric == "workout_distance" || (enough(&a) && enough(&b));
            let reason = if !covered {
                Some("outside_library")
            } else if a.value.is_none() || b.value.is_none() {
                Some("no_data")
            } else {
                (!ample).then_some("low_coverage")
            };
            compared(metric, unit, Aggregation::Sum, a, b, reason)
        })
        .collect()
}

fn day_metric(
    metric: &'static str,
    unit: &'static str,
    a: PeriodValue,
    b: PeriodValue,
) -> PeriodMetric {
    let reason = if a.value.is_none() || b.value.is_none() {
        Some("no_data")
    } else {
        (!enough(&a) || !enough(&b)).then_some("low_coverage")
    };
    compared(metric, unit, Aggregation::MeanOfDaysWithData, a, b, reason)
}

fn enough(value: &PeriodValue) -> bool {
    value.coverage.have as f64 >= value.coverage.total as f64 * MIN_COVERAGE
}

fn compared(
    metric: &'static str,
    unit: &'static str,
    aggregation: Aggregation,
    a: PeriodValue,
    b: PeriodValue,
    reason: Option<&'static str>,
) -> PeriodMetric {
    let basis = |side: &PeriodValue| side.per_week.or(side.value);
    let pair = basis(&a).zip(basis(&b)).filter(|_| reason.is_none());
    PeriodMetric {
        metric,
        unit,
        aggregation,
        change: pair.map(|(now, then)| round1(now - then)),
        change_percent: pair
            .filter(|(_, then)| *then != 0.0)
            .map(|(now, then)| round1((now - then) / then * 100.0)),
        a,
        b,
        reason,
    }
}

fn sports(a: &[PeriodWorkout], b: &[PeriodWorkout]) -> Vec<SportPeriods> {
    let mut out: BTreeMap<&str, (SportTotals, SportTotals)> = BTreeMap::new();
    for (runs, is_a) in [(a, true), (b, false)] {
        for workout in runs {
            let sides = out.entry(&workout.workout_type).or_default();
            let totals = if is_a { &mut sides.0 } else { &mut sides.1 };
            totals.sessions += 1;
            if let Some(seconds) = workout.duration_s {
                *totals.duration_s.get_or_insert(0) += seconds;
            }
            if let Some(meters) = workout.distance_m {
                let sum = totals.distance_m.get_or_insert(0.0);
                *sum = round1(*sum + meters);
            }
        }
    }
    let mut list: Vec<SportPeriods> = out
        .into_iter()
        .map(|(workout_type, (a, b))| SportPeriods {
            workout_type: workout_type.to_string(),
            a,
            b,
        })
        .collect();
    list.sort_by_key(|sport| -(sport.a.sessions + sport.b.sessions));
    list
}
