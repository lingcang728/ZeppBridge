//! 网页版（`zeppbridge-cli web`）：把界面和它要的只读查询放在一个 HTTP 端口上。
//!
//! 和 `serve` 的区别：那边是给程序拉数据的 REST（只有 GET、一把 Bearer token、每分钟限次数），
//! 这边是给人用的界面，所以有登录页、会话 cookie、静态文件和 `POST /ipc/<命令>`，
//! 连接可以复用。请求头的解析、token 比较和「猜错太多次就关一阵」与 `serve` 共用。
//!
//! 安全边界：
//! - 能跑的命令只有 [`crate::ui::READ_COMMANDS`]，库以只读方式打开；不读凭据、不联网；
//! - 永远要 token，只听本机时也要；
//! - cookie 是 HttpOnly + SameSite=Strict，会改变状态的请求再核对一遍来源；
//! - 日志只有方法、路径和状态码。

use super::http::{read_head, RequestHead};
use super::limit::{RateLimiter, Verdict};
use super::*;
use crate::ui::{self, error::AppError};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::time::Instant;

/// 监听地址的环境变量。不设 = 只听本机。
pub const WEB_LISTEN_ENV: &str = "ZEPPBRIDGE_WEB_LISTEN";
/// 登录用的 token（至少 [`MIN_PULL_TOKEN_CHARS`] 个字符）。
pub const WEB_TOKEN_ENV: &str = "ZEPPBRIDGE_WEB_TOKEN";
pub const WEB_DEFAULT_ADDRESS: &str = "127.0.0.1:43922";

const SESSION_COOKIE: &str = "zeppbridge_web";
/// 会话闲置这么久就要重新登录。会话只在内存里，重启服务也要重新登录。
const SESSION_IDLE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MAX_SESSIONS: usize = 64;
/// 同时处理的连接数。浏览器每个页面最多开 6 条。
const MAX_CONNECTIONS: usize = 64;
/// 一条复用的连接闲置多久就关。
const KEEP_ALIVE: Duration = Duration::from_secs(15);
const MAX_REQUESTS_PER_CONNECTION: usize = 1000;
/// `/ipc` 的参数最大的是几百个运动编号；登录表单更小。
const MAX_BODY_BYTES: usize = 64 * 1024;
const LOGIN_PAGE: &str = include_str!("web_login.html");
/// 首页里这一行让前端知道自己跑在网页版里（src/demo/early.ts）。
const RUNTIME_META: &str = r#"<meta name="zeppbridge-runtime" content="web">"#;
/// 和桌面 tauri.conf.json 的 CSP 相同，去掉 Tauri 自己的协议，不许被别的页面嵌套。
const CSP: &str = "default-src 'self'; connect-src 'self'; img-src 'self' blob: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

/// 打包进程序的一个前端文件。
#[derive(Debug, Clone, Copy)]
pub struct WebAsset {
    pub bytes: &'static [u8],
    pub gzip: bool,
}

/// 按路径（不带开头的 `/`）找文件。由可执行文件提供，core 不带前端。
pub type AssetLookup = fn(&str) -> Option<WebAsset>;

#[derive(Debug)]
pub enum WebError {
    InvalidListen(String),
    NeedsToken,
    WeakToken,
    NoFrontend,
    Bind(io::Error),
}

impl WebError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidListen(_) => "invalid_listen_address",
            Self::NeedsToken => "web_token_required",
            Self::WeakToken => "web_token_too_short",
            Self::NoFrontend => "frontend_missing",
            Self::Bind(error) if error.kind() == io::ErrorKind::AddrInUse => "port_in_use",
            Self::Bind(_) => "bind_failed",
        }
    }

    pub fn message(&self) -> String {
        match self {
            Self::InvalidListen(value) => format!(
                "{WEB_LISTEN_ENV}={value} is not an address like 127.0.0.1:43922 or 0.0.0.0:43922"
            ),
            Self::NeedsToken => format!(
                "Set {WEB_TOKEN_ENV} to a long random value (at least {MIN_PULL_TOKEN_CHARS} characters); it is what you sign in with"
            ),
            Self::WeakToken => format!(
                "{WEB_TOKEN_ENV} is shorter than {MIN_PULL_TOKEN_CHARS} characters; use a long random value"
            ),
            Self::NoFrontend => {
                "This build carries no web interface".to_string()
            }
            Self::Bind(error) => format!("Could not listen: {error}"),
        }
    }
}

/// 解析 [`WEB_LISTEN_ENV`]。`None` 或空白 = 只听本机。
pub fn parse_web_listen(value: Option<&str>) -> Result<SocketAddr, WebError> {
    let text = value.map(str::trim).filter(|value| !value.is_empty());
    let text = text.unwrap_or(WEB_DEFAULT_ADDRESS);
    text.parse()
        .map_err(|_| WebError::InvalidListen(text.to_string()))
}

struct WebContext {
    data_dir: PathBuf,
    token: String,
    assets: AssetLookup,
    index: Vec<u8>,
    sessions: Mutex<HashMap<String, Instant>>,
    limiter: RateLimiter,
}

/// 运行中的网页版服务。
pub struct WebServer {
    pub local_addr: SocketAddr,
    stop: Arc<AtomicBool>,
    handle: std::thread::JoinHandle<()>,
}

impl WebServer {
    pub fn is_running(&self) -> bool {
        !self.handle.is_finished()
    }

    pub fn stop(self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = self.handle.join();
    }
}

pub fn start_web(
    data_dir: PathBuf,
    listen: SocketAddr,
    token: Option<&str>,
    assets: AssetLookup,
) -> Result<WebServer, WebError> {
    let token = token.map(str::trim).filter(|value| !value.is_empty());
    let token = token.ok_or(WebError::NeedsToken)?;
    if token.chars().count() < MIN_PULL_TOKEN_CHARS {
        return Err(WebError::WeakToken);
    }
    let index = assets("index.html").ok_or(WebError::NoFrontend)?;
    let index = String::from_utf8(plain(index)).map_err(|_| WebError::NoFrontend)?;
    let context = Arc::new(WebContext {
        data_dir,
        token: token.to_string(),
        assets,
        index: index
            .replacen("<head>", &format!("<head>{RUNTIME_META}"), 1)
            .into_bytes(),
        sessions: Mutex::default(),
        limiter: RateLimiter::new(None),
    });
    let listener = TcpListener::bind(listen).map_err(WebError::Bind)?;
    let local_addr = listener.local_addr().map_err(WebError::Bind)?;
    listener.set_nonblocking(true).map_err(WebError::Bind)?;
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = stop.clone();
    let handle = std::thread::Builder::new()
        .name("zeppbridge-web".to_string())
        .spawn(move || accept_loop(&listener, &context, &thread_stop))
        .map_err(WebError::Bind)?;
    Ok(WebServer {
        local_addr,
        stop,
        handle,
    })
}

fn accept_loop(listener: &TcpListener, context: &Arc<WebContext>, stop: &Arc<AtomicBool>) {
    // 数的是活着的连接：Arc 的份数减去这里自己那一份。
    let live = Arc::new(());
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, peer)) => {
                if Arc::strong_count(&live) > MAX_CONNECTIONS
                    || stream.set_nonblocking(false).is_err()
                {
                    continue;
                }
                let (context, stop, ticket) = (context.clone(), stop.clone(), live.clone());
                let _ = std::thread::Builder::new()
                    .name("zeppbridge-web-conn".to_string())
                    .spawn(move || {
                        let _ticket = ticket;
                        // 对方中途断开很平常（切页时浏览器会取消请求），不值得记。
                        let _ = handle_connection(&stream, peer, &context, &stop);
                    });
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(error) => {
                eprintln!("web: accept failed: {error}");
                std::thread::sleep(ACCEPT_POLL_INTERVAL);
            }
        }
    }
}

fn handle_connection(
    stream: &TcpStream,
    peer: SocketAddr,
    context: &WebContext,
    stop: &AtomicBool,
) -> io::Result<()> {
    stream.set_nodelay(true)?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;
    let mut reader = BufReader::new(stream);
    for _ in 0..MAX_REQUESTS_PER_CONNECTION {
        // 两个请求之间可以等久一点；一旦开始发，就按 serve 的 2 秒读超时来。
        stream.set_read_timeout(Some(KEEP_ALIVE))?;
        if reader.fill_buf()?.is_empty() || stop.load(Ordering::SeqCst) {
            return Ok(());
        }
        stream.set_read_timeout(Some(Duration::from_secs(2)))?;
        let (head, response) = match read_request(&mut reader) {
            Ok((head, body)) => {
                let response = context.respond(&head, &body, peer);
                (Some(head), response)
            }
            Err(message) => (None, WebResponse::error(400, "bad_request", message)),
        };
        // 读坏了的请求后面接着什么说不准，不能再复用这条连接。
        let keep = head.as_ref().is_some_and(|head| {
            !head
                .header("connection")
                .is_some_and(|value| value.eq_ignore_ascii_case("close"))
        });
        if let Some(head) = &head {
            let path: String = head.path().chars().take(80).collect();
            if !path.starts_with("/assets/") {
                eprintln!("web: {} {path} {}", head.method, response.status);
            }
        }
        let head_only = head.as_ref().is_some_and(|head| head.method == "HEAD");
        response.write(stream, keep, head_only)?;
        if !keep {
            return Ok(());
        }
    }
    Ok(())
}

fn read_request<R: BufRead>(reader: &mut R) -> Result<(RequestHead, Vec<u8>), &'static str> {
    let capped = (MAX_REQUEST_LINE_BYTES + MAX_HEADER_TOTAL_BYTES + 2) as u64;
    let head = read_head(&mut reader.take(capped)).map_err(|_| "malformed request")?;
    if head.header("transfer-encoding").is_some() {
        return Err("chunked bodies are not accepted");
    }
    let lengths: Vec<&str> = head.headers("content-length").collect();
    let length = match lengths[..] {
        [] => 0,
        [value] if value.bytes().all(|byte| byte.is_ascii_digit()) => value
            .parse::<usize>()
            .map_err(|_| "invalid content length")?,
        _ => return Err("invalid content length"),
    };
    if length > MAX_BODY_BYTES {
        return Err("request body too large");
    }
    let mut body = vec![0; length];
    reader
        .read_exact(&mut body)
        .map_err(|_| "incomplete body")?;
    Ok((head, body))
}

impl WebContext {
    fn respond(&self, head: &RequestHead, body: &[u8], peer: SocketAddr) -> WebResponse {
        let path = head.path();
        match (head.method.as_str(), path) {
            ("GET" | "HEAD", "/health") => WebResponse::json(200, &json!({ "status": "ok" })),
            ("GET" | "HEAD", "/login") => login_page(200, head, None),
            ("POST", "/login") => self.login(head, body, peer),
            ("POST", "/logout") => self.logout(head),
            ("POST", _) if path.starts_with("/ipc/") => self.ipc(head, body, peer),
            ("GET" | "HEAD", "/") => match self.signed_in(head, peer) {
                Ok(()) => WebResponse::new(200, "text/html; charset=utf-8", self.index.clone()),
                Err(_) => WebResponse::redirect(&login_target(head)),
            },
            ("GET" | "HEAD", _) => self.asset(head, path),
            _ => WebResponse::error(405, "method_not_allowed", "method not allowed"),
        }
    }

    /// 前端文件是公开的代码，不含数据，登录前也能取（登录页自己不用它们）。
    /// 不认得的路径当成前端路由：回到根地址，由 `?route=` 换过去（src/demo/early.ts）。
    fn asset(&self, head: &RequestHead, path: &str) -> WebResponse {
        let name = path.trim_start_matches('/');
        if name == "index.html" {
            return WebResponse::redirect("/");
        }
        let Some(asset) = (self.assets)(name) else {
            return if name.starts_with("assets/") || name.contains('.') {
                WebResponse::error(404, "not_found", "no such file")
            } else {
                WebResponse::redirect(&format!("/?route={}", encode_component(&head.target)))
            };
        };
        let gzip = head
            .header("accept-encoding")
            .is_some_and(|value| value.to_ascii_lowercase().contains("gzip"));
        let mut response = if asset.gzip && gzip {
            let mut response = WebResponse::new(200, content_type(name), asset.bytes.to_vec());
            response.set("Content-Encoding", "gzip");
            response
        } else {
            WebResponse::new(200, content_type(name), plain(asset))
        };
        response.set("Vary", "Accept-Encoding");
        // 只有 assets/ 下的文件名带内容哈希。
        response.cache = if name.starts_with("assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "public, max-age=3600"
        };
        response
    }

    fn login(&self, head: &RequestHead, body: &[u8], peer: SocketAddr) -> WebResponse {
        if !same_origin(head) {
            return WebResponse::error(403, "cross_origin", "cross-origin request refused");
        }
        if let Verdict::Throttled(seconds) = self.limiter.admit(peer.ip()) {
            let mut response = login_page(429, head, Some(LoginProblem::Locked));
            response.set("Retry-After", &seconds.to_string());
            return response;
        }
        let body = String::from_utf8_lossy(body);
        let provided = form_value(&body, "token").unwrap_or_default();
        if !tokens_match(&self.token, provided.trim()) {
            self.limiter.record_failure(peer.ip());
            return login_page(401, head, Some(LoginProblem::Wrong));
        }
        let mut bytes = [0u8; TOKEN_RANDOM_BYTES];
        if getrandom::getrandom(&mut bytes).is_err() {
            return WebResponse::error(500, "no_random", "no secure random source");
        }
        let session = hex::encode(bytes);
        {
            let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            sessions.retain(|_, seen| seen.elapsed() < SESSION_IDLE);
            if sessions.len() >= MAX_SESSIONS {
                let oldest = sessions.iter().min_by_key(|(_, seen)| **seen);
                if let Some(oldest) = oldest.map(|(id, _)| id.clone()) {
                    sessions.remove(&oldest);
                }
            }
            sessions.insert(session.clone(), Instant::now());
        }
        let route = head.query_value("route").filter(|route| local_route(route));
        let mut response = WebResponse::redirect(&match route {
            Some(route) => format!("/?route={}", encode_component(&route)),
            None => "/".to_string(),
        });
        response.set(
            "Set-Cookie",
            &cookie(head, &session, SESSION_IDLE.as_secs()),
        );
        response
    }

    fn logout(&self, head: &RequestHead) -> WebResponse {
        if !same_origin(head) {
            return WebResponse::error(403, "cross_origin", "cross-origin request refused");
        }
        if let Some(session) = session_of(head) {
            let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            sessions.remove(session);
        }
        let mut response = WebResponse::redirect("/login");
        response.set("Set-Cookie", &cookie(head, "", 0));
        response
    }

    /// 有会话 cookie，或者带着 token 的 `Authorization: Bearer`（反向代理、脚本）。
    fn signed_in(&self, head: &RequestHead, peer: SocketAddr) -> Result<(), WebResponse> {
        if let Some(session) = session_of(head) {
            let mut sessions = self.sessions.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(seen) = sessions.get_mut(session) {
                if seen.elapsed() < SESSION_IDLE {
                    *seen = Instant::now();
                    return Ok(());
                }
                sessions.remove(session);
            }
        }
        if let Some(provided) = head.header("authorization").and_then(bearer_value) {
            if let Verdict::Throttled(_) = self.limiter.admit(peer.ip()) {
                return Err(WebResponse::error(429, "rate_limited", "retry later"));
            }
            if tokens_match(&self.token, provided) {
                return Ok(());
            }
            self.limiter.record_failure(peer.ip());
        }
        Err(WebResponse::error(401, "unauthorized", "sign in first"))
    }

    fn ipc(&self, head: &RequestHead, body: &[u8], peer: SocketAddr) -> WebResponse {
        if let Err(response) = self.signed_in(head, peer) {
            return response;
        }
        if !same_origin(head) {
            return WebResponse::error(403, "cross_origin", "cross-origin request refused");
        }
        let command = head.path().trim_start_matches("/ipc/");
        let args = if body.is_empty() {
            Ok(json!({}))
        } else {
            serde_json::from_slice(body)
        };
        let result = match args {
            Ok(args) => self.run(command, &args),
            Err(_) => Err(AppError::new(ui::BAD_ARGUMENTS, "参数不是有效的 JSON")),
        };
        match result {
            Ok(value) => {
                let mut response = WebResponse::json(200, &value);
                response.compress_for(head);
                response
            }
            Err(error) => {
                let status = if error.code == ui::UNSUPPORTED {
                    501
                } else {
                    422
                };
                WebResponse::json(status, &error)
            }
        }
    }

    fn run(&self, command: &str, args: &serde_json::Value) -> Result<serde_json::Value, AppError> {
        // 先认命令再开库：不支持的命令不该因为库的状态报出别的错。
        if !ui::READ_COMMANDS.contains(&command) {
            return Err(AppError::new(
                ui::UNSUPPORTED,
                "网页版没有这个操作，请使用桌面应用",
            ));
        }
        let db = Database::open_read_only(self.data_dir.join("zepp.db"))?;
        ui::dispatch(&db, &self.data_dir, command, args)
    }
}

fn plain(asset: WebAsset) -> Vec<u8> {
    if !asset.gzip {
        return asset.bytes.to_vec();
    }
    let mut out = Vec::new();
    // 内容是编译时压好的，解不开只可能是程序坏了；那就给空的。
    let _ = flate2::read::GzDecoder::new(asset.bytes).read_to_end(&mut out);
    out
}

/// 请求是不是从这个页面自己发出来的。
///
/// `Sec-Fetch-Site` 由浏览器写、脚本改不了，有它就以它为准（HTTPS 和 localhost 才有）；
/// 否则比 `Origin` 和 `Host`。反向代理改写过 `Host` 时看它留下的 `X-Forwarded-Host`——
/// 别的站点的脚本加不上这个头（会先触发预检，而这里从不放行预检）。
/// 两个都没有的不是浏览器（curl、脚本），没有 cookie 可借，放行。
fn same_origin(head: &RequestHead) -> bool {
    if let Some(site) = head.header("sec-fetch-site") {
        return site == "same-origin" || site == "none";
    }
    let Some(origin) = head.header("origin") else {
        return true;
    };
    let Some((_, authority)) = origin.split_once("://") else {
        return false;
    };
    ["host", "x-forwarded-host"]
        .into_iter()
        .filter_map(|name| head.header(name))
        .any(|host| host.eq_ignore_ascii_case(authority))
}

fn session_of(head: &RequestHead) -> Option<&str> {
    head.headers("cookie")
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(name, _)| *name == SESSION_COOKIE)
        .map(|(_, value)| value)
}

fn cookie(head: &RequestHead, value: &str, max_age: u64) -> String {
    let secure = head
        .header("x-forwarded-proto")
        .is_some_and(|proto| proto.eq_ignore_ascii_case("https"));
    format!(
        "{SESSION_COOKIE}={value}; Path=/; Max-Age={max_age}; HttpOnly; SameSite=Strict{}",
        if secure { "; Secure" } else { "" }
    )
}

/// 登录后要回到的那一页：只收站内路径。
fn local_route(route: &str) -> bool {
    route.starts_with('/')
        && !route.starts_with("//")
        && !route.contains('\\')
        && !route.chars().any(char::is_control)
}

fn login_target(head: &RequestHead) -> String {
    match head.query_value("route").filter(|route| local_route(route)) {
        Some(route) => format!("/login?route={}", encode_component(&route)),
        None => "/login".to_string(),
    }
}

enum LoginProblem {
    Wrong,
    Locked,
}

/// 登录页是一张不带脚本的静态页，中英两份文案，按浏览器语言选。
fn login_page(status: u16, head: &RequestHead, problem: Option<LoginProblem>) -> WebResponse {
    let chinese = head
        .header("accept-language")
        .is_some_and(|value| value.trim_start().to_ascii_lowercase().starts_with("zh"));
    let (lang, hint, label, button) = if chinese {
        (
            "zh-CN",
            "输入这台服务器的访问 token（ZEPPBRIDGE_WEB_TOKEN）。",
            "访问 token",
            "登录",
        )
    } else {
        (
            "en",
            "Enter this server's access token (ZEPPBRIDGE_WEB_TOKEN).",
            "Access token",
            "Sign in",
        )
    };
    let problem = match (problem, chinese) {
        (None, _) => "",
        (Some(LoginProblem::Wrong), true) => "token 不对，再试一次。",
        (Some(LoginProblem::Wrong), false) => "That token is not right. Try again.",
        (Some(LoginProblem::Locked), true) => "错误次数太多，过一会儿再试。",
        (Some(LoginProblem::Locked), false) => "Too many failed attempts. Try again later.",
    };
    // 填进去的都是上面的常量和编码过的路径，没有来自请求的原文。
    let action = login_target(head);
    let page = LOGIN_PAGE
        .replace("{lang}", lang)
        .replace("{action}", &action)
        .replace("{hint}", hint)
        .replace("{label}", label)
        .replace("{button}", button)
        .replace("{problem}", problem);
    WebResponse::new(status, "text/html; charset=utf-8", page.into_bytes())
}

/// 从 `a=1&b=2` 里取一个值（登录表单和查询串同一种编码）。
pub(super) fn form_value(text: &str, name: &str) -> Option<String> {
    let raw = text
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(key, _)| *key == name)?
        .1;
    let mut out = Vec::with_capacity(raw.len());
    let bytes = raw.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'%' => {
                let high = hex_value(*bytes.get(index + 1)?)?;
                let low = hex_value(*bytes.get(index + 2)?)?;
                out.push((high << 4) | low);
                index += 2;
            }
            b'+' => out.push(b' '),
            byte => out.push(byte),
        }
        index += 1;
    }
    String::from_utf8(out).ok()
}

fn encode_component(text: &str) -> String {
    text.bytes().fold(String::new(), |mut out, byte| {
        if byte.is_ascii_alphanumeric() || b"-_.~/".contains(&byte) {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
        out
    })
}

fn content_type(name: &str) -> &'static str {
    match name.rsplit_once('.').map(|(_, extension)| extension) {
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("html") => "text/html; charset=utf-8",
        Some("json") => "application/json",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}

struct WebResponse {
    status: u16,
    content_type: &'static str,
    cache: &'static str,
    headers: Vec<(&'static str, String)>,
    body: Vec<u8>,
}

impl WebResponse {
    fn new(status: u16, content_type: &'static str, body: Vec<u8>) -> Self {
        Self {
            status,
            content_type,
            cache: "no-store",
            headers: Vec::new(),
            body,
        }
    }

    fn json<T: Serialize>(status: u16, value: &T) -> Self {
        match serde_json::to_vec(value) {
            Ok(body) => Self::new(status, "application/json", body),
            Err(_) => Self::new(500, "application/json", b"{}".to_vec()),
        }
    }

    fn error(status: u16, code: &str, message: &str) -> Self {
        Self::json(status, &json!({ "code": code, "message": message }))
    }

    fn redirect(location: &str) -> Self {
        let mut response = Self::new(303, "text/plain", Vec::new());
        response.set("Location", location);
        response
    }

    /// 值只能来自常量、编码过的路径或十六进制；换行一律去掉，头注入无从谈起。
    fn set(&mut self, name: &'static str, value: &str) {
        self.headers.push((name, value.replace(['\r', '\n'], "")));
    }

    /// 大的 JSON（逐秒序列、一年的指标）压一下再发。
    fn compress_for(&mut self, head: &RequestHead) {
        let accepts = head
            .header("accept-encoding")
            .is_some_and(|value| value.to_ascii_lowercase().contains("gzip"));
        if !accepts || self.body.len() < 1400 {
            return;
        }
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        if encoder.write_all(&self.body).is_ok() {
            if let Ok(body) = encoder.finish() {
                self.body = body;
                self.set("Content-Encoding", "gzip");
            }
        }
    }

    fn write(&self, mut stream: &TcpStream, keep: bool, head_only: bool) -> io::Result<()> {
        let reason = match self.status {
            200 => "OK",
            303 => "See Other",
            400 => "Bad Request",
            401 => "Unauthorized",
            403 => "Forbidden",
            404 => "Not Found",
            405 => "Method Not Allowed",
            422 => "Unprocessable Content",
            429 => "Too Many Requests",
            501 => "Not Implemented",
            _ => "Internal Server Error",
        };
        let mut head = format!(
            "HTTP/1.1 {} {reason}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: {}\r\nContent-Security-Policy: {CSP}\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: same-origin\r\nConnection: {}\r\n",
            self.status,
            self.content_type,
            self.body.len(),
            self.cache,
            if keep { "keep-alive" } else { "close" },
        );
        for (name, value) in &self.headers {
            let _ = write!(head, "{name}: {value}\r\n");
        }
        head.push_str("\r\n");
        stream.write_all(head.as_bytes())?;
        if !head_only {
            stream.write_all(&self.body)?;
        }
        stream.flush()
    }
}

#[cfg(test)]
#[path = "web_tests.rs"]
mod tests;
