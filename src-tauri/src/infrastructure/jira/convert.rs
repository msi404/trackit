use crate::{
    application::{
        IssueType, Link, StatusCategory,
        workspace::{
            Attachment, Change, Note, Parent, SprintChange, SprintDetails, SprintHistory,
            SprintState, TicketDetails, WorkItem,
        },
    },
    error::{AppError, Result},
};
use jiff::Timestamp;
use serde_json::Value;

pub(super) fn required(value: &Value) -> Result<&str> {
    value
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(AppError::InvalidResponse)
}

pub(super) fn date(value: &Value) -> Result<Timestamp> {
    let s = required(value)?;
    s.parse::<Timestamp>()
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

fn sprint_ids(item: &Value, side: &str) -> Option<Vec<u64>> {
    let value = item.get(side)?;
    if value.is_null() || value.as_str().is_some_and(|s| s.trim().is_empty()) {
        // A display name without a corresponding ID is ambiguous.
        return item[format!("{side}String")]
            .as_str()
            .is_none_or(|s| s.trim().is_empty())
            .then(Vec::new);
    }
    if let Some(id) = value.as_u64() {
        return Some(vec![id]);
    }
    value
        .as_str()?
        .split(',')
        .map(|s| s.trim().parse().ok())
        .collect()
}

pub(super) fn sprint_changes(records: &[Value], field: Option<&str>) -> Option<Vec<SprintChange>> {
    let mut changes = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for record in records {
        if !seen.insert(required(&record["id"]).ok()?) {
            continue;
        }
        for item in record["items"].as_array()? {
            let sprint = match (field, item["fieldId"].as_str()) {
                (Some(id), Some(actual)) => actual == id,
                _ => item["field"]
                    .as_str()
                    .is_some_and(|name| name.eq_ignore_ascii_case("Sprint")),
            };
            if sprint {
                changes.push(SprintChange {
                    at: date(&record["created"]).ok()?,
                    from: sprint_ids(item, "from")?,
                    to: sprint_ids(item, "to")?,
                });
            }
        }
    }
    changes.sort_by_key(|change| change.at);
    Some(changes)
}

pub(super) fn sprint_history(
    records: &[Value],
    field: Option<&str>,
    item: &WorkItem,
    parent: &Value,
) -> Option<SprintHistory> {
    let changes = sprint_changes(records, field)?;
    if !item.kind.inherits_sprint() || !changes.is_empty() {
        return Some(SprintHistory::Direct(changes));
    }
    // The current parent's history alone cannot explain a previous parent's sprint.
    for record in records {
        for edit in record["items"].as_array()? {
            let is_parent = edit["fieldId"] == "parent"
                || edit["field"].as_str().is_some_and(|s| {
                    s.eq_ignore_ascii_case("parent") || s.eq_ignore_ascii_case("Parent Issue")
                });
            if is_parent
                && (!edit["from"].is_null() || date(&record["created"]).ok()? != item.created)
            {
                return None;
            }
        }
    }
    let id = &parent["id"];
    let parent = id
        .as_u64()
        .filter(|id| *id > 0)
        .or_else(|| super::number(id.as_str()?).ok());
    Some(SprintHistory::Inherited {
        parent,
        changes: None,
    })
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
    preserve_rows: bool,
}

/// Render Atlassian Document Format as plain text. Never fetch attachments or embed remote HTML.
fn plain(node: &Value, body: &mut Body) {
    let out = &mut body.text;
    let kind = node["type"].as_str().unwrap_or_default();
    match kind {
        // Keep a field, its type and its validation rule together as one
        // citable requirement. Leave comment evidence and offsets unchanged.
        "tableRow" if body.preserve_rows => {
            for (index, cell) in node["content"].as_array().into_iter().flatten().enumerate() {
                let mut content = Body::default();
                plain(cell, &mut content);
                if index > 0 {
                    out.push_str(" | ");
                }
                out.push_str(&content.text.trim().replace('\n', " "));
            }
            out.push('\n');
        }
        "media" | "mediaInline" if body.preserve_rows => {
            out.push_str("[attachment]\n");
        }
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
                document: document(&record["body"]),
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

fn status_category(fields: &Value) -> Option<StatusCategory> {
    match fields["status"]["statusCategory"]["key"].as_str()? {
        "new" => Some(StatusCategory::ToDo),
        "indeterminate" => Some(StatusCategory::InProgress),
        "done" => Some(StatusCategory::Done),
        _ => None,
    }
}

pub(super) fn fill_link(link: &mut Link, fields: &Value) {
    let name = |field: &str| required(&fields[field]["name"]).ok().map(str::to_owned);
    if let Some(status) = name("status") {
        if link.status.is_none() {
            link.status = Some(status);
            link.status_category = status_category(fields);
        } else if link.status.as_ref() == Some(&status) && link.status_category.is_none() {
            link.status_category = status_category(fields);
        }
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

pub(super) fn related_work(related: &Value, relation: &str) -> Option<Link> {
    let mut item = Link {
        key: related["key"].as_str()?.into(),
        title: related["fields"]["summary"]
            .as_str()
            .unwrap_or("Linked ticket")
            .into(),
        status: None,
        status_category: None,
        priority: None,
        kind: Default::default(),
        assignee: None,
        relation: relation.into(),
    };
    fill_link(&mut item, &related["fields"]);
    Some(item)
}

pub(super) fn issue_links(
    fields: &Value,
    profiles: &mut crate::application::workspace::ProfileRefs,
) -> Vec<Link> {
    let mut links = vec![];
    for link in fields["issuelinks"].as_array().into_iter().flatten() {
        for (direction, field) in [("inward", "inwardIssue"), ("outward", "outwardIssue")] {
            let related = &link[field];
            let Some(key) = related["key"].as_str() else {
                continue;
            };
            let relation = link["type"][direction].as_str().unwrap_or("Linked to");
            let Some(item) = related_work(related, relation) else {
                continue;
            };
            if let Some(url) = super::avatars::photo(&related["fields"]["assignee"]) {
                profiles.assignees.insert(key.to_owned(), url);
            }
            links.push(item);
        }
    }
    links
}

pub(super) fn issue(raw: &Value) -> Result<WorkItem> {
    let fields = &raw["fields"];
    let mut profiles = crate::application::workspace::ProfileRefs::default();
    let key = required(&raw["key"])?;
    if let Some(url) = super::avatars::photo(&fields["assignee"]) {
        profiles.assignees.insert(key.into(), url);
    }
    if let Some(url) = super::avatars::photo(&fields["reporter"]) {
        profiles.reporters.insert(key.into(), url);
    }
    for file in fields["attachment"].as_array().into_iter().flatten() {
        if let Ok(id) = required(&file["id"])
            && let Some(url) = super::avatars::photo(&file["author"])
        {
            profiles.uploaders.insert(id.into(), url);
        }
    }
    let links = issue_links(fields, &mut profiles);
    Ok(WorkItem {
        source_id: raw["id"].as_str().and_then(|id| id.parse().ok()),
        comments_checked_at: None,
        deferred_comments: None,
        details: None,
        profiles,
        kind: issue_type(fields),
        indicators: Default::default(),
        key: required(&raw["key"])?.into(),
        updated: date(&fields["updated"]).ok(),
        title: required(&fields["summary"])?.into(),
        created: date(&fields["created"])?,
        current: required(&fields["status"]["name"])?.into(),
        completed: fields["status"]["statusCategory"]["key"] == "done",
        sprint_changes: None,
        history: None,
        comments: None,
        links,
    })
}

pub(super) fn original_estimate(fields: &Value) -> Option<u64> {
    fields["timeoriginalestimate"]
        .as_u64()
        .or_else(|| fields["timetracking"]["originalEstimateSeconds"].as_u64())
}

pub(super) fn spent_seconds(fields: &Value) -> Option<u64> {
    fields["timetracking"]["timeSpentSeconds"]
        .as_u64()
        .or_else(|| fields["timespent"].as_u64())
}

// Preserve formatting for the offline renderer without handing it remote embeds,
// author IDs, attachment addresses, extension parameters or link destinations.
fn document(node: &Value) -> Option<Value> {
    document_with_images(node, &mut |_| None)
}

pub(super) fn document_with_images(
    node: &Value,
    image: &mut dyn FnMut(&Value) -> Option<String>,
) -> Option<Value> {
    if node["type"] == "doc" && node["content"].is_array() {
        formatted(node, image)
    } else {
        None
    }
}

fn formatted(node: &Value, image: &mut dyn FnMut(&Value) -> Option<String>) -> Option<Value> {
    use serde_json::json;
    let kind = node["type"].as_str()?;
    let attrs = &node["attrs"];
    let mut result = json!({"type":kind});
    let allowed: &[&str] = match kind {
        "doc" => {
            result["version"] = json!(1);
            &[]
        }
        "text" => {
            let value = node["text"].as_str().filter(|s| !s.is_empty())?;
            result["text"] = json!(value);
            &[]
        }
        "mention" => {
            return Some(
                json!({"type":"mention","attrs":{"id":"local","text":attrs["text"].as_str().unwrap_or("@user")}}),
            );
        }
        "media" | "mediaInline" => {
            if let Some(id) = image(attrs) {
                return Some(json!({"type":kind,"attrs":{"id":id,"type":"file","collection":""}}));
            }
            return (kind == "mediaInline").then(|| json!({"type":"text","text":"[attachment]"}));
        }
        "mediaSingle" | "mediaGroup" => {
            let content: Vec<_> = node["content"]
                .as_array()?
                .iter()
                .filter(|child| child["type"] == "media" || child["type"] == "caption")
                .filter_map(|child| formatted(child, image))
                .collect();
            return content
                .iter()
                .any(|item| item["type"] == "media")
                .then(|| json!({"type":kind,"content":content}));
        }
        "emoji" | "inlineCard" => {
            let label = match kind {
                "emoji" => attrs["text"]
                    .as_str()
                    .or(attrs["shortName"].as_str())
                    .unwrap_or("[emoji]"),
                _ => "[link in Jira]",
            };
            return Some(json!({"type":"text","text":label}));
        }
        "orderedList" => &["order"],
        "heading" => &["level"],
        "codeBlock" => &["language"],
        "panel" => &["panelType"],
        "table" => &["isNumberColumnEnabled", "layout", "width"],
        "tableHeader" | "tableCell" => &["colspan", "rowspan", "colwidth", "background"],
        "status" => &["text", "color"],
        "date" => &["timestamp"],
        "expand" | "nestedExpand" => &["title"],
        "strong" | "em" | "underline" | "strike" | "code" | "hardBreak" | "rule" | "paragraph"
        | "blockquote" | "bulletList" | "listItem" | "tableRow" => &[],
        "textColor" | "backgroundColor" => {
            let hex = attrs["color"].as_str()?.strip_prefix('#')?;
            if hex.len() != 6 || !hex.bytes().all(|c| c.is_ascii_hexdigit()) {
                return None;
            }
            &["color"]
        }
        "subsup" => &["type"],
        "alignment" => &["align"],
        "indentation" => &["level"],
        "link" => return Some(json!({"type":"underline"})),
        "taskList" | "decisionList" => {
            result["type"] = json!("bulletList");
            &[]
        }
        "taskItem" | "decisionItem" => {
            let mut paragraph = json!({"type":"paragraph","content":node["content"]});
            if kind == "taskItem"
                && let Some(items) = paragraph["content"].as_array_mut()
            {
                items.insert(
                    0,
                    json!({"type":"text","text": if attrs["state"]=="DONE" {"[x] "} else {"[ ] "}}),
                );
            }
            return Some(json!({"type":"listItem","content":[formatted(&paragraph,image)?]}));
        }
        "extension" | "inlineExtension" => return None,
        _ => {
            let mut body = Body::default();
            plain(node, &mut body);
            let text = body.text.trim();
            return (!text.is_empty())
                .then(|| json!({"type":"paragraph","content":[{"type":"text","text":text}]}));
        }
    };
    for &key in allowed {
        if let Some(value) = attrs.get(key)
            && (value.is_string()
                || value.is_number()
                || value.is_boolean()
                || (key == "colwidth"
                    && value
                        .as_array()
                        .is_some_and(|widths| widths.iter().all(Value::is_number))))
        {
            result["attrs"][key] = value.clone();
        }
    }
    if let Some(children) = node["content"].as_array() {
        result["content"] = Value::Array(
            children
                .iter()
                .filter_map(|child| formatted(child, image))
                .collect(),
        );
    }
    if let Some(marks) = node["marks"].as_array() {
        let safe: Vec<_> = marks
            .iter()
            .filter(|m| {
                matches!(
                    m["type"].as_str(),
                    Some(
                        "strong"
                            | "em"
                            | "underline"
                            | "strike"
                            | "code"
                            | "textColor"
                            | "backgroundColor"
                            | "subsup"
                            | "link"
                            | "alignment"
                            | "indentation"
                    )
                )
            })
            .filter_map(|mark| formatted(mark, image))
            .collect();
        if !safe.is_empty() {
            result["marks"] = Value::Array(safe);
        }
    }
    Some(result)
}

pub(super) fn plain_text(value: &Value) -> Option<String> {
    document_text(value, false)
}

pub(super) fn story_text(value: &Value) -> Option<String> {
    document_text(value, true)
}

fn document_text(value: &Value, preserve_rows: bool) -> Option<String> {
    match value {
        Value::String(s) => Some(s.trim().to_owned()),
        doc if doc["type"] == "doc" => {
            let mut body = Body {
                preserve_rows,
                ..Default::default()
            };
            plain(doc, &mut body);
            Some(body.text.trim().to_owned())
        }
        _ => None,
    }
}

pub(super) fn ticket_details(fields: &Value, sprint_field: Option<&str>) -> TicketDetails {
    TicketDetails {
        document: document(&fields["description"]),
        description: plain_text(&fields["description"]).filter(|s| !s.is_empty()),
        ..ticket_metadata(fields, sprint_field)
    }
}

pub(super) fn ticket_metadata(fields: &Value, sprint_field: Option<&str>) -> TicketDetails {
    let text = |value: &Value| required(value).ok().map(|s| s.trim().to_owned());
    let names = |values: &Value| -> Option<Vec<String>> {
        values
            .as_array()?
            .iter()
            .map(|entry| text(&entry["name"]))
            .collect()
    };
    let parent = &fields["parent"];
    TicketDetails {
        status_category: status_category(fields),
        document: None,
        attachments: fields["attachment"].as_array().map(|files| {
            files
                .iter()
                .filter_map(|file| {
                    Some(Attachment {
                        id: text(&file["id"])?,
                        name: text(&file["filename"])?,
                        image: file["mimeType"]
                            .as_str()
                            .is_some_and(|mime| mime.starts_with("image/")),
                        created: date(&file["created"]).ok(),
                        author: text(&file["author"]["displayName"]),
                    })
                })
                .collect()
        }),
        priority: text(&fields["priority"]["name"]),
        points: None,
        labels: fields["labels"]
            .as_array()
            .map(|labels| labels.iter().filter_map(text).collect()),
        versions: names(&fields["fixVersions"]),
        due: fields["duedate"].as_str().and_then(|s| s.parse().ok()),
        description: None,
        assignee: match fields.get("assignee") {
            Some(Value::Null) => Some("Unassigned".into()),
            _ => text(&fields["assignee"]["displayName"]),
        },
        reporter: text(&fields["reporter"]["displayName"]),
        components: names(&fields["components"]),
        sprints: sprint_field.and_then(|field| names(&fields[field])),
        original_seconds: original_estimate(fields),
        spent_seconds: spent_seconds(fields),
        remaining_seconds: fields["timetracking"]["remainingEstimateSeconds"]
            .as_u64()
            .or_else(|| fields["timeestimate"].as_u64()),
        parent: text(&parent["key"])
            .filter(|key| super::valid_key(key))
            .map(|key| Parent {
                key,
                title: text(&parent["fields"]["summary"]),
                kind: text(&parent["fields"]["issuetype"]["name"]),
                status: text(&parent["fields"]["status"]["name"]),
            }),
    }
}
