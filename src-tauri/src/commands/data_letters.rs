//! 信匣里由应用自己写的信：第一封来信。全在本机，不联网。

use crate::app_state::AppState;
use crate::commands::{spawn_independent_read, with_write};
use crate::ipc_error::AppError;
use chrono::{Local, Utc};
use serde::Serialize;
use zeppbridge_core::insight::letters::{DataLetter, MailStatus};
use zeppbridge_core::storage::write_lock::WritePurpose;

#[derive(Debug, Clone, Serialize)]
pub struct DataLettersView {
    pub letters: Vec<DataLetter>,
}

/// 该寄的先寄出（第一次同步完成之后，一库一封）。写锁被同步占着时这次就不寄，下次再说。
async fn deliver_due_letters(state: &tauri::State<'_, AppState>) {
    let today = Local::now().date_naive();
    let _ = with_write(
        &state.data_dir,
        &state.db,
        WritePurpose::Metadata,
        move |db| db.ensure_first_letter(today, Utc::now()),
    )
    .await;
}

/// 打开信匣：该寄的先寄，再读出来。
#[tauri::command]
pub async fn data_letters_state(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<DataLettersView, AppError> {
    deliver_due_letters(&state).await;
    spawn_independent_read(state.data_dir.clone(), move |db| {
        Ok(DataLettersView {
            letters: db.data_letters()?,
        })
    })
    .await
}

/// 来信提醒（左上角标志变成信封）要看的状态。和打开信匣一样先把该寄的寄出。
#[tauri::command]
pub async fn data_letters_mail_status(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<MailStatus, AppError> {
    deliver_due_letters(&state).await;
    spawn_independent_read(state.data_dir.clone(), move |db| {
        db.data_letter_mail_status()
    })
    .await
}
