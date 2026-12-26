//! 今日日记：喝了什么、心情和一句话、生病 / 休养、状态偏离提醒、看关联。全部只存本机。

use super::{spawn_independent_read, with_write};
use crate::app_state::AppState;
use crate::ipc_error::AppError;
use chrono::{Local, Utc};
use zeppbridge_core::insight::cycle::CycleLog;
use zeppbridge_core::insight::effort::{EffortReport, SleepNeed};
use zeppbridge_core::insight::{day_links::DayLinks, deviation::DeviationStatus};
use zeppbridge_core::storage::daily_log::{DailyLog, DrinkInput};
use zeppbridge_core::storage::write_lock::WritePurpose;

#[tauri::command]
pub async fn daily_log(
    state: tauri::State<'_, AppState>,
    from: String,
    to: String,
) -> Result<DailyLog, AppError> {
    spawn_independent_read(state.data_dir.clone(), move |db| {
        db.daily_log(&from, &to, Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn drink_save(
    state: tauri::State<'_, AppState>,
    input: DrinkInput,
) -> Result<i64, AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.save_drink(&input, Utc::now())
    })
    .await
}

#[tauri::command]
pub async fn drink_delete(state: tauri::State<'_, AppState>, id: i64) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.delete_drink(id)
    })
    .await
}

#[tauri::command]
pub async fn day_note_save(
    state: tauri::State<'_, AppState>,
    date: String,
    mood: Option<u8>,
    note: Option<String>,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.save_day_note(&date, mood, note.as_deref(), Utc::now())
    })
    .await
}

#[tauri::command]
pub async fn daily_settings_save(
    state: tauri::State<'_, AppState>,
    half_life_hours: Option<f64>,
    water_goal_ml: Option<f64>,
    water_cups_ml: Option<Vec<f64>>,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.save_daily_settings(half_life_hours, water_goal_ml, water_cups_ml.as_deref())
    })
    .await
}

/// `sick` / `rest`；不给就是回到平常。
#[tauri::command]
pub async fn state_mode_set(
    state: tauri::State<'_, AppState>,
    mode: Option<String>,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.set_state_mode(mode.as_deref(), Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn deviation_status(
    state: tauri::State<'_, AppState>,
) -> Result<DeviationStatus, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        db.deviation_status(Local::now().date_naive())
    })
    .await
}

/// `unwell` / `fine`；不给就是撤回。
#[tauri::command]
pub async fn deviation_feedback(
    state: tauri::State<'_, AppState>,
    verdict: Option<String>,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.save_deviation_feedback(verdict.as_deref(), Local::now().date_naive(), Utc::now())
    })
    .await
}

#[tauri::command]
pub async fn day_links(state: tauri::State<'_, AppState>) -> Result<DayLinks, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        db.day_links(Local::now().date_naive())
    })
    .await
}

/// 最近两周每天的运动负荷，和自己近 90 天比。
#[tauri::command]
pub async fn effort_report(state: tauri::State<'_, AppState>) -> Result<EffortReport, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        db.effort_report(Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn sleep_need(state: tauri::State<'_, AppState>) -> Result<SleepNeed, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        db.sleep_need(Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn cycle_log(state: tauri::State<'_, AppState>) -> Result<CycleLog, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        db.cycle_log(Local::now().date_naive())
    })
    .await
}

#[tauri::command]
pub async fn cycle_day_set(
    state: tauri::State<'_, AppState>,
    date: String,
    on: bool,
) -> Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.set_cycle_day(&date, on, Local::now().date_naive(), Utc::now())
    })
    .await
}
