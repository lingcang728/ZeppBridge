#![cfg(target_os = "linux")]

use std::process::Command;
use zeppbridge_core::auth::{
    CredentialBackend, SecretServiceCredentialBackend, CREDENTIAL_SERVICE,
};

#[test]
fn missing_session_bus_is_a_store_error_not_a_missing_token() {
    const CHILD: &str = "ZEPPBRIDGE_TEST_MISSING_BUS";
    if std::env::var_os(CHILD).is_none() {
        let status = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "missing_session_bus_is_a_store_error_not_a_missing_token",
            ])
            .env(CHILD, "1")
            .env("DBUS_SESSION_BUS_ADDRESS", "unix:path=/dev/null")
            .status()
            .unwrap();
        assert!(status.success());
        return;
    }
    let backend = SecretServiceCredentialBackend;
    assert!(backend.get("fixture").is_err());
    let error = backend.set("fixture", "fixture-value").unwrap_err();
    assert!(!error.contains("fixture-value"));
    assert!(backend.delete("fixture").is_err());
}

// Run inside a disposable dbus-run-session with an unlocked GNOME Keyring.
#[test]
#[ignore = "requires an isolated Secret Service"]
fn keyring_entries_round_trip_across_versions() {
    let backend = SecretServiceCredentialBackend;
    let name = format!("official:fixture-{}:access", std::process::id());
    let old = keyring::Entry::new(CREDENTIAL_SERVICE, &name).unwrap();
    assert!(backend.get(&name).unwrap().is_none());
    old.set_password("fixture-v1").unwrap();
    assert!(backend.get(&name).unwrap().as_deref() == Some("fixture-v1"));
    backend.set(&name, "fixture-v2").unwrap();
    assert!(old.get_password().unwrap() == "fixture-v2");
    backend.delete(&name).unwrap();
    assert!(matches!(old.get_password(), Err(keyring::Error::NoEntry)));
    backend.set(&name, "fixture-v3").unwrap();
    assert!(old.get_password().unwrap() == "fixture-v3");
    old.delete_credential().unwrap();
    backend.delete(&name).unwrap();
}

#[test]
#[ignore = "requires dbus-run-session, python3-dbus and python3-gi"]
fn silent_unlock_prompt_times_out() {
    if std::env::var_os("ZB_TEST_SILENT_PROMPT").is_none() {
        let status = Command::new("dbus-run-session")
            .args(["--", "python3", "tests/fixtures/silent_prompt.py"])
            .arg(std::env::current_exe().unwrap())
            .args(["--ignored", "--exact", "silent_unlock_prompt_times_out"])
            .status()
            .unwrap();
        assert!(status.success());
        return;
    }
    let started = std::time::Instant::now();
    let error = SecretServiceCredentialBackend
        .set("fixture", "fixture-value")
        .unwrap_err();
    assert!(error.contains("超时"));
    assert!((14..23).contains(&started.elapsed().as_secs()));
}
