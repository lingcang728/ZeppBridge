//! 云端改过的运动重拉明细：什么时候拉、拉哪一场、没拉成时留什么。

use super::*;
use crate::connectors::ZeppConnector;
use crate::models::AuthInfo;
use crate::storage::detail_queue::DetailQueueItem;
use std::sync::atomic::AtomicUsize;
use std::sync::Mutex as StdMutex;

const SOURCE: &str = "run.huami.com";

fn manager() -> SyncManager {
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

fn days_ago(days: i64) -> i64 {
    (Utc::now() - Duration::days(days)).timestamp()
}

/// 列表响应：每项（运动编号 = 开始秒数，修改时间）。
async fn list(manager: &SyncManager, items: &[(i64, i64)]) {
    let summary: Vec<_> = items
        .iter()
        .map(|(id, updated)| {
            serde_json::json!({
                "trackid": id, "end_time": id + 600, "type": 1, "dis": "2600",
                "source": SOURCE, "createTime": 1_700_000_000_000i64, "updateTime": updated,
            })
        })
        .collect();
    let payload = serde_json::json!({ "code": 1, "data": { "next": -1, "summary": summary } });
    let record = FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "workouts".into(),
            source_key: crate::fetcher::sport_history_key("run", &payload),
            source_scope: SourceScope::Device,
            device_id: None,
            start_utc: Utc::now() - Duration::days(60),
            end_utc: Some(Utc::now()),
            payload,
            capability: CapabilityStatus::Verified,
        },
    };
    let report = manager
        .persist_records("workouts", vec![record])
        .await
        .unwrap();
    assert_eq!(report.status, StreamStatus::Success);
}

fn heart(id: i64, bpm: i64) -> serde_json::Value {
    serde_json::json!({ "data": {
        "trackid": id, "time": "0;300;300;", "heart_rate": format!("0,{bpm};300,2;300,-2;"),
    } })
}

fn detail(id: i64, payload: serde_json::Value) -> FetchedRecord {
    FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "workout_detail".into(),
            source_key: format!("workout_detail:{id}:{SOURCE}"),
            source_scope: SourceScope::Device,
            device_id: None,
            start_utc: Utc::now(),
            end_utc: None,
            payload,
            capability: CapabilityStatus::Verified,
        },
    }
}

async fn store_detail(manager: &SyncManager, id: i64, bpm: i64) {
    let db = manager.db.lock().await;
    let report = SyncManager::persist_record(&db, detail(id, heart(id, bpm))).unwrap();
    assert_eq!(report.report.status, StreamStatus::Success);
}

async fn first_heart_rate(manager: &SyncManager, id: i64) -> Option<f64> {
    manager
        .db
        .lock()
        .await
        .conn
        .query_row(
            "SELECT heart_rate FROM workout_samples WHERE workout_id = ?1 ORDER BY timestamp LIMIT 1",
            [id.to_string()],
            |row| row.get(0),
        )
        .unwrap()
}

/// 放一轮重拉，返回请求了哪几场。
async fn refresh(
    manager: &SyncManager,
    now: DateTime<Utc>,
    answer: impl Fn(i64) -> Result<FetchedRecord>,
) -> Vec<i64> {
    let asked = StdMutex::new(Vec::new());
    manager
        .refresh_changed_details(
            Instant::now() + std::time::Duration::from_secs(60),
            now,
            |item: DetailQueueItem| {
                assert_eq!(item.source, SOURCE);
                let id: i64 = item.workout_id.parse().unwrap();
                asked.lock().unwrap().push(id);
                let reply = answer(id);
                async move { reply }
            },
        )
        .await
        .unwrap();
    asked.into_inner().unwrap()
}

fn never(_: i64) -> Result<FetchedRecord> {
    panic!("不该发请求")
}

#[tokio::test]
async fn the_first_list_after_an_upgrade_only_records_a_baseline() {
    let manager = manager();
    let (a, b) = (days_ago(2), days_ago(3));
    // 升级前：运动和明细都在，没有任何账。
    list(&manager, &[(a, 100), (b, 100)]).await;
    store_detail(&manager, a, 140).await;
    store_detail(&manager, b, 140).await;
    manager
        .db
        .lock()
        .await
        .conn
        .execute(
            "DELETE FROM app_meta WHERE key = 'workout_detail_marks_v1'",
            [],
        )
        .unwrap();

    list(&manager, &[(a, 500), (b, 600)]).await;
    assert!(refresh(&manager, Utc::now(), never).await.is_empty());
    // 没变的，再列多少次都不发请求。
    list(&manager, &[(a, 500), (b, 600)]).await;
    assert!(refresh(&manager, Utc::now(), never).await.is_empty());
}

#[tokio::test]
async fn a_workout_edited_after_its_detail_was_stored_is_fetched_once_after_an_upgrade() {
    let manager = manager();
    let (edited, untouched, seconds) = (days_ago(2), days_ago(3), days_ago(4));
    list(&manager, &[(edited, 100), (untouched, 100), (seconds, 100)]).await;
    for id in [edited, untouched, seconds] {
        store_detail(&manager, id, 140).await;
    }
    let now = Utc::now();
    {
        let db = manager.db.lock().await;
        db.conn
            .execute(
                "UPDATE raw_records SET fetched_at = ?1 WHERE stream = 'workout_detail'",
                [(now - Duration::days(1)).to_rfc3339()],
            )
            .unwrap();
        db.conn
            .execute(
                "DELETE FROM app_meta WHERE key = 'workout_detail_marks_v1'",
                [],
            )
            .unwrap();
    }
    // 一场拉完以后才改，一场改完才拉；还有一场的修改时间以秒计。
    let upgraded = [
        (edited, (now - Duration::hours(2)).timestamp_millis()),
        (untouched, (now - Duration::days(2)).timestamp_millis()),
        (seconds, (now - Duration::hours(3)).timestamp()),
    ];
    list(&manager, &upgraded).await;
    let asked = refresh(&manager, now, |id| Ok(detail(id, heart(id, 155)))).await;
    assert_eq!(asked, vec![edited, seconds]);
    assert_eq!(first_heart_rate(&manager, edited).await, Some(155.0));
    assert_eq!(first_heart_rate(&manager, untouched).await, Some(140.0));

    list(&manager, &upgraded).await;
    assert!(refresh(&manager, now, never).await.is_empty());
}

fn history(id: i64, meters: &str) -> FetchedRecord {
    let payload = serde_json::json!({ "code": 1, "data": { "next": -1, "summary": [{
        "trackid": id, "end_time": id + 600, "type": 1, "dis": meters,
        "source": SOURCE, "createTime": 1_700_000_000_000i64, "updateTime": 900,
    }] } });
    FetchedRecord {
        incomplete: false,
        incomplete_reason: None,
        raw: RawRecord {
            stream: "workouts".into(),
            source_key: crate::fetcher::sport_history_key("run", &payload),
            source_scope: SourceScope::Device,
            device_id: None,
            start_utc: Utc::now() - Duration::days(400),
            end_utc: Some(Utc::now()),
            payload,
            capability: CapabilityStatus::Verified,
        },
    }
}

#[tokio::test]
async fn one_workout_can_be_refetched_on_request_however_old_it_is() {
    let manager = manager();
    let id = days_ago(300);
    list(&manager, &[(id, 100)]).await;
    store_detail(&manager, id, 140).await;

    let outcome = manager
        .refetch_workout_with(
            &id.to_string(),
            |window| async move {
                assert!(window.start_utc.timestamp() < id && window.end_utc.timestamp() > id + 600);
                Ok(vec![history(id, "3000")])
            },
            |source| async move {
                assert_eq!(source, SOURCE);
                Ok(detail(id, heart(id, 155)))
            },
        )
        .await
        .unwrap();
    assert_eq!(outcome, WorkoutRefetch::Updated);
    assert_eq!(first_heart_rate(&manager, id).await, Some(155.0));
    let meters: Option<f64> = manager
        .db
        .lock()
        .await
        .conn
        .query_row(
            "SELECT distance_meters FROM workouts WHERE workout_id = ?1",
            [id.to_string()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(meters, Some(3000.0));

    // 云端这次给的不全：汇总照样更新，明细留着手里的。
    let outcome = manager
        .refetch_workout_with(
            &id.to_string(),
            |_| async move { Ok(vec![history(id, "3100")]) },
            |_| async move { Ok(detail(id, serde_json::json!({ "data": { "trackid": id } }))) },
        )
        .await
        .unwrap();
    assert_eq!(outcome, WorkoutRefetch::Kept);
    assert_eq!(first_heart_rate(&manager, id).await, Some(155.0));
}

#[tokio::test]
async fn imported_and_unknown_workouts_cannot_be_refetched() {
    let manager = manager();
    let id = days_ago(2);
    list(&manager, &[(id, 100)]).await;
    mark_imported(&*manager.db.lock().await, id);
    for target in [id.to_string(), "missing".to_string()] {
        let error = manager
            .refetch_workout_with(
                &target,
                |_| async { panic!("不该发请求") },
                |_| async { panic!("不该发请求") },
            )
            .await
            .unwrap_err();
        assert!(error.is_unavailable());
    }
    let _active = manager.run_lock.lock().await;
    assert!(manager
        .refetch_workout(&id.to_string())
        .await
        .unwrap_err()
        .is_busy());
}

#[tokio::test]
async fn only_the_changed_workout_is_fetched_and_only_once() {
    let manager = manager();
    let (a, b) = (days_ago(2), days_ago(3));
    list(&manager, &[(a, 100), (b, 100)]).await;
    store_detail(&manager, a, 140).await;
    store_detail(&manager, b, 140).await;
    list(&manager, &[(a, 100), (b, 100)]).await;

    list(&manager, &[(a, 100), (b, 200)]).await;
    let asked = refresh(&manager, Utc::now(), |id| Ok(detail(id, heart(id, 155)))).await;
    assert_eq!(asked, vec![b]);
    assert_eq!(first_heart_rate(&manager, b).await, Some(155.0));
    assert_eq!(first_heart_rate(&manager, a).await, Some(140.0));

    list(&manager, &[(a, 100), (b, 200)]).await;
    assert!(refresh(&manager, Utc::now(), never).await.is_empty());
}

#[tokio::test]
async fn an_edit_between_listing_and_the_first_detail_is_not_missed() {
    let manager = manager();
    let id = days_ago(1);
    list(&manager, &[(id, 100)]).await;
    store_detail(&manager, id, 140).await;
    manager
        .db
        .lock()
        .await
        .settle_workout_detail_mark(&id.to_string())
        .unwrap();
    list(&manager, &[(id, 200)]).await;
    let asked = refresh(&manager, Utc::now(), |id| Ok(detail(id, heart(id, 150)))).await;
    assert_eq!(asked, vec![id]);
}

#[tokio::test]
async fn workouts_older_than_the_window_and_workouts_without_the_field_are_left_alone() {
    let manager = manager();
    let (old, recent) = (
        days_ago(crate::contract::DETAIL_REFRESH_DAYS + 1),
        days_ago(1),
    );
    list(&manager, &[(old, 100), (recent, 0)]).await;
    store_detail(&manager, old, 140).await;
    store_detail(&manager, recent, 140).await;
    list(&manager, &[(old, 100), (recent, 0)]).await;
    list(&manager, &[(old, 200), (recent, 0)]).await;
    assert!(refresh(&manager, Utc::now(), never).await.is_empty());

    // 记账时在窗口里、后来出了窗口的，也不再拉。
    let edge = days_ago(crate::contract::DETAIL_REFRESH_DAYS - 1);
    list(&manager, &[(edge, 100)]).await;
    store_detail(&manager, edge, 140).await;
    list(&manager, &[(edge, 100)]).await;
    list(&manager, &[(edge, 200)]).await;
    assert!(refresh(&manager, Utc::now() + Duration::days(2), never)
        .await
        .is_empty());
}

#[tokio::test]
async fn failed_empty_and_unreadable_responses_keep_the_stored_detail_and_back_off() {
    let manager = manager();
    let id = days_ago(2);
    list(&manager, &[(id, 100)]).await;
    store_detail(&manager, id, 140).await;
    list(&manager, &[(id, 100)]).await;
    list(&manager, &[(id, 200)]).await;

    let start = Utc::now();
    let replies: [fn(i64) -> Result<FetchedRecord>; 5] = [
        |_| {
            Err(ZeppBridgeError::HttpStatus {
                status: 500,
                message: "retry".into(),
            })
        },
        |id| Ok(detail(id, serde_json::json!({ "data": [] }))),
        |id| Ok(detail(id, serde_json::json!({ "data": { "time": "0;" } }))),
        // 解得开，但采样没了。
        |id| Ok(detail(id, serde_json::json!({ "data": { "trackid": id } }))),
        // 别的运动的明细。
        |id| Ok(detail(id, heart(id + 1, 170))),
    ];
    let mut now = start;
    for (round, reply) in replies.into_iter().enumerate() {
        assert_eq!(refresh(&manager, now, reply).await, vec![id]);
        assert_eq!(first_heart_rate(&manager, id).await, Some(140.0));
        let db = manager.db.lock().await;
        assert!(db.has_legacy_workout_detail(&id.to_string()).unwrap());
        // 头两次隔一小时，第三次起隔一周。
        let wait = if round < 2 {
            Duration::hours(1)
        } else {
            Duration::days(7)
        };
        let soon = now + wait - Duration::minutes(1);
        assert!(db.pending_detail_refreshes(5, soon).unwrap().is_empty());
        drop(db);
        now += wait;
    }
    // 原来那份报文原样留着，重放还是它。
    manager.db.lock().await.reprocess_raw_records().unwrap();
    assert_eq!(first_heart_rate(&manager, id).await, Some(140.0));

    // 又改了一次：不等退避，直接拉。
    list(&manager, &[(id, 300)]).await;
    let asked = refresh(&manager, start, |id| Ok(detail(id, heart(id, 152)))).await;
    assert_eq!(asked, vec![id]);
    assert_eq!(first_heart_rate(&manager, id).await, Some(152.0));
}

#[tokio::test]
async fn one_round_refetches_a_bounded_number_and_stops_at_the_deadline() {
    let manager = manager();
    let ids: Vec<i64> = (1..=8).map(days_ago).collect();
    let at = |updated: i64| ids.iter().map(|id| (*id, updated)).collect::<Vec<_>>();
    list(&manager, &at(100)).await;
    for id in &ids {
        store_detail(&manager, *id, 140).await;
    }
    list(&manager, &at(100)).await;
    list(&manager, &at(200)).await;

    let none = manager
        .refresh_changed_details(Instant::now(), Utc::now(), |_| async { never(0) })
        .await
        .unwrap();
    assert!(none.is_empty());

    let limit = crate::contract::DETAIL_REFRESH_PER_SYNC;
    let first = refresh(&manager, Utc::now(), |id| Ok(detail(id, heart(id, 150)))).await;
    assert_eq!(first, ids[..limit]);
    let second = refresh(&manager, Utc::now(), |id| Ok(detail(id, heart(id, 150)))).await;
    assert_eq!(second, ids[limit..]);
}

#[tokio::test]
async fn cancelling_stops_before_the_next_request() {
    let manager = manager();
    let id = days_ago(2);
    list(&manager, &[(id, 100)]).await;
    store_detail(&manager, id, 140).await;
    list(&manager, &[(id, 100)]).await;
    list(&manager, &[(id, 200)]).await;
    manager.request_cancel();
    let calls = AtomicUsize::new(0);
    let error = manager
        .refresh_changed_details(
            Instant::now() + std::time::Duration::from_secs(60),
            Utc::now(),
            |_| {
                calls.fetch_add(1, Ordering::SeqCst);
                async { never(0) }
            },
        )
        .await
        .unwrap_err();
    assert!(error.is_cancelled());
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn local_edits_survive_a_refetch_and_hidden_or_imported_workouts_are_skipped() {
    let manager = manager();
    let (typed, hidden, imported) = (days_ago(1), days_ago(2), days_ago(3));
    let at = |updated: i64| [(typed, updated), (hidden, updated), (imported, updated)];
    list(&manager, &at(100)).await;
    for (id, _) in at(0) {
        store_detail(&manager, id, 140).await;
    }
    list(&manager, &at(100)).await;
    {
        let db = manager.db.lock().await;
        for (id, kind, hide) in [(typed, Some("walking"), 0), (hidden, None, 1)] {
            db.conn
                .execute(
                    "INSERT INTO workout_local_state(workout_id, type_override, hidden) VALUES(?1, ?2, ?3)",
                    rusqlite::params![id.to_string(), kind, hide],
                )
                .unwrap();
            db.conn
                .execute(
                    "UPDATE workouts SET workout_type_override = ?2 WHERE workout_id = ?1",
                    rusqlite::params![id.to_string(), kind],
                )
                .unwrap();
        }
        mark_imported(&db, imported);
    }
    list(&manager, &at(200)).await;
    let asked = refresh(&manager, Utc::now(), |id| Ok(detail(id, heart(id, 155)))).await;
    assert_eq!(asked, vec![typed]);

    let db = manager.db.lock().await;
    let (kind, hide): (Option<String>, bool) = db
        .conn
        .query_row(
            "SELECT w.workout_type_override, s.hidden FROM workouts w
             JOIN workout_local_state s ON s.workout_id = w.workout_id WHERE w.workout_id = ?1",
            [typed.to_string()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!((kind.as_deref(), hide), (Some("walking"), false));
}

fn mark_imported(db: &Database, id: i64) {
    db.conn
        .execute(
            "INSERT INTO workout_imports(workout_id, batch_id, source) VALUES(?1, 1, 'gpx')",
            [id.to_string()],
        )
        .unwrap();
}
