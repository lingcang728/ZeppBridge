//! 本地 AI 的动作：触发一次云端同步、把一段日子导出成文件、从训记导入力量训练。
//!
//! 它们不改用户写的记录，所以不进改动账本。
//!
//! - **同步**和计划任务里的 `zeppbridge-cli sync` 是同一条路径：直接启动旁边那份 CLI，
//!   写锁、同步租约、取消、云端探测全由它管，MCP 不加网络和异步运行时。本地还欠着重解析时
//!   回 `deferred`（让桌面端先把派生数据对齐），不算失败。客户端的工具超时常见是 60 秒，
//!   所以最多等 [`SYNC_WAIT`]，还没完就回 `running`，CLI 自己接着跑完。
//! - **导出**和桌面端、CLI 同一个 builder（`build_ai_export`），只出摘要（没有轨迹），
//!   写进数据目录的 `exports\`，只回相对数据目录的文件名和条数（契约：不返回本机绝对路径）。

use super::*;
use std::process::{Child, Command, Stdio};
use std::time::{Duration as StdDuration, Instant};
use zeppbridge_core::models::{ExportDetail, ExportScope, ExportSelection};

pub(super) const ACTION_TOOLS: [&str; 3] = ["sync_now", "export_data", "import_xunji"];

const SYNC_WAIT: StdDuration = StdDuration::from_secs(45);

/// 超过 [`SYNC_WAIT`] 还没拉完的那次训记导入：后台跑完把结果放这里，下一次调用先交出它。
/// MCP 是常驻进程，这一份活到进程结束。
static XUNJI_BACKGROUND: std::sync::Mutex<XunjiBackground> =
    std::sync::Mutex::new(XunjiBackground::Idle);

enum XunjiBackground {
    Idle,
    Running,
    Finished(Value),
}

fn cli_path() -> Option<std::path::PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe
        .parent()?
        .join(format!("zeppbridge-cli{}", std::env::consts::EXE_SUFFIX));
    path.is_file().then_some(path)
}

/// CLI 的退出码契约（`docs/reference/cli-and-mcp.md`）→ 给 AI 看的状态。
fn sync_state(code: Option<i32>) -> &'static str {
    match code {
        Some(0) => "done",
        Some(3) => "not_configured",
        Some(4) => "busy",
        Some(5) => "cloud_error",
        Some(7) => "schema_mismatch",
        Some(8) => "incomplete",
        _ => "failed",
    }
}

pub(super) fn run_sync(db: &Database) -> Result<Value, CallFailure> {
    if db
        .pending_replay_plan()
        .ok()
        .flatten()
        .is_some_and(|plan| plan.raw_records > 0)
    {
        return Ok(json!({
            "state": "deferred",
            "note": "本机还欠着一次重解析（解析器升级后要把本地报文重算一遍）。请让用户打开一次 ZeppBridge，等它整理完再同步；这不是失败。",
        }));
    }
    let Some(cli) = cli_path() else {
        return Err(CallFailure::coded(
            "err.mcp.cli_missing",
            "这份 zeppbridge-mcp 旁边没有 zeppbridge-cli，无法触发同步。请让用户在 ZeppBridge 里点同步。".into(),
        ));
    };
    let mut command = Command::new(cli);
    command
        .args(["sync", "--json", "--no-reprocess"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW：MCP 本身可能挂在没有控制台的 GUI 客户端下，别弹黑框。
        command.creation_flags(0x0800_0000);
    }
    let child = command
        .spawn()
        .map_err(|error| CallFailure::plain(format!("启动 zeppbridge-cli 失败：{error}")))?;
    wait_for_sync(child, SYNC_WAIT)
}

fn wait_for_sync(mut child: Child, wait: StdDuration) -> Result<Value, CallFailure> {
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let report_reader = std::thread::spawn(move || {
        use std::io::Read as _;
        let mut bytes = Vec::new();
        stdout.read_to_end(&mut bytes).ok()?;
        serde_json::from_slice::<Value>(&bytes).ok()
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let report = report_reader.join().ok().flatten().unwrap_or(Value::Null);
                let state = if report["needsReauth"] == true {
                    "needs_reauth"
                } else {
                    sync_state(status.code())
                };
                return Ok(json!({
                    "state": state,
                    "exitCode": status.code(),
                    "report": report,
                    "note": "同步拉的是云端已有的数据；手表还没把数据传到 Zepp App 时，云端没有新东西是正常的。",
                }));
            }
            Ok(None) if started.elapsed() < wait => {
                std::thread::sleep(
                    StdDuration::from_millis(250).min(wait.saturating_sub(started.elapsed())),
                );
            }
            other => {
                std::thread::spawn(move || {
                    let _ = child.wait();
                    let _ = report_reader.join();
                });
                return match other {
                    Ok(_) => Ok(json!({
                        "state": "running",
                        "note": "同步还在后台进行（大段历史可能要几分钟）。稍后用 get_data_health 看最近一次同步的时间和结果，不要重复触发。",
                    })),
                    Err(error) => Err(CallFailure::plain(format!("等待同步结果失败：{error}"))),
                };
            }
        }
    }
}

/// CLI 跑完一次训记导入 → 交给 AI 的结果。
fn xunji_result(code: Option<i32>, report: Value) -> Value {
    let state = match (code, report["errorKind"].as_str()) {
        (Some(0), _) => "done",
        (_, Some("xunji_auth")) => "key_rejected",
        (Some(3), _) => "not_configured",
        (Some(4), _) => "busy",
        (Some(5), _) => "upstream_error",
        _ => "failed",
    };
    json!({
        "state": state,
        "report": report,
        "note": "导入的训练只在本机，不写回 Zepp 云端和手表。和本机已有运动时间重叠的：上次从训记导入的会就地更新；手表记录默认跳过，fill_watch=true 时把组补进手表那条。report.failedDays 里的日期没拉下来，再导一次会补上。not_configured / key_rejected：请用户在 ZeppBridge 运动页「导入 → 训记」里填训记 App 里申请的 Key。",
    })
}

/// 训记导入：和桌面端同一条 core 路径，由 CLI 的 `import-xunji` 联网拉、落库。
/// Key 只在桌面端填；导入的运动只进本机，在桌面端的导入记录里能整批撤销。
pub(super) fn run_import_xunji(args: &Value) -> Result<Value, CallFailure> {
    {
        let mut slot = XUNJI_BACKGROUND
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match std::mem::replace(&mut *slot, XunjiBackground::Idle) {
            XunjiBackground::Running => {
                *slot = XunjiBackground::Running;
                return Ok(json!({
                    "state": "running",
                    "note": "上一次导入还在后台拉，没有另起一次。过一会再调用 import_xunji 拿它的结果。",
                }));
            }
            XunjiBackground::Finished(mut result) => {
                result["previousRun"] = json!(true);
                result["note"] = json!(format!(
                    "{} 这是上一次（当时回了 running）导入的最终结果，这次没有另起导入；要再导一次就再调用一次。",
                    result["note"].as_str().unwrap_or_default()
                ));
                return Ok(result);
            }
            XunjiBackground::Idle => {}
        }
    }
    let fill_watch = match args.get("fill_watch") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(value)) => *value,
        Some(_) => return Err(CallFailure::plain("fill_watch 要是 true 或 false")),
    };
    let days = match args.get("days") {
        None | Some(Value::Null) => 30,
        Some(value) => value
            .as_u64()
            .filter(|days| (1..=366).contains(days))
            .ok_or_else(|| CallFailure::plain("days 要是 1–366 的整数"))?,
    };
    let Some(cli) = cli_path() else {
        return Err(CallFailure::coded(
            "err.mcp.cli_missing",
            "这份 zeppbridge-mcp 旁边没有 zeppbridge-cli，无法导入。请让用户在 ZeppBridge 的运动页「导入」里点训记。".into(),
        ));
    };
    let mut command = Command::new(cli);
    command.args(["import-xunji", "--json", "--days", &days.to_string()]);
    if fill_watch {
        command.arg("--fill-watch");
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .spawn()
        .map_err(|error| CallFailure::plain(format!("启动 zeppbridge-cli 失败：{error}")))?;
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let report_reader = std::thread::spawn(move || {
        use std::io::Read as _;
        let mut bytes = Vec::new();
        stdout.read_to_end(&mut bytes).ok()?;
        serde_json::from_slice::<Value>(&bytes).ok()
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let report = report_reader.join().ok().flatten().unwrap_or(Value::Null);
                return Ok(xunji_result(status.code(), report));
            }
            Ok(None) if started.elapsed() < SYNC_WAIT => {
                std::thread::sleep(StdDuration::from_millis(250));
            }
            other => {
                *XUNJI_BACKGROUND
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner()) = XunjiBackground::Running;
                std::thread::spawn(move || {
                    let code = child.wait().ok().and_then(|status| status.code());
                    let report = report_reader.join().ok().flatten().unwrap_or(Value::Null);
                    *XUNJI_BACKGROUND
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner()) =
                        XunjiBackground::Finished(xunji_result(code, report));
                });
                return match other {
                    Ok(_) => Ok(json!({
                        "state": "running",
                        "note": "还在后台拉（训记按日期限频，天数多会慢）。过一会再调用一次 import_xunji 拿最终结果（不会重复导入）。",
                    })),
                    Err(error) => Err(CallFailure::plain(format!("等待导入结果失败：{error}"))),
                };
            }
        }
    }
}

pub(super) fn run_export(db: &Database, args: &Value) -> Result<Value, CallFailure> {
    let (start, end) = match date_args(args).map_err(CallFailure::plain)? {
        (Some(start), Some(end)) => (start, end),
        _ => {
            return Err(CallFailure::plain(
                "startDate 和 endDate 都要给（YYYY-MM-DD，最多 366 天）",
            ))
        }
    };
    let start = start.format("%Y-%m-%d").to_string();
    let end = end.format("%Y-%m-%d").to_string();
    let scope = ExportScope::date_range(&start, &end)
        .validated()
        .map_err(CallFailure::plain)?;
    let types: Vec<String> = match args.get("types") {
        None | Some(Value::Null) => ["workouts", "daily_activity", "sleep"]
            .map(str::to_string)
            .to_vec(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_ascii_lowercase)
            .collect(),
        Some(_) => return Err(CallFailure::plain("types 是数据类型的数组")),
    };
    let unknown: Vec<&str> = types
        .iter()
        .map(String::as_str)
        .filter(|kind| !zeppbridge_core::storage::EXPORT_DATA_TYPES.contains(kind))
        .collect();
    if types.is_empty() || !unknown.is_empty() {
        return Err(CallFailure::plain(format!(
            "types 只能从这些里选：{}",
            zeppbridge_core::storage::EXPORT_DATA_TYPES.join(", ")
        )));
    }
    let selection = ExportSelection {
        scope: Some(scope),
        start_date: None,
        end_date: None,
        data_types: types.clone(),
        detail: ExportDetail::Summary,
        include_hidden: false,
    };
    let (text, records) = db
        .build_ai_export(&selection)
        .map_err(|error| CallFailure::coded(error.code(), error.user_message()))?;
    let dir = db
        .data_dir()
        .ok_or_else(|| CallFailure::plain("找不到本机数据目录，无法写出导出文件。"))?
        .join("exports");
    std::fs::create_dir_all(&dir)
        .map_err(|error| CallFailure::plain(format!("无法创建导出目录：{error}")))?;
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let name = format!("zeppbridge-{start}_{end}-{stamp}.json");
    paths::write_file_atomically(&dir.join(&name), text.as_bytes())
        .map_err(|error| CallFailure::plain(format!("写出导出文件失败：{error}")))?;
    // 契约：不返回本机绝对路径。只给数据目录里的相对位置，用户在桌面端打开数据目录就能看到。
    Ok(json!({
        "file": format!("exports/{name}"),
        "records": records,
        "bytes": text.len(),
        "types": types,
        "range": { "start": start, "end": end },
        "note": "文件在用户本机 ZeppBridge 数据目录的 exports 文件夹里（桌面端设置里能打开数据目录）。这是摘要导出（不含运动轨迹）。要具体数据请直接用读工具，不必读这个文件。",
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const OUTPUT_MARKER: &str = "ZEPPBRIDGE_SYNC_FIXTURE_MARKER";

    #[test]
    #[ignore = "spawned by the sync pipe regression test"]
    fn sync_output_fixture() {
        if let Some(path) = std::env::var_os(OUTPUT_MARKER) {
            std::thread::sleep(StdDuration::from_millis(200));
            println!("{}", "x".repeat(512 * 1024));
            std::fs::write(path, b"finished").unwrap();
        }
    }

    #[test]
    fn sync_drains_large_output_before_and_after_returning_running() {
        for (timeout, expected) in [
            (StdDuration::from_secs(5), "done"),
            (StdDuration::ZERO, "running"),
        ] {
            let marker = std::env::temp_dir().join(format!(
                "zb-sync-{}-{}",
                std::process::id(),
                zeppbridge_core::unique_suffix(),
            ));
            let child = Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "actions::tests::sync_output_fixture",
                    "--ignored",
                    "--nocapture",
                ])
                .stdout(Stdio::piped())
                .env(OUTPUT_MARKER, &marker)
                .spawn()
                .unwrap();
            let report =
                wait_for_sync(child, timeout).unwrap_or_else(|_| panic!("sync wait failed"));
            assert_eq!(report["state"], expected);
            let deadline = Instant::now() + StdDuration::from_secs(5);
            while !marker.is_file() && Instant::now() < deadline {
                std::thread::sleep(StdDuration::from_millis(20));
            }
            assert!(marker.is_file());
            std::fs::remove_file(marker).unwrap();
        }
    }
}
