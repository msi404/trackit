use crate::domain::{
    Comment, Event, HistoryError, PendingReview, Reason, Status, Timeline, Visit, timeline,
};
use chrono::{DateTime, Utc};
use std::collections::{BTreeMap, HashSet};
pub mod discussion;
pub mod github;
pub mod insights;
pub mod kpi;
pub mod worklog;
pub mod workspace;

#[derive(Clone, Default, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueType {
    pub issue_type: Option<String>,
    pub subtask: Option<bool>,
}

#[derive(Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub key: String,
    pub title: String,
    pub relation: String,
    pub status: Option<String>,
    #[serde(flatten)]
    pub kind: IssueType,
    pub priority: Option<String>,
    pub assignee: Option<String>,
}

pub struct Ticket {
    pub kind: IssueType,
    pub key: String,
    pub title: String,
    pub links: Vec<Link>,
    pub events: Vec<Event>,
    pub comments: Vec<Comment>,
}

pub struct Sprint {
    pub name: String,
    pub as_of: DateTime<Utc>,
    pub my_tickets: Vec<Ticket>,
}

pub struct TicketReport {
    pub kind: IssueType,
    pub key: String,
    pub title: String,
    pub links: Vec<Link>,
    pub timeline: Timeline,
    pub comments: Vec<Comment>,
}

pub struct Report {
    pub name: String,
    pub as_of: DateTime<Utc>,
    pub tickets: Vec<TicketReport>,
    pub totals_ms: BTreeMap<Status, i64>,
    pub counts: BTreeMap<Reason, usize>,
}

pub trait PendingClassifier {
    /// Analyze one complete discussion. Results are keyed by the visit index,
    /// since a ticket can enter Pending several times at the same timestamp.
    fn classify(
        &self,
        visits: &[Visit],
        comments: &[Comment],
        links: &[Link],
        as_of: DateTime<Utc>,
    ) -> BTreeMap<usize, PendingReview>;
}

pub fn ticket_report(
    ticket: Ticket,
    as_of: DateTime<Utc>,
    classifier: &impl PendingClassifier,
) -> Result<TicketReport, HistoryError> {
    let mut timeline = timeline(ticket.events, as_of)?;
    let mut reviews = classifier.classify(&timeline.visits, &ticket.comments, &ticket.links, as_of);
    for (index, visit) in timeline.visits.iter_mut().enumerate() {
        if visit.event.status == Status::Pending {
            visit.review = Some(reviews.remove(&index).unwrap_or_default());
        }
    }
    Ok(TicketReport {
        kind: ticket.kind,
        key: ticket.key,
        title: ticket.title,
        links: ticket.links,
        comments: ticket.comments,
        timeline,
    })
}

pub fn report(sprint: Sprint, classifier: &impl PendingClassifier) -> Result<Report, HistoryError> {
    let mut seen = HashSet::new();
    let mut tickets = Vec::new();
    let mut totals_ms = BTreeMap::new();
    let mut counts = BTreeMap::new();
    for ticket in sprint.my_tickets {
        if !seen.insert(ticket.key.clone()) {
            continue;
        }
        let ticket = ticket_report(ticket, sprint.as_of, classifier)?;
        for (status, elapsed) in &ticket.timeline.totals_ms {
            *totals_ms.entry(status.clone()).or_default() += elapsed;
        }
        for review in ticket
            .timeline
            .visits
            .iter()
            .filter_map(|visit| visit.review.as_ref())
        {
            *counts.entry(review.reason).or_default() += 1;
        }
        tickets.push(ticket);
    }
    Ok(Report {
        name: sprint.name,
        as_of: sprint.as_of,
        tickets,
        totals_ms,
        counts,
    })
}
