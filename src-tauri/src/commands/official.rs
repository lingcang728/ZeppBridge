//! Zepp 官方授权：用系统浏览器授权，轮询中转站领令牌，存进系统凭据存储。
//!
//! 和旧通道的网页登录（`login/`）互不相干：那边是嵌入式 WebView 登录账号、读
//! `api-mifit` 令牌；这里走系统浏览器，所以 Google / 小米 / Facebook / Apple
//! 这些在嵌入式窗口里点不动的第三方登录都能用。两边的令牌各存各的。

use crate::app_state::AppState;
use crate::ipc_error::AppError;
use crate::ipc_types::{mask_user_id, AccountBrief, AccountPair};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use zeppbridge_core::models::ZeppBridgeError;
use zeppbridge_core::official::{
    invalidate_pending_logins, AuthorizationRequest, ClaimOutcome, OfficialClient, OfficialStore,
    AUTHORIZATION_WINDOW_SECONDS,
};

mod recovery;
pub use recovery::recover_official_credentials;

pub const OFFICIAL_EVENT: &str = "official://status";

/// 领令牌的间隔。用户在浏览器里点完同意到桌面端发现，最多差这么久。
const CLAIM_INTERVAL: Duration = Duration::from_secs(2);

/// 连续这么多次连不上中转站，就在界面上明说，不再干等（约 2–60 秒，看是立刻
/// 被拒还是等到超时）。以前网络错误一律静默重试，用户看到的是浏览器里「已授权」、
/// App 里一直「等待授权」，最多等满 15 分钟也不知道原因。
const RELAY_UNREACHABLE_AFTER: u32 = 3;

/// 等待中要多说的一句，按码本地化；中文原文只兜底。
type Notice = (&'static str, &'static str);

const RELAY_UNREACHABLE: Notice = (
    "err.official.relay_unreachable",
    "浏览器那边可能已经授权了，但 ZeppBridge 连不上 zeppbridge.com 去领取结果。如果浏览器走了代理而 App 没走，请打开系统代理或让代理软件接管全部应用，然后点「立即检查」。",
);

/// 中转站只在浏览器打开授权页时才记下这次授权，在那之前领取一律是 404。连着这么多次
/// （约 10 秒）都是 404，就当浏览器没打开授权页，提示复制链接（#156）。
const BROWSER_NOT_OPENED_AFTER: u32 = 5;

const BROWSER_OPEN_FAILED: Notice = (
    "err.official.browser",
    "没能打开系统浏览器。请点「复制授权链接」，粘到浏览器地址栏里打开，在那里同意授权；这边会自动连上。",
);

const BROWSER_NOT_OPENED: Notice = (
    "err.official.browser_not_opened",
    "授权页好像没有在浏览器里打开。如果浏览器没弹出来，请点「复制授权链接」，粘到浏览器地址栏里打开；这边会自动连上。",
);

const STILL_PENDING: Notice = (
    "err.official.still_pending",
    "刚查过：中转站还没收到这次授权。请确认浏览器里已经点了同意并看到授权成功的页面；如果那是另一个浏览器窗口里的旧授权，请重新点一次授权。",
);

/// 正在进行的那次授权：取消旗标，和这次授权的起始地址（界面「复制授权链接」用）。
/// 同一时间只有一次。
struct Flow {
    cancel: Arc<AtomicBool>,
    start_url: String,
    notice: Option<Notice>,
    /// 「我已在网页授权，立即检查」：叫醒轮询，不等下一个间隔。
    wake: Arc<tokio::sync::Notify>,
}

static FLOW: Mutex<Option<Flow>> = Mutex::new(None);
#[cfg(test)]
static TEST_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize)]
pub struct OfficialStatus {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credential_recovery: Option<recovery::RecoveryStatus>,
    /// `idle` / `waiting` / `connected` / `needs_reauth` / `failed`
    pub state: String,
    /// 授权失败或无法读取已保存凭据时的错误码，界面按它取文案。
    pub message_code: Option<String>,
    /// 中文原文，界面取不到码时兜底，CLI 与日志用它。
    pub message: Option<String>,
    /// 只露后四位。
    pub user_id_masked: Option<String>,
    /// 官方资料里的昵称，让用户认出连的是哪个账号。
    pub nickname: Option<String>,
    pub connected_at: Option<i64>,
    /// 等待授权时的起始地址。里面只有 state 和领取密钥的哈希，可以放心复制到
    /// 无痕窗口里打开（换账号用）。
    pub authorize_url: Option<String>,
    /// 授权到的账号和高级数据不是同一个时，两边各是谁。
    pub conflict: Option<AccountPair>,
}

impl OfficialStatus {
    fn failed(code: &str, message: &str) -> Self {
        Self {
            credential_recovery: None,
            state: "failed".into(),
            message_code: Some(code.into()),
            message: Some(message.into()),
            user_id_masked: None,
            nickname: None,
            connected_at: None,
            authorize_url: None,
            conflict: None,
        }
    }
}

/// 正在等待的那次授权的起始地址和附带的一句；没有在等时为 `None`。
fn waiting_flow() -> Option<(String, Option<Notice>)> {
    FLOW.lock().ok().and_then(|flow| {
        flow.as_ref()
            .map(|flow| (flow.start_url.clone(), flow.notice))
    })
}

/// 换掉自己那一次授权附带的那句话。变了才返回 true（才值得再发一次状态）。
fn set_notice(mine: &Arc<AtomicBool>, notice: Option<Notice>) -> bool {
    let Ok(mut flow) = FLOW.lock() else {
        return false;
    };
    match flow.as_mut() {
        Some(current) if Arc::ptr_eq(&current.cancel, mine) && current.notice != notice => {
            current.notice = notice;
            true
        }
        _ => false,
    }
}

/// 等待中的下一句话：手动查过、还没结果就说「还没收到」；网络恢复后撤掉「连不上」，
/// 授权页打开了就撤掉「浏览器没打开」；其余保持原样，免得那句话在两次自动轮询之间一闪而过。
fn notice_after_pending(current: Option<Notice>, woken: bool) -> Option<Notice> {
    if woken {
        Some(STILL_PENDING)
    } else if current.is_some_and(|notice| {
        [RELAY_UNREACHABLE, BROWSER_OPEN_FAILED, BROWSER_NOT_OPENED].contains(&notice)
    }) {
        None
    } else {
        current
    }
}

/// 中转站说「没有这次授权」（404）之后怎么办。`seen`：中转站回过「还在等」，即授权页
/// 在浏览器里打开过；`unseen_replies`：到现在为止连着几次 404。
///
/// 中转站只在授权页被打开时才记下这次授权，所以**没见过**时的 404 不是过期，而是授权页
/// 根本没打开——以前一律当过期，Linux 上浏览器没弹出来时用户看到的就是「这次授权已
/// 过期」（#156）。接着等，过一会儿（或用户点了「立即检查」）提示复制链接自己打开。
/// 见过之后的 404 才是真的过期（或已经被领走）。
fn after_unknown_state(
    seen: bool,
    unseen_replies: u32,
    woken: bool,
    current: Option<Notice>,
) -> Unclaimed {
    if seen {
        return Unclaimed::Expired;
    }
    if current == Some(BROWSER_OPEN_FAILED) {
        return Unclaimed::KeepWaiting(current);
    }
    if woken || unseen_replies >= BROWSER_NOT_OPENED_AFTER {
        return Unclaimed::KeepWaiting(Some(BROWSER_NOT_OPENED));
    }
    // 领到了回答，网络就是通的。
    Unclaimed::KeepWaiting(current.filter(|notice| *notice != RELAY_UNREACHABLE))
}

/// `after_unknown_state` 的结论：真过期了，或者接着等、附带这一句。
#[derive(Debug, PartialEq)]
enum Unclaimed {
    Expired,
    KeepWaiting(Option<Notice>),
}

fn current_notice() -> Option<Notice> {
    waiting_flow().and_then(|(_, notice)| notice)
}

fn active_status(data_dir: &std::path::Path) -> Option<OfficialStatus> {
    if let Some(status) = recovery::status(data_dir) {
        return Some(status);
    }
    waiting_flow().map(|(url, notice)| OfficialStatus {
        credential_recovery: None,
        state: "waiting".into(),
        message_code: notice.map(|(code, _)| code.to_string()),
        message: notice.map(|(_, message)| message.to_string()),
        user_id_masked: None,
        nickname: None,
        connected_at: None,
        authorize_url: Some(url),
        conflict: None,
    })
}

fn stored_status(data_dir: &std::path::Path) -> OfficialStatus {
    active_status(data_dir).unwrap_or_else(|| stored_account_status(&OfficialStore::new(data_dir)))
}

fn stored_account_status(store: &OfficialStore) -> OfficialStatus {
    let meta = store.meta().ok().flatten();
    match meta {
        Some(meta) => {
            // An unreadable keyring needs repair. Only a missing token or a
            // rejected grant should send the user straight back to login.
            let (state, code) = if meta.needs_reauth {
                ("needs_reauth", None)
            } else {
                match store.load() {
                    Ok(Some(_)) if !meta.is_expired(chrono::Utc::now().timestamp()) => {
                        ("connected", None)
                    }
                    Err(ZeppBridgeError::CredentialStore(_)) => {
                        ("needs_reauth", Some("err.core.credential_store"))
                    }
                    _ => ("needs_reauth", None),
                }
            };
            OfficialStatus {
                credential_recovery: None,
                state: state.into(),
                message_code: code.map(str::to_owned),
                message: None,
                user_id_masked: Some(mask_user_id(&meta.user_id)),
                nickname: meta.nickname,
                connected_at: Some(meta.connected_at),
                authorize_url: None,
                conflict: None,
            }
        }
        None => OfficialStatus {
            credential_recovery: None,
            state: "idle".into(),
            message_code: None,
            message: None,
            user_id_masked: None,
            nickname: None,
            connected_at: None,
            authorize_url: None,
            conflict: None,
        },
    }
}

fn publish(app: &AppHandle, status: &OfficialStatus) {
    let _ = app.emit(OFFICIAL_EVENT, status);
}

#[tauri::command]
pub async fn get_official_status(
    state: tauri::State<'_, AppState>,
) -> Result<OfficialStatus, AppError> {
    // Never block a pending recovery choice on refreshing the previous login.
    if let Some(status) = active_status(&state.data_dir) {
        return Ok(status);
    }
    let data_dir = state.data_dir.clone();
    renew_if_expired(&data_dir).await;
    super::join_blocking(tokio::task::spawn_blocking(move || stored_status(&data_dir)).await)
}

/// 令牌已经过期：经中转站续一次。续上了就还是「已授权」；Zepp 明确拒绝时
/// resh_tokens 会把它标成要重新授权；暂时连不上就保持过期，界面照实说。
async fn renew_if_expired(data_dir: &std::path::Path) {
    let store = OfficialStore::new(data_dir);
    let now = chrono::Utc::now().timestamp();
    let expired = store
        .meta()
        .ok()
        .flatten()
        .is_some_and(|meta| !meta.needs_reauth && meta.is_expired(now));
    if !expired {
        return;
    }
    if let Ok(client) = OfficialClient::new() {
        let _ = zeppbridge_core::official::fresh_tokens(&store, &client, now).await;
    }
}

#[tauri::command]
pub async fn start_official_login(
    app: AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<OfficialStatus, AppError> {
    let request = AuthorizationRequest::new()
        .map_err(|_| AppError::new("err.official.failed", "无法生成这次授权的随机值"))?;
    let Some((cancel, generation, wake)) = begin_flow(request.start_url())? else {
        return Ok(stored_status(&state.data_dir));
    };
    // AppImage 里要先把运行时注入的库路径剥掉，浏览器才起得来（见 external_open.rs）。
    // 打不开不算失败（#156）：照样等着，把「复制授权链接」顶到前面，用户自己粘到浏览器里。
    // Linux 上要等打开程序的退出码（最多几秒），别占着异步线程。
    let opened = {
        let app = app.clone();
        let url = request.start_url();
        tauri::async_runtime::spawn_blocking(move || crate::external_open::open_url(&app, &url))
            .await
    };
    if !matches!(opened, Ok(Ok(()))) {
        crate::diagnostics::log("Official login: could not open the system browser");
        set_notice(&cancel, Some(BROWSER_OPEN_FAILED));
    }
    let waiting = stored_status(&state.data_dir);
    publish(&app, &waiting);
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn(async move {
        let outcome = poll_claim(&app, &data_dir, request, &cancel, &wake, generation).await;
        clear_flow_if(&cancel);
        if cancel.load(Ordering::SeqCst) {
            // 用户取消了（也许已经重新开始了一次）：这次的结果不再发布。
            return;
        }
        let status = match outcome {
            Some(failure) => failure,
            None => stored_status(&data_dir),
        };
        publish(&app, &status);
    });
    Ok(waiting)
}

/// 已有一次在等就返回 `None`（复用它）；否则登记新的一次，返回它的取消旗标、
/// 代次和叫醒轮询用的铃。
///
/// 锁里只决定「复用还是新建」；状态要等锁放开再算——`stored_status` 会再锁
/// 一次 FLOW，std 的 Mutex 不可重入，在锁里算就是死锁（代码审查 R04）。
#[allow(clippy::type_complexity)]
fn begin_flow(
    start_url: String,
) -> Result<Option<(Arc<AtomicBool>, u64, Arc<tokio::sync::Notify>)>, AppError> {
    let mut flow = FLOW
        .lock()
        .map_err(|_| AppError::new("err.official.failed", "官方授权状态异常，请重启应用后再试"))?;
    if flow.is_some() {
        return Ok(None);
    }
    let cancel = Arc::new(AtomicBool::new(false));
    let wake = Arc::new(tokio::sync::Notify::new());
    *flow = Some(Flow {
        cancel: cancel.clone(),
        start_url,
        notice: None,
        wake: wake.clone(),
    });
    // 新的一次登录作废之前所有在途的回执（R05）。
    let generation = invalidate_pending_logins();
    recovery::clear();
    Ok(Some((cancel, generation, wake)))
}

/// 只清掉自己那一次：取消后立刻重开的新授权不能被旧的轮询任务抹掉。
fn clear_flow_if(mine: &Arc<AtomicBool>) {
    if let Ok(mut flow) = FLOW.lock() {
        if flow
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(&current.cancel, mine))
        {
            *flow = None;
        }
    }
}

/// 一直领到有结果、超时或被取消。成功时令牌已存好，返回 `None`；否则返回要
/// 显示的失败状态（取消也算「没有失败」，回到闲置）。
async fn poll_claim(
    app: &AppHandle,
    data_dir: &std::path::Path,
    request: AuthorizationRequest,
    cancel: &Arc<AtomicBool>,
    wake: &tokio::sync::Notify,
    generation: u64,
) -> Option<OfficialStatus> {
    let client = match OfficialClient::new() {
        Ok(client) => client,
        Err(_) => {
            return Some(OfficialStatus::failed(
                "err.official.failed",
                "无法建立网络客户端",
            ))
        }
    };
    let deadline = Instant::now() + Duration::from_secs(AUTHORIZATION_WINDOW_SECONDS);
    let mut network_failures = 0u32;
    // 中转站回过「还在等」没有：回过才说明授权页在浏览器里打开过（见 after_unknown_state）。
    let mut seen = false;
    let mut unseen_replies = 0u32;
    loop {
        let woken = tokio::select! {
            _ = tokio::time::sleep(CLAIM_INTERVAL) => false,
            _ = wake.notified() => true,
        };
        if cancel.load(Ordering::SeqCst) {
            return None;
        }
        if Instant::now() >= deadline {
            return Some(OfficialStatus::failed(
                "err.official.timeout",
                "授权等待超时，请重新点一次授权",
            ));
        }
        let now = chrono::Utc::now().timestamp();
        match client
            .claim(&request.state, request.claim_secret(), now)
            .await
        {
            Ok(ClaimOutcome::Pending) => {
                network_failures = 0;
                seen = true;
                // 手动查的那一次无论变没变都回一句，界面上的「正在检查」才停得下来。
                if set_notice(cancel, notice_after_pending(current_notice(), woken)) || woken {
                    publish(app, &stored_status(data_dir));
                }
                continue;
            }
            // 网络抖一下不算失败，下一轮再领；连续几次都不通，或者用户手动查
            // 也不通，就把原因摆出来，但照样接着领——网络一恢复就能连上。
            Err(ZeppBridgeError::NetworkError(_)) => {
                network_failures += 1;
                if (woken || network_failures >= RELAY_UNREACHABLE_AFTER)
                    && (set_notice(cancel, Some(RELAY_UNREACHABLE)) || woken)
                {
                    publish(app, &stored_status(data_dir));
                }
                continue;
            }
            Ok(ClaimOutcome::Ready(tokens)) => {
                return save_verified(data_dir, &client, tokens, generation).await
            }
            Ok(ClaimOutcome::Denied) => {
                return Some(OfficialStatus::failed(
                    "err.official.denied",
                    "你没有同意授权，ZeppBridge 什么也没拿到",
                ))
            }
            Ok(ClaimOutcome::Busy) => {
                return Some(OfficialStatus::failed(
                    "err.official.busy",
                    "授权服务暂时繁忙，这次授权没有记下来。请过一会儿回到应用重新授权。如果你的 Zepp 账号是用邮箱或手机号注册的，也可以先在应用里用密码登录。",
                ))
            }
            Ok(ClaimOutcome::Failed) => {
                return Some(OfficialStatus::failed(
                    "err.official.rejected",
                    "Zepp 没有接受这次授权，请重试",
                ))
            }
            Ok(ClaimOutcome::Expired) => {
                network_failures = 0;
                unseen_replies += 1;
                match after_unknown_state(seen, unseen_replies, woken, current_notice()) {
                    Unclaimed::KeepWaiting(notice) => {
                        if set_notice(cancel, notice) || woken {
                            publish(app, &stored_status(data_dir));
                        }
                        continue;
                    }
                    Unclaimed::Expired => {
                        return Some(OfficialStatus::failed(
                            "err.official.expired",
                            "这次授权已过期，请重新点一次授权",
                        ))
                    }
                }
            }
            Err(ZeppBridgeError::Unavailable(_)) => {
                return Some(OfficialStatus::failed(
                    "err.official.not_enabled",
                    "官方授权服务尚未启用",
                ))
            }
            Err(_) => {
                return Some(OfficialStatus::failed(
                    "err.official.failed",
                    "授权中转站没有正常响应，请稍后重试",
                ))
            }
        }
    }
}

/// 用官方资料接口核对令牌能用，再存。
///
/// 401/403 是 Zepp 明确不认这把令牌：不存。资料接口别的失败（没开通这项、
/// 暂时连不上）不代表令牌坏了——换令牌那一步 Zepp 已经认过它——照存。
///
/// 存之前核对代次（R05）：等 claim / profile 的时候用户取消、断开或重新开始
/// 了，这次的令牌就不写，也不算失败。
async fn save_verified(
    data_dir: &std::path::Path,
    client: &OfficialClient,
    mut tokens: zeppbridge_core::official::OfficialTokens,
    generation: u64,
) -> Option<OfficialStatus> {
    let mut nickname = None;
    match client.profile(&tokens.access_token).await {
        Ok(profile) => {
            tokens.user_id = profile.user_id;
            nickname = profile.nickname;
        }
        Err(ZeppBridgeError::NeedsReauth(_)) => {
            return Some(OfficialStatus::failed(
                "err.official.rejected",
                "Zepp 没有接受这次授权，请重试",
            ))
        }
        Err(_) => {}
    }
    // 已经被取消 / 取代：不认领库，也不写（R05）。
    if zeppbridge_core::official::current_generation() != generation {
        return None;
    }
    // 高级数据连的是另一个 Zepp 账号：明说，不静默只出一半数据。
    let legacy = zeppbridge_core::auth::AuthManager::new(data_dir.to_path_buf()).saved_user_id();
    if let Some(legacy) = legacy
        .as_deref()
        .filter(|legacy| crate::commands::accounts_differ(legacy, &tokens.user_id))
    {
        let mut status = OfficialStatus::failed(
            "err.official.other_account",
            "这是另一个 Zepp 账号：官方授权的和高级数据登录的不是同一个账号，没有保存这次授权。如果你当初用 Google、Apple 等第三方注册 Zepp，用同一个邮箱加密码登录会被 Zepp 当成新账号。",
        );
        status.conflict = Some(AccountPair {
            official: AccountBrief {
                user_id_masked: mask_user_id(&tokens.user_id),
                nickname: nickname.clone(),
            },
            advanced: AccountBrief {
                user_id_masked: mask_user_id(legacy),
                nickname: None,
            },
        });
        return Some(status);
    }
    // 库属于另一个账号就不存这把令牌（R06）。
    if let Err(error) = crate::commands::claim_library_for_login(data_dir, &tokens.user_id).await {
        return Some(OfficialStatus::failed(&error.code, &error.message));
    }
    let dir = data_dir.to_owned();
    tokio::task::spawn_blocking(move || {
        persist_login(
            &dir,
            &OfficialStore::new(&dir),
            tokens,
            nickname,
            generation,
        )
    })
    .await
    .unwrap_or_else(|_| {
        Some(OfficialStatus::failed(
            "err.official.failed",
            "保存授权时后台任务被中断",
        ))
    })
}

fn persist_login(
    data_dir: &std::path::Path,
    store: &OfficialStore,
    tokens: zeppbridge_core::official::OfficialTokens,
    nickname: Option<String>,
    generation: u64,
) -> Option<OfficialStatus> {
    match store.save_login(
        &tokens,
        nickname.as_deref(),
        chrono::Utc::now().timestamp(),
        generation,
    ) {
        // 写了，或者已经被取消 / 取代而没写：都不是失败。
        Ok(_) => None,
        Err(error) => {
            if matches!(error, ZeppBridgeError::CredentialStore(_)) {
                recovery::remember(data_dir, tokens, nickname, generation);
                recovery::status(data_dir)
            } else {
                let error = AppError::from(error);
                Some(OfficialStatus::failed(&error.code, &error.message))
            }
        }
    }
}

/// 停掉正在等待的授权，并作废它还没写下的回执（R05）。
fn cancel_flow() {
    if let Ok(mut flow) = FLOW.lock() {
        if let Some(current) = flow.take() {
            current.cancel.store(true, Ordering::SeqCst);
        }
    }
    invalidate_pending_logins();
    recovery::clear();
}

/// 「我已在网页授权，立即检查」：叫醒正在等的那次轮询，马上去领一次。
///
/// 不在这里直接领：中转站交出令牌即删，两处同时领会让慢的那一处看到「已过期」。
/// 结果照常经 `official://status` 送回界面。
#[tauri::command]
pub async fn check_official_login_now(
    state: tauri::State<'_, AppState>,
) -> Result<OfficialStatus, AppError> {
    if let Ok(flow) = FLOW.lock() {
        if let Some(current) = flow.as_ref() {
            current.wake.notify_one();
        }
    }
    Ok(stored_status(&state.data_dir))
}

#[tauri::command]
pub async fn cancel_official_login(
    state: tauri::State<'_, AppState>,
) -> Result<OfficialStatus, AppError> {
    cancel_flow();
    Ok(stored_status(&state.data_dir))
}

/// 断开官方授权：先请 Zepp 撤销（尽力而为），再删本机令牌。**不删任何健康数据。**
#[tauri::command]
pub async fn disconnect_official(
    state: tauri::State<'_, AppState>,
) -> Result<OfficialStatus, AppError> {
    let data_dir: PathBuf = state.data_dir.clone();
    // 在途的授权一并作废：断开之后它不能再把令牌写回来。
    cancel_flow();
    let store = OfficialStore::new(&data_dir);
    if let Ok(Some(tokens)) = store.load() {
        if let Ok(client) = OfficialClient::new() {
            // 撤销成功时官方会一并删掉已同步的训练计划（不能再发空数组），
            // 本地账本跟着清零；撤销没成功就不动账本——计划可能还在手表上。
            if client.revoke(&tokens.access_token).await.is_ok() {
                super::training_plan::forget_after_revoke(&state).await;
            }
        }
    }
    let left_behind = store
        .disconnect()
        .map_err(|_| AppError::new("err.official.store", "没能从系统凭据存储里删掉官方令牌"))?;
    if let Some(left_behind) = left_behind {
        crate::diagnostics::log(&format!(
            "断开官方授权：本地已清除，但系统凭据存储里的旧令牌没能删掉（{left_behind}）"
        ));
    }
    Ok(stored_status(&data_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn official_metadata_without_readable_credentials_offers_reauthorization() {
        struct Credentials(std::result::Result<Option<String>, String>);
        impl zeppbridge_core::auth::CredentialBackend for Credentials {
            fn set(&self, _: &str, _: &str) -> std::result::Result<(), String> {
                Ok(())
            }
            fn get(&self, _: &str) -> std::result::Result<Option<String>, String> {
                self.0.clone()
            }
            fn delete(&self, _: &str) -> std::result::Result<(), String> {
                Ok(())
            }
        }
        let dir = std::env::temp_dir().join(format!(
            "zeppbridge-official-status-{}-{}",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().unwrap()
        ));
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(
            dir.join("official.json"),
            r#"{"user_id":"user-a","connected_at":1,"expires_at":null,"needs_reauth":false}"#,
        )
        .unwrap();
        for (credentials, expected, code) in [
            (
                Err("access denied".into()),
                "needs_reauth",
                Some("err.core.credential_store"),
            ),
            (Ok(None), "needs_reauth", None),
            (Ok(Some("token".into())), "connected", None),
        ] {
            let store = OfficialStore::with_backend(&dir, Arc::new(Credentials(credentials)));
            let status = stored_account_status(&store);
            assert_eq!(status.state, expected);
            assert_eq!(status.message_code.as_deref(), code);
            assert!(status.credential_recovery.is_none());
            assert!(!serde_json::to_string(&status)
                .unwrap()
                .contains("access denied"));
            assert!(
                status.user_id_masked.is_some(),
                "retain identity for the disconnect control"
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// #156：浏览器没打开（或打开失败）时，中转站从没见过这次授权，领取一直是 404——
    /// 那不是过期，要接着等并提示复制链接；见过之后的 404 才是过期。
    #[test]
    fn a_browser_that_never_opened_is_not_an_expired_authorization() {
        // 打开失败：一开始就提示复制链接，之后再多 404 也不变成过期，提示也不被换掉。
        for replies in 1..=20 {
            assert_eq!(
                after_unknown_state(false, replies, false, Some(BROWSER_OPEN_FAILED)),
                Unclaimed::KeepWaiting(Some(BROWSER_OPEN_FAILED))
            );
        }
        // 「打开」成功了但授权页没出现：先安静等几轮，再提示；手动检查立刻提示。
        assert_eq!(
            after_unknown_state(false, 1, false, None),
            Unclaimed::KeepWaiting(None)
        );
        assert_eq!(
            after_unknown_state(false, 1, false, Some(RELAY_UNREACHABLE)),
            Unclaimed::KeepWaiting(None),
            "领到了 404 就说明中转站连得上"
        );
        assert_eq!(
            after_unknown_state(false, BROWSER_NOT_OPENED_AFTER, false, None),
            Unclaimed::KeepWaiting(Some(BROWSER_NOT_OPENED))
        );
        assert_eq!(
            after_unknown_state(false, 1, true, None),
            Unclaimed::KeepWaiting(Some(BROWSER_NOT_OPENED))
        );
        // 授权页打开过（回过「还在等」）之后的 404 才是真过期。
        assert_eq!(
            after_unknown_state(true, 1, false, None),
            Unclaimed::Expired
        );
        // 用户粘链接打开之后，「浏览器没打开」那句要撤掉。
        assert_eq!(notice_after_pending(Some(BROWSER_OPEN_FAILED), false), None);
        assert_eq!(notice_after_pending(Some(BROWSER_NOT_OPENED), false), None);
    }

    /// R04：已有一次在等时再点「授权」，要在有限时间内拿到同一个等待状态，
    /// 之后取消和查询照常——以前这条路径在锁里重入同一把锁，永远不返回。
    #[test]
    fn a_second_start_reuses_the_waiting_flow_without_deadlocking() {
        let _test_guard = TEST_LOCK.lock().unwrap();
        let dir =
            std::env::temp_dir().join(format!("zeppbridge-official-flow-{}", std::process::id()));
        let (done, finished) = std::sync::mpsc::channel();
        let worker_dir = dir.clone();
        std::thread::spawn(move || {
            let first = begin_flow("https://example.invalid/start?state=a".into()).unwrap();
            assert!(first.is_some());
            let second = begin_flow("https://example.invalid/start?state=b".into()).unwrap();
            assert!(second.is_none(), "已有一次在等就复用它");
            let waiting = stored_status(&worker_dir);
            cancel_flow();
            let after = stored_status(&worker_dir);
            let _ = done.send((waiting, after, first.unwrap().0));
        });
        let (waiting, after, cancel) = finished
            .recv_timeout(Duration::from_secs(5))
            .expect("第二次开始授权卡死了");
        assert_eq!(waiting.state, "waiting");
        assert_eq!(
            waiting.authorize_url.as_deref(),
            Some("https://example.invalid/start?state=a")
        );
        assert_eq!(after.state, "idle");
        assert!(cancel.load(Ordering::SeqCst), "取消要通知在途的轮询");
        let _ = std::fs::remove_dir_all(dir);
    }
}
