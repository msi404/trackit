mod media;
use super::{Jira, convert, number, valid_key};
use crate::application::{
    Link,
    story::planning::{Progress, StoryDetail, StoryField, StorySummary},
    workspace::{Cache, Scope},
};
use crate::error::{AppError, Result};
use media::Images;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

pub(super) struct VisibleImages {
    scope: Scope,
    ids: HashSet<String>,
}

impl VisibleImages {
    pub(super) fn contains(&self, cache: &Cache, id: &str) -> bool {
        self.ids.contains(id) && cache.snapshots.iter().any(|s| s.scope.same_as(&self.scope))
    }
}

fn story_field(value: &Value, images: &mut Images) -> Option<StoryField> {
    Some(StoryField {
        text: convert::story_text(value)?,
        document: convert::document_with_images(value, &mut |attrs| images.resolve(attrs)),
    })
}

fn is_story(kind: &Value) -> bool {
    kind["subtask"] != true
        && ["name", "untranslatedName"].iter().any(|field| {
            kind[field].as_str().is_some_and(|s| {
                matches!(
                    s.trim().to_ascii_lowercase().as_str(),
                    "story" | "user story"
                )
            })
        })
}

fn summary(issue: &Value, project: &str) -> Result<StorySummary> {
    let f = &issue["fields"];
    let key = convert::required(&issue["key"])?;
    if !valid_key(key) || f["project"]["id"] != project || !is_story(&f["issuetype"]) {
        return Err(AppError::InvalidResponse);
    }
    Ok(StorySummary {
        key: key.into(),
        title: convert::required(&f["summary"])?.into(),
        status: convert::required(&f["status"]["name"])?.into(),
        children: f["subtasks"].as_array().map(Vec::len),
    })
}

fn custom_value(field: &Value) -> Option<String> {
    match field {
        Value::Number(n) => Some(n.to_string()),
        Value::String(s) => Some(s.clone()),
        _ => field["value"]
            .as_str()
            .or_else(|| field["name"].as_str())
            .map(str::to_owned),
    }
}

impl Jira {
    // Jira often omits the assignee and estimate in embedded child summaries.
    // Enrich only keys supplied by the selected story, never search by assignee.
    async fn story_rows(
        &self,
        rows: &mut [&mut Link],
        catalog: &super::CustomFields,
    ) -> Result<BTreeMap<String, f64>> {
        let mut points = BTreeMap::new();
        let keys: Vec<_> = rows
            .iter()
            .filter(|row| valid_key(&row.key))
            .map(|r| r.key.clone())
            .collect();
        let mut fields = "status,issuetype,priority,assignee".to_string();
        for id in &catalog.estimates {
            fields.push(',');
            fields.push_str(id);
        }
        for batch in keys.chunks(50) {
            let query = format!("key in ({})", batch.join(","));
            let items = match self.search(&query, &fields).await {
                Ok(items) => items,
                Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
                Err(_) => break,
            };
            for item in items {
                let Some(key) = item["key"].as_str() else {
                    continue;
                };
                for row in rows.iter_mut().filter(|row| row.key == key) {
                    convert::fill_link(row, &item["fields"]);
                    if let Some(value) = catalog.indicators(&item["fields"]).points {
                        points.insert(key.into(), value);
                    }
                }
            }
        }
        Ok(points)
    }

    // Team planning is separate from the assignee-filtered dashboard. Bind both
    // list and detail reads to a scope saved for this connection.
    fn planning_query(&self, cache: &Cache, scope: &Scope) -> Result<String> {
        if cache.site != self.auth.site
            || cache.account_id != self.account_id
            || !cache.snapshots.iter().any(|s| s.scope.same_as(scope))
        {
            return Err(AppError::Scope);
        }
        let project = number(&scope.project.id)?;
        let mut jql = format!("project = {project}");
        if let Some(sprint) = &scope.sprint {
            if sprint.id == 0 {
                return Err(AppError::Scope);
            }
            jql.push_str(&format!(" AND sprint = {}", sprint.id));
        }
        Ok(jql)
    }

    pub async fn stories(&mut self, cache: &Cache, scope: &Scope) -> Result<Vec<StorySummary>> {
        let rows = self.visible_stories(cache, scope).await?;
        let visible: HashSet<_> = rows.iter().map(|row| row.key.as_str()).collect();
        self.planning_images
            .retain(|key, images| !images.scope.same_as(scope) || visible.contains(key.as_str()));
        Ok(rows)
    }

    async fn visible_stories(&self, cache: &Cache, scope: &Scope) -> Result<Vec<StorySummary>> {
        let query = self.planning_query(cache, scope)?;
        // A project may have only one of the two names. Use its actual IDs in JQL.
        let types = self
            .get(
                "issuetype/project",
                &[("projectId", scope.project.id.clone())],
            )
            .await?;
        let ids = types
            .as_array()
            .ok_or(AppError::InvalidResponse)?
            .iter()
            .filter(|kind| is_story(kind))
            .map(|kind| Ok(number(convert::required(&kind["id"])?)?.to_string()))
            .collect::<Result<Vec<_>>>()?;
        if ids.is_empty() {
            return Ok(vec![]);
        }
        self.search(
            &format!(
                "{query} AND issuetype in ({}) ORDER BY updated DESC, key ASC",
                ids.join(",")
            ),
            "summary,status,issuetype,project,subtasks",
        )
        .await?
        .iter()
        .map(|issue| summary(issue, &scope.project.id))
        .collect()
    }

    pub async fn planning_detail(
        &mut self,
        cache: &Cache,
        scope: &Scope,
        key: &str,
    ) -> Result<StoryDetail> {
        if !valid_key(key) {
            return Err(AppError::Scope);
        }
        let query = self.planning_query(cache, scope)?;
        self.planning_images.remove(key);
        let catalog = self.field_catalog().await;
        let mut partial = catalog.is_err();
        let fallback = super::CustomFields::default();
        let catalog = catalog.unwrap_or(&fallback);
        let ac = &catalog.acceptance;
        let mut fields="summary,status,issuetype,project,description,subtasks,attachment,parent,assignee,reporter,priority,components,labels,fixVersions,duedate,timetracking,issuelinks".to_owned();
        for id in ac
            .iter()
            .chain(&catalog.estimates)
            .chain(&catalog.sprint)
            .chain(catalog.planning.iter().map(|(id, _)| id))
        {
            fields.push(',');
            fields.push_str(id);
        }
        let issues = self
            .search(&format!("{query} AND key = \"{key}\""), &fields)
            .await?;
        let issue = issues.first().ok_or(AppError::NotFound)?;
        if issues.len() != 1 || summary(issue, &scope.project.id)?.key != key {
            return Err(AppError::InvalidResponse);
        }
        let f = &issue["fields"];
        let mut images = Images::load(self, f, ac).await;
        let description = story_field(&f["description"], &mut images).unwrap_or_else(|| {
            partial |= !f["description"].is_null();
            StoryField {
                text: String::new(),
                document: None,
            }
        });
        let mut criteria = Vec::new();
        for id in ac {
            if !f[id].is_null() {
                match story_field(&f[id], &mut images) {
                    Some(field) if !field.text.is_empty() => criteria.push(field),
                    None => partial = true,
                    _ => {}
                }
            }
        }
        let mut details = convert::ticket_metadata(f, catalog.sprint.as_deref());
        details.points = catalog.indicators(f).points;
        let extra = catalog
            .planning
            .iter()
            .filter_map(|(id, name)| Some((name.clone(), custom_value(&f[id])?)))
            .collect();
        let mut existing: Option<Vec<Link>> = f["subtasks"].as_array().and_then(|items| {
            items
                .iter()
                .map(|child| {
                    let mut row = convert::related_work(child, "Subtask")?;
                    if !valid_key(&row.key) || child["fields"]["summary"].as_str().is_none() {
                        return None;
                    }
                    row.kind.subtask = Some(true);
                    Some(row)
                })
                .collect()
        });
        let mut links = convert::issue_links(f, &mut Default::default());
        links.retain(|row| valid_key(&row.key));
        let mut rows = existing
            .iter_mut()
            .flatten()
            .chain(links.iter_mut())
            .collect::<Vec<_>>();
        let points = self.story_rows(&mut rows, catalog).await?;
        let progress = existing.as_deref().and_then(Progress::from_subtasks);
        if !images.files.is_empty() {
            self.planning_images.insert(
                key.into(),
                VisibleImages {
                    scope: scope.clone(),
                    ids: images.files.iter().map(|file| file.id.clone()).collect(),
                },
            );
        }
        Ok(StoryDetail {
            description,
            criteria,
            images: images.files,
            existing,
            details,
            extra,
            links,
            points,
            progress,
            partial,
        })
    }
}
