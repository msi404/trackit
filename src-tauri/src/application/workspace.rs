//! Provider-independent records shared by the live reader and the encrypted cache.
use super::{Link, Report, Sprint, Ticket, discussion::ConversationEngine, report};
use crate::domain::{Comment, Event, HistoryError, Status};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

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

#[derive(Clone, Deserialize, Serialize)]
pub struct Snapshot {
    #[serde(default)]
    pub kpi: super::kpi::SprintData,
    pub scope: Scope,
    pub as_of: DateTime<Utc>,
    pub minute_precision: bool,
    pub issues: Vec<WorkItem>,
}

impl Snapshot {
    pub fn scorecard(&self) -> Result<super::kpi::Scorecard, crate::domain::kpi::Invalid> {
        let mut card = self.kpi.scorecard()?;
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

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct WorkItem {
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
    pub fn reuse_evidence(&mut self, prior: Self, now: DateTime<Utc>) -> bool {
        if prior.key != self.key
            || prior.updated.is_none()
            || prior.updated != self.updated
            || prior.created != self.created
            || prior.current != self.current
            || prior.comments.is_none()
            || ordered_history(&prior, now).is_err()
        {
            return false;
        }
        self.history = prior.history;
        self.comments = prior.comments;
        true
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
    pub id: String,
    pub at: DateTime<Utc>,
    pub actor: Option<String>,
    pub author: String,
    pub text: String,
}

impl From<Note> for Comment {
    fn from(note: Note) -> Self {
        Self {
            id: note.id,
            at: note.at,
            author: note.author,
            text: note.text,
        }
    }
}

pub struct Analysis {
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
        let missing = item.comments.is_none();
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
    let insights = snapshot
        .scope
        .sprint
        .map(|s| super::insights::build(&report, s.details, &indicators));
    Ok(Analysis {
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

fn status(label: &str, completed: bool) -> Status {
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
    let mut seen = HashSet::new();
    let mut history: Vec<_> = item
        .history
        .as_ref()
        .ok_or(HistoryError::Incomplete)?
        .iter()
        .filter(|h| seen.insert(&h.id))
        .collect();
    history.sort_by_key(|h| h.at);
    let initial = history.first().map(|h| &h.from).unwrap_or(&item.current);
    if initial.is_empty() || item.created > as_of {
        return Err(HistoryError::InvalidTime);
    }
    let mut previous = initial;
    for h in &history {
        if h.from != *previous || h.to.is_empty() || h.at < item.created || h.at > as_of {
            return Err(HistoryError::Incomplete);
        }
        previous = &h.to;
    }
    if *previous != item.current {
        return Err(HistoryError::Incomplete);
    }
    Ok(history)
}

fn normalize(item: WorkItem, as_of: DateTime<Utc>) -> Result<Ticket, HistoryError> {
    let history = ordered_history(&item, as_of)?;
    let initial = history.first().map(|h| &h.from).unwrap_or(&item.current);
    let mut events = vec![Event {
        status: status(initial, history.is_empty() && item.completed),
        at: item.created,
    }];
    for (index, h) in history.iter().enumerate() {
        let current = status(&h.to, item.completed && index + 1 == history.len());
        events.push(Event {
            status: current,
            at: h.at,
        });
    }
    let mut notes = item.comments.unwrap_or_default();
    let mut comment_ids = HashSet::new();
    notes.retain(|note| comment_ids.insert(note.id.clone()));
    notes.sort_by_key(|n| n.at);
    Ok(Ticket {
        kind: item.kind,
        key: item.key,
        title: item.title,
        events,
        links: item.links,
        comments: notes.into_iter().map(Into::into).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Reason;
    use chrono::Duration;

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
            id: format!("note-{seconds}"),
            at: start + Duration::seconds(seconds),
            actor: Some(actor.into()),
            author: actor.into(),
            text: text.into(),
        };
        let item = WorkItem {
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
        assert_eq!(first.reason, Reason::Uncategorized);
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
            id: actor.into(),
            at,
            actor: Some(actor.into()),
            author: "Tester".into(),
            text: "Bug found".into(),
        };
        let mut work = WorkItem {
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
