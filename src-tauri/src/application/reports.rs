//! Reconstruct the history of the current personal selection. Jira assignment,
//! estimates and selection are snapshot values. Scope additions use sprint changes.
use super::{Report, kpi::automatic::Window};
use crate::domain::{Event, Status, Visit};
use jiff::Timestamp;
use serde::Serialize;
use std::collections::BTreeMap;

mod aging;
mod scope;
pub use scope::ScopeChart;
#[cfg(test)]
mod tests;
use aging::{Risk, Threshold};

mod velocity;
pub use velocity::{Story, Velocity};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reports {
    dated_sprint: bool,
    through: Timestamp,
    stages: Vec<String>,
    series: Vec<Point>,
    cycles: Vec<Cycle>,
    missing_cycle_starts: usize,
    mean_ms: Option<f64>,
    deviation_ms: Option<f64>,
    velocity: Option<Velocity>,
    scope_chart: Option<ScopeChart>,
    aging: Vec<Aging>,
    wip_thresholds: Vec<Threshold>,
}

#[derive(Serialize)]
struct Point {
    at: i64,
    stages: Vec<usize>,
    scope: usize,
    done: usize,
    remaining: usize,
    created: usize,
    resolved: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Cycle {
    key: String,
    at: i64,
    cycle_ms: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Aging {
    key: String,
    visit_index: usize,
    age_ms: i64,
    in_status_ms: i64,
    risk: Option<Risk>,
}

#[derive(Default)]
struct Changes {
    moves: Vec<(Option<usize>, usize)>,
    created: usize,
    resolved: usize,
}

fn cycle_start(visits: &[Visit]) -> Option<usize> {
    visits
        .iter()
        .position(|v| !v.event.status.completed() && !queued(&v.event.status))
}

pub(crate) struct TimeWindow {
    pub start_index: usize,
    pub end_index: usize,
    pub totals_ms: BTreeMap<Status, i64>,
}

// Stop at the first status in the final completed run. Earlier completed
// intervals count toward elapsed time on reopened tickets, as on the control chart.
pub(crate) fn ticket_times(visits: &[Visit]) -> (TimeWindow, Option<TimeWindow>) {
    let end_index = visits
        .iter()
        .rposition(|v| !v.event.status.completed())
        .map_or(0, |i| i + 1);
    let window = |start_index: usize| {
        let mut totals_ms = BTreeMap::new();
        for index in start_index..end_index {
            let visit = &visits[index];
            let elapsed = if visit.event.status.completed() {
                (visits[index + 1].event.at - visit.event.at).as_millis() as i64
            } else {
                visit.elapsed_ms
            };
            *totals_ms.entry(visit.event.status.clone()).or_default() += elapsed;
        }
        TimeWindow {
            start_index,
            end_index,
            totals_ms,
        }
    };
    (window(0), cycle_start(visits).map(window))
}

fn queued(status: &Status) -> bool {
    let Status::Other(name) = status else {
        return false;
    };
    matches!(
        name.trim().to_ascii_lowercase().as_str(),
        "to do" | "todo" | "open" | "new" | "backlog" | "ready for development"
    )
}

fn final_completion<'a>(events: impl DoubleEndedIterator<Item = &'a Event>) -> Option<Timestamp> {
    events
        .rev()
        .take_while(|e| e.status.completed())
        .last()
        .map(|e| e.at)
}

pub fn build(
    report: &Report,
    window: Option<Window>,
    velocity: Option<Velocity>,
    scope_chart: Option<ScopeChart>,
) -> Reports {
    let through = window.map_or(report.as_of, |w| w.through);
    let start = window.map_or_else(
        || {
            report
                .tickets
                .iter()
                .map(|t| t.timeline.visits[0].event.at)
                .min()
                .unwrap_or(through)
        },
        |w| w.start,
    );
    // A visit at the cutoff can have zero duration and be absent from time totals.
    let names: std::collections::BTreeSet<_> = report
        .tickets
        .iter()
        .flat_map(|t| &t.timeline.visits)
        .filter(|v| v.event.at <= through)
        .map(|v| &v.event.status)
        .collect();
    let stages: BTreeMap<_, _> = names
        .iter()
        .copied()
        .enumerate()
        .map(|(i, s)| (s, i))
        .collect();
    let mut changes = BTreeMap::<_, Changes>::new();
    changes.entry(start).or_default();
    changes.entry(through).or_default();
    let mut cycles = vec![];
    let mut aging = vec![];
    for ticket in &report.tickets {
        let key = &ticket.key;
        let visits = &ticket.timeline.visits;
        let n = visits.partition_point(|v| v.event.at <= through);
        let visits = &visits[..n];
        let Some(last) = visits.last() else { continue };
        let created = visits[0].event.at;
        if created >= start {
            changes.entry(created).or_default().created += 1;
        }
        let mut prior = None;
        let mut active_since = None;
        for v in visits {
            let event = &v.event;
            let next = stages[&event.status];
            changes
                .entry(event.at.max(start))
                .or_default()
                .moves
                .push((prior, next));
            prior = Some(next);
            if event.status.completed() {
                active_since = None;
            } else {
                if !queued(&event.status) {
                    active_since.get_or_insert(event.at);
                }
            }
        }
        if let Some(at) = final_completion(visits.iter().map(|v| &v.event)) {
            if at >= start {
                changes.entry(at).or_default().resolved += 1;
                if let Some(index) = cycle_start(visits) {
                    let since = visits[index].event.at;
                    cycles.push(Cycle {
                        key: key.clone(),
                        at: at.as_millisecond(),
                        cycle_ms: (at - since).as_millis() as i64,
                    });
                }
            }
        } else if let Some(since) = active_since
            && !queued(&last.event.status)
        {
            let elapsed = through - last.event.at;
            aging.push(Aging {
                key: key.clone(),
                visit_index: n - 1,
                age_ms: (through - since).as_millis() as i64,
                in_status_ms: elapsed.as_millis() as i64,
                risk: aging::risk(&last.event.status, elapsed),
            });
        }
    }
    aging.sort_by_key(|item| std::cmp::Reverse((item.risk, item.in_status_ms, item.age_ms)));
    cycles.sort_by_key(|item| item.at);
    let count = cycles.len() as f64;
    let mean_ms =
        (!cycles.is_empty()).then(|| cycles.iter().map(|c| c.cycle_ms as f64).sum::<f64>() / count);
    let deviation_ms = mean_ms.map(|mean| {
        (cycles
            .iter()
            .map(|c| (c.cycle_ms as f64 - mean).powi(2))
            .sum::<f64>()
            / count)
            .sqrt()
    });
    let mut counts = vec![0; stages.len()];
    let (mut created, mut resolved) = (0, 0);
    let mut series = vec![];
    for (at, delta) in changes {
        for (from, to) in delta.moves {
            if let Some(i) = from {
                counts[i] -= 1;
            }
            counts[to] += 1;
        }
        created += delta.created;
        resolved += delta.resolved;
        let scope = counts.iter().sum::<usize>();
        let done = stages
            .iter()
            .filter(|(s, _)| s.completed())
            .map(|(_, i)| counts[*i])
            .sum::<usize>();
        series.push(Point {
            at: at.as_millisecond(),
            stages: counts.clone(),
            scope,
            done,
            remaining: scope - done,
            created,
            resolved,
        });
    }
    Reports {
        stages: names
            .into_iter()
            .cloned()
            .map(super::status_label)
            .collect(),
        dated_sprint: window.is_some(),
        through,
        series,
        missing_cycle_starts: resolved - cycles.len(),
        cycles,
        mean_ms,
        deviation_ms,
        velocity,
        scope_chart,
        aging,
        wip_thresholds: aging::thresholds().into(),
    }
}
