//! 应用状态：桌面的 `get_app_status` 和网页版共用的形状与换算。

use crate::models::{self, error::Result};
use crate::storage::{Database, StreamFreshness};
use chrono::{Local, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

/// A stream status shaped for the TypeScript IPC contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StreamStatusView {
    pub stream: String,
    pub status: String,
    pub records: Option<i64>,
    pub last_sync: Option<String>,
    pub last_cloud_sync_at: Option<String>,
    pub newest_sample_at: Option<String>,
    pub message: Option<String>,
    pub needs_reauth: Option<bool>,
}

/// A capability status shaped for the TypeScript IPC contract.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CapabilityStatusView {
    pub capability: String,
    pub available: bool,
    pub reason: Option<String>,
    /// `reason` 那句话的稳定码。为空表示这条 reason 是后端透传的原始消息，
    /// 界面只能原样显示。
    #[serde(default)]
    pub reason_code: Option<String>,
}

/// Overall application status exposed to the frontend.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppStatus {
    /// Advanced-data credential is locally readable and passes format checks.
    pub configured: bool,
    /// Saved advanced-data metadata exists, even when its credential is inaccessible.
    pub auth_configuration_present: bool,
    /// Same local availability as `configured`; separate from remote verification.
    pub credential_available: bool,
    pub auth_state: String,
    pub connection_state: String,
    /// `legacy` / `official` / `both` / `none`：哪几条通道连着。只连官方时界面要说明哪些指标
    /// 需要「高级数据」连接（官方没有 HRV、血氧、压力、准备度……）。
    pub data_source: String,
    pub masked_user_id: Option<String>,
    pub region_host: Option<String>,
    pub last_sync: Option<String>,
    pub last_cloud_sync_at: Option<String>,
    pub last_cloud_sync_outcome: Option<String>,
    pub streams: Vec<StreamStatusView>,
    pub capabilities: Vec<CapabilityStatusView>,
    pub database_path: Option<String>,
    pub retention_days: i64,
    pub history_sync_days: i64,
    /// 一次增量同步往回拉多少天。
    ///
    /// 界面那句「正在同步最近 N 天」的 N 从这里来，**不许在前端写死**。它从
    /// 7 改成 30 的时候，只有后端跟着改了，界面上整整一个版本都还在说 7。
    pub incremental_sync_days: i64,
    /// 静默的定时同步这一次会往回拉多少天：整窗刷新到期时就是
    /// `incremental_sync_days`，否则是 `QUICK_SYNC_DAYS`。同样不许在前端写死。
    pub auto_sync_days: i64,
    pub storage: Option<crate::models::StorageEstimate>,
    /// 本机实际有数据的那段日子。界面上每一个「最近 N 天」选择器读的都是本机
    /// 库，所以每一个都需要知道这个，才不会把「库里没有」画成「那几个月你没动」。
    pub coverage: crate::storage::LocalCoverage,
    /// 凭什么认定当前 `region_host` 属于这个账号：`identified` / `hinted` /
    /// `unconfirmed` / `unknown`。界面按这个码自己写句子——后端不按 locale 出
    /// 文案，四个出口才会说同一件事。
    ///
    /// `unconfirmed` 是唯一需要提醒用户的一档：区域是从兜底列表里猜的，没有
    /// 任何东西证明它属于这个账号。同步之后一条记录都没有时，这是用户唯一
    /// 能看到的线索。
    pub region_confidence: String,
    /// 后台是否正在压缩历史报文。
    ///
    /// 只发一个 `compaction://started` 事件是不够的：它在 Rust 的 setup() 里
    /// 就发出去了，而前端要等 onMounted 才开始监听——事件发出时没人在听，
    /// 于是界面上只剩一行「同步让路」的提示，却没有任何东西解释为什么。
    /// 状态可以随时被读到，事件不行。
    pub compacting: bool,
    /// 后台是否正在用本地原始报文重放派生数据。和 `compacting` 一样：启动时的事件前端多半听不到，
    /// 状态随时读得到。重放期间云端同步会让路（`deferred`）。
    pub replaying: bool,
    /// 重放到百分之几；总数还没数出来就不给。之后的进度走 `replay://progress` 事件。
    pub replay_percent: Option<u8>,
}

/// Convert persisted stream state into the frontend stream view.
pub fn stream_views(
    statuses: &[models::DataStatus],
    freshness: &BTreeMap<String, StreamFreshness>,
) -> Vec<StreamStatusView> {
    statuses
        .iter()
        .map(|status| {
            let stream_freshness = freshness.get(&status.stream).cloned().unwrap_or_default();
            StreamStatusView {
                stream: status.stream.clone(),
                status: status.status.clone(),
                records: Some(status.records_written),
                last_sync: status.last_sync.map(|timestamp| timestamp.to_rfc3339()),
                last_cloud_sync_at: stream_freshness.last_cloud_sync_at,
                newest_sample_at: stream_freshness.newest_sample_at,
                message: status.message.clone(),
                needs_reauth: Some(status.needs_reauth),
            }
        })
        .collect()
}

/// Convert persisted stream state into a stable capability list.
///
/// Capability availability is evidence-based: only an explicitly `verified`
/// capability with a non-failing stream status is marked available.  In
/// particular, `unverified` is never promoted to available.  The `sleep`
/// stream is the persisted representation of the band-data endpoint, so it is
/// accepted as an alias for the `band_data` capability.
pub fn capability_views(statuses: &[models::DataStatus]) -> Vec<CapabilityStatusView> {
    [
        "heart_rate",
        "daily_summary",
        "workouts",
        "band_data",
        "watch_statistics",
    ]
    .into_iter()
    .map(|capability| {
        let status = find_capability_status(statuses, capability);
        let (available, reason, reason_code) = match status {
            Some(status) => {
                let capability_state = status.capability.trim().to_ascii_lowercase();
                let stream_state = status.status.trim().to_ascii_lowercase();
                let available = capability_state == "verified"
                    && !status.needs_reauth
                    && !matches!(
                        stream_state.as_str(),
                        "failed" | "error" | "unavailable" | "unverified"
                    );
                let (reason, reason_code) = if available {
                    (status.message.clone(), None)
                } else {
                    let (code, message) = capability_reason(status, &capability_state);
                    (Some(message), code)
                };
                (available, reason, reason_code)
            }
            None => (
                false,
                Some("尚未同步".to_string()),
                Some("err.capability.not_synced".to_string()),
            ),
        };

        CapabilityStatusView {
            capability: capability.to_string(),
            available,
            reason_code,
            reason,
        }
    })
    .collect()
}

fn find_capability_status<'a>(
    statuses: &'a [models::DataStatus],
    capability: &str,
) -> Option<&'a models::DataStatus> {
    // Prefer an exact stream name when both an alias and the canonical name
    // are present in a status snapshot.
    statuses
        .iter()
        .find(|status| status.stream.eq_ignore_ascii_case(capability))
        .or_else(|| {
            if capability == "band_data" {
                statuses
                    .iter()
                    .find(|status| status.stream.eq_ignore_ascii_case("sleep"))
            } else {
                None
            }
        })
}

/// 这条能力为什么不可用。返回 (稳定码, 中文原文)。
///
/// 码为 `None` 的那一支是后端透传的原始消息——它来自云端，翻不了，界面只能
/// 原样显示。其余几支都是我们自己写的话，必须能按界面语言换。
fn capability_reason(
    status: &models::DataStatus,
    capability_state: &str,
) -> (Option<String>, String) {
    if status.needs_reauth {
        return match status.message.clone() {
            Some(message) => (None, message),
            None => (
                Some("err.capability.needs_reauth".to_string()),
                "需要重新认证".to_string(),
            ),
        };
    }
    if let Some(message) = status.message.clone() {
        return (None, message);
    }
    match capability_state {
        "unverified" => (
            Some("err.capability.unverified".to_string()),
            "能力尚未验证".to_string(),
        ),
        "unavailable" => (
            Some("err.capability.unavailable".to_string()),
            "能力不可用".to_string(),
        ),
        "" => (
            Some("err.capability.unknown".to_string()),
            "能力状态未知".to_string(),
        ),
        other => (
            Some("err.capability.other".to_string()),
            format!("能力状态: {other}"),
        ),
    }
}

/// 两条通道连着没有、凭据能不能用——由调用方去问，这里只负责换算成界面的状态。
///
/// 桌面从凭据存储里查；网页版不碰凭据，只看库里有没有同步过。
#[derive(Debug, Clone, Default)]
pub struct ChannelFacts {
    /// 存过高级数据的连接信息。
    pub advanced_present: bool,
    /// 高级数据的凭据在本机读得出来。
    pub advanced_available: bool,
    pub official_present: bool,
    pub official_available: bool,
    pub auth_state: String,
    pub masked_user_id: Option<String>,
    pub region_host: Option<String>,
    pub region_confidence: String,
    pub startup_warning: Option<String>,
    pub auth_warning: Option<String>,
    pub database_path: Option<String>,
}

pub fn connection_state_for_channels(
    advanced_present: bool,
    advanced_available: bool,
    advanced_state: &str,
    official_present: bool,
    official_available: bool,
) -> &'static str {
    if official_available || (advanced_available && advanced_state == "verified") {
        "connected"
    } else if advanced_available && advanced_state != "needs_reauth" {
        "configured"
    } else if advanced_present || official_present {
        "needs_reauth"
    } else {
        "unconfigured"
    }
}

/// 界面用的整份应用状态（`get_app_status`）。
pub fn app_status(db: &Database, data_dir: &Path, facts: ChannelFacts) -> Result<AppStatus> {
    let statuses = db.list_data_status()?;
    let freshness = db.stream_freshness()?;
    let (last_cloud_sync_at, last_cloud_sync_outcome) = db.cloud_sync_metadata()?;
    let prefs = db.user_prefs()?;
    let storage = db.storage_estimate(prefs.history_sync_days, data_dir)?;
    let coverage = db.local_coverage(Local::now().date_naive())?;
    let full_refresh_due = db.full_window_refresh_due(Utc::now())?;

    // 官方授权可以单独撑起一个「已连接」：只连官方的账号同步照跑、首页照样有数。
    let data_source = match (facts.advanced_available, facts.official_available) {
        (true, true) => "both",
        (true, false) => "legacy",
        (false, true) => "official",
        (false, false) => "none",
    }
    .to_string();
    let connection_state = connection_state_for_channels(
        facts.advanced_present,
        facts.advanced_available,
        &facts.auth_state,
        facts.official_present,
        facts.official_available,
    )
    .to_string();

    let mut streams = stream_views(&statuses, &freshness);
    if let Some(warning) = facts.startup_warning {
        streams.push(warning_stream(
            "startup",
            warning,
            connection_state == "needs_reauth",
        ));
    }
    if let Some(warning) = facts.auth_warning {
        streams.push(warning_stream(
            "auth",
            warning,
            facts.auth_state == "needs_reauth",
        ));
    }

    Ok(AppStatus {
        configured: facts.advanced_available,
        auth_configuration_present: facts.advanced_present,
        credential_available: facts.advanced_available,
        auth_state: facts.auth_state,
        connection_state,
        data_source,
        masked_user_id: facts.masked_user_id,
        region_host: facts.region_host,
        last_sync: last_cloud_sync_at.clone(),
        last_cloud_sync_at,
        last_cloud_sync_outcome,
        streams,
        capabilities: capability_views(&statuses),
        database_path: facts.database_path,
        retention_days: prefs.retention_days,
        history_sync_days: prefs.history_sync_days,
        incremental_sync_days: crate::contract::INCREMENTAL_SYNC_DAYS,
        auto_sync_days: crate::sync::quick_window_days(full_refresh_due),
        storage: Some(storage),
        coverage,
        region_confidence: facts.region_confidence,
        compacting: crate::storage::compaction_in_progress(),
        replaying: crate::storage::replay_in_progress(),
        replay_percent: crate::storage::replay_percent(),
    })
}

fn warning_stream(stream: &str, message: String, needs_reauth: bool) -> StreamStatusView {
    StreamStatusView {
        stream: stream.to_string(),
        status: "error".to_string(),
        records: None,
        last_sync: None,
        last_cloud_sync_at: None,
        newest_sample_at: None,
        message: Some(message),
        needs_reauth: Some(needs_reauth),
    }
}

#[cfg(test)]
mod tests {
    use super::connection_state_for_channels;

    #[test]
    fn each_usable_channel_survives_the_other_channels_failure() {
        assert_eq!(
            connection_state_for_channels(true, false, "needs_reauth", true, true),
            "connected"
        );
        assert_eq!(
            connection_state_for_channels(true, true, "verified", true, false),
            "connected"
        );
        assert_eq!(
            connection_state_for_channels(true, false, "needs_reauth", false, false),
            "needs_reauth"
        );
        assert_eq!(
            connection_state_for_channels(false, false, "unconfigured", true, false),
            "needs_reauth"
        );
        assert_eq!(
            connection_state_for_channels(true, true, "configured", true, false),
            "configured"
        );
        assert_eq!(
            connection_state_for_channels(false, false, "verified", false, false),
            "unconfigured"
        );
    }
}
