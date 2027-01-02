pub mod kpi;
use jiff::Timestamp;
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Status {
    Development,
    CodeReview,
    ReadyForQa,
    InQa,
    Pending,
    Other(String),
    Done,
    Completed(String),
}

impl Status {
    pub fn completed(&self) -> bool {
        matches!(self, Self::Done | Self::Completed(_))
    }
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Reason {
    Bug,
    Clarification,
    BusinessQuestion,
    DependencyBlocker,
    TestEnvironment,
    MissingAccess,
    MissingTestData,
    DeploymentDelay,
    AccidentalMove,
    #[default]
    Uncategorized,
}

#[derive(Clone)]
pub enum Reply {
    Parent(String),
    AddressedToPrevious(String),
}

#[derive(Clone)]
pub struct Comment {
    pub id: String,
    pub author: String,
    pub at: Timestamp,
    pub text: String,
    /// Half-open byte ranges into the original plain text.
    pub mentions: Vec<(usize, usize)>,
    pub reply: Option<Reply>,
}

pub struct Event {
    pub status: Status,
    pub at: Timestamp,
}

/// Technical or workflow context only. Areas never identify a person at fault.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Area {
    Backend,
    Frontend,
    TestEnvironment,
    Product,
    External,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Signal {
    Answer,
    Failure,
    Expected,
    Actual,
    Decision,
    Clarification,
    Dependency,
    Correction,
    Disputed,
    Resolution,
    Context(Area),
    RuledOut(Area),
    Similarity,
    Blocker,
    EnvironmentUnavailable,
    AccessRequired,
    TestDataRequired,
    AwaitingDeployment,
}

#[derive(Debug)]
pub struct Source {
    pub comment_id: String,
    pub signals: BTreeSet<Signal>,
}

#[derive(Debug, Default)]
pub struct PendingReview {
    pub resolved_at: Option<Timestamp>,
    pub reviewed_count: usize,
    pub reason: Reason,
    pub area: Option<Area>,
    pub explanation: Option<String>,
    pub sources: Vec<Source>,
    pub related_keys: Vec<String>,
}

pub struct Visit {
    pub event: Event,
    pub review: Option<PendingReview>,
    pub elapsed_ms: i64,
    pub ongoing: bool,
}

impl Visit {
    pub fn exceeds_day(&self) -> bool {
        self.elapsed_ms > jiff::SignedDuration::from_hours(24).as_millis() as i64
    }
}

pub struct Timeline {
    pub visits: Vec<Visit>,
    pub totals_ms: BTreeMap<Status, i64>,
}

#[derive(Debug, Error)]
pub enum HistoryError {
    #[error("Ticket history is empty")]
    Empty,
    #[error("Ticket history is out of order or extends beyond the observation time")]
    InvalidTime,
    #[error("The history is missing transitions or does not match the current status")]
    Incomplete,
}

/// Input is a complete, ordered history including the initial status.
/// A Done event closes the active interval. Reopening starts a new one.
pub fn timeline(events: Vec<Event>, as_of: Timestamp) -> Result<Timeline, HistoryError> {
    if events.is_empty() {
        return Err(HistoryError::Empty);
    }
    let mut events = events.into_iter().peekable();
    let mut visits = Vec::new();
    let mut totals_ms = BTreeMap::new();
    while let Some(event) = events.next() {
        let next = events.peek();
        let end = next.map_or(as_of, |e| e.at);
        if end < event.at || end > as_of {
            return Err(HistoryError::InvalidTime);
        }
        let active = !event.status.completed();
        let elapsed_ms = if active {
            (end - event.at).as_millis() as i64
        } else {
            0
        };
        if active {
            *totals_ms.entry(event.status.clone()).or_default() += elapsed_ms;
        }
        visits.push(Visit {
            event,
            review: None,
            elapsed_ms,
            ongoing: active && next.is_none(),
        });
    }
    Ok(Timeline { visits, totals_ms })
}

#[cfg(test)]
mod tests {
    use super::*;
    use Status::*;
    use jiff::SignedDuration as Duration;

    fn event(status: Status, minute: i64) -> Event {
        Event {
            status,
            at: Timestamp::UNIX_EPOCH + Duration::from_mins(minute),
        }
    }

    #[test]
    fn preserves_each_visit_and_counts_open_time_once() {
        let report = timeline(
            vec![event(InQa, 0), event(Pending, 90), event(InQa, 120)],
            event(InQa, 165).at,
        )
        .unwrap();
        assert_eq!(report.totals_ms[&InQa], 135 * 60_000);
        assert_eq!(report.totals_ms[&Pending], 30 * 60_000);
        assert_eq!(report.visits.len(), 3);
        assert!(report.visits[2].ongoing);
    }

    #[test]
    fn requires_one_continuous_visit_strictly_over_24_hours() {
        let review = Other("Progress Review".into());
        let history = timeline(
            vec![
                event(InQa, 0),
                event(Pending, 15 * 60),
                event(InQa, 39 * 60),
                event(ReadyForQa, 51 * 60),
                event(review.clone(), 76 * 60),
            ],
            event(Done, 100 * 60).at + Duration::from_millis(1),
        )
        .unwrap();
        assert_eq!(
            history.totals_ms[&InQa],
            Duration::from_hours(27).as_millis() as i64
        );
        let matches: Vec<_> = history
            .visits
            .iter()
            .filter(|v| v.exceeds_day())
            .map(|v| &v.event.status)
            .collect();
        assert_eq!(matches, vec![&ReadyForQa, &review]);
    }

    #[test]
    fn counts_weekend_hours_and_stops_at_completion() {
        let mut friday = event(CodeReview, 0);
        friday.at = "2026-12-25T16:00:00Z".parse().unwrap();
        let mut monday = event(Done, 0);
        monday.at = "2026-12-28T09:00:00Z".parse().unwrap();
        let after = monday.at + Duration::from_hours(24);
        let report = timeline(vec![friday, monday], after).unwrap();
        assert_eq!(report.totals_ms[&CodeReview], 65 * 3_600_000);
        assert!(!report.visits[1].ongoing);
    }

    #[test]
    fn excludes_closed_time_across_reopens_and_rejects_inverted_history() {
        let end = event(Done, 90).at;
        let report = timeline(vec![event(InQa, 0), event(Done, 30), event(InQa, 75)], end).unwrap();
        assert_eq!(report.totals_ms[&InQa], 45 * 60_000);
        assert!(timeline(vec![event(InQa, 10), event(Pending, 9)], end).is_err());
        assert!(timeline(vec![event(InQa, 91)], end).is_err());
        assert!(timeline(vec![], end).is_err());
    }
}
