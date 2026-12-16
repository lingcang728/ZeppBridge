//! 泳池游泳的逐趟明细。

use super::*;
use serde_json::Map;

/// `lap` 行的种类在第 18 列：泳池里每游一趟一行。
const ROW_POOL_LENGTH: &str = "7";
/// 读到的最靠后的一列（第 53 列，每划距离）之后的列数。
const MIN_COLUMNS: usize = 54;
/// 时间轴是整秒的，行里是毫秒，两边各自取整：差到这么多秒以内算同一趟。
const LENGTH_DRIFT_SECONDS: f64 = 2.0;

/// 一趟的泳池专属读数。列的含义是拿同一次游泳在 Zepp App 里的逐趟表逐行核对出来的
/// （20 趟全中）；没核对过的列（比如疑似最大心率的第 67 列）不读。
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct PoolLength {
    /// `breaststroke` / `freestyle`；别的编号还没核对过，只给 `stroke_code`，不猜。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_count: Option<i32>,
    /// 每分钟划水次数。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_rate_spm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance_per_stroke_m: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swolf: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pace_s_per_100m: Option<f64>,
    /// 这一趟实际游的时间，不含池边休息。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub swim_ms: Option<i64>,
    /// 游完这一趟、下一趟开始之前在池边歇了多久；没歇是 0。
    /// 最后一趟之后没有记录，不写。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rest_after_seconds: Option<i64>,
}

fn stroke_name(code: i32) -> Option<&'static str> {
    match code {
        1 => Some("breaststroke"),
        2 => Some("freestyle"),
        _ => None,
    }
}

/// `pool_swim_pace`：`(秒数, 配速)` 一串，配速 0 的是池边休息。
fn parse_timeline(value: Option<&Value>) -> Option<Vec<(i64, bool)>> {
    let text = value.and_then(Value::as_str)?.trim();
    let mut timeline = Vec::new();
    for entry in text.split(';').filter(|entry| !entry.trim().is_empty()) {
        let (seconds, pace) = entry.split_once(',')?;
        let seconds = seconds.trim().parse::<i64>().ok()?;
        let pace = pace.trim().parse::<f64>().ok()?;
        if !(0..=MAX_ACTIVITY_SECONDS).contains(&seconds) || !pace.is_finite() || pace < 0.0 {
            return None;
        }
        timeline.push((seconds, pace > 0.0));
    }
    (!timeline.is_empty()).then_some(timeline)
}

/// 泳池的逐趟。
///
/// 泳池场次的 `lap` 里混着两种行：一趟一行（第 18 列 = 7，编号 0、1、2…），按距离自动
/// 计圈又各一行（= 5，编号另起）。[`parse_laps`] 要求编号连续，遇到这种就整场不要，
/// 于是有的场次一趟都没有。行里的累计秒也不能拿来定位：同一圈里的几趟写的是同一个数，
/// 还会比运动的总时长长——每趟从哪秒到哪秒只能看 `pool_swim_pace`。
///
/// 两边对不上（趟数不同、某一趟的时长差得多、超出运动总时长）就返回空，由调用方照旧
/// 当普通的圈读。
pub(super) fn parse_pool_lengths(
    data: &Map<String, Value>,
    start: DateTime<Utc>,
    duration_seconds: i64,
) -> Vec<WorkoutLap> {
    try_parse(data, start, duration_seconds).unwrap_or_default()
}

fn try_parse(
    data: &Map<String, Value>,
    start: DateTime<Utc>,
    duration_seconds: i64,
) -> Option<Vec<WorkoutLap>> {
    let timeline = parse_timeline(data.get("pool_swim_pace"))?;
    let text = data.get("lap").and_then(Value::as_str)?.trim();
    let rows: Vec<Vec<&str>> = text
        .split(';')
        .filter(|row| !row.is_empty())
        .map(|row| row.split(',').map(str::trim).collect::<Vec<_>>())
        .filter(|columns| columns.get(18) == Some(&ROW_POOL_LENGTH))
        .collect();
    if rows.is_empty() || rows.len() != timeline.iter().filter(|(_, swim)| *swim).count() {
        return None;
    }

    let mut laps: Vec<WorkoutLap> = Vec::with_capacity(rows.len());
    let mut rows = rows.into_iter();
    let mut cursor = 0i64;
    for (seconds, swimming) in timeline {
        let from = cursor;
        cursor += seconds;
        if !swimming {
            if let Some(pool) = laps.last_mut().and_then(|lap| lap.pool.as_mut()) {
                pool.rest_after_seconds =
                    Some(pool.rest_after_seconds.unwrap_or_default() + seconds);
            }
            continue;
        }
        let columns = rows.next()?;
        if columns.len() < MIN_COLUMNS || columns[0].parse::<usize>().ok()? != laps.len() {
            return None;
        }
        let distance_m = columns[2].parse::<f64>().ok()?;
        let heart_rate = columns[4].parse::<i32>().ok()?;
        let swim_ms = columns[43].parse::<i64>().ok()?;
        if !distance_m.is_finite()
            || distance_m <= 0.0
            || !(0..=250).contains(&heart_rate)
            || swim_ms <= 0
            || (swim_ms as f64 / 1000.0 - seconds as f64).abs() > LENGTH_DRIFT_SECONDS
            || cursor > duration_seconds + LENGTH_DRIFT_SECONDS as i64
        {
            return None;
        }
        // 没歇就接着游的两趟之间写 0；真歇了的由上面那条分支累加。
        if let Some(pool) = laps.last_mut().and_then(|lap| lap.pool.as_mut()) {
            pool.rest_after_seconds.get_or_insert(0);
        }
        let positive = |column: usize| {
            columns[column]
                .parse::<f64>()
                .ok()
                .filter(|value| value.is_finite() && *value > 0.0)
        };
        let count = |column: usize| columns[column].parse::<i32>().ok().filter(|v| *v > 0);
        let stroke_code = count(26);
        laps.push(WorkoutLap {
            index: laps.len() as i32 + 1,
            start_time: add_seconds(start, from)?,
            end_time: add_seconds(start, cursor)?,
            distance_m,
            duration_seconds: seconds,
            avg_hr: (heart_rate > 0).then_some(heart_rate),
            max_hr: None,
            pool: Some(PoolLength {
                stroke: stroke_code.and_then(stroke_name).map(str::to_owned),
                stroke_code,
                stroke_count: count(13),
                stroke_rate_spm: positive(12).map(|per_second| (per_second * 60.0).round()),
                distance_per_stroke_m: positive(53),
                swolf: count(14),
                pace_s_per_100m: positive(9).map(|per_metre| (per_metre * 1000.0).round() / 10.0),
                swim_ms: Some(swim_ms),
                rest_after_seconds: None,
            }),
            stats: None,
        });
    }
    // 最后一趟后面那截「休息」是等着按结束，不是组间歇。
    if let Some(pool) = laps.last_mut().and_then(|lap| lap.pool.as_mut()) {
        pool.rest_after_seconds = None;
    }
    Some(laps)
}
