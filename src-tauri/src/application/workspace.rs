//! Provider-independent records shared by the live reader and the encrypted cache.
use super::{Link, Report, Sprint, Ticket, discussion::ConversationEngine, report};
use crate::domain::{Comment, Event, HistoryError, Reply, Status};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Project {
    pub id: String,
    pub key: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct SprintRef {
    pub id: u64,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<SprintDetails>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SprintState {
    Future,
    Active,
    Closed,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SprintDetails {
    pub state: SprintState,
    pub start_date: Option<DateTime<Utc>>,
    pub end_date: Option<DateTime<Utc>>,
    pub complete_date: Option<DateTime<Utc>>,
}

impl SprintDetails {
    pub fn window(self, at: DateTime<Utc>) -> Option<super::kpi::automatic::Window> {
        let start = self.start_date?;
        let through = match self.state {
            SprintState::Future => return None,
            SprintState::Active => at,
            SprintState::Closed => self.complete_date?.min(at),
        };
        (start <= through).then_some(super::kpi::automatic::Window { start, through })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Scope {
    pub project: Project,
    pub sprint: Option<SprintRef>,
}

impl Scope {
    pub fn same_as(&self, other: &Self) -> bool {
        self.project.id == other.project.id
            && self.sprint.as_ref().map(|s| s.id) == other.sprint.as_ref().map(|s| s.id)
    }
    fn title(&self) -> String {
        self.sprint
            .as_ref()
            .map(|s| s.name.clone())
            .unwrap_or_else(|| "Entire project".into())
    }
}

#[derive(Deserialize, Serialize)]
pub struct Cache {
    pub site: String,
    pub account_id: String,
    pub snapshots: Vec<Snapshot>,
}

impl Cache {
    pub fn contains_link(&self, key: &str) -> bool {
        self.snapshots
            .iter()
            .flat_map(|s| &s.issues)
            .flat_map(|issue| &issue.links)
            .any(|link| link.key == key)
    }

    /// Fill missing sections after confirming membership. A matching key alone
    /// is insufficient, and sprint-specific observations are never copied.
    pub fn share_details(&mut self, scope: &Scope) -> bool {
        let Some(index) = self.snapshots.iter().position(|s| s.scope.same_as(scope)) else {
            return false;
        };
        let (before, rest) = self.snapshots.split_at_mut(index);
        let (target, after) = rest.split_first_mut().expect("index was found");
        if target.issues.iter().all(|i| i.details.is_some()) {
            return false;
        }
        let mut sources = BTreeMap::new();
        for other in before
            .iter()
            .chain(after.iter())
            .filter(|s| s.scope.project.id == scope.project.id)
        {
            for item in &other.issues {
                if let (Some(id), Some(updated), Some(_), Some(_)) =
                    (item.source_id, item.updated, &item.details, &item.comments)
                {
                    sources.insert((id, updated), item);
                }
            }
        }
        let mut filled = false;
        for item in target.issues.iter_mut().filter(|i| i.details.is_none()) {
            if let Some(source) = item
                .source_id
                .zip(item.updated)
                .and_then(|k| sources.get(&k).copied())
                && item.deferred_comments.is_none_or(|n| {
                    source
                        .comments
                        .as_ref()
                        .is_some_and(|notes| notes.len() == n)
                })
                && item.reuse_evidence(source.clone(), target.as_of)
            {
                item.details = source.details.clone();
                item.deferred_comments = None;
                item.profiles.reporters = source.profiles.reporters.clone();
                item.profiles.uploaders = source.profiles.uploaders.clone();
                filled = true;
            }
        }
        filled
    }

    pub fn update(&mut self, mut snapshot: Snapshot) {
        if let Some(i) = self
            .snapshots
            .iter()
            .position(|s| s.scope.same_as(&snapshot.scope))
        {
            let previous = self.snapshots.remove(i);
            snapshot.kpi.refresh_draft(previous.kpi);
        }
        self.snapshots.insert(0, snapshot);
    }
}

/// Independent clocks. Reading a ticket must not postpone team reconciliation.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Freshness {
    pub reconciled: Option<DateTime<Utc>>,
    pub worklogs: Option<DateTime<Utc>>,
    pub metrics: Option<DateTime<Utc>>,
    pub velocity: Option<DateTime<Utc>>,
    pub links: Option<DateTime<Utc>>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Snapshot {
    #[serde(default)]
    pub freshness: Freshness,
    #[serde(default)]
    pub velocity: Option<super::reports::Velocity>,
    // Missing in snapshots saved before profile images were supported.
    #[serde(default)]
    pub avatars: Option<BTreeMap<String, String>>,
    #[serde(default)]
    pub worklogs: Option<super::worklog::Worklogs>,
    #[serde(default, deserialize_with = "super::kpi::SprintData::restore")]
    pub kpi: super::kpi::SprintData,
    pub scope: Scope,
    pub as_of: DateTime<Utc>,
    pub minute_precision: bool,
    pub issues: Vec<WorkItem>,
}

impl Snapshot {
    pub fn scorecard(&self) -> Result<super::kpi::Scorecard, crate::domain::kpi::Invalid> {
        let mut card = self
            .kpi
            .scorecard(self.scope.sprint.as_ref().and_then(|s| s.details))?;
        // Older snapshots cached only the in-sprint list. Rebuild the display
        // from the saved histories without changing any saved values or scores.
        if let Some(observed) = &mut card.observed
            && observed
                .automatic
                .as_ref()
                .is_some_and(|a| a.returns.is_some() && a.outside.is_none())
        {
            observed.count_returns(&self.issues, self.as_of);
        }
        Ok(card)
    }
}

#[derive(Clone, Default, Deserialize, Serialize, PartialEq)]
pub struct ProfileRefs {
    pub comments: BTreeMap<String, String>,
    pub assignees: BTreeMap<String, String>,
    #[serde(default)]
    pub reporters: BTreeMap<String, String>,
    #[serde(default)]
    pub uploaders: BTreeMap<String, String>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub image: bool,
    pub created: Option<DateTime<Utc>>,
    pub author: Option<String>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TicketDetails {
    pub status_category: Option<super::StatusCategory>,
    pub document: Option<serde_json::Value>,
    pub attachments: Option<Vec<Attachment>>,
    pub priority: Option<String>,
    pub points: Option<f64>,
    pub labels: Option<Vec<String>>,
    pub versions: Option<Vec<String>>,
    pub due: Option<chrono::NaiveDate>,
    pub description: Option<String>,
    pub assignee: Option<String>,
    pub reporter: Option<String>,
    pub components: Option<Vec<String>>,
    pub sprints: Option<Vec<String>>,
    pub original_seconds: Option<u64>,
    pub spent_seconds: Option<u64>,
    pub remaining_seconds: Option<u64>,
    pub parent: Option<Parent>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct Parent {
    pub key: String,
    pub title: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct WorkItem {
    #[serde(default)]
    pub source_id: Option<u64>,
    #[serde(default)]
    pub deferred_comments: Option<usize>,
    #[serde(default)]
    pub details: Option<TicketDetails>,
    #[serde(default)]
    pub profiles: ProfileRefs,
    #[serde(default)]
    pub kind: super::IssueType,
    #[serde(default)]
    pub indicators: super::insights::Indicators,
    pub key: String,
    #[serde(default)]
    pub updated: Option<DateTime<Utc>>,
    pub title: String,
    pub created: DateTime<Utc>,
    pub current: String,
    pub completed: bool,
    pub history: Option<Vec<Change>>,
    pub comments: Option<Vec<Note>>,
    pub links: Vec<Link>,
}

impl WorkItem {
    pub fn has_legacy_comments(&self) -> bool {
        self.comments
            .iter()
            .flatten()
            .any(|note| note.mentions.is_none())
    }

    pub fn reuse_evidence(&mut self, prior: Self, now: DateTime<Utc>) -> bool {
        if prior.key != self.key
            || (prior.source_id.is_some() && self.source_id != prior.source_id)
            || prior.updated.is_none()
            || prior.updated != self.updated
            || prior.created != self.created
            || prior.current != self.current
            || prior.has_legacy_comments()
            || ordered_history(&prior, now).is_err()
        {
            return false;
        }
        self.history = prior.history;
        self.comments = prior.comments;
        self.profiles.comments = prior.profiles.comments;
        self.comments.is_some()
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct Change {
    #[serde(default)]
    pub environment_return: bool,
    pub id: String,
    pub at: DateTime<Utc>,
    pub actor: Option<String>,
    pub from: String,
    pub to: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct Note {
    pub document: Option<serde_json::Value>,
    pub id: String,
    pub at: DateTime<Utc>,
    pub actor: Option<String>,
    pub author: String,
    pub text: String,
    pub mentions: Option<Vec<(usize, usize)>>,
    pub parent_id: Option<String>,
    pub addressed_to: Option<String>,
}

// Old snapshots kept plain text. Only an isolated @name matching the
// preceding author is a useful hint until Jira supplies structured data.
fn legacy_mention(note: &Note, parent: &Comment) -> Option<(usize, usize)> {
    let first = note.text.lines().next()?.trim_end();
    (first.strip_prefix('@')? == parent.author
        && parent.author != "Jira user"
        && parent.author != note.author)
        .then_some((0, first.len()))
}

fn comments(mut notes: Vec<Note>) -> Vec<Comment> {
    let mut comment_ids = HashSet::new();
    notes.retain(|note| comment_ids.insert(note.id.clone()));
    notes.sort_by_key(|n| n.at);
    let mut previous_actor = None;
    let mut comments: Vec<Comment> = Vec::with_capacity(notes.len());
    for note in notes {
        let legacy = match (note.mentions.as_ref(), comments.last()) {
            (None, Some(parent)) => legacy_mention(&note, parent),
            _ => None,
        };
        let reply = note.parent_id.map(Reply::Parent).or_else(|| {
            let parent = comments.last()?;
            let addressed = legacy.is_some()
                || (note.addressed_to.is_some() && note.addressed_to == previous_actor);
            (addressed && (previous_actor.is_none() || note.actor != previous_actor))
                .then(|| Reply::AddressedToPrevious(parent.id.clone()))
        });
        previous_actor = note.actor;
        comments.push(Comment {
            id: note.id,
            at: note.at,
            author: note.author,
            text: note.text,
            mentions: note
                .mentions
                .unwrap_or_else(|| legacy.into_iter().collect()),
            reply,
        });
    }
    comments
}

pub struct Analysis {
    pub reports: super::reports::Reports,
    pub insights: Option<super::insights::Insights>,
    pub report: Report,
    pub excluded: Vec<String>,
    pub missing_comments: Vec<String>,
}

pub fn analyze(snapshot: Snapshot) -> Result<Analysis, HistoryError> {
    let mut indicators = std::collections::BTreeMap::new();
    let mut excluded = vec![];
    let mut missing_comments = vec![];
    let mut my_tickets = vec![];
    for item in snapshot.issues {
        let key = item.key.clone();
        if snapshot.scope.sprint.is_some() {
            indicators.insert(key.clone(), item.indicators);
        }
        let missing = item.comments.is_none() && item.deferred_comments.is_none();
        match normalize(item, snapshot.as_of) {
            Ok(ticket) => {
                if missing {
                    missing_comments.push(key);
                }
                my_tickets.push(ticket);
            }
            Err(_) => excluded.push(key),
        }
    }
    let sprint = Sprint {
        name: snapshot.scope.title(),
        as_of: snapshot.as_of,
        my_tickets,
    };
    let report = report(sprint, &ConversationEngine)?;
    let window = snapshot
        .scope
        .sprint
        .as_ref()
        .and_then(|s| s.details?.window(report.as_of));
    let reports = super::reports::build(&report, window, snapshot.velocity);
    let insights = snapshot
        .scope
        .sprint
        .map(|s| super::insights::build(&report, s.details, &indicators));
    Ok(Analysis {
        reports,
        insights,
        report,
        excluded,
        missing_comments,
    })
}

pub fn linked_history(
    item: WorkItem,
    at: DateTime<Utc>,
) -> Result<super::TicketReport, HistoryError> {
    super::ticket_report(normalize(item, at)?, at, &ConversationEngine)
}

pub(super) fn status(label: &str, completed: bool) -> Status {
    let name = label.trim();
    match name.to_ascii_lowercase().as_str() {
        "done" => Status::Done,
        "closed" | "resolved" => Status::Completed(name.into()),
        _ if completed => Status::Completed(name.into()),
        "in development" => Status::Development,
        "in code review" | "code review" => Status::CodeReview,
        "ready for qa" => Status::ReadyForQa,
        "in qa" => Status::InQa,
        "pending" => Status::Pending,
        _ => Status::Other(name.into()),
    }
}

pub(super) fn ordered_history(
    item: &WorkItem,
    as_of: DateTime<Utc>,
) -> Result<Vec<&Change>, HistoryError> {
    ordered_changes(
        item.history.as_deref().ok_or(HistoryError::Incomplete)?,
        item.created,
        &item.current,
        as_of,
    )
}

fn ordered_changes<'a>(
    changes: &'a [Change],
    created: DateTime<Utc>,
    current: &str,
    as_of: DateTime<Utc>,
) -> Result<Vec<&'a Change>, HistoryError> {
    let mut seen = HashSet::new();
    let mut history: Vec<_> = changes.iter().filter(|h| seen.insert(&h.id)).collect();
    history.sort_by_key(|h| h.at);
    let initial = history.first().map(|h| h.from.as_str()).unwrap_or(current);
    if initial.is_empty() || created > as_of {
        return Err(HistoryError::InvalidTime);
    }
    let mut previous = initial;
    for h in &history {
        if h.from != previous || h.to.is_empty() || h.at < created || h.at > as_of {
            return Err(HistoryError::Incomplete);
        }
        previous = &h.to;
    }
    if previous != current {
        return Err(HistoryError::Incomplete);
    }
    Ok(history)
}

pub(super) fn status_events(
    changes: &[Change],
    created: DateTime<Utc>,
    current: &str,
    completed: bool,
    as_of: DateTime<Utc>,
) -> Result<Vec<Event>, HistoryError> {
    let history = ordered_changes(changes, created, current, as_of)?;
    let initial = history.first().map(|h| h.from.as_str()).unwrap_or(current);
    let mut events = vec![Event {
        status: status(initial, history.is_empty() && completed),
        at: created,
    }];
    for (index, h) in history.iter().enumerate() {
        let current = status(&h.to, completed && index + 1 == history.len());
        events.push(Event {
            status: current,
            at: h.at,
        });
    }
    Ok(events)
}

fn normalize(item: WorkItem, as_of: DateTime<Utc>) -> Result<Ticket, HistoryError> {
    let events = status_events(
        item.history.as_deref().ok_or(HistoryError::Incomplete)?,
        item.created,
        &item.current,
        item.completed,
        as_of,
    )?;
    Ok(Ticket {
        kind: item.kind,
        key: item.key,
        title: item.title,
        events,
        links: item.links,
        comments: comments(item.comments.unwrap_or_default()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Reason;
    use chrono::Duration;

    #[test]
    fn legacy_snapshots_show_an_isolated_mention_before_sync() {
        let notes: Vec<Note> = serde_json::from_value(serde_json::json!([
            {"id":"1","at":"2026-12-20T12:00:00Z","author":"Maya Chen","text":"Question"},
            {"id":"2","at":"2026-12-20T12:01:00Z","author":"Alex","text":"@Maya Chen\n\nOn it."},
            {"id":"3","at":"2026-12-20T12:02:00Z","author":"Maya Chen","text":"@Alex thanks"},
            {"id":"4","at":"2026-12-20T12:03:00Z","author":"Alex","text":"@Maya Chen\nText","mentions":[]}
        ])).unwrap();
        let result = comments(notes);
        assert!(matches!(&result[1].reply, Some(Reply::AddressedToPrevious(id)) if id == "1"));
        assert_eq!(result[1].mentions, [(0, 10)]);
        assert_eq!(result[1].text, "@Maya Chen\n\nOn it.");
        assert!(
            result[2..]
                .iter()
                .all(|n| n.mentions.is_empty() && n.reply.is_none())
        );
    }

    #[test]
    fn preserves_all_authors_and_matches_an_explicit_correction_after_a_quick_exit() {
        let start = DateTime::UNIX_EPOCH;
        let change = |seconds, from: &str, to: &str, actor: &str| Change {
            environment_return: false,
            id: format!("event-{seconds}"),
            at: start + Duration::seconds(seconds),
            actor: Some(actor.into()),
            from: from.into(),
            to: to.into(),
        };
        let note = |seconds, actor: &str, text: &str| Note {
            document: None,
            id: format!("note-{seconds}"),
            at: start + Duration::seconds(seconds),
            actor: Some(actor.into()),
            author: actor.into(),
            text: text.into(),
            mentions: Some(vec![]),
            parent_id: None,
            addressed_to: None,
        };
        let item = WorkItem {
            source_id: None,
            deferred_comments: None,
            details: None,
            profiles: Default::default(),
            kind: Default::default(),
            indicators: Default::default(),
            updated: None,
            key: "WEB-2".into(),
            title: "Test".into(),
            created: start,
            current: "Done".into(),
            completed: true,
            history: Some(vec![
                change(100, "Ready for QA", "Pending", "me"),
                change(105, "Pending", "In Development", "me"),
                change(115, "In Development", "Progress review", "me"),
                change(300, "Progress review", "Pending", "qa"),
                change(3000, "Pending", "Done", "qa"),
            ]),
            comments: Some(vec![
                note(700, "qa", "QA verification failed."),
                note(1300, "me", "Waiting for the service."),
                note(10, "reviewer", "First update"),
                note(140, "me", "Moved it to Pending by mistake."),
                note(140, "me", "Moved it to Pending by mistake."),
                note(3600, "other", "After completion"),
            ]),
            links: vec![],
        };
        let ticket = normalize(item, start + Duration::hours(2)).unwrap();
        assert_eq!(
            ticket
                .comments
                .iter()
                .map(|c| c.id.as_str())
                .collect::<Vec<_>>(),
            ["note-10", "note-140", "note-700", "note-1300", "note-3600"]
        );
        let sprint = Sprint {
            name: "Test".into(),
            as_of: start + Duration::hours(2),
            my_tickets: vec![ticket],
        };
        let result = report(sprint, &ConversationEngine).unwrap();
        let visits = &result.tickets[0].timeline.visits;
        let first = visits[1].review.as_ref().unwrap();
        assert_eq!(first.sources[0].comment_id, "note-140");
        assert_eq!(first.reason, Reason::AccidentalMove);
        assert_eq!(
            visits[4].review.as_ref().unwrap().sources[0].comment_id,
            "note-700"
        );
    }

    #[test]
    fn rejects_inconsistent_history_and_preserves_comments_from_other_authors() {
        let start = DateTime::UNIX_EPOCH;
        let change = Change {
            environment_return: false,
            id: "1".into(),
            at: start + Duration::hours(2),
            actor: Some("actor".into()),
            from: "Progress review".into(),
            to: "Pending".into(),
        };
        let make_note = |at, actor: &str| Note {
            document: None,
            id: actor.into(),
            at,
            actor: Some(actor.into()),
            author: "Tester".into(),
            text: "Bug found".into(),
            mentions: Some(vec![]),
            parent_id: None,
            addressed_to: None,
        };
        let mut work = WorkItem {
            source_id: None,
            deferred_comments: None,
            details: None,
            profiles: Default::default(),
            kind: Default::default(),
            indicators: Default::default(),
            updated: None,
            key: "WEB-1".into(),
            title: "Test".into(),
            created: start,
            current: "Done".into(),
            completed: false,
            history: Some(vec![change]),
            comments: Some(vec![
                make_note(start, "actor"),
                make_note(start + Duration::hours(2), "other"),
            ]),
            links: vec![],
        };
        let as_of = start + Duration::hours(3);
        assert!(
            normalize(
                WorkItem {
                    source_id: None,
                    deferred_comments: None,
                    details: None,
                    profiles: Default::default(),
                    kind: Default::default(),
                    indicators: Default::default(),
                    updated: None,
                    key: work.key.clone(),
                    title: work.title.clone(),
                    created: start,
                    current: work.current.clone(),
                    completed: false,
                    history: Some(vec![Change {
                        environment_return: false,
                        id: "1".into(),
                        at: start,
                        actor: None,
                        from: "In QA".into(),
                        to: "Pending".into()
                    }]),
                    comments: None,
                    links: vec![]
                },
                as_of
            )
            .is_err()
        );
        work.current = "Pending".into();
        let ticket = normalize(work, as_of).unwrap();
        assert_eq!(
            ticket.events[0].status,
            Status::Other("Progress review".into())
        );
        assert_eq!(ticket.comments[1].id, "other");
        assert_eq!(ticket.comments.len(), 2);
    }
}
