use super::*;
use crate::models::{DailyMetric, SleepSession, SourceScope};

/// 今天起往回 `days` 天，每天一条静息心率、一条步数，每晚一觉。
fn full_library(days: i64) -> Database {
    let db = Database::in_memory().unwrap();
    let today = Local::now().date_naive();
    db.conn.execute_batch("BEGIN").unwrap();
    for back in 0..days {
        let date = today - Duration::days(back);
        for (metric, unit, value) in [
            ("resting_hr", "bpm", 50.0 + (back % 7) as f64),
            ("steps", "steps", 8_000.0 + back as f64),
        ] {
            db.insert_daily_metric(&DailyMetric {
                date: date.to_string(),
                metric: metric.into(),
                value,
                unit: unit.into(),
                source_scope: SourceScope::Device,
                device_id: None,
            })
            .unwrap();
        }
        // 本地正午醒来：归哪一天不受机器时区影响。
        let end = date
            .and_hms_opt(12, 0, 0)
            .unwrap()
            .and_local_timezone(Local)
            .earliest()
            .unwrap()
            .with_timezone(&Utc);
        db.insert_sleep_session(&SleepSession {
            sleep_id: format!("s{back}"),
            start_time: end - Duration::hours(7),
            end_time: end,
            score: Some(80),
            duration_minutes: 400,
            deep_minutes: Some(90),
            light_minutes: Some(220),
            rem_minutes: Some(70),
            awake_minutes: Some(20),
            source_scope: SourceScope::Device,
            device_id: None,
            synced_at: None,
            time_in_bed_minutes: None,
            stages: Vec::new(),
            wake_count: Some(2),
        })
        .unwrap();
    }
    db.conn.execute_batch("COMMIT").unwrap();
    db
}

fn range(category: AiTaskCategory, days_before: i64) -> AiTaskCategoryRange {
    AiTaskCategoryRange {
        category,
        enabled: true,
        days_before,
        include_workout_day: true,
        excluded_metrics: Vec::new(),
        picked_days: Vec::new(),
    }
}

fn document(db: &Database, categories: Vec<AiTaskCategoryRange>) -> Value {
    let task = AiTask {
        schema_version: AI_TASK_SCHEMA_VERSION,
        id: String::new(),
        title: String::new(),
        template_id: None,
        workout_ids: Vec::new(),
        categories,
        detail_level: AiTaskDetailLevel::Standard,
        prompt: String::new(),
        personal_note: String::new(),
        attachments: Vec::new(),
        include_precise_gps: false,
        mcp_shared: false,
        created_at: String::new(),
        updated_at: String::new(),
    };
    db.build_ai_task_bundle(&task, &[], Vec::new())
        .unwrap()
        .document
}

#[test]
fn sleep_mean_uses_measured_minutes_and_respects_exclusions_and_rollups() {
    let db = full_library(150);
    db.conn
        .execute_batch(
            "INSERT INTO metric_samples(metric, timestamp, value, unit, source_scope)
         SELECT 'heart_rate', start_time, 72, 'bpm', 'device' FROM sleep_sessions;",
        )
        .unwrap();
    let range = range(AiTaskCategory::Sleep, 149);
    let export = document(&db, vec![range.clone()]);
    let section = &export["context"][0];
    assert_eq!(section["days"][0]["sleeps"][0]["sleep_avg_hr"], 72.0);
    assert_eq!(section["days"][0]["sleeps"][0]["sleep_hr_minutes"], 1);
    assert_eq!(section["periods"][0]["sleep"]["sleep_avg_hr_mean"], 72.0);
    let markdown = markdown::render_task_markdown(&export, "", usize::MAX).text;
    assert!(markdown.contains("sleep_avg_hr (bpm)"));
    assert!(markdown.contains("sleep_hr_minutes (min)"));
    assert!(markdown.contains("sleep_avg_hr_mean (bpm)"));
    assert!(markdown.contains("sleep_rhr (resting HR"));
    let mut excluded = range;
    excluded.excluded_metrics.push("sleep_avg_hr".into());
    let private = document(&db, vec![excluded]);
    let section = &private["context"][0];
    assert!(section["days"][0]["sleeps"][0]
        .get("sleep_avg_hr")
        .is_none());
    assert!(section["days"][0]["sleeps"][0]
        .get("sleep_hr_minutes")
        .is_none());
    assert!(section["periods"][0]["sleep"]
        .get("sleep_avg_hr_mean")
        .is_none());
}

const ALL: [AiTaskCategory; 3] = [
    AiTaskCategory::Sleep,
    AiTaskCategory::RestingHr,
    AiTaskCategory::Training,
];

/// 十年的满数据：体积有上限、写明粒度和原因、近 14 天逐条、远的按月。
#[test]
fn ten_years_fit_in_one_readable_package() {
    let db = full_library(3_651);
    let document = document(&db, ALL.map(|category| range(category, 3_650)).to_vec());
    let today = Local::now().date_naive();
    let first_kept = (today - Duration::days(AI_TASK_DETAIL_DAYS - 1)).to_string();
    let sections = document["context"].as_array().unwrap();
    assert_eq!(sections.len(), 3);
    for section in sections {
        let days = section["days"].as_array().unwrap();
        assert_eq!(days.len() as i64, AI_TASK_DETAIL_DAYS, "{section}");
        assert_eq!(days[0]["date"], json!(first_kept));
        let periods = section["periods"].as_array().unwrap();
        assert!((119..=122).contains(&periods.len()), "{}", periods.len());
        // 一天都没有丢，也没有算两遍。
        let summarised: u64 = periods
            .iter()
            .map(|period| period["days_with_data"].as_u64().unwrap())
            .sum();
        assert_eq!(summarised as i64, 3_651 - AI_TASK_DETAIL_DAYS);
    }
    let reasons = document["aggregation"].as_array().unwrap();
    assert_eq!(reasons.len(), 3);
    for reason in reasons {
        assert_eq!(reason["granularity"], json!("month"));
        assert_eq!(reason["window_days"], json!(3_651));
        assert_eq!(
            reason["detailed_ranges"][0]["start_date"],
            json!(first_kept)
        );
        assert!(reason["reason"].as_str().unwrap().contains("3651 days"));
    }
    let render = markdown::render_task_markdown(&document, "", usize::MAX);
    assert!(
        render.approx_tokens < markdown::DEFAULT_TOKEN_BUDGET,
        "{}",
        render.approx_tokens
    );
    for heading in [
        "### Aggregation",
        "## Metrics by period",
        "## Sleep by period",
    ] {
        assert!(render.text.contains(heading), "{heading}");
    }
}

/// 一年按周：周一到周日一段，数是从逐日记录算出来的。
#[test]
fn a_year_is_summarised_by_week() {
    let db = full_library(366);
    let document = document(&db, vec![range(AiTaskCategory::RestingHr, 365)]);
    assert_eq!(document["aggregation"][0]["granularity"], json!("week"));
    let periods = document["context"][0]["periods"].as_array().unwrap();
    let today = Local::now().date_naive();
    let full = periods
        .iter()
        .find(|period| period["days_with_data"] == json!(7))
        .unwrap();
    let start: NaiveDate = full["start_date"].as_str().unwrap().parse().unwrap();
    assert_eq!(start.weekday(), chrono::Weekday::Mon);
    let values: Vec<f64> = (0..7)
        .map(|offset| {
            let back = (today - (start + Duration::days(offset))).num_days();
            50.0 + (back % 7) as f64
        })
        .collect();
    let metric = full["metrics"]
        .as_array()
        .unwrap()
        .iter()
        .find(|metric| metric["metric"] == json!("resting_hr"))
        .unwrap();
    assert_eq!(
        metric["mean"],
        json!(round2(values.iter().sum::<f64>() / 7.0))
    );
    assert_eq!(metric["min"], json!(50.0));
    assert_eq!(metric["max"], json!(56.0));
    assert_eq!(metric["days"], json!(7));
    assert_eq!(metric["unit"], json!("bpm"));
}

/// 不长的范围、挑日子的范围照旧逐条；一个类别长不影响另一个。
#[test]
fn short_and_picked_ranges_stay_day_by_day() {
    let db = full_library(400);
    let today = Local::now().date_naive();
    let short = document(
        &db,
        vec![range(AiTaskCategory::Sleep, AI_TASK_WEEKLY_OVER_DAYS - 1)],
    );
    assert!(short.get("aggregation").is_none());
    assert!(short["context"][0].get("periods").is_none());
    assert_eq!(
        short["context"][0]["days"].as_array().unwrap().len() as i64,
        AI_TASK_WEEKLY_OVER_DAYS
    );

    let picked: Vec<String> = [390, 200, 1]
        .iter()
        .map(|back| (today - Duration::days(*back)).to_string())
        .collect();
    let mut picked_range = range(AiTaskCategory::Sleep, 399);
    picked_range.picked_days = picked;
    let mixed = document(
        &db,
        vec![picked_range, range(AiTaskCategory::RestingHr, 399)],
    );
    assert_eq!(mixed["context"][0]["days"].as_array().unwrap().len(), 3);
    assert!(mixed["context"][0].get("periods").is_none());
    assert_eq!(mixed["aggregation"].as_array().unwrap().len(), 1);
    assert_eq!(mixed["aggregation"][0]["category"], json!("resting_hr"));
}

/// 没有数据的日子不算进均值；段的极值取逐条里当天的极值，不取日均值的极值。
#[test]
fn missing_days_are_not_zero_and_extremes_are_the_daily_ones() {
    let mut periods = Periods {
        granularity: Granularity::Month,
        periods: BTreeMap::new(),
    };
    let reading = |value: f64, min: f64, max: f64| json!({ "metric": "heart_rate", "unit": "bpm", "value": value, "min": min, "max": max });
    assert!(periods.add("2025-02-03", &[reading(60.0, 41.0, 150.0)], &[], &[]));
    assert!(periods.add("2025-02-20", &[reading(70.0, 48.0, 182.0)], &[], &[]));
    assert!(periods.add("2025-02-21", &[], &[], &[
        json!({ "workout_type": "run", "distance_meters": 5000.0, "avg_hr": 150.0, "max_hr": 171.0 }),
        json!({ "workout_type": "run", "avg_hr": 140.0 }),
    ]));
    assert!(!periods.add("unknown", &[], &[], &[]));
    let rows = periods.into_json();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["period"], json!("2025-02"));
    assert_eq!(rows[0]["end_date"], json!("2025-02-28"));
    assert_eq!(rows[0]["days_with_data"], json!(3));
    assert_eq!(
        rows[0]["metrics"][0],
        json!({ "metric": "heart_rate", "unit": "bpm", "mean": 65.0, "min": 41.0, "max": 182.0, "days": 2 })
    );
    assert_eq!(
        rows[0]["workouts"][0],
        json!({ "workout_type": "run", "count": 2, "distance_meters_total": 5000.0,
                "avg_hr_mean": 145.0, "max_hr_max": 171.0 })
    );
}
