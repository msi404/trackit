//! Personal sprint view, independent of the editable KPI inputs.
use super::{
    Report,
    workspace::{SprintDetails, SprintState},
};
use crate::domain::Status;
use chrono::{DateTime, Duration, Utc};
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
    through: DateTime<Utc>,
    attention: Vec<Attention>,
    flags_missing: bool,
    burndown: Vec<Sample>,
}

#[derive(Serialize)]
struct Attention {
    key: String,
    reasons: Vec<&'static str>,
    since: DateTime<Utc>,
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
        flags_missing: false,
        attention: vec![],
        burndown: vec![],
    };
    let mut changes = BTreeMap::<DateTime<Utc>, f64>::new();
    for (key, visits, indicators) in tickets {
        let weight = if points {
            indicators.points.unwrap_or_default()
        } else {
            1.
        };
        result.total += weight;
        let current = &visits[visits.len() - 1].event;
        if current.status.completed() {
            result.done += weight;
            result.done_count += 1;
        } else {
            let mut reasons = vec![];
            match &current.status {
                Status::Pending => reasons.push("Pending"),
                Status::Other(name) if name.eq_ignore_ascii_case("blocked") => {
                    reasons.push("Blocked")
                }
                Status::Other(name) if name.eq_ignore_ascii_case("stuck") => reasons.push("Stuck"),
                Status::Development | Status::CodeReview | Status::InQa
                    if through - current.at >= Duration::days(3) =>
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
            if !reasons.is_empty() {
                result.attention.push(Attention {
                    key: key.into(),
                    reasons,
                    since: current.at,
                });
            }
        }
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
    result.attention.sort_by_key(|item| item.since);
    if result.total <= 0. {
        return result;
    }
    result.percent = Some(100. * (result.done / result.total).clamp(0., 1.));
    if let Some(d) = details
        && let Some(window) = d.window(report.as_of)
        && let Some(end) = d.end_date.filter(|end| *end > window.start)
    {
        let start = window.start;
        let span = (end - start).num_milliseconds() as f64;
        if span <= 0. {
            return result;
        }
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
                at: at.timestamp_millis(),
                remaining: value,
                percent: value.map(|v| 100. * (v / result.total)),
                guideline: (at <= end)
                    .then(|| 100. * (1. - (at - start).num_milliseconds() as f64 / span)),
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
        let start: DateTime<Utc> = "2026-12-10T00:00:00Z".parse().unwrap();
        let at = |day| start + Duration::days(day);
        let ticket = |key: &str, transitions: Vec<(i64, Status)>| TicketReport {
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
        assert_eq!(live.attention[0].reasons, ["Pending", "Flagged"]);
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
        assert!(closed.attention.is_empty());
        values.remove("A-1");
        let fallback = build(&report, None, &values);
        assert!(!fallback.points);
        assert_eq!(fallback.percent, Some(50.));
        assert!(fallback.flags_missing);
        assert!(fallback.burndown.is_empty());
    }
}
