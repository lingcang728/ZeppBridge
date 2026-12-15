use super::*;
use crate::connectors::ZeppConnector;
use crate::fetcher::DataFetcher;
use crate::models::{AuthInfo, CapabilityStatus};
use crate::storage::Database;
use std::sync::atomic::AtomicBool;

#[test]
fn status_names_are_not_success_for_optional_states() {
    assert_eq!(status_name(&StreamStatus::Unavailable), "unavailable");
    assert_eq!(status_name(&StreamStatus::Unverified), "unverified");
}

#[test]
fn empty_heart_rate_response_stays_neutral_but_an_unreadable_payload_fails() {
    let db = Database::in_memory().unwrap();
    let stream = "heart_rate";
    let persist = |payload| {
        SyncManager::persist_record(
            &db,
            FetchedRecord {
                incomplete: false,
                incomplete_reason: None,
                raw: RawRecord {
                    stream: stream.into(),
                    source_key: "heart-rate-fixture".into(),
                    source_scope: SourceScope::UserFused,
                    device_id: None,
                    start_utc: Utc::now(),
                    end_utc: None,
                    payload,
                    capability: CapabilityStatus::Verified,
                },
            },
        )
        .unwrap()
        .report
    };
    let parse_state = || {
        db.data_health(30, 0)
            .unwrap()
            .streams
            .into_iter()
            .find(|entry| entry.stream == stream)
            .unwrap()
            .parse
    };
    let empty = persist(serde_json::json!({"items":[]}));
    assert_eq!(empty.status, StreamStatus::Unavailable);
    assert_eq!(parse_state().state, "ok");
    let malformed = persist(serde_json::json!({"items":[{"unexpected":true}]}));
    assert_eq!(malformed.status, StreamStatus::Failed);
    assert_eq!(
        parse_state().error_kind.as_deref(),
        Some("unrecognized_payload")
    );
    // 一页里只有还没对照样本的打包读数（#186 的 `type: 1`）：未验证，不是失败，
    // 不能让整次同步变成部分失败。
    let unverified = persist(serde_json::json!({"items":[
        {"generatedTime": 1791095423_i64, "heartRateData": "Xh", "type": 1},
        {"generatedTime": 1791095483_i64, "heartRateData": "Xko", "type": 1}
    ]}));
    assert_eq!(unverified.status, StreamStatus::Unverified);
    // 同一页里混进真看不懂的条目，仍然是失败。
    let mixed = persist(serde_json::json!({"items":[
        {"generatedTime": 1791095423_i64, "heartRateData": "Xko", "type": 1},
        {"generatedTime": 1791095483_i64, "heartRateData": "***"}
    ]}));
    assert_eq!(mixed.status, StreamStatus::Failed);
}

#[tokio::test]
async fn workout_sync_records_only_confirmed_complete_empty_days() {
    use chrono::TimeZone;
    let connector = ZeppConnector::new(AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    })
    .unwrap();
    let manager = SyncManager::new(
        DataFetcher::new(connector),
        Database::in_memory().unwrap(),
        Arc::new(AtomicBool::new(false)),
    );
    let start = Utc.with_ymd_and_hms(2023, 10, 1, 0, 0, 0).unwrap();
    let end = Utc.with_ymd_and_hms(2023, 12, 1, 0, 0, 0).unwrap();
    let make = |next: i64| {
        let payload = serde_json::json!({"data":{"items":[],"next":next}});
        FetchedRecord {
            incomplete: false,
            incomplete_reason: None,
            raw: RawRecord {
                stream: "workouts".into(),
                source_key: crate::fetcher::sport_history_key("run", &payload),
                source_scope: SourceScope::Device,
                device_id: None,
                start_utc: start,
                end_utc: Some(end),
                payload,
                capability: CapabilityStatus::Verified,
            },
        }
    };
    let day = chrono::NaiveDate::from_ymd_opt(2023, 11, 28).unwrap();
    // A page that still points further back is not the end of the list.
    manager
        .persist_records("workouts", vec![make(end.timestamp())])
        .await
        .unwrap();
    assert_eq!(
        manager
            .db
            .lock()
            .await
            .training_load_balance(day, day)
            .unwrap()[0]
            .acute_7d,
        None
    );
    manager
        .persist_records("workouts", vec![make(-1)])
        .await
        .unwrap();
    let point = manager
        .db
        .lock()
        .await
        .training_load_balance(day, day)
        .unwrap()
        .remove(0);
    assert_eq!(point.acute_7d, Some(0.0));
    assert_eq!(point.chronic_28d, Some(0.0));
    assert_eq!(point.chronic_days_with_data, 28);
    assert_eq!(point.acute_chronic_ratio, None);
}

#[tokio::test]
async fn incomplete_fetch_persists_data_but_keeps_sync_retryable() {
    let db = Database::in_memory().unwrap();
    let connector = ZeppConnector::new(AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    })
    .unwrap();
    let manager = SyncManager::new(
        DataFetcher::new(connector),
        db,
        Arc::new(AtomicBool::new(false)),
    );
    let record = FetchedRecord {
        incomplete: true,
        incomplete_reason: Some("spo2_odi: HTTP 400".into()),
        raw: RawRecord {
            stream: "heart_rate".into(),
            source_key: "partial-test".into(),
            source_scope: SourceScope::UserFused,
            device_id: None,
            start_utc: Utc::now(),
            end_utc: None,
            payload: serde_json::json!({"items": [{"timestamp": 1800000000, "value": 70}]}),
            capability: CapabilityStatus::Verified,
        },
    };
    let report = manager
        .persist_records("heart_rate", vec![record])
        .await
        .unwrap();
    assert_eq!(report.status, StreamStatus::Failed);
    assert_eq!(report.raw_records, 1);
    assert_eq!(report.records_written, 1);
    assert_eq!(report.message.as_deref(), Some("spo2_odi: HTTP 400"));
    let db = manager.db.lock().await;
    let state = db.get_sync_state("heart_rate").unwrap().unwrap();
    assert_eq!(state.status, "failed");
    assert_eq!(state.message.as_deref(), Some("spo2_odi: HTTP 400"));
    let (status, written, reason) = classify_backfill_report(&report, true);
    assert_eq!(reason.unwrap().1, "spo2_odi: HTTP 400");
    assert_eq!(status, ChunkStatus::Partial);
    assert_eq!(written, 1);
}

#[tokio::test]
async fn failure_report_preserves_records_written() {
    let dir = std::env::temp_dir().join(format!(
        "zeppbridge-sync-test-{}-{}",
        std::process::id(),
        crate::unique_suffix()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db = Database::new(dir.join("test.db")).unwrap();
    db.update_sync_state_details(
        "heart_rate",
        None,
        "success",
        None,
        false,
        500,
        CapabilityStatus::Verified,
        None,
    )
    .unwrap();

    let auth = AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    };
    let connector = ZeppConnector::new(auth).unwrap();
    let fetcher = DataFetcher::new(connector);
    let manager = SyncManager::new(fetcher, db, Arc::new(AtomicBool::new(false)));

    let error = ZeppBridgeError::HttpStatus {
        status: 500,
        message: "boom".into(),
    };
    let report = manager.failure_report("heart_rate", &error).await.unwrap();
    assert_eq!(report.records_written, 500);
    let report = manager.heart_rate_fetch_error(&error).await.unwrap();
    assert_eq!(report.status, StreamStatus::Failed);
    let report = manager
        .heart_rate_fetch_error(&ZeppBridgeError::DataUnavailable("响应 items 为空".into()))
        .await
        .unwrap();
    assert_eq!(report.status, StreamStatus::Unavailable);
    assert_eq!(report.records_written, 500);
    assert!(!report.needs_reauth);
    let unavailable = manager
        .unavailable_report("heart_rate", &error)
        .await
        .unwrap();
    assert_eq!(unavailable.records_written, 500);

    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn cancel_is_cancelled_not_a_config_error() {
    let db = Database::in_memory().unwrap();
    let auth = AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    };
    let connector = ZeppConnector::new(auth).unwrap();
    let fetcher = DataFetcher::new(connector);
    let manager = SyncManager::new(fetcher, db, Arc::new(AtomicBool::new(false)));
    manager.request_cancel();
    let error = manager.abort_if_cancelled().unwrap_err();
    assert!(error.is_cancelled(), "{error:?}");
    assert_eq!(error.code(), "err.core.cancelled");
    assert!(!matches!(error, ZeppBridgeError::ConfigError(_)));
}

#[test]
fn a_partial_fetch_is_not_recorded_as_persisted() {
    let (status, written, reason) =
        classify_backfill_report(&sample_report(StreamStatus::Success, 9, None), true);
    assert_eq!(status, ChunkStatus::Partial);
    assert_eq!(written, 9);
    assert_eq!(reason.unwrap().0, "err.backfill.partial_window");
    assert!(status.needs_work());
}

#[test]
fn a_failed_stream_with_writes_stays_retryable() {
    let (status, written, reason) = classify_backfill_report(
        &sample_report(StreamStatus::Failed, 4, Some("写不进去")),
        false,
    );
    assert_eq!(status, ChunkStatus::Partial);
    assert_eq!(written, 4);
    assert_eq!(reason.unwrap().0, "err.backfill.partial_window");
}

#[test]
fn unverified_parse_failure_is_not_empty_from_cloud() {
    let (status, written, reason) = classify_backfill_report(
        &sample_report(StreamStatus::Unverified, 0, Some("看不懂")),
        false,
    );
    assert_eq!(status, ChunkStatus::Failed);
    assert_eq!(written, 0);
    assert_eq!(reason.unwrap().0, "err.backfill.no_canonical_records");
    assert!(status.needs_work());
}

#[test]
fn empty_success_is_still_empty_from_cloud() {
    let (status, written, reason) =
        classify_backfill_report(&sample_report(StreamStatus::Success, 0, None), false);
    assert_eq!(status, ChunkStatus::EmptyFromCloud);
    assert_eq!(written, 0);
    assert!(reason.is_none());
    assert!(!status.needs_work());
}

#[test]
fn true_all_success_is_persisted() {
    let (status, written, reason) =
        classify_backfill_report(&sample_report(StreamStatus::Success, 20, None), false);
    assert_eq!(status, ChunkStatus::Persisted);
    assert_eq!(written, 20);
    assert!(reason.is_none());
    assert!(!status.needs_work());
}

#[tokio::test]
async fn cancel_and_wait_sets_the_flag_and_returns_when_idle() {
    let dir = std::env::temp_dir().join(format!(
        "zeppbridge-sync-cancel-{}-{}",
        std::process::id(),
        crate::unique_suffix()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db = Database::new(dir.join("test.db")).unwrap();
    let auth = AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    };
    let connector = ZeppConnector::new(auth).unwrap();
    let fetcher = DataFetcher::new(connector);
    let manager = SyncManager::new(fetcher, db, Arc::new(AtomicBool::new(false)));

    assert!(!manager.cancel.load(Ordering::SeqCst));
    manager.cancel_and_wait().await;
    assert!(manager.cancel.load(Ordering::SeqCst));

    let _ = std::fs::remove_dir_all(dir);
}

fn sample_report(status: StreamStatus, written: i64, message: Option<&str>) -> StreamReport {
    StreamReport {
        stream: "heart_rate".into(),
        status,
        records_written: written,
        raw_records: 1,
        capability: match status {
            StreamStatus::Success => CapabilityStatus::Verified,
            StreamStatus::Unverified => CapabilityStatus::Unverified,
            StreamStatus::Failed | StreamStatus::Unavailable => CapabilityStatus::Unavailable,
        },
        needs_reauth: false,
        message: message.map(str::to_owned),
    }
}

#[test]
fn a_failed_record_keeps_the_aggregate_failed() {
    let aggregate = aggregate_stream_reports(
        "heart_rate",
        &[
            sample_report(StreamStatus::Success, 10, None),
            sample_report(StreamStatus::Failed, 0, Some("写不进去")),
        ],
    );
    assert_eq!(aggregate.status, StreamStatus::Failed);
    assert_eq!(aggregate.records_written, 10);
    assert!(
        aggregate.message.is_some(),
        "失败时仍要留下说明：{:?}",
        aggregate.message
    );
}

#[test]
fn unverified_notices_can_fold_into_success_when_nothing_failed() {
    let aggregate = aggregate_stream_reports(
        "sleep",
        &[
            sample_report(StreamStatus::Success, 3, None),
            sample_report(StreamStatus::Unverified, 0, Some("响应没有可识别记录")),
        ],
    );
    assert_eq!(aggregate.status, StreamStatus::Success);
    assert_eq!(aggregate.records_written, 3);
}

#[test]
fn unverified_notice_outranks_a_later_empty_page() {
    for reports in [
        [
            sample_report(StreamStatus::Unverified, 0, Some("跳过了读不懂的条目")),
            sample_report(StreamStatus::Unavailable, 0, Some("响应 items 为空")),
        ],
        [
            sample_report(StreamStatus::Unavailable, 0, Some("响应 items 为空")),
            sample_report(StreamStatus::Unverified, 0, Some("跳过了读不懂的条目")),
        ],
    ] {
        let aggregate = aggregate_stream_reports("heart_rate", &reports);
        assert_eq!(aggregate.status, StreamStatus::Unverified);
        assert_eq!(aggregate.capability, CapabilityStatus::Unverified);
        assert_eq!(aggregate.message.as_deref(), Some("跳过了读不懂的条目"));
    }

    let only_empty = aggregate_stream_reports(
        "heart_rate",
        &[
            sample_report(StreamStatus::Unavailable, 0, Some("响应 items 为空")),
            sample_report(StreamStatus::Unavailable, 0, Some("响应 items 为空")),
        ],
    );
    assert_eq!(only_empty.status, StreamStatus::Unavailable);
}

#[test]
fn pending_details_all_failed_is_an_error() {
    let http = ZeppBridgeError::HttpStatus {
        status: 500,
        message: "boom".into(),
    };
    assert!(pending_details_outcome(Vec::<StreamReport>::new(), Some(http)).is_err());

    let unavailable = ZeppBridgeError::DataUnavailable("gone".into());
    assert!(pending_details_outcome(Vec::<StreamReport>::new(), Some(unavailable)).is_err());

    assert!(pending_details_outcome(Vec::<StreamReport>::new(), None)
        .unwrap()
        .is_empty());
}

#[test]
fn short_chunk_start_does_not_panic() {
    assert_eq!(chunk_month_label("2026-08-01"), "2026-08");
    assert_eq!(chunk_month_label("2026"), "2026");
    assert_eq!(chunk_month_label(""), "");
}

#[test]
fn cleanup_old_data_rejects_out_of_range_days() {
    // 同步路径用 `if let Err` 接住这条错误，不再 `?` 顶掉整次报告。
    let db = Database::in_memory().unwrap();
    assert!(db.cleanup_old_data(0).is_err());
    assert!(db.cleanup_old_data(366).is_err());
}

#[tokio::test]
async fn empty_pending_details_clears_a_stale_failed_status() {
    let dir = std::env::temp_dir().join(format!(
        "zeppbridge-sync-empty-pending-{}-{}",
        std::process::id(),
        crate::unique_suffix()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db = Database::new(dir.join("test.db")).unwrap();
    db.update_sync_state_details(
        "workout_detail",
        None,
        "failed",
        Some("上一轮全败"),
        false,
        12,
        CapabilityStatus::Unavailable,
        Some("上一轮全败".into()),
    )
    .unwrap();

    let auth = AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    };
    let connector = ZeppConnector::new(auth).unwrap();
    let fetcher = DataFetcher::new(connector);
    let manager = SyncManager::new(fetcher, db, Arc::new(AtomicBool::new(false)));

    let report = manager.persist_empty_pending_details().await.unwrap();
    assert_eq!(report.status, StreamStatus::Success);
    assert_eq!(report.records_written, 0);

    let state = {
        let db = manager.db.lock().await;
        db.get_sync_state("workout_detail").unwrap().unwrap()
    };
    assert_eq!(state.status, "success");
    assert_eq!(state.records_written, 12);

    let _ = std::fs::remove_dir_all(dir);
}

/// 定时同步平时只拉最近几天；一天里没有成功的整窗同步（或者从来没有过），
/// 就照旧拉整窗，手表晚几天才上云的数据不会漏。
#[test]
fn auto_sync_pulls_the_full_window_once_a_day_and_a_short_one_in_between() {
    let db = Database::in_memory().unwrap();
    let now = Utc::now();
    assert!(db.full_window_refresh_due(now).unwrap(), "从没整窗同步过");
    assert_eq!(
        quick_window_days(true),
        crate::contract::INCREMENTAL_SYNC_DAYS
    );

    db.record_full_window_refresh(now - Duration::hours(2))
        .unwrap();
    assert!(!db.full_window_refresh_due(now).unwrap());
    assert_eq!(quick_window_days(false), crate::contract::QUICK_SYNC_DAYS);

    db.record_full_window_refresh(now - Duration::hours(25))
        .unwrap();
    assert!(db.full_window_refresh_due(now).unwrap());
}

fn chunk_test_manager() -> SyncManager {
    let connector = ZeppConnector::new(AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    })
    .unwrap();
    SyncManager::new(
        DataFetcher::new(connector),
        Database::in_memory().unwrap(),
        Arc::new(AtomicBool::new(false)),
    )
}

fn heart_rate_chunk(chunk: FetchWindow) -> Vec<FetchedRecord> {
    let second = chunk.start_utc.timestamp() + 60;
    vec![FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "heart_rate".into(),
            source_key: format!("chunk-test:{second}"),
            source_scope: SourceScope::UserFused,
            device_id: None,
            start_utc: chunk.start_utc,
            end_utc: Some(chunk.end_utc),
            payload: serde_json::json!({"items": [{"timestamp": second, "value": 70}]}),
            capability: CapabilityStatus::Verified,
        },
    }]
}

/// 首页要先看到最新的数据：块从新到旧拉，每一块落库之后立刻通知一次，
/// 而不是整段窗口拉完才通知。
#[tokio::test]
async fn chunked_sync_commits_the_newest_chunk_first_and_reports_each_commit() {
    let manager = chunk_test_manager();
    let window = FetchWindow::days(20).unwrap();
    let mut seen = Vec::new();
    let mut commits = 0;
    let report = manager
        .sync_chunked_stream(
            "heart_rate",
            window,
            7,
            OnChunkError::Continue,
            |chunk| {
                seen.push(chunk.start_utc);
                let records = heart_rate_chunk(chunk);
                async move { Ok(records) }
            },
            || commits += 1,
        )
        .await
        .unwrap();
    assert_eq!(seen.len(), 3);
    assert!(
        seen.windows(2).all(|pair| pair[0] > pair[1]),
        "newest chunk must come first"
    );
    assert_eq!(commits, 3);
    assert_eq!(report.status, StreamStatus::Success);
    assert_eq!(report.raw_records, 3);
    assert_eq!(report.records_written, 3);
}

/// 后面一块失败时，已经落库的留着，但这条流不能报成功。
#[tokio::test]
async fn a_failed_older_chunk_keeps_committed_data_but_fails_the_stream() {
    let manager = chunk_test_manager();
    let window = FetchWindow::days(20).unwrap();
    let mut calls = 0;
    let report = manager
        .sync_chunked_stream(
            "heart_rate",
            window,
            7,
            OnChunkError::StopUnlessUnavailable,
            |chunk| {
                calls += 1;
                let result = if calls == 1 {
                    Ok(heart_rate_chunk(chunk))
                } else {
                    Err(ZeppBridgeError::ConfigError("offline".into()))
                };
                async move { result }
            },
            || {},
        )
        .await
        .unwrap();
    assert_eq!(calls, 2, "a request failure stops the heart-rate stream");
    assert_eq!(report.status, StreamStatus::Failed);
    assert_eq!(report.records_written, 1);
    let db = manager.db.lock().await;
    assert_eq!(
        db.get_sync_state("heart_rate").unwrap().unwrap().status,
        "failed"
    );
}

#[tokio::test]
async fn a_stream_with_no_committed_chunk_hands_the_error_back() {
    let manager = chunk_test_manager();
    let error = manager
        .sync_chunked_stream(
            "sleep",
            FetchWindow::days(14).unwrap(),
            7,
            OnChunkError::Continue,
            |_| async { Err(ZeppBridgeError::Unavailable("404".into())) },
            || {},
        )
        .await
        .unwrap_err();
    assert!(error.is_unavailable());
}

/// 代码审查 R06：库主人是别的账号时，同步在第一次写库前就停下，一行不写。
#[tokio::test]
async fn a_sync_for_another_account_stops_before_writing_anything() {
    let db = Database::in_memory().unwrap();
    db.claim_library_for_sync("owner-account").unwrap();
    let connector = ZeppConnector::new(AuthInfo {
        app_token: "test-token".into(),
        user_id: "user-1".into(),
        region_host: "https://api-mifit.zepp.com".into(),
    })
    .unwrap();
    let manager = SyncManager::new(
        DataFetcher::new(connector),
        db,
        Arc::new(AtomicBool::new(false)),
    )
    .with_account("user-1");
    let error = manager
        .begin_run(write_lock::WritePurpose::Sync)
        .await
        .unwrap_err();
    assert!(matches!(error, ZeppBridgeError::AccountMismatch));
    let db = manager.db.lock().await;
    assert_eq!(
        db.library_owner().unwrap().as_deref(),
        Some("owner-account")
    );
}

/// 账号开通前那些年，睡眠接口逐周回 `{"code":1,"data":[]}`。睡眠的结构还是
/// Unverified，但「明确为空」不是「看不懂」：这块要记成云端无，而不是一排
/// 重试也消不掉的失败。真看不懂的报文仍然是失败。
#[tokio::test]
async fn an_explicitly_empty_unverified_week_is_empty_from_cloud_not_failed() {
    use chrono::TimeZone;
    let manager = SyncManager::new(
        DataFetcher::new(
            ZeppConnector::new(AuthInfo {
                app_token: "test-token".into(),
                user_id: "user-1".into(),
                region_host: "https://api-mifit.zepp.com".into(),
            })
            .unwrap(),
        ),
        Database::in_memory().unwrap(),
        Arc::new(AtomicBool::new(false)),
    );
    let week = |key: &str, payload: serde_json::Value| FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "sleep".into(),
            source_key: key.into(),
            source_scope: SourceScope::UserFused,
            device_id: None,
            start_utc: Utc.with_ymd_and_hms(2019, 3, 1, 0, 0, 0).unwrap(),
            end_utc: Some(Utc.with_ymd_and_hms(2019, 3, 8, 0, 0, 0).unwrap()),
            payload,
            capability: CapabilityStatus::Unverified,
        },
    };

    let empty = manager
        .persist_records_quietly(
            "sleep",
            vec![
                week(
                    "band_data:detail:2019-03-01:2019-03-07",
                    serde_json::json!({"code": 1, "data": [], "message": "success"}),
                ),
                week(
                    "band_data:detail:2019-03-08:2019-03-14",
                    serde_json::json!({"code": 1, "data": [], "message": "success"}),
                ),
            ],
        )
        .await
        .unwrap();
    assert_eq!(empty.status, StreamStatus::Unavailable);
    let (status, written, reason) = classify_backfill_report(&empty, false);
    assert_eq!(status, ChunkStatus::EmptyFromCloud);
    assert_eq!(written, 0);
    assert!(reason.is_none());

    let unreadable = manager
        .persist_records_quietly(
            "sleep",
            vec![week(
                "band_data:detail:2019-04-01:2019-04-07",
                serde_json::json!({"code": 1, "data": "opaque"}),
            )],
        )
        .await
        .unwrap();
    assert_eq!(unreadable.status, StreamStatus::Unverified);
    let (status, _, reason) = classify_backfill_report(&unreadable, false);
    assert_eq!(status, ChunkStatus::Failed);
    assert_eq!(reason.unwrap().0, "err.backfill.no_canonical_records");
}

/// #157：Charge 报文里有东西、我们却一条都没认出来，不能静默记成「云端没有」，
/// 补拉要把这一块留成失败，等下一版看懂了再补。
#[tokio::test]
async fn an_unreadable_charge_day_is_not_empty_from_cloud() {
    let manager = SyncManager::new(
        DataFetcher::new(
            ZeppConnector::new(AuthInfo {
                app_token: "test-token".into(),
                user_id: "user-1".into(),
                region_host: "https://api-mifit.zepp.com".into(),
            })
            .unwrap(),
        ),
        Database::in_memory().unwrap(),
        Arc::new(AtomicBool::new(false)),
    );
    let record = FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "daily_summary".into(),
            source_key: "events:Charge:real_data:day:2026-10-29".into(),
            source_scope: SourceScope::UserFused,
            device_id: None,
            start_utc: Utc::now(),
            end_utc: None,
            payload: serde_json::json!({"items": [{
                "eventType": "Charge", "subType": "real_data", "timestamp": 1_793_232_000_000i64,
                "value": {"startTime": 1_793_232_000_000i64, "timeZone": "Asia/Shanghai", "points": "opaque"}
            }]}),
            capability: CapabilityStatus::Verified,
        },
    };
    let report = manager
        .persist_records_quietly("daily_summary", vec![record])
        .await
        .unwrap();
    assert_eq!(report.status, StreamStatus::Unverified);
    let (status, _, _) = classify_backfill_report(&report, false);
    assert_eq!(status, ChunkStatus::Failed);
}

#[test]
fn streams_left_out_last_round_go_first_and_the_rest_keep_their_order() {
    assert_eq!(stream_order(&[]), SYNC_STREAMS.to_vec());
    let deferred = vec![
        "weight".to_string(),
        "workouts".to_string(),
        "workout_detail".to_string(),
        "no_such_stream".to_string(),
    ];
    assert_eq!(
        stream_order(&deferred),
        vec![
            "workouts",
            "workout_detail",
            "weight",
            "heart_rate",
            "daily_summary",
            "sleep",
            "hrv",
            "wellness",
        ]
    );
}

#[test]
fn deferred_streams_round_trip_and_clear() {
    let db = Database::in_memory().unwrap();
    assert!(db.deferred_sync_streams().unwrap().is_empty());
    db.set_deferred_sync_streams(&["workouts", "hrv"]).unwrap();
    assert_eq!(db.deferred_sync_streams().unwrap(), vec!["workouts", "hrv"]);
    db.set_deferred_sync_streams(&[]).unwrap();
    assert!(db.deferred_sync_streams().unwrap().is_empty());
}
