//! 跑步与恢复的确定性生理信号纯函数（与前端 `workoutSignals.ts` / `sleepSignals.ts` /
//! `trainingSignals.ts` 保持同一套公式与门槛，供单次洞察与 AI 导出共用）：
//! - 露点温度（Magnus-Tetens）
//! - 疑似光电步频锁（Cadence Lock）区间检测
//! - 稳态心率漂移拐点公里定位（连续 ≥ 2 公里效率下滑 ≥ 5%）
//! - 稳态跑有氧效率（m/beat）
//! - 夜间心率触底时间与晚触底判定
//! - 急慢性负荷比（ACWR）档位分类

use crate::models::WorkoutSplitRow;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// 一段疑似光电心率步频锁区间（心率贴合不良锁定到步频附近）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CadenceLockSpan {
    pub start_time: String,
    pub end_time: String,
    pub avg_hr: i32,
    pub avg_cadence: i32,
}

/// 供步频锁检测消费的轻量采样点。
#[derive(Debug, Clone, Copy)]
pub struct CadenceSample {
    pub unix: i64,
    pub hr: f64,
    pub cadence: f64,
}

/// 单晚睡眠的夜间心率触底位置与是否偏晚触底。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NocturnalHrNadir {
    /// 平滑后最低心率出现的 UTC RFC3339 时间戳。
    pub nadir_time: String,
    /// 平滑后最低心率（bpm，四舍五入）。
    pub nadir_bpm: i32,
    /// 最低点落在整晚睡眠区间内的百分比（0.0..=100.0，保留 1 位小数）。
    pub progress_pct: f64,
    /// 入睡前 25% 时段平均心率（bpm）。
    pub early_avg_bpm: i32,
    /// 是否偏晚触底（落在整晚 68% 之后，且入睡初期明显高于触底心率）。
    pub late: bool,
}

/// 标准 Magnus-Tetens 露点温度（°C，保留 1 位小数）；输入越界返回 `None`。
pub fn dew_point_c(temp_c: f64, humidity_pct: f64) -> Option<f64> {
    if !temp_c.is_finite() || !humidity_pct.is_finite() {
        return None;
    }
    if !(-40.0..=60.0).contains(&temp_c) || !(1.0..=100.0).contains(&humidity_pct) {
        return None;
    }
    const A: f64 = 17.625;
    const B: f64 = 243.04;
    let gamma = (humidity_pct / 100.0).ln() + (A * temp_c) / (B + temp_c);
    let dp = (B * gamma) / (A - gamma);
    dp.is_finite().then(|| (dp * 10.0).round() / 10.0)
}

fn in_spans(unix: i64, spans: &[(i64, i64)]) -> bool {
    spans
        .iter()
        .any(|&(start, end)| unix >= start && unix <= end)
}

fn format_unix(unix: i64) -> Option<String> {
    DateTime::<Utc>::from_timestamp(unix, 0).map(|dt| dt.to_rfc3339())
}

/// 检测疑似光学步频锁（Cadence Lock）：
/// 连续 ≥ 60 秒（至少 6 个样本，允许单点抖动）满足 `hr >= 145` 且 `|hr - cadence| <= 5`，
/// 并在进入前 35 秒内有 ≥ 12 bpm 阶跃或开跑前 3 分钟即冲高 ≥ 158 bpm 锁频，避免误伤正常阈值跑。
pub fn detect_cadence_lock(
    samples: &[CadenceSample],
    pauses: &[(i64, i64)],
) -> Vec<(i64, i64, CadenceLockSpan)> {
    let pts: Vec<CadenceSample> = samples
        .iter()
        .copied()
        .filter(|p| {
            p.hr.is_finite()
                && (40.0..=240.0).contains(&p.hr)
                && p.cadence.is_finite()
                && (120.0..=230.0).contains(&p.cadence)
                && !in_spans(p.unix, pauses)
        })
        .collect();
    if pts.len() < 8 {
        return Vec::new();
    }
    let workout_start = pts[0].unix;
    let locked: Vec<bool> = pts
        .iter()
        .map(|p| p.hr >= 145.0 && (p.hr - p.cadence).abs() <= 5.0)
        .collect();

    let mut out = Vec::new();
    let mut i = 0usize;
    while i < pts.len() {
        if !locked[i] {
            i += 1;
            continue;
        }
        let mut j = i;
        let mut misses = 0usize;
        while j < pts.len() {
            if locked[j] {
                misses = 0;
            } else {
                misses += 1;
                if misses > 1 {
                    break;
                }
            }
            j += 1;
        }
        let end_idx = j.saturating_sub(misses + 1).max(i);
        let duration_s = pts[end_idx].unix - pts[i].unix;
        let slice = &pts[i..=end_idx];
        if duration_s >= 60 && slice.len() >= 6 {
            let avg_hr = slice.iter().map(|p| p.hr).sum::<f64>() / slice.len() as f64;
            let avg_cad = slice.iter().map(|p| p.cadence).sum::<f64>() / slice.len() as f64;
            let mut before: Vec<f64> = pts
                .iter()
                .filter(|p| p.unix >= pts[i].unix - 35 && p.unix < pts[i].unix)
                .map(|p| p.hr)
                .collect();
            before.sort_by(f64::total_cmp);
            let prev_median = (!before.is_empty()).then(|| before[before.len() / 2]);
            let jumped = prev_median.is_some_and(|prev| avg_hr - prev >= 12.0);
            let early_lock = pts[i].unix - workout_start <= 180 && avg_hr >= 158.0;
            if jumped || early_lock {
                if let (Some(start_time), Some(end_time)) =
                    (format_unix(pts[i].unix), format_unix(pts[end_idx].unix))
                {
                    out.push((
                        pts[i].unix,
                        pts[end_idx].unix,
                        CadenceLockSpan {
                            start_time,
                            end_time,
                            avg_hr: avg_hr.round() as i32,
                            avg_cadence: avg_cad.round() as i32,
                        },
                    ));
                }
            }
        }
        i = (end_idx + 1).max(i + 1);
    }
    out
}

/// 找出稳态段内连续 ≥ 2 个完整公里效率较稳态前段基线下降 ≥ 5% 的起始公里号。
/// `split_avg_hr` 优先用分段自带的 `avg_hr`，缺省时由调用方从逐点采样求均心率补全。
pub fn detect_drift_onset_km(
    splits: &[WorkoutSplitRow],
    steady_start_unix: i64,
    fallback_hr: impl Fn(i64, i64) -> Option<f64>,
) -> Option<i32> {
    let mut steady_splits: Vec<(i32, f64)> = Vec::new();
    for split in splits {
        if split.partial || split.distance_m <= 0.0 {
            continue;
        }
        let Ok(start) = DateTime::parse_from_rfc3339(&split.start_time) else {
            continue;
        };
        let Ok(end) = DateTime::parse_from_rfc3339(&split.end_time) else {
            continue;
        };
        let start_unix = start.timestamp();
        let end_unix = end.timestamp();
        if end_unix <= steady_start_unix {
            continue;
        }
        let moving = split.moving_seconds.unwrap_or(split.duration_seconds);
        if moving <= 0 {
            continue;
        }
        let avg_hr = split
            .avg_hr
            .filter(|&hr| hr > 40)
            .map(f64::from)
            .or_else(|| fallback_hr(start_unix, end_unix).filter(|&hr| hr > 40.0));
        let Some(hr) = avg_hr else {
            continue;
        };
        let speed_mps = split.distance_m / moving as f64;
        if speed_mps <= 0.0 {
            continue;
        }
        steady_splits.push((split.index, (speed_mps * 60.0) / hr));
    }
    if steady_splits.len() < 4 {
        return None;
    }
    let base_count = (steady_splits.len() / 3).max(2);
    let mut base_efs: Vec<f64> = steady_splits[..base_count]
        .iter()
        .map(|&(_, ef)| ef)
        .collect();
    base_efs.sort_by(f64::total_cmp);
    let baseline_ef = base_efs[base_efs.len() / 2];
    if baseline_ef <= 0.0 {
        return None;
    }
    for idx in base_count..steady_splits.len().saturating_sub(1) {
        let drop_a = (baseline_ef - steady_splits[idx].1) / baseline_ef;
        let drop_b = (baseline_ef - steady_splits[idx + 1].1) / baseline_ef;
        if drop_a >= 0.05 && drop_b >= 0.05 {
            return Some(steady_splits[idx].0);
        }
    }
    None
}

/// 稳态长度跑步的原始实测有氧效率（米/每拍心跳，保留 3 位小数）。
pub fn aerobic_efficiency_m_per_beat(
    distance_m: f64,
    moving_seconds: f64,
    avg_hr: f64,
) -> Option<f64> {
    if !distance_m.is_finite() || !moving_seconds.is_finite() || !avg_hr.is_finite() {
        return None;
    }
    if distance_m < 3000.0 || moving_seconds < 1200.0 || !(95.0..=210.0).contains(&avg_hr) {
        return None;
    }
    let speed = distance_m / moving_seconds;
    if !(1.4..=7.0).contains(&speed) {
        return None;
    }
    let ef = (speed * 60.0) / avg_hr;
    ef.is_finite().then(|| (ef * 1000.0).round() / 1000.0)
}

/// 单晚睡眠的夜间心率触底位置（与前端 `sleepSignals.ts` 同一套滑动窗口与阈值）。
pub fn analyze_nocturnal_hr_nadir(
    raw_points: &[(i64, f64)],
    sleep_start_unix: i64,
    sleep_end_unix: i64,
) -> Option<NocturnalHrNadir> {
    const MIN_SPAN_S: i64 = 3 * 3600;
    const MIN_POINTS: usize = 20;
    const SMOOTH_HALF_WINDOW_S: i64 = 12 * 60;
    const LATE_THRESHOLD_PCT: f64 = 0.68;
    const MIN_EARLY_DROP_BPM: f64 = 3.0;

    let span = sleep_end_unix - sleep_start_unix;
    if span < MIN_SPAN_S {
        return None;
    }
    let mut points: Vec<(i64, f64)> = raw_points
        .iter()
        .copied()
        .filter(|&(ts, bpm)| {
            ts >= sleep_start_unix
                && ts <= sleep_end_unix
                && bpm.is_finite()
                && (30.0..=140.0).contains(&bpm)
        })
        .collect();
    if points.len() < MIN_POINTS {
        return None;
    }
    points.sort_by_key(|&(ts, _)| ts);

    let edge_margin = (10 * 60).min((span as f64 * 0.05) as i64);
    let mut best_ts = points[0].0;
    let mut best_smoothed = f64::INFINITY;
    let mut left = 0usize;
    let mut right = 0usize;
    let mut sum = 0.0;

    for &(ts, _) in &points {
        while right < points.len() && points[right].0 <= ts + SMOOTH_HALF_WINDOW_S {
            sum += points[right].1;
            right += 1;
        }
        while left < right && points[left].0 < ts - SMOOTH_HALF_WINDOW_S {
            sum -= points[left].1;
            left += 1;
        }
        if ts < sleep_start_unix + edge_margin || ts > sleep_end_unix - edge_margin {
            continue;
        }
        let count = right - left;
        if count < 3 {
            continue;
        }
        let mean = sum / count as f64;
        if mean < best_smoothed {
            best_smoothed = mean;
            best_ts = ts;
        }
    }
    if !best_smoothed.is_finite() {
        return None;
    }

    let early_cutoff = sleep_start_unix + (span as f64 * 0.25) as i64;
    let early: Vec<f64> = points
        .iter()
        .filter(|&&(ts, _)| ts <= early_cutoff)
        .map(|&(_, bpm)| bpm)
        .collect();
    if early.len() < 3 {
        return None;
    }
    let early_avg = early.iter().sum::<f64>() / early.len() as f64;
    let progress = ((best_ts - sleep_start_unix) as f64 / span as f64).clamp(0.0, 1.0);
    let late = progress >= LATE_THRESHOLD_PCT && (early_avg - best_smoothed) >= MIN_EARLY_DROP_BPM;
    let nadir_time = format_unix(best_ts)?;

    Some(NocturnalHrNadir {
        nadir_time,
        nadir_bpm: best_smoothed.round() as i32,
        progress_pct: (progress * 1000.0).round() / 10.0,
        early_avg_bpm: early_avg.round() as i32,
        late,
    })
}

/// 急慢性负荷比（ACWR）档位分类（与前端训练状态页甜区 0.8–1.3 / 警戒线 1.5 一致）。
pub fn acwr_zone(ratio: f64) -> &'static str {
    if ratio < 0.8 {
        "light"
    } else if ratio <= 1.3 {
        "steady"
    } else if ratio < 1.5 {
        "elevated"
    } else {
        "overload"
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dew_point_matches_magnus_tetens_and_rejects_out_of_range() {
        let dp = dew_point_c(26.0, 80.0).unwrap();
        assert!((22.0..=22.5).contains(&dp), "dp={dp}");
        assert_eq!(dew_point_c(20.0, 100.0), Some(20.0));
        assert_eq!(dew_point_c(20.0, 0.0), None);
        assert_eq!(dew_point_c(80.0, 50.0), None);
    }

    #[test]
    fn cadence_lock_detects_sharp_jump_and_ignores_steady_threshold_run() {
        let base = 1_750_000_000i64;
        // 正常从 138 bpm 突跳到 176 bpm 并贴紧 178 spm 持续 90 秒 -> 命中步频锁。
        let mut samples = Vec::new();
        for s in (0..60).step_by(5) {
            samples.push(CadenceSample {
                unix: base + s,
                hr: 138.0,
                cadence: 176.0,
            });
        }
        for s in (60..160).step_by(5) {
            samples.push(CadenceSample {
                unix: base + s,
                hr: 176.0,
                cadence: 178.0,
            });
        }
        let spans = detect_cadence_lock(&samples, &[]);
        assert_eq!(spans.len(), 1);
        assert_eq!(spans[0].2.avg_hr, 176);
        assert_eq!(spans[0].2.avg_cadence, 178);

        // 正常阈值跑：开跑后 5 分钟缓慢爬升到 175 bpm（无突跳、非前 3 分钟）-> 不误报。
        let mut steady = Vec::new();
        for s in (0..600).step_by(5) {
            let hr = 140.0 + (s as f64 / 600.0) * 35.0;
            steady.push(CadenceSample {
                unix: base + s,
                hr,
                cadence: 176.0,
            });
        }
        assert!(detect_cadence_lock(&steady, &[]).is_empty());
    }

    #[test]
    fn aerobic_efficiency_filters_short_runs_and_computes_m_per_beat() {
        // 10 km / 3000 s = 3.333 m/s -> 200 m/min / 160 bpm = 1.25 m/beat
        assert_eq!(
            aerobic_efficiency_m_per_beat(10_000.0, 3000.0, 160.0),
            Some(1.25)
        );
        // 短于 3 km 或短于 20 分钟不计入
        assert_eq!(aerobic_efficiency_m_per_beat(2500.0, 1500.0, 150.0), None);
        assert_eq!(aerobic_efficiency_m_per_beat(5000.0, 1000.0, 150.0), None);
    }

    #[test]
    fn nocturnal_hr_nadir_distinguishes_normal_hammock_from_late_nadir() {
        let start = 1_750_000_000i64;
        let span = 7 * 3600i64;
        let end = start + span;

        // 正常吊床形：前 30% 处触底 50 bpm
        let normal_pts: Vec<(i64, f64)> = (0..=420)
            .step_by(5)
            .map(|m| {
                let pct = (m * 60) as f64 / span as f64;
                let bpm = 50.0 + 12.0 * (pct - 0.30).abs() * 2.0;
                (start + m * 60, bpm)
            })
            .collect();
        let normal = analyze_nocturnal_hr_nadir(&normal_pts, start, end).unwrap();
        assert!(!normal.late, "{normal:?}");
        assert!(normal.progress_pct < 45.0, "{normal:?}");

        // 晚触底：前半夜高约 63 bpm，直到 82% 处才降到 51 bpm
        let late_pts: Vec<(i64, f64)> = (0..=420)
            .step_by(5)
            .map(|m| {
                let pct = (m * 60) as f64 / span as f64;
                let bpm = if pct < 0.70 {
                    63.0 - pct * 6.0
                } else {
                    51.0 + (pct - 0.82).abs() * 35.0
                };
                (start + m * 60, bpm)
            })
            .collect();
        let late = analyze_nocturnal_hr_nadir(&late_pts, start, end).unwrap();
        assert!(late.late, "{late:?}");
        assert!(late.progress_pct >= 68.0, "{late:?}");
        assert!(late.early_avg_bpm >= late.nadir_bpm + 3, "{late:?}");
    }

    #[test]
    fn acwr_zone_matches_frontend_thresholds() {
        assert_eq!(acwr_zone(0.75), "light");
        assert_eq!(acwr_zone(0.8), "steady");
        assert_eq!(acwr_zone(1.3), "steady");
        assert_eq!(acwr_zone(1.42), "elevated");
        assert_eq!(acwr_zone(1.5), "overload");
    }
}
