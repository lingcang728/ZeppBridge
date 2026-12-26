mod app_state;
mod auto_sync;
mod clipboard_files;
mod commands;
mod diagnostics;
mod exit_gate;
mod external_open;
mod ipc_error;
mod ipc_types;
#[cfg(target_os = "linux")]
mod linux_rendering;
mod local_api;
mod main_window;
mod tray_i18n;
mod uninstall;
pub use uninstall::{purge_credentials_for_uninstall, PURGE_CREDENTIALS_ARG};
pub mod feedback_toast;
#[cfg(feature = "github-updater")]
mod updates;
#[cfg(windows)]
mod web_composer;

// The desktop shell is an adapter over the shared core: models, storage,
// migrations, normalization, queries, export and write coordination all live in
// `zeppbridge-core` so the CLI, MCP server and local REST API answer from the
// same semantics instead of re-implementing them.
pub use zeppbridge_core::{
    auth, connectors, decoder, device_catalog, export_fit, export_formats, fetcher, insight,
    models, normalizer, paths, sport_catalog, storage, sync,
};

use app_state::AppState;
use commands::{
    ai_exchange_delete, ai_exchange_list, ai_exchange_rename, ai_handoff_autopaste,
    ai_handoff_cancel, ai_handoff_copy_file, ai_profile_save, ai_prompt_export, ai_prompt_import,
    ai_prompt_versions, ai_task_attachment_stat, ai_task_day_strip, ai_task_delete,
    ai_task_delete_many, ai_task_get, ai_task_list, ai_task_prepare, ai_task_preview,
    ai_task_restore, ai_task_save, ai_task_set_pinned, ai_template_delete, ai_template_list,
    ai_template_save, annual_rings, autostart_state, cancel_official_login, cancel_pending_restore,
    cancel_sync, cancel_web_login, card_collection_get, card_collection_set,
    check_official_login_now, cleanup_old_data, clear_auth, cloud_companion_open,
    cloud_companion_save_config, cloud_companion_setup, cloud_companion_state,
    cloud_companion_upload, coach_note_add, coach_note_decide, coach_note_delete, coach_note_edit,
    coach_notes_export, coach_notes_list, compact_raw_payloads, copy_workout_gpx,
    create_manual_backup, data_letters_mail_status, data_letters_state, delete_life_event,
    disconnect_official, edit_workouts, export_my_records, export_transfer, get_app_status,
    get_capability_overview, get_coverage_ledger, get_daily_heart_rate_extremes, get_data_health,
    get_device_profile, get_device_profiles, get_health_overview, get_heart_rate_series,
    get_heart_rate_zones, get_hidden_workout_page, get_hourly_steps, get_login_status,
    get_mcp_sidecar, get_metric_baselines, get_metric_series, get_night_tracks,
    get_official_status, get_pending_restore, get_recent_sleep, get_recent_workouts,
    get_restore_preview, get_sleep_detail, get_sleep_nap_stages, get_sleep_page,
    get_storage_estimate, get_strength_catalog, get_stress_series, get_training_balance,
    get_transfer_summary, get_unknown_workout_codes, get_user_prefs, get_weekly_report,
    get_workout_course_history, get_workout_detail, get_workout_detail_coverage,
    get_workout_fit_override, get_workout_insight, get_workout_page, get_workout_series,
    get_workout_type_options, import_batches, import_workout_fit, import_workouts, import_xunji,
    injuries_list, injury_delete, injury_save, inspect_transfer, letters_send_reply, letters_state,
    letters_sync, list_backups, list_life_events, manual_auth, mcp_write_undo, mcp_writes_list,
    metric_exclusions, open_data_folder, open_external_url, personal_records, prepare_ai_handoff,
    probe_data_capabilities, push_import_companion, push_remove, push_run, push_save,
    push_set_enabled, push_state, race_delete, race_save, races_list, recover_advanced_credentials,
    recover_official_credentials, refetch_workout, remove_workout_fit, reprocess_local_data,
    reset_coverage_ledger, restart_for_restore, retry_failed_backfill_chunks, rings_save_image,
    run_database_integrity_check, save_csv_export, save_fit_archive, save_fit_export,
    save_life_event, save_mcp_bundle, save_workout_splits_csv, set_autostart, set_backup_pinned,
    set_device_hidden, set_device_model_override, set_heart_rate_zone_preference,
    set_mcp_task_only, set_metric_excluded, set_user_prefs, set_workout_code_label,
    set_workout_type_override, shoe_delete, shoe_save, shoes_overview, stage_restore,
    stage_transfer, start_fresh_library, start_history_backfill, start_history_sync,
    start_incremental_sync, start_official_login, start_web_login, start_workout_detail_backfill,
    submit_diagnostic_report, system_region_locale, tour_progress, training_plan_adherence,
    training_plan_discard, training_plan_history, training_plan_preview, training_plan_publish,
    training_plan_save_draft, training_plan_set_ai_publish, training_plan_state,
    training_plan_update_draft, undo_import_batch, undo_workout_edit, update_notice_seen,
    verify_auth, verify_backup, workout_feedback_adjusted, workout_feedback_dismiss,
    workout_feedback_get, workout_feedback_prompt, workout_feedback_save, workout_feedback_snooze,
    workout_feedback_toast_due, workout_feedback_toast_show, workout_feel_get, workout_feel_save,
    workout_import_sources, workout_structure_sample, write_back_workout, year_recap,
};
use commands::{blood_test_delete, blood_test_save, body_age_overview, body_age_save_settings};
use commands::{
    body_entry_add, body_entry_delete, body_weigh_in_hide, body_weigh_in_restore, body_weigh_ins,
    food_barcode_lookup, food_day, food_delete, food_favorite_delete, food_favorite_save,
    food_handoff_copy, food_known_barcode, food_photo, food_quick_list, food_save, food_set_hidden,
    food_undo_batch, food_update, xunji_forget_key, xunji_save_key, xunji_state,
};
use commands::{card_hand_facts, card_hand_lines, suggestion_cards};
use commands::{
    choose_sleep_version, get_workout_fit_sets, list_hidden_sleep, list_sleep_versions,
    remove_workout_trim, set_sleep_hidden, set_workout_fit_sets, trim_workout,
};
use commands::{
    cycle_day_set, cycle_log, daily_log, daily_settings_save, day_links, day_note_save,
    deviation_feedback, deviation_status, drink_delete, drink_save, effort_report,
    sleep_journal_auto, sleep_journal_dismiss, sleep_journal_factors, sleep_journal_list,
    sleep_journal_prompt, sleep_journal_save, sleep_journal_snooze, sleep_need, state_mode_set,
};
use commands::{
    get_sleep_months, get_sleep_stage_strips, get_workout_months, get_workout_route_shapes,
};
use commands::{strength_action_save, strength_overview};
use commands::{
    strength_log_day, strength_log_delete, strength_log_save, strength_picker,
    strength_template_delete, strength_template_save, strength_templates,
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};
use zeppbridge_core::models::RawPayloadCompaction;
use zeppbridge_core::storage::write_lock::{self, WritePurpose};

static EXIT_GATE: exit_gate::ExitGate = exit_gate::ExitGate::new();
// Retain the write barrier until process termination, including the gap between
// the waiter's success and the event loop processing its final exit request.
static EXIT_WRITE_GUARD: std::sync::Mutex<Option<write_lock::ExclusiveWriteGuard>> =
    std::sync::Mutex::new(None);
struct ExitDataDir(std::path::PathBuf);

/// 后端（AppState）是否已经就绪。
///
/// `AppState::new` 里要给大库做迁移前整库快照，几百 MB 的库要好几秒；
/// 这些活挪到 `app-init` 工作线程之后，事件循环先把窗口画出来。前端
/// 每个 `invoke` 都先过 `whenBackendReady` 这道门（先监听 `app://ready`，
/// 再问一次本命令，见 `src/lib/bridge/tauri.ts`），所以除它以外
/// 不需要再有命令侧的自检。
static APP_READY: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn app_is_ready() -> bool {
    APP_READY.load(Ordering::SeqCst)
}

/// `tauri.conf.json` 里 `minWidth` / `minHeight` 的那两个数。
///
/// 算出来的初始尺寸不能低于它们：低于了窗口会小到点不着，而 Tauri 只在用户
/// 拖动时才强制最小尺寸，`set_size` 传什么就是什么。
const MIN_WINDOW_WIDTH: f64 = 520.0;
const MIN_WINDOW_HEIGHT: f64 = 560.0;
const WINDOW_VERTICAL_INSET: f64 = 32.0;

/// 主窗口的初始尺寸，按显示器工作区算。
///
/// 这段以前是内联在 `setup()` 里的三行算术，**没有任何下限**：
///
/// ```text
/// let work_w = (work.size.width as f64 / scale) - 24.0;
/// let width  = (work_w * 0.88).max(1280.0_f64.min(work_w));
/// ```
///
/// 零工作区会使旧算法算出负数，因此保留输入检查。但用户提供的日志没有
/// 记录到这一分支，不能把它当作该用户打不开窗口的已确认原因。
///
/// 返回 `None` 表示这台显示器的信息不可信，那就一个字都别改，让
/// `tauri.conf.json` 里的 1280x800 原样生效。
fn main_window_size(work_width: u32, work_height: u32, scale: f64) -> Option<(f64, f64)> {
    if work_width == 0 || work_height == 0 || !scale.is_finite() || scale <= 0.0 {
        return None;
    }
    let work_w = (f64::from(work_width) / scale) - 24.0;
    let work_h = (f64::from(work_height) / scale) - WINDOW_VERTICAL_INSET;
    if !work_w.is_finite() || !work_h.is_finite() || work_w <= 0.0 || work_h <= 0.0 {
        return None;
    }
    let width = (work_w * 0.88).max(1280.0_f64.min(work_w));
    let height = (work_h * 0.88).max(800.0_f64.min(work_h));
    Some((width.max(MIN_WINDOW_WIDTH), height.max(MIN_WINDOW_HEIGHT)))
}

// 托盘文案表在 `tray_i18n.rs`（S6 的十语言表）：本文件只留调用点。
// `tray_i18n::tray_labels` 自己归一语言码，`pt-BR`/`de-AT`/env 形参都收。

/// 托盘图标的 id：退出时要按它提前拆掉托盘（见 [`release_windowing_before_loop_ends`]）。
const TRAY_ID: &str = "main";

/// 返回这次退出是否放行（没有被 `prevent_exit` 拦下）。
fn handle_exit_requested(app: &AppHandle, code: Option<i32>, api: &tauri::ExitRequestApi) -> bool {
    match EXIT_GATE.request() {
        exit_gate::ExitAction::Allow => return true,
        exit_gate::ExitAction::KeepWaiting => {
            api.prevent_exit();
            return false;
        }
        exit_gate::ExitAction::CheckWriters => {}
    }
    let Some(data_dir) = app.try_state::<ExitDataDir>().map(|dir| dir.0.clone()) else {
        EXIT_GATE.writers_finished();
        return true;
    };
    match write_lock::try_acquire(&data_dir, WritePurpose::Metadata) {
        Ok(guard) => {
            *EXIT_WRITE_GUARD.lock().unwrap_or_else(|p| p.into_inner()) = Some(guard);
            EXIT_GATE.writers_finished();
            true
        }
        Err(write_lock::WriteLockError::Busy { .. }) => {
            api.prevent_exit();
            // 重放/压缩在批边界上看到这面旗就收手，写锁尽快交还——退出
            // 等待线程不用干等整个维护窗口（大库上能到分钟级）。
            storage::request_background_write_abort();
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(sync) = state.sync.try_read() {
                    if let Some(manager) = sync.as_ref() {
                        manager.request_cancel();
                    }
                }
            }
            let app = app.clone();
            let spawned = std::thread::Builder::new()
                .name("exit-writer-wait".into())
                .spawn(move || {
                    match write_lock::acquire_with_timeout(
                        &data_dir,
                        WritePurpose::Metadata,
                        Duration::from_secs(300),
                    ) {
                        Ok(guard) => {
                            *EXIT_WRITE_GUARD.lock().unwrap_or_else(|p| p.into_inner()) =
                                Some(guard);
                            EXIT_GATE.writers_finished();
                            diagnostics::log("退出：写入已结束，继续退出");
                            app.exit(code.unwrap_or(0));
                        }
                        Err(error) => {
                            diagnostics::log(&format!(
                                "退出已取消，等待写入结束失败，可重试：{error}"
                            ));
                            EXIT_GATE.retry_later();
                        }
                    }
                });
            if let Err(error) = spawned {
                diagnostics::log(&format!("退出已取消，无法启动等待线程：{error}"));
                EXIT_GATE.retry_later();
            }
            false
        }
        Err(error) => {
            api.prevent_exit();
            EXIT_GATE.retry_later();
            diagnostics::log(&format!("退出时无法检查写锁: {error}"));
            false
        }
    }
}

/// 确定退出时，趁事件循环还活着先拆托盘、隐藏窗口。
///
/// Tauri 在 `RunEvent::Exit` 之后才做这两步（`cleanup_before_exit`），那时 Windows 上 tao 的
/// 事件循环已经是 Destroyed；拆托盘、隐藏窗口会同步回调窗口过程，tao 就 panic
/// 「cannot move state from Destroyed」，每次退出日志里都多一行崩溃。提前做掉之后，
/// 到 Exit 时托盘已经不在、窗口已经隐藏（隐藏已隐藏的窗口不再发消息），那一步无事可做。
fn release_windowing_before_loop_ends(app: &AppHandle) {
    drop(app.remove_tray_by_id(TRAY_ID));
    for window in app.webview_windows().values() {
        let _ = window.hide();
    }
}

/// 托盘建好之后还要能改文案：用户在设置里换语言，托盘不该还留在旧语言上。
struct TrayMenuItems {
    show: MenuItem<tauri::Wry>,
    sync: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

/// 系统的界面语言码，形如 `zh-CN` / `de_DE.UTF-8`。取不到返回 `None`。
///
/// 只在前端还没告诉我们语言之前用一次（托盘首建）。`tray_i18n::system_tray_labels`
/// 负责归一与回落，这里把原始语言码原样交出去。
fn system_ui_locale() -> Option<String> {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG", "LANGUAGE"] {
        if let Some(value) = std::env::var_os(key) {
            let value = value.to_string_lossy();
            // `LANGUAGE` 可以是 `zh_CN:en` 这样的偏好列表，只取首项；
            // 其余变量没有冒号，split 是无害的恒等操作。
            let first = value.split(':').next().unwrap_or_default().trim();
            if !first.is_empty() {
                return Some(first.to_string());
            }
        }
    }
    #[cfg(windows)]
    {
        // Windows 不设这些环境变量，问系统要用户的界面语言。
        //
        // 这里曾经派生一个 `powershell -NoProfile -Command "(Get-Culture).Name"`
        // 进程。它在启动路径上，而 PowerShell 的冷启动在装了杀软或组策略受限
        // 的机器上要 0.5~2 秒——主界面就干等这么久，且这段等待没有任何界面
        // 反馈。`GetUserDefaultLocaleName` 是同一件事的原生写法，微秒级。
        if let Some(name) = windows_ui_locale() {
            return Some(name);
        }
    }
    None
}

/// 用户的界面语言，形如 `zh-CN` / `en-US`。取不到就返回 `None`。
#[cfg(windows)]
pub(crate) fn windows_ui_locale() -> Option<String> {
    use windows_sys::Win32::Globalization::GetUserDefaultLocaleName;

    // `LOCALE_NAME_MAX_LENGTH`（winnls.h，85 个 wchar，含结尾 NUL）。
    // windows-sys 没有导出这个常量，所以在这里写明出处而不是随手取个数。
    const LOCALE_NAME_MAX_LENGTH: usize = 85;

    let mut buffer = [0u16; LOCALE_NAME_MAX_LENGTH];
    // 返回值是写进去的字符数，**含**结尾的 NUL；0 表示失败。
    let written = unsafe { GetUserDefaultLocaleName(buffer.as_mut_ptr(), buffer.len() as i32) };
    if written <= 1 {
        return None;
    }
    Some(String::from_utf16_lossy(&buffer[..(written - 1) as usize]))
}

/// 前端确定界面语言后校正托盘文案。
#[tauri::command]
fn set_tray_locale(app: AppHandle, locale: String) -> std::result::Result<(), ipc_error::AppError> {
    let Some(items) = app.try_state::<TrayMenuItems>() else {
        return Ok(());
    };
    let labels = tray_i18n::tray_labels(&locale);
    let _ = items.show.set_text(labels.show);
    let _ = items.sync.set_text(labels.sync);
    let _ = items.quit.set_text(labels.quit);
    Ok(())
}

/// 整库重放和压缩是一次性的后台活：把这条线程的优先级调低一档，界面和前台程序先用 CPU。
/// 只影响调度的先后，不影响结果。
fn lower_thread_priority() {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
        };
        // SAFETY: 伪句柄只指当前线程，不用关；失败就维持原来的优先级。
        unsafe {
            SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 便携版刚换完 exe、由旧进程拉起来的这一次：先等旧进程退干净，再初始化单实例——
    // 不然单实例会把这次启动并进还没退出的旧进程，新版本一闪就没了。平常启动只顺手
    // 清掉上一次更新留下的 `*.old`（updates/portable.rs）。
    #[cfg(feature = "github-updater")]
    if let Ok(exe) = std::env::current_exe() {
        if std::env::args().any(|arg| arg == updates::portable::AFTER_UPDATE_ARG) {
            updates::portable::wait_for_previous(&exe, std::time::Duration::from_secs(20));
        }
        updates::portable::sweep(&exe);
    }

    // 「换个账号从头开始」排队的改名必须抢在日志、WebView、数据库打开数据目录之前
    // （commands/auth.rs::start_fresh_library）。
    if let Ok(data_dir) = paths::resolve_data_dir() {
        let moved = paths::apply_pending_fresh_start(&data_dir);
        if !matches!(moved, Ok(None)) {
            diagnostics::init(Some(&data_dir));
            match moved {
                Ok(Some(aside)) => {
                    diagnostics::log(&format!("从头开始：旧数据已挪到 {}", aside.display()))
                }
                Err(error) => diagnostics::log(&format!(
                    "从头开始：数据文件夹没能挪开（{error}），下次启动再试"
                )),
                Ok(None) => {}
            }
        }
    }

    // WebView2 的用户数据目录必须在 `Builder` 之前定下来：环境变量是
    // WebView2 初始化时读的，`setup()` 里再设已经晚了。
    //
    // 只有目录**真的建出来了**才设这个变量。以前这里是
    // `let _ = std::fs::create_dir_all(...)` 之后无条件 `set_var`：受控文件夹
    // 访问、杀软的目录保护、OneDrive 占用都会让创建失败，而变量照设不误，
    // 于是 WebView2 拿到一个用不了的路径、初始化失败——窗口和托盘都在，
    // 里面一片空白。指向坏路径比不指向差：不设的话 WebView2 走系统默认目录，
    // 至少还能开。
    #[cfg(target_os = "windows")]
    {
        let resolved = paths::resolve_data_dir();
        // 日志要先装起来，否则下面这几条 `log` 全部落空——而它们正是
        // 「窗口一片空白」这一类问题唯一能拿到的证据。`init` 是幂等的。
        diagnostics::init(resolved.as_deref().ok());
        match resolved {
            Ok(data_dir) => {
                let webview_dir = paths::webview_user_data_dir(&data_dir);
                match std::fs::create_dir_all(&webview_dir) {
                    Ok(()) => std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &webview_dir),
                    Err(error) => diagnostics::log(&format!(
                        "WebView2 数据目录 {} 建不出来（{error}），改用系统默认目录",
                        webview_dir.display()
                    )),
                }
            }
            Err(error) => {
                diagnostics::log(&format!("数据目录解析失败（{error}），稍后由启动流程报错"));
            }
        }
    }
    // Record the selected Linux graphics policy before creating GTK/WebKit.
    // Previously configure() ran before log initialization, losing this line in
    // release builds precisely when it was needed to diagnose rendering issues.
    #[cfg(target_os = "linux")]
    let rendering_script = {
        let resolved = paths::resolve_data_dir();
        diagnostics::init(resolved.as_deref().ok());
        linux_rendering::configure()
    };
    #[cfg(not(target_os = "linux"))]
    let rendering_script = "";
    diagnostics::install_panic_hook();
    diagnostics::install_tracing();
    // 要留在后台的启动，窗口从一开始就不显示：先显示再藏会闪一下，还会抢走用户正在用的焦点。
    let start_place = paths::resolve_data_dir().map_or(main_window::Place::Visible, |data_dir| {
        #[cfg(feature = "github-updater")]
        let updated = updates::urgent::take_place(&data_dir);
        #[cfg(not(feature = "github-updater"))]
        let updated = main_window::Place::Visible;
        if updated == main_window::Place::Visible && commands::start_in_tray(&data_dir) {
            main_window::Place::Tray
        } else {
            updated
        }
    });
    let mut context = tauri::generate_context!();
    if start_place != main_window::Place::Visible {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
        }
    }
    diagnostics::log("Startup: building Tauri runtime");
    let builder = tauri::Builder::default()
        .append_invoke_initialization_script(rendering_script)
        .manage(main_window::MainWindowState::default())
        .manage(auto_sync::AutoSyncAlarm::default())
        // Single-instance must be registered first so a second launch never
        // reaches tray setup and creates a duplicate icon.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            main_window::request_show(app, "second-instance");
        }));
    // 紧跟在单实例后面：上次下好、退出时没来得及装的新版本在这里补装，窗口和数据库都还没打开。
    #[cfg(feature = "github-updater")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("update-at-start")
            .setup(|app, _| {
                updates::on_exit::install_at_start(app);
                Ok(())
            })
            .build(),
    );
    let builder = builder
        // Main-window AI handoff links call the opener API explicitly.  Do
        // not inject its `_blank` click interceptor into the Zepp login
        // webview: OAuth must stay inside the cookie-polling login session.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![commands::AUTOSTART_ARG]),
        ))
        .on_window_event(main_window::on_window_event)
        .on_page_load(|webview, payload| {
            if webview.label() == "main" {
                // Do not log URLs: the login webview can contain OAuth credentials.
                diagnostics::log(&format!("Main webview page load: {:?}", payload.event()));
            }
        })
        .setup(|app| {
            diagnostics::log("Startup: entered application setup");
            // 这三步以前都是光秃的 `?`。任一步失败，`setup` 返回 Err，
            // 进程就没了——而 Windows 上既没有终端也没有日志，用户只能看到
            // 通知区里一个点不动的死图标。现在每一条都会写日志、弹对话框，
            // 把具体路径和系统错误摆给用户。见 `diagnostics.rs`。
            let data_dir = match paths::resolve_data_dir() {
                Ok(dir) => {
                    diagnostics::init(Some(&dir));
                    dir
                }
                Err(error) => {
                    diagnostics::init(None);
                    return Err(diagnostics::fatal_startup("无法使用数据文件夹", error).into());
                }
            };
            // Available before the slow initializer publishes AppState, so a
            // quit during migration/restoration still waits for its writer.
            app.manage(ExitDataDir(data_dir.clone()));
            // 本机还有没有第二个库。有的话，用户看到的会是「我的数据不见了」，
            // 而真相是这次解析到了另一个目录（NSIS 装在 %LOCALAPPDATA%、MSI 装在
            // Program Files，两者的落点不同）。只记录，不搬动——见
            // `paths::other_libraries_on_this_machine` 的注释。
            for other in paths::other_libraries_on_this_machine(&data_dir) {
                diagnostics::log(&format!(
                    "注意：{} 里也有一个 zepp.db，本次用的是 {}。要固定用哪一个，请设 {}",
                    other.display(),
                    data_dir.display(),
                    paths::DATA_DIR_ENV
                ));
            }
            let webview_dir = paths::webview_user_data_dir(&data_dir);
            if let Err(error) = std::fs::create_dir_all(&webview_dir) {
                return Err(diagnostics::fatal_startup(
                    &format!("无法创建 WebView 数据目录 {}", webview_dir.display()),
                    error,
                )
                .into());
            }
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &webview_dir);

            // 剩下的初始化可能很慢：排队中的恢复要复制整库，`AppState::new`
            // 在 schema 迁移前还会给整库做一次快照——几百 MB 的库要好几秒，
            // 而这几秒以前全部发生在 setup() 里。setup 跑在事件泵所在的线程
            // 上，它不返回，webview 的资源请求就出不去，窗口就一直是一块
            // 没有任何说明的黑屏（21:42 那次首启实测 5 秒+）。
            //
            // 现在挪到工作线程：setup 立刻返回，事件循环和页面先起来，
            // 前端显示「正在准备本地数据」。就绪后广播 `app://ready`，
            // 前端 invoke 门（`src/lib/bridge/tauri.ts::whenBackendReady`）
            // 放行，真正的查询才开始。
            let app_handle = app.handle().clone();
            let init_data_dir = data_dir.clone();
            let init_spawned =
                std::thread::Builder::new()
                    .name("app-init".into())
                    .spawn(move || {
                        if EXIT_GATE.is_exiting() {
                            return;
                        }
                        let stage_started = std::time::Instant::now();
                        // 排队中的恢复要在 AppState 建立之前执行：那之后桌面命令、
                        // 同步线程和本机 API 就各自持有连接，再换文件必然打架。
                        let restore_notice =
                            zeppbridge_core::storage::backup::apply_pending_restore(&init_data_dir)
                                .map(|outcome| outcome.message);
                        if stage_started.elapsed() >= Duration::from_secs(1) {
                            diagnostics::log(&format!(
                                "Startup: pending restore applied in {:.1}s",
                                stage_started.elapsed().as_secs_f64()
                            ));
                        }
                        let stage_started = std::time::Instant::now();
                        let state = match AppState::new(init_data_dir.clone()) {
                            Ok(state) => state,
                            Err(error) => {
                                // 窗口这时已经画出来了，但后端起不来，应用照样
                                // 没法用——同一条 fatal 路径：写 startup-error.log、
                                // 弹原生框，然后退出。
                                let _ = diagnostics::fatal_startup(
                                    &format!(
                                        "无法打开本机数据库 {}",
                                        init_data_dir.join("zepp.db").display()
                                    ),
                                    error,
                                );
                                app_handle.exit(1);
                                return;
                            }
                        };
                        diagnostics::log(&format!(
                            "Startup: database and application state ready in {:.1}s",
                            stage_started.elapsed().as_secs_f64()
                        ));
                        if EXIT_GATE.is_exiting() {
                            return;
                        }
                        if let Some(notice) = restore_notice {
                            state.push_startup_warning(notice);
                        }
                        // 本机 API 首次安装默认关闭；`restore` 只恢复用户明确保存过
                        // 的启用状态。端口占用只让 API 进入错误态，不阻止桌面应用启动。
                        let local_api = std::sync::Arc::new(
                            zeppbridge_core::local_api::LocalApiController::new(
                                init_data_dir.clone(),
                            ),
                        );
                        if let Some(error) = local_api.restore().error {
                            diagnostics::log(&error);
                        }
                        app_handle.manage(local_api::LocalApi(local_api.clone()));
                        app_handle.manage(state);
                        // 重放的旗也要在广播「就绪」之前举起：以前要等后台线程开起来、
                        // 数完一遍报文才举，启动后的第一次自动同步可能抢在它前面开跑，
                        // 联网抓到一半撞上重放的写入、白抓一趟。
                        let replay_db = storage::Database::open_without_migration(
                            init_data_dir.join("zepp.db"),
                        )
                        .ok();
                        let replay_plan = replay_db
                            .as_ref()
                            .and_then(|db| db.pending_replay_plan().ok().flatten());
                        // 为什么要重放记一笔：整库重放要一分多钟、期间同步让路，用户只会觉得「点同步没反应」。
                        // 修订号没变还要重放，就是有报文没盖章——记下条数，下次能查到是谁漏了（10-13）。
                        if let (Some(db), Some(plan)) = (replay_db.as_ref(), replay_plan.as_ref()) {
                            diagnostics::log(&format!(
                                "Startup: replay planned (stored={}, target={}, raw_records={}, unstamped={})",
                                plan.stored_revision.as_deref().unwrap_or("none"),
                                plan.target_revision,
                                plan.raw_records,
                                db.unstamped_raw_count()
                                    .map(|count| count.to_string())
                                    .unwrap_or_else(|_| "?".into()),
                            ));
                        }
                        let replay_flag = replay_plan.map(|_| storage::ReplayGuard::enter());
                        // 先立旗再广播：前端先注册监听、再问一次 `app_is_ready`，
                        // 顺序不能反——反过来就有一个「事件已发、旗还没立」
                        // 的窗口期，那一页会等到 60 秒超时。
                        APP_READY.store(true, Ordering::SeqCst);
                        let _ = app_handle.emit("app://ready", ());

                        // 解析器修订号变化后，后台一次性重放本地原始报文以纠正派生
                        // 数据（运动类型、睡眠阶段等）。独立连接 + 后台线程，不阻塞
                        // 窗口创建。
                        //
                        // 重放之后顺带把存量原始报文压掉。这两件事都要拿写锁，串在
                        // 同一个线程里，省得互相抢；也都不能挡住窗口创建。
                        let compaction_handle = app_handle.clone();
                        let compaction_data_dir = init_data_dir.clone();
                        if replay_flag.is_some() {
                            // 重放在 core 里跑，不认识 Tauri：另起一个轻线程隔一会儿报一次进度。
                            let progress_handle = app_handle.clone();
                            std::thread::spawn(move || {
                                while storage::replay_in_progress() && !EXIT_GATE.is_exiting() {
                                    let _ = progress_handle
                                        .emit("replay://progress", storage::replay_percent());
                                    std::thread::sleep(std::time::Duration::from_millis(1500));
                                }
                            });
                        }
                        std::thread::spawn(move || {
                            if EXIT_GATE.is_exiting() {
                                return;
                            }
                            lower_thread_priority();
                            let Some(db) = replay_db else {
                                return;
                            };
                            // 写锁按批拿、批间放开（reprocess_raw_records_if_needed_batched）：
                            // 十几分钟的整库重放期间，改设置、记生活事件这些短写入照常进得来。
                            if let Some(replay_flag) = replay_flag {
                                match db
                                    .reprocess_raw_records_if_needed_batched(&compaction_data_dir)
                                {
                                    Ok(Some(counts)) => {
                                        let total: i64 = counts.values().sum();
                                        diagnostics::log(&format!(
                                        "normalizer 升级，已重放本地原始报文（{total} 条派生记录）"
                                    ));
                                    }
                                    Ok(None) => {}
                                    Err(error) => {
                                        diagnostics::log(&format!("本地报文重放失败: {error}"))
                                    }
                                }
                                drop(replay_flag);
                                // 重放期间让路的同步在等它：前端收到就马上重试，不再干等一分钟。
                                let _ = compaction_handle.emit("replay://finished", ());
                            }

                            if EXIT_GATE.is_exiting() {
                                return;
                            }

                            // 存量报文压缩：默认开着，装完新版本第一次启动时自己做完。
                            // 原始报文是库里最占地方的东西（JSON 文本，压完只剩五分之一），
                            // 让每个人手动去高级设置里点一下，等于绝大多数人永远不会压。
                            //
                            // 界面通过 `compaction_in_progress()` 显示「正在压缩」，压完
                            // 自己消失；这期间同步会像遇到重放一样让路并自动重试。
                            match db.pending_raw_payload_count() {
                                Ok(0) | Err(_) => {}
                                Ok(pending) => {
                                    let _compaction_flag = storage::CompactionGuard::enter();
                                    let _ = compaction_handle.emit("compaction://started", pending);
                                    // `let _write_guard = acquire_with_timeout(...)` 是把
                                    // 整个 `Result` 绑给了变量：30 秒等不到锁时返回的
                                    // `Err` 同样是个值，于是压缩照跑不误，写锁形同虚设。
                                    // 必须匹配出 `Ok` 才算真的拿到了。
                                    let Ok(_write_guard) =
                                        storage::write_lock::acquire_with_timeout(
                                            &compaction_data_dir,
                                            storage::write_lock::WritePurpose::Compaction,
                                            std::time::Duration::from_secs(30),
                                        )
                                    else {
                                        diagnostics::log("跳过本次报文压缩，没能拿到写锁");
                                        let _ = compaction_handle.emit(
                                            "compaction://finished",
                                            RawPayloadCompaction::default(),
                                        );
                                        return;
                                    };
                                    match db.compact_raw_payloads() {
                                        Ok(report) => {
                                            diagnostics::log(&format!(
                                                "已压缩历史报文 {} 条，{} → {} 字节",
                                                report.compacted,
                                                report.bytes_before,
                                                report.bytes_after
                                            ));
                                            let _ = compaction_handle
                                                .emit("compaction://finished", report);
                                        }
                                        Err(error) => {
                                            diagnostics::log(&format!("历史报文压缩失败: {error}"));
                                            let _ = compaction_handle.emit(
                                                "compaction://finished",
                                                RawPayloadCompaction::default(),
                                            );
                                        }
                                    }
                                }
                            }
                        });
                    });
            if let Err(error) = init_spawned {
                // 初始化线程都派生不出去的话，前端会永远停在「正在准备」。
                return Err(diagnostics::fatal_startup("无法启动初始化线程", error).into());
            }

            main_window::initialize(app.handle());

            // 托盘菜单是原生的，界面那套 i18n 到不了这里，而它又是英文用户
            // 一定会右键点开的东西。托盘在前端加载之前就要建起来，所以先按
            // 系统语言给一份，前端确定语言后再用 `set_tray_locale` 校正。
            let labels = tray_i18n::system_tray_labels(&system_ui_locale().unwrap_or_default());
            let show = MenuItem::with_id(app, "show", labels.show, true, None::<&str>)?;
            let sync = MenuItem::with_id(app, "sync", labels.sync, true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", labels.quit, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &sync, &quit])?;
            app.manage(TrayMenuItems {
                show: show.clone(),
                sync: sync.clone(),
                quit: quit.clone(),
            });
            let mut tray = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("ZeppBridge")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => main_window::request_show(app, "tray-menu"),
                    "sync" => {
                        let _ = app.emit("tray://sync", ());
                    }
                    "quit" => {
                        diagnostics::log("退出：托盘菜单「退出」");
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left,
                        button_state: tauri::tray::MouseButtonState::Up,
                        ..
                    } = event
                    {
                        main_window::request_show(tray.app_handle(), "tray-click");
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }

            // 托盘建不起来不该让整个应用起不来。
            //
            // Linux 上的托盘图标由桌面环境提供：Tauri 走 libayatana-appindicator3，
            // 而 GNOME 的 Flatpak runtime 里没有这个库，一些发行版的桌面上也没装。
            // 那个 C 库找不到 .so 时是直接 `panic!` 的（见 issue #11 里那份
            // `Failed to load ayatana-appindicator3 or appindicator3 dynamic library`
            // 回溯），所以这里不只要接住 `Err`，还要接住 unwind——否则用户看到的
            // 是「装好了，一启动就崩」，而真正缺的只是一个装饰性的图标。
            let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| tray.build(app)));
            match built {
                Ok(Ok(_)) => {
                    app.state::<main_window::MainWindowState>()
                        .set_tray_present();
                    diagnostics::log("Startup: tray ready");
                }
                Ok(Err(error)) => {
                    diagnostics::log(&format!(
                        "托盘图标创建失败，程序继续运行（关闭窗口将直接退出）: {error}"
                    ));
                }
                Err(_) => {
                    diagnostics::log(
                        "托盘图标创建时崩溃，程序继续运行（关闭窗口将直接退出）。
                         Linux 上这通常是缺少 libayatana-appindicator3：
                         Debian/Ubuntu: sudo apt install libayatana-appindicator3-1
                         Fedora: sudo dnf install libayatana-appindicator3
                         openSUSE: sudo zypper install libayatana-appindicator3-1",
                    );
                }
            }
            app.state::<main_window::MainWindowState>().set_ready();
            #[cfg(feature = "github-updater")]
            {
                updates::silent::spawn_periodic_recheck(app.handle().clone());
                updates::urgent::spawn(app.handle().clone());
            }
            auto_sync::spawn(app.handle().clone());
            diagnostics::log("Startup: application setup complete");
            Ok(())
        });
    #[cfg(feature = "github-updater")]
    let builder = builder
        .manage(updates::SilentUpdater::default())
        .plugin(tauri_plugin_updater::Builder::new().build());
    let app = builder
        .invoke_handler(tauri::generate_handler![
            app_is_ready,
            auto_sync::set_auto_sync_prefs,
            autostart_state,
            set_autostart,
            system_region_locale,
            list_life_events,
            save_life_event,
            delete_life_event,
            verify_auth,
            clear_auth,
            start_fresh_library,
            manual_auth,
            start_official_login,
            cancel_official_login,
            check_official_login_now,
            get_official_status,
            recover_official_credentials,
            disconnect_official,
            start_web_login,
            cancel_web_login,
            get_login_status,
            recover_advanced_credentials,
            start_history_sync,
            start_incremental_sync,
            cancel_sync,
            probe_data_capabilities,
            get_app_status,
            get_capability_overview,
            get_health_overview,
            get_heart_rate_series,
            get_stress_series,
            get_metric_baselines,
            metric_exclusions,
            set_metric_excluded,
            get_metric_series,
            get_hourly_steps,
            get_training_balance,
            get_heart_rate_zones,
            set_heart_rate_zone_preference,
            get_recent_sleep,
            get_recent_workouts,
            get_sleep_page,
            get_workout_page,
            get_daily_heart_rate_extremes,
            get_sleep_detail,
            get_sleep_nap_stages,
            get_night_tracks,
            get_workout_detail,
            get_workout_series,
            get_workout_course_history,
            get_strength_catalog,
            get_device_profile,
            get_device_profiles,
            submit_diagnostic_report,
            letters_state,
            letters_send_reply,
            workout_structure_sample,
            letters_sync,
            data_letters_state,
            data_letters_mail_status,
            import_workouts,
            import_batches,
            undo_import_batch,
            workout_import_sources,
            xunji_state,
            xunji_save_key,
            xunji_forget_key,
            import_xunji,
            body_weigh_ins,
            body_entry_add,
            body_entry_delete,
            body_weigh_in_hide,
            body_weigh_in_restore,
            food_barcode_lookup,
            food_day,
            food_delete,
            food_favorite_delete,
            food_favorite_save,
            food_handoff_copy,
            food_known_barcode,
            food_photo,
            food_quick_list,
            food_save,
            food_set_hidden,
            food_undo_batch,
            food_update,
            export_my_records,
            get_transfer_summary,
            export_transfer,
            inspect_transfer,
            stage_transfer,
            restart_for_restore,
            get_workout_fit_override,
            import_workout_fit,
            remove_workout_fit,
            get_workout_fit_sets,
            set_workout_fit_sets,
            trim_workout,
            remove_workout_trim,
            set_sleep_hidden,
            list_hidden_sleep,
            list_sleep_versions,
            choose_sleep_version,
            set_workout_type_override,
            edit_workouts,
            undo_workout_edit,
            get_hidden_workout_page,
            get_workout_type_options,
            get_unknown_workout_codes,
            set_workout_code_label,
            set_device_hidden,
            set_device_model_override,
            get_data_health,
            run_database_integrity_check,
            get_workout_insight,
            get_weekly_report,
            reprocess_local_data,
            save_csv_export,
            save_workout_splits_csv,
            save_fit_export,
            save_fit_archive,
            copy_workout_gpx,
            prepare_ai_handoff,
            ai_task_day_strip,
            ai_exchange_list,
            ai_exchange_rename,
            ai_exchange_delete,
            ai_profile_save,
            training_plan_adherence,
            training_plan_update_draft,
            training_plan_history,
            workout_feedback_prompt,
            workout_feedback_get,
            workout_feedback_save,
            workout_feedback_dismiss,
            workout_feedback_snooze,
            workout_feedback_toast_due,
            workout_feedback_toast_show,
            workout_feedback_adjusted,
            daily_log,
            drink_save,
            drink_delete,
            day_note_save,
            daily_settings_save,
            state_mode_set,
            deviation_status,
            deviation_feedback,
            cycle_day_set,
            cycle_log,
            day_links,
            effort_report,
            sleep_need,
            sleep_journal_prompt,
            sleep_journal_list,
            sleep_journal_auto,
            sleep_journal_save,
            sleep_journal_dismiss,
            sleep_journal_snooze,
            sleep_journal_factors,
            coach_notes_list,
            coach_note_add,
            coach_note_decide,
            coach_note_edit,
            coach_note_delete,
            coach_notes_export,
            shoes_overview,
            shoe_save,
            shoe_delete,
            workout_feel_get,
            workout_feel_save,
            injuries_list,
            injury_save,
            injury_delete,
            races_list,
            race_save,
            race_delete,
            personal_records,
            annual_rings,
            year_recap,
            rings_save_image,
            ai_task_list,
            ai_task_get,
            ai_task_save,
            ai_task_delete,
            ai_task_delete_many,
            ai_task_restore,
            ai_task_set_pinned,
            ai_prompt_versions,
            ai_prompt_export,
            ai_prompt_import,
            card_collection_get,
            card_collection_set,
            ai_template_list,
            ai_template_save,
            ai_template_delete,
            ai_task_preview,
            ai_task_prepare,
            ai_task_attachment_stat,
            ai_handoff_copy_file,
            ai_handoff_autopaste,
            ai_handoff_cancel,
            tour_progress,
            update_notice_seen,
            set_user_prefs,
            get_user_prefs,
            get_storage_estimate,
            cleanup_old_data,
            compact_raw_payloads,
            open_data_folder,
            open_external_url,
            #[cfg(feature = "github-updater")]
            updates::silent::update_start,
            #[cfg(feature = "github-updater")]
            updates::silent::update_view,
            #[cfg(feature = "github-updater")]
            updates::silent::update_set_auto,
            #[cfg(feature = "github-updater")]
            updates::silent::update_apply,
            list_backups,
            create_manual_backup,
            verify_backup,
            set_backup_pinned,
            get_restore_preview,
            stage_restore,
            get_pending_restore,
            cancel_pending_restore,
            start_history_backfill,
            get_workout_detail_coverage,
            start_workout_detail_backfill,
            refetch_workout,
            write_back_workout,
            get_coverage_ledger,
            reset_coverage_ledger,
            retry_failed_backfill_chunks,
            training_plan_state,
            training_plan_save_draft,
            training_plan_preview,
            training_plan_discard,
            training_plan_set_ai_publish,
            training_plan_publish,
            get_mcp_sidecar,
            cloud_companion_state,
            cloud_companion_save_config,
            cloud_companion_upload,
            cloud_companion_setup,
            cloud_companion_open,
            push_state,
            push_save,
            push_set_enabled,
            push_import_companion,
            push_run,
            push_remove,
            mcp_writes_list,
            mcp_write_undo,
            set_mcp_task_only,
            save_mcp_bundle,
            set_tray_locale,
            local_api::get_local_api_status,
            local_api::set_local_api_enabled,
            local_api::reveal_local_api_token,
            local_api::rotate_local_api_token,
            suggestion_cards,
            strength_overview,
            strength_action_save,
            strength_picker,
            strength_log_day,
            strength_log_save,
            strength_log_delete,
            strength_templates,
            strength_template_save,
            strength_template_delete,
            body_age_overview,
            body_age_save_settings,
            blood_test_save,
            blood_test_delete,
            card_hand_facts,
            card_hand_lines,
            get_workout_months,
            get_sleep_months,
            get_workout_route_shapes,
            get_sleep_stage_strips,
        ])
        .build(context);
    match app {
        Ok(app) => app.run(move |app, event| match event {
            tauri::RunEvent::Ready => {
                diagnostics::log("Startup: event loop ready");
                main_window::open_at_startup(app, start_place);
            }
            // 退出的每一条路都留一行日志（#143）：tao 在事件循环结束后才 panic，日志里只看得到
            // panic，看不到是谁让它退出的。`code` 为空 = 最后一个窗口关了 / 系统要求退出；
            // 有值 = 代码里调了 `exit`（托盘「退出」、更新换包前会先各记一行）。
            tauri::RunEvent::ExitRequested { code, api, .. } => {
                diagnostics::log(&format!("退出：收到退出请求（code {code:?}）"));
                if handle_exit_requested(app, code, &api) {
                    #[cfg(feature = "github-updater")]
                    updates::on_exit::note_exit_code(code);
                    release_windowing_before_loop_ends(app);
                }
            }
            tauri::RunEvent::Exit => {
                if let Some(api) = app.try_state::<local_api::LocalApi>() {
                    api.0.shutdown();
                }
                #[cfg(feature = "github-updater")]
                updates::on_exit::install_at_exit(app);
                diagnostics::log("退出：事件循环结束");
            }
            _ => {}
        }),
        Err(error) => {
            // Builder/plugin failures otherwise disappear in Windows releases.
            // Configured-window failures inside run() are logged by the panic hook.
            let _ = diagnostics::fatal_startup("Tauri initialization failed", error);
        }
    }
}

#[cfg(all(test, windows))]
mod locale_tests {
    /// 原生取语言这条路必须真的能走通。
    ///
    /// 换掉 `powershell (Get-Culture).Name` 的意义在于不再派生进程，但只要
    /// 缓冲区长度或返回值语义写错，它就会安静地退回 `None`，界面语言判断跟着
    /// 一起错——而这不会让任何构建变红。所以在 CI 的 Windows runner 上跑一次。
    #[test]
    fn the_native_call_returns_a_locale_shaped_name() {
        let name = super::windows_ui_locale().expect("Windows 上必须能取到界面语言");
        assert!(
            name.len() >= 2 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "取回来的不像一个语言标记：{name:?}"
        );
        assert!(!name.contains('\0'), "结尾的 NUL 没有去掉：{name:?}");
    }
}

#[cfg(test)]
mod window_size_tests {
    use super::{main_window_size, MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH};

    /// 一台正常的 1080p 显示器，尺寸落在工作区里面。
    #[test]
    fn a_normal_monitor_gets_a_window_that_fits_inside_it() {
        let (width, height) = main_window_size(1920, 1040, 1.0).expect("正常显示器要给出尺寸");
        assert!(width <= 1920.0 - 24.0, "宽度不能超出工作区：{width}");
        assert!(height <= 1040.0 - 32.0, "高度不能超出工作区：{height}");
        assert!(width >= MIN_WINDOW_WIDTH && height >= MIN_WINDOW_HEIGHT);
    }

    /// 这条是这次修复的全部理由。
    ///
    /// `current_monitor()` 给出 `0x0` 时，旧代码算出的宽度是 -21.1，
    /// `set_size` 收下一个负数——窗口在、托盘在、点开没有任何反应。
    #[test]
    fn a_zero_sized_work_area_falls_back_to_the_configured_size() {
        assert_eq!(main_window_size(0, 0, 1.0), None);
        assert_eq!(main_window_size(1920, 0, 1.0), None);
        assert_eq!(main_window_size(0, 1040, 1.0), None);
    }

    /// 坏掉的缩放系数同样不能变成一个负数或 NaN。
    #[test]
    fn a_broken_scale_factor_falls_back_to_the_configured_size() {
        assert_eq!(main_window_size(1920, 1040, 0.0), None);
        assert_eq!(main_window_size(1920, 1040, -1.0), None);
        assert_eq!(main_window_size(1920, 1040, f64::NAN), None);
    }

    /// 工作区小到比边距还窄时也不许出负数。
    #[test]
    fn a_work_area_smaller_than_the_margins_falls_back() {
        assert_eq!(main_window_size(20, 20, 1.0), None);
    }

    /// 小屏 / 高 DPI：算出来的值再小也不能低于 `tauri.conf.json` 的最小尺寸，
    /// 否则窗口小到点不着，和「打不开」没有区别。
    #[test]
    fn a_tiny_work_area_never_goes_below_the_configured_minimum() {
        let (width, height) = main_window_size(800, 600, 2.0).expect("这仍然是一台可用的显示器");
        assert!(width >= MIN_WINDOW_WIDTH, "宽度低于最小值：{width}");
        assert!(height >= MIN_WINDOW_HEIGHT, "高度低于最小值：{height}");
    }
}
