//! 单场运动的表格导出：给人在 Excel 里看、也能直接交给 AI 读的 CSV。
//!
//! 一份文件上下几块，每块先一行块名、再一行列名，块之间空一行：
//!
//! 1. `summary`：四行整场摘要，每行若干个「键,值」对——日期 / 开始时间 / 总距离，
//!    气温 / 湿度 / 风向 / 风速，运动用时 / 平均配速，平均心率 / 步频 / 步幅；
//! 2. `km_splits`：公里详情，列的顺序照 Zepp「公里详情」（公里、配速、本段用时、心率、
//!    步频、步幅），后面跟着给分析用的原始数；
//! 3. `intervals`：间歇课才有，照 Zepp「间歇详情」（类型、距离、配速、本段用时、心率、
//!    步频、步幅、消耗、累计运动用时），块名后面跟课程名；
//! 4. `laps`：手动按圈、按距离自动分段的圈；
//! 5. `pool_lengths`：泳池逐趟。
//!
//! 间歇详情还能单独导出成一张普通的表（第一行就是列名）。
//!
//! 约定和以前一样：缺失的数留空、绝不补 0；时长同时给 `HH:MM:SS` 和秒数，配速同时给
//! `M'SS"` 和小数分钟（免得 Excel 把 `5:12` 当成钟点）；文本格里以 `=` `+` `-` `@`
//! 开头的值加单引号，防公式注入。列名、段落类型、风向都是固定的英文码，不随界面语言变。

use crate::decoder::LapKind;
use crate::export_formats::{
    format_decimal, format_hhmmss, format_pace_mmss, opt_i32, push_dynamic_csv_row, UTF8_BOM,
};
use crate::models::{Workout, WorkoutLapRow, WorkoutSeries, WorkoutSplitRow};
use chrono::{DateTime, FixedOffset, Utc};

const KM_SPLITS_HEADER: &str = "km,pace_per_km,pace_min_per_km,moving_time,moving_seconds,avg_hr_bpm,max_hr_bpm,avg_cadence_spm,avg_stride_cm,distance_m,elapsed_seconds,elevation_gain_m,elevation_loss_m,start_time,end_time,partial";
const INTERVALS_HEADER: &str = "index,type,distance_m,pace_per_km,pace_min_per_km,moving_time,moving_seconds,avg_hr_bpm,avg_cadence_spm,avg_stride_cm,calories_kcal,total_moving_time,start_time,end_time";
const LAPS_HEADER: &str = "index,distance_m,pace_per_km,pace_min_per_km,moving_time,moving_seconds,avg_hr_bpm,max_hr_bpm,avg_cadence_spm,avg_stride_cm,calories_kcal,start_time,end_time";
const POOL_HEADER: &str = "index,distance_m,duration_seconds,duration_hhmmss,avg_hr_bpm,max_hr_bpm,stroke,stroke_count,stroke_rate_spm,distance_per_stroke_m,swolf,pace_s_per_100m,rest_after_seconds,start_time,end_time";

/// 这一圈是间歇课的一段吗（手表标了段落类型）。
pub fn is_interval(lap: &WorkoutLapRow) -> bool {
    lap.stats.as_ref().and_then(|stats| stats.kind).is_some()
}

/// 单场运动的整份表格，返回 `(UTF-8 BOM 文本, 数据行数)`。
///
/// `workout` 给摘要用；没有它（比如运动刚被隐藏）就只出分段。`offset` 是这场运动当地的
/// 时差，摘要的日期、时间和各行起止都按它写。
pub fn workout_sheet_csv(
    series: &WorkoutSeries,
    workout: Option<&Workout>,
    offset: FixedOffset,
) -> Result<(String, usize), String> {
    let intervals: Vec<&WorkoutLapRow> =
        series.laps.iter().filter(|lap| is_interval(lap)).collect();
    let pool: Vec<&WorkoutLapRow> = series
        .laps
        .iter()
        .filter(|lap| lap.pool.is_some())
        .collect();
    let laps: Vec<&WorkoutLapRow> = series
        .laps
        .iter()
        .filter(|lap| lap.pool.is_none() && !is_interval(lap))
        .collect();
    if series.splits.is_empty() && series.laps.is_empty() {
        return Err("这条运动没有可导出的分段或计圈记录".to_string());
    }

    let mut out = String::from(UTF8_BOM);
    let mut count = 0usize;
    if let Some(workout) = workout {
        push_summary(&mut out, workout, series, offset);
    }
    if !series.splits.is_empty() {
        start_block(&mut out, &["km_splits"], KM_SPLITS_HEADER);
        for split in &series.splits {
            push_split(&mut out, split, offset);
            count += 1;
        }
    }
    if !intervals.is_empty() {
        let course = workout
            .and_then(|workout| workout.cloud_summary.as_ref())
            .and_then(|cloud| cloud.course_title.as_deref())
            .unwrap_or("");
        start_block(&mut out, &["intervals", course], INTERVALS_HEADER);
        count += push_intervals(&mut out, &intervals, offset);
    }
    if !laps.is_empty() {
        start_block(&mut out, &["laps"], LAPS_HEADER);
        for lap in &laps {
            push_lap(&mut out, lap, offset);
            count += 1;
        }
    }
    if !pool.is_empty() {
        start_block(&mut out, &["pool_lengths"], POOL_HEADER);
        for lap in &pool {
            push_pool_length(&mut out, lap, offset);
            count += 1;
        }
    }
    Ok((out, count))
}

/// 只有间歇详情的一张表（第一行就是列名），返回 `(UTF-8 BOM 文本, 段数)`。
pub fn workout_intervals_csv(
    series: &WorkoutSeries,
    offset: FixedOffset,
) -> Result<(String, usize), String> {
    let intervals: Vec<&WorkoutLapRow> =
        series.laps.iter().filter(|lap| is_interval(lap)).collect();
    if intervals.is_empty() {
        return Err("这条运动不是间歇课，没有间歇详情".to_string());
    }
    let mut out = format!("{UTF8_BOM}{INTERVALS_HEADER}\n");
    let count = push_intervals(&mut out, &intervals, offset);
    Ok((out, count))
}

/// 块之间空一行，然后块名一行、列名一行。第一块前面不空行。
fn start_block(out: &mut String, title: &[&str], header: &str) {
    if out != UTF8_BOM {
        out.push('\n');
    }
    let cells: Vec<(&str, bool)> = title
        .iter()
        .filter(|cell| !cell.is_empty())
        .map(|cell| (*cell, false))
        .collect();
    push_dynamic_csv_row(out, &cells);
    out.push_str(header);
    out.push('\n');
}

fn push_summary(out: &mut String, workout: &Workout, series: &WorkoutSeries, offset: FixedOffset) {
    let local = workout.start_time.with_timezone(&offset);
    let date = local.format("%Y-%m-%d").to_string();
    let time = local.format("%H:%M").to_string();
    let distance_km = workout
        .distance_meters
        .filter(|value| *value > 0.0)
        .map(|value| format_decimal(value / 1000.0, 2))
        .unwrap_or_default();
    let weather = workout
        .cloud_summary
        .as_ref()
        .and_then(|cloud| cloud.weather.as_ref());
    let temperature = weather
        .and_then(|weather| weather.temperature_c)
        .map(|value| format_decimal(value, 1))
        .unwrap_or_default();
    let humidity = weather
        .and_then(|weather| weather.humidity_pct)
        .map(|value| format_decimal(value, 0))
        .unwrap_or_default();
    let wind_direction = weather
        .and_then(|weather| weather.wind_direction.clone())
        .unwrap_or_default();
    let wind_speed = weather
        .and_then(|weather| weather.wind_speed_kmh)
        .map(|value| format_decimal(value, 1))
        .unwrap_or_default();
    let moving = workout.moving_seconds.filter(|value| *value > 0);
    let moving_time = moving.map(format_hhmmss).unwrap_or_default();
    let pace = moving
        .zip(workout.distance_meters.filter(|value| *value > 0.0))
        .map(|(seconds, metres)| (seconds as f64 / 60.0) / (metres / 1000.0));
    let pace_text = pace.map(format_pace_mmss).unwrap_or_default();
    let avg_hr = opt_i32(workout.avg_hr);
    let cadence = workout
        .avg_cadence_spm
        .or(series.summary.average_cadence)
        .filter(|value| *value > 0.0)
        .map(|value| format_decimal(value, 0))
        .unwrap_or_default();
    let stride = workout
        .avg_stride_cm
        .or(series.summary.average_stride_cm)
        .filter(|value| *value > 0.0)
        .map(|value| format_decimal(value, 0))
        .unwrap_or_default();

    out.push_str("summary\n");
    let lines: [Vec<(&str, &str)>; 4] = [
        vec![
            ("date", &date),
            ("start_time", &time),
            ("distance_km", &distance_km),
        ],
        vec![
            ("temperature_c", &temperature),
            ("humidity_pct", &humidity),
            ("wind_direction", &wind_direction),
            ("wind_speed_kmh", &wind_speed),
        ],
        vec![
            ("moving_time", &moving_time),
            ("avg_pace_per_km", &pace_text),
        ],
        vec![
            ("avg_hr_bpm", &avg_hr),
            ("avg_cadence_spm", &cadence),
            ("avg_stride_cm", &stride),
        ],
    ];
    for line in &lines {
        let cells: Vec<(&str, bool)> = line
            .iter()
            .flat_map(|(key, value)| [(*key, false), (*value, true)])
            .collect();
        push_dynamic_csv_row(out, &cells);
    }
}

fn push_split(out: &mut String, split: &WorkoutSplitRow, offset: FixedOffset) {
    let index = split.index.to_string();
    let moving = split.moving_seconds.unwrap_or(split.duration_seconds);
    let pace = split.pace_min_per_km;
    let pace_text = pace.map(format_pace_mmss).unwrap_or_default();
    let pace_min = pace.map(|v| format_decimal(v, 2)).unwrap_or_default();
    let moving_time = format_hhmmss(moving);
    let moving_seconds = moving.to_string();
    let avg_hr = opt_i32(split.avg_hr);
    let max_hr = opt_i32(split.max_hr);
    let cadence = one_decimal(split.avg_cadence_spm);
    let stride = one_decimal(split.avg_stride_cm);
    let distance = format_decimal(split.distance_m, 1);
    let elapsed = split.duration_seconds.to_string();
    let gain = one_decimal(split.elevation_gain_m);
    let loss = one_decimal(split.elevation_loss_m);
    let start = local_time(&split.start_time, offset);
    let end = local_time(&split.end_time, offset);
    let partial = if split.partial { "true" } else { "false" };
    push_dynamic_csv_row(
        out,
        &[
            (&index, true),
            (&pace_text, false),
            (&pace_min, true),
            (&moving_time, false),
            (&moving_seconds, true),
            (&avg_hr, true),
            (&max_hr, true),
            (&cadence, true),
            (&stride, true),
            (&distance, true),
            (&elapsed, true),
            (&gain, true),
            (&loss, true),
            (&start, false),
            (&end, false),
            (partial, false),
        ],
    );
}

/// 一圈的运动用时（毫秒）：手表给的优先，没有就用起止。
fn lap_moving_ms(lap: &WorkoutLapRow) -> i64 {
    lap.stats
        .as_ref()
        .and_then(|stats| stats.moving_ms)
        .unwrap_or(lap.duration_seconds * 1000)
}

/// 配速（分钟/公里）：手表给的优先，没有就按运动用时和距离算。
fn lap_pace(lap: &WorkoutLapRow, moving_ms: i64) -> Option<f64> {
    lap.stats
        .as_ref()
        .and_then(|stats| stats.pace_s_per_km)
        .map(|seconds| seconds / 60.0)
        .or_else(|| {
            (lap.distance_m > 0.0 && moving_ms > 0)
                .then(|| (moving_ms as f64 / 60_000.0) / (lap.distance_m / 1000.0))
        })
}

fn push_intervals(out: &mut String, laps: &[&WorkoutLapRow], offset: FixedOffset) -> usize {
    let mut total_ms = 0i64;
    for (position, lap) in laps.iter().enumerate() {
        let stats = lap.stats.as_ref();
        let moving_ms = lap_moving_ms(lap);
        total_ms += moving_ms;
        let index = (position + 1).to_string();
        let kind = stats
            .and_then(|stats| stats.kind)
            .map(LapKind::as_str)
            .unwrap_or("");
        let distance = format_decimal(lap.distance_m, 1);
        let pace = lap_pace(lap, moving_ms);
        let pace_text = pace.map(format_pace_mmss).unwrap_or_default();
        let pace_min = pace.map(|v| format_decimal(v, 2)).unwrap_or_default();
        let moving_time = format_centiseconds(moving_ms);
        let moving_seconds = format_decimal(moving_ms as f64 / 1000.0, 2);
        let avg_hr = opt_i32(lap.avg_hr);
        let cadence = one_decimal(
            stats
                .and_then(|stats| stats.cadence_spm)
                .or(lap.avg_cadence_spm),
        );
        let stride = one_decimal(stats.and_then(|stats| stats.stride_cm));
        let calories = one_decimal(stats.and_then(|stats| stats.calories_kcal));
        let total = format_centiseconds(total_ms);
        let start = local_time(&lap.start_time, offset);
        let end = local_time(&lap.end_time, offset);
        push_dynamic_csv_row(
            out,
            &[
                (&index, true),
                (kind, false),
                (&distance, true),
                (&pace_text, false),
                (&pace_min, true),
                (&moving_time, false),
                (&moving_seconds, true),
                (&avg_hr, true),
                (&cadence, true),
                (&stride, true),
                (&calories, true),
                (&total, false),
                (&start, false),
                (&end, false),
            ],
        );
    }
    laps.len()
}

fn push_lap(out: &mut String, lap: &WorkoutLapRow, offset: FixedOffset) {
    let stats = lap.stats.as_ref();
    let moving_ms = lap_moving_ms(lap);
    let index = lap.index.to_string();
    let distance = format_decimal(lap.distance_m, 1);
    let pace = lap_pace(lap, moving_ms);
    let pace_text = pace.map(format_pace_mmss).unwrap_or_default();
    let pace_min = pace.map(|v| format_decimal(v, 2)).unwrap_or_default();
    let moving_time = format_centiseconds(moving_ms);
    let moving_seconds = format_decimal(moving_ms as f64 / 1000.0, 2);
    let avg_hr = opt_i32(lap.avg_hr);
    let max_hr = opt_i32(lap.max_hr);
    let cadence = one_decimal(
        stats
            .and_then(|stats| stats.cadence_spm)
            .or(lap.avg_cadence_spm),
    );
    let stride = one_decimal(stats.and_then(|stats| stats.stride_cm));
    let calories = one_decimal(stats.and_then(|stats| stats.calories_kcal));
    let start = local_time(&lap.start_time, offset);
    let end = local_time(&lap.end_time, offset);
    push_dynamic_csv_row(
        out,
        &[
            (&index, true),
            (&distance, true),
            (&pace_text, false),
            (&pace_min, true),
            (&moving_time, false),
            (&moving_seconds, true),
            (&avg_hr, true),
            (&max_hr, true),
            (&cadence, true),
            (&stride, true),
            (&calories, true),
            (&start, false),
            (&end, false),
        ],
    );
}

fn push_pool_length(out: &mut String, lap: &WorkoutLapRow, offset: FixedOffset) {
    let Some(pool) = lap.pool.as_ref() else {
        return;
    };
    let index = lap.index.to_string();
    let distance = format_decimal(lap.distance_m, 1);
    let duration = lap.duration_seconds.to_string();
    let duration_hhmmss = format_hhmmss(lap.duration_seconds);
    let avg_hr = opt_i32(lap.avg_hr);
    let max_hr = opt_i32(lap.max_hr);
    let stroke = pool
        .stroke
        .clone()
        .or_else(|| pool.stroke_code.map(|code| code.to_string()))
        .unwrap_or_default();
    let stroke_count = opt_i32(pool.stroke_count);
    let stroke_rate = one_decimal(pool.stroke_rate_spm);
    let per_stroke = pool
        .distance_per_stroke_m
        .map(|v| format_decimal(v, 2))
        .unwrap_or_default();
    let swolf = opt_i32(pool.swolf);
    let pace_100m = one_decimal(pool.pace_s_per_100m);
    let rest_after = pool
        .rest_after_seconds
        .map(|v| v.to_string())
        .unwrap_or_default();
    let start = local_time(&lap.start_time, offset);
    let end = local_time(&lap.end_time, offset);
    push_dynamic_csv_row(
        out,
        &[
            (&index, true),
            (&distance, true),
            (&duration, true),
            (&duration_hhmmss, false),
            (&avg_hr, true),
            (&max_hr, true),
            (&stroke, false),
            (&stroke_count, true),
            (&stroke_rate, true),
            (&per_stroke, true),
            (&swolf, true),
            (&pace_100m, true),
            (&rest_after, true),
            (&start, false),
            (&end, false),
        ],
    );
}

fn one_decimal(value: Option<f64>) -> String {
    value.map(|v| format_decimal(v, 1)).unwrap_or_default()
}

/// `HH:MM:SS.ss`，和 Zepp 间歇详情的「02:54.52」同一精度。
fn format_centiseconds(ms: i64) -> String {
    if ms < 0 {
        return String::new();
    }
    let centis = (ms + 5) / 10;
    let seconds = centis / 100;
    format!(
        "{:02}:{:02}:{:02}.{:02}",
        seconds / 3600,
        (seconds % 3600) / 60,
        seconds % 60,
        centis % 100
    )
}

/// 存的是 UTC 的 RFC3339，导出写成当地时间（带时差，不会有歧义）。读不了就原样。
fn local_time(text: &str, offset: FixedOffset) -> String {
    DateTime::parse_from_rfc3339(text)
        .map(|time| {
            time.with_timezone(&Utc)
                .with_timezone(&offset)
                .format("%Y-%m-%dT%H:%M:%S%:z")
                .to_string()
        })
        .unwrap_or_else(|_| text.to_owned())
}

#[cfg(test)]
mod tests;
