use crate::{
    application::github::Catalog,
    error::{AppError, Result},
    infrastructure::{github, platform},
};
use serde::Serialize;
use tauri::{State, WebviewWindow};
use tokio::sync::Mutex;
use zeroize::Zeroizing;

pub struct GitHubConnection {
    client: Result<github::GitHub>,
    pending: Mutex<Pending>,
}

#[derive(Default)]
struct Pending {
    revision: u32,
    draft: Option<(Catalog, Zeroizing<String>)>,
}

impl GitHubConnection {
    pub fn new(client: Result<github::GitHub>) -> Self {
        Self {
            client,
            pending: Mutex::default(),
        }
    }

    pub async fn clear(&self) -> Result<()> {
        let mut pending = self.pending.lock().await;
        pending.draft = None;
        github::forget()
    }
}

#[derive(Serialize)]
pub struct Choices {
    revision: u32,
    catalog: Catalog,
}

#[tauri::command]
pub fn github_status() -> Result<Option<Catalog>> {
    Ok(github::saved()?.map(|(selection, _)| selection))
}

#[tauri::command]
pub async fn github_repositories(
    window: WebviewWindow,
    state: State<'_, GitHubConnection>,
    reconnect: bool,
) -> Result<Choices> {
    let mut pending = state.pending.lock().await;
    pending.draft = None;
    let client = state.client.as_ref().map_err(|_| AppError::GitHubNetwork)?;
    let (catalog, token) = if reconnect {
        let (login, token) = platform::prompt_github(&window).await?;
        (client.repositories(&token, Some(&login)).await?, token)
    } else {
        let (saved, token) = github::saved()?.ok_or(AppError::GitHubCredentials)?;
        let catalog = client.repositories(&token, None).await?;
        if catalog.account_id != saved.account_id {
            return Err(AppError::GitHubCredentials);
        }
        (catalog, token)
    };
    pending.revision = pending.revision.wrapping_add(1);
    if !catalog.repositories.is_empty() {
        pending.draft = Some((catalog.clone(), token));
    }
    Ok(Choices {
        revision: pending.revision,
        catalog,
    })
}

#[tauri::command]
pub async fn save_github(
    state: State<'_, GitHubConnection>,
    revision: u32,
    ids: Vec<String>,
) -> Result<Catalog> {
    let mut pending = state.pending.lock().await;
    let (catalog, token) = pending
        .draft
        .as_ref()
        .filter(|_| pending.revision == revision)
        .ok_or(AppError::GitHubSelection)?;
    let selection = catalog.selection(&ids)?;
    github::remember(&selection, token)?;
    pending.draft = None;
    Ok(selection)
}

#[tauri::command]
pub async fn cancel_github(state: State<'_, GitHubConnection>, revision: u32) -> Result<()> {
    let mut pending = state.pending.lock().await;
    if pending.revision == revision {
        pending.draft = None;
    }
    Ok(())
}

#[tauri::command]
pub async fn disconnect_github(state: State<'_, GitHubConnection>) -> Result<()> {
    state.clear().await
}

#[tauri::command]
pub fn open_github_token_page() -> Result<()> {
    open::that_detached("https://github.com/settings/personal-access-tokens/new")
        .map_err(|_| AppError::GitHubOpen)
}
