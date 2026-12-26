//! 静默更新（v3）：一打开就在后台查，有新版本就下载（updater 插件下载时按内置公钥验签），
//! 下好了只让左上角的标志亮一圈绿环；用户点「更新」就替换，不点也会在退出应用时装好（[`super::on_exit`]）。
//!
//! - 状态只有一份，放在这里；界面开着时经 [`EVENT`] 推给前端（标志的进度环、设置页那一行），
//!   刚挂上的页面用 [`update_view`] 补一次。
//! - 替换前先拿同步租约和写锁：同步 / 补拉 / 重放在跑就等它们结束，拿到以后也不会有新的开始，
//!   进程退出时不会有写到一半的库。
//! - 安装版（NSIS / MSI、macOS 的 .app）交给插件安装（Windows 是 passive 模式的安装器）；
//!   便携版原地换文件，见 [`super::portable`]。
//!
//! 紧急修复（`latest.json` 带 `urgent`）不等用户点，见 [`super::urgent`]。
//!
//! 失败一律安静：标志保持原样，原因只在设置页那一行里说。

use super::{on_exit, portable, urgent};
use crate::app_state::AppState;
use crate::ipc_error::AppError;
use crate::main_window;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};
use zeppbridge_core::storage::write_lock::{self, WritePurpose};

/// 状态变化推给前端的事件名。
pub(crate) const EVENT: &str = "update://state";
/// `latest.json` 里便携版更新包的平台条目（CI 的 package-portable.ps1 写进去）。
///
/// 3.1.1 起读带 CLI 的那一份。老的 `windows-x86_64-portable` 仍然照发、只装主程序和 MCP：
/// 3.1.0 及更早的应用读它，而它们的白名单里没有 CLI，收到带 CLI 的包会整包拒绝。
const PORTABLE_TARGET: &str = "windows-x86_64-portable-cli";
/// 只换查询地址、不换公钥：指到哪里，下载下来的包都要过内置公钥的签名核对。
/// 用来在本机对着一份自己起的 latest.json 走一遍整条链路。
const ENDPOINT_ENV: &str = "ZEPPBRIDGE_UPDATE_ENDPOINT";
/// 托盘常驻时隔多久再查一次。只在打开时查一次的话，挂在托盘里的人会一连错过好几版
/// （#143：3.0.1 一直没见到 3.0.2）；一小时一次，紧急修复才来得及送到。每次只取一个小文件。
const RECHECK_EVERY: Duration = Duration::from_secs(60 * 60);
/// 每次拉完数据顺便查一次（[`check_after_sync`]），但离上一次查不到这么久就算了：连点「立即同步」不必跟着连查。
const AFTER_SYNC_GAP: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Phase {
    /// 这次启动还没查过。
    Idle,
    Checking,
    Downloading,
    /// 下好、验过签，等用户点「更新」。
    Ready,
    /// 用户点了「更新」，正在等同步结束或正在替换。
    Applying,
    UpToDate,
    Failed,
    /// 这个构建不自己更新（Linux 包管理器、x86_64 的 mac）。
    Unsupported,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct UpdateView {
    pub phase: Phase,
    pub version: Option<String>,
    /// 更新说明原文（发版时标签的注释）。
    pub notes: Option<String>,
    pub date: Option<String>,
    pub downloaded: u64,
    pub total: Option<u64>,
    /// 点了「更新」以后在等同步 / 补拉结束。
    pub waiting_for_sync: bool,
    pub portable: bool,
    /// 失败的原因码（`err.update.*`），界面按码取文案。
    pub error_code: Option<String>,
    /// 不自己更新时，新版本从哪来：`appimage`（下载新文件替换）、`linux`（deb / rpm / Flatpak 包下载后重装，
    /// AUR 重新构建）。别的平台为空。
    pub manual_kind: Option<&'static str>,
    /// 紧急修复：窗口不在眼前时自己装，不等用户点。
    pub urgent: bool,
}

impl Default for UpdateView {
    fn default() -> Self {
        Self {
            phase: Phase::Idle,
            version: None,
            notes: None,
            date: None,
            downloaded: 0,
            total: None,
            waiting_for_sync: false,
            portable: false,
            error_code: None,
            manual_kind: None,
            urgent: false,
        }
    }
}

fn manual_kind() -> Option<&'static str> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    // AppImage 运行时（挂载或解包）都会设 APPIMAGE。
    Some(if std::env::var_os("APPIMAGE").is_some() {
        "appimage"
    } else {
        "linux"
    })
}

#[derive(Default)]
struct Inner {
    view: UpdateView,
    staged: Option<(Update, Vec<u8>)>,
}

/// 这次运行的更新状态（`app.manage`）。
#[derive(Default)]
pub(crate) struct SilentUpdater {
    inner: Mutex<Inner>,
    /// 用户在设置里关了自动更新：定时复查跳过，只有手动「检查更新」才查。
    manual_only: AtomicBool,
    /// 上一次开始查的时刻。
    last_check: Mutex<Option<Instant>>,
    /// 已就绪时正在后台查有没有更新的一版（[`replace_stale_staged`]），别叠着开第二个。
    rechecking: AtomicBool,
    /// 这次运行已经自动装过一次：没装成就等用户点，不每小时重下重试。
    unattended_tried: AtomicBool,
}

impl SilentUpdater {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn view(&self) -> UpdateView {
        self.lock().view.clone()
    }

    /// 退出应用时取走下好的那一版。关了自动更新、还没下好、正在装的都不给。
    pub(super) fn take_for_exit(&self) -> Option<(Update, Vec<u8>)> {
        let mut inner = self.lock();
        if inner.view.phase != Phase::Ready || self.manual_only.load(Ordering::Relaxed) {
            return None;
        }
        inner.staged.take()
    }

    /// 有一版紧急修复下好了，而且可以不等用户点就装。
    pub(super) fn urgent_ready(&self) -> bool {
        let view = self.view();
        view.phase == Phase::Ready
            && view.urgent
            && !self.manual_only.load(Ordering::Relaxed)
            && !self.unattended_tried.load(Ordering::Relaxed)
    }
}

fn publish(app: &AppHandle, change: impl FnOnce(&mut Inner)) -> UpdateView {
    let updater = app.state::<SilentUpdater>();
    let view = {
        let mut inner = updater.lock();
        change(&mut inner);
        inner.view.clone()
    };
    let _ = app.emit(EVENT, &view);
    view
}

fn fail(app: &AppHandle, code: &str, detail: impl std::fmt::Display) {
    crate::diagnostics::log(&format!("静默更新：{code}（{detail}）"));
    publish(app, |inner| {
        inner.staged = None;
        inner.view.phase = Phase::Failed;
        inner.view.waiting_for_sync = false;
        inner.view.error_code = Some(code.to_string());
    });
}

fn is_portable() -> bool {
    super::is_portable_update().unwrap_or(false)
}

/// 设置里的「自动更新」开关（界面存在本机，每次打开告诉后端一次）。关掉只停定时复查，
/// 已经在下 / 下好的那一版不撤；打开应用时那一次检查由界面按开关决定发不发。
#[tauri::command]
pub(crate) fn update_set_auto(updater: tauri::State<'_, SilentUpdater>, enabled: bool) {
    updater.manual_only.store(!enabled, Ordering::Relaxed);
    on_exit::set_auto(enabled);
}

#[tauri::command]
pub(crate) fn update_view(updater: tauri::State<'_, SilentUpdater>) -> UpdateView {
    updater.view()
}

/// 打开时那一次由界面发起；之后每隔 [`RECHECK_EVERY`] 再查一次。在下 / 下好了 / 在装的时候
/// `update_start` 原样返回，不会打断它们；这个构建不自己更新就不再查。
pub(crate) fn spawn_periodic_recheck(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(RECHECK_EVERY).await;
            if crate::EXIT_GATE.is_exiting() {
                break;
            }
            if app
                .state::<SilentUpdater>()
                .manual_only
                .load(Ordering::Relaxed)
            {
                continue;
            }
            if update_start(app.clone()).phase == Phase::Unsupported {
                break;
            }
        }
    });
}

/// 拉完数据顺便查一次更新（commands/sync.rs）：开着自动同步的人就按同步的间隔查，不必等满一小时。
/// 自动更新关着时不查。
pub(crate) fn check_after_sync(app: &AppHandle) {
    let updater = app.state::<SilentUpdater>();
    let checked_lately = updater
        .last_check
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .is_some_and(|at| at.elapsed() < AFTER_SYNC_GAP);
    if checked_lately || updater.manual_only.load(Ordering::Relaxed) {
        return;
    }
    update_start(app.clone());
}

/// 开始一次后台检查（打开应用时、拉完数据时、设置页手动「检查更新」时）。已经在查 / 在下 / 下好了 /
/// 在装就原样返回当前状态，不重复开。
#[tauri::command]
pub(crate) fn update_start(app: AppHandle) -> UpdateView {
    if crate::EXIT_GATE.is_exiting() {
        return app.state::<SilentUpdater>().view();
    }
    *app.state::<SilentUpdater>()
        .last_check
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Instant::now());
    let supported = super::self_update_supported();
    let mut start = false;
    let mut staged_version = None;
    let view = publish(&app, |inner| {
        if inner.view.phase == Phase::Ready {
            staged_version = inner.view.version.clone();
            return;
        }
        if matches!(
            inner.view.phase,
            Phase::Checking | Phase::Downloading | Phase::Applying
        ) {
            return;
        }
        inner.view = UpdateView {
            portable: is_portable(),
            ..UpdateView::default()
        };
        if supported {
            inner.view.phase = Phase::Checking;
            start = true;
        } else {
            inner.view.phase = Phase::Unsupported;
            inner.view.manual_kind = manual_kind();
        }
    });
    if start {
        tauri::async_runtime::spawn(check_and_download(app));
    } else if let Some(version) = staged_version {
        if supported
            && !app
                .state::<SilentUpdater>()
                .rechecking
                .swap(true, Ordering::AcqRel)
        {
            tauri::async_runtime::spawn(replace_stale_staged(app, version));
        }
    }
    view
}

/// 把下好的包存到硬盘，下次打开不用重新下载，也才能不点就装。
async fn keep_on_disk(app: &AppHandle, update: &Update, bytes: Vec<u8>) -> Vec<u8> {
    let (version, signature) = (update.version.clone(), update.signature.clone());
    let auto = !app
        .state::<SilentUpdater>()
        .manual_only
        .load(Ordering::Relaxed);
    let bytes = std::sync::Arc::new(bytes);
    let copy = bytes.clone();
    let _ = tokio::task::spawn_blocking(move || {
        on_exit::keep(&version, &signature, is_portable(), auto, &copy);
    })
    .await;
    std::sync::Arc::try_unwrap(bytes).unwrap_or_else(|shared| shared.to_vec())
}

fn build_updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let mut builder = app.updater_builder().timeout(Duration::from_secs(60));
    if is_portable() {
        builder = builder.target(PORTABLE_TARGET);
    }
    if let Some(endpoint) = std::env::var(ENDPOINT_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
    {
        let url = endpoint
            .trim()
            .parse()
            .map_err(|error| format!("{error}"))?;
        builder = builder
            .endpoints(vec![url])
            .map_err(|error| error.to_string())?;
    }
    builder.build().map_err(|error| error.to_string())
}

/// 下好一版、用户还没点「更新」时又发了更新的一版：托盘常驻的人会一直停在先下好的那版
/// （定时复查见到「已就绪」就不再查）。在后台下新的那版，下好了再换掉待装包；
/// 过程中界面一直是「已就绪」，查不到、下载失败都留着手上那一版。
async fn replace_stale_staged(app: AppHandle, staged_version: String) {
    let fresher = async {
        let update = build_updater(&app).ok()?.check().await.ok()??;
        if update.version == staged_version {
            return None;
        }
        let bytes = update.download(|_, _| {}, || {}).await.ok()?;
        let bytes = keep_on_disk(&app, &update, bytes).await;
        Some((update, bytes))
    }
    .await;
    if let Some((update, bytes)) = fresher {
        crate::diagnostics::log(&format!(
            "静默更新：待装的 {staged_version} 换成 {}（{} 字节）",
            update.version,
            bytes.len()
        ));
        publish(&app, |inner| {
            // 后台下载期间用户点了「更新」：那一版已经在装，不再换。
            if inner.view.phase != Phase::Ready {
                return;
            }
            inner.view.version = Some(update.version.clone());
            inner.view.notes = update.body.clone();
            inner.view.date = update.date.map(|date| date.to_string());
            inner.view.urgent = urgent::is_urgent(&update.raw_json);
            inner.view.downloaded = bytes.len() as u64;
            inner.view.total = Some(bytes.len() as u64);
            inner.staged = Some((update, bytes));
        });
    }
    app.state::<SilentUpdater>()
        .rechecking
        .store(false, Ordering::Release);
}

async fn check_and_download(app: AppHandle) {
    let checked = match build_updater(&app) {
        Ok(updater) => updater.check().await,
        Err(error) => return fail(&app, "err.update.check_failed", error),
    };
    let update = match checked {
        Ok(Some(update)) => update,
        Ok(None) => {
            // 「已是最新」也记一行：以前只记失败和下载完成，用户翻日志时分不清是查过了没有
            // 新版本，还是根本没查（#143）。
            crate::diagnostics::log(&format!(
                "静默更新：已是最新（{}）",
                app.package_info().version
            ));
            publish(&app, |inner| inner.view.phase = Phase::UpToDate);
            return;
        }
        // 插件先找平台条目再比版本：远端 latest.json 里没有便携版条目时，哪怕它比我们旧
        // 也报这个错。从 3.0 起每次发版都带便携条目，所以没有它的只会是更早的发布——
        // 按「没有新版本」处理，不在设置页挂一句吓人的红字。
        Err(tauri_plugin_updater::Error::TargetNotFound(target)) => {
            crate::diagnostics::log(&format!("静默更新：远端没有 {target} 的包，视为没有新版本"));
            publish(&app, |inner| inner.view.phase = Phase::UpToDate);
            return;
        }
        Err(error) => return fail(&app, "err.update.check_failed", error),
    };

    let size = update
        .raw_json
        .pointer(&format!("/platforms/{}/size", update.target))
        .and_then(serde_json::Value::as_u64);
    publish(&app, |inner| {
        inner.view.phase = Phase::Downloading;
        inner.view.version = Some(update.version.clone());
        inner.view.notes = update.body.clone();
        inner.view.date = update.date.map(|date| date.to_string());
        inner.view.urgent = urgent::is_urgent(&update.raw_json);
        inner.view.downloaded = 0;
        inner.view.total = size;
    });

    let kept = {
        let (app, version, signature) = (
            app.clone(),
            update.version.clone(),
            update.signature.clone(),
        );
        tokio::task::spawn_blocking(move || on_exit::reuse(&app, &version, &signature))
            .await
            .ok()
            .flatten()
    };
    if let Some(bytes) = kept {
        crate::diagnostics::log(&format!("静默更新：{} 上次已下好", update.version));
        return stage(&app, update, bytes);
    }

    // 进度每多 1% 推一次，别每个网络块都推一遍。
    let mut downloaded = 0u64;
    let mut last_percent = 0u64;
    let progress_app = app.clone();
    let result = update
        .download(
            move |chunk, total| {
                downloaded += chunk as u64;
                let total = total.or(size);
                let percent = total.map_or(0, |total| downloaded * 100 / total.max(1));
                if percent != last_percent {
                    last_percent = percent;
                    publish(&progress_app, |inner| {
                        inner.view.downloaded = downloaded;
                        inner.view.total = total;
                    });
                }
            },
            || {},
        )
        .await;
    match result {
        Ok(bytes) => {
            crate::diagnostics::log(&format!(
                "静默更新：{} 已下载并验过签（{} 字节）",
                update.version,
                bytes.len()
            ));
            let bytes = keep_on_disk(&app, &update, bytes).await;
            stage(&app, update, bytes);
        }
        Err(error) => fail(&app, "err.update.download_failed", error),
    }
}

fn stage(app: &AppHandle, update: Update, bytes: Vec<u8>) {
    publish(app, |inner| {
        inner.view.phase = Phase::Ready;
        inner.view.downloaded = bytes.len() as u64;
        inner.view.total = Some(bytes.len() as u64);
        inner.staged = Some((update, bytes));
    });
}

/// 等同步租约和写锁都空出来（同步、补拉、重放在跑就等），拿到后一直攥着直到进程退出。
async fn hold_the_library(
    app: &AppHandle,
    data_dir: std::path::PathBuf,
) -> Result<
    (
        write_lock::ExclusiveWriteGuard,
        write_lock::ExclusiveWriteGuard,
    ),
    AppError,
> {
    let mut announced = false;
    loop {
        let dir = data_dir.clone();
        let attempt = tokio::task::spawn_blocking(move || {
            let lease = write_lock::acquire_sync_lease(&dir, WritePurpose::Update, Duration::ZERO)?;
            let write = write_lock::try_acquire(&dir, WritePurpose::Update)?;
            Ok::<_, write_lock::WriteLockError>((lease, write))
        })
        .await
        .map_err(|_| AppError::new("err.update.apply_failed", "等同步结束时任务被中断"))?;
        match attempt {
            Ok(guards) => return Ok(guards),
            Err(write_lock::WriteLockError::Busy { .. }) => {
                if !announced {
                    announced = true;
                    publish(app, |inner| inner.view.waiting_for_sync = true);
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
            Err(error) => {
                return Err(AppError::new(
                    "err.update.apply_failed",
                    format!("拿不到数据目录的锁：{error}"),
                ))
            }
        }
    }
}

/// 用户点了「更新」（或紧急修复趁窗口不在眼前时自己来）：等同步结束、核对数据位置，再替换。
/// 成功时进程会退出（便携版和 Windows 安装版）或重启（macOS），所以这个命令正常情况下不会返回。
#[tauri::command]
pub(crate) async fn update_apply(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), AppError> {
    let staged = {
        let updater = app.state::<SilentUpdater>();
        let mut inner = updater.lock();
        if inner.view.phase != Phase::Ready {
            return Err(AppError::new("err.update.not_ready", "新版本还没下载好"));
        }
        inner.view.phase = Phase::Applying;
        inner.staged.take()
    };
    let _ = app.emit(EVENT, app.state::<SilentUpdater>().view());
    let Some((update, bytes)) = staged else {
        fail(&app, "err.update.not_ready", "下载好的包不见了");
        return Err(AppError::new("err.update.not_ready", "新版本还没下载好"));
    };

    if main_window::place(&app) != main_window::Place::Visible {
        app.state::<SilentUpdater>()
            .unattended_tried
            .store(true, Ordering::Relaxed);
    }

    let result: Result<(), AppError> = async {
        let _guards = hold_the_library(&app, state.data_dir.clone()).await?;
        super::validate_data_location(&state.data_dir)?;
        crate::diagnostics::log(&format!("静默更新：开始替换为 {}", update.version));
        // 等同步的工夫窗口可能又被打开了，所以这时才看它在哪。
        urgent::remember_place(&state.data_dir, main_window::place(&app));
        if is_portable() {
            let exe = std::env::current_exe()?;
            let staged = portable::stage(&exe, &bytes).map_err(|error| {
                AppError::new("err.update.package_invalid", format!("更新包不对：{error}"))
            })?;
            portable::swap(staged).map_err(|error| {
                AppError::new(
                    "err.update.swap_failed",
                    format!("替换程序文件失败，已恢复原样：{error}"),
                )
            })?;
            std::process::Command::new(&exe)
                .arg(portable::AFTER_UPDATE_ARG)
                .spawn()
                .map_err(|error| {
                    AppError::new(
                        "err.update.launch_failed",
                        format!("新版本已就位，但启动失败：{error}"),
                    )
                })?;
            app.exit(0);
            return Ok(());
        }
        update.install(&bytes).map_err(|error| {
            AppError::new("err.update.install_failed", format!("安装失败：{error}"))
        })?;
        // Windows 上 install 自己会退出进程；走到这里的是 macOS，换好了 .app 要重启。
        // restart() never returns on a worker thread, retaining _guards forever.
        // ExitRequested then waits on this command's own write lock. The request
        // variant returns so those guards are released before the exit waiter.
        app.request_restart();
        Ok(())
    }
    .await;
    if let Err(error) = &result {
        // 没换成：包已经用掉了，回到失败，下次打开重新下。
        urgent::forget_place(&state.data_dir);
        on_exit::discard(&state.data_dir);
        fail(&app, &error.code, &error.message);
    }
    result
}
