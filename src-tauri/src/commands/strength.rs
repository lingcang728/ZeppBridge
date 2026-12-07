//! 力量进步：曲线、纪录、每周肌群（只读），和动作的本地名 / 归并 / 肌群修正（短写锁）。
//!
//! 算法在 core（`strength_progress`），这里只取数；修正只改「怎么看」，原始动作编号不动。

use super::{spawn_independent_read, with_write};
use crate::app_state::AppState;
use crate::ipc_error::AppError;
use serde::Serialize;
use zeppbridge_core::storage::strength_actions::StrengthActionLocal;
use zeppbridge_core::storage::write_lock::WritePurpose;
use zeppbridge_core::strength_progress::StrengthProgress;

#[derive(Debug, Serialize)]
pub struct StrengthOverview {
    pub progress: StrengthProgress,
    /// 用户存过的全部本地修正（含这段时间里没练到的动作）。
    pub locals: Vec<StrengthActionLocal>,
}

/// `days` 不给 = 全部历史。「今天」按这台电脑的日历。
#[tauri::command]
pub async fn strength_overview(
    state: tauri::State<'_, AppState>,
    days: Option<u32>,
) -> Result<StrengthOverview, AppError> {
    let today = chrono::Local::now().date_naive();
    spawn_independent_read(state.data_dir.clone(), move |db| {
        Ok(StrengthOverview {
            progress: db.strength_progress(days, today)?,
            locals: db.strength_action_locals()?,
        })
    })
    .await
}

/// 存一个动作的本地修正；三项都空就是去掉。
#[tauri::command]
pub async fn strength_action_save(
    state: tauri::State<'_, AppState>,
    input: StrengthActionLocal,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.save_strength_action_local(&input)
    })
    .await
    .map_err(|error| {
        if error.code == "err.core.config" {
            AppError::new("err.strength.invalid", error.message)
        } else {
            error
        }
    })
}
