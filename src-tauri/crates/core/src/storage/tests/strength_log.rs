use super::*;
use crate::import::{xunji, ImportSource};
use crate::storage::imports::ImportOptions;
use crate::storage::strength_log::{
    StrengthLog, StrengthLogInput, StrengthLogRejected, StrengthLogSet, StrengthTemplateExercise,
};
use chrono::Duration;

fn set(code: i32, kg: Option<f64>, reps: i32) -> StrengthLogSet {
    StrengthLogSet {
        action_code: code,
        exercise_name: None,
        muscle_group: None,
        reps,
        weight_value: kg,
        weight_unit: "kg".into(),
        duration_seconds: None,
        bodyweight: false,
    }
}

fn named(name: &str, muscle: Option<&str>, kg: f64) -> StrengthLogSet {
    StrengthLogSet {
        action_code: -1,
        exercise_name: Some(name.into()),
        muscle_group: muscle.map(str::to_string),
        ..set(0, Some(kg), 8)
    }
}

/// 从 `ts()` 起第 `from` 到第 `to` 分钟。
fn input(from: i64, to: i64, sets: Vec<StrengthLogSet>) -> StrengthLogInput {
    StrengthLogInput {
        id: None,
        start: ts() + Duration::minutes(from),
        end: ts() + Duration::minutes(to),
        sets,
    }
}

fn now() -> DateTime<Utc> {
    ts() + Duration::days(2)
}

fn save(db: &Database, input: &StrengthLogInput) -> StrengthLog {
    db.save_strength_log(input, now()).unwrap().unwrap()
}

fn reps(db: &Database, id: &str) -> Vec<i32> {
    db.load_workout_strength(id)
        .unwrap()
        .map(|detail| detail.sets.iter().map(|set| set.reps).collect())
        .unwrap_or_default()
}

fn strength_workouts(db: &Database) -> Vec<String> {
    let mut stmt = db
        .conn
        .prepare("SELECT workout_id FROM workouts_visible ORDER BY workout_id")
        .unwrap();
    let rows = stmt.query_map([], |row| row.get(0)).unwrap();
    rows.collect::<std::result::Result<_, _>>().unwrap()
}

/// 手表那条：三十分钟，云端汇总里有一组哑铃弯举 12 次。
fn watch_payload() -> RawRecord {
    RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:run:strength-log".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({"items": [{
            "workoutId": "watch",
            "startTime": ts().timestamp(),
            "endTime": (ts() + Duration::minutes(30)).timestamp(),
            "type": 52,
            "total_group": 1,
            "strength_training_group": "[{\"actionType\":65,\"count\":12}]"
        }]}),
        capability: CapabilityStatus::Verified,
    }
}

fn cloud_sets() -> crate::decoder::DecodedWorkout {
    let mut row = crate::models::StrengthSetRow {
        set_index: 1,
        action_code: 65,
        exercise_key: Some("biceps_curl".into()),
        muscle_group: Some("biceps".into()),
        reps: 12,
        weight_value: None,
        weight_unit: "kg".into(),
        weight_kg: None,
        duration_ms: None,
        avg_hr: Some(101),
        calories_kcal: None,
        exercise_name: None,
        secondary_muscle_groups: Vec::new(),
        bodyweight: None,
    };
    row.set_index = 1;
    crate::decoder::DecodedWorkout {
        strength_sets: vec![row],
        ..Default::default()
    }
}

#[test]
fn a_log_without_a_matching_workout_stands_on_its_own() {
    let db = Database::in_memory().unwrap();
    let mut first = input(
        0,
        40,
        vec![
            set(30, Some(22.0), 10),
            set(30, Some(24.0), 8),
            named("沙袋抱举", Some("back"), 30.0),
        ],
    );
    let log = save(&db, &first);
    assert!(!log.merged);
    assert_eq!(
        log.sets[0].exercise_key.as_deref(),
        Some("dumbbell_bench_press")
    );
    assert_eq!(log.sets[2].exercise_name.as_deref(), Some("沙袋抱举"));
    assert_eq!(
        strength_workouts(&db),
        std::slice::from_ref(&log.workout_id)
    );
    let detail = db.load_workout_strength(&log.workout_id).unwrap().unwrap();
    assert_eq!(
        (detail.total_sets, detail.total_volume_kg),
        (3, Some(652.0))
    );
    assert_eq!(detail.sets[2].muscle_group.as_deref(), Some("back"));
    // 和别的力量训练一样进力量进步；不出现在导入记录里。
    let progress = db.strength_progress(None, now().date_naive()).unwrap();
    assert_eq!(progress.exercises.len(), 2);
    assert!(db.import_batches().unwrap().is_empty());

    // 改：同一条运动，不多出一条。
    first.id = Some(log.id);
    first.end = ts() + Duration::minutes(55);
    first.sets.truncate(1);
    let edited = save(&db, &first);
    assert_eq!(edited.workout_id, log.workout_id);
    assert_eq!(reps(&db, &log.workout_id), [10]);
    assert_eq!(strength_workouts(&db).len(), 1);

    // 保留期清理不碰。
    db.cleanup_old_data(1).unwrap();
    assert_eq!(strength_workouts(&db).len(), 1);

    assert!(db.delete_strength_log(log.id, now()).unwrap());
    assert!(!db.delete_strength_log(log.id, now()).unwrap());
    assert!(strength_workouts(&db).is_empty());
    let orphans: i64 = db
        .conn
        .query_row(
            "SELECT (SELECT COUNT(*) FROM workout_strength_sets) + (SELECT COUNT(*) FROM workout_imports)",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(orphans, 0);
}

#[test]
fn a_watch_workout_that_syncs_later_takes_the_log_over() {
    let db = Database::in_memory().unwrap();
    // 手工记的时间晚了六分钟，和手表重叠 24 分钟。
    let log = save(
        &db,
        &input(6, 40, vec![set(6, Some(60.0), 5), set(6, Some(60.0), 4)]),
    );
    db.save_workout_feedback(
        &serde_json::from_value(serde_json::json!({
            "workout_id": log.workout_id, "rating": 4, "tags": []
        }))
        .unwrap(),
    )
    .unwrap();

    db.insert_raw_record(&watch_payload()).unwrap();
    db.reprocess_raw_records().unwrap();
    // 只剩手表那条，组是录入的那两组；云端汇总说的「弯举 12 次」不会把它换回去。
    assert_eq!(strength_workouts(&db), ["watch"]);
    assert_eq!(reps(&db, "watch"), [5, 4]);
    let progress = db.strength_progress(None, now().date_naive()).unwrap();
    assert_eq!(progress.exercises.len(), 1);
    assert_eq!(progress.exercises[0].action_code, 6);
    let rated: String = db
        .conn
        .query_row("SELECT workout_id FROM workout_feedback", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(rated, "watch");
    // 原始报文还是云端给的那份，没有被改写。
    let raw: i64 = db
        .conn
        .query_row("SELECT COUNT(*) FROM raw_records", [], |row| row.get(0))
        .unwrap();
    assert_eq!(raw, 1);

    // 明细晚到、再重放，录入的组都还在。
    db.replace_workout_series("watch", &cloud_sets()).unwrap();
    db.replace_workout_series("watch", &cloud_sets()).unwrap();
    assert_eq!(reps(&db, "watch"), [5, 4]);

    let day = db
        .strength_log_day(ts().with_timezone(&chrono::Local).date_naive())
        .unwrap();
    assert_eq!(day.logs.len(), 1);
    assert!(day.logs[0].merged);
    assert_eq!(day.logs[0].workout_id, "watch");
    assert_eq!(day.workouts[0].log_id, Some(log.id));

    // 删掉录入，手表那条回到云端给的组。
    db.delete_strength_log(log.id, now()).unwrap();
    assert_eq!(strength_workouts(&db), ["watch"]);
    assert_eq!(reps(&db, "watch"), [12]);
}

#[test]
fn a_log_survives_losing_its_watch_workout() {
    let db = Database::in_memory().unwrap();
    db.insert_raw_record(&watch_payload()).unwrap();
    db.reprocess_raw_records().unwrap();
    let log = save(&db, &input(0, 30, vec![set(6, Some(60.0), 5)]));
    assert!(log.merged);

    // 手表那条其实不是力量训练：录入的自己立一条，那条恢复原样。
    let edit = db
        .edit_workouts(&["watch".into()], Some(Some("run")), None)
        .unwrap();
    let own = format!("strength-log-{}", log.id);
    // zepp_type = 52 仍然算力量训练，改类型不拆。
    assert_eq!(reps(&db, "watch"), [5]);
    db.undo_workout_edit(&edit.id).unwrap();

    // 藏起来不等于没练：还记在那条上，不另冒出一条。
    db.edit_workouts(&["watch".into()], None, Some(true))
        .unwrap();
    assert!(strength_workouts(&db).is_empty());
    db.edit_workouts(&["watch".into()], None, Some(false))
        .unwrap();

    // 保留期清掉手表那条。
    db.cleanup_old_data(1).unwrap();
    assert_eq!(strength_workouts(&db), std::slice::from_ref(&own));
    assert_eq!(reps(&db, &own), [5]);
}

#[test]
fn moving_a_log_away_gives_the_watch_workout_back() {
    let db = Database::in_memory().unwrap();
    let mut watch = workout_with_type(None, "strength", "numeric_mapped");
    watch.workout_id = "watch".into();
    db.insert_workout(&watch).unwrap();
    db.replace_workout_series("watch", &cloud_sets()).unwrap();
    let mut entry = input(0, 30, vec![set(6, Some(60.0), 5)]);
    let log = save(&db, &entry);
    assert_eq!(reps(&db, "watch"), [5]);
    entry.id = Some(log.id);
    entry.start = ts() + Duration::minutes(100);
    entry.end = ts() + Duration::minutes(130);
    let moved = save(&db, &entry);
    assert!(!moved.merged);
    assert_eq!(reps(&db, "watch"), [12]);
    assert_eq!(reps(&db, &moved.workout_id), [5]);

    // 改成别的运动的那条不再收录入。
    entry.start = ts();
    entry.end = ts() + Duration::minutes(30);
    assert!(save(&db, &entry).merged);
    db.edit_workouts(&["watch".into()], Some(Some("yoga")), None)
        .unwrap();
    assert_eq!(reps(&db, "watch"), [12]);
    assert_eq!(strength_workouts(&db).len(), 2);
}

fn xunji_file(minutes: i64) -> crate::import::ParsedFile {
    let start = ts() + Duration::minutes(minutes);
    xunji::parse_day(&serde_json::json!({"trains": [{
        "title": "胸",
        "start": start.timestamp_millis(),
        "end": (start + Duration::minutes(40)).timestamp_millis(),
        "movements": [{"name": "杠铃卧推", "sets": [
            {"weight": 70, "reps": 3, "done": true},
            {"weight": 70, "reps": 2, "done": true}
        ]}]
    }]}))
}

#[test]
fn imported_strength_workouts_and_a_log_become_one() {
    let db = Database::in_memory().unwrap();
    let log = save(&db, &input(0, 40, vec![set(6, Some(60.0), 5)]));
    // 手工录入自己建的那条不把导入挡成「重复」。
    let report = db
        .import_activities(ImportSource::Xunji, None, xunji_file(0), now())
        .unwrap();
    assert_eq!((report.added, report.duplicates), (1, 0));
    let imported = format!("import-{}-1", report.batch_id.unwrap());
    assert_eq!(strength_workouts(&db), std::slice::from_ref(&imported));
    assert_eq!(reps(&db, &imported), [5]);
    // 撤销导入：录入的还在。
    db.undo_import_batch(report.batch_id.unwrap(), now())
        .unwrap();
    assert_eq!(
        strength_workouts(&db),
        std::slice::from_ref(&log.workout_id)
    );

    // 训记的组补进手表、上面又盖着录入的：一层层拆开都对。
    db.insert_raw_record(&watch_payload()).unwrap();
    db.reprocess_raw_records().unwrap();
    db.replace_workout_series("watch", &cloud_sets()).unwrap();
    assert_eq!(reps(&db, "watch"), [5]);
    let fill = db
        .import_activities_with(
            ImportSource::Xunji,
            None,
            xunji_file(0),
            ImportOptions {
                refresh_same_source: true,
                fill_overlapping_strength: true,
            },
            now(),
        )
        .unwrap();
    assert_eq!(fill.filled, 1);
    assert_eq!(reps(&db, "watch"), [5]);
    db.delete_strength_log(log.id, now()).unwrap();
    assert_eq!(reps(&db, "watch"), [3, 2]);
    db.undo_import_batch(fill.batch_id.unwrap(), now()).unwrap();
    assert_eq!(reps(&db, "watch"), [12]);
}

#[test]
fn bad_entries_are_refused_with_a_reason() {
    let db = Database::in_memory().unwrap();
    let refuse =
        |input: &StrengthLogInput| db.save_strength_log(input, now()).unwrap().unwrap_err();
    let good = set(6, Some(60.0), 5);
    assert_eq!(refuse(&input(0, 30, vec![])), StrengthLogRejected::Empty);
    assert_eq!(
        refuse(&input(0, 30, vec![set(6, Some(60.0), 0)])),
        StrengthLogRejected::Empty
    );
    assert_eq!(
        refuse(&input(30, 0, vec![good.clone()])),
        StrengthLogRejected::Time
    );
    assert_eq!(
        refuse(&input(3 * 1440, 3 * 1440 + 30, vec![good.clone()])),
        StrengthLogRejected::Future
    );
    assert_eq!(
        refuse(&input(0, 30, vec![set(6, Some(9_999.0), 5)])),
        StrengthLogRejected::Range
    );
    // 自由训练、肌肉名、没有名字的自定义动作都不是一个动作。
    for code in [0, 42, 108, 999_999, -1] {
        assert_eq!(
            refuse(&input(0, 30, vec![set(code, None, 5)])),
            StrengthLogRejected::Exercise,
            "{code}"
        );
    }
    save(&db, &input(0, 30, vec![good.clone()]));
    assert_eq!(
        refuse(&input(20, 50, vec![good.clone()])),
        StrengthLogRejected::Overlap
    );
    assert_eq!(
        refuse(&StrengthLogInput {
            id: Some(99),
            ..input(60, 90, vec![good])
        }),
        StrengthLogRejected::Missing
    );
    // 没填重量就是没填，不写成 0。
    let log = save(&db, &input(60, 90, vec![set(62, Some(0.0), 12)]));
    assert_eq!(log.sets[0].weight_kg, None);
}

#[test]
fn templates_and_the_exercise_picker() {
    let db = Database::in_memory().unwrap();
    let exercises = vec![
        StrengthTemplateExercise {
            sets: vec![set(6, Some(60.0), 5), set(6, Some(60.0), 5)],
        },
        StrengthTemplateExercise {
            sets: vec![named("沙袋抱举", Some("back"), 30.0)],
        },
    ];
    let id = db
        .save_strength_template(None, " 推日 ", &exercises, now())
        .unwrap()
        .unwrap();
    assert_eq!(db.strength_templates().unwrap()[0].name, "推日");
    assert_eq!(db.strength_templates().unwrap()[0].exercises, exercises);
    db.save_strength_template(Some(id), "推日 A", &exercises[..1], now())
        .unwrap()
        .unwrap();
    let saved = db.strength_templates().unwrap();
    assert_eq!((saved.len(), saved[0].exercises.len()), (1, 1));
    assert_eq!(
        db.save_strength_template(None, "  ", &exercises, now())
            .unwrap()
            .unwrap_err(),
        StrengthLogRejected::TemplateName
    );
    assert!(db.delete_strength_template(id).unwrap());
    assert!(db.strength_templates().unwrap().is_empty());

    let all = db.strength_exercises().unwrap();
    let codes: std::collections::HashSet<i32> = all.iter().map(|e| e.action_code).collect();
    assert_eq!(codes.len(), all.len(), "同一个动作不列两遍");
    assert!(all
        .iter()
        .all(|e| e.look.pose.is_some() && e.muscle_group.is_some()));
    assert!(!codes.contains(&0) && !codes.contains(&42) && codes.contains(&6));

    save(
        &db,
        &input(
            0,
            30,
            vec![
                set(6, Some(60.0), 5),
                set(6, Some(62.5), 4),
                named("沙袋抱举", Some("back"), 30.0),
            ],
        ),
    );
    save(&db, &input(200, 230, vec![set(6, Some(65.0), 3)]));
    let recent = db.recent_strength_exercises(10).unwrap();
    assert_eq!(recent.len(), 2);
    // 同一个动作只给最近那次的组。
    assert_eq!(recent[0].exercise.action_code, 6);
    assert_eq!(recent[0].sets.len(), 1);
    assert_eq!(
        recent[1].exercise.exercise_name.as_deref(),
        Some("沙袋抱举")
    );
    assert_eq!(recent[1].exercise.muscle_group.as_deref(), Some("back"));
}
