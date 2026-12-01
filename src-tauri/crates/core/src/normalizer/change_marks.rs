//! 运动列表里「这一场在云端改过没有」的信号。
use super::*;

/// 列表里一场运动的修改时间。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkoutChangeMark {
    pub workout_id: String,
    pub start: DateTime<Utc>,
    /// 列表项的 `updateTime`（毫秒），只拿来比相等。
    pub updated: i64,
}

impl Normalizer {
    /// 只认 `updateTime` 这一个字段。列表项里带着编辑前副本（`originSummary`）的运动，
    /// `updateTime` 都晚于 `createTime`；没动过的运动，同一场在相隔几十天的多次列表响应里
    /// 它一直不变。列表里没有逐组重量，只改重量时别的字段看不出来。没有这个字段的项不给信号。
    pub fn workout_change_marks(raw: &Value) -> Vec<WorkoutChangeMark> {
        let Ok(items) = extract_items(raw) else {
            return Vec::new();
        };
        items
            .into_iter()
            .filter_map(|item| {
                let object = item_object(item)?;
                let updated = first_number(object, &["updateTime"])? as i64;
                if updated <= 0 {
                    return None;
                }
                let start =
                    first_value(object, &["start_time", "startTime", "beginTime", "trackid"])
                        .and_then(parse_timestamp)?;
                let workout_id = first_string(
                    object,
                    &["workout_id", "workoutId", "trackId", "trackid", "id"],
                )?;
                Some(WorkoutChangeMark {
                    workout_id,
                    start,
                    updated,
                })
            })
            .collect()
    }
}
