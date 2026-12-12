//! CSV / GPX 转换。
//!
//! 输入固定是 `Database::build_ai_export` 产出的标准化 JSON，两个转换器都
//! 只做重排，不回查数据库，也不引入任何派生值。
//!
//! 两条硬规则：
//! 1. 只输出本地库里真实存在的值。缺失字段直接不出行、不出标签，绝不补零。
//! 2. 没有可输出内容时返回错误，不落一个「只有表头」或「空 gpx」的文件，
//!    避免用户以为导出成功。

use crate::models::WorkoutSeries;
use chrono::{DateTime, FixedOffset};
use serde_json::Value;

/// CSV 用长表（tidy）而不是宽表：四类记录字段集合完全不同，宽表会逼出大量
/// 空列，长表则天然表达「这条记录没有这个指标」。
/// 保留 device_id 列名以兼容现有 CSV；其值使用 builder 的匿名 device_label。
const CSV_HEADER: &str =
    "record_type,record_id,start_time,end_time,metric,value,unit,source_scope,device_id";

/// Excel 在简体中文 Windows 上默认按本地代码页读 CSV，没有 BOM 时中文会乱码。
const UTF8_BOM: &str = "\u{feff}";

/// 睡眠里可以展开成 metric 行的标量字段及其单位。
const SLEEP_METRICS: [(&str, &str); 8] = [
    ("duration_minutes", "minutes"),
    ("score", "score"),
    ("deep_minutes", "minutes"),
    ("light_minutes", "minutes"),
    ("rem_minutes", "minutes"),
    ("awake_minutes", "minutes"),
    ("sleep_avg_hr", "bpm"),
    ("sleep_hr_minutes", "minutes"),
];

/// 运动里可以展开成 metric 行的标量字段及其单位。
const WORKOUT_METRICS: [(&str, &str); 6] = [
    ("distance_meters", "meters"),
    ("calories", "kcal"),
    ("avg_hr", "bpm"),
    ("max_hr", "bpm"),
    ("training_load", ""),
    ("vo2max", "ml/kg/min"),
];

/// 把标准化导出 JSON 转成长表 CSV，返回 `(文本, 数据行数)`。
///
/// 日常指标使用 full payload 中的逐条 value；运动逐秒序列与 GPS 轨迹不进 CSV。
pub fn to_csv(export: &Value) -> Result<(String, usize), String> {
    let data = export
        .get("data")
        .ok_or_else(|| "导出数据结构异常：缺少 data 段".to_string())?;

    let mut rows = String::new();
    let mut count = 0usize;

    for event in array(data, "life_events") {
        for field in ["title", "category", "notes"] {
            let value = text(event.get(field));
            push_row(
                &mut rows,
                &[
                    "life_event",
                    &event["id"].to_string(),
                    text(event.get("startDate")),
                    text(event.get("endDate")),
                    field,
                    value,
                    "",
                    "user_authored",
                    "",
                ],
            );
            count += 1;
        }
    }

    for sample in array(data, "metric_samples") {
        let Some(value) = number_text(sample.get("value")) else {
            continue;
        };
        push_numeric_row(
            &mut rows,
            &[
                "metric_sample",
                "",
                text(sample.get("timestamp")),
                "",
                text(sample.get("metric")),
                &value,
                text(sample.get("unit")),
                text(sample.get("source_scope")),
                text(sample.get("device_label")),
            ],
        );
        count += 1;
    }

    for daily in array(data, "daily_metrics") {
        let Some(value) = number_text(daily.get("value")) else {
            continue;
        };
        push_numeric_row(
            &mut rows,
            &[
                "daily_metric",
                "",
                text(daily.get("date")),
                "",
                text(daily.get("metric")),
                &value,
                text(daily.get("unit")),
                text(daily.get("source_scope")),
                text(daily.get("device_label")),
            ],
        );
        count += 1;
    }

    for session in array(data, "sleep_sessions") {
        for (metric, unit) in SLEEP_METRICS {
            let Some(value) = number_text(session.get(metric)) else {
                continue;
            };
            push_numeric_row(
                &mut rows,
                &[
                    "sleep_session",
                    text(session.get("sleep_id")),
                    text(session.get("start_time")),
                    text(session.get("end_time")),
                    metric,
                    &value,
                    unit,
                    text(session.get("source_scope")),
                    text(session.get("device_label")),
                ],
            );
            count += 1;
        }
    }

    for workout in array(data, "workouts") {
        let workout_id = text(workout.get("workout_id"));
        let start = text(workout.get("start_time"));
        let end = text(workout.get("end_time"));
        let scope = text(workout.get("source_scope"));
        let device = text(workout.get("device_label"));

        // 运动类型是字符串而不是数值，但丢掉它会让 CSV 无法区分跑步和骑行，
        // 因此单独占一行放进 value 列。
        let workout_type = text(
            workout
                .get("effective_type")
                .or_else(|| workout.get("workout_type")),
        );
        if !workout_type.is_empty() {
            push_row(
                &mut rows,
                &[
                    "workout",
                    workout_id,
                    start,
                    end,
                    "workout_type",
                    workout_type,
                    "",
                    scope,
                    device,
                ],
            );
            count += 1;
        }

        for (metric, unit) in WORKOUT_METRICS {
            let Some(value) = number_text(workout.get(metric)) else {
                continue;
            };
            push_numeric_row(
                &mut rows,
                &[
                    "workout", workout_id, start, end, metric, &value, unit, scope, device,
                ],
            );
            count += 1;
        }

        if let Some(strength) = workout.get("strength").and_then(Value::as_object) {
            for (field, metric, unit) in [
                ("total_sets", "strength_total_sets", "sets"),
                ("zepp_total_sets", "strength_zepp_total_sets", "sets"),
                ("total_reps", "strength_total_reps", "reps"),
                ("total_volume_kg", "strength_total_volume_kg", "kg"),
                ("rest_seconds", "strength_rest_seconds", "seconds"),
            ] {
                let Some(value) = number_text(strength.get(field)) else {
                    continue;
                };
                push_numeric_row(
                    &mut rows,
                    &[
                        "workout", workout_id, start, end, metric, &value, unit, scope, device,
                    ],
                );
                count += 1;
            }
            if let Some(sets) = strength.get("sets").and_then(Value::as_array) {
                for set in sets {
                    let set_idx = number_text(set.get("set_index")).unwrap_or_default();
                    let set_id = format!("{workout_id}#set{set_idx}");
                    // 动作键（老动作）和 Zepp 目录里的英文名（1001 起的新动作只有它）。
                    for field in ["exercise_key", "exercise_name"] {
                        let value = text(set.get(field));
                        if value.is_empty() {
                            continue;
                        }
                        push_row(
                            &mut rows,
                            &[
                                "workout_strength_set",
                                &set_id,
                                start,
                                end,
                                field,
                                value,
                                "",
                                scope,
                                device,
                            ],
                        );
                        count += 1;
                    }
                    for (field, unit) in [
                        ("action_code", ""),
                        ("reps", "reps"),
                        ("weight_kg", "kg"),
                        ("duration_ms", "ms"),
                        ("avg_hr", "bpm"),
                        ("calories_kcal", "kcal"),
                    ] {
                        let Some(value) = number_text(set.get(field)) else {
                            continue;
                        };
                        push_numeric_row(
                            &mut rows,
                            &[
                                "workout_strength_set",
                                &set_id,
                                start,
                                end,
                                field,
                                &value,
                                unit,
                                scope,
                                device,
                            ],
                        );
                        count += 1;
                    }
                }
            }
        }
    }

    if count == 0 {
        return Err("这段时间没有可写入 CSV 的记录".to_string());
    }

    Ok((format!("{UTF8_BOM}{CSV_HEADER}\n{rows}"), count))
}

/// 单次运动分段 / 计圈 CSV 的基础列头（Excel 可直接打开，带 UTF-8 BOM）。
const WORKOUT_SPLITS_CSV_HEADER: &str = "section,index,start_time,end_time,distance_m,distance_km,duration_seconds,duration_hhmmss,pace_min_per_km,pace_mmss_per_km,avg_hr_bpm,max_hr_bpm,avg_cadence_spm,elevation_gain_m,elevation_loss_m,partial";

/// 泳池游泳逐趟追加列头；仅在存在 `laps[].pool` 时输出，避免给跑步表格加无关空列。
const WORKOUT_POOL_CSV_EXTRA_HEADER: &str = ",stroke,stroke_count,stroke_rate_spm,distance_per_stroke_m,swolf,pace_s_per_100m,rest_after_seconds";

/// 把单次运动的每公里分段（`splits`）与手表计圈 / 泳池逐趟（`laps`）转成适合 Excel 直接阅读的 CSV，
/// 返回 `(UTF-8 BOM 文本, 数据行数)`。
///
/// 缺失指标保持空单元格、绝不补 0；时长同时给出原始秒数与 `HH:MM:SS`，配速同时给出
/// 小数分/公里与 `M'SS"`（避免 Excel 把 `5:12` 误判成 `05:12` 点钟）。
pub fn to_workout_splits_csv(series: &WorkoutSeries) -> Result<(String, usize), String> {
    if series.splits.is_empty() && series.laps.is_empty() {
        return Err("这条运动没有可导出的分段或计圈记录".to_string());
    }

    let has_pool = series.laps.iter().any(|lap| lap.pool.is_some());
    let mut rows = String::new();
    let mut count = 0usize;

    for split in &series.splits {
        let index = split.index.to_string();
        let distance_m = format_decimal(split.distance_m, 1);
        let distance_km = format_decimal(split.distance_m / 1000.0, 3);
        let duration_seconds = split.duration_seconds.to_string();
        let duration_hhmmss = format_hhmmss(split.duration_seconds);
        let pace_min = split
            .pace_min_per_km
            .map(|v| format_decimal(v, 2))
            .unwrap_or_default();
        let pace_mmss = split
            .pace_min_per_km
            .map(format_pace_mmss)
            .unwrap_or_default();
        let avg_hr = opt_i32(split.avg_hr);
        let max_hr = opt_i32(split.max_hr);
        let avg_cadence = split
            .avg_cadence_spm
            .map(|v| format_decimal(v, 1))
            .unwrap_or_default();
        let gain = split
            .elevation_gain_m
            .map(|v| format_decimal(v, 1))
            .unwrap_or_default();
        let loss = split
            .elevation_loss_m
            .map(|v| format_decimal(v, 1))
            .unwrap_or_default();
        let partial = if split.partial { "true" } else { "false" };

        let mut cells: Vec<(&str, bool)> = vec![
            ("km_split", false),
            (&index, true),
            (&split.start_time, false),
            (&split.end_time, false),
            (&distance_m, true),
            (&distance_km, true),
            (&duration_seconds, true),
            (&duration_hhmmss, false),
            (&pace_min, true),
            (&pace_mmss, false),
            (&avg_hr, true),
            (&max_hr, true),
            (&avg_cadence, true),
            (&gain, true),
            (&loss, true),
            (partial, false),
        ];
        if has_pool {
            cells.extend([("", false); 7]);
        }
        push_dynamic_csv_row(&mut rows, &cells);
        count += 1;
    }

    for lap in &series.laps {
        let is_pool = lap.pool.is_some();
        let section = if is_pool { "pool_length" } else { "lap" };
        let index = lap.index.to_string();
        let distance_m = format_decimal(lap.distance_m, 1);
        let distance_km = format_decimal(lap.distance_m / 1000.0, 3);
        let duration_seconds = lap.duration_seconds.to_string();
        let duration_hhmmss = format_hhmmss(lap.duration_seconds);
        let pace = (!is_pool && lap.distance_m > 0.0 && lap.duration_seconds > 0)
            .then(|| (lap.duration_seconds as f64 / 60.0) / (lap.distance_m / 1000.0));
        let pace_min = pace.map(|v| format_decimal(v, 2)).unwrap_or_default();
        let pace_mmss = pace.map(format_pace_mmss).unwrap_or_default();
        let avg_hr = opt_i32(lap.avg_hr);
        let max_hr = opt_i32(lap.max_hr);
        let avg_cadence = lap
            .avg_cadence_spm
            .map(|v| format_decimal(v, 1))
            .unwrap_or_default();

        let (stroke, stroke_count, stroke_rate, dps, swolf, pace_100m, rest_after) =
            if let Some(pool) = &lap.pool {
                (
                    pool.stroke
                        .clone()
                        .or_else(|| pool.stroke_code.map(|c| c.to_string()))
                        .unwrap_or_default(),
                    opt_i32(pool.stroke_count),
                    pool.stroke_rate_spm
                        .map(|v| format_decimal(v, 1))
                        .unwrap_or_default(),
                    pool.distance_per_stroke_m
                        .map(|v| format_decimal(v, 2))
                        .unwrap_or_default(),
                    opt_i32(pool.swolf),
                    pool.pace_s_per_100m
                        .map(|v| format_decimal(v, 1))
                        .unwrap_or_default(),
                    pool.rest_after_seconds
                        .map(|v| v.to_string())
                        .unwrap_or_default(),
                )
            } else {
                Default::default()
            };

        let mut cells: Vec<(&str, bool)> = vec![
            (section, false),
            (&index, true),
            (&lap.start_time, false),
            (&lap.end_time, false),
            (&distance_m, true),
            (&distance_km, true),
            (&duration_seconds, true),
            (&duration_hhmmss, false),
            (&pace_min, true),
            (&pace_mmss, false),
            (&avg_hr, true),
            (&max_hr, true),
            (&avg_cadence, true),
            ("", true),
            ("", true),
            ("", false),
        ];
        if has_pool {
            cells.extend([
                (stroke.as_str(), false),
                (stroke_count.as_str(), true),
                (stroke_rate.as_str(), true),
                (dps.as_str(), true),
                (swolf.as_str(), true),
                (pace_100m.as_str(), true),
                (rest_after.as_str(), true),
            ]);
        }
        push_dynamic_csv_row(&mut rows, &cells);
        count += 1;
    }

    let header = if has_pool {
        format!("{WORKOUT_SPLITS_CSV_HEADER}{WORKOUT_POOL_CSV_EXTRA_HEADER}")
    } else {
        WORKOUT_SPLITS_CSV_HEADER.to_string()
    };
    Ok((format!("{UTF8_BOM}{header}\n{rows}"), count))
}

fn opt_i32(value: Option<i32>) -> String {
    value.map(|v| v.to_string()).unwrap_or_default()
}

fn format_decimal(value: f64, decimals: usize) -> String {
    if !value.is_finite() {
        return String::new();
    }
    let formatted = format!("{value:.decimals$}");
    if decimals == 0 {
        return formatted;
    }
    let trimmed = formatted.trim_end_matches('0').trim_end_matches('.');
    if trimmed == "-0" {
        "0".to_string()
    } else {
        trimmed.to_string()
    }
}

fn format_hhmmss(seconds: i64) -> String {
    if seconds < 0 {
        return String::new();
    }
    format!(
        "{:02}:{:02}:{:02}",
        seconds / 3600,
        (seconds % 3600) / 60,
        seconds % 60
    )
}

fn format_pace_mmss(pace_min_per_km: f64) -> String {
    if !pace_min_per_km.is_finite() || pace_min_per_km <= 0.0 {
        return String::new();
    }
    let total = (pace_min_per_km * 60.0).round() as i64;
    format!("{}'{:02}\"", total / 60, total % 60)
}

fn push_dynamic_csv_row(out: &mut String, cells: &[(&str, bool)]) {
    for (index, &(field, is_numeric)) in cells.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let protected;
        let value: &str = if !is_numeric
            && (field.trim_start().starts_with(['=', '+', '-', '@'])
                || field.starts_with(['\t', '\r', '\n']))
        {
            protected = format!("'{field}");
            &protected
        } else {
            field
        };
        out.push_str(&escape_csv(value));
    }
    out.push('\n');
}

/// 把标准化导出 JSON 转成 GPX 1.1，返回 `(XML, 轨迹点数)`。
///
/// 只有真的解码出 GPS 点的运动才会生成 `<trk>`；一个点都没有时直接报错，
/// 而不是产出一个空轨迹文件。心率只在时间戳与逐点采样**完全一致**时写入
/// Garmin `TrackPointExtension`，不做就近匹配或插值。
pub fn to_gpx(export: &Value) -> Result<(String, usize), String> {
    let data = export
        .get("data")
        .ok_or_else(|| "导出数据结构异常：缺少 data 段".to_string())?;

    let mut tracks = String::new();
    let mut points = 0usize;

    for workout in array(data, "workouts") {
        let route = array(workout, "route");
        if route.is_empty() {
            continue;
        }

        let heart_rates = heart_rate_index(workout);
        let resumes = pause_resume_times(workout);

        let workout_type = text(
            workout
                .get("effective_type")
                .or_else(|| workout.get("workout_type")),
        );
        let start = text(workout.get("start_time"));
        let name = if start.is_empty() {
            workout_type.to_string()
        } else {
            format!("{workout_type} {start}").trim().to_string()
        };

        tracks.push_str("  <trk>\n");
        tracks.push_str(&format!("    <name>{}</name>\n", escape_xml(&name)));
        if !workout_type.is_empty() {
            tracks.push_str(&format!("    <type>{}</type>\n", escape_xml(workout_type)));
        }
        tracks.push_str(&format!(
            "    <desc>workout_id: {}</desc>\n",
            escape_xml(text(workout.get("workout_id")))
        ));
        tracks.push_str("    <trkseg>\n");

        let mut previous: Option<DateTime<FixedOffset>> = None;
        for point in route {
            let (Some(lat), Some(lon)) = (
                point.get("latitude").and_then(Value::as_f64),
                point.get("longitude").and_then(Value::as_f64),
            ) else {
                continue;
            };
            // 最后一道边界：出域或非有限的坐标不写出。解码侧已经截断过，
            // 这里是独立校验，不依赖上游一定干净。
            if !coordinates_in_domain(lat, lon) {
                continue;
            }
            let timestamp = text(point.get("timestamp"));
            let parsed = parse_time(timestamp);

            // 暂停后重新开始记录的点属于新的 trkseg，否则轨迹会跨过休息时间
            // 直接连成一条假直线。
            if let (Some(previous), Some(current)) = (previous, parsed) {
                if point.get("segment_start").and_then(Value::as_bool) == Some(true)
                    || resumes
                        .iter()
                        .any(|resume| *resume > previous && *resume <= current)
                {
                    tracks.push_str("    </trkseg>\n    <trkseg>\n");
                }
            }
            if parsed.is_some() {
                previous = parsed;
            }

            tracks.push_str(&format!(
                "      <trkpt lat=\"{lat:.6}\" lon=\"{lon:.6}\">\n"
            ));
            if let Some(altitude) = point.get("altitude_m").and_then(Value::as_f64) {
                tracks.push_str(&format!("        <ele>{altitude:.1}</ele>\n"));
            }
            if !timestamp.is_empty() {
                tracks.push_str(&format!("        <time>{}</time>\n", escape_xml(timestamp)));
            }
            if let Some(hr) = heart_rates
                .iter()
                .find(|(sample_time, _)| *sample_time == timestamp)
                .map(|(_, hr)| *hr)
            {
                tracks.push_str("        <extensions>\n          <gpxtpx:TrackPointExtension>\n");
                tracks.push_str(&format!("            <gpxtpx:hr>{hr}</gpxtpx:hr>\n"));
                tracks.push_str("          </gpxtpx:TrackPointExtension>\n        </extensions>\n");
            }
            tracks.push_str("      </trkpt>\n");
            points += 1;
        }

        tracks.push_str("    </trkseg>\n  </trk>\n");
    }

    if points == 0 {
        return Err("这段时间没有可导出的 GPS 轨迹（只有含轨迹点的运动才能生成 GPX）".to_string());
    }

    let generated_at = text(export.get("generated_at"));
    let mut gpx = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    gpx.push_str(
        "<gpx version=\"1.1\" creator=\"ZeppBridge\" \
xmlns=\"http://www.topografix.com/GPX/1/1\" \
xmlns:gpxtpx=\"http://www.garmin.com/xmlschemas/TrackPointExtension/v1\">\n",
    );
    if !generated_at.is_empty() {
        gpx.push_str(&format!(
            "  <metadata>\n    <time>{}</time>\n  </metadata>\n",
            escape_xml(generated_at)
        ));
    }
    gpx.push_str(&tracks);
    gpx.push_str("</gpx>\n");

    Ok((gpx, points))
}

fn array<'a>(parent: &'a Value, key: &str) -> &'a [Value] {
    parent
        .get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

/// 字符串字段：`null` 与非字符串一律当空，交给调用方决定是否跳过。
fn text(value: Option<&Value>) -> &str {
    value.and_then(Value::as_str).unwrap_or("")
}

/// 数值字段：`null` / 缺失 / 非数值返回 `None`，让调用方整行跳过而不是写 0。
fn number_text(value: Option<&Value>) -> Option<String> {
    let number = value?.as_f64()?;
    if !number.is_finite() {
        return None;
    }
    if number.fract() == 0.0 && number.abs() < 1e15 {
        Some(format!("{}", number as i64))
    } else {
        Some(format!("{number}"))
    }
}

fn heart_rate_index(workout: &Value) -> Vec<(&str, i64)> {
    array(workout, "samples")
        .iter()
        .filter_map(|sample| {
            let timestamp = sample.get("timestamp")?.as_str()?;
            let heart_rate = sample.get("heart_rate")?.as_i64()?;
            Some((timestamp, heart_rate))
        })
        .collect()
}

fn pause_resume_times(workout: &Value) -> Vec<DateTime<FixedOffset>> {
    array(workout, "pauses")
        .iter()
        .filter_map(|pause| parse_time(text(pause.get("end_time"))))
        .collect()
}

fn parse_time(value: &str) -> Option<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(value).ok()
}

/// 坐标域：纬 ±90、经 ±180，且两个都得是有限值。
fn coordinates_in_domain(latitude: f64, longitude: f64) -> bool {
    latitude.is_finite()
        && longitude.is_finite()
        && latitude.abs() <= 90.0
        && longitude.abs() <= 180.0
}

fn push_row(out: &mut String, fields: &[&str; 9]) {
    push_csv_row(out, fields, false);
}

// Only value cells produced by number_text may bypass text protection.
fn push_numeric_row(out: &mut String, fields: &[&str; 9]) {
    push_csv_row(out, fields, true);
}

fn push_csv_row(out: &mut String, fields: &[&str; 9], numeric_value: bool) {
    for (index, field) in fields.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let protected;
        let value: &str = if !(numeric_value && index == 5)
            && (field.trim_start().starts_with(['=', '+', '-', '@'])
                || field.starts_with(['\t', '\r', '\n']))
        {
            protected = format!("'{field}");
            &protected
        } else {
            field
        };
        out.push_str(&escape_csv(value));
    }
    out.push('\n');
}

fn escape_csv(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ExportDetail, ExportScope, ExportSelection};
    use crate::storage::Database;
    use serde_json::json;

    fn export_with(data: Value) -> Value {
        json!({ "generated_at": "2026-08-24T10:00:00+08:00", "data": data })
    }

    #[test]
    fn regression_markdown_csv_protects_all_text_without_changing_numbers() {
        for dangerous in [
            "=1+1", "+1+1", "-1+1", "@SUM(A1)", "  =1+1", "\ttext", "\rtext", "\ntext", "=\"a,b\"",
        ] {
            let export = export_with(json!({
                "metric_samples": [{"timestamp": dangerous, "metric": dangerous, "value": -2.5, "unit": dangerous, "source_scope": dangerous, "device_label": dangerous}],
                "daily_metrics": [{"date": dangerous, "metric": dangerous, "value": -3, "unit": dangerous, "source_scope": dangerous, "device_label": dangerous}],
                "sleep_sessions": [{"sleep_id": dangerous, "start_time": dangerous, "end_time": dangerous, "score": -4, "source_scope": dangerous, "device_label": dangerous}],
                "workouts": [{"workout_id": dangerous, "start_time": dangerous, "end_time": dangerous, "effective_type": dangerous, "calories": -5, "source_scope": dangerous, "device_label": dangerous}],
                "life_events": [{"id": 1, "title": dangerous, "category": dangerous, "notes": dangerous}]
            }));
            let (csv, count) = to_csv(&export).unwrap();
            assert_eq!(count, 8);
            let safe = escape_csv(&format!("'{dangerous}"));
            assert!(csv.contains(&format!(
                "metric_sample,,{safe},,{safe},-2.5,{safe},{safe},{safe}\n"
            )));
            assert!(csv.contains(&format!(
                "daily_metric,,{safe},,{safe},-3,{safe},{safe},{safe}\n"
            )));
            assert!(csv.contains(&format!(
                "sleep_session,{safe},{safe},{safe},score,-4,score,{safe},{safe}\n"
            )));
            assert!(csv.contains(&format!(
                "workout,{safe},{safe},{safe},workout_type,{safe},,{safe},{safe}\n"
            )));
            assert!(csv.contains(&format!(
                "workout,{safe},{safe},{safe},calories,-5,kcal,{safe},{safe}\n"
            )));
            assert!(csv.contains(&format!("life_event,1,,,title,{safe},,user_authored,\n")));
        }
    }

    #[test]
    fn csv_skips_missing_values_instead_of_writing_zero() {
        let export = export_with(json!({
            "metric_samples": [
                { "metric": "heart_rate", "timestamp": "2026-08-24T09:00:00+08:00",
                  "value": 72, "unit": "bpm", "source_scope": "device", "device_id": null },
                { "metric": "heart_rate", "timestamp": "2026-08-24T09:01:00+08:00",
                  "value": null, "unit": "bpm", "source_scope": "device", "device_id": null }
            ],
            "sleep_sessions": [
                { "sleep_id": "s1", "start_time": "2026-08-23T23:00:00+08:00",
                  "end_time": "2026-08-24T07:00:00+08:00", "score": null,
                  "duration_minutes": 480, "rem_minutes": null, "source_scope": "device" }
            ]
        }));

        let (csv, rows) = to_csv(&export).unwrap();

        assert_eq!(rows, 2, "空值必须整行跳过，不能补零");
        assert!(
            csv.starts_with(UTF8_BOM),
            "缺 BOM 时 Excel 会把中文读成乱码"
        );
        assert!(csv.contains("metric_sample,,2026-08-24T09:00:00+08:00,,heart_rate,72,bpm,device,"));
        assert!(csv.contains("sleep_session,s1,"));
        assert!(!csv.contains(",score,"), "缺失的评分不应出现");
        assert!(!csv.contains(",rem_minutes,"), "未提供的 REM 不应出现");
    }

    #[test]
    fn csv_quotes_fields_containing_separators() {
        let export = export_with(json!({
            "workouts": [
                { "workout_id": "w,1", "workout_type": "户外跑步 \"晨跑\"",
                  "start_time": "2026-08-24T06:00:00+08:00", "end_time": "2026-08-24T07:00:00+08:00",
                  "distance_meters": 5012.5, "calories": null, "source_scope": "device" }
            ]
        }));

        let (csv, rows) = to_csv(&export).unwrap();

        assert_eq!(rows, 2, "类型行 + 距离行；缺失的热量不出行");
        assert!(csv.contains("\"w,1\""), "含逗号的 ID 必须加引号");
        assert!(
            csv.contains("\"户外跑步 \"\"晨跑\"\"\""),
            "引号必须成对转义"
        );
        assert!(csv.contains(",distance_meters,5012.5,meters,"));
    }

    #[test]
    fn csv_refuses_to_write_a_header_only_file() {
        let export = export_with(json!({ "metric_samples": [], "workouts": [] }));
        let error = to_csv(&export).unwrap_err();
        assert!(error.contains("没有可写入 CSV 的记录"), "实际错误：{error}");
    }

    #[test]
    fn csv_preserves_anonymous_device_labels_from_the_export_builder() {
        let db = Database::in_memory().unwrap();
        db.conn
            .execute_batch(
                "INSERT INTO device_identities (alias, serial, device_id, updated_at)
                 VALUES ('private-device-id', 'private-serial', 'private-device-id',
                         '2023-11-05T12:00:00+00:00');
                 INSERT INTO metric_samples
                     (metric, timestamp, value, unit, source_scope, device_id)
                 VALUES ('heart_rate', '2023-11-05T12:00:00+00:00', 72, 'bpm',
                         'device', 'private-device-id');
                 INSERT INTO daily_metrics
                     (date, metric, value, unit, source_scope, device_id)
                 VALUES ('2023-11-05', 'steps', 1234, 'steps', 'device', 'private-device-id');
                 INSERT INTO sleep_sessions
                     (sleep_id, start_time, end_time, duration_minutes, deep_minutes,
                      light_minutes, rem_minutes, awake_minutes, source_scope, device_id)
                 VALUES ('s1', '2023-11-05T00:00:00+00:00', '2023-11-05T07:00:00+00:00',
                         420, 60, 360, 0, 0, 'device', 'private-device-id');
                 INSERT INTO workouts
                     (workout_id, workout_type, start_time, end_time, source_scope, device_id)
                 VALUES ('w1', 'run', '2023-11-05T12:00:00+00:00',
                         '2023-11-05T13:00:00+00:00', 'device', 'private-device-id');",
            )
            .unwrap();
        let selection = ExportSelection {
            scope: Some(ExportScope::date_range("2023-11-01", "2023-11-30")),
            start_date: None,
            end_date: None,
            data_types: ["heart_rate", "steps", "sleep", "workouts"]
                .into_iter()
                .map(str::to_string)
                .collect(),
            detail: ExportDetail::Full,
            include_hidden: false,
        };
        let (encoded, _) = db.build_ai_export(&selection).unwrap();
        let export = serde_json::from_str(&encoded).unwrap();
        let (csv, _) = to_csv(&export).unwrap();

        // Keep the existing column contract, but only put the builder's anonymous
        // label in it. Raw device identifiers must never return via CSV.
        assert_eq!(
            csv.lines().next().unwrap(),
            format!("{UTF8_BOM}{CSV_HEADER}")
        );
        for record_type in ["metric_sample", "daily_metric", "sleep_session", "workout"] {
            let rows: Vec<_> = csv
                .lines()
                .filter(|line| line.starts_with(&format!("{record_type},")))
                .collect();
            assert!(!rows.is_empty(), "missing {record_type}");
            assert!(
                rows.iter().all(|line| line.ends_with(",device_1")),
                "missing device label for {record_type}: {rows:?}"
            );
        }
        assert!(!csv.contains("private-device-id"));
        assert!(!csv.contains("private-serial"));
    }

    #[test]
    fn gpx_emits_points_and_only_matches_heart_rate_on_exact_timestamps() {
        let export = export_with(json!({
            "workouts": [
                {
                    "workout_id": "w1", "workout_type": "outdoor_running",
                    "start_time": "2026-08-24T06:00:00+08:00",
                    "route": [
                        { "timestamp": "2026-08-24T06:00:00+08:00", "latitude": 31.2304,
                          "longitude": 121.4737, "altitude_m": 12.4 },
                        { "timestamp": "2026-08-24T06:00:01+08:00", "latitude": 31.2305,
                          "longitude": 121.4738, "altitude_m": null }
                    ],
                    "samples": [
                        { "timestamp": "2026-08-24T06:00:00+08:00", "heart_rate": 132 },
                        { "timestamp": "2026-08-24T06:00:09+08:00", "heart_rate": 150 }
                    ],
                    "pauses": []
                }
            ]
        }));

        let (gpx, points) = to_gpx(&export).unwrap();

        assert_eq!(points, 2);
        assert!(gpx.contains("<trkpt lat=\"31.230400\" lon=\"121.473700\">"));
        assert!(gpx.contains("<ele>12.4</ele>"));
        assert_eq!(
            gpx.matches("<gpxtpx:hr>").count(),
            1,
            "只有时间戳精确命中的点带心率"
        );
        assert!(gpx.contains("<gpxtpx:hr>132</gpxtpx:hr>"));
        assert!(!gpx.contains("150"), "不得把邻近采样的心率安到别的点上");
    }

    #[test]
    fn gpx_splits_segments_after_a_pause() {
        let export = export_with(json!({
            "workouts": [
                {
                    "workout_id": "w1", "workout_type": "outdoor_running",
                    "route": [
                        { "timestamp": "2026-08-24T06:00:00+08:00", "latitude": 31.0, "longitude": 121.0 },
                        { "timestamp": "2026-08-24T06:10:00+08:00", "latitude": 31.1, "longitude": 121.1 }
                    ],
                    "samples": [],
                    "pauses": [
                        { "start_time": "2026-08-24T06:02:00+08:00",
                          "end_time": "2026-08-24T06:05:00+08:00", "kind": "manual" }
                    ]
                }
            ]
        }));

        let (gpx, points) = to_gpx(&export).unwrap();

        assert_eq!(points, 2);
        assert_eq!(
            gpx.matches("<trkseg>").count(),
            2,
            "暂停两侧不能连成一条假直线"
        );
    }

    #[test]
    fn gpx_refuses_to_write_an_empty_track_and_escapes_xml() {
        let without_route = export_with(json!({
            "workouts": [
                { "workout_id": "w1", "workout_type": "indoor_cycling", "route": [], "samples": [] }
            ]
        }));
        let error = to_gpx(&without_route).unwrap_err();
        assert!(error.contains("没有可导出的 GPS 轨迹"), "实际错误：{error}");

        let with_markup = export_with(json!({
            "workouts": [
                {
                    "workout_id": "a<b&c", "workout_type": "run & walk",
                    "start_time": "2026-08-24T06:00:00+08:00",
                    "route": [{ "timestamp": "2026-08-24T06:00:00+08:00",
                                "latitude": 31.0, "longitude": 121.0 }],
                    "samples": []
                }
            ]
        }));
        let (gpx, _) = to_gpx(&with_markup).unwrap();
        assert!(gpx.contains("run &amp; walk"));
        assert!(gpx.contains("a&lt;b&amp;c"));
        assert!(!gpx.contains("a<b&c"), "未转义的 XML 会让轨迹文件打不开");
    }

    /// 出域坐标是最后一道边界：lat=999 不是地球上的点，不许进 GPX。
    #[test]
    fn gpx_drops_points_outside_the_coordinate_domain() {
        let export = export_with(json!({
            "workouts": [
                {
                    "workout_id": "w1", "workout_type": "outdoor_running",
                    "route": [
                        { "timestamp": "2026-08-24T06:00:00+08:00", "latitude": 31.0,
                          "longitude": 121.0 },
                        { "timestamp": "2026-08-24T06:00:01+08:00", "latitude": 999.0,
                          "longitude": 121.0 }
                    ],
                    "samples": [],
                    "pauses": []
                }
            ]
        }));

        let (gpx, points) = to_gpx(&export).unwrap();

        assert_eq!(points, 1, "lat=999 的点必须被丢掉");
        assert!(gpx.contains("<trkpt lat=\"31.000000\" lon=\"121.000000\">"));
        assert!(!gpx.contains("999.000000"));
    }

    #[test]
    fn workout_splits_csv_exports_km_splits_and_manual_laps_for_excel() {
        use crate::models::{WorkoutLapRow, WorkoutSeriesSummary, WorkoutSplitRow};

        let series = WorkoutSeries {
            workout_id: "w-run-1".into(),
            samples: vec![],
            route: vec![],
            pauses: vec![],
            splits: vec![
                WorkoutSplitRow {
                    index: 1,
                    start_time: "2026-12-07T07:00:00Z".into(),
                    end_time: "2026-12-07T07:05:12Z".into(),
                    distance_m: 1000.0,
                    duration_seconds: 312,
                    pace_min_per_km: Some(5.2),
                    avg_hr: Some(146),
                    max_hr: Some(154),
                    elevation_gain_m: Some(8.5),
                    elevation_loss_m: Some(3.0),
                    partial: false,
                    avg_cadence_spm: Some(174.5),
                },
                WorkoutSplitRow {
                    index: 2,
                    start_time: "2026-12-07T07:05:12Z".into(),
                    end_time: "2026-12-07T07:07:30Z".into(),
                    distance_m: 420.0,
                    duration_seconds: 138,
                    pace_min_per_km: Some(5.476),
                    avg_hr: None,
                    max_hr: None,
                    elevation_gain_m: None,
                    elevation_loss_m: None,
                    partial: true,
                    avg_cadence_spm: None,
                },
            ],
            laps: vec![WorkoutLapRow {
                index: 1,
                start_time: "2026-12-07T07:00:00Z".into(),
                end_time: "2026-12-07T07:04:00Z".into(),
                distance_m: 800.0,
                duration_seconds: 240,
                avg_hr: Some(152),
                max_hr: Some(161),
                avg_cadence_spm: Some(178.0),
                pool: None,
            }],
            summary: WorkoutSeriesSummary::default(),
            climbs: None,
            strength: None,
        };

        let (csv, rows) = to_workout_splits_csv(&series).unwrap();
        assert_eq!(rows, 3);
        assert!(csv.starts_with(UTF8_BOM));
        let lines: Vec<_> = csv.lines().collect();
        assert_eq!(lines[0], format!("{UTF8_BOM}{WORKOUT_SPLITS_CSV_HEADER}"));
        assert!(!lines[0].contains("swolf"), "跑步表不该带泳池列");
        assert!(lines[1].starts_with(
            "km_split,1,2026-12-07T07:00:00Z,2026-12-07T07:05:12Z,1000,1,312,00:05:12,5.2,\"5'12\"\"\",146,154,174.5,8.5,3,false"
        ));
        assert!(
            lines[2].ends_with(",,,,,,true"),
            "缺失的心率、步频、海拔必须留空而非补 0: {}",
            lines[2]
        );
        assert!(lines[3].starts_with(
            "lap,1,2026-12-07T07:00:00Z,2026-12-07T07:04:00Z,800,0.8,240,00:04:00,5,\"5'00\"\"\",152,161,178,,,"
        ));
    }

    #[test]
    fn workout_splits_csv_exports_pool_lengths_and_protects_formulas() {
        use crate::decoder::PoolLength;
        use crate::models::{WorkoutLapRow, WorkoutSeriesSummary};

        let series = WorkoutSeries {
            workout_id: "w-swim-1".into(),
            samples: vec![],
            route: vec![],
            pauses: vec![],
            splits: vec![],
            laps: vec![WorkoutLapRow {
                index: 1,
                start_time: "=2026-12-07T19:30:00Z".into(),
                end_time: "2026-12-07T19:30:32Z".into(),
                distance_m: 25.0,
                duration_seconds: 32,
                avg_hr: Some(131),
                max_hr: Some(138),
                avg_cadence_spm: None,
                pool: Some(PoolLength {
                    stroke: Some("freestyle".into()),
                    stroke_code: Some(2),
                    stroke_count: Some(19),
                    stroke_rate_spm: Some(35.6),
                    distance_per_stroke_m: Some(1.32),
                    swolf: Some(51),
                    pace_s_per_100m: Some(128.0),
                    swim_ms: Some(32_000),
                    rest_after_seconds: Some(20),
                }),
            }],
            summary: WorkoutSeriesSummary::default(),
            climbs: None,
            strength: None,
        };

        let (csv, rows) = to_workout_splits_csv(&series).unwrap();
        assert_eq!(rows, 1);
        let lines: Vec<_> = csv.lines().collect();
        assert!(lines[0].contains(",stroke,stroke_count,"));
        assert!(lines[1].contains("pool_length,1,'=2026-12-07T19:30:00Z,"));
        assert!(lines[1].ends_with(",freestyle,19,35.6,1.32,51,128,20"));
    }

    #[test]
    fn workout_splits_csv_refuses_empty_series() {
        use crate::models::WorkoutSeriesSummary;

        let empty = WorkoutSeries {
            workout_id: "w-empty".into(),
            samples: vec![],
            route: vec![],
            pauses: vec![],
            splits: vec![],
            laps: vec![],
            summary: WorkoutSeriesSummary::default(),
            climbs: None,
            strength: None,
        };
        let err = to_workout_splits_csv(&empty).unwrap_err();
        assert!(err.contains("没有可导出的分段"), "{err}");
    }
}
