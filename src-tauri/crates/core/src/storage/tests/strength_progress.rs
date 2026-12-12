use super::*;
use crate::storage::strength_actions::StrengthActionLocal;

fn day(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
}

fn strength(db: &Database, id: &str, date: &str) {
    let mut w = workout_with_type(Some(52), "strength", "verified");
    w.workout_id = id.into();
    let at = day(date).and_hms_opt(12, 0, 0).unwrap();
    w.start_time = Local.from_local_datetime(&at).unwrap().with_timezone(&Utc);
    w.end_time = w.start_time + Duration::minutes(40);
    db.insert_workout(&w).unwrap();
}

/// 编号 21 / 2999 随便挑的：前者在标准字典里，后者不在。
fn sets(db: &Database, id: &str, rows: &[(i32, i32, f64)]) {
    for (index, (code, reps, kg)) in rows.iter().enumerate() {
        let (key, muscle) = crate::decoder::strength::resolve_strength_action(*code);
        db.conn
            .execute(
                "INSERT INTO workout_strength_sets(workout_id, set_index, action_code, exercise_key,
                    muscle_group, reps, weight_value, weight_unit, weight_kg)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 'kg', ?7)",
                params![id, index as i64 + 1, code, key, muscle, reps, kg],
            )
            .unwrap();
    }
}

fn local(code: i32) -> StrengthActionLocal {
    StrengthActionLocal {
        action_code: code,
        ..Default::default()
    }
}

#[test]
fn only_visible_strength_sessions_count_and_missing_sets_are_named() {
    let db = Database::in_memory().unwrap();
    strength(&db, "a", "2026-06-01");
    sets(&db, "a", &[(21, 8, 50.0)]);
    strength(&db, "hidden", "2026-06-02");
    sets(&db, "hidden", &[(21, 8, 200.0)]);
    strength(&db, "no-sets", "2026-06-03");
    db.edit_workouts(&["hidden".into()], None, Some(true))
        .unwrap();
    // 一次跑步不算力量。
    let run = workout_with_type(Some(1), "running", "verified");
    db.insert_workout(&run).unwrap();

    let progress = db.strength_progress(None, day("2026-06-30")).unwrap();
    assert_eq!(progress.coverage.sessions, 2);
    assert_eq!(progress.coverage.missing.len(), 1);
    assert_eq!(progress.coverage.missing[0].workout_id, "no-sets");
    assert_eq!(progress.coverage.providers.get("legacy"), Some(&2));
    let best = progress.exercises[0].records.max_weight.as_ref().unwrap();
    assert_eq!((best.value, best.workout_id.as_str()), (50.0, "a"));
}

#[test]
fn a_session_changed_to_another_type_still_follows_its_zepp_code() {
    let db = Database::in_memory().unwrap();
    strength(&db, "a", "2026-06-01");
    sets(&db, "a", &[(21, 8, 50.0)]);
    let mut other = workout_with_type(None, "yoga", "verified");
    other.workout_id = "b".into();
    db.insert_workout(&other).unwrap();
    assert_eq!(
        db.strength_progress(None, day("2026-06-30"))
            .unwrap()
            .coverage
            .sessions,
        1
    );
}

#[test]
fn local_names_and_merges_never_touch_the_original_codes() {
    let db = Database::in_memory().unwrap();
    strength(&db, "a", "2026-06-01");
    sets(&db, "a", &[(21, 8, 50.0), (2999, 8, 60.0)]);
    let codes = || -> Vec<i32> {
        let mut statement = db
            .conn
            .prepare("SELECT action_code FROM workout_strength_sets ORDER BY set_index")
            .unwrap();
        let rows = statement.query_map([], |row| row.get(0)).unwrap();
        rows.collect::<std::result::Result<_, _>>().unwrap()
    };

    db.save_strength_action_local(&StrengthActionLocal {
        alias: Some("  My press ".into()),
        muscle_group: Some("shoulders".into()),
        ..local(2999)
    })
    .unwrap();
    let progress = db.strength_progress(None, day("2026-06-30")).unwrap();
    let named = progress
        .exercises
        .iter()
        .find(|e| e.action_code == 2999)
        .unwrap();
    assert_eq!(named.alias.as_deref(), Some("My press"));
    assert_eq!(named.muscle_group.as_deref(), Some("shoulders"));
    assert!(named.muscle_corrected);
    assert_eq!(codes(), [21, 2999]);

    db.save_strength_action_local(&StrengthActionLocal {
        merge_into: Some(21),
        ..local(2999)
    })
    .unwrap();
    let merged = db.strength_progress(None, day("2026-06-30")).unwrap();
    assert_eq!(merged.exercises.len(), 1);
    assert_eq!(merged.exercises[0].source_codes, [21, 2999]);
    assert_eq!(codes(), [21, 2999], "原始编号一个字不改");

    // 三项都清空 = 回到原样。
    db.save_strength_action_local(&local(2999)).unwrap();
    assert!(db.strength_action_locals().unwrap().is_empty());
    let back = db.strength_progress(None, day("2026-06-30")).unwrap();
    assert_eq!(back.exercises.len(), 2);
}

#[test]
fn xunji_migration_preserves_existing_edits_and_accepts_negative_targets() {
    let db = Database::in_memory().unwrap();
    let edit = StrengthActionLocal {
        alias: Some("press".into()),
        merge_into: Some(30),
        muscle_group: Some("chest".into()),
        ..local(21)
    };
    db.save_strength_action_local(&edit).unwrap();
    db.conn.execute_batch("PRAGMA user_version = 61;").unwrap();
    db.migrate().unwrap();
    assert_eq!(db.strength_action_locals().unwrap(), [edit]);
    let target = crate::import::xunji::action_code_for("自定动作");
    db.save_strength_action_local(&StrengthActionLocal {
        merge_into: Some(target),
        ..local(76)
    })
    .unwrap();
    db.migrate().unwrap();
    assert_eq!(
        db.strength_action_locals().unwrap()[1].merge_into,
        Some(target)
    );
}

#[test]
fn bad_corrections_are_refused_not_fixed_up() {
    let db = Database::in_memory().unwrap();
    let merge = |code, target| {
        db.save_strength_action_local(&StrengthActionLocal {
            merge_into: Some(target),
            ..local(code)
        })
    };
    assert!(merge(21, -1).is_err());
    assert!(merge(-1, 21).is_err());
    assert!(merge(21, 21).is_err());
    assert!(merge(21, 0).is_err());
    assert!(merge(0, 21).is_err());
    merge(2999, 21).unwrap();
    assert!(merge(21, 30).is_err(), "已经有动作并进来，不能再并走");
    assert!(merge(40, 2999).is_err(), "目标已经并到别处");
    assert!(db
        .save_strength_action_local(&StrengthActionLocal {
            muscle_group: Some("wings".into()),
            ..local(21)
        })
        .is_err());
    assert!(db
        .save_strength_action_local(&StrengthActionLocal {
            alias: Some("x".repeat(61)),
            ..local(21)
        })
        .is_err());
    assert_eq!(db.strength_action_locals().unwrap().len(), 1);
}

#[test]
fn local_corrections_do_not_hang_off_any_workout() {
    let db = Database::in_memory().unwrap();
    db.save_strength_action_local(&StrengthActionLocal {
        alias: Some("Press".into()),
        ..local(2999)
    })
    .unwrap();
    db.conn
        .execute_batch("DELETE FROM workout_strength_sets; DELETE FROM workouts;")
        .unwrap();
    assert_eq!(db.strength_action_locals().unwrap().len(), 1);
}
