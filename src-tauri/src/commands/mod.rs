mod ai_clients;
mod ai_handoff;
mod ai_tasks;
mod auth;
mod backup;
mod body_entries;
mod cloud_companion;
pub(crate) mod credential_recovery;
mod data;
pub use data::{edit_workouts, get_hidden_workout_page, undo_workout_edit};
mod autostart;
mod data_letters;
mod imports;
mod letters;
mod login;
mod mcp_writes;
mod my_records;
mod official;
mod push;
mod status;
mod sync;
mod system;
mod training_plan;
mod transfer;

use crate::ipc_error::AppError;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::sync::Mutex;
use zeppbridge_core::storage::write_lock::{self, WritePurpose};
use zeppbridge_core::storage::Database;

pub(crate) fn join_blocking<T>(result: Result<T, tokio::task::JoinError>) -> Result<T, AppError> {
    result.map_err(|_| AppError::new("err.storage.worker_failed", "后台数据库任务被中断"))
}

/// 短写入最多等别的写者这么久。
///
/// 同步和补拉现在只在落库的那几段拿写锁（毫秒到秒级），等一小会儿就能写上。
/// 以前这里是「一撞上就报错」：自动同步每 15 分钟要占写锁十几秒，那段时间里
/// 改一个设置、改一个运动类型都会被「另一个写入操作正在进行」挡回去。
#[cfg(not(test))]
const QUICK_WRITE_WAIT: Duration = Duration::from_secs(5);
/// 测试里只需要证明「会等、等不到就报忙」，不必真等五秒。
#[cfg(test)]
const QUICK_WRITE_WAIT: Duration = Duration::from_millis(600);

/// 为一次短写入取写锁：拿不到就在异步里隔一会儿再试，不占运行时的工作线程；
/// 等满 [`QUICK_WRITE_WAIT`] 仍拿不到（备份、重放这类长维护），照旧报可重试的忙。
pub(crate) async fn acquire_quick_write(
    data_dir: &Path,
    purpose: WritePurpose,
) -> Result<write_lock::ExclusiveWriteGuard, write_lock::WriteLockError> {
    let deadline = std::time::Instant::now() + QUICK_WRITE_WAIT;
    loop {
        match write_lock::try_acquire(data_dir, purpose) {
            Err(write_lock::WriteLockError::Busy { .. })
                if std::time::Instant::now() < deadline =>
            {
                tokio::time::sleep(Duration::from_millis(120)).await;
            }
            other => return other,
        }
    }
}

pub(crate) async fn with_write<T>(
    data_dir: &Path,
    database: &Mutex<Database>,
    purpose: WritePurpose,
    mutation: impl FnOnce(&Database) -> zeppbridge_core::models::error::Result<T>,
) -> Result<T, AppError> {
    let _write_guard = acquire_quick_write(data_dir, purpose).await?;
    let mut db = database.lock().await;
    // 启动时撞上别人的写锁、只拿到只读连接的话，锁空出来了就换成可写的。
    db.reopen_writable_if_query_only(data_dir.join("zepp.db"))?;
    Ok(mutation(&db)?)
}

/// 保存新凭据之前核对库归属（代码审查 R06）：库已经属于另一个账号就拒绝，
/// 什么也不写；空库或同一个账号就认下。旧通道与官方授权共用这一个入口。
/// 两个 Zepp 账号编号是不是不同的人。任何一边为空都不算对不上——那是还没配置。
///
/// 官方授权和高级数据的 user_id 是同一套编号（2026-10-19 用真实库核对过：
/// 同一账号两边完全相等），可以直接比。
pub(crate) fn accounts_differ(a: &str, b: &str) -> bool {
    let (a, b) = (a.trim(), b.trim());
    !a.is_empty() && !b.is_empty() && a != b
}

pub(crate) async fn claim_library_for_login(
    data_dir: &Path,
    user_id: &str,
) -> Result<(), AppError> {
    let known = zeppbridge_core::storage::configured_accounts(data_dir);
    let user_id = user_id.to_string();
    spawn_independent_write(data_dir.to_path_buf(), WritePurpose::Metadata, move |db| {
        db.claim_library_for_login(&user_id, &known)
    })
    .await
}

pub(crate) async fn spawn_independent_write<T, F>(
    data_dir: PathBuf,
    purpose: WritePurpose,
    work: F,
) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&Database) -> zeppbridge_core::models::error::Result<T> + Send + 'static,
{
    join_blocking(
        tokio::task::spawn_blocking(move || -> Result<T, AppError> {
            let _replay = matches!(purpose, WritePurpose::Reprocess)
                .then(zeppbridge_core::storage::ReplayGuard::enter);
            let _compaction = matches!(purpose, WritePurpose::Compaction)
                .then(zeppbridge_core::storage::CompactionGuard::enter);
            let _write_guard =
                write_lock::acquire_with_timeout(&data_dir, purpose, Duration::from_secs(20))?;
            let db = Database::open_without_migration(data_dir.join("zepp.db"))?;
            work(&db).map_err(AppError::from)
        })
        .await,
    )?
}

/// 闲置的只读连接，按库路径归还复用。
///
/// 只读命令以前全挤在 `AppState::db` 那一把锁后面，启动时概览的十来个查询
/// 只能排队一个一个跑，而且是在异步运行时的线程上跑阻塞的 SQLite。WAL 下读
/// 本来就能并发：现在每个只读命令在阻塞线程池里拿一条自己的只读连接。连接
/// 留几条复用，省掉每次约 2.5 ms 的打开和冷的页缓存。闲置连接不持有任何读
/// 快照，不妨碍检查点和写入。
static READ_POOL: std::sync::Mutex<Vec<(PathBuf, Database)>> = std::sync::Mutex::new(Vec::new());
const READ_POOL_IDLE_MAX: usize = 4;

fn take_read_connection(path: &Path) -> zeppbridge_core::models::error::Result<Database> {
    let pooled = READ_POOL.lock().ok().and_then(|mut pool| {
        let index = pool.iter().position(|(p, _)| p == path)?;
        Some(pool.swap_remove(index).1)
    });
    match pooled {
        Some(db) => Ok(db),
        None => Database::open_read_only(path.to_path_buf()),
    }
}

fn return_read_connection(path: PathBuf, db: Database) {
    if let Ok(mut pool) = READ_POOL.lock() {
        if pool.len() < READ_POOL_IDLE_MAX {
            pool.push((path, db));
        }
    }
}

pub(crate) async fn spawn_independent_read<T, F>(data_dir: PathBuf, work: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&Database) -> zeppbridge_core::models::error::Result<T> + Send + 'static,
{
    join_blocking(
        tokio::task::spawn_blocking(move || {
            let path = data_dir.join("zepp.db");
            let db = take_read_connection(&path)?;
            let result = work(&db);
            // 出错的连接不回池：库被恢复 / 换掉之后，旧连接会一直报同一个错。
            if result.is_ok() {
                return_read_connection(path, db);
            }
            result
        })
        .await,
    )?
    .map_err(read_failure)
}

/// 独立读失败了：正在重放 / 压缩时报「本机正在整理，稍后自动重试」的码，
/// 别让界面说「本地数据库暂时不可用」（10-27 反馈：交给 AI 一直这么说）。
/// 读连接本来就有 30 秒 busy_timeout，所以不再自己重试一遍。
fn read_failure(error: zeppbridge_core::models::error::ZeppBridgeError) -> AppError {
    use zeppbridge_core::models::error::ZeppBridgeError;
    if let ZeppBridgeError::DatabaseError(inner) = &error {
        // 只记 SQLite 的错误码，不带路径和数据。
        eprintln!("只读查询失败: {:?}", inner.sqlite_error_code());
        if let Some(deferred) = local_maintenance_error() {
            return deferred;
        }
    }
    AppError::from(error)
}

/// 本机维护（重放 / 压缩）正在进行时，读命令该报的那个码。
pub(crate) fn local_maintenance_error() -> Option<AppError> {
    if zeppbridge_core::storage::compaction_in_progress() {
        Some(AppError::new(
            "err.local.maintenance_compaction",
            "正在压缩历史报文，完成后自动重试",
        ))
    } else if zeppbridge_core::storage::replay_in_progress() {
        Some(AppError::new(
            "err.local.maintenance_replay",
            "正在用本地原始报文重建数据，完成后自动重试",
        ))
    } else {
        None
    }
}

pub(crate) use ai_clients::{get_mcp_sidecar, save_mcp_bundle};
pub(crate) use ai_handoff::{ai_handoff_autopaste, ai_handoff_cancel, ai_handoff_copy_file};
pub(crate) use ai_tasks::{
    ai_exchange_delete, ai_exchange_list, ai_exchange_rename, ai_profile_save, ai_prompt_export,
    ai_prompt_import, ai_prompt_versions, ai_task_attachment_stat, ai_task_day_strip,
    ai_task_delete, ai_task_delete_many, ai_task_get, ai_task_list, ai_task_prepare,
    ai_task_preview, ai_task_restore, ai_task_save, ai_task_set_pinned, ai_template_delete,
    ai_template_list, ai_template_save, card_collection_get, card_collection_set,
};
pub(crate) use auth::{clear_auth, manual_auth, start_fresh_library, verify_auth};
pub(crate) use autostart::{autostart_state, set_autostart};
pub(crate) use autostart::{start_in_tray, AUTOSTART_ARG};
pub(crate) use backup::{
    cancel_pending_restore, create_manual_backup, get_pending_restore, get_restore_preview,
    list_backups, set_backup_pinned, stage_restore, verify_backup,
};
pub(crate) use body_entries::{
    body_entry_add, body_entry_delete, body_weigh_in_hide, body_weigh_in_restore, body_weigh_ins,
};
pub(crate) use cloud_companion::{
    cloud_companion_open, cloud_companion_save_config, cloud_companion_setup,
    cloud_companion_state, cloud_companion_upload,
};
pub(crate) use data::{
    choose_sleep_version, get_workout_fit_sets, list_hidden_sleep, list_sleep_versions,
    remove_workout_trim, set_sleep_hidden, set_workout_fit_sets, trim_workout,
};
pub(crate) use data::{
    cleanup_old_data, compact_raw_payloads, copy_workout_gpx, get_capability_overview,
    get_daily_heart_rate_extremes, get_data_health, get_device_profile, get_device_profiles,
    get_health_overview, get_heart_rate_series, get_heart_rate_zones, get_hourly_steps,
    get_metric_baselines, get_metric_series, get_night_tracks, get_recent_sleep,
    get_recent_workouts, get_sleep_detail, get_sleep_nap_stages, get_sleep_page,
    get_storage_estimate, get_strength_catalog, get_stress_series, get_training_balance,
    get_unknown_workout_codes, get_user_prefs, get_weekly_report, get_workout_course_history,
    get_workout_detail, get_workout_fit_override, get_workout_insight, get_workout_page,
    get_workout_series, get_workout_type_options, import_workout_fit, metric_exclusions,
    open_data_folder, open_external_url, prepare_ai_handoff, remove_workout_fit,
    reprocess_local_data, run_database_integrity_check, save_csv_export, save_fit_archive,
    save_fit_export, save_workout_splits_csv, set_device_hidden, set_device_model_override,
    set_heart_rate_zone_preference, set_metric_excluded, set_user_prefs, set_workout_code_label,
    set_workout_type_override, submit_diagnostic_report, tour_progress, update_notice_seen,
};
pub(crate) use data_letters::{data_letters_mail_status, data_letters_state};
pub(crate) use imports::{
    import_batches, import_workouts, import_xunji, undo_import_batch, workout_import_sources,
    xunji_forget_key, xunji_save_key, xunji_state,
};
pub(crate) use letters::{
    letters_send_reply, letters_state, letters_sync, workout_structure_sample,
};
pub(crate) use login::{
    cancel_web_login, get_login_status, recover_advanced_credentials, start_web_login,
};
pub(crate) use mcp_writes::{mcp_write_undo, mcp_writes_list, set_mcp_task_only};
pub(crate) use my_records::export_my_records;
pub(crate) use official::{
    cancel_official_login, check_official_login_now, disconnect_official, get_official_status,
    recover_official_credentials, start_official_login,
};
pub(crate) use push::{
    push_import_companion, push_remove, push_run, push_save, push_set_enabled, push_state,
};
pub(crate) use status::get_app_status;
pub(crate) use sync::{
    background_quick_sync, cancel_sync, get_coverage_ledger, get_workout_detail_coverage,
    probe_data_capabilities, refetch_workout, reset_coverage_ledger, retry_failed_backfill_chunks,
    start_history_backfill, start_history_sync, start_incremental_sync,
    start_workout_detail_backfill, write_back_workout,
};
pub(crate) use system::system_region_locale;
pub(crate) use transfer::{
    export_transfer, get_transfer_summary, inspect_transfer, restart_for_restore, stage_transfer,
};

pub(crate) use training_plan::{
    training_plan_adherence, training_plan_discard, training_plan_history, training_plan_preview,
    training_plan_publish, training_plan_save_draft, training_plan_set_ai_publish,
    training_plan_state, training_plan_update_draft,
};

mod coach_notes;
pub(crate) use coach_notes::{
    coach_note_add, coach_note_decide, coach_note_delete, coach_note_edit, coach_notes_export,
    coach_notes_list,
};

mod feedback;
pub(crate) use feedback::{
    workout_feedback_adjusted, workout_feedback_dismiss, workout_feedback_get,
    workout_feedback_prompt, workout_feedback_save, workout_feedback_snooze,
    workout_feedback_toast_due, workout_feedback_toast_show,
};

mod daily_log;
pub(crate) use daily_log::{
    cycle_day_set, cycle_log, daily_log, daily_settings_save, day_links, day_note_save,
    deviation_feedback, deviation_status, drink_delete, drink_save, effort_report, sleep_need,
    state_mode_set,
};
mod sleep_journal;
pub(crate) use sleep_journal::{
    sleep_journal_auto, sleep_journal_dismiss, sleep_journal_factors, sleep_journal_list,
    sleep_journal_prompt, sleep_journal_save, sleep_journal_snooze,
};

mod logbook;
pub(crate) use logbook::{
    injuries_list, injury_delete, injury_save, personal_records, race_delete, race_save,
    races_list, shoe_delete, shoe_save, shoes_overview, workout_feel_get, workout_feel_save,
};

mod rings;
pub(crate) use rings::{annual_rings, rings_save_image, year_recap};

mod life_events;
pub(crate) use life_events::{delete_life_event, list_life_events, save_life_event};

mod strength;
pub(crate) use strength::{strength_action_save, strength_overview};
mod strength_log;
pub(crate) use strength_log::{
    strength_log_day, strength_log_delete, strength_log_save, strength_picker,
    strength_template_delete, strength_template_save, strength_templates,
};
mod body_age;
pub(crate) use body_age::{
    blood_test_delete, blood_test_save, body_age_overview, body_age_save_settings,
};
mod suggest;
pub(crate) use suggest::{card_hand_facts, card_hand_lines, suggestion_cards};
mod food;
pub(crate) use food::{
    food_barcode_lookup, food_day, food_delete, food_favorite_delete, food_favorite_save,
    food_handoff_copy, food_known_barcode, food_photo, food_quick_list, food_save, food_set_hidden,
    food_undo_batch, food_update,
};
mod album;
pub(crate) use album::{
    get_sleep_months, get_sleep_stage_strips, get_workout_months, get_workout_route_shapes,
};
