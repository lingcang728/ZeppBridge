use super::*;
use crate::insight::body_age::phenoage::LabValues;
use crate::insight::body_age::{BodyAgeSettings, BodyAgeStatus, Factor, FactorStatus, Sex};
use crate::storage::body_age::BodyAgeRejected;

/// 2026-07-06 是周一。
fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 7, 8).unwrap()
}

fn settings() -> BodyAgeSettings {
    BodyAgeSettings {
        birth_month: Some("1986-07".into()),
        sex: Some(Sex::Female),
        window_days: 30,
        excluded: Vec::new(),
        strength_confirmed: Some(true),
    }
}

fn sample(db: &Database, metric: &str, at: DateTime<Utc>, value: f64) {
    db.conn
        .execute(
            "INSERT INTO metric_samples(metric, timestamp, value, unit, source_scope)
             VALUES(?1, ?2, ?3, 'bpm', 'device')",
            params![metric, at.to_rfc3339(), value],
        )
        .unwrap();
}

fn daily(db: &Database, date: NaiveDate, metric: &str, value: f64) {
    db.conn
        .execute(
            "INSERT INTO daily_metrics(date, metric, value, unit, source_scope)
             VALUES(?1, ?2, ?3, '', 'device')",
            params![date.to_string(), metric, value],
        )
        .unwrap();
}

/// 到 `today` 为止 30 天，全天戴表。
fn library() -> Database {
    let db = Database::in_memory().unwrap();
    for back in 0..30 {
        let date = today() - Duration::days(back);
        let midnight = date
            .and_hms_opt(0, 0, 0)
            .unwrap()
            .and_local_timezone(Local)
            .earliest()
            .unwrap()
            .with_timezone(&Utc);
        for half_hour in 0..48 {
            sample(
                &db,
                "heart_rate",
                midnight + Duration::minutes(30 * half_hour),
                60.0,
            );
        }
        for (metric, value) in [
            ("steps", 6000.0),
            ("pai_medium_zone_minutes", 20.0),
            ("pai_high_zone_minutes", 0.0),
            ("device_resting_hr", 70.0),
        ] {
            daily(&db, date, metric, value);
        }
        db.conn
            .execute(
                "INSERT INTO sleep_sessions(sleep_id, start_time, end_time, duration_minutes,
                     deep_minutes, light_minutes, rem_minutes, awake_minutes, source_scope)
                 VALUES(?1, ?2, ?3, 400, 80, 240, 80, 20, 'device')",
                params![
                    format!("night-{back}"),
                    (midnight - Duration::minutes(20)).to_rfc3339(),
                    (midnight + Duration::minutes(400)).to_rfc3339()
                ],
            )
            .unwrap();
    }
    db
}

#[test]
fn the_library_becomes_six_faces_through_the_last_sunday() {
    let db = library();
    // 没填资料：先说有多少天数据，不出数。
    let blank = db.body_age_report(today()).unwrap();
    assert_eq!(blank.status, BodyAgeStatus::NeedsProfile);
    assert_eq!(blank.as_of.to_string(), "2026-07-06");

    db.save_body_age_settings(&settings(), today())
        .unwrap()
        .unwrap();
    let report = db.body_age_report(today()).unwrap();
    // 刚改过设置，从今天起算。
    assert_eq!(report.as_of, today());
    assert_eq!(report.window_end.to_string(), "2026-07-07");
    assert_eq!(report.status, BodyAgeStatus::Ready);
    let face = |factor| report.factors.iter().find(|f| f.factor == factor).unwrap();
    assert_eq!(face(Factor::Steps).days_used, 29);
    assert_eq!(face(Factor::Steps).parts[0].value, 6000.0);
    assert_eq!(face(Factor::Sleep).parts[0].value, 400.0 / 60.0);
    assert_eq!(face(Factor::RestingHr).parts[0].value, 70.0);
    assert_eq!(face(Factor::Aerobic).parts[0].value, 7.0);
    assert_eq!(face(Factor::Strength).parts[0].value, 0.0);
    assert_eq!(face(Factor::Vo2max).status, FactorStatus::NoData);
    assert!(report.sleep_regularity.unwrap().sri > 99.0);

    // 下周一自己往前走。
    let next = db.body_age_report(today() + Duration::days(6)).unwrap();
    assert_eq!(next.as_of.to_string(), "2026-07-13");
}

#[test]
fn strength_sessions_count_as_weekly_minutes_and_sleep_rhr_wins_over_the_watch_value() {
    let db = library();
    db.save_body_age_settings(&settings(), today())
        .unwrap()
        .unwrap();
    let mut workout = workout_with_type(Some(52), "strength", "verified");
    workout.workout_id = "lift".into();
    let noon = (today() - Duration::days(3)).and_hms_opt(12, 0, 0).unwrap();
    workout.start_time = Local
        .from_local_datetime(&noon)
        .unwrap()
        .with_timezone(&Utc);
    workout.end_time = workout.start_time + Duration::minutes(58);
    db.insert_workout(&workout).unwrap();
    for back in 1..30 {
        daily(&db, today() - Duration::days(back), "resting_hr", 55.0);
    }
    let report = db.body_age_report(today()).unwrap();
    let value = |factor| {
        let face = report.factors.iter().find(|f| f.factor == factor).unwrap();
        face.parts[0].value
    };
    assert!((value(Factor::Strength) - 58.0 / 29.0 * 7.0).abs() < 0.01);
    assert_eq!(value(Factor::RestingHr), 55.0);
}

#[test]
fn settings_round_trip_and_reject_what_cannot_be_right() {
    let db = Database::in_memory().unwrap();
    let mut wanted = settings();
    wanted.excluded = vec![Factor::Vo2max, Factor::Sleep, Factor::Vo2max];
    db.save_body_age_settings(&wanted, today())
        .unwrap()
        .unwrap();
    let saved = db.body_age_settings().unwrap();
    assert_eq!(saved.excluded, vec![Factor::Sleep, Factor::Vo2max]);
    assert_eq!(saved.sex, Some(Sex::Female));
    assert_eq!(saved.strength_confirmed, Some(true));

    for (birth, window, reason) in [
        ("2030-01", 30, BodyAgeRejected::Birth),
        ("1986-13", 30, BodyAgeRejected::Birth),
        ("1986-7", 30, BodyAgeRejected::Birth),
        ("1986-07", 45, BodyAgeRejected::Window),
    ] {
        let bad = BodyAgeSettings {
            birth_month: Some(birth.into()),
            window_days: window,
            ..settings()
        };
        let result = db.save_body_age_settings(&bad, today()).unwrap();
        assert_eq!(result, Err(reason), "{birth} {window}");
    }
    assert_eq!(db.body_age_settings().unwrap(), saved);
}

#[test]
fn blood_tests_use_the_age_on_the_day_and_one_day_holds_one_test() {
    let db = Database::in_memory().unwrap();
    let mut values = LabValues {
        albumin_g_l: 45.0,
        creatinine_umol_l: 80.0,
        glucose_mmol_l: 5.0,
        crp_mg_l: 1.0,
        lymphocyte_pct: 32.0,
        mcv_fl: 90.0,
        rdw_pct: 13.0,
        alp_u_l: 65.0,
        wbc_10e9_l: 6.0,
    };
    let save = |day: &str, values: &LabValues| db.save_blood_test(day, values, today()).unwrap();
    save("2026-05-04", &values).unwrap();
    // 没填出生年月：先存着，不给血检年龄。
    assert_eq!(db.blood_tests().unwrap()[0].blood_age, None);

    db.save_body_age_settings(&settings(), today())
        .unwrap()
        .unwrap();
    values.crp_mg_l = 3.0;
    save("2026-05-04", &values).unwrap();
    save("2025-05-04", &values).unwrap();
    let tests = db.blood_tests().unwrap();
    assert_eq!(tests.len(), 2);
    assert_eq!(tests[0].drawn_on, "2026-05-04");
    assert_eq!(tests[0].values.crp_mg_l, 3.0);
    let gap = tests[0].actual_age.unwrap() - tests[1].actual_age.unwrap();
    assert!((gap - 1.0).abs() < 0.01);
    assert!(tests[0].blood_age > tests[1].blood_age);

    assert_eq!(save("2026-08-01", &values), Err(BodyAgeRejected::LabDate));
    values.albumin_g_l = 4.5;
    assert_eq!(save("2026-06-01", &values), Err(BodyAgeRejected::LabRange));

    assert!(db.delete_blood_test(tests[0].id).unwrap());
    assert_eq!(db.blood_tests().unwrap().len(), 1);
}

#[test]
fn the_birth_year_hint_comes_from_the_latest_pai_payload() {
    let db = Database::in_memory().unwrap();
    assert_eq!(db.body_age_birth_year_hint().unwrap(), None);
    for (key, at, age) in [
        ("official:pai:day:a", "2025-03-01T00:00:00+00:00", "\"29\""),
        ("official:pai:day:b", "2026-03-01T00:00:00+00:00", "30"),
    ] {
        db.conn
            .execute(
                "INSERT INTO raw_records(stream, source_key, source_scope, start_utc, payload,
                     payload_hash, fetched_at)
                 VALUES('wellness', ?1, 'unknown', ?2, ?3, ?1, ?2)",
                params![
                    key,
                    at,
                    format!("{{\"items\":[{{\"age\":{age},\"timestamp\":1}}]}}")
                ],
            )
            .unwrap();
    }
    assert_eq!(db.body_age_birth_year_hint().unwrap(), Some(1996));
}

#[test]
fn being_sick_or_resting_holds_the_weekly_update_until_the_next_monday() {
    let db = Database::in_memory().unwrap();
    let day = |text: &str| NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    let as_of = |on: &str| db.body_age_report(day(on)).unwrap().as_of;
    // 2026-03-02、03-09、03-16 都是周一。
    db.set_state_mode(Some("sick"), day("2026-03-05")).unwrap();
    assert_eq!(as_of("2026-03-06"), day("2026-03-02"));
    assert_eq!(as_of("2026-03-11"), day("2026-03-02"));
    db.set_state_mode(None, day("2026-03-12")).unwrap();
    assert_eq!(as_of("2026-03-13"), day("2026-03-02"));
    assert_eq!(as_of("2026-03-16"), day("2026-03-16"));
}

#[test]
fn recalculating_while_sick_is_respected() {
    let db = Database::in_memory().unwrap();
    let day = |text: &str| NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    db.set_state_mode(Some("rest"), day("2026-03-05")).unwrap();
    db.save_body_age_settings(&settings(), day("2026-03-06"))
        .unwrap()
        .unwrap();
    let report = db.body_age_report(day("2026-03-07")).unwrap();
    assert_eq!(report.as_of, day("2026-03-06"));
}
