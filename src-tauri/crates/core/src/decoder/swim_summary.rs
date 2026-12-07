//! 泳池游泳的整场汇总：从运动历史摘要（`/v1/sport/run/history.json` 的一项）读出。
//!
//! 逐趟明细在 `workout_detail::pool`；这里只收整场的数。字段含义拿真实泳池记录核过：
//! 各泳姿距离（`freestyle_length` + `breast_stroke_length`）加起来等于总距离；
//! `avg_pace` / `max_pace` 是秒每米（500 m 用时 1205 s → 2.41），`max_pace` 是最快那一趟；
//! `avg_stroke_speed` 是每秒划水次数。
//!
//! 没核过的不收：水温（泳池记录里是 0，不是读数）、`number_of_break`（是 -1）、
//! 3 / 6 号泳姿编号（没见过真实样本）。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// Zepp 的泳池游泳类型编号。
const POOL_SWIM_TYPE: i32 = 14;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct SwimSummary {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pool_length_m: Option<f64>,
    /// `freestyle` / `breaststroke` / `medley`（混合，多种泳姿）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub main_stroke: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lengths: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strokes: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swolf: Option<i32>,
    /// 每分钟划水次数。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_rate_spm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance_per_stroke_m: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_pace_s_per_100m: Option<f64>,
    /// 最快一趟的配速。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub best_pace_s_per_100m: Option<f64>,
    /// 各泳姿游了多少米；没游的泳姿不写。
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub distance_by_stroke_m: BTreeMap<String, f64>,
}

fn number(object: &Map<String, Value>, key: &str) -> Option<f64> {
    match object.get(key)? {
        Value::Number(n) => n.as_f64(),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        _ => None,
    }
    .filter(|value| value.is_finite())
}

fn round(value: f64, digits: i32) -> f64 {
    let scale = 10f64.powi(digits);
    (value * scale).round() / scale
}

fn main_stroke(code: f64) -> Option<&'static str> {
    match code.round() as i64 {
        1 => Some("breaststroke"),
        2 => Some("freestyle"),
        4 => Some("medley"),
        _ => None,
    }
}

/// 历史摘要的一项是泳池游泳时给出汇总；别的运动、或者一个数都没有时是 `None`。
pub fn history_swim_summary(
    object: &Map<String, Value>,
    zepp_type: Option<i32>,
) -> Option<SwimSummary> {
    let pool_length_m = number(object, "swim_pool_length").filter(|v| *v > 0.0 && *v <= 100.0);
    let lengths = number(object, "total_trips")
        .filter(|v| *v > 0.0)
        .map(|v| v.round() as i32);
    if zepp_type != Some(POOL_SWIM_TYPE) && (pool_length_m.is_none() || lengths.is_none()) {
        return None;
    }
    let mut distance_by_stroke_m = BTreeMap::new();
    for (field, stroke) in [
        ("freestyle_length", "freestyle"),
        ("breast_stroke_length", "breaststroke"),
    ] {
        if let Some(metres) = number(object, field).filter(|v| *v > 0.0) {
            distance_by_stroke_m.insert(stroke.to_owned(), round(metres, 1));
        }
    }
    let pace = |key: &str| {
        number(object, key)
            .filter(|v| *v > 0.0 && *v < 15.0)
            .map(|v| round(v * 100.0, 1))
    };
    let summary = SwimSummary {
        pool_length_m: pool_length_m.map(|v| round(v, 1)),
        main_stroke: number(object, "swim_style")
            .and_then(main_stroke)
            .map(str::to_owned),
        lengths,
        strokes: number(object, "total_strokes")
            .filter(|v| *v > 0.0)
            .map(|v| v.round() as i32),
        swolf: number(object, "swolf")
            .filter(|v| *v > 0.0 && *v < 500.0)
            .map(|v| v.round() as i32),
        stroke_rate_spm: number(object, "avg_stroke_speed")
            .filter(|v| *v > 0.0 && *v < 5.0)
            .map(|v| round(v * 60.0, 0)),
        distance_per_stroke_m: number(object, "avg_distance_per_stroke")
            .filter(|v| *v > 0.0 && *v < 10.0)
            .map(|v| round(v, 2)),
        avg_pace_s_per_100m: pace("avg_pace"),
        best_pace_s_per_100m: pace("max_pace"),
        distance_by_stroke_m,
    };
    (summary != SwimSummary::default()).then_some(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn object(value: Value) -> Map<String, Value> {
        value.as_object().cloned().expect("对象")
    }

    #[test]
    fn pool_summary_reads_strokes_pace_and_split_by_stroke() {
        // 形状照真实泳池记录，数值是虚构的。
        let item = object(json!({
            "type": 14, "dis": 500.0, "run_time": 1205,
            "swim_pool_length": 25, "swim_style": 4, "swolf": 75,
            "total_strokes": 306, "total_trips": 20,
            "avg_distance_per_stroke": 1.63, "avg_stroke_speed": 0.25,
            "avg_pace": 2.41, "max_pace": 1.08,
            "freestyle_length": 275, "breast_stroke_length": 225,
            "avg_temperature": 0.0, "number_of_break": -1
        }));
        let summary = history_swim_summary(&item, Some(14)).expect("泳池游泳有汇总");
        assert_eq!(summary.pool_length_m, Some(25.0));
        assert_eq!(summary.main_stroke.as_deref(), Some("medley"));
        assert_eq!(summary.lengths, Some(20));
        assert_eq!(summary.strokes, Some(306));
        assert_eq!(summary.swolf, Some(75));
        assert_eq!(summary.stroke_rate_spm, Some(15.0));
        assert_eq!(summary.avg_pace_s_per_100m, Some(241.0));
        assert_eq!(summary.best_pace_s_per_100m, Some(108.0));
        let total: f64 = summary.distance_by_stroke_m.values().sum();
        assert_eq!(total, 500.0, "各泳姿距离之和等于总距离");
    }

    #[test]
    fn other_workouts_with_swim_sentinels_have_no_summary() {
        // 每一项历史摘要都带这些字段，不游泳时是哨兵值。
        let item = object(json!({
            "type": 6, "swim_pool_length": 0, "swim_style": -1, "swolf": -1,
            "total_strokes": -1, "total_trips": -1, "freestyle_length": 0,
            "avg_pace": "0.394267", "max_pace": 0.081, "avg_stroke_speed": -1.0
        }));
        assert_eq!(history_swim_summary(&item, Some(6)), None);
    }
}
