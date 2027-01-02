//! 界面的只读一侧：不带 Tauri 的那一半命令。
//!
//! 桌面命令（src-tauri/src/commands）和网页版（`zeppbridge-cli web`）都是这里的适配器。
//! [`dispatch`] 按桌面命令的同一个名字、同一套 camelCase 参数作答，但只认下面这张**只读**清单：
//! 不在清单里的一律 `err.web.unsupported`，所以网页版够不到任何会写库、会联网、会碰凭据的命令。

pub mod devices;
pub mod error;
pub mod reads;
pub mod status;

use crate::models::error::ZeppBridgeError;
use crate::storage::Database;
use chrono::Local;
use error::AppError;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use std::path::Path;

/// 网页版没有这个命令（会写库、要联网，或者还没接上）。
pub const UNSUPPORTED: &str = "err.web.unsupported";
/// 参数缺了或类型不对。
pub const BAD_ARGUMENTS: &str = "err.web.bad_arguments";

/// 网页版认得的命令。每一个都和桌面的同名命令返回同一个形状。
pub const READ_COMMANDS: &[&str] = &[
    "card_collection_get",
    "card_hand_facts",
    "get_app_status",
    "get_coverage_ledger",
    "get_daily_heart_rate_extremes",
    "get_data_health",
    "get_device_profile",
    "get_device_profiles",
    "get_health_overview",
    "get_heart_rate_series",
    "get_heart_rate_zones",
    "get_hourly_steps",
    "get_metric_baselines",
    "get_metric_series",
    "get_night_tracks",
    "get_recent_sleep",
    "get_recent_workouts",
    "get_sleep_detail",
    "get_sleep_months",
    "get_sleep_nap_stages",
    "get_sleep_page",
    "get_storage_estimate",
    "get_stress_series",
    "get_training_balance",
    "get_user_prefs",
    "get_weekly_report",
    "get_workout_detail",
    "get_workout_page",
    "get_workout_series",
    "list_hidden_sleep",
    "metric_exclusions",
    "sleep_journal_factors",
    "sleep_journal_list",
    "sleep_need",
    "training_plan_state",
];

/// 执行一个只读命令。`db` 应当是只读连接（[`Database::open_read_only`]）。
pub fn dispatch(
    db: &Database,
    data_dir: &Path,
    command: &str,
    args: &Value,
) -> Result<Value, AppError> {
    match command {
        "card_collection_get" => json(db.card_collection()?),
        "card_hand_facts" => json(db.hand_facts(Local::now().date_naive(), arg(args, "days")?)?),
        "get_app_status" => json(status::app_status(
            db,
            data_dir,
            library_facts(db, data_dir)?,
        )?),
        "get_coverage_ledger" => json(db.coverage_ledger()?),
        "get_daily_heart_rate_extremes" => json(db.daily_heart_rate_extremes(arg(args, "days")?)?),
        "get_data_health" => json(reads::data_health(db, data_dir, arg(args, "windowDays")?)?),
        "get_device_profile" => json(devices::resolve_device_profile(
            db,
            data_dir,
            arg::<Option<String>>(args, "deviceId")?.as_deref(),
            arg::<Option<String>>(args, "sourceScope")?.as_deref(),
        )?),
        // 桌面的 `refresh: true` 会去云端；这里不联网，永远给本机缓存。
        "get_device_profiles" => json(devices::cached_device_profiles(db, data_dir)?),
        "get_health_overview" => json(db.get_health_overview()?),
        "get_heart_rate_series" => json(db.heart_rate_series(arg(args, "hours")?)?),
        "get_heart_rate_zones" => json(db.heart_rate_zone_options(arg(args, "days")?)?),
        "get_hourly_steps" => {
            json(db.hourly_steps(&arg::<String>(args, "start")?, &arg::<String>(args, "end")?)?)
        }
        "get_metric_baselines" => json(reads::metric_baselines(db, arg(args, "metrics")?)?),
        "get_metric_series" => {
            json(db.metric_series(&arg::<Vec<String>>(args, "metrics")?, arg(args, "days")?)?)
        }
        "get_night_tracks" => json(db.night_tracks(&arg::<String>(args, "sleepId")?)?),
        "get_recent_sleep" => {
            let limit: usize = arg(args, "limit")?;
            json(db.get_recent_sleep_sessions(limit.clamp(1, reads::MAX_PAGE_SIZE))?)
        }
        "get_recent_workouts" => {
            let limit: usize = arg(args, "limit")?;
            json(db.get_recent_workouts(limit.clamp(1, reads::MAX_PAGE_SIZE))?)
        }
        "get_sleep_detail" => json(db.get_sleep_detail(&arg::<String>(args, "sleepId")?)?),
        "get_sleep_months" => json(db.sleep_months()?),
        "get_sleep_nap_stages" => json(db.get_sleep_nap_stages(&arg::<String>(args, "sleepId")?)?),
        "get_sleep_page" => json(reads::sleep_page(
            db,
            arg(args, "limit")?,
            arg(args, "offset")?,
        )?),
        "get_storage_estimate" => json(db.storage_estimate(arg(args, "days")?, data_dir)?),
        "get_stress_series" => json(db.stress_series(arg(args, "hours")?)?),
        "get_training_balance" => json(reads::training_balance(db, arg(args, "days")?)?),
        "get_user_prefs" => json(db.user_prefs()?),
        "get_weekly_report" => json(db.weekly_report(Local::now())?),
        "get_workout_detail" => json(db.get_workout_detail(&arg::<String>(args, "workoutId")?)?),
        "get_workout_page" => json(reads::workout_page(
            db,
            arg(args, "limit")?,
            arg(args, "offset")?,
        )?),
        "get_workout_series" => json(db.get_workout_series(&arg::<String>(args, "workoutId")?)?),
        "list_hidden_sleep" => json(db.hidden_sleep()?),
        "metric_exclusions" => json(db.excluded_metrics()?),
        "sleep_journal_factors" => json(db.sleep_journal_factors(Local::now().date_naive())?),
        "sleep_journal_list" => json(
            db.sleep_journal_range(&arg::<String>(args, "from")?, &arg::<String>(args, "to")?)?,
        ),
        "sleep_need" => json(db.sleep_need(Local::now().date_naive())?),
        "training_plan_state" => json(reads::training_plan_state(db)?),
        _ => Err(AppError::new(
            UNSUPPORTED,
            "网页版没有这个操作，请使用桌面应用",
        )),
    }
}

fn json<T: Serialize>(value: T) -> Result<Value, AppError> {
    Ok(serde_json::to_value(value).map_err(ZeppBridgeError::from)?)
}

/// 取一个参数。没给和给了 null 一样，所以 `Option` 参数可以省略（和 Tauri 一致）。
fn arg<T: DeserializeOwned>(args: &Value, name: &str) -> Result<T, AppError> {
    let value = args.get(name).cloned().unwrap_or(Value::Null);
    // 只说是哪个参数，不回显它的值。
    serde_json::from_value(value)
        .map_err(|_| AppError::new(BAD_ARGUMENTS, format!("参数 {name} 缺失或类型不对")))
}

/// 网页版眼里的连接状态：不读凭据（那是同步那一侧的事），只看这个库同步过没有。
///
/// 连接信息的元数据（不含令牌）只用来分清数据来自哪条通道，界面据此说明
/// 哪些指标官方通道没有。两样都没有但同步过（元数据没一起搬来）按高级数据算。
fn library_facts(db: &Database, data_dir: &Path) -> Result<status::ChannelFacts, AppError> {
    let synced = db.cloud_sync_metadata()?.0.is_some();
    let official = data_dir.join(crate::official::OFFICIAL_META_FILE).is_file();
    let advanced = data_dir.join("auth.json").is_file() || !official;
    Ok(status::ChannelFacts {
        advanced_present: synced && advanced,
        advanced_available: synced && advanced,
        official_present: synced && official,
        official_available: synced && official,
        auth_state: if synced { "verified" } else { "unconfigured" }.to_string(),
        region_confidence: "unknown".to_string(),
        ..status::ChannelFacts::default()
    })
}

#[cfg(test)]
mod tests;
