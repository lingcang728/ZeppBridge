//! 从别处导入运动（批次 7）：GPX / FIT / Strava 整包 / Apple 健康，读文件和落库都在本机，不联网；
//! 训记（力量训练 App）走它的 Open API 联网拉，落库同样只在本机。

use std::collections::HashMap;
use std::path::PathBuf;

use crate::app_state::AppState;
use crate::commands::{join_blocking, spawn_independent_read, spawn_independent_write};
use crate::ipc_error::AppError;
use chrono::Utc;
use zeppbridge_core::import::{read_import_file, xunji, ImportReadError, ImportSource, ParsedFile};
use zeppbridge_core::storage::imports::{ImportBatch, ImportReport};
use zeppbridge_core::storage::write_lock::WritePurpose;

/// 导入一种来源的一个或多个文件，合成一批（撤销时一起撤）。
#[tauri::command]
pub async fn import_workouts(
    state: tauri::State<'_, AppState>,
    source: String,
    paths: Vec<String>,
) -> std::result::Result<ImportReport, AppError> {
    let source = ImportSource::parse(&source)
        .ok_or_else(|| AppError::new("err.import.source", "不认识的导入来源"))?;
    if paths.is_empty() {
        return Err(AppError::new("err.import.not_recognized", "没有选文件"));
    }
    let file_name = match paths.as_slice() {
        [one] => PathBuf::from(one)
            .file_name()
            .map(|name| name.to_string_lossy().into_owned()),
        many => Some(format!("{} files", many.len())),
    };
    let parsed = join_blocking(
        tokio::task::spawn_blocking(move || {
            let mut merged = ParsedFile::default();
            for path in &paths {
                let one =
                    read_import_file(source, &PathBuf::from(path)).map_err(
                        |error| match error {
                            ImportReadError::TooLarge => {
                                AppError::new("err.import.too_large", "文件太大，超过 64 MB")
                            }
                            ImportReadError::NotRecognized => AppError::new(
                                "err.import.not_recognized",
                                "这份文件不是所选来源的导出",
                            ),
                            ImportReadError::Io(_) => {
                                AppError::new("err.import.read", "读不了这份文件")
                            }
                        },
                    )?;
                merged.unreadable += one.unreadable;
                merged.activities.extend(one.activities);
                if let Some(health) = one.health {
                    let into = merged.health.get_or_insert_with(Default::default);
                    into.samples.extend(health.samples);
                    into.daily.extend(health.daily);
                    into.sleeps.extend(health.sleeps);
                }
            }
            Ok::<_, AppError>(merged)
        })
        .await,
    )??;
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.import_activities(source, file_name.as_deref(), parsed, Utc::now())
    })
    .await
}

/// 全部导入批次，新的在前。
#[tauri::command]
pub async fn import_batches(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<Vec<ImportBatch>, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| db.import_batches()).await
}

/// 整批撤销，返回删掉的运动条数。
#[tauri::command]
pub async fn undo_import_batch(
    state: tauri::State<'_, AppState>,
    batch_id: i64,
) -> std::result::Result<usize, AppError> {
    spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
        db.undo_import_batch(batch_id, Utc::now())
    })
    .await
}

/// 导入的运动各自的来源，运动列表标来源用。
#[tauri::command]
pub async fn workout_import_sources(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<HashMap<String, String>, AppError> {
    spawn_independent_read(state.data_dir.clone(), |db| {
        Ok(db.workout_import_sources()?.into_iter().collect())
    })
    .await
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct UnstrapExportResult {
    /// 写好的文件（`data\exports\` 下），界面用它「在文件夹中显示」。
    pub path: String,
    pub workouts: usize,
    pub heart_rate_points: usize,
}

/// Beta 实验室：把最近 `days` 天（空 = 全部）的运动写成 unstrap 能导入的 zip，存到 `exports\`。
#[tauri::command]
pub async fn export_for_unstrap(
    state: tauri::State<'_, AppState>,
    days: Option<u32>,
) -> std::result::Result<UnstrapExportResult, AppError> {
    let failed = || AppError::new("err.export.unstrap", "没能写出给 unstrap 的导出包");
    let since = days.map(|days| Utc::now() - chrono::Duration::days(i64::from(days)));
    let export = spawn_independent_read(state.data_dir.clone(), move |db| {
        zeppbridge_core::export_unstrap::build_unstrap_export(db, since)
    })
    .await?;
    let dir = state.data_dir.join("exports");
    let path = dir.join(zeppbridge_core::export_unstrap::export_file_name(
        chrono::Local::now().date_naive(),
    ));
    let written = path.clone();
    join_blocking(
        tokio::task::spawn_blocking(move || {
            std::fs::create_dir_all(&dir).map_err(|_| failed())?;
            std::fs::write(&written, &export.bytes).map_err(|_| failed())
        })
        .await,
    )??;
    Ok(UnstrapExportResult {
        path: path.to_string_lossy().into_owned(),
        workouts: export.workouts,
        heart_rate_points: export.heart_rate_points,
    })
}

/// 训记 Key 存没存（不回 Key 本身）。
#[derive(Debug, Clone, serde::Serialize)]
pub struct XunjiState {
    pub has_key: bool,
    /// 当前凭据存储能不能按名字存（环境变量后端不能）。
    pub credential_store_ok: bool,
}

fn xunji_store_error(code: &'static str) -> AppError {
    let message = match code {
        "err.import.xunji_key_invalid" => "这不像训记的 Key",
        "err.import.xunji_store_unnamed" => "当前的凭据存储不能保存训记的 Key",
        _ => "训记的 Key 没能存进系统凭据库",
    };
    AppError::new(code, message)
}

#[tauri::command]
pub async fn xunji_state(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<XunjiState, AppError> {
    let dir = state.data_dir.clone();
    join_blocking(
        tokio::task::spawn_blocking(move || {
            let credentials = zeppbridge_core::auth::default_credential_backend_in(&dir);
            XunjiState {
                has_key: xunji::read_key(credentials.as_ref()).is_some(),
                credential_store_ok: credentials.supports_named_entries(),
            }
        })
        .await,
    )
}

#[tauri::command]
pub async fn xunji_save_key(
    state: tauri::State<'_, AppState>,
    key: String,
) -> std::result::Result<(), AppError> {
    let dir = state.data_dir.clone();
    join_blocking(
        tokio::task::spawn_blocking(move || {
            let credentials = zeppbridge_core::auth::default_credential_backend_in(&dir);
            xunji::store_key(credentials.as_ref(), &key).map_err(xunji_store_error)
        })
        .await,
    )?
}

#[tauri::command]
pub async fn xunji_forget_key(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<(), AppError> {
    let dir = state.data_dir.clone();
    join_blocking(
        tokio::task::spawn_blocking(move || {
            let credentials = zeppbridge_core::auth::default_credential_backend_in(&dir);
            xunji::forget_key(credentials.as_ref()).map_err(xunji_store_error)
        })
        .await,
    )?
}

/// 拉训记最近 `days` 天（含今天）的训练，作为一批导入。
#[tauri::command]
pub async fn import_xunji(
    state: tauri::State<'_, AppState>,
    days: u32,
    fill_watch: Option<bool>,
) -> std::result::Result<ImportReport, AppError> {
    let dir = state.data_dir.clone();
    let key = join_blocking(
        tokio::task::spawn_blocking(move || {
            let credentials = zeppbridge_core::auth::default_credential_backend_in(&dir);
            xunji::read_key(credentials.as_ref())
        })
        .await,
    )?
    .ok_or_else(|| AppError::new("err.import.xunji_no_key", "还没填训记的 Key"))?;
    let (from, to) = xunji::recent_range(chrono::Local::now().date_naive(), days);
    let fetched = xunji::fetch_range(&key, from, to).await.map_err(|error| {
        let message = match error {
            xunji::XunjiError::Auth => "训记不认这个 Key",
            xunji::XunjiError::Network => "连不上训记",
            xunji::XunjiError::RateLimited => "训记说请求太频繁，等一分钟再试",
            xunji::XunjiError::Upstream(_) => "训记返回了错误",
        };
        AppError::new(error.code(), message)
    })?;
    let label = xunji::batch_label(from, to);
    let options = zeppbridge_core::storage::imports::ImportOptions {
        refresh_same_source: true,
        fill_overlapping_strength: fill_watch.unwrap_or(false),
    };
    let failed_days = fetched.failed_days.len();
    let mut report =
        spawn_independent_write(state.data_dir.clone(), WritePurpose::Metadata, move |db| {
            db.import_activities_with(
                ImportSource::Xunji,
                Some(&label),
                fetched.parsed,
                options,
                Utc::now(),
            )
        })
        .await?;
    report.failed_days = failed_days;
    Ok(report)
}
