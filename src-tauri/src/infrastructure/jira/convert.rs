use crate::{
    application::{
        IssueType, Link,
        workspace::{Change, Note, SprintDetails, SprintState, WorkItem},
    },
    error::{AppError, Result},
};
use chrono::{DateTime, Utc};
use serde_json::Value;

pub(super) fn required(value: &Value) -> Result<&str> {
    value
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(AppError::InvalidResponse)
}

pub(super) fn date(value: &Value) -> Result<DateTime<Utc>> {
    let s = required(value)?;
    DateTime::parse_from_rfc3339(s)
        .or_else(|_| DateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S%.f%z"))
        .or_else(|_| DateTime::parse_from_str(s, "%Y-%m-%dT%H:%M%#z"))
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| AppError::InvalidResponse)
}

pub(super) fn sprint_details(raw: &Value) -> Option<SprintDetails> {
    let state = match raw["state"].as_str()?.to_ascii_lowercase().as_str() {
        "active" => SprintState::Active,
        "closed" => SprintState::Closed,
        "future" => SprintState::Future,
        _ => return None,
    };
    Some(SprintDetails {
        state,
        start_date: date(&raw["startDate"]).ok(),
        end_date: date(&raw["endDate"]).ok(),
        complete_date: date(&raw["completeDate"]).ok(),
    })
}

pub(super) fn selected_sprint(items: &[Value], field: &str, id: u64) -> Option<SprintDetails> {
    items
        .iter()
        .flat_map(|item| item["fields"][field].as_array().into_iter().flatten())
        .filter(|s| s["id"].as_u64() == Some(id))
        .filter_map(sprint_details)
        .max_by_key(|s| {
            (
                s.start_date.is_some(),
                s.complete_date.is_some(),
                s.end_date.is_some(),
            )
        })
}

fn actor(record: &Value) -> Option<String> {
    record["author"]["accountId"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

pub(super) fn changes(records: Vec<Value>) -> Result<Vec<Change>> {
    let mut changes = vec![];
    for h in records {
        let id = required(&h["id"])?;
        let items = h["items"].as_array().ok_or(AppError::InvalidResponse)?;
        // Only accept an explicit QA reason recorded with this transition.
        let environment_return = actor(&h).is_some()
            && items.iter().any(|v| {
                matches!(
                    v["field"]
                        .as_str()
                        .unwrap_or("")
                        .trim()
                        .to_ascii_lowercase()
                        .as_str(),
                    "qa return reason" | "tester return reason"
                ) && v["toString"]
                    .as_str()
                    .is_some_and(|s| s.trim().eq_ignore_ascii_case("environment"))
            });
        for (index, item) in items.iter().enumerate() {
            if item["fieldId"] == "status" || item["field"] == "status" {
                changes.push(Change {
                    environment_return,
                    id: format!("{id}:{index}"),
                    actor: actor(&h),
                    at: date(&h["created"])?,
                    from: required(&item["fromString"])?.into(),
                    to: required(&item["toString"])?.into(),
                });
            }
        }
    }
    Ok(changes)
}

#[derive(Default)]
struct Body {
    text: String,
    mentions: Vec<(usize, usize)>,
    addressed_to: Option<String>,
}

/// Render Atlassian Document Format as plain text. Never fetch attachments or embed remote HTML.
fn plain(node: &Value, body: &mut Body) {
    let out = &mut body.text;
    let kind = node["type"].as_str().unwrap_or_default();
    match kind {
        "text" => out.push_str(node["text"].as_str().unwrap_or_default()),
        "mention" => {
            let attrs = &node["attrs"];
            let start = out.len();
            if out.trim().is_empty() {
                body.addressed_to = required(&attrs["id"]).ok().map(str::to_owned);
            }
            out.push_str(attrs["text"].as_str().unwrap_or("@user"));
            body.mentions.push((start, out.len()));
        }
        "emoji" => out.push_str(node["attrs"]["shortName"].as_str().unwrap_or_default()),
        "hardBreak" => out.push('\n'),
        "blockquote" | "codeBlock" => {
            // Preserve quoted/code content for the reader, but mark the block
            // so the classifier doesn't interpret it as the author's claim.
            let mut block = Body::default();
            for child in node["content"].as_array().into_iter().flatten() {
                plain(child, &mut block);
            }
            if !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
            }
            if kind == "codeBlock" {
                out.push_str("```\n");
                out.push_str(block.text.trim_end());
                out.push_str("\n```\n");
            } else {
                let mut mentions = block.mentions.into_iter().peekable();
                let mut pos = 0;
                for line in block.text.split_inclusive('\n') {
                    out.push_str("> ");
                    let shift = out.len() - pos;
                    pos += line.len();
                    while let Some((start, end)) = mentions.next_if(|&(_, end)| end <= pos) {
                        body.mentions.push((start + shift, end + shift));
                    }
                    out.push_str(
                        line.strip_suffix("\r\n")
                            .or_else(|| line.strip_suffix('\n'))
                            .unwrap_or(line),
                    );
                    out.push('\n');
                }
            }
        }
        "media" => out.push_str("[attachment]"),
        "inlineCard" | "blockCard" => {
            out.push_str(node["attrs"]["url"].as_str().unwrap_or("[link]"))
        }
        _ => {
            for child in node["content"].as_array().into_iter().flatten() {
                plain(child, body);
            }
            if matches!(kind, "paragraph" | "heading" | "listItem" | "tableRow")
                && !body.text.ends_with('\n')
            {
                body.text.push('\n');
            }
        }
    }
}

pub(super) fn notes(records: Vec<Value>) -> Result<Vec<Note>> {
    records
        .iter()
        .map(|record| {
            let mut body = Body::default();
            if let Some(s) = record["body"].as_str() {
                body.text.push_str(s);
            } else {
                plain(&record["body"], &mut body);
            }
            let trim = body.text.len() - body.text.trim_start().len();
            let text = body.text.trim();
            let mentions = body
                .mentions
                .into_iter()
                .filter_map(|(start, end)| {
                    let start = start.saturating_sub(trim);
                    let end = end.saturating_sub(trim).min(text.len());
                    (start < end).then_some((start, end))
                })
                .collect();
            let parent = &record["parentId"];
            Ok(Note {
                id: required(&record["id"])?.into(),
                at: date(&record["created"])?,
                actor: actor(record),
                author: record["author"]["displayName"]
                    .as_str()
                    .unwrap_or("Jira user")
                    .into(),
                text: text.into(),
                mentions: Some(mentions),
                addressed_to: body.addressed_to,
                parent_id: required(parent)
                    .ok()
                    .map(str::to_owned)
                    .or_else(|| parent.as_u64().map(|id| id.to_string())),
            })
        })
        .collect()
}

fn issue_type(fields: &Value) -> IssueType {
    let kind = &fields["issuetype"];
    IssueType {
        issue_type: required(&kind["name"]).ok().map(str::to_owned),
        subtask: kind["subtask"].as_bool(),
    }
}

pub(super) fn fill_link(link: &mut Link, fields: &Value) {
    let name = |field: &str| required(&fields[field]["name"]).ok().map(str::to_owned);
    if link.status.is_none() {
        link.status = name("status");
    }
    if link.priority.is_none() {
        link.priority = name("priority");
    }
    let kind = issue_type(fields);
    link.kind.issue_type = link.kind.issue_type.take().or(kind.issue_type);
    link.kind.subtask = link.kind.subtask.or(kind.subtask);
    if link.assignee.is_none() {
        link.assignee = match fields.get("assignee") {
            Some(Value::Null) => Some("Unassigned".into()),
            Some(user) => required(&user["displayName"]).ok().map(str::to_owned),
            None => None,
        };
    }
}

pub(super) fn issue(raw: &Value) -> Result<WorkItem> {
    let fields = &raw["fields"];
    let mut links = vec![];
    let mut profiles = crate::application::workspace::ProfileRefs::default();
    for link in fields["issuelinks"].as_array().into_iter().flatten() {
        for (direction, field) in [("inward", "inwardIssue"), ("outward", "outwardIssue")] {
            let related = &link[field];
            let Some(key) = related["key"].as_str() else {
                continue;
            };
            let mut item = Link {
                key: key.into(),
                title: related["fields"]["summary"]
                    .as_str()
                    .unwrap_or("Linked ticket")
                    .into(),
                status: None,
                priority: None,
                kind: Default::default(),
                assignee: None,
                relation: link["type"][direction]
                    .as_str()
                    .unwrap_or("Linked to")
                    .into(),
            };
            fill_link(&mut item, &related["fields"]);
            if let Some(url) = super::avatars::photo(&related["fields"]["assignee"]) {
                profiles.assignees.insert(key.to_owned(), url);
            }
            links.push(item);
        }
    }
    Ok(WorkItem {
        profiles,
        kind: issue_type(fields),
        indicators: Default::default(),
        key: required(&raw["key"])?.into(),
        updated: date(&fields["updated"]).ok(),
        title: required(&fields["summary"])?.into(),
        created: date(&fields["created"])?,
        current: required(&fields["status"]["name"])?.into(),
        completed: fields["status"]["statusCategory"]["key"] == "done",
        history: None,
        comments: None,
        links,
    })
}
