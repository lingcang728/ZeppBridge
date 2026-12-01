//! JSON-RPC 协议层：错误、握手、协议版本协商、方法分发（从 main.rs 拆出，逻辑不变）。

use super::*;

/// 一个 JSON-RPC 错误。
///
/// 不再用裸 `(i64, String)`：`UnsupportedProtocolVersionError` 规定要带
/// `data.supported` 和 `data.requested`，客户端靠这两项挑一个双方都支持的
/// 版本重试。没有 `data` 的话它只能放弃。
#[derive(Debug)]
pub(super) struct RpcError {
    pub(super) code: i64,
    pub(super) message: String,
    pub(super) data: Option<Value>,
}

impl RpcError {
    pub(super) fn new(code: i64, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            data: None,
        }
    }

    pub(super) fn to_json(&self) -> Value {
        match &self.data {
            Some(data) => json!({ "code": self.code, "message": self.message, "data": data }),
            None => json!({ "code": self.code, "message": self.message }),
        }
    }
}

impl From<(i64, String)> for RpcError {
    fn from((code, message): (i64, String)) -> Self {
        Self::new(code, message)
    }
}

/// 服务器身份。modern 结果把它放在 `_meta` 里，legacy 放在 `serverInfo`。
pub(super) fn server_info() -> Value {
    json!({ "name": "zeppbridge", "version": VERSION })
}

/// 第一次握手（或第一次调用）就该看到的边界和缺失值规则。
///
/// 写在这里而不是等调用方拿到一条空序列自己猜：一个模型看到「今天没有心率」
/// 时，最容易做的事就是当成 0。访问范围也在这里明说——模型应该知道自己是
/// 在看全库，还是只看得到任务授权的那一小块。
pub(super) fn instructions(scope: &AccessScope) -> String {
    let scope_note = match scope {
        AccessScope::FullReadOnly => {
            "full-readonly：本机全部健康数据只读。会写库的只有用户自己的那几本账：训练计划草稿\
             （publish_training_plan 要用户在设置里打开「允许 AI 直接发布」才放行）、教练档案、伤病 / 生活事件 / 比赛 / 跑鞋、\
             运动感受与改类型——每次写入都进改动账本，用户在 ZeppBridge 里逐条撤销；没有删除工具。\
             sync_now 从云端拉一次新数据，export_data 把摘要写成本机文件。"
        }
        AccessScope::TaskScoped => {
            "task：只看得到桌面端标为「开放给 MCP」的任务所授权的运动与日期窗口内的数据；\
             范围外的调用会以 err.mcp.scope_denied / err.mcp.scope_no_grants 拒绝，\
             拒绝里附带的 permittedRanges 是实际授权的窗口。"
        }
    };
    format!(
        "ZeppBridge 健康数据与训练计划。先读资源 {GUIDE_URI}（说明书：工具清单、推荐顺序、数据口径、禁令和撤销方式），\
         再从 get_training_context 开始。{}\n时间：{}\n缺失值：{}\n来源：{}\n范围：{scope_note}",
        contract::PRIVACY_NOTE,
        contract::TIME_CONVENTION,
        contract::MISSING_VALUE_CONVENTION,
        contract::SOURCE_CONVENTION,
    )
}

/// 只给本地 AI 读的说明书（`guide.md`，编进程序里）。
pub(super) const GUIDE_URI: &str = "zeppbridge://guide";
pub(super) const GUIDE: &str = include_str!("guide.md");

fn resource_list() -> Value {
    json!({ "resources": [{
        "uri": GUIDE_URI,
        "name": "guide",
        "title": "ZeppBridge guide for local AI",
        "description": "Tools, recommended order, data rules, the three prohibitions, and how the user undoes AI writes.",
        "mimeType": "text/markdown",
    }] })
}

fn resource_read(params: &Value) -> Result<Value, RpcError> {
    match params.get("uri").and_then(Value::as_str) {
        Some(GUIDE_URI) => Ok(json!({ "contents": [{
            "uri": GUIDE_URI,
            "mimeType": "text/markdown",
            "text": GUIDE,
        }] })),
        // 规范里资源不存在用 -32002；我们这个码段里 -32002 已经是「数据库」，这里沿用无效参数。
        other => Err(RpcError::new(
            ERR_INVALID_PARAMS,
            format!("没有这个资源：{}", other.unwrap_or("（缺少 uri）")),
        )),
    }
}

/// 请求的 `_meta` 里声明的协议版本。没有就说明这是个 legacy 客户端。
pub(super) fn requested_protocol_version(params: &Value) -> Option<&str> {
    params
        .get("_meta")
        .and_then(|meta| meta.get(META_PROTOCOL_VERSION))
        .and_then(Value::as_str)
}

/// 客户端自报的名字（legacy 在 `initialize` 的 `clientInfo`，modern 在每个请求的 `_meta`）。
/// 只用来在「AI 想记住」的收件箱里标是谁提的，不做任何判断。
static CLIENT_NAME: Mutex<Option<String>> = Mutex::new(None);

fn remember_client(params: &Value) {
    let name = params
        .get("clientInfo")
        .or_else(|| {
            params
                .get("_meta")
                .and_then(|meta| meta.get(META_CLIENT_INFO))
        })
        .and_then(|info| info.get("name"))
        .and_then(Value::as_str);
    if let (Some(name), Ok(mut slot)) = (name, CLIENT_NAME.lock()) {
        *slot = Some(name.to_string());
    }
}

pub(super) fn client_name() -> Option<String> {
    CLIENT_NAME.lock().ok().and_then(|slot| slot.clone())
}

/// 这一版我们认不认。
pub(super) fn version_supported(version: &str) -> bool {
    SUPPORTED_PROTOCOL_VERSIONS.contains(&version)
}

pub(super) fn unsupported_version_error(requested: &str) -> RpcError {
    RpcError {
        code: ERR_UNSUPPORTED_PROTOCOL_VERSION,
        message: "Unsupported protocol version".to_string(),
        // 必须带上我们支持哪些版本：客户端就是靠它挑一个再重试的。
        data: Some(json!({
            "supported": SUPPORTED_PROTOCOL_VERSIONS,
            "requested": requested,
        })),
    }
}

/// 给 modern 结果盖上必需的信封：`resultType` 和 `_meta.serverInfo`。
///
/// 2026-07-28 起每个结果都**必须**有 `resultType`；legacy 结果反过来不该有，
/// 所以这一步只在 modern 那条路上做。
pub(super) fn modern_result(mut result: Value) -> Value {
    if let Some(object) = result.as_object_mut() {
        object.insert("resultType".to_string(), json!("complete"));
        object.insert(
            "_meta".to_string(),
            json!({ META_SERVER_INFO: server_info() }),
        );
    }
    result
}

/// `handle` 的 full-readonly 快捷入口，给不关心范围的调用方（测试）用。
/// 生产路径只有 `serve` → `handle_scoped` 一条，两条时代线在 `call_tool`
/// 里合流（R9）。
#[cfg(test)]
pub(super) fn handle(method: &str, params: &Value) -> Result<Value, RpcError> {
    handle_scoped(method, params, &AccessScope::FullReadOnly)
}

pub(super) fn handle_scoped(
    method: &str,
    params: &Value,
    scope: &AccessScope,
) -> Result<Value, RpcError> {
    remember_client(params);
    // `server/discover` 本身就是 modern 的入口，也是 stdio 上的时代探针：
    // 客户端拿它试一下，认得就是 modern 服务器，报未知方法就退回 initialize。
    if method == "server/discover" {
        if let Some(version) = requested_protocol_version(params) {
            if !version_supported(version) {
                return Err(unsupported_version_error(version));
            }
        }
        return Ok(modern_result(json!({
            "supportedVersions": SUPPORTED_PROTOCOL_VERSIONS,
            "capabilities": { "tools": {}, "resources": {}, "prompts": {} },
            "instructions": instructions(scope),
            // 握手阶段不打开数据库，所以这里只报模式不报授权数；
            // 每个 tools/call 结果里的 scope.grants 才是实时值。
            "scope": { "mode": scope.as_str() },
            "ttlMs": LIST_TTL_MS,
            // 这份工具表对谁都一样：没有账号相关的内容，也不随连接变化。
            "cacheScope": "public",
        })));
    }

    // 带了 `_meta` 版本的是 modern 客户端。没带的按 legacy 处理——那是今天
    // 绝大多数客户端的样子。
    if let Some(version) = requested_protocol_version(params) {
        if !version_supported(version) {
            return Err(unsupported_version_error(version));
        }
        return match method {
            "tools/list" => Ok(modern_result(json!({
                "tools": tool_definitions(),
                "ttlMs": LIST_TTL_MS,
                "cacheScope": "public",
            }))),
            "tools/call" => call_tool(params, scope)
                .map(modern_result)
                .map_err(RpcError::from),
            "resources/list" => Ok(modern_result(resource_list())),
            "resources/read" => resource_read(params).map(modern_result),
            "prompts/list" => {
                let mut list = prompt_list(scope);
                list["ttlMs"] = json!(LIST_TTL_MS);
                // 访问范围不同，列出来的也不同，不能给别的连接共用。
                list["cacheScope"] = json!("private");
                Ok(modern_result(list))
            }
            "prompts/get" => prompt_get(params, scope, &open_db).map(modern_result),
            // `initialize` / `ping` 在这一版里已经没有了。收到它们说明客户端
            // 把两个时代混着用，明确说清楚比默默照办好。
            other => Err(RpcError::new(
                ERR_METHOD_NOT_FOUND,
                format!("不支持的方法：{other}。本服务只提供工具调用、说明书资源和提问模板。"),
            )),
        };
    }

    match method {
        "initialize" => {
            // 按 legacy 的规矩：客户端要哪一版，我们支持就回哪一版；不支持
            // 就回我们自己的，由客户端决定要不要继续。
            let requested = params
                .get("protocolVersion")
                .and_then(Value::as_str)
                .filter(|version| version_supported(version))
                .unwrap_or(LEGACY_PROTOCOL_VERSION);
            Ok(json!({
                "protocolVersion": requested,
                "capabilities": { "tools": {}, "resources": {}, "prompts": {} },
                "serverInfo": server_info(),
                "instructions": instructions(scope),
                // 握手只报模式：授权数按调用时实况在每个 tools/call 里给。
                "scope": { "mode": scope.as_str() },
            }))
        }
        "notifications/initialized" | "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_definitions() })),
        "tools/call" => call_tool(params, scope).map_err(RpcError::from),
        "resources/list" => Ok(resource_list()),
        "resources/read" => resource_read(params),
        "prompts/list" => Ok(prompt_list(scope)),
        "prompts/get" => prompt_get(params, scope, &open_db),
        other => Err(RpcError::new(
            ERR_METHOD_NOT_FOUND,
            format!("不支持的方法：{other}。本服务只提供工具调用、说明书资源和提问模板。"),
        )),
    }
}

/* ------------------------------ 工具定义 ------------------------------ */
