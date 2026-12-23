//! `web`：在浏览器里看本机数据（只读）。
//!
//! 界面要在编译时打包进来（`--features web-ui`）；没打包的构建照样认得这个命令，
//! 只是说清楚缺了什么。监听地址和 token 只认环境变量，和 `serve` 一样。

use super::*;
use zeppbridge_core::local_api::{self, WebAsset, WebError};

#[cfg(feature = "web-ui")]
include!(concat!(env!("OUT_DIR"), "/web_assets.rs"));
#[cfg(not(feature = "web-ui"))]
static ASSETS: &[(&str, bool, &[u8])] = &[];

fn asset(name: &str) -> Option<WebAsset> {
    let index = ASSETS
        .binary_search_by(|(path, _, _)| (*path).cmp(name))
        .ok()?;
    let (_, gzip, bytes) = ASSETS[index];
    Some(WebAsset { bytes, gzip })
}

pub(super) fn cmd_web(args: &[String]) -> u8 {
    if let Err(message) = Flags::parse(args).and_then(|flags| flags.reject_unknown(&[])) {
        return fail(false, EXIT_USAGE, "usage", &message);
    }
    let data_dir = match data_dir() {
        Ok(dir) => dir,
        Err(message) => return fail(false, EXIT_FAILED, "failed", &message),
    };
    let listen = std::env::var(local_api::WEB_LISTEN_ENV).ok();
    let token = std::env::var(local_api::WEB_TOKEN_ENV).ok();
    let server = local_api::parse_web_listen(listen.as_deref())
        .and_then(|address| local_api::start_web(data_dir, address, token.as_deref(), asset));
    let server = match server {
        Ok(server) => server,
        Err(error) => return web_fail(&error),
    };
    eprintln!("web: listening on http://{}", server.local_addr);
    if !server.local_addr.ip().is_loopback() {
        eprintln!("web: traffic is plain HTTP; put a TLS reverse proxy in front of it outside a trusted network");
    }
    // 库还没有、或者版本对不上：照样开着（补好以后刷新页面就行），但先说一声。
    if let Err((_, message)) = open_read_only() {
        eprintln!("web: nothing to show yet: {message}");
    }
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(error) => {
            server.stop();
            let message = format!("Could not start the async runtime: {error}");
            return fail(false, EXIT_FAILED, "failed", &message);
        }
    };
    let died = runtime.block_on(async {
        let shutdown = cmd_serve::shutdown_signal();
        tokio::pin!(shutdown);
        loop {
            tokio::select! {
                _ = &mut shutdown => return false,
                _ = tokio::time::sleep(Duration::from_millis(500)) => {
                    if !server.is_running() {
                        return true;
                    }
                }
            }
        }
    });
    server.stop();
    if died {
        eprintln!("web: the listener stopped unexpectedly");
        EXIT_FAILED
    } else {
        eprintln!("web: stopped");
        EXIT_OK
    }
}

fn web_fail(error: &WebError) -> u8 {
    eprintln!("web: {} ({})", error.message(), error.code());
    match error {
        WebError::InvalidListen(_) | WebError::NeedsToken | WebError::WeakToken => EXIT_USAGE,
        WebError::NoFrontend => {
            eprintln!("web: build it with `npm run build` and `cargo build -p zeppbridge-cli --features web-ui`");
            EXIT_FAILED
        }
        WebError::Bind(_) => EXIT_FAILED,
    }
}
