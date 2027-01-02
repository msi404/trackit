use super::Window;
use crate::application::{
    IssueType, Report,
    workspace::{SprintHistory, SprintState},
};
use jiff::Timestamp;
use serde::Serialize;
use std::collections::BTreeMap;

enum Kind {
    Task,
    Story,
    Subtask,
}

impl IssueType {
    fn scope_kind(&self) -> Option<Kind> {
        let name = self
            .issue_type
            .as_deref()
            .unwrap_or_default()
            .trim()
            .to_ascii_lowercase();
        match name.as_str() {
            "bug" | "user feedback" | "user-feedback" => None,
            "sub-task" | "subtask" | "sub task" => Some(Kind::Subtask),
            _ if self.subtask == Some(true) => Some(Kind::Subtask),
            "task" => Some(Kind::Task),
            "story" | "user story" => Some(Kind::Story),
            _ => None,
        }
    }

    pub fn tracks_scope(&self) -> bool {
        self.scope_kind().is_some()
    }

    pub fn inherits_sprint(&self) -> bool {
        matches!(self.scope_kind(), Some(Kind::Subtask))
    }
}

#[derive(Serialize)]
pub struct ScopeChart {
    series: Vec<Point>,
    additions: Vec<Addition>,
    unknown: usize,
}

#[derive(Default, Serialize)]
struct Point {
    at: i64,
    tasks: usize,
    stories: usize,
    subtasks: usize,
    total: usize,
}

#[derive(Serialize)]
struct Addition {
    key: String,
    at: Timestamp,
    inferred: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    earliest: bool,
}

// Only called for current sprint members with a complete changelog. A ticket
// already in the sprint before its first edit can have joined at creation.
fn first_entry(
    history: &SprintHistory,
    sprint: u64,
    created: Timestamp,
    as_of: Timestamp,
) -> Option<(Timestamp, bool)> {
    let (changes, inherited) = match history {
        SprintHistory::Direct(changes) => (changes, false),
        SprintHistory::Inherited { changes, .. } => (changes.as_ref()?, true),
    };
    let mut member = changes.first().is_none_or(|c| c.from.contains(&sprint));
    let mut first = None;
    for change in changes {
        if (!inherited && change.at < created)
            || change.at > as_of
            || change.from.contains(&sprint) != member
        {
            return None;
        }
        // A parent can enter and leave a sprint before the subtask exists.
        if change.at > created && member && first.is_none() {
            first = Some((created, true));
        }
        let joined = !member && change.to.contains(&sprint);
        member = change.to.contains(&sprint);
        if change.at >= created && joined && first.is_none() {
            first = Some((change.at, inherited));
        }
    }
    member.then_some(first.unwrap_or((created, true)))
}

impl ScopeChart {
    pub fn build(
        report: &Report,
        window: Window,
        sprint: u64,
        state: SprintState,
        membership: &BTreeMap<String, SprintHistory>,
    ) -> Self {
        let mut points = BTreeMap::<i64, Point>::new();
        points.entry(window.start.as_millisecond()).or_default();
        points.entry(window.through.as_millisecond()).or_default();
        let mut additions = vec![];
        let mut unknown = 0;
        for ticket in &report.tickets {
            let created = ticket.timeline.visits[0].event.at;
            if created > window.through {
                continue;
            }
            let Some(kind) = ticket.kind.scope_kind() else {
                if ticket.kind.issue_type.is_none() && ticket.kind.subtask != Some(true) {
                    unknown += 1;
                }
                continue;
            };
            let history = membership.get(&ticket.key);
            // Current membership proves a ticket created after an active sprint
            // started was added during it. Creation is only the earliest possible
            // entry, and says nothing about membership at a past close.
            let earliest = matches!(
                history,
                None | Some(SprintHistory::Inherited { changes: None, .. })
            );
            let (at, inferred) =
                match history.and_then(|h| first_entry(h, sprint, created, report.as_of)) {
                    Some(entry) => entry,
                    None if earliest && state == SprintState::Active && created > window.start => {
                        (created, true)
                    }
                    None => {
                        unknown += 1;
                        continue;
                    }
                };
            // The starting commitment includes tickets present at the start instant.
            if at <= window.start || at > window.through {
                continue;
            }
            let delta = points.entry(at.as_millisecond()).or_default();
            match kind {
                Kind::Task => delta.tasks += 1,
                Kind::Story => delta.stories += 1,
                Kind::Subtask => delta.subtasks += 1,
            }
            additions.push(Addition {
                key: ticket.key.clone(),
                at,
                inferred,
                earliest,
            });
        }
        additions.sort_by_key(|row| row.at);
        let (mut tasks, mut stories, mut subtasks) = (0, 0, 0);
        let series = points
            .into_iter()
            .map(|(at, delta)| {
                tasks += delta.tasks;
                stories += delta.stories;
                subtasks += delta.subtasks;
                Point {
                    at,
                    tasks,
                    stories,
                    subtasks,
                    total: tasks + stories + subtasks,
                }
            })
            .collect();
        Self {
            series,
            additions,
            unknown,
        }
    }
}
