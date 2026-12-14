//! `import-xunji`：把训记（力量训练 App）最近几天的训练经它的 Open API 拉进本地。
//!
//! 和桌面端「从训记导入」是同一个 core 入口（`import::xunji` + `Database::import_activities`）。
//! Key 在桌面端设置里填，存在系统凭据库；这里只读。导入的运动只进本机，不回写 Zepp 云端和手表，
//! 在桌面端的导入记录里可以整批撤销。MCP 的 `import_xunji` 启动的就是这条命令。

use super::*;
use zeppbridge_core::auth::default_credential_backend_in;
use zeppbridge_core::import::{xunji, ImportSource};
use zeppbridge_core::storage::imports::ImportOptions;

pub(super) fn cmd_import_xunji(args: &[String]) -> u8 {
    let json_mode = scan_json_flag(args);
    let flags = match Flags::parse(args) {
        Ok(flags) => flags,
        Err(message) => return fail(json_mode, EXIT_USAGE, "usage", &message),
    };
    if let Err(message) = flags
        .reject_unknown(&["json", "days", "fill-watch"])
        .and_then(|_| flags.reject_duplicates())
        .and_then(|_| flags.validate_values(&["days"]))
    {
        return fail(json_mode, EXIT_USAGE, "usage", &message);
    }
    let days = match flags.get("days").unwrap_or("30").parse::<u32>() {
        Ok(days) if (1..=xunji::MAX_DAYS).contains(&days) => days,
        _ => {
            return fail(
                json_mode,
                EXIT_USAGE,
                "usage",
                &format!("--days must be 1-{}", xunji::MAX_DAYS),
            )
        }
    };

    let (dir, db) = match open_writable() {
        Ok(value) => value,
        Err((code, message)) => return fail(json_mode, code, error_kind_for(code), &message),
    };
    let credentials = default_credential_backend_in(&dir);
    let Some(key) = xunji::read_key(credentials.as_ref()) else {
        return fail(
            json_mode,
            EXIT_NOT_CONFIGURED,
            "not_configured",
            "No Xunji (训记) API key on this machine. Paste one in ZeppBridge: Workouts → Import → Xunji.",
        );
    };
    let (from, to) = xunji::recent_range(Local::now().date_naive(), days);

    // 先联网拉，拉完再等写锁：网络慢的时候不该一直占着库。
    let runtime = match tokio::runtime::Runtime::new() {
        Ok(runtime) => runtime,
        Err(error) => {
            return fail(
                json_mode,
                EXIT_FAILED,
                "failed",
                &format!("Could not start the async runtime: {error}"),
            )
        }
    };
    let fetched = match runtime.block_on(xunji::fetch_range(&key, from, to)) {
        Ok(fetched) => fetched,
        Err(error) => {
            let (code, kind, message) = match error {
                xunji::XunjiError::Auth => (
                    EXIT_NOT_CONFIGURED,
                    "xunji_auth",
                    "Xunji rejected the API key. Paste a fresh one in ZeppBridge.".to_string(),
                ),
                xunji::XunjiError::Network => (
                    EXIT_CLOUD,
                    "xunji_network",
                    "Could not reach Xunji. Check the network and try again.".to_string(),
                ),
                xunji::XunjiError::RateLimited => (
                    EXIT_CLOUD,
                    "xunji_rate_limited",
                    "Xunji asked to slow down. Try again in a minute.".to_string(),
                ),
                xunji::XunjiError::Upstream(detail) => (
                    EXIT_CLOUD,
                    "xunji_upstream",
                    format!("Xunji returned an error ({detail})."),
                ),
            };
            return fail(json_mode, code, kind, &message);
        }
    };

    let _guard = match write_lock::acquire_with_timeout(
        &dir,
        WritePurpose::Metadata,
        Duration::from_secs(20),
    ) {
        Ok(guard) => guard,
        Err(error) => {
            let code = write_lock_exit(&error);
            return fail(json_mode, code, error_kind_for(code), &error.to_string());
        }
    };
    let label = xunji::batch_label(from, to);
    let options = ImportOptions {
        refresh_same_source: true,
        fill_overlapping_strength: flags.has("fill-watch"),
    };
    let failed_days: Vec<String> = fetched
        .failed_days
        .iter()
        .map(|day| day.to_string())
        .collect();
    match db.import_activities_with(
        ImportSource::Xunji,
        Some(&label),
        fetched.parsed,
        options,
        chrono::Utc::now(),
    ) {
        Ok(report) => {
            emit(
                json_mode,
                serde_json::json!({
                    "ok": true,
                    "from": from.to_string(),
                    "to": to.to_string(),
                    "batchId": report.batch_id,
                    "added": report.added,
                    "refreshed": report.refreshed,
                    "filled": report.filled,
                    "duplicates": report.duplicates,
                    "unreadable": report.unreadable,
                    "failedDays": failed_days,
                }),
                &format!(
                    "Xunji {label}: {} added ({} updated, {} merged into watch workouts), {} already here, {} unreadable, {} days not fetched",
                    report.added,
                    report.refreshed,
                    report.filled,
                    report.duplicates,
                    report.unreadable,
                    failed_days.len()
                ),
            );
            EXIT_OK
        }
        Err(error) => {
            let (code, kind) = exit_code_for(&error);
            fail(json_mode, code, kind, &user_text(&error))
        }
    }
}
