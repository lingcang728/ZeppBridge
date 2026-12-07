//! #140：用户的 .fit 修正要顶住同步和重放，撤销后云端原值原样回来。

use super::*;
use crate::export_fit::{decode_fit_file, to_fit};

fn insert_cloud_workout(db: &Database) {
    db.insert_raw_record(&RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:run:fit-fixture".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": [{
                "trackid": 1_700_000_000i64,
                "end_time": 1_700_000_600i64,
                "type": 1,
                "dis": "2600"
            }]
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "workout_detail:1700000000:run.huami.com".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": {
                "trackid": 1_700_000_000i64,
                "time": "0;300;300;",
                "heart_rate": "0,150;300,2;300,-2;"
            }
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();
}

/// 一份「被修正过」的文件：同一个起点，距离 2200 m，中间停了 20 秒。
fn corrected_fit() -> Vec<u8> {
    let export = serde_json::json!({ "data": { "workouts": [{
        "workout_id": "1700000000",
        "workout_type": "running",
        "effective_type": "running",
        "start_time": "2023-11-14T22:13:20+00:00",
        "end_time": "2023-11-14T22:23:20+00:00",
        "distance_meters": 2200.0,
        "samples": [
            { "timestamp": "2023-11-14T22:13:20+00:00", "heart_rate": 140, "distance_m": 0.0 },
            { "timestamp": "2023-11-14T22:18:20+00:00", "heart_rate": 150, "distance_m": 1100.0 },
            { "timestamp": "2023-11-14T22:23:20+00:00", "heart_rate": 160, "distance_m": 2200.0 }
        ],
        "pauses": [{
            "start_time": "2023-11-14T22:15:00+00:00",
            "end_time": "2023-11-14T22:15:20+00:00",
            "kind": "manual"
        }]
    }]}});
    to_fit(&export).unwrap().0.remove(0).1
}

fn distance(db: &Database) -> Option<f64> {
    db.conn
        .query_row(
            "SELECT distance_meters FROM workouts WHERE workout_id = '1700000000'",
            [],
            |row| row.get(0),
        )
        .unwrap()
}

fn pause_count(db: &Database) -> i64 {
    db.conn
        .query_row("SELECT COUNT(*) FROM workout_pauses", [], |row| row.get(0))
        .unwrap()
}

fn strength_set_count(db: &Database) -> i64 {
    db.conn
        .query_row(
            "SELECT COUNT(*) FROM workout_strength_sets WHERE workout_id = '1700000000'",
            [],
            |row| row.get(0),
        )
        .unwrap()
}

/// 一行 62 列的力量训练分组：只填动作、次数、重量、单位和毫秒时长。
fn strength_row(index: usize, weight: f64, reps: i32) -> String {
    let mut cols = vec!["-1".to_string(); 62];
    cols[0] = index.to_string();
    cols[2] = "0".into();
    cols[5] = "0".into();
    cols[21] = format!("{weight:.1}");
    cols[22] = reps.to_string();
    cols[23] = "0".into();
    cols[28] = "65".into();
    cols[43] = "30000".into();
    cols.join(",")
}

/// 云端一场力量训练：两组，动作编号在，重量 40 / 42.5。
fn cloud_strength_workout() -> Database {
    let db = Database::in_memory().unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:run:fit-strength".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": [{
                "trackid": 1_700_000_000i64,
                "end_time": 1_700_000_600i64,
                "type": 52
            }]
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "workout_detail:1700000000:run.huami.com".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": {
                "trackid": 1_700_000_000i64,
                "time": "0;300;300;",
                "heart_rate": "0,110;300,2;300,-2;",
                "strengthSets": "[{}]",
                "lap": format!("{};{}", strength_row(0, 40.0, 10), strength_row(1, 42.5, 8))
            }
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();
    db
}

/// 导入一份不带 set 消息的 FIT，云端的逐组明细（含重量）不能被清空；重放和撤销后也一样。
#[test]
fn a_fit_without_sets_keeps_the_cloud_strength_sets() {
    let db = cloud_strength_workout();
    assert_eq!(strength_set_count(&db), 2);

    let bytes = corrected_fit();
    let imported = decode_fit_file(&bytes).unwrap();
    assert!(imported.decoded.strength_sets.is_empty());
    assert!(matches!(
        db.import_workout_fit("1700000000", None, &bytes, &imported)
            .unwrap(),
        FitOverrideOutcome::Applied(_)
    ));
    assert_eq!(strength_set_count(&db), 2);
    db.reprocess_raw_records().unwrap();
    assert_eq!(strength_set_count(&db), 2);
    let volume = db
        .get_workout_series("1700000000")
        .unwrap()
        .strength
        .and_then(|detail| detail.total_volume_kg);
    assert_eq!(volume, Some(740.0));
    assert!(db.remove_workout_fit("1700000000").unwrap());
    assert_eq!(strength_set_count(&db), 2);
}

/// 带逐组明细的修正文件：`(次数, 公斤)`。
fn fit_with_sets(sets: &[(i32, f64)]) -> Vec<u8> {
    let start = DateTime::from_timestamp(1_700_000_000, 0).unwrap();
    let rows: Vec<_> = sets
        .iter()
        .enumerate()
        .map(|(index, (reps, weight))| {
            serde_json::json!({
                "set_index": index + 1, "reps": reps, "weight_kg": weight,
                "weight_value": weight, "weight_unit": "kg", "duration_ms": 25_000,
            })
        })
        .collect();
    let export = serde_json::json!({ "data": { "workouts": [{
        "workout_id": "1700000000",
        "workout_type": "strength",
        "effective_type": "strength",
        "start_time": start.to_rfc3339(),
        "end_time": (start + chrono::Duration::seconds(600)).to_rfc3339(),
        "samples": [
            { "timestamp": start.to_rfc3339(), "heart_rate": 100 },
            { "timestamp": (start + chrono::Duration::seconds(600)).to_rfc3339(), "heart_rate": 120 }
        ],
        "strength": { "sets": rows }
    }]}});
    to_fit(&export).unwrap().0.remove(0).1
}

fn import_sets(db: &Database, sets: &[(i32, f64)]) {
    let bytes = fit_with_sets(sets);
    let imported = decode_fit_file(&bytes).unwrap();
    assert_eq!(imported.decoded.strength_sets.len(), sets.len());
    assert!(matches!(
        db.import_workout_fit("1700000000", None, &bytes, &imported)
            .unwrap(),
        FitOverrideOutcome::Applied(_)
    ));
}

/// 当前显示的逐组：`(次数, 公斤, 动作编号)`。
fn shown_sets(db: &Database) -> Vec<(i32, Option<f64>, i64)> {
    db.conn
        .prepare(
            "SELECT reps, weight_kg, action_code FROM workout_strength_sets
              WHERE workout_id = '1700000000' ORDER BY set_index",
        )
        .unwrap()
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
}

/// 默认用云端的组；选了文件的就换成文件的次数和重量，动作照组序从云端认领；能换回来。
#[test]
fn sets_can_come_from_the_file_and_go_back_to_the_cloud() {
    let db = cloud_strength_workout();
    let cloud = shown_sets(&db);
    assert!(cloud.iter().all(|set| set.2 != 0));
    import_sets(&db, &[(12, 40.0), (6, 45.0)]);
    assert_eq!(shown_sets(&db), cloud);
    let choice = db.workout_fit_sets("1700000000").unwrap().unwrap();
    assert_eq!(
        (choice.file_sets, choice.cloud_sets, choice.from_file),
        (2, 2, false)
    );

    let choice = db
        .set_workout_fit_sets("1700000000", true)
        .unwrap()
        .unwrap();
    assert!(choice.from_file);
    let expected = vec![(12, Some(40.0), cloud[0].2), (6, Some(45.0), cloud[1].2)];
    assert_eq!(shown_sets(&db), expected);
    let strength = db
        .get_workout_series("1700000000")
        .unwrap()
        .strength
        .unwrap();
    assert_eq!(strength.total_reps, 18);
    assert_eq!(strength.total_volume_kg, Some(750.0));
    // 力量进步和详情页同一个口径，不把文件里的次数按云端汇总改回去。
    let progress = db
        .strength_progress(None, chrono::NaiveDate::from_ymd_opt(2030, 1, 1).unwrap())
        .unwrap();
    let sessions = progress.exercises.iter().flat_map(|e| &e.sessions);
    assert_eq!(sessions.map(|session| session.reps).sum::<i64>(), 18);

    // 重放以后还是用户选的那一份。
    db.reprocess_raw_records().unwrap();
    assert_eq!(shown_sets(&db), expected);

    db.set_workout_fit_sets("1700000000", false).unwrap();
    assert_eq!(shown_sets(&db), cloud);
    assert!(db.remove_workout_fit("1700000000").unwrap());
    assert_eq!(shown_sets(&db), cloud);
    assert_eq!(db.set_workout_fit_sets("1700000000", true).unwrap(), None);
}

/// 组数对不上：头尾次数相同的认领动作，中间那组留作未知，不错位。
#[test]
fn a_different_number_of_sets_claims_only_what_lines_up() {
    let db = cloud_strength_workout();
    let cloud = shown_sets(&db);
    import_sets(&db, &[(10, 41.0), (5, 60.0), (8, 43.0)]);
    db.set_workout_fit_sets("1700000000", true).unwrap();
    assert_eq!(
        shown_sets(&db),
        vec![
            (10, Some(41.0), cloud[0].2),
            (5, Some(60.0), 0),
            (8, Some(43.0), cloud[1].2),
        ]
    );
}

/// 换一份文件重新导入：选择回到默认，不把上一份文件的选择套到新文件上。
#[test]
fn importing_another_file_goes_back_to_the_cloud_sets() {
    let db = cloud_strength_workout();
    let cloud = shown_sets(&db);
    import_sets(&db, &[(12, 40.0), (6, 45.0)]);
    db.set_workout_fit_sets("1700000000", true).unwrap();
    import_sets(&db, &[(9, 40.0), (9, 45.0)]);
    assert_eq!(shown_sets(&db), cloud);
}

#[test]
fn a_hidden_workout_keeps_fit_corrections_during_cloud_replay_and_restore() {
    let db = Database::in_memory().unwrap();
    insert_cloud_workout(&db);
    let bytes = corrected_fit();
    let imported = decode_fit_file(&bytes).unwrap();
    let edit = db
        .edit_workouts(&["1700000000".into()], Some(Some("hiking")), Some(true))
        .unwrap();
    assert!(matches!(
        db.import_workout_fit("1700000000", None, &bytes, &imported)
            .unwrap(),
        FitOverrideOutcome::Applied(_)
    ));
    db.reprocess_raw_records().unwrap();
    assert_eq!(db.count_workouts().unwrap(), 0);
    assert_eq!(distance(&db), Some(2200.0));
    db.undo_workout_edit(&edit.id).unwrap();
    assert!(db
        .get_workout_series("1700000000")
        .unwrap()
        .samples
        .iter()
        .any(|s| s.distance_m == Some(2200.0)));
    assert!(db.remove_workout_fit("1700000000").unwrap());
    assert_eq!(distance(&db), Some(2600.0));
}

#[test]
fn a_fit_correction_survives_replay_and_undo_restores_the_cloud() {
    let db = Database::in_memory().unwrap();
    insert_cloud_workout(&db);
    assert_eq!(distance(&db), Some(2600.0));
    assert_eq!(pause_count(&db), 0);

    let bytes = corrected_fit();
    let imported = decode_fit_file(&bytes).unwrap();
    let outcome = db
        .import_workout_fit("1700000000", Some("river.fit"), &bytes, &imported)
        .unwrap();
    let FitOverrideOutcome::Applied(info) = outcome else {
        panic!("应当接受同一起点的修正文件: {outcome:?}");
    };
    assert_eq!(info.original_distance_m, Some(2600.0));
    assert_eq!(distance(&db), Some(2200.0));
    assert_eq!(pause_count(&db), 1);

    // 重放（推修订号）和再同步都不能把修正冲掉。
    db.reprocess_raw_records().unwrap();
    assert_eq!(distance(&db), Some(2200.0));
    assert_eq!(pause_count(&db), 1);
    let series = db.get_workout_series("1700000000").unwrap();
    assert!(series.samples.iter().any(|s| s.distance_m == Some(2200.0)));

    assert!(db.remove_workout_fit("1700000000").unwrap());
    assert_eq!(distance(&db), Some(2600.0));
    assert_eq!(pause_count(&db), 0);
    assert!(db.workout_fit_override("1700000000").unwrap().is_none());
    // 云端序列回来了：原来的逐秒心率还在。
    let series = db.get_workout_series("1700000000").unwrap();
    assert!(series.samples.iter().any(|s| s.heart_rate == Some(150)));
}

/// 云端改过、明细重拉回来：修正还在，撤销以后拿到的是改过的云端版。
#[test]
fn a_fit_correction_survives_a_refetched_cloud_detail() {
    let db = Database::in_memory().unwrap();
    insert_cloud_workout(&db);
    let bytes = corrected_fit();
    let imported = decode_fit_file(&bytes).unwrap();
    db.import_workout_fit("1700000000", Some("river.fit"), &bytes, &imported)
        .unwrap();
    let payload = serde_json::json!({ "data": {
        "trackid": 1_700_000_000i64, "time": "0;300;300;", "heart_rate": "0,161;300,2;300,-2;"
    } });
    assert!(db
        .detail_can_replace_stored("1700000000", &payload)
        .unwrap());
    db.persist_fetched_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "workout_detail:1700000000:run.huami.com".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload,
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    assert_eq!(distance(&db), Some(2200.0));
    assert_eq!(pause_count(&db), 1);
    let first = |db: &Database| {
        let series = db.get_workout_series("1700000000").unwrap();
        series.samples.first().and_then(|s| s.heart_rate)
    };
    assert_eq!(first(&db), Some(140));
    assert!(db.remove_workout_fit("1700000000").unwrap());
    assert_eq!(first(&db), Some(161));
}

#[test]
fn a_fit_from_another_workout_is_refused() {
    let db = Database::in_memory().unwrap();
    insert_cloud_workout(&db);
    let bytes = corrected_fit();
    let mut imported = decode_fit_file(&bytes).unwrap();
    imported.decoded.start_time += chrono::Duration::hours(3);
    let outcome = db
        .import_workout_fit("1700000000", None, &bytes, &imported)
        .unwrap();
    assert!(matches!(outcome, FitOverrideOutcome::StartMismatch { .. }));
    assert_eq!(distance(&db), Some(2600.0));
    assert!(db.workout_fit_override("1700000000").unwrap().is_none());
}

/// #143：撤销修正时取回的云端序列以高级通道为准，哪怕官方那份拉得更晚。
#[test]
fn undo_restores_the_legacy_series_even_when_the_official_detail_is_newer() {
    let db = Database::in_memory().unwrap();
    insert_cloud_workout(&db);
    db.insert_raw_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "official:sport_detail:1700000000".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "trackId": "1700000000", "startTime": 1_700_000_000i64,
            "samplingTime": "0;300;300;", "heartRate": "0,120;300,2;300,-2;"
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.conn
        .execute(
            "UPDATE raw_records SET fetched_at = '2099-01-01T00:00:00+00:00' WHERE source_key LIKE 'official:%'",
            [],
        )
        .unwrap();
    db.reprocess_raw_records().unwrap();

    let bytes = corrected_fit();
    let imported = decode_fit_file(&bytes).unwrap();
    db.import_workout_fit("1700000000", Some("river.fit"), &bytes, &imported)
        .unwrap();
    assert!(db.remove_workout_fit("1700000000").unwrap());
    let series = db.get_workout_series("1700000000").unwrap();
    assert_eq!(series.samples.first().and_then(|s| s.heart_rate), Some(150));
}

/// #157：编号 47 的山地骑行一路走到 FIT，`sub_sport` 必须是 MOUNTAIN，
/// 不能在中途变回普通骑行的 GENERIC。
#[test]
fn a_mountain_bike_ride_exports_as_cycling_mountain() {
    use rustyfit::profile::{mesgdef, typedef};
    let db = Database::in_memory().unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:ride:mtb-fixture".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": [{ "trackid": 1_700_000_000i64, "end_time": 1_700_000_600i64, "type": 47, "dis": "5000" }]
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "workout_detail:1700000000:ride.huami.com".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": { "trackid": 1_700_000_000i64, "time": "0;300;300;", "heart_rate": "0,130;300,2;300,-2;" }
        }),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();

    let mut selection = export_selection(&["workouts"], ExportDetail::Full);
    selection.scope = Some(ExportScope::Workout {
        workout_id: "1700000000".into(),
    });
    let (encoded, _) = db.build_ai_export(&selection).unwrap();
    let export: serde_json::Value = serde_json::from_str(&encoded).unwrap();
    assert_eq!(
        export["data"]["workouts"][0]["effective_type"],
        "mountain_biking"
    );
    let bytes = to_fit(&export).unwrap().0.remove(0).1;
    let mut cursor = std::io::Cursor::new(bytes);
    let fit = rustyfit::Decoder::new()
        .decode(&mut embedded_io_adapters::std::FromStd::new(&mut cursor))
        .unwrap()
        .unwrap();
    let session = fit
        .messages
        .iter()
        .find(|m| m.num == typedef::MesgNum::SESSION)
        .unwrap();
    let field = |num: u8| {
        session
            .fields
            .iter()
            .find(|f| f.num == num)
            .map(|f| format!("{:?}", f.value))
    };
    assert_eq!(
        field(mesgdef::Session::SPORT),
        Some(format!(
            "{:?}",
            rustyfit::proto::Value::Uint8(typedef::Sport::CYCLING.0)
        ))
    );
    assert_eq!(
        field(mesgdef::Session::SUB_SPORT),
        Some(format!(
            "{:?}",
            rustyfit::proto::Value::Uint8(typedef::SubSport::MOUNTAIN.0)
        ))
    );
}

#[test]
fn a_local_import_survives_two_corrections_and_undo() {
    let db = Database::in_memory().unwrap();
    let mut imported = decode_fit_file(&corrected_fit()).unwrap();
    let start = imported.decoded.start_time;
    let gpx = format!(
        r#"<gpx><trk><trkseg>
      <trkpt lat="0" lon="1"><time>{start}</time></trkpt>
      <trkpt lat="0" lon="1.002"><time>{}</time></trkpt>
    </trkseg></trk></gpx>"#,
        imported.decoded.end_time.to_rfc3339()
    );
    let gpx = gpx.replace(&start.to_string(), &start.to_rfc3339());
    let parsed = crate::import::gpx::parse_gpx(&gpx, None);
    let report = db
        .import_activities(crate::import::ImportSource::Gpx, None, parsed, start)
        .unwrap();
    let id = format!("import-{}-1", report.batch_id.unwrap());
    let original = db.get_workout_series(&id).unwrap();
    for label in ["first.fit", "second.fit"] {
        db.import_workout_fit(&id, Some(label), &corrected_fit(), &imported)
            .unwrap();
    }
    assert!(db.get_workout_series(&id).unwrap().route.is_empty());
    let records = db.export_my_records(start).unwrap();
    assert!(records["tables"]["workout_fit_overrides"][0]
        .get("original_series_json")
        .is_none());
    assert!(db.remove_workout_fit(&id).unwrap());
    assert_eq!(
        serde_json::to_value(db.get_workout_series(&id).unwrap()).unwrap(),
        serde_json::to_value(original).unwrap(),
    );

    db.conn
        .execute_batch(
            "CREATE TRIGGER fail_sample BEFORE INSERT ON workout_samples
                           BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;",
        )
        .unwrap();
    imported.summary.distance_m = Some(10_000.0);
    let before = db.get_workout_detail(&id).unwrap().unwrap().distance_meters;
    assert!(db
        .import_workout_fit(&id, None, &corrected_fit(), &imported)
        .is_err());
    assert!(db.workout_fit_override(&id).unwrap().is_none());
    assert_eq!(
        db.get_workout_detail(&id).unwrap().unwrap().distance_meters,
        before
    );
    assert_eq!(db.get_workout_series(&id).unwrap().route.len(), 2);
}
