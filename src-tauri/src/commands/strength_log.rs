//! 手工录入力量训练和训练模板。规则（归到哪条运动、怎么拆开）在 core 的 `storage::strength_log`。

use super::{spawn_independent_read, spawn_independent_write};
use crate::app_state::AppState;
use crate::ipc_error::AppError;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use zeppbridge_core::storage::strength_log::{
    RecentStrengthExercise, StrengthExercise, StrengthLog, StrengthLogDay, StrengthLogInput,
    StrengthLogRejected, StrengthLogSet, StrengthTemplate, StrengthTemplateExercise,
};
use zeppbridge_core::storage::write_lock::WritePurpose;

/// 「最近做过」最多给多少个动作。
const RECENT_LIMIT: usize = 16;

#[derive(Debug, Serialize)]
pub struct StrengthPicker {
    pub exercises: Vec<StrengthExercise>,
    pub recent: Vec<RecentStrengthExercise>,
}

#[derive(Debug, Deserialize)]
pub struct StrengthLogArgs {
    #[serde(default)]
    pub id: Option<i64>,
    pub start_time: String,
    pub end_time: String,
    pub sets: Vec<StrengthLogSet>,
}

fn refused(rejected: StrengthLogRejected) -> AppError {
    let message = match rejected {
        StrengthLogRejected::Empty => "还没有记下任何一组",
        StrengthLogRejected::Time => "训练时间不对",
        StrengthLogRejected::Future => "不能记在以后",
        StrengthLogRejected::Exercise => "有个动作认不出来",
        StrengthLogRejected::Range => "数值超出了合理范围",
        StrengthLogRejected::Overlap => "这段时间已经录过一次训练",
        StrengthLogRejected::Missing => "这条记录已经不在了",
        StrengthLogRejected::TemplateName => "给模板起个名字",
        StrengthLogRejected::TooManyTemplates => "模板太多了，先删几个",
    };
    AppError::new(rejected.code(), message)
}

fn moment(text: &str) -> Result<DateTime<Utc>, AppError> {
    DateTime::parse_from_rfc3339(text)
        .map(|time| time.with_timezone(&Utc))
        .map_err(|_| refused(StrengthLogRejected::Time))
}

/// 能选的动作（配好剪影、器械、部位）和最近练过的。
#[tauri::command]
pub async fn strength_picker(
    state: tauri::State<'_, AppState>,
) -> Result<StrengthPicker, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        Ok(StrengthPicker {
            exercises: db.strength_exercises()?,
            recent: db.recent_strength_exercises(RECENT_LIMIT)?,
        })
    })
    .await
}

/// 某一天录过的训练，和那天手表、导入来的力量训练。
#[tauri::command]
pub async fn strength_log_day(
    state: tauri::State<'_, AppState>,
    date: String,
) -> Result<StrengthLogDay, AppError> {
    let day = NaiveDate::parse_from_str(&date, "%Y-%m-%d")
        .map_err(|_| refused(StrengthLogRejected::Time))?;
    spawn_independent_read(state.data_dir.clone(), move |db| db.strength_log_day(day)).await
}

/// 存一次训练；带 `id` 是改已有的那次。
#[tauri::command]
pub async fn strength_log_save(
    state: tauri::State<'_, AppState>,
    input: StrengthLogArgs,
) -> Result<StrengthLog, AppError> {
    let entry = StrengthLogInput {
        id: input.id,
        start: moment(&input.start_time)?,
        end: moment(&input.end_time)?,
        sets: input.sets,
    };
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_strength_log(&entry, Utc::now())
    })
    .await?
    .map_err(refused)
}

#[tauri::command]
pub async fn strength_log_delete(
    state: tauri::State<'_, AppState>,
    id: i64,
) -> Result<bool, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.delete_strength_log(id, Utc::now())
    })
    .await
}

#[tauri::command]
pub async fn strength_templates(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<StrengthTemplate>, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| db.strength_templates()).await
}

/// 存一个模板，返回编号；带 `id` 是覆盖那一个。
#[tauri::command]
pub async fn strength_template_save(
    state: tauri::State<'_, AppState>,
    id: Option<i64>,
    name: String,
    exercises: Vec<StrengthTemplateExercise>,
) -> Result<i64, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_strength_template(id, &name, &exercises, Utc::now())
    })
    .await?
    .map_err(refused)
}

#[tauri::command]
pub async fn strength_template_delete(
    state: tauri::State<'_, AppState>,
    id: i64,
) -> Result<bool, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.delete_strength_template(id)
    })
    .await
}
