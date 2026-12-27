use crate::{
    application::workspace::{Change, Note, Relation, WorkItem},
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

fn date(value: &Value) -> Result<DateTime<Utc>> {
    let s = required(value)?;
    DateTime::parse_from_rfc3339(s)
        .or_else(|_| DateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S%.f%z"))
        .map(|t| t.with_timezone(&Utc))
        .map_err(|_| AppError::InvalidResponse)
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
        for (index, item) in h["items"]
            .as_array()
            .ok_or(AppError::InvalidResponse)?
            .iter()
            .enumerate()
        {
            if item["fieldId"] == "status" || item["field"] == "status" {
                changes.push(Change {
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

/// Render Atlassian Document Format as plain text. Never fetch attachments or embed remote HTML.
fn plain(node: &Value, out: &mut String) {
    let kind = node["type"].as_str().unwrap_or_default();
    match kind {
        "text" => out.push_str(node["text"].as_str().unwrap_or_default()),
        "mention" => out.push_str(node["attrs"]["text"].as_str().unwrap_or("@user")),
        "emoji" => out.push_str(node["attrs"]["shortName"].as_str().unwrap_or_default()),
        "hardBreak" => out.push('\n'),
        "blockquote" | "codeBlock" => {
            // Preserve quoted/code content for the reader, but mark the block
            // so the classifier doesn't interpret it as the author's claim.
            let mut block = String::new();
            for child in node["content"].as_array().into_iter().flatten() {
                plain(child, &mut block);
            }
            if !out.is_empty() && !out.ends_with('\n') {
                out.push('\n');
            }
            if kind == "codeBlock" {
                out.push_str("```\n");
                out.push_str(block.trim_end());
                out.push_str("\n```\n");
            } else {
                for line in block.lines() {
                    out.push_str("> ");
                    out.push_str(line);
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
                plain(child, out);
            }
            if matches!(kind, "paragraph" | "heading" | "listItem" | "tableRow")
                && !out.ends_with('\n')
            {
                out.push('\n');
            }
        }
    }
}

pub(super) fn notes(records: Vec<Value>) -> Result<Vec<Note>> {
    records
        .iter()
        .map(|record| {
            let mut text = String::new();
            if let Some(s) = record["body"].as_str() {
                text.push_str(s);
            } else {
                plain(&record["body"], &mut text);
            }
            Ok(Note {
                id: required(&record["id"])?.into(),
                at: date(&record["created"])?,
                actor: actor(record),
                author: record["author"]["displayName"]
                    .as_str()
                    .unwrap_or("Jira user")
                    .into(),
                text: text.trim().into(),
            })
        })
        .collect()
}

pub(super) fn issue(raw: &Value) -> Result<WorkItem> {
    let fields = &raw["fields"];
    let mut links = vec![];
    for link in fields["issuelinks"].as_array().into_iter().flatten() {
        for (direction, field) in [("inward", "inwardIssue"), ("outward", "outwardIssue")] {
            let related = &link[field];
            let Some(key) = related["key"].as_str() else {
                continue;
            };
            links.push(Relation {
                key: key.into(),
                title: related["fields"]["summary"]
                    .as_str()
                    .unwrap_or("Linked ticket")
                    .into(),
                status: related["fields"]["status"]["name"]
                    .as_str()
                    .map(str::to_owned),
                relation: link["type"][direction]
                    .as_str()
                    .unwrap_or("Linked to")
                    .into(),
            });
        }
    }
    Ok(WorkItem {
        key: required(&raw["key"])?.into(),
        title: required(&fields["summary"])?.into(),
        created: date(&fields["created"])?,
        current: required(&fields["status"]["name"])?.into(),
        completed: fields["status"]["statusCategory"]["key"] == "done",
        history: None,
        comments: None,
        links,
    })
}
