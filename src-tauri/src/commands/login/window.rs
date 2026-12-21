//! 登录窗口：创建、活动探测、按 epoch 关闭。

use super::*;

// 只看应用主动打开的两个入口各自的首个主文档响应。表单提交和验证码页
// 即使返回 4xx，也不能触发第二次导航或关闭窗口。
#[cfg(target_os = "linux")]
#[derive(Default, PartialEq)]
enum EntryResponse {
    #[default]
    Primary,
    Retry,
    Alternate,
    Done,
}

#[derive(Default)]
pub(super) struct LoginWindowEvents {
    pub third_party_blocked: AtomicBool,
    pub failure: std::sync::OnceLock<AppError>,
    #[cfg(target_os = "linux")]
    entry: std::sync::Mutex<EntryResponse>,
}

impl LoginWindowEvents {
    // 返回 true 时拦下这份错误响应，避免 WebKit 把它当作页面或下载。
    #[cfg(target_os = "linux")]
    pub(super) fn handle_entry_response(&self, status: u32) -> bool {
        // about:blank 没有 HTTP 状态码。重定向由 WebKit 和导航白名单处理。
        if status < 200 || (300..400).contains(&status) {
            return false;
        }
        let mut entry = self.entry.lock().unwrap();
        if !matches!(*entry, EntryResponse::Primary | EntryResponse::Alternate) {
            return false;
        }
        if !(400..600).contains(&status) {
            *entry = EntryResponse::Done;
            return false;
        }
        if *entry == EntryResponse::Primary {
            *entry = EntryResponse::Retry;
        } else {
            *entry = EntryResponse::Done;
            self.load_failed();
        }
        true
    }

    #[cfg(target_os = "linux")]
    pub(super) fn needs_http_fallback(&self) -> bool {
        *self.entry.lock().unwrap() == EntryResponse::Retry
    }

    #[cfg(target_os = "linux")]
    pub(super) fn begin_alternate(&self) {
        *self.entry.lock().unwrap() = EntryResponse::Alternate;
    }

    #[cfg(target_os = "linux")]
    pub fn tls_failed(&self) {
        let _ = self.failure.set(AppError::new(
            "err.login.tls_failed",
            "无法验证登录页的证书，请检查系统时间、证书和代理或 VPN 后重试",
        ));
    }

    pub fn load_failed(&self) {
        let _ = self.failure.set(AppError::new(
            "err.login.page_load_failed",
            "登录页加载失败，请检查网络或代理后重试",
        ));
    }
}

#[cfg(target_os = "linux")]
fn start_webkit_login(view: &webkit2gtk::WebView, language: &str, events: Arc<LoginWindowEvents>) {
    use webkit2gtk::{NetworkError, PolicyError, WebContextExt, WebViewExt};

    // C.UTF-8 can surface as "C" in navigator.languages. The watchface site's
    // IntlProvider throws before mounting. Only change this private context.
    let Some(context) = view.context().filter(|context| context.is_ephemeral()) else {
        events.load_failed();
        return;
    };
    context.set_preferred_languages(&[language]);
    observe_login_responses(view, events.clone());
    let tls = events.clone();
    view.connect_load_failed_with_tls_errors(move |_, _, _, _| {
        tls.tls_failed();
        false
    });
    // WebKit also emits load-failed after a TLS error, and on ordinary
    // redirects or navigations rejected by our own policy.
    view.connect_load_failed(move |_, _, _, error| {
        if !error.matches(NetworkError::Cancelled)
            && !error.matches(PolicyError::FrameLoadInterruptedByPolicyChange)
        {
            events.load_failed();
        }
        false
    });
    view.load_uri(PRIMARY_LOGIN_URL);
}

#[cfg(target_os = "linux")]
fn observe_login_responses(view: &webkit2gtk::WebView, events: Arc<LoginWindowEvents>) {
    use webkit2gtk::{
        glib::Cast, PolicyDecisionExt, ResponsePolicyDecision, ResponsePolicyDecisionExt,
        URIResponseExt, WebViewExt,
    };

    // HTTP 403 可能提交为普通 HTML，也可能因 MIME 类型不受支持而根本没有
    // 可探测的文档。两种情况都不能依赖 load-failed 或页面脚本来识别。
    view.connect_decide_policy(move |_, decision, _| {
        let handled = decision
            .downcast_ref::<ResponsePolicyDecision>()
            .filter(|policy| policy.is_main_frame_main_resource())
            .and_then(|policy| policy.response())
            .is_some_and(|response| events.handle_entry_response(response.status_code()));
        if handled {
            decision.ignore();
        }
        handled
    });
}

pub(super) fn build_login_window(
    app: &AppHandle,
    locale: &str,
    events: Arc<LoginWindowEvents>,
) -> std::result::Result<WebviewWindow, AppError> {
    // Install the language and failure handlers before the first HTTPS request.
    // The navigation allowlist still rejects about: URLs from the page.
    let initial = if cfg!(target_os = "linux") {
        "about:blank"
    } else {
        PRIMARY_LOGIN_URL
    };
    let url = initial
        .parse()
        .map_err(|_| AppError::new("err.login.bad_url", "登录地址无效"))?;
    let app_for_new_window = app.clone();
    let navigation = events.clone();
    let popup = events.clone();
    let banner_script = LOGIN_BANNER_SCRIPT.replace(
        "__ZEPPBRIDGE_BANNER_TEXT__",
        &serde_json::to_string(login_banner_text(locale)).unwrap_or_else(|_| "\"\"".into()),
    );
    // The zepp-login capability is only window-close + event-listen, and it
    // has no `remote` URLs. A page loaded from watchface.zepp.com therefore
    // cannot invoke app commands: Tauri 2 requires an explicit remote
    // capability for that, and we do not add one. Do not "fix" this isolation
    // by granting remote IPC.
    let window = WebviewWindowBuilder::new(app, LOGIN_WINDOW_LABEL, WebviewUrl::External(url))
        .title(login_window_title(locale))
        // A login attempt must not inherit a previous account's cookies or
        // localStorage. OAuth popups still stay in this one WebView session,
        // but closing it discards the session instead of silently reusing it
        // for the next account.
        .incognito(true)
        // 登录表单可能在子框架里，两边都要挂上活动标记。
        .initialization_script_for_all_frames(LOGIN_ACTIVITY_SCRIPT)
        // 第三方登录按钮先在页面上藏起来；Zepp 改版让选择器失效时，下面的
        // 导航拦截兜底，并告诉用户为什么点了没反应。
        .initialization_script_for_all_frames(HIDE_THIRD_PARTY_SCRIPT)
        .initialization_script(&banner_script)
        .inner_size(920.0, 760.0)
        .min_inner_size(420.0, 520.0)
        .resizable(true)
        .on_navigation(move |url| {
            let allowed = is_allowed_login_url(url.as_str());
            if !allowed {
                log_blocked_login_url("navigation", url);
                if is_third_party_auth_page(url.as_str()) {
                    navigation.third_party_blocked.store(true, Ordering::SeqCst);
                }
            }
            allowed
        })
        // A sign-in page that switches to `target=_blank` must not escape to
        // the system browser because the resulting Zepp cookies would live in
        // a different browser profile.
        .on_new_window(move |url, _features| {
            if !is_allowed_login_url(url.as_str()) {
                log_blocked_login_url("new-window", &url);
                if is_third_party_auth_page(url.as_str()) {
                    popup.third_party_blocked.store(true, Ordering::SeqCst);
                }
                return NewWindowResponse::Deny;
            }
            if let Some(window) = app_for_new_window.get_webview_window(LOGIN_WINDOW_LABEL) {
                if window.navigate(url).is_err() {
                    popup.load_failed();
                }
            }
            NewWindowResponse::Deny
        })
        .build()
        .map_err(|error| {
            AppError::new(
                "err.login.window_failed",
                format!("无法打开登录窗口：{error}"),
            )
        })?;
    #[cfg(target_os = "linux")]
    {
        let language = login_locale_key(locale);
        let pending = events.clone();
        if window
            .with_webview(move |webview| start_webkit_login(&webview.inner(), language, pending))
            .is_err()
        {
            events.load_failed();
        }
    }
    crate::diagnostics::log("Zepp login: opened private sign-in window");
    Ok(window)
}

/// 这一页有没有人在用：`Some(true)` 空闲，`Some(false)` 有人，`None` 问不出来。
///
/// 三态是有意的。答不上来的时候既不能当成有人用——那样「主登录页压根没渲染
/// 出来」的人永远等不到备用页；也不能当成空闲——那样一次超时就足以把正在等
/// 验证码的人导走。所以问不出来就什么都不做，下一轮再问。
pub(super) async fn login_page_activity(window: &WebviewWindow) -> Option<bool> {
    const SCRIPT: &str = r#"(function(){
  try {
    var typed = false;
    var fields = document.querySelectorAll('input, textarea');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      if (field.type === 'hidden') { continue; }
      if (field.value && String(field.value).length > 0) { typed = true; break; }
    }
    return JSON.stringify({ idle: !window.__zeppbridgeInteracted && !typed });
  } catch (e) { return JSON.stringify({ idle: false }); }
})()"#;

    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let sent = std::sync::Mutex::new(Some(tx));
    window
        .eval_with_callback(SCRIPT, move |raw| {
            if let Some(tx) = sent.lock().ok().and_then(|mut guard| guard.take()) {
                let _ = tx.send(decode_eval_string(&raw));
            }
        })
        .ok()?;
    let raw = tokio::time::timeout(COOKIE_EVAL_TIMEOUT, rx)
        .await
        .ok()
        .and_then(Result::ok)?;
    serde_json::from_str::<Value>(&raw)
        .ok()?
        .get("idle")
        .and_then(Value::as_bool)
}

pub(super) fn current_page_url(window: &WebviewWindow) -> String {
    window
        .url()
        .map(|url| url.to_string())
        .unwrap_or_else(|_| PRIMARY_LOGIN_URL.to_string())
}

pub(super) fn close_login_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = window.close();
    }
}

pub(super) fn closer_epoch_owns_the_window(closer: u64, active: u64) -> bool {
    closer == active
}

pub(super) fn close_login_window_for_epoch(app: &AppHandle, epoch: u64) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if closer_epoch_owns_the_window(epoch, state.login.epoch.load(Ordering::SeqCst)) {
        close_login_window(app);
    }
}

/// 等这一轮该做什么：标签空出来了、还得再等、还是等不到了。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CloseWait {
    /// `zepp-login` 这个标签已经没人占，可以建新窗口。
    Released,
    /// 还占着，但没等够，下一轮再看。
    KeepWaiting,
    /// 等到超时都没让出来。
    TimedOut,
}

pub(super) fn close_wait_step(window_still_registered: bool, elapsed: Duration) -> CloseWait {
    if !window_still_registered {
        return CloseWait::Released;
    }
    if elapsed >= LOGIN_WINDOW_CLOSE_TIMEOUT {
        return CloseWait::TimedOut;
    }
    CloseWait::KeepWaiting
}

/// 关掉上一个登录窗口，并等到它的标签真的被交还。
///
/// `WebviewWindow::close()` 只是往主线程的事件循环里投一条关闭消息就返回了；
/// 窗口和它的 webview 要等主线程处理完、发出 `Destroyed`，才会从 manager 的
/// 表里摘掉。而登录窗口用的是固定标签 `zepp-login`，所以紧接着拿同一个标签去
/// build，撞上的是「a webview with label `zepp-login` already exists」。
///
/// 这正是「登录窗口已经开着时再点一次重新认证」的下场：旧窗口被关掉了，新窗口
/// 没建起来，界面只说一句「无法打开登录窗口」——用户手上什么都不剩。
///
/// 另一条路是复用旧窗口、直接把它导航到登录页，那样就不用等。但登录窗口是
/// `.incognito(true)` 的隔离会话，复用等于把上一个账号的会话留着——这恰恰是
/// f8f6150 要根除的东西。所以这里选择关掉再等。
pub(super) async fn close_login_window_and_wait(app: &AppHandle) -> bool {
    close_login_window(app);
    let started = std::time::Instant::now();
    loop {
        match close_wait_step(
            app.get_webview_window(LOGIN_WINDOW_LABEL).is_some(),
            started.elapsed(),
        ) {
            CloseWait::Released => return true,
            CloseWait::TimedOut => return false,
            CloseWait::KeepWaiting => tokio::time::sleep(LOGIN_WINDOW_CLOSE_POLL).await,
        }
    }
}
