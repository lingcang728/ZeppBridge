use super::*;
use serde_json::json;

/// 自己的临时目录，用完删掉。
struct TempDir(std::path::PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let next = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let name = format!("zeppbridge-ui-{}-{next}", std::process::id());
        let path = std::env::temp_dir().join(name);
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }

    fn path(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// 每个列在清单里的命令都要真的有实现：清单和 match 是两处，少一处就是 501。
#[test]
fn every_listed_command_is_implemented_and_answers_on_an_empty_library() {
    let dir = TempDir::new();
    let db = Database::new(dir.path().join("zepp.db")).unwrap();
    let args = json!({
        "days": 7, "hours": 24, "limit": 5, "offset": 0,
        "start": "2026-01-01", "end": "2026-01-02",
        "from": "2026-01-01", "to": "2026-01-02",
        "metrics": ["resting_hr"], "sleepId": "none", "workoutId": "none",
        "sleepIds": ["none"], "workoutIds": ["none"], "locale": "en",
    });
    for command in READ_COMMANDS {
        if let Err(error) = dispatch(&db, dir.path(), command, &args) {
            assert_ne!(error.code, UNSUPPORTED, "{command}");
            assert_ne!(error.code, BAD_ARGUMENTS, "{command}: {}", error.message);
        }
    }
}

/// 只读连接上也跑得通：谁偷偷写库，这里就会报错。
#[test]
fn listed_commands_work_on_a_read_only_connection() {
    let dir = TempDir::new();
    let path = dir.path().join("zepp.db");
    drop(Database::new(path.clone()).unwrap());
    let db = Database::open_read_only(path).unwrap();
    let args = json!({
        "days": 7, "hours": 24, "limit": 5, "offset": 0,
        "start": "2026-01-01", "end": "2026-01-02",
        "from": "2026-01-01", "to": "2026-01-02",
        "metrics": ["resting_hr"], "sleepId": "none", "workoutId": "none",
        "sleepIds": ["none"], "workoutIds": ["none"], "locale": "en",
    });
    for command in READ_COMMANDS {
        if let Err(error) = dispatch(&db, dir.path(), command, &args) {
            assert!(
                !error.message.contains("readonly"),
                "{command}: {}",
                error.message
            );
        }
    }
}

#[test]
fn commands_that_write_sync_or_touch_credentials_are_refused() {
    let dir = TempDir::new();
    let db = Database::new(dir.path().join("zepp.db")).unwrap();
    for command in [
        "sync_now",
        "set_user_prefs",
        "clear_auth",
        "cleanup_old_data",
        "set_device_hidden",
        "local_api_token",
        "get_app_status ",
        "",
    ] {
        let error = dispatch(&db, dir.path(), command, &json!({})).unwrap_err();
        assert_eq!(error.code, UNSUPPORTED, "{command}");
    }
}

#[test]
fn missing_or_mistyped_arguments_name_the_argument_and_not_its_value() {
    let dir = TempDir::new();
    let db = Database::new(dir.path().join("zepp.db")).unwrap();
    for args in [
        json!({}),
        json!({ "limit": "secret" }),
        json!({ "limit": -1 }),
        json!([]),
    ] {
        let error = dispatch(&db, dir.path(), "get_recent_sleep", &args).unwrap_err();
        assert_eq!(error.code, BAD_ARGUMENTS);
        assert!(error.message.contains("limit") && !error.message.contains("secret"));
    }
}

#[test]
fn the_status_says_connected_only_after_a_sync_and_never_reads_credentials() {
    let dir = TempDir::new();
    let db = Database::new(dir.path().join("zepp.db")).unwrap();
    let status = || dispatch(&db, dir.path(), "get_app_status", &json!({})).unwrap();
    assert_eq!(status()["connection_state"], "unconfigured");
    db.set_app_meta("last_cloud_sync_at", "2026-01-02T03:04:05Z")
        .unwrap();
    let synced = status();
    assert_eq!(synced["connection_state"], "connected");
    assert_eq!(synced["data_source"], "legacy");
    // 界面不需要知道服务器上的路径，也不需要知道账号。
    assert!(synced["database_path"].is_null());
    assert!(synced["masked_user_id"].is_null());
    std::fs::write(dir.path().join(crate::official::OFFICIAL_META_FILE), "{}").unwrap();
    assert_eq!(status()["data_source"], "official");
}
