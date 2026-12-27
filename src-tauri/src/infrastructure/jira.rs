//! Read-only Jira Cloud REST v3. Never follow redirects or use a site-supplied URL for credentials.
mod convert;
#[cfg(test)]
mod tests;

use super::windows::Credentials;
use crate::{
    application::workspace::{Project, Scope, Snapshot, SprintRef, WorkItem},
    error::{AppError, Result},
};
use chrono::Utc;
use futures_util::{StreamExt, TryStreamExt, stream};
use reqwest::{Client, StatusCode, redirect::Policy};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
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

pub struct Jira {
    http: Client,
    base: String,
    pub auth: Credentials,
    pub account_id: String,
}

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
                " (Windows, read-only)"
            ))
            .build()
            .map_err(|_| AppError::Network)?;
        let response = http
            .get(format!("https://{site}/_edge/tenant_info"))
            .send()
            .await
            .map_err(|_| AppError::Network)?;
        if !response.status().is_success() {
            return Err(AppError::Site);
        }
        let tenant = response.json::<Value>().await.map_err(|_| AppError::Site)?;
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
        };
        let me = client.get("myself", &[]).await?;
        client.account_id = convert::required(&me["accountId"])?.to_owned();
        Ok(client)
    }

    async fn get(&self, path: &str, query: &[(&str, String)]) -> Result<Value> {
        let url = format!("{}/{path}", self.base);
        for attempt in 0..=1 {
            let response = self
                .http
                .get(&url)
                .query(query)
                .basic_auth(&self.auth.email, Some(&self.auth.token))
                .header("Accept", "application/json")
                .send()
                .await
                .map_err(|_| AppError::Network)?;
            let status = response.status();
            if status.is_success() {
                return response
                    .json::<Value>()
                    .await
                    .map_err(|_| AppError::InvalidResponse);
            }
            if attempt == 0 && (status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error())
            {
                let delay = response
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(2);
                if delay <= 5 {
                    tokio::time::sleep(Duration::from_secs(delay)).await;
                    continue;
                }
            }
            return Err(match status {
                StatusCode::UNAUTHORIZED => AppError::Unauthorized,
                StatusCode::FORBIDDEN => AppError::Forbidden,
                StatusCode::NOT_FOUND => AppError::NotFound,
                StatusCode::TOO_MANY_REQUESTS => AppError::RateLimit,
                s if s.is_server_error() => AppError::Network,
                _ => AppError::InvalidResponse,
            });
        }
        Err(AppError::Network)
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
                let owner = convert::required(&issue["fields"]["assignee"]["accountId"])?;
                if owner == self.account_id && seen.insert(id.to_owned()) {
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

    /// Discover sprint fields instead of assuming an installation-specific custom field ID.
    pub async fn sprints(&self, project_id: &str) -> Result<Vec<SprintRef>> {
        let project = number(project_id)?;
        let fields = self.get("field", &[]).await?;
        let Some(id) = fields
            .as_array()
            .ok_or(AppError::InvalidResponse)?
            .iter()
            .find(|f| f["schema"]["custom"] == "com.pyxis.greenhopper.jira:gh-sprint")
            .and_then(|f| f["id"].as_str())
        else {
            return Ok(vec![]);
        };
        number(
            id.strip_prefix("customfield_")
                .ok_or(AppError::InvalidResponse)?,
        )?;
        let jql =
            format!("project = {project} AND assignee = currentUser() AND sprint IN openSprints()");
        let items = self.search(&jql, &format!("assignee,{id}")).await?;
        let mut active = BTreeMap::new();
        for issue in items {
            for sprint in issue["fields"][id].as_array().into_iter().flatten() {
                if sprint["state"]
                    .as_str()
                    .is_some_and(|s| s.eq_ignore_ascii_case("active"))
                {
                    let id = sprint["id"].as_u64().ok_or(AppError::InvalidResponse)?;
                    active.insert(
                        id,
                        SprintRef {
                            id,
                            name: convert::required(&sprint["name"])?.into(),
                        },
                    );
                }
            }
        }
        Ok(active.into_values().rev().collect())
    }

    async fn work_item(&self, issue: Value) -> Result<WorkItem> {
        let id = number(convert::required(&issue["id"])?)?;
        let mut item = convert::issue(&issue)?;
        let history = self.pages(&format!("issue/{id}/changelog"), "values").await;
        item.history = match history {
            Ok(records) => convert::changes(records).ok(),
            Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => None,
            Err(e) => return Err(e),
        };
        if item.history.is_some() {
            let comments = self.pages(&format!("issue/{id}/comment"), "comments").await;
            item.comments = match comments {
                Ok(records) => convert::notes(records).ok(),
                Err(AppError::Forbidden | AppError::NotFound | AppError::InvalidResponse) => None,
                Err(e) => return Err(e),
            };
        }
        Ok(item)
    }

    pub async fn snapshot(
        &self,
        scope: Scope,
        progress: impl Fn(usize, usize),
    ) -> Result<Snapshot> {
        let project = number(&scope.project.id)?;
        let mut jql = format!("project = {project} AND assignee = currentUser()");
        if let Some(sprint) = &scope.sprint {
            if sprint.id == 0 {
                return Err(AppError::Scope);
            }
            jql.push_str(&format!(" AND sprint = {}", sprint.id));
        }
        jql.push_str(" ORDER BY updated DESC");
        let items = self
            .search(&jql, "summary,created,project,status,assignee,issuelinks")
            .await?;
        if items
            .iter()
            .any(|i| i["fields"]["project"]["id"].as_str() != Some(&scope.project.id))
        {
            return Err(AppError::InvalidResponse);
        }
        let total = items.len();
        progress(0, total);
        let mut work = stream::iter(items)
            .map(|item| self.work_item(item))
            .buffered(3);
        let mut issues = Vec::with_capacity(total);
        while let Some(issue) = work.try_next().await? {
            issues.push(issue);
            progress(issues.len(), total);
        }
        if total > 0 && issues.iter().all(|i| i.history.is_none()) {
            return Err(AppError::InvalidResponse);
        }
        Ok(Snapshot {
            scope,
            as_of: Utc::now(),
            minute_precision: false,
            issues,
        })
    }
}
