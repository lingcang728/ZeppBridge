//! 设备档案与身份提示（从 models/types.rs 按领域拆出，形状不变）。

use super::*;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum DeviceMatchStatus {
    Exact,
    Alias,
    /// The user told us which model this is, because the account's device
    /// response carried no product name for ZeppBridge to match on. It is a
    /// correction, not a recognition, and the UI must say so.
    UserAssigned,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct DeviceProfile {
    /// Existing display name is retained for backwards compatibility. It may
    /// be a user nickname; `canonical_name` is the official catalog value.
    pub name: Option<String>,
    #[serde(default)]
    pub canonical_name: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    /// 没有具体设备时（云端融合来源、设备没法确定）这里给码，`name` /
    /// `display_name` 留空，界面按码取自己语言的说法：`ui.device.fused`、
    /// `ui.device.undetermined`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_code: Option<String>,
    #[serde(default)]
    pub catalog_id: Option<String>,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub image_key: Option<String>,
    #[serde(default)]
    pub match_status: DeviceMatchStatus,
    #[serde(default)]
    pub has_local_data: bool,
    #[serde(default)]
    pub last_data_at: Option<String>,
    /// 用户在本机把它从设备列表里藏起来了（`device_local_state`）。只影响列表，
    /// 数据照旧；单台查档案（睡眠页、运动详情）时仍会返回它，带着这个标记。
    #[serde(default)]
    pub hidden: bool,
    /// 账户里已经解绑、只在运动历史的 `source` 里留了编号的旧设备（#178）。
    /// 只用来认出名字和展示，不当作当前设备。
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub legacy: bool,
    pub firmware: Option<String>,
    pub serial: Option<String>,
    pub device_id: Option<String>,
    pub timezone: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeviceCacheMetadata {
    pub status: String,
    #[serde(default)]
    pub cached_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub age_seconds: Option<i64>,
    #[serde(default)]
    pub refreshed: bool,
    #[serde(default)]
    pub refresh_error: Option<String>,
    /// `refresh_error` 那句话的稳定码。界面按它取自己语言的说法。
    #[serde(default)]
    pub refresh_error_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeviceProfilesResult {
    /// 列表里显示的设备，不含藏起来的。
    pub profiles: Vec<DeviceProfile>,
    /// 用户藏起来的设备，设置 › 设备底部「已隐藏 N 台」从这里恢复。
    #[serde(default)]
    pub hidden_profiles: Vec<DeviceProfile>,
    pub cache: DeviceCacheMetadata,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DeviceIdentityHint {
    pub aliases: Vec<String>,
    pub name: Option<String>,
    pub firmware: Option<String>,
    pub serial: Option<String>,
    pub device_id: Option<String>,
    pub timezone: Option<String>,
}
