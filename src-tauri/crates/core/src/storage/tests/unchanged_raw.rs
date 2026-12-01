//! 同一份报文原样又拉了一遍：不重写、不重新派生（3.1.1 反馈「每次同步都重写约 2.7 万条」）。

use super::*;
use base64::Engine;

/// 一天里第二次拉：键不变、窗口起点往后挪，起点之前的读数不在新报文里，但不是云端删的。
#[test]
fn a_later_window_under_the_same_key_keeps_the_readings_it_no_longer_asks_for() {
    let at = |hour| Utc.with_ymd_and_hms(2023, 11, 10, hour, 30, 0).unwrap();
    let reading = |hour: u32, value: i64| {
        serde_json::json!({
            "subType": "click",
            "timestamp": at(hour).timestamp_millis(),
            "extra": serde_json::json!({"spo2": value, "timestamp": at(hour).timestamp_millis()}).to_string(),
        })
    };
    let page = |start: u32, items: Vec<serde_json::Value>| RawRecord {
        stream: "wellness".into(),
        source_key: "wellness:spo2:user_events:2023-11-10:2023-11-13".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: at(start),
        end_utc: Some(at(start) + chrono::Duration::days(3)),
        payload: serde_json::json!({ "items": items }),
        capability: CapabilityStatus::Unverified,
    };
    let db = Database::in_memory().unwrap();
    let values = || -> Vec<f64> {
        let mut stmt = db
            .conn
            .prepare("SELECT value FROM metric_samples WHERE metric = 'spo2' ORDER BY timestamp")
            .unwrap();
        let rows = stmt.query_map([], |row| row.get(0)).unwrap();
        rows.map(|row| row.unwrap()).collect()
    };
    db.persist_fetched_record(&page(
        1,
        vec![reading(2, 95), reading(8, 96), reading(9, 97)],
    ))
    .unwrap();
    // 02:30 在新窗口之外，留着；08:30 在窗口里、新报文没有它，是云端删的。
    db.persist_fetched_record(&page(5, vec![reading(9, 97)]))
        .unwrap();
    assert_eq!(values(), [95.0, 97.0]);
    db.reprocess_raw_records().unwrap();
    assert_eq!(values(), [95.0, 97.0]);
}

fn band_record(day: &str) -> RawRecord {
    let encode = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
    let summary = serde_json::json!({
        "tz": 28800,
        "slp": {
            "st": 1_700_000_000i64,
            "ed": 1_700_021_600i64,
            "ss": 70,
            "stage": [
                {"mode": 5, "start": 0, "stop": 60},
                {"mode": 4, "start": 61, "stop": 200}
            ]
        }
    });
    let mut heart = vec![0_u8; 1440];
    for (index, value) in heart.iter_mut().enumerate().take(600) {
        *value = 50 + (index % 40) as u8;
    }
    RawRecord {
        stream: "sleep".into(),
        source_key: format!("band_data:detail:{day}:20"),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({
            "data": [{
                "uuid": format!("band-{day}"),
                "date_time": day,
                "device_id": "SN-BAND",
                "data_hr": encode(&heart),
                "summary": encode(&serde_json::to_vec(&summary).unwrap())
            }]
        }),
        capability: CapabilityStatus::Verified,
    }
}

fn max_rowid(db: &Database, table: &str) -> i64 {
    db.conn
        .query_row(
            &format!("SELECT COALESCE(MAX(rowid), 0) FROM {table}"),
            [],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn an_unchanged_sleep_payload_is_not_deleted_and_reinserted() {
    let db = Database::in_memory().unwrap();
    let record = band_record("2026-08-12");
    let (first_id, first) = db.persist_fetched_record(&record).unwrap();
    assert_eq!(first.primary_records, 1);
    let samples = max_rowid(&db, "metric_samples");
    let sessions = max_rowid(&db, "sleep_sessions");
    assert!(samples >= 600, "手环心率应当落库");

    let (second_id, second) = db.persist_fetched_record(&record).unwrap();
    assert_eq!(second_id, first_id);
    // 报告里的主计数照旧是睡眠段数，不因为跳过掉成 0。
    assert_eq!(second.primary_records, 1);
    assert_eq!(
        max_rowid(&db, "metric_samples"),
        samples,
        "手环心率不该删了重插"
    );
    assert_eq!(max_rowid(&db, "sleep_sessions"), sessions);

    // 内容变了才重新派生。
    let mut changed = record.clone();
    changed.payload["data"][0]["uuid"] = serde_json::json!("band-changed");
    db.persist_fetched_record(&changed).unwrap();
    assert!(max_rowid(&db, "metric_samples") > samples);
}

#[test]
fn an_unchanged_empty_payload_keeps_its_verdict_without_being_rewritten() {
    let db = Database::in_memory().unwrap();
    let record = RawRecord {
        stream: "heart_rate".into(),
        source_key: "heart_rate:2026-08-12".into(),
        source_scope: SourceScope::Device,
        device_id: None,
        start_utc: ts(),
        end_utc: None,
        payload: serde_json::json!({ "items": [] }),
        capability: CapabilityStatus::Verified,
    };
    let first = db.persist_fetched_record(&record).unwrap_err();
    assert!(first.is_unavailable());
    let quarantined_at: String = db
        .conn
        .query_row("SELECT quarantined_at FROM raw_quarantine", [], |row| {
            row.get(0)
        })
        .unwrap();
    let raw_rowid = max_rowid(&db, "raw_records");

    let second = db.persist_fetched_record(&record).unwrap_err();
    assert!(second.is_unavailable());
    assert_eq!(second.to_string(), first.to_string());
    let again: String = db
        .conn
        .query_row("SELECT quarantined_at FROM raw_quarantine", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(again, quarantined_at, "空报文不该被重新隔离一遍");
    assert_eq!(max_rowid(&db, "raw_records"), raw_rowid);
}

#[test]
fn an_identical_upsert_keeps_the_normalization_record() {
    // `invalidate_raw_normalization` 是 UPDATE OF payload_hash 触发器：值没变、
    // 只要出现在 SET 里也会把归一化记录删掉。同 hash 的写入不能再碰它。
    let db = Database::in_memory().unwrap();
    let record = band_record("2026-08-13");
    let (id, _) = db.persist_fetched_record(&record).unwrap();
    db.insert_raw_record(&record).unwrap();
    let kept: i64 = db
        .conn
        .query_row(
            "SELECT COUNT(*) FROM raw_normalization WHERE raw_record_id = ?1",
            [id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(kept, 1);
}
