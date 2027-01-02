use crate::domain::{
    Comment, Event, HistoryError, PendingReview, Reason, Status, Timeline, Visit, timeline,
};
use jiff::Timestamp;
use std::collections::{BTreeMap, HashSet};
pub mod discussion;
pub mod insights;
pub mod kpi;
pub mod reports;
pub mod story;
pub mod worklog;
pub mod workspace;

pub(crate) fn status_label(status: Status) -> String {
    match status {
        Status::Development => "In development",
        Status::CodeReview => "Code review",
        Status::ReadyForQa => "Ready for QA",
        Status::InQa => "In QA",
        Status::Pending => "Pending",
        Status::Done => "Done",
        Status::Other(name) | Status::Completed(name) => return name,
    }
    .into()
}

#[derive(Clone, Default, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueType {
    pub issue_type: Option<String>,
    pub subtask: Option<bool>,
}

#[derive(Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum StatusCategory {
    ToDo,
    InProgress,
    Done,
}

#[derive(Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub key: String,
    pub title: String,
    pub relation: String,
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_category: Option<StatusCategory>,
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
    pub as_of: Timestamp,
    pub my_tickets: Vec<Ticket>,
}

pub struct TicketReport {
    pub answers: BTreeMap<String, String>,
    pub kind: IssueType,
    pub key: String,
    pub title: String,
    pub links: Vec<Link>,
    pub timeline: Timeline,
    pub comments: Vec<Comment>,
}

pub struct Report {
    pub name: String,
    pub as_of: Timestamp,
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
        as_of: Timestamp,
    ) -> BTreeMap<usize, PendingReview>;
}

pub fn ticket_report(
    ticket: Ticket,
    as_of: Timestamp,
    classifier: &impl PendingClassifier,
) -> Result<TicketReport, HistoryError> {
    let mut timeline = timeline(ticket.events, as_of)?;
    let mut reviews = classifier.classify(&timeline.visits, &ticket.comments, &ticket.links, as_of);
    let answers = discussion::follow_ups(&timeline.visits, &ticket.comments, &mut reviews, as_of);
    for (index, visit) in timeline.visits.iter_mut().enumerate() {
        if visit.event.status == Status::Pending {
            visit.review = Some(reviews.remove(&index).unwrap_or_default());
        }
    }
    Ok(TicketReport {
        answers,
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
