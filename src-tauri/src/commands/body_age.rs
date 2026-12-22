//! 身体年龄和血检年龄：看结果、改设置并重算、记和删一次血检。算法在 core（`insight::body_age`）。只改本机。

use crate::app_state::AppState;
use crate::commands::{spawn_independent_read, spawn_independent_write};
use crate::ipc_error::AppError;
use serde::Serialize;
use zeppbridge_core::insight::body_age::phenoage::LabValues;
use zeppbridge_core::insight::body_age::{BodyAgeReport, BodyAgeSettings};
use zeppbridge_core::storage::body_age::{BloodTest, BodyAgeRejected};
use zeppbridge_core::storage::write_lock::WritePurpose;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyAgeOverview {
    pub report: BodyAgeReport,
    /// 用户存下的设置。`report.settings` 里还会多出「参与分析」关掉的那几项。
    pub settings: BodyAgeSettings,
    /// 还没填出生年月时的建议年份，要用户确认。
    pub birth_year_hint: Option<i32>,
    pub blood_tests: Vec<BloodTest>,
    /// 开着「生病」（`sick`）或「休养」（`rest`）：数字先不跟着每周更新。
    pub paused: Option<String>,
}

fn today() -> chrono::NaiveDate {
    chrono::Local::now().date_naive()
}

fn rejected(reason: BodyAgeRejected) -> AppError {
    let message = match reason {
        BodyAgeRejected::Birth => "出生年月不对",
        BodyAgeRejected::Window => "时间窗口只能是 30、90 或 180 天",
        BodyAgeRejected::LabDate => "抽血日期不对",
        BodyAgeRejected::LabRange => "有一项超出了合理范围，检查一下单位",
    };
    AppError::new(reason.code(), message)
}

#[tauri::command]
pub async fn body_age_overview(
    state: tauri::State<'_, AppState>,
) -> Result<BodyAgeOverview, AppError> {
    spawn_independent_read(state.data_dir.clone(), move |db| {
        let settings = db.body_age_settings()?;
        Ok(BodyAgeOverview {
            report: db.body_age_report(today())?,
            birth_year_hint: match settings.birth_month {
                Some(_) => None,
                None => db.body_age_birth_year_hint()?,
            },
            settings,
            blood_tests: db.blood_tests()?,
            paused: db.state_mode_on(today())?.map(|state| state.mode),
        })
    })
    .await
}

/// 存设置并从今天起重算。
#[tauri::command]
pub async fn body_age_save_settings(
    state: tauri::State<'_, AppState>,
    settings: BodyAgeSettings,
) -> Result<(), AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_body_age_settings(&settings, today())
    })
    .await?
    .map_err(rejected)
}

/// 记一次血检；同一天已经有一次就改那一次。
#[tauri::command]
pub async fn blood_test_save(
    state: tauri::State<'_, AppState>,
    drawn_on: String,
    values: LabValues,
) -> Result<(), AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.save_blood_test(&drawn_on, &values, today())
    })
    .await?
    .map_err(rejected)
}

#[tauri::command]
pub async fn blood_test_delete(
    state: tauri::State<'_, AppState>,
    id: i64,
) -> Result<bool, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.delete_blood_test(id)
    })
    .await
}
