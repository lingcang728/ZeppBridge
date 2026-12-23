use super::spawn_independent_read;
use crate::app_state::{mask_user_id, AppState};
use crate::ipc_error::AppError;
use zeppbridge_core::ui::status::{app_status, AppStatus, ChannelFacts};

/// Build the non-sensitive snapshot used by the dashboard and settings UI.
///
/// Authentication metadata is read without exposing the credential itself.
/// The database side runs on an independent read-only connection
/// (`spawn_independent_read`) instead of `state.db`, so a long write — sync,
/// migration, compaction — never stalls the status snapshot.  The resulting
/// snapshot owns all values, so no state lock remains held while it is
/// assembled or returned to Tauri.
pub(crate) async fn build_app_status(state: &AppState) -> std::result::Result<AppStatus, AppError> {
    // A system unlock prompt can take seconds. Keep it off the async workers
    // that deliver login status and handle recovery commands.
    let auth = state.auth.clone();
    let dir = state.data_dir.clone();
    let (auth_status, official_present, official_ok, store_error) = super::join_blocking(
        tokio::task::spawn_blocking(move || {
            let advanced = auth.status();
            let store = zeppbridge_core::official::OfficialStore::new(&dir);
            let meta = store.meta().ok().flatten();
            let tokens = store.load();
            let available = official_channel_available(
                meta.as_ref(),
                tokens.as_ref().ok().and_then(Option::as_ref),
            );
            let unreadable = matches!(
                tokens,
                Err(zeppbridge_core::models::ZeppBridgeError::CredentialStore(_))
            );
            (advanced, meta.is_some(), available, unreadable)
        })
        .await,
    )?;
    let auth_status = auth_status?;

    let auth_state = if auth_status.configuration_present && !auth_status.configured {
        "needs_reauth".to_string()
    } else if !auth_status.configuration_present {
        "unconfigured".to_string()
    } else {
        state.auth_state.read().await.clone()
    };
    let startup_warning = state.startup_warning.read().await.clone();
    let auth_warning = auth_status
        .credential_error
        .clone()
        .or_else(|| store_error.then(|| "无法读取官方授权凭据，请检查系统凭据存储".to_string()))
        .or(state.auth_warning.read().await.clone());
    let region_confidence = state.region_confidence.read().await.clone();

    let facts = ChannelFacts {
        advanced_present: auth_status.configuration_present,
        advanced_available: auth_status.configured,
        official_present,
        official_available: official_ok,
        auth_state,
        masked_user_id: auth_status.user_id.as_deref().map(mask_user_id),
        region_host: auth_status.region_host,
        region_confidence,
        startup_warning,
        auth_warning,
        database_path: Some(
            state
                .data_dir
                .join("zepp.db")
                .to_string_lossy()
                .into_owned(),
        ),
    };
    let data_dir = state.data_dir.clone();
    spawn_independent_read(state.data_dir.clone(), move |db| {
        app_status(db, &data_dir, facts)
    })
    .await
}

fn official_channel_available(
    metadata: Option<&zeppbridge_core::official::OfficialMeta>,
    tokens: Option<&zeppbridge_core::official::OfficialTokens>,
) -> bool {
    // Access-token expiry is handled by fresh_tokens when sync starts. Gating
    // sync on it would prevent a readable refresh token from ever being used.
    metadata.is_some_and(|meta| !meta.needs_reauth) && tokens.is_some()
}

#[cfg(test)]
mod tests {
    use super::official_channel_available;
    use zeppbridge_core::ui::status::connection_state_for_channels;

    #[test]
    fn expired_official_access_with_readable_refresh_still_allows_sync() {
        let metadata = zeppbridge_core::official::OfficialMeta {
            user_id: "user-a".into(),
            connected_at: 1,
            expires_at: Some(2),
            needs_reauth: false,
            nickname: None,
        };
        let tokens = zeppbridge_core::official::OfficialTokens {
            user_id: "user-a".into(),
            access_token: "expired-access".into(),
            refresh_token: Some("readable-refresh".into()),
            expires_at: Some(2),
        };
        assert!(metadata.is_expired(3));
        let available = official_channel_available(Some(&metadata), Some(&tokens));
        assert!(available);
        assert_eq!(
            connection_state_for_channels(false, false, "unconfigured", true, available),
            "connected"
        );
        assert!(!official_channel_available(Some(&metadata), None));
        let revoked = zeppbridge_core::official::OfficialMeta {
            needs_reauth: true,
            ..metadata
        };
        assert!(!official_channel_available(Some(&revoked), Some(&tokens)));
    }
}

/// Return the current local authentication, storage, and stream status.
#[tauri::command]
pub(crate) async fn get_app_status(
    state: tauri::State<'_, AppState>,
) -> std::result::Result<AppStatus, AppError> {
    build_app_status(&state).await
}
