//! 关联的 unstrap 备份文件夹：每十分钟看一眼，有新的一份就自动导入。
//! 规则在 `docs/development/unstrap-mapping.md`「关联备份文件夹」。

use std::path::PathBuf;
use std::time::Duration;

use chrono::Utc;
use tauri::{AppHandle, Emitter, Manager};
use zeppbridge_core::import::read_import_file;
use zeppbridge_core::storage::unstrap_folder::{pending_backup, UnstrapFolder, SOURCE};
use zeppbridge_core::storage::write_lock::WritePurpose;

use crate::app_state::AppState;
use crate::commands::{join_blocking, spawn_independent_read, spawn_independent_write};
use crate::ipc_error::AppError;

const TICK: Duration = Duration::from_secs(600);
/// 启动后先等一会儿：库要打开、可能要迁移，首屏也在读。
const FIRST_TICK: Duration = Duration::from_secs(90);

/// 同一刻只看一遍：定时的和界面上点的撞到一起时，后来的等前一个做完。
static CHECKING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// 看一眼文件夹，有没看过的备份就导入。返回看完之后的状态。
async fn check(data_dir: PathBuf) -> Result<UnstrapFolder, AppError> {
    let _one_at_a_time = CHECKING.lock().await;
    let folder = spawn_independent_read(data_dir.clone(), |db| db.unstrap_folder()).await?;
    let Some(path) = folder.path.clone() else {
        return Ok(folder);
    };
    let looked = folder.clone();
    let found = join_blocking(
        tokio::task::spawn_blocking(move || {
            let (file, stamp) = pending_backup(&looked, Utc::now())
                .map_err(|_| AppError::new("err.import.folder", "读不了这个文件夹"))?
                .unzip();
            Ok::<_, AppError>(stamp.map(|stamp| {
                let parsed = file.and_then(|file| read_import_file(SOURCE, &file).ok());
                (stamp, parsed)
            }))
        })
        .await,
    )??;
    let Some((stamp, parsed)) = found else {
        return Ok(folder);
    };
    spawn_independent_write(data_dir, WritePurpose::Metadata, move |db| {
        let report = parsed
            .map(|parsed| db.import_activities(SOURCE, Some(&stamp.file), parsed, Utc::now()))
            .transpose()?;
        db.record_folder_import(&path, stamp, report.as_ref(), Utc::now())
    })
    .await
}

/// 界面用：`state` 只读，`set` 关联（要给 `path`），`clear` 取消，`resume` 撤销之后继续，
/// `check` 现在看一眼。
#[tauri::command]
pub(crate) async fn unstrap_folder(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
    action: String,
    path: Option<String>,
) -> Result<UnstrapFolder, AppError> {
    let data_dir = state.data_dir.clone();
    let write = WritePurpose::Metadata;
    match action.as_str() {
        "clear" => {
            return spawn_independent_write(data_dir, write, |db| db.set_unstrap_folder(None)).await
        }
        "set" => {
            let path = path
                .filter(|path| std::path::Path::new(path).is_dir())
                .ok_or_else(|| AppError::new("err.import.folder", "读不了这个文件夹"))?;
            spawn_independent_write(data_dir.clone(), write, move |db| {
                db.set_unstrap_folder(Some(&path))
            })
            .await?;
        }
        "resume" => {
            spawn_independent_write(data_dir.clone(), write, |db| db.resume_unstrap_folder())
                .await?;
        }
        "check" => {}
        _ => return spawn_independent_read(data_dir, |db| db.unstrap_folder()).await,
    }
    run_check(&app, data_dir).await
}

async fn run_check(app: &AppHandle, data_dir: PathBuf) -> Result<UnstrapFolder, AppError> {
    let before = spawn_independent_read(data_dir.clone(), |db| db.unstrap_folder()).await?;
    let after = check(data_dir).await?;
    if after.last != before.last {
        if let Some(last) = &after.last {
            // 只有真补进来东西才让各页重查。
            if last.added + last.health_added > 0 {
                let _ = app.emit("imports://added", ());
            }
        }
    }
    Ok(after)
}

pub(crate) fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_TICK).await;
        loop {
            if crate::EXIT_GATE.is_exiting() {
                break;
            }
            tick(&app).await;
            tokio::time::sleep(TICK).await;
        }
    });
}

async fn tick(app: &AppHandle) {
    // 整库重放时库在大改，等它做完再补。
    if zeppbridge_core::storage::replay_in_progress() {
        return;
    }
    // AppState 在初始化线程里才挂上；还没就绪就下一跳再看。
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    // 正在同步：让它先写完，下一跳再导。
    if state.sync_command_lock.try_lock().is_err() {
        return;
    }
    if let Err(error) = run_check(app, state.data_dir.clone()).await {
        // 只记错误码：文件夹路径不进日志。
        crate::diagnostics::log(&format!("unstrap folder check failed: {}", error.code));
    }
}
