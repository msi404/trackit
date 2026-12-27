use crate::{
    application::workspace::{self, Cache, Project, Scope, SprintRef},
    error::{AppError, Result},
    infrastructure::{
        jira::{self, Jira},
        storage::Store,
        windows,
    },
    presentation::Dashboard,
};
use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow, ipc::Channel};
use tokio::sync::{Mutex, MutexGuard};

#[derive(Default)]
pub struct Connection(Mutex<Option<Jira>>);

impl Connection {
    async fn client(&self) -> Result<MutexGuard<'_, Option<Jira>>> {
        let mut active = self.0.lock().await;
        if active.is_none() {
            let credentials = windows::saved()?.ok_or(AppError::Disconnected)?;
            *active = Some(Jira::connect(credentials).await?);
        }
        Ok(active)
    }
}

async fn store(app: &AppHandle) -> Result<Store> {
    let directory = app
        .path()
        .app_local_data_dir()
        .map_err(|_| AppError::Storage)?;
    Store::open(&directory).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    site: Option<String>,
    connected: bool,
    snapshots: Vec<SnapshotView>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotView {
    scope: Scope,
    minute_precision: bool,
    excluded: Vec<String>,
    missing_comments: Vec<String>,
    report: Dashboard,
}

// Cached projects can contain thousands of comments. Keep the CPU work,
// including the first model load, off the async runtime's worker threads.
async fn view(cache: Option<Cache>, connected_site: Option<String>) -> Result<Workspace> {
    tauri::async_runtime::spawn_blocking(move || analyze_workspace(cache, connected_site))
        .await
        .map_err(|_| AppError::Analysis)?
}

fn analyze_workspace(cache: Option<Cache>, connected_site: Option<String>) -> Result<Workspace> {
    let mut workspace = Workspace {
        connected: connected_site.is_some(),
        site: connected_site,
        snapshots: vec![],
    };
    if let Some(cache) = cache {
        if workspace.site.as_ref().is_some_and(|s| s != &cache.site) {
            return Ok(workspace);
        }
        workspace.site = Some(jira::host(&cache.site)?);
        for snapshot in cache.snapshots {
            let scope = snapshot.scope.clone();
            let minute_precision = snapshot.minute_precision;
            let analysis = workspace::analyze(snapshot).map_err(|_| AppError::InvalidResponse)?;
            workspace.snapshots.push(SnapshotView {
                scope,
                minute_precision,
                excluded: analysis.excluded,
                missing_comments: analysis.missing_comments,
                report: analysis.report.into(),
            });
        }
    }
    Ok(workspace)
}

#[tauri::command]
pub async fn load_workspace(app: AppHandle, state: State<'_, Connection>) -> Result<Workspace> {
    let current = state.0.lock().await;
    let site = if let Some(client) = current.as_ref() {
        Some(client.auth.site.clone())
    } else {
        windows::saved()?.map(|auth| auth.site.clone())
    };
    view(store(&app).await?.read().await?, site).await
}

#[tauri::command]
pub async fn connect_jira(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, Connection>,
    site: String,
    remember: bool,
) -> Result<Workspace> {
    let site = jira::host(&site)?;
    let parent = window.hwnd().map_err(|_| AppError::Prompt)?.0 as isize;
    let mut active = state.0.lock().await;
    let auth = tauri::async_runtime::spawn_blocking(move || windows::prompt(site, parent))
        .await
        .map_err(|_| AppError::Prompt)??;
    let client = Jira::connect(auth).await?;
    let mut db = store(&app).await?;
    let mut cache = db.read().await?;
    if cache
        .as_ref()
        .is_some_and(|c| c.site != client.auth.site || c.account_id != client.account_id)
    {
        db.clear().await?;
        cache = None;
    }
    if remember {
        windows::remember(&client.auth)?;
    } else {
        windows::forget()?;
    }
    let site = client.auth.site.clone();
    *active = Some(client);
    view(cache, Some(site)).await
}

#[tauri::command]
pub async fn jira_projects(state: State<'_, Connection>) -> Result<Vec<Project>> {
    let active = state.client().await?;
    active
        .as_ref()
        .ok_or(AppError::Disconnected)?
        .projects()
        .await
}

#[tauri::command]
pub async fn jira_sprints(
    state: State<'_, Connection>,
    project_id: String,
) -> Result<Vec<SprintRef>> {
    let active = state.client().await?;
    active
        .as_ref()
        .ok_or(AppError::Disconnected)?
        .sprints(&project_id)
        .await
}

#[derive(Serialize)]
pub struct Progress {
    done: usize,
    total: usize,
}

#[tauri::command]
pub async fn sync_jira(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    progress: Channel<Progress>,
) -> Result<Workspace> {
    let active = state.client().await?;
    let client = active.as_ref().ok_or(AppError::Disconnected)?;
    let snapshot = client
        .snapshot(scope, |done, total| {
            let _ = progress.send(Progress { done, total });
        })
        .await?;
    let mut db = store(&app).await?;
    let mut cache = db
        .read()
        .await?
        .filter(|c| c.site == client.auth.site && c.account_id == client.account_id)
        .unwrap_or_else(|| Cache {
            site: client.auth.site.clone(),
            account_id: client.account_id.clone(),
            snapshots: vec![],
        });
    cache.update(snapshot);
    db.save(&cache).await?;
    view(Some(cache), Some(client.auth.site.clone())).await
}

#[tauri::command]
pub async fn disconnect_jira(app: AppHandle, state: State<'_, Connection>) -> Result<()> {
    let mut active = state.0.lock().await;
    windows::forget()?;
    *active = None;
    store(&app).await?.clear().await
}

#[tauri::command]
pub fn open_token_page() -> Result<()> {
    open::that_detached("https://id.atlassian.com/manage-profile/security/api-tokens")
        .map_err(|_| AppError::Open)
}

#[tauri::command]
pub async fn open_jira_issue(
    app: AppHandle,
    key: String,
    comment_id: Option<String>,
) -> Result<()> {
    if key.is_empty()
        || key.len() > 128
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::Open);
    }
    let cache = store(&app).await?.read().await?.ok_or(AppError::Open)?;
    let host = jira::host(&cache.site)?;
    let mut url = format!("https://{host}/browse/{key}");
    if let Some(id) = comment_id {
        let id = id.parse::<u64>().map_err(|_| AppError::Open)?;
        url.push_str(&format!("?focusedCommentId={id}"));
    }
    open::that_detached(url).map_err(|_| AppError::Open)
}
