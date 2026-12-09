//! 体重 / 体成分：手动录入一次称重、删掉录错的、本机删掉同步来的错误称重和恢复。只改本机。

use crate::app_state::AppState;
use crate::commands::{spawn_independent_read, spawn_independent_write};
use crate::ipc_error::AppError;
use chrono::{DateTime, Utc};
use zeppbridge_core::storage::body_entries::WeighIn;
use zeppbridge_core::storage::write_lock::WritePurpose;

/// 最近的称重（新的在前），本机删掉的也在里面（`hidden`）。
#[tauri::command]
pub async fn body_weigh_ins(
    state: tauri::State<'_, AppState>,
    limit: Option<usize>,
) -> std::result::Result<Vec<WeighIn>, AppError> {
    let limit = limit.unwrap_or(30).clamp(1, 500);
    spawn_independent_read(state.data_dir.clone(), move |db| db.weigh_ins(limit)).await
}

#[derive(Debug, Clone, serde::Deserialize)]
pub struct BodyReadingInput {
    pub metric: String,
    pub value: f64,
}

/// 记一次称重，返回这一次的编号（删掉时用）。
#[tauri::command]
pub async fn body_entry_add(
    state: tauri::State<'_, AppState>,
    at: String,
    readings: Vec<BodyReadingInput>,
) -> std::result::Result<i64, AppError> {
    let at = DateTime::parse_from_rfc3339(&at)
        .map_err(|_| AppError::new("err.body_entry.time", "时间不对"))?
        .with_timezone(&Utc);
    let values: Vec<(String, f64)> = readings
        .into_iter()
        .map(|reading| (reading.metric, reading.value))
        .collect();
    let outcome =
        spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
            db.add_body_entry(at, &values, Utc::now())
        })
        .await?;
    outcome.map_err(|rejected| {
        let message = match rejected.code() {
            "err.body_entry.empty" => "至少填一项",
            "err.body_entry.future" => "不能记在以后",
            "err.body_entry.range" => "数值超出了合理范围",
            "err.body_entry.taken" => "这个时间已经有一次称重",
            _ => "这一项不能手动录入",
        };
        AppError::new(rejected.code(), message)
    })
}

/// 删掉一次手动录入。
#[tauri::command]
pub async fn body_entry_delete(
    state: tauri::State<'_, AppState>,
    batch_id: i64,
) -> std::result::Result<bool, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.delete_body_entry(batch_id, Utc::now())
    })
    .await
}

/// 本机删掉同步来的一次称重（重新同步也不会回来），返回删了几项读数。
#[tauri::command]
pub async fn body_weigh_in_hide(
    state: tauri::State<'_, AppState>,
    timestamp: String,
) -> std::result::Result<usize, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.hide_weigh_in(&timestamp, Utc::now())
    })
    .await
}

/// 恢复本机删掉的一次称重。
#[tauri::command]
pub async fn body_weigh_in_restore(
    state: tauri::State<'_, AppState>,
    timestamp: String,
) -> std::result::Result<usize, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.restore_weigh_in(&timestamp)
    })
    .await
}
