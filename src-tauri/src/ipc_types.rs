use crate::{storage::StreamFreshness, sync};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 一条连接连到的 Zepp 账号：只露编号后四位，昵称只有官方授权那边有。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AccountBrief {
    pub user_id_masked: String,
    pub nickname: Option<String>,
}

/// 官方授权和高级数据「不是同一个账号」被拒时，两边各是哪个账号。
///
/// 只给报错用：光说「不是同一个账号」，用户看不出是哪边错了——官方授权那一步
/// 直接用浏览器里已经登录的 Zepp 账号，页面上也不写是谁（tupac7，2026-10-26）。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AccountPair {
    pub official: AccountBrief,
    pub advanced: AccountBrief,
}

/// 编号只露后四位，两边并排时足够认出是不是同一个。
pub fn mask_user_id(user_id: &str) -> String {
    let tail: String = user_id
        .trim()
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("••••{tail}")
}

/// Web-login progress exposed to the frontend and the `login://status` event.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LoginStatus {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub credential_recovery: Option<crate::commands::credential_recovery::RecoveryStatus>,
    pub state: String,
    pub message: String,
    pub page_url: String,
    /// `message` 那句话的稳定码。界面按它取自己语言的文案，取不到才回落到
    /// 中文原文。登录是英文用户最容易卡住的一步，这里尤其不能只有中文。
    #[serde(default)]
    pub code: String,
    /// 和官方授权不是同一个账号时，两边各是谁。
    #[serde(default)]
    pub conflict: Option<AccountPair>,
}

impl LoginStatus {
    pub fn idle() -> Self {
        Self {
            credential_recovery: None,
            state: "idle".to_string(),
            message: String::new(),
            page_url: String::new(),
            code: String::new(),
            conflict: None,
        }
    }

    pub fn new(
        state: &str,
        code: &str,
        message: impl Into<String>,
        page_url: impl Into<String>,
    ) -> Self {
        Self {
            credential_recovery: None,
            state: state.to_string(),
            message: message.into(),
            page_url: page_url.into(),
            code: code.to_string(),
            conflict: None,
        }
    }
}

/// A stream result shaped for the TypeScript sync-report contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UiSyncStreamResult {
    pub stream: String,
    pub status: String,
    pub records_written: i64,
    pub message: Option<String>,
    pub needs_reauth: Option<bool>,
    pub last_cloud_sync_at: Option<String>,
    pub newest_sample_at: Option<String>,
}

/// A sync report shaped for the TypeScript IPC contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UiSyncReport {
    pub success: bool,
    pub outcome: String,
    pub started_at: String,
    pub finished_at: String,
    pub last_cloud_sync_at: String,
    pub total_records: i64,
    pub streams: Vec<UiSyncStreamResult>,
    pub message: Option<String>,
    /// `message` 那句话的稳定码。界面按它取自己语言的文案，取不到才回落到
    /// `message` 的中文原文——后端不按界面语言出文案。
    #[serde(default)]
    pub message_code: Option<String>,
    /// 和结论并列的一句提醒（`ui.sync.*`）。现在只有一种：同步成功了，但旧数据清理
    /// 没成功——以前它只拼进 `message`，而界面只在 deferred 时读 `message`，用户永远
    /// 看不见。
    #[serde(default)]
    pub notice_code: Option<String>,
    /// 结论是 `cloud_stale`（同步前探云端，1E）时：云端最新一条数据的时刻。界面写「云端最新 08:12」。
    #[serde(default)]
    pub cloud_latest_at: Option<String>,
    /// 这一轮有没有真的改了库里的健康数据（`storage::content_epoch` 动没动）。
    /// `total_records` 不能拿来判断：原样再拉一遍的报文照样报上次写入的条数。
    /// 界面据此决定要不要让各页的读缓存作废；没给（取消、让路、云端没新数据）时界面按条数兜底。
    #[serde(default)]
    pub content_changed: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CleanupResult {
    pub days: i64,
    pub message: Option<String>,
}

/// Convert an internal sync report to the frontend report shape.
pub fn ui_sync_report(
    report: sync::SyncReport,
    started_at: String,
    finished_at: String,
    outcome: String,
    freshness: &BTreeMap<String, StreamFreshness>,
) -> UiSyncReport {
    let streams = report
        .streams
        .into_iter()
        .map(|stream| {
            let stream_freshness = freshness.get(&stream.stream).cloned().unwrap_or_default();
            UiSyncStreamResult {
                stream: stream.stream,
                status: stream_status_name(stream.status).to_string(),
                records_written: stream.records_written,
                message: stream.message,
                needs_reauth: Some(stream.needs_reauth),
                last_cloud_sync_at: stream_freshness.last_cloud_sync_at,
                newest_sample_at: stream_freshness.newest_sample_at,
            }
        })
        .collect::<Vec<_>>();

    let total_records = streams.iter().map(|stream| stream.records_written).sum();
    let notice_code = report
        .cleanup_failed
        .then(|| "ui.sync.cleanup_failed".to_string());

    // The report-level "last cloud sync at" must reflect the newest cloud
    // timestamp the streams actually carried, not the local completion time
    // (which is always >= the cloud data time).  Fall back to the finished
    // time only when no stream carries cloud freshness.
    let last_cloud_sync_at = freshness
        .values()
        .filter_map(|stream| stream.last_cloud_sync_at.clone())
        .max()
        .unwrap_or_else(|| finished_at.clone());

    UiSyncReport {
        success: report.success,
        outcome,
        started_at,
        last_cloud_sync_at,
        finished_at,
        total_records,
        streams,
        message: report.message,
        message_code: None,
        notice_code,
        cloud_latest_at: None,
        content_changed: None,
    }
}

fn stream_status_name(status: sync::StreamStatus) -> &'static str {
    match status {
        sync::StreamStatus::Success => "success",
        sync::StreamStatus::Failed => "failed",
        sync::StreamStatus::Unavailable => "unavailable",
        sync::StreamStatus::Unverified => "unverified",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_status_serializes_required_fields() {
        let status = LoginStatus::new(
            "waiting",
            "err.login.waiting",
            "请在弹出窗口完成登录",
            "https://watchface.zepp.com/",
        );
        let value = serde_json::to_value(&status).unwrap();
        assert_eq!(value["state"], "waiting");
        assert_eq!(value["message"], "请在弹出窗口完成登录");
        assert_eq!(value["code"], "err.login.waiting");
        assert_eq!(value["page_url"], "https://watchface.zepp.com/");
    }
}
