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
    pub fn update(&mut self, snapshot: Snapshot) {
        self.snapshots.retain(|s| !s.scope.same_as(&snapshot.scope));
        self.snapshots.insert(0, snapshot);
    }
}

#[derive(Deserialize, Serialize)]
pub struct Snapshot {
    pub scope: Scope,
    pub as_of: DateTime<Utc>,
    pub minute_precision: bool,
    pub issues: Vec<WorkItem>,
}

#[derive(Deserialize, Serialize)]
pub struct WorkItem {
    pub key: String,
    pub title: String,
    pub created: DateTime<Utc>,
    pub current: String,
    pub completed: bool,
    pub history: Option<Vec<Change>>,
    pub comments: Option<Vec<Note>>,
    pub links: Vec<Relation>,
}

#[derive(Deserialize, Serialize)]
pub struct Relation {
    pub key: String,
    pub title: String,
    pub relation: String,
    pub status: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct Change {
    pub id: String,
    pub at: DateTime<Utc>,
    pub actor: Option<String>,
    pub from: String,
    pub to: String,
}

#[derive(Deserialize, Serialize)]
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
    pub report: Report,
    pub excluded: Vec<String>,
    pub missing_comments: Vec<String>,
}

pub fn analyze(snapshot: Snapshot) -> Result<Analysis, HistoryError> {
    let mut excluded = vec![];
    let mut missing_comments = vec![];
    let mut my_tickets = vec![];
    for item in snapshot.issues {
        let key = item.key.clone();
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
    Ok(Analysis {
        report: report(sprint, &ConversationEngine)?,
        excluded,
        missing_comments,
    })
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

fn normalize(item: WorkItem, as_of: DateTime<Utc>) -> Result<Ticket, HistoryError> {
    let mut history = item.history.ok_or(HistoryError::Incomplete)?;
    let mut seen = HashSet::new();
    history.retain(|h| seen.insert(h.id.clone()));
    history.sort_by_key(|h| h.at);
    let mut notes = item.comments.unwrap_or_default();
    let mut comment_ids = HashSet::new();
    notes.retain(|note| comment_ids.insert(note.id.clone()));
    notes.sort_by_key(|n| n.at);
    let initial = history.first().map(|h| &h.from).unwrap_or(&item.current);
    if initial.is_empty() || item.created > as_of {
        return Err(HistoryError::InvalidTime);
    }
    let mut events = vec![Event {
        status: status(initial, history.is_empty() && item.completed),
        at: item.created,
    }];
    let mut previous = initial;
    for (index, h) in history.iter().enumerate() {
        if h.from != *previous || h.to.is_empty() || h.at < item.created || h.at > as_of {
            return Err(HistoryError::Incomplete);
        }
        let current = status(&h.to, item.completed && index + 1 == history.len());
        events.push(Event {
            status: current,
            at: h.at,
        });
        previous = &h.to;
    }
    if *previous != item.current {
        return Err(HistoryError::Incomplete);
    }
    let links = item
        .links
        .into_iter()
        .map(|l| Link {
            key: l.key,
            title: l.title,
            relation: l.relation,
            status: l.status,
        })
        .collect();
    Ok(Ticket {
        key: item.key,
        title: item.title,
        events,
        links,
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
                    key: work.key.clone(),
                    title: work.title.clone(),
                    created: start,
                    current: work.current.clone(),
                    completed: false,
                    history: Some(vec![Change {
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
