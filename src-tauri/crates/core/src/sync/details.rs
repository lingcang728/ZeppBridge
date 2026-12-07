use super::*;
use crate::storage::detail_queue::DetailCoverage;

/// 单独重拉一场的结果。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum WorkoutRefetch {
    /// 明细换成了云端现在这份。
    Updated,
    /// 云端这次给的明细是空的、解不开或者不如手里的全，明细没换。
    Kept,
}

/// 写回 Zepp 之后从云端重取回来的结果：确认到的值是云端现在真有的，不是本机以为写进去的。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct WorkoutWriteBack {
    pub refetch: WorkoutRefetch,
    /// 重取之后本机看到的 RPE 和备注。
    pub rpe: Option<i32>,
    pub memo: Option<String>,
    /// 要写的那一项，重取回来是不是已经是新值。没要写的项是 `true`。
    pub rpe_confirmed: bool,
    pub memo_confirmed: bool,
}

/// 备注最长多少个字符。Zepp App 自己的上限没核过，先按一段话给足。
pub const MEMO_MAX_CHARS: usize = 2000;

/// 在原有的 `memo` 对象上只改 `summary`，别的键原样留着；原来没有或读不懂时，按
/// Zepp App 自己写的形状起一个（`groupMemos` 空、`onlyUpdateSummary` 为真）。
/// 清空也发这个 JSON（`summary` 为空串）：Zepp 对空的 `memo` 参数不做改动，清不掉旧备注。
pub fn memo_with_summary(existing: Option<&str>, summary: &str) -> String {
    let mut memo = existing
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .and_then(|text| serde_json::from_str::<serde_json::Value>(text).ok())
        .and_then(|value| match value {
            serde_json::Value::Object(map) => Some(map),
            _ => None,
        })
        .unwrap_or_else(|| {
            let mut map = serde_json::Map::new();
            map.insert("groupMemos".into(), serde_json::Value::Array(Vec::new()));
            map.insert("onlyUpdateSummary".into(), serde_json::Value::Bool(true));
            map
        });
    memo.insert(
        "summary".into(),
        serde_json::Value::String(summary.to_owned()),
    );
    serde_json::Value::Object(memo).to_string()
}

pub(super) fn detail_failure_status(error: &ZeppBridgeError) -> &'static str {
    if error.is_unavailable() {
        "empty_from_cloud"
    } else if matches!(error, ZeppBridgeError::ParseError(_)) {
        "parse_failed"
    } else {
        "request_failed"
    }
}

impl SyncManager {
    /// Explicit bounded task. Normal sync is not expanded into an unbounded backfill.
    pub async fn history_detail_backfill<F>(
        &self,
        limit: usize,
        retry_failed: bool,
        on_progress: F,
    ) -> Result<DetailCoverage>
    where
        F: Fn(SyncProgress) + Send + Sync,
    {
        let _run = self
            .run_lock
            .try_lock()
            .map_err(|_| ZeppBridgeError::Busy("另一个同步任务正在进行".into()))?;
        self.cancel.store(false, Ordering::SeqCst);
        self.stand_aside_if_local_maintenance()?;
        let _lease = self.begin_run(WritePurpose::HistoryBackfill).await?;
        if retry_failed {
            self.write_db()
                .await?
                .retry_failed_history_details_for_channel(false)?;
        }
        let queue = self.db.lock().await.pending_history_details(limit, false)?;
        let total = queue.len() as u32;
        for (index, item) in queue.into_iter().enumerate() {
            if self.cancel.load(Ordering::SeqCst) {
                break;
            }
            // Recheck visibility/success between requests; another writer may have changed it.
            if !self.db.lock().await.detail_item_still_ready(&item)? {
                continue;
            }
            on_progress(SyncProgress {
                completed: false,
                stream: "workout_detail".into(),
                current: index as u32,
                total,
                message: String::new(),
                code: "backfilling".into(),
                detail: None,
            });
            let response = self
                .fetcher
                .fetch_sport_detail_record(&item.workout_id, &item.source, Utc::now(), None)
                .await;
            let db = self.write_db().await?;
            match response {
                Ok(record) => {
                    let empty = crate::normalizer::payload_is_explicitly_empty(&record.raw.payload);
                    let report = Self::persist_record(&db, record)?.report;
                    let status = if empty {
                        "empty_from_cloud"
                    } else if report.status == StreamStatus::Success {
                        "persisted"
                    } else {
                        "parse_failed"
                    };
                    if !item.supplement {
                        db.record_detail_request(&item.workout_id, status, None)?;
                    }
                    if status == "persisted" {
                        db.settle_workout_detail_mark(&item.workout_id)?;
                    }
                    db.record_workout_detail_fetch_result(
                        &item.workout_id,
                        &item.source,
                        status == "persisted",
                    )?;
                }
                Err(error) if error.is_cancelled() => break,
                Err(error) => {
                    if item.supplement {
                        db.record_workout_detail_fetch_result(
                            &item.workout_id,
                            &item.source,
                            false,
                        )?;
                    } else {
                        db.record_detail_request(
                            &item.workout_id,
                            detail_failure_status(&error),
                            Some(error.code()),
                        )?;
                    }
                    if error.needs_reauth() {
                        return Err(error);
                    }
                }
            }
            drop(db);
            on_progress(SyncProgress {
                completed: true,
                stream: "workout_detail".into(),
                current: index as u32 + 1,
                total,
                message: String::new(),
                code: "stream_completed".into(),
                detail: None,
            });
        }
        self.db
            .lock()
            .await
            .workout_detail_coverage_for_channel(Some(false))
    }
}

impl SyncManager {
    /// 用户点名重拉这一场：先重取它前后一天的运动列表（汇总和逐组汇总在列表里），再重取明细。
    /// 不看开始时间有多久，也不看退避。
    pub async fn refetch_workout(&self, workout_id: &str) -> Result<WorkoutRefetch> {
        let _run = self
            .run_lock
            .try_lock()
            .map_err(|_| ZeppBridgeError::Busy("另一个同步任务正在进行".into()))?;
        self.cancel.store(false, Ordering::SeqCst);
        self.stand_aside_if_local_maintenance()?;
        let _lease = self.begin_run(WritePurpose::HistoryBackfill).await?;
        self.refetch_workout_with(
            workout_id,
            |window| self.fetcher.fetch_workout_records(window),
            |source| async move {
                self.fetcher
                    .fetch_sport_detail_record(workout_id, &source, Utc::now(), None)
                    .await
            },
        )
        .await
    }

    /// 把 RPE 和 / 或备注写回 Zepp，再从云端重取这一场，按重取回来的值说有没有写进去。
    /// 只走高级通道（官方开放平台没有写运动的接口）。
    pub async fn write_back_workout(
        &self,
        workout_id: &str,
        rpe: Option<i32>,
        memo: Option<String>,
    ) -> Result<WorkoutWriteBack> {
        if rpe.is_none() && memo.is_none() {
            return Err(ZeppBridgeError::ConfigError("没有要写回的内容".into()));
        }
        if rpe.is_some_and(|value| !(1..=10).contains(&value)) {
            return Err(ZeppBridgeError::ConfigError("RPE 超出 1–10".into()));
        }
        let memo = memo.map(|text| text.trim().to_owned());
        if memo
            .as_ref()
            .is_some_and(|text| text.chars().count() > MEMO_MAX_CHARS)
        {
            return Err(ZeppBridgeError::ConfigError("备注太长".into()));
        }
        let _run = self
            .run_lock
            .try_lock()
            .map_err(|_| ZeppBridgeError::Busy("另一个同步任务正在进行".into()))?;
        self.cancel.store(false, Ordering::SeqCst);
        self.stand_aside_if_local_maintenance()?;
        let _lease = self.begin_run(WritePurpose::HistoryBackfill).await?;
        let (target, existing_memo) = {
            let db = self.db.lock().await;
            let target = db
                .refetchable_workout(workout_id)?
                .ok_or_else(|| ZeppBridgeError::Unavailable("这条运动没有云端来源".into()))?;
            (target, db.stored_detail_memo_raw(workout_id)?)
        };
        let connector = self.fetcher.connector();
        if let Some(value) = rpe {
            connector
                .update_sport_rpe(workout_id, &target.source, value)
                .await?;
        }
        if let Some(text) = memo.as_deref() {
            let body = memo_with_summary(existing_memo.as_deref(), text);
            connector
                .update_sport_memo(workout_id, &target.source, &body)
                .await?;
        }
        let refetch = self
            .refetch_workout_with(
                workout_id,
                |window| self.fetcher.fetch_workout_records(window),
                |source| async move {
                    self.fetcher
                        .fetch_sport_detail_record(workout_id, &source, Utc::now(), None)
                        .await
                },
            )
            .await?;
        let detail = self.db.lock().await.get_workout_detail(workout_id)?;
        let (now_rpe, now_memo) = detail
            .map(|workout| (workout.rpe, workout.memo))
            .unwrap_or((None, None));
        let wanted_memo = memo.as_deref().filter(|text| !text.is_empty());
        Ok(WorkoutWriteBack {
            refetch,
            rpe_confirmed: rpe.is_none_or(|value| now_rpe == Some(value)),
            memo_confirmed: memo.is_none() || now_memo.as_deref() == wanted_memo,
            rpe: now_rpe,
            memo: now_memo,
        })
    }

    /// 锁和租约由 [`Self::refetch_workout`] 拿好。
    pub(super) async fn refetch_workout_with<L, LFut, D, DFut>(
        &self,
        workout_id: &str,
        list: L,
        detail: D,
    ) -> Result<WorkoutRefetch>
    where
        L: FnOnce(FetchWindow) -> LFut,
        LFut: std::future::Future<Output = Result<Vec<FetchedRecord>>>,
        D: FnOnce(String) -> DFut,
        DFut: std::future::Future<Output = Result<FetchedRecord>>,
    {
        let target = self
            .db
            .lock()
            .await
            .refetchable_workout(workout_id)?
            .ok_or_else(|| ZeppBridgeError::Unavailable("这条运动没有云端来源".into()))?;
        let window = FetchWindow::between(
            target.start - chrono::Duration::days(1),
            target.end + chrono::Duration::days(1),
        )?;
        let records = list(window).await?;
        self.abort_if_cancelled()?;
        let report = self.persist_records_quietly("workouts", records).await?;
        if report.status == StreamStatus::Failed {
            return Err(ZeppBridgeError::ParseError(
                report.message.unwrap_or_else(|| "运动列表没有写入".into()),
            ));
        }
        self.abort_if_cancelled()?;
        let record = detail(target.source.clone()).await?;
        self.abort_if_cancelled()?;

        let db = self.write_db().await?;
        let _quiet = db.quiet_sync_state();
        let usable = if db.has_legacy_workout_detail(workout_id)? {
            db.detail_can_replace_stored(workout_id, &record.raw.payload)?
        } else {
            !crate::normalizer::payload_is_explicitly_empty(&record.raw.payload)
        };
        if !usable || Self::persist_record(&db, record)?.report.status != StreamStatus::Success {
            return Ok(WorkoutRefetch::Kept);
        }
        db.record_detail_request(workout_id, "persisted", None)?;
        db.record_workout_detail_fetch_result(workout_id, &target.source, true)?;
        db.settle_workout_detail_mark(workout_id)?;
        Ok(WorkoutRefetch::Updated)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn detail_backfill_rejects_an_active_run_without_resetting_its_cancel_flag() {
        let connector = crate::connectors::ZeppConnector::new(AuthInfo {
            app_token: "test-token".into(),
            user_id: "user-1".into(),
            region_host: "https://api-mifit.zepp.com".into(),
        })
        .unwrap();
        let manager = SyncManager::new(
            DataFetcher::new(connector),
            Database::in_memory().unwrap(),
            Arc::new(AtomicBool::new(true)),
        );
        let _active = manager.run_lock.lock().await;
        assert!(manager
            .history_detail_backfill(20, false, |_| {})
            .await
            .unwrap_err()
            .is_busy());
        assert!(manager.cancel.load(Ordering::SeqCst));
    }

    /// 只改 `summary`，Zepp 自己的别的键原样带回去；没有原文时按 App 的形状起一个。
    #[test]
    fn memo_write_keeps_unknown_keys_and_only_replaces_the_summary() {
        let kept = memo_with_summary(
            Some(r#"{"groupMemos":[{"g":1}],"onlyUpdateSummary":true,"summary":"old","extra":7}"#),
            "new \"quoted\" line",
        );
        let value: serde_json::Value = serde_json::from_str(&kept).unwrap();
        assert_eq!(value["summary"], "new \"quoted\" line");
        assert_eq!(value["groupMemos"][0]["g"], 1);
        assert_eq!(value["extra"], 7);
        let fresh: serde_json::Value =
            serde_json::from_str(&memo_with_summary(Some(""), "hi")).unwrap();
        assert_eq!(
            fresh,
            serde_json::json!({"groupMemos": [], "onlyUpdateSummary": true, "summary": "hi"})
        );
    }

    #[test]
    fn detail_response_parse_errors_are_distinct_from_request_errors() {
        assert_eq!(
            detail_failure_status(&ZeppBridgeError::ParseError("invalid json".into())),
            "parse_failed"
        );
        assert_eq!(
            detail_failure_status(&ZeppBridgeError::Unavailable("no details".into())),
            "empty_from_cloud"
        );
        assert_eq!(
            detail_failure_status(&ZeppBridgeError::HttpStatus {
                status: 500,
                message: "retry".into()
            }),
            "request_failed"
        );
    }
}
