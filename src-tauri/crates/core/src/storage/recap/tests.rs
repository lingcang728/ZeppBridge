//! 回顾只讲真实发生过的：没数据的项是 `None`，地图不漏经纬度，几点出门按本地时间。
use super::*;
use chrono::TimeZone;

fn d(y: i32, m: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, day).unwrap()
}

fn utc(date: NaiveDate, hour: u32, minute: u32) -> String {
    Local
        .from_local_datetime(&date.and_hms_opt(hour, minute, 0).unwrap())
        .unwrap()
        .with_timezone(&chrono::Utc)
        .to_rfc3339()
}

struct Row {
    id: &'static str,
    kind: &'static str,
    date: NaiveDate,
    hour: u32,
    minutes: i64,
    km: Option<f64>,
    ascent: Option<f64>,
    moving: Option<i64>,
}

fn add(db: &Database, row: Row, start: Option<(f64, f64)>) {
    let from = utc(row.date, row.hour, 10);
    let to = chrono::DateTime::parse_from_rfc3339(&from).unwrap()
        + chrono::Duration::minutes(row.minutes);
    db.conn
        .execute(
            "INSERT INTO workouts(workout_id, workout_type, start_time, end_time, distance_meters,
                                  elevation_gain_m, moving_seconds, source_scope)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 'device')",
            params![
                row.id,
                row.kind,
                from,
                to.to_rfc3339(),
                row.km.map(|km| km * 1000.0),
                row.ascent,
                row.moving
            ],
        )
        .unwrap();
    if let Some((lat, lon)) = start {
        for step in 0..3 {
            db.conn
                .execute(
                    "INSERT INTO route_points(workout_id, timestamp, latitude, longitude)
                     VALUES(?1, ?2, ?3, ?4)",
                    params![
                        row.id,
                        format!("{from}{step}"),
                        lat + 0.01 * f64::from(step),
                        lon
                    ],
                )
                .unwrap();
        }
    }
}

fn seeded() -> Database {
    let db = Database::in_memory().unwrap();
    let row = |id, kind, date, hour, minutes, km, ascent, moving| Row {
        id,
        kind,
        date,
        hour,
        minutes,
        km,
        ascent,
        moving,
    };
    add(
        &db,
        row(
            "short",
            "run",
            d(2025, 3, 1),
            5,
            40,
            Some(6.0),
            Some(30.0),
            Some(2100),
        ),
        Some((10.0, 20.0)),
    );
    add(
        &db,
        row(
            "long",
            "run",
            d(2025, 3, 2),
            5,
            120,
            Some(21.1),
            None,
            Some(99_999),
        ),
        Some((10.05, 20.05)),
    );
    add(
        &db,
        row(
            "ride",
            "cycling",
            d(2025, 3, 2),
            17,
            60,
            Some(30.0),
            Some(400.0),
            None,
        ),
        Some((-33.0, 150.0)),
    );
    add(
        &db,
        row("gym", "strength", d(2025, 7, 9), 19, 45, None, None, None),
        None,
    );
    // 年外的一次不能混进来。
    add(
        &db,
        row(
            "before",
            "run",
            d(2024, 12, 31),
            23,
            30,
            Some(50.0),
            None,
            None,
        ),
        None,
    );
    db
}

#[test]
fn one_year_becomes_totals_records_and_departure_hours() {
    let recap = seeded()
        .year_recap_on(2025, d(2026, 2, 1))
        .unwrap()
        .unwrap();
    assert!(!recap.in_progress);
    assert_eq!(
        (recap.from.as_str(), recap.to.as_str()),
        ("2025-01-01", "2025-12-31")
    );
    assert_eq!(
        (recap.workouts, recap.active_days, recap.data_days),
        (4, 3, 3)
    );
    // 运动中时间优先；比开始到结束还长的坏值退回开始到结束。
    assert_eq!(recap.seconds, 2100 + 7200 + 3600 + 2700);
    assert_eq!(recap.distance_m, Some(57_100.0));
    assert_eq!(recap.ascent_m, Some(430.0));
    let run = &recap.kinds[0];
    assert_eq!((run.kind.as_str(), run.count), ("run", 2));
    assert_eq!(run.longest.as_ref().unwrap().workout_id, "long");
    assert_eq!(recap.most_ascent.as_ref().unwrap().workout_id, "ride");
    assert_eq!(recap.longest_time.as_ref().unwrap().workout_id, "long");
    // 一天两种运动：按练得久的那种上色。
    let busy = recap
        .days
        .iter()
        .find(|day| day.date == "2025-03-02")
        .unwrap();
    assert_eq!((busy.kind.as_str(), busy.count), ("run", 2));
    assert_eq!(recap.start_hours[5], 2);
    assert_eq!((recap.start_hours[17], recap.start_hours[19]), (1, 1));
}

#[test]
fn what_was_never_recorded_stays_missing() {
    let db = seeded();
    let recap = db.year_recap_on(2025, d(2026, 2, 1)).unwrap().unwrap();
    assert_eq!(recap.calories, None);
    assert_eq!(recap.steps_total, None);
    assert_eq!(recap.best_steps, None);
    assert_eq!(recap.sleep_avg_minutes, None);
    assert_eq!(recap.resting_hr_avg, None);
    assert_eq!(db.year_recap_on(2023, d(2026, 2, 1)).unwrap(), None);
    assert_eq!(db.year_recap_on(2027, d(2026, 2, 1)).unwrap(), None);
}

#[test]
fn an_unfinished_year_ends_today() {
    let recap = seeded()
        .year_recap_on(2025, d(2025, 5, 1))
        .unwrap()
        .unwrap();
    assert!(recap.in_progress);
    assert_eq!(recap.to, "2025-05-01");
    assert_eq!(recap.workouts, 3, "今天以后的不算");
}

#[test]
fn places_are_counted_without_giving_away_coordinates() {
    let recap = seeded()
        .year_recap_on(2025, d(2026, 2, 1))
        .unwrap()
        .unwrap();
    assert_eq!((recap.places.tracks, recap.places.places), (3, 2));
    assert_eq!(recap.places.cells.len(), 2);
    assert_eq!(recap.places.cells.iter().map(|c| c.count).sum::<u32>(), 3);
    assert_eq!(recap.places.shapes[0].workout_id, "ride", "长的在前");
    let text = serde_json::to_string(&recap).unwrap();
    for secret in ["latitude", "longitude", "10.05", "20.05", "-33"] {
        assert!(!text.contains(secret), "回顾里不该出现 {secret}");
    }
}

#[test]
fn daily_numbers_use_one_value_per_day() {
    let db = seeded();
    for (date, metric, value, scope) in [
        ("2025-01-02", "steps", 9000.0, "device"),
        ("2025-01-02", "steps", 8000.0, "user_fused"),
        ("2025-01-03", "steps", 12000.0, "device"),
        ("2025-01-03", "resting_hr", 50.0, "device"),
        ("2025-01-04", "resting_hr", 54.0, "device"),
        ("2024-12-31", "steps", 99999.0, "device"),
    ] {
        db.conn
            .execute(
                "INSERT INTO daily_metrics(date, metric, value, unit, source_scope)
                 VALUES(?1, ?2, ?3, '', ?4)",
                params![date, metric, value, scope],
            )
            .unwrap();
    }
    let recap = db.year_recap_on(2025, d(2026, 2, 1)).unwrap().unwrap();
    assert_eq!(recap.steps_total, Some(20_000));
    assert_eq!(recap.best_steps.as_ref().unwrap().date, "2025-01-03");
    assert_eq!(recap.resting_hr_avg, Some(52.0));
    assert_eq!(recap.data_days, 6);
}
