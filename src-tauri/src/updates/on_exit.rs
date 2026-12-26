//! 下好的新版本不点也会装：退出应用时换好，下次打开就是新版。
//!
//! - 验过签的更新包存一份在数据目录的 [`KEEP_DIR`]：没点「更新」就退出，下次不用重新下载；
//! - 真正退出时（收进托盘不算）装：便携版原地换文件，NSIS 安装版拉起静默安装，macOS 换 `.app`，都不重新打开应用；
//! - 退出时没来得及（关机、断电、程序被结束），下次启动在单实例检查之后、开窗和打开数据库之前补装。
//!   macOS 的替换要用插件联网查到的那份 `Update`，启动时补不了，留到下一次退出；
//! - 不自动装的情况：设置里关了自动更新、程序目录写不进去（会凭空弹出管理员确认）、同一版已经自动试过
//!   [`MAX_ATTEMPTS`] 次。这时仍可以点「更新」。
//!
//! 从硬盘读回来的包一律重新验签，内置公钥说了算；记录里写的版本号只用来比新旧。

use super::{portable, silent::SilentUpdater, urgent};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use zeppbridge_core::storage::write_lock::{self, WritePurpose};

const KEEP_DIR: &str = ".update-package";
const PACKAGE_FILE: &str = "package.bin";
const RECORD_FILE: &str = "package.json";
#[cfg(windows)]
const SETUP_FILE: &str = "ZeppBridge-setup.exe";
/// 同一版自动装的次数上限（退出一次、下次启动补一次）。总装不上时不能每次开关都折腾一遍。
const MAX_ATTEMPTS: u32 = 2;

/// 这次退出是为了马上重启（换语言、恢复资料库）：不在中间插一次安装。
static RESTARTING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Record {
    version: String,
    signature: String,
    portable: bool,
    /// 用户开着自动更新。启动补装时界面还没起来，只能看这里。
    auto: bool,
    attempts: u32,
    /// 便携版的文件已经换好了，还没用新版启动过。
    placed: bool,
    /// 退出时拉起的静默安装器。
    installer_pid: Option<u32>,
}

impl Record {
    fn is_newer_than(&self, current: &semver::Version) -> bool {
        semver::Version::parse(self.version.trim_start_matches('v'))
            .is_ok_and(|version| version > *current)
    }

    fn may_install(&self, current: &semver::Version, portable: bool) -> bool {
        self.auto
            && self.attempts < MAX_ATTEMPTS
            && self.portable == portable
            && self.is_newer_than(current)
    }
}

fn keep_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(KEEP_DIR)
}

fn read_record(data_dir: &Path) -> Option<Record> {
    let text = std::fs::read(keep_dir(data_dir).join(RECORD_FILE)).ok()?;
    serde_json::from_slice(&text).ok()
}

fn write_record(data_dir: &Path, record: &Record) -> std::io::Result<()> {
    let path = keep_dir(data_dir).join(RECORD_FILE);
    let fresh = path.with_extension("json.new");
    std::fs::write(&fresh, serde_json::to_vec(record)?)?;
    std::fs::rename(fresh, path)
}

/// 和 updater 插件同一套验签（minisign，公钥和签名外面各包一层 base64）。
fn signature_matches(bytes: &[u8], signature: &str, public_key: &str) -> bool {
    let text = |encoded: &str| {
        base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .ok()
            .and_then(|raw| String::from_utf8(raw).ok())
    };
    let Some(key) = text(public_key).and_then(|it| minisign_verify::PublicKey::decode(&it).ok())
    else {
        return false;
    };
    let Some(signature) =
        text(signature).and_then(|it| minisign_verify::Signature::decode(&it).ok())
    else {
        return false;
    };
    key.verify(bytes, &signature, true).is_ok()
}

fn public_key(app: &AppHandle) -> Option<String> {
    app.config()
        .plugins
        .0
        .get("updater")?
        .get("pubkey")?
        .as_str()
        .map(str::to_owned)
}

fn verified_package(data_dir: &Path, record: &Record, public_key: &str) -> Option<Vec<u8>> {
    let bytes = std::fs::read(keep_dir(data_dir).join(PACKAGE_FILE)).ok()?;
    signature_matches(&bytes, &record.signature, public_key).then_some(bytes)
}

fn resolved_data_dir() -> Option<PathBuf> {
    zeppbridge_core::paths::resolve_data_dir().ok()
}

/// 上次下好、还没装的就是这一版：直接用，不再下一遍。
pub(super) fn reuse(app: &AppHandle, version: &str, signature: &str) -> Option<Vec<u8>> {
    let data_dir = resolved_data_dir()?;
    let record = read_record(&data_dir)?;
    if record.version != version || record.signature != signature {
        return None;
    }
    verified_package(&data_dir, &record, &public_key(app)?)
}

/// 存下刚下好、验过签的包。存不下不碍事：这次仍能点「更新」，只是不会自动装。
pub(super) fn keep(version: &str, signature: &str, portable: bool, auto: bool, bytes: &[u8]) {
    let Some(data_dir) = resolved_data_dir() else {
        return;
    };
    if let Err(error) = keep_in(&data_dir, version, signature, portable, auto, bytes) {
        crate::diagnostics::log(&format!("静默更新：更新包存不下来（{error}）"));
        discard(&data_dir);
    }
}

fn keep_in(
    data_dir: &Path,
    version: &str,
    signature: &str,
    portable: bool,
    auto: bool,
    bytes: &[u8],
) -> std::io::Result<()> {
    discard(data_dir);
    std::fs::create_dir_all(keep_dir(data_dir))?;
    std::fs::write(keep_dir(data_dir).join(PACKAGE_FILE), bytes)?;
    write_record(
        data_dir,
        &Record {
            version: version.to_owned(),
            signature: signature.to_owned(),
            portable,
            auto,
            attempts: 0,
            placed: false,
            installer_pid: None,
        },
    )
}

pub(super) fn discard(data_dir: &Path) {
    let _ = std::fs::remove_dir_all(keep_dir(data_dir));
}

/// 「自动更新」开关变了：存着的包也跟着变，启动补装时才认得。
pub(super) fn set_auto(auto: bool) {
    let Some(data_dir) = resolved_data_dir() else {
        return;
    };
    if let Some(mut record) = read_record(&data_dir).filter(|record| record.auto != auto) {
        record.auto = auto;
        let _ = write_record(&data_dir, &record);
    }
}

pub(crate) fn note_exit_code(code: Option<i32>) {
    RESTARTING.store(code == Some(tauri::RESTART_EXIT_CODE), Ordering::Relaxed);
}

/// Windows 正在关机或注销：换文件换到一半会被结束，留到下次启动。
fn session_is_ending() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SHUTTINGDOWN};
        // SAFETY: 只读一个系统指标，没有参数约束。
        unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 }
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// 事件循环结束、窗口已经关掉、写锁攥在手里的时候调用（lib.rs 的 `RunEvent::Exit`）。
pub(crate) fn install_at_exit(app: &AppHandle) {
    if RESTARTING.load(Ordering::Relaxed) || session_is_ending() {
        return;
    }
    let Some((update, bytes)) = app.state::<SilentUpdater>().take_for_exit() else {
        return;
    };
    let (Some(data_dir), Ok(portable)) = (resolved_data_dir(), super::is_portable_update()) else {
        return;
    };
    let Some(mut record) = read_record(&data_dir) else {
        return;
    };
    if record.version != update.version
        || !record.may_install(&app.package_info().version, portable)
        || !urgent::replaces_without_asking()
        || super::validate_data_location(&data_dir).is_err()
    {
        return;
    }
    record.attempts += 1;
    if write_record(&data_dir, &record).is_err() {
        return;
    }
    let done = if portable {
        swap_portable(&bytes).map(|()| record.placed = true)
    } else {
        #[cfg(windows)]
        {
            start_setup(&data_dir, &bytes, &["/S", "/UPDATE"])
                .map(|pid| record.installer_pid = Some(pid))
        }
        #[cfg(not(windows))]
        {
            update.install(&bytes).map_err(|error| error.to_string())
        }
    };
    match done {
        Ok(()) => {
            let _ = write_record(&data_dir, &record);
            crate::diagnostics::log(&format!("静默更新：退出时换成 {}", record.version));
        }
        Err(error) => crate::diagnostics::log(&format!("静默更新：退出时没装成（{error}）")),
    }
}

fn swap_portable(bytes: &[u8]) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let staged = portable::stage(&exe, bytes).map_err(|error| error.to_string())?;
    portable::swap(staged).map_err(|error| error.to_string())
}

/// 把验过签的 NSIS 安装包写出来并拉起，返回它的进程号。别的格式（MSI 要管理员权限）不自动装。
#[cfg(windows)]
fn start_setup(data_dir: &Path, bytes: &[u8], args: &[&str]) -> Result<u32, String> {
    if !bytes.starts_with(b"MZ") {
        return Err("不是 NSIS 安装包".to_owned());
    }
    let setup = keep_dir(data_dir).join(SETUP_FILE);
    std::fs::write(&setup, bytes).map_err(|error| error.to_string())?;
    std::process::Command::new(&setup)
        .args(args)
        // 工作目录默认是程序目录，安装器攥着它会妨碍替换。
        .current_dir(std::env::temp_dir())
        .spawn()
        .map(|child| child.id())
        .map_err(|error| error.to_string())
}

/// 刚退出就又打开：退出时拉起的静默安装器还在跑，它会把这次打开的程序关掉、装完也不再打开。
/// 先结束它，由调用方重新装一遍并在装完后打开。只认数据目录里我们自己写出来的那个安装器。
#[cfg(windows)]
fn stop_setup(data_dir: &Path, pid: u32) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    };
    let Ok(ours) = std::fs::canonicalize(keep_dir(data_dir).join(SETUP_FILE)) else {
        return;
    };
    // SAFETY: 句柄只在这里用、用完就关；缓冲区长度如实传入。
    unsafe {
        let process = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE | PROCESS_TERMINATE,
            0,
            pid,
        );
        if process.is_null() {
            return;
        }
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let named = QueryFullProcessImageNameW(process, 0, buffer.as_mut_ptr(), &mut length) != 0;
        let image = PathBuf::from(String::from_utf16_lossy(&buffer[..length as usize]));
        if named && std::fs::canonicalize(image).is_ok_and(|image| image == ours) {
            TerminateProcess(process, 1);
            WaitForSingleObject(process, 5000);
        }
        CloseHandle(process);
    }
}

/// 启动时补装。在单实例检查之后调用，所以不会有另一个 ZeppBridge 正开着；这时窗口和数据库都还没打开。
/// 换好了就用新版重新打开并结束这个进程，否则照常往下启动。
pub(crate) fn install_at_start(app: &AppHandle) {
    if !super::self_update_supported() {
        return;
    }
    let Some(data_dir) = resolved_data_dir() else {
        return;
    };
    let current = &app.package_info().version;
    match read_record(&data_dir) {
        Some(record) if record.is_newer_than(current) => {}
        // 已经是这一版（或更新的）了；没有记录但目录还在，是上次清的时候安装器还没退出、删不掉它自己。
        _ => return discard(&data_dir),
    }
    if cfg!(not(windows)) {
        return;
    }
    // 上一个进程可能还在退出、正在换文件：等它放开写锁，再看一次记录。
    let Ok(_guard) =
        write_lock::acquire_with_timeout(&data_dir, WritePurpose::Update, Duration::from_secs(10))
    else {
        return;
    };
    let (Some(mut record), Ok(portable)) = (read_record(&data_dir), super::is_portable_update())
    else {
        return;
    };
    if !record.may_install(current, portable)
        || !urgent::replaces_without_asking()
        || super::validate_data_location(&data_dir).is_err()
    {
        return;
    }
    record.attempts += 1;
    if write_record(&data_dir, &record).is_err() {
        return;
    }
    crate::diagnostics::log(&format!("静默更新：启动时补装 {}", record.version));
    let done = if record.placed {
        // 退出的那个进程已经把文件换好了，这里跑的是它改了名的旧程序。
        reopen()
    } else {
        let Some(bytes) =
            public_key(app).and_then(|key| verified_package(&data_dir, &record, &key))
        else {
            crate::diagnostics::log("静默更新：存着的更新包验不过签，已丢弃");
            return discard(&data_dir);
        };
        if portable {
            swap_portable(&bytes).and_then(|()| {
                record.placed = true;
                let _ = write_record(&data_dir, &record);
                reopen()
            })
        } else {
            setup_and_reopen(&data_dir, &record, &bytes)
        }
    };
    match done {
        Ok(()) => std::process::exit(0),
        Err(error) => crate::diagnostics::log(&format!("静默更新：补装没成（{error}）")),
    }
}

fn reopen() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    std::process::Command::new(exe)
        .args(std::env::args().skip(1))
        .arg(portable::AFTER_UPDATE_ARG)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// 用户正等着应用打开，所以用带进度条的安装模式（`/P`），装完由安装器打开（`/R`）。
fn setup_and_reopen(data_dir: &Path, record: &Record, bytes: &[u8]) -> Result<(), String> {
    #[cfg(windows)]
    {
        if let Some(pid) = record.installer_pid {
            stop_setup(data_dir, pid);
        }
        let mut args = vec!["/P", "/R", "/UPDATE"];
        if std::env::args().any(|arg| arg == crate::commands::AUTOSTART_ARG) {
            args.extend(["/ARGS", crate::commands::AUTOSTART_ARG]);
        }
        start_setup(data_dir, bytes, &args).map(|_| ())
    }
    #[cfg(not(windows))]
    {
        let _ = (data_dir, record, bytes);
        Err("这个平台启动时不补装".to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // minisign-verify 文档里的公开测试数据：对 b"test" 的签名。
    const KEY: &str =
        "untrusted comment: test\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";
    const SIGNATURE: &str = "untrusted comment: signature from minisign secret key\nRWQf6LRCGA9i59SLOFxz6NxvASXDJeRtuZykwQepbDEGt87ig1BNpWaVWuNrm73YiIiJbq71Wi+dP9eKL8OC351vwIasSSbXxwA=\ntrusted comment: timestamp:1555779966\tfile:test\nQtKMXWyYcwdpZAlPF7tE2ENJkRd1ujvKjlj1m9RtHTBnZPa5WKU5uWRs5GoP5M/VqE81QFuMKI5k/SfNQUaOAA==";

    fn wrap(text: &str) -> String {
        base64::engine::general_purpose::STANDARD.encode(text)
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "zeppbridge-onexit-{name}-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap()
        ));
        std::fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn a_kept_package_is_used_only_while_its_signature_still_matches() {
        let dir = temp_dir("signature");
        keep_in(&dir, "9.0.0", &wrap(SIGNATURE), true, true, b"test").unwrap();
        let record = read_record(&dir).unwrap();
        assert_eq!(
            verified_package(&dir, &record, &wrap(KEY)).as_deref(),
            Some(b"test".as_slice())
        );
        std::fs::write(keep_dir(&dir).join(PACKAGE_FILE), b"tesT").unwrap();
        assert_eq!(verified_package(&dir, &record, &wrap(KEY)), None);
        assert!(!signature_matches(b"test", "not base64", &wrap(KEY)));
        assert!(!signature_matches(b"test", &wrap(SIGNATURE), ""));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unattended_install_needs_a_newer_version_the_switch_on_and_tries_left() {
        let current = semver::Version::new(3, 5, 0);
        let record = Record {
            version: "3.5.1".into(),
            signature: String::new(),
            portable: true,
            auto: true,
            attempts: 0,
            placed: false,
            installer_pid: None,
        };
        assert!(record.may_install(&current, true));
        assert!(!record.may_install(&current, false));
        for blocked in [
            Record {
                auto: false,
                ..record.clone()
            },
            Record {
                attempts: MAX_ATTEMPTS,
                ..record.clone()
            },
            Record {
                version: "3.5.0".into(),
                ..record.clone()
            },
            Record {
                version: "3.4.9".into(),
                ..record.clone()
            },
            Record {
                version: "坏的".into(),
                ..record.clone()
            },
        ] {
            assert!(!blocked.may_install(&current, true), "{blocked:?}");
        }
    }

    #[test]
    fn a_new_package_replaces_the_old_one_and_its_attempts() {
        let dir = temp_dir("replace");
        keep_in(&dir, "3.5.1", "a", true, true, b"one").unwrap();
        let mut record = read_record(&dir).unwrap();
        record.attempts = MAX_ATTEMPTS;
        write_record(&dir, &record).unwrap();
        keep_in(&dir, "3.5.2", "b", true, false, b"two").unwrap();
        let record = read_record(&dir).unwrap();
        assert_eq!(
            (record.version.as_str(), record.attempts, record.auto),
            ("3.5.2", 0, false)
        );
        discard(&dir);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
