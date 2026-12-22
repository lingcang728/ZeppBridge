//! 分析型查询：力量进步、同路线对比、心率区间周分布、两段时间对比。MCP 和命令行读的是同一份。
//!
//! 全部确定性、只读本机库。每一项指标都写明四样：来源（哪张表、官方 / 高级 / 导入各多少）、单位、
//! 时间窗、覆盖（该有几个、实际有几个）。没有的写 `null`，不补零、不估。

use super::*;
use std::collections::BTreeMap;

pub mod body_age;
pub mod periods;
pub mod route;
pub mod strength;
pub mod zones;

#[cfg(test)]
mod tests;

/// 最长的时间窗（十年）。
pub const MAX_DAYS: u32 = 3650;

/// 一段本地日，首尾都含。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DayRange {
    pub start: NaiveDate,
    pub end: NaiveDate,
}

impl DayRange {
    /// 到 `end` 为止的 `days` 天。
    pub fn ending(end: NaiveDate, days: u32) -> Self {
        DayRange {
            start: saturating_days_before(end, i64::from(days.clamp(1, MAX_DAYS)) - 1),
            end,
        }
    }

    pub fn days(&self) -> i64 {
        (self.end - self.start).num_days() + 1
    }

    fn texts(&self) -> [String; 2] {
        [self.start.to_string(), self.end.to_string()]
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactWindow {
    /// 空 = 从有记录的第一天起。
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

impl From<DayRange> for FactWindow {
    fn from(range: DayRange) -> Self {
        FactWindow {
            start_date: Some(range.start.to_string()),
            end_date: Some(range.end.to_string()),
        }
    }
}

/// 来源：哪张表，以及各渠道各有多少条（`official` 官方、`advanced` 高级、`imported` 导入）。
/// 条数的单位同 `coverage.unit`。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactSource {
    pub table: &'static str,
    pub channels: BTreeMap<&'static str, i64>,
}

/// 覆盖：一共该有 `total` 个 `unit`，有值的是 `have` 个。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FactCoverage {
    pub have: i64,
    pub total: i64,
    pub unit: &'static str,
}

/// 一项指标的身份：名字、单位、来源、时间窗、覆盖。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricFacts {
    pub metric: &'static str,
    pub unit: &'static str,
    pub source: FactSource,
    pub window: FactWindow,
    pub coverage: FactCoverage,
}

/// 库里的 `provider` 归到哪个渠道。
pub(crate) fn channel(provider: &str) -> &'static str {
    if provider == crate::official::fetch::PROVIDER {
        "official"
    } else if provider == "imported" {
        "imported"
    } else {
        "advanced"
    }
}

/// 运动类型归到哪个大类，规则同 `src/lib/cards/hands/sport.ts`。归不进这几类的是 `None`。
pub fn sport_of(workout_type: &str) -> Option<&'static str> {
    let sport = match workout_type.trim().to_lowercase().as_str() {
        "run" | "running" | "outdoor_run" | "indoor_run" | "trail_run" | "trail_running"
        | "treadmill" => "run",
        "ride" | "cycling" | "outdoor_cycling" | "indoor_cycling" | "road_cycling"
        | "mountain_biking" | "e_bike" | "spinning" | "bmx" => "ride",
        "swim" | "swimming" | "pool_swimming" | "open_water_swimming" | "finswimming" => "swim",
        "hiking" | "walking" | "indoor_walking" | "race_walking" | "rucking" | "dog_walking"
        | "mountaineering" => "hike",
        "strength"
        | "weight_training"
        | "functional_training"
        | "core_training"
        | "hiit"
        | "indoor_fitness"
        | "cross_training"
        | "free_training"
        | "crossfit"
        | "battle_rope"
        | "wall_ball"
        | "horizontal_bar"
        | "parallel_bars"
        | "gymnastics" => "strength",
        "yoga" | "pilates" | "stretching" | "flexibility" | "tai_chi" => "mobility",
        _ => return None,
    };
    Some(sport)
}

/// 按渠道数一数。
fn count_channels<'a>(providers: impl IntoIterator<Item = &'a str>) -> BTreeMap<&'static str, i64> {
    let mut out = BTreeMap::new();
    for provider in providers {
        *out.entry(channel(provider)).or_default() += 1;
    }
    out
}

fn median_of(mut values: Vec<f64>) -> Option<f64> {
    values.retain(|value| value.is_finite());
    values.sort_by(f64::total_cmp);
    let n = values.len();
    match n {
        0 => None,
        _ if n % 2 == 1 => Some(values[n / 2]),
        _ => Some((values[n / 2 - 1] + values[n / 2]) / 2.0),
    }
}
