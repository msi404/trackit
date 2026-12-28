//! Fixed GitHub.com endpoints only. Do not follow redirects or pagination URLs.
#[cfg(test)]
mod tests;
use crate::{
    application::github::{Catalog, Repository},
    error::{AppError, Result},
};
use reqwest::{Client, Response, StatusCode, redirect::Policy};
use serde::{Deserialize, de::DeserializeOwned};
use std::{collections::HashSet, time::Duration};
use zeroize::Zeroizing;

#[derive(Deserialize)]
struct User {
    id: u64,
    login: String,
}

#[derive(Deserialize)]
struct Repo {
    id: u64,
    full_name: String,
    private: bool,
    owner: Owner,
}

#[derive(Deserialize)]
struct Owner {
    #[serde(rename = "type")]
    kind: String,
}

pub struct GitHub {
    http: Client,
    base: String,
}

impl GitHub {
    pub fn new() -> Result<Self> {
        let http = Client::builder()
            .user_agent(concat!("Trackit/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(20))
            .redirect(Policy::none())
            .build()
            .map_err(|_| AppError::GitHubNetwork)?;
        Ok(Self {
            http,
            base: "https://api.github.com".into(),
        })
    }

    async fn get<T: DeserializeOwned>(&self, path: &str, token: &str) -> Result<T> {
        let response = self
            .http
            .get(format!("{}{path}", self.base))
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2026-03-10")
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| AppError::GitHubNetwork)?;
        check_status(&response)?;
        response.json().await.map_err(|_| AppError::GitHubResponse)
    }

    pub async fn repositories(&self, token: &str, login: Option<&str>) -> Result<Catalog> {
        let user: User = self.get("/user", token).await?;
        if user.id == 0 || user.login.is_empty() {
            return Err(AppError::GitHubResponse);
        }
        if login.is_some_and(|name| !user.login.eq_ignore_ascii_case(name)) {
            return Err(AppError::GitHubCredentials);
        }
        let mut repositories = vec![];
        let mut seen = HashSet::new();
        for page in 1.. {
            let path = format!(
                "/user/repos?visibility=private&sort=full_name&direction=asc&per_page=100&page={page}"
            );
            let rows: Vec<Repo> = self.get(&path, token).await?;
            let count = rows.len();
            let before = seen.len();
            for repo in rows {
                if repo.id == 0 || !repo.full_name.contains('/') {
                    return Err(AppError::GitHubResponse);
                }
                if seen.insert(repo.id) && repo.private && repo.owner.kind == "Organization" {
                    repositories.push(Repository {
                        id: repo.id.to_string(),
                        name: repo.full_name,
                    });
                }
            }
            if count < 100 {
                break;
            }
            if seen.len() == before {
                return Err(AppError::GitHubResponse);
            }
        }
        Ok(Catalog {
            account_id: user.id.to_string(),
            login: user.login,
            repositories,
        })
    }
}

fn check_status(response: &Response) -> Result<()> {
    let headers = response.headers();
    match response.status() {
        StatusCode::OK => Ok(()),
        StatusCode::UNAUTHORIZED => Err(AppError::GitHubUnauthorized),
        StatusCode::FORBIDDEN
            if headers.contains_key("retry-after")
                || headers
                    .get("x-ratelimit-remaining")
                    .is_some_and(|n| n == "0") =>
        {
            Err(AppError::GitHubRateLimit)
        }
        StatusCode::TOO_MANY_REQUESTS => Err(AppError::GitHubRateLimit),
        StatusCode::FORBIDDEN => Err(AppError::GitHubForbidden),
        s if s.is_server_error() => Err(AppError::GitHubNetwork),
        _ => Err(AppError::GitHubResponse),
    }
}

// Store the token and selection in one vault write so a failed replacement
// can never pair a new account with the previous account's repositories.
fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new("app.trackit.desktop", "github-cloud").map_err(|_| AppError::Vault)
}

pub fn saved() -> Result<Option<(Catalog, Zeroizing<String>)>> {
    match entry()?.get_secret() {
        Ok(bytes) => {
            let (catalog, token): (Catalog, String) =
                serde_json::from_slice(&Zeroizing::new(bytes)).map_err(|_| AppError::Vault)?;
            Ok(Some((catalog, Zeroizing::new(token))))
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(AppError::Vault),
    }
}

pub fn remember(selection: &Catalog, token: &str) -> Result<()> {
    let bytes =
        Zeroizing::new(serde_json::to_vec(&(selection, token)).map_err(|_| AppError::Vault)?);
    entry()?.set_secret(&bytes).map_err(|e| match e {
        keyring::Error::TooLong(..) => AppError::GitHubCapacity,
        _ => AppError::Vault,
    })
}

pub fn forget() -> Result<()> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err(AppError::Vault),
    }
}
