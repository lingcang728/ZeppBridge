//! 同一条路线的历次对比。「同一条路线」的规则和牌桌的「同一路线」一样
//! （`src/lib/cards/hands/`）：同一大类、起终点各在 250 米内、距离差不超过 12%、轨迹对得上。
//! 只给距离、时间、心率这些读数，不给坐标。

use super::*;
use crate::insight::suggest::facts::{HandWorkout, MAX_LINE_WORKOUTS};
use crate::insight::suggest::thresholds::MIN_WORKOUT_SECONDS;
use std::collections::HashMap;

pub const END_METERS: f64 = 250.0;
pub const DISTANCE_RATIO: f64 = 0.12;
pub const TRACK_METERS: f64 = 160.0;
/// 没指定锚点时，最多看最近多少次有轨迹的运动。
const ANCHOR_SCAN: usize = 60;
/// 一条路线走过这么多次（含锚点）才值得自动挑它。
const MIN_RUNS: usize = 3;
pub const DEFAULT_DAYS: u32 = 730;
pub const DEFAULT_LIMIT: usize = 20;
/// 最多比几次（不含锚点）：锚点的轨迹也要占一个名额。
pub const MAX_LIMIT: usize = MAX_LINE_WORKOUTS - 1;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteReport {
    pub window: FactWindow,
    pub rule: RouteRule,
    /// 比不成的原因；比得成就是空。
    pub reason: Option<&'static str>,
    pub anchor: Option<RouteAttempt>,
    /// 同一条路线的其他几次，新 → 旧。
    pub attempts: Vec<RouteAttempt>,
    /// 起终点和距离都对得上、但中间走了另一条路的几次（没算进来）。
    pub different_track: usize,
    pub truncated: bool,
    pub metrics: Vec<RouteMetric>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteRule {
    pub end_meters: f64,
    pub distance_ratio: f64,
    pub track_meters: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteAttempt {
    pub workout_id: String,
    pub workout_type: String,
    pub date: String,
    pub distance_m: Option<f64>,
    pub duration_s: i64,
    pub pace_s_per_km: Option<f64>,
    pub avg_hr: Option<f64>,
    pub training_load: Option<f64>,
    pub race: bool,
    /// 和锚点的轨迹平均差多少米；锚点自己是空。
    pub track_distance_m: Option<f64>,
}

/// 一项读数：锚点、上一次、其余几次的中位数和范围。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteMetric {
    #[serde(flatten)]
    pub facts: MetricFacts,
    pub anchor: Option<f64>,
    /// 锚点之前最近的一次。
    pub previous: Option<f64>,
    pub others_median: Option<f64>,
    pub others_min: Option<f64>,
    pub others_max: Option<f64>,
}

/// 有户外路线可比的大类。
fn route_family(workout_type: &str) -> Option<&'static str> {
    sport_of(workout_type).filter(|sport| ["run", "ride", "hike"].contains(sport))
}

/// 两点间的大圆距离（米）。
fn haversine(a: [f64; 2], b: [f64; 2]) -> f64 {
    let (lat_a, lat_b) = (a[0].to_radians(), b[0].to_radians());
    let (d_lat, d_lng) = ((b[0] - a[0]).to_radians(), (b[1] - a[1]).to_radians());
    let h = (d_lat / 2.0).sin().powi(2) + lat_a.cos() * lat_b.cos() * (d_lng / 2.0).sin().powi(2);
    2.0 * 6_371_000.0 * h.sqrt().min(1.0).asin()
}

/// 两条轨迹缩略：双向「每个点到另一条最近点」的平均距离。任何一条没有点就比不了。
fn track_distance(a: &[[f64; 2]], b: &[[f64; 2]]) -> Option<f64> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let one_way = |from: &[[f64; 2]], to: &[[f64; 2]]| {
        let nearest = |p: &[f64; 2]| {
            to.iter()
                .map(|q| haversine(*p, *q))
                .fold(f64::INFINITY, f64::min)
        };
        from.iter().map(nearest).sum::<f64>() / from.len() as f64
    };
    Some((one_way(a, b) + one_way(b, a)) / 2.0)
}

fn routed(workout: &HandWorkout) -> bool {
    workout.start.is_some()
        && workout.end.is_some()
        && workout.distance_m.is_some()
        && workout.duration_s >= MIN_WORKOUT_SECONDS
        && route_family(&workout.workout_type).is_some()
}

fn same_rough(a: &HandWorkout, b: &HandWorkout) -> bool {
    let (Some(a_start), Some(a_end), Some(b_start), Some(b_end)) = (a.start, a.end, b.start, b.end)
    else {
        return false;
    };
    let (Some(a_m), Some(b_m)) = (a.distance_m, b.distance_m) else {
        return false;
    };
    route_family(&a.workout_type) == route_family(&b.workout_type)
        && (a_m - b_m).abs() / a_m <= DISTANCE_RATIO
        && haversine(a_start, b_start) <= END_METERS
        && haversine(a_end, b_end) <= END_METERS
}

fn attempt(workout: &HandWorkout, track_distance_m: Option<f64>) -> RouteAttempt {
    let km = workout.distance_m.unwrap_or(0.0) / 1000.0;
    RouteAttempt {
        workout_id: workout.workout_id.clone(),
        workout_type: workout.workout_type.clone(),
        date: workout.date.clone(),
        distance_m: workout.distance_m,
        duration_s: workout.duration_s,
        pace_s_per_km: (km > 0.0 && workout.duration_s > 0)
            .then(|| round1(workout.duration_s as f64 / km)),
        avg_hr: workout.avg_hr,
        training_load: workout.training_load.filter(|load| *load > 0.0),
        race: workout.race,
        track_distance_m: track_distance_m.map(f64::round),
    }
}

impl Database {
    /// `workout_id` 不给就自己挑：最近一次「这条路线走过至少三次」的，没有就取同路线最多的那次。
    pub fn route_comparison(
        &self,
        workout_id: Option<&str>,
        range: DayRange,
        limit: usize,
    ) -> Result<RouteReport> {
        let facts = self.hand_facts(range.end, range.days())?;
        let newest: Vec<&HandWorkout> = facts.workouts.iter().rev().filter(|w| routed(w)).collect();
        let mut report = RouteReport {
            window: range.into(),
            rule: RouteRule {
                end_meters: END_METERS,
                distance_ratio: DISTANCE_RATIO,
                track_meters: TRACK_METERS,
            },
            reason: None,
            anchor: None,
            attempts: Vec::new(),
            different_track: 0,
            truncated: false,
            metrics: Vec::new(),
        };
        let anchor = match workout_id {
            Some(id) => {
                let Some(workout) = facts.workouts.iter().find(|w| w.workout_id == id) else {
                    report.reason = Some("workout_not_found");
                    return Ok(report);
                };
                if !routed(workout) {
                    report.reason = Some("no_route");
                    report.anchor = Some(attempt(workout, None));
                    return Ok(report);
                }
                workout
            }
            None => match pick_anchor(&newest) {
                Some(workout) => workout,
                None => {
                    report.reason = Some("no_routes");
                    return Ok(report);
                }
            },
        };
        let mut group = same_route_group(anchor, &newest);
        report.truncated = group.len() > MAX_LIMIT;
        group.truncate(MAX_LIMIT);
        let ids: Vec<String> = std::iter::once(anchor)
            .chain(group.iter().copied())
            .map(|w| w.workout_id.clone())
            .collect();
        let tracks: HashMap<String, Vec<[f64; 2]>> = self
            .hand_lines(&ids)?
            .into_iter()
            .map(|line| (line.workout_id, line.route))
            .collect();
        let track = |workout: &HandWorkout| tracks.get(&workout.workout_id);
        for workout in group {
            let distance = track(anchor)
                .zip(track(workout))
                .and_then(|(a, b)| track_distance(a, b));
            if distance.is_some_and(|meters| meters > TRACK_METERS) {
                report.different_track += 1;
            } else {
                report.attempts.push(attempt(workout, distance));
            }
        }
        let limit = limit.clamp(1, MAX_LIMIT);
        report.truncated |= report.attempts.len() > limit;
        report.attempts.truncate(limit);
        if report.attempts.is_empty() {
            report.reason = Some("no_same_route");
        }
        let anchor = attempt(anchor, None);
        report.metrics = self.route_metrics(&report.window, &anchor, &report.attempts)?;
        report.anchor = Some(anchor);
        Ok(report)
    }

    fn route_metrics(
        &self,
        window: &FactWindow,
        anchor: &RouteAttempt,
        attempts: &[RouteAttempt],
    ) -> Result<Vec<RouteMetric>> {
        let mut statement = self
            .conn
            .prepare("SELECT provider FROM workouts_visible WHERE workout_id = ?1")?;
        let mut providers = Vec::new();
        for one in std::iter::once(anchor).chain(attempts) {
            providers.push(statement.query_row([&one.workout_id], |row| row.get::<_, String>(0))?);
        }
        type Read = fn(&RouteAttempt) -> Option<f64>;
        let reads: [(&'static str, &'static str, Read); 5] = [
            ("duration", "s", |a| {
                (a.duration_s > 0).then_some(a.duration_s as f64)
            }),
            ("pace", "s/km", |a| a.pace_s_per_km),
            ("avg_hr", "bpm", |a| a.avg_hr),
            ("distance", "m", |a| a.distance_m),
            ("training_load", "load", |a| a.training_load),
        ];
        // 新 → 旧，第一个比锚点早的就是上一次。
        let previous = attempts.iter().find(|a| a.date < anchor.date);
        Ok(reads
            .into_iter()
            .map(|(metric, unit, read)| {
                let others: Vec<f64> = attempts.iter().filter_map(read).collect();
                // 这一项有值的几次各来自哪个渠道。
                let have: Vec<&str> = std::iter::once(anchor)
                    .chain(attempts)
                    .zip(&providers)
                    .filter(|(one, _)| read(one).is_some())
                    .map(|(_, provider)| provider.as_str())
                    .collect();
                RouteMetric {
                    facts: MetricFacts {
                        metric,
                        unit,
                        source: FactSource {
                            table: "workouts",
                            channels: count_channels(have.iter().copied()),
                        },
                        window: window.clone(),
                        coverage: FactCoverage {
                            have: have.len() as i64,
                            total: providers.len() as i64,
                            unit: "workouts",
                        },
                    },
                    anchor: read(anchor),
                    previous: previous.and_then(read),
                    others_min: others.iter().copied().reduce(f64::min),
                    others_max: others.iter().copied().reduce(f64::max),
                    others_median: median_of(others).map(round1),
                }
            })
            .collect())
    }
}

/// 和锚点起终点、距离都对得上的其他几次，新 → 旧。
fn same_route_group<'a>(anchor: &HandWorkout, newest: &[&'a HandWorkout]) -> Vec<&'a HandWorkout> {
    newest
        .iter()
        .copied()
        .filter(|w| w.workout_id != anchor.workout_id && same_rough(anchor, w))
        .collect()
}

fn pick_anchor<'a>(newest: &[&'a HandWorkout]) -> Option<&'a HandWorkout> {
    let mut best: Option<(&HandWorkout, usize)> = None;
    for candidate in newest.iter().copied().take(ANCHOR_SCAN) {
        let found = same_route_group(candidate, newest).len();
        if found + 1 >= MIN_RUNS {
            return Some(candidate);
        }
        if found > best.map_or(0, |(_, count)| count) {
            best = Some((candidate, found));
        }
    }
    best.map(|(workout, _)| workout)
}
