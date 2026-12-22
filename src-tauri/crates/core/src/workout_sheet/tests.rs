use super::*;
use crate::decoder::workout_cloud_summary::{WorkoutCloudSummary, WorkoutWeather};
use crate::decoder::{LapStats, PoolLength};
use crate::models::WorkoutSeriesSummary;
use chrono::TimeZone;

fn utc8() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).unwrap()
}

fn series(splits: Vec<WorkoutSplitRow>, laps: Vec<WorkoutLapRow>) -> WorkoutSeries {
    WorkoutSeries {
        workout_id: "w-1".into(),
        samples: vec![],
        route: vec![],
        pauses: vec![],
        splits,
        laps,
        summary: WorkoutSeriesSummary::default(),
        climbs: None,
        strength: None,
        intervals: None,
        detail_status: None,
    }
}

fn split(
    index: i32,
    start: &str,
    end: &str,
    distance_m: f64,
    wall: i64,
    moving: i64,
) -> WorkoutSplitRow {
    WorkoutSplitRow {
        index,
        start_time: start.into(),
        end_time: end.into(),
        distance_m,
        duration_seconds: wall,
        pace_min_per_km: Some((moving as f64 / 60.0) / (distance_m / 1000.0)),
        avg_hr: Some(150),
        max_hr: Some(158),
        elevation_gain_m: Some(3.0),
        elevation_loss_m: None,
        partial: distance_m < 1000.0,
        avg_cadence_spm: Some(170.0),
        moving_seconds: Some(moving),
        avg_stride_cm: Some(98.5),
    }
}

fn lap(index: i32, distance_m: f64, seconds: i64, stats: Option<LapStats>) -> WorkoutLapRow {
    WorkoutLapRow {
        index,
        start_time: "2026-03-01T10:00:00Z".into(),
        end_time: "2026-03-01T10:03:00Z".into(),
        distance_m,
        duration_seconds: seconds,
        avg_hr: Some(160),
        max_hr: None,
        avg_cadence_spm: Some(150.0),
        pool: None,
        stats,
    }
}

fn interval(kind: LapKind, moving_ms: i64, pace_s_per_km: f64) -> Option<LapStats> {
    Some(LapStats {
        kind: Some(kind),
        moving_ms: Some(moving_ms),
        pace_s_per_km: Some(pace_s_per_km),
        cadence_spm: Some(176.0),
        stride_cm: Some(140.0),
        calories_kcal: Some(30.0),
    })
}

fn workout() -> Workout {
    Workout {
        start_time: Utc.with_ymd_and_hms(2026, 3, 1, 10, 0, 0).unwrap(),
        distance_meters: Some(3020.0),
        moving_seconds: Some(1050),
        avg_hr: Some(152),
        avg_cadence_spm: Some(171.0),
        avg_stride_cm: Some(99.0),
        cloud_summary: Some(WorkoutCloudSummary {
            course_title: Some("=400m 间歇".into()),
            weather: Some(WorkoutWeather {
                temperature_c: Some(-2.0),
                humidity_pct: Some(65.0),
                wind_speed_kmh: Some(12.0),
                wind_level: Some(3),
                wind_direction: Some("NE".into()),
                condition_code: Some(0),
            }),
            ..Default::default()
        }),
        ..Default::default()
    }
}

#[test]
fn sheet_has_summary_km_splits_and_intervals_in_zepp_column_order() {
    let data = series(
        vec![
            split(
                1,
                "2026-03-01T10:00:00Z",
                "2026-03-01T10:06:40Z",
                1000.0,
                400,
                330,
            ),
            split(
                2,
                "2026-03-01T10:06:40Z",
                "2026-03-01T10:08:00Z",
                420.0,
                80,
                80,
            ),
        ],
        vec![
            lap(1, 800.0, 300, interval(LapKind::Warmup, 300_000, 375.0)),
            lap(2, 400.0, 95, interval(LapKind::Work, 94_520, 236.3)),
            lap(3, 60.0, 90, interval(LapKind::Rest, 90_000, 1500.0)),
        ],
    );
    let (csv, rows) = workout_sheet_csv(&data, Some(&workout()), utc8()).unwrap();
    assert_eq!(rows, 5);
    assert!(csv.starts_with(UTF8_BOM));
    let lines: Vec<&str> = csv.trim_start_matches(UTF8_BOM).lines().collect();
    assert_eq!(lines[0], "summary");
    assert_eq!(
        lines[1],
        "date,2026-03-01,start_time,18:00,distance_km,3.02"
    );
    assert_eq!(
        lines[2],
        "temperature_c,-2,humidity_pct,65,wind_direction,NE,wind_speed_kmh,12"
    );
    assert_eq!(
        lines[3],
        "moving_time,00:17:30,avg_pace_per_km,\"5'48\"\"\""
    );
    assert_eq!(
        lines[4],
        "avg_hr_bpm,152,avg_cadence_spm,171,avg_stride_cm,99"
    );
    assert_eq!(lines[5], "");
    assert_eq!(lines[6], "km_splits");
    assert_eq!(lines[7], KM_SPLITS_HEADER);
    // 本段用时是扣掉暂停后的 330 秒，墙钟 400 秒放在后面的 elapsed_seconds。
    assert_eq!(
        lines[8],
        "1,\"5'30\"\"\",5.5,00:05:30,330,150,158,170,98.5,1000,400,3,,2026-03-01T18:00:00+08:00,2026-03-01T18:06:40+08:00,false"
    );
    assert!(
        lines[9].ends_with(",true"),
        "零头那一公里要标出来: {}",
        lines[9]
    );
    assert_eq!(lines[10], "");
    // 课程名是用户能改的文本，以 = 开头也要加引号防公式。
    assert_eq!(lines[11], "intervals,'=400m 间歇");
    assert_eq!(lines[12], INTERVALS_HEADER);
    assert_eq!(
        lines[13],
        "1,warmup,800,\"6'15\"\"\",6.25,00:05:00.00,300,160,176,140,30,00:05:00.00,2026-03-01T18:00:00+08:00,2026-03-01T18:03:00+08:00"
    );
    assert!(lines[14].starts_with("2,work,400,\"3'56\"\"\",3.94,00:01:34.52,94.52,"));
    assert!(
        lines[14].contains(",00:06:34.52,"),
        "累计运动用时: {}",
        lines[14]
    );
    assert!(lines[15].starts_with("3,rest,60,\"25'00\"\"\","));
    assert_eq!(lines.len(), 16, "没有普通计圈就不出 laps 块");
}

#[test]
fn missing_summary_values_stay_empty_not_zero() {
    let bare = Workout {
        start_time: Utc.with_ymd_and_hms(2026, 3, 1, 23, 30, 0).unwrap(),
        ..Default::default()
    };
    let data = series(
        vec![split(
            1,
            "2026-03-01T23:30:00Z",
            "2026-03-01T23:36:00Z",
            1000.0,
            360,
            360,
        )],
        vec![],
    );
    let (csv, _) = workout_sheet_csv(&data, Some(&bare), utc8()).unwrap();
    let lines: Vec<&str> = csv.trim_start_matches(UTF8_BOM).lines().collect();
    // 跨过当地午夜：日期按当地算。
    assert_eq!(lines[1], "date,2026-03-02,start_time,07:30,distance_km,");
    assert_eq!(
        lines[2],
        "temperature_c,,humidity_pct,,wind_direction,,wind_speed_kmh,"
    );
    assert_eq!(lines[3], "moving_time,,avg_pace_per_km,");
    assert_eq!(lines[4], "avg_hr_bpm,,avg_cadence_spm,,avg_stride_cm,");
}

#[test]
fn manual_laps_are_not_intervals() {
    let manual = Some(LapStats {
        moving_ms: Some(240_000),
        stride_cm: Some(110.0),
        ..Default::default()
    });
    let data = series(
        vec![],
        vec![lap(1, 1000.0, 245, manual), lap(2, 500.0, 120, None)],
    );
    let (csv, rows) = workout_sheet_csv(&data, None, utc8()).unwrap();
    assert_eq!(rows, 2);
    let lines: Vec<&str> = csv.trim_start_matches(UTF8_BOM).lines().collect();
    assert_eq!(lines[0], "laps");
    assert_eq!(lines[1], LAPS_HEADER);
    assert!(lines[2].starts_with("1,1000,\"4'00\"\"\",4,00:04:00.00,240,160,,150,110,,"));
    // 没有手表统计的圈退回起止时长，配速自己算。
    assert!(lines[3].starts_with("2,500,\"4'00\"\"\",4,00:02:00.00,120,"));
    assert!(!csv.contains("intervals"));
    assert!(workout_intervals_csv(&data, utc8())
        .unwrap_err()
        .contains("不是间歇课"));
}

#[test]
fn intervals_alone_is_a_plain_table() {
    let data = series(
        vec![split(
            1,
            "2026-03-01T10:00:00Z",
            "2026-03-01T10:05:00Z",
            1000.0,
            300,
            300,
        )],
        vec![
            lap(1, 400.0, 95, interval(LapKind::Work, 95_000, 237.5)),
            lap(2, 100.0, 60, interval(LapKind::Recovery, 60_000, 600.0)),
            lap(3, 300.0, 120, interval(LapKind::Cooldown, 120_000, 400.0)),
        ],
    );
    let (csv, rows) = workout_intervals_csv(&data, utc8()).unwrap();
    assert_eq!(rows, 3);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines[0], format!("{UTF8_BOM}{INTERVALS_HEADER}"));
    assert!(lines[1].starts_with("1,work,"));
    assert!(lines[2].starts_with("2,recovery,"));
    assert!(lines[3].starts_with("3,cooldown,"));
    assert_eq!(lines.len(), 4);
}

#[test]
fn pool_lengths_keep_their_columns_and_formula_guard() {
    let mut length = lap(1, 25.0, 32, None);
    length.start_time = "=2026-03-01T10:00:00Z".into();
    length.pool = Some(PoolLength {
        stroke: Some("freestyle".into()),
        stroke_code: Some(2),
        stroke_count: Some(19),
        stroke_rate_spm: Some(35.6),
        distance_per_stroke_m: Some(1.32),
        swolf: Some(51),
        pace_s_per_100m: Some(128.0),
        swim_ms: Some(32_000),
        rest_after_seconds: Some(20),
    });
    let (csv, rows) = workout_sheet_csv(&series(vec![], vec![length]), None, utc8()).unwrap();
    assert_eq!(rows, 1);
    let lines: Vec<&str> = csv.trim_start_matches(UTF8_BOM).lines().collect();
    assert_eq!(lines[0], "pool_lengths");
    assert_eq!(lines[1], POOL_HEADER);
    assert!(lines[2].starts_with("1,25,32,00:00:32,160,,freestyle,19,35.6,1.32,51,128,20,'=2026"));
}

#[test]
fn empty_series_is_refused() {
    let err = workout_sheet_csv(&series(vec![], vec![]), None, utc8()).unwrap_err();
    assert!(err.contains("没有可导出的分段"), "{err}");
}
