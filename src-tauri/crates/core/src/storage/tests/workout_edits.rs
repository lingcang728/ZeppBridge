use super::*;

fn seed(db: &Database, id: &str) -> Workout {
    let mut workout = workout_with_type(Some(1), "running", "numeric_mapped");
    workout.workout_id = id.into();
    workout.distance_meters = Some(1000.0);
    db.insert_workout(&workout).unwrap();
    workout
}

fn ids(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).into()).collect()
}

fn history_count(db: &Database) -> i64 {
    db.conn
        .query_row("SELECT COUNT(*) FROM workout_edit_history", [], |r| {
            r.get(0)
        })
        .unwrap()
}

#[test]
fn batch_edits_roll_back_invalid_ids_and_mid_batch_sql_failures() {
    let db = Database::in_memory().unwrap();
    seed(&db, "a");
    seed(&db, "b");
    assert!(db
        .edit_workouts(&ids(&["a", "missing"]), Some(Some("hiking")), Some(true))
        .is_err());
    assert_eq!(db.count_workouts().unwrap(), 2);
    assert_eq!(history_count(&db), 0);
    assert!(db
        .get_workout_detail("a")
        .unwrap()
        .unwrap()
        .user_override
        .is_none());
    db.conn
        .execute_batch(
            "CREATE TEMP TRIGGER fail_second_edit BEFORE INSERT ON workout_local_state
         WHEN NEW.workout_id = 'b' BEGIN SELECT RAISE(ABORT, 'injected write failure'); END;",
        )
        .unwrap();
    assert!(db
        .edit_workouts(&ids(&["a", "b"]), Some(Some("hiking")), Some(true))
        .is_err());
    assert_eq!(db.count_hidden_workouts().unwrap(), 0);
    assert_eq!(history_count(&db), 0);
    assert!(db
        .get_workout_detail("a")
        .unwrap()
        .unwrap()
        .user_override
        .is_none());
    assert!(db.conn.is_autocommit());
}

#[test]
fn batch_undo_is_atomic_and_can_retry_after_a_write_failure() {
    let db = Database::in_memory().unwrap();
    seed(&db, "a");
    seed(&db, "b");
    let edit = db
        .edit_workouts(&ids(&["a", "b", "a"]), Some(Some(" HIKING ")), Some(true))
        .unwrap();
    assert_eq!(edit.changed, 2);
    db.conn
        .execute_batch(
            "CREATE TEMP TRIGGER fail_second_undo BEFORE UPDATE ON workout_local_state
         WHEN NEW.workout_id = 'b' BEGIN SELECT RAISE(ABORT, 'injected undo failure'); END;",
        )
        .unwrap();
    assert!(db.undo_workout_edit(&edit.id).is_err());
    assert_eq!(db.count_hidden_workouts().unwrap(), 2);
    assert_eq!(
        db.hidden_workouts_page(10, 0).unwrap()[0]
            .user_override
            .as_deref(),
        Some("hiking")
    );
    db.conn
        .execute_batch("DROP TRIGGER fail_second_undo")
        .unwrap();
    assert_eq!(db.undo_workout_edit(&edit.id).unwrap(), 2);
    assert_eq!(db.count_workouts().unwrap(), 2);
    assert!(db.undo_workout_edit(&edit.id).is_err());
}

#[test]
fn undo_rejects_newer_overlapping_edits_even_when_values_return_to_the_same_state() {
    let db = Database::in_memory().unwrap();
    seed(&db, "a");
    seed(&db, "b");
    let first = db
        .edit_workouts(&ids(&["a"]), Some(Some("hiking")), None)
        .unwrap();
    let second = db
        .edit_workouts(&ids(&["a"]), Some(Some("road_cycling")), None)
        .unwrap();
    let third = db
        .edit_workouts(&ids(&["a"]), Some(Some("hiking")), None)
        .unwrap();
    let unrelated = db.edit_workouts(&ids(&["b"]), None, Some(true)).unwrap();
    assert!(db.undo_workout_edit(&first.id).is_err());
    db.undo_workout_edit(&third.id).unwrap();
    db.undo_workout_edit(&second.id).unwrap();
    db.undo_workout_edit(&first.id).unwrap();
    assert!(db
        .get_workout_detail("a")
        .unwrap()
        .unwrap()
        .user_override
        .is_none());
    assert_eq!(db.count_hidden_workouts().unwrap(), 1);
    db.undo_workout_edit(&unrelated.id).unwrap();
}

#[test]
fn hidden_workouts_block_public_series_and_exports_but_keep_internal_detail_writes() {
    let db = Database::in_memory().unwrap();
    let workout = seed(&db, "a");
    db.conn.execute("INSERT INTO workout_hr_zones(workout_id, zone_index, upper_bound_bpm, seconds) VALUES('a', 1, 140, 60)", []).unwrap();
    let edit = db.edit_workouts(&ids(&["a"]), None, Some(true)).unwrap();
    assert!(db.get_workout_detail("a").unwrap().is_none());
    assert!(db.get_recent_workouts(10).unwrap().is_empty());
    assert!(db.get_health_overview().unwrap().coverage.is_none());
    // Storage/backup coverage still knows the original row exists.
    assert!(db
        .local_coverage(ts().date_naive())
        .unwrap()
        .earliest_day
        .is_some());
    assert!(db.workout_hr_zones("a").unwrap().is_empty());
    assert!(db.get_workout_series("a").is_err());
    assert!(
        parsed_export(&db, &["workouts"], ExportDetail::Full)["data"]["workouts"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let selection = ExportSelection {
        scope: Some(ExportScope::Workout {
            workout_id: "a".into(),
        }),
        start_date: None,
        end_date: None,
        data_types: vec!["workouts".into()],
        detail: ExportDetail::Full,
        include_hidden: false,
    };
    assert!(db.build_ai_export(&selection).is_err());
    assert!(db.workout_exists("a").unwrap());
    assert_eq!(db.workout_distance_meters("a").unwrap(), Some(1000.0));
    assert_eq!(db.workout_end_time("a").unwrap(), Some(workout.end_time));
    db.replace_workout_series("a", &crate::decoder::DecodedWorkout::default())
        .unwrap();
    db.conn
        .execute(
            "INSERT INTO workout_samples(workout_id, timestamp, heart_rate) VALUES('a', ?1, 140)",
            [ts().to_rfc3339()],
        )
        .unwrap();
    db.undo_workout_edit(&edit.id).unwrap();
    assert_eq!(db.get_workout_series("a").unwrap().samples.len(), 1);
    assert_eq!(db.workout_hr_zones("a").unwrap().len(), 1);
}

#[test]
fn local_hidden_state_and_cleared_type_survive_upserts_and_retention_reinsertion() {
    let db = Database::in_memory().unwrap();
    let mut workout = seed(&db, "a");
    db.edit_workouts(&ids(&["a"]), Some(Some("hiking")), Some(true))
        .unwrap();
    db.insert_workout(&workout).unwrap();
    assert_eq!(
        db.hidden_workouts_page(10, 0).unwrap()[0]
            .user_override
            .as_deref(),
        Some("hiking")
    );
    db.edit_workouts(&ids(&["a"]), Some(None), None).unwrap();
    workout.user_override = Some("hiking".into());
    db.insert_workout(&workout).unwrap();
    assert!(db.hidden_workouts_page(10, 0).unwrap()[0]
        .user_override
        .is_none());
    db.cleanup_old_data(30).unwrap();
    assert!(!db.workout_exists("a").unwrap());
    db.insert_workout(&workout).unwrap();
    assert_eq!(db.count_workouts().unwrap(), 0);
    assert!(db.hidden_workouts_page(10, 0).unwrap()[0]
        .user_override
        .is_none());
    db.edit_workouts(&ids(&["a"]), None, Some(false)).unwrap();
    assert_eq!(db.count_workouts().unwrap(), 1);
}

#[test]
fn cloud_replay_preserves_hidden_state_and_the_local_override() {
    let db = Database::in_memory().unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workouts".into(), source_key: "sport_history:run:local-edit".into(),
        source_scope: SourceScope::Device, device_id: None, start_utc: ts(), end_utc: None,
        payload: serde_json::json!({"data": [{"trackid": 1700000000i64, "end_time": 1700000600i64, "type": 1, "dis": "2600"}]}),
        capability: CapabilityStatus::Verified,
    }).unwrap();
    db.reprocess_raw_records().unwrap();
    let edit = db
        .edit_workouts(&ids(&["1700000000"]), Some(Some("hiking")), Some(true))
        .unwrap();
    db.reprocess_raw_records().unwrap();
    let hidden = db.hidden_workouts_page(10, 0).unwrap();
    assert_eq!(hidden.len(), 1);
    assert_eq!(hidden[0].user_override.as_deref(), Some("hiking"));
    assert_eq!(db.count_workouts().unwrap(), 0);
    db.undo_workout_edit(&edit.id).unwrap();
    assert_eq!(db.count_workouts().unwrap(), 1);
}

/// 泳池一趟的读数跟着圈存取；普通的圈没有这一项。
#[test]
fn pool_lengths_round_trip_through_the_library() {
    let db = Database::in_memory().unwrap();
    seed(&db, "a");
    let lap = |index: i32, pool: Option<crate::decoder::PoolLength>| crate::decoder::WorkoutLap {
        index,
        start_time: ts(),
        end_time: ts() + chrono::Duration::seconds(40),
        distance_m: 25.0,
        duration_seconds: 40,
        avg_hr: None,
        max_hr: None,
        pool,
        stats: None,
    };
    let pool = crate::decoder::PoolLength {
        stroke: Some("freestyle".into()),
        stroke_code: Some(2),
        stroke_count: Some(14),
        rest_after_seconds: Some(0),
        ..Default::default()
    };
    db.replace_workout_series(
        "a",
        &crate::decoder::DecodedWorkout {
            laps: vec![lap(1, Some(pool.clone())), lap(2, None)],
            ..Default::default()
        },
    )
    .unwrap();
    let laps = db.get_workout_series("a").unwrap().laps;
    assert_eq!(laps[0].pool, Some(pool));
    assert_eq!(laps[1].pool, None);
    // 没有的读数不写成 null，给 AI 的导出里也就不占位置。
    let json = serde_json::to_value(&laps[1]).unwrap();
    assert!(json.get("pool").is_none());
}

/// 运动在 Zepp 里的标题、备注和泳池汇总：从历史摘要和明细读出，列表和详情都拿得到；
/// 云端把标题清空了，本地跟着清空。
#[test]
fn zepp_title_memo_and_pool_summary_reach_list_and_detail() {
    let db = Database::in_memory().unwrap();
    let history = |title: &str| RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:all:titles".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({"data": {"summary": [{
            "trackid": "1700000000", "end_time": "1700001205", "type": 14, "dis": "500",
            "sport_title": title, "swim_pool_length": 25, "swim_style": 2, "total_trips": 20,
            "total_strokes": 306, "swolf": 75, "avg_pace": 2.41, "max_pace": 1.08,
            "freestyle_length": 500, "breast_stroke_length": 0
        }]}}),
        capability: CapabilityStatus::Verified,
    };
    db.insert_raw_record(&history("Morning laps")).unwrap();
    db.insert_raw_record(&RawRecord {
        stream: "workout_detail".into(),
        source_key: "workout_detail:1700000000:run.gps".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({"data": {
            "trackid": 1700000000i64,
            "memo": "{\"groupMemos\":[],\"onlyUpdateSummary\":true,\"summary\":\"kickboard sets\"}"
        }}),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();

    let detail = db
        .get_workout_detail("1700000000")
        .unwrap()
        .expect("有这场");
    assert_eq!(detail.sport_title.as_deref(), Some("Morning laps"));
    assert_eq!(detail.memo.as_deref(), Some("kickboard sets"));
    let swim = detail.swim.expect("泳池汇总");
    assert_eq!(swim.lengths, Some(20));
    assert_eq!(swim.main_stroke.as_deref(), Some("freestyle"));
    let list = db.workouts_page(10, 0).unwrap();
    assert_eq!(list[0].sport_title.as_deref(), Some("Morning laps"));

    db.insert_raw_record(&RawRecord {
        source_key: "sport_history:all:titles-2".into(),
        ..history("")
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();
    let detail = db.get_workout_detail("1700000000").unwrap().unwrap();
    assert_eq!(detail.sport_title, None, "标题在 Zepp 里清空了，这里也清空");
}

/// 历史摘要里的功率、上下坡、课程、个人纪录、外接设备：重放后进详情；云端不再给就跟着清掉。
#[test]
fn history_cloud_summary_reaches_the_detail_and_clears_with_the_cloud() {
    let db = Database::in_memory().unwrap();
    let history = |extra: serde_json::Value| {
        let mut item = serde_json::json!({
            "trackid": "1700000000", "end_time": "1700001800", "type": 1, "dis": "5000"
        });
        item.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        RawRecord {
            stream: "workouts".into(),
            source_key: "sport_history:all:cloud".into(),
            source_scope: SourceScope::Device,
            device_id: None,
            start_utc: ts(),
            end_utc: None,
            payload: serde_json::json!({"data": {"summary": [item]}}),
            capability: CapabilityStatus::Verified,
        }
    };
    db.insert_raw_record(&history(serde_json::json!({
        "average_power": 240, "max_power": -1, "distance_ascend": 900,
        "climb_dis_ascend_time": 330, "course_title": "Tempo intervals",
        "pb": "{\"run_5_km\":1500}",
        "extDevDataList": "[{\"deviceName\":\"Chest strap\",\"deviceMac\":\"00:11:22:33:44:55\"}]"
    })))
    .unwrap();
    db.reprocess_raw_records().unwrap();

    let detail = db
        .get_workout_detail("1700000000")
        .unwrap()
        .expect("有这场");
    let cloud = detail.cloud_summary.expect("云端汇总");
    assert_eq!(cloud.avg_power_w, Some(240.0));
    assert_eq!(cloud.max_power_w, None, "-1 是没测到");
    assert_eq!(cloud.uphill_distance_m, Some(900.0));
    assert_eq!(cloud.uphill_seconds, Some(330));
    assert_eq!(cloud.course_title.as_deref(), Some("Tempo intervals"));
    assert_eq!(cloud.personal_records.get("run_5_km"), Some(&1500.0));
    assert_eq!(cloud.external_sensors, vec!["Chest strap".to_string()]);
    let json = serde_json::to_string(&cloud).unwrap();
    assert!(!json.contains("00:11"), "设备地址不入库");

    db.insert_raw_record(&RawRecord {
        source_key: "sport_history:all:cloud-2".into(),
        ..history(serde_json::json!({"sport_title": "Run"}))
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();
    let detail = db.get_workout_detail("1700000000").unwrap().unwrap();
    assert!(detail.cloud_summary.is_none(), "云端不再给，本地跟着清掉");
}

/// 详情要带上云端来源：「从云端重取」和写回 Zepp 都靠它判断这一场能不能操作。
#[test]
fn workout_detail_carries_the_cloud_source() {
    let db = Database::in_memory().unwrap();
    let mut workout = seed(&db, "a");
    workout.zepp_source = Some("run.8716544.huami.com".into());
    db.insert_workout(&workout).unwrap();
    let detail = db.get_workout_detail("a").unwrap().unwrap();
    assert_eq!(detail.zepp_source.as_deref(), Some("run.8716544.huami.com"));
}

/// 同一课程的历次：课程名里多一个空格也算同一份课表；按时间先后；别的课程不混进来。
#[test]
fn course_history_matches_titles_loosely_and_lists_in_order() {
    let db = Database::in_memory().unwrap();
    let item = |trackid: i64, title: &str| {
        serde_json::json!({
            "trackid": trackid.to_string(), "end_time": (trackid + 1200).to_string(),
            "type": 1, "dis": "3000", "course_title": title
        })
    };
    db.insert_raw_record(&RawRecord {
        stream: "workouts".into(),
        source_key: "sport_history:all:courses".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({"data": {"summary": [
            item(1_700_000_000, "Friday  pyramid run"),
            item(1_700_100_000, "Friday pyramid run "),
            item(1_700_200_000, "Tempo intervals"),
        ]}}),
        capability: CapabilityStatus::Verified,
    })
    .unwrap();
    db.reprocess_raw_records().unwrap();
    let start = |id: i64| chrono::DateTime::from_timestamp(id, 0).unwrap();
    for (id, fast) in [
        (1_700_000_000i64, 200.0),
        (1_700_100_000, 190.0),
        (1_700_200_000, 180.0),
    ] {
        let lap = |index: i32, at: i64, seconds: i64, metres: f64, pace: f64| {
            crate::decoder::WorkoutLap {
                index,
                start_time: start(id + at),
                end_time: start(id + at + seconds),
                distance_m: metres,
                duration_seconds: seconds,
                avg_hr: None,
                max_hr: None,
                pool: None,
                stats: Some(crate::decoder::LapStats {
                    kind: Some(crate::decoder::LapKind::Work),
                    moving_ms: Some(seconds * 1000),
                    pace_s_per_km: Some(pace),
                    ..Default::default()
                }),
            }
        };
        db.replace_workout_series(
            &id.to_string(),
            &crate::decoder::DecodedWorkout {
                laps: vec![
                    lap(0, 0, 80, 400.0, fast),
                    lap(1, 80, 200, 400.0, 500.0),
                    lap(2, 280, 80, 400.0, fast),
                    lap(3, 360, 200, 400.0, 500.0),
                ],
                ..Default::default()
            },
        )
        .unwrap();
    }
    let history = db.course_history("1700100000", 20).unwrap();
    let ids: Vec<&str> = history
        .iter()
        .map(|session| session.workout_id.as_str())
        .collect();
    assert_eq!(ids, vec!["1700000000", "1700100000"]);
    assert_eq!(history[1].fast_reps, 2);
    assert_eq!(history[1].fast_pace_s_per_km, 190.0);
    assert!(
        db.course_history("1700100000", 1).unwrap().len() == 1,
        "只取最近的几次"
    );
    assert_eq!(
        db.course_history("1700100000", 1).unwrap()[0].workout_id,
        "1700100000"
    );
}
