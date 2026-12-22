//! 换机与重装的 Tauri 适配层。规则在 `zeppbridge_core::storage::backup` 的换机包部分。

use crate::app_state::AppState;
use crate::ipc_error::AppError;
use std::path::PathBuf;
use std::time::Duration;
use zeppbridge_core::storage::backup::{
    self, Preferences, StagedTransfer, TransferError, TransferPreview, TransferSummary,
};
use zeppbridge_core::storage::write_lock::{acquire_with_timeout, WritePurpose};

const LOCK_TIMEOUT: Duration = Duration::from_secs(30);

fn refused(error: TransferError) -> AppError {
    match error {
        TransferError::NotAPackage => {
            AppError::new("err.transfer.not_package", "这不是 ZeppBridge 的换机包")
        }
        TransferError::Damaged => AppError::new(
            "err.transfer.damaged",
            "换机包不完整或已损坏，当前库没有改动",
        ),
        TransferError::Newer => AppError::new(
            "err.transfer.newer",
            "换机包来自更新的 ZeppBridge，请先升级再恢复",
        ),
        TransferError::Other(error) => AppError::from(error),
    }
}

/// 打包、解包、校验都是几百 MB 的阻塞读写，一律离开异步线程。
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> std::result::Result<T, AppError> + Send + 'static,
) -> std::result::Result<T, AppError> {
    crate::commands::join_blocking(tokio::task::spawn_blocking(work).await)?
}

/// 带走页上的规模：多少次运动、多少晚睡眠、多少张存图、多大。
#[tauri::command]
pub async fn get_transfer_summary(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<TransferSummary, AppError> {
    let data_dir = state.data_dir.clone();
    blocking(move || backup::transfer_summary(&data_dir).map_err(AppError::from)).await
}

/// 把换机包写到用户在保存对话框里选的位置，返回字节数。
#[tauri::command]
pub async fn export_transfer(
    state: tauri::State<'_, AppState>,
    path: String,
    preferences: Option<Preferences>,
) -> std::result::Result<u64, AppError> {
    let data_dir = state.data_dir.clone();
    let path = PathBuf::from(path);
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
    {
        return Err(AppError::new("err.transfer.export", "没能写出换机包"));
    }
    blocking(move || {
        let _guard = acquire_with_timeout(&data_dir, WritePurpose::Backup, LOCK_TIMEOUT)?;
        backup::export_transfer(
            &data_dir,
            &path,
            preferences.as_ref(),
            env!("CARGO_PKG_VERSION"),
        )
        .map_err(AppError::from)
    })
    .await
}

/// 核对一个换机包：来自哪天、哪一版，和当前库差多少。只读。
#[tauri::command]
pub async fn inspect_transfer(
    state: tauri::State<'_, AppState>,
    path: String,
) -> std::result::Result<TransferPreview, AppError> {
    let data_dir = state.data_dir.clone();
    blocking(move || backup::inspect_transfer(&data_dir, &PathBuf::from(path)).map_err(refused))
        .await
}

/// 解包、校验、留回滚点并排队；真正替换在下次启动。
#[tauri::command]
pub async fn stage_transfer(
    state: tauri::State<'_, AppState>,
    path: String,
) -> std::result::Result<StagedTransfer, AppError> {
    let data_dir = state.data_dir.clone();
    blocking(move || {
        backup::stage_transfer(&data_dir, &PathBuf::from(path), env!("CARGO_PKG_VERSION"))
            .map_err(refused)
    })
    .await
}

/// 重启应用，让排队的恢复立刻执行。没有排队的恢复就什么都不做。
#[tauri::command]
pub async fn restart_for_restore(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> std::result::Result<(), AppError> {
    if backup::pending_restore(&state.data_dir).is_some() {
        let _command_guard = state.lock_sync_commands().await;
        app.request_restart();
    }
    Ok(())
}
