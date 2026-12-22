//! 年度回顾：一年的运动、地点、作息汇成几张牌。只读、全在本机算。
//!
//! 只用真实数据，缺了就是 `None`，界面不出那一项，不拿 0 顶：
//!
//! - 日期、几点出门都按本机时区的本地时间；今年没过完就算到今天；
//! - 时长优先用手表记的「运动中」时间，没有才用开始到结束；超过 48 小时的当作坏记录，不计时长；
//! - 地图是要拿去分享的，所以**不给经纬度**：起点只归到约 3° 的粗格里（一格几百公里），
//!   「几个地方」在这里数好再给出去。

use crate::models::error::Result;
use crate::models::RouteShape;
use crate::storage::Database;
use chrono::{Datelike, Local, NaiveDate};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

const MAX_WORKOUT_SECONDS: i64 = 48 * 3600;
/// 相距这么近的起点算同一个地方：一座城市里换几个公园跑，还是一个地方。
const SAME_PLACE_KM: f64 = 25.0;
/// 地图粗格的边长（度），和界面点阵地图的格子一样大。
pub const MAP_CELL_DEGREES: f64 = 3.0;
/// 地点那张牌上最多铺这么多条路线。
const ROUTE_SHAPES: usize = 48;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecapWorkout {
    pub workout_id: String,
    pub date: String,
    pub kind: String,
    pub distance_m: Option<f64>,
    pub seconds: Option<i64>,
    pub ascent_m: Option<f64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecapKind {
    pub kind: String,
    pub count: u32,
    pub seconds: i64,
    pub distance_m: f64,
    /// 这一类里距离最长的一次。
    pub longest: Option<RecapWorkout>,
}

/// 有运动的一天：上色用那天练得最久的一种。
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecapDay {
    pub date: String,
    pub kind: String,
    pub count: u32,
    pub seconds: i64,
}

/// 点阵地图的一格：`column` 从 180°W 往东数，`row` 从 90°N 往南数。
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecapCell {
    pub column: u32,
    pub row: u32,
    pub count: u32,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct RecapPlaces {
    pub tracks: u32,
    pub places: u32,
    pub cells: Vec<RecapCell>,
    /// 路线的轮廓（没有方位、没有比例），长的在前。
    pub shapes: Vec<RouteShape>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecapBestDay {
    pub date: String,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct YearRecap {
    pub year: i32,
    /// 今年还没过完：`to` 是今天，不是 12 月 31 日。
    pub in_progress: bool,
    pub from: String,
    pub to: String,
    pub data_days: u32,
    pub workouts: u32,
    pub active_days: u32,
    pub seconds: i64,
    pub distance_m: Option<f64>,
    pub ascent_m: Option<f64>,
    pub calories: Option<i64>,
    /// 次数多的在前。
    pub kinds: Vec<RecapKind>,
    pub days: Vec<RecapDay>,
    pub places: RecapPlaces,
    pub longest_time: Option<RecapWorkout>,
    pub most_ascent: Option<RecapWorkout>,
    pub steps_total: Option<i64>,
    pub best_steps: Option<RecapBestDay>,
    pub sleep_avg_minutes: Option<f64>,
    pub sleep_nights: u32,
    pub resting_hr_avg: Option<f64>,
    /// 每个钟点开始了几次运动，下标 0–23。
    pub start_hours: [u32; 24],
}

/// 纯函数的输入：一次运动。
#[derive(Debug, Clone)]
struct Source {
    workout: RecapWorkout,
    hour: Option<usize>,
    calories: Option<i64>,
}

fn day(value: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
}

fn distance_km(a: (f64, f64), b: (f64, f64)) -> f64 {
    let (lat1, lat2) = (a.0.to_radians(), b.0.to_radians());
    let half = |from: f64, to: f64| ((to - from) / 2.0).sin().powi(2);
    let h = half(lat1, lat2) + lat1.cos() * lat2.cos() * half(a.1.to_radians(), b.1.to_radians());
    2.0 * 6371.0 * h.sqrt().min(1.0).asin()
}

/// 起点们 → 几个地方。先到的当圆心，后来的落在 25 公里内就算同一处。
fn count_places(starts: &[(f64, f64)]) -> u32 {
    let mut centers: Vec<(f64, f64)> = Vec::new();
    for start in starts {
        if !centers
            .iter()
            .any(|center| distance_km(*center, *start) <= SAME_PLACE_KM)
        {
            centers.push(*start);
        }
    }
    centers.len() as u32
}

fn map_cells(starts: &[(f64, f64)]) -> Vec<RecapCell> {
    let columns = (360.0 / MAP_CELL_DEGREES) as u32;
    let rows = (180.0 / MAP_CELL_DEGREES) as u32;
    let mut cells: BTreeMap<(u32, u32), u32> = BTreeMap::new();
    for (lat, lon) in starts {
        let column = (((lon + 180.0) / MAP_CELL_DEGREES) as u32).min(columns - 1);
        let row = (((90.0 - lat) / MAP_CELL_DEGREES) as u32).min(rows - 1);
        *cells.entry((row, column)).or_default() += 1;
    }
    cells
        .into_iter()
        .map(|((row, column), count)| RecapCell { column, row, count })
        .collect()
}

/// `candidate` 比 `best` 大就换上；并列留早的。
fn keep_longest(
    best: &mut Option<RecapWorkout>,
    candidate: &RecapWorkout,
    value: impl Fn(&RecapWorkout) -> Option<f64>,
) {
    let Some(next) = value(candidate).filter(|v| *v > 0.0) else {
        return;
    };
    if best.as_ref().and_then(&value).is_none_or(|now| next > now) {
        *best = Some(candidate.clone());
    }
}

/// 有一项真读数才给合计；一项都没有是 `None`。
fn total(values: impl Iterator<Item = f64>) -> Option<f64> {
    values.fold(None, |sum, value| Some(sum.unwrap_or(0.0) + value))
}

/// 只装运动那一半；地点、步数、睡眠由调用方填。
fn summarize(year: i32, today: NaiveDate, sources: &[Source]) -> YearRecap {
    let in_progress = year >= today.year();
    let mut kinds: BTreeMap<String, RecapKind> = BTreeMap::new();
    let mut days: BTreeMap<String, BTreeMap<String, (u32, i64)>> = BTreeMap::new();
    let (mut longest_time, mut most_ascent) = (None, None);
    let mut start_hours = [0u32; 24];
    for source in sources {
        let workout = &source.workout;
        let seconds = workout.seconds.unwrap_or(0);
        let kind = kinds
            .entry(workout.kind.clone())
            .or_insert_with(|| RecapKind {
                kind: workout.kind.clone(),
                count: 0,
                seconds: 0,
                distance_m: 0.0,
                longest: None,
            });
        kind.count += 1;
        kind.seconds += seconds;
        kind.distance_m += workout.distance_m.unwrap_or(0.0);
        keep_longest(&mut kind.longest, workout, |w| w.distance_m);
        let slot = days
            .entry(workout.date.clone())
            .or_default()
            .entry(workout.kind.clone())
            .or_default();
        slot.0 += 1;
        slot.1 += seconds;
        keep_longest(&mut longest_time, workout, |w| w.seconds.map(|s| s as f64));
        keep_longest(&mut most_ascent, workout, |w| w.ascent_m);
        if let Some(hour) = source.hour.filter(|hour| *hour < 24) {
            start_hours[hour] += 1;
        }
    }
    let mut kinds: Vec<RecapKind> = kinds.into_values().collect();
    kinds.sort_by(|a, b| b.count.cmp(&a.count).then(b.seconds.cmp(&a.seconds)));
    let days: Vec<RecapDay> = days
        .into_iter()
        .map(|(date, kinds)| {
            let count = kinds.values().map(|(count, _)| count).sum();
            let seconds = kinds.values().map(|(_, seconds)| seconds).sum();
            let kind = kinds
                .into_iter()
                .max_by(|a, b| a.1 .1.cmp(&b.1 .1).then(b.0.cmp(&a.0)))
                .map(|(kind, _)| kind)
                .unwrap_or_default();
            RecapDay {
                date,
                kind,
                count,
                seconds,
            }
        })
        .collect();
    YearRecap {
        year,
        in_progress,
        from: format!("{year}-01-01"),
        to: if in_progress {
            today.to_string()
        } else {
            format!("{year}-12-31")
        },
        data_days: 0,
        workouts: sources.len() as u32,
        active_days: days.len() as u32,
        seconds: kinds.iter().map(|kind| kind.seconds).sum(),
        distance_m: total(sources.iter().filter_map(|s| s.workout.distance_m)),
        ascent_m: total(sources.iter().filter_map(|s| s.workout.ascent_m)),
        calories: total(sources.iter().filter_map(|s| s.calories.map(|c| c as f64)))
            .map(|c| c as i64),
        kinds,
        days,
        places: RecapPlaces::default(),
        longest_time,
        most_ascent,
        steps_total: None,
        best_steps: None,
        sleep_avg_minutes: None,
        sleep_nights: 0,
        resting_hr_avg: None,
        start_hours,
    }
}

impl Database {
    /// `year` 那一年的回顾；那一年一天数据都没有就是 `None`。
    pub fn year_recap(&self, year: i32) -> Result<Option<YearRecap>> {
        self.year_recap_on(year, Local::now().date_naive())
    }

    fn year_recap_on(&self, year: i32, today: NaiveDate) -> Result<Option<YearRecap>> {
        if year > today.year() || !(1970..=9999).contains(&year) {
            return Ok(None);
        }
        let from = format!("{year}-01-01");
        let to = if year == today.year() {
            today.to_string()
        } else {
            format!("{year}-12-31")
        };
        let sources = self.recap_workouts(&from, &to)?;
        let mut recap = summarize(year, today, &sources);

        let mut covered: HashSet<String> = recap.days.iter().map(|d| d.date.clone()).collect();
        let mut statement = self.conn.prepare(
            "SELECT DISTINCT date FROM daily_metrics WHERE date BETWEEN ?1 AND ?2
             UNION SELECT DISTINCT date(end_time, 'localtime') FROM sleep_sessions_shown
                    WHERE date(end_time, 'localtime') BETWEEN ?1 AND ?2",
        )?;
        for date in statement.query_map(params![from, to], |row| row.get::<_, String>(0))? {
            let date = date?;
            if day(&date).is_some() {
                covered.insert(date);
            }
        }
        if covered.is_empty() {
            return Ok(None);
        }
        recap.data_days = covered.len() as u32;

        let steps = self.recap_daily("steps", &from, &to)?;
        recap.steps_total = total(steps.iter().map(|(_, value)| *value)).map(|sum| sum as i64);
        recap.best_steps = steps
            .into_iter()
            .reduce(|best, next| if next.1 > best.1 { next } else { best })
            .map(|(date, value)| RecapBestDay { date, value });
        let resting = self.recap_daily("resting_hr", &from, &to)?;
        recap.resting_hr_avg =
            total(resting.iter().map(|(_, value)| *value)).map(|sum| sum / resting.len() as f64);
        // 每晚取最长一段（主睡眠），小睡不把平均拉低。
        (recap.sleep_avg_minutes, recap.sleep_nights) = self.conn.query_row(
            "SELECT AVG(minutes), COUNT(*) FROM (
                SELECT MAX(duration_minutes) AS minutes FROM sleep_sessions_shown
                 WHERE duration_minutes > 0 AND date(end_time, 'localtime') BETWEEN ?1 AND ?2
                 GROUP BY date(end_time, 'localtime'))",
            params![from, to],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        recap.places = self.recap_places(&sources)?;
        Ok(Some(recap))
    }

    fn recap_workouts(&self, from: &str, to: &str) -> Result<Vec<Source>> {
        let mut statement = self.conn.prepare(
            "SELECT workout_id, date(start_time, 'localtime') AS day,
                    COALESCE(workout_type_override, workout_type), distance_meters,
                    CAST(ROUND((julianday(end_time) - julianday(start_time)) * 86400) AS INTEGER),
                    moving_seconds, elevation_gain_m, calories,
                    CAST(strftime('%H', start_time, 'localtime') AS INTEGER)
               FROM workouts_visible WHERE day BETWEEN ?1 AND ?2 ORDER BY start_time",
        )?;
        let rows = statement.query_map(params![from, to], |row| {
            let elapsed: Option<i64> = row.get(4)?;
            let moving: Option<i64> = row.get(5)?;
            let real = |s: &i64| *s > 0 && *s <= MAX_WORKOUT_SECONDS;
            let elapsed = elapsed.filter(real);
            Ok(Source {
                workout: RecapWorkout {
                    workout_id: row.get(0)?,
                    date: row.get(1)?,
                    kind: row.get(2)?,
                    distance_m: row
                        .get::<_, Option<f64>>(3)?
                        .filter(|m| m.is_finite() && *m > 0.0),
                    // 「运动中」不可能比开始到结束还长：长出来的那种是坏值。
                    seconds: moving
                        .filter(real)
                        .filter(|m| elapsed.is_none_or(|e| *m <= e))
                        .or(elapsed),
                    ascent_m: row
                        .get::<_, Option<f64>>(6)?
                        .filter(|m| m.is_finite() && *m > 0.0),
                },
                calories: row.get::<_, Option<i64>>(7)?.filter(|c| *c > 0),
                hour: row
                    .get::<_, Option<i64>>(8)?
                    .and_then(|hour| usize::try_from(hour).ok()),
            })
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// 每天一个值：合并值优先，没有才取最大——和首页卡、图表同一条规则。
    fn recap_daily(&self, metric: &str, from: &str, to: &str) -> Result<Vec<(String, f64)>> {
        let mut statement = self.conn.prepare(
            "SELECT date, COALESCE(MAX(CASE WHEN source_scope = 'user_fused' THEN value END), MAX(value))
               FROM daily_metrics
              WHERE metric = ?1 AND value > 0 AND date BETWEEN ?2 AND ?3
              GROUP BY date ORDER BY date",
        )?;
        let rows = statement.query_map(params![metric, from, to], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    fn recap_places(&self, sources: &[Source]) -> Result<RecapPlaces> {
        let mut first_point = self.conn.prepare(
            "SELECT latitude, longitude FROM route_points_shown
              WHERE workout_id = ?1 AND (latitude <> 0 OR longitude <> 0)
                AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
              ORDER BY timestamp, id LIMIT 1",
        )?;
        let mut starts = Vec::new();
        let mut tracked: Vec<(&str, f64)> = Vec::new();
        for source in sources {
            let id = source.workout.workout_id.as_str();
            let point: Option<(f64, f64)> = first_point
                .query_row([id], |row| Ok((row.get(0)?, row.get(1)?)))
                .optional()?;
            if let Some(point) = point {
                starts.push(point);
                tracked.push((id, source.workout.distance_m.unwrap_or(0.0)));
            }
        }
        tracked.sort_by(|a, b| b.1.total_cmp(&a.1));
        let ids: Vec<String> = tracked
            .iter()
            .take(ROUTE_SHAPES)
            .map(|(id, _)| (*id).to_string())
            .collect();
        let mut shapes = self.workout_route_shapes(&ids)?;
        shapes.sort_by_key(|shape| ids.iter().position(|id| *id == shape.workout_id));
        Ok(RecapPlaces {
            tracks: starts.len() as u32,
            places: count_places(&starts),
            cells: map_cells(&starts),
            shapes,
        })
    }
}

#[cfg(test)]
mod tests;
