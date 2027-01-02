//! 设备档案的本机一侧：`devices.json` 缓存、目录匹配、用户指认与本机数据补全。
//!
//! 只读、不联网。云端刷新在桌面命令里（commands/data/device_profiles.rs），刷新完也用这里拼结果；
//! 网页版（`zeppbridge-cli web`）直接用这里，所以两边对同一台设备说的是同一件事。

use crate::device_catalog::{match_catalog, CatalogMatchInput, CatalogMatchStatus};
use crate::models::{
    error::Result, DeviceCacheMetadata, DeviceMatchStatus, DeviceProfile, DeviceProfilesResult,
};
use crate::storage::device_local_state::is_hidden_device;
use crate::storage::Database;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;

const DEVICE_CACHE_MAX_AGE_SECONDS: i64 = 24 * 60 * 60;

/// 这一次有没有去云端刷新，结果如何。只读的调用方用默认值。
#[derive(Debug, Default)]
pub struct DeviceRefresh {
    pub refreshed: bool,
    pub error: Option<String>,
    pub error_code: Option<String>,
}

/// 补全好的设备 + 隐藏名单 + 缓存年龄，拼成界面要的那份列表。
pub fn device_profiles_result(
    profiles: Vec<DeviceProfile>,
    hidden_keys: &HashSet<String>,
    cached_at: Option<DateTime<Utc>>,
    refresh: DeviceRefresh,
) -> DeviceProfilesResult {
    let (hidden_profiles, profiles) = split_hidden_profiles(profiles, hidden_keys);
    let age_seconds = cached_at.map(|value| (Utc::now() - value).num_seconds().max(0));
    let status = if refresh.refreshed {
        "fresh"
    } else if refresh.error.is_some() {
        if cached_at.is_some() {
            "refresh_failed"
        } else {
            "unavailable"
        }
    } else if cached_at.is_none() {
        "missing"
    } else if age_seconds.unwrap_or(i64::MAX) > DEVICE_CACHE_MAX_AGE_SECONDS {
        "stale"
    } else {
        "fresh"
    };
    DeviceProfilesResult {
        profiles,
        hidden_profiles,
        cache: DeviceCacheMetadata {
            status: status.to_string(),
            cached_at,
            age_seconds,
            refreshed: refresh.refreshed,
            refresh_error: refresh.error,
            refresh_error_code: refresh.error_code,
        },
    }
}

/// 只从本机读设备列表：缓存的云端列表，加上本机库里的情况。
pub fn cached_device_profiles(db: &Database, data_dir: &Path) -> Result<DeviceProfilesResult> {
    let mut cached = read_device_profile_cache(data_dir);
    for profile in &mut cached.profiles {
        fill_cached_device_image(profile);
    }
    let profiles = enrich_profiles_with_local_data(db, cached.profiles)?;
    Ok(device_profiles_result(
        profiles,
        &db.hidden_device_keys()?,
        cached.cached_at,
        DeviceRefresh::default(),
    ))
}

/// 把藏起来的设备从列表里挑出来，并在它们身上打上 `hidden`。返回（藏起来的，显示的）。
pub fn split_hidden_profiles(
    profiles: Vec<DeviceProfile>,
    hidden_keys: &HashSet<String>,
) -> (Vec<DeviceProfile>, Vec<DeviceProfile>) {
    let (mut hidden, visible): (Vec<_>, Vec<_>) = profiles.into_iter().partition(|profile| {
        is_hidden_device(
            hidden_keys,
            profile.device_id.as_deref(),
            profile.serial.as_deref(),
        )
    });
    for profile in &mut hidden {
        profile.hidden = true;
    }
    (hidden, visible)
}

/// 一台设备的档案：本机库、`devices.json` 缓存、用户指认合在一起。不联网。
pub fn resolve_device_profile(
    db: &Database,
    data_dir: &Path,
    device_id: Option<&str>,
    source_scope: Option<&str>,
) -> Result<DeviceProfile> {
    if source_scope
        .map(|scope| scope.eq_ignore_ascii_case("user_fused"))
        .unwrap_or(false)
    {
        return Ok(DeviceProfile {
            name_code: Some(FUSED_CODE.into()),
            match_status: DeviceMatchStatus::Unknown,
            ..DeviceProfile::default()
        });
    }
    if source_scope
        .map(|scope| scope.eq_ignore_ascii_case("unknown"))
        .unwrap_or(false)
    {
        return Ok(device_id
            .map(unknown_device_profile)
            .unwrap_or_else(|| unknown_device_profile("")));
    }
    let Some(device_id) = device_id.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(DeviceProfile {
            name_code: Some(UNDETERMINED_CODE.into()),
            match_status: DeviceMatchStatus::Unknown,
            ..DeviceProfile::default()
        });
    };
    let from_db = db.lookup_device_profile(device_id)?;
    let cached_profile = read_device_profile_cache(data_dir)
        .profiles
        .into_iter()
        .find(|profile| profile_matches(profile, device_id));
    if let Some(profile) = from_db {
        let profile = if let Some(cached) = cached_profile {
            merge_cached_device_profile(profile, cached)
        } else {
            profile
        };
        return enrich_profile_with_local_data(db, profile, Some(device_id), None);
    }
    if let Some(profile) = cached_profile {
        return enrich_profile_with_local_data(db, profile, Some(device_id), None);
    }
    Ok(unknown_device_profile(device_id))
}

/// 写 `devices.json`：云端设备列表的缓存。
///
/// `has_local_data` / `last_data_at` 是每次读列表时按本机库现算的
/// （`enrich_profiles_with_local_data`），缓存里那两项永远是 false / null。
/// 3.1.1 有人对着这个文件以为「本地数据标志位算错了」——所以不写进去，
/// 读回来时按默认值补上，照旧现算。
pub fn encode_device_cache(file: &DeviceProfilesFile) -> serde_json::Result<Vec<u8>> {
    let mut value = serde_json::to_value(file)?;
    if let Some(profiles) = value.get_mut("profiles").and_then(Value::as_array_mut) {
        for profile in profiles.iter_mut().filter_map(Value::as_object_mut) {
            profile.remove("has_local_data");
            profile.remove("last_data_at");
        }
    }
    serde_json::to_vec_pretty(&value)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceProfilesFile {
    #[serde(default = "default_device_cache_version")]
    pub version: u32,
    pub cached_at: DateTime<Utc>,
    pub profiles: Vec<DeviceProfile>,
}

pub fn default_device_cache_version() -> u32 {
    1
}

#[derive(Debug, Default)]
pub struct CachedDeviceProfiles {
    pub profiles: Vec<DeviceProfile>,
    pub cached_at: Option<DateTime<Utc>>,
}

pub fn read_device_profile_cache(data_dir: &std::path::Path) -> CachedDeviceProfiles {
    let path = data_dir.join("devices.json");
    let raw = std::fs::read_to_string(path).ok();
    if let Some(raw) = raw {
        if let Ok(file) = serde_json::from_str::<DeviceProfilesFile>(&raw) {
            return CachedDeviceProfiles {
                profiles: file.profiles,
                cached_at: Some(file.cached_at),
            };
        }
        if let Ok(list) = serde_json::from_str::<Vec<DeviceProfile>>(&raw) {
            return CachedDeviceProfiles {
                profiles: list,
                cached_at: modified_at(&data_dir.join("devices.json")),
            };
        }
        if let Ok(single) = serde_json::from_str::<DeviceProfile>(&raw) {
            return CachedDeviceProfiles {
                profiles: vec![single],
                cached_at: modified_at(&data_dir.join("devices.json")),
            };
        }
    }
    let legacy = data_dir.join("device.json");
    std::fs::read_to_string(&legacy)
        .ok()
        .and_then(|raw| serde_json::from_str::<DeviceProfile>(&raw).ok())
        .map(|profile| CachedDeviceProfiles {
            profiles: vec![profile],
            cached_at: modified_at(&legacy),
        })
        .unwrap_or_default()
}

pub fn modified_at(path: &Path) -> Option<DateTime<Utc>> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(DateTime::<Utc>::from(modified))
}

pub fn profile_matches(profile: &DeviceProfile, needle: &str) -> bool {
    [&profile.device_id, &profile.serial]
        .into_iter()
        .flatten()
        .any(|value| value.eq_ignore_ascii_case(needle))
}

/// Older caches already identify the model but can have no image key. Use
/// the catalog's exact variant name when several entries share a model key.
pub fn fill_cached_device_image(profile: &mut DeviceProfile) {
    let Some(catalog_id) = profile.catalog_id.as_deref() else {
        return;
    };
    if profile.image_key.is_some() {
        return;
    }
    profile.image_key = crate::device_catalog::catalog_entries()
        .iter()
        .find(|entry| match profile.canonical_name.as_deref() {
            Some(name) => {
                entry.canonical_name == name
                    && (entry.catalog_id == catalog_id
                        || entry.canonical_device_key.as_deref() == Some(catalog_id))
            }
            None => entry.catalog_id == catalog_id,
        })
        .and_then(|entry| entry.image_key.clone());
}

/// SQLite's identity index intentionally stores only stable lookup fields and
/// the user-facing name. Keep that nickname as the primary value while
/// recovering the versioned catalog fields from the richer devices.json cache
/// after an application restart.
pub fn merge_cached_device_profile(
    mut indexed: DeviceProfile,
    cached: DeviceProfile,
) -> DeviceProfile {
    if indexed.display_name.is_none() {
        indexed.display_name = cached.display_name;
    }
    if indexed.canonical_name.is_none() {
        indexed.canonical_name = cached.canonical_name;
    }
    if indexed.catalog_id.is_none() {
        indexed.catalog_id = cached.catalog_id;
    }
    if indexed.kind.is_none() {
        indexed.kind = cached.kind;
    }
    if indexed.image_key.is_none() {
        indexed.image_key = cached.image_key;
    }
    if indexed.match_status == DeviceMatchStatus::Unknown {
        indexed.match_status = cached.match_status;
    }
    if indexed.firmware.is_none() {
        indexed.firmware = cached.firmware;
    }
    if indexed.serial.is_none() {
        indexed.serial = cached.serial;
    }
    if indexed.device_id.is_none() {
        indexed.device_id = cached.device_id;
    }
    if indexed.timezone.is_none() {
        indexed.timezone = cached.timezone;
    }
    indexed
}

/// 云端跨设备合成的记录：没有一块具体的表。界面按码出文案，后端不给中文名。
pub const FUSED_CODE: &str = "ui.device.fused";
/// 记录带不出是哪块表（手机记的、旧报文缺字段）。
pub const UNDETERMINED_CODE: &str = "ui.device.undetermined";

pub fn unknown_device_profile(device_id: &str) -> DeviceProfile {
    let device_id = device_id.trim();
    DeviceProfile {
        name_code: Some(UNDETERMINED_CODE.into()),
        device_id: (!device_id.is_empty()).then(|| device_id.to_string()),
        match_status: DeviceMatchStatus::Unknown,
        ..DeviceProfile::default()
    }
}

pub fn enrich_profiles_with_local_data(
    db: &Database,
    profiles: Vec<DeviceProfile>,
) -> Result<Vec<DeviceProfile>> {
    // 「最近一条数据」对所有设备只查一次（四张表各扫一遍），不再每台设备各扫一遍。
    let index = db.device_latest_data_index()?;
    let mut enriched = Vec::with_capacity(profiles.len());
    for profile in profiles {
        enriched.push(enrich_profile_with_local_data(
            db,
            profile,
            None,
            Some(&index),
        )?);
    }
    Ok(enriched)
}

pub fn enrich_profile_with_local_data(
    db: &Database,
    mut profile: DeviceProfile,
    requested_device_id: Option<&str>,
    latest_index: Option<&std::collections::HashMap<String, String>>,
) -> Result<DeviceProfile> {
    if profile.display_name.is_none() {
        profile.display_name = profile.name.clone();
    }
    fill_cached_device_image(&mut profile);
    if profile.match_status == DeviceMatchStatus::Unknown {
        let model_codes = profile.device_id.as_deref().into_iter().collect::<Vec<_>>();
        let names = profile.name.as_deref().into_iter().collect::<Vec<_>>();
        let display_name = profile.display_name.as_deref();
        if let Some(matched) = match_catalog(&CatalogMatchInput {
            // 这条路径是从本机已存的 profile 补救的，手上只有 device_id，
            // 没有原始设备响应，也就没有 deviceSource 数字可用。
            device_source_codes: Vec::new(),
            model_codes,
            product_names: names.clone(),
            device_names: names,
            display_name,
        }) {
            apply_catalog_match(&mut profile, matched.entry, matched.status);
        }
    }
    // 用户指认了型号，就用用户说的。
    //
    // 这里以前有个 `if match_status == Unknown` 的前提，意思是「只有本机认不出
    // 来的时候才听用户的」。那等于假设自动识别不会错——可自动识别**恰恰会错**：
    // 目录靠别名匹配，一块别名撞车的表会被认成另一款，而用户点了「不对，我来
    // 指认」之后，指认存进了库却永远不显示，界面上看还是那个错的型号。
    //
    // 现在不管自动识别得出了什么，用户的指认一律优先，并如实标成
    // `UserAssigned`——不是伪装成识别结果。
    {
        let keys = [
            requested_device_id,
            profile.device_id.as_deref(),
            profile.serial.as_deref(),
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
        let assigned = db.device_model_override(&keys)?;
        if let Some(assigned) = assigned {
            apply_user_assignment(&mut profile, &assigned.catalog_id);
        }
    }
    let aliases = [
        requested_device_id,
        profile.device_id.as_deref(),
        profile.serial.as_deref(),
    ]
    .into_iter()
    .flatten()
    .map(str::to_string)
    .collect::<Vec<_>>();
    let (has_local_data, last_data_at) = match latest_index {
        Some(index) => crate::storage::device_summary_from_index(index, &aliases),
        None => db.device_data_summary(&aliases)?,
    };
    profile.has_local_data = has_local_data;
    profile.last_data_at = last_data_at;
    // 单台档案照常返回（睡眠页、运动详情还要用它的名字和图），只标上藏没藏。
    if requested_device_id.is_some() {
        let hidden_keys = db.hidden_device_keys()?;
        profile.hidden = is_hidden_device(
            &hidden_keys,
            profile.device_id.as_deref(),
            profile.serial.as_deref(),
        ) || requested_device_id
            .is_some_and(|key| is_hidden_device(&hidden_keys, Some(key), None));
    }
    Ok(profile)
}

/// 把用户指认的型号套到这份 profile 上。
///
/// 单独一个函数是因为它踩过一次坑：这段逻辑原先藏在一个
/// `if match_status == Unknown` 里，于是已经被自动识别过的设备永远采纳不了
/// 用户的纠正。抽出来才能用测试把「不管识别成了什么，用户说了算」钉住。
///
/// 返回是否真的套上了：目录里没有这个 id 时什么都不改，而不是清空成未知。
pub fn apply_user_assignment(profile: &mut DeviceProfile, catalog_id: &str) -> bool {
    let Some(entry) = crate::device_catalog::catalog_entries()
        .iter()
        .find(|entry| entry.catalog_id == catalog_id)
    else {
        return false;
    };
    apply_catalog_match(profile, entry, CatalogMatchStatus::Exact);
    // 如实标注来源：这是用户指认的，不是识别结果。
    profile.match_status = DeviceMatchStatus::UserAssigned;
    true
}

pub fn apply_catalog_match(
    profile: &mut DeviceProfile,
    entry: &crate::device_catalog::CatalogEntry,
    status: CatalogMatchStatus,
) {
    profile.canonical_name = Some(entry.canonical_name.clone());
    profile.catalog_id = Some(
        entry
            .canonical_device_key
            .clone()
            .unwrap_or_else(|| entry.catalog_id.clone()),
    );
    profile.kind = Some(entry.kind.clone());
    profile.image_key = entry.image_key.clone();
    profile.match_status = match status {
        CatalogMatchStatus::Exact => DeviceMatchStatus::Exact,
        CatalogMatchStatus::Alias => DeviceMatchStatus::Alias,
    };
    if profile.display_name.is_none() {
        profile.display_name = profile
            .name
            .clone()
            .or_else(|| Some(entry.canonical_name.clone()));
    }
}
