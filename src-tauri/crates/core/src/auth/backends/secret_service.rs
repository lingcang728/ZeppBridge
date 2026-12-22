//! Linux Secret Service (GNOME Keyring / KWallet).
use super::{CredentialBackend, CREDENTIAL_SERVICE, HEADLESS_NO_STORE_MARKER};
use dbus_secret_service::{EncryptionType, Error, Item, SecretService};
use std::collections::HashMap;

// A partial desktop session may never deliver Prompt.Completed. Bound the
// prompt itself so a timed-out unlock cannot resume a write after recovery.
const PROMPT_SECONDS: u64 = 15;

#[derive(Debug, Default)]
pub struct SecretServiceCredentialBackend;

fn store_error(error: Error) -> String {
    match error {
        Error::Prompt | Error::Locked => "系统密钥环未解锁，解锁请求已取消或超时".into(),
        Error::NoResult => format!("{HEADLESS_NO_STORE_MARKER}找不到默认密钥环"),
        Error::Unavailable | Error::Dbus(_) => {
            format!("{HEADLESS_NO_STORE_MARKER}无法访问 Secret Service，请检查桌面会话和密钥环服务")
        }
        _ => "系统密钥环操作失败".into(),
    }
}

fn with_item<T>(
    user: &str,
    operation: impl FnOnce(&SecretService, Option<&Item<'_>>) -> Result<T, Error>,
) -> Result<T, String> {
    let service =
        SecretService::connect_with_max_prompt_timeout(EncryptionType::Dh, PROMPT_SECONDS)
            .map_err(store_error)?;
    // Match keyring 3.x, including its fallback for entries without a target
    // in the default collection. Never choose between ambiguous matches.
    let mut attrs = HashMap::from([
        ("service", CREDENTIAL_SERVICE),
        ("username", user),
        ("target", "default"),
    ]);
    let found = service.search_items(attrs.clone()).map_err(store_error)?;
    let collection;
    let items = if found.unlocked.is_empty() && found.locked.is_empty() {
        collection = service.get_default_collection().map_err(store_error)?;
        attrs.remove("target");
        collection.search_items(attrs).map_err(store_error)?
    } else {
        found.unlocked.into_iter().chain(found.locked).collect()
    };
    let item = match items.as_slice() {
        [] => None,
        [item] => {
            item.ensure_unlocked().map_err(store_error)?;
            Some(item)
        }
        _ => return Err("系统密钥环中存在多个匹配条目".into()),
    };
    operation(&service, item).map_err(store_error)
}

impl CredentialBackend for SecretServiceCredentialBackend {
    fn set(&self, user: &str, token: &str) -> Result<(), String> {
        with_item(user, |service, item| {
            if let Some(item) = item {
                return item.set_secret(token.as_bytes(), "text/plain");
            }
            let collection = service.get_default_collection()?;
            collection.ensure_unlocked()?;
            let attributes = HashMap::from([
                ("service", CREDENTIAL_SERVICE),
                ("username", user),
                ("target", "default"),
                ("application", "rust-keyring"),
            ]);
            collection.create_item(
                &format!("{user}@{CREDENTIAL_SERVICE}:default"),
                attributes,
                token.as_bytes(),
                true,
                "text/plain",
            )?;
            Ok(())
        })
    }

    fn get(&self, user: &str) -> Result<Option<String>, String> {
        with_item(user, |_, item| item.map(Item::get_secret).transpose())?
            .map(String::from_utf8)
            .transpose()
            .map_err(|_| "系统密钥环中的凭据格式无效".into())
    }

    fn delete(&self, user: &str) -> Result<(), String> {
        with_item(user, |_, item| item.map_or(Ok(()), Item::delete))
    }
}
