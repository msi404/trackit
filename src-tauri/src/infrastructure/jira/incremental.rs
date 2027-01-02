//! Scope membership, ticket evidence and independent report inputs have different clocks.
use super::{ISSUE_FIELDS, Jira, convert, valid_key};
use crate::{
    application::{
        kpi::SprintData,
        workspace::{Freshness, Scope, Snapshot, SprintHistory, WorkItem},
    },
    error::{AppError, Result},
};
use futures_util::{StreamExt, TryStreamExt, stream};
use jiff::{SignedDuration as Duration, Timestamp};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(serde::Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Section {
    Scope,
    Worklogs,
    Metrics,
    Velocity,
    Links,
}

const CORE: &str =
    "summary,created,updated,project,status,assignee,issuelinks,issuetype,comment,parent";
const LOGS: &str = "assignee,updated,worklog,timeoriginalestimate,timetracking,timespent";

fn revision_matches(raw: &Value, prior: &WorkItem) -> bool {
    let updated = convert::date(&raw["fields"]["updated"]).ok();
    updated.is_some()
        && prior.updated == updated
        && prior
            .source_id
            .is_none_or(|id| raw["id"].as_str().and_then(|s| s.parse().ok()) == Some(id))
}

fn validate(scope: &Scope, rows: &[Value]) -> Result<()> {
    let mut keys = BTreeSet::new();
    for row in rows {
        let key = convert::required(&row["key"])?;
        if !valid_key(key)
            || !keys.insert(key)
            || row["fields"]["project"]["id"].as_str() != Some(scope.project.id.as_str())
        {
            return Err(AppError::InvalidResponse);
        }
    }
    Ok(())
}

struct Scan {
    order: Vec<String>,
    changed: Vec<String>,
    removed: bool,
    dates: Option<crate::application::workspace::SprintDetails>,
}
impl Scan {
    fn dirty(&self) -> bool {
        self.removed || self.dates.is_some() || !self.changed.is_empty()
    }
}

fn reconcile_due(saved: &Snapshot, at: Timestamp) -> bool {
    at - saved.freshness.reconciled.unwrap_or(saved.as_of) >= Duration::from_mins(15)
}

impl Jira {
    async fn fields(&self, scope: &Scope, base: &str) -> Result<(String, Option<String>)> {
        let mut fields = base.to_owned();
        let field = self.append_sprint_field(&mut fields).await?;
        if scope.sprint.is_some()
            && let Some(custom) = self.custom_fields.get()
        {
            custom.append(&mut fields)
        }
        Ok((fields, field))
    }

    /// Import only the inputs used by Overview. Reuse evidence from other selections
    /// only after Jira confirms membership and the exact same issue revision.
    pub async fn initial(
        &self,
        mut scope: Scope,
        others: &[Snapshot],
        progress: impl Fn(usize, usize),
    ) -> Result<Snapshot> {
        let (_, jql) = Self::scope_query(&scope)?;
        let (fields, field) = self.fields(&scope, CORE).await?;
        let items = self
            .my_issues(&format!("{jql} ORDER BY updated DESC"), &fields)
            .await?;
        validate(&scope, &items)?;
        if let (Some(sprint), Some(field)) = (&mut scope.sprint, field) {
            sprint.details = convert::selected_sprint(&items, &field, sprint.id).or(sprint.details);
        }
        let mut prior = BTreeMap::new();
        for s in others
            .iter()
            .filter(|s| s.scope.project.id == scope.project.id)
        {
            for item in &s.issues {
                if let (Some(id), Some(at)) = (item.source_id, item.updated) {
                    prior.entry((id, at)).or_insert(item);
                }
            }
        }
        let total = items.len();
        progress(0, total);
        let mut reads = stream::iter(items)
            .map(|raw| {
                let cached = raw["id"]
                    .as_str()
                    .and_then(|id| id.parse().ok())
                    .zip(convert::date(&raw["fields"]["updated"]).ok())
                    .and_then(|key| prior.get(&key).copied());
                async move {
                    let mut item = self.read_item(raw, cached.cloned(), false).await?;
                    if let Some(old) = cached.filter(|old| {
                        old.key == item.key
                            && old.created == item.created
                            && old.current == item.current
                    }) {
                        item.details = old.details.clone();
                        item.profiles.reporters = old.profiles.reporters.clone();
                        item.profiles.uploaders = old.profiles.uploaders.clone();
                    }
                    Ok::<_, AppError>(item)
                }
            })
            .buffered(3);
        let mut issues = Vec::with_capacity(total);
        while let Some(item) = reads.try_next().await? {
            issues.push(item);
            progress(issues.len(), total);
        }
        if total > 0 && issues.iter().all(|i| i.history.is_none()) {
            return Err(AppError::InvalidResponse);
        }
        if scope.sprint.is_some() {
            self.parent_sprints(&mut issues).await?;
        }
        let at = Timestamp::now();
        Ok(Snapshot {
            freshness: Freshness {
                reconciled: Some(at),
                ..Default::default()
            },
            scope,
            issues,
            avatars: Some(Default::default()),
            worklogs: None,
            kpi: Default::default(),
            velocity: None,
            as_of: at,
            minute_precision: false,
        })
    }

    pub(super) async fn finish_personal(&self, saved: &mut Snapshot) {
        saved.avatars = Some(
            super::avatars::load(
                &self.http,
                &saved.issues,
                saved.avatars.take().unwrap_or_default(),
            )
            .await,
        );
        saved.as_of = Timestamp::now();
    }

    pub(super) fn invalidate_dependents(&self, saved: &mut Snapshot) {
        saved.freshness.scope = None;
        saved.freshness.worklogs = None;
        saved.freshness.metrics = None;
        saved.freshness.links = None;
        saved.freshness.velocity = None;
    }

    #[cfg(test)]
    pub(super) async fn needs_sync(&self, saved: &Snapshot, at: Timestamp) -> Result<bool> {
        Ok(saved.avatars.is_none()
            || saved.minute_precision
            || saved.issues.iter().any(WorkItem::has_legacy_comments)
            || reconcile_due(saved, at)
            || self.scan(saved).await?.dirty())
    }

    async fn scan(&self, saved: &Snapshot) -> Result<Scan> {
        let (_, jql) = Self::scope_query(&saved.scope)?;
        let mut fields = String::from("assignee,updated");
        let field = if saved.scope.sprint.is_some() {
            self.append_sprint_field(&mut fields).await?
        } else {
            None
        };
        let rows = self
            .my_issues(&format!("{jql} ORDER BY updated DESC"), &fields)
            .await?;
        let dates = saved.scope.sprint.as_ref().and_then(|sprint| {
            let details = convert::selected_sprint(&rows, field.as_ref()?, sprint.id)?;
            (Some(details) != sprint.details).then_some(details)
        });
        let current: BTreeMap<_, _> = saved.issues.iter().map(|i| (i.key.as_str(), i)).collect();
        let mut order = Vec::new();
        let mut changed = BTreeSet::new();
        let mut seen = BTreeSet::new();
        for row in &rows {
            let key = convert::required(&row["key"])?;
            if !valid_key(key) || !seen.insert(key) {
                return Err(AppError::InvalidResponse);
            }
            if saved.minute_precision
                || saved.avatars.is_none()
                || !current.get(key).is_some_and(|prev| {
                    prev.source_id.is_some()
                        && revision_matches(row, prev)
                        && !prev.has_legacy_comments()
                })
            {
                changed.insert(key.to_owned());
            }
            order.push(key.to_owned());
        }
        let removed = current.keys().any(|k| !seen.contains(k));
        Ok(Scan {
            order,
            changed: changed.into_iter().collect(),
            removed,
            dates,
        })
    }

    pub(super) async fn poll(&self, saved: &mut Snapshot) -> Result<bool> {
        let now = Timestamp::now();
        let due = reconcile_due(saved, now);
        let scan = self.scan(saved).await?;
        let dirty = scan.dirty();
        let recheck = saved.issues.iter().any(|item| item.discussion_due(now));
        if !dirty && !due && !recheck {
            return Ok(false);
        }
        let Scan {
            order,
            changed,
            removed,
            dates,
        } = scan;
        saved.freshness.reconciled.get_or_insert(saved.as_of);
        if let (Some(sprint), Some(info)) = (&mut saved.scope.sprint, dates) {
            sprint.details = Some(info);
        }
        if removed || dates.is_some() {
            self.invalidate_dependents(saved);
        }
        let (_, jql) = Self::scope_query(&saved.scope)?;
        let mut old: BTreeMap<_, _> = std::mem::take(&mut saved.issues)
            .into_iter()
            .map(|i| (i.key.clone(), i))
            .collect();
        if !changed.is_empty() {
            let (fields, _) = self.fields(&saved.scope, ISSUE_FIELDS).await?;
            let mut updates = Vec::new();
            let keys: Vec<_> = changed.iter().map(String::as_str).collect();
            for batch in keys.chunks(40) {
                let query = format!("{jql} AND key in ({})", batch.join(","));
                let items = self.my_issues(&query, &fields).await?;
                validate(&saved.scope, &items)?;
                if items.len() != batch.len()
                    || items
                        .iter()
                        .any(|item| !batch.contains(&item["key"].as_str().unwrap_or_default()))
                {
                    return Err(AppError::InvalidResponse);
                }
                updates.extend(items);
            }
            let mut reads = stream::iter(updates)
                .map(|raw| self.work_item(raw, None))
                .buffered(3);
            while let Some(item) = reads.try_next().await? {
                if let Some(prev) = old.get(&item.key)
                    && prev.history.is_some()
                    && item.history.is_none()
                {
                    return Err(AppError::InvalidResponse);
                }
                match old.get(&item.key) {
                    None => self.invalidate_dependents(saved),
                    Some(prev) => {
                        if prev.links != item.links {
                            saved.freshness.links = None;
                        }
                        if prev.kind != item.kind
                            || prev.current != item.current
                            || prev.history != item.history
                            || prev
                                .details
                                .as_ref()
                                .map(|d| (&d.labels, d.original_seconds, d.spent_seconds))
                                != item
                                    .details
                                    .as_ref()
                                    .map(|d| (&d.labels, d.original_seconds, d.spent_seconds))
                        {
                            saved.freshness.metrics = None;
                        }
                        // An edited worklog can keep exactly the same total.
                        saved.freshness.worklogs = None;
                        if [&prev.kind, &item.kind].into_iter().any(|k| {
                            k.issue_type
                                .as_deref()
                                .is_some_and(|t| t.eq_ignore_ascii_case("Story"))
                        }) {
                            saved.freshness.velocity = None;
                        }
                    }
                }
                old.insert(item.key.clone(), item);
            }
        }
        saved.issues = order
            .into_iter()
            .map(|key| old.remove(&key).ok_or(AppError::InvalidResponse))
            .collect::<Result<_>>()?;
        if recheck {
            let checked = Timestamp::now();
            saved.issues = stream::iter(std::mem::take(&mut saved.issues))
                .map(|mut item| async move {
                    if item.discussion_due(checked) {
                        let id = item.source_id.ok_or(AppError::InvalidResponse)?;
                        self.refresh_comments(&mut item, id).await?;
                    }
                    Ok::<_, AppError>(item)
                })
                .buffered(3)
                .try_collect()
                .await?;
        }
        saved.minute_precision = false;
        if removed {
            let keys: BTreeSet<_> = saved.issues.iter().map(|i| i.key.as_str()).collect();
            if let Some(logs) = &mut saved.worklogs {
                logs.entries.retain(|e| keys.contains(e.key.as_str()));
                logs.unavailable.retain(|k| keys.contains(k.as_str()));
                logs.original_estimates_seconds
                    .retain(|k, _| keys.contains(k.as_str()));
                logs.jira_seconds.retain(|k, _| keys.contains(k.as_str()));
            }
        }
        if dirty || recheck {
            if dirty && saved.scope.sprint.is_some() {
                self.parent_sprints(&mut saved.issues).await?;
            }
            self.finish_personal(saved).await;
        }
        // Publish the personal revision first. Independently loaded sections
        // can then refresh one by one without delaying the active screen.
        if due {
            saved.freshness.reconciled = Some(now);
            saved.as_of = Timestamp::now();
        }
        Ok(dirty || due || recheck)
    }

    // Older snapshots can have complete status histories but no sprint evidence.
    // Check membership and revision before filling just that part of the cache.
    async fn backfill_scope(&self, saved: &mut Snapshot, jql: &str) -> Result<bool> {
        let missing = |item: &WorkItem| {
            item.kind.tracks_scope()
                && matches!(
                    item.sprint_changes,
                    None | Some(SprintHistory::Inherited { changes: None, .. })
                )
        };
        if saved.scope.sprint.is_none() || !saved.issues.iter().any(missing) {
            return Ok(false);
        }
        let mut fields = String::from("assignee,updated,parent");
        let field = self.append_sprint_field(&mut fields).await?;
        let rows = self
            .my_issues(&format!("{jql} ORDER BY updated DESC"), &fields)
            .await?;
        let mut current = BTreeMap::new();
        for row in &rows {
            current.insert(convert::required(&row["key"])?, row);
        }
        if current.len() != saved.issues.len()
            || saved.issues.iter().any(|item| {
                !current
                    .get(item.key.as_str())
                    .is_some_and(|row| revision_matches(row, item))
            })
        {
            // The next personal check will reconcile the changed selection.
            return Ok(false);
        }
        let field = field.as_deref();
        let mut pending = Vec::new();
        for (index, item) in saved.issues.iter().enumerate() {
            if missing(item)
                && !matches!(
                    item.sprint_changes,
                    Some(SprintHistory::Inherited {
                        parent: Some(_),
                        ..
                    })
                )
            {
                let row = current[item.key.as_str()];
                pending.push((index, super::number(convert::required(&row["id"])?)?));
            }
        }
        let mut reads = stream::iter(pending)
            .map(|(index, id)| async move {
                (
                    index,
                    self.pages(&format!("issue/{id}/changelog"), "values").await,
                )
            })
            .buffered(3);
        while let Some((index, result)) = reads.next().await {
            match result {
                Ok(records) => {
                    let item = &mut saved.issues[index];
                    let parent = &current[item.key.as_str()]["fields"]["parent"];
                    item.sprint_changes = convert::sprint_history(&records, field, item, parent);
                }
                Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => {}
                Err(e) => return Err(e),
            }
        }
        self.parent_sprints(&mut saved.issues).await?;
        Ok(true)
    }

    pub(super) async fn section(&self, saved: &mut Snapshot, section: Section) -> Result<bool> {
        let (project, jql) = Self::scope_query(&saved.scope)?;
        let at = Timestamp::now();
        saved.freshness.reconciled.get_or_insert(saved.as_of);
        let checked = match section {
            Section::Scope => saved.freshness.scope,
            Section::Worklogs => saved.freshness.worklogs,
            Section::Metrics => saved.freshness.metrics,
            Section::Links => saved.freshness.links,
            Section::Velocity => saved.freshness.velocity,
        };
        let interval = if section == Section::Scope {
            Duration::from_mins(15)
        } else {
            Duration::from_secs(55)
        };
        if checked.is_some_and(|time| time <= at && at - time < interval) {
            return Ok(false);
        }
        match section {
            Section::Scope => {
                if !self.backfill_scope(saved, &jql).await? {
                    return Ok(false);
                }
                saved.freshness.scope = Some(at);
            }
            Section::Velocity => {
                if let Some(sprint) = &saved.scope.sprint {
                    self.sprint_field().await?;
                    let next = self.story_velocity(project, sprint).await?;
                    if next.is_none() && saved.velocity.is_some() {
                        return Err(AppError::InvalidResponse);
                    }
                    saved.velocity = next;
                }
                saved.freshness.velocity = Some(at);
            }
            Section::Worklogs | Section::Metrics => {
                let mut fields = LOGS.to_owned();
                let metrics = section == Section::Metrics;
                let field = if metrics {
                    fields.push_str(",issuetype,labels,status");
                    self.append_sprint_field(&mut fields).await?
                } else {
                    None
                };
                let items = self
                    .my_issues(&format!("{jql} ORDER BY updated DESC"), &fields)
                    .await?;
                let known: BTreeSet<_> = saved.issues.iter().map(|i| i.key.as_str()).collect();
                if items.len() != known.len()
                    || items
                        .iter()
                        .any(|i| !known.contains(i["key"].as_str().unwrap_or_default()))
                {
                    return Err(AppError::InvalidResponse);
                }
                let logs = self.worklogs(&items).await?;
                if let Some(old) = &saved.worklogs
                    && logs
                        .unavailable
                        .iter()
                        .any(|key| !old.unavailable.contains(key))
                {
                    return Err(AppError::InvalidResponse);
                }
                if metrics && let Some(sprint) = &mut saved.scope.sprint {
                    let mut observed = self
                        .sprint_metrics(project, sprint, field.as_deref(), &items, &logs, at)
                        .await?;
                    if let Some(old) = saved
                        .kpi
                        .observed
                        .as_ref()
                        .and_then(|o| o.automatic.as_ref())
                        && let Some(new) = observed.automatic.as_ref()
                        && ((old.team.is_some() && new.team.is_none())
                            || (old.workload.is_some() && new.workload.is_none())
                            || (old.defects_complete && !new.defects_complete))
                    {
                        return Err(AppError::InvalidResponse);
                    }
                    observed.count_returns(&saved.issues, at);
                    let mut next = SprintData {
                        observed: Some(observed),
                        ..Default::default()
                    };
                    next.refresh_draft(std::mem::take(&mut saved.kpi));
                    saved.kpi = next;
                    saved.freshness.metrics = Some(at);
                }
                saved.worklogs = Some(logs);
                saved.freshness.worklogs = Some(at);
            }
            Section::Links => {
                let items = self
                    .my_issues(
                        &format!("{jql} ORDER BY updated DESC"),
                        "assignee,issuelinks,summary,created,status",
                    )
                    .await?;
                let mut links = BTreeMap::new();
                for raw in items {
                    let item = convert::issue(&raw)?;
                    links.insert(item.key, item.links);
                }
                for item in &mut saved.issues {
                    item.links = links.remove(&item.key).ok_or(AppError::InvalidResponse)?;
                }
                self.complete_links(&mut saved.issues).await?;
                saved.freshness.links = Some(at);
                self.finish_personal(saved).await;
            }
        }
        saved.as_of = Timestamp::now();
        Ok(true)
    }
}
