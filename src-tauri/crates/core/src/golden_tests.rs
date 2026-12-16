//! 导出黄金测试：一个全是虚构值的库，导成 JSON / CSV / GPX / FIT / Markdown / unstrap，
//! 和 `golden/` 里存好的结果逐字对比。
//!
//! 夹具覆盖：轨迹和心率、力量逐组、泳池逐趟、跨零点、跨时区（起止带不同偏移）、缺失字段、
//! 用户裁剪和隐藏。有意改了输出时用 `ZB_UPDATE_GOLDEN=1 cargo test -p zeppbridge-core golden`
//! 重写，再看 diff 是不是自己想改的。

use std::path::PathBuf;

use chrono::{DateTime, Duration, Utc};
use serde_json::Value;

use crate::ai_tasks::export::{AiTaskMarkdownParts, AiTaskPromptParts};
use crate::ai_tasks::model::{
    AiTask, AiTaskCategory, AiTaskCategoryRange, AiTaskDetailLevel, AI_TASK_SCHEMA_VERSION,
};
use crate::decoder::{
    DecodedWorkout, PauseInterval, PoolLength, RoutePoint, WorkoutLap, WorkoutSample,
};
use crate::export_fit::to_fit;
use crate::export_formats::{to_csv, to_gpx};
use crate::export_unstrap::unstrap_files;
use crate::models::{
    DailyMetric, ExportDetail, ExportScope, ExportSelection, MetricSample, SleepSession,
    SleepStageSlice, SourceScope, StrengthSetRow, Workout,
};
use crate::storage::Database;

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn sample(timestamp: DateTime<Utc>, heart_rate: Option<i32>) -> WorkoutSample {
    WorkoutSample {
        timestamp,
        heart_rate,
        speed: None,
        pace: None,
        cadence: None,
        stride_cm: None,
        altitude_m: None,
        power_watts: None,
        ground_contact_ms: None,
        vertical_oscillation_mm: None,
        vertical_ratio_pct: None,
        equivalent_pace_s_per_km: None,
        distance_m: None,
    }
}

fn workout(id: &str, kind: &str, start: DateTime<Utc>, minutes: i64) -> Workout {
    Workout {
        workout_id: id.into(),
        workout_type: kind.into(),
        normalized_type: kind.into(),
        type_source: "string_field".into(),
        effective_type: kind.into(),
        start_time: start,
        end_time: start + Duration::minutes(minutes),
        source_scope: SourceScope::Device,
        ..Default::default()
    }
}

/// 10 分钟户外跑：每分钟一个点，中间停 30 秒，`start` 决定跨不跨零点。
fn outdoor_run(db: &Database, id: &str, start: DateTime<Utc>) {
    db.insert_workout(&Workout {
        distance_meters: Some(1800.0),
        moving_seconds: Some(570),
        calories: Some(120),
        avg_hr: Some(145),
        max_hr: Some(160),
        training_load: Some(18.5),
        gps_available: true,
        ..workout(id, "running", start, 10)
    })
    .unwrap();
    let points = 0..=10i64;
    db.replace_workout_series(
        id,
        &DecodedWorkout {
            start_time: start,
            end_time: start + Duration::minutes(10),
            route: points
                .clone()
                .map(|i| RoutePoint {
                    segment_start: i == 0 || i == 5,
                    timestamp: start + Duration::minutes(i),
                    latitude: 10.0 + i as f64 * 0.001,
                    longitude: 20.0 + i as f64 * 0.0005,
                    altitude_m: (i != 3).then_some(30.0 + i as f64),
                })
                .collect(),
            samples: points
                .map(|i| WorkoutSample {
                    speed: Some(3.0 + i as f64 * 0.01),
                    pace: Some(5.5),
                    cadence: (i != 4).then_some(170.0),
                    stride_cm: Some(105.0),
                    altitude_m: Some(30.0 + i as f64),
                    power_watts: Some(220.0 + i as f64),
                    distance_m: Some(i as f64 * 180.0),
                    ..sample(
                        start + Duration::minutes(i),
                        (i != 2).then_some(135 + i as i32 * 2),
                    )
                })
                .collect(),
            pauses: vec![PauseInterval {
                start_time: start + Duration::seconds(285),
                end_time: start + Duration::seconds(315),
                kind: "manual".into(),
            }],
            ..Default::default()
        },
    )
    .unwrap();
}

/// 两组有重量、一组自重（没有重量和动作）。
fn strength(db: &Database, id: &str, start: DateTime<Utc>) {
    db.insert_workout(&Workout {
        calories: Some(150),
        avg_hr: Some(110),
        max_hr: Some(135),
        ..workout(id, "strength", start, 20)
    })
    .unwrap();
    let set = |index: i32, reps: i32, weight: Option<f64>, action: i32| StrengthSetRow {
        set_index: index,
        action_code: action,
        exercise_key: None,
        muscle_group: None,
        reps,
        weight_value: weight,
        weight_unit: "kg".into(),
        weight_kg: weight,
        duration_ms: Some(30_000 + i64::from(index) * 1000),
        avg_hr: Some(105 + index),
        calories_kcal: None,
        exercise_name: None,
        secondary_muscle_groups: Vec::new(),
        bodyweight: None,
    };
    db.replace_workout_series(
        id,
        &DecodedWorkout {
            start_time: start,
            end_time: start + Duration::minutes(20),
            samples: (0..=4)
                .map(|i| sample(start + Duration::minutes(i * 5), Some(100 + i as i32 * 5)))
                .collect(),
            strength_sets: vec![
                set(1, 10, Some(40.0), 65),
                set(2, 8, Some(42.5), 65),
                set(3, 15, None, 0),
            ],
            ..Default::default()
        },
    )
    .unwrap();
}

/// 泳池三趟：第二趟缺泳姿，第三趟后没有休息。
fn pool(db: &Database, id: &str, start: DateTime<Utc>) {
    db.insert_workout(&Workout {
        distance_meters: Some(75.0),
        avg_hr: Some(120),
        ..workout(id, "pool_swimming", start, 5)
    })
    .unwrap();
    let length = |index: i64, stroke: Option<&str>, rest: Option<i64>| WorkoutLap {
        index: index as i32,
        start_time: start + Duration::seconds((index - 1) * 60),
        end_time: start + Duration::seconds((index - 1) * 60 + 40),
        distance_m: 25.0,
        duration_seconds: 40,
        avg_hr: Some(118 + index as i32),
        max_hr: None,
        pool: Some(PoolLength {
            stroke: stroke.map(str::to_owned),
            stroke_code: stroke.map(|_| 2),
            stroke_count: Some(20 + index as i32),
            swolf: Some(60 + index as i32),
            swim_ms: Some(40_000),
            rest_after_seconds: rest,
            ..Default::default()
        }),
        stats: None,
    };
    db.replace_workout_series(
        id,
        &DecodedWorkout {
            start_time: start,
            end_time: start + Duration::minutes(5),
            samples: (0..=5)
                .map(|i| sample(start + Duration::minutes(i), Some(115 + i as i32)))
                .collect(),
            laps: vec![
                length(1, Some("freestyle"), Some(20)),
                length(2, None, Some(20)),
                length(3, Some("freestyle"), None),
            ],
            ..Default::default()
        },
    )
    .unwrap();
}

fn sleep(db: &Database, id: &str, start: DateTime<Utc>, minutes: i64, score: Option<i32>) {
    db.insert_sleep_session(&SleepSession {
        sleep_id: id.into(),
        start_time: start,
        end_time: start + Duration::minutes(minutes),
        score,
        duration_minutes: minutes as i32 - 10,
        deep_minutes: Some(60),
        light_minutes: Some(minutes as i32 - 70),
        // 没有 REM：不能被写成 0。
        rem_minutes: None,
        awake_minutes: Some(10),
        source_scope: SourceScope::Device,
        device_id: None,
        synced_at: None,
        time_in_bed_minutes: None,
        stages: vec![
            SleepStageSlice {
                stage: "light".into(),
                start_time: start,
                end_time: start + Duration::minutes(30),
                raw_mode: None,
            },
            SleepStageSlice {
                stage: "deep".into(),
                start_time: start + Duration::minutes(30),
                end_time: start + Duration::minutes(90),
                raw_mode: None,
            },
        ],
        wake_count: Some(1),
    })
    .unwrap();
}

/// 全部在本地日 2026-01-10 至 01-20 之间，离选择范围的两头很远：在哪个时区跑都落在范围里。
fn library() -> Database {
    let db = Database::in_memory().unwrap();
    outdoor_run(&db, "run-noon", at("2026-01-10T12:00:00Z"));
    // 跨零点：UTC 和任何整点时区都在某一分钟换日。
    outdoor_run(&db, "run-midnight", at("2026-01-12T23:55:00Z"));
    // 起点带 +05:45 偏移：存进来一律是 UTC。
    strength(&db, "strength-offset", at("2026-01-14T18:15:00+05:45"));
    pool(&db, "pool-lengths", at("2026-01-15T12:00:00Z"));
    // 什么汇总都没有的一条。
    db.insert_workout(&workout(
        "bare",
        "unknown:999",
        at("2026-01-16T12:00:00Z"),
        10,
    ))
    .unwrap();
    // 裁掉头尾各两分钟。
    outdoor_run(&db, "run-trimmed", at("2026-01-18T12:00:00Z"));
    db.trim_workout(
        "run-trimmed",
        at("2026-01-18T12:02:00Z"),
        at("2026-01-18T12:08:00Z"),
    )
    .unwrap();
    sleep(
        &db,
        "sleep-night",
        at("2026-01-13T23:00:00Z"),
        420,
        Some(81),
    );
    sleep(&db, "sleep-noscore", at("2026-01-15T23:30:00Z"), 400, None);
    sleep(&db, "nap-hidden", at("2026-01-17T13:00:00Z"), 100, Some(50));
    db.set_sleep_hidden("nap-hidden", None, true).unwrap();
    for (day, metric, value, unit) in [
        ("2026-01-12", "steps", 8421.0, "steps"),
        ("2026-01-13", "steps", 0.0, "steps"),
        ("2026-01-12", "resting_heart_rate", 52.0, "bpm"),
    ] {
        db.insert_daily_metric(&DailyMetric {
            date: day.into(),
            metric: metric.into(),
            value,
            unit: unit.into(),
            source_scope: SourceScope::Device,
            device_id: None,
        })
        .unwrap();
    }
    for (offset, value) in [(0, 61.0), (60, 64.0), (3600, 70.0)] {
        db.insert_metric_sample(&MetricSample {
            metric: "heart_rate".into(),
            timestamp: at("2026-01-13T12:00:00Z") + Duration::seconds(offset),
            value,
            unit: "bpm".into(),
            source_scope: SourceScope::Device,
            device_id: None,
        })
        .unwrap();
    }
    db
}

fn export(db: &Database, include_hidden: bool) -> Value {
    let selection = ExportSelection {
        scope: Some(ExportScope::date_range("2026-01-01", "2026-01-31")),
        start_date: None,
        end_date: None,
        data_types: ["heart_rate", "daily_activity", "sleep", "workouts"]
            .map(String::from)
            .to_vec(),
        detail: ExportDetail::Full,
        include_hidden,
    };
    let (text, _) = db.build_ai_export(&selection).unwrap();
    let mut value: Value = serde_json::from_str(&text).unwrap();
    // 同一 UTC 结束时刻在各台机器上可能是不同的日历日。先独立核对本地醒来日，
    // 再把通过校验的字段固定下来，避免把生成样本的机器时区写进黄金文件。
    for row in value["data"]["sleep_sessions"].as_array_mut().unwrap() {
        let end = at(row["end_time"].as_str().unwrap());
        assert_eq!(
            row["date"],
            end.with_timezone(&chrono::Local).date_naive().to_string()
        );
        row["date"] = Value::String("<local-wake-day>".into());
    }
    freeze(&mut value);
    value
}

/// 生成时刻、写库时刻每次都不同，换成占位。
fn freeze(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for (key, item) in map.iter_mut() {
                let volatile = matches!(
                    key.as_str(),
                    "generated_at" | "trimmed_at" | "synced_at" | "app_version"
                );
                if volatile && item.is_string() {
                    *item = Value::String("<volatile>".into());
                } else {
                    freeze(item);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(freeze),
        _ => {}
    }
}

fn check(name: &str, actual: &str) {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("src")
        .join("golden")
        .join(name);
    let actual = actual.replace("\r\n", "\n");
    if std::env::var_os("ZB_UPDATE_GOLDEN").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, &actual).unwrap();
        return;
    }
    let expected = std::fs::read_to_string(&path)
        .unwrap_or_else(|_| panic!("缺少 {}", path.display()))
        .replace("\r\n", "\n");
    if let Some((line, (want, got))) = expected
        .lines()
        .zip(actual.lines())
        .enumerate()
        .find(|(_, (want, got))| want != got)
    {
        panic!(
            "{name} 第 {} 行变了\n期望 {want}\n实际 {got}\n有意改的话用 ZB_UPDATE_GOLDEN=1 重写",
            line + 1
        );
    }
    assert_eq!(
        expected.lines().count(),
        actual.lines().count(),
        "{name} 的行数变了"
    );
}

#[test]
fn golden_json() {
    let db = library();
    let text = serde_json::to_string_pretty(&export(&db, false)).unwrap();
    assert!(!text.contains("nap-hidden"));
    check("export.json", &text);
}

/// 要求带上隐藏的小睡时，只多出那一条并标明。
#[test]
fn golden_json_with_hidden_sleep() {
    let value = export(&library(), true);
    let hidden: Vec<&Value> = value["data"]["sleep_sessions"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|session| session["hidden_by_user"] == true)
        .collect();
    check(
        "hidden_sleep.json",
        &serde_json::to_string_pretty(&hidden).unwrap(),
    );
}

#[test]
fn golden_csv() {
    check("export.csv", &to_csv(&export(&library(), false)).unwrap().0);
}

#[test]
fn golden_gpx() {
    check("export.gpx", &to_gpx(&export(&library(), false)).unwrap().0);
}

/// FIT 是二进制：逐条消息写成文字再比，改了哪个字段一眼看得出来。
#[test]
fn golden_fit() {
    let (files, _) = to_fit(&export(&library(), false)).unwrap();
    let mut text = String::new();
    for (name, bytes) in &files {
        text.push_str(&format!("== {name}\n{}", dump_fit(bytes)));
    }
    check("export.fit.txt", &text);
}

#[test]
fn golden_unstrap() {
    let today = chrono::NaiveDate::from_ymd_opt(2026, 2, 1).unwrap();
    let files = unstrap_files(&library(), None, today).unwrap();
    let text: String = files
        .files
        .iter()
        // 按天的健康表以本机时区切天，各自的测试已经覆盖；这里只锁运动两张表。
        .filter(|(name, _)| name.starts_with("workout"))
        .map(|(name, text)| format!("== {name}\n{text}"))
        .collect();
    check("export.unstrap.txt", &text);
}

/// 交给 AI 的 Markdown。窗口锚在运动上；日期按本机时区归日，所以只用中午的几场。
#[test]
fn golden_markdown() {
    let db = library();
    let task = AiTask {
        schema_version: AI_TASK_SCHEMA_VERSION,
        id: "golden".into(),
        title: "golden".into(),
        template_id: None,
        workout_ids: vec![
            "run-noon".into(),
            "strength-offset".into(),
            "pool-lengths".into(),
            "run-trimmed".into(),
        ],
        categories: vec![AiTaskCategoryRange {
            category: AiTaskCategory::Workout,
            enabled: true,
            days_before: 0,
            include_workout_day: true,
            excluded_metrics: Vec::new(),
            picked_days: Vec::new(),
        }],
        detail_level: AiTaskDetailLevel::Detailed,
        prompt: "golden".into(),
        personal_note: "note".into(),
        attachments: Vec::new(),
        include_precise_gps: false,
        mcp_shared: false,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let dir = std::env::temp_dir().join(format!(
        "zb-golden-{}-{}",
        std::process::id(),
        crate::unique_suffix()
    ));
    let parts = AiTaskPromptParts {
        markdown: Some(AiTaskMarkdownParts {
            guide: None,
            token_budget: 1_000_000,
        }),
        ..Default::default()
    };
    let result = db
        .ai_task_prepare_plan(&task, "", &parts, &dir)
        .unwrap()
        .finish()
        .unwrap();
    let file = walk(&dir)
        .into_iter()
        .find(|path| path.extension().is_some_and(|ext| ext == "md"))
        .unwrap_or_else(|| panic!("没有写出 .md：{result:?}"));
    let text = std::fs::read_to_string(file).unwrap();
    std::fs::remove_dir_all(&dir).unwrap();
    let text: String = text
        .lines()
        .map(|line| {
            let volatile = ["generated_at", "trimmed_at"]
                .iter()
                .any(|key| line.contains(key));
            if volatile {
                format!("{}<volatile>\n", line.split(':').next().unwrap_or_default())
            } else {
                format!("{line}\n")
            }
        })
        .collect();
    check("task.md", &text);
}

fn walk(dir: &std::path::Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).unwrap().flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk(&path));
        } else {
            out.push(path);
        }
    }
    out
}

/// 把 FIT 逐条消息写成文字。
fn dump_fit(bytes: &[u8]) -> String {
    let mut cursor = std::io::Cursor::new(bytes);
    let fit = rustyfit::Decoder::new()
        .decode(&mut embedded_io_adapters::std::FromStd::new(&mut cursor))
        .unwrap()
        .unwrap();
    let mut text = String::new();
    for message in &fit.messages {
        let mut fields: Vec<(u8, String)> = message
            .fields
            .iter()
            .map(|field| (field.num, format!("{:?}", field.value)))
            .collect();
        fields.sort();
        let fields: Vec<String> = fields
            .into_iter()
            .map(|(num, value)| format!("{num}={value}"))
            .collect();
        text.push_str(&format!("{:?}: {}\n", message.num, fields.join(" ")));
    }
    text
}
