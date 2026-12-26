//! 紧急修复：`latest.json` 带 `"urgent": true` 的那一版，下好以后不等用户点，趁窗口不在眼前时自己装。
//!
//! - 只在窗口收进托盘或最小化满 [`QUIET_TICKS`] 分钟、没有同步 / 补拉在跑时动手；
//! - 后端只发 [`EVENT_APPLY`]，由界面确认没有打开的弹窗和没写完的字，再走平常的 `update_apply`；
//! - 程序目录写不进去（装在 Program Files 等处）就不自动装：那会凭空弹出管理员确认；
//! - 装完照原样留在托盘 / 最小化，不把窗口弹到用户面前。
//!
//! 标记只决定「要不要等用户点」。装什么仍由更新包的签名说了算。

use super::silent::SilentUpdater;
use crate::app_state::AppState;
use crate::main_window::{self, Place};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use zeppbridge_core::storage::write_lock::{self, WritePurpose};

pub(crate) const EVENT_APPLY: &str = "update://auto-apply";
const TICK: Duration = Duration::from_secs(60);
const QUIET_TICKS: u32 = 3;
const PLACE_FILE: &str = ".update-window";
/// 记号只给紧接着的那次启动用；更新没装成、过后才打开的，照常开窗。
const PLACE_VALID_FOR: Duration = Duration::from_secs(10 * 60);

pub(crate) fn is_urgent(manifest: &serde_json::Value) -> bool {
    manifest.get("urgent").and_then(serde_json::Value::as_bool) == Some(true)
}

fn place_file(data_dir: &Path) -> PathBuf {
    data_dir.join(PLACE_FILE)
}

/// 替换程序之前记下窗口在哪。记不下不碍事，重启后照常开窗。
pub(crate) fn remember_place(data_dir: &Path, place: Place) {
    let word = match place {
        Place::Visible => return,
        Place::Tray => "tray",
        Place::Minimized => "minimized",
    };
    let _ = std::fs::write(place_file(data_dir), word);
}

pub(crate) fn forget_place(data_dir: &Path) {
    let _ = std::fs::remove_file(place_file(data_dir));
}

/// 更新后的第一次启动该把窗口放哪；只管这一次。
pub(crate) fn take_place(data_dir: &Path) -> Place {
    let path = place_file(data_dir);
    let fresh = std::fs::metadata(&path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|at| at.elapsed().ok())
        .is_some_and(|age| age < PLACE_VALID_FOR);
    let word = std::fs::read_to_string(&path).unwrap_or_default();
    forget_place(data_dir);
    match word.as_str() {
        "tray" if fresh => Place::Tray,
        "minimized" if fresh => Place::Minimized,
        _ => Place::Visible,
    }
}

fn dir_is_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".zeppbridge-write-{}", std::process::id()));
    let written = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
        .is_ok();
    if written {
        let _ = std::fs::remove_file(&probe);
    }
    written
}

/// 换程序时不会弹出管理员确认。macOS 换的是整个 `.app`，要看它外面那层文件夹。
pub(super) fn replaces_without_asking() -> bool {
    let levels = if cfg!(target_os = "macos") { 4 } else { 1 };
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.ancestors().nth(levels).map(dir_is_writable))
        .unwrap_or(false)
}

async fn library_is_idle(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<AppState>() else {
        return false;
    };
    if state.sync_command_lock.try_lock().is_err() {
        return false;
    }
    let dir = state.data_dir.clone();
    tokio::task::spawn_blocking(move || {
        write_lock::acquire_sync_lease(&dir, WritePurpose::Update, Duration::ZERO).is_ok()
            && write_lock::try_acquire(&dir, WritePurpose::Update).is_ok()
    })
    .await
    .unwrap_or(false)
}

pub(crate) fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut quiet = 0u32;
        loop {
            tokio::time::sleep(TICK).await;
            if crate::EXIT_GATE.is_exiting() {
                break;
            }
            quiet = if main_window::place(&app) == Place::Visible {
                0
            } else {
                quiet.saturating_add(1)
            };
            if quiet >= QUIET_TICKS
                && app.state::<SilentUpdater>().urgent_ready()
                && replaces_without_asking()
                && library_is_idle(&app).await
            {
                let _ = app.emit(EVENT_APPLY, ());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_explicit_true_makes_a_release_urgent() {
        assert!(is_urgent(&serde_json::json!({ "urgent": true })));
        for manifest in [
            serde_json::json!({}),
            serde_json::json!({ "urgent": false }),
            serde_json::json!({ "urgent": "true" }),
        ] {
            assert!(!is_urgent(&manifest));
        }
    }

    #[test]
    fn the_window_place_is_used_by_one_launch_only() {
        let dir = std::env::temp_dir().join(format!(
            "zeppbridge-urgent-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap()
        ));
        std::fs::create_dir(&dir).unwrap();
        for place in [Place::Tray, Place::Minimized] {
            remember_place(&dir, place);
            assert_eq!(take_place(&dir), place);
            assert_eq!(take_place(&dir), Place::Visible);
        }
        remember_place(&dir, Place::Visible);
        assert!(!place_file(&dir).exists());
        assert!(dir_is_writable(&dir));
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir(&dir).unwrap();
        assert!(!dir_is_writable(&dir));
    }
}
