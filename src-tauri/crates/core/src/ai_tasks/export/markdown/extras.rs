//! 锚点运动的「和最近同类跑步比」「前后半程」「爬升段」三张小表（10-28，字段见 `export/workout_extras.rs`），
//! 以及天气、课程名、间歇课的快段与恢复、同一课程的历次（字段见 `export/bundle.rs` 的 `anchor_workout_full`）。

use super::*;

/// 这次运动有没有这几块（决定要不要为它单开一节）。
pub(super) fn present(workout: &Value) -> bool {
    workout.get("local_trim").is_some()
        || workout.get("comparison").is_some()
        || workout.get("climbs").is_some()
        || workout.get("strength").is_some()
        || workout.get("weather").is_some()
        || workout.get("course_title").is_some()
        || workout.get("intervals").is_some()
}

pub(super) fn render(out: &mut String, workout: &Value) {
    conditions(out, workout);
    if let Some(trim) = workout.get("local_trim") {
        let distance = trim
            .get("original_distance_meters")
            .filter(|value| !value.is_null())
            .map(|value| format!(", {} m", cell(value)))
            .unwrap_or_default();
        let whole: Vec<String> = trim
            .get("whole_recording_fields")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .map(cell)
            .collect();
        let _ = writeln!(
            out,
            "Trimmed by the user. Original recording: {}..{}{distance}. Not recomputed, still for the whole recording: {}.\n",
            cell_opt(trim.get("original_start_time")),
            cell_opt(trim.get("original_end_time")),
            whole.join(", ")
        );
    }
    if let Some(comparison) = workout.get("comparison").and_then(Value::as_object) {
        out.push_str("#### Compared with recent similar runs\n\n");
        if let Some(runs) = comparison.get("baseline_runs") {
            let window = comparison
                .get("baseline_window")
                .and_then(|window| window.get("days"))
                .map(|days| format!(" from the previous {} days", cell(days)))
                .unwrap_or_default();
            let _ = writeln!(out, "Baseline: {} comparable runs{window}.\n", cell(runs));
        }
        if let Some(facts) = comparison
            .get("facts")
            .and_then(Value::as_array)
            .filter(|facts| !facts.is_empty())
        {
            object_table(
                out,
                facts,
                &[
                    "fact_id",
                    "metric",
                    "value",
                    "unit",
                    "baseline_value",
                    "delta",
                    "delta_percent",
                    "direction",
                    "evidence_count",
                    "confidence",
                ],
                &[],
            );
        }
        if let Some(drift) = comparison
            .get("heart_rate_drift")
            .and_then(Value::as_object)
        {
            out.push_str("#### First half vs second half\n\n");
            let body = drift
                .iter()
                .map(|(key, value)| vec![key.clone(), cell(value)])
                .collect();
            csv_block(out, &["field".to_string(), "value".to_string()], body);
        } else if let Some(code) = comparison.get("heart_rate_drift_unavailable") {
            let _ = writeln!(
                out,
                "First half vs second half: not computed ({}).\n",
                cell(code)
            );
        }
        if let Some(locks) = comparison
            .get("cadence_lock_spans")
            .and_then(Value::as_array)
            .filter(|locks| !locks.is_empty())
        {
            out.push_str("#### Suspected optical cadence lock\n\n");
            out.push_str("Intervals where optical heart rate closely tracked running cadence (>= 60 s, |HR - cadence| <= 5 bpm after a sharp jump or right after start); excluded from steady-state drift.\n\n");
            object_table(
                out,
                locks,
                &["start_time", "end_time", "avg_hr", "avg_cadence"],
                &[("avg_hr", "bpm"), ("avg_cadence", "spm")],
            );
        }
    }
    intervals(out, workout);
    if let Some(climbs) = workout.get("climbs") {
        out.push_str("#### Climbs and descents\n\n");
        match climbs
            .get("segments")
            .and_then(Value::as_array)
            .filter(|segments| !segments.is_empty())
        {
            Some(segments) => object_table(
                out,
                segments,
                &[
                    "kind",
                    "start_distance_m",
                    "end_distance_m",
                    "elevation_change_m",
                    "average_grade_pct",
                    "moving_seconds",
                ],
                &[
                    ("start_distance_m", "m"),
                    ("end_distance_m", "m"),
                    ("elevation_change_m", "m"),
                    ("average_grade_pct", "%"),
                    ("moving_seconds", "s"),
                    ("vertical_speed_m_per_h", "m/h"),
                    ("average_hr", "bpm"),
                    ("average_pace_min_per_km", "min/km"),
                ],
            ),
            None => {
                let method = climbs.get("method");
                let field = |key: &str| cell_opt(method.and_then(|method| method.get(key)));
                let _ = writeln!(
                    out,
                    "No climb or descent reached the thresholds (at least {} m of elevation change at {} % average grade); the altitude only rolled gently.\n",
                    field("min_change_m"),
                    field("min_grade_pct"),
                );
            }
        }
    }
    if let Some(strength) = workout.get("strength").and_then(Value::as_object) {
        out.push_str("#### Strength training\n\n");
        let mut summary_rows = Vec::new();
        for (key, label) in [
            ("total_sets", "total_sets"),
            ("zepp_total_sets", "zepp_total_sets"),
            ("total_reps", "total_reps"),
            ("total_volume_kg", "total_volume_kg"),
            ("rest_seconds", "rest_seconds"),
        ] {
            if let Some(val) = strength.get(key).filter(|val| !val.is_null()) {
                summary_rows.push(vec![label.to_string(), cell(val)]);
            }
        }
        if !summary_rows.is_empty() {
            csv_block(
                out,
                &["field".to_string(), "value".to_string()],
                summary_rows,
            );
        }
        if let Some(sets) = strength
            .get("sets")
            .and_then(Value::as_array)
            .filter(|sets| !sets.is_empty())
        {
            object_table(
                out,
                sets,
                &[
                    "set_index",
                    "action_code",
                    "exercise_key",
                    "exercise_name",
                    "muscle_group",
                    "secondary_muscle_groups",
                    "reps",
                    "weight_value",
                    "weight_unit",
                    "weight_kg",
                    "duration_ms",
                ],
                &[
                    ("weight_kg", "kg"),
                    ("duration_ms", "ms"),
                    ("avg_hr", "bpm"),
                    ("calories_kcal", "kcal"),
                ],
            );
        } else if let Some(groups) = strength
            .get("exercise_groups")
            .and_then(Value::as_array)
            .filter(|groups| !groups.is_empty())
        {
            object_table(
                out,
                groups,
                &[
                    "action_code",
                    "exercise_key",
                    "exercise_name",
                    "muscle_group",
                    "secondary_muscle_groups",
                    "sets",
                    "total_reps",
                ],
                &[],
            );
        }
    }
}

/// 一行天气、一行课程名（Zepp 课表的名字，同名的几次是同一份课表）。
fn conditions(out: &mut String, workout: &Value) {
    if let Some(weather) = workout.get("weather").and_then(Value::as_object) {
        let field = |key: &str| weather.get(key).filter(|value| !value.is_null()).map(cell);
        let mut parts = Vec::new();
        if let Some(temperature) = field("temperature_c") {
            parts.push(format!("{temperature} °C"));
        }
        if let Some(condition) = field("condition") {
            parts.push(condition);
        }
        if let Some(humidity) = field("humidity_pct") {
            parts.push(format!("humidity {humidity} %"));
        }
        if let Some(dew_point) = field("dew_point_c") {
            parts.push(format!("dew point {dew_point} °C"));
        }
        if let Some(speed) = field("wind_speed_kmh") {
            let from = field("wind_direction")
                .map(|direction| format!(" from {direction}"))
                .unwrap_or_default();
            let level = field("wind_level")
                .map(|level| format!(" (force {level})"))
                .unwrap_or_default();
            parts.push(format!("wind {speed} km/h{from}{level}"));
        }
        if !parts.is_empty() {
            let _ = writeln!(out, "Weather during the workout: {}.\n", parts.join(", "));
        }
    }
    if let Some(title) = workout.get("course_title").and_then(Value::as_str) {
        let _ = writeln!(
            out,
            "Structured workout (Zepp course): {}.\n",
            title.replace(['\n', '\r'], " ")
        );
    }
}

/// 间歇课：每个快段和紧跟的恢复一行；同一课程练过两次起，历次一张表。
fn intervals(out: &mut String, workout: &Value) {
    if let Some(intervals) = workout.get("intervals").and_then(Value::as_object) {
        out.push_str("#### Fast reps and recovery\n\n");
        out.push_str("A fast rep is a work segment faster than the workout's average pace and at least 30 s long; its recovery is the segment right after it. hr_drop is the peak heart rate inside the recovery minus the heart rate at its end.\n\n");
        let reps: Vec<Value> = intervals
            .get("reps")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .enumerate()
            .map(|(index, rep)| {
                let mut row = Map::new();
                row.insert("rep".into(), Value::from(index + 1));
                for key in [
                    "lap_index",
                    "distance_m",
                    "moving_ms",
                    "pace_s_per_km",
                    "avg_hr",
                ] {
                    if let Some(value) = rep.get(key) {
                        row.insert(key.into(), value.clone());
                    }
                }
                if let Some(recovery) = rep.get("recovery").and_then(Value::as_object) {
                    for (key, name) in [
                        ("lap_index", "recovery_lap_index"),
                        ("moving_ms", "recovery_ms"),
                        ("peak_hr", "recovery_peak_hr"),
                        ("end_hr", "recovery_end_hr"),
                        ("drop_bpm", "hr_drop"),
                    ] {
                        if let Some(value) = recovery.get(key) {
                            row.insert(name.into(), value.clone());
                        }
                    }
                }
                Value::Object(row)
            })
            .collect();
        object_table(
            out,
            &reps,
            &[
                "rep",
                "lap_index",
                "distance_m",
                "moving_ms",
                "pace_s_per_km",
            ],
            &[
                ("distance_m", "m"),
                ("moving_ms", "ms"),
                ("pace_s_per_km", "s/km"),
                ("avg_hr", "bpm"),
                ("recovery_ms", "ms"),
                ("recovery_peak_hr", "bpm"),
                ("recovery_end_hr", "bpm"),
                ("hr_drop", "bpm"),
            ],
        );
        let mut summary = Vec::new();
        for key in ["fast_pace_s_per_km", "fast_hr_bpm", "recovery_drop_bpm"] {
            if let Some(value) = intervals.get(key).filter(|value| !value.is_null()) {
                summary.push(vec![key.to_string(), cell(value)]);
            }
        }
        if !summary.is_empty() {
            csv_block(out, &["field".to_string(), "value".to_string()], summary);
        }
    }
    if let Some(sessions) = workout
        .get("course_history")
        .and_then(Value::as_array)
        .filter(|sessions| !sessions.is_empty())
    {
        out.push_str("#### Same course, all sessions\n\n");
        out.push_str("Every recorded session of this structured workout, oldest first (this one included), summarised the same way.\n\n");
        object_table(
            out,
            sessions,
            &[
                "workout_id",
                "start_time",
                "fast_reps",
                "fast_pace_s_per_km",
            ],
            &[
                ("fast_pace_s_per_km", "s/km"),
                ("fast_hr_bpm", "bpm"),
                ("recovery_drop_bpm", "bpm"),
            ],
        );
    }
}
