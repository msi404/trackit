use crate::application::reports::{TimeWindow, ticket_times};
use crate::application::{Link, Report, TicketReport};
use crate::domain::{Area, Comment, Reason, Reply, Signal, Status, Visit};
use jiff::Timestamp;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    name: String,
    as_of: Timestamp,
    total_ms: i64,
    pending_count: usize,
    tickets: Vec<Ticket>,
    totals: Vec<Total>,
    reasons: Vec<Count>,
}

#[derive(Serialize)]
struct Count {
    reason: &'static str,
    count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Total {
    status: String,
    elapsed_ms: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ticket {
    #[serde(flatten)]
    kind: crate::application::IssueType,
    key: String,
    title: String,
    total_ms: i64,
    totals: Vec<Total>,
    lead_time: TicketTime,
    cycle_time: Option<TicketTime>,
    visits: Vec<Interval>,
    links: Vec<Link>,
    comments: Vec<Evidence>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TicketTime {
    start_index: usize,
    end_index: usize,
    total_ms: i64,
    totals: Vec<Total>,
}

impl From<TimeWindow> for TicketTime {
    fn from(window: TimeWindow) -> Self {
        Self {
            start_index: window.start_index,
            end_index: window.end_index,
            total_ms: window.totals_ms.values().sum(),
            totals: totals(window.totals_ms),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Interval {
    #[serde(skip_serializing_if = "Option::is_none")]
    resolved_at: Option<Timestamp>,
    status: String,
    completed: bool,
    at: Timestamp,
    elapsed_ms: i64,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    exceeds_day: bool,
    ongoing: bool,
    reason: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    explanation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    area: Option<&'static str>,
    reviewed_count: usize,
    sources: Vec<Citation>,
    related_keys: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Citation {
    comment_id: String,
    signals: Vec<&'static str>,
}

#[derive(Serialize)]
struct Evidence {
    #[serde(rename = "answeredBy", skip_serializing_if = "Option::is_none")]
    answered_by: Option<String>,
    id: String,
    author: String,
    #[serde(rename = "statusUpdate", skip_serializing_if = "std::ops::Not::not")]
    status_update: bool,
    at: Timestamp,
    text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    mentions: Vec<(usize, usize)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reply: Option<ReplyReference>,
}

#[derive(Serialize)]
struct ReplyReference {
    id: String,
    inferred: bool,
}

pub(crate) use crate::application::status_label;

fn reason_label(reason: Reason) -> &'static str {
    match reason {
        Reason::Bug => "Bug",
        Reason::Clarification => "Clarification",
        Reason::BusinessQuestion => "Business question",
        Reason::DependencyBlocker => "Dependency blocker",
        Reason::TestEnvironment => "Test environment",
        Reason::MissingAccess => "Missing access",
        Reason::MissingTestData => "Missing test data",
        Reason::DeploymentDelay => "Deployment delay",
        Reason::AccidentalMove => "Accidental move",
        Reason::Uncategorized => "Uncategorized",
    }
}

fn area_label(area: Area) -> &'static str {
    match area {
        Area::Backend => "Backend",
        Area::Frontend => "Frontend",
        Area::TestEnvironment => "Test environment",
        Area::Product => "Product",
        Area::External => "External dependency",
    }
}

fn signal_label(signal: Signal) -> &'static str {
    match signal {
        Signal::Answer => "Answer",
        Signal::Failure => "Failure reported",
        Signal::Expected => "Expected result",
        Signal::Actual => "Observed result",
        Signal::Decision => "Decision needed",
        Signal::Clarification => "Clarification requested",
        Signal::Dependency => "Dependency",
        Signal::Blocker => "Blocking dependency",
        Signal::EnvironmentUnavailable => "Environment unavailable",
        Signal::AccessRequired => "Access needed",
        Signal::TestDataRequired => "Test data needed",
        Signal::AwaitingDeployment => "Waiting for deployment",
        Signal::Correction => "Accidental move",
        Signal::Disputed => "Defect disputed",
        Signal::Resolution => "Follow-up",
        Signal::Context(area) => area_label(area),
        Signal::RuledOut(Area::Backend) => "Backend ruled out",
        Signal::RuledOut(Area::Frontend) => "Frontend ruled out",
        Signal::RuledOut(_) => "Area ruled out",
        Signal::Similarity => "Similar wording",
    }
}

fn totals(values: BTreeMap<Status, i64>) -> Vec<Total> {
    values
        .into_iter()
        .map(|(status, elapsed_ms)| Total {
            status: status_label(status),
            elapsed_ms,
        })
        .collect()
}

impl From<Comment> for Evidence {
    fn from(c: Comment) -> Self {
        // JavaScript string slices use UTF-16 code units. Walk the text once.
        let (mut byte, mut offset) = (0, 0);
        let mut mentions = vec![];
        for (start, end) in c.mentions {
            if let (Some(gap), Some(name)) = (c.text.get(byte..start), c.text.get(start..end)) {
                offset += gap.encode_utf16().count();
                let next = offset + name.encode_utf16().count();
                mentions.push((offset, next));
                (byte, offset) = (end, next);
            }
        }
        Self {
            answered_by: None,
            id: c.id,
            author: c.author,
            status_update: crate::application::discussion::is_status_update(&c.text),
            at: c.at,
            text: c.text,
            mentions,
            reply: c.reply.map(|reply| match reply {
                Reply::Parent(id) => ReplyReference {
                    id,
                    inferred: false,
                },
                Reply::AddressedToPrevious(id) => ReplyReference { id, inferred: true },
            }),
        }
    }
}

impl From<Visit> for Interval {
    fn from(visit: Visit) -> Self {
        let exceeds_day = visit.exceeds_day();
        let event = visit.event;
        let reason = visit
            .review
            .as_ref()
            .map(|review| reason_label(review.reason));
        let review = visit.review.unwrap_or_default();
        Self {
            resolved_at: review.resolved_at,
            completed: event.status.completed(),
            status: status_label(event.status),
            at: event.at,
            elapsed_ms: visit.elapsed_ms,
            exceeds_day,
            ongoing: visit.ongoing,
            reason,
            explanation: review.explanation,
            area: review.area.map(area_label),
            reviewed_count: review.reviewed_count,
            sources: review
                .sources
                .into_iter()
                .map(|source| Citation {
                    comment_id: source.comment_id,
                    signals: source.signals.into_iter().map(signal_label).collect(),
                })
                .collect(),
            related_keys: review.related_keys,
        }
    }
}

impl From<TicketReport> for Ticket {
    fn from(mut ticket: TicketReport) -> Self {
        let (lead, cycle) = ticket_times(&ticket.timeline.visits);
        Self {
            kind: ticket.kind,
            key: ticket.key,
            title: ticket.title,
            total_ms: ticket.timeline.totals_ms.values().sum(),
            totals: totals(ticket.timeline.totals_ms),
            lead_time: lead.into(),
            cycle_time: cycle.map(Into::into),
            visits: ticket.timeline.visits.into_iter().map(Into::into).collect(),
            comments: ticket
                .comments
                .into_iter()
                .map(|comment| {
                    let answered_by = ticket.answers.remove(&comment.id);
                    Evidence {
                        answered_by,
                        ..comment.into()
                    }
                })
                .collect(),
            links: ticket.links,
        }
    }
}

impl From<Report> for Dashboard {
    fn from(report: Report) -> Self {
        Self {
            name: report.name,
            as_of: report.as_of,
            total_ms: report.totals_ms.values().sum(),
            pending_count: report.counts.values().sum(),
            tickets: report.tickets.into_iter().map(Into::into).collect(),
            totals: totals(report.totals_ms),
            reasons: report
                .counts
                .into_iter()
                .map(|(reason, count)| Count {
                    reason: reason_label(reason),
                    count,
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::{PendingClassifier, discussion::ConversationEngine};
    use crate::domain::{Event, timeline};
    use jiff::SignedDuration as Duration;
    use serde::Deserialize;

    #[test]
    fn marks_only_the_individual_visit_that_exceeds_a_day() {
        let start = Timestamp::UNIX_EPOCH;
        let history = timeline(
            vec![
                Event {
                    at: start,
                    status: Status::Pending,
                },
                Event {
                    at: start + Duration::from_hours(24),
                    status: Status::InQa,
                },
            ],
            start + Duration::from_hours(49),
        )
        .unwrap();
        let intervals: Vec<_> = history.visits.into_iter().map(Interval::from).collect();
        let visits = serde_json::to_value(intervals).unwrap();
        assert!(visits[0].get("exceedsDay").is_none());
        assert_eq!(visits[1]["exceedsDay"], true);
    }

    #[derive(Deserialize)]
    struct Example {
        label: String,
        status: String,
        comments: Vec<Note>,
        reason: Option<String>,
        area: Option<String>,
        method: String,
    }

    #[derive(Deserialize)]
    struct Note {
        author: String,
        text: String,
        cited: bool,
    }

    // The About page is available offline. Keep its worked examples in sync
    // with the same engine and presentation labels used for live tickets.
    #[test]
    fn about_examples_match_the_conversation_engine() {
        let examples: Vec<Example> =
            serde_json::from_str(include_str!("../../src/features/about/examples.json")).unwrap();
        let start = Timestamp::UNIX_EPOCH;
        let end = start + Duration::from_hours(24);
        for example in examples {
            let status = match example.status.as_str() {
                "In QA" => Status::InQa,
                "Pending" => Status::Pending,
                other => panic!("Unsupported example status {other}"),
            };
            let history = timeline(vec![Event { at: start, status }], end).unwrap();
            let comments = example
                .comments
                .iter()
                .enumerate()
                .map(|(i, note)| Comment {
                    id: i.to_string(),
                    at: start + Duration::from_mins(i as i64 * 45),
                    author: note.author.clone(),
                    text: note.text.clone(),
                    mentions: vec![],
                    reply: None,
                })
                .collect::<Vec<_>>();
            let mut results = ConversationEngine.classify(&history.visits, &comments, &[], end);
            let mut visit = history.visits.into_iter().next().unwrap();
            visit.review = results.remove(&0);
            let data = Interval::from(visit);
            let label = &example.label;
            assert_eq!(data.reason, example.reason.as_deref(), "{label}");
            assert_eq!(data.area, example.area.as_deref(), "{label}");
            let method = if data.reason.is_none() {
                "Skipped"
            } else if data
                .sources
                .iter()
                .any(|source| source.signals.contains(&"Similar wording"))
            {
                "Similar wording"
            } else {
                "Rules"
            };
            assert_eq!(method, example.method, "{label}");
            assert_eq!(
                data.reviewed_count,
                if method == "Skipped" {
                    0
                } else {
                    comments.len()
                },
                "{label}"
            );
            for (note, comment) in example.comments.iter().zip(&comments) {
                let cited = data.sources.iter().any(|s| s.comment_id == comment.id);
                assert_eq!(cited, note.cited, "{label} comment {}", comment.id);
            }
        }
    }
}
