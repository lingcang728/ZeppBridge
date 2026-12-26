use super::*;
use crate::import::{ImportSource, ParsedActivity, ParsedFile};

fn activity(start: DateTime<Utc>) -> ParsedActivity {
    let gpx = format!(
        r#"<gpx><trk><type>run</type><trkseg>
          <trkpt lat="31" lon="121"><time>{}</time></trkpt>
          <trkpt lat="31.01" lon="121"><time>{}</time></trkpt>
        </trkseg></trk></gpx>"#,
        start.to_rfc3339(),
        (start + chrono::Duration::minutes(6)).to_rfc3339()
    );
    crate::import::gpx::parse_gpx(&gpx, None)
        .activities
        .remove(0)
}

fn file(starts: &[DateTime<Utc>]) -> ParsedFile {
    ParsedFile {
        activities: starts.iter().map(|start| activity(*start)).collect(),
        unreadable: 2,
    }
}

#[test]
fn import_skips_workouts_already_here_and_undo_removes_the_whole_batch() {
    let db = Database::in_memory().unwrap();
    let synced = workout_with_type(None, "run", "numeric_mapped");
    db.insert_workout(&synced).unwrap();
    let minute = chrono::Duration::minutes(1);
    let day = chrono::Duration::days(1);
    // 第一条和云端那条差一分钟（同一次运动），第三条和第二条在同一批里重复。
    let report = db
        .import_activities(
            ImportSource::Gpx,
            Some("a.gpx"),
            file(&[ts() + minute, ts() + day, ts() + day + minute]),
            ts(),
        )
        .unwrap();
    assert_eq!(
        (report.added, report.duplicates, report.unreadable),
        (1, 2, 2)
    );
    let batch = report.batch_id.unwrap();
    let id = format!("import-{batch}-1");
    let stored = db.get_workout_detail(&id).unwrap().unwrap();
    assert_eq!(stored.type_source, "imported");
    assert!(stored.gps_available);
    assert_eq!(
        db.workout_import_sources().unwrap(),
        vec![(id.clone(), "gpx".to_string())]
    );

    // 再导一遍同一份：全是重复，不建空批次。
    let again = db
        .import_activities(ImportSource::Gpx, None, file(&[ts() + day]), ts())
        .unwrap();
    assert_eq!(
        (again.batch_id, again.added, again.duplicates),
        (None, 0, 1)
    );

    assert_eq!(db.undo_import_batch(batch, ts()).unwrap(), 1);
    assert!(db.get_workout_detail(&id).unwrap().is_none());
    let route: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM route_points WHERE workout_id = ?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(route, 0);
    let batches = db.import_batches().unwrap();
    assert_eq!(batches.len(), 1);
    assert!(batches[0].undone_at.is_some());
    // 云端那条不受影响。
    assert!(db.get_workout_detail(&synced.workout_id).unwrap().is_some());
}

#[test]
fn retention_cleanup_keeps_imported_workouts() {
    let db = Database::in_memory().unwrap();
    let old = Utc::now() - chrono::Duration::days(400);
    let report = db
        .import_activities(ImportSource::Fit, None, file(&[old]), Utc::now())
        .unwrap();
    let id = format!("import-{}-1", report.batch_id.unwrap());
    db.cleanup_old_data(30).unwrap();
    // 导入的运动没有云端明细可拉，不算进明细覆盖。
    let coverage = db.workout_detail_coverage().unwrap();
    assert_eq!((coverage.pending, coverage.unavailable), (0, 0));
    assert!(db.get_workout_detail(&id).unwrap().is_some());
    let samples: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM workout_samples WHERE workout_id = ?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(samples, 2);
}

/// 旧版本从备份导入留下的一批：来源名还是当时那个，数据行带着批次号。
fn older_backup_batch(db: &Database) -> i64 {
    db.conn
        .execute(
            "INSERT INTO import_batches(source, file_name, imported_at, added, duplicates, unreadable, health_added)
             VALUES('unstrap', 'backup.zip', ?1, 0, 0, 0, 3)",
            [ts().to_rfc3339()],
        )
        .unwrap();
    db.conn.last_insert_rowid()
}

#[test]
fn the_source_check_keeps_older_sources_and_rejects_unknown_ones() {
    // 新库也会先按 v46 建表、再走 v50 重建：旧来源的批次照样能读。
    let db = Database::in_memory().unwrap();
    db.import_activities(ImportSource::Gpx, Some("a.gpx"), file(&[ts()]), ts())
        .unwrap();
    older_backup_batch(&db);
    let sources: Vec<String> = db
        .import_batches()
        .unwrap()
        .into_iter()
        .map(|batch| batch.source)
        .collect();
    assert_eq!(sources, ["unstrap", "gpx"]);
    let rejected = db.conn.execute(
        "INSERT INTO import_batches(source, imported_at, added, duplicates, unreadable) VALUES('nope', 'x', 0, 0, 0)",
        [],
    );
    assert!(rejected.is_err());
}

fn night(id: &str, start: DateTime<Utc>, hours: i64, device: &str) -> SleepSession {
    let end = start + chrono::Duration::hours(hours);
    SleepSession {
        sleep_id: id.into(),
        start_time: start,
        end_time: end,
        score: None,
        duration_minutes: (hours * 60) as i32,
        deep_minutes: Some(60),
        light_minutes: Some(200),
        rem_minutes: None,
        awake_minutes: Some(10),
        source_scope: SourceScope::Device,
        device_id: Some(device.into()),
        synced_at: None,
        time_in_bed_minutes: None,
        stages: vec![crate::models::SleepStageSlice {
            stage: "deep".into(),
            start_time: start,
            end_time: start + chrono::Duration::hours(1),
            raw_mode: None,
        }],
        wake_count: None,
    }
}

fn imported_rows(db: &Database) -> i64 {
    db.conn
        .query_row(
            "SELECT (SELECT COUNT(*) FROM metric_samples WHERE import_batch_id IS NOT NULL)
                  + (SELECT COUNT(*) FROM daily_metrics WHERE import_batch_id IS NOT NULL)
                  + (SELECT COUNT(*) FROM sleep_sessions WHERE import_batch_id IS NOT NULL)",
            [],
            |r| r.get(0),
        )
        .unwrap()
}

#[test]
fn health_data_from_an_older_import_survives_retention_and_undoes_with_its_batch() {
    let db = Database::in_memory().unwrap();
    let t = ts();
    let later = t + chrono::Duration::days(3);
    let batch = older_backup_batch(&db);
    for (at, of) in [(t, None), (later, Some(batch))] {
        db.conn
            .execute(
                "INSERT INTO metric_samples(metric, timestamp, value, unit, source_scope, device_id, import_batch_id)
                 VALUES('heart_rate', ?1, 60, 'bpm', 'device', 'band', ?2)",
                params![at.to_rfc3339(), of],
            )
            .unwrap();
    }
    db.conn
        .execute(
            "INSERT INTO daily_metrics(date, metric, value, unit, source_scope, device_id, import_batch_id)
             VALUES('2023-11-16', 'resting_hr', 51, 'bpm', 'device', 'band', ?1)",
            [batch],
        )
        .unwrap();
    db.insert_sleep_session(&night("older-night", later, 7, "band"))
        .unwrap();
    db.conn
        .execute(
            "UPDATE sleep_sessions SET import_batch_id = ?1 WHERE sleep_id = 'older-night'",
            [batch],
        )
        .unwrap();
    assert_eq!(db.import_batches().unwrap()[0].health_added, 3);

    // 同步前的探测拿这个时刻比云端：导入的心率不能把它推到后面。
    let newest = db.stream_freshness().unwrap()["heart_rate"]
        .newest_sample_at
        .clone();
    assert_eq!(newest, Some(t.to_rfc3339()));

    // 保留期清理只删同步来的，导入的留着。
    db.cleanup_old_data(30).unwrap();
    assert_eq!(imported_rows(&db), 3);
    let synced: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM metric_samples WHERE import_batch_id IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(synced, 0);

    // 整批撤销：健康数据和睡眠阶段一起删。
    assert_eq!(db.undo_import_batch(batch, t).unwrap(), 0);
    assert_eq!(imported_rows(&db), 0);
    let stages: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM sleep_stages WHERE sleep_id = 'older-night'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(stages, 0);
}

#[test]
fn xunji_strength_sets_keep_their_exercise_names_through_the_database() {
    let db = Database::in_memory().unwrap();
    let start = ts().timestamp_millis();
    let day = serde_json::json!({"trains": [{
        "title": "腿日",
        "start": start,
        "end": start + 3_000_000,
        "movements": [
            {"name": "深蹲", "sets": [{"weight": 80, "reps": 5, "done": true}, {"weight": 80, "reps": 5, "done": true}]},
            {"name": "硬拉", "sets": [{"weight": 100, "reps": 3, "done": true}]}
        ]
    }]});
    let report = db
        .import_activities(
            ImportSource::Xunji,
            None,
            crate::import::xunji::parse_day(&day),
            ts(),
        )
        .unwrap();
    assert_eq!(report.added, 1);
    let id = format!("import-{}-1", report.batch_id.unwrap());
    // 旧版导入只存原名和编号，离线打开也要能补回肌群。
    db.conn
        .execute(
            "UPDATE workout_strength_sets SET exercise_key = NULL, muscle_group = NULL",
            [],
        )
        .unwrap();
    let detail = db.load_workout_strength(&id).unwrap().unwrap();
    assert_eq!(detail.sets.len(), 3);
    assert_eq!(detail.sets[2].exercise_name.as_deref(), Some("硬拉"));
    assert_eq!(detail.sets[2].exercise_key.as_deref(), Some("deadlift"));
    assert_eq!(
        detail.exercise_groups[1].secondary_muscle_groups,
        ["glutes", "back"]
    );
    let today = ts().with_timezone(&Local).date_naive();
    let progress = db.strength_progress(None, today).unwrap();
    assert_eq!(progress.coverage.sets_without_muscle, 0);
    let code = detail.sets[2].action_code;
    let deadlift = progress
        .exercises
        .iter()
        .find(|e| e.action_code == code)
        .unwrap();
    assert_eq!(deadlift.exercise_name.as_deref(), Some("硬拉"));
    assert_eq!(deadlift.muscle_group.as_deref(), Some("legs"));
    assert_eq!(deadlift.secondary_muscle_groups, ["glutes", "back"]);

    use crate::storage::strength_actions::StrengthActionLocal;
    db.save_strength_action_local(&StrengthActionLocal {
        action_code: code,
        alias: Some("自定名称".into()),
        muscle_group: Some("glutes".into()),
        ..Default::default()
    })
    .unwrap();
    let edited = db.strength_progress(None, today).unwrap();
    let edited = edited
        .exercises
        .iter()
        .find(|e| e.action_code == code)
        .unwrap();
    assert_eq!(edited.alias.as_deref(), Some("自定名称"));
    assert_eq!(edited.muscle_group.as_deref(), Some("glutes"));
    assert_eq!(edited.secondary_muscle_groups, ["back"]);
    db.save_strength_action_local(&StrengthActionLocal {
        action_code: code,
        merge_into: Some(61),
        ..Default::default()
    })
    .unwrap();
    assert!(db
        .strength_progress(None, today)
        .unwrap()
        .exercises
        .iter()
        .any(|e| e.action_code == 61));
    assert_eq!(
        db.load_workout_strength(&id).unwrap().unwrap().sets[2].action_code,
        code
    );
    let groups: Vec<_> = detail
        .exercise_groups
        .iter()
        .map(|group| (group.exercise_name.clone().unwrap_or_default(), group.sets))
        .collect();
    assert_eq!(
        groups,
        vec![("深蹲".to_string(), 2), ("硬拉".to_string(), 1)]
    );
    assert_eq!(
        db.workout_import_sources().unwrap(),
        vec![(id, "xunji".to_string())]
    );
}

fn xunji_day(start: DateTime<Utc>, minutes: i64, weight: f64) -> ParsedFile {
    let start_ms = start.timestamp_millis();
    crate::import::xunji::parse_day(&serde_json::json!({"trains": [{
        "title": "推日",
        "start": start_ms,
        "end": start_ms + minutes * 60_000,
        "movements": [
            {"name": "杠铃卧推", "sets": [{"weight": weight, "reps": 8, "done": true}]},
            {"name": "引体向上", "sets": [{"weight": null, "reps": 10, "selfWeight": true, "done": true}]}
        ]
    }]}))
}

#[test]
fn reimporting_xunji_updates_the_earlier_import_in_place() {
    use crate::storage::imports::ImportOptions;
    let db = Database::in_memory().unwrap();
    let options = ImportOptions {
        refresh_same_source: true,
        ..Default::default()
    };
    let first = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(ts(), 50, 60.0),
            options,
            ts(),
        )
        .unwrap();
    let id = format!("import-{}-1", first.batch_id.unwrap());
    // 在训记里把卧推改成 65 kg 后重导：同一条运动，新的重量，不算重复。
    let second = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(ts(), 50, 65.0),
            options,
            ts(),
        )
        .unwrap();
    assert_eq!(
        (second.added, second.refreshed, second.duplicates),
        (1, 1, 0)
    );
    let sets = db.load_workout_strength(&id).unwrap().unwrap().sets;
    assert_eq!(sets[0].weight_kg, Some(65.0));
    assert_eq!(sets[1].bodyweight, Some(true));
    assert_eq!(
        db.workout_import_sources().unwrap(),
        vec![(id.clone(), "xunji".to_string())]
    );
    // 撤销第一批不再碰这条（它已经归到第二批）；撤销第二批才删掉。
    assert_eq!(
        db.undo_import_batch(first.batch_id.unwrap(), ts()).unwrap(),
        0
    );
    assert!(db.get_workout_detail(&id).unwrap().is_some());
    assert_eq!(
        db.undo_import_batch(second.batch_id.unwrap(), ts())
            .unwrap(),
        1
    );
    assert!(db.get_workout_detail(&id).unwrap().is_none());
}

#[test]
fn xunji_sets_fill_an_overlapping_watch_workout_and_undo_puts_it_back() {
    use crate::storage::imports::ImportOptions;
    let db = Database::in_memory().unwrap();
    let watch = workout_with_type(None, "strength", "numeric_mapped");
    db.insert_workout(&watch).unwrap();
    // 训记比手表晚 5 分钟按开始，重叠 25 分钟：起点差超过两分钟，不勾补组时另建一条。
    let late = ts() + chrono::Duration::minutes(5);
    let separate = db
        .import_activities(ImportSource::Xunji, None, xunji_day(late, 40, 60.0), ts())
        .unwrap();
    assert_eq!((separate.added, separate.filled), (1, 0));
    db.undo_import_batch(separate.batch_id.unwrap(), ts())
        .unwrap();

    let fill = ImportOptions {
        refresh_same_source: true,
        fill_overlapping_strength: true,
    };
    let report = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(late, 40, 60.0),
            fill,
            ts(),
        )
        .unwrap();
    assert_eq!((report.added, report.filled), (1, 1));
    assert!(db.workout_import_sources().unwrap().is_empty());
    let sets = db
        .load_workout_strength(&watch.workout_id)
        .unwrap()
        .unwrap()
        .sets;
    assert_eq!(sets.len(), 2);
    assert_eq!(sets[0].exercise_name.as_deref(), Some("杠铃卧推"));

    // 云端序列重写（同步 / 重放）后，补进去的组还在。
    db.replace_workout_series(
        &watch.workout_id,
        &crate::decoder::DecodedWorkout::default(),
    )
    .unwrap();
    assert_eq!(
        db.load_workout_strength(&watch.workout_id)
            .unwrap()
            .unwrap()
            .sets
            .len(),
        2
    );
    // 撤销这一批：手表那条回到补之前（没有组），运动本身留着。
    db.undo_import_batch(report.batch_id.unwrap(), ts())
        .unwrap();
    assert!(db
        .load_workout_strength(&watch.workout_id)
        .unwrap()
        .is_none_or(|detail| detail.sets.is_empty()));
    assert!(db.get_workout_detail(&watch.workout_id).unwrap().is_some());
}

#[test]
fn xunji_sets_fill_the_strength_workout_even_when_a_run_overlaps_longer() {
    use crate::storage::imports::ImportOptions;
    let db = Database::in_memory().unwrap();
    let minutes = chrono::Duration::minutes;
    // 训记一小时：前 45 分钟手表记成跑步机，后 30 分钟记成力量训练。
    let mut run = workout_with_type(None, "running", "numeric_mapped");
    run.workout_id = "watch-run".into();
    run.end_time = ts() + minutes(45);
    let mut lift = workout_with_type(None, "strength", "numeric_mapped");
    lift.workout_id = "watch-lift".into();
    lift.start_time = ts() + minutes(30);
    lift.end_time = ts() + minutes(60);
    db.insert_workout(&run).unwrap();
    db.insert_workout(&lift).unwrap();

    let fill = ImportOptions {
        refresh_same_source: true,
        fill_overlapping_strength: true,
    };
    let report = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(ts(), 60, 60.0),
            fill,
            ts(),
        )
        .unwrap();
    assert_eq!((report.added, report.filled), (1, 1));
    assert_eq!(
        db.load_workout_strength("watch-lift")
            .unwrap()
            .unwrap()
            .sets
            .len(),
        2
    );
    assert!(db
        .load_workout_strength("watch-run")
        .unwrap()
        .is_none_or(|detail| detail.sets.is_empty()));
}

#[test]
fn xunji_sets_never_fill_a_run_and_stay_a_record_of_their_own() {
    use crate::storage::imports::ImportOptions;
    let db = Database::in_memory().unwrap();
    // 手表只记了同一刻开始的跑步机，力量那段没记：不补到跑步上，也不当成跑步的重复。
    let mut run = workout_with_type(None, "running", "numeric_mapped");
    run.workout_id = "watch-run".into();
    run.end_time = ts() + chrono::Duration::minutes(45);
    db.insert_workout(&run).unwrap();

    let fill = ImportOptions {
        refresh_same_source: true,
        fill_overlapping_strength: true,
    };
    let first = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(ts(), 60, 60.0),
            fill,
            ts(),
        )
        .unwrap();
    assert_eq!((first.added, first.filled, first.duplicates), (1, 0, 0));
    assert!(db
        .load_workout_strength("watch-run")
        .unwrap()
        .is_none_or(|detail| detail.sets.is_empty()));
    let id = format!("import-{}-1", first.batch_id.unwrap());
    assert_eq!(
        db.load_workout_strength(&id).unwrap().unwrap().sets.len(),
        2
    );

    // 重导不叠加：换掉上一批那条，还是一条训记记录。
    let second = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_day(ts(), 60, 65.0),
            fill,
            ts(),
        )
        .unwrap();
    assert_eq!((second.added, second.refreshed, second.filled), (1, 1, 0));
    assert_eq!(
        db.workout_import_sources().unwrap(),
        vec![(id.clone(), "xunji".to_string())]
    );

    // 撤销只删训记那条，手表的跑步留着。
    assert_eq!(
        db.undo_import_batch(second.batch_id.unwrap(), ts())
            .unwrap(),
        1
    );
    assert!(db.get_workout_detail(&id).unwrap().is_none());
    assert!(db.get_workout_detail("watch-run").unwrap().is_some());
}
