//! 间歇课的快段与恢复：从手表标了段落类型的圈里挑出「快段」，配上紧跟着的那段恢复，
//! 量恢复期间心率从峰值回落了多少。详情页的「快段与恢复」卡、同一课程的历次对比和
//! 交给 AI 的数据包都用这一份结果，不在前端另算。
//!
//! 怎么认快段：段落类型是「训练」、比整场平均配速快、运动用时至少 30 秒。
//! - Zepp 有的课程把慢跑间歇也标成「训练」（乳酸阈区间跑就是快慢交替、全标训练），
//!   比整场平均慢的那些就是慢跑，不算快段；
//! - 法特莱克开头那 15 分钟轻松跑也标「训练」，同样慢于整场平均，不算；
//! - 提前结束课程时手表会把剩下的几段几秒钟收尾（几米、几秒），不到 30 秒的不算。
//!
//! 恢复：快段后面紧跟的那一段（休息、恢复，或者没算进快段的「训练」），也要至少 30 秒。
//! 回落 = 这一段里心率的最高值 − 段末心率。刚停下时心率还会往上冲几秒，所以取段内峰值，
//! 不取段首。

use crate::decoder::LapKind;
use crate::models::{WorkoutLapRow, WorkoutSeriesSample};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// 短于它的段不算快段、也不算恢复：提前结束课程时的收尾碎段。
const MIN_SEGMENT_MS: i64 = 30_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct IntervalSummary {
    pub reps: Vec<IntervalRep>,
    /// 各快段配速的平均（秒/公里），每段权重一样——和课表「每段跑多快」的说法一致。
    pub fast_pace_s_per_km: f64,
    /// 各快段平均心率的平均。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_hr_bpm: Option<f64>,
    /// 各段恢复心率回落的平均；没有一段量得出来就是 `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_drop_bpm: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct IntervalRep {
    /// 在 `laps` 里的序号（`WorkoutLapRow::index`）。
    pub lap_index: i32,
    pub distance_m: f64,
    pub moving_ms: i64,
    pub pace_s_per_km: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_hr: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery: Option<IntervalRecovery>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct IntervalRecovery {
    pub lap_index: i32,
    pub moving_ms: i64,
    pub peak_hr: i32,
    pub end_hr: i32,
    /// `peak_hr - end_hr`，不会是负数。
    pub drop_bpm: i32,
}

fn moving_ms(lap: &WorkoutLapRow) -> i64 {
    lap.stats
        .as_ref()
        .and_then(|stats| stats.moving_ms)
        .unwrap_or(lap.duration_seconds * 1000)
}

fn pace_s_per_km(lap: &WorkoutLapRow) -> Option<f64> {
    lap.stats
        .as_ref()
        .and_then(|stats| stats.pace_s_per_km)
        .or_else(|| {
            let ms = moving_ms(lap);
            (lap.distance_m > 0.0 && ms > 0).then(|| ms as f64 / lap.distance_m)
        })
        .filter(|pace| pace.is_finite() && *pace > 0.0)
}

fn kind(lap: &WorkoutLapRow) -> Option<LapKind> {
    lap.stats.as_ref().and_then(|stats| stats.kind)
}

fn parse(text: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(text)
        .ok()
        .map(|time| time.with_timezone(&Utc))
}

/// 段里心率的峰值和段末那个读数。
fn heart_rate_span(samples: &[WorkoutSeriesSample], lap: &WorkoutLapRow) -> Option<(i32, i32)> {
    let (start, end) = (parse(&lap.start_time)?, parse(&lap.end_time)?);
    let mut peak: Option<i32> = None;
    let mut last: Option<i32> = None;
    for sample in samples {
        let Some(heart_rate) = sample.heart_rate.filter(|value| (25..=250).contains(value)) else {
            continue;
        };
        let Some(at) = parse(&sample.timestamp) else {
            continue;
        };
        if at < start || at >= end {
            continue;
        }
        peak = Some(peak.map_or(heart_rate, |best| best.max(heart_rate)));
        last = Some(heart_rate);
    }
    Some((peak?, last?))
}

/// 间歇课的快段与恢复。不是间歇课（没有段落类型）或认出来的快段不到两段就是 `None`。
///
/// `overall_pace_s_per_km` 是整场的平均配速（运动用时 ÷ 距离）；没有它就拿各「训练」段
/// 配速的中位数当分界。
pub fn summarize(
    laps: &[WorkoutLapRow],
    samples: &[WorkoutSeriesSample],
    overall_pace_s_per_km: Option<f64>,
) -> Option<IntervalSummary> {
    if !laps.iter().any(|lap| kind(lap).is_some()) {
        return None;
    }
    let work_paces: Vec<f64> = laps
        .iter()
        .filter(|lap| kind(lap) == Some(LapKind::Work) && moving_ms(lap) >= MIN_SEGMENT_MS)
        .filter_map(pace_s_per_km)
        .collect();
    let threshold = overall_pace_s_per_km
        .filter(|pace| pace.is_finite() && *pace > 0.0)
        .or_else(|| median(&work_paces))?;
    let is_fast = |lap: &WorkoutLapRow| {
        kind(lap) == Some(LapKind::Work)
            && moving_ms(lap) >= MIN_SEGMENT_MS
            && pace_s_per_km(lap).is_some_and(|pace| pace < threshold)
    };

    let mut reps = Vec::new();
    for (position, lap) in laps.iter().enumerate() {
        if !is_fast(lap) {
            continue;
        }
        let recovery = laps
            .get(position + 1)
            .filter(|next| {
                !is_fast(next)
                    && moving_ms(next) >= MIN_SEGMENT_MS
                    && matches!(
                        kind(next),
                        Some(LapKind::Rest | LapKind::Recovery | LapKind::Work)
                    )
            })
            .and_then(|next| {
                let (peak_hr, end_hr) = heart_rate_span(samples, next)?;
                Some(IntervalRecovery {
                    lap_index: next.index,
                    moving_ms: moving_ms(next),
                    peak_hr,
                    end_hr,
                    drop_bpm: (peak_hr - end_hr).max(0),
                })
            });
        reps.push(IntervalRep {
            lap_index: lap.index,
            distance_m: lap.distance_m,
            moving_ms: moving_ms(lap),
            pace_s_per_km: pace_s_per_km(lap)?,
            avg_hr: lap.avg_hr,
            recovery,
        });
    }
    if reps.len() < 2 {
        return None;
    }
    let mean = |values: &[f64]| {
        (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
    };
    let paces: Vec<f64> = reps.iter().map(|rep| rep.pace_s_per_km).collect();
    let hrs: Vec<f64> = reps
        .iter()
        .filter_map(|rep| rep.avg_hr)
        .map(f64::from)
        .collect();
    let drops: Vec<f64> = reps
        .iter()
        .filter_map(|rep| rep.recovery.as_ref())
        .map(|recovery| f64::from(recovery.drop_bpm))
        .collect();
    Some(IntervalSummary {
        fast_pace_s_per_km: round1(mean(&paces)?),
        fast_hr_bpm: mean(&hrs).map(round1),
        recovery_drop_bpm: mean(&drops).map(round1),
        reps,
    })
}

fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let middle = sorted.len() / 2;
    Some(if sorted.len().is_multiple_of(2) {
        (sorted[middle - 1] + sorted[middle]) / 2.0
    } else {
        sorted[middle]
    })
}

fn round1(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

/// 同一课程（课程名一样）的一次：给「同一课程」卡和交给 AI 的数据包用。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CourseSession {
    pub workout_id: String,
    pub start_time: String,
    pub fast_reps: usize,
    pub fast_pace_s_per_km: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_hr_bpm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recovery_drop_bpm: Option<f64>,
}

#[cfg(test)]
mod tests;
