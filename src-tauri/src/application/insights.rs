//! Personal sprint view, independent of the editable KPI inputs.
use super::{
    Report,
    workspace::{SprintDetails, SprintState},
};
use crate::domain::Status;
use jiff::{SignedDuration as Duration, Timestamp};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Default, Deserialize, Serialize, PartialEq)]
pub struct Indicators {
    pub points: Option<f64>,
    pub flagged: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Insights {
    points: bool,
    done: f64,
    total: f64,
    done_count: usize,
    count: usize,
    percent: Option<f64>,
    planned_time_percent: Option<f64>,
    through: Timestamp,
    items: Vec<SprintItem>,
    flags_missing: bool,
    burndown: Vec<Sample>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SprintItem {
    key: String,
    // Index into the ticket's ordered history, even for simultaneous transitions.
    visit_index: usize,
    elapsed_ms: Option<i64>,
    points: Option<f64>,
    reasons: Vec<&'static str>,
}

#[derive(Serialize)]
struct Sample {
    at: i64,
    remaining: Option<f64>,
    percent: Option<f64>,
    guideline: Option<f64>,
}

pub fn build(
    report: &Report,
    details: Option<SprintDetails>,
    indicators: &BTreeMap<String, Indicators>,
) -> Insights {
    let closed = details.is_some_and(|d| d.state == SprintState::Closed);
    let through = details
        .filter(|_| closed)
        .and_then(|d| d.complete_date)
        .map_or(report.as_of, |end| end.min(report.as_of));
    let tickets: Vec<_> = report
        .tickets
        .iter()
        .filter_map(|ticket| {
            let visits = &ticket.timeline.visits;
            let n = visits.partition_point(|v| v.event.at <= through);
            (n > 0).then(|| {
                (
                    ticket.key.as_str(),
                    &visits[..n],
                    indicators.get(&ticket.key).copied().unwrap_or_default(),
                )
            })
        })
        .collect();
    // Never mix story points and issue counts or treat absent estimates as zero.
    let points = tickets.iter().all(|(_, _, i)| i.points.is_some())
        && tickets
            .iter()
            .any(|(_, _, i)| i.points.is_some_and(|p| p > 0.));
    let mut result = Insights {
        points,
        through,
        count: tickets.len(),
        total: 0.,
        done: 0.,
        done_count: 0,
        percent: None,
        planned_time_percent: None,
        flags_missing: false,
        items: Vec::with_capacity(tickets.len()),
        burndown: vec![],
    };
    let mut changes = BTreeMap::<Timestamp, f64>::new();
    for (key, visits, indicators) in tickets {
        let weight = if points {
            indicators.points.unwrap_or_default()
        } else {
            1.
        };
        result.total += weight;
        let current = &visits[visits.len() - 1].event;
        let mut reasons = vec![];
        if current.status.completed() {
            result.done += weight;
            result.done_count += 1;
        } else {
            match &current.status {
                Status::Pending => reasons.push("Pending"),
                Status::Other(name) if name.eq_ignore_ascii_case("blocked") => {
                    reasons.push("Blocked")
                }
                Status::Other(name) if name.eq_ignore_ascii_case("stuck") => reasons.push("Stuck"),
                Status::Development | Status::CodeReview | Status::InQa
                    if through - current.at >= Duration::from_hours(3 * 24) =>
                {
                    reasons.push("3+ days in status")
                }
                _ => {}
            }
            if !closed {
                match indicators.flagged {
                    Some(true) => reasons.push("Flagged"),
                    None => result.flags_missing = true,
                    _ => {}
                }
            }
        }
        result.items.push(SprintItem {
            key: key.into(),
            visit_index: visits.len() - 1,
            elapsed_ms: (!current.status.completed())
                .then(|| (through - current.at).as_millis() as i64),
            points: indicators.points,
            reasons,
        });
        let mut previous = 0.;
        for visit in visits {
            let remaining = if visit.event.status.completed() {
                0.
            } else {
                weight
            };
            if previous != remaining {
                *changes.entry(visit.event.at).or_default() += remaining - previous;
            }
            previous = remaining;
        }
    }
    result
        .items
        .sort_by_key(|item| std::cmp::Reverse(item.elapsed_ms));
    if result.total <= 0. {
        return result;
    }
    result.percent = Some(100. * (result.done / result.total).clamp(0., 1.));
    if let Some(d) = details
        && let Some(window) = d.window(report.as_of)
        && let Some(end) = d.end_date.filter(|end| *end > window.start)
    {
        let start = window.start;
        let span = (end - start).as_millis() as f64;
        if span <= 0. {
            return result;
        }
        result.planned_time_percent = Some(100. * (through - start).as_millis() as f64 / span);
        // Keep one point per instant. Reopened items add their weight back.
        for at in [start, through, end] {
            changes.entry(at).or_default();
        }
        let mut remaining = 0.;
        for (at, delta) in changes {
            remaining += delta;
            if at < start {
                continue;
            }
            let value = (at <= through).then_some(remaining.clamp(0., result.total));
            result.burndown.push(Sample {
                at: at.as_millisecond(),
                remaining: value,
                percent: value.map(|v| 100. * (v / result.total)),
                guideline: (at <= end)
                    .then(|| 100. * (1. - (at - start).as_millis() as f64 / span)),
            });
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        application::TicketReport,
        domain::{Event, timeline},
    };

    #[test]
    fn progress_accounts_for_creations_reopens_close_and_incomplete_estimates() {
        let start: Timestamp = "2026-12-10T00:00:00Z".parse().unwrap();
        let at = |day| start + Duration::from_hours(day * 24);
        let ticket = |key: &str, transitions: Vec<(i64, Status)>| TicketReport {
            answers: Default::default(),
            kind: Default::default(),
            key: key.into(),
            title: key.into(),
            links: vec![],
            comments: vec![],
            timeline: timeline(
                transitions
                    .into_iter()
                    .map(|(day, status)| Event {
                        at: at(day),
                        status,
                    })
                    .collect(),
                at(6),
            )
            .unwrap(),
        };
        let report = Report {
            name: "Sprint".into(),
            as_of: at(6),
            totals_ms: BTreeMap::new(),
            counts: BTreeMap::new(),
            tickets: vec![
                ticket(
                    "A-1",
                    vec![
                        (-1, Status::Development),
                        (2, Status::Done),
                        (4, Status::Pending),
                    ],
                ),
                ticket("A-2", vec![(1, Status::Development), (3, Status::Done)]),
            ],
        };
        let details = SprintDetails {
            state: SprintState::Active,
            start_date: Some(start),
            end_date: Some(at(8)),
            complete_date: None,
        };
        let mut values = BTreeMap::from([
            (
                "A-1".into(),
                Indicators {
                    points: Some(3.),
                    flagged: Some(true),
                },
            ),
            (
                "A-2".into(),
                Indicators {
                    points: Some(1.),
                    flagged: Some(false),
                },
            ),
        ]);
        let live = build(&report, Some(details), &values);
        assert_eq!(live.percent, Some(25.));
        assert_eq!(live.planned_time_percent, Some(75.));
        let reopened = live.items.iter().find(|item| item.key == "A-1").unwrap();
        assert_eq!(reopened.reasons, ["Pending", "Flagged"]);
        assert_eq!(reopened.visit_index, 2);
        assert_eq!(
            reopened.elapsed_ms,
            Some(Duration::from_hours(2 * 24).as_millis() as i64)
        );
        assert_eq!(reopened.points, Some(3.));
        assert_eq!(
            live.burndown
                .iter()
                .map(|p| p.remaining)
                .collect::<Vec<_>>(),
            [
                Some(3.),
                Some(4.),
                Some(1.),
                Some(0.),
                Some(3.),
                Some(3.),
                None
            ]
        );
        assert_eq!(live.burndown.last().unwrap().guideline, Some(0.));
        let closed = build(
            &report,
            Some(SprintDetails {
                state: SprintState::Closed,
                complete_date: Some(at(3)),
                ..details
            }),
            &values,
        );
        assert_eq!(closed.percent, Some(100.));
        assert_eq!(closed.planned_time_percent, Some(37.5));
        assert!(closed.items.iter().all(|item| item.reasons.is_empty()));
        assert_eq!(closed.items[0].key, "A-1");
        assert_eq!(closed.items[0].visit_index, 1);
        assert_eq!(closed.items[0].elapsed_ms, None);
        values.remove("A-1");
        let fallback = build(&report, None, &values);
        assert!(!fallback.points);
        assert_eq!(fallback.planned_time_percent, None);
        assert!(fallback.items.iter().any(|item| item.points.is_none()));
        assert_eq!(fallback.percent, Some(50.));
        assert!(fallback.flags_missing);
        assert!(fallback.burndown.is_empty());
    }
}
