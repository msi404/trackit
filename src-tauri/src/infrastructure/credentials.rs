//! Store remembered Jira credentials in the current user's native vault.
use crate::error::{AppError, Result};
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

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new("app.trackit.desktop", "jira-cloud").map_err(|_| AppError::Vault)
}

pub fn saved() -> Result<Option<Credentials>> {
    match entry()?.get_password() {
        Ok(secret) => serde_json::from_str(&Zeroizing::new(secret))
            .map(Some)
            .map_err(|_| AppError::Vault),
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
