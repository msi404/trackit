use crate::domain::{
    Comment, Event, HistoryError, PendingReview, Reason, Status, Timeline, Visit, timeline,
};
use chrono::{DateTime, Utc};
use std::collections::{BTreeMap, HashSet};
pub mod discussion;
pub mod workspace;

pub struct Link {
    pub key: String,
    pub title: String,
    pub relation: String,
    pub status: Option<String>,
}

pub struct Ticket {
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

pub fn report(sprint: Sprint, classifier: &impl PendingClassifier) -> Result<Report, HistoryError> {
    let mut seen = HashSet::new();
    let mut tickets = Vec::new();
    let mut totals_ms = BTreeMap::new();
    let mut counts = BTreeMap::new();
    for ticket in sprint.my_tickets {
        if !seen.insert(ticket.key.clone()) {
            continue;
        }
        let mut timeline = timeline(ticket.events, sprint.as_of)?;
        for (status, elapsed) in &timeline.totals_ms {
            *totals_ms.entry(status.clone()).or_default() += elapsed;
        }
        let mut reviews = classifier.classify(
            &timeline.visits,
            &ticket.comments,
            &ticket.links,
            sprint.as_of,
        );
        for (index, visit) in timeline.visits.iter_mut().enumerate() {
            if visit.event.status == Status::Pending {
                let review = reviews.remove(&index).unwrap_or_default();
                *counts.entry(review.reason).or_default() += 1;
                visit.review = Some(review);
            }
        }
        tickets.push(TicketReport {
            key: ticket.key,
            title: ticket.title,
            links: ticket.links,
            comments: ticket.comments,
            timeline,
        });
    }
    Ok(Report {
        name: sprint.name,
        as_of: sprint.as_of,
        tickets,
        totals_ms,
        counts,
    })
}
