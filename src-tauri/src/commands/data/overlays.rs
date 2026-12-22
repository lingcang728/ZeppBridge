//! 用户的数据清洗：隐藏误判的小睡、裁掉运动的头尾（core 的 `storage::overlays`）。
//! 都只在本机，原始数据不动，撤销后原样回来。

use super::{spawn_independent_read, with_write};
use crate::app_state::AppState;
use crate::ipc_error::AppError;
use crate::storage::{HiddenSleep, HideSleepOutcome, SleepVersion, TrimOutcome, WorkoutTrim};
use chrono::{DateTime, Utc};
use zeppbridge_core::contract::TRIM_MIN_SECONDS;
use zeppbridge_core::storage::write_lock::WritePurpose;

#[tauri::command]
pub async fn trim_workout(
    state: tauri::State<'_, AppState>,
    workout_id: String,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
) -> std::result::Result<WorkoutTrim, AppError> {
    let outcome = with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.trim_workout(&workout_id, start, end)
    })
    .await?;
    match outcome {
        TrimOutcome::Applied(trim) => Ok(trim),
        TrimOutcome::WorkoutMissing => {
            Err(AppError::new("err.workout.not_found", "运动记录不存在"))
        }
        TrimOutcome::InvalidRange => Err(AppError::new(
            "err.trim.invalid_range",
            "至少要剪掉 1 秒、留下 1 分钟",
        )
        .with_params(serde_json::json!({ "minSeconds": TRIM_MIN_SECONDS }))),
        TrimOutcome::NoSeries => Err(AppError::new(
            "err.trim.no_series",
            "这场运动没有逐秒数据，裁剪后的距离和配速算不出来",
        )),
    }
}

#[tauri::command]
pub async fn remove_workout_trim(
    state: tauri::State<'_, AppState>,
    workout_id: String,
) -> std::result::Result<bool, AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.remove_workout_trim(&workout_id)
    })
    .await
}

/// `nap_start` 给了就只管当晚名下那一段小睡，没给就是整条睡眠记录。
#[tauri::command]
pub async fn set_sleep_hidden(
    state: tauri::State<'_, AppState>,
    sleep_id: String,
    nap_start: Option<String>,
    hidden: bool,
) -> std::result::Result<(), AppError> {
    let outcome = with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.set_sleep_hidden(&sleep_id, nap_start.as_deref(), hidden)
    })
    .await?;
    match outcome {
        HideSleepOutcome::Done => Ok(()),
        HideSleepOutcome::NotFound => Err(AppError::new(
            "err.sleep.not_found",
            "这条睡眠记录不存在，可能已经随同步更新",
        )),
    }
}

#[tauri::command]
pub async fn list_hidden_sleep(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<Vec<HiddenSleep>, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| db.hidden_sleep()).await
}

/// 这一晚被云端改掉之前的版本。
#[tauri::command]
pub async fn list_sleep_versions(
    state: tauri::State<'_, AppState>,
    sleep_id: String,
) -> std::result::Result<Vec<SleepVersion>, AppError> {
    spawn_independent_read(state.data_dir.clone(), move |db| {
        db.sleep_versions(&sleep_id)
    })
    .await
}

/// 换成某一版。编号由起止时刻拼成，换完可能变，所以把新的编号还给界面。
#[tauri::command]
pub async fn choose_sleep_version(
    state: tauri::State<'_, AppState>,
    version_id: i64,
) -> std::result::Result<String, AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.choose_sleep_version(version_id)
    })
    .await?
    .ok_or_else(|| {
        AppError::new(
            "err.sleep.not_found",
            "这条睡眠记录不存在，可能已经随同步更新",
        )
    })
}
