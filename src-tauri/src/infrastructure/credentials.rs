//! Store remembered Jira credentials in the current user's native vault.
use crate::error::{AppError, Result};
#[cfg(windows)]
use keyring_core as keyring;
use serde::{Deserialize, Serialize};
use zeroize::{Zeroize, Zeroizing};

#[derive(Serialize, Deserialize)]
pub struct Credentials {
    pub site: String,
    pub email: String,
    pub token: String,
}

impl Drop for Credentials {
    fn drop(&mut self) {
        self.email.zeroize();
        self.token.zeroize();
    }
}

pub(super) fn validated(credentials: Credentials) -> Result<Credentials> {
    if !credentials.email.contains('@')
        || credentials.email.contains(':')
        || credentials.token.is_empty()
        || credentials.token.chars().any(char::is_whitespace)
    {
        return Err(AppError::Credentials);
    }
    Ok(credentials)
}

#[cfg(not(windows))]
fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new("app.trackit.desktop", "jira-cloud").map_err(|_| AppError::Vault)
}

#[cfg(windows)]
fn entry() -> Result<keyring::Entry> {
    // Keep the v3 target to migrate existing connections in place.
    windows_entry("jira-cloud.app.trackit.desktop")
}

#[cfg(windows)]
fn windows_entry(target: &str) -> Result<keyring::Entry> {
    use keyring::api::CredentialStoreApi;
    let options = std::collections::HashMap::from([("target", target), ("persistence", "Local")]);
    windows_native_keyring_store::Store::new()
        .and_then(|store| store.build("app.trackit.desktop", "jira-cloud", Some(&options)))
        .map_err(|_| AppError::Vault)
}

pub fn saved() -> Result<Option<Credentials>> {
    read_saved(entry()?)
}

fn read_saved(entry: keyring::Entry) -> Result<Option<Credentials>> {
    match entry.get_password() {
        Ok(secret) => {
            let secret = Zeroizing::new(secret);
            let credentials = serde_json::from_str(&secret).map_err(|_| AppError::Vault)?;
            #[cfg(windows)]
            if entry
                .get_attributes()
                .map_err(|_| AppError::Vault)?
                .get("persistence")
                .is_some_and(|v| v.eq_ignore_ascii_case("Enterprise"))
            {
                entry.set_password(&secret).map_err(|_| AppError::Vault)?;
            }
            Ok(Some(credentials))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(AppError::Vault),
    }
}

pub fn remember(credentials: &Credentials) -> Result<()> {
    let json = Zeroizing::new(serde_json::to_string(credentials).map_err(|_| AppError::Vault)?);
    entry()?.set_password(&json).map_err(|_| AppError::Vault)
}

pub fn forget() -> Result<()> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(AppError::Vault),
    }
}

#[cfg(all(test, windows))]
#[test]
fn remembered_connection_is_device_local_after_migration() {
    use keyring::api::CredentialStoreApi;
    let directory = tempfile::tempdir().unwrap();
    let target = format!("trackit-test-{}", directory.path().display());
    let options = std::collections::HashMap::from([("target", target.as_str())]);
    let old = windows_native_keyring_store::Store::new()
        .unwrap()
        .build("app.trackit.desktop", "jira-cloud", Some(&options))
        .unwrap();
    assert!(matches!(old.get_password(), Err(keyring::Error::NoEntry)));
    let json = serde_json::to_string(&Credentials {
        site: "example.invalid".into(),
        email: String::new(),
        token: String::new(),
    })
    .unwrap();
    old.set_password(&json).unwrap();
    let saved = read_saved(windows_entry(&target).unwrap());
    let attributes = old.get_attributes();
    old.delete_credential().unwrap();
    assert_eq!(saved.unwrap().unwrap().site, "example.invalid");
    assert_eq!(attributes.unwrap()["persistence"], "Local");
}
