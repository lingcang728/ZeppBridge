use chrono::{DateTime, Utc};
use tauri::{AppHandle, Emitter};

use crate::app_state::AppState;
use crate::ipc_error::AppError;
use crate::ipc_types::{ui_sync_report, UiSyncReport};
use crate::models::{CapabilityProbe, UserPrefs};
use crate::storage::coverage::CoverageLedger;
use crate::sync::{
    probe_since, CloudProbe, OfficialMode, OfficialSync, StreamStatus, SyncManager, SyncProgress,
    SyncReport,
};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use zeppbridge_core::official::OfficialStore;
use zeppbridge_core::storage::write_lock::{self, WritePurpose};
use zeppbridge_core::storage::Database;

use super::with_write;

/// Run the first 30-day sync and return per-stream progress to the UI.
///
/// The manager is taken after `sync_command_lock` so a concurrent save/clear
/// cannot leave this command writing with a credential that was just replaced.
/// A report with failed streams remains a successful IPC response so the UI
/// can render each stream's actual state; only an underlying
/// transport/database error is returned as `Err`.
pub async fn start_initial_sync(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    days: Option<i64>,
) -> std::result::Result<UiSyncReport, AppError> {
    let prefs = state.db.lock().await.user_prefs().ok();
    let days = match days {
        Some(value) => {
            let days = UserPrefs::clamp_days(value)
                .map_err(|message| AppError::new("err.sync.history_days_out_of_range", message))?;
            // 关着长期归档、又要补比保留期更早的历史：同步完的那一轮清理就把它们删了，
            // 界面却报「写入 N 条」。和 CLI 一样先拦下来。
            if prefs
                .as_ref()
                .is_some_and(|prefs| prefs.backfill_would_be_cleaned_up(days))
            {
                return Err(AppError::new(
                    "err.sync.history_beyond_retention",
                    "要补的历史早于本机保留期，同步完会被清掉。请先打开「长期归档」或把保留期调长",
                ));
            }
            days
        }
        // 首次同步用设置里的天数；保留期更短时只拉保留期以内的，不拉回来就删。
        None => match &prefs {
            Some(prefs) if prefs.backfill_would_be_cleaned_up(prefs.history_sync_days) => {
                prefs.retention_days
            }
            Some(prefs) => prefs.history_sync_days,
            None => UserPrefs::DEFAULT_HISTORY_SYNC_DAYS,
        },
    };
    run_sync(&app, &state, SyncWindow::History(days), false).await
}

#[tauri::command]
pub async fn start_history_sync(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    days: i64,
) -> std::result::Result<UiSyncReport, AppError> {
    start_initial_sync(app, state, Some(days)).await
}

/// Run the overlap-window incremental sync and return per-stream progress.
#[tauri::command]
/// `quick`：静默的定时同步。只重拉最近几天，整窗刷新到期时照旧整窗
/// （见 `SyncManager::quick_sync_report_with_progress`）。用户点的、启动时的
/// 同步不带它，永远整窗。
///
/// `skip_probe`：不先探云端新不新（1E）。「云端还没有新数据」提示里的「再试」带它——
/// 用户刚在手机上下拉过，就是要真同步一次，不能再被探针挡回去。
pub async fn start_incremental_sync(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    quick: Option<bool>,
    skip_probe: Option<bool>,
) -> std::result::Result<UiSyncReport, AppError> {
    if state.auth_state.read().await.as_str() != "verified" && !official_connected(&state.data_dir)
    {
        return Err(AppError::new(
            "err.sync.not_verified",
            "请先完成连接验证，再同步最近数据",
        ));
    }
    let window = if quick.unwrap_or(false) {
        SyncWindow::Quick
    } else {
        SyncWindow::Incremental
    };
    run_sync(&app, &state, window, !skip_probe.unwrap_or(false)).await
}

/// 后端闹钟发起的定时同步（`auto_sync.rs`，窗口不可见时）：和前端带 `quick` 调
/// `start_incremental_sync` 是同一条路，同样先探云端、同样发进度事件。
pub(crate) async fn background_quick_sync(
    app: &AppHandle,
    state: &AppState,
) -> std::result::Result<UiSyncReport, AppError> {
    if state.auth_state.read().await.as_str() != "verified" && !official_connected(&state.data_dir)
    {
        return Err(AppError::new(
            "err.sync.not_verified",
            "请先完成连接验证，再同步最近数据",
        ));
    }
    run_sync(app, state, SyncWindow::Quick, true).await
}

/// 一次同步往回拉多远。
enum SyncWindow {
    /// 常规整窗（`INCREMENTAL_SYNC_DAYS`）。
    Incremental,
    /// 定时同步：最近几天，整窗刷新到期时整窗。
    Quick,
    /// 历史同步：用户设定的天数。
    History(i64),
}

/// Probe the optional Zepp event streams and report what answers.
///
/// This exists because "another tool can read HRV, so ZeppBridge should too"
/// is not a fact about *this* account: stream availability varies by device
/// and region, and the endpoint offers no discovery call. The probe makes a
/// handful of requests and reports status plus field names. It saves only
/// probe metadata so the capability board can reflect the same result.
#[tauri::command]
pub async fn probe_data_capabilities(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<Vec<CapabilityProbe>, AppError> {
    let _command_guard = state.sync_command_lock.lock().await;
    if state.auth_state.read().await.as_str() != "verified" {
        return Err(AppError::new(
            "err.sync.not_verified_probe",
            "请先完成连接验证，再探测数据能力",
        ));
    }
    let manager = require_manager(&state).await?;
    manager.probe_capabilities().await.map_err(AppError::from)
}

/// 完整历史补拉。
///
/// 和常规同步不是一回事：按自然月分块、逐块记账、可中断续传，而且**不做清理**。
/// 每次调用处理有限块数并返回账本，界面据此显示进度并决定是否继续，
/// 于是一次几年的补拉不会变成一个无法取消的长任务。
#[tauri::command]
pub async fn start_history_backfill(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    from_date: String,
    max_chunks: Option<usize>,
) -> std::result::Result<CoverageLedger, AppError> {
    if state.auth_state.read().await.as_str() != "verified" {
        return Err(AppError::new(
            "err.sync.not_verified_backfill",
            "请先完成连接验证，再补拉历史",
        ));
    }
    let from = chrono::NaiveDate::parse_from_str(from_date.trim(), "%Y-%m-%d").map_err(|_| {
        AppError::new(
            "err.backfill.bad_start_date",
            "补拉起点日期无效，需要 YYYY-MM-DD",
        )
    })?;
    let to = Utc::now().date_naive();
    if from > to {
        return Err(AppError::new(
            "err.backfill.start_in_future",
            "补拉起点不能晚于今天",
        ));
    }
    // 没有下限的话，一个异常早的起点（哪怕只是笔误）会让 `plan_backfill`
    // 按自然月对六条流展开成几十万个同步块，卡住整个 app（同时占着写锁）。
    // 和其它所有时间窗口一样，上限是 `MAX_HISTORY_SYNC_DAYS`：再早 Zepp
    // 也不会有记录。
    // 和「日期格式不对」是两回事，各有各的码：#136 里「全部」按日历年往回退了
    // 3652 天，撞上这里却显示成「需要 YYYY-MM-DD」，用户完全看不懂。
    if (to - from).num_days() > UserPrefs::MAX_HISTORY_SYNC_DAYS {
        return Err(AppError::new(
            "err.backfill.start_too_early",
            format!(
                "补拉起点太早：最多只能补拉最近 {} 天",
                UserPrefs::MAX_HISTORY_SYNC_DAYS
            ),
        ));
    }
    let _command_guard = state.sync_command_lock.lock().await;
    if let Some(kind) = local_maintenance_deferred() {
        return Err(deferred_app_error(kind));
    }
    let manager = require_manager(&state).await?;
    begin_progress_epoch();
    match manager
        .history_backfill(from, to, max_chunks.unwrap_or(24), |progress| {
            emit_sync_progress(&app, progress)
        })
        .await
    {
        Ok(ledger) => Ok(ledger),
        Err(error) if error.is_busy() => Err(deferred_app_error(busy_deferred_kind())),
        Err(error) => {
            if error.needs_reauth() {
                *state.auth_state.write().await = "needs_reauth".to_string();
            }
            Err(error.into())
        }
    }
}

/// 当前的历史覆盖账本。
#[tauri::command]
pub async fn get_coverage_ledger(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<CoverageLedger, AppError> {
    // 补拉进行时界面会反复拉它：走独立只读连接，不和同步收尾抢命令侧的锁。
    super::spawn_independent_read(state.data_dir.clone(), |db| db.coverage_ledger()).await
}

#[tauri::command]
pub async fn get_workout_detail_coverage(
    state: tauri::State<'_, AppState>,
    channel: Option<String>,
) -> std::result::Result<zeppbridge_core::storage::detail_queue::DetailCoverage, AppError> {
    let official = detail_channel(channel.as_deref())?;
    super::spawn_independent_read(state.data_dir.clone(), move |db| {
        db.workout_detail_coverage_for_channel(official)
    })
    .await
}

fn detail_channel(channel: Option<&str>) -> std::result::Result<Option<bool>, AppError> {
    match channel {
        None => Ok(None),
        Some("advanced") => Ok(Some(false)),
        Some("official") => Ok(Some(true)),
        Some(_) => Err(AppError::new(
            "err.core.config",
            "明细通道必须是 advanced 或 official",
        )),
    }
}

#[tauri::command]
pub async fn start_workout_detail_backfill(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    max_records: Option<usize>,
    retry_failed: Option<bool>,
    channel: Option<String>,
) -> std::result::Result<zeppbridge_core::storage::detail_queue::DetailCoverage, AppError> {
    let _command = state
        .sync_command_lock
        .try_lock()
        .map_err(|_| deferred_app_error(busy_deferred_kind()))?;
    let requested = detail_channel(channel.as_deref())?;
    if let Some(kind) = local_maintenance_deferred() {
        return Err(deferred_app_error(kind));
    }
    let limit = max_records.unwrap_or(20).clamp(1, 40);
    let legacy = if state.auth_state.read().await.as_str() == "verified" {
        state.sync.read().await.clone()
    } else {
        None
    };
    let official = official_connected(&state.data_dir);
    let use_official = requested.unwrap_or(legacy.is_none());
    if (use_official && !official) || (!use_official && legacy.is_none()) {
        return Err(AppError::new(
            "err.sync.not_verified_backfill",
            "请先完成连接验证，再补拉历史",
        ));
    }
    begin_progress_epoch();
    if !use_official {
        return legacy
            .expect("available advanced manager checked above")
            .history_detail_backfill(limit, retry_failed.unwrap_or(false), |p| {
                emit_sync_progress(&app, p)
            })
            .await
            .map_err(AppError::from);
    } else {
        let db = Database::open_without_migration(state.data_dir.join("zepp.db"))?;
        let zone = db
            .device_time_zone()?
            .unwrap_or_else(zeppbridge_core::official::fetch::system_time_zone);
        let cancel = Arc::new(AtomicBool::new(false));
        let sync = OfficialSync::new(&state.data_dir, db, cancel.clone(), zone)?;
        if let Ok(mut slot) = OFFICIAL_CANCEL.lock() {
            *slot = Some(cancel);
        }
        let result = sync
            .history_detail_backfill(limit, retry_failed.unwrap_or(false))
            .await;
        if let Ok(mut slot) = OFFICIAL_CANCEL.lock() {
            *slot = None;
        }
        match result {
            Ok(_) => {}
            Err(error) if error.is_cancelled() => {}
            Err(error) => return Err(error.into()),
        }
    }
    super::spawn_independent_read(state.data_dir.clone(), |db| {
        db.workout_detail_coverage_for_channel(Some(true))
    })
    .await
}

/// 从云端重取这一场的汇总和明细（运动详情「来源信息」里的按钮）。只走高级通道。
#[tauri::command]
pub async fn refetch_workout(
    state: tauri::State<'_, AppState>,
    workout_id: String,
) -> std::result::Result<zeppbridge_core::sync::WorkoutRefetch, AppError> {
    let _command = state
        .sync_command_lock
        .try_lock()
        .map_err(|_| deferred_app_error(busy_deferred_kind()))?;
    if let Some(kind) = local_maintenance_deferred() {
        return Err(deferred_app_error(kind));
    }
    let manager = if state.auth_state.read().await.as_str() == "verified" {
        state.sync.read().await.clone()
    } else {
        None
    };
    let Some(manager) = manager else {
        return Err(AppError::new(
            "err.sync.not_verified",
            "请先完成连接验证，再重取这一场",
        ));
    };
    manager
        .refetch_workout(&workout_id)
        .await
        .map_err(AppError::from)
}

/// 把这一场的 RPE / 备注写回 Zepp，再从云端重取确认（运动详情「你的感受」里）。只走高级通道。
#[tauri::command]
pub async fn write_back_workout(
    state: tauri::State<'_, AppState>,
    workout_id: String,
    rpe: Option<i32>,
    memo: Option<String>,
) -> std::result::Result<zeppbridge_core::sync::WorkoutWriteBack, AppError> {
    let _command = state
        .sync_command_lock
        .try_lock()
        .map_err(|_| deferred_app_error(busy_deferred_kind()))?;
    if let Some(kind) = local_maintenance_deferred() {
        return Err(deferred_app_error(kind));
    }
    let manager = if state.auth_state.read().await.as_str() == "verified" {
        state.sync.read().await.clone()
    } else {
        None
    };
    let Some(manager) = manager else {
        return Err(AppError::new(
            "err.sync.not_verified",
            "请先完成连接验证，再重取这一场",
        ));
    };
    manager
        .write_back_workout(&workout_id, rpe, memo)
        .await
        .map_err(AppError::from)
}

/// 清空账本，重新规划一次补拉。
///
/// 只清账本，不删任何已经写进本机库的数据。
#[tauri::command]
pub async fn reset_coverage_ledger(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<CoverageLedger, AppError> {
    let _command_guard = state.sync_command_lock.lock().await;
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.reset_coverage_ledger()?;
        db.coverage_ledger()
    })
    .await
}

/// 让失败的块重新进入自动补拉队列。
///
/// 和「清空账本」的区别很重要：这个动作只碰 `failed`，已经写入和云端确认
/// 为空的块原样不动。用户为了重试一个失败的月份而不得不清掉整个账本、
/// 把几年历史重拉一遍——那是上一版逼出来的操作，不该继续存在。
#[tauri::command]
pub async fn retry_failed_backfill_chunks(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<CoverageLedger, AppError> {
    let _command_guard = state.sync_command_lock.lock().await;
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.reset_failed_backfill_chunks()?;
        db.coverage_ledger()
    })
    .await
}

#[tauri::command]
pub async fn cancel_sync(state: tauri::State<'_, AppState>) -> std::result::Result<(), AppError> {
    if let Some(manager) = state.sync.read().await.clone() {
        manager.request_cancel();
    }
    if let Ok(current) = OFFICIAL_CANCEL.lock() {
        if let Some(flag) = current.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
    }
    Ok(())
}

/// 正在跑的那次官方同步的取消旗标（同步命令本身串行，同一时间只有一次）。
static OFFICIAL_CANCEL: std::sync::Mutex<Option<Arc<AtomicBool>>> = std::sync::Mutex::new(None);

/// 官方授权在不在（令牌还在、没有被标成要重新授权）。
pub(crate) fn official_connected(data_dir: &std::path::Path) -> bool {
    OfficialStore::new(data_dir)
        .meta()
        .ok()
        .flatten()
        .is_some_and(|meta| !meta.needs_reauth)
}

/// 跑一轮官方同步。窗口天数和旧通道同一套规则。
async fn run_official(
    state: &AppState,
    window: &SyncWindow,
    mode: OfficialMode,
    on_progress: &(dyn Fn(SyncProgress) + Send + Sync),
) -> zeppbridge_core::models::error::Result<SyncReport> {
    let db = Database::open_without_migration(state.data_dir.join("zepp.db"))?;
    let days = match window {
        SyncWindow::History(days) => *days,
        SyncWindow::Incremental => zeppbridge_core::contract::INCREMENTAL_SYNC_DAYS,
        SyncWindow::Quick => {
            zeppbridge_core::sync::quick_window_days(db.full_window_refresh_due(Utc::now())?)
        }
    };
    // 手表自己报过时区就用它，没有（只连官方）就用这台电脑的时区。
    let time_zone = db
        .device_time_zone()
        .ok()
        .flatten()
        .unwrap_or_else(zeppbridge_core::official::fetch::system_time_zone);
    let cancel = Arc::new(AtomicBool::new(false));
    if let Ok(mut current) = OFFICIAL_CANCEL.lock() {
        *current = Some(cancel.clone());
    }
    let sync = OfficialSync::new(&state.data_dir, db, cancel, time_zone)?;
    let result = sync.run(days, mode, on_progress).await;
    if let Ok(mut current) = OFFICIAL_CANCEL.lock() {
        *current = None;
    }
    result
}

async fn require_manager(state: &AppState) -> std::result::Result<Arc<SyncManager>, AppError> {
    state
        .sync
        .read()
        .await
        .clone()
        .ok_or_else(|| AppError::new("err.sync.not_connected", "尚未连接 Zepp，请先完成连接"))
}

/// 每一轮同步在诊断日志里留两行：开始（哪种窗口、探不探云端）和结论（让路 / 云端不新 / 写了几条 / 错误码）。
/// 以前一行都没有：用户说「点同步没反应」时，日志里看不出同步到底开没开始、为什么停下（10-13）。
/// 只记结论和条数，不记任何健康数据、令牌或请求内容。
async fn run_sync(
    app: &AppHandle,
    state: &AppState,
    window: SyncWindow,
    probe: bool,
) -> std::result::Result<UiSyncReport, AppError> {
    let label = match &window {
        SyncWindow::Incremental => "incremental".to_string(),
        SyncWindow::Quick => "quick".to_string(),
        SyncWindow::History(days) => format!("history {days}d"),
    };
    crate::diagnostics::log(&format!("Sync started: {label}, probe={probe}"));
    let started = std::time::Instant::now();
    let result = run_sync_locked(app, state, window, probe).await;
    let took = started.elapsed().as_secs_f64();
    match &result {
        Ok(report) => crate::diagnostics::log(&format!(
            "Sync finished: {label}, outcome={}{}, records={}, in {took:.1}s",
            report.outcome,
            report
                .message_code
                .as_deref()
                .map(|code| format!(" ({code})"))
                .unwrap_or_default(),
            report.total_records,
        )),
        Err(error) => crate::diagnostics::log(&format!(
            "Sync failed: {label}, code={}, in {took:.1}s",
            error.code
        )),
    }
    #[cfg(feature = "github-updater")]
    crate::updates::silent::check_after_sync(app);
    result
}

async fn run_sync_locked(
    app: &AppHandle,
    state: &AppState,
    window: SyncWindow,
    probe: bool,
) -> std::result::Result<UiSyncReport, AppError> {
    let _command_guard = state.sync_command_lock.lock().await;
    // Re-read after the lock: save/clear may have swapped the manager while
    // this command waited, and the handle cloned beforehand would keep writing
    // with the old credential.
    //
    // 旧通道（高级数据）和 Zepp 官方授权可以只连一边：只连官方时整轮都走官方，
    // 两边都连时旧通道跑完再补官方独有的那几样（core::sync::official）。
    let manager = state.sync.read().await.clone();
    let official = official_connected(&state.data_dir);
    if manager.is_none() && !official {
        return Err(AppError::new(
            "err.sync.not_connected",
            "尚未连接 Zepp，请先完成连接",
        ));
    }
    // A `NORMALIZER_REVISION` bump makes the next launch replay every stored
    // raw payload, which writes in bulk for as long as a quarter of an hour on
    // a large library. A sync starting in the middle of that used to lose the
    // race for SQLite's write lock and surface as "workouts 失败：本地数据库
    // 暂时不可用" — alarming wording for a library that is busy healing
    // itself and has lost nothing. Standing aside and coming back is both
    // truthful and what the user would want.
    // 装上新版本后的第一次启动会在后台压缩存量报文，而应用启动时又会自动同步
    // 一次——两件事同时开始，同步抢不到写锁，用户看到的是一行红字
    // 「另一个写入操作正在进行」。压缩是我们自己安排的、正常的一次性维护，
    // 不该让它把用户吓一跳。和重放一样让路重试。
    if let Some(kind) = local_maintenance_deferred() {
        return Ok(deferred_ui_report(kind));
    }
    let (before, full_refresh_due) = {
        let database = state.db.lock().await;
        // 读不出来就当到期：宁可多跑一次整窗，也不能被探针挡掉。
        let due = database.full_window_refresh_due(Utc::now()).unwrap_or(true);
        (database.newest_samples()?, due)
    };
    // 同步前先探云端新不新（1E）：手机还没把手表的新数据传上去时，不跑整套流（十几到几十秒），
    // 直接告诉用户去手机上下拉一下。只在快 / 增量同步时探；探不出结论照常同步。
    // 「不新」时不写库，也不记这一轮的云端同步时间——什么都没拉。
    if let Some(since) = probe
        .then(|| probe_window(&window, &before, full_refresh_due))
        .flatten()
    {
        let probe = match &manager {
            Some(manager) => manager.probe_cloud(since).await,
            None => official_probe(state, since).await,
        };
        if let CloudProbe::Stale { cloud_latest_at } = probe {
            return Ok(cloud_stale_ui_report(cloud_latest_at));
        }
    }
    let started_at = Utc::now().to_rfc3339();
    let epoch_at_start = crate::storage::content_epoch();
    begin_progress_epoch();
    let on_progress = |progress| emit_sync_progress(app, progress);
    let mut report_result = match &manager {
        Some(manager) => match window {
            SyncWindow::History(days) => {
                manager
                    .history_sync_report_with_progress(days, on_progress)
                    .await
            }
            SyncWindow::Quick => manager.quick_sync_report_with_progress(on_progress).await,
            SyncWindow::Incremental => {
                manager
                    .incremental_sync_report_with_progress(on_progress)
                    .await
            }
        },
        None => run_official(state, &window, OfficialMode::Only, &on_progress).await,
    };
    // 两边都连：旧通道这一轮没出大错，再补官方睡眠和每小时步数。补充失败时旧通道的数据
    // 已经在了，但不能照样报「已更新」：并成一条失败的流，这一轮算 partial。
    if manager.is_some() && official && report_result.is_ok() {
        let problem =
            match run_official(state, &window, OfficialMode::Supplement, &on_progress).await {
                Ok(supplement) => supplement
                    .streams
                    .iter()
                    .filter(|stream| stream.status == StreamStatus::Failed)
                    .map(|stream| {
                        format!(
                            "{}: {}",
                            stream.stream,
                            stream.message.as_deref().unwrap_or("")
                        )
                    })
                    .reduce(|joined, next| format!("{joined}; {next}")),
                Err(error) if error.is_cancelled() || error.is_busy() => None,
                Err(error) => Some(error.user_message()),
            };
        if let (Some(message), Ok(report)) = (problem, report_result.as_mut()) {
            eprintln!("官方补充同步没有完成: {message}");
            report.success = false;
            report.streams.push(crate::sync::StreamReport {
                stream: "official_supplement".into(),
                status: StreamStatus::Failed,
                records_written: 0,
                raw_records: 0,
                capability: crate::models::CapabilityStatus::Unverified,
                needs_reauth: false,
                message: Some(message),
            });
        }
    }
    let finished_at = Utc::now().to_rfc3339();
    let report = match report_result {
        Ok(report) => report,
        Err(error) if error.is_busy() => {
            return Ok(deferred_ui_report(busy_deferred_kind()));
        }
        Err(error) if error.is_cancelled() => {
            // A user-initiated cancellation is a deliberate terminal outcome,
            // not a failure: report it as `cancelled` so the UI can show a
            // neutral banner instead of a red error.
            record_cloud_sync_locked(state, &finished_at, "cancelled", 0).await;
            return Ok(ui_sync_report(
                SyncReport {
                    cleanup_failed: false,
                    success: false,
                    core_ok: false,
                    streams: Vec::new(),
                    records_written: 0,
                    message: Some("同步已取消".into()),
                },
                started_at,
                finished_at,
                "cancelled".to_string(),
                &BTreeMap::new(),
            ));
        }
        Err(error) => {
            record_cloud_sync_locked(state, &finished_at, "failed", 0).await;
            // 只连官方时，令牌失效已经记在 official.json 里；旧通道的状态不动。
            if error.needs_reauth() && manager.is_some() {
                *state.auth_state.write().await = "needs_reauth".to_string();
            }
            return Err(error.into());
        }
    };
    let (freshness, after) = {
        let database = state.db.lock().await;
        // 数据已经落库了：读新鲜度失败只让「有没有新样本」的判断退回保守的一边，
        // 不该把这一轮成功的同步变成错误。
        let freshness = database.stream_freshness().unwrap_or_else(|error| {
            eprintln!("同步后读取新鲜度失败: {error}");
            Default::default()
        });
        let after = freshness
            .iter()
            .map(|(stream, value)| (stream.clone(), value.newest_sample_at.clone()))
            .collect::<BTreeMap<_, _>>();
        (freshness, after)
    };
    let outcome = classify_outcome(&report, &before, &after);
    record_cloud_sync_locked(state, &finished_at, outcome, report.records_written).await;

    if manager.is_none() {
        // 只连官方：下面两条改的是旧通道的认证状态，与这一轮无关。
    } else if report.streams.iter().any(|stream| stream.needs_reauth) {
        *state.auth_state.write().await = "needs_reauth".to_string();
    } else if report.core_ok {
        // 主干数据流通了就说明这份凭据是好的。一条支流（sleep / hrv……）失败
        // 不代表登录状态有问题，不该把用户推回「需要重新认证」。
        *state.auth_state.write().await = "verified".to_string();
        // A successful sync proves the credential works: clear the transient
        // verify/auth warning so the UI never shows "已连接" next to a stale
        // red error banner (startup migration notices are intentionally kept).
        *state.auth_warning.write().await = None;
    }

    // 窗口每天往前挪一格：同步完顺手把新进窗口的训练计划发出去（没连官方、窗口
    // 为空或内容没变都不发）。
    if official {
        super::training_plan::roll_after_sync(state).await;
    }

    // Zepp 会陆续加力量动作：练力量的用户同步完顺手看一眼动作目录（一天最多问一次），
    // 新动作不用等应用更新、也不用打开那场运动就有名字。只有高级数据的凭据能取目录。
    if manager.is_some() {
        let trains_strength = state.db.lock().await.has_strength_workouts();
        match trains_strength {
            Ok(true) => super::data::spawn_export_catalog_refresh(state),
            Ok(false) => {}
            Err(error) => eprintln!("同步后读取力量训练失败: {error}"),
        }
    }

    // 推送到用户自己的服务器：同步没整轮失败就在后台推一轮，不挡同步结论。
    // 没有启用的目标时这一句什么也不做（不开库、不建连接）。内容没变的对象
    // 按清单里的哈希跳过，所以每轮都调也不会重发；上一轮失败的这轮接着补。
    if outcome != "failed" {
        zeppbridge_core::push::spawn_after_sync(state.data_dir.clone());
    }

    let mut ui_report = ui_sync_report(
        report,
        started_at,
        finished_at,
        outcome.to_string(),
        &freshness,
    );
    ui_report.content_changed = Some(crate::storage::content_epoch() != epoch_at_start);
    Ok(ui_report)
}

/// 把一次同步归成界面上的一个词。
///
/// 这里以前和 `SyncManager::sync_report` 各写了一遍「只有三个核心流算数」，
/// 于是 sleep / hrv / wellness / workout_detail 真的取失败时，两边一致地
/// 给出「已更新」。现在判据只有一条：**任何真实 `Failed` 都不能是绿的。**
///
/// `Unavailable` / `Unverified` 依旧中性——那是这块表没有这个能力，不是错误。
fn classify_outcome(
    report: &SyncReport,
    before: &BTreeMap<String, Option<String>>,
    after: &BTreeMap<String, Option<String>>,
) -> &'static str {
    let any_failed = report
        .streams
        .iter()
        .any(|stream| stream.status == StreamStatus::Failed);
    let has_success = report
        .streams
        .iter()
        .any(|stream| stream.status == StreamStatus::Success);
    // 一条都没成功（或者根本没有流，例如上游整个挂掉）时才叫 failed。
    if (any_failed || !report.success) && !has_success {
        return "failed";
    }
    // 有成功也有失败：partial。少了一条流这件事必须让用户看见。
    if any_failed {
        return "partial";
    }
    if samples_advanced(before, after) {
        "updated"
    } else {
        "no_new_data"
    }
}

fn samples_advanced(
    before: &BTreeMap<String, Option<String>>,
    after: &BTreeMap<String, Option<String>>,
) -> bool {
    after
        .iter()
        .any(|(stream, newest)| match (before.get(stream), newest) {
            (Some(Some(previous)), Some(current)) => current > previous,
            (_, Some(_)) => true,
            _ => false,
        })
}

/// 上一个「流完成」事件时的内容版本。初值取不可能的值：没对齐过就一律报「变了」。
static PROGRESS_EPOCH: AtomicU64 = AtomicU64::new(u64::MAX);

/// 一轮同步 / 补拉开始：之后第一个完成事件只算这一轮里的改动。
fn begin_progress_epoch() {
    PROGRESS_EPOCH.store(crate::storage::content_epoch(), Ordering::SeqCst);
}

/// 发给界面的进度：完成事件多带一个 `changed`——这一段到底有没有改库。
/// 原样再拉一遍的流照样会发完成事件，界面不该为它把各页的缓存作废、重查一遍（性能审计 06）。
#[derive(Clone, serde::Serialize)]
struct UiSyncProgress {
    #[serde(flatten)]
    progress: SyncProgress,
    #[serde(skip_serializing_if = "Option::is_none")]
    changed: Option<bool>,
}

fn emit_sync_progress(app: &AppHandle, progress: SyncProgress) {
    let changed = progress.completed.then(|| {
        let now = crate::storage::content_epoch();
        PROGRESS_EPOCH.swap(now, Ordering::SeqCst) != now
    });
    let _ = app.emit("sync://progress", UiSyncProgress { progress, changed });
}

/// 记下这一轮的同步时间和结论。
///
/// 两条改动：等写锁放到阻塞线程池里（以前在 async 里用 `std::thread::sleep` 轮询，
/// 最多把一个 Tokio worker 冻住 10 秒）；记不上只写日志、不报错——走到这里时数据
/// 已经全部落库，备份 / 压缩 / CLI 重解析正好占着锁，不该把一次成功的同步变成
/// IPC 错误、连结论都丢掉。
async fn record_cloud_sync_locked(
    state: &AppState,
    finished_at: &str,
    outcome: &str,
    records_written: i64,
) {
    let data_dir = state.data_dir.clone();
    let guard = tokio::task::spawn_blocking(move || {
        write_lock::acquire_with_timeout(&data_dir, WritePurpose::Metadata, Duration::from_secs(10))
    })
    .await;
    let _write_guard = match guard {
        Ok(Ok(guard)) => guard,
        Ok(Err(error)) => {
            eprintln!("没能记下这一轮同步的时间（写锁被占）: {error}");
            return;
        }
        Err(error) => {
            eprintln!("没能记下这一轮同步的时间: {error}");
            return;
        }
    };
    let database = state.db.lock().await;
    if let Err(error) = database.record_cloud_sync(finished_at, outcome, records_written) {
        eprintln!("没能记下这一轮同步的时间: {error}");
    }
}

/// 这一轮要不要先探云端、从哪一刻往后探。明确要补历史（`History`）时不探。
fn probe_window(
    window: &SyncWindow,
    before: &BTreeMap<String, Option<String>>,
    full_refresh_due: bool,
) -> Option<DateTime<Utc>> {
    if matches!(window, SyncWindow::History(_)) {
        return None;
    }
    let newest = before.get("heart_rate").and_then(|value| value.as_deref());
    probe_since(newest, Utc::now(), full_refresh_due)
}

/// 只连官方时的探针：和正式同步用同一份令牌存储与时区。
async fn official_probe(state: &AppState, since: DateTime<Utc>) -> CloudProbe {
    let Ok(db) = Database::open_without_migration(state.data_dir.join("zepp.db")) else {
        return CloudProbe::Unknown;
    };
    let time_zone = db
        .device_time_zone()
        .ok()
        .flatten()
        .unwrap_or_else(zeppbridge_core::official::fetch::system_time_zone);
    match OfficialSync::new(
        &state.data_dir,
        db,
        Arc::new(AtomicBool::new(false)),
        time_zone,
    ) {
        Ok(sync) => sync.probe_cloud(since).await,
        Err(_) => CloudProbe::Unknown,
    }
}

/// 云端还没有新数据：一行都没拉，界面说「手表的新数据还没传到云端」。
fn cloud_stale_ui_report(cloud_latest_at: DateTime<Utc>) -> UiSyncReport {
    let now = Utc::now().to_rfc3339();
    let mut report = ui_sync_report(
        SyncReport {
            cleanup_failed: false,
            success: true,
            core_ok: true,
            streams: Vec::new(),
            records_written: 0,
            message: Some(
                "手表的新数据还没传到云端。在手机上打开 Zepp 下拉同步后，再点同步".into(),
            ),
        },
        now.clone(),
        now,
        "cloud_stale".to_string(),
        &BTreeMap::new(),
    );
    report.message_code = Some("ui.sync.cloud_stale".to_string());
    // 这一轮什么都没拉：报告里的「上次云端同步」不能写成现在（ui_sync_report 没有流时会回落到完成时间）。
    report.last_cloud_sync_at = String::new();
    report.cloud_latest_at = Some(cloud_latest_at.to_rfc3339());
    report
}

fn local_maintenance_deferred() -> Option<(&'static str, &'static str)> {
    if crate::storage::compaction_in_progress() {
        Some((
            "err.sync.deferred_compaction",
            "正在压缩历史报文以节省磁盘空间，本次云端同步稍后自动重试",
        ))
    } else if crate::storage::replay_in_progress() {
        Some((
            "err.sync.deferred_replay",
            "正在用本地原始报文重建派生数据，本次云端同步稍后自动重试",
        ))
    } else {
        None
    }
}

fn busy_deferred_kind() -> (&'static str, &'static str) {
    local_maintenance_deferred().unwrap_or((
        "err.sync.deferred_busy",
        "另一个写入操作正在进行，本次云端同步稍后自动重试",
    ))
}

fn deferred_app_error(kind: (&'static str, &'static str)) -> AppError {
    AppError::new(kind.0, kind.1)
}

fn deferred_ui_report(kind: (&'static str, &'static str)) -> UiSyncReport {
    let (code, message) = kind;
    let now = Utc::now().to_rfc3339();
    let mut deferred = ui_sync_report(
        SyncReport {
            cleanup_failed: false,
            success: false,
            core_ok: false,
            streams: Vec::new(),
            records_written: 0,
            message: Some(message.into()),
        },
        now.clone(),
        now,
        "deferred".to_string(),
        &BTreeMap::new(),
    );
    deferred.message_code = Some(code.to_string());
    deferred
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::CapabilityStatus;
    use crate::sync::{is_core_stream, StreamReport};

    fn report(statuses: &[StreamStatus], success: bool) -> SyncReport {
        SyncReport {
            cleanup_failed: false,
            success,
            core_ok: success,
            streams: statuses
                .iter()
                .enumerate()
                .map(|(index, status)| StreamReport {
                    stream: format!("stream-{index}"),
                    status: *status,
                    records_written: 0,
                    raw_records: 0,
                    capability: CapabilityStatus::Verified,
                    needs_reauth: false,
                    message: None,
                })
                .collect(),
            records_written: 0,
            message: None,
        }
    }

    #[test]
    fn classifies_new_samples_and_successful_empty_cloud_response() {
        let before = BTreeMap::from([("heart_rate".into(), Some("2026-08-12T10:00:00Z".into()))]);
        let unchanged = before.clone();
        let advanced = BTreeMap::from([("heart_rate".into(), Some("2026-08-12T10:01:00Z".into()))]);
        let success = report(&[StreamStatus::Success], true);

        assert_eq!(
            classify_outcome(&success, &before, &unchanged),
            "no_new_data"
        );
        assert_eq!(classify_outcome(&success, &before, &advanced), "updated");
    }

    /// 只给流起名字的报告构造器。`report()` 生成的是 `stream-0` / `stream-1`，
    /// 而这条回归测试要说的恰恰是「哪条流失败」这件事。
    fn named_report(streams: &[(&str, StreamStatus)]) -> SyncReport {
        let any_failed = streams
            .iter()
            .any(|(_, status)| *status == StreamStatus::Failed);
        let core_failed = streams
            .iter()
            .any(|(name, status)| is_core_stream(name) && *status == StreamStatus::Failed);
        SyncReport {
            cleanup_failed: false,
            success: !any_failed,
            core_ok: !core_failed,
            streams: streams
                .iter()
                .map(|(name, status)| StreamReport {
                    stream: (*name).to_string(),
                    status: *status,
                    records_written: 0,
                    raw_records: 0,
                    capability: CapabilityStatus::Verified,
                    needs_reauth: false,
                    message: None,
                })
                .collect(),
            records_written: 0,
            message: None,
        }
    }

    /// 这条测试钉住的就是那个「假绿」：心率成功、睡眠**真的失败**，
    /// 界面不许说「已更新」。
    #[test]
    fn an_optional_stream_failure_is_partial_not_success() {
        let before = BTreeMap::from([("heart_rate".into(), Some("2026-08-12T10:00:00Z".into()))]);
        let advanced = BTreeMap::from([("heart_rate".into(), Some("2026-08-12T10:01:00Z".into()))]);
        let mixed = named_report(&[
            ("heart_rate", StreamStatus::Success),
            ("sleep", StreamStatus::Failed),
        ]);

        assert!(!mixed.success, "支流失败时整体不能算成功");
        assert!(mixed.core_ok, "核心流没失败，凭据不该被判成有问题");
        assert_eq!(classify_outcome(&mixed, &before, &advanced), "partial");
        // 样本没前进也一样：不能退回 `no_new_data` 把失败藏起来。
        assert_eq!(classify_outcome(&mixed, &before, &before), "partial");
    }

    /// 反过来：设备没有这个能力不是失败，不许把整次同步染成 partial。
    #[test]
    fn an_unavailable_stream_stays_neutral() {
        let samples = BTreeMap::new();
        let report = named_report(&[
            ("heart_rate", StreamStatus::Success),
            ("hrv", StreamStatus::Unavailable),
            ("wellness", StreamStatus::Unverified),
        ]);
        assert!(report.success);
        assert_eq!(classify_outcome(&report, &samples, &samples), "no_new_data");
    }

    #[test]
    fn classifies_partial_and_failed_reports() {
        let samples = BTreeMap::new();
        assert_eq!(
            classify_outcome(
                &report(&[StreamStatus::Success, StreamStatus::Unavailable], true),
                &samples,
                &samples,
            ),
            "no_new_data"
        );
        assert_eq!(
            classify_outcome(
                &report(&[StreamStatus::Failed, StreamStatus::Unavailable], false),
                &samples,
                &samples,
            ),
            "failed"
        );
    }

    #[test]
    fn a_stale_cloud_reports_nothing_written_and_no_sync_time() {
        let latest = DateTime::parse_from_rfc3339("2026-10-07T08:12:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let report = cloud_stale_ui_report(latest);
        assert_eq!(report.outcome, "cloud_stale");
        assert_eq!(report.total_records, 0);
        assert!(report.streams.is_empty());
        // 这一轮什么都没拉：不能把「上次云端同步」写成现在。
        assert!(report.last_cloud_sync_at.is_empty());
        assert_eq!(report.message_code.as_deref(), Some("ui.sync.cloud_stale"));
        assert_eq!(
            report.cloud_latest_at.as_deref(),
            Some("2026-10-07T08:12:00+00:00")
        );
    }

    #[test]
    fn history_backfills_never_probe_the_cloud_first() {
        let recent = (Utc::now() - chrono::Duration::minutes(30)).to_rfc3339();
        let before = BTreeMap::from([("heart_rate".to_string(), Some(recent))]);
        assert!(probe_window(&SyncWindow::History(180), &before, false).is_none());
        assert!(probe_window(&SyncWindow::Incremental, &before, false).is_some());
        assert!(probe_window(&SyncWindow::Quick, &before, false).is_some());
        // 整窗刷新到期：照常同步。
        assert!(probe_window(&SyncWindow::Quick, &before, true).is_none());
    }

    #[test]
    fn a_busy_writer_is_deferred_not_a_failed_red_bar() {
        let report = deferred_ui_report((
            "err.sync.deferred_busy",
            "另一个写入操作正在进行，本次云端同步稍后自动重试",
        ));
        assert_eq!(report.outcome, "deferred");
        assert_eq!(
            report.message_code.as_deref(),
            Some("err.sync.deferred_busy")
        );
        assert!(!report.success);
        assert_eq!(report.total_records, 0);
    }
}
