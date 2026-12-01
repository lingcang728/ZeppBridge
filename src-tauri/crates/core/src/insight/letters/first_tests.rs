//! 第一封来信：什么时候寄、什么时候不寄、信里只有真的有的数。
//! 时间按本机本地日造（规则按本地日判断），不受机器时区影响。

use super::*;
use crate::models::{DailyMetric, SourceScope};
use crate::storage::{FIRST_LETTER_META_KEY, FIRST_LETTER_SKIPPED};
use chrono::{Local, TimeZone};

fn db() -> Database {
    Database::in_memory().unwrap()
}

fn today() -> NaiveDate {
    Local::now().date_naive()
}

fn at(days_ago: i64, hour: u32) -> DateTime<Utc> {
    let day = today() - Duration::days(days_ago);
    Local
        .from_local_datetime(&day.and_hms_opt(hour, 0, 0).unwrap())
        .earliest()
        .unwrap()
        .with_timezone(&Utc)
}

fn synced(db: &Database) {
    db.record_cloud_sync(&Utc::now().to_rfc3339(), "updated", 1)
        .unwrap();
}

fn daily(db: &Database, days_ago: i64, metric: &str, value: f64) {
    db.insert_daily_metric(&DailyMetric {
        date: (today() - Duration::days(days_ago)).to_string(),
        metric: metric.into(),
        value,
        unit: "bpm".into(),
        source_scope: SourceScope::Device,
        device_id: None,
    })
    .unwrap();
}

fn workout(db: &Database, kind: &str, days_ago: i64, meters: Option<f64>) {
    let start = at(days_ago, 7);
    db.conn
        .execute(
            "INSERT INTO workouts (workout_id, workout_type, start_time, end_time, distance_meters,
                                   source_scope, synced_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'device', ?4)",
            params![
                format!("{kind}-{days_ago}"),
                kind,
                start.to_rfc3339(),
                (start + Duration::minutes(30)).to_rfc3339(),
                meters
            ],
        )
        .unwrap();
}

fn night(db: &Database, days_ago: i64, minutes: i64) {
    let end = at(days_ago, 7);
    db.conn
        .execute(
            "INSERT INTO sleep_sessions (sleep_id, start_time, end_time, duration_minutes, deep_minutes,
                                         light_minutes, rem_minutes, awake_minutes, source_scope)
             VALUES (?1, ?2, ?3, ?4, 60, 0, 0, 0, 'device')",
            params![
                format!("night-{days_ago}"),
                (end - Duration::minutes(minutes)).to_rfc3339(),
                end.to_rfc3339(),
                minutes
            ],
        )
        .unwrap();
}

fn raw(db: &Database, provider: &str) {
    db.conn
        .execute(
            "INSERT INTO raw_records(stream, source_key, source_scope, start_utc, payload, payload_hash, fetched_at, provider)
             VALUES('workouts', ?1, 'unknown', '2026-09-12T00:00:00Z', '{}', ?1, '2026-09-12T00:00:00Z', ?1)",
            [provider],
        )
        .unwrap();
}

fn letter(db: &Database) -> FirstLetter {
    db.data_letters()
        .unwrap()
        .into_iter()
        .find_map(|letter| letter.first)
        .expect("有第一封来信")
}

#[test]
fn nothing_is_sent_before_the_first_sync_finishes() {
    let db = db();
    daily(&db, 1, "resting_hr", 55.0);
    assert!(!db.ensure_first_letter(today(), Utc::now()).unwrap());
    // 失败、取消的同步不算完成过。
    db.record_cloud_sync(&Utc::now().to_rfc3339(), "failed", 0)
        .unwrap();
    assert!(!db.ensure_first_letter(today(), Utc::now()).unwrap());
    assert!(db.data_letters().unwrap().is_empty());
    assert_eq!(db.data_letter_mail_status().unwrap().first_letter_id, None);

    synced(&db);
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
}

#[test]
fn it_is_sent_only_once_and_stays_as_written() {
    let db = db();
    synced(&db);
    workout(&db, "running", 3, Some(5000.0));
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
    workout(&db, "running", 2, Some(8000.0));
    assert!(!db.ensure_first_letter(today(), Utc::now()).unwrap());
    let letters = db.data_letters().unwrap();
    assert_eq!(letters.len(), 1);
    assert_eq!(letters[0].kind, "first");
    assert_eq!(
        db.data_letter_mail_status().unwrap().first_letter_id,
        Some(letters[0].id)
    );
    // 快照：后来补进来的运动不改这封信。
    assert_eq!(letter(&db).sports[0].count, 1);
}

#[test]
fn an_empty_library_waits_until_there_is_something_to_say() {
    let db = db();
    synced(&db);
    assert!(!db.ensure_first_letter(today(), Utc::now()).unwrap());
    daily(&db, 0, "steps", 4000.0);
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
}

#[test]
fn a_library_marked_as_skipped_never_gets_one() {
    let db = db();
    db.set_app_meta(FIRST_LETTER_META_KEY, FIRST_LETTER_SKIPPED)
        .unwrap();
    synced(&db);
    daily(&db, 1, "resting_hr", 55.0);
    assert!(!db.ensure_first_letter(today(), Utc::now()).unwrap());
}

#[test]
fn an_official_only_library_says_so_and_leaves_missing_facts_out() {
    let (db, both) = (db(), db());
    synced(&db);
    raw(&db, crate::official::fetch::PROVIDER);
    workout(&db, "running", 4, Some(5000.0));
    night(&db, 1, 420);
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
    let first = letter(&db);
    assert!(first.official_only);
    assert!(first.changes.is_empty(), "没有的读数不出现，也不补 0");
    assert_eq!(first.sleep.unwrap().nights, 1);

    // 有一份不是官方授权来的报文，就不说「只有官方」。
    synced(&both);
    raw(&both, crate::official::fetch::PROVIDER);
    raw(&both, "legacy");
    daily(&both, 1, "resting_hr", 55.0);
    both.ensure_first_letter(today(), Utc::now()).unwrap();
    assert!(!letter(&both).official_only);
}

#[test]
fn a_library_of_a_few_days_gives_plain_facts_without_trends() {
    let db = db();
    synced(&db);
    for (days_ago, minutes) in [(1, 420), (2, 400), (3, 440)] {
        night(&db, days_ago, minutes);
        daily(&db, days_ago, "resting_hr", 55.0);
    }
    workout(&db, "outdoor_cycling", 2, Some(20_500.0));
    workout(&db, "outdoor_cycling", 1, None);
    workout(&db, "yoga", 3, None);
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
    let first = letter(&db);
    // 最早那晚 23:40 入睡，算在前一天。
    assert_eq!(
        first.earliest_day,
        (today() - Duration::days(4)).to_string()
    );
    assert_eq!(first.covered_days, 5);
    assert_eq!(first.sleep.as_ref().unwrap().average_min, 420.0);
    assert!(first.changes.is_empty(), "几天的读数不谈趋势");
    let sports: Vec<_> = first
        .sports
        .iter()
        .map(|sport| (sport.workout_type.as_str(), sport.count, sport.distance_m))
        .collect();
    assert_eq!(
        sports,
        [("outdoor_cycling", 2, Some(20_500.0)), ("yoga", 1, None)]
    );
    assert_eq!(first.sports[0].duration_s, 3600);
    let last = first.last_workout.unwrap();
    assert_eq!(last.date, (today() - Duration::days(1)).to_string());
    assert_eq!(
        (last.workout_type.as_str(), last.distance_m),
        ("outdoor_cycling", None)
    );
}

#[test]
fn recent_and_earlier_averages_need_enough_days_and_follow_excluded_metrics() {
    let db = db();
    synced(&db);
    for days_ago in 0..60 {
        let value = if days_ago < 28 { 52.0 } else { 56.0 };
        daily(&db, days_ago, "resting_hr", value);
    }
    // HRV 只有近期的：没有更早的可比，这一项不出现。
    for days_ago in 0..20 {
        daily(&db, days_ago, "hrv", 60.0);
    }
    assert!(db.ensure_first_letter(today(), Utc::now()).unwrap());
    let changes = letter(&db).changes;
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].metric, "resting_hr");
    assert_eq!((changes[0].recent, changes[0].recent_days), (52.0, 28));
    assert_eq!((changes[0].earlier, changes[0].earlier_days), (56.0, 32));

    db.set_metric_excluded("resting_hr", true).unwrap();
    assert!(letter(&db).changes.is_empty());
    db.set_metric_excluded("resting_hr", false).unwrap();
    assert_eq!(letter(&db).changes.len(), 1);
}

#[test]
fn old_weekly_letters_and_capsules_stay_in_the_table_but_are_no_longer_shown() {
    let db = db();
    db.conn
        .execute_batch(
            "INSERT INTO data_letters(kind, period_key, written_at, note, body)
             VALUES('weekly', 'weekly:2026-10-25', '2026-10-26T08:00:00Z', '', '{}');
             INSERT INTO data_letters(kind, written_at, open_on, note, body)
             VALUES('capsule', '2026-10-27T08:00:00Z', '2027-10-27', 'sealed words', '{}');",
        )
        .unwrap();
    assert!(db.data_letters().unwrap().is_empty());
    assert_eq!(db.data_letter_mail_status().unwrap().first_letter_id, None);
    let rows: i64 = db
        .conn
        .query_row("SELECT COUNT(*) FROM data_letters", [], |row| row.get(0))
        .unwrap();
    assert_eq!(rows, 2);
}
