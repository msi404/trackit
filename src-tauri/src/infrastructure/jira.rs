//! Read-only Jira Cloud REST v3. Never follow redirects or use a site-supplied URL for credentials.
mod avatars;
mod convert;
mod images;
pub use images::ImagePreview;
mod incremental;
mod metrics;
mod planning;
mod story;
pub use incremental::Section;
#[cfg(test)]
mod tests;
mod velocity;
mod worklogs;

use super::credentials::Credentials;
use crate::{
    application::workspace::{
        Project, Scope, Snapshot, SprintHistory, SprintRef, SprintState, WorkItem,
    },
    error::{AppError, Result},
};
use futures_util::{StreamExt, TryStreamExt, stream};
use jiff::Timestamp;
use reqwest::{Client, StatusCode, redirect::Policy};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    sync::OnceLock,
    time::Duration,
};
use uuid::Uuid;

pub fn host(input: &str) -> Result<String> {
    let candidate = input.trim().to_ascii_lowercase();
    let host = candidate
        .strip_prefix("https://")
        .unwrap_or(&candidate)
        .trim_end_matches('/');
    let slug = host.strip_suffix(".atlassian.net").ok_or(AppError::Site)?;
    if slug.is_empty()
        || slug.len() > 63
        || slug.starts_with('-')
        || slug.ends_with('-')
        || !slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(AppError::Site);
    }
    Ok(host.to_owned())
}

fn number(id: &str) -> Result<u64> {
    id.parse::<u64>()
        .ok()
        .filter(|n| *n > 0)
        .ok_or(AppError::Scope)
}

#[derive(Default)]
struct CustomFields {
    acceptance: Vec<String>,
    planning: Vec<(String, String)>,
    sprint: Option<String>,
    estimates: Vec<String>,
    flags: Vec<String>,
}

impl CustomFields {
    fn discover(fields: &[Value]) -> Self {
        let mut result = Self::default();
        for field in fields {
            let Some(id) = field["id"].as_str().filter(|id| {
                id.strip_prefix("customfield_")
                    .is_some_and(|v| number(v).is_ok())
            }) else {
                continue;
            };
            if field["schema"]["custom"] == "com.pyxis.greenhopper.jira:gh-sprint" {
                result.sprint = Some(id.into());
            } else {
                match field["name"]
                    .as_str()
                    .unwrap_or_default()
                    .trim()
                    .to_ascii_lowercase()
                    .as_str()
                {
                    "story points" | "story point estimate" => result.estimates.push(id.into()),
                    "flagged" => result.flags.push(id.into()),
                    "knowledge" | "effort" | "efforts" | "complexity" | "recommended points" => {
                        result.planning.push((
                            id.into(),
                            field["name"].as_str().unwrap_or_default().trim().into(),
                        ));
                    }
                    "acceptance criteria" | "acceptance criteria (ac)" => {
                        result.acceptance.push(id.into())
                    }
                    _ => {}
                }
            }
        }
        result
    }

    fn append(&self, fields: &mut String) {
        for id in self.estimates.iter().chain(&self.flags) {
            fields.push(',');
            fields.push_str(id);
        }
    }

    fn indicators(&self, fields: &Value) -> crate::application::insights::Indicators {
        let mut estimates = self
            .estimates
            .iter()
            .filter_map(|id| fields[id].as_f64().filter(|n| *n >= 0.));
        let points = estimates.next().filter(|_| estimates.next().is_none());
        let flagged = self
            .flags
            .iter()
            .filter_map(|id| match fields.get(id)? {
                Value::Null => Some(false),
                Value::Array(options) => Some(!options.is_empty()),
                _ => None,
            })
            .reduce(|a, b| a || b);
        crate::application::insights::Indicators { points, flagged }
    }
}

pub struct Jira {
    http: Client,
    base: String,
    pub auth: Credentials,
    pub account_id: String,
    timezone: Option<jiff::tz::TimeZone>,
    custom_fields: OnceLock<CustomFields>,
    discovered_links: HashSet<String>,
    planning_images: BTreeMap<String, planning::VisibleImages>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Refresh {
    Check,
    Reconcile,
    Ticket(String),
    Section(Section),
}

const ISSUE_FIELDS: &str = "summary,created,updated,project,status,assignee,issuelinks,issuetype,description,reporter,components,parent,timeoriginalestimate,timetracking,timespent,timeestimate,attachment,priority,labels,fixVersions,duedate";

impl Jira {
    pub async fn connect(auth: Credentials) -> Result<Self> {
        let site = host(&auth.site)?;
        let http = Client::builder()
            .https_only(true)
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(35))
            .user_agent(concat!(
                "Trackit/",
                env!("CARGO_PKG_VERSION"),
                " (desktop, read-only)"
            ))
            .build()
            .map_err(|_| AppError::Network)?;
        // Tenant discovery is unauthenticated, so it cannot reject a token.
        let tenant = Self::read_json(|| http.get(format!("https://{site}/_edge/tenant_info")))
            .await
            .map_err(|error| match error {
                AppError::Network | AppError::RateLimit => error,
                _ => AppError::Site,
            })?;
        let cloud = tenant["cloudId"]
            .as_str()
            .and_then(|s| Uuid::parse_str(s).ok())
            .ok_or(AppError::Site)?;
        let base = format!("https://api.atlassian.com/ex/jira/{cloud}/rest/api/3");
        let mut client = Self {
            http,
            base,
            auth,
            account_id: String::new(),
            timezone: None,
            custom_fields: OnceLock::new(),
            discovered_links: HashSet::new(),
            planning_images: BTreeMap::new(),
        };
        let me = client.get("myself", &[]).await?;
        client.account_id = convert::required(&me["accountId"])?.to_owned();
        client.timezone = me["timeZone"]
            .as_str()
            .and_then(|name| jiff::tz::TimeZone::get(name).ok());
        Ok(client)
    }

    async fn get(&self, path: &str, query: &[(&str, String)]) -> Result<Value> {
        let url = format!("{}/{path}", self.base);
        Self::read_json(|| {
            self.http
                .get(&url)
                .query(query)
                .basic_auth(&self.auth.email, Some(&self.auth.token))
                .header("Accept", "application/json")
        })
        .await
    }

    // Retry just the failed GET, never the entire snapshot or a sign-in prompt.
    async fn read_json(request: impl Fn() -> reqwest::RequestBuilder) -> Result<Value> {
        let mut retried = false;
        loop {
            let mut delay = 1;
            let error = match request().send().await {
                Err(_) => AppError::Network,
                Ok(response) if response.status().is_success() => match response.bytes().await {
                    Ok(bytes) => {
                        return serde_json::from_slice(&bytes)
                            .map_err(|_| AppError::InvalidResponse);
                    }
                    Err(_) => AppError::Network,
                },
                Ok(response) => {
                    let error = match response.status() {
                        StatusCode::UNAUTHORIZED => return Err(AppError::Unauthorized),
                        StatusCode::FORBIDDEN => return Err(AppError::Forbidden),
                        StatusCode::NOT_FOUND => return Err(AppError::NotFound),
                        StatusCode::TOO_MANY_REQUESTS => AppError::RateLimit,
                        StatusCode::REQUEST_TIMEOUT => AppError::Network,
                        s if s.is_server_error() => AppError::Network,
                        _ => return Err(AppError::InvalidResponse),
                    };
                    delay = response
                        .headers()
                        .get("retry-after")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.parse::<u64>().ok())
                        .unwrap_or(2);
                    error
                }
            };
            if retried || delay > 5 {
                return Err(error);
            }
            retried = true;
            tokio::time::sleep(Duration::from_secs(delay)).await;
        }
    }

    /// Offset pagination for projects, changelogs and issue comments.
    async fn pages(&self, path: &str, field: &str) -> Result<Vec<Value>> {
        let mut rows = Vec::new();
        loop {
            let start = rows.len() as u64;
            let mut page = self
                .get(
                    path,
                    &[("startAt", start.to_string()), ("maxResults", "100".into())],
                )
                .await?;
            if page["startAt"].as_u64().is_some_and(|v| v != start) {
                return Err(AppError::InvalidResponse);
            }
            let total = page["total"].as_u64();
            let last = page["isLast"].as_bool();
            let batch = page[field]
                .as_array_mut()
                .ok_or(AppError::InvalidResponse)?;
            rows.append(batch);
            let end = rows.len() as u64;
            if last == Some(true) || total == Some(end) {
                if total.is_some_and(|v| v != end) || last == Some(false) {
                    return Err(AppError::InvalidResponse);
                }
                break;
            }
            if start == end || total.is_some_and(|t| end > t) || (last.is_none() && total.is_none())
            {
                return Err(AppError::InvalidResponse);
            }
        }
        Ok(rows)
    }

    pub async fn projects(&self) -> Result<Vec<Project>> {
        self.pages("project/search", "values")
            .await?
            .into_iter()
            .map(|v| serde_json::from_value(v).map_err(|_| AppError::InvalidResponse))
            .collect()
    }

    async fn my_issues(&self, jql: &str, fields: &str) -> Result<Vec<Value>> {
        let mut items = vec![];
        for issue in self.search(jql, fields).await? {
            if convert::required(&issue["fields"]["assignee"]["accountId"])? == self.account_id {
                items.push(issue);
            }
        }
        Ok(items)
    }

    async fn search(&self, jql: &str, fields: &str) -> Result<Vec<Value>> {
        let mut seen = HashSet::new();
        let mut tokens = HashSet::new();
        let mut query = vec![
            ("jql", jql.to_owned()),
            ("fields", fields.to_owned()),
            ("maxResults", "100".into()),
        ];
        let mut result = vec![];
        loop {
            let mut page = self.get("search/jql", &query).await?;
            let issues = page["issues"]
                .as_array_mut()
                .ok_or(AppError::InvalidResponse)?;
            for issue in issues.drain(..) {
                let id = convert::required(&issue["id"])?;
                if seen.insert(id.to_owned()) {
                    result.push(issue);
                }
            }
            if page["isLast"] == true {
                break;
            }
            if let Some(next) = page["nextPageToken"].as_str().filter(|s| !s.is_empty()) {
                if !tokens.insert(next.to_owned()) {
                    return Err(AppError::InvalidResponse);
                }
                query.truncate(3);
                query.push(("nextPageToken", next.to_string()));
            } else if page["isLast"] == false {
                return Err(AppError::InvalidResponse);
            } else {
                break;
            }
        }
        Ok(result)
    }

    /// Discover site-specific custom field identifiers once per connection.
    async fn field_catalog(&self) -> Result<&CustomFields> {
        if let Some(fields) = self.custom_fields.get() {
            return Ok(fields);
        }
        let fields = self.get("field", &[]).await?;
        let list = fields.as_array().ok_or(AppError::InvalidResponse)?;
        Ok(self
            .custom_fields
            .get_or_init(|| CustomFields::discover(list)))
    }

    async fn sprint_field(&self) -> Result<Option<String>> {
        Ok(self.field_catalog().await?.sprint.clone())
    }

    async fn append_sprint_field(&self, fields: &mut String) -> Result<Option<String>> {
        match self.sprint_field().await {
            Ok(Some(id)) => {
                fields.push(',');
                fields.push_str(&id);
                Ok(Some(id))
            }
            Err(AppError::Unauthorized) => Err(AppError::Unauthorized),
            _ => Ok(None),
        }
    }

    pub async fn sprints(&self, project_id: &str) -> Result<Vec<SprintRef>> {
        let project = number(project_id)?;
        let Some(id) = self.sprint_field().await? else {
            return Ok(vec![]);
        };
        let jql =
            format!("project = {project} AND assignee = currentUser() AND sprint IN openSprints()");
        let items = self.my_issues(&jql, &format!("assignee,{id}")).await?;
        let mut active = BTreeMap::new();
        for issue in items {
            for sprint in issue["fields"][&id].as_array().into_iter().flatten() {
                if let Some(details) = convert::sprint_details(sprint)
                    && details.state == SprintState::Active
                {
                    let id = sprint["id"].as_u64().ok_or(AppError::InvalidResponse)?;
                    active.insert(
                        id,
                        SprintRef {
                            id,
                            name: convert::required(&sprint["name"])?.into(),
                            details: Some(details),
                        },
                    );
                }
            }
        }
        Ok(active.into_values().rev().collect())
    }

    async fn work_item(&self, issue: Value, prior: Option<WorkItem>) -> Result<WorkItem> {
        self.read_item(issue, prior, true).await
    }

    async fn read_item(
        &self,
        issue: Value,
        prior: Option<WorkItem>,
        details: bool,
    ) -> Result<WorkItem> {
        let id = number(convert::required(&issue["id"])?)?;
        let mut item = convert::issue(&issue)?;
        if let Some(custom) = self.custom_fields.get() {
            item.indicators = custom.indicators(&issue["fields"]);
        }
        if details {
            let mut details = convert::ticket_details(
                &issue["fields"],
                self.custom_fields.get().and_then(|c| c.sprint.as_deref()),
            );
            details.points = item.indicators.points;
            item.details = Some(details);
        }
        // An unchanged issue revision says nothing about group or role membership.
        if let Some(old) = prior {
            item.reuse_history(old, Timestamp::now());
        }
        if item.history.is_none() {
            let history = self.pages(&format!("issue/{id}/changelog"), "values").await;
            item.history = match history {
                Ok(records) => {
                    if item.kind.tracks_scope() {
                        let field = self.custom_fields.get().and_then(|c| c.sprint.as_deref());
                        item.sprint_changes = convert::sprint_history(
                            &records,
                            field,
                            &item,
                            &issue["fields"]["parent"],
                        );
                    }
                    convert::changes(records).ok()
                }
                Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => None,
                Err(e) => return Err(e),
            };
        }
        if let Some(history) = &item.history {
            // The table needs a count. Pending analysis always needs every page.
            if !details
                && !item.current.eq_ignore_ascii_case("pending")
                && !history.iter().any(|v| {
                    v.from.eq_ignore_ascii_case("pending") || v.to.eq_ignore_ascii_case("pending")
                })
                && let Some(n) = issue["fields"]["comment"]["total"].as_u64()
            {
                if n == 0 {
                    item.comments = Some(vec![]);
                    item.comments_checked_at = Some(Timestamp::now());
                } else {
                    item.deferred_comments = Some(n as usize);
                }
                return Ok(item);
            }
            self.refresh_comments(&mut item, id).await?;
        }
        Ok(item)
    }

    async fn refresh_comments(&self, item: &mut WorkItem, id: u64) -> Result<()> {
        let records = self.pages(&format!("issue/{id}/comment"), "comments").await;
        let mut photos = BTreeMap::new();
        let notes = match records {
            Ok(records) => {
                photos = records
                    .iter()
                    .filter_map(|record| {
                        let id = convert::required(&record["id"]).ok()?;
                        Some((id.to_owned(), avatars::photo(&record["author"])?))
                    })
                    .collect();
                convert::notes(records).ok()
            }
            Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => None,
            Err(e) => return Err(e),
        };
        if notes.is_none() {
            photos.clear();
        }
        item.profiles.comments = photos;
        item.comments = notes;
        item.deferred_comments = None;
        item.comments_checked_at = Some(Timestamp::now());
        Ok(())
    }

    pub async fn linked_item(
        &mut self,
        key: &str,
        cache: &crate::application::workspace::Cache,
    ) -> Result<WorkItem> {
        if self.auth.site != cache.site
            || self.account_id != cache.account_id
            || !(cache.contains_link(key) || self.discovered_links.contains(key))
            || !valid_key(key)
        {
            return Err(AppError::Scope);
        }
        let raw = self
            .get(
                &format!("issue/{key}"),
                &[("fields", "summary,created,status,issuelinks".into())],
            )
            .await?;
        if raw["key"] != key {
            return Err(AppError::InvalidResponse);
        }
        let mut item = self.work_item(raw, None).await?;
        self.complete_links(std::slice::from_mut(&mut item)).await?;
        self.discovered_links
            .extend(item.links.iter().map(|link| link.key.clone()));
        Ok(item)
    }

    // Jira often omits the assignee from embedded links. Resolve only missing
    // context in batches, without loading linked histories or adding tickets.
    async fn complete_links(&self, issues: &mut [WorkItem]) -> Result<()> {
        let mut by_key = BTreeMap::<String, Vec<_>>::new();
        let mut photos = BTreeMap::new();
        for link in issues.iter_mut().flat_map(|issue| &mut issue.links) {
            if link.assignee.is_some()
                && link.priority.is_some()
                && link.kind.issue_type.is_some()
                && link.status.is_some()
            {
                continue;
            }
            if valid_key(&link.key) {
                by_key.entry(link.key.clone()).or_default().push(link);
            }
        }
        let keys: Vec<_> = by_key.keys().cloned().collect();
        for batch in keys.chunks(50) {
            let jql = format!("key in ({})", batch.join(","));
            let items = match self
                .search(&jql, "status,issuetype,priority,assignee")
                .await
            {
                Ok(items) => items,
                Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                Err(AppError::RateLimit | AppError::Network) => break,
                Err(_) => continue,
            };
            for item in items {
                if let Some(key) = item["key"].as_str()
                    && let Some(links) = by_key.get_mut(key)
                {
                    for link in links {
                        if link.assignee.is_none()
                            && let Some(photo) = avatars::photo(&item["fields"]["assignee"])
                        {
                            photos.insert(key.to_owned(), photo);
                        }
                        convert::fill_link(link, &item["fields"]);
                    }
                }
            }
        }
        for issue in issues {
            for link in &issue.links {
                if let Some(photo) = photos.get(&link.key) {
                    issue
                        .profiles
                        .assignees
                        .entry(link.key.clone())
                        .or_insert_with(|| photo.clone());
                }
            }
        }
        Ok(())
    }

    fn scope_query(scope: &Scope) -> Result<(u64, String)> {
        let project = number(&scope.project.id)?;
        let mut jql = format!("project = {project} AND assignee = currentUser()");
        if let Some(sprint) = &scope.sprint {
            if sprint.id == 0 {
                return Err(AppError::Scope);
            }
            jql.push_str(&format!(" AND sprint = {}", sprint.id));
        }
        Ok((project, jql))
    }

    // Resolve each missing parent once per batch. Only sprint changes are retained.
    async fn parent_sprints(&self, items: &mut [WorkItem]) -> Result<()> {
        let mut parents: std::collections::BTreeSet<_> = items
            .iter()
            .filter_map(|item| match &item.sprint_changes {
                Some(SprintHistory::Inherited {
                    parent,
                    changes: None,
                }) => *parent,
                _ => None,
            })
            .collect();
        if parents.is_empty() {
            return Ok(());
        }
        let mut known = BTreeMap::new();
        for item in items.iter() {
            if let (Some(id), Some(SprintHistory::Direct(changes))) =
                (item.source_id, &item.sprint_changes)
                && parents.remove(&id)
            {
                known.insert(id, changes.clone());
            }
        }
        let field = self.custom_fields.get().and_then(|c| c.sprint.as_deref());
        let mut reads = stream::iter(parents)
            .map(|id| async move {
                let history = self.pages(&format!("issue/{id}/changelog"), "values").await;
                (id, history)
            })
            .buffered(3);
        while let Some((id, history)) = reads.next().await {
            match history {
                Ok(records) => {
                    if let Some(changes) = convert::sprint_changes(&records, field) {
                        known.insert(id, changes);
                    }
                }
                Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => {}
                Err(e) => return Err(e),
            }
        }
        for item in items {
            if let Some(SprintHistory::Inherited {
                parent: Some(parent),
                changes,
            }) = &mut item.sprint_changes
                && let Some(history) = known.get(parent)
            {
                *changes = Some(history.clone());
            }
        }
        Ok(())
    }

    pub async fn snapshot(
        &self,
        scope: Scope,
        progress: impl Fn(usize, usize),
    ) -> Result<Snapshot> {
        self.read_scope(scope, BTreeMap::new(), BTreeMap::new(), progress)
            .await
    }

    // The caller owns a private copy of the encrypted cache. Commit only
    // after every required page and the new report have succeeded.
    pub async fn refresh(&self, saved: &mut Snapshot, request: Refresh) -> Result<bool> {
        match request {
            Refresh::Check => return self.poll(saved).await,
            Refresh::Section(section) => return self.section(saved, section).await,
            Refresh::Ticket(key) => {
                let had_clock = saved.freshness.reconciled.is_some();
                if !valid_key(&key) {
                    return Err(AppError::Scope);
                }
                let previous = saved
                    .issues
                    .iter_mut()
                    .find(|item| item.key == key)
                    .ok_or(AppError::Scope)?;
                let (_, jql) = Self::scope_query(&saved.scope)?;
                let mut fields = ISSUE_FIELDS.to_owned();
                self.append_sprint_field(&mut fields).await?;
                if saved.scope.sprint.is_some()
                    && let Some(custom) = self.custom_fields.get()
                {
                    custom.append(&mut fields);
                }
                let mut matches = self
                    .my_issues(&format!("{jql} AND key = {key}"), &fields)
                    .await?;
                if let Some(raw) = matches.pop() {
                    if !matches.is_empty()
                        || raw["key"] != key
                        || raw["fields"]["project"]["id"] != saved.scope.project.id
                    {
                        return Err(AppError::InvalidResponse);
                    }
                    let mut fresh = self.work_item(raw, Some(previous.clone())).await?;
                    if saved.scope.sprint.is_some() {
                        self.parent_sprints(std::slice::from_mut(&mut fresh))
                            .await?;
                    }
                    self.complete_links(std::slice::from_mut(&mut fresh))
                        .await?;
                    if fresh.comments == previous.comments
                        && !previous.discussion_due(Timestamp::now())
                    {
                        fresh.comments_checked_at = previous.comments_checked_at;
                    }
                    if fresh == *previous && saved.avatars.is_some() {
                        return Ok(false);
                    }
                    if previous.history.is_some() && fresh.history.is_none() {
                        return Err(AppError::InvalidResponse);
                    }
                    let same = previous.updated.is_some()
                        && previous.updated == fresh.updated
                        && previous.current == fresh.current
                        && previous.source_id == fresh.source_id;
                    *previous = fresh;
                    if same {
                        saved.freshness.reconciled.get_or_insert(saved.as_of);
                        self.finish_personal(saved).await;
                        return Ok(true);
                    }
                    if had_clock {
                        self.invalidate_dependents(saved);
                        self.poll(saved).await?;
                        self.finish_personal(saved).await;
                        return Ok(true);
                    }
                }
                // Missing from the scoped search may mean reassignment or
                // removal. Reconcile membership before changing any totals.
            }
            _ => {}
        }
        // Re-read old comments once so cached revisions gain author photos.
        let prior = if saved.avatars.is_some() {
            std::mem::take(&mut saved.issues)
                .into_iter()
                .map(|item| (item.key.clone(), item))
                .collect()
        } else {
            BTreeMap::new()
        };
        let mut next = self
            .read_scope(
                saved.scope.clone(),
                prior,
                saved.avatars.take().unwrap_or_default(),
                |_, _| {},
            )
            .await?;
        next.kpi.refresh_draft(std::mem::take(&mut saved.kpi));
        *saved = next;
        Ok(true)
    }

    async fn read_scope(
        &self,
        mut scope: Scope,
        mut prior: BTreeMap<String, WorkItem>,
        cached_photos: BTreeMap<String, String>,
        progress: impl Fn(usize, usize),
    ) -> Result<Snapshot> {
        let (project, jql) = Self::scope_query(&scope)?;
        let mut fields = ISSUE_FIELDS.to_owned();
        fields.push_str(",worklog");
        let sprint_field = self.append_sprint_field(&mut fields).await?;
        if scope.sprint.is_some()
            && let Some(custom) = self.custom_fields.get()
        {
            custom.append(&mut fields);
        }
        let items = self
            .my_issues(&format!("{jql} ORDER BY updated DESC"), &fields)
            .await?;
        if items
            .iter()
            .any(|i| i["fields"]["project"]["id"].as_str() != Some(&scope.project.id))
        {
            return Err(AppError::InvalidResponse);
        }
        let mut kpi = crate::application::kpi::SprintData::default();
        let total = items.len();
        progress(0, total);
        let worklogs = self.worklogs(&items).await?;
        if let Some(sprint) = &mut scope.sprint {
            kpi.observed = Some(
                self.sprint_metrics(
                    project,
                    sprint,
                    sprint_field.as_deref(),
                    &items,
                    &worklogs,
                    Timestamp::now(),
                )
                .await?,
            );
        }
        let velocity = if let Some(sprint) = &scope.sprint {
            match self.story_velocity(project, sprint).await {
                Ok(result) => result,
                Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                Err(_) => None,
            }
        } else {
            None
        };
        let mut work = stream::iter(items)
            .map(|item| {
                let previous = item["key"].as_str().and_then(|key| prior.remove(key));
                self.work_item(item, previous)
            })
            .buffered(3);
        let mut issues = Vec::with_capacity(total);
        while let Some(issue) = work.try_next().await? {
            issues.push(issue);
            progress(issues.len(), total);
        }
        if total > 0 && issues.iter().all(|i| i.history.is_none()) {
            return Err(AppError::InvalidResponse);
        }
        if scope.sprint.is_some() {
            self.parent_sprints(&mut issues).await?;
        }
        self.complete_links(&mut issues).await?;
        let as_of = Timestamp::now();
        if let Some(observed) = &mut kpi.observed {
            observed.count_returns(&issues, as_of);
        }
        let avatars = avatars::load(&self.http, &issues, cached_photos).await;
        Ok(Snapshot {
            freshness: crate::application::workspace::Freshness {
                reconciled: Some(as_of),
                worklogs: Some(as_of),
                metrics: Some(as_of),
                velocity: Some(as_of),
                scope: None,
                links: Some(as_of),
            },
            velocity,
            avatars: Some(avatars),
            worklogs: Some(worklogs),
            kpi,
            scope,
            as_of,
            minute_precision: false,
            issues,
        })
    }
}

fn valid_key(key: &str) -> bool {
    key.len() <= 128
        && key.split_once('-').is_some_and(|(project, id)| {
            !project.is_empty()
                && project
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_')
                && !id.is_empty()
                && id.bytes().all(|c| c.is_ascii_digit())
        })
}
