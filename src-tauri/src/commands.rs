use crate::application::story::planning::{Plan, PlanInput, StoryDetail, StorySummary};
use crate::{
    application::kpi::{Inputs, Scorecard},
    application::workspace::{self, Cache, Project, Scope, SprintRef},
    error::{AppError, Result},
    infrastructure::{
        credentials,
        jira::{self, Jira},
        platform,
        storage::Store,
    },
    presentation::Dashboard,
};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::{AppHandle, Manager, State, WebviewWindow, ipc::Channel};
use tokio::sync::{Mutex, MutexGuard};
pub mod local_ai;
use local_ai::LocalAi;

#[derive(Default)]
pub struct Connection(Mutex<Option<Jira>>);

impl Connection {
    async fn client(&self) -> Result<MutexGuard<'_, Option<Jira>>> {
        let mut active = self.0.lock().await;
        if active.is_none() {
            let credentials = credentials::saved()?.ok_or(AppError::Disconnected)?;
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
pub struct SnapshotView {
    unloaded: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    reload_selections: bool,
    revision: jiff::Timestamp,
    freshness: workspace::Freshness,
    deferred_comments: BTreeMap<String, usize>,
    comment_documents: BTreeMap<String, serde_json::Value>,
    ticket_details: BTreeMap<String, workspace::TicketDetails>,
    reports: crate::application::reports::Reports,
    avatars: Avatars,
    worklogs: Option<crate::application::worklog::Report>,
    insights: Option<crate::application::insights::Insights>,
    kpi: Option<Scorecard>,
    scope: Scope,
    minute_precision: bool,
    excluded: Vec<String>,
    missing_comments: Vec<String>,
    report: Dashboard,
}

#[derive(Default, Serialize)]
struct Avatars {
    images: Vec<String>,
    comments: BTreeMap<String, usize>,
    assignees: BTreeMap<String, usize>,
    reporters: BTreeMap<String, usize>,
    uploaders: BTreeMap<String, usize>,
}

// Keep remote addresses in Rust and send each image to the webview once.
impl Avatars {
    fn take(snapshot: &mut workspace::Snapshot) -> Self {
        let mut result = Self::default();
        let Some(images) = snapshot.avatars.take() else {
            return result;
        };
        let mut indices = BTreeMap::new();
        for (url, image) in images {
            indices.insert(url, result.images.len());
            result.images.push(image);
        }
        for issue in &mut snapshot.issues {
            let profiles = std::mem::take(&mut issue.profiles);
            for (refs, entries) in [
                (profiles.comments, &mut result.comments),
                (profiles.assignees, &mut result.assignees),
                (profiles.reporters, &mut result.reporters),
                (profiles.uploaders, &mut result.uploaders),
            ] {
                for (key, url) in refs {
                    if let Some(&index) = indices.get(&url) {
                        entries.insert(key, index);
                    }
                }
            }
        }
        result
    }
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
        workspace.snapshots = cache
            .snapshots
            .into_iter()
            .enumerate()
            .map(|(index, mut s)| {
                // Only the selection menu and velocity comparison need inactive
                // scopes on startup. Keep the full encrypted records on disk.
                if index == 0 {
                    return snapshot_view(s);
                }
                s.issues.clear();
                s.avatars = None;
                s.worklogs = None;
                s.kpi = Default::default();
                let mut summary = snapshot_view(s)?;
                summary.unloaded = true;
                Ok(summary)
            })
            .collect::<Result<_>>()?;
    }
    Ok(workspace)
}

pub(crate) fn snapshot_view(mut snapshot: workspace::Snapshot) -> Result<SnapshotView> {
    let scope = snapshot.scope.clone();
    let window = scope
        .sprint
        .as_ref()
        .and_then(|s| s.details?.window(snapshot.as_of));
    let worklogs = snapshot
        .worklogs
        .take()
        .map(|logs| logs.report(window, snapshot.as_of));
    let kpi = scope
        .sprint
        .as_ref()
        .map(|_| snapshot.scorecard())
        .transpose()
        .map_err(|_| AppError::Analysis)?;
    let minute_precision = snapshot.minute_precision;
    let avatars = Avatars::take(&mut snapshot);
    // Keep formatted display content separate from the plain text used as evidence.
    let comment_documents = snapshot
        .issues
        .iter_mut()
        .flat_map(|item| item.comments.iter_mut().flatten())
        .filter_map(|note| note.document.take().map(|doc| (note.id.clone(), doc)))
        .collect();
    let ticket_details = snapshot
        .issues
        .iter_mut()
        .filter_map(|issue| {
            issue
                .details
                .take()
                .map(|details| (issue.key.clone(), details))
        })
        .collect();
    let freshness = snapshot.freshness.clone();
    let deferred_comments = snapshot
        .issues
        .iter()
        .filter_map(|item| item.deferred_comments.map(|n| (item.key.clone(), n)))
        .collect();
    let analysis = workspace::analyze(snapshot).map_err(|_| AppError::InvalidResponse)?;
    Ok(SnapshotView {
        unloaded: false,
        reload_selections: false,
        revision: analysis.report.as_of,
        freshness,
        deferred_comments,
        comment_documents,
        ticket_details,
        avatars,
        worklogs,
        reports: analysis.reports,
        insights: analysis.insights,
        kpi,
        scope,
        minute_precision,
        excluded: analysis.excluded,
        missing_comments: analysis.missing_comments,
        report: analysis.report.into(),
    })
}

#[tauri::command]
pub async fn load_workspace(app: AppHandle, state: State<'_, Connection>) -> Result<Workspace> {
    let current = state.0.lock().await;
    let site = if let Some(client) = current.as_ref() {
        Some(client.auth.site.clone())
    } else {
        credentials::saved()?.map(|auth| auth.site.clone())
    };
    view(store(&app).await?.read().await?, site).await
}

#[tauri::command]
pub async fn load_selection(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
) -> Result<SnapshotView> {
    let active = state.0.lock().await;
    let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
    if let Some(client) = active.as_ref()
        && (client.auth.site != cache.site || client.account_id != cache.account_id)
    {
        return Err(AppError::Disconnected);
    }
    let saved = cache
        .snapshots
        .into_iter()
        .find(|s| s.scope.same_as(&scope))
        .ok_or(AppError::Scope)?;
    tauri::async_runtime::spawn_blocking(move || snapshot_view(saved))
        .await
        .map_err(|_| AppError::Analysis)?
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
    let mut active = state.0.lock().await;
    let auth = platform::prompt(&window, site).await?;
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
        credentials::remember(&client.auth)?;
    } else {
        credentials::forget()?;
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
pub async fn refresh_jira(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    as_of: jiff::Timestamp,
    request: jira::Refresh,
) -> Result<Option<SnapshotView>> {
    let active = state.client().await?;
    let client = active.as_ref().ok_or(AppError::Disconnected)?;
    let mut db = store(&app).await?;
    let mut cache = db.read().await?.ok_or(AppError::Scope)?;
    if cache.site != client.auth.site || cache.account_id != client.account_id {
        return Err(AppError::Disconnected);
    }
    let index = cache
        .snapshots
        .iter()
        .position(|s| s.scope.same_as(&scope))
        .ok_or(AppError::Scope)?;
    let check = matches!(request, jira::Refresh::Check);
    let mut changed = client.refresh(&mut cache.snapshots[index], request).await?;
    if check && cache.share_details(&scope) {
        let saved = &mut cache.snapshots[index];
        saved.freshness.reconciled.get_or_insert(saved.as_of);
        saved.as_of = jiff::Timestamp::now();
        changed = true;
    }
    let reload_selections = changed && cache.invalidate_discussions(index);
    let saved = &cache.snapshots[index];
    let revision = saved.as_of;
    // Advance ongoing visits and WIP locally after validation. Keep the
    // encrypted revision stable for optimistic edits and closed cutoffs.
    let now = jiff::Timestamp::now();
    let advance = check
        && !changed
        && !saved.issues.is_empty()
        && now - revision >= jiff::SignedDuration::from_mins(1)
        && !matches!(
            saved
                .scope
                .sprint
                .as_ref()
                .and_then(|s| s.details)
                .map(|d| d.state),
            Some(workspace::SprintState::Closed | workspace::SprintState::Future)
        );
    if !changed && revision == as_of && !advance {
        return Ok(None);
    }
    let mut snapshot = saved.clone();
    if advance {
        snapshot.as_of = now;
    }
    let mut result = tauri::async_runtime::spawn_blocking(move || snapshot_view(snapshot))
        .await
        .map_err(|_| AppError::Analysis)??;
    result.revision = revision;
    result.reload_selections = reload_selections;
    if changed {
        db.save(&cache).await?;
    }
    Ok(Some(result))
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
    let notify = |done, total| {
        let _ = progress.send(Progress { done, total });
    };
    let snapshot = if cache.snapshots.iter().any(|s| s.scope.same_as(&scope)) {
        client.snapshot(scope, notify).await?
    } else {
        client.initial(scope, &cache.snapshots, notify).await?
    };
    cache.update(snapshot);
    db.save(&cache).await?;
    view(Some(cache), Some(client.auth.site.clone())).await
}

#[tauri::command]
pub async fn save_capacity(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    as_of: jiff::Timestamp,
    hours: Option<f64>,
) -> Result<Scorecard> {
    if hours.is_some_and(|h| !h.is_finite() || h < 0.01) {
        return Err(AppError::Scope);
    }
    let _guard = state.0.lock().await;
    let mut db = store(&app).await?;
    let mut cache = db.read().await?.ok_or(AppError::Scope)?;
    let snapshot = cache
        .snapshots
        .iter_mut()
        .find(|s| s.scope.sprint.is_some() && s.scope.same_as(&scope) && s.as_of == as_of)
        .ok_or(AppError::Scope)?;
    snapshot.kpi.capacity_hours = hours;
    let card = snapshot.scorecard().map_err(AppError::Kpi)?;
    db.save(&cache).await?;
    Ok(card)
}

#[tauri::command]
pub async fn save_kpi(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    as_of: jiff::Timestamp,
    inputs: Option<Inputs>,
) -> Result<Scorecard> {
    edit_kpi(app, state, scope, as_of, move |snapshot| {
        snapshot.kpi.draft = inputs;
        snapshot.kpi.needs_review = false;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn set_return_excluded(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    as_of: jiff::Timestamp,
    id: String,
    excluded: bool,
) -> Result<Scorecard> {
    edit_kpi(app, state, scope, as_of, move |snapshot| {
        snapshot
            .set_return_excluded(id, excluded)
            .then_some(())
            .ok_or(AppError::StaleKpi)
    })
    .await
}

async fn edit_kpi(
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    as_of: jiff::Timestamp,
    edit: impl FnOnce(&mut workspace::Snapshot) -> Result<()> + Send,
) -> Result<Scorecard> {
    // Serialize edits with sync, reconnect and disconnect. No Jira access is needed.
    let _guard = state.0.lock().await;
    let mut db = store(&app).await?;
    let mut cache = db.read().await?.ok_or(AppError::StaleKpi)?;
    let snapshot = cache
        .snapshots
        .iter_mut()
        .find(|s| s.scope.sprint.is_some() && s.scope.same_as(&scope) && s.as_of == as_of)
        .ok_or(AppError::StaleKpi)?;
    edit(snapshot)?;
    let card = snapshot.scorecard().map_err(AppError::Kpi)?;
    db.save(&cache).await?;
    Ok(card)
}

#[tauri::command]
pub async fn story_context(
    ai: State<'_, LocalAi>,
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    key: String,
    saved_only: bool,
) -> Result<crate::application::story::Context> {
    use crate::application::story;
    ai.check()?;
    let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
    let item = story::selected(&cache, &scope, &key)?;
    let live = if saved_only || story::parent_key(item).is_none() {
        None
    } else {
        let active = state.client().await?;
        let client = active.as_ref().ok_or(AppError::Disconnected)?;
        Some(client.story(&cache, &scope, &key).await?)
    };
    tauri::async_runtime::spawn_blocking(move || story::Context::build(&cache, &scope, &key, live))
        .await
        .map_err(|_| AppError::Analysis)?
}

#[tauri::command]
pub async fn list_stories(
    ai: State<'_, LocalAi>,
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
) -> Result<Vec<StorySummary>> {
    ai.check()?;
    let mut active = state.client().await?;
    let client = active.as_mut().ok_or(AppError::Disconnected)?;
    let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
    client.stories(&cache, &scope).await
}

#[tauri::command]
pub async fn planning_detail(
    ai: State<'_, LocalAi>,
    app: AppHandle,
    state: State<'_, Connection>,
    scope: Scope,
    key: String,
) -> Result<StoryDetail> {
    ai.check()?;
    let mut active = state.client().await?;
    let client = active.as_mut().ok_or(AppError::Disconnected)?;
    let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
    client.planning_detail(&cache, &scope, &key).await
}

#[tauri::command]
pub async fn generate_subtasks(
    ai: State<'_, LocalAi>,
    model: String,
    input: PlanInput,
) -> Result<Plan> {
    ai.run(async { ai.reviewer().await?.plan(&model, input).await })
        .await
}

#[tauri::command]
pub async fn story_models(
    ai: State<'_, LocalAi>,
) -> Result<Vec<crate::application::story::reviewer::Model>> {
    ai.run(async { ai.reviewer().await?.models().await }).await
}

#[tauri::command]
pub async fn review_story(
    ai: State<'_, LocalAi>,
    model: String,
    input: crate::application::story::Input,
) -> Result<crate::application::story::Review> {
    ai.run(async { ai.reviewer().await?.review(&model, input).await })
        .await
}

#[tauri::command]
pub async fn preview_attachment(
    app: AppHandle,
    state: State<'_, Connection>,
    key: String,
    attachment_id: String,
) -> Result<jira::ImagePreview> {
    let active = state.client().await?;
    let client = active.as_ref().ok_or(AppError::Disconnected)?;
    let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
    client
        .preview_attachment(&cache, &key, &attachment_id)
        .await
}

#[tauri::command]
pub async fn linked_ticket(
    app: AppHandle,
    state: State<'_, Connection>,
    key: String,
) -> Result<LinkedTicket> {
    let item = {
        let mut active = state.client().await?;
        let client = active.as_mut().ok_or(AppError::Disconnected)?;
        let cache = store(&app).await?.read().await?.ok_or(AppError::Scope)?;
        client.linked_item(&key, &cache).await?
    };
    let at = jiff::Timestamp::now();
    tauri::async_runtime::spawn_blocking(move || {
        let missing_comments = item.comments.is_none();
        let links = item.links.clone();
        match workspace::linked_history(item, at) {
            Ok(ticket) => LinkedTicket::Complete {
                ticket: Box::new(ticket.into()),
                missing_comments,
                as_of: at,
            },
            Err(_) => LinkedTicket::Incomplete { links },
        }
    })
    .await
    .map_err(|_| AppError::Analysis)
}

#[derive(Serialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub enum LinkedTicket {
    Complete {
        ticket: Box<crate::presentation::Ticket>,
        missing_comments: bool,
        as_of: jiff::Timestamp,
    },
    Incomplete {
        links: Vec<crate::application::Link>,
    },
}

#[tauri::command]
pub async fn disconnect_jira(app: AppHandle, state: State<'_, Connection>) -> Result<()> {
    let mut active = state.0.lock().await;
    credentials::forget()?;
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
