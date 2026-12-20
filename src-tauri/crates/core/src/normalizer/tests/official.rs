//! 官方开放平台报文。夹具是按 2026-09-29 实测结构手写的合成数据，不含任何人的真实记录。

use super::*;

/// 2026-09-22 00:00 +08:00。
const SHANGHAI_MIDNIGHT: i64 = 1_789_920_000;

fn night(start_minute: i64, stop_minute: i64) -> Value {
    json!({
        "date": "2026-09-22",
        "deepSleepTime": 90, "shallowSleepTime": 250, "wakeTime": 10, "rem": 100,
        "start": SHANGHAI_MIDNIGHT + start_minute * 60,
        "stop": SHANGHAI_MIDNIGHT + stop_minute * 60,
        "sleepScore": 84, "rhr": 58, "sleepHrv": 70,
        "stage": [
            {"start": start_minute, "stop": start_minute + 59, "mode": 4},
            {"start": start_minute + 60, "stop": start_minute + 119, "mode": 5},
            {"start": start_minute + 120, "stop": start_minute + 180, "mode": 13}
        ],
        "napStage": [{"start": 800, "stop": 819, "mode": 4}]
    })
}

#[test]
fn official_sleep_anchors_stages_to_the_local_midnight_behind_the_session() {
    let raw = json!({ "items": [night(1443, 1893)], "timeZone": "Asia/Shanghai" });
    let nights = Normalizer::normalize_official_sleep(&raw);
    assert_eq!(nights.len(), 1);
    let session = &nights[0].session;
    assert_eq!(
        session.sleep_id,
        format!("official:{}", SHANGHAI_MIDNIGHT + 1443 * 60)
    );
    assert_eq!(session.stages[0].start_time, session.start_time);
    // 认不出的 mode 是 unknown，留下原始码；不是 awake。
    assert_eq!(session.stages[2].stage, "unknown");
    assert_eq!(session.stages[2].raw_mode, Some(13));
    assert_eq!(session.duration_minutes, 450 - 10);
    assert_eq!(session.rem_minutes, Some(100));
    assert_eq!(nights[0].rem_seconds, Some(6000));
    assert_eq!(nights[0].nap_total_seconds, Some(20 * 60));
    // 小睡阶段片和夜间同一个零点：800 分 = 9-22 13:20（+08:00），20 分钟浅睡（#ede65b0a）。
    let nap = &nights[0].nap_stages;
    assert_eq!(nap.len(), 1);
    assert_eq!(nap[0].stage, "light");
    assert_eq!(nap[0].start_time.timestamp(), SHANGHAI_MIDNIGHT + 800 * 60);
    assert_eq!(nap[0].end_time.timestamp(), SHANGHAI_MIDNIGHT + 820 * 60);
}

/// 夜间阶段对不上零点时，小睡也一片不放：不按猜的零点把午睡平移到别的时刻。
#[test]
fn naps_are_not_placed_without_a_trusted_anchor() {
    let mut no_stages = night(1443, 1893);
    no_stages["stage"] = json!([]);
    let nights = Normalizer::normalize_official_sleep(&json!({ "items": [no_stages] }));
    assert!(nights[0].nap_stages.is_empty());
    assert_eq!(nights[0].nap_total_seconds, Some(20 * 60), "总时长照旧");
}

#[test]
fn official_sleep_skips_days_without_a_session_and_never_invents_naps_or_scores() {
    let mut empty_nap = night(1443, 1893);
    empty_nap["napStage"] = json!([]);
    empty_nap["sleepScore"] = json!(0);
    let mut no_nap_field = night(1443, 1893);
    no_nap_field.as_object_mut().unwrap().remove("napStage");
    let raw = json!({ "items": [
        {"date": "2026-09-23", "start": 0, "stop": 0, "stage": []},
        empty_nap,
    ]});
    let nights = Normalizer::normalize_official_sleep(&raw);
    assert_eq!(nights.len(), 1);
    assert_eq!(nights[0].nap_total_seconds, Some(0));
    assert_eq!(nights[0].session.score, None);
    let other = Normalizer::normalize_official_sleep(&json!({ "items": [no_nap_field] }));
    assert_eq!(other[0].nap_total_seconds, None);
}

#[test]
fn a_stage_anchor_that_does_not_line_up_with_any_time_zone_is_refused() {
    assert_eq!(
        official_stage_anchor(SHANGHAI_MIDNIGHT + 1443 * 60, 1443),
        Some(SHANGHAI_MIDNIGHT)
    );
    // 最早一段比会话开始晚一小时以上：对不上，不画阶段条。
    assert_eq!(
        official_stage_anchor(SHANGHAI_MIDNIGHT + 1443 * 60, 1443 - 60 * 12 - 40),
        None
    );
}

#[test]
fn unworn_minutes_are_not_heart_rate_readings() {
    let raw = json!({ "items": [
        {"date": "2026-09-28", "minute": 0, "heartRateData": 0, "timestamp": 1_790_524_800, "measureType": "AUTO"},
        {"date": "2026-09-28", "minute": 1, "heartRateData": 63, "timestamp": 1_790_524_860, "measureType": "AUTO"}
    ]});
    let samples = Normalizer::normalize_official_heart_rate(&raw);
    assert_eq!(samples.len(), 1);
    assert_eq!(samples[0].value, 63.0);
    assert_eq!(samples[0].unit, "bpm");
}

#[test]
fn hourly_steps_need_the_request_time_zone_and_are_not_zero_filled() {
    let items = json!([{"date": "2026-09-28", "hour": 11, "steps": 208}]);
    assert!(Normalizer::normalize_official_activity_hourly(&json!({ "items": items })).is_empty());
    let samples = Normalizer::normalize_official_activity_hourly(
        &json!({ "items": items, "timeZone": "Asia/Shanghai" }),
    );
    assert_eq!(samples.len(), 1);
    assert_eq!(samples[0].metric, "steps_hourly");
    // 上海 11 点 = 03:00Z。
    assert_eq!(
        samples[0].timestamp.to_rfc3339(),
        "2026-09-28T03:00:00+00:00"
    );
}

#[test]
fn daily_activity_uses_the_legacy_metric_names() {
    let raw = json!({ "items": [{"date": "2026-09-22", "steps": 4318, "distance": 3104, "calories": 378, "walkTime": 44}] });
    let names: Vec<_> = Normalizer::normalize_official_activity_daily(&raw)
        .into_iter()
        .map(|row| (row.metric, row.unit))
        .collect();
    assert_eq!(
        names,
        vec![
            ("steps".to_string(), "steps".to_string()),
            ("distance".to_string(), "m".to_string()),
            ("active_calories".to_string(), "kcal".to_string()),
        ]
    );
}

#[test]
fn official_workouts_map_their_type_names_and_keep_the_track_id() {
    let raw = json!({ "items": [{
        "trackId": "1789908976", "source": "run.8716544.huami.com",
        "startTime": 1_789_908_976, "endTime": 1_789_910_708, "sportTime": 1732,
        "distance": 4585, "calories": 350, "averageHeartRate": 164,
        "averageStepFrequency": 152, "averageStrideLength": 104, "totalStep": 4402,
        "altitudeAscend": -1, "type": "OUTDOOR_RUN"
    }]});
    let rows = Normalizer::normalize_workouts_with_sport(
        &Normalizer::official_sports_as_legacy(&raw),
        None,
    )
    .unwrap();
    assert_eq!(rows[0].workout_id, "1789908976");
    assert_eq!(rows[0].workout_type, "run");
    assert_eq!(rows[0].avg_cadence_spm, Some(152.0));
    assert_eq!(rows[0].elevation_gain_m, None);
    assert_eq!(official_workout_type("CIRCUIT_MODE"), "circuit_mode");
}

#[test]
fn official_detail_decodes_with_the_legacy_decoder() {
    let raw = json!({
        "trackId": "1700000000", "source": "run.1.huami.com", "startTime": 1_700_000_000,
        "samplingTime": "0;1;1;", "latitudeLongitude": "3023329900,12003916366;433,-4500;466,-4800;",
        "altitude": "-2000277;1025;1015;", "heartRate": "0,110;1,2;1,3;", "distance": "",
        "pause": "", "provider": "gps", "distanceInCentimeter": "0,0;1,399;1,835;"
    });
    let legacy = Normalizer::official_detail_as_legacy(&raw);
    assert!(legacy["data"].get("distance").is_none());
    // `distanceInCentimeter` 接成 `currentDistance`（#143）；单位由入库时和汇总距离对账把关。
    assert_eq!(legacy["data"]["currentDistance"], "0,0;1,399;1,835;");
    let decoded = crate::decoder::decode_workout_detail(&legacy, None, None).unwrap();
    assert_eq!(decoded.route.len(), 3);
    assert!(!decoded.samples.is_empty());
    assert!(decoded
        .samples
        .iter()
        .any(|sample| sample.distance_m == Some(8.35)));
}

#[test]
fn official_body_becomes_weight_samples() {
    let raw = json!({ "items": [{"weight": 58, "height": 173, "bmi": 19.38, "weightType": 7, "timestamp": 1_779_718_842}] });
    let batch = Normalizer::normalize_weight(&Normalizer::official_body_as_legacy(&raw));
    let names: Vec<_> = batch
        .metric_samples
        .iter()
        .map(|row| row.metric.as_str())
        .collect();
    assert_eq!(names, vec!["weight", "bmi", "height"]);
}

/// 代码审查 R10：非空但认不出的小睡数组不是「没睡午觉」；部分认不出也不凑
/// 一个偏小的总数。缺清醒时长时不拿在床时长冒充睡着时长。
#[test]
fn unreadable_naps_are_unknown_and_missing_wake_time_is_not_zero() {
    let mut broken = night(1443, 1893);
    broken["napStage"] = json!([{"start": 30}]);
    let mut partial = night(1443, 1893);
    partial["napStage"] = json!([{"start": 800, "stop": 819, "mode": 4}, {"start": 900}]);
    let nights = Normalizer::normalize_official_sleep(&json!({ "items": [broken, partial] }));
    assert_eq!(nights.len(), 2);
    assert_eq!(nights[0].nap_total_seconds, None, "全坏的数组不是 0");
    assert_eq!(nights[1].nap_total_seconds, None, "部分坏也是不知道");

    let mut no_wake = night(1443, 1893);
    no_wake.as_object_mut().unwrap().remove("wakeTime");
    let nights = Normalizer::normalize_official_sleep(&json!({ "items": [no_wake] }));
    let session = &nights[0].session;
    assert_eq!(session.awake_minutes, None);
    assert_eq!(
        session.duration_minutes,
        90 + 250 + 100,
        "用实测分期，不是 450 分钟在床时长"
    );
    assert_eq!(session.time_in_bed_minutes, Some(450));
}

/// 官方 body 的体成分字段和旧通道同名：整条交给 normalize_weight，不再只剩体重、身高、BMI。
/// 文档示例里 0.66 这种对不上「水分率 %」的读数照样按范围丢掉。
#[test]
fn official_body_keeps_the_body_composition_fields() {
    let raw = json!({ "items": [{
        "weight": 70.2, "height": 175, "bmi": 22.9,
        "fatRate": 21.4, "bodyWaterRate": 0.66, "boneMass": 2.9,
        "metabolism": 1580, "muscleRate": 52.3, "visceralFat": 9,
        "weightType": 0, "timestamp": 1_779_718_842
    }] });
    let legacy = Normalizer::official_body_as_legacy(&raw);
    assert_eq!(legacy["items"][0]["weightType"], 0);
    assert!(legacy["items"][0]["summary"].get("timestamp").is_none());
    let batch = Normalizer::normalize_weight(&legacy);
    let value = |metric: &str| {
        batch
            .metric_samples
            .iter()
            .find(|row| row.metric == metric)
            .map(|row| row.value)
    };
    assert_eq!(value("body_fat_rate"), Some(21.4));
    assert_eq!(value("muscle_mass"), Some(52.3));
    assert_eq!(value("bone_mass"), Some(2.9));
    assert_eq!(value("bmr"), Some(1580.0));
    assert_eq!(value("visceral_fat"), Some(9.0));
    assert_eq!(value("body_water_rate"), None, "0.66 不是百分比读数");
    assert!(batch
        .diagnostics
        .iter()
        .any(|line| line.contains("body_water_rate")));
}

#[test]
fn official_body_comp_converts_grams_to_kg_and_enforces_wellness_bounds() {
    use super::super::official::{
        normalize_official_body_comp, official_metric_allowed, OfficialBodyCompField,
    };

    let w = normalize_official_body_comp("2026-12-01", OfficialBodyCompField::Weight, 70_500.0)
        .expect("valid weight in grams");
    assert_eq!(w.metric, "weight");
    assert_eq!(w.unit, "kg");
    assert!((w.value - 70.5).abs() < 1e-6);

    let m = normalize_official_body_comp("2026-12-01", OfficialBodyCompField::MuscleMass, 54_200.0)
        .expect("valid muscle mass in grams");
    assert_eq!(m.metric, "muscle_mass");
    assert_eq!(m.unit, "kg");
    assert!((m.value - 54.2).abs() < 1e-6);

    let b = normalize_official_body_comp("2026-12-01", OfficialBodyCompField::BoneMass, 3_100.0)
        .expect("valid bone mass in grams");
    assert_eq!(b.metric, "bone_mass");
    assert_eq!(b.unit, "kg");
    assert!((b.value - 3.1).abs() < 1e-6);

    let f = normalize_official_body_comp("2026-12-01", OfficialBodyCompField::FatRate, 18.5)
        .expect("valid fat rate %");
    assert_eq!(f.metric, "body_fat_rate");
    assert_eq!(f.unit, "%");
    assert!((f.value - 18.5).abs() < 1e-6);

    // Negative / boundary cases: implausible weights, non-finite inputs, bogus percentages, invalid dates.
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::Weight, 9_999_999.0)
            .is_none()
    );
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::Weight, 500.0).is_none()
    );
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::Weight, 0.0).is_none()
    );
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::Weight, f64::NAN)
            .is_none()
    );
    assert!(normalize_official_body_comp(
        "2026-12-01",
        OfficialBodyCompField::Weight,
        f64::INFINITY
    )
    .is_none());
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::FatRate, 250.0).is_none()
    );
    assert!(
        normalize_official_body_comp("2026-12-01", OfficialBodyCompField::FatRate, 0.5).is_none()
    );
    assert!(
        normalize_official_body_comp("2026-02-30", OfficialBodyCompField::Weight, 70_000.0)
            .is_none()
    );
    assert!(
        normalize_official_body_comp("not-a-date", OfficialBodyCompField::FatRate, 18.5).is_none()
    );

    // Official prohibition allow-list check (positive and negative).
    for allowed in [
        "weight",
        "muscle_mass",
        "bone_mass",
        "body_fat_rate",
        "steps",
    ] {
        assert!(
            official_metric_allowed(allowed),
            "expected {allowed} to be allowed"
        );
    }
    for forbidden in super::super::official::OFFICIAL_FORBIDDEN_METRICS {
        assert!(
            !official_metric_allowed(forbidden),
            "expected {forbidden} to be forbidden"
        );
    }
}

#[test]
fn official_normalizer_source_never_constructs_forbidden_metric_literals() {
    let source = include_str!("../official.rs");
    // Strip the OFFICIAL_FORBIDDEN_METRICS definition and comments before checking DailyMetric emissions.
    let without_table = source
        .split("pub fn official_metric_allowed")
        .nth(1)
        .expect("official_metric_allowed present");
    let code_only: String = without_table
        .lines()
        .map(|line| line.split("//").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    for forbidden in super::super::official::OFFICIAL_FORBIDDEN_METRICS {
        let needle = format!("\"{forbidden}\"");
        assert!(
            !code_only.contains(&needle),
            "normalizer/official.rs must never emit forbidden metric literal {needle}"
        );
    }
}
