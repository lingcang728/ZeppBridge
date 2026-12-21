//! 数据清洗：隐藏小睡、裁剪运动。原始数据一行不动，撤销后逐字节还原，重放后仍然生效。

use super::*;
use crate::decoder::{DecodedWorkout, PauseInterval, RoutePoint, WorkoutSample};
use rusqlite::types::Value as SqlValue;

const ID: &str = "same-workout";

/// 30 分钟、每秒一个点：前 10 分钟跑 3 m/s，中间 10 分钟跑 3 m/s，最后 10 分钟开车 15 m/s。
fn forgot_to_stop(db: &Database) {
    let mut workout = workout_with_type(Some(1), "running", "zepp");
    workout.distance_meters = Some(600.0 * 3.0 * 2.0 + 600.0 * 15.0);
    workout.moving_seconds = Some(1800);
    workout.avg_hr = Some(130);
    workout.max_hr = Some(170);
    workout.calories = Some(400);
    workout.training_load = Some(80.0);
    workout.hr_zones = [(0, 120), (1, 150), (2, 190)]
        .map(|(index, upper_bound_bpm)| HeartRateZoneBucket {
            index,
            upper_bound_bpm,
            seconds: 600,
        })
        .to_vec();
    db.insert_workout(&workout).unwrap();
    db.replace_workout_series(ID, &decoded(0.0)).unwrap();
}

fn decoded(altitude_shift: f64) -> DecodedWorkout {
    let at = |second: i64| ts() + chrono::Duration::seconds(second);
    let metres = |second: i64| {
        if second <= 1200 {
            second as f64 * 3.0
        } else {
            3600.0 + (second - 1200) as f64 * 15.0
        }
    };
    DecodedWorkout {
        start_time: at(0),
        end_time: at(1800),
        samples: (0..=1800)
            .map(|second| WorkoutSample {
                timestamp: at(second),
                heart_rate: Some(if second <= 1200 { 160 } else { 90 }),
                speed: Some(if second <= 1200 { 3.0 } else { 15.0 }),
                pace: None,
                cadence: Some(170.0),
                stride_cm: None,
                altitude_m: Some(10.0 + altitude_shift + second as f64 / 100.0),
                power_watts: None,
                ground_contact_ms: None,
                vertical_oscillation_mm: None,
                vertical_ratio_pct: None,
                equivalent_pace_s_per_km: None,
                distance_m: Some(metres(second)),
            })
            .collect(),
        route: (0..=1800)
            .step_by(10)
            .map(|second| RoutePoint {
                timestamp: at(second),
                latitude: 39.9 + metres(second) / 111_000.0,
                longitude: 116.4,
                altitude_m: None,
                segment_start: second == 0,
            })
            .collect(),
        pauses: vec![PauseInterval {
            start_time: at(590),
            end_time: at(620),
            kind: "manual".into(),
        }],
        ..Default::default()
    }
}

/// 一张表或视图的全部内容，逐值比对用。
fn dump(db: &Database, source: &str) -> Vec<Vec<SqlValue>> {
    let mut stmt = db.conn.prepare(&format!("SELECT * FROM {source}")).unwrap();
    let width = stmt.column_count();
    stmt.query_map([], |row| {
        (0..width)
            .map(|index| row.get::<_, SqlValue>(index))
            .collect::<rusqlite::Result<Vec<_>>>()
    })
    .unwrap()
    .collect::<rusqlite::Result<Vec<_>>>()
    .unwrap()
}

const WORKOUT_SOURCES: [&str; 6] = [
    "workouts_visible",
    "workout_samples_shown",
    "route_points_shown",
    "workout_pauses_shown",
    "workout_laps_shown",
    "workout_splits_shown",
];
const RAW_TABLES: [&str; 8] = [
    "workouts",
    "workout_samples",
    "route_points",
    "workout_pauses",
    "workout_splits",
    "workout_laps",
    "sleep_sessions",
    "sleep_nap_stages",
];

fn dump_all(db: &Database, sources: &[&str]) -> Vec<Vec<Vec<SqlValue>>> {
    sources.iter().map(|source| dump(db, source)).collect()
}

fn trim(db: &Database, from: i64, to: i64) -> TrimOutcome {
    db.trim_workout(
        ID,
        ts() + chrono::Duration::seconds(from),
        ts() + chrono::Duration::seconds(to),
    )
    .unwrap()
}

#[test]
fn trimming_recomputes_the_summary_and_undo_restores_every_byte() {
    let db = Database::in_memory().unwrap();
    forgot_to_stop(&db);
    let raw = dump_all(&db, &RAW_TABLES);
    let shown = dump_all(&db, &WORKOUT_SOURCES);

    let TrimOutcome::Applied(info) = trim(&db, 600, 1200) else {
        panic!("trim refused");
    };
    assert_eq!(info.distance_m, Some(1800.0));
    assert_eq!(info.original_distance_m, Some(12_600.0));
    assert_eq!(dump_all(&db, &RAW_TABLES), raw, "原始行一行都不能动");

    let workout = db.get_workout_detail(ID).unwrap().unwrap();
    assert_eq!(workout.start_time, ts() + chrono::Duration::seconds(600));
    assert_eq!(workout.end_time, ts() + chrono::Duration::seconds(1200));
    assert_eq!(workout.distance_meters, Some(1800.0));
    // 暂停 590–620 只有 20 秒落在范围里。
    assert_eq!(workout.moving_seconds, Some(580));
    assert_eq!(workout.avg_hr, Some(160));
    assert_eq!(workout.max_hr, Some(160));
    assert_eq!(workout.elevation_gain_m, Some(6.0));
    // 算不出来的不编，重算不了的沿用整场并标明。
    assert_eq!(workout.total_steps, None);
    assert_eq!(workout.calories, Some(400));
    assert!(workout.local_trim.is_some());
    let zones: Vec<i64> = workout.hr_zones.iter().map(|z| z.seconds).collect();
    assert_eq!(zones, [0, 0, 601]);

    let series = db.get_workout_series(ID).unwrap();
    assert_eq!(series.samples.len(), 601);
    assert_eq!(series.samples[0].distance_m, Some(0.0));
    assert_eq!(series.samples[600].distance_m, Some(1800.0));
    assert_eq!(series.route.len(), 61);
    assert_eq!(series.splits.len(), 2);
    assert!(series.splits[1].partial);
    assert_eq!(series.splits[0].distance_m, 1000.0);

    assert!(db.remove_workout_trim(ID).unwrap());
    assert!(!db.remove_workout_trim(ID).unwrap());
    assert_eq!(dump_all(&db, &RAW_TABLES), raw);
    assert_eq!(dump_all(&db, &WORKOUT_SOURCES), shown);
}

#[test]
fn personal_records_follow_the_trim() {
    let db = Database::in_memory().unwrap();
    forgot_to_stop(&db);
    // 纪录只看跑步。
    db.conn
        .execute(
            "UPDATE workouts SET workout_type = 'run' WHERE workout_id = ?1",
            [ID],
        )
        .unwrap();
    // 开车那段放慢到 5 m/s：太快的会先被纪录的防错规则挡掉，试不出裁剪的作用。
    let mut decoded = decoded(0.0);
    for (second, sample) in decoded.samples.iter_mut().enumerate().skip(1201) {
        sample.speed = Some(5.0);
        sample.distance_m = Some(3600.0 + (second - 1200) as f64 * 5.0);
    }
    db.replace_workout_series(ID, &decoded).unwrap();
    let best = |db: &Database| serde_json::to_value(db.personal_records().unwrap()).unwrap();
    let with_drive = best(&db);
    // 5 公里整段都在开车那段里，裁掉以后不该再有这一项。
    assert!(with_drive.to_string().contains(ID));
    assert!(matches!(trim(&db, 0, 1200), TrimOutcome::Applied(_)));
    let without = best(&db);
    assert_ne!(with_drive, without);
    assert!(!without.to_string().contains(ID), "{without}");
    db.remove_workout_trim(ID).unwrap();
    assert_eq!(best(&db), with_drive);
}

#[test]
fn a_trim_survives_a_new_series_and_a_missing_one() {
    let db = Database::in_memory().unwrap();
    forgot_to_stop(&db);
    assert!(matches!(trim(&db, 600, 1200), TrimOutcome::Applied(_)));
    let max_altitude = |db: &Database| db.get_workout_detail(ID).unwrap().unwrap().max_altitude_m;
    assert_eq!(max_altitude(&db), Some(22.0));
    // 重拉 / 重放写进新的序列：覆盖还在，值按新序列重算。
    db.replace_workout_series(ID, &decoded(100.0)).unwrap();
    assert_eq!(max_altitude(&db), Some(122.0));
    // 重放先删运动行再插：覆盖不跟着走。
    db.conn
        .execute("DELETE FROM workouts WHERE workout_id = ?1", [ID])
        .unwrap();
    forgot_to_stop(&db);
    let workout = db.get_workout_detail(ID).unwrap().unwrap();
    assert_eq!(workout.distance_meters, Some(1800.0));
    // 序列被清空（比如保留期清理）：不拿空数据覆盖已经算好的值。
    db.replace_workout_series(
        ID,
        &DecodedWorkout {
            start_time: ts(),
            end_time: ts(),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        db.get_workout_detail(ID).unwrap().unwrap().distance_meters,
        Some(1800.0)
    );
}

#[test]
fn a_trim_outside_the_workout_or_without_data_is_refused() {
    let db = Database::in_memory().unwrap();
    forgot_to_stop(&db);
    assert_eq!(trim(&db, -100, 5000), TrimOutcome::InvalidRange);
    assert_eq!(trim(&db, 600, 630), TrimOutcome::InvalidRange);
    assert_eq!(
        db.trim_workout("nope", ts(), ts()).unwrap(),
        TrimOutcome::WorkoutMissing
    );
    db.conn.execute("DELETE FROM workout_samples", []).unwrap();
    db.conn.execute("DELETE FROM route_points", []).unwrap();
    assert_eq!(trim(&db, 600, 1200), TrimOutcome::NoSeries);
    assert_eq!(db.workout_trim(ID).unwrap(), None, "没裁成不能留下半条覆盖");
}

#[test]
fn exports_show_the_trimmed_workout_and_say_so() {
    let db = Database::in_memory().unwrap();
    forgot_to_stop(&db);
    assert!(matches!(trim(&db, 600, 1200), TrimOutcome::Applied(_)));
    let export = parsed_export(&db, &["workouts"], ExportDetail::Full);
    let workout = &export["data"]["workouts"][0];
    assert_eq!(workout["distance_meters"], 1800.0);
    assert_eq!(workout["local_trim"]["trimmed_by_user"], true);
    assert_eq!(workout["local_trim"]["original_distance_meters"], 12_600.0);
    assert_eq!(export["provenance"]["local_edits"]["trimmed_workouts"], 1);
}

fn sleep(id: &str, start_minute: i64, minutes: i32) -> SleepSession {
    let start = ts() + chrono::Duration::minutes(start_minute);
    SleepSession {
        sleep_id: id.into(),
        start_time: start,
        end_time: start + chrono::Duration::minutes(i64::from(minutes)),
        duration_minutes: minutes,
        score: None,
        deep_minutes: Some(minutes),
        light_minutes: Some(0),
        rem_minutes: None,
        awake_minutes: Some(0),
        source_scope: SourceScope::Device,
        device_id: Some("watch".into()),
        synced_at: None,
        time_in_bed_minutes: None,
        stages: Vec::new(),
        wake_count: None,
    }
}

#[test]
fn a_hidden_nap_leaves_every_statistic_and_comes_back_whole() {
    let db = Database::in_memory().unwrap();
    db.insert_sleep_session(&sleep("night", 0, 420)).unwrap();
    db.insert_sleep_session(&sleep("couch", 900, 40)).unwrap();
    let raw = dump_all(&db, &RAW_TABLES);
    let shown = dump(&db, "sleep_sessions_shown");
    let exported = parsed_export(&db, &["sleep"], ExportDetail::Full);

    assert_eq!(
        db.set_sleep_hidden("nope", None, true).unwrap(),
        HideSleepOutcome::NotFound
    );
    assert_eq!(
        db.set_sleep_hidden("couch", None, true).unwrap(),
        HideSleepOutcome::Done
    );
    assert_eq!(dump_all(&db, &RAW_TABLES), raw);
    assert_eq!(db.count_sleep_sessions().unwrap(), 1);
    assert_eq!(db.hidden_sleep().unwrap().len(), 1);
    let hidden = parsed_export(&db, &["sleep"], ExportDetail::Full);
    assert_eq!(
        hidden["data"]["sleep_sessions"].as_array().unwrap().len(),
        1
    );
    assert!(!hidden["data"].to_string().contains("couch"));
    assert_eq!(
        hidden["provenance"]["local_edits"]["hidden_sleep_in_range"],
        1
    );

    // 要求带上时才带，而且逐条标明。
    let mut selection = export_selection(&["sleep"], ExportDetail::Full);
    selection.include_hidden = true;
    let (with, _) = db.build_ai_export_value(&selection).unwrap();
    let rows = with["data"]["sleep_sessions"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    let marked: Vec<&str> = rows
        .iter()
        .filter(|row| row["hidden_by_user"] == true)
        .filter_map(|row| row["sleep_id"].as_str())
        .collect();
    assert_eq!(marked, ["couch"]);

    db.set_sleep_hidden("couch", None, false).unwrap();
    assert_eq!(dump(&db, "sleep_sessions_shown"), shown);
    assert_eq!(
        parsed_export(&db, &["sleep"], ExportDetail::Full)["data"],
        exported["data"]
    );

    // 超过 4 小时的误判整段睡眠同样可以隐藏并原样放回。
    assert_eq!(
        db.set_sleep_hidden("night", None, true).unwrap(),
        HideSleepOutcome::Done
    );
    assert_eq!(db.count_sleep_sessions().unwrap(), 1);
    assert_eq!(db.hidden_sleep().unwrap().len(), 1);
    assert_eq!(
        db.set_sleep_hidden("night", None, false).unwrap(),
        HideSleepOutcome::Done
    );
    assert_eq!(dump(&db, "sleep_sessions_shown"), shown);
}

#[test]
fn hiding_the_official_nap_does_not_bring_the_old_channel_copy_back() {
    let db = Database::in_memory().unwrap();
    db.insert_sleep_session(&sleep("band:couch", 900, 40))
        .unwrap();
    db.insert_sleep_session(&sleep("official:couch", 900, 38))
        .unwrap();
    db.conn
        .execute(
            "UPDATE sleep_sessions SET provider = 'official' WHERE sleep_id = 'official:couch'",
            [],
        )
        .unwrap();
    assert_eq!(db.count_sleep_sessions().unwrap(), 1);
    db.set_sleep_hidden("official:couch", None, true).unwrap();
    assert_eq!(db.count_sleep_sessions().unwrap(), 0);
}

#[test]
fn one_nap_of_a_day_can_be_hidden_on_its_own() {
    let db = Database::in_memory().unwrap();
    db.insert_sleep_session(&sleep("official:1", 0, 420))
        .unwrap();
    let slice = |start: i64, end: i64| SleepStageSlice {
        stage: "light".into(),
        start_time: ts() + chrono::Duration::minutes(start),
        end_time: ts() + chrono::Duration::minutes(end),
        raw_mode: None,
    };
    db.replace_sleep_nap_stages(
        "official:1",
        &[slice(800, 815), slice(815, 830), slice(1000, 1020)],
    )
    .unwrap();
    let naps = db.sleep_naps("official:1").unwrap();
    assert_eq!(naps.len(), 2, "首尾相接的阶段片是同一段小睡");
    let shown = dump(&db, "sleep_nap_stages_shown");
    db.set_sleep_hidden("official:1", Some(&naps[0].0), true)
        .unwrap();
    assert_eq!(db.get_sleep_nap_stages("official:1").unwrap().len(), 1);
    assert_eq!(db.count_sleep_sessions().unwrap(), 1, "夜间不受影响");
    // 重放整份重写阶段片以后还在。
    db.replace_sleep_nap_stages(
        "official:1",
        &[slice(800, 815), slice(815, 830), slice(1000, 1020)],
    )
    .unwrap();
    assert_eq!(db.get_sleep_nap_stages("official:1").unwrap().len(), 1);
    db.set_sleep_hidden("official:1", Some(&naps[0].0), false)
        .unwrap();
    let strip = |rows: Vec<Vec<SqlValue>>| {
        rows.into_iter()
            .map(|row| row[1..].to_vec())
            .collect::<Vec<_>>()
    };
    assert_eq!(strip(dump(&db, "sleep_nap_stages_shown")), strip(shown));
}

#[test]
fn reopening_does_not_rewrite_unchanged_views() {
    let db = Database::in_memory().unwrap();
    let version = |db: &Database| -> i64 {
        db.conn
            .query_row("PRAGMA schema_version", [], |row| row.get(0))
            .unwrap()
    };
    let before = version(&db);
    db.ensure_overlay_schema().unwrap();
    assert_eq!(version(&db), before);
}
