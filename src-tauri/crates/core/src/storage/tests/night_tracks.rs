use super::*;

use base64::{engine::general_purpose::STANDARD, Engine as _};

const START: i64 = 1_700_000_000;

fn night(id: &str, start: i64, end: i64) -> SleepSession {
    let at = |seconds| DateTime::from_timestamp(seconds, 0).unwrap();
    SleepSession {
        sleep_id: id.into(),
        start_time: at(start),
        end_time: at(end),
        score: None,
        duration_minutes: ((end - start) / 60) as i32,
        deep_minutes: None,
        light_minutes: None,
        rem_minutes: None,
        awake_minutes: None,
        source_scope: SourceScope::Device,
        device_id: Some("watch".into()),
        synced_at: None,
        time_in_bed_minutes: None,
        stages: Vec::new(),
        wake_count: None,
    }
}

fn sample(db: &Database, metric: &str, at: i64, value: f64, scope: SourceScope, device: &str) {
    db.insert_metric_sample(&MetricSample {
        metric: metric.into(),
        timestamp: DateTime::from_timestamp(at, 0).unwrap(),
        value,
        unit: "x".into(),
        source_scope: scope,
        device_id: Some(device.into()),
    })
    .unwrap();
}

fn track<'a>(tracks: &'a [NightTrack], metric: &str) -> Option<&'a NightTrack> {
    tracks.iter().find(|track| track.metric == metric)
}

/// 只给起止之间的点；同一时刻优先融合的、再优先这条睡眠自己那块表；没有的序列不出现。
#[test]
fn night_tracks_keep_one_reading_per_moment_inside_the_night() {
    let db = Database::in_memory().unwrap();
    db.insert_sleep_session(&night("n", START, START + 3600))
        .unwrap();
    sample(
        &db,
        "heart_rate",
        START - 60,
        99.0,
        SourceScope::Device,
        "watch",
    );
    sample(&db, "heart_rate", START, 55.0, SourceScope::Device, "watch");
    sample(
        &db,
        "heart_rate",
        START,
        54.0,
        SourceScope::UserFused,
        "other",
    );
    sample(
        &db,
        "heart_rate",
        START + 60,
        70.0,
        SourceScope::Device,
        "other",
    );
    sample(
        &db,
        "heart_rate",
        START + 60,
        52.0,
        SourceScope::Device,
        "watch",
    );
    sample(
        &db,
        "heart_rate",
        START + 3661,
        99.0,
        SourceScope::Device,
        "watch",
    );
    sample(&db, "spo2", START + 60, 97.0, SourceScope::Device, "watch");

    let tracks = db.night_tracks("n").unwrap();
    assert_eq!(
        track(&tracks, "heart_rate").unwrap().points,
        vec![(START * 1000, 54.0), ((START + 60) * 1000, 52.0)]
    );
    assert!(track(&tracks, "spo2").is_none(), "一个点连不成线");
    assert!(track(&tracks, "respiratory_rate").is_none());
    assert!(db.night_tracks("missing").unwrap().is_empty());
}

/// 逐分钟 RMSSD 和一夜几个点的 HRV 只画一条：有 RMSSD 就用它。
#[test]
fn night_tracks_prefer_rmssd_over_sparse_hrv() {
    let db = Database::in_memory().unwrap();
    db.insert_sleep_session(&night("n", START, START + 3600))
        .unwrap();
    for minute in 0..3 {
        sample(
            &db,
            "hrv",
            START + minute * 60,
            40.0,
            SourceScope::Device,
            "watch",
        );
    }
    assert!(track(&db.night_tracks("n").unwrap(), "hrv").is_some());
    for minute in 0..3 {
        sample(
            &db,
            "hrv_rmssd",
            START + minute * 60,
            50.0,
            SourceScope::Device,
            "watch",
        );
    }
    let tracks = db.night_tracks("n").unwrap();
    assert!(track(&tracks, "hrv").is_none());
    assert_eq!(track(&tracks, "hrv_rmssd").unwrap().points.len(), 3);
}

/// 呼吸率从原始报文现解：第 i 个字节是条目时刻之后第 i 分钟，跨过 UTC 零点的一夜由两个条目拼成；
/// 坏报文只丢它自己那一段。
#[test]
fn night_tracks_decode_breathing_minutes_across_midnight() {
    let db = Database::in_memory().unwrap();
    let midnight = 1_699_920_000_i64; // 2023-11-14T00:00:00Z
    let next = midnight + 86_400;
    db.insert_sleep_session(&night("n", next - 120, next + 120))
        .unwrap();
    let day = |start: i64, filled: &[(usize, u8)]| {
        let mut bytes = vec![0_u8; 1440];
        for (minute, value) in filled {
            bytes[*minute] = *value;
        }
        serde_json::json!({
            "timestamp": start * 1000,
            "value": { "measurements": STANDARD.encode(bytes) },
        })
    };
    let insert = |key: &str, payload: serde_json::Value, date: &str| {
        let id = db
            .insert_raw_record(&RawRecord {
                stream: "wellness".into(),
                source_key: key.into(),
                source_scope: SourceScope::Device,
                device_id: None,
                start_utc: DateTime::from_timestamp(midnight, 0).unwrap(),
                end_utc: None,
                payload,
                capability: CapabilityStatus::Verified,
            })
            .unwrap();
        db.insert_daily_metric_with_raw(
            &DailyMetric {
                date: date.into(),
                metric: "respiratory_rate".into(),
                value: 14.0,
                unit: "brpm".into(),
                source_scope: SourceScope::Device,
                device_id: None,
            },
            Some(id),
        )
        .unwrap();
    };
    insert(
        "wellness:respiratory_rate:a",
        serde_json::json!({ "items": [
            day(midnight, &[(1437, 20), (1438, 13), (1439, 14)]),
            day(next, &[(0, 15), (1, 0), (2, 200), (3, 18)]),
        ] }),
        "2023-11-14",
    );
    insert(
        "wellness:respiratory_rate:b",
        serde_json::json!({ "items": [{ "timestamp": 1, "value": { "measurements": "AAAA" } }] }),
        "2023-11-15",
    );

    let tracks = db.night_tracks("n").unwrap();
    assert_eq!(
        track(&tracks, "respiratory_rate").unwrap().points,
        vec![
            ((next - 120) * 1000, 13.0),
            ((next - 60) * 1000, 14.0),
            (next * 1000, 15.0),
        ]
    );
}
