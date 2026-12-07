//! 分析型查询：覆盖怎么数、没数据时说什么、隐藏的运动不进来。数值都是虚构的。

use super::periods::{resolve_ranges, RangeProblem};
use super::strength::StrengthQuery;
use super::*;
use crate::models::HeartRateZonePreference;
use chrono::TimeZone;
use rusqlite::params;

fn day(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").unwrap()
}

fn range(start: &str, end: &str) -> DayRange {
    DayRange {
        start: day(start),
        end: day(end),
    }
}

fn at(date: &str, minute: i64) -> String {
    let noon = day(date).and_hms_opt(12, 0, 0).unwrap();
    (Local
        .from_local_datetime(&noon)
        .unwrap()
        .with_timezone(&Utc)
        + Duration::minutes(minute))
    .to_rfc3339()
}

fn workout(db: &Database, id: &str, kind: &str, date: &str, meters: Option<f64>, minutes: i64) {
    db.conn
        .execute(
            "INSERT INTO workouts (workout_id, workout_type, start_time, end_time, distance_meters,
                                   source_scope, synced_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'device', ?4)",
            params![id, kind, at(date, 0), at(date, minutes), meters],
        )
        .unwrap();
}

fn set_provider(db: &Database, id: &str, provider: &str) {
    db.conn
        .execute(
            "UPDATE workouts SET provider = ?2 WHERE workout_id = ?1",
            params![id, provider],
        )
        .unwrap();
}

fn daily(db: &Database, date: NaiveDate, metric: &str, value: f64, provider: &str) {
    db.conn
        .execute(
            "INSERT INTO daily_metrics (date, metric, value, unit, source_scope, provider)
             VALUES (?1, ?2, ?3, 'u', 'device', ?4)",
            params![date.to_string(), metric, value, provider],
        )
        .unwrap();
}

/// 从一个虚构的点往北走的一条直线；`bend` 让中段往东拐。
fn route(db: &Database, id: &str, date: &str, bend: f64) {
    for i in 0..24 {
        let side = if (6..18).contains(&i) { bend } else { 0.0 };
        db.conn
            .execute(
                "INSERT INTO route_points (workout_id, timestamp, latitude, longitude)
                 VALUES (?1, ?2, ?3, ?4)",
                params![id, at(date, i), 10.0 + i as f64 * 0.002, 20.0 + side],
            )
            .unwrap();
    }
}

fn heart_rate(db: &Database, id: &str, date: &str, bpm: i32, count: i64) {
    for i in 0..count {
        db.conn
            .execute(
                "INSERT INTO workout_samples (workout_id, timestamp, heart_rate) VALUES (?1, ?2, ?3)",
                params![id, at(date, i), bpm],
            )
            .unwrap();
    }
}

#[test]
fn a_period_counts_only_days_with_data_and_says_how_many() {
    let db = Database::in_memory().unwrap();
    for date in [
        "2026-03-01",
        "2026-03-02",
        "2026-03-03",
        "2026-03-04",
        "2026-03-05",
    ] {
        daily(&db, day(date), "resting_hr", 60.0, "legacy");
    }
    for date in [
        "2026-03-08",
        "2026-03-09",
        "2026-03-10",
        "2026-03-11",
        "2026-03-12",
    ] {
        daily(&db, day(date), "resting_hr", 57.0, "official");
    }
    // 压力：这边只有一天，那边五天。
    daily(&db, day("2026-03-08"), "stress", 30.0, "legacy");
    for offset in 0..5 {
        daily(
            &db,
            day("2026-03-01") + Duration::days(offset),
            "stress",
            40.0,
            "legacy",
        );
    }
    daily(&db, day("2026-03-14"), "steps", 5000.0, "legacy");

    let report = db
        .compare_periods(
            range("2026-03-08", "2026-03-14"),
            range("2026-03-01", "2026-03-07"),
        )
        .unwrap();
    let find = |name: &str| report.metrics.iter().find(|m| m.metric == name).unwrap();

    let resting = find("resting_hr");
    assert_eq!((resting.a.value, resting.b.value), (Some(57.0), Some(60.0)));
    assert_eq!((resting.a.coverage.have, resting.a.coverage.total), (5, 7));
    assert_eq!(resting.a.source.channels.get("official"), Some(&5));
    assert_eq!(resting.b.source.channels.get("advanced"), Some(&5));
    assert_eq!(
        (resting.change, resting.change_percent),
        (Some(-3.0), Some(-5.0))
    );

    // 一天不够代表一周：给值、给覆盖，不给变化。
    let stress = find("stress");
    assert_eq!((stress.a.value, stress.a.coverage.have), (Some(30.0), 1));
    assert_eq!((stress.change, stress.reason), (None, Some("low_coverage")));

    let steps = find("steps");
    assert_eq!((steps.b.value, steps.reason), (None, Some("no_data")));
    assert!(report.no_data.contains(&"vo2max"));
}

#[test]
fn workout_totals_compare_per_week_and_never_turn_a_gap_into_zero() {
    let db = Database::in_memory().unwrap();
    workout(&db, "first", "run", "2026-01-01", Some(5000.0), 30);
    // b：两周里四次跑步；a：一周里三次，其中一次是没有距离的力量。
    for (id, date) in [
        ("b1", "2026-02-01"),
        ("b2", "2026-02-04"),
        ("b3", "2026-02-08"),
        ("b4", "2026-02-11"),
    ] {
        workout(&db, id, "run", date, Some(5000.0), 30);
    }
    workout(&db, "a1", "run", "2026-02-15", Some(6000.0), 30);
    workout(&db, "a2", "run", "2026-02-18", Some(6000.0), 30);
    workout(&db, "a3", "strength", "2026-02-21", None, 60);
    set_provider(&db, "a3", "imported");
    workout(&db, "gone", "run", "2026-02-16", Some(90_000.0), 500);
    db.edit_workouts(&["gone".into()], None, Some(true))
        .unwrap();

    let a = range("2026-02-15", "2026-02-21");
    let b = range("2026-02-01", "2026-02-14");
    let report = db.compare_periods(a, b).unwrap();
    let find = |name: &str| report.metrics.iter().find(|m| m.metric == name).unwrap();

    let sessions = find("workouts");
    assert_eq!(
        (sessions.a.per_week, sessions.b.per_week),
        (Some(3.0), Some(2.0))
    );
    assert_eq!(sessions.change, Some(1.0));
    assert_eq!(sessions.a.source.channels.get("imported"), Some(&1));
    let distance = find("workout_distance");
    assert_eq!(distance.a.value, Some(12_000.0));
    assert_eq!(
        (distance.a.coverage.have, distance.a.coverage.total),
        (2, 3)
    );
    assert_eq!(distance.change, Some(2000.0));
    // 一次负荷都没有：不是 0。
    assert!(report.no_data.contains(&"training_load"));
    assert_eq!(report.sports[0].workout_type, "run");
    assert_eq!(
        (report.sports[0].a.sessions, report.sports[0].b.sessions),
        (2, 4)
    );

    // 比到了库里还没有数据的日子：合计照给，变化不给。
    let early = db
        .compare_periods(a, range("2025-12-01", "2025-12-07"))
        .unwrap();
    assert_eq!(early.library.start_date.as_deref(), Some("2026-01-01"));
    let sessions = early
        .metrics
        .iter()
        .find(|m| m.metric == "workouts")
        .unwrap();
    assert_eq!(
        (sessions.change, sessions.reason),
        (None, Some("outside_library"))
    );
}

#[test]
fn period_ranges_default_to_whole_days_and_refuse_nonsense() {
    let today = day("2026-03-15");
    let (a, b) = resolve_ranges(None, None, 7, today).unwrap();
    assert_eq!(a, range("2026-03-08", "2026-03-14"));
    assert_eq!(b, range("2026-03-01", "2026-03-07"));
    let resolve = |a, b| resolve_ranges(Some(a), b, 7, today);
    assert_eq!(
        resolve(range("2026-03-01", "2026-03-03"), None).unwrap().1,
        range("2026-02-26", "2026-02-28")
    );
    let bad = [
        (
            range("2026-03-03", "2026-03-01"),
            None,
            RangeProblem::Invalid,
        ),
        (
            range("2026-03-10", "2026-03-16"),
            None,
            RangeProblem::Invalid,
        ),
        (
            range("2010-01-01", "2026-03-01"),
            None,
            RangeProblem::TooLong,
        ),
        (
            range("2026-03-01", "2026-03-07"),
            Some(range("2026-03-07", "2026-03-09")),
            RangeProblem::Overlap,
        ),
    ];
    for (a, b, problem) in bad {
        assert_eq!(resolve(a, b), Err(problem));
    }
}

#[test]
fn the_same_route_is_compared_and_a_different_middle_is_left_out() {
    let db = Database::in_memory().unwrap();
    for (id, date, minutes, bend) in [
        ("r1", "2026-01-05", 30, 0.0),
        ("r2", "2026-02-05", 28, 0.0),
        ("bent", "2026-02-20", 29, 0.02),
        ("r3", "2026-03-05", 26, 0.0),
    ] {
        workout(&db, id, "run", date, Some(5200.0), minutes);
        route(&db, id, date, bend);
    }
    // 同样的路，骑车不算；没有轨迹的跑步也不算。
    workout(&db, "ride", "cycling", "2026-03-01", Some(5200.0), 12);
    route(&db, "ride", "2026-03-01", 0.0);
    workout(&db, "treadmill", "run", "2026-03-02", Some(5200.0), 30);
    set_provider(&db, "r1", "official");

    let window = range("2026-01-01", "2026-03-31");
    let report = db.route_comparison(None, window, 20).unwrap();
    assert_eq!(report.reason, None);
    assert_eq!(report.anchor.as_ref().unwrap().workout_id, "r3");
    let ids: Vec<_> = report
        .attempts
        .iter()
        .map(|a| a.workout_id.as_str())
        .collect();
    assert_eq!(ids, ["r2", "r1"]);
    assert_eq!(report.different_track, 1);
    let duration = &report.metrics[0];
    assert_eq!(
        (duration.facts.metric, duration.facts.unit),
        ("duration", "s")
    );
    assert_eq!(duration.anchor, Some(1560.0));
    assert_eq!(duration.previous, Some(1680.0));
    assert_eq!(duration.others_median, Some(1740.0));
    assert_eq!(duration.facts.source.channels.get("official"), Some(&1));
    assert_eq!(duration.facts.source.channels.get("advanced"), Some(&2));
    // 没有心率：覆盖是 0 / 3，值是空。
    let heart = &report.metrics[2];
    assert_eq!((heart.facts.metric, heart.anchor), ("avg_hr", None));
    assert_eq!(
        (heart.facts.coverage.have, heart.facts.coverage.total),
        (0, 3)
    );
    // 坐标一个都不出去。
    let text = serde_json::to_string(&report).unwrap();
    assert!(!text.contains("latitude") && !text.contains("\"route\""));

    let one = db.route_comparison(Some("r1"), window, 1).unwrap();
    assert_eq!((one.attempts.len(), one.truncated), (1, true));
    let reason = |id: &str| db.route_comparison(Some(id), window, 20).unwrap().reason;
    assert_eq!(reason("treadmill"), Some("no_route"));
    assert_eq!(reason("nope"), Some("workout_not_found"));
    assert_eq!(reason("ride"), Some("no_same_route"));
}

#[test]
fn zone_weeks_wait_for_the_users_model_and_name_sessions_without_heart_rate() {
    let db = Database::in_memory().unwrap();
    workout(&db, "mon", "run", "2026-03-02", Some(5000.0), 30);
    workout(&db, "wed", "strength", "2026-03-04", None, 30);
    workout(&db, "next", "run", "2026-03-10", Some(5000.0), 30);
    for (id, date, bpm) in [
        ("mon", "2026-03-02", 100),
        ("mon", "2026-03-02", 135),
        ("mon", "2026-03-02", 300),
        ("next", "2026-03-10", 60),
    ] {
        heart_rate(&db, id, date, bpm, 5);
    }
    let window = range("2026-03-02", "2026-03-12");
    let before = db.heart_rate_zone_week_report(window).unwrap();
    assert_eq!(before.reason, Some("no_measured_basis"));

    daily(&db, day("2026-03-01"), "device_max_hr", 200.0, "legacy");
    let before = db.heart_rate_zone_week_report(window).unwrap();
    assert_eq!(before.reason, Some("zone_model_not_chosen"));
    assert!(before.zones.is_empty() && before.weeks.iter().all(|w| w.zone_seconds.is_none()));

    db.set_heart_rate_zone_preference(&HeartRateZonePreference {
        model: Some("max_hr".into()),
        max_basis: Some("device_max".into()),
        ..Default::default()
    })
    .unwrap();
    let report = db.heart_rate_zone_week_report(window).unwrap();
    assert_eq!(report.reason, None);
    assert_eq!(report.weeks.len(), 2);
    let first = &report.weeks[0];
    assert_eq!(
        (first.week_start.as_str(), first.partial),
        ("2026-03-02", false)
    );
    assert_eq!((first.workouts, first.workouts_with_heart_rate), (2, 1));
    assert_eq!(first.zone_seconds, Some(vec![5, 5, 0, 0, 0]));
    assert_eq!(first.above_zone5_seconds, Some(5));
    let second = &report.weeks[1];
    assert!(second.partial);
    assert_eq!(second.below_zone1_seconds, Some(5));
    assert_eq!(report.zones[0].seconds, 5);
    let coverage = report.metrics[0].coverage;
    assert_eq!(
        (coverage.have, coverage.total, coverage.unit),
        (2, 3, "workouts")
    );
}

#[test]
fn a_strength_report_filters_without_touching_the_overall_coverage() {
    let db = Database::in_memory().unwrap();
    for (id, date) in [
        ("s1", "2026-03-02"),
        ("s2", "2026-03-09"),
        ("bare", "2026-03-11"),
    ] {
        workout(&db, id, "strength", date, None, 40);
    }
    let set = |id: &str, index: i64, code: i32, reps: i64, kg: Option<f64>| {
        let (key, muscle) = crate::decoder::strength::resolve_strength_action(code);
        db.conn
            .execute(
                "INSERT INTO workout_strength_sets(workout_id, set_index, action_code, exercise_key,
                    muscle_group, reps, weight_value, weight_unit, weight_kg)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 'kg', ?7)",
                params![id, index, code, key, muscle, reps, kg],
            )
            .unwrap();
    };
    set("s1", 1, 21, 8, Some(50.0));
    set("s2", 1, 21, 8, Some(55.0));
    set("s2", 2, 2999, 10, None);

    let today = day("2026-03-15");
    let ask = |query: StrengthQuery| db.strength_report(&query, today).unwrap();
    let all = ask(StrengthQuery::default());
    assert_eq!((all.total_exercises, all.truncated), (2, false));
    assert_eq!(all.window.end_date.as_deref(), Some("2026-03-15"));
    let facts = |report: &super::strength::StrengthReport, name: &str| {
        report
            .metrics
            .iter()
            .find(|m| m.metric == name)
            .unwrap()
            .clone()
    };
    let volume = facts(&all, "strength_volume");
    assert_eq!((volume.coverage.have, volume.coverage.total), (2, 3));
    let reps = facts(&all, "strength_reps");
    assert_eq!((reps.coverage.have, reps.coverage.total), (2, 3));
    assert_eq!(reps.source.channels.get("advanced"), Some(&3));

    let one = ask(StrengthQuery {
        action_code: Some(21),
        ..Default::default()
    });
    assert_eq!(
        one.exercises
            .iter()
            .map(|e| e.action_code)
            .collect::<Vec<_>>(),
        [21]
    );
    assert_eq!(one.coverage, all.coverage);
    let top = facts(&one, "strength_top_weight");
    assert_eq!((top.coverage.have, top.coverage.total), (2, 2));

    let limited = ask(StrengthQuery {
        limit: Some(1),
        ..Default::default()
    });
    assert_eq!((limited.exercises.len(), limited.truncated), (1, true));

    let muscle = all.exercises[0].muscle_group.clone().unwrap();
    let grouped = ask(StrengthQuery {
        muscle_group: Some(muscle.clone()),
        ..Default::default()
    });
    assert!(grouped
        .weeks
        .iter()
        .flat_map(|week| &week.muscles)
        .all(|m| m.muscle_group == muscle));
}
