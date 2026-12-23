//! 设备档案命令：云端刷新、本地缓存、目录匹配与本机数据补全（从 commands/data.rs 拆出）。

use super::*;
pub(super) use zeppbridge_core::ui::devices::*;

#[tauri::command]
pub async fn get_device_profile(
    state: tauri::State<'_, AppState>,
    device_id: Option<String>,
    source_scope: Option<String>,
) -> std::result::Result<DeviceProfile, AppError> {
    let data_dir = state.data_dir.clone();
    spawn_independent_read(state.data_dir.clone(), move |db| {
        resolve_device_profile(db, &data_dir, device_id.as_deref(), source_scope.as_deref())
    })
    .await
}

/// Return every device bound to the current account. The command is
/// cache-first; a caller opts into the bounded network refresh explicitly so
/// an offline account can still inspect its last known device list.
#[tauri::command]
pub async fn get_device_profiles(
    state: tauri::State<'_, AppState>,
    refresh: Option<bool>,
) -> std::result::Result<DeviceProfilesResult, AppError> {
    let cached = read_device_profile_cache(&state.data_dir);
    let mut profiles = cached.profiles;
    let mut cached_at = cached.cached_at;
    let mut outcome = DeviceRefresh::default();

    if refresh.unwrap_or(false) {
        match refresh_device_profiles_from_cloud(&state).await {
            Ok((remote_profiles, fetched_at)) => {
                profiles = remote_profiles;
                cached_at = Some(fetched_at);
                outcome.refreshed = true;
            }
            Err(error) => {
                // Keep the last good cache and expose a safe, non-secret error
                // string plus its stable code for the settings surface.
                outcome.error = Some(error.message.clone());
                outcome.error_code = Some(error.code.clone());
            }
        }
    }

    for profile in &mut profiles {
        fill_cached_device_image(profile);
    }

    // 本机数据补全（「有没有本地数据」「最近一条」）读不了库时不连累整张列表：
    // 3.1.1 反馈里「重新识别设备」立刻报「本地数据库暂不可用」，其实云端那一步
    // 已经成功、缓存也写好了；设置页却因此一台设备都不显示。
    profiles = match spawn_independent_read(state.data_dir.clone(), {
        let profiles = profiles.clone();
        move |db| enrich_profiles_with_local_data(db, profiles)
    })
    .await
    {
        Ok(enriched) => enriched,
        Err(error) => {
            crate::diagnostics::log(&format!(
                "设备列表的本机数据补全失败，先按云端列表显示：{}",
                error.message
            ));
            profiles
        }
    };
    let hidden_keys = spawn_independent_read(state.data_dir.clone(), |db| db.hidden_device_keys())
        .await
        .unwrap_or_default();
    Ok(device_profiles_result(
        profiles,
        &hidden_keys,
        cached_at,
        outcome,
    ))
}

/// 隐藏或恢复一台设备（只藏列表，数据照旧）。
#[tauri::command]
pub async fn set_device_hidden(
    state: tauri::State<'_, AppState>,
    device_key: String,
    hidden: bool,
) -> std::result::Result<(), AppError> {
    with_write(&state.data_dir, &state.db, WritePurpose::Metadata, |db| {
        db.set_device_hidden(&device_key, hidden)
    })
    .await
}

pub(crate) async fn refresh_device_profile(state: &AppState) {
    let _ = refresh_device_profiles_from_cloud(state).await;
}

pub(super) async fn refresh_device_profiles_from_cloud(
    state: &AppState,
) -> std::result::Result<(Vec<DeviceProfile>, DateTime<Utc>), AppError> {
    let profiles = match state.auth.load_auth().map_err(AppError::from)? {
        Some(auth) => {
            let connector = ZeppConnector::new(auth).map_err(AppError::from)?;
            let payload = connector.fetch_devices().await.map_err(AppError::from)?;
            let mut items = device_items(&payload);
            // 目录按编号认不出的、以及运动历史里出现过的旧设备，去 Zepp 自己的元数据接口问名字（#178）。
            // 问不到（超时、出错、没登录态）就照旧，绝不因为它让设备列表失败。
            let legacy = spawn_independent_read(state.data_dir.clone(), |db| {
                db.legacy_workout_device_sources()
            })
            .await
            .unwrap_or_default();
            let lookup = device_meta_lookup_codes(&items, &legacy);
            let names = if lookup.is_empty() {
                DeviceMetaNames::new()
            } else {
                match tokio::time::timeout(
                    std::time::Duration::from_secs(8),
                    connector.fetch_device_meta(&lookup),
                )
                .await
                {
                    Ok(Ok(meta)) => device_meta_names(&meta),
                    _ => DeviceMetaNames::new(),
                }
            };
            apply_device_meta(&mut items, &names);
            let legacy_items = legacy_device_items(&legacy, &items, &names);
            let mut profiles = parse_device_profiles(&Value::Array(items));
            for mut profile in parse_device_profiles(&Value::Array(legacy_items)) {
                let same_model = profile.catalog_id.is_some()
                    && profiles
                        .iter()
                        .any(|current| current.catalog_id == profile.catalog_id);
                if !same_model {
                    profile.legacy = true;
                    profiles.push(profile);
                }
            }
            profiles
        }
        // 只连了官方授权就没有 apptoken，也就没有设备列表接口可调。以前这里
        // 直接报「尚未配置」，设备列表永远是空的，设置页一直挂着「未识别设备」，
        // 哪怕每条运动里都写着这块表是什么。退而用本机官方运动里的
        // `deviceSource` / `deviceName` 拼出设备条目，走同一套目录匹配。
        None => {
            let items = spawn_independent_read(state.data_dir.clone(), |db| {
                db.official_workout_device_items()
            })
            .await?;
            if items.is_empty() {
                return Err(AppError::new(
                    "err.sync.not_connected",
                    "尚未配置 Zepp 认证",
                ));
            }
            parse_device_profiles(&Value::Array(items))
        }
    };
    if profiles.is_empty() {
        return Err(AppError::new("err.core.unavailable", "Zepp 未返回设备"));
    }

    // 这一段写库以前只拿进程内的 `state.db` 互斥锁，没拿跨进程写锁。
    // 重放/压缩/同步握着写锁跑的时候，这里的每条 autocommit upsert 都要在
    // SQLite busy_timeout 里干等——而 `state.db` 一直被占着，后面所有命令
    // （状态、概览、设置页加载）跟着排队，界面看起来就是「点了没反应」。
    // 维护窗口里干脆跳过：目录缓存照常写文件，身份行留给下一次刷新补齐。
    let write_guard =
        if crate::storage::replay_in_progress() || crate::storage::compaction_in_progress() {
            None
        } else {
            match zeppbridge_core::storage::write_lock::try_acquire(
                &state.data_dir,
                WritePurpose::Metadata,
            ) {
                Ok(guard) => Some(guard),
                Err(error @ zeppbridge_core::storage::write_lock::WriteLockError::Busy { .. }) => {
                    crate::diagnostics::log(&format!("设备身份表这次不更新：{error}"));
                    None
                }
                Err(error) => {
                    return Err(AppError::new(
                        "err.core.io",
                        format!("无法取得写锁: {error}"),
                    ));
                }
            }
        };
    if write_guard.is_some() {
        let db = state.db.lock().await;
        for hint in profiles
            .iter()
            .filter(|profile| !profile.legacy)
            .map(device_hint_from_profile)
        {
            db.upsert_device_identity(&hint).map_err(AppError::from)?;
        }
    }

    let cached_at = Utc::now();
    let cache_file = DeviceProfilesFile {
        version: 1,
        cached_at,
        profiles: profiles.clone(),
    };
    let encoded = encode_device_cache(&cache_file).map_err(|error| {
        AppError::new("err.core.parse", format!("设备目录缓存编码失败: {error}"))
    })?;
    write_file_atomically(&state.data_dir.join("devices.json"), &encoded)
        .map_err(|error| AppError::new("err.core.io", format!("设备目录缓存写入失败: {error}")))?;
    Ok((profiles, cached_at))
}

pub(super) fn device_hint_from_profile(
    profile: &DeviceProfile,
) -> crate::models::DeviceIdentityHint {
    let mut aliases = Vec::new();
    if let Some(device_id) = &profile.device_id {
        aliases.push(device_id.clone());
    }
    if let Some(serial) = &profile.serial {
        aliases.push(serial.clone());
    }
    crate::models::DeviceIdentityHint {
        aliases,
        name: profile.name.clone(),
        firmware: profile.firmware.clone(),
        serial: profile.serial.clone(),
        device_id: profile.device_id.clone(),
        timezone: profile.timezone.clone(),
    }
}

#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn parse_device_profile(value: &serde_json::Value) -> DeviceProfile {
    parse_device_profiles(value)
        .into_iter()
        .next()
        .unwrap_or_default()
}
