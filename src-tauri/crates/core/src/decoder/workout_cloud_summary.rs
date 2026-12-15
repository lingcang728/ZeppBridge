//! 运动历史摘要（`/v1/sport/run/history.json` 的一项）里一直有、以前没收的几样。
//!
//! 只收含义核过的，全部对着本机真实库（634 场运动）和公开的解析代码对过：
//! - 功率：跑步只填 `average_power`（`avg_power` 整个不出现），`max_power` 两种运动都有；
//!   没测到是 -1。
//! - 上下坡：`distance_ascend` / `climb_dis_descend` 是米，`climb_dis_ascend_time` /
//!   `climb_dis_descend_time` 是秒。`totalClimbDistance` 是 `distance_ascend` 的厘米副本
//!   （78 509 对 785），不重复收。没测到是 -1。
//! - `course_title`：从训练课程开始的运动，课程的名字。
//! - `pb`：这一场破的个人纪录，嵌在字符串里的 JSON。键带运动前缀和单位：`run_5_km`、
//!   `ride_longest_time` 是秒，`ride_furthest_km` 是公里，`climb_most_up_m` 是米。原样保留。
//! - `extDevDataList`：这一场连着的外接设备（比如当心率源的 Helio Strap），只留名字，
//!   不留设备地址。
//!
//! 没收、等核对的：`weatherInfo`（六个数，编码没核过）、`averageRTPC` 一组（含义没核过）、
//! `target_type` / `target_value`（类型编号没核过）、`lactateThresholdUpdateFlag`（3 / 7 的含义没核过）。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct WorkoutCloudSummary {
    /// 整场平均功率，瓦。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_power_w: Option<f64>,
    /// 整场最大功率，瓦。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_power_w: Option<f64>,
    /// 上坡路段的距离，米。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uphill_distance_m: Option<f64>,
    /// 上坡路段的用时，秒。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uphill_seconds: Option<i64>,
    /// 下坡路段的距离，米。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub downhill_distance_m: Option<f64>,
    /// 下坡路段的用时，秒。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub downhill_seconds: Option<i64>,
    /// 训练课程的名字（从课程开始的运动才有）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub course_title: Option<String>,
    /// 这一场破的个人纪录，键原样保留（单位见键名：`_km`/`_mi` 结尾的距离项是用时秒，
    /// `furthest_km` 是公里，`longest_time` 是秒，`_m` 是米）。
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub personal_records: BTreeMap<String, f64>,
    /// 这一场连着的外接设备名字。
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub external_sensors: Vec<String>,
}

fn number(object: &Map<String, Value>, key: &str) -> Option<f64> {
    match object.get(key)? {
        Value::Number(value) => value.as_f64(),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
    .filter(|value: &f64| value.is_finite())
}

fn positive(object: &Map<String, Value>, key: &str) -> Option<f64> {
    number(object, key).filter(|value| *value > 0.0)
}

/// 字段要么是对象 / 数组本身，要么是装着 JSON 的字符串。
fn embedded(object: &Map<String, Value>, key: &str) -> Option<Value> {
    match object.get(key)? {
        Value::String(text) if !text.trim().is_empty() => serde_json::from_str(text).ok(),
        Value::String(_) | Value::Null => None,
        other => Some(other.clone()),
    }
}

/// 从一项历史摘要读出来；一样都没有就是 `None`。
pub fn history_cloud_summary(object: &Map<String, Value>) -> Option<WorkoutCloudSummary> {
    let mut personal_records = BTreeMap::new();
    if let Some(Value::Object(records)) = embedded(object, "pb") {
        for (key, value) in records {
            let value = match value {
                Value::Number(number) => number.as_f64(),
                Value::String(text) => text.trim().parse().ok(),
                _ => None,
            };
            if let Some(value) = value.filter(|value| value.is_finite() && *value > 0.0) {
                personal_records.insert(key, value);
            }
        }
    }
    let mut external_sensors: Vec<String> = Vec::new();
    if let Some(Value::Array(devices)) = embedded(object, "extDevDataList") {
        for device in devices {
            let name = device
                .get("deviceName")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|name| !name.is_empty());
            if let Some(name) = name {
                if !external_sensors.iter().any(|known| known == name) {
                    external_sensors.push(name.to_owned());
                }
            }
        }
    }
    let summary = WorkoutCloudSummary {
        avg_power_w: positive(object, "average_power").or_else(|| positive(object, "avg_power")),
        max_power_w: positive(object, "max_power"),
        uphill_distance_m: positive(object, "distance_ascend"),
        uphill_seconds: positive(object, "climb_dis_ascend_time").map(|value| value as i64),
        downhill_distance_m: positive(object, "climb_dis_descend"),
        downhill_seconds: positive(object, "climb_dis_descend_time").map(|value| value as i64),
        course_title: object
            .get("course_title")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|title| !title.is_empty())
            .map(str::to_owned),
        personal_records,
        external_sensors,
    };
    (summary != WorkoutCloudSummary::default()).then_some(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn object(value: Value) -> Map<String, Value> {
        value.as_object().cloned().unwrap()
    }

    /// 数值是虚构的，形状照真实摘要：嵌套 JSON 是字符串，没测到是 -1。
    #[test]
    fn reads_power_climb_course_records_and_sensors() {
        let summary = history_cloud_summary(&object(json!({
            "average_power": 210.0, "avg_power": -1.0, "max_power": 280.0,
            "distance_ascend": 120, "climb_dis_ascend_time": 95,
            "climb_dis_descend": 110, "climb_dis_descend_time": 70,
            "totalClimbDistance": 12000,
            "course_title": " 间歇跑 ",
            "pb": "{\"run_5_km\":1500,\"ride_furthest_km\":40.5}",
            "extDevDataList": "[{\"deviceID\":6,\"deviceName\":\"Heart Strap\",\"deviceAddress\":\"AABBCC\"}]"
        })))
        .unwrap();
        assert_eq!(summary.avg_power_w, Some(210.0));
        assert_eq!(summary.max_power_w, Some(280.0));
        assert_eq!(summary.uphill_distance_m, Some(120.0));
        assert_eq!(summary.uphill_seconds, Some(95));
        assert_eq!(summary.downhill_distance_m, Some(110.0));
        assert_eq!(summary.downhill_seconds, Some(70));
        assert_eq!(summary.course_title.as_deref(), Some("间歇跑"));
        assert_eq!(summary.personal_records.get("run_5_km"), Some(&1500.0));
        assert_eq!(
            summary.personal_records.get("ride_furthest_km"),
            Some(&40.5)
        );
        assert_eq!(summary.external_sensors, vec!["Heart Strap".to_owned()]);
        let encoded = serde_json::to_string(&summary).unwrap();
        assert!(!encoded.contains("AABBCC"), "设备地址不能存");
    }

    #[test]
    fn sentinels_and_empty_strings_are_nothing() {
        assert_eq!(
            history_cloud_summary(&object(json!({
                "average_power": -1.0, "max_power": -1.0,
                "distance_ascend": -1, "climb_dis_ascend_time": -1,
                "climb_dis_descend": -1, "climb_dis_descend_time": -1,
                "course_title": "", "pb": "", "extDevDataList": ""
            }))),
            None
        );
    }
}
