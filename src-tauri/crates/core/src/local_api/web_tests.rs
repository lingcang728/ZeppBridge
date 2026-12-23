use super::*;
use std::io::Read;

const TOKEN: &str = "test-token-0123456789-abcdefghijkl";

fn assets(name: &str) -> Option<WebAsset> {
    let bytes: &'static [u8] = match name {
        "index.html" => b"<html><head><title>x</title></head></html>",
        "assets/app-1.js" => b"let a;",
        _ => return None,
    };
    Some(WebAsset { bytes, gzip: false })
}

/// 自己的临时目录，用完删掉。
struct TempDir(std::path::PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let next = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let name = format!("zeppbridge-web-{}-{next}", std::process::id());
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

struct Running {
    server: Option<WebServer>,
    address: SocketAddr,
    dir: TempDir,
}

impl Drop for Running {
    fn drop(&mut self) {
        if let Some(server) = self.server.take() {
            server.stop();
        }
    }
}

fn running() -> Running {
    let dir = TempDir::new();
    drop(Database::new(dir.path().join("zepp.db")).unwrap());
    let listen = "127.0.0.1:0".parse().unwrap();
    let server = start_web(dir.path().to_path_buf(), listen, Some(TOKEN), assets).unwrap();
    Running {
        address: server.local_addr,
        server: Some(server),
        dir,
    }
}

impl Running {
    /// 发一段原始请求，读到对方关连接为止。
    fn raw(&self, request: &str) -> String {
        let mut stream = TcpStream::connect(self.address).unwrap();
        stream.write_all(request.as_bytes()).unwrap();
        let mut out = Vec::new();
        let _ = stream.read_to_end(&mut out);
        String::from_utf8_lossy(&out).into_owned()
    }

    fn send(&self, method: &str, target: &str, headers: &str, body: &str) -> String {
        self.raw(&format!(
            "{method} {target} HTTP/1.1\r\nHost: box:1\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{body}",
            body.len()
        ))
    }

    fn sign_in(&self) -> String {
        let response = self.send("POST", "/login", "", &format!("token={TOKEN}"));
        assert!(response.starts_with("HTTP/1.1 303"), "{response}");
        let cookie = response
            .lines()
            .find_map(|line| line.strip_prefix("Set-Cookie: "))
            .unwrap();
        assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        format!("Cookie: {}\r\n", cookie.split(';').next().unwrap())
    }
}

#[test]
fn it_refuses_to_start_without_a_long_token() {
    let start = |token| {
        start_web(
            std::env::temp_dir(),
            "127.0.0.1:0".parse().unwrap(),
            token,
            assets,
        )
        .err()
        .unwrap()
        .code()
    };
    assert_eq!(start(None), "web_token_required");
    assert_eq!(start(Some("  ")), "web_token_required");
    assert_eq!(start(Some("short")), "web_token_too_short");
}

#[test]
fn the_page_and_the_data_need_a_session_but_the_code_does_not() {
    let web = running();
    let page = web.send("GET", "/", "", "");
    assert!(page.starts_with("HTTP/1.1 303") && page.contains("Location: /login\r\n"));
    assert!(web
        .send("POST", "/ipc/get_user_prefs", "", "{}")
        .starts_with("HTTP/1.1 401"));
    let code = web.send("GET", "/assets/app-1.js", "", "");
    assert!(code.starts_with("HTTP/1.1 200") && code.contains("immutable"));

    let cookie = web.sign_in();
    let page = web.send("GET", "/", &cookie, "");
    assert!(page.contains(RUNTIME_META) && page.contains("no-store"));
    let prefs = web.send("POST", "/ipc/get_user_prefs", &cookie, "{}");
    assert!(prefs.starts_with("HTTP/1.1 200") && prefs.contains("retention_days"));
}

#[test]
fn a_bearer_token_works_and_a_wrong_one_does_not() {
    let web = running();
    let good = format!("Authorization: Bearer {TOKEN}\r\n");
    assert!(web
        .send("POST", "/ipc/get_user_prefs", &good, "")
        .starts_with("HTTP/1.1 200"));
    assert!(web
        .send(
            "POST",
            "/ipc/get_user_prefs",
            "Authorization: Bearer no\r\n",
            ""
        )
        .starts_with("HTTP/1.1 401"));
}

#[test]
fn guessing_the_token_is_locked_out() {
    let web = running();
    let statuses: Vec<String> = (0..12)
        .map(|_| web.send("POST", "/login", "", "token=wrong")[9..12].to_string())
        .collect();
    assert_eq!(statuses.first().unwrap(), "401");
    assert_eq!(statuses.last().unwrap(), "429");
    // 关着的时候对的 token 也不行，否则就能靠它分辨猜中没有。
    assert!(web
        .send("POST", "/login", "", &format!("token={TOKEN}"))
        .starts_with("HTTP/1.1 429"));
}

#[test]
fn signing_out_ends_the_session() {
    let web = running();
    let cookie = web.sign_in();
    web.send("POST", "/logout", &cookie, "");
    assert!(web
        .send("POST", "/ipc/get_user_prefs", &cookie, "")
        .starts_with("HTTP/1.1 401"));
}

#[test]
fn other_sites_cannot_use_the_session() {
    let web = running();
    let cookie = web.sign_in();
    let status = |headers: &str| {
        web.send(
            "POST",
            "/ipc/get_user_prefs",
            &format!("{cookie}{headers}"),
            "",
        )[9..12]
            .to_string()
    };
    assert_eq!(status("Origin: http://box:1\r\n"), "200");
    assert_eq!(status("Origin: http://evil.example\r\n"), "403");
    assert_eq!(status("Origin: null\r\n"), "403");
    assert_eq!(status("Sec-Fetch-Site: cross-site\r\n"), "403");
    assert_eq!(status("Sec-Fetch-Site: same-origin\r\n"), "200");
}

#[test]
fn writes_are_unsupported_and_bad_arguments_are_named() {
    let web = running();
    let cookie = web.sign_in();
    let refused = web.send("POST", "/ipc/clear_auth", &cookie, "{}");
    assert!(refused.starts_with("HTTP/1.1 501") && refused.contains(ui::UNSUPPORTED));
    let wrong = web.send("POST", "/ipc/get_heart_rate_series", &cookie, "{}");
    assert!(wrong.starts_with("HTTP/1.1 422") && wrong.contains("hours"));
    let broken = web.send("POST", "/ipc/get_heart_rate_series", &cookie, "{");
    assert!(broken.starts_with("HTTP/1.1 422"));
}

#[test]
fn a_command_leaves_the_library_as_it_was() {
    let web = running();
    let path = web.dir.path().join("zepp.db");
    let before = std::fs::read(&path).unwrap();
    let cookie = web.sign_in();
    web.send("POST", "/ipc/get_app_status", &cookie, "{}");
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[test]
fn odd_requests_are_refused() {
    let web = running();
    for request in [
        "GET / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n",
        "POST /login HTTP/1.1\r\nContent-Length: 70000\r\n\r\n",
        "POST /login HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nab",
        "POST /login HTTP/1.1\r\nContent-Length: +1\r\n\r\na",
    ] {
        assert!(web.raw(request).starts_with("HTTP/1.1 400"), "{request}");
    }
    assert!(web
        .send("GET", "/assets/../zepp.db", "", "")
        .starts_with("HTTP/1.1 404"));
    assert!(web.send("PUT", "/", "", "").starts_with("HTTP/1.1 405"));
}

#[test]
fn deep_links_go_through_the_front_page_and_survive_signing_in() {
    let web = running();
    let deep = web.send("GET", "/sleep?day=1", "", "");
    assert!(
        deep.contains("Location: /?route=/sleep%3Fday%3D1\r\n"),
        "{deep}"
    );
    let login = web.send("GET", "/?route=/sleep%3Fday%3D1", "", "");
    assert!(login.contains("Location: /login?route=/sleep%3Fday%3D1\r\n"));
    let back = |route: &str| {
        web.send(
            "POST",
            &format!("/login?route={route}"),
            "",
            &format!("token={TOKEN}"),
        )
    };
    assert!(back("/sleep").contains("Location: /?route=/sleep\r\n"));
    assert!(back("//evil.example").contains("Location: /\r\n"));
    assert!(back("https://evil.example").contains("Location: /\r\n"));
}

#[test]
fn one_connection_carries_several_requests() {
    let web = running();
    let response =
        web.raw("GET /health HTTP/1.1\r\n\r\nGET /health HTTP/1.1\r\nConnection: close\r\n\r\n");
    assert_eq!(response.matches("HTTP/1.1 200 OK").count(), 2);
}
